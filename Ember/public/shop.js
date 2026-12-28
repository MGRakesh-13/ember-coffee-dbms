'use strict'
const $ = selector => document.querySelector(selector)
const pos = document.body.classList.contains('pos')
const money = n => '₹' + n.toLocaleString('en-IN')
const safe = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths = {
  bag:'M4 7h16l1 14H3L4 7Zm4 2V6a4 4 0 0 1 8 0v3',
  arrow:'M3 12h18m-7-7 7 7-7 7', down:'M12 3v18m-7-7 7 7 7-7',
  plus:'M4 12h16M12 4v16', search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  close:'M5 5l14 14M5 19 19 5', remove:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  coffee:'M3 9h14v5a7 6 0 0 1-14 0ZM17 10h2a3 3 0 0 1 0 6h-2M6 2v3m4-3v3m4-3v3',
  iced:'M5 7h14l-2 14H7ZM4 7h16m-9 0 3-5h5M7 12h10',
  bake:'M3 18Q-1 7 6 9Q6 4 10 5Q12 2 15 5Q19 4 19 9Q25 8 21 18L15 15Q12 17 9 15ZM6 9l3 6m10-6-4 6m-5-10 1 9m4-9-2 9',
  grid:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  chart:'M4 3v17h17M9 15v-4m5 4V5m5 10V8',tick:'M4 12l5 5 11-11',
  store:'M3 10l2-7h14l2 7q-2 5-6 1-3 4-6 0-4 4-6-1Zm2 3v8h14v-8M10 21v-5h4v5'
}
const icon = name=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
const logo = '<a class="logo" href="/"><img src="assets/mark.svg" alt="">Ember Coffee</a>'
const bag = `<button class="bag" data-open>${icon('bag')}<span>${pos?'Order':'Bag'}</span> <b>0</b></button>`
const catalog = `<div id="filters"></div><div id="grid" aria-live="polite">Opening the menu…</div>`
const checkout = `<div class="titlebar"><h2>${pos?'Current order':'Your bag'}</h2><button class="close" aria-label="Close order">${icon('close')}</button></div>
  <div id="lines"></div>
  <form id="checkout">
    <div class="sum">Total <strong id="total">₹0</strong></div>
    <label>${pos?'Customer (optional)':'Sample pickup name'}<input name="customer" autocomplete="off" maxlength="80" ${pos?'placeholder="Walk-in"':'required pattern=".*\\S.*" placeholder="e.g. Guest 1"'}></label>
    ${pos?`<label>Payment method<select name="method"><option>Cash</option><option>Card</option><option>UPI</option><option value="Pickup">Hold for payment</option></select></label>`:''}
    <p id="warning" role="alert"></p>
    <button class="cta" id="submit" disabled>${pos?'Record payment':'Place pickup order'} ${icon('arrow')}</button>
    <small>${pos?'Demo mode · No money is transferred':'Demo pickup · Use a sample name and skip personal details.'}</small>
  </form>`
const home = `<header class="hero" id="home">
  <div class="scene"></div>
  <div class="bar">${logo}
    <nav><a href="#home">Home</a><a href="#menu">Menu</a><a href="#story">Our coffee</a></nav>
    <div class="tools"><details><summary>Staff <span>⌄</span></summary><div><a href="pos.html">Point of sale</a><a href="admin.html">Dashboard</a><a href="admin.html#employees">Employees</a></div></details>${bag}</div>
  </div>
  <div class="headline"><h1><span>Elevated</span> <span>Coffee</span></h1><a class="cta" href="#menu">Explore menu ${icon('down')}</a></div>
  <div class="base"><p>Small-batch roasts. Fresh pastries.<br>Order ahead and pick up at the bar.</p>
    <a href="#menu" class="special" hidden></a></div>
  </header>
  <main><section id="menu"><div class="sectionhead"><h2>The menu</h2><label class="search">${icon('search')}<input type="search" placeholder="Search the menu" aria-label="Search the menu"></label></div>${catalog}</section>
  <section id="story"><svg viewBox="0 0 1440 85" preserveAspectRatio="none" aria-hidden="true"><path d="M0 65Q260 -26 600 44T1200 32Q1320 -6 1440 4V85H0Z"/></svg>
    <h2>Our coffee</h2><div class="notes">
    <article>${icon('coffee')}<h3>House espresso</h3><p>Dark chocolate and toasted almond come through in a short, concentrated shot. Try it straight or softened with steamed milk.</p></article>
    <article>${icon('iced')}<h3>Slow cold brew</h3><p>A long, cool steep brings out a hint of caramel. We pour it over ice and leave the milk up to you.</p></article>
    <article>${icon('bake')}<h3>On the side</h3><p>Pair a flat white with a flaky butter croissant, or try a dark chocolate cookie with an Americano.</p></article>
    </div></section></main>
  <footer>${logo}<a href="pos.html">Point of sale</a><a href="admin.html">Dashboard</a><a href="#home">Back to top ↑</a></footer>
  <dialog id="drawer" aria-label="Your bag">${checkout}</dialog>`
const counter = `<header class="bar">${logo}
  <select aria-label="Service" id="table"><option value="">Takeaway</option>${Array.from({length:20},(_,i)=>`<option value="${i+1}">Table ${i+1}</option>`).join('')}</select>
  <label class="search">${icon('search')}<input type="search" aria-label="Search the menu" placeholder="Search menu…"></label>
  <a href="/" aria-label="Storefront">${icon('store')}<span>Storefront</span></a>
  <a href="admin.html" aria-label="Dashboard">${icon('chart')}<span>Dashboard</span></a><button data-logout>Log out</button>${bag}</header>
  <main><aside><h2>Categories</h2><div id="filters"></div></aside>
  <section><div class="sectionhead"><h1>All items</h1><span id="result"></span><a href="/admin.html#orders">Pending orders <b id="pending-count">–</b></a></div><div id="grid">Opening the menu…</div></section>
  <section id="ticket" aria-label="Current order">${checkout}</section></main><dialog id="drawer" aria-label="Current order"></dialog>`
$('#app').innerHTML=(pos?counter:home)+`<button id="floating" data-open hidden></button><div role="status" id="notice"></div><dialog id="receipt" aria-label="Order receipt"></dialog>`
const drawer=$('#drawer'), form=$('#checkout'), search=$('input[type=search]'), mobile=matchMedia('(max-width: 960px)')
let products=[], categories=[], category=0, timer, busy=false
const cart=new Map()
const cartKey=pos?'ember.counter.v1':'ember.bag.v1'
function saveCart(){
  try{
    const storage=pos?sessionStorage:localStorage
    if(cart.size)storage.setItem(cartKey,JSON.stringify(Array.from(cart.values(),p=>[p.id,p.quantity])))
    else storage.removeItem(cartKey)
  }catch{notice('Browser storage unavailable. Keep this tab open.')}
}

// Only identifiers and quantities survive reload. Rebuild from the latest menu.
function restoreCart(){
  let rows
  try{
    const raw=(pos?sessionStorage:localStorage).getItem(cartKey)
    rows=raw?JSON.parse(raw):[]
  }catch{
    rows=Array.from(cart.values(),p=>[p.id,p.quantity])
  }
  const menu=new Map(products.map(p=>[p.id,p]))
  cart.clear()
  let adjusted=false
  for(const row of Array.isArray(rows)?rows:[]){
    if(!Array.isArray(row)||!Number.isInteger(row[1])||row[1]<1)continue
    const [id,requested]=row
    const product=menu.get(id)
    const quantity=Math.min(requested,product?.stock||0,99)
    if(quantity!==requested)adjusted=true
    if(quantity)cart.set(id,{...product,quantity})
  }
  if(adjusted){
    saveCart()
    notice('Your order was adjusted to match available stock.')
  }
  renderOrder()
}
const count=()=>Array.from(cart.values()).reduce((sum,row)=>sum+row.quantity,0)
const total=()=>Array.from(cart.values()).reduce((sum,row)=>sum+row.price*row.quantity,0)

function moveTicket(){
  if(!pos)return
  if(mobile.matches)drawer.append($('#ticket'))
  else {drawer.close();$('main').append($('#ticket'))}
}
mobile.addEventListener('change',moveTicket)
moveTicket()
function notice(message){
  clearTimeout(timer)
  $('#notice').textContent=message
  timer=setTimeout(()=>$('#notice').textContent='',2400)
}
function renderMenu(){
  const query=search.value.trim().toLowerCase()
  const matching=products.filter(p=>(!category||category===p.category_id)&&
    `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(query))
  if(pos){
    $('h1').textContent=categories.find(c=>c.id===category)?.name||'All items'
    $('#result').textContent=`${matching.length} items`
  }
  $('#grid').innerHTML=matching.map((p,i)=>{
    const stock=p.stock===0?'Sold out':p.stock<=5?`${p.stock} left`:'In stock'
    return `<article style="--delay:${Math.min(i,6)*30}ms" class="product ${p.stock?'':'empty'}">
      <div class="photo"><img src="assets/${p.image}.webp" alt="">${pos||p.stock<=5?`<span class="${p.stock<=5?'low':''}">${stock}</span>`:''}</div>
      <div class="info"><${pos?'h2':'h3'}>${safe(p.name)}</${pos?'h2':'h3'}><p>${safe(p.description)}</p>
      <div class="price">${money(p.price)}<button aria-label="${p.stock?(pos?'Add':'Add to bag'):'Sold out'} · ${safe(p.name)}" data-add="${p.id}" ${!p.stock?'disabled':''}>${pos?'':p.stock?'Add to bag':'Sold out'}${icon('plus')}</button></div></div></article>`
  }).join('')||(query||category
    ? '<div><p>No items match your filters.</p><button type="button" id="clear-menu-filters">Show all items</button></div>'
    : '<p>No items on the menu yet.</p>')
}
let menuVersion=0
let menuSnapshot=''
async function load(background=false){
  const version=++menuVersion
  try{
    const response=await fetch('/api/menu',{cache:'no-store', headers:background?{'X-Ember-Background':'1'}:{}})
    if(version!==menuVersion)return false
    if(response.status===401){location.replace('/login.html?next='+encodeURIComponent(location.pathname));return}
    if(!response.ok)throw Error()
    const menu=await response.json()
    if(version!==menuVersion)return false
    const snapshot=JSON.stringify(menu)
    if(background&&snapshot===menuSnapshot)return
    menuSnapshot=snapshot
    ;({products,categories}=menu)
    restoreCart()
    $('#filters').innerHTML=[{id:0,name:'All items'},...categories].map(c=>`<button data-category="${c.id}" aria-pressed="${category===c.id}">${pos?icon(['grid','coffee','iced','bake'][c.id]||'coffee'):''}${safe(c.name)}</button>`).join('')
    if(!pos){
      const pick=products.filter(p=>p.stock>0).sort((a,b)=>a.id-b.id)[0]
      $('.special').hidden=!pick
      if(pick)$('.special').innerHTML=`<img alt="" src="assets/${pick.image}.webp"><span>Barista’s pick<strong>${safe(pick.name)} · ${money(pick.price)}</strong></span>${icon('arrow')}`
    }
    renderMenu()
  }catch{
    if(version!==menuVersion)return false
    if(background&&products.length){
      return false
    }
    menuSnapshot=''
    $('#grid').innerHTML='<p>Couldn’t load the menu. <button id="retry">Try again</button></p>'
    return false
  }
}
function renderOrder(){
  const n=count()
  $('.bag b').textContent=n
  $('#floating').innerHTML=`${icon('bag')} ${pos?'View order':'View bag'} (${n}) · ${money(total())}`
  $('#floating').hidden=!n
  $('#lines').innerHTML=Array.from(cart.values()).map(p=>`<div class="line">
    <img src="assets/${p.image}.webp" alt=""><b>${safe(p.name)}</b><strong>${money(p.quantity*p.price)}</strong>
    <div class="step"><button data-minus="${p.id}" aria-label="Decrease ${safe(p.name)}">−</button>${p.quantity}<button data-add="${p.id}" aria-label="Increase ${safe(p.name)}">+</button></div>
    <button class="remove" data-remove="${p.id}" aria-label="Remove ${safe(p.name)}">${icon('remove')}</button></div>`).join('')||
    `<div class="blank">${icon('bag')}<b>${pos?'Start an order':'Your bag is empty'}</b><p>Add a drink or pastry from the menu.</p></div>`
  $('#total').textContent=money(total())
  $('#submit').disabled=!n||busy
}
function adjust(id,delta){
  const p=products.find(item=>item.id===id)
  const quantity=(cart.get(id)?.quantity||0)+delta
  $('#warning').textContent=''
  if(delta>0&&(!p||quantity>Math.min(p.stock,99))){
    const msg=p?`Limit of ${Math.min(p.stock,99)} for ${p.name}.`:'Item unavailable.'
    if(drawer.open||pos)$('#warning').textContent=msg
    if(!drawer.open)notice(msg)
    return
  }
  if(quantity>0)cart.set(id,{...(cart.get(id)||p),quantity})
  else cart.delete(id)
  saveCart()
  renderOrder()
  if(delta>0&&!drawer.open&&!pos)notice(`${p.name} added`)
}
search.oninput=renderMenu
document.addEventListener('click',e=>{
  const details=$('details')
  if(details&&!details.contains(e.target))details.open=false
  const btn=e.target.closest('button')
  if(!btn||busy)return
  const d=btn.dataset
  if('logout' in d){
    fetch('/api/payroll/lock',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
      .then(r=>{if(!r.ok)throw Error();cart.clear();saveCart();location.replace('/')})
      .catch(()=>notice('Could not log out. Please retry.'))
    return
  }
  if('category'in d){
    category=Number(d.category)
    for(const b of $('#filters').children)b.setAttribute('aria-pressed',b===btn)
    renderMenu()
  }
  if(btn.id==='clear-menu-filters'){
    category=0
    search.value=''
    const all=$('#filters [data-category="0"]')
    for(const b of $('#filters').children)b.setAttribute('aria-pressed',b===all)
    all?.focus()
    renderMenu()
  }
  if('open'in d)drawer.showModal()
  if(btn.classList.contains('close'))drawer.close()
  if(btn.id==='retry')load()
  if(d.add||d.minus||d.remove){
    const line=btn.closest('.line')
    adjust(Number(d.add||d.minus||d.remove),d.add?1:d.minus?-1:-100)
    if(line)($(d.add?`#lines [data-add="${d.add}"]`:`#lines [data-minus="${d.minus}"]`)||$('#lines button')||form.elements.customer).focus()
  }
})
if(pos)form.elements.method.onchange=()=>$('#submit').innerHTML=(form.elements.method.value==='Pickup'?'Hold order':'Record payment')+icon('arrow')
form.onsubmit=async e=>{
  e.preventDefault()
  if(busy||!cart.size)return
  const data=Object.fromEntries(new FormData(form))
  data.table_no=pos?Number($('#table').value)||null:null
  data.method=data.method||'Pickup'
  data.items=Array.from(cart.values(),p=>({product_id:p.id,quantity:p.quantity,price:p.price}))
  busy=true
  $('#submit').disabled=true
  try{
    const response=await fetch(pos?'/api/orders':'/api/pickup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    if(pos&&response.status===401){location.replace('/login.html?next=/pos.html');return}
    const order=await response.json()
    if(!response.ok){
      await load()
      throw Error(order.error+' Review your updated order.')
    }
    cart.clear()
    saveCart()
    try{localStorage.setItem('ember.menu.changed',String(Date.now()))}catch{}
    drawer.close()
    const pending=order.status==='Pending'
    $('#receipt').innerHTML=`<div class="check">${icon('tick')}</div><h2>${pending?'Order reserved':'Payment recorded'}</h2>
      <p>Order #${order.id} · ${order.table_no?'Table '+order.table_no:'Takeaway'}</p>
      ${order.items.map(i=>`<div class="sum">${i.quantity} × ${safe(i.name)}<b>${money(i.quantity*i.price)}</b></div>`).join('')}
      <div class="sum"><b>Total</b><strong>${money(order.total)}</strong></div>
      <p>${pending?'Give your order number at the counter and pay on collection.':safe(order.method)+' · Demo receipt'}</p>
      <form method="dialog"><button class="cta">Done</button></form>`
    $('#receipt').showModal()
    form.reset()
    if(pos){$('#table').value='';form.elements.method.onchange()}
    $('#warning').textContent=''
    await load()
  }catch(error){$('#warning').textContent=error.message}
  finally{busy=false;renderOrder()}
}
renderOrder()
load()
window.addEventListener('pageshow',e=>{if(e.persisted)load()})
window.addEventListener('storage',e=>{
  if(!pos&&e.key===cartKey&&!busy&&products.length)restoreCart()
})
window.watchShop?.(() => busy ? false : load(true), data => {
  if(!pos)return
  if(data.pending===null){
    location.replace('/login.html?next=/pos.html')
    return
  }
  if(Number.isSafeInteger(data.pending))$('#pending-count').textContent=String(data.pending)
})
