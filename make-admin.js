'use strict'
// Creates an admin account (or turns an existing account into an admin).
// Usage: double-click make-admin.bat   (or: node make-admin.js [username] [password])
const path = require('path')
const crypto = require('crypto')
const readline = require('readline')
const { DatabaseSync } = require('node:sqlite')

const db = new DatabaseSync(path.join(__dirname, 'user.db'), { timeout: 10000 })
db.exec(`CREATE TABLE IF NOT EXISTS "Users" (
  "username" TEXT NOT NULL UNIQUE,
  "passwordHash" BLOB NOT NULL,
  "passwordSalt" INTEGER NOT NULL,
  "uuid" TEXT UNIQUE,
  "privilege" INTEGER,
  "discordUserId" TEXT,
  "discordGuildId" TEXT
)`)
db.exec(`CREATE TABLE IF NOT EXISTS "SubUsers" (
  "id" INTEGER,
  "uuid" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "pass" TEXT NOT NULL,
  "plugins" TEXT,
  "state" INTEGER,
  "externalEvent" INTEGER,
  "server" INTEGER,
  PRIMARY KEY("id" AUTOINCREMENT)
)`)

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = q => new Promise(resolve => rl.question(q, a => resolve(a.trim())))

const hashPassword = password => {
  const salt = crypto.randomBytes(256)
  return { salt, hash: crypto.pbkdf2Sync(password, salt, 600000, 64, 'sha256') }
}

async function main() {
  console.log('=== Eagles Bot - create admin account ===\n')
  let username = process.argv[2] ?? await ask('Admin username: ')
  if (!username) { console.log('Username is required.'); return }

  const existing = db.prepare('SELECT rowid AS id FROM Users WHERE username = ?').get(username)
  let password = process.argv[3]

  if (existing) {
    console.log(`\nThe account "${username}" already exists. It will be made an admin.`)
    if (password === undefined)
      password = await ask('New password (leave empty to keep the current one): ')
    db.prepare('UPDATE Users SET privilege = 1 WHERE rowid = ?').run(existing.id)
    if (password) {
      const { salt, hash } = hashPassword(password)
      db.prepare('UPDATE Users SET passwordHash = ?, passwordSalt = ? WHERE rowid = ?').run(hash, salt, existing.id)
    }
    console.log('\nDone. The account is now an admin.')
  } else {
    if (password === undefined) password = await ask('Admin password (at least 4 characters): ')
    if (!password || password.length < 4) { console.log('Password must be at least 4 characters.'); return }
    const { salt, hash } = hashPassword(password)
    db.prepare('INSERT INTO Users (username, passwordHash, passwordSalt, uuid, privilege) VALUES(?,?,?,?,1)')
      .run(username, hash, salt, crypto.randomUUID())
    console.log('\nDone. The admin account was created.')
  }
  let port = '3001'
  try { port = require(path.join(__dirname, 'ggeConfig.json')).webPort || port } catch { }
  console.log(`Open http://localhost:${port}/admin.html and sign in with it.`)
}

main().catch(e => console.error('Failed:', e.message)).finally(() => { rl.close(); db.close() })
