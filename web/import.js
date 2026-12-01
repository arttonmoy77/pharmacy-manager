/* Imports and product search.
   - Stock import: medicines that go into inventory (adds quantity and batches).
   - Company catalog: product lists by company, used only for search in Add medicine. Stock is not changed.
   Sheets are read by main.py (read_product_sheet / read_google_sheet). */

const IMPORT_ALIASES={
 name:['brandname','name','medicine','medicinename','product','productname','brand','drugname','tradename'],
 generic:['genericname','generic','inn','composition'],
 form:['form','type','dosageform'],
 supplier:['supplier','suppliername'],
 batch:['batchno','batch','batchnumber'],
 exp:['expirydate','expiry','expiration','exp'],
 qty:['quantity','qty','stock'],
 min:['reorderlevel','reorder','minimum','min'],
 price:['saleprice','salepriceperunit','price','mrp'],
 unitCost:['purchasecost','purchasecostperunit','cost','unitcost','buyprice'],
 barcode:['barcode','code']
};
const IMPORT_REQUIRED={name:'Brand name',exp:'Expiry date',price:'Sale price per unit'};
const CATALOG_ALIASES={
 company:['company','manufacturer','companyname','mfr','brandcompany','supplier','suppliername','pharmacompany','pharma','maker'],
 name:['brandname','name','brand','product','productname','medicine','medicinename','drugname','tradename'],
 generic:['genericname','generic','inn','composition'],
 form:['form','type','dosageform'],
 price:['price','pricemrp','mrp','mrpprice','saleprice','salepriceperunit','unitprice']
};
let IMPORT_PLAN=null;
let IMPORT_MODE='stock';
let CAT_RESULTS=[];
let ONLINE_RESULTS=[];

const normHead=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const importKey=(name,batch,exp)=>normHead(name)+'|'+normHead(batch)+'|'+exp;
const catKey=c=>normHead(c.company)+'|'+normHead(c.name)+'|'+normHead(c.form);
const isBlankRow=r=>r.every(c=>String(c??'').trim()==='');
const findHeader=(rows,first,aliases)=>{
 const head=rows[first].map(normHead), col={}, used=new Set();
 Object.entries(aliases).forEach(([k,names])=>{const i=head.findIndex((h,j)=>!used.has(j)&&names.includes(h));if(i>=0){col[k]=i;used.add(i)}});
 // second pass: headers like "Brand Name (English)" or "Generic Name / INN" still match
 Object.entries(aliases).forEach(([k,names])=>{
   if(col[k]!=null)return;
   const i=head.findIndex((h,j)=>!used.has(j)&&h.length>0&&names.some(n=>n.length>=5&&h.includes(n)));
   if(i>=0){col[k]=i;used.add(i)}
 });
 return col
};
const columnLabels=(rows,first,col)=>Object.entries(col).map(([k,i])=>`${k}: "${String(rows[first][i]??'').trim()}"`).join(', ');

/* Accepts 2027-12-31 or 31/12/2027 (day first, as used in Bangladesh). */
function parseSheetDate(s){
 s=String(s??'').trim();
 let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
 if(m)return ymdOrEmpty(+m[1],+m[2],+m[3]);
 m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
 if(m)return ymdOrEmpty(+m[3],+m[2],+m[1]);
 return ''
}
function ymdOrEmpty(y,mo,d){
 const dt=new Date(y,mo-1,d);
 if(dt.getFullYear()!==y||dt.getMonth()!==mo-1||dt.getDate()!==d)return '';
 return y+'-'+pad2(mo)+'-'+pad2(d)
}

/* ---------- stock import ---------- */
function planImport(rows){
 const first=rows.findIndex(r=>!isBlankRow(r));
 if(first<0)return {error:'The sheet is empty.'};
 const col=findHeader(rows,first,IMPORT_ALIASES);
 const missing=Object.keys(IMPORT_REQUIRED).filter(k=>col[k]==null).map(k=>IMPORT_REQUIRED[k]);
 if(missing.length)return {error:'Column not found: '+missing.join(', ')+'. Download the template and put your data under its headings.'};

 const plan={items:[],errors:[],added:0,merged:0,sample:[],cols:columnLabels(rows,first,col)};
 const seen=new Set(S.meds.map(m=>importKey(m.name,m.batch,m.exp)));
 rows.forEach((r,i)=>{
   if(i<=first||isBlankRow(r))return;
   const rowNo=i+1, v=k=>col[k]==null?'':String(r[col[k]]??'').trim();
   const exp=parseSheetDate(v('exp'));
   const price=v('price')===''?NaN:Number(v('price'));
   const qty=v('qty')===''?0:Number(v('qty'));
   const min=v('min')===''?null:Number(v('min'));
   const cost=v('unitCost')===''?null:Number(v('unitCost'));
   const problems=[];
   if(!v('name'))problems.push('brand name is empty');
   if(!exp)problems.push('expiry date not recognised (use 2027-12-31 or 31/12/2027)');
   if(!Number.isFinite(price)||price<0)problems.push('sale price is not a number');
   if(!Number.isFinite(qty)||qty<0)problems.push('quantity is not a number');
   if(min!==null&&(!Number.isFinite(min)||min<0))problems.push('reorder level is not a number');
   if(cost!==null&&(!Number.isFinite(cost)||cost<0))problems.push('purchase cost is not a number');
   if(problems.length){plan.errors.push('Row '+rowNo+': '+problems.join('; '));return}
   const item={name:v('name'),generic:v('generic'),form:v('form'),supplier:v('supplier'),batch:v('batch'),exp,qty:Math.floor(qty),min:min===null?null:Math.floor(min),price,unitCost:cost,barcode:v('barcode')};
   const k=importKey(item.name,item.batch,item.exp);
   if(seen.has(k))plan.merged++;else{plan.added++;seen.add(k)}
   plan.items.push(item);
   if(plan.sample.length<5)plan.sample.push(item);
 });
 return plan
}

function commitStockImport(){
 const plan=IMPORT_PLAN;
 const byKey=new Map(S.meds.map(m=>[importKey(m.name,m.batch,m.exp),m]));
 let added=0,merged=0;
 plan.items.forEach(it=>{
   const k=importKey(it.name,it.batch,it.exp), m=byKey.get(k);
   if(m){
     m.qty=(+m.qty||0)+it.qty;
     m.price=it.price;
     if(it.supplier)m.supplier=it.supplier;
     if(it.generic)m.generic=it.generic;
     if(it.form)m.form=it.form;
     if(it.unitCost!=null)m.unitCost=it.unitCost;
     if(it.barcode)m.barcode=it.barcode;
     if(it.min!=null)m.min=it.min;
     merged++
   }else{
     const n={id:uid(),...it,min:it.min==null?20:it.min};
     S.meds.push(n);byKey.set(k,n);added++
   }
 });
 addActivity('Medicines imported',`${added} new, ${merged} stock added from file`);
 return `Imported ${added} new and added stock to ${merged}`
}

/* ---------- company catalog import ---------- */
function planCatalog(rows){
 const first=rows.findIndex(r=>!isBlankRow(r));
 if(first<0)return {error:'The sheet is empty.'};
 const col=findHeader(rows,first,CATALOG_ALIASES);
 const need=[['company','Company'],['name','Brand name']];
 const missing=need.filter(([k])=>col[k]==null).map(x=>x[1]);
 if(missing.length)return {error:'Column not found: '+missing.join(', ')+'. Download the catalog template and put your data under its headings.'};

 const plan={items:[],errors:[],added:0,updated:0,sample:[],cols:columnLabels(rows,first,col)};
 const known=new Set(S.catalog.map(catKey));
 rows.forEach((r,i)=>{
   if(i<=first||isBlankRow(r))return;
   const rowNo=i+1, v=k=>col[k]==null?'':String(r[col[k]]??'').trim();
   const price=v('price')===''?null:Number(v('price'));
   const problems=[];
   if(!v('company'))problems.push('company is empty');
   if(!v('name'))problems.push('brand name is empty');
   if(price!==null&&(!Number.isFinite(price)||price<0))problems.push('price is not a number');
   if(problems.length){plan.errors.push('Row '+rowNo+': '+problems.join('; '));return}
   const item={company:v('company'),name:v('name'),generic:v('generic'),form:v('form'),price};
   const k=catKey(item);
   if(known.has(k))plan.updated++;else{plan.added++;known.add(k)}
   plan.items.push(item);
   if(plan.sample.length<5)plan.sample.push(item);
 });
 return plan
}

function commitCatalogImport(){
 const plan=IMPORT_PLAN;
 const byKey=new Map(S.catalog.map(c=>[catKey(c),c]));
 let added=0,updated=0;
 plan.items.forEach(it=>{
   const k=catKey(it), c=byKey.get(k);
   if(c){
     if(it.generic)c.generic=it.generic;
     if(it.price!=null)c.price=it.price;
     updated++
   }else{
     const n={id:uid(),...it};
     S.catalog.push(n);byKey.set(k,n);added++
   }
 });
 addActivity('Company catalog imported',`${added} new products, ${updated} updated`);
 return `Catalog: ${added} new products, ${updated} already listed (updated)`
}

/* ---------- dialog and preview (shared by file and Google Sheet) ---------- */
function importHelpText(){
 return IMPORT_MODE==='catalog'
  ?'Required columns: Company, Brand name. Optional: Generic name, Form, Price (MRP). These products appear in the Add medicine search, so you can add one with a click. Your stock is not changed.'
  :'Required columns: Brand name, Expiry date, Sale price per unit. Optional: Generic name, Form, Supplier, Batch no., Quantity, Reorder level, Purchase cost per unit, Barcode. Expiry dates can be 2027-12-31 or 31/12/2027.'
}

function importDialog(){
 IMPORT_PLAN=null;
 IMPORT_MODE='stock';
 $('#dlg').innerHTML=`<div style="display:flex;flex-direction:column;max-height:82vh">
 <div style="overflow:auto;flex:1;min-height:0;padding-right:6px">
 <h3>Import from Excel or Google Sheets</h3>
 <label>What is in the sheet?<select id="impMode" onchange="setImportMode(this.value)">
   <option value="stock" ${IMPORT_MODE==='stock'?'selected':''}>Medicines in stock (adds to inventory)</option>
   <option value="catalog" ${IMPORT_MODE==='catalog'?'selected':''}>Company product list (for search only)</option></select></label>
 <p id="impHelp" style="color:var(--mut)">${importHelpText()}</p>
 <div class="acts" style="justify-content:flex-start;margin-top:0"><button class="btn o s" onclick="downloadImportTemplate()">Download template (CSV)</button></div>
 <label style="margin-top:12px">Choose files<input id="impFile" type="file" multiple accept=".xlsx,.xlsm,.csv" onchange="previewImport(this.files)"></label>
 <label style="margin-top:12px">Or paste a Google Sheets link (the sheet must be shared as "Anyone with the link can view")
   <div style="display:flex;gap:8px;margin-top:6px"><input id="gsUrl" placeholder="https://docs.google.com/spreadsheets/d/..." style="flex:1"><button class="btn o s" type="button" onclick="previewGoogleSheet()">Load sheet</button></div></label>
 <div id="impPreview" style="margin-top:12px"></div>
 </div>
 <div class="acts" style="margin-top:0;padding-top:10px;border-top:1px solid var(--bd2,#e2d6dc);background:inherit"><button class="btn o" onclick="$('#dlg').close()">Close</button><button class="btn" id="impGo" disabled onclick="commitImport()">Import</button></div>
 </div>`;
 openDialog($('#dlg'))
}
function setImportMode(m){
 IMPORT_MODE=m==='catalog'?'catalog':'stock';
 IMPORT_PLAN=null;
 $('#impHelp').textContent=importHelpText();
 $('#impPreview').innerHTML='';
 $('#impGo').disabled=true
}

async function previewImport(fileList){
 const box=$('#impPreview'), go=$('#impGo');
 IMPORT_PLAN=null; go.disabled=true;
 const files=[...(fileList||[])];
 if(!files.length)return;
 box.innerHTML=`<p style="color:var(--mut)">Reading ${files.length} file${files.length>1?'s':''}…</p>`;
 const tables=[];
 for(const file of files){
   if(file.size>10*1024*1024){tables.push({name:file.name,table:{error:'That file is over 10 MB. Split it into smaller files.'}});continue}
   let table;
   try{
     const b64=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=()=>rej(r.error);r.readAsDataURL(file)});
     table=await eel.read_product_sheet(file.name,b64)();
   }catch(x){table={error:'Excel import needs the desktop app. Open Pharmacy Manager and try again.'}}
   tables.push({name:file.name,table});
 }
 showImportBatch(tables);
}

/* Plans one sheet. A stock file without expiry/price columns is loaded as a company list. */
function planTable(name,table){
 if(!table||table.error)return {name,error:table?table.error:'Could not read the sheet.'};
 let catalog=IMPORT_MODE==='catalog';
 let plan=catalog?planCatalog(table.rows):planImport(table.rows);
 let note='';
 if(!catalog&&plan.error){
   const alt=planCatalog(table.rows);
   if(!alt.error){catalog=true;plan=alt;note='no expiry date or sale price, so loaded as company list (for search)'}
 }
 if(plan.error)return {name,error:plan.error};
 return {name,catalog,plan,note};
}

function mergePlanList(plans){
 if(!plans.length)return null;
 const m={items:[],errors:[],added:0,updated:0,merged:0,sample:[],cols:''};
 plans.forEach(p=>{m.items.push(...p.items);m.errors.push(...p.errors);m.added+=p.added||0;m.updated+=p.updated||0;m.merged+=p.merged||0;m.sample.push(...p.sample)});
 m.sample=m.sample.slice(0,5);
 return m;
}

/* Shows one or many sheets in the dialog; Import then commits all of them together. */
function showImportBatch(tables){
 const box=$('#impPreview'), go=$('#impGo');
 const results=tables.map(t=>planTable(t.name,t.table));
 const ok=results.filter(r=>!r.error);
 const stock=mergePlanList(ok.filter(r=>!r.catalog).map(r=>r.plan));
 const catalog=mergePlanList(ok.filter(r=>r.catalog).map(r=>r.plan));
 IMPORT_PLAN={stock:stock&&stock.items.length?stock:null, catalog:catalog&&catalog.items.length?catalog:null};
 const ready=(IMPORT_PLAN.stock?IMPORT_PLAN.stock.items.length:0)+(IMPORT_PLAN.catalog?IMPORT_PLAN.catalog.items.length:0);
 const skipped=ok.reduce((n,r)=>n+r.plan.errors.length,0)+results.filter(r=>r.error).length;
 const allErrors=[];
 results.forEach(r=>{if(r.error)allErrors.push(`${r.name}: ${r.error}`);else r.plan.errors.forEach(x=>allErrors.push(`${r.name} – ${x}`))});
 go.disabled=ready===0;
 const fileRows=results.map(r=>{
   if(r.error)return `<div class="item"><div>${e(r.name)}<small style="color:var(--bd)">${e(r.error)}</small></div></div>`;
   const kind=r.catalog?'company list':'stock';
   return `<div class="item"><div>${e(r.name)}<small>${kind}${r.note?' · '+e(r.note):''} · ${r.plan.items.length} rows ready${r.plan.errors.length?' · '+r.plan.errors.length+' skipped':''}</small><small>Columns: ${e(r.plan.cols)}</small></div></div>`;
 }).join('');
 box.innerHTML=`<div class="grid">
   <div class="stat"><b>${ready}</b><span>Rows ready</span></div>
   <div class="stat"><b>${ok.length}/${results.length}</b><span>Files read</span></div>
   <div class="stat ${skipped?'d':''}"><b>${skipped}</b><span>Rows skipped</span></div></div>
   <div style="max-height:200px;overflow:auto;margin-top:8px">${fileRows}</div>
   ${allErrors.length?`<div style="max-height:160px;overflow:auto;border:1px solid var(--bd2,#e2d6dc);border-radius:10px;padding:8px;font-size:13px;margin-top:8px">${allErrors.slice(0,50).map(x=>`<div>${e(x)}</div>`).join('')}${allErrors.length>50?'<div>…and more</div>':''}</div>`:''}
   ${ready===0?'<p style="color:var(--bd)">No valid rows to import.</p>':''}`;
}
async function previewGoogleSheet(){
 const box=$('#impPreview'), go=$('#impGo'), url=$('#gsUrl').value.trim();
 IMPORT_PLAN=null; go.disabled=true;
 if(!url){toast('Paste the Google Sheets link first.');return}
 box.innerHTML='<p style="color:var(--mut)">Loading Google Sheet…</p>';
 let table;
 try{table=await eel.read_google_sheet(url)()}catch(x){table={error:'Google Sheets import needs the desktop app.'}}
 showImportTable(table)
}

function showImportTable(table){showImportBatch([{name:'Google Sheet',table}])}

function commitImport(){
 const batch=IMPORT_PLAN;
 if(!batch||(!batch.stock&&!batch.catalog))return;
 const msgs=[];
 if(batch.stock){IMPORT_PLAN=batch.stock;msgs.push(commitStockImport())}
 if(batch.catalog){IMPORT_PLAN=batch.catalog;msgs.push(commitCatalogImport())}
 IMPORT_PLAN=null;
 save();
 $('#dlg').close();
 toast(msgs.join('. '));
 render()
}

function downloadImportTemplate(){
 if(IMPORT_MODE==='catalog'){
   csvOut('company-catalog-template.csv',[['Company','Brand name','Generic name','Form','Price (MRP)']]);
   return
 }
 csvOut('medicine-import-template.csv',[['Brand name','Generic name','Form','Supplier','Batch no.','Expiry date','Quantity','Reorder level','Sale price per unit','Purchase cost per unit','Barcode']]);
}

/* ---------- search in Add medicine: company, brand or generic ---------- */
function catalogSearchRow(){
 return `<div class="row"><label style="flex:1">Search by brand, generic or company<input id="catQ" autocomplete="off" placeholder="e.g. napa, paracetamol, Beximco" oninput="runCatalogSearch()"></label></div>
 <div id="catResults" style="margin:0 0 10px;max-height:300px;overflow:auto"></div>`
}
function runCatalogSearch(){
 const q=normHead($('#catQ').value), box=$('#catResults');
 if(q.length<2){box.innerHTML='';CAT_RESULTS=[];return}
 const pool=new Map();
 const add=(x,src)=>{const k=normHead(x.company)+'|'+normHead(x.name)+'|'+normHead(x.form);if(!pool.has(k))pool.set(k,{...x,src})};
 S.catalog.forEach(c=>add({company:c.company||'',name:c.name||'',generic:c.generic||'',form:c.form||'',price:c.price},'Catalog'));
  const hits=[...pool.values()].filter(x=>normHead(x.company).includes(q)||normHead(x.name).includes(q)||normHead(x.generic).includes(q));
 hits.sort((a,b)=>String(a.company).localeCompare(String(b.company))||String(a.name).localeCompare(String(b.name)));
 CAT_RESULTS=hits.slice(0,300);
 if(!hits.length){box.innerHTML='<small style="color:var(--mut)">No matching product in your company list. Import a company product list (Import Excel → Company product list).</small>';return}
 const counts={};
 hits.forEach(x=>{const c=x.company||'No company';counts[c]=(counts[c]||0)+1});
 let html='', last=null;
 CAT_RESULTS.forEach((x,i)=>{
   const c=x.company||'No company';
   if(c!==last){html+=`<div style="margin-top:8px;font-weight:600;color:var(--ac)">${e(c)}<small style="font-weight:400;color:var(--mut)"> · ${counts[c]} products</small></div>`;last=c}
   html+=`<div class="item" role="button" tabindex="0" style="cursor:pointer" onclick="useCatalogItem(${i})" onkeydown="if(event.key==='Enter'){useCatalogItem(${i})}"><div>${e(x.name)}<small>${e(x.generic||'')}${x.form?' · '+e(x.form):''}${x.price!==undefined&&x.price!==null&&x.price!==''?' · ৳'+e(x.price):''} · ${e(x.src)}</small></div><small style="color:var(--ac);white-space:nowrap">Click to fill</small></div>`
 });
 box.innerHTML=html+(hits.length>300?'<small style="color:var(--mut)">Showing the first 300. Type more letters to narrow the list.</small>':'')
}
function useCatalogItem(i){
 const x=CAT_RESULTS[i]; if(!x)return;
 $('#f_name').value=x.name||'';
 $('#f_generic').value=x.generic||'';
 $('#f_form').value=x.form||'';
 $('#f_supplier').value=x.company||'';
 if(x.price!==undefined&&x.price!==null&&x.price!=='')$('#f_price').value=x.price;
 toast('Filled from '+(x.company||'list')+'. Enter batch, expiry and quantity.')
}

/* ---------- online search (RxNorm) for Add medicine ---------- */
function onlineSearchRow(){
 return `<div class="row" style="align-items:flex-end"><label style="flex:1">Search online (medicine or generic name)<input id="onlineQ" placeholder="e.g. paracetamol" onkeydown="if(event.key==='Enter'){event.preventDefault();runOnlineSearch()}"></label><button type="button" class="btn o s" onclick="runOnlineSearch()">Search</button><button type="button" class="btn o s" onclick="openWebSearch()">Google price</button></div>
 <div id="onlineResults" style="margin:0 0 10px"></div>`
}
async function runOnlineSearch(){
 const q=$('#onlineQ').value.trim(), box=$('#onlineResults');
 if(q.length<2){toast('Type at least 2 letters.');return}
 box.innerHTML='<small style="color:var(--mut)">Searching…</small>';
 let r;
 try{r=await eel.search_medicine_online(q)()}catch(x){r={error:'Online search needs the desktop app.'}}
 if(!r||r.error){box.innerHTML=`<small style="color:var(--bd)">${e(r?r.error:'Search failed.')}</small>`;return}
 if(!r.results.length){box.innerHTML='<small style="color:var(--mut)">No matches. Try the generic name, or use Google price for brand names.</small>';return}
 ONLINE_RESULTS=r.results;
 box.innerHTML=r.results.map((x,i)=>`<div class="item"><div>${e(x.name)}<small>Generic: ${e(x.generic||'not listed')} · Form: ${e(x.form||'not listed')}</small></div><button type="button" class="btn o s" onclick="useOnlineResult(${i})">Use</button></div>`).join('')
  +`<small style="color:var(--mut)">Source: ${e(r.source)}. Check brand, strength and price before saving.</small>`
}
function useOnlineResult(i){
 const x=ONLINE_RESULTS[i]; if(!x)return;
 $('#f_generic').value=x.generic||'';
 $('#f_form').value=x.form||'';
 toast(x.generic?'Generic name and form filled. Check the details.':'This is a brand entry. Generic name cleared; type it yourself.')
}
async function openWebSearch(){
 const q=$('#onlineQ')?.value.trim()||'';
 if(q.length<2){toast('Type the medicine name first.');return}
 try{await eel.open_web_search(q)()}catch(x){toast('Open the browser from the desktop app.')}
}
