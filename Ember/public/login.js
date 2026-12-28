const get=id=>document.getElementById(id)
const submit=document.querySelector('button[type=submit]')
let filledAt=0,shared=false
async function fillDemo(){
  submit.disabled=true
  try{
    const response=await fetch('/api/demo-login',{cache:'no-store'})
    if(!response.ok)throw Error()
    const data=await response.json()
    get('username').value=data.username
    shared=Boolean(data.staffPasswordRequired)
    get('hint').textContent=shared?'Enter your private staff password.':'Demo credentials are filled in for you.'
    if(!shared)get('password').value=data.password
    filledAt=Date.now()
    return true
  }catch{
    get('error').textContent='Cannot load the demo account. Check your connection and reload.'
    return false
  }finally{submit.disabled=false}
}
const target=get('destination')
const next=new URLSearchParams(location.search).get('next')||'/'
const path=next+(next.includes('#')?'':location.hash)
if(path==='/'||path==='/index.html'){
  // Previously shared links pointed directly at login.html.
  document.body.hidden=true
  location.replace('/')
}else{
  if([...target.options].some(o=>o.value===path))target.value=path
  fillDemo()
}
get('show').onclick=()=>{
  const visible=get('password').type==='text'
  get('password').type=visible?'password':'text'
  get('show').textContent=visible?'Show':'Hide'
}
document.querySelector('form').onsubmit=async event=>{
  event.preventDefault()
  const button=event.submitter||document.querySelector('button[type=submit]')
  button.disabled=true
  get('error').textContent=''
  try{
    if(!shared && Date.now()-filledAt>30000 && !await fillDemo())return
    button.disabled=true
    const response=await fetch('/api/payroll/unlock',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:get('username').value,password:get('password').value})})
    if(response.ok){location.replace(target.value);return}
    get('error').textContent=(await response.json()).error||'Please check both fields.'
    if(!shared)await fillDemo()
  }catch{get('error').textContent='Cannot connect. Please reload and try again.'}
  button.disabled=false
}
