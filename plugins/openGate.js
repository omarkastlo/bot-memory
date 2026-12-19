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
                type: "Checkbox",
                key: "openGateOnAttack",
                default: true
            },
            {
                type: "Checkbox",
                key: "keepGateOpen",
                default: false
            }
        ]
    }
    return
}

const { movementEvents, castles } = require("../protocols.js")
const { events, botConfig, playerInfo, sendXT, waitForResult } = require("../ggeBot.js")
const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

// Same attack movement types used by the Discord incoming-attack alerts
const ATTACK_TYPES = [0, 25, 31, 24, 29]

// "6" -> 0, "12" -> 1 (same mapping as the /opengate Discord command)
const durationHours = pluginOptions.gateDuration == "12" ? 12 : 6
const cdChoice = durationHours == 12 ? 1 : 0

const openOnAttack = pluginOptions.openGateOnAttack !== false
const keepOpen = !!pluginOptions.keepGateOpen

const castleIDs = String(pluginOptions.gateCastleIDs ?? "")
    .split(/[,\s;]+/)
    .map(e => Number(e))
    .filter(e => Number.isFinite(e) && e > 0)

// Open gate command ("mos"), sent directly so no change to protocols.js is needed
const sendOpenGate = async (areaID, kingdomID, cd) => {
    await sendXT("mos", JSON.stringify({ CID: areaID, KID: kingdomID, CD: cd }))
    const [, result] = await waitForResult("mos", 1000 * 10)
    return result
}

// castleID -> time (ms) when we last opened the gate
const lastOpened = new Map()
const busy = new Set()

const getConfiguredCastles = () =>
    castles.filter(castle => castleIDs.includes(Number(castle.id)))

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
        console.warn("gateOpenError", castle.id, e)
    }
    finally {
        busy.delete(castle.id)
    }
}

// Don't pay twice for a gate that we opened recently
const recentlyOpened = castle => {
    const last = lastOpened.get(castle.id)
    return last !== undefined && Date.now() - last < (durationHours * 60 - 2) * 60 * 1000
}

if (castleIDs.length == 0)
    return console.warn("gateCastleIDsEmpty")

if (openOnAttack) {
    movementEvents.on("outgoing", async (/** @type {import("../protocols.js").ClassTypes.Movement} */ movement) => {
        if (!ATTACK_TYPES.includes(movement.type))
            return
        if (movement.targetOwner.ownerID !== playerInfo.playerID)
            return
        if (movement.sourceOwner.ownerID === playerInfo.playerID)
            return

        // Open the gates of the castles the player picked in this kingdom
        const targets = getConfiguredCastles().filter(c => c.kingdomID == movement.kingdomID)
        for (const castle of targets) {
            if (!recentlyOpened(castle))
                await openGate(castle)
        }
    })
}

if (keepOpen) {
    const keepGateOpenTick = async () => {
        for (const castle of getConfiguredCastles()) {
            if (!recentlyOpened(castle))
                await openGate(castle)
        }
    }
    events.once("load", () => {
        setInterval(keepGateOpenTick, 1000 * 60 * 5)
        keepGateOpenTick()
    })
}
