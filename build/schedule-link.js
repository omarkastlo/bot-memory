// Adds a ⚙ button next to "Start all" / "Stop all" in the dashboard.
// It opens the Rest / Work settings: rest time = stop ALL my accounts, work time = start ALL my accounts.
// Injected into /index.html by main.js (same way as notify-link.js). Server side: schedule.js (/schedule-api).
(() => {
  const getCookie = n => (document.cookie.split('; ').find(c => c.startsWith(n + '=')) || '').split('=')[1]
  const isAr = () => document.documentElement.dir === 'rtl' || /^ar/i.test(document.documentElement.lang)
  const T = {
    title: ['Rest / Work schedule', 'نظام الراحة والعمل'],
    enable: ['Enable schedule', 'تفعيل النظام'],
    modeLbl: ['Mode', 'نوع النظام'],
    modeTimes: ['Fixed daily times', 'أوقات ثابتة كل يوم'],
    modeCycle: ['Repeat: work for X, then rest for Y', 'تكرار: شغل مدة ثم راحة مدة'],
    workH: ['Work duration (hours, e.g. 1 or 2)', 'مدة العمل (بالساعات، مثلًا 1 أو 2)'],
    restM: ['Rest duration (minutes, e.g. 30)', 'مدة الراحة (بالدقائق، مثلًا 30)'],
    left: ['changes in', 'يتغيّر بعد'],
    min: ['min', 'دقيقة'],
    badDur: ['Enter valid durations.', 'اكتب مدد صحيحة.'],
    hintCycle: ['The cycle starts the moment you save, with a work period (all accounts start now).', 'الدورة بتبدأ لحظة الحفظ بفترة عمل (كل الحسابات بتشتغل فورًا).'],
    exTitle: ['Excluded accounts (never stopped or started by the schedule)', 'حسابات مستثناة (ما تتأثرش ولا تقف ولا تشتغل بالنظام)'],
    exNone: ['No accounts found.', 'مفيش حسابات.'],
    rest: ['Rest time (stops ALL accounts)', 'وقت الراحة (يقفل كل الحسابات)'],
    work: ['Work time (starts ALL accounts)', 'وقت العمل (يشغّل كل الحسابات)'],
    now: ['Your current time', 'وقتك الحالي'],
    mode: ['Current mode', 'الوضع الحالي'],
    off: ['schedule off', 'النظام متوقف'],
    restW: ['rest', 'راحة'], workW: ['work', 'عمل'],
    hint: ['Times are in your own timezone. When you save, the current mode is applied immediately.',
           'الأوقات بتوقيتك أنت. لما تحفظ بيتنفذ الوضع الحالي فورًا.'],
    save: ['Save', 'حفظ'], close: ['Close', 'إغلاق'],
    saved: ['Saved.', 'تم الحفظ.'],
    same: ['Rest and work times must be different.', 'وقت الراحة ووقت العمل لازم يكونوا مختلفين.'],
    err: ['Could not reach the server.', 'تعذّر الاتصال بالسيرفر.'],
    tip: ['Rest / Work settings', 'إعدادات الراحة والعمل']
  }
  const t = k => T[k][isAr() ? 1 : 0]
  const START_LABELS = ['start all', 'تشغيل الكل']
  const MARK = 'data-eagles-sched'

  const css = document.createElement('style')
  css.textContent = `
  .es-gear{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:transparent;color:inherit;font-size:19px;line-height:1;cursor:pointer;transition:background .15s,border-color .15s}
  .es-gear:hover{background:rgba(124,140,255,.18);border-color:#7c8cff}
  #es-back{position:fixed;inset:0;z-index:1600;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:12px}
  #es-back[hidden]{display:none}
  #es-box{width:min(420px,100%);background:#141833;color:#e8ebff;border:1px solid #232a52;border-radius:18px;padding:20px;box-shadow:0 18px 48px rgba(0,0,0,.55);font-family:system-ui,'Segoe UI',Tahoma,Arial,sans-serif;display:flex;flex-direction:column;gap:12px}
  #es-box h3{margin:0;font-size:17px}
  #es-box label.f{display:flex;flex-direction:column;gap:6px;font-size:13px;color:#a9b0dc}
  #es-box label.c{display:flex;align-items:center;gap:8px;font-size:14px}
  #es-box input[type=time]{background:#0b1030;border:1px solid #232a52;color:#e8ebff;border-radius:10px;padding:9px 12px;font-size:16px;color-scheme:dark}
  #es-box .g{display:flex;flex-direction:column;gap:12px}
  #es-box select,#es-box input[type=number]{background:#0b1030;border:1px solid #232a52;color:#e8ebff;border-radius:10px;padding:9px 12px;font-size:15px;color-scheme:dark}
  #es-box .ex{display:flex;flex-direction:column;gap:6px;max-height:150px;overflow:auto;border:1px solid #232a52;border-radius:10px;padding:8px 10px;background:#0b1030}
  #es-box small{color:#8b93c4;font-size:12px}
  #es-msg{min-height:18px;font-size:13px;color:#f87171}
  #es-msg.ok{color:#34d399}
  #es-box .row{display:flex;gap:10px}
  #es-box button{border:0;border-radius:10px;padding:9px 16px;font-weight:700;font-size:14px;cursor:pointer;background:#7c8cff;color:#0a0d1a}
  #es-box button.ghost{background:transparent;color:#e8ebff;border:1px solid #232a52}
  `
  document.head.append(css)

  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); kids.flat().forEach(k => e.append(k)); return e }

  async function api(action, extra = {}) {
    const uuid = getCookie('uuid')
    if (!uuid) return null
    try {
      const r = await fetch('/schedule-api', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uuid, action, tz: new Date().getTimezoneOffset(), ...extra }) })
      return await r.json()
    } catch { return null }
  }

  // ---------- dialog ----------
  let exBox, exList = [], back, chk, restIn, workIn, info, msg, modeSel, workHIn, restMIn, timesBox, cycleBox, hintEl
  function build() {
    chk = el('input', { type: 'checkbox' })
    restIn = el('input', { type: 'time', required: true })
    workIn = el('input', { type: 'time', required: true })
    info = el('small'); msg = el('div', { id: 'es-msg' })
    modeSel = el('select', {}, el('option', { value: 'times', textContent: t('modeTimes') }), el('option', { value: 'cycle', textContent: t('modeCycle') }))
    workHIn = el('input', { type: 'number', min: '0.25', max: '24', step: '0.25', value: '2' })
    restMIn = el('input', { type: 'number', min: '1', max: '720', step: '1', value: '30' })
    timesBox = el('div', { className: 'g' },
      el('label', { className: 'f' }, t('rest'), restIn),
      el('label', { className: 'f' }, t('work'), workIn))
    cycleBox = el('div', { className: 'g' },
      el('label', { className: 'f' }, t('workH'), workHIn),
      el('label', { className: 'f' }, t('restM'), restMIn))
    hintEl = el('small')
    exBox = el('div', { className: 'ex' })
    modeSel.onchange = syncMode
    const form = el('form', { id: 'es-box' },
      el('h3', { textContent: '⚙ ' + t('title') }),
      el('label', { className: 'c' }, chk, t('enable')),
      el('label', { className: 'f' }, t('modeLbl'), modeSel),
      timesBox, cycleBox,
      el('label', { className: 'f' }, t('exTitle')), exBox,
      info, hintEl, msg,
      el('div', { className: 'row' },
        el('button', { type: 'submit', textContent: t('save') }),
        el('button', { type: 'button', className: 'ghost', textContent: t('close'), onclick: () => { back.hidden = true } })))
    form.dir = isAr() ? 'rtl' : 'ltr'
    form.onsubmit = async e => {
      e.preventDefault()
      msg.className = ''; msg.textContent = ''
      const cycle = modeSel.value === 'cycle'
      if (cycle) {
        if (!(Number(workHIn.value) > 0) || !(Number(restMIn.value) >= 1)) { msg.textContent = t('badDur'); return }
      } else if (restIn.value === workIn.value) { msg.textContent = t('same'); return }
      const r = await api('set', { enabled: chk.checked, mode: modeSel.value, restStart: restIn.value, workStart: workIn.value,
        workHours: Number(workHIn.value), restMinutes: Number(restMIn.value),
        excluded: [...exBox.querySelectorAll('input:checked')].map(i => Number(i.value)) })
      if (!r || r.r !== 0) { msg.textContent = t('err'); return }
      msg.className = 'ok'; msg.textContent = t('saved'); showInfo(r)
    }
    back = el('div', { id: 'es-back', hidden: true }, form)
    back.onclick = e => { if (e.target === back) back.hidden = true }
    document.body.append(back)
  }
  const renderAccounts = r => {
    exBox.textContent = ''
    const ex = new Set(r.excluded || [])
    if (!r.accounts?.length) { exBox.append(el('small', { textContent: t('exNone') })); return }
    for (const a of r.accounts)
      exBox.append(el('label', { className: 'c' }, el('input', { type: 'checkbox', value: String(a.id), checked: ex.has(a.id) }), a.name))
  }
  const syncMode = () => {
    const cycle = modeSel.value === 'cycle'
    timesBox.style.display = cycle ? 'none' : ''
    cycleBox.style.display = cycle ? '' : 'none'
    hintEl.textContent = t(cycle ? 'hintCycle' : 'hint')
  }
  const showInfo = r => {
    const mode = r.enabled ? (r.phase === 'rest' ? t('restW') : t('workW')) : t('off')
    const left = r.enabled && r.leftMin ? ` (${t('left')} ${r.leftMin} ${t('min')})` : ''
    info.textContent = `${t('now')}: ${r.now} — ${t('mode')}: ${mode}${left}`
  }
  async function open() {
    if (!back) build()
    msg.className = ''; msg.textContent = ''
    const r = await api('get')
    if (!r || r.r !== 0) { msg.textContent = t('err'); back.hidden = false; return }
    chk.checked = !!r.enabled; modeSel.value = r.mode || 'times'; restIn.value = r.restStart; workIn.value = r.workStart
    workHIn.value = r.workHours; restMIn.value = r.restMinutes; syncMode(); renderAccounts(r); showInfo(r)
    back.hidden = false
  }

  // ---------- put the gear next to "Start all" (the dashboard is React, so watch for it) ----------
  function place() {
    for (const b of document.querySelectorAll('button')) {
      if (b.hasAttribute(MARK) || b.classList.contains('es-gear')) continue
      const txt = (b.textContent || '').trim().toLowerCase()
      if (!START_LABELS.includes(txt)) continue
      b.setAttribute(MARK, '1')
      if (b.parentElement?.querySelector('.es-gear')) continue
      const g = el('button', { type: 'button', className: 'es-gear', title: t('tip'), textContent: '⚙' })
      g.setAttribute('aria-label', t('tip'))
      g.onclick = open
      b.after(g)
    }
  }
  new MutationObserver(place).observe(document.documentElement, { childList: true, subtree: true })
  place()
})()
