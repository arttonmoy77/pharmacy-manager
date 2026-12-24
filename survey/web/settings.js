/* Shop branding and application preferences. */
let draftShopLogo='';
function shopDetails(){
 const shop=S.shop||{};
 return {name:String(shop.name||'Pharmacy Manager'),address:String(shop.address||''),logo:String(shop.logo||'')};
}
function applyShopBrand(){
 const shop=shopDetails(),img=$('#shopLogo'),fallback=$('#defaultLogo');
 $('#shopName').textContent=shop.name;
 document.title=shop.name;
 img.hidden=!shop.logo;fallback.hidden=!!shop.logo;
 if(shop.logo)img.src=shop.logo;else img.removeAttribute('src');
}
function settingsPage(){
 const shop=shopDetails(),ceo=isRootAdmin();
 draftShopLogo=shop.logo;
 $('#app').innerHTML=`<h2>Settings</h2><div class="settings-grid">
 <section class="panel"><h3>Shop branding</h3>
 ${ceo?`<p class="muted">This name, logo and address appear on invoices.</p>
 <label>Shop name<input id="shopNameInput" maxlength="100" value="${e(shop.name)}"></label>
 <label>Shop address<textarea id="shopAddressInput" maxlength="300" placeholder="Street, city, postal code">${e(shop.address)}</textarea></label>
 <label>Shop logo<input type="file" accept="image/png,image/jpeg,image/webp" onchange="readShopLogo(this)"></label>
 <div class="brand-preview" id="shopLogoPreview"></div>
 <div class="acts"><button class="btn o" type="button" onclick="clearShopLogo()">Remove logo</button><button class="btn" type="button" onclick="saveShopBrand()">Save branding</button></div>`:
 `<p class="muted">Shop branding is managed by the CEO.</p><p>${e(shop.name)}</p>`}
 </section>
 <section class="panel"><h3>Appearance</h3>
 <label>Interface style<select id="lookSel" onchange="setLook(this.value)"><option value="classic">Classic</option><option value="glass">Glass</option></select></label>
 <label>Color mode<select id="modeSelect" onchange="setAppearanceMode(this.value)"><option value="system">System default</option><option value="light">Day mode</option><option value="dark">Night mode</option></select></label>
 <label>Language</label><div class="lang" role="group" aria-label="Language" style="margin-left:0"><button type="button" data-lang="en" onclick="setLanguage('en')">EN</button><button type="button" data-lang="bn" onclick="setLanguage('bn')">বাংলা</button></div>
 </section>
 ${ceo?`<section class="panel"><h3>App layout</h3><p class="muted">Choose which sections appear in the navigation menu.</p><button class="btn o" type="button" onclick="showLayoutOptions()">Customize app layout</button></section>`:''}
 </div>`;
 $('#lookSel').value=S.look==='glass'?'glass':'classic';
 $('#modeSelect').value=S.theme==='light'||S.theme==='dark'?S.theme:'system';
 if(ceo)previewShopLogo();
}
function previewShopLogo(){
 const preview=$('#shopLogoPreview');if(!preview)return;
 preview.innerHTML=draftShopLogo?`<img src="${e(draftShopLogo)}" alt="Shop logo preview"><span>Logo preview</span>`:'<span class="muted">Default logo</span>';
}
function clearShopLogo(){draftShopLogo='';previewShopLogo()}
function readShopLogo(input){
 const file=input.files?.[0];if(!file)return;
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024){toast('Choose a PNG, JPEG or WebP image under 5 MB.');input.value='';return}
 const url=URL.createObjectURL(file),img=new Image();
 img.onload=()=>{
  try{
   const scale=Math.min(1,256/Math.max(img.width,img.height));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
   canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
   draftShopLogo=canvas.toDataURL('image/png');previewShopLogo();
  }catch(err){toast('Could not read this image.')}
  finally{URL.revokeObjectURL(url)}
 };
 img.onerror=()=>{URL.revokeObjectURL(url);toast('Could not read this image.')};
 img.src=url;
}
function saveShopBrand(){
 if(!requireCEO())return;
 const name=$('#shopNameInput').value.trim(),address=$('#shopAddressInput').value.trim();
 if(!name){toast('Enter a shop name.');return}
 S.shop={name,address,logo:draftShopLogo};save();applyShopBrand();toast('Shop branding saved');
}
function setAppearanceMode(mode){
 if(mode==='light'||mode==='dark')S.theme=mode;else delete S.theme;
 save();applyTheme();
}
