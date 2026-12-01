/* UI effects shared by Classic and Glass:
   1) PIN boxes: one box per digit; the real <input> stays underneath, so all existing PIN code keeps working.
   2) Glass only: a light follows the cursor over panels (the glow and growth themselves are CSS). */
(function(){
 const MIN=4,MAX=12;
 function build(input){
  input.dataset.pinboxes='1';
  const wrap=document.createElement('div');wrap.className='pinwrap';
  const row=document.createElement('div');row.className='pinrow';row.setAttribute('aria-hidden','true');
  input.parentNode.insertBefore(wrap,input);wrap.append(row,input);
  input.classList.add('pinreal');input.removeAttribute('placeholder');
  const toEnd=()=>setTimeout(()=>{try{input.setSelectionRange(input.value.length,input.value.length)}catch(x){}},0);
  ['input','focus','blur','keyup'].forEach(ev=>input.addEventListener(ev,()=>pinBoxSync(input)));
  input.addEventListener('focus',toEnd);input.addEventListener('click',toEnd);
  pinBoxSync(input)
 }
 /* 4 boxes by default; a 5th to 12th box appears only if the PIN is longer than 4 digits. */
 window.pinBoxSync=function(input){
  const row=input.closest('.pinwrap')?.querySelector('.pinrow');if(!row)return;
  const len=input.value.length,n=Math.min(MAX,Math.max(MIN,len)),focus=document.activeElement===input;
  while(row.children.length<n)row.appendChild(document.createElement('span'));
  while(row.children.length>n)row.lastChild.remove();
  [...row.children].forEach((b,i)=>{b.className=(i<len?'f':'')+(focus&&i===Math.min(len,n-1)?' a':'');b.textContent=i<len?'•':''})
 };
 /* Result animation: the boxes squeeze in from both sides into one box. Correct = green box with a tick, wrong = red box with a white cross. */
 window.pinResult=function(input,ok){
  return new Promise(done=>{
   const wrap=input&&input.closest('.pinwrap');if(!wrap){done();return}
   const row=wrap.querySelector('.pinrow'),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
   const rr=row.getBoundingClientRect(),cx=rr.left+rr.width/2;
   [...row.children].forEach(b=>{const r=b.getBoundingClientRect();b.style.setProperty('--dx',(cx-(r.left+r.width/2))+'px')});
   wrap.classList.add('pin-busy');row.classList.add('collapse');
   const box=document.createElement('span');box.className='pinres '+(ok?'ok':'bad');
   box.setAttribute('role','img');box.setAttribute('aria-label',ok?'PIN correct':'PIN wrong');box.textContent=ok?'✅':'✕';
   wrap.appendChild(box);
   setTimeout(()=>{
    if(ok){done();return}
    box.remove();row.classList.remove('collapse');wrap.classList.remove('pin-busy');
    [...row.children].forEach(b=>b.style.removeProperty('--dx'));
    input.value='';pinBoxSync(input);input.focus();done()
   },reduce?250:(ok?950:1150))
  })
 };
 function scan(){document.querySelectorAll('input[type="password"][inputmode="numeric"]').forEach(i=>{if(!i.dataset.pinboxes)build(i)})}
 let queued=false;
 new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;scan()})}).observe(document.body||document.documentElement,{childList:true,subtree:true});
 scan();
 /* cursor light on panels (used by the Glass hover effect) */
 let raf=0,last=null;
 document.addEventListener('pointermove',e=>{last=e;if(raf)return;raf=requestAnimationFrame(()=>{raf=0;const p=last.target.closest&&last.target.closest('.stat,.panel');if(!p)return;const r=p.getBoundingClientRect();p.style.setProperty('--mx',(last.clientX-r.left)+'px');p.style.setProperty('--my',(last.clientY-r.top)+'px')})},{passive:true});
})();
