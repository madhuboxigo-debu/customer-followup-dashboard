(function(){
 let dbPromise;
 function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const request=indexedDB.open('CustomerFollowupDashboard',4);
   request.onupgradeneeded=e=>{
    if(e.oldVersion===0){request.result.createObjectStore('customers',{keyPath:'id',autoIncrement:true});return;}
    const store=request.transaction.objectStore('customers'),cursor=store.openCursor();
    cursor.onsuccess=()=>{
     const row=cursor.result;if(!row)return;const c=row.value;
     const tags=String(c.tags||'').split(',').map(t=>t.trim()).filter(Boolean),legacy=String(c.status||'').trim();
     const categoryOf=v=>{const m=String(v||'').trim().replace(/[_-]+/g,' ').replace(/\s+/g,' ').match(/^(?:(?:in )?active )?(aod|sod|lod)$/i);return m?m[1].toUpperCase():'';};
     if(e.oldVersion<2){
      if(categoryOf(legacy))c.category=categoryOf(legacy);
      const status=['Paid','Sent','Overdue','Void'].find(x=>x.toLowerCase()===legacy.toLowerCase());if(status)c.invoiceStatus=status;
     }
     if(!c.category||c.category==='Active'){const inferred=tags.map(categoryOf).find(Boolean);if(inferred)c.category=inferred;}
     row.update(c);row.continue();
    };
   };
   request.onblocked=()=>reject(Error('Close other dashboard tabs, then refresh this page to update the database.'));
   request.onsuccess=()=>{const database=request.result;database.onversionchange=()=>database.close();resolve(database);};request.onerror=()=>reject(Error('Browser database could not be opened.'));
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
  if(url==='/api/clear'&&method==='POST')return transaction('readwrite',(s,set)=>{const r=s.count();r.onsuccess=()=>{s.clear();set({count:r.result});};});
  if(url==='/api/customers'&&method==='POST'){const now=new Date().toISOString(),c={...clean(data),createdAt:now,updatedAt:now};return transaction('readwrite',(s,set)=>{const r=s.add(c);r.onsuccess=()=>set({...c,id:r.result});});}
  if(url==='/api/import'&&method==='POST'){
   if(!Array.isArray(data)||data.length>10000)throw Error('Invalid import');
   const rows=data.map(r=>({...r,validated:clean(r)}));
   return transaction('readwrite',(s,set)=>{
    const request=s.getAll();request.onsuccess=()=>{
     const indexes=Object.fromEntries(['contactId','number','email','name'].map(k=>[k,new Map()]));
     const norm=v=>String(v||'').trim().toLowerCase();
     const index=c=>{for(const k of Object.keys(indexes)){const v=norm(c[k]);if(!v)continue;const entries=indexes[k].get(v)||new Map();entries.set(c.id,c);indexes[k].set(v,entries);}};
     const unindex=c=>{for(const k of Object.keys(indexes)){const v=norm(c[k]);if(v)indexes[k].get(v)?.delete(c.id);}};
     request.result.forEach(index);let added=0,updated=0,skipped=0,i=0;
     function next(){
      if(i===rows.length){set({count:added+updated,added,updated,skipped});return;}
      const row=rows[i++],incoming=row.validated;let matches=[],ambiguous=false;
      for(const k of ['contactId','number','email','name']){
       const candidates=indexes[k].get(norm(incoming[k]));if(!candidates?.size)continue;
       if(candidates.size!==1){if(k==='contactId'||k==='number'){matches=[...candidates.values()];break;}ambiguous=true;break;}
       const candidate=candidates.values().next().value;
       if((k==='email'||k==='name')&&['contactId','number'].some(id=>norm(incoming[id])&&norm(candidate[id])&&norm(incoming[id])!==norm(candidate[id])))continue;
       matches=[candidate];break;
      }
      if(ambiguous){skipped++;next();return;}
      if(matches.length){
       const fields=Array.isArray(row._provided)?row._provided:Object.keys(incoming);
       const changes=Object.fromEntries(fields.filter(k=>Object.hasOwn(incoming,k)).map(k=>[k,incoming[k]]));
       let j=0;function saveMatch(){
        if(j===matches.length){updated++;next();return;}
        const match=matches[j++],merged={...match,...changes,id:match.id,createdAt:match.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()},put=s.put(merged);
        put.onsuccess=()=>{unindex(match);index(merged);saveMatch();};
       }saveMatch();
      }else{
       const now=new Date().toISOString(),stored={...incoming,createdAt:now,updatedAt:now};const add=s.add(stored);add.onsuccess=()=>{index({...stored,id:add.result});added++;next();};
      }
     }
     next();
    };
   });
  }
  const m=url.match(/^\/api\/customers\/(\d+)$/);
  if(m&&method==='PUT'){return transaction('readwrite',(s,set)=>{const r=s.get(Number(m[1]));r.onsuccess=()=>{const old=r.result,c={...clean(data),id:Number(m[1]),createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};s.put(c);set(c);};});}
  if(m&&method==='DELETE')return transaction('readwrite',(s,set)=>{s.delete(Number(m[1]));set({ok:true});});
  throw Error('Unknown operation');
 };
})();

