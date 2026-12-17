// Adds a "Leader" tab to the dashboard header (after Logs / Admin) for every logged-in user.
// Same technique as admin-link.js: the tab is cloned from the Logs tab so it matches the theme.
(() => {
  const NAMES = ['logs', 'السجل', 'السجلات', 'سجل']
  const getCookie = n => (document.cookie.split('; ').find(c => c.startsWith(n + '=')) || '').split('=')[1]
  const label = () => (document.documentElement.dir === 'rtl' || /^ar/i.test(document.documentElement.lang)) ? 'ليدر' : 'Leader'
  const go = e => { e.preventDefault(); e.stopPropagation(); location.href = '/leader.html' }

  let node = null, queued = false

  const findLogsTab = () => {
    const all = [...document.querySelectorAll('a,button,[role="tab"],li,div,span')]
    return all.find(e => {
      if (e.hasAttribute('data-eagles-leader')) return false
      const t = (e.textContent || '').trim().toLowerCase()
      if (!NAMES.includes(t)) return false
      const p = e.parentElement
      if (p && NAMES.includes((p.textContent || '').trim().toLowerCase())) return false // not the outermost
      return e.getBoundingClientRect().top < 160
    })
  }

  // crown icon
  const crownIcon = old => {
    const ns = 'http://www.w3.org/2000/svg'
    const s = document.createElementNS(ns, 'svg')
    for (const a of old.attributes) if (a.name !== 'viewBox') s.setAttribute(a.name, a.value)
    s.setAttribute('viewBox', '0 0 24 24')
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor')
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round')
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z')
    s.append(p)
    return s
  }

  const build = logs => {
    const n = logs.cloneNode(true)
    n.removeAttribute('data-eagles-admin')
    n.setAttribute('data-eagles-leader', '1')
    n.removeAttribute('id')
    n.classList.remove('Mui-selected')
    n.setAttribute('aria-selected', 'false')
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
    let t
    while ((t = walker.nextNode())) if (t.nodeValue.trim()) { t.nodeValue = label(); break }
    if (n.tagName === 'A') n.setAttribute('href', '/leader.html')
    n.querySelectorAll('a').forEach(a => a.setAttribute('href', '/leader.html'))
    const svg = n.querySelector('svg')
    if (svg) svg.replaceWith(crownIcon(svg))
    n.style.cursor = 'pointer'
    n.addEventListener('click', go, true)
    return n
  }

  const place = () => {
    queued = false
    if (!getCookie('uuid')) { node?.remove(); node = null; return }

    // order: Accounts, Logs, Admin (admins only), Leader
    const admin = document.querySelector('[data-eagles-admin="1"]')
    const anchor = admin || findLogsTab()
    if (!anchor) return

    if (node && document.contains(node)) {
      if (anchor.nextElementSibling !== node) anchor.after(node) // admin tab showed up later
      return
    }
    node = build(findLogsTab() || anchor)
    anchor.after(node)
  }

  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(place) } }
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(schedule, 2000)
  schedule()
})()
