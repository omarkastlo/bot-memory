if (require('node:worker_threads').isMainThread) {
    module.exports = {
        pluginOptions: [
            { type: "Label", key: "gateSettings" },
            {
                type: "Text",
                key: "gateCastleIDs",
                default: ""
            },
            {
                type: "Text",
                key: "gateDuration",
                default: "6"
            },
            {
                // Highest ruby price the bot may pay for ONE gate. 0 = never pay.
                type: "Text",
                key: "gateMaxRubies",
                default: "450"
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

// Max rubies we accept to pay for one gate (0 = never pay)
const maxRubies = Math.max(0, Number(pluginOptions.gateMaxRubies ?? 450) || 0)

// Optional whitelist. Empty = every castle that gets attacked
const castleWhiteList = String(pluginOptions.gateCastleIDs ?? "")
    .split(/[,\s;]+/)
    .map(e => Number(e))
    .filter(e => Number.isFinite(e) && e > 0)

const MAX_ATTEMPTS = 3          // tries for one attack when the server does not answer / errors
const RETRY_DELAY = 1000 * 3
const FAIL_COOLDOWN = 1000 * 60 // after a failed/declined opening wait before trying again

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

// castleID -> time (ms) of the last SUCCESSFUL opening / last failed try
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

// Opens the gate ("mos"). The game works in two steps when it costs rubies:
//   1) we send the request            -> the server answers with the price (CC2T)
//   2) we send it again with that price (and cmdID) to confirm the payment
// Returns "opened" | "declined" | "failed"
const tryOpen = async castle => {
    const base = { CID: castle.id, KID: castle.kingdomID, CD: cdChoice }

    const firstReply = waitMos(1000 * 10)
    firstReply.catch(() => { })
    await sendXT("mos", JSON.stringify(base))
    const [obj, result] = await firstReply
    if (result != 0) {
        console.warn("gateOpenFailed", castle.id, result)
        return "failed"
    }

    const price = Number(obj?.CC2T)
    if (!obj?.CC2T || !Number.isFinite(price))
        return "opened"            // free opening, nothing to confirm

    if (maxRubies <= 0 || price > maxRubies) {
        console.warn("gatePriceTooHigh", castle.id, price, "max", maxRubies)
        return "declined"
    }
    const rubies = Number(playerInfo.rubies)
    if (Number.isFinite(rubies) && rubies < price) {
        console.warn("gateNotEnoughRubies", castle.id, price, "have", rubies)
        return "declined"
    }

    const secondReply = waitMos(1000 * 10)
    secondReply.catch(() => { })
    await sendXT("mos", JSON.stringify({ cmdID: "mos", ...base, CC2T: price }))
    const [, result2] = await secondReply
    if (result2 != 0) {
        console.warn("gatePaymentFailed", castle.id, result2)
        return "failed"
    }
    console.log("gatePaid", castle.id, price)
    return "opened"
}

const openGate = async castle => {
    if (busy.has(castle.id))
        return
    busy.add(castle.id)
    try {
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            let outcome = "failed"
            try { outcome = await tryOpen(castle) }
            catch (e) { console.warn("gateOpenError", castle.id, e?.message ?? e) }

            if (outcome == "opened") {
                lastOpened.set(castle.id, Date.now())
                lastFailed.delete(castle.id)
                console.log("gateOpened", castle.id, durationHours + "h")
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
        return console.warn("castleNotFound", castleID)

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
