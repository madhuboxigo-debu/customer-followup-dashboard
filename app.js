const customerCategories=['Active','AOD','SOD','LOD'];
const invoiceStatuses=['','Paid','Sent','Overdue','Void'];
const palette=['#6552e4','#20ad90','#e99a32','#d65897','#488bc9','#8e67cb'];
const fieldOrder=['name','number','contactId','balance','receivables','unusedCredits','category','invoiceStatus','email','phone','collectionExecutive','tags','moveIn','lastInvoice','nextFollowUp','remarks','followup'];
const fieldLabels={name:'Customer name',number:'Customer no.',contactId:'Contact ID',balance:'Balance',receivables:'Receivables',unusedCredits:'Unused credits',category:'Category',invoiceStatus:'Invoice status',email:'Email',phone:'Phone',collectionExecutive:'Collection executive',tags:'Customer tags',moveIn:'Move in',lastInvoice:'Last invoice',nextFollowUp:'Next follow-up',remarks:'Remarks',followup:'Follow-up history',actions:'Actions'};
const apiKeys=fieldOrder.filter(k=>k!=='followup');
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0);
let customers=[],view='Overview',editing=null,following=null,importSheets=[],timer,pendingWrites=0,visibleColumns=fieldOrder.filter(k=>k!=='followup'),detailFilter=null,reportTag='',columnsBeforeEdit=[],reportRows=[];
const writeQueues=new Map();
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',3000);}
async function api(url,method='GET',data){
 if(window.localCustomerApi)return window.localCustomerApi(url,method,data);
 const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Database request failed');return result;
}
function csvParse(s){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<s.length;i++){const ch=s[i];if(ch==='"'){if(quoted&&s[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(ch===','&&!quoted){row.push(field);field='';}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&s[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))rows.push(row);row=[];field='';}else field+=ch;}
 row.push(field);if(row.some(Boolean))rows.push(row);return rows;
}
function historyOf(c){try{const a=typeof c.followups==='string'?JSON.parse(c.followups||'[]'):(c.followups||[]);return Array.isArray(a)?a:[];}catch{return [];}}
function iso(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function tagNames(c){const seen=new Set();return String(c.tags||'').split(',').map(t=>t.trim()).filter(t=>{const k=t.toLowerCase();if(!k||seen.has(k))return false;seen.add(k);return true;});}
function invoiceState(c){return invoiceStatuses.includes(c.invoiceStatus)?c.invoiceStatus:'';}
function rowCategory(c){return customerCategories.includes(c.category)?c.category:'Active';}
function hasTag(c,tag){return tagNames(c).some(t=>t.toLowerCase()===String(tag).toLowerCase());}
function filterMatch(c){
 if(customerCategories.includes(view)&&rowCategory(c)!==view)return false;
 if(view==='Customer tag'&&!hasTag(c,reportTag))return false;
 if(detailFilter?.key==='category'&&rowCategory(c)!==detailFilter.value)return false;
 if(detailFilter?.key==='invoiceStatus'&&c.invoiceStatus!==detailFilter.value)return false;
 if(detailFilter?.key==='executive'&&c.collectionExecutive!==detailFilter.value)return false;
 if(detailFilter?.key==='tag'&&!tagNames(c).some(t=>t.toLowerCase()===detailFilter.value.toLowerCase()))return false;
 if(detailFilter?.key==='balance'&&!(Number(c.balance)>0))return false;
 if(detailFilter?.key==='unusedCredits'&&!(Number(c.unusedCredits)>0))return false;
 if(detailFilter?.key==='all')return true;
 if(detailFilter?.key==='categoryOther'&&customerCategories.includes(c.category))return false;
 if(detailFilter?.key==='moveIns'&&!String(c.moveIn||'').startsWith(String(new Date().getFullYear())))return false;
 return true;
}
async function reload(){if(pendingWrites)return;customers=await api('/api/customers');$('error').hidden=true;render(!!document.activeElement?.matches('[data-cell]'));}
function render(skipRows=false){
 const overview=view==='Overview',tagReport=view==='Customer tag',reports=view==='Reports';
 const scope=customers.filter(c=>overview?true:tagReport?hasTag(c,reportTag):customerCategories.includes(view)?rowCategory(c)===view:true);
 const tags=new Map(),executives=new Map();
 for(const c of scope){
  for(const t of tagNames(c)){const key=t.toLowerCase(),it=tags.get(key)||{name:t,count:0,balance:0};it.count++;it.balance+=Number(c.balance)||0;tags.set(key,it);}
  if(c.collectionExecutive){const e=executives.get(c.collectionExecutive)||{name:c.collectionExecutive,count:0,balance:0};e.count++;e.balance+=Number(c.balance)||0;executives.set(c.collectionExecutive,e);}
 }
 $('directory').hidden=overview||reports;
 $('reports').hidden=!reports;
 $('metrics').hidden=reports;
 const title=overview?'Overview':tagReport?reportTag+' report':view;
 $('crumb').textContent=title;$('title').textContent=overview?'Customer overview':title;
 $('subtitle').textContent=overview?'An at-a-glance summary of all '+customers.length+' customer records. Click a card or chart segment to open matching details.':tagReport?'Report for customers tagged '+reportTag+' · '+scope.length+' records.':reports?'Export customer rows for a selected date range.':'Customer records and contact details.';
 $('gridTitle').textContent=overview?'Customer directory':title+' details';
 $('nav').innerHTML=['Overview','All customers',...customerCategories].map((s,i)=>'<button data-view="'+esc(s)+'" class="'+(view===s?'active':'')+'"><span>'+['▦','▤','●','◈','◷','◇'][i]+' &nbsp; '+esc(s)+'</span>'+(i>=2&&!tagReport?'<small>'+customers.filter(c=>rowCategory(c)===s).length+'</small>':'')+'</button>').join('');
 const year=String(new Date().getFullYear());
 const totalReceivables=scope.reduce((n,c)=>n+(Number(c.receivables)||0),0);
 const totalCredits=scope.reduce((n,c)=>n+(Number(c.unusedCredits)||0),0);
 const dueCount=scope.filter(c=>c.invoiceStatus==='Overdue').length;
 const moved=scope.filter(c=>String(c.moveIn||'').startsWith(year)).length;
 $('metrics').innerHTML=[
  ['Total customers',scope.length,'Click to open matching customers','♙','all'],
  ['Total receivables',money(totalReceivables),'From imported workbook','₹','balance'],
  ['Unused credits',money(totalCredits),'Available customer credits','+','credits'],
  ['Move-ins',moved,year+' · click for details','↗','moveIns']
 ].map(([l,v,n,i,drill])=>'<button class="stat" '+(drill==='credits'?'data-drill-key="unusedCredits" data-drill-value="positive"':'data-drill-key="'+drill+'"')+'><span class="statlabel">'+l+'<span class="symbol">'+i+'</span></span><b>'+v+'</b><small>'+n+'</small></button>').join('');
 const untagged=customers.filter(c=>!tagNames(c).length).length;
 $('tagTabs').innerHTML=['All customers',...customerCategories].map(s=>'<button '+(tagReport?'data-drill-key="'+(s==='All customers'?'all':'category')+'" data-drill-value="'+esc(s)+'"':'data-view="'+esc(s)+'"')+' class="'+((view===s||(view==='Overview'&&s==='All customers')||(tagReport&&(!detailFilter?s==='All customers':detailFilter.key==='category'&&detailFilter.value===s)))?'active':'')+'">'+esc(s)+' · '+(s==='All customers'?scope.length:scope.filter(c=>rowCategory(c)===s).length)+'</button>').join('');
 $('filterNotice').innerHTML=detailFilter?'Showing '+esc(detailFilter.label)+' <button id="clearDetailFilter">Clear dashboard filter</button>':'';
 $('filterNotice').hidden=!detailFilter;
 if(!skipRows)renderRows();
 $('charts').hidden=reports||(!overview&&!tagReport);
 $('tagBox').hidden=tagReport;
 if(overview||tagReport)drawDashboard([...tags.values()], [...executives.values()],dueCount,scope,tagReport);
}
function drawDashboard(tags,executives,dueCount,scope,tagReport){
 const counts=customerCategories.map(s=>scope.filter(c=>rowCategory(c)===s).length);let end=0;
 const stops=counts.map((n,i)=>{const a=end;end+=scope.length?n/scope.length*100:0;return palette[i]+' '+a+'% '+end+'%';});
 $('donutArea').innerHTML='<div class="donut" style="background:'+(scope.length?'conic-gradient('+stops.join(',')+')':'#e7e9f5')+'"><div class="donutcenter"><b>'+scope.length+'</b><small>Customers</small></div></div><div class="legend">'+customerCategories.map((s,i)=>'<button class="legendrow" '+(tagReport?'data-drill-key="category" data-drill-value="'+s+'"':'data-view="'+s+'"')+'><span class="dot" style="background:'+palette[i]+'"></span>'+s+'<b>'+counts[i]+'</b></button>').join('')+'</div>';
 $('aging').innerHTML='<div class="agebars">'+invoiceStatuses.slice(1).map((s,i)=>{const n=scope.filter(c=>c.invoiceStatus===s).length,colors=['#20ad90','#488bc9','#d65863','#8c91b4'];return '<button class="agebar" data-drill-key="invoiceStatus" data-drill-value="'+s+'"><span>'+s+'</span><div class="track"><div class="fill" style="width:'+(scope.length?n/scope.length*100:0)+'%;background:'+colors[i]+'"></div></div><b>'+n+'</b></button>';}).join('')+'</div>';
 const groupMap=(list,key)=>list.map(x=>'<button class="executiveRow" data-drill-key="'+key+'" data-drill-value="'+esc(x.name)+'"><span>'+esc(x.name)+'</span><span>'+x.count+' customers</span><b>'+money(x.balance)+'</b></button>').join('');
 $('tagChart').innerHTML=tags.length?groupMap(tags.sort((a,b)=>b.count-a.count),'tags'):'<div class="chartempty">Customer tags appear here after import.</div>';
 $('tagChart').querySelectorAll('[data-drill-key="tags"]').forEach(el=>{el.dataset.drillKey='tag';el.dataset.drillValue=el.dataset.drillValue||el.querySelector('span')?.textContent||'';});
 if(executives.length)$('tagChart').innerHTML+='<div class="executiveHead">By collection executive</div>'+groupMap(executives.sort((a,b)=>b.count-a.count).slice(0,5),'executive');
}
function renderRows(){
 const q=$('search').value.trim().toLowerCase();
 const list=customers.filter(c=>filterMatch(c)&&[c.name,c.number,c.contactId,c.email,c.phone,c.tags,c.remarks,c.collectionExecutive,c.invoiceStatus].join(' ').toLowerCase().includes(q));
 if($('sort').value==='name')list.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
 if($('sort').value==='balance')list.sort((a,b)=>(Number(b.balance)||0)-(Number(a.balance)||0));
 const columns=visibleColumns.filter(k=>fieldOrder.includes(k));
 const th=columns.map(k=>'<th data-column="'+k+'">'+fieldLabels[k]+'</th>').join('');
 $('thead').innerHTML='<tr>'+th+'<th>Actions</th></tr>';
 const textCell=(c,k)=>'<td data-column="'+k+'" contenteditable="true" data-cell="'+k+'" data-id="'+c.id+'">'+esc(k==='balance'||k==='receivables'||k==='unusedCredits'?money(c[k]):c[k])+'</td>';
 const editCell=(c,k,values)=>'<td data-column="'+k+'"><select class="gridselect" data-select="'+k+'" data-id="'+c.id+'">'+values.map(v=>'<option value="'+esc(v)+'" '+(v===(c[k]||'')?'selected':'')+'>'+esc(v||'Select status')+'</option>').join('')+'</select></td>';
 $('rows').innerHTML=list.map(c=>'<tr>'+columns.map(k=>{
  if(k==='category')return editCell(c,k,customerCategories);
  if(k==='invoiceStatus')return editCell(c,k,invoiceStatuses);
  if(k==='tags')return '<td data-column="tags">'+tagNames(c).map(t=>'<button class="cellbtn" data-tag-report="'+esc(t)+'">'+esc(t)+'</button>').join(' ')+'</td>';
  if(k==='followup')return '<td data-column="'+k+'">'+historyOf(c).length+'</td>';
  if(k==='balance'||k==='receivables'||k==='unusedCredits')return '<td data-column="'+k+'" contenteditable="true" data-cell="'+k+'" data-id="'+c.id+'">'+money(c[k])+'</td>';
  return textCell(c,k);
 }).join('')+'<td data-column="actions"><button class="cellbtn" data-edit="'+c.id+'">Edit</button><button class="cellbtn" data-follow="'+c.id+'">Follow up</button><button class="cellbtn del" data-delete="'+c.id+'">Delete</button></td></tr>').join('');
 $('empty').hidden=!!list.length;$('empty').querySelector('b').textContent=customers.length?'No matching customers':'Your customer database is empty';
 $('empty').querySelector('p').textContent=customers.length?'Change your search or dashboard filter.':'Import your Excel or CSV file to populate this dashboard.';
 $('count').textContent='Showing '+list.length+' of '+customers.length+' customers';
}

function openCustomer(id=null){
 editing=id;const c=customers.find(x=>x.id===id);$('customerForm').reset();
 $('customerTitle').textContent=c?'Edit customer':'Add customer';
 $('customerForm').elements.category.value=customerCategories.includes(view)?view:'Active';
 $('customerForm').elements.invoiceStatus.value='';
 if(c)for(const el of $('customerForm').elements)if(el.name&&c[el.name]!=null)el.value=c[el.name];
 $('customerDialog').showModal();
}
$('customerForm').elements.category.innerHTML=customerCategories.map(s=>'<option>'+s+'</option>').join('');
$('customerForm').elements.invoiceStatus.innerHTML=invoiceStatuses.map(s=>'<option>'+s+'</option>').join('');

$('add').onclick=()=>openCustomer();
$('customerForm').onsubmit=async e=>{
 e.preventDefault();const data=Object.fromEntries(new FormData(e.target)),old=customers.find(c=>c.id===editing);for(const k of ['balance','receivables','unusedCredits'])data[k]=Number(data[k])||0;
 try{await api('/api/customers'+(editing?'/'+editing:''),editing?'PUT':'POST',{...old,...data});$('customerDialog').close();await reload();toast('Customer saved');}catch(err){toast(err.message);}
};
function openFollow(id){
 const c=customers.find(x=>x.id===id);if(!c)return;following=id;
 $('followName').textContent=c.name;$('contactDate').value=iso(new Date());$('followRemarks').value='';$('nextDate').value=c.nextFollowUp||'';
 const log=historyOf(c).slice().reverse();
 $('history').innerHTML='<h3>Contact history</h3>'+(log.length?log.map(x=>'<div class="historyitem"><b>'+esc(x.date)+'</b><p>'+esc(x.remarks)+'</p></div>').join(''):'<p>No follow-ups recorded yet.</p>');
 $('followDialog').showModal();
}
$('followForm').onsubmit=async e=>{
 e.preventDefault();const c=customers.find(x=>x.id===following);if(!c)return;
 const remarks=$('followRemarks').value.trim();if(!remarks)return;
 try{await api('/api/customers/'+c.id,'PUT',{...c,nextFollowUp:$('nextDate').value,followups:JSON.stringify([...historyOf(c),{date:$('contactDate').value,remarks}])});$('followDialog').close();await reload();toast('Follow-up saved');}catch(err){toast(err.message);}
};
function openImport(){importSheets=[];$('file').value='';$('sheetChoices').innerHTML='';$('preview').textContent='';$('confirmImport').disabled=true;$('importDialog').showModal();}
$('import').onclick=$('sideImport').onclick=$('emptyImport').onclick=openImport;
function selectedRows(){return importSheets.flatMap((s,i)=>{
 if(!document.querySelector('[data-sheet="'+i+'"]')?.checked)return [];
 const category=document.querySelector('[data-sheet-category="'+i+'"]')?.value;
 return category?s.records.map(r=>({...r,category,_provided:[...new Set([...(r._provided||[]),'category'])]})):s.records;
});}
function preview(){const n=selectedRows().length;$('preview').textContent=n+' records selected. New customers will be added; matching customers will update from filled cells. Existing customers and saved values in blank cells will be kept.';$('confirmImport').disabled=!n||n>10000;}
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;importSheets=[];$('sheetChoices').innerHTML='';$('confirmImport').disabled=true;$('preview').textContent='Reading file…';
 try{const sheets=await readCustomerFile(file);importSheets=sheets.map(s=>({name:s.name,...mapCustomerSheet(s,file.name)})).filter(s=>s.records.length);
 if(!importSheets.length)throw Error('No customer rows found. Include a Customer Name column.');
 $('sheetChoices').innerHTML='<h3>Sheets to import</h3>'+importSheets.map((s,i)=>'<div class="importSheet"><label class="sheetchoice"><input type="checkbox" data-sheet="'+i+'" checked>'+esc(s.name)+' <b>'+s.records.length+' rows</b></label><label>Customer category<select data-sheet-category="'+i+'"><option value="">Use file category</option>'+customerCategories.map(c=>'<option value="'+c+'">'+c+'</option>').join('')+'</select></label></div>').join('');
 $('sheetChoices').onchange=preview;preview();}catch(err){$('preview').textContent=err.message;}
};
$('importForm').onsubmit=async e=>{e.preventDefault();const rows=selectedRows();if(!rows.length)return;$('confirmImport').disabled=true;try{const result=await api('/api/import','POST',rows);$('importDialog').close();view='Overview';await reload();toast(result.added+' added, '+result.updated+' updated'+(result.skipped?', '+result.skipped+' skipped':''));}catch(err){$('preview').textContent=err.message;$('confirmImport').disabled=false;}};
function csvForRows(rows){
 const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 return [ [...fieldOrder.map(k=>fieldLabels[k]),'Date added','Last updated','Follow-up log'],...rows.map(c=>[...fieldOrder.map(k=>k==='followup'?historyOf(c).length:c[k]),c.createdAt||'',c.updatedAt||'',JSON.stringify(historyOf(c))])].map(r=>r.map(quote).join(',')).join('\r\n');
}
function downloadCsv(rows,filename){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csvForRows(rows)],{type:'text/csv'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function exportCsv(){downloadCsv(customers,'category-customers.csv');}
$('export').onclick=$('sideExport').onclick=exportCsv;
$('sideReports').onclick=()=>{view='Reports';detailFilter=null;reportRows=[];$('search').value='';$('reportResult').hidden=true;$('reportTable').hidden=true;render();};
$('reportForm').onsubmit=e=>{e.preventDefault();const from=$('reportFrom').value,to=$('reportTo').value,field=$('reportDateField').value;if(from>to){reportRows=[];$('reportTable').hidden=true;$('reportResult').hidden=false;$('reportResult').textContent='The start date must be on or before the end date.';return;}reportRows=customers.filter(c=>{const value=String(c[field]||'').slice(0,10);return value&&value>=from&&value<=to;});$('reportResult').hidden=false;$('reportResult').innerHTML='<span><b>'+reportRows.length+'</b> customer records match '+esc(from)+' to '+esc(to)+'.</span> <button type="button" id="downloadReport" class="mainbtn">↓ Download CSV</button>';document.getElementById('downloadReport').onclick=()=>downloadCsv(reportRows,'customer-report-'+from+'-to-'+to+'.csv');const cols=visibleColumns.filter(k=>fieldOrder.includes(k));$('reportRows').innerHTML='<thead><tr>'+cols.map(k=>'<th>'+esc(fieldLabels[k])+'</th>').join('')+'</tr></thead><tbody>'+reportRows.map(c=>'<tr>'+cols.map(k=>'<td>'+esc(k==='followup'?historyOf(c).length:k==='balance'||k==='receivables'||k==='unusedCredits'?money(c[k]):c[k])+'</td>').join('')+'</tr>').join('')+'</tbody>';$('reportTable').hidden=false;};
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.close){if(d.close==='columnsDialog')cancelColumnEdit();$(d.close).close();return;}
 if(b.id==='columns'){openColumns();return;}
 if(b.id==='clearDetailFilter'){detailFilter=null;render();return;}
 if(d.view){view=d.view;detailFilter=null;$('search').value='';render();return;}
 if(d.clearAll!==undefined){if(!customers.length)return;if(confirm('Delete all '+customers.length+' customer records and their follow-up history from this browser?')){try{const r=await api('/api/clear','POST');detailFilter=null;view='Overview';await reload();toast(r.count+' customer records deleted');}catch(err){toast(err.message);}}return;}
 if(d.tagReport){reportTag=d.tagReport;view='Customer tag';detailFilter=null;$('search').value='';render();return;}
 if(d.drillKey!==undefined){if(d.drillKey==='tag'){reportTag=d.drillValue||'';view='Customer tag';detailFilter=null;$('search').value='';render();return;}const label=d.drillKey==='invoiceStatus'?'Invoice status '+d.drillValue:d.drillKey==='executive'?'Collection executive '+d.drillValue:d.drillKey==='moveIns'?'Move-ins this year':d.drillKey==='unusedCredits'?'Customers with unused credits':d.drillKey==='balance'?'Customers with receivables':d.drillKey==='category'?'Category '+d.drillValue:'All customers';detailFilter={key:d.drillKey,value:d.drillValue||'',label};if(view!=='Customer tag')view='All customers';render();return;}
 if(d.edit){openCustomer(Number(d.edit));return;}
 if(d.follow){openFollow(Number(d.follow));return;}
 if(d.delete&&confirm('Delete this customer and their follow-up history?')){try{await api('/api/customers/'+d.delete,'DELETE');await reload();toast('Customer deleted');}catch(err){toast(err.message);}}
});
$('search').oninput=renderRows;$('sort').onchange=renderRows;
function showError(err){$('error').hidden=false;$('error').textContent='Database unavailable. '+err.message;$('dbStatus').textContent='● Disconnected';}
let availableChoice='',selectedChoice='',draggingColumn=null;
function updateColumnCount(){const total=fieldOrder.length,selected=$('selectedColumns').querySelectorAll('[data-selected-column]').length;$('columnCount').textContent=selected+' of '+total+' Selected';$('columnsForm').querySelector('.mainbtn').disabled=selected<3;$('addColumn').disabled=!availableChoice;$('removeColumn').disabled=!selectedChoice;}
function renderColumnLists(){
 const available=fieldOrder.filter(k=>!visibleColumns.includes(k));
 $('availableColumns').innerHTML=available.map(k=>'<button type="button" class="columnChoice '+(availableChoice===k?'chosen':'')+'" data-available-choice="'+k+'" data-label="'+esc(fieldLabels[k])+'">'+esc(fieldLabels[k])+' <span>＋</span></button>').join('')||'<p class="columnListEmpty">All columns are selected.</p>';
 $('selectedColumns').innerHTML=visibleColumns.map(k=>'<div class="selectedColumn" draggable="true" data-selected-column="'+k+'"><span class="dragHandle" aria-hidden="true">⠿</span><button type="button" class="columnChoice '+(selectedChoice===k?'chosen':'')+'" data-selected-choice="'+k+'" data-label="'+esc(fieldLabels[k])+'">'+esc(fieldLabels[k])+'</button></div>').join('')||'<p class="columnListEmpty">Choose columns from the available list.</p>';
 const query=$('columnSearch').value.trim().toLowerCase();$('availableColumns').querySelectorAll('[data-label]').forEach(el=>{el.hidden=!el.dataset.label.toLowerCase().includes(query);});
 updateColumnCount();renderRows();
}
function openColumns(){
 columnsBeforeEdit=[...visibleColumns];
 availableChoice='';selectedChoice='';$('columnSearch').value='';renderColumnLists();$('columnsDialog').showModal();
}
async function saveColumns(closeDialog=true,showToast=true){const selected=[...$('selectedColumns').querySelectorAll('[data-selected-column]')].map(el=>el.dataset.selectedColumn);if(selected.length<3){if(showToast)toast('Choose at least three columns');return;}try{const result=await api('/api/preferences','PUT',{columns:selected});visibleColumns=result.columns;if(closeDialog)$('columnsDialog').close();if(showToast)toast('Visible columns saved');}catch(err){if(showToast)toast(err.message);}}
function cancelColumnEdit(){visibleColumns=[...columnsBeforeEdit];renderRows();}
$('columnsForm').onsubmit=e=>{e.preventDefault();saveColumns();};
$('columnSearch').oninput=renderColumnLists;
$('availableColumns').addEventListener('click',e=>{const row=e.target.closest('[data-available-choice]');if(row){availableChoice=row.dataset.availableChoice;renderColumnLists();}});
$('availableColumns').addEventListener('dblclick',e=>{const row=e.target.closest('[data-available-choice]');if(row){visibleColumns.push(row.dataset.availableChoice);availableChoice='';renderColumnLists();}});
$('selectedColumns').addEventListener('click',e=>{const row=e.target.closest('[data-selected-choice]');if(row){selectedChoice=row.dataset.selectedChoice;renderColumnLists();}});
$('addColumn').onclick=()=>{if(!availableChoice)return;visibleColumns.push(availableChoice);availableChoice='';renderColumnLists();};
$('removeColumn').onclick=()=>{if(!selectedChoice)return;visibleColumns=visibleColumns.filter(k=>k!==selectedChoice);selectedChoice='';renderColumnLists();};
$('resetColumns').onclick=()=>{visibleColumns=[...fieldOrder];availableChoice='';selectedChoice='';renderColumnLists();};
$('clearColumns').onclick=()=>{visibleColumns=[];availableChoice='';selectedChoice='';renderColumnLists();};
$('selectedColumns').addEventListener('dragstart',e=>{const row=e.target.closest('.selectedColumn');if(!row)return;e.dataTransfer.effectAllowed='move';draggingColumn=row;row.classList.add('dragging');});
$('selectedColumns').addEventListener('dragend',e=>{e.target.closest('.selectedColumn')?.classList.remove('dragging');if(draggingColumn){visibleColumns=[...$('selectedColumns').querySelectorAll('[data-selected-column]')].map(el=>el.dataset.selectedColumn);updateColumnCount();renderRows();}draggingColumn=null;});
$('selectedColumns').addEventListener('dragover',e=>{if(!draggingColumn)return;e.preventDefault();const target=e.target.closest('.selectedColumn');if(!target||target===draggingColumn)return;const box=target.getBoundingClientRect(),after=e.clientY>box.top+box.height/2;$('selectedColumns').insertBefore(draggingColumn,after?target.nextSibling:target);});
async function start(){try{const pref=await api('/api/preferences');if(Array.isArray(pref.columns)&&pref.columns.length>=3)visibleColumns=pref.columns.filter(k=>fieldOrder.includes(k));await reload();$('dbLabel').textContent=window.cloudCustomerApi?'Shared Supabase database':window.localCustomerApi?'Browser database':'SQLite database';$('dbStatus').textContent=window.cloudCustomerApi?'● Shared database connected':'● Database connected';}catch(err){if(window.cloudCustomerApi&&/sign in/i.test(err.message))return;showError(err);}}
window.addEventListener('cloudsignedin',()=>start());
window.addEventListener('customerchange',()=>reload().catch(showError));
if(!window.localCustomerApi&&location.protocol!=='file:'){const events=new EventSource('/api/events');events.onmessage=()=>reload().catch(showError);}
start();

function saveField(id,key,value){
 const c=customers.find(x=>x.id===id);if(!c)return;
 value=String(value).trim();
 if(['balance','receivables','unusedCredits'].includes(key)){value=value.replace(/[^\d.-]/g,'');if(!Number.isFinite(Number(value))){toast('Enter a valid amount');renderRows();return;}value=Number(value);}
 if(key==='name'&&!value){toast('Customer name is required');renderRows();return;}
 if(String(c[key]??'')===String(value))return;
 const refreshFilter=key==='tags'||key==='category'||key==='invoiceStatus';
 c[key]=value;const snapshot={...c};pendingWrites++;render(true);
 const prior=writeQueues.get(id)||Promise.resolve();
 const task=prior.catch(()=>{}).then(()=>api('/api/customers/'+id,'PUT',snapshot));
 writeQueues.set(id,task);
 task.then(()=>{toast('Changes saved');if(refreshFilter)renderRows();})
 .catch(err=>{toast('Save failed: '+err.message);})
 .finally(async()=>{pendingWrites--;if(writeQueues.get(id)===task)writeQueues.delete(id);if(!pendingWrites)try{await reload();}catch(err){showError(err);}});
}
$('rows').addEventListener('focusout',e=>{
 const el=e.target;if(el.dataset.cell)saveField(Number(el.dataset.id),el.dataset.cell,el.textContent);
});
 $('rows').addEventListener('change',e=>{
 const el=e.target;if(el.dataset.select)saveField(Number(el.dataset.id),el.dataset.select,el.value);
 });

$('rows').addEventListener('keydown',e=>{if(e.target.dataset.cell&&e.key==='Enter'){e.preventDefault();e.target.blur();}});
