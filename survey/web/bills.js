/* Scheduled expenses and dashboard clock.
   Bills are kept in S.bills (saved in the same data file as the rest of the app).
   The CEO adds a bill with a due date. Within 7 days of the due date it appears on the dashboard.
   "Mark paid" records it as a normal expense; a monthly bill then moves to its next due date. */
function bills(){S.bills=Array.isArray(S.bills)?S.bills:[];return S.bills}
function billToday(){const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())}
function billDay(s){const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)}
function billISO(d){return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())}
function billDaysLeft(due){return Math.round((billDay(due)-billToday())/864e5)}
function billNext(due,day){
 const[y,m]=due.split('-').map(Number),d=day||billDay(due).getDate();
 let ny=y,nm=m+1;if(nm>12){nm=1;ny++}
 const last=new Date(ny,nm,0).getDate();
 return billISO(new Date(ny,nm-1,Math.min(d,last)));
}
function billTag(left){
 if(left<0)return `<span class="tag d">Overdue ${-left} day${left===-1?'':'s'}</span>`;
 if(left===0)return '<span class="tag w">Due today</span>';
 return `<span class="tag w">Due in ${left} day${left===1?'':'s'}</span>`;
}

/* ---- Dashboard: clock and upcoming expense alert ---- */
let clockTimer=null;
function tickClock(){
 const d=$('#liveDate'),t=$('#liveTime');
 if(!d||!t){clearInterval(clockTimer);clockTimer=null;return}
 const n=new Date();
 d.textContent=n.toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
 t.textContent=n.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',second:'2-digit'});
}
function startClock(){clearInterval(clockTimer);tickClock();clockTimer=setInterval(tickClock,1000)}
function upcomingPanel(){
 if(!isRootAdmin())return '';
 const list=bills().map(b=>({...b,left:billDaysLeft(b.due)})).filter(b=>b.left<=7).sort((a,b)=>a.left-b.left);
 if(!list.length)return '<div class="panel upcoming-summary"><div class="summary-heading"><h3>Upcoming expenses</h3><span class="expense-empty">No expenses due in the next 7 days.</span></div></div>';
 return `<div class="panel"><h3>Upcoming expenses</h3>${list.length
  ?list.map(b=>`<div class="item"><div>${e(b.name)}<small>${e(b.category)} · due ${e(b.due)}${b.repeat==='Monthly'?' · monthly':''}</small></div><div style="display:flex;gap:10px;align-items:center"><b>${money(b.amount)}</b>${billTag(b.left)}</div></div>`).join('')
  :'<div class="empty">No expenses due in the next 7 days.</div>'}<p class="muted" style="margin-top:10px;font-size:13px">Add bills on the Expenses page.</p></div>`;
}

/* ---- Expenses page: scheduled bills ---- */
function billsPanel(){
 const list=bills().slice().sort((a,b)=>a.due<b.due?-1:1);
 return `<div class="panel bills-panel"><h3>Scheduled expenses</h3>
  <p class="muted" style="margin-bottom:12px">Bills with a known due date (rent, electricity, internet). They appear on the dashboard 7 days before they are due. Mark a bill paid to record it as an expense.</p>
  <div class="row"><label>Bill name<input id="billName" placeholder="e.g. Shop rent"></label><label>Category<select id="billCat">${EXPENSE_CATEGORIES.map(c=>`<option>${e(c)}</option>`).join('')}</select></label></div>
  <div class="row"><label>Amount (৳)<input id="billAmt" type="number" min="0" step="0.01" placeholder="0.00"></label><label>Due date<input id="billDue" type="date"></label></div>
  <div class="row"><label>Repeat<select id="billRepeat"><option>Monthly</option><option>One time</option></select></label><div></div></div>
  <div class="acts"><button class="btn" onclick="addBill()">Add scheduled expense</button></div>
  <div style="margin-top:14px">${list.length
   ?list.map(b=>`<div class="item"><div>${e(b.name)}<small>${e(b.category)} · due ${e(b.due)} · ${e(b.repeat)}</small></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${money(b.amount)}</b><button class="btn s" onclick="payBill('${e(b.id)}')">Mark paid</button><button class="btn x s" onclick="deleteBill('${e(b.id)}')">Delete</button></div></div>`).join('')
   :'<div class="empty">No scheduled expenses yet.</div>'}</div></div>`;
}
function addBill(){
 if(!requireCEO())return;
 const name=$('#billName').value.trim(),category=$('#billCat').value,amount=parseFloat($('#billAmt').value),due=$('#billDue').value,repeat=$('#billRepeat').value;
 if(!name){toast('Enter a name for the bill.');return}
 if(!(amount>0)){toast('Enter an amount above zero.');return}
 if(!due){toast('Choose a due date.');return}
 bills().push({id:uid(),name,category,amount:Math.round(amount*100)/100,due,day:billDay(due).getDate(),repeat,staff:actor(),t:safeDate()});
 addActivity('Scheduled expense added',`${name} · ${money(amount)}`);save();toast('Scheduled expense saved');expensesPage();
}
function payBill(id){
 if(!requireCEO())return;
 const b=bills().find(x=>x.id===id);if(!b)return;
 if(!confirm(`Mark "${b.name}" (${money(b.amount)}) as paid? It will be recorded as an expense today.`))return;
 S.expenses=Array.isArray(S.expenses)?S.expenses:[];
 S.expenses.push({id:uid(),date:billISO(billToday()),category:b.category,person:'',staffId:currentStaff?.id||'',desc:`${b.name} (scheduled)`,amount:b.amount,staff:actor(),t:safeDate()});
 if(b.repeat==='Monthly')b.due=billNext(b.due,b.day);
 else S.bills=bills().filter(x=>x.id!==id);
 addActivity('Scheduled expense paid',`${b.name} · ${money(b.amount)}`);save();toast('Recorded as an expense');expensesPage();
}
function deleteBill(id){
 if(!requireCEO())return;
 const b=bills().find(x=>x.id===id);if(!b)return;
 if(!confirm(`Delete the scheduled expense "${b.name}"?`))return;
 S.bills=bills().filter(x=>x.id!==id);
 addActivity('Scheduled expense deleted',b.name);save();expensesPage();
}

/* Wrap the dashboard and Expenses page once at startup, like installFeatures does. */
function installBills(){
 const baseDash=dash, baseExpenses=expensesPage;
 dash=function(){
  baseDash();
  const totals=$('#app').querySelector('.grid');
  if(totals)totals.insertAdjacentHTML('afterend',upcomingPanel());
  startClock();
 };
 startClock();
 expensesPage=function(){
  baseExpenses();
  if(isRootAdmin()&&$('#app').querySelector('.panel'))$('#app').insertAdjacentHTML('beforeend',billsPanel());
 };
}
