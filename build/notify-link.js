// Adds two things to the dashboard header (loaded for every logged-in user):
//   1) a notification bell (messages from the admin + developer actions such as "bot stopped")
//   2) a Logout button -> goes back to the start page (sign in / create account)
// It is injected into /index.html by main.js, same way as admin-link.js and leader-link.js.
(() => {
  const getCookie = n => (document.cookie.split('; ').find(c => c.startsWith(n + '=')) || '').split('=')[1]
  const isAr = () => document.documentElement.dir === 'rtl' || /^ar/i.test(document.documentElement.lang)
  const T = {
    notifications: ['Notifications', 'الإشعارات'],
    markAll: ['Mark all as read', 'تعليم الكل كمقروء'],
    empty: ['No notifications yet', 'لا توجد إشعارات حتى الآن'],
    logout: ['Logout', 'تسجيل الخروج'],
    confirm: ['Log out and go back to the sign-in page?', 'هل تريد تسجيل الخروج والعودة لصفحة الدخول؟'],
    now: ['just now', 'الآن']
  }
  const t = k => T[k][isAr() ? 1 : 0]

  const KIND_ICON = {
    'admin': '📢', 'bot-stopped': '⏹️', 'bot-started': '▶️', 'bot-restarted': '🔄',
    'all-stopped': '⏹️', 'all-started': '▶️', 'account-deleted': '🗑️', 'role': '👑', 'system': 'ℹ️'
  }

  // ---------- styles ----------
  const css = document.createElement('style')
  css.textContent = `
  #eagles-notify{display:inline-flex;align-items:center;gap:8px;margin-inline-start:auto}
  #eagles-notify.floating{position:fixed;top:12px;inset-inline-end:12px;z-index:1300;background:rgba(10,13,26,.92);padding:6px 8px;border-radius:14px;border:1px solid rgba(255,255,255,.1);backdrop-filter:blur(10px)}
  .en-btn{position:relative;display:inline-flex;align-items:center;gap:6px;height:38px;min-width:38px;padding:0 10px;justify-content:center;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:transparent;color:#e8ebff;font:600 13px system-ui,'Segoe UI',Tahoma,Arial,sans-serif;cursor:pointer;transition:background .15s,border-color .15s}
  .en-btn:hover{background:rgba(124,140,255,.16);border-color:#7c8cff}
  .en-btn svg{width:19px;height:19px;flex:none}
  .en-badge{position:absolute;top:-6px;inset-inline-end:-6px;min-width:19px;height:19px;padding:0 5px;border-radius:999px;background:#f87171;color:#2a0a0a;font:800 11px/19px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #0a0d1a}
  .en-badge[hidden]{display:none}
  @keyframes enShake{0%,100%{transform:rotate(0)}20%{transform:rotate(14deg)}40%{transform:rotate(-12deg)}60%{transform:rotate(8deg)}80%{transform:rotate(-6deg)}}
  .en-btn.ring svg{animation:enShake .7s ease 2;transform-origin:50% 10%}
  @media (max-width:640px){.en-btn .en-label{display:none}}
  #en-panel{position:fixed;z-index:1400;width:min(380px,calc(100vw - 16px));max-height:min(70vh,520px);display:flex;flex-direction:column;background:#141833;color:#e8ebff;border:1px solid #232a52;border-radius:16px;box-shadow:0 18px 48px rgba(0,0,0,.55);font-family:system-ui,'Segoe UI',Tahoma,Arial,sans-serif;overflow:hidden}
  #en-panel[hidden]{display:none}
  .en-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid #232a52;font-weight:800;font-size:14px}
  .en-head button{background:none;border:0;color:#7c8cff;font:600 12px system-ui,sans-serif;cursor:pointer;padding:4px}
  .en-list{overflow-y:auto;padding:6px}
  .en-item{display:flex;gap:10px;padding:10px;border-radius:12px}
  .en-item.unread{background:rgba(124,140,255,.12)}
  .en-item + .en-item{margin-top:2px}
  .en-ico{font-size:20px;line-height:1.2;flex:none}
  .en-body{min-width:0;flex:1}
  .en-title{font-weight:700;font-size:13.5px}
  .en-text{color:#c3c9f0;font-size:13px;margin-top:2px;white-space:pre-wrap;word-break:break-word}
  .en-time{color:#8b93c4;font-size:11.5px;margin-top:4px}
  .en-empty{color:#8b93c4;text-align:center;padding:28px 10px;font-size:13px}
  #en-toast{position:fixed;bottom:18px;inset-inline-end:18px;z-index:1500;max-width:min(340px,calc(100vw - 36px));background:#141833;color:#e8ebff;border:1px solid #7c8cff;border-radius:14px;padding:12px 14px;box-shadow:0 12px 34px rgba(0,0,0,.5);font:13px system-ui,'Segoe UI',Tahoma,Arial,sans-serif;cursor:pointer}
  #en-toast[hidden]{display:none}
  #en-toast b{display:block;margin-bottom:2px}
  `
  document.head.append(css)

  // ---------- helpers ----------
  const ns = 'http://www.w3.org/2000/svg'
  const icon = paths => {
    const s = document.createElementNS(ns, 'svg')
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor')
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round')
    paths.forEach(d => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p) })
    return s
  }
  const bellIcon = () => icon(['M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'])
  const logoutIcon = () => icon(['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'])
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); kids.flat().forEach(k => e.append(k)); return e }

  const ago = ms => {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
    if (s < 45) return t('now')
    const rtf = new Intl.RelativeTimeFormat(isAr() ? 'ar' : 'en', { numeric: 'auto' })
    if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute')
    if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour')
    return rtf.format(-Math.round(s / 86400), 'day')
  }

  async function api(action) {
    const uuid = getCookie('uuid')
    if (!uuid) return null
    try {
      const r = await fetch('/notify-api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uuid, action }) })
      if (r.status === 403) return { r: 2 }
      return await r.json()
    } catch { return null }
  }

  // ---------- state ----------
  let box = null, bell = null, badge = null, outBtn = null, panel = null, listEl = null, toast = null
  let items = [], unread = 0, lastTopId = null, firstLoad = true, queued = false, toastTimer = null
  const startedAt = Date.now()

  function logout() {
    if (!confirm(t('confirm'))) return
    // remove the saved login (uuid) in every way it could have been saved, then go to the start page
    const past = 'max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT'
    const dir = location.pathname.replace(/[^/]*$/, '')
    ;['/', dir].forEach(p => { document.cookie = `uuid=; ${past}; path=${p}` })
    document.cookie = `uuid=; ${past}`
    try { sessionStorage.removeItem('adminUuid') } catch { }
    location.replace('/signin.html')
  }

  function build() {
    badge = el('span', { className: 'en-badge', hidden: true })
    bell = el('button', { className: 'en-btn', type: 'button', title: t('notifications'), ariaLabel: t('notifications') }, bellIcon(), badge)
    bell.addEventListener('click', e => { e.stopPropagation(); togglePanel() })

    outBtn = el('button', { className: 'en-btn', type: 'button', title: t('logout'), ariaLabel: t('logout') },
      logoutIcon(), el('span', { className: 'en-label', textContent: t('logout') }))
    outBtn.addEventListener('click', logout)

    box = el('div', { id: 'eagles-notify' }, bell, outBtn)

    panel = el('div', { id: 'en-panel', hidden: true })
    const markAll = el('button', { type: 'button', textContent: t('markAll') })
    markAll.addEventListener('click', markRead)
    listEl = el('div', { className: 'en-list' })
    panel.append(el('div', { className: 'en-head' }, el('span', { textContent: t('notifications') }), markAll), listEl)
    document.body.append(panel)

    toast = el('div', { id: 'en-toast', hidden: true })
    toast.addEventListener('click', () => { toast.hidden = true; openPanel() })
    document.body.append(toast)

    document.addEventListener('click', e => { if (!panel.hidden && !panel.contains(e.target) && !bell.contains(e.target)) closePanel() })
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel() })
    window.addEventListener('resize', () => { if (!panel.hidden) placePanel() })
  }

  function placePanel() {
    const r = bell.getBoundingClientRect()
    const w = Math.min(380, window.innerWidth - 16)
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)
    panel.style.left = left + 'px'
    panel.style.top = Math.min(r.bottom + 8, window.innerHeight - 120) + 'px'
  }

  function render() {
    badge.hidden = unread <= 0
    badge.textContent = unread > 99 ? '99+' : String(unread)
    listEl.replaceChildren()
    if (!items.length) { listEl.append(el('div', { className: 'en-empty', textContent: t('empty') })); return }
    items.forEach(n => {
      listEl.append(el('div', { className: 'en-item' + (n.unread ? ' unread' : '') },
        el('div', { className: 'en-ico', textContent: KIND_ICON[n.kind] || KIND_ICON.system }),
        el('div', { className: 'en-body' },
          el('div', { className: 'en-title', textContent: n.title }),
          el('div', { className: 'en-text', textContent: n.body }),
          el('div', { className: 'en-time', textContent: ago(n.createdAt) }))))
    })
  }

  async function markRead() {
    unread = 0
    badge.hidden = true
    await api('markRead')
    items = items.map(n => ({ ...n, unread: false }))
    if (!panel.hidden) render()
  }

  function openPanel() { placePanel(); panel.hidden = false; render(); if (unread > 0) setTimeout(() => { if (!panel.hidden) markRead() }, 1500) }
  function closePanel() { if (panel) panel.hidden = true }
  function togglePanel() { panel.hidden ? openPanel() : closePanel() }

  function showToast(n) {
    toast.replaceChildren(el('b', { textContent: (KIND_ICON[n.kind] || KIND_ICON.system) + ' ' + n.title }), el('span', { textContent: n.body.length > 140 ? n.body.slice(0, 140) + '…' : n.body }))
    toast.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.hidden = true }, 8000)
  }

  async function refresh() {
    if (!box || document.hidden) return
    const j = await api('list')
    if (!j) return
    if (j.r === 2) { box.remove(); return } // not logged in (anymore)
    if (j.r !== 0) return
    const prevTop = lastTopId
    items = j.items; unread = j.unread
    lastTopId = items.length ? items[0].id : 0
    // a NEW unread notification arrived while the page is open -> ring the bell + small popup
    if (!firstLoad && lastTopId > (prevTop ?? 0) && unread > 0 && panel.hidden) {
      bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring')
      const newest = items.find(n => n.unread)
      if (newest) showToast(newest)
    }
    firstLoad = false
    render()
  }

  // ---------- put the controls inside the dashboard header ----------
  function place() {
    queued = false
    if (!getCookie('uuid')) { box?.remove(); return }
    if (!box) { build(); refresh() }
    const toolbar = document.querySelector('.MuiAppBar-root .MuiToolbar-root') || document.querySelector('header .MuiToolbar-root')
    if (toolbar) {
      if (box.parentElement !== toolbar) { box.classList.remove('floating'); toolbar.append(box) }
    } else if (Date.now() - startedAt > 6000 && !document.contains(box)) {
      box.classList.add('floating'); document.body.append(box) // header not found: show it in the corner instead
    }
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(place) } }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true })
  setInterval(() => { schedule(); refresh() }, 15000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
  schedule()
})()
