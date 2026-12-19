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
            }
        ]
    }
    return
}

// If anything this plugin needs is missing, it switches itself OFF instead of crashing the worker
// (a crashing worker = the account restarts again and again and never gets in).
let movementEvents, castles, botConfig, playerInfo, sendXT, waitForResult
try {
    ({ movementEvents, castles } = require("../protocols.js"));
    ({ botConfig, playerInfo, sendXT, waitForResult } = require("../ggeBot.js"))
}
catch (e) {
    console.warn("openGate disabled:", e?.message ?? e)
    return
}
if (!movementEvents?.on || !castles || !botConfig || !playerInfo || !sendXT || !waitForResult) {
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

// Optional whitelist. Empty = every castle that gets attacked
const castleWhiteList = String(pluginOptions.gateCastleIDs ?? "")
    .split(/[,\s;]+/)
    .map(e => Number(e))
    .filter(e => Number.isFinite(e) && e > 0)

// ───────────────────────── Helpers ─────────────────────────
// Open gate command ("mos"), sent directly so no change to protocols.js is needed
const sendOpenGate = async (areaID, kingdomID, cd) => {
    await sendXT("mos", JSON.stringify({ CID: areaID, KID: kingdomID, CD: cd }))
    const [, result] = await waitForResult("mos", 1000 * 10)
    return result
}

// castleID -> time (ms) when we last opened the gate (don't pay twice for the same gate)
const lastOpened = new Map()
const busy = new Set()

const recentlyOpened = castle => {
    const last = lastOpened.get(castle.id)
    return last !== undefined && Date.now() - last < (durationHours * 60 - 2) * 60 * 1000
}

const openGate = async castle => {
    if (busy.has(castle.id))
        return
    busy.add(castle.id)
    try {
        const result = await sendOpenGate(castle.id, castle.kingdomID, cdChoice)
        if (result == 0) {
            lastOpened.set(castle.id, Date.now())
            console.log("gateOpened", castle.id, durationHours + "h")
        }
        else
            console.warn("gateOpenFailed", castle.id, result)
    }
    catch (e) {
        console.warn("gateOpenError", castle.id, e?.message ?? e)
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

    if (recentlyOpened(castle))
        return

    await openGate(castle)
  }
  catch (e) {
    console.warn("gateHandlerError", e?.message ?? e)
  }
})
