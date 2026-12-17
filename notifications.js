'use strict'
// Notifications for Eagles Bot.
//  - The bell icon in the dashboard (website/build/notify-link.js) uses POST /notify-api
//  - admin.js uses add / listSent / remove to send messages and log developer actions
//
// A notification with uuid = NULL is shown to EVERYONE, otherwise only to that one user.
module.exports = ({ userDatabase }) => {
  userDatabase.exec(
    `CREATE TABLE IF NOT EXISTS "Notifications" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "uuid" TEXT,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" INTEGER NOT NULL
)`)
  userDatabase.exec(
    `CREATE TABLE IF NOT EXISTS "NotificationReads" (
  "uuid" TEXT PRIMARY KEY,
  "lastReadId" INTEGER NOT NULL
)`)

  const MAX_KEEP = 1000 // old notifications are removed automatically
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const send = (res, obj, status) => res.status(status ?? 200).send(JSON.stringify(obj))

  const maxId = () => userDatabase.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM Notifications').get().m

  // uuid = null -> everyone. kind: 'admin' | 'bot-stopped' | 'bot-started' | 'bot-restarted' | ...
  const add = (uuid, kind, title, body) => {
    try {
      const t = clean(title, 100), b = clean(body, 1000)
      if (!t || !b) return false
      userDatabase.prepare('INSERT INTO Notifications (uuid, kind, title, body, createdAt) VALUES (?,?,?,?,?)')
        .run(uuid ?? null, String(kind || 'system').slice(0, 30), t, b, Date.now())
      userDatabase.prepare('DELETE FROM Notifications WHERE id <= ?').run(maxId() - MAX_KEEP)
      return true
    } catch (e) {
      console.error('[notifications] add failed:', e?.message ?? e)
      return false
    }
  }

  // What the admin sent by hand (newest first)
  const listSent = () =>
    userDatabase.prepare(
      `SELECT n.id, n.title, n.body, n.createdAt, n.uuid IS NULL AS toAll, u.username AS target
       FROM Notifications n LEFT JOIN Users u ON u.uuid = n.uuid
       WHERE n.kind = 'admin' ORDER BY n.id DESC LIMIT 50`).all()
      .map(r => ({ id: r.id, title: r.title, body: r.body, createdAt: r.createdAt, toAll: !!r.toAll, target: r.target ?? null }))

  const remove = id => userDatabase.prepare('DELETE FROM Notifications WHERE id = ?').run(Number(id)).changes > 0

  // Called when a user is deleted
  const forgetUser = uuid => {
    try {
      userDatabase.prepare('DELETE FROM Notifications WHERE uuid = ?').run(uuid)
      userDatabase.prepare('DELETE FROM NotificationReads WHERE uuid = ?').run(uuid)
    } catch { }
  }

  // POST /notify-api  { uuid, action: 'list' | 'markRead' }
  const handler = (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const body = req.body ?? {}
    const me = typeof body.uuid === 'string' && body.uuid
      ? userDatabase.prepare('SELECT uuid FROM Users WHERE uuid = ?').get(body.uuid)
      : undefined
    if (!me) return send(res, { r: 2, error: 'Not logged in.' }, 403)

    try {
      switch (body.action) {
        case 'list': {
          let lastRead = userDatabase.prepare('SELECT lastReadId FROM NotificationReads WHERE uuid = ?').get(me.uuid)?.lastReadId
          if (lastRead === undefined) {
            // First time: messages sent to everyone BEFORE this user first looked do not count as unread.
            lastRead = userDatabase.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM Notifications WHERE uuid IS NULL').get().m
            userDatabase.prepare('INSERT OR REPLACE INTO NotificationReads (uuid, lastReadId) VALUES (?,?)').run(me.uuid, lastRead)
          }
          const rows = userDatabase.prepare(
            `SELECT id, kind, title, body, createdAt FROM Notifications
             WHERE uuid IS NULL OR uuid = ? ORDER BY id DESC LIMIT 50`).all(me.uuid)
          const unread = userDatabase.prepare(
            `SELECT COUNT(*) AS c FROM Notifications WHERE (uuid IS NULL OR uuid = ?) AND id > ?`).get(me.uuid, lastRead).c
          return send(res, {
            r: 0,
            unread,
            items: rows.map(n => ({ ...n, unread: n.id > lastRead }))
          })
        }

        case 'markRead':
          userDatabase.prepare('INSERT OR REPLACE INTO NotificationReads (uuid, lastReadId) VALUES (?,?)').run(me.uuid, maxId())
          return send(res, { r: 0 })

        default:
          return send(res, { r: 1, error: 'Unknown action.' })
      }
    } catch (e) {
      console.error('[notifications]', e)
      return send(res, { r: 1, error: 'Server error.' })
    }
  }

  return { add, listSent, remove, forgetUser, handler }
}
