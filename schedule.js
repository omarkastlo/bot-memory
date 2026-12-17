'use strict'
// Rest / Work schedule for EVERY user (not only admins).
// Each user sets: rest time (stops ALL of their game accounts) and work time (starts ALL of them).
// Used by the dashboard through schedule-link.js  ->  POST /schedule-api
// Settings are kept in schedules.json (next to this file), keyed by the user's uuid.
const fs = require('node:fs')
const path = require('node:path')

module.exports = ({ userDatabase, botMap, removeBot, createBot, getSpecificUser, notifyOwner, notifications }) => {
  const FILE = path.join(__dirname, 'schedules.json')
  const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))
  const notify = (uuid, kind, title, body) => { try { notifications?.add(uuid, kind, title, body) } catch { } }
  const isLive = id => botMap.get(id) !== undefined
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

  // { [uuid]: { excluded: [accountIds], enabled, mode: 'times'|'cycle', restStart, workStart, workMin, restMin, anchor, tz } }   tz = the browser's getTimezoneOffset() (minutes)
  let data = {}
  try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { /* first run */ }
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(data, null, 2)) } catch (e) { console.error('[schedule] save failed:', e?.message ?? e) } }

  // Time of day in the USER's timezone (so "03:00" means 03:00 where the user is, not on the server)
  const userNowMin = tz => {
    const d = new Date()
    const utc = d.getUTCHours() * 60 + d.getUTCMinutes()
    return ((utc - (Number.isFinite(tz) ? tz : d.getTimezoneOffset())) % 1440 + 1440) % 1440
  }
  const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  // times mode: rest between restStart and workStart (daily).  cycle mode: work N min, rest M min, repeating from `anchor`.
  const cyclePos = s => ((Date.now() - s.anchor) % ((s.workMin + s.restMin) * 60000) + (s.workMin + s.restMin) * 60000) % ((s.workMin + s.restMin) * 60000)
  const phaseOf = s => {
    if (s.mode === 'cycle')
      return cyclePos(s) < s.workMin * 60000 ? 'work' : 'rest'
    const n = userNowMin(s.tz), r = toMin(s.restStart), w = toMin(s.workStart)
    return (r < w ? (n >= r && n < w) : (n >= r || n < w)) ? 'rest' : 'work'
  }
  // minutes left until the mode changes (cycle mode only)
  const leftMin = s => {
    if (s.mode !== 'cycle') return null
    const pos = cyclePos(s), w = s.workMin * 60000, total = (s.workMin + s.restMin) * 60000
    return Math.max(1, Math.ceil(((pos < w ? w : total) - pos) / 60000))
  }

  const allAccountsOf = uuid => userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers WHERE uuid = ?').all(uuid)
  // accounts the user excluded are NEVER stopped or started by the schedule
  const accountsOf = uuid => {
    const ex = new Set(data[uuid]?.excluded ?? [])
    return allAccountsOf(uuid).filter(a => !ex.has(a.id))
  }

  const stopUser = uuid => {
    const running = accountsOf(uuid).filter(a => a.state === 1 || isLive(a.id))
    for (const a of running) {
      userDatabase.prepare('UPDATE SubUsers SET state = 0 WHERE id = ?').run(a.id)
      try { removeBot(a.id) } catch { /* was not running */ }
    }
    if (running.length) notifyOwner?.(uuid)
    return running.length
  }

  const startUser = async uuid => {
    const stopped = accountsOf(uuid).filter(a => !isLive(a.id))
    for (const a of stopped) {
      userDatabase.prepare('UPDATE SubUsers SET state = 1 WHERE id = ?').run(a.id)
      try {
        await createBot(uuid, getSpecificUser(uuid, { id: a.id }))
      } catch (e) {
        userDatabase.prepare('UPDATE SubUsers SET state = 0 WHERE id = ?').run(a.id)
        console.error(`[schedule] start ${a.name}:`, e?.message ?? e)
      }
    }
    if (stopped.length) notifyOwner?.(uuid)
    return stopped.length
  }

  const apply = async (uuid, phase) => {
    if (phase === 'rest') {
      const n = stopUser(uuid)
      console.log(`[schedule] ${uuid.slice(0, 6)}… rest -> stopped ${n} account(s)`)
      if (n) notify(uuid, 'all-stopped', 'فترة الراحة', 'بدأت فترة الراحة، تم إيقاف كل حساباتك تلقائيًا.')
    } else {
      const n = await startUser(uuid)
      console.log(`[schedule] ${uuid.slice(0, 6)}… work -> started ${n} account(s)`)
      if (n) notify(uuid, 'all-started', 'فترة العمل', 'بدأت فترة العمل، تم تشغيل كل حساباتك تلقائيًا.')
    }
  }

  // ---- ticker: acts only when a user's phase CHANGES ----
  const lastPhase = new Map()
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      for (const [uuid, s] of Object.entries(data)) {
        if (!s?.enabled) { lastPhase.delete(uuid); continue }
        const phase = phaseOf(s)
        const prev = lastPhase.get(uuid)
        if (phase === prev) continue
        lastPhase.set(uuid, phase)
        // after a server restart only enforce REST (never auto-start accounts on boot)
        if (prev === undefined && phase === 'work') continue
        await apply(uuid, phase)
      }
    } catch (e) { console.error('[schedule] tick:', e?.message ?? e) }
    busy = false
  }
  setTimeout(() => { tick(); setInterval(tick, 20 * 1000).unref?.() }, 15 * 1000).unref?.()

  const view = (uuid, tzHint) => {
    const s = data[uuid] ?? { enabled: false, mode: 'times', restStart: '03:00', workStart: '09:00', workMin: 120, restMin: 30 }
    const tz = Number.isFinite(tzHint) ? tzHint : s.tz
    const full = { ...s, mode: s.mode ?? 'times', workMin: s.workMin ?? 120, restMin: s.restMin ?? 30, tz }
    return {
      enabled: !!s.enabled, mode: full.mode, restStart: s.restStart ?? '03:00', workStart: s.workStart ?? '09:00',
      workHours: full.workMin / 60, restMinutes: full.restMin,
      accounts: allAccountsOf(uuid).map(a => ({ id: a.id, name: a.name })), excluded: s.excluded ?? [],
      now: hhmm(userNowMin(tz)), phase: phaseOf({ ...full, anchor: s.anchor ?? Date.now() }),
      leftMin: s.enabled ? leftMin({ ...full, anchor: s.anchor ?? Date.now() }) : null
    }
  }

  const handler = async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const body = req.body ?? {}
    const me = typeof body.uuid === 'string' && body.uuid
      ? userDatabase.prepare('SELECT uuid FROM Users WHERE uuid = ?').get(body.uuid)
      : undefined
    if (!me) return send(res, { r: 2, error: 'Not logged in.' }, 403)

    try {
      switch (body.action) {
        case 'get': {
          return send(res, { r: 0, ...view(me.uuid, body.tz) })
        }
        case 'set': {
          const prev = data[me.uuid] ?? {}
          const tz = Number.isFinite(body.tz) && Math.abs(body.tz) <= 14 * 60 ? Math.trunc(body.tz) : new Date().getTimezoneOffset()
          const mode = body.mode === 'cycle' ? 'cycle' : 'times'
          const own = new Set(allAccountsOf(me.uuid).map(a => a.id))
          const excluded = Array.isArray(body.excluded) ? [...new Set(body.excluded.map(Number).filter(id => own.has(id)))] : (prev.excluded ?? [])
          let entry
          if (mode === 'cycle') {
            const workMin = Math.round(Number(body.workHours) * 60), restMin = Math.round(Number(body.restMinutes))
            if (!(workMin >= 1 && workMin <= 24 * 60) || !(restMin >= 1 && restMin <= 12 * 60)) return send(res, { r: 1, error: 'bad duration' })
            // the cycle starts now, with a WORK period
            entry = { ...prev, enabled: !!body.enabled, mode, workMin, restMin, anchor: Date.now(), tz, excluded }
          } else {
            const restStart = String(body.restStart ?? ''), workStart = String(body.workStart ?? '')
            if (!HHMM.test(restStart) || !HHMM.test(workStart)) return send(res, { r: 1, error: 'bad time' })
            if (restStart === workStart) return send(res, { r: 1, error: 'same time' })
            entry = { ...prev, enabled: !!body.enabled, mode, restStart, workStart, tz, excluded }
          }
          data[me.uuid] = entry
          save()
          lastPhase.delete(me.uuid)
          if (entry.enabled) {
            const phase = phaseOf(entry)
            lastPhase.set(me.uuid, phase)
            apply(me.uuid, phase).catch(e => console.error('[schedule]', e?.message ?? e)) // in the background
          }
          return send(res, { r: 0, ...view(me.uuid) })
        }
        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      console.error(e)
      return send(res, { r: 1, error: 'Server error.' })
    }
  }

  return { handler }
}
