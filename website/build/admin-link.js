// Adds an "Admin" tab next to "Logs" in the dashboard header.
// It appears ONLY for accounts that are admins (checked by the server).
(() => {
  const NAMES = ['logs', 'السجل', 'السجلات', 'سجل']
  const getCookie = n => (document.cookie.split('; ').find(c => c.startsWith(n + '=')) || '').split('=')[1]
  const label = () => (document.documentElement.dir === 'rtl' || /^ar/i.test(document.documentElement.lang)) ? 'الأدمن' : 'Admin'
  const go = e => { e.preventDefault(); e.stopPropagation(); location.href = '/admin.html' }

  let isAdmin = false, lastUuid = null, node = null, fallback = null, queued = false
  const startedAt = Date.now()

  const findLogsTab = () => {
    const all = [...document.querySelectorAll('a,button,[role="tab"],li,div,span')]
    return all.find(e => {
      const t = (e.textContent || '').trim().toLowerCase()
      if (!NAMES.includes(t)) return false
      const p = e.parentElement
      if (p && NAMES.includes((p.textContent || '').trim().toLowerCase())) return false // not the outermost
      return e.getBoundingClientRect().top < 160
    })
  }

  const adminIcon = old => {
    const ns = 'http://www.w3.org/2000/svg'
    const s = document.createElementNS(ns, 'svg')
    for (const a of old.attributes) if (a.name !== 'viewBox') s.setAttribute(a.name, a.value)
    s.setAttribute('viewBox', '0 0 24 24')
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor')
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round')
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z')
    s.append(p)
    return s
  }

  const build = logs => {
    const n = logs.cloneNode(true)
    n.setAttribute('data-eagles-admin', '1')
    n.removeAttribute('id')
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
    let t
    while ((t = walker.nextNode())) if (t.nodeValue.trim()) { t.nodeValue = label(); break }
    if (n.tagName === 'A') n.setAttribute('href', '/admin.html')
    n.querySelectorAll('a').forEach(a => a.setAttribute('href', '/admin.html'))
    const svg = n.querySelector('svg')
    if (svg) svg.replaceWith(adminIcon(svg))
    n.style.cursor = 'pointer'
    n.addEventListener('click', go, true)
    return n
  }

  const addFallback = () => {
    if (fallback && document.contains(fallback)) return
    fallback = document.createElement('a')
    fallback.href = '/admin.html'
    fallback.textContent = label()
    fallback.style.cssText = 'position:fixed;bottom:18px;left:18px;z-index:99999;background:#7c8cff;color:#0a0d1a;font:700 13px system-ui,sans-serif;padding:10px 16px;border-radius:12px;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.4)'
    document.body.append(fallback)
  }

  const place = () => {
    queued = false
    if (!isAdmin) return
    if (node && document.contains(node)) return
    const logs = findLogsTab()
    if (logs) {
      if (fallback) { fallback.remove(); fallback = null }
      node = build(logs)
      logs.after(node)
    } else if (Date.now() - startedAt > 8000) addFallback()
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(place) } }

  const remove = () => { node?.remove(); node = null; fallback?.remove(); fallback = null }

  async function check() {
    const u = getCookie('uuid')
    if (u === lastUuid) return
    lastUuid = u; isAdmin = false; remove()
    if (!u) return
    try {
      const r = await fetch('/admin-api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uuid: u, action: 'me' }) })
      const j = await r.json()
      isAdmin = j.r === 0
    } catch { /* not admin / offline */ }
    schedule()
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(() => { check(); schedule() }, 2000)
  check()
})()
