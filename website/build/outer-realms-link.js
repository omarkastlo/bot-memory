// Adds an "Outer Realms" tab to the dashboard header (after Logs / Admin / Leader) for every logged-in user.
// Same technique as admin-link.js: the tab is cloned from the Logs tab so it matches the theme.
(() => {
  const NAMES = ['logs', 'السجل', 'السجلات', 'سجل']
  const getCookie = n => (document.cookie.split('; ').find(c => c.startsWith(n + '=')) || '').split('=')[1]
  const label = () => (document.documentElement.dir === 'rtl' || /^ar/i.test(document.documentElement.lang)) ? 'الممالك الخارجية' : 'Outer Realms'
  const go = e => { e.preventDefault(); e.stopPropagation(); location.href = '/outer-realms.html' }

  let node = null, queued = false

  const findLogsTab = () => {
    const all = [...document.querySelectorAll('a,button,[role="tab"],li,div,span')]
    return all.find(e => {
      if (e.hasAttribute('data-eagles-leader') || e.hasAttribute('data-eagles-defense') || e.hasAttribute('data-eagles-outer')) return false
      const t = (e.textContent || '').trim().toLowerCase()
      if (!NAMES.includes(t)) return false
      const p = e.parentElement
      if (p && NAMES.includes((p.textContent || '').trim().toLowerCase())) return false // not the outermost
      return e.getBoundingClientRect().top < 160
    })
  }

  // shield icon
  const shieldIcon = old => {
    const ns = 'http://www.w3.org/2000/svg'
    const s = document.createElementNS(ns, 'svg')
    for (const a of old.attributes) if (a.name !== 'viewBox') s.setAttribute(a.name, a.value)
    s.setAttribute('viewBox', '0 0 24 24')
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor')
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round')
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z')
    s.append(p)
    return s
  }

  const build = logs => {
    const n = logs.cloneNode(true)
    n.removeAttribute('data-eagles-admin')
    n.removeAttribute('data-eagles-leader')
    n.removeAttribute('data-eagles-defense')
    n.setAttribute('data-eagles-outer', '1')
    n.removeAttribute('id')
    n.classList.remove('Mui-selected')
    n.setAttribute('aria-selected', 'false')
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
    let t
    while ((t = walker.nextNode())) if (t.nodeValue.trim()) { t.nodeValue = label(); break }
    if (n.tagName === 'A') n.setAttribute('href', '/outer-realms.html')
    n.querySelectorAll('a').forEach(a => a.setAttribute('href', '/outer-realms.html'))
    const svg = n.querySelector('svg')
    if (svg) svg.replaceWith(shieldIcon(svg))
    n.style.cursor = 'pointer'
    n.addEventListener('click', go, true)
    return n
  }

  const place = () => {
    queued = false
    if (!getCookie('uuid')) { node?.remove(); node = null; return }

    // order: Accounts, Logs, Admin (admins only), Leader, Outer Realms
    const anchor = document.querySelector('[data-eagles-defense="1"]') || document.querySelector('[data-eagles-leader="1"]') || document.querySelector('[data-eagles-admin="1"]') || findLogsTab()
    if (!anchor) return

    if (node && document.contains(node)) {
      if (anchor.nextElementSibling !== node) anchor.after(node) // leader/admin tab showed up later
      return
    }
    node = build(findLogsTab() || anchor)
    anchor.after(node)
  }

  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(place) } }
  // the page is for admins only: ask the server first
  fetch('/outer-realms-api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uuid: getCookie('uuid'), action: 'state' }) })
    .then(r => r.json()).catch(() => ({}))
    .then(res => {
      if (res.r !== 0) return
      new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true })
      setInterval(schedule, 2000)
      schedule()
    })
})()
