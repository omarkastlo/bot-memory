if (require('node:worker_threads').isMainThread) {
    return module.exports = {
        pluginOptions: [
            { type: "Text", key: "commanderWhiteList", default: "1-99" },

            // إحداثيات الهدف لكل مملكة: x:y  (اتركه فارغاً لتجاهل المملكة)
            { type: "Text", key: "المملكة الخضراء (الإمبراطورية الكبرى)", default: "" },
            { type: "Text", key: "الجليد الأبدي", default: "" },
            { type: "Text", key: "الرمال الحارقة", default: "" },
            { type: "Text", key: "قمم النار", default: "" },
            { type: "Text", key: "جزر العاصفة", default: "" },

            { type: "Checkbox", key: "attackLeft", default: true },
            { type: "Select", key: "troopTypeLeft", selection: ["رماة هجوم (Ranged Attack)", "مشاة هجوم (Melee Attack)"], default: "0" },
            { type: "Checkbox", key: "attackMiddle", default: true },
            { type: "Select", key: "troopTypeMiddle", selection: ["رماة هجوم (Ranged Attack)", "مشاة هجوم (Melee Attack)"], default: "1" },
            { type: "Checkbox", key: "attackRight", default: true },
            { type: "Select", key: "troopTypeRight", selection: ["رماة هجوم (Ranged Attack)", "مشاة هجوم (Melee Attack)"], default: "0" },

            { type: "Checkbox", key: "randomTroopCount", default: false },
            { type: "Checkbox", key: "useFeather", default: false },
            { type: "Text", key: "targetLevel", default: "70" },      // يحدد سعة الجناحين والوسط
            { type: "Text", key: "minTroopCount", default: "100" }
        ]
    }
}

const path = require('node:path')
const pretty = require('pretty-time')
const { botConfig, sendXT, waitForResult, events } = require('../ggeBot.js')
const { castles, KingdomID, AreaType, movementEvents } = require('../protocols.js')
const { waitForCommanderAvailable, freeCommander, useCommander } = require('./commander.js')
const {
    getAttackInfo, assignUnit, waitToAttack,
    getAmountSoldiersFlank, getAmountSoldiersFront
} = require('./attack/attack.js')
const err = require('../err.json')

const pluginKey = path.basename(__filename, '.js')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const getOptions = () => botConfig?.plugins?.[pluginKey] ?? {}

// المملكة -> مفتاح الإعداد (1 = جزر العاصفة)
const KINGDOMS = [
    { kid: KingdomID.greatEmpire, key: "المملكة الخضراء (الإمبراطورية الكبرى)" },
    { kid: KingdomID.everWinterGlacier, key: "الجليد الأبدي" },
    { kid: KingdomID.burningSands, key: "الرمال الحارقة" },
    { kid: KingdomID.firePeaks, key: "قمم النار" },
    { kid: 1, key: "جزر العاصفة" }
]

function parseStrictCoords(raw) {
    if (raw === undefined || raw === null) return null
    const m = String(raw).trim().match(/^(\d+)\s*[:,\s]\s*(\d+)$/)
    if (!m) return null
    const x = parseInt(m[1], 10), y = parseInt(m[2], 10)
    return x > 0 && y > 0 ? { x, y } : null
}

// جنود الهجوم فقط (بدون أدوات) — نسخ من الكميات حتى لا نعدل المخزون الأصلي
function extractAttackTroops(castle) {
    const melee = [], ranged = []
    for (const unit of castle?.unitInventory ?? []) {
        const info = unit?.unitInfo
        if (!info || Number(unit.amount) <= 0) continue
        if (info.wodID == 277 || info.fightType != 0) continue
        const copy = { unitInfo: info, amount: Number(unit.amount) }
        if (info.role == "melee") melee.push(copy)
        else if (info.role == "ranged") ranged.push(copy)
    }
    melee.sort((a, b) => Number(a.unitInfo.meleeAttack ?? 0) - Number(b.unitInfo.meleeAttack ?? 0))
    ranged.sort((a, b) => Number(a.unitInfo.rangeAttack ?? 0) - Number(b.unitInfo.rangeAttack ?? 0))
    return { melee, ranged }
}

const countTroops = p => [...p.melee, ...p.ranged].reduce((s, u) => s + u.amount, 0)

// النوع المفضل أولاً ثم الآخر كاحتياط (نفس كائنات الوحدات مشتركة بين الجهات)
function buildRolePool(pools, selectIndex) {
    const preferMelee = String(selectIndex) === "1"
    return preferMelee ? [...pools.melee, ...pools.ranged] : [...pools.ranged, ...pools.melee]
}

function assignSideTroops(side, pool, baseCap, random) {
    if (!side || !side.U?.length || baseCap <= 0) return 0
    const available = pool.reduce((s, u) => s + Math.max(0, u.amount), 0)
    let cap = Math.min(baseCap, available)
    if (cap <= 0) return 0
    if (random) cap = Math.floor(Math.random() * cap) + 1

    let remaining = cap
    for (const slot of side.U) {
        if (remaining <= 0) break
        remaining -= assignUnit(slot, pool, remaining)
    }
    return cap - remaining
}

function findCastle(kid) {
    return castles.find(c => c.kingdomID == kid && c.areaInfo?.type == AreaType.mainCastle)
        ?? castles.find(c => c.kingdomID == kid)
}

// هجوم واحد (أمر cra) — يرجع true عند النجاح
async function attackOnce(kid, target, opts) {
    const castle = findCastle(kid)
    const kName = KingdomID[kid] ?? kid
    if (!castle) {
        console.warn(`[${pluginKey}] لا توجد قلعة في المملكة (${kName})`)
        return false
    }

    const level = parseInt(opts.targetLevel || "70")
    const minTroops = parseInt(opts.minTroopCount || "100")
    const useFeather = Boolean(opts.useFeather)

    const commander = await waitForCommanderAvailable(opts.commanderWhiteList || "1-99")
    if (!commander) {
        console.warn(`[${pluginKey}] لا يوجد قائد متاح (${kName})`)
        return false
    }

    try {
        const resp = await waitToAttack(async () => {
            const pools = extractAttackTroops(castle)
            if (countTroops(pools) < minTroops)
                throw "NO_MORE_TROOPS"

            const stats = typeof commander.getEffects === "function"
                ? commander.getEffects()
                : { attackUnitAmountFront: 0, attackUnitAmountFlank: 0, additionalWaves: 0 }

            const attackInfo = getAttackInfo(kid, castle, { x: target.x, y: target.y }, commander, level,
                undefined, { useCoin: !useFeather, useFeather }, stats.additionalWaves)

            const maxFlank = getAmountSoldiersFlank(level, stats.attackUnitAmountFlank)
            const maxFront = getAmountSoldiersFront(level, stats.attackUnitAmountFront)

            const leftPool = buildRolePool(pools, opts.troopTypeLeft ?? "0")
            const midPool = buildRolePool(pools, opts.troopTypeMiddle ?? "1")
            const rightPool = buildRolePool(pools, opts.troopTypeRight ?? "0")
            const random = Boolean(opts.randomTroopCount)

            let assigned = 0
            for (const wave of attackInfo.A) {
                if (opts.attackLeft) assigned += assignSideTroops(wave.L, leftPool, maxFlank, random)
                if (opts.attackMiddle) assigned += assignSideTroops(wave.M, midPool, maxFront, random)
                if (opts.attackRight) assigned += assignSideTroops(wave.R, rightPool, maxFlank, random)
            }
            if (assigned <= 0)
                throw "NO_MORE_TROOPS"

            await sendXT("cra", JSON.stringify(attackInfo))

            const [obj, result] = await waitForResult("cra", 1000 * 10, (o, code) => {
                if (code != 0) return true
                if (!o?.AAM?.M) return false
                return o.AAM.M.KID == kid && o.AAM.M.TA?.[1] == target.x && o.AAM.M.TA?.[2] == target.y
            })
            if (result != 0)
                throw err?.[result] ?? `CRA_ERROR_${result}`
            return obj
        })

        if (!resp) {
            freeCommander(commander.lordID)
            return false
        }

        const M = resp.AAM?.M
        console.info("hittingTargetAttack", "C", (resp.AAM?.UM?.L?.VIS ?? 0) + 1, " ",
            M?.TA?.[1] ?? target.x, ":", M?.TA?.[2] ?? target.y, " ",
            pretty(Math.round(1e9 * Math.abs(Math.max(0, (M?.TT ?? 0) - (M?.PT ?? 0)))), "s"),
            "tillImpactAttack")
        return true
    } catch (e) {
        freeCommander(commander.lordID)
        switch (e) {
            case "NO_MORE_TROOPS":
                console.warn(`[${pluginKey}] لا توجد جنود كافية (${kName})`)
                break
            case "LORD_IS_USED":
                useCommander(commander.lordID)
                break
            case "ATTACK_LIMIT_REACHED":
            case "COOLING_DOWN":
            case "TIMED_OUT":
            case "MISSING_UNITS":
            case "CANT_START_NEW_ARMIES":
                console.warn(`[${pluginKey}] تعذر الإرسال بسبب: ${e}`)
                break
            default:
                console.error(`[${pluginKey}] خطأ أثناء الهجوم:`, e)
        }
        return false
    }
}

// هجمة واحدة فقط عند تشغيل الإضافة من البوت.
// لإعادة الهجوم: أوقف الإضافة من البوت ثم شغّلها مرة أخرى.
let executed = false

events.on("load", async () => {
    if (executed) return
    executed = true

    await sleep(3000)

    const opts = getOptions()
    for (const { kid, key } of KINGDOMS) {
        const target = parseStrictCoords(opts[key])
        if (!target) continue
        await attackOnce(kid, target, opts)
    }
    console.info(`[${pluginKey}] انتهى — لإعادة الهجوم أعد تشغيل الإضافة من البوت`)
})
