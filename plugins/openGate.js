// Castles the gate is opened for (taken from the "mos" captures: Great Empire, Burning Sands,
// Ever Winter Glacier, Fire Peaks). Used automatically when the setting is left empty.
const DEFAULT_CASTLE_IDS = "1598384,1599064,1599062,1533623"

if (require('node:worker_threads').isMainThread) {
    module.exports = {
        pluginOptions: [
            { type: "Label", key: "gateSettings" },
            {
                type: "Text",
                key: "gateCastleIDs",
                default: DEFAULT_CASTLE_IDS
            },
            {
                type: "Text",
                key: "gateDuration",
                default: "6"
            },
            {
                // Optional safety limit for ONE gate. Empty = pay whatever the game asks.
                type: "Text",
                key: "gateMaxRubies",
                default: ""
            }
        ]
    }
    return
}

// If anything this plugin needs is missing, it switches itself OFF instead of crashing the worker
// (a crashing worker = the account restarts again and again and never gets in).
let movementEvents, castles, botConfig, playerInfo, sendXT, xtHandler
try {
    ({ movementEvents, castles } = require("../protocols.js"));
    ({ botConfig, playerInfo, sendXT, xtHandler } = require("../ggeBot.js"))
}
catch (e) {
    console.warn("openGate disabled:", e?.message ?? e)
    return
}
if (!movementEvents?.on || !castles || !botConfig || !playerInfo || !sendXT || !xtHandler?.addListener) {
    console.warn("openGate disabled: missing helpers in protocols.js / ggeBot.js")
    return
}
const pluginOptions = botConfig.plugins?.[require("path").basename(__filename).slice(0, -3)] ?? {}

// ───────────────────────── Constants ─────────────────────────
// Same attack movement types used by stationOnHit
const ATTACK_MOVEMENT_TYPES = [0, 25, 31, 24, 29]

// "6" -> 0, "12" -> 1 (same mapping as the /opengate Discord command)
const durationHours = pluginOptions.gateDuration == "12" ? 12 : 6
const cdChoice = durationHours == 12 ? 1 : 0

// Highest price accepted for one gate. Empty / 0 = no limit (pay whatever the game asks)
const maxRubies = Number(pluginOptions.gateMaxRubies) > 0 ? Number(pluginOptions.gateMaxRubies) : Infinity

// Castle IDs to protect. Empty setting -> the built-in list above
const castleWhiteList = String(pluginOptions.gateCastleIDs || DEFAULT_CASTLE_IDS)
    .split(/[,\s;]+/)
    .map(e => Number(e))
    .filter(e => Number.isFinite(e) && e > 0)

const MAX_ATTEMPTS = 5           // tries per attack (timeouts, server errors...)
const RETRY_DELAY = 1000 * 2
const REPLY_TIMEOUT = 1000 * 10
const MAX_CONFIRMS = 3           // the price may change between quote and confirmation
const FAIL_COOLDOWN = 1000 * 20  // after all attempts failed wait before the next attack event retries

// ───────────────────────── Helpers ─────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms))

// Waits for the server's "mos" answer. The bot's own waitForResult is NOT used on purpose: it stops the
// whole account worker after a few timeouts, and a missing answer must never be able to do that.
const waitMos = timeout => new Promise((resolve, reject) => {
    let timer
    const handler = (data, result) => {
        clearTimeout(timer)
        xtHandler.removeListener("mos", handler)
        resolve([Object(data), Number(result)])
    }
    timer = setTimeout(() => {
        xtHandler.removeListener("mos", handler)
        reject("TIMED_OUT")
    }, timeout)
    xtHandler.addListener("mos", handler)
})

// Sends one "mos" message and returns the server's answer. The listener is attached BEFORE sending.
const ask = async payload => {
    const reply = waitMos(REPLY_TIMEOUT)
    reply.catch(() => { })
    await sendXT("mos", JSON.stringify(payload))
    return reply
}

// Only one gate operation at a time: the answers of two castles must never be mixed up.
let queue = Promise.resolve()
const inQueue = job => {
    const run = queue.then(job, job)
    queue = run.catch(() => { })
    return run
}

// castleID -> time (ms) of the last SUCCESSFUL opening / last failed round
const lastOpened = new Map()
const lastFailed = new Map()
const busy = new Set()

const recentlyOpened = castle => {
    const last = lastOpened.get(castle.id)
    return last !== undefined && Date.now() - last < (durationHours * 60 - 2) * 60 * 1000
}
const recentlyFailed = castle => {
    const last = lastFailed.get(castle.id)
    return last !== undefined && Date.now() - last < FAIL_COOLDOWN
}

const hasPrice = obj => obj?.CC2T !== undefined && obj?.CC2T !== null && Number.isFinite(Number(obj.CC2T))

// One opening try. The game works in two steps when the gate costs rubies:
//   1) we send the request             -> the server answers with the price (CC2T)
//   2) we send it again with the price -> that confirms the payment
// The price can come with a non-zero code, so the price is looked at BEFORE the code.
// Returns "opened" | "declined" | "failed"
const tryOpen = async castle => {
    const base = { CID: castle.id, KID: castle.kingdomID, CD: cdChoice }

    let [obj, result] = await ask(base)

    for (let confirm = 0; confirm < MAX_CONFIRMS && hasPrice(obj); confirm++) {
        const price = Number(obj.CC2T)
        if (price > maxRubies) {
            console.warn(`gatePriceTooHigh castle=${castle.id} price=${price} max=${maxRubies}`)
            return "declined"
        }
        const rubies = Number(playerInfo.rubies)
        if (Number.isFinite(rubies) && rubies < price)
            console.warn(`gateRubiesLow castle=${castle.id} price=${price} have=${rubies} (trying anyway)`)

        console.info(`gateConfirm castle=${castle.id} price=${price}`)
        ;[obj, result] = await ask({ cmdID: "mos", ...base, CC2T: price })
    }

    if (hasPrice(obj)) {
        console.warn(`gatePaymentNotAccepted castle=${castle.id} code=${result} reply=${JSON.stringify(obj)}`)
        return "failed"
    }
    if (result != 0) {
        console.warn(`gateOpenFailed castle=${castle.id} kingdom=${castle.kingdomID} code=${result} reply=${JSON.stringify(obj)}`)
        return "failed"
    }
    return "opened"
}

const openGate = castle => {
    if (busy.has(castle.id))
        return
    busy.add(castle.id)
    return inQueue(async () => {
        try {
            for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
                let outcome = "failed"
                try { outcome = await tryOpen(castle) }
                catch (e) { console.warn(`gateOpenError castle=${castle.id} error=${e?.message ?? e}`) }

                if (outcome == "opened") {
                    lastOpened.set(castle.id, Date.now())
                    lastFailed.delete(castle.id)
                    console.log(`gateOpened castle=${castle.id} hours=${durationHours}`)
                    return
                }
                if (outcome == "declined")
                    break
                if (attempt < MAX_ATTEMPTS)
                    await sleep(RETRY_DELAY)
            }
            lastFailed.set(castle.id, Date.now())
        }
        finally {
            busy.delete(castle.id)
        }
    })
}

// ───────────────────────── Main ─────────────────────────
movementEvents.on("outgoing", async (/** @type {import("../protocols.js").ClassTypes.Movement} */ movement) => {
  try {
    if (!ATTACK_MOVEMENT_TYPES.includes(movement.type))
        return
    if (movement.targetOwner?.ownerID != playerInfo.playerID)
        return
    if (movement.targetOwner.remainingPeaceTime > 0)
        return console.info("notOpeningGate", "underBird")
    if (movement.targetOwner.remainingNoobTime > 0)
        return console.info("notOpeningGate", "noobProtection")

    // Castle being hit
    const castleID = movement.targetAttack?.extraData?.[0]
    const kingdomID = movement.kingdomID
    const castle = castles.find(a => a.kingdomID == kingdomID && a.id == castleID)
    if (!castle)
        return console.warn(`castleNotFound castle=${castleID} kingdom=${kingdomID}`)

    if (castleWhiteList.length > 0 && !castleWhiteList.includes(Number(castle.id)))
        return

    if (recentlyOpened(castle) || recentlyFailed(castle))
        return

    await openGate(castle)
  }
  catch (e) {
    console.warn("gateHandlerError", e?.message ?? e)
  }
})
