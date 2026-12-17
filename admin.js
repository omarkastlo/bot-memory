'use strict'
// Admin API for Eagles Bot (used by admin.html).
// Only users with privilege = 1 in the Users table can call it.
module.exports = ({ userDatabase, crypto, loggedInUsers, botMap, isBlocked = () => false, recordFail = () => { }, removeUser, removeBot, createBot, getSpecificUser, notifyOwner, notifications }) => {
  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))
  // Tell the user about what the developer did (shows in the bell icon). uuid = null -> everyone.
  const notify = (uuid, kind, title, body) => { try { notifications?.add(uuid, kind, title, body) } catch { } }

  const hashPassword = password => {
    const salt = crypto.randomBytes(256)
    const hash = crypto.pbkdf2Sync(password, salt, 600000, 64, 'sha256')
    return { salt, hash }
  }
  const cleanName = v => (typeof v === 'string' ? v.trim() : '')
  const validPassword = v => typeof v === 'string' && v.length >= 4 && v.length <= 200

  const adminCount = () => userDatabase.prepare('SELECT COUNT(*) AS c FROM Users WHERE privilege = 1').get().c
  const userById = id => userDatabase.prepare('SELECT rowid AS id, username, uuid, privilege FROM Users WHERE rowid = ?').get(Number(id))
  const accountById = id => userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers WHERE id = ?').get(Number(id))
  const isLive = id => botMap.get(id) !== undefined

  const sessionsOf = uuid => (loggedInUsers?.[uuid] ?? []).length
  const kick = uuid => (loggedInUsers?.[uuid] ?? []).slice().forEach(({ ws }) => { try { ws.close() } catch { } })

  const stopBot = id => { try { removeBot(id) } catch { /* bot was not running */ } }

  const stopAccount = (acc, tell = true) => {
    userDatabase.prepare('UPDATE SubUsers SET state = 0 WHERE id = ?').run(acc.id)
    stopBot(acc.id)
    notifyOwner?.(acc.uuid)
    if (tell) notify(acc.uuid, 'bot-stopped', 'تم إيقاف البوت', `قام المطور بإيقاف حساب اللعبة "${acc.name}".`)
  }

  const startAccount = async (acc, tell = true) => {
    if (isLive(acc.id)) return
    userDatabase.prepare('UPDATE SubUsers SET state = 1 WHERE id = ?').run(acc.id)
    try {
      await createBot(acc.uuid, getSpecificUser(acc.uuid, { id: acc.id }))
    } catch (e) {
      userDatabase.prepare('UPDATE SubUsers SET state = 0 WHERE id = ?').run(acc.id)
      notifyOwner?.(acc.uuid)
      throw e
    }
    notifyOwner?.(acc.uuid)
  }

  const deleteAccount = (acc, tell = true) => {
    stopBot(acc.id)
    removeUser(acc.uuid, { id: acc.id })
    notifyOwner?.(acc.uuid)
  }

  // ───────────── Rest / Work schedule (stops / starts ALL accounts automatically) ─────────────
  const fs = require('node:fs')
  const path = require('node:path')
  const SCHEDULE_FILE = path.join(__dirname, 'schedule.json')
  const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

  let schedule = { enabled: false, restStart: '03:00', workStart: '09:00' }
  try { schedule = { ...schedule, ...JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8')) } } catch { /* first run */ }
  const saveSchedule = () => { try { fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(schedule, null, 2)) } catch (e) { console.error('[schedule] save failed:', e?.message ?? e) } }

  const nowHHMM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
  // 'rest' between restStart and workStart (can cross midnight), otherwise 'work'
  const currentPhase = () => {
    const n = toMin(nowHHMM()), r = toMin(schedule.restStart), w = toMin(schedule.workStart)
    const rest = r < w ? (n >= r && n < w) : (n >= r || n < w)
    return rest ? 'rest' : 'work'
  }

  const stopAllAccounts = (title, text) => {
    const all = userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers').all()
    const running = all.filter(a => a.state === 1 || isLive(a.id))
    running.forEach(a => stopAccount(a, false))
    if (running.length) notify(null, 'all-stopped', title ?? 'تم إيقاف كل البوتات', text ?? 'قام المطور بإيقاف كل البوتات مؤقتًا.')
    return running.length
  }

  const startAllAccounts = () => {
    const all = userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers').all().filter(a => !isLive(a.id))
    // Start in the background so the caller does not hang while bots log in.
    ;(async () => {
      for (const a of all) { try { await startAccount(a, false) } catch (e) { console.error(`[admin] start ${a.name}:`, e?.message ?? e) } }
    })()
    return all.length
  }

  let lastPhase = null
  const applyPhase = (phase) => {
    if (phase === 'rest') {
      const n = stopAllAccounts('فترة الراحة', 'بدأت فترة الراحة، تم إيقاف كل الحسابات تلقائيًا.')
      console.log(`[schedule] rest started - stopped ${n} account(s)`)
    } else {
      const n = startAllAccounts()
      console.log(`[schedule] work started - starting ${n} account(s)`)
    }
  }

  const scheduleTick = () => {
    if (!schedule.enabled) { lastPhase = null; return }
    const phase = currentPhase()
    if (phase === lastPhase) return
    const first = lastPhase === null
    lastPhase = phase
    // After a server restart only enforce REST (never auto-start something on boot)
    if (first && phase === 'work') return
    applyPhase(phase)
  }
  setTimeout(() => { scheduleTick(); setInterval(scheduleTick, 20 * 1000).unref?.() }, 15 * 1000).unref?.()

  return async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')

    const ip = req.socket.remoteAddress
    if (isBlocked(ip))
      return send(res, { r: 2, error: 'Too many attempts.' }, 429)

    const body = req.body ?? {}
    const admin = typeof body.uuid === 'string'
      ? userDatabase.prepare('SELECT rowid AS id, username, uuid FROM Users WHERE uuid = ? AND privilege = 1').get(body.uuid)
      : undefined
    if (!admin) {
      if (body.action !== 'me') recordFail(ip) // 'me' is only a "who am I" check
      return send(res, { r: 2, error: 'Not an admin.' }, 403)
    }

    try {
      switch (body.action) {
        case 'me':
          return send(res, { r: 0, username: admin.username })

        case 'stats': {
          const c = sql => userDatabase.prepare(sql).get().c
          const rows = userDatabase.prepare('SELECT id FROM SubUsers').all()
          return send(res, {
            r: 0,
            users: c('SELECT COUNT(*) AS c FROM Users'),
            admins: adminCount(),
            accounts: rows.length,
            running: rows.filter(a => isLive(a.id)).length,
            sessions: Object.values(loggedInUsers ?? {}).reduce((n, l) => n + (l?.length ?? 0), 0)
          })
        }

        case 'listUsers': {
          const users = userDatabase.prepare(
            `SELECT u.rowid AS id, u.username, u.uuid, u.privilege,
                    (SELECT COUNT(*) FROM SubUsers s WHERE s.uuid = u.uuid) AS accounts
             FROM Users u ORDER BY u.rowid`).all()
          const live = userDatabase.prepare('SELECT id, uuid FROM SubUsers').all().filter(a => isLive(a.id))
          return send(res, {
            r: 0,
            users: users.map(({ uuid, ...u }) => ({
              ...u,
              running: live.filter(a => a.uuid === uuid).length,
              online: sessionsOf(uuid),
              isAdmin: u.privilege === 1,
              isMe: u.id === admin.id
            }))
          })
        }

        case 'listAccounts': {
          const accounts = userDatabase.prepare(
            `SELECT s.id, s.name, s.server, s.state, u.username AS owner
             FROM SubUsers s LEFT JOIN Users u ON u.uuid = s.uuid ORDER BY s.id`).all()
          return send(res, { r: 0, accounts: accounts.map(a => ({ ...a, live: isLive(a.id) })) })
        }

        case 'createUser': {
          const username = cleanName(body.username)
          if (!username || username.length > 64) return send(res, { r: 1, error: 'Invalid username.' })
          if (!validPassword(body.password)) return send(res, { r: 1, error: 'Password must be at least 4 characters.' })
          const { salt, hash } = hashPassword(body.password)
          try {
            userDatabase.prepare('INSERT INTO Users (username, passwordHash, passwordSalt, uuid, privilege) VALUES(?,?,?,?,?)')
              .run(username, hash, salt, crypto.randomUUID(), body.admin ? 1 : null)
          } catch {
            return send(res, { r: 1, error: 'Username already exists.' })
          }
          return send(res, { r: 0 })
        }

        case 'renameUser': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          const username = cleanName(body.username)
          if (!username || username.length > 64) return send(res, { r: 1, error: 'Invalid username.' })
          try {
            userDatabase.prepare('UPDATE Users SET username = ? WHERE rowid = ?').run(username, target.id)
          } catch {
            return send(res, { r: 1, error: 'Username already exists.' })
          }
          return send(res, { r: 0 })
        }

        case 'setPassword': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          if (!validPassword(body.password)) return send(res, { r: 1, error: 'Password must be at least 4 characters.' })
          const { salt, hash } = hashPassword(body.password)
          userDatabase.prepare('UPDATE Users SET passwordHash = ?, passwordSalt = ? WHERE rowid = ?').run(hash, salt, target.id)
          return send(res, { r: 0 })
        }

        case 'setAdmin': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          if (!body.admin && target.privilege === 1 && adminCount() <= 1)
            return send(res, { r: 1, error: 'You cannot remove the last admin.' })
          userDatabase.prepare('UPDATE Users SET privilege = ? WHERE rowid = ?').run(body.admin ? 1 : null, target.id)
          if (!!body.admin !== (target.privilege === 1))
            notify(target.uuid, 'role', body.admin ? 'تم تعيينك أدمن' : 'تم إلغاء صلاحية الأدمن', body.admin ? 'قام المطور بتعيينك أدمن. ستظهر لك لوحة الأدمن.' : 'قام المطور بإلغاء صلاحية الأدمن من حسابك.')
          return send(res, { r: 0 })
        }

        case 'kickUser': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          kick(target.uuid)
          return send(res, { r: 0 })
        }

        case 'stopUserBots': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          const mine = userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers WHERE uuid = ?').all(target.uuid)
          const wasOn = mine.filter(a => a.state === 1 || isLive(a.id)).length
          mine.forEach(a => stopAccount(a, false))
          if (wasOn) notify(target.uuid, 'bot-stopped', 'تم إيقاف البوتات', `قام المطور بإيقاف ${wasOn} من حسابات اللعبة الخاصة بك.`)
          return send(res, { r: 0 })
        }

        case 'deleteUser': {
          const target = userById(body.userId)
          if (!target) return send(res, { r: 1, error: 'User not found.' })
          if (target.id === admin.id) return send(res, { r: 1, error: 'You cannot delete your own account.' })
          if (target.privilege === 1 && adminCount() <= 1) return send(res, { r: 1, error: 'You cannot delete the last admin.' })
          userDatabase.prepare('SELECT id, uuid, name, state FROM SubUsers WHERE uuid = ?').all(target.uuid)
            .forEach(a => deleteAccount(a, false))
          userDatabase.prepare('DELETE FROM Users WHERE rowid = ?').run(target.id)
          notifications?.forgetUser(target.uuid)
          kick(target.uuid)
          return send(res, { r: 0 })
        }

        case 'startAccount': {
          const acc = accountById(body.accountId)
          if (!acc) return send(res, { r: 1, error: 'Account not found.' })
          if (isLive(acc.id)) return send(res, { r: 1, error: 'The bot is already running.' })
          try { await startAccount(acc) } catch (e) { return send(res, { r: 1, error: 'Could not start: ' + (e?.message ?? e) }) }
          return send(res, { r: 0 })
        }

        case 'stopAccount': {
          const acc = accountById(body.accountId)
          if (!acc) return send(res, { r: 1, error: 'Account not found.' })
          stopAccount(acc)
          return send(res, { r: 0 })
        }

        case 'restartAccount': {
          const acc = accountById(body.accountId)
          if (!acc) return send(res, { r: 1, error: 'Account not found.' })
          stopAccount(acc, false)
          try { await startAccount(acc, false) } catch (e) { return send(res, { r: 1, error: 'Could not restart: ' + (e?.message ?? e) }) }
          return send(res, { r: 0 })
        }

        case 'deleteAccount': {
          const acc = accountById(body.accountId)
          if (!acc) return send(res, { r: 1, error: 'Account not found.' })
          deleteAccount(acc)
          return send(res, { r: 0 })
        }

        case 'stopAll': {
          stopAllAccounts()
          return send(res, { r: 0 })
        }

        case 'startAll': {
          return send(res, { r: 0, started: startAllAccounts() })
        }

        case 'getSchedule':
          return send(res, { r: 0, ...schedule, now: nowHHMM(), phase: currentPhase() })

        case 'setSchedule': {
          const restStart = String(body.restStart ?? ''), workStart = String(body.workStart ?? '')
          if (!HHMM.test(restStart) || !HHMM.test(workStart)) return send(res, { r: 1, error: 'اكتب الوقت بصيغة صحيحة (HH:MM).' })
          if (restStart === workStart) return send(res, { r: 1, error: 'وقت الراحة ووقت العمل لازم يكونوا مختلفين.' })
          schedule = { enabled: !!body.enabled, restStart, workStart }
          saveSchedule()
          // Apply the current phase right away when it is turned on / changed
          lastPhase = null
          if (schedule.enabled) { lastPhase = currentPhase(); applyPhase(lastPhase) }
          return send(res, { r: 0, ...schedule, now: nowHHMM(), phase: currentPhase() })
        }

        case 'sendNotification': {
          const text = typeof body.body === 'string' ? body.body.trim() : ''
          const title = (typeof body.title === 'string' ? body.title.trim() : '') || 'رسالة من الإدارة'
          if (!text) return send(res, { r: 1, error: 'اكتب نص الرسالة.' })
          if (text.length > 1000 || title.length > 100) return send(res, { r: 1, error: 'الرسالة أو العنوان طويل جدًا.' })
          if (body.target === 'all') {
            notify(null, 'admin', title, text)
          } else {
            const target = userById(body.userId)
            if (!target) return send(res, { r: 1, error: 'User not found.' })
            notify(target.uuid, 'admin', title, text)
          }
          return send(res, { r: 0 })
        }

        case 'listNotifications':
          return send(res, { r: 0, items: notifications ? notifications.listSent() : [] })

        case 'deleteNotification':
          notifications?.remove(body.id)
          return send(res, { r: 0 })

        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      console.error(e)
      return send(res, { r: 1, error: 'Server error.' })
    }
  }
}
