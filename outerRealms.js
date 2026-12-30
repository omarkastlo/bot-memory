'use strict'
// Outer Realms scheduler (main thread).
//   entry time = (end date - 24h) at 01:29:00 Cairo time        e.g. event 1 -> 4  =>  enter on the 3rd at 01:29:00
// At that moment the first account enters immediately, the other ones follow with a random 2-6 s gap.
// Accounts take part when they are running and have the "outerRealmsEnter" plugin switched on.
//
// Dates come from outer_realms_schedule.json and/or from the two date boxes of the page (outer-realms.html).
// An admin can also set ONE custom entry time (today at HH:MM:SS / after N hours / a given date+time). While a
// custom time is waiting it replaces the automatic schedule; after it ran the schedule continues.
// The last executed cycle is saved (lastTriggeredCycleKey) so a restart never enters the same cycle twice.
const fs = require('node:fs')

const TZ = 'Africa/Cairo'
const DEFAULT_ENTER_TIME = [1, 29, 0]   // 01:29:00
const GRACE_MS = 10 * 60 * 1000         // still enter if the server was down at the exact second
const PLUGIN_KEY = 'outerRealmsEnter'
const WORKER_MESSAGE = 'outerRealmsEnter'

module.exports = ({
  getUser, botMap, userDatabase,
  isBlocked = () => false, recordFail = () => { },
  scheduleFile = './outer_realms_schedule.json',
  stateFile = './outer_realms_state.json',
  now = Date.now, random = Math.random, jitterMs = [2000, 6000]
}) => {
  // ───────────── time helpers (Cairo time incl. daylight saving) ─────────────
  const pad = n => String(n).padStart(2, '0')
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
  const parts = ts => Object.fromEntries(
    formatter.formatToParts(new Date(ts)).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]))
  const offsetAt = ts => {
    const p = parts(ts)
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000
  }
  const cairoToTs = (y, m, d, hh, mm, ss) => {
    const wall = Date.UTC(y, m - 1, d, hh, mm, ss)
    let ts = wall - offsetAt(wall)
    ts = wall - offsetAt(ts)
    return ts
  }
  const stamp = ts => { const p = parts(ts); return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` }
  const clock = ts => { const p = parts(ts); return `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` }
  const parseYMD = s => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim())
    if (!m) return null
    const y = +m[1], mo = +m[2], d = +m[3]
    const t = new Date(Date.UTC(y, mo - 1, d))
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { y, mo, d } : null
  }
  const parseHMS = s => {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(s ?? '').trim())
    return m && +m[1] < 24 && +m[2] < 60 && +(m[3] ?? 0) < 60 ? [+m[1], +m[2], +(m[3] ?? 0)] : null
  }

  // entry = (end date - 24 hours) at enterTime, Cairo time
  const computeEntry = (start, end, enterTime) => {
    const s = parseYMD(start), e = parseYMD(end)
    if (!s || !e || Date.UTC(e.y, e.mo - 1, e.d) <= Date.UTC(s.y, s.mo - 1, s.d))
      return null
    const day = new Date(Date.UTC(e.y, e.mo - 1, e.d - 1))
    return cairoToTs(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), ...enterTime)
  }

  // ───────────── schedule file + saved state ─────────────
  let scheduleCache = { mtime: -1, enterTime: DEFAULT_ENTER_TIME, cycles: [] }
  const readSchedule = () => {
    try {
      const mtime = fs.statSync(scheduleFile).mtimeMs
      if (mtime === scheduleCache.mtime)
        return scheduleCache
      const json = JSON.parse(fs.readFileSync(scheduleFile, 'utf8'))
      const enterTime = parseHMS(json.enterTime) ?? DEFAULT_ENTER_TIME
      const cycles = []
      for (const c of Array.isArray(json.cycles) ? json.cycles : []) {
        let entryTs = computeEntry(c?.start, c?.end, enterTime)
        const override = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?)$/.exec(String(c?.enter ?? '').trim())
        if (override && parseYMD(override[1]) && parseHMS(override[2])) {
          const d = parseYMD(override[1])
          entryTs = cairoToTs(d.y, d.mo, d.d, ...parseHMS(override[2]))
        }
        if (entryTs !== null)
          cycles.push({ key: `${c.start}_${c.end}`, start: c.start, end: c.end, entryTs, source: 'file' })
      }
      scheduleCache = { mtime, enterTime, cycles }
    } catch (e) {
      if (scheduleCache.mtime !== -2) console.warn('[OuterRealms] cannot read schedule file:', e?.message ?? e)
      scheduleCache = { mtime: -2, enterTime: scheduleCache.enterTime, cycles: scheduleCache.cycles }
    }
    return scheduleCache
  }

  let state = { lastTriggeredCycleKey: null, lastTriggeredAt: null, manual: null, custom: null, log: [] }
  try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) } } catch { }
  const save = () => { try { fs.writeFileSync(stateFile, JSON.stringify(state)) } catch (e) { console.warn('[OuterRealms] cannot save state:', e?.message ?? e) } }
  const log = text => {
    state.log = [...(state.log ?? []), `${clock(now())}  ${text}`].slice(-60)
    console.log('[OuterRealms]', text)
    save()
  }

  // manual cycle (from the date boxes) + schedule file cycles, without duplicates
  const allCycles = () => {
    const { enterTime, cycles } = readSchedule()
    const list = [...cycles]
    const m = state.manual
    if (m) {
      const entryTs = computeEntry(m.start, m.end, enterTime)
      const key = `${m.start}_${m.end}`
      if (entryTs !== null) {
        const i = list.findIndex(c => c.key === key)
        const manual = { key, start: m.start, end: m.end, entryTs, source: 'manual' }
        if (i >= 0) list[i] = manual; else list.push(manual)
      }
    }
    const c = state.custom
    if (c?.entryTs) list.push({ key: c.key, start: null, end: null, entryTs: c.entryTs, source: 'custom' })
    return list.sort((a, b) => a.entryTs - b.entryTs)
  }

  const statusOf = (c, t) =>
    c.key === state.lastTriggeredCycleKey ? 'done'
      : t >= c.entryTs + GRACE_MS ? 'missed'
        : t >= c.entryTs ? 'due' : 'pending'

  // a waiting custom time wins over the automatic schedule
  const nextCycle = t => {
    const open = allCycles().filter(c => ['pending', 'due'].includes(statusOf(c, t)))
    return open.find(c => c.source === 'custom') ?? open[0]
  }

  // ───────────── entering ─────────────
  const participants = ownerUuid =>
    (getUser(ownerUuid) ?? [])
      .filter(u => !u.externalEvent && u.state == 1 && u.plugins?.[PLUGIN_KEY]?.state && botMap.get(u.id))
      .sort((a, b) => a.id - b.id)

  // >>> HOOK POINT: this is the only place that "enters" an account. To use your own entry function,
  // call it here instead of (or after) the postMessage. The account side lives in plugins/outerRealmsEnter.js.
  const onTriggerOuterRealmsEnter = account => {
    const worker = botMap.get(account.id)
    if (!worker) throw new Error('account is not running')
    worker.postMessage([WORKER_MESSAGE, {}])
  }

  let busyUntil = 0
  const runEnter = reason => {
    const targets = participants()
    if (!targets.length) { log(`${reason}: no running account has the outerRealmsEnter plugin on`); return 0 }
    let delay = 0
    targets.forEach((u, i) => {
      if (i > 0) delay += jitterMs[0] + random() * (jitterMs[1] - jitterMs[0])   // 2-6 s after the previous account
      const go = () => {
        try { onTriggerOuterRealmsEnter({ id: u.id, name: u.name }); log(`entered: ${u.name}`) }
        catch (e) { log(`FAILED: ${u.name} (${e?.message ?? e})`) }
      }
      i === 0 ? go() : setTimeout(go, delay)
    })
    busyUntil = Math.max(busyUntil, now() + delay + 15000)
    log(`${reason}: ${targets.length} account(s), last one in ${(delay / 1000).toFixed(1)}s`)
    return targets.length
  }

  const tick = () => {
    try {
      const t = now()
      const next = nextCycle(t)
      if (next && t >= next.entryTs && state.lastTriggeredCycleKey !== next.key) {
        state.lastTriggeredCycleKey = next.key        // saved BEFORE entering: never twice for one cycle
        state.lastTriggeredAt = t
        save()
        runEnter(`cycle ${next.key}`)
      }
    } catch (e) { console.warn('[OuterRealms] tick failed:', e) }
  }
  let timer = null
  const start = () => { if (!timer) { timer = setInterval(tick, 1000); tick() } }
  const stop = () => { clearInterval(timer); timer = null }

  // ───────────── web api (admins only) ─────────────
  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))
  // everybody may look; the log (names of other people's accounts) is for admins only
  const snapshot = (isAdmin = true, ownerUuid) => {
    const t = now()
    const { enterTime } = readSchedule()
    let cycles = allCycles().map(c => ({ ...c, status: statusOf(c, t) }))
    const customOpen = cycles.some(c => c.source === 'custom' && ['pending', 'due'].includes(c.status))
    if (customOpen)   // the schedule is on hold until the custom time ran
      cycles = cycles.map(c => c.source !== 'custom' && ['pending', 'due'].includes(c.status) ? { ...c, status: 'paused' } : c)
    const next = cycles.find(c => ['pending', 'due'].includes(c.status)) ?? null
    const m = state.manual
    const mEntry = m ? computeEntry(m.start, m.end, enterTime) : null
    return {
      r: 0, serverNow: t, timezone: TZ, enterTime: enterTime.map(pad).join(':'),
      manual: m ? { ...m, entryTs: mEntry, status: mEntry === null ? 'invalid' : statusOf({ key: `${m.start}_${m.end}`, entryTs: mEntry }, t) } : null,
      custom: state.custom ? { ...state.custom, status: statusOf(state.custom, t) } : null,
      next, cycles,
      lastTriggeredCycleKey: state.lastTriggeredCycleKey, lastTriggeredAt: state.lastTriggeredAt,
      isAdmin, participants: participants(isAdmin ? undefined : ownerUuid).length, entering: t < busyUntil,
      log: isAdmin ? (state.log ?? []).slice(-30) : []
    }
  }

  const handler = () => async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const ip = req.socket.remoteAddress
    if (isBlocked(ip)) return send(res, { r: 2, error: 'Too many attempts.' }, 429)

    const body = req.body ?? {}
    const who = typeof body.uuid === 'string' ? userDatabase.prepare('SELECT privilege FROM Users WHERE uuid = ?').get(body.uuid) : undefined
    if (!who) { recordFail(ip); return send(res, { r: 2, error: 'Not logged in.' }, 403) }
    const isAdmin = who.privilege === 1
    const adminOnly = () => { if (!isAdmin) throw Object.assign(new Error('Admins only.'), { user: true }) }

    try {
      switch (body.action) {
        case 'state':
          return send(res, snapshot(isAdmin, body.uuid))
        case 'setDates': {
          adminOnly()
          const { enterTime } = readSchedule()
          const start = String(body.start ?? '').trim(), end = String(body.end ?? '').trim()
          if (computeEntry(start, end, enterTime) === null)
            return send(res, { r: 1, error: 'Invalid dates. Use YYYY-MM-DD and make the end date after the start date.' })
          state.manual = { start, end }
          save()
          return send(res, snapshot())
        }
        case 'clearDates':
          adminOnly()
          state.manual = null
          save()
          return send(res, snapshot())
        case 'setEntry': {
          adminOnly()
          const t = now()
          let entryTs = null
          if (body.mode === 'today') {
            const hms = parseHMS(body.time), p = parts(t)
            if (!hms) return send(res, { r: 1, error: 'Invalid time. Use HH:MM or HH:MM:SS.' })
            entryTs = cairoToTs(p.year, p.month, p.day, ...hms)
            if (entryTs <= t) return send(res, { r: 1, error: 'That time already passed today (Cairo). Use "after" or a date instead.' })
          } else if (body.mode === 'after') {
            const h = Number(body.hours || 0), m = Number(body.minutes || 0), total = h * 60 + m
            if (!Number.isFinite(total) || h < 0 || m < 0 || total <= 0 || total > 14 * 24 * 60)
              return send(res, { r: 1, error: 'Invalid duration (1 minute up to 14 days).' })
            entryTs = Math.ceil((t + total * 60000) / 1000) * 1000
          } else if (body.mode === 'date') {
            const d = parseYMD(body.date), hms = parseHMS(body.time)
            if (!d || !hms) return send(res, { r: 1, error: 'Invalid date/time. Use YYYY-MM-DD and HH:MM:SS.' })
            entryTs = cairoToTs(d.y, d.mo, d.d, ...hms)
            if (entryTs <= t) return send(res, { r: 1, error: 'That moment is in the past.' })
          } else return send(res, { r: 1, error: 'Unknown mode.' })
          state.custom = { key: `custom_${entryTs}`, entryTs, mode: body.mode }
          save()
          log(`custom entry time set: ${stamp(entryTs)} (Cairo)`)
          return send(res, snapshot())
        }
        case 'clearEntry':
          adminOnly()
          state.custom = null
          save()
          log('custom entry time cleared')
          return send(res, snapshot())
        case 'trigger': {
          adminOnly()
          const n = runEnter('manual trigger')
          return send(res, { ...snapshot(), triggered: n })
        }
        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      if (e?.user) return send(res, { r: 1, error: e.message }, 403)
      console.error('[OuterRealms]', e)
      return send(res, { r: 1, error: 'Server error.' }, 500)
    }
  }

  return { handler, start, stop, tick, onTriggerOuterRealmsEnter, computeEntry: (s, e) => computeEntry(s, e, readSchedule().enterTime) }
}
