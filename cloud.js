(() => {
  // Public browser key. Table access is protected by Supabase Auth and RLS.
  const BASE = 'https://nwrdpwihdwbaujqlkzyd.supabase.co';
  const KEY = 'sb_publishable_gDcngyRZ8kwhVllhR7iRqw_GA9tnV7R';
  const localApi = window.localCustomerApi;
  const sessionKey = 'tagdesk.supabase.session.v1';
  let session = null;
  let refreshPromise = null;
  try { session = JSON.parse(localStorage.getItem(sessionKey) || 'null'); } catch {}
  window.cloudCustomerApi = true;

  const fields = {
    contactId: 'contact_id', balance: 'balance', receivables: 'receivables',
    unusedCredits: 'unused_credits', category: 'category', invoiceStatus: 'invoice_status',
    collectionExecutive: 'collection_executive', moveIn: 'move_in', lastInvoice: 'last_invoice',
    nextFollowUp: 'next_follow_up', followups: 'followups', name: 'name', number: 'number',
    email: 'email', phone: 'phone', tags: 'tags', remarks: 'remarks'
  };
  const fromDb = row => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'owner_id').map(([k,v]) => [k === 'created_at' ? 'createdAt' : k === 'updated_at' ? 'updatedAt' : Object.keys(fields).find(x => fields[x] === k) || k, v]));
  const toDb = row => Object.fromEntries(Object.entries(row || {}).filter(([k]) => fields[k] || k === 'id').map(([k,v]) => [fields[k] || k, k === 'followups' && typeof v === 'string' ? JSON.parse(v || '[]') : v]));
  const authHeaders = () => ({ apikey: KEY, Authorization: `Bearer ${session?.access_token || KEY}`, 'Content-Type': 'application/json' });
  async function refreshSession() {
    if (!refreshPromise) {
      const refreshToken = session?.refresh_token;
      refreshPromise = (async () => {
        const refreshed = await fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }) });
        if (!refreshed.ok) throw new Error('Your shared database session expired. Sign in again to reconnect.');
        session = await refreshed.json();
        localStorage.setItem(sessionKey, JSON.stringify(session));
      })().finally(() => { refreshPromise = null; });
    }
    return refreshPromise;
  }
  async function request(path, options = {}) {
    let response = await fetch(BASE + path, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) } });
    if (response.status === 401 && !session?.refresh_token) {
      session = null;
      localStorage.removeItem(sessionKey);
      const message = 'Your shared database session expired. Sign in again to reconnect.';
      authScreen(message);
      throw new Error(message);
    }
    if (response.status === 401 && session?.refresh_token) {
      try {
        await refreshSession();
        response = await fetch(BASE + path, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) } });
      } catch (err) {
        if (/session expired/i.test(err.message)) {
          session = null;
          localStorage.removeItem(sessionKey);
          authScreen(err.message);
        }
        throw err;
      }
    }
    const body = await response.text(); let data;
    try { data = body ? JSON.parse(body) : null; } catch { data = body; }
    if (!response.ok) throw new Error(data?.msg || data?.message || data?.error_description || data?.error || `Supabase request failed (${response.status})`);
    return data;
  }
  async function allCustomers() {
    const rows = await request('/rest/v1/customers?select=*&order=id.asc&limit=10000');
    return rows.map(fromDb);
  }
  function requireSession() { if (!session?.access_token) throw new Error('Sign in to the shared database.'); }
  function authScreen(message = '') {
    let dialog = document.getElementById('cloudAuth');
    if (!dialog) {
      dialog = document.createElement('dialog'); dialog.id = 'cloudAuth'; dialog.className = 'cloudAuth';
      dialog.innerHTML = `<form id="cloudAuthForm"><div class="cloudAuthHead"><div><div class="eyebrow">PRIVATE SHARED DATABASE</div><h2>Sign in to Tag Desk</h2><p>Use the same account on each device to see the shared customer records.</p></div></div><div class="cloudAuthBody"><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" minlength="8" required></label><div id="cloudAuthMessage" role="status"></div><button type="button" id="cloudResend" class="cloudResend" hidden>Resend confirmation email</button><div class="cloudAuthActions"><button type="button" id="cloudSignup">Create account</button><button class="mainbtn">Sign in</button></div><button type="button" id="cloudMigrate" class="cloudMigrate">Copy this browser’s existing records into the shared database</button></div></form>`;
      document.body.append(dialog);
      const form = dialog.querySelector('form');
      form.onsubmit = async e => { e.preventDefault(); const values = Object.fromEntries(new FormData(form)); await authenticate('token?grant_type=password', values, false); };
      dialog.querySelector('#cloudSignup').onclick = async () => { const values = Object.fromEntries(new FormData(form)); await authenticate('signup', values, true); };
      dialog.querySelector('#cloudResend').onclick = async () => {
        const email = form.elements.email.value.trim(); if (!email) { authMessage('Enter the account email first.'); return; }
        const button = dialog.querySelector('#cloudResend'); button.disabled = true;
        try {
          const response = await fetch(`${BASE}/auth/v1/resend`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'signup', email }) });
          const data = await response.json(); if (!response.ok) throw new Error(data.msg || data.message || data.error_description || 'Could not resend the confirmation email.');
          authMessage('Confirmation email sent. Open it and click Confirm your email, then sign in here.');
        } catch (err) { authMessage(err.message); } finally { button.disabled = false; }
      };
      dialog.querySelector('#cloudMigrate').onclick = async () => {
        try { requireSession(); const rows = await localApi('/api/customers'); if (!rows.length) { authMessage('No browser records were found to copy.'); return; } const result = await importRows(rows); authMessage(`Copied ${result.added} new records and updated ${result.updated}.`); window.dispatchEvent(new Event('cloudsignedin')); }
        catch (err) { authMessage(err.message); }
      };
    }
    dialog.querySelector('#cloudAuthMessage').textContent = message;
    if (!dialog.open) dialog.showModal();
  }
  document.getElementById('cloudAccount')?.addEventListener('click', () => {
    if (session?.access_token) {
      if (!confirm('Sign out from the shared customer database on this device?')) return;
      session = null; localStorage.removeItem(sessionKey); window.location.reload();
    } else authScreen();
  });
  function authMessage(message) {
    const target = document.getElementById('cloudAuthMessage'); if (target) target.textContent = message;
    const resend = document.getElementById('cloudResend');
    if (resend && /email not confirmed|confirmation email|account created/i.test(message)) resend.hidden = false;
  }
  async function authenticate(endpoint, values, signup) {
    try {
      const response = await fetch(`${BASE}/auth/v1/${endpoint}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: values.email, password: values.password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.msg || data.message || data.error_description || 'Authentication failed');
      if (!data.access_token) { authMessage('Account created. Check your email for Supabase confirmation, then sign in.'); document.getElementById('cloudResend').hidden = false; return; }
      session = data; localStorage.setItem(sessionKey, JSON.stringify(session));
      document.getElementById('cloudAuth').close();
      const migrateKey = `${sessionKey}.migrated.${data.user?.id || values.email}`;
      if (!localStorage.getItem(migrateKey)) {
        try {
          const oldRows = await localApi('/api/customers');
          if (oldRows.length) {
            const result = await importRows(oldRows);
            localStorage.setItem(migrateKey, new Date().toISOString());
            const node = document.getElementById('toast');
            if (node) { node.textContent = `Shared database ready · ${result.count} existing customer records synced`; node.style.display = 'block'; setTimeout(() => node.style.display = 'none', 5500); }
          } else localStorage.setItem(migrateKey, 'empty');
        } catch (err) { authScreen(`Signed in, but existing browser records were not synced: ${err.message}. You can retry the sync after checking the connection.`); }
      }
      window.dispatchEvent(new Event('cloudsignedin'));
    } catch (err) { authMessage(err.message); }
  }
  async function importRows(rows) {
    const existing = await allCustomers();
    const keys = ['contactId','number','email','name']; const index = Object.fromEntries(keys.map(k => [k, new Map()]));
    const norm = v => String(v || '').trim().toLowerCase();
    existing.forEach(c => keys.forEach(k => { const value = norm(c[k]); if (value) { const list = index[k].get(value) || []; list.push(c); index[k].set(value, list); } }));
    let added = 0, updated = 0, skipped = 0; const inserts = [];
    for (const input of rows) {
      const row = { ...input }; const provided = Array.isArray(input._provided) ? input._provided : Object.keys(row); delete row._provided; delete row.validated;
      let match = null;
      for (const k of keys) { const hits = index[k].get(norm(row[k])) || []; if (!norm(row[k])) continue; if (hits.length > 1 && (k === 'contactId' || k === 'number')) { skipped++; match = false; break; } if (hits.length === 1) { match = hits[0]; break; } }
      if (match === false) continue;
      const changes = Object.fromEntries(provided.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));
      const body = toDb(match ? { ...match, ...changes, id: match.id } : row);
      if (match) { await request(`/rest/v1/customers?id=eq.${match.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) }); updated++; }
      else { inserts.push(body); added++; }
    }
    if (inserts.length) await request('/rest/v1/customers', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(inserts) });
    return { added, updated, skipped, count: added + updated };
  }

  window.localCustomerApi = async (url, method = 'GET', data) => {
    if (url === '/api/preferences' && method === 'GET') {
      requireSession(); const rows = await request('/rest/v1/dashboard_preferences?select=visible_columns&limit=1'); return { columns: rows[0]?.visible_columns || null };
    }
    if (url === '/api/preferences' && method === 'PUT') {
      requireSession(); const rows = await request('/rest/v1/dashboard_preferences?select=owner_id&limit=1');
      const options = rows.length ? { method: 'PATCH', headers: { Prefer: 'return=minimal' } } : { method: 'POST', headers: { Prefer: 'return=minimal' } };
      const path = rows.length ? `/rest/v1/dashboard_preferences?owner_id=eq.${encodeURIComponent(session.user.id)}` : '/rest/v1/dashboard_preferences';
      await request(path, { ...options, body: JSON.stringify({ visible_columns: data.columns }) }); return { columns: data.columns };
    }
    if (url === '/api/customers' && method === 'GET') { requireSession(); return (await allCustomers()).reverse(); }
    if (url === '/api/customers' && method === 'POST') { requireSession(); const rows = await request('/rest/v1/customers', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(toDb(data)) }); return fromDb(rows[0]); }
    if (url === '/api/import' && method === 'POST') { requireSession(); return importRows(data); }
    if (url === '/api/clear' && method === 'POST') { requireSession(); const rows = await allCustomers(); await request('/rest/v1/customers?id=not.is.null', { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); return { count: rows.length }; }
    const match = url.match(/^\/api\/customers\/(\d+)$/);
    if (match && method === 'PUT') { requireSession(); const rows = await request(`/rest/v1/customers?id=eq.${match[1]}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(toDb(data)) }); return rows[0] ? fromDb(rows[0]) : data; }
    if (match && method === 'DELETE') { requireSession(); await request(`/rest/v1/customers?id=eq.${match[1]}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); return { ok: true }; }
    throw new Error('Unknown cloud database operation');
  };
  window.addEventListener('cloudsignedin', () => window.dispatchEvent(new Event('customerchange')));
  setTimeout(() => { if (!session?.access_token) authScreen(); }, 0);
})();
