// On Vercel the HTML is static. Check the server session before rendering staff UI.
(async function openStaffPage() {
  const destination = location.pathname + location.hash
  const signIn = () => location.replace('/login.html?next=' + encodeURIComponent(destination))
  try {
    const res = await fetch('/api/session', {cache:'no-store'})
    if (res.status === 401) return signIn()
    if (!res.ok) throw Error()
    const scripts = location.pathname === '/pos.html' ? ['shop.js'] : ['admin.js','payroll.js']
    for (const src of scripts) {
      await new Promise((resolve,reject) => {
        const script = document.createElement('script')
        script.src = '/' + src
        script.onload = resolve
        script.onerror = reject
        document.head.append(script)
      })
    }
    addEventListener('pageshow', e => { if (e.persisted) location.reload() })
    addEventListener('pagehide', () => { document.body.hidden = true })
  } catch {
    document.body.textContent = 'Could not open the staff section. Please refresh and try again.'
  }
  document.body.hidden = false
})()
