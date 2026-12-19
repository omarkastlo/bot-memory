'use strict'
// Leader system for Eagles Bot.
// One account per owner can be the "leader". Every other account of the same owner
// follows the leader's add-ons (plugins): whenever the leader's plugins change they are
// copied to all the other accounts, and followers cannot keep their own plugin settings.
//
// Used by leader.html through POST /leader-api (any logged-in user, scoped to his own accounts).
module.exports = ({ userDatabase, fs, isBlocked = () => false, recordFail = () => { }, getUser, applyPlugins, notifyOwner, afterSync }) => {
  userDatabase.exec(
    `CREATE TABLE IF NOT EXISTS "Leaders" (
      "uuid"\tTEXT PRIMARY KEY,
      "leaderId"\tINTEGER NOT NULL
    )`)

  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))
  const same = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})

  // Returns the leader's account id for this owner (or undefined). Cleans up if the leader was deleted.
  const getLeaderId = uuid => {
    const row = userDatabase.prepare('SELECT leaderId FROM Leaders WHERE uuid = ?').get(uuid)
    if (!row)
      return undefined
    const exists = userDatabase.prepare('SELECT 1 AS x FROM SubUsers WHERE uuid = ? AND id = ?').get(uuid, row.leaderId)
    if (!exists) {
      userDatabase.prepare('DELETE FROM Leaders WHERE uuid = ?').run(uuid)
      return undefined
    }
    return row.leaderId
  }

  const isLeader = (uuid, accountId) => {
    const id = getLeaderId(uuid)
    return id !== undefined && id === Number(accountId)
  }

  // If accountId is a follower, returns a copy of the leader's plugins (used to override what the client sent).
  const leaderPluginsFor = (uuid, accountId) => {
    const leaderId = getLeaderId(uuid)
    if (leaderId === undefined || leaderId === Number(accountId))
      return undefined
    const leader = getUser(uuid).find(u => u.id === leaderId)
    return leader ? structuredClone(leader.plugins ?? {}) : undefined
  }

  // Copies the leader's plugins to every other account of this owner. Returns how many accounts changed.
  const syncFollowers = async (uuid, notify = true) => {
    const leaderId = getLeaderId(uuid)
    if (leaderId === undefined)
      return 0

    const users = getUser(uuid)
    const leader = users.find(u => u.id === leaderId)
    if (!leader)
      return 0

    let changed = 0
    for (const follower of users) {
      if (follower.id === leaderId)
        continue
      const next = structuredClone(leader.plugins ?? {})
      if (same(follower.plugins, next))
        continue

      const before = structuredClone(follower)
      follower.plugins = next
      userDatabase.prepare('UPDATE SubUsers SET plugins = ? WHERE uuid = ? AND id = ?')
        .run(JSON.stringify(next), uuid, follower.id)
      changed++

      try { await applyPlugins(uuid, before, follower) }
      catch (e) { console.warn(`[Leader] Failed to apply plugins to ${follower.name}:`, e) }
    }

    // let other systems (alliance defense) put their forced settings back on top
    try { await afterSync?.(uuid) } catch (e) { console.warn('[Leader] afterSync failed:', e) }

    if (changed && notify)
      notifyOwner?.(uuid)
    return changed
  }

  // Keeps the old plugins of the accounts that are about to be overwritten.
  const backupFollowers = (uuid, leaderId) => {
    try {
      const lines = getUser(uuid)
        .filter(u => u.id !== leaderId && Object.keys(u.plugins ?? {}).length)
        .map(u => JSON.stringify({ time: new Date().toISOString(), owner: uuid, accountId: u.id, name: u.name, plugins: u.plugins }))
      if (lines.length)
        fs.appendFileSync('./leader-backup.jsonl', lines.join('\n') + '\n')
    } catch (e) { console.warn('[Leader] Could not write backup:', e) }
  }

  const enabledKeys = plugins => Object.entries(plugins ?? {}).filter(([, v]) => v?.state).map(([k]) => k)

  const snapshot = (uuid, isLive) => {
    const leaderId = getLeaderId(uuid)
    const users = getUser(uuid)
    const leader = users.find(u => u.id === leaderId)
    return {
      r: 0,
      leaderId: leaderId ?? null,
      accounts: users.map(u => ({
        id: u.id,
        name: u.name,
        running: isLive(u.id),
        plugins: enabledKeys(u.plugins),
        inSync: leader ? (u.id === leaderId || same(u.plugins, leader.plugins)) : null
      }))
    }
  }

  const handler = ({ botMap }) => async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')

    const ip = req.socket.remoteAddress
    if (isBlocked(ip))
      return send(res, { r: 2, error: 'Too many attempts.' }, 429)

    const body = req.body ?? {}
    const owner = typeof body.uuid === 'string'
      ? userDatabase.prepare('SELECT uuid FROM Users WHERE uuid = ?').get(body.uuid)
      : undefined
    if (!owner) {
      recordFail(ip)
      return send(res, { r: 2, error: 'Not logged in.' }, 403)
    }

    const uuid = owner.uuid
    const isLive = id => botMap.get(id) !== undefined

    try {
      switch (body.action) {
        case 'state':
          return send(res, snapshot(uuid, isLive))

        case 'setLeader': {
          const id = Number(body.leaderId)
          const acc = userDatabase.prepare('SELECT id FROM SubUsers WHERE uuid = ? AND id = ?').get(uuid, id)
          if (!acc)
            return send(res, { r: 1, error: 'Account not found.' })
          backupFollowers(uuid, id)
          userDatabase.prepare('INSERT INTO Leaders (uuid, leaderId) VALUES (?, ?) ON CONFLICT(uuid) DO UPDATE SET leaderId = excluded.leaderId')
            .run(uuid, id)
          const synced = await syncFollowers(uuid)
          notifyOwner?.(uuid)
          return send(res, { ...snapshot(uuid, isLive), synced })
        }

        case 'clear':
          userDatabase.prepare('DELETE FROM Leaders WHERE uuid = ?').run(uuid)
          return send(res, snapshot(uuid, isLive))

        case 'sync': {
          if (getLeaderId(uuid) === undefined)
            return send(res, { r: 1, error: 'No leader selected.' })
          const synced = await syncFollowers(uuid)
          return send(res, { ...snapshot(uuid, isLive), synced })
        }

        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      console.error('[Leader]', e)
      return send(res, { r: 1, error: 'Server error.' }, 500)
    }
  }

  return { handler, getLeaderId, isLeader, leaderPluginsFor, syncFollowers }
}
