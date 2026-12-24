(function(){
 let dbPromise;
 function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const request=indexedDB.open('CustomerFollowupDashboard',2);
   request.onupgradeneeded=e=>{
    if(e.oldVersion===0){request.result.createObjectStore('customers',{keyPath:'id',autoIncrement:true});return;}
    const store=request.transaction.objectStore('customers'),cursor=store.openCursor();
    cursor.onsuccess=()=>{
     const row=cursor.result;if(!row)return;const c=row.value;
     const tags=String(c.tags||'').split(',').map(t=>t.trim()).filter(Boolean),legacy=String(c.status||'').trim();
     let normalized=legacy.replace(/^In Active\s+/i,'').replace(/^Active\s+/i,'');
     if(['Active','AOD','SOD','LOD'].includes(normalized))c.category=normalized;
     if(['Paid','Sent','Overdue','Void'].some(x=>x.toLowerCase()===legacy.toLowerCase()))c.invoiceStatus=legacy;
     const oldTag=tags.find(t=>['Active','AOD','SOD','LOD','Active AOD','In Active SOD','In Active LOD'].some(x=>x.toLowerCase()===t.toLowerCase()));
     if(oldTag)c.category=oldTag==='Active AOD'?'AOD':oldTag==='In Active SOD'?'SOD':oldTag==='In Active LOD'?'LOD':oldTag;
     c.tags=tags.filter(t=>t!==oldTag&&t!==legacy).join(', ');delete c.status;row.update(c);row.continue();
    };
   };
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(Error('Browser database could not be opened.'));
  });
  return dbPromise;
 }
 let channel;try{channel=new BroadcastChannel('customer-desk-changes');channel.onmessage=()=>window.dispatchEvent(new Event('customerchange'));}catch{}
 function clean(v){
  if(!v||!String(v.name||'').trim())throw Error('Customer name is required');
  if(!['Active','AOD','SOD','LOD'].includes(v.category||'Active'))throw Error('Choose a valid customer group');
  if(v.invoiceStatus&&!['Paid','Sent','Overdue','Void'].includes(v.invoiceStatus))throw Error('Choose a valid invoice status');
  let log=typeof v.followups==='string'?JSON.parse(v.followups||'[]'):(v.followups||[]);
  if(!Array.isArray(log))throw Error('Invalid follow-up history');
  return {name:String(v.name).trim(),number:String(v.number||''),balance:Number(v.balance)||0,category:v.category||'Active',invoiceStatus:v.invoiceStatus||'',tags:String(v.tags||''),moveIn:String(v.moveIn||''),lastInvoice:String(v.lastInvoice||''),remarks:String(v.remarks||''),followups:JSON.stringify(log),nextFollowUp:String(v.nextFollowUp||''),contactId:String(v.contactId||''),email:String(v.email||''),phone:String(v.phone||''),receivables:Number(v.receivables)||0,unusedCredits:Number(v.unusedCredits)||0,collectionExecutive:String(v.collectionExecutive||'')};
 }
 async function transaction(mode,work){
  const database=await db();
  return new Promise((resolve,reject)=>{
   const tx=database.transaction('customers',mode),store=tx.objectStore('customers');let result;
   try{work(store,v=>result=v);}catch(e){tx.abort();reject(e);return;}
   tx.oncomplete=()=>{if(mode==='readwrite')channel?.postMessage('changed');resolve(result);};
   tx.onerror=()=>reject(tx.error||Error('Database operation failed'));tx.onabort=()=>reject(tx.error||Error('Database operation cancelled'));
  });
 }
 window.localCustomerApi=async(url,method='GET',data)=>{
  if(url==='/api/preferences'&&method==='GET')return {columns:JSON.parse(localStorage.getItem('CustomerDeskColumns')||'[]')};
  if(url==='/api/preferences'&&method==='PUT'){localStorage.setItem('CustomerDeskColumns',JSON.stringify(data.columns));return {columns:data.columns};}
  if(url==='/api/customers'&&method==='GET')return transaction('readonly',(s,set)=>{const r=s.getAll();r.onsuccess=()=>set(r.result.reverse());});
  if(url==='/api/customers'&&method==='POST'){const c=clean(data);return transaction('readwrite',(s,set)=>{const r=s.add(c);r.onsuccess=()=>set({...c,id:r.result});});}
  if(url==='/api/import'&&method==='POST'){if(!Array.isArray(data)||data.length>10000)throw Error('Invalid import');const rows=data.map(clean);return transaction('readwrite',(s,set)=>{for(const c of rows)s.add(c);set({count:rows.length});});}
  const m=url.match(/^\/api\/customers\/(\d+)$/);
  if(m&&method==='PUT'){const c={...clean(data),id:Number(m[1])};return transaction('readwrite',(s,set)=>{s.put(c);set(c);});}
  if(m&&method==='DELETE')return transaction('readwrite',(s,set)=>{s.delete(Number(m[1]));set({ok:true});});
  throw Error('Unknown operation');
 };
})();

