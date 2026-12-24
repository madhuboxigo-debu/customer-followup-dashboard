(function(){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const elements=(doc,tag)=>Array.from(doc.getElementsByTagNameNS('*',tag));
 const xml=s=>new DOMParser().parseFromString(s,'application/xml');
 async function unzip(buffer){
  const b=new Uint8Array(buffer),v=new DataView(buffer),decoder=new TextDecoder();
  let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(v.getUint32(i,true)===0x06054b50){e=i;break;}
  if(e<0)throw Error('This is not a supported Excel workbook.');
  let p=v.getUint32(e+16,true),count=v.getUint16(e+10,true);const files=new Map();
  for(let i=0;i<count;i++){
   if(v.getUint32(p,true)!==0x02014b50)throw Error('Invalid workbook directory.');
   const method=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nameLen=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),offset=v.getUint32(p+42,true);
   const name=decoder.decode(b.slice(p+46,p+46+nameLen));files.set(name,{method,size,offset});p+=46+nameLen+extra+comment;
  }
  return async name=>{
   const f=files.get(name);if(!f)return '';
   const start=f.offset+30+v.getUint16(f.offset+26,true)+v.getUint16(f.offset+28,true);
   const bytes=b.slice(start,start+f.size);
   if(f.method===0)return decoder.decode(bytes);
   if(f.method!==8||typeof DecompressionStream==='undefined')throw Error('Excel import needs a modern browser. CSV is also supported.');
   const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
   return await new Response(stream).text();
  };
 }
 function column(ref){let n=0;for(const c of (ref.match(/^[A-Z]+/)||[''])[0])n=n*26+c.charCodeAt(0)-64;return n-1;}
 async function readExcel(file){
  const read=await unzip(await file.arrayBuffer()),wb=xml(await read('xl/workbook.xml')),rel=xml(await read('xl/_rels/workbook.xml.rels'));
  const rels=new Map(elements(rel,'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
  const ss=await read('xl/sharedStrings.xml'),strings=ss?elements(xml(ss),'si').map(si=>elements(si,'t').map(t=>t.textContent).join('')):[];
  const result=[];
  for(const sheet of elements(wb,'sheet')){
   const name=sheet.getAttribute('name'),id=sheet.getAttribute('r:id')||sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
   const target=rels.get(id);if(!target)continue;
   const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
   const text=await read(path);if(!text)continue;
   const rows=elements(xml(text),'row').map(row=>{
    const cells=[];
    for(const c of elements(row,'c')){
     const idx=column(c.getAttribute('r')||'');if(idx<0||idx>255)continue;
     const type=c.getAttribute('t'),val=elements(c,'v')[0]?.textContent||'';
     cells[idx]=type==='s'?(strings[Number(val)]||''):type==='inlineStr'?elements(c,'t').map(t=>t.textContent).join(''):val;
    }return cells;
   });
   result.push({name,rows});
  }
  return result;
 }
 window.readCustomerFile=async file=>{
  if(file.name.toLowerCase().endsWith('.xlsx'))return await readExcel(file);
  if(file.name.toLowerCase().endsWith('.csv'))return [{name:'CSV',rows:csvParse((await file.text()).replace(/^\uFEFF/,''))}];
  throw Error('Choose an .xlsx or .csv file.');
 };
 function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');}
 const aliases={name:['customername','name','customer'],number:['customerno','customernumber','customernumber','customerid','number'],contactId:['contactid','contactidentifier'],balance:['balance','totalbalance','receivables','accountsreceivable'],receivables:['receivables','accountsreceivable','balance'],unusedCredits:['unusedcredits','unusedcredit'],category:['category','customercategory','customergroup','group'],invoiceStatus:['invoicestatus','paymentstatus','status'],tags:['customertags','tags','tag'],moveIn:['movein','moveindate','date moved in'],lastInvoice:['lastinvoice','lastinvoicedate'],email:['email','emailaddress'],phone:['phone','phonenumber','mobile'],collectionExecutive:['collectionexecutive','executive','collector'],remarks:['remarks','remark','notes'],followups:['followups','followuplog'],nextFollowUp:['nextfollowup','nextfollowupdate']};
 function dateValue(v){
  if(!v)return '';
  if(/^\d{4}-\d\d-\d\d/.test(v))return v.slice(0,10);
  if(/^\d+(\.\d+)?$/.test(v)&&Number(v)>1000&&Number(v)<100000)return new Date(Date.UTC(1899,11,30)+Math.floor(Number(v))*86400000).toISOString().slice(0,10);
  const d=new Date(v);return Number.isNaN(d.getTime())?'':d.toISOString().slice(0,10);
 }
 function categoryValue(value){
  const s=String(value||'').trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
  const match=s.match(/^(?:(?:in )?active )?(aod|sod|lod)$/);
  return match?match[1].toUpperCase():s==='active'?'Active':'';
 }
 function namedCategory(value){
  const s=String(value||'').replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ');
  const specific=s.match(/\b(aod|sod|lod)\b/i);
  return specific?specific[1].toUpperCase():/\bactive\b/i.test(s)?'Active':'';
 }
 window.customerImportCategory=namedCategory;
 window.mapCustomerSheet=(sheet,fileName='')=>{
  const index=sheet.rows.findIndex(row=>row.some(v=>aliases.name.includes(norm(v))));
  if(index<0)return {records:[],error:'No Customer Name header found.'};
  const head=sheet.rows[index].map(norm),map={};
  for(const k of Object.keys(aliases))map[k]=head.findIndex(h=>aliases[k].includes(h));
  const sheetCategory=namedCategory(sheet.name)||namedCategory(fileName);
  const records=sheet.rows.slice(index+1).filter(r=>String(r[map.name]||'').trim()).map(r=>{
   const get=k=>String(r[map[k]]??'').trim();
   let followups=[];try{const parsed=JSON.parse(get('followups')||'[]');if(Array.isArray(parsed))followups=parsed;}catch{}
   const category=categoryValue(get('category'))||categoryValue(get('invoiceStatus'));
   const validInvoice=['Paid','Sent','Overdue','Void'];
   const invoiceStatus=validInvoice.find(x=>x.toLowerCase()===get('invoiceStatus').toLowerCase())||'';
   const amount=k=>Number(get(k).replace(/[^\d.-]/g,''))||0;
   const tagText=get('tags');
   const tagCategories=tagText.split(',').map(categoryValue).filter(Boolean);
   const inferred=tagCategories.find(x=>x!=='Active')||tagCategories[0]||'';
   const resolved=category||sheetCategory||inferred;
   const hasValue=k=>map[k]>=0&&r[map[k]]!==undefined&&r[map[k]]!==null&&String(r[map[k]]).trim()!=='';
   const provided=Object.keys(map).filter(k=>hasValue(k)&&!['category','invoiceStatus','followups'].includes(k));
   if(resolved)provided.push('category');
   if(invoiceStatus&&hasValue('invoiceStatus'))provided.push('invoiceStatus');
   if(hasValue('followups'))provided.push('followups');
   return {name:get('name'),number:get('number')||get('contactId'),contactId:get('contactId'),balance:amount('balance'),receivables:amount('receivables'),unusedCredits:amount('unusedCredits'),category:resolved||'Active',invoiceStatus,tags:tagText,email:get('email'),phone:get('phone'),collectionExecutive:get('collectionExecutive'),moveIn:dateValue(get('moveIn')),lastInvoice:dateValue(get('lastInvoice')),remarks:get('remarks'),followups:JSON.stringify(followups),nextFollowUp:dateValue(get('nextFollowUp')),_provided:provided};
  });
  return {records};
 };
})();

