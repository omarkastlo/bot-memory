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
const { KingdomID, movementEvents, castles } = require('../protocols')
const { waitForCommanderAvailable } = require('../addons/commander')

const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

// ───────────────────────── Constants ─────────────────────────
const ATTACK_MOVEMENT_TYPES = [0, 25, 31, 24, 29]
const CHUNK_SIZE = 10
const MAX_RETRIES = 10
const RETRY_DELAY_MS = 500
const WATCH_INTERVAL_MS = 3000          // how often to re-check the castle for troops while a hit is incoming
const WATCH_FALLBACK_MS = 60 * 60 * 1000 // used if the hit's remaining time can't be read
const WATCH_BUFFER_MS = 10 * 1000

// ───────────────────────── Helpers ─────────────────────────
function parseCoords(str) {
    if (!str) return null
    const match = str.match(/(\d+)\s*[:,\s]\s*(\d+)/)
    if (match)
        return { x: parseInt(match[1]), y: parseInt(match[2]) }
    return null
}

function getCoordStrForKingdom(kingdomID) {
    switch (kingdomID) {
        case 0: return pluginOptions.coordsEmpire
        case 1: return pluginOptions.coordsStorm
        case 2: return pluginOptions.coordsGlacier
        case 3: return pluginOptions.coordsSands
        case 4: return pluginOptions.coordsPeaks
        default: return ""
    }
}

function getTargetsForKingdom(kingdomID) {
    const names = { 0: "Empire", 1: "Storm", 2: "Glacier", 3: "Sands", 4: "Peaks" }
    const n = names[kingdomID]
    if (!n) return []
    return [pluginOptions["coords" + n], pluginOptions["coords" + n + "2"]]
        .map(parseCoords)
        .filter(Boolean)
}

function countUnits(list) {
    return (list ?? []).reduce((sum, e) => sum + e.amount, 0)
}

function getAvailableTroops(castle) {
    const minSend = parseInt(pluginOptions.minTroopSendCount || "0")
    const result = []
    for (const unit of castle.unitInventory ?? []) {
        if (unit.amount <= 0) continue
        if (!unit.unitInfo?.role) continue
        if (unit.amount >= minSend)
            result.push([unit.unitInfo.wodID, unit.amount])
    }
    return result
}

/**
 * Sends one chunk with "cds".
 * Tries feather/coin first (if enabled), then ALWAYS falls back to plain.
 * Returns: "ok" | "invalid" (every attempt gave INVALID_POSITION) | "fail"
 */
async function sendChunk(castle, targetArea, lord, chunk) {
    // Feather/coin are intentionally ignored: they caused INVALID_POSITION / C2_CONFIRMATION_REQUIRED
    const useFeather = false
    const useCoin = false

    const basePayload = {
        SID: castle.id,
        TX: targetArea.x,
        TY: targetArea.y,
        LID: lord.lordID,
        WT: parseInt(pluginOptions.stationTime || "12"),
        HBW: -1,
        BPC: 0,
        PTT: 0,
        SD: 0,
        A: chunk
    }

    const attempts = []
    if (useFeather || useCoin) {
        attempts.push({
            label: `feather=${useFeather} coin=${useCoin}`,
            payload: { ...basePayload, BPC: useCoin ? 1 : 0, PTT: useFeather ? 1 : 0 }
        })
    }
    attempts.push({ label: "plain", payload: basePayload })

    let allInvalid = true
    for (const attempt of attempts) {
        try {
            console.debug(`cds [${attempt.label}] ${JSON.stringify(attempt.payload)}`)
            await sendXT("cds", JSON.stringify(attempt.payload))
            const [, result] = await waitForResult("cds", 1000 * 10)

            if (result === 0)
                return "ok"

            console.warn("failedToSendTroopsOver", `cds error result: ${result} (${attempt.label})`)
            if (result !== 6) allInvalid = false
        } catch (e) {
            allInvalid = false
            console.warn("failedToSendTroopsOver", `cds exception (${attempt.label}): ${e?.message ?? e}`)
        }
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS))
    }
    return allInvalid ? "invalid" : "fail"
}

function getWatchMs(movement) {
    const sec = [movement.remainingTravelTime, movement.remainingTime, movement.timeLeft, movement.remainingSeconds]
        .find(v => typeof v === "number" && v >= 0)
    return (sec != null ? sec * 1000 : WATCH_FALLBACK_MS) + WATCH_BUFFER_MS
}

// castleId -> { deadline } : one watcher per castle, extended if more hits arrive
const watchers = new Map()

const withTimeout = (promise, ms, label) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), ms))
])

// One sending job at a time per castle (prevents parallel sends of the same troops).
// A job that hangs is abandoned after 5 minutes so it can never block future hits.
const castleLocks = new Map()
function withCastleLock(castleId, fn) {
    const prev = castleLocks.get(castleId) ?? Promise.resolve()
    const next = prev.catch(() => { }).then(() => withTimeout(fn(), 5 * 60 * 1000, "sendAll"))
    castleLocks.set(castleId, next)
    return next
}

// ───────────────────────── Main ─────────────────────────
movementEvents.on("outgoing", async (/** @type {import("../protocols.js").ClassTypes.Movement} */ movement) => {
    if (!ATTACK_MOVEMENT_TYPES.includes(movement.type))
        return
    if (movement.targetOwner?.ownerID != playerInfo.playerID)
        return
    if (movement.targetOwner.remainingPeaceTime > 0)
        return console.info("notFleeing", "underBird")
    if (movement.targetOwner.remainingNoobTime > 0)
        return console.info("notFleeing", "noobProtection")

    // Castle being hit (always supported: no minimum troop / hit-size checks, so EVERY hit triggers support)
    const castleID = movement.targetAttack?.extraData?.[0]
    const kingdomID = movement.kingdomID
    const findCastle = () => castles.find(a => a.kingdomID == kingdomID && a.id == castleID)
    if (!findCastle())
        return console.warn("castleNotFound", castleID)

    // Destination coords for this kingdom (first + backup)
    const targets = getTargetsForKingdom(movement.kingdomID)
    if (targets.length === 0)
        return console.warn("noValidCoordsConfiguredForKingdom", KingdomID[movement.kingdomID] ?? movement.kingdomID)

    const sendAll = () => withCastleLock(castleID, async () => {
        let attemptCount = 0
        let targetIndex = 0

        while (attemptCount < MAX_RETRIES) {
            const castle = findCastle()
            if (!castle) break
            const troops = getAvailableTroops(castle)

            if (troops.length === 0) {
                console.info("troopsMovedOver", "0")
                break
            }

            const targetArea = targets[targetIndex % targets.length]
            let anyFailed = false

            for (let i = 0; i < troops.length; i += CHUNK_SIZE) {
                const chunk = troops.slice(i, i + CHUNK_SIZE)

                let lord
                try {
                    lord = await withTimeout(waitForCommanderAvailable(pluginOptions.commanderWhiteList), 60000, "commander")
                } catch (e) {
                    console.warn("failedToSendTroopsOver", `commander error: ${e?.message ?? e}`)
                    anyFailed = true
                    break
                }

                console.log("tryingToSend", `${movement.targetAttack.x}:${movement.targetAttack.y}`, "tryingToSendTo",
                    `${targetArea.x}:${targetArea.y} ${KingdomID[movement.kingdomID] ?? movement.kingdomID}`)

                let res = await sendChunk(castle, targetArea, lord, chunk)
                if (res === "ok") continue

                // Chunk failed: don't give up, send each unit type on its own
                for (const unit of chunk) {
                    const single = await withTimeout(waitForCommanderAvailable(pluginOptions.commanderWhiteList), 60000, "commander").catch(() => null)
                    if (!single) { anyFailed = true; continue }
                    const r = await sendChunk(castle, targetArea, single, [unit])
                    if (r !== "ok") anyFailed = true
                }
            }

            if (!anyFailed) break

            attemptCount++
            // Any failure: rotate to the next coords (wraps around to the first one)
            targetIndex++
            const next = targets[targetIndex % targets.length]
            const remaining = getAvailableTroops(findCastle() ?? { unitInventory: [] }).reduce((s, t) => s + t[1], 0)
            console.warn("failedToSendTroopsOver",
                `retry ${attemptCount}/${MAX_RETRIES} - ${remaining} troops remaining - next coords ${next.x}:${next.y}`)
            await new Promise(r => setTimeout(r, RETRY_DELAY_MS))
        }

        if (attemptCount >= MAX_RETRIES)
            console.warn("failedToSendTroopsOver", `max retries (${MAX_RETRIES}) reached`)
    })

    // Keep watching the castle until the hit lands: every time troops are in the castle, send them out again
    const deadline = Date.now() + getWatchMs(movement)
    const existing = watchers.get(castleID)
    if (existing) {
        existing.deadline = Math.max(existing.deadline, deadline)
        return
    }
    const watcher = { deadline }
    watchers.set(castleID, watcher)
    try {
        while (Date.now() < watcher.deadline) {
            const c = findCastle()
            if (c && getAvailableTroops(c).length > 0)
                await sendAll().catch(e => console.warn("failedToSendTroopsOver", `sendAll: ${e?.message ?? e}`))
            await new Promise(r => setTimeout(r, WATCH_INTERVAL_MS))
        }
    } finally {
        watchers.delete(castleID)
    }
})
