const path = require("path")
const crypto = require('crypto')
const undici = require('undici')
const fs = require('fs/promises')
const http = require('node:http')
const { createProxyMiddleware } = require("http-proxy-middleware")
const express = require('express')
const https = require('node:https')
const bodyParser = require('body-parser')
const { WebSocketServer } = require("ws")
const { parseStringPromise } = require('xml2js')
const { DatabaseSync } = require('node:sqlite')
const { Worker } = require('node:worker_threads')
const { Client, Events, GatewayIntentBits, PermissionFlagsBits } = require('discord.js')
const ErrorType = require('./errors.json')
const ActionType = require('./actions.json')
const { I18n } = require('i18n')
const { EventEmitter } = require('node:stream')
// if(process.platform === "win32")
// require("node-prevent-sleep").enable()
const events = new EventEmitter()
// A failed promise somewhere (one bad account, one failed sync...) must never shut the whole bot down
process.on('unhandledRejection', e => console.error('[unhandledRejection]', e))
// Runs a side task (leader / defense sync) and only logs its error, so it can never break the main flow
const safely = async (name, fn) => {
  try { return await fn() }
  catch (e) { console.error(`[${name}]`, e) }
}


const i18n = new I18n({
  locales: ['en', 'de', 'ar', 'fi', 'he', 'hu', 'pl', 'ro', 'tr', 'cs', 'nl', 'fr'],
  directory: path.join(__dirname, 'website', 'public', 'locales'),
  updateFiles: false
})

const clientOptions = {
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildIntegrations,
  ]
}

const client = new Client(clientOptions)

console.info(i18n.__("startBanner"))
console.info("There is a new testing branch at the moment only barons are functional within it.")
console.info("This branch is aimed to those who face time out errors regularly.")
const ggeConfigExample = `{
    "webPort" : "3001",
    "fontPath" : "",
    "privateKey" : "",
    "cert" : "",
    "signupToken" : "",
    "discordToken" : "",
    "discordClientId" : "",
    "discordClientSecret" : "",
    "timeoutMultiplier" : 1,
    "secondsTillRestartBot": 10,
    "debug" : false
}`

const loggedInUsers = {}

// ---- Security: block an IP after too many wrong logins ----
const failedAttempts = new Map()
const MAX_FAILS = 10
const FAIL_WINDOW = 10 * 60 * 1000
const isBlocked = ip => {
  const a = failedAttempts.get(ip)
  if (!a) return false
  if (Date.now() - a.first > FAIL_WINDOW) { failedAttempts.delete(ip); return false }
  return a.count >= MAX_FAILS
}
const recordFail = ip => {
  const a = failedAttempts.get(ip)
  if (!a || Date.now() - a.first > FAIL_WINDOW) failedAttempts.set(ip, { count: 1, first: Date.now() })
  else a.count++
}
const clearFails = ip => failedAttempts.delete(ip)
setInterval(() => {
  for (const [ip, a] of failedAttempts)
    if (Date.now() - a.first > FAIL_WINDOW) failedAttempts.delete(ip)
}, 60 * 1000).unref()
const botMap = new Map()

const userDatabase = new DatabaseSync('./user.db', { timeout: 1000 * 60 })
userDatabase.exec(
  `CREATE TABLE IF NOT EXISTS "Users" (
	"username"	TEXT NOT NULL UNIQUE,
	"passwordHash" BLOB NOT NULL,
  "passwordSalt" INTEGER NOT NULL,
  "uuid" TEXT UNIQUE,
	"privilege"	INTEGER,
  "discordUserId"	TEXT,
  "discordGuildId" TEXT
)
`)
userDatabase.exec(
  `CREATE TABLE IF NOT EXISTS "SubUsers" (
  "id"	INTEGER,
	"uuid"	TEXT NOT NULL,
	"name"	TEXT NOT NULL,
	"pass"	TEXT NOT NULL,
	"plugins"	TEXT,
	"state"	INTEGER,
  "externalEvent" INTEGER,
	"server"	INTEGER,
  PRIMARY KEY("id" AUTOINCREMENT)
)
`)

class User {
  constructor(obj) {
    if (obj == undefined)
      return
    this.id = Number(obj?.id)
    this.uuid = String(obj?.uuid)
    this.state = Number(obj?.state)
    this.name = String(obj?.name)
    this.pass = String(obj?.pass)
    this.server = Number(obj?.server)
    this.plugins = obj?.plugins ?? {}
    this.externalEvent = Boolean(obj?.externalEvent)
  }
}
const addUser = (uuid, user) => {
  userDatabase.prepare('INSERT INTO SubUsers (uuid, name, pass, plugins, state, externalEvent, server) VALUES(?,?,?,?,?,?,?)')
    .run(uuid, user.name, user.pass, JSON.stringify(user.plugins), 0, Number(user.externalEvent), user.server)
}
const getSpecificUser = (uuid, user) => {
  const row = userDatabase.prepare('Select id, name, plugins, pass, state, externalEvent, server From SubUsers WHERE uuid=? AND id=?')
    .get(uuid, user.id)

  row.plugins = JSON.parse(row.plugins ?? '{}')

  return new User(row)
}
const changeUser = (uuid, user) => {
  events.emit("userChange", user)
  if (user.pass == undefined || user.pass === '' || user.pass == "null") {
    userDatabase.prepare('UPDATE SubUsers SET name=?, state=?, plugins=?, externalEvent =?, server=? WHERE uuid=? AND id=?')
      .run(user.name, user.state, JSON.stringify(user.plugins), Number(user.externalEvent), user.server, uuid, user.id)

    const row = userDatabase.prepare('Select id, name, plugins, pass, state, externalEvent, server From SubUsers WHERE uuid=? AND id=?')
      .get(uuid, user.id)

    row.plugins = JSON.parse(row.plugins ?? '{}')

    return new User(row)
  }
  userDatabase.prepare(`UPDATE SubUsers SET name = ?, pass = ?, state = ?, plugins = ?, externalEvent = ?, server = ? WHERE uuid = ? AND id = ?`)
    .run(user.name, user.pass, user.state, JSON.stringify(user.plugins), Number(user.externalEvent), user.server, uuid, user.id)

  const row = userDatabase.prepare("Select id, name, plugins, pass, state, externalEvent, server From SubUsers WHERE uuid=? AND id=?")
    .get(uuid, user.id)
  row.plugins = JSON.parse(row.plugins ?? '{}')

  return new User(row)

}
const removeUser = (uuid, user) => {
  events.emit("userRemoved", user)
  if (uuid === undefined || user.id === undefined)
    return

  userDatabase.prepare('DELETE FROM SubUsers WHERE uuid = ? AND id = ?')
    .run(uuid, user.id)
}
const getUser = uuid => {
  let str = uuid === undefined ? '' : 'Where uuid=?'

  const prep = userDatabase.prepare(`Select id, uuid, name, plugins, pass, state, externalEvent, server From SubUsers ${str}`)
  const rows = uuid ? prep.all(uuid) : prep.all()

  return rows?.map(e => {
    e.plugins = JSON.parse(e.plugins)
    return new User(e)
  })
}

async function start() {
  try {
    await fs.access('./ggeConfig.json')
  }
  catch {
    await fs.writeFile('./ggeConfig.json', ggeConfigExample)
    console.info(i18n.__('ggeConfigGenerated'))
  }
  const ggeConfig = JSON.parse((await fs.readFile('./ggeConfig.json')).toString())

  console.debug = ggeConfig.debug ? console.debug : _ => { }

  ggeConfig.webPort ??= '3001'

  if (!ggeConfig.signupToken)
    console.warn('[SECURITY] signupToken is empty in ggeConfig.json, so public sign-up is DISABLED. Create users from the admin panel, or set a signupToken.')

  if (ggeConfig.cert)
    await fs.access(ggeConfig.cert)

  if (ggeConfig.privateKey)
    await fs.access(ggeConfig.privateKey)

  let certFound = true
  if (!(ggeConfig.privateKey || ggeConfig.cert)) {
    certFound = false
    if (!ggeConfig.privateKey)
      console.warn(i18n.__("couldntFindPrivateKey"))
    if (!ggeConfig.cert)
      console.warn(i18n.__("couldntFindCertificate"))
  }
  let hasDiscord = true

  if (!ggeConfig.fontPath) {
    try {
      if ([, ''].includes(ggeConfig.fontPath))
        ggeConfig.fontPath = process.platform == "linux" ?
          "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf" :
          'C:\\Windows\\Fonts\\segoeui.ttf'

      await fs.access(ggeConfig.fontPath)
    }
    catch {
      console.warn(`${i18n.__("couldntAccessFont")} ${ggeConfig.fontPath}`)
    }
  }

  if (!ggeConfig.discordToken || !ggeConfig.discordClientId) {
    console.warn(i18n.__("couldntSetupDiscord"))
    console.warn(i18n.__("configurationsMissing"))
    if (!ggeConfig.discordToken)
      console.warn('discordToken')
    if (!ggeConfig.discordClientId)
      console.warn('discordClientId')

    hasDiscord = false
  }

  let needLang = false
  async function getItemsJSON() {
    const response = await fetch('https://empire-html5.goodgamestudios.com/default/items/ItemsVersion.properties')
    const str = await response.text()

    let str2 = undefined
    try {
      str2 = (await fs.readFile('./ItemsVersion.properties')).toString()
    }
    catch { }

    let needItems = needLang = str != str2
    try {
      await fs.access('./items')
    }
    catch {
      needItems = true
      await fs.mkdir('./items')
    }
    if (needItems) {
      await fs.writeFile('./ItemsVersion.properties', str)

      const response = await fetch(`https://empire-html5.goodgamestudios.com/default/items/items_v${str.match(new RegExp(/(?!.*=).*/))[0]}.json`)
      for (const [key, value] of Object.entries(await response.json())) {
        if (!/^[A-Za-z\_]+$/.test(key))
          continue

        await fs.writeFile(`./items/${key}.json`, JSON.stringify(value))
      }
    }
  }

  async function getLangJSON() {
    try {
      try {
        await fs.access("./lang")
      } catch {
        await fs.mkdir("./lang")
      }
      await fs.access(`./lang/${i18n.getLocale()}.json`)
    }
    catch {
      needLang = true
    }
    if (needLang) {
      const response = await new Promise(async resolve => {
        const version = (await (await fetch(`https://empire-html5.goodgamestudios.com/config/languages/version.json`)).json()).languages[i18n.getLocale()]
        resolve(fetch(`https://empire-html5.goodgamestudios.com/config/languages/${version}/${i18n.getLocale()}.json`))
      })
      const str = await response.text()

      await fs.writeFile(`./lang/${i18n.getLocale()}.json`, str)
    }
  }
  async function getServerXML() {
    try {
      await fs.access('./1.xml')
    }
    catch {
      needLang = true
    }
    if (needLang) {
      const response = await fetch('https://empire-html5.goodgamestudios.com/config/network/1.xml')
      const str = await response.text()

      await fs.writeFile('./1.xml', str)
    }
  }

  await getItemsJSON()
  await getLangJSON()
  await getServerXML()

  const instances = []
  const json = await parseStringPromise((await fs.readFile('./1.xml')).toString())

  json.network.instances[0].instance.forEach(e =>
    instances.push({
      gameURL: e.server[0],
      gameServer: e.zone[0],
      gameID: e['$'].value
    }))

  let pluginData = require('./plugins')

  try {
    pluginData.push(...require('./plugins-extra'))
  } catch (e) {
    console.debug(e)
  }
  try {
    pluginData.push(...require('./plugins-personal'))
  } catch { }

  const plugins = pluginData
    .map(e => new Object({ key: path.basename(e[0]), filename: e[0], description: e[1].description, force: e[1].force, pluginOptions: e[1]?.pluginOptions, hidden: e[1].hidden }))
    .sort((a, b) => (a.force ?? 0) - (b.force ?? 0))

  pluginData = undefined

  const loginCheck = uuid =>
    !!userDatabase.prepare('SELECT * FROM Users WHERE uuid = ?').get(uuid ?? "")

  const app = express()
  app.disable('x-powered-by')
  app.use(['/admin.html', '/admin-api', '/leader.html', '/leader-api', '/defense.html', '/defense-api', '/notify-api', '/schedule-api', '/api'], (_, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    res.setHeader('Referrer-Policy', 'no-referrer')
    next()
  })

  app.use("/ggeProxyEmpire5", createProxyMiddleware({
    target: 'https://empire-html5.goodgamestudios.com',
    changeOrigin: true,
    followRedirects: true,
  }))

  app.use(bodyParser.urlencoded({ extended: true }))
  app.get('/', (_, res) => res.redirect('/index.html'))
  app.get('/1.xml', (_, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Content-Type', 'application/xml')
    res.sendFile('1.xml', { root: "." })
  })
  app.get('/assets.json', (_, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Content-Type', 'application/json')
    res.sendFile('assets.json', { root: "." })
  })
  app.post('/api', bodyParser.json(), async (req, res) => {
    const json = req.body ?? {}
    const ip = req.socket.remoteAddress
    res.setHeader('Content-Type', 'application/json')

    if (isBlocked(ip))
      return res.status(429).send(JSON.stringify({ id: 0, r: 1, error: 'Too many attempts. Try again in a few minutes.' }))

    if (json.id == 0) {
      const badLogin = () => { recordFail(ip); return res.send(JSON.stringify({ id: 0, r: 1, error: 'Invalid login details.' })) }
      if (typeof json.email_name !== 'string' || typeof json.password !== 'string' || json.password.length > 200)
        return badLogin()

      const row = userDatabase.prepare('Select * FROM Users WHERE username = ?')
        .get(json.email_name)
      if (!row)
        return badLogin()

      const hash = crypto.pbkdf2Sync(json.password, row.passwordSalt, 600000, 64, 'sha256')
      if (hash.length === row.passwordHash.length && crypto.timingSafeEqual(hash, row.passwordHash)) {
        clearFails(ip)
        res.send(JSON.stringify({ id: 0, r: 0, uuid: row.uuid }))
      }
      else
        badLogin()
    }
    else if (json.id == 1) {
      const token = ggeConfig.signupToken ?? ''
      if (!token || typeof json.token !== 'string' || json.token !== token) {
        recordFail(ip)
        return res.send(JSON.stringify({ id: 0, r: 1, error: 'Invalid Sign up details.' }))
      }
      if (typeof json.username !== 'string' || !json.username.trim() || json.username.length > 64 ||
        typeof json.password !== 'string' || json.password.length < 4 || json.password.length > 200)
        return res.send(JSON.stringify({ r: 1, error: 'Invalid Sign up details.' }))

      const salt = crypto.randomBytes(256)
      const passwordHash = crypto.pbkdf2Sync(json.password, salt, 600000, 64, 'sha256')
      const uuid = crypto.randomUUID()
      try {
        userDatabase.prepare('INSERT INTO Users (username, passwordHash, passwordSalt, uuid) VALUES(?,?,?,?)')
          .run(json.username.trim(), passwordHash, salt, uuid)
        res.send(JSON.stringify({ r: 0, uuid: uuid }))
      }
      catch (e) {
        res.send(JSON.stringify({ r: 1 }))
        console.error(e)
      }
    }
    else
      res.send(JSON.stringify({ r: 1, error: 'Unknown request.' }))
  })

  // Notifications: bell icon in the dashboard + messages/alerts from the developer
  const notifications = require('./notifications.js')({ userDatabase })
  app.post('/notify-api', bodyParser.json(), notifications.handler)

  // Admin API used by admin.html (only accounts with privilege = 1)
  app.post('/admin-api', bodyParser.json(), require('./admin.js')({
    userDatabase,
    crypto,
    loggedInUsers,
    botMap,
    isBlocked,
    recordFail,
    removeUser,
    removeBot: id => removeBot(id),
    createBot: (uuid, user) => createBot(uuid, user),
    getSpecificUser,
    notifications,
    notifyOwner: uuid =>
      loggedInUsers[uuid]?.forEach(({ ws }) => {
        try { ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]])) } catch { }
      })
  }))

  // Rest / Work schedule for every user (stops / starts ALL of that user's accounts). Used by schedule-link.js
  app.post('/schedule-api', bodyParser.json(), require('./schedule.js')({
    userDatabase,
    botMap,
    removeBot: id => removeBot(id),
    createBot: (uuid, user) => createBot(uuid, user),
    getSpecificUser,
    notifications,
    notifyOwner: uuid =>
      loggedInUsers[uuid]?.forEach(({ ws }) => {
        try { ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]])) } catch { }
      })
  }).handler)

  if (hasDiscord) {
    client.login(ggeConfig.discordToken)
    await new Promise(resolve => {
      client.once(Events.ClientReady, () => {
        resolve()
        app.get('/discordAuth', async (request, response) => {
          const tokenResponseData = await undici.request('https://discord.com/api/oauth2/token', {
            method: 'POST',
            body: new URLSearchParams({
              client_id: ggeConfig.discordClientId,
              client_secret: ggeConfig.discordClientSecret,
              code: request.query.code,
              grant_type: 'authorization_code',
              redirect_uri: `${request.protocol}://${request.hostname}:${ggeConfig.webPort}/discordAuth`,
              scope: 'identify',
            }).toString(),
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            }
          })

          const oauthData = await tokenResponseData.body.json()
          const userResult = await undici.request('https://discord.com/api/users/@me', {
            headers: {
              authorization: `${oauthData.token_type} ${oauthData.access_token}`,
            }
          })
          let discordIdentifier = await userResult.body.json()
          let guildId = request.query.guild_id
          if (!discordIdentifier.id)
            return response.send(i18n.__("missingDiscordID"))
          if (!guildId)
            return response.send(i18n.__("missingGuildID"))

          let guild = client.guilds.cache.get(guildId)
          let channelData = guild.channels.cache.map(channel => {
            if (guild.members.me.permissionsIn(channel)
              .has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]))
              return { id: channel.id, name: channel.name }

            return undefined
          }).filter(e => e !== undefined)
          let uuid = request.headers.cookie?.split('; ').find(e => e.startsWith('uuid='))
            .substring(5, Infinity)
          let valid = loginCheck(uuid)
          if (!valid)
            return response.send(i18n.__("uuidInvalid"))

          userDatabase.prepare('UPDATE Users SET discordUserId = ?, discordGuildId = ? WHERE uuid = ?')
            .run(discordIdentifier.id, guildId, uuid)

          loggedInUsers[uuid].forEach(o =>
            o.ws.send(JSON.stringify([ErrorType.Success, ActionType.GetChannels, [ggeConfig.discordClientId, channelData]])))
          return response.send('<html><script language="JavaScript" type="text/javascript">window.close()</script><body>Successful</body></html>')
        })
      })
    })
  }

  // Inject the admin tab script into the dashboard page (it only shows for admins).
  app.get('/index.html', async (_, res, next) => {
    try {
      let html = (await fs.readFile('./website/build/index.html')).toString()
      const tag = '<script src="/admin-link.js"></script><script src="/leader-link.js"></script><script src="/defense-link.js"></script><script src="/notify-link.js"></script><script src="/schedule-link.js"></script>'
      if (!html.includes('admin-link.js'))
        html = html.includes('</body>') ? html.replace('</body>', tag + '</body>') : html + tag
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.send(html)
    } catch { next() }
  })

  app.use(express.static('website/build'))

  async function createBot(uuid, user, messageBuffer, messageBufferCount) {
    messageBuffer ??= []
    messageBufferCount ??= 0
    if (user.id && botMap.get(user.id) != undefined)
      throw Error(i18n.__("gameAccountSessionAlreadyInUse"))

    let data = structuredClone(user)

    let discordCreds = uuid => {
      const row = userDatabase.prepare('SELECT * FROM Users WHERE uuid = ?').get(uuid)
      return row ? { discordGuildId: row.discordGuildId, discordUserId: row.discordUserId } : undefined
    }
    const discordData = discordCreds(uuid)
    plugins.forEach(plugin => {
      data.plugins[plugin.key] ??= {}
      if (plugin.force) {
        data.plugins[plugin.key].state = true
      }
      if (data.plugins[plugin.key]?.state) {
        data.plugins[plugin.key].filename = plugin.filename
        plugin.pluginOptions?.forEach(option => {
          let objectValue = data.plugins[plugin.key][option.key]
          if (option.key == undefined || ![, ""].includes(objectValue))
            return

          data.plugins[plugin.key][option.key] = option.default
        })
      }
    })
    const instance = instances.find(e => Number(e.gameID) == data.server)

    data.gameURL ??= instance.gameURL
    data.gameServer ??= instance.gameServer
    data.gameID ??= instance.gameID

    if (user.externalEvent == true) {
      let users = getUser(uuid)
      let bot = users.find(e => user.name == e.id && user.id != e.id && e.state)
      let getExternalEvent = (worker, alreadyStarted) => new Promise(resolve => { //TODO: add timed reject method
        let func = (obj) => {
          if (obj[0] != ActionType.GetExternalEvent)
            return
          resolve(obj[1])
          worker.off('message', func)
        }

        worker.on('message', func)

        if (alreadyStarted)
          return worker.postMessage([ActionType.GetExternalEvent])

        let a = obj => {
          if (obj[0] != ActionType.Started)
            return

          worker.postMessage([ActionType.GetExternalEvent])
          worker.off('message', a)
        }
        worker.on('message', a)
      })

      if (bot) {
        let worker = botMap.get(bot[0].id)

        let data3 = await getExternalEvent(worker, true)

        if (data3.ths.tsid == 24)
          user.gameURL = 'EmpireEx_42'

        user.gameServer = 'ep-live-temp1-game.goodgamestudios.com'
        user.tempServerData = data3
      }
      else {
        let data2 = structuredClone(user)

        plugins.forEach(plugin => {
          data2.plugins[plugin.key] ??= {}
          if (plugin.force) {
            data2.plugins[plugin.key].state = true
          }
          if (data2.plugins[plugin.key]?.state) {
            data2.plugins[plugin.key].filename = plugin.filename
            plugin.pluginOptions?.forEach(option => {
              let objectValue = data.plugins[plugin.key][option.key]
              if (option.key == undefined || ![, ""].includes(objectValue))
                return

              data2.plugins[plugin.key][option.key] = option.default
            })
          }
        })
        data2.plugins = []
        data2.externalEvent = false

        data2.gameURL ??= instance.gameURL
        data2.gameServer ??= instance.gameServer
        data2.gameID ??= instance.gameID

        const worker = new Worker('./ggeBot.js', { workerData: { ...data2, discordData } })
        worker.messageBuffer = messageBuffer
        worker.messageBufferCount = messageBufferCount
        worker.on('message', async obj => {
          switch (obj[0]) {
            case ActionType.GetLogs:
              if (!uuid)
                break
              worker.messageBuffer[worker.messageBufferCount] = [obj[1], obj[2]]
              worker.messageBufferCount = (worker.messageBufferCount + 1) % 25
              loggedInUsers[uuid]?.forEach(o => {
                if (o.viewedUser == user.id)
                  o.ws.send(JSON.stringify([ErrorType.Success, ActionType.GetLogs,
                  [worker.messageBuffer, worker.messageBufferCount]]))
              })
              break
          }
        })
        let data3 = await getExternalEvent(worker)

        let tempServerEvent = data3.sei.E.find(e => e.EID == 106)
        if (data3.glt.TSIP && data3.glt.TSZ) {
          data.gameURL = `${data3.glt.TSIP}`
          data.gameServer = data3.glt.TSZ
        }
        else if (tempServerEvent?.TSID == 24) {
          data.gameServer = 'EmpireEx_42'
          data.gameURL = 'ep-live-temp1-game.goodgamestudios.com'
        }
        else if (tempServerEvent?.TSID == 21) {
          data.gameServer = 'EmpireEx_42'
          data.gameURL = 'ep-live-temp1-game.goodgamestudios.com'
        }
        else if (data3.sei.E.find(e => e.EID == 113)) {
          data.gameServer = 'EmpireEx_45'
          data.gameURL = 'ep-live-battle1-game.goodgamestudios.com'
        }
        else {
          console.error(i18n.__("failedToJoinEventServer"))
          return await worker.terminate()
        }
        data.tempServerData = data3
        await worker.terminate()
      }
    }

    const worker = new Worker('./ggeBot.js', { workerData: { ...data, discordData } })

    worker.messageBuffer = messageBuffer
    worker.messageBufferCount = messageBufferCount

    if (user.id)
      botMap.set(user.id, worker)

    const onTerminate = () => {
      if (botMap.get(user.id) == worker) {
        botMap.set(user.id, undefined)
        if (getSpecificUser(uuid, user).state == true) {
          console.debug(`[${user.name}] ${i18n.__("restartDelay")}`)
          setTimeout(() => {
            // Re-fetch user state to ensure they didn't turn it off during the 10s wait
            user = getSpecificUser(uuid, user)
            if (user && user.state == true) {
              createBot(uuid, user, worker.messageBuffer, worker.messageBufferCount)
            } else {
              console.debug(`[${user.name}] ${i18n.__("restartCanceledReasonBotStoppedByUser")}`)
            }
          }, 1000 * (ggeConfig.secondsTillRestartBot ?? 10))
        }
      }
    }

    worker.on('message', obj => {
      switch (obj[0]) {
        case ActionType.KillBot:
          userDatabase.prepare('UPDATE SubUsers SET state = ? WHERE id = ?').run(0, user.id)
          removeBot(user.id)

          loggedInUsers[uuid]?.forEach(({ ws }) =>
            ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]])))
          break
        case ActionType.GetLogs:
          // console.log("logged something")
          worker.messageBuffer[worker.messageBufferCount] = [obj[1], obj[2]]
          worker.messageBufferCount = (worker.messageBufferCount + 1) % 25
          loggedInUsers[uuid]?.forEach(o =>
            o.viewedUser == user.id ? o.ws.send(JSON.stringify([
              ErrorType.Success,
              ActionType.GetLogs,
              [worker.messageBuffer, worker.messageBufferCount]
            ])) : undefined)
          break
        case ActionType.StatusUser:
          obj[1].id = user.id
          loggedInUsers[uuid]?.forEach(o =>
            o.ws.send(JSON.stringify([ErrorType.Success, ActionType.StatusUser, obj[1]])))
          break
        case ActionType.RemoveUser:
          worker.off('exit', onTerminate)
          removeUser(uuid, user)
          break
        case ActionType.SetUser:
          userDatabase.prepare('UPDATE SubUsers SET pass = ? WHERE uuid = ? AND id = ?')
            .run(obj[1], uuid, user.id)
          break
      }
    })

    worker.on('exit', onTerminate)

    await new Promise(resolve => {
      const func = obj => {
        if (obj[0] != ActionType.Started)
          return
        resolve()
        worker.once('exit', resolve)
        worker.off('message', func)
      }

      worker.once('exit', resolve) // worker died before "Started": do not wait forever
      worker.on('message', func)
    })

    return worker
  }

  const removeBot = id => {
    const worker = botMap.get(id)

    if (worker == undefined)
      throw i18n.__("noThreadWorker")

    botMap.delete(id)
    worker.terminate()
  }
  //Judge me
  events.on("createBot", createBot)
  events.on("removeBot", removeBot)

  // Sends a user's (new) plugin settings to its running bot. Restarts the bot when a plugin was switched on/off.
  async function pushPluginsToWorker(uuid, oldUser, user, worker) {
    for (const [key, value] of Object.entries(oldUser.plugins)) {
      if (user.plugins[key]?.state == value.state)
        continue
      removeBot(user.id)
      return await createBot(uuid, user, worker.messageBuffer, worker.messageBufferCount)
    }

    let data = structuredClone(user)

    plugins.forEach(plugin => {
      data.plugins[plugin.key] ??= {}
      if (plugin.force) {
        data.plugins[plugin.key].state = true
      }
      if (data.plugins[plugin.key]?.state) {
        data.plugins[plugin.key].filename = plugin.filename
        plugin.pluginOptions?.forEach(option => {
          let objectValue = data.plugins[plugin.key][option.key]
          if (option.key == undefined || ![, ""].includes(objectValue))
            return

          data.plugins[plugin.key][option.key] = option.default
        })
      }
    })
    worker.postMessage([ActionType.SetPluginOptions, data])
    return worker
  }

  // >>> APPLY-QUEUE
  // Changes coming from the leader / alliance defense are applied to the RUNNING bots one at a time, in the
  // background (3 s apart, 45 s max per account). A slow or broken account can't freeze the others or the
  // dashboard, and the game server isn't hit by every account re-logging in at the same second.
  const APPLY_GAP_MS = 3000, APPLY_TIMEOUT_MS = 45000
  const applyQueued = new Map()
  let applyChain = Promise.resolve()
  const queueApply = (uuid, oldUser, user) => {
    if (user.state != 1 || botMap.get(user.id) == undefined || applyQueued.has(user.id))
      return Promise.resolve()
    applyQueued.set(user.id, { uuid, oldUser })
    applyChain = applyChain.then(async () => {
      const job = applyQueued.get(user.id)
      applyQueued.delete(user.id)
      let timer
      try {
        const worker = botMap.get(user.id)
        if (!job || worker == undefined)
          return
        const fresh = getSpecificUser(job.uuid, { id: user.id })
        if (fresh.state != 1)
          return
        await Promise.race([
          pushPluginsToWorker(job.uuid, job.oldUser, fresh, worker),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), APPLY_TIMEOUT_MS) })
        ])
      } catch (e) {
        console.warn(`[Apply] ${user.name}:`, e?.message ?? e)
      } finally {
        clearTimeout(timer)
      }
      await new Promise(resolve => setTimeout(resolve, APPLY_GAP_MS))
    })
    return Promise.resolve()
  }
  // <<< APPLY-QUEUE

  const notifyOwner = uuid =>
    loggedInUsers[uuid]?.forEach(({ ws }) => {
      try { ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]])) } catch { }
    })

  // Alliance defense: admin-chosen plugins forced on the accounts that joined (or on all accounts).
  let defense

  // Safety: if the leader or the defense system fails to load, the bots and the dashboard keep working without it.
  const disabledApi = name => () => (_, res) =>
    res.status(503).send(JSON.stringify({ r: 1, error: `${name} is unavailable right now.` }))

  // Leader system: one account leads, all the other accounts of the same owner follow its plugins.
  let leader
  try {
    leader = require('./leader.js')({
      userDatabase,
      afterSync: uuid => defense?.syncAll(uuid, false),
      fs: require('node:fs'),
      // This API needs a valid random uuid, so it must not use the login IP block
      // (behind a proxy everybody shares one IP and the whole site would get locked out).
      isBlocked: () => false,
      recordFail: () => { },
      getUser,
      notifyOwner,
      // used when the leader's plugins are copied to a follower that is currently running (queued, one by one)
      applyPlugins: async (uuid, oldUser, user) => queueApply(uuid, oldUser, user)
    })
  } catch (e) {
    console.error('[Leader] failed to load, leader system is disabled:', e)
    leader = {
      handler: disabledApi('Leader'),
      getLeaderId: () => undefined,
      isLeader: () => false,
      leaderPluginsFor: () => undefined,
      syncFollowers: async () => 0
    }
  }
  app.post('/leader-api', bodyParser.json(), leader.handler({ botMap }))

  try {
    defense = require('./defense.js')({
      userDatabase,
      isBlocked: () => false,
      recordFail: () => { },
      getUser,
      notifyOwner,
      notifications,
      getPlugins: () => plugins,
      applyPlugins: async (uuid, oldUser, user) => {
        // a plugin that is new for this account must restart the bot, otherwise it would not start until the next restart
        for (const key of Object.keys(user.plugins ?? {}))
          oldUser.plugins[key] ??= { state: false }
        // applied in the background, one account at a time
        return queueApply(uuid, oldUser, user)
      }
    })
  } catch (e) {
    console.error('[Defense] failed to load, alliance defense is disabled:', e)
    defense = {
      handler: disabledApi('Alliance defense'),
      overridePlugins: () => undefined,
      syncAll: async () => 0
    }
  }
  app.post('/defense-api', bodyParser.json(), defense.handler({ botMap }))

  const users = getUser()
  for (let i = 0; i < users.length; i++) {
    let user = users[i]
    let keyRemoved = false
    for (const key of Object.keys(user.plugins)) {
      const pluginFile = plugins.find(e => e?.key == key)
      if (pluginFile != undefined)
        continue
      keyRemoved = true
      delete user.plugins[key]
    }

    if (keyRemoved) {
      user = changeUser(user.uuid, user)
    }

    if (user.state != 0)
      createBot(user.uuid, user)
        .catch(e => console.error(`[${user.name}] failed to start:`, e?.message ?? e))
  }

  const wss = new WebSocketServer({ noServer: true })
  const options = {}

  if (certFound) {
    options.key = await fs.readFile(ggeConfig.privateKey, 'utf8')
    options.cert = await fs.readFile(ggeConfig.cert, 'utf8')
  }

  const socket = (certFound ? https : http).createServer(options, app)

  socket.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${ggeConfig.webPort} is already in use (another bot or app is running).`)
      console.error(`Stop that process, or set a different "webPort" in ggeConfig.json.`)
      process.exit(1)
    }
    throw err
  })

  socket.listen(ggeConfig.webPort)

  socket.on('upgrade', (req, socket, head) =>
    wss.handleUpgrade(req, socket, head, socket =>
      wss.emit('connection', socket, req)))

  wss.addListener('connection', (ws, req) => {
    const refreshUsers = () =>
      ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]]))

    let uuid = req.headers.cookie?.split('; ').find(e => e.startsWith('uuid='))?.substring(5, Infinity)

    if (!loginCheck(uuid))
      return ws.send(JSON.stringify([ErrorType.Unauthenticated, ActionType.GetUUID, {}]))

    loggedInUsers[uuid] ??= []
    loggedInUsers[uuid].push({ ws })

    refreshUsers()

    let users = getUser(uuid)
    users.forEach(user => {
      if (user.state != 1)
        return

      let worker = botMap.get(user.id)
      if (worker == undefined)
        return

      worker.postMessage([ActionType.StatusUser])
    })
    if (hasDiscord) {
      const row = userDatabase.prepare('SELECT * FROM Users WHERE uuid = ?').get(uuid)
      try {
        if (!row.discordGuildId)
          throw i18n.__("missingGuildID")
        if (!row.discordUserId)
          throw i18n.__("missingDiscordUserID")

        let guild = client.guilds.cache.get(row.discordGuildId)
        let channelData = guild.channels.cache.map(channel => {
          if (guild.members.me.permissionsIn(channel)
            .has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]))
            return { id: channel.id, name: channel.name }

          return undefined
        }).filter((e) => e !== undefined)
        ws.send(JSON.stringify([ErrorType.Success, ActionType.GetChannels, [ggeConfig.discordClientId, channelData]]))
      }
      catch (e) {
        ws.send(JSON.stringify([ErrorType.Success, ActionType.GetChannels,
        [ggeConfig.discordClientId, ggeConfig.discordPort, undefined]]))
        console.error(e)
      }
    }

    ws.addListener('message', async event => {
      const [, action, obj] = JSON.parse(event.toString())

      switch (action) {
        case ActionType.GetUsers: {
          refreshUsers()
          break
        }
        case ActionType.StatusUser: {
          break
        }
        case ActionType.AddUser: {
          addUser(uuid, new User(obj))
          await safely('Leader', () => leader.syncFollowers(uuid, false))
          await safely('Defense', () => defense.syncAll(uuid, false))
          refreshUsers()
          break
        }
        case ActionType.RemoveUser: {
          let lastError = undefined
          for (let i = 0; i < obj.length; i++) {
            const user = obj[i]
            try {
              removeUser(uuid, user)
            }
            catch (e) {
              lastError = e
            }
          }
          if (lastError) {
            console.warn(lastError)
            ws.send(JSON.stringify([ErrorType.Generic, ActionType.RemoveUser, {}]))
          }
          refreshUsers()
          break
        }
        case ActionType.SetUser: {
          const incoming = new User(obj)
          // Followers can't keep their own plugin settings: they always take the leader's.
          const leaderPlugins = leader.leaderPluginsFor(uuid, incoming.id)
          if (leaderPlugins)
            incoming.plugins = leaderPlugins
          // Alliance defense settings are forced on member accounts.
          const defensePlugins = defense.overridePlugins(uuid, incoming.id, incoming.plugins)
          if (defensePlugins)
            incoming.plugins = defensePlugins
          let oldUser = getSpecificUser(uuid, incoming)
          let user = changeUser(uuid, incoming)
          if (user.state == 0) {
            try {
              removeBot(user.id)
            } catch (e) {
              console.warn(e)
            }
          }
          else {
            let worker = botMap.get(user.id)
            if (worker == undefined)
              worker = await createBot(uuid, user)
            else
              worker = await pushPluginsToWorker(uuid, oldUser, user, worker)
          }

          // The leader changed: copy its plugins to every follower.
          if (leader.isLeader(uuid, user.id))
            await safely('Leader', () => leader.syncFollowers(uuid, false))
          await safely('Defense', () => defense.syncAll(uuid, false))

          loggedInUsers[uuid]?.forEach(({ ws }) =>
            ws.send(JSON.stringify([ErrorType.Success, ActionType.GetUsers, [getUser(uuid), plugins.filter(e => !e.hidden)]])))
          break
        }
        case ActionType.GetLogs: {
          if (!obj) {
            loggedInUsers[uuid].find(o => o.ws == ws).viewedUser = undefined
            break
          }
          const user = new User(obj)
          const worker = botMap.get(user.id)

          if (worker == undefined)
            return ws.send(JSON.stringify([ErrorType.Generic, ActionType.GetLogs, {}]))

          let loggedInUser = loggedInUsers[uuid].find(obj => obj.ws == ws)
          loggedInUser.viewedUser = user.id
          loggedInUser.ws.send(JSON.stringify([ErrorType.Success, ActionType.GetLogs,
          [worker.messageBuffer, worker.messageBufferCount]]))
          break
        }
        default:
          ws.send(JSON.stringify([ErrorType.UnknownAction, ActionType.Unknown, {}]))
      }
    })
    ws.addListener('close', () => {
      if (!uuid)
        return
      let index = loggedInUsers[uuid].findIndex((obj) => obj.ws == ws)
      if (index == -1)
        throw Error(i18n.__("couldntFindWebClientIndex"))

      loggedInUsers[uuid].splice(index, 1)

      if (loggedInUsers[uuid].length == 0)
        loggedInUsers[uuid] = undefined
    })
  })

  const scheme = certFound ? 'https' : 'http'
  console.info(i18n.__("started"))
  console.info(`Web UI: ${scheme}://127.0.0.1:${ggeConfig.webPort}`)
}

start()

module.exports = {
  loggedInUsers,
  botMap,
  userDatabase,
  changeUser,
  getUser,
  removeUser,
  events
}
