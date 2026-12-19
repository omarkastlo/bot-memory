'use strict'
// Alliance Defense for Eagles Bot.
// The admin picks add-ons (plugins) + their settings (e.g. stationOnHit, openGate). Those settings are
// forced on every account that is part of the defense:
//   mode "all"    -> every account of every user is part of it
//   mode "invite" -> only accounts that the admin invited and the owner accepted ("joined")
// Used by defense.html through POST /defense-api (any logged-in user for his own accounts, admins for everything).
module.exports = ({ userDatabase, isBlocked = () => false, recordFail = () => { }, getUser, applyPlugins, notifyOwner, notifications, getPlugins }) => {
  userDatabase.exec(
    `CREATE TABLE IF NOT EXISTS "DefenseConfig" (
      "id" INTEGER PRIMARY KEY CHECK (id = 1),
      "data" TEXT NOT NULL
    )`)
  userDatabase.exec(
    `CREATE TABLE IF NOT EXISTS "DefenseMembers" (
      "accountId" INTEGER PRIMARY KEY,
      "uuid" TEXT NOT NULL,
      "status" TEXT NOT NULL,
      "at" INTEGER NOT NULL
    )`)

  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))
  const same = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})
  const tell = (uuid, title, body) => { try { notifications?.add(uuid, 'admin', title, body) } catch { } }
  const nums = v => (Array.isArray(v) ? v : []).map(Number).filter(n => Number.isInteger(n) && n > 0)

  const loadConfig = () => {
    const row = userDatabase.prepare('SELECT data FROM DefenseConfig WHERE id = 1').get()
    try { return { enabled: false, mode: 'invite', plugins: {}, ...JSON.parse(row?.data ?? '{}') } }
    catch { return { enabled: false, mode: 'invite', plugins: {} } }
  }
  const saveConfig = cfg =>
    userDatabase.prepare('INSERT INTO DefenseConfig (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data')
      .run(JSON.stringify(cfg))

  // 'forced' | 'joined' | 'invited' | 'none'
  const statusOf = (cfg, uuid, accountId) => {
    if (cfg.enabled && cfg.mode === 'all') return 'forced'
    const row = userDatabase.prepare('SELECT status FROM DefenseMembers WHERE accountId = ? AND uuid = ?').get(Number(accountId), uuid)
    return row?.status === 'joined' ? 'joined' : row?.status === 'invited' ? 'invited' : 'none'
  }
  const isMember = (cfg, uuid, accountId) =>
    cfg.enabled && ['forced', 'joined'].includes(statusOf(cfg, uuid, accountId))

  // Used when a user saves an account: returns the plugins with the defense settings forced on (or undefined).
  const overridePlugins = (uuid, accountId, plugins) => {
    try {
      const cfg = loadConfig()
      if (!Object.keys(cfg.plugins).length || !isMember(cfg, uuid, accountId))
        return undefined
      return { ...(plugins ?? {}), ...structuredClone(cfg.plugins) }
    } catch (e) {
      console.warn('[Defense] overridePlugins failed:', e)
      return undefined
    }
  }

  // Writes the defense settings into every member account (of one owner, or of everybody).
  const syncAllUnsafe = async (onlyUuid, notify = true) => {
    const cfg = loadConfig()
    if (!cfg.enabled || !Object.keys(cfg.plugins).length)
      return 0
    const owners = onlyUuid
      ? [onlyUuid]
      : userDatabase.prepare('SELECT DISTINCT uuid FROM SubUsers').all().map(r => r.uuid)

    let changed = 0
    for (const uuid of owners) {
      let ownerChanged = 0
      for (const acc of getUser(uuid)) {
        if (!isMember(cfg, uuid, acc.id))
          continue
        const next = { ...(acc.plugins ?? {}), ...structuredClone(cfg.plugins) }
        if (same(acc.plugins, next))
          continue
        const before = structuredClone(acc)
        acc.plugins = next
        userDatabase.prepare('UPDATE SubUsers SET plugins = ? WHERE uuid = ? AND id = ?')
          .run(JSON.stringify(next), uuid, acc.id)
        ownerChanged++
        try { await applyPlugins(uuid, before, acc) }
        catch (e) { console.warn(`[Defense] Failed to apply plugins to ${acc.name}:`, e) }
      }
      changed += ownerChanged
      if (ownerChanged && notify)
        notifyOwner?.(uuid)
    }
    return changed
  }

  // Never throws: a problem here must not stop accounts from saving / starting.
  const syncAll = async (onlyUuid, notify = true) => {
    try { return await syncAllUnsafe(onlyUuid, notify) }
    catch (e) { console.warn('[Defense] sync failed:', e); return 0 }
  }

  const userState = (uuid, isAdmin) => {
    const cfg = loadConfig()
    const out = {
      r: 0,
      isAdmin,
      enabled: cfg.enabled,
      mode: cfg.mode,
      pluginKeys: Object.entries(cfg.plugins).filter(([, v]) => v?.state).map(([k]) => k),
      accounts: getUser(uuid).map(u => ({ id: u.id, name: u.name, status: statusOf(cfg, uuid, u.id) }))
    }
    if (isAdmin) {
      out.config = cfg
      out.all = userDatabase.prepare(
        `SELECT s.id, s.name, s.uuid, u.username AS owner FROM SubUsers s LEFT JOIN Users u ON u.uuid = s.uuid ORDER BY u.username, s.name`)
        .all().map(a => ({ id: a.id, name: a.name, owner: a.owner ?? '?', status: statusOf(cfg, a.uuid, a.id) }))
    }
    return out
  }

  const cleanPlugins = input => {
    const known = new Set((getPlugins?.() ?? []).map(p => p.key))
    const plugins = {}
    for (const [key, value] of Object.entries(input ?? {})) {
      if (!known.has(key) || typeof value !== 'object' || value === null)
        continue
      const clean = {}
      for (const [k, v] of Object.entries(value))
        if (['string', 'number', 'boolean'].includes(typeof v) && k !== 'filename')
          clean[k] = v
      clean.state = !!value.state
      plugins[key] = clean
    }
    return plugins
  }

  const handler = ({ botMap }) => async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')

    const ip = req.socket.remoteAddress
    if (isBlocked(ip))
      return send(res, { r: 2, error: 'Too many attempts.' }, 429)

    const body = req.body ?? {}
    const owner = typeof body.uuid === 'string'
      ? userDatabase.prepare('SELECT uuid, privilege FROM Users WHERE uuid = ?').get(body.uuid)
      : undefined
    if (!owner) {
      recordFail(ip)
      return send(res, { r: 2, error: 'Not logged in.' }, 403)
    }

    const uuid = owner.uuid
    const isAdmin = owner.privilege === 1
    const state = () => userState(uuid, isAdmin)
    const adminOnly = () => { if (!isAdmin) throw Object.assign(new Error('Admins only.'), { user: true }) }
    const ownedIds = ids => {
      const mine = new Set(userDatabase.prepare('SELECT id FROM SubUsers WHERE uuid = ?').all(uuid).map(r => r.id))
      return ids.filter(id => mine.has(id))
    }

    try {
      switch (body.action) {
        case 'state':
          return send(res, state())

        case 'join': {
          const mine = ownedIds(body.all ? getUser(uuid).map(u => u.id) : nums(body.accountIds))
          const stmt = userDatabase.prepare('UPDATE DefenseMembers SET status = ?, at = ? WHERE accountId = ? AND uuid = ? AND status = ?')
          for (const id of mine) stmt.run('joined', Date.now(), id, uuid, 'invited')
          const synced = await syncAll(uuid)
          return send(res, { ...state(), synced })
        }

        case 'leave': {
          const cfg = loadConfig()
          if (cfg.enabled && cfg.mode === 'all')
            return send(res, { r: 1, error: 'Defense is mandatory for all accounts.' })
          const mine = ownedIds(body.all ? getUser(uuid).map(u => u.id) : nums(body.accountIds))
          const stmt = userDatabase.prepare('DELETE FROM DefenseMembers WHERE accountId = ? AND uuid = ?')
          for (const id of mine) stmt.run(id, uuid)
          return send(res, state())
        }

        case 'setConfig': {
          adminOnly()
          const before = loadConfig()
          const cfg = {
            enabled: !!body.enabled,
            mode: body.mode === 'all' ? 'all' : 'invite',
            plugins: cleanPlugins(body.plugins)
          }
          if (JSON.stringify(cfg).length > 200000)
            return send(res, { r: 1, error: 'Settings are too big.' })
          saveConfig(cfg)
          const synced = await syncAll(undefined)
          if (cfg.enabled && cfg.mode === 'all' && (!before.enabled || before.mode !== 'all'))
            tell(null, 'دفاع التحالف', 'تم تفعيل دفاع التحالف على كل الحسابات. إعدادات الدفاع أصبحت إجبارية.')
          return send(res, { ...state(), synced })
        }

        case 'invite': {
          adminOnly()
          const all = userDatabase.prepare('SELECT id, uuid, name FROM SubUsers').all()
          const wanted = body.all ? all : all.filter(a => nums(body.accountIds).includes(a.id))
          const stmt = userDatabase.prepare('INSERT OR IGNORE INTO DefenseMembers (accountId, uuid, status, at) VALUES (?,?,?,?)')
          const perOwner = new Map()
          for (const a of wanted) {
            if (stmt.run(a.id, a.uuid, 'invited', Date.now()).changes)
              perOwner.set(a.uuid, (perOwner.get(a.uuid) ?? 0) + 1)
          }
          for (const [ownerUuid, count] of perOwner)
            tell(ownerUuid, 'دعوة دفاع التحالف', `تمت دعوة ${count} حساب للانضمام إلى دفاع التحالف. افتح تبويب "دفاع التحالف" للقبول.`)
          return send(res, { ...state(), invited: [...perOwner.values()].reduce((s, n) => s + n, 0) })
        }

        case 'remove': {
          adminOnly()
          if (body.all)
            userDatabase.prepare('DELETE FROM DefenseMembers').run()
          else {
            const stmt = userDatabase.prepare('DELETE FROM DefenseMembers WHERE accountId = ?')
            for (const id of nums(body.accountIds)) stmt.run(id)
          }
          return send(res, state())
        }

        case 'sync': {
          adminOnly()
          const synced = await syncAll(undefined)
          return send(res, { ...state(), synced })
        }

        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      if (e?.user)
        return send(res, { r: 1, error: e.message }, 403)
      console.error('[Defense]', e)
      return send(res, { r: 1, error: 'Server error.' }, 500)
    }
  }

  return { handler, overridePlugins, syncAll }
}
