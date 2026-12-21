if (require('node:worker_threads').isMainThread)
    return module.exports = {
        pluginOptions: [
            { type: "Label", key: "horseSettings" },
            {
                type: "Checkbox",
                key: "useFeather",
                default: false
            },
            {
                type: "Checkbox",
                key: "useCoin",
                default: false
            },
            { type: "Label", key: "stationSettings" },
            {
                type: "Text",
                key: "commanderWhiteList",
                default: "1-99"
            },
            {
                type: "Text",
                key: "minCastleTroopCount",
                default: "1000"
            },
            {
                type: "Text",
                key: "minHitTroopCount",
                default: "1000"
            },
            {
                type: "Text",
                key: "minTroopSendCount",
                default: "0"
            },
            {
                type: "Text",
                key: "stationTime",
                default: "12"
            },
            {
                type: "Checkbox",
                key: "autoNearest",
                default: false
            },
            {
                type: "Text",
                key: "scanRadius",
                default: "50"
            },
            { type: "Label", key: "stationCoords" },
            {
                type: "Text",
                key: "coordsEmpire"
            },
            {
                type: "Text",
                key: "coordsEmpire2"
            },
            {
                type: "Text",
                key: "coordsGlacier"
            },
            {
                type: "Text",
                key: "coordsGlacier2"
            },
            {
                type: "Text",
                key: "coordsSands"
            },
            {
                type: "Text",
                key: "coordsSands2"
            },
            {
                type: "Text",
                key: "coordsPeaks"
            },
            {
                type: "Text",
                key: "coordsPeaks2"
            },
            {
                type: "Text",
                key: "coordsStorm"
            },
            {
                type: "Text",
                key: "coordsStorm2"
            }
        ]
    }

const { botConfig, sendXT, waitForResult, playerInfo } = require('../ggeBot.js')
const { KingdomID, AreaType, movementEvents, castles, ClientCommands } = require('../protocols')
const { tryTakeCommander, freeCommander } = require('./commander.js')
const err = require('../err.json')

const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

// ───────────────────────── Constants ─────────────────────────
const ATTACK_MOVEMENT_TYPES = [0, 25, 31, 24, 29]
const CHUNK_SIZE = 10
const MAX_SCAN_RADIUS = 50
const MAX_TARGETS = 5
const BLACKLIST_MS = 30 * 60 * 1000
const TARGET_TYPES = [AreaType.mainCastle, AreaType.externalKingdom, AreaType.outpost]

/** key -> expiry. Per account (every account runs in its own worker). */
const blacklist = new Map()
const handledMovements = new Set()
let queue = Promise.resolve()

// ───────────────────────── Helpers ─────────────────────────
function parseCoords(str) {
    const match = str?.match(/(\d+)\s*[:,\s]\s*(\d+)/)
    return match ? { x: parseInt(match[1]), y: parseInt(match[2]) } : null
}

function getManualTargets(kingdomID) {
    const names = { 0: "Empire", 1: "Sands", 2: "Glacier", 3: "Peaks", 4: "Storm" }
    const n = names[kingdomID]
    if (!n) return []
    return [pluginOptions["coords" + n], pluginOptions["coords" + n + "2"]]
        .map(parseCoords)
        .filter(Boolean)
}

function countUnits(list) {
    return (list ?? []).reduce((sum, e) => sum + e.amount, 0)
}

/** Castles of protected alliance members around our castle, nearest first. */
async function findProtectedTargets(castle, kingdomID) {
    const { x, y } = castle.areaInfo
    const radius = Math.min(parseInt(pluginOptions.scanRadius) || MAX_SCAN_RADIUS, MAX_SCAN_RADIUS)
    try {
        // One window around our own castle, so the response is never empty.
        const area = await ClientCommands.getAreaInfo(kingdomID,
            Math.max(0, x - radius), Math.max(0, y - radius), x + radius, y + radius)

        const owners = area.ownerInfo ?? []
        const friends = owners.filter(o =>
            o.ownerID != playerInfo.playerID &&
            o.allianceID > 0 && o.allianceID == playerInfo.alliance.id &&
            o.remainingPeaceTime > 0)

        const targets = friends
            .flatMap(o => o.castlePositionList ?? [])
            .filter(c => c.kingdomID == kingdomID && TARGET_TYPES.includes(c.type))
            .map(c => ({ x: Number(c.X), y: Number(c.Y), distance: Math.hypot(c.X - x, c.Y - y) }))
            .filter(c => Math.abs(c.x - x) <= radius && Math.abs(c.y - y) <= radius)
            .sort((a, b) => a.distance - b.distance)

        console.info("autoStation", ` owners=${owners.length} protectedAllies=${friends.length} targets=${targets.length}`)
        return targets
    } catch (e) {
        console.warn("autoStation", ` scan failed: ${e?.message ?? e}`)
        return []
    }
}

async function getTargets(castle, kingdomID) {
    const auto = pluginOptions.autoNearest ? await findProtectedTargets(castle, kingdomID) : []
    const now = Date.now()
    const seen = new Set()
    return [...auto, ...getManualTargets(kingdomID)]
        .filter(t => {
            const key = `${kingdomID}_${t.x}_${t.y}`
            if (seen.has(key) || blacklist.get(key) > now) return false
            return seen.add(key)
        })
        .slice(0, MAX_TARGETS)
}

function getAvailableTroops(castle) {
    const minSend = parseInt(pluginOptions.minTroopSendCount || "0")
    return (castle.unitInventory ?? [])
        .filter(u => u.amount > 0 && u.unitInfo?.role && u.amount >= minSend)
        .map(u => [u.unitInfo.wodID, u.amount])
}

function removeFromInventory(castle, chunk) {
    for (const [wodID, amount] of chunk) {
        const unit = castle.unitInventory.find(u => u.unitInfo?.wodID == wodID)
        if (unit) unit.amount = Math.max(0, unit.amount - amount)
    }
}

/**
 * Sends one chunk with "cds". Returns the server result code,
 * or "unknown" if there was no answer (never resend in that case).
 */
async function sendChunk(castle, target, lord, chunk) {
    const plain = {
        SID: castle.id,
        TX: target.x,
        TY: target.y,
        LID: lord.lordID,
        WT: parseInt(pluginOptions.stationTime || "12"),
        HBW: -1,
        BPC: 0,
        PTT: 0,
        SD: 0,
        A: chunk
    }
    const attempts = [plain]
    if (pluginOptions.useFeather || pluginOptions.useCoin)
        attempts.unshift({ ...plain, BPC: pluginOptions.useCoin ? 1 : 0, PTT: pluginOptions.useFeather ? 1 : 0 })

    let result
    for (const payload of attempts) {
        try {
            const response = waitForResult("cds", 1000 * 10)
            response.catch(() => { })
            await sendXT("cds", JSON.stringify(payload))
            result = (await response)[1]
        } catch (e) {
            console.warn("failedToSendTroopsOver", `no answer from cds: ${e?.message ?? e}`)
            return "unknown"
        }
        // Only an explicit, non-position rejection is worth retrying without feather/coin
        if (result === 0 || err[result] == "INVALID_POSITION") break
    }
    return result
}

async function moveTroops(castle, kingdomID) {
    let troops = getAvailableTroops(castle)
    if (troops.length === 0)
        return console.info("troopsMovedOver", "0")

    const targets = await getTargets(castle, kingdomID)
    if (targets.length === 0)
        return console.warn("noValidCoordsConfiguredForKingdom", KingdomID[kingdomID] ?? kingdomID)

    const chunks = []
    for (let i = 0; i < troops.length; i += CHUNK_SIZE)
        chunks.push(troops.slice(i, i + CHUNK_SIZE))

    let busyLords = 0
    for (let targetIndex = 0; chunks.length > 0 && targetIndex < targets.length;) {
        const target = targets[targetIndex]
        const lord = await tryTakeCommander(pluginOptions.commanderWhiteList)
        if (!lord)
            return console.warn("failedToSendTroopsOver", `no free commander, ${chunks.length} chunk(s) left`)

        console.log("tryingToSendTo", ` ${target.x}:${target.y} ${KingdomID[kingdomID] ?? kingdomID}`)
        const result = await sendChunk(castle, target, lord, chunks[0])

        if (result === 0) {
            removeFromInventory(castle, chunks.shift())
            continue
        }
        // The command may have gone through: keep the lord reserved and stop
        if (result === "unknown")
            return console.warn("failedToSendTroopsOver", "no answer from server, check movements manually")

        // The lord really is busy: keep it reserved and take another one
        if (err[result] == "LORD_IS_USED" && ++busyLords <= 2)
            continue

        freeCommander(lord.lordID)

        if (["LORD_IS_USED", "MISSING_UNITS", "CANT_START_NEW_ARMIES"].includes(err[result]))
            return console.warn("failedToSendTroopsOver", `${err[result]} - stopped`)

        console.warn("failedToSendTroopsOver", `${target.x}:${target.y} rejected: ${err[result] ?? result}`)
        blacklist.set(`${kingdomID}_${target.x}_${target.y}`, Date.now() + BLACKLIST_MS)
        targetIndex++
    }

    if (chunks.length > 0)
        console.warn("failedToSendTroopsOver", `all targets failed, ${chunks.length} chunk(s) still in castle`)
}

// ───────────────────────── Main ─────────────────────────
movementEvents.on("outgoing", (/** @type {import("../protocols.js").ClassTypes.Movement} */ movement) => {
    if (!ATTACK_MOVEMENT_TYPES.includes(movement.type))
        return
    if (movement.targetOwner?.ownerID != playerInfo.playerID)
        return
    if (movement.targetOwner.remainingPeaceTime > 0)
        return console.info("notFleeing", "underBird")
    if (movement.targetOwner.remainingNoobTime > 0)
        return console.info("notFleeing", "noobProtection")

    // Size of the incoming hit
    if (movement.canSeeArmy) {
        const hitUnits =
            countUnits(movement.left) +
            countUnits(movement.right) +
            countUnits(movement.middle) +
            countUnits(movement.courtyard)

        if (hitUnits < parseInt(pluginOptions.minHitTroopCount))
            return console.info("notFleeing", "troopCountTooSmall")
    }

    // Castle being hit
    const castle = castles.find(a => a.kingdomID == movement.kingdomID && a.id == movement.targetAttack.extraData[0])
    if (!castle)
        return console.warn("castleNotFound", movement.targetAttack?.extraData?.[0])

    if (countUnits(castle.unitInventory) < parseInt(pluginOptions.minCastleTroopCount))
        return console.info("notFleeing", "tooLittleTroopsInCastle")

    // The same movement is emitted again when the army becomes visible
    if (handledMovements.has(movement.id))
        return
    handledMovements.add(movement.id)

    // One send at a time, so two hits never share a "cds" answer
    queue = queue
        .then(() => moveTroops(castle, movement.kingdomID))
        .catch(e => console.warn("failedToSendTroopsOver", e?.message ?? String(e)))
})
