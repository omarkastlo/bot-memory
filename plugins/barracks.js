// الممالك اللي فيها ثكنات (KID). العاصفة (4) وبيريموند (10) مستثناة زي الأول.
const KINGDOMS = [
    { id: 0, name: "الإمبراطورية العظمى (Great Empire)" },
    { id: 2, name: "نهر الجليد الأبدي (Everwinter Glacier)" },
    { id: 1, name: "الرمال المحترقة (Burning Sands)" },
    { id: 3, name: "قمم النار (Fire Peaks)" },
]

// أسماء الخيارات اللي بتظهر في الواجهة (عربي + إنجليزي)
const optKey = {
    enable: k => `تفعيل التجنيد - ${k.name}`,
    troop: k => `نوع الجنود - ${k.name}`,
    level: k => `المستوى - ${k.name}`,
}

const TROOP_NAMES = [
    "رماة هجوم بالهيدروميل (Range Mead Att)",
    "رماة دفاع بالهيدروميل (Range Mead Def)",
    "مشاة هجوم بالهيدروميل (Melee Mead Att)",
    "مشاة دفاع بالهيدروميل (Melee Mead Def)",
    "قوس قصير أثري (Relic Shortbow)",
    "فأس أثري (Relic Axeman)",
    "حامل رمح (Spearman)"
]
const TROOP_IDS = [205, 228, 195, 217, 149, 148, 602]

const AUTO_LOWER_KEY = "النزول تلقائيًا للمستوى الأقل لو المبنى ناقص"

// مدة الانتظار (بالثواني) قبل إعادة المحاولة لو التجنيد فشل أو ظهر خطأ (زي MISSING_REQUIRED_BUILDING)
const RETRY_DELAY_KEY = "مدة الانتظار قبل إعادة المحاولة عند الفشل (ثواني)"
const DEFAULT_RETRY_SECONDS = 300
const MIN_RETRY_SECONDS = 10

// سطر النجاح اللي بيبدأ بعده حساب مؤقت إعادة التجنيد
const SUCCESS_MESSAGE = "تم تجنيد الجنود"

if (require('node:worker_threads').isMainThread)
    return module.exports = {
        pluginOptions: [
            {
                type: "Checkbox",
                key: "randomizeTiming",
                default: false
            },
            {
                type: "Checkbox",
                key: AUTO_LOWER_KEY,
                default: false
            },
            {
                type: "Text",
                key: RETRY_DELAY_KEY,
                default: String(DEFAULT_RETRY_SECONDS)
            },
            // لكل مملكة: مربع تفعيل + نوع الجنود + المستوى
            ...KINGDOMS.flatMap(k => [
                {
                    type: "Checkbox",
                    key: optKey.enable(k),
                    default: false
                },
                {
                    type: "Select",
                    key: optKey.troop(k),
                    selection: TROOP_NAMES,
                    default: "0"
                },
                {
                    type: "Text",
                    key: optKey.level(k),
                },
            ])
        ]
    };

const { botConfig, xtHandler } = require("../ggeBot.js")
const {
    castles,
    setCastle
} = require("../protocols.js")
const { sendXT, waitForResult, events } = require("../ggeBot.js")
const units = require("../items/units.json")
const buildings = require("../items/buildings.json")

const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

// سلسلة ترقيات أي عنصر (مبنى / جندي) من أول wodID لآخره
function buildChain(table, start) {
    const chain = []
    while (true) {
        const item = table.find(e => e?.wodID == start)
        if (!item) break
        chain.push(item.wodID)
        if (!item.upgradeWodID) break
        if (start == item.upgradeWodID) throw Error("Recursion")
        start = item.upgradeWodID
    }
    return chain
}

const barracksChain = buildChain(buildings, 160)

let skl
xtHandler.on("skl", e => skl = e)

const sleep = ms => new Promise(r => setTimeout(r, ms))
const randomBetween = (min, max) => Math.floor(Math.random() * (max - min + 1) + min)

// مدة الانتظار عند الفشل (قابلة للتعديل من الواجهة)
function getRetryDelayMs() {
    const raw = Number(String(pluginOptions[RETRY_DELAY_KEY] ?? "").trim())
    const seconds = Number.isFinite(raw) && raw >= MIN_RETRY_SECONDS ? raw : DEFAULT_RETRY_SECONDS
    return seconds * 1000
}

// مؤقت واحد فقط لكل قلعة: أي جدولة جديدة بتلغي القديمة عشان ما يحصلش تكرار
const castleTimers = new Map()
const castleKey = castle => `${castle.kingdomID}:${castle.id}`

const REASONS = {
    recruitSuccess: "بعد نجاح التجنيد (وقت الطابور)",
    waitingForTrainingToFinish: "لسه في تجنيد شغال، استنى لحد ما يخلص",
    waitingForFreeSlot: "مفيش مكان متاح، إعادة الفحص",
    queuesBusy: "الصفوف مشغولة",
    failed: "التجنيد فشل، إعادة المحاولة",
    error: "حصل خطأ، إعادة المحاولة",
    stackSize: "سعة التجنيد صفر، إعادة المحاولة",
    noQueueTime: "مفيش وقت طابور مؤكد، إعادة الفحص",
}

function formatDuration(ms) {
    const total = Math.max(0, Math.round(ms / 1000))
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const sec = total % 60
    return [h ? `${h}س` : "", m ? `${m}د` : "", (sec || (!h && !m)) ? `${sec}ث` : ""].filter(Boolean).join(" ")
}

function scheduleNext(castle, config, delayMs, reason) {
    const key = castleKey(castle)
    clearTimeout(castleTimers.get(key))
    console.log(`التجنيد الجاي: ${config.name} | KID:${castle.kingdomID} | AID:${castle.id} | بعد ${formatDuration(delayMs)} | ${REASONS[reason] ?? reason}`)
    castleTimers.set(key, setTimeout(() => {
        castleTimers.delete(key)
        recruitTroops(castle, config, true).catch(console.warn)
    }, delayMs))
}

// إعدادات كل مملكة مفعّلة
function getKingdomConfig(k) {
    if (!pluginOptions[optKey.enable(k)])
        return null

    const level = String(pluginOptions[optKey.level(k)] ?? "").trim()
    if (level === "" || isNaN(Number(level))) {
        console.warn("barracksLevelNotDefined", k.name)
        return null
    }

    const troopIndex = Number(pluginOptions[optKey.troop(k)] ?? 0)
    const selectedTroop = TROOP_IDS[troopIndex]
    if (selectedTroop === undefined)
        return null

    const troopChain = buildChain(units, selectedTroop)
    switch (selectedTroop) {
        case 228:
            troopChain.push(493)
            break
        case 217:
            troopChain.push(489)
    }

    const wodID = troopChain[Number(level)]
    if (wodID === undefined) {
        console.warn("invalidTroopLevel", k.name, level)
        return null
    }

    return { ...k, wodID, troopChain, level: Number(level) }
}

// تجنيد في قلعة واحدة. أي خطأ (timeout / MISSING_REQUIRED_BUILDING / غيره) بيتحول لإعادة محاولة
// بعد مدة الانتظار، من غير ما يوقف باقي القلاع أو الممالك.
function recruitTroops(castle, config, fromTimer = false) {
    return setCastle(castle, () => recruitInCastle(castle, config, fromTimer))
        .catch(e => {
            console.warn("recruitError", `${config.name} | KID:${castle.kingdomID} AID:${castle.id}`, e)
            scheduleNext(castle, config, getRetryDelayMs(), "error")
            return 0
        })
}

async function recruitInCastle(castle, config, fromTimer = false) {
    const retryMs = getRetryDelayMs()

    // 1) فحص جاهزية القلعة والثكنات
    await sendXT("jca", JSON.stringify({ CID: castle.id, KID: castle.kingdomID }))
    let [obj] = await waitForResult("jaa", 1000 * 10, o => o.grc.KID == castle.kingdomID && o.grc.AID == castle.id)

    const buildingObject = obj.gca.BD.find(e => barracksChain.includes(e[0]))
    if (!buildingObject) {
        // مفيش ثكنات في القلعة دي: مفيش حاجة تتجند ولا حاجة تتعاد
        console.log("noBarracks", `${config.name} | KID:${castle.kingdomID} AID:${castle.id}`)
        return 0
    }
    const barracksWodID = buildingObject[0]

    await sendXT("spl", JSON.stringify({ LID: 0 }))
    const obj2 = (await waitForResult("spl", 1000 * 10))[0]

    // 2) فحص سعة التجنيد
    let stackSize = Number(buildings.find(e => e?.wodID == barracksWodID)?.stackSize)
    const builditems = obj.gca.CI.find(e => e.OID == buildingObject[1])
    if (builditems?.CIL.find(e => e.CID == 14))
        stackSize += 80

    if (!(stackSize > 0)) {
        console.log("couldNotRecruitReason", "couldNotRecruitReasonTroopLimitReached")
        scheduleNext(castle, config, retryMs, "stackSize")
        return 0
    }

    // 3) لو لسه في تجنيد شغال: ننتظر لحد ما يخلص بالكامل (من الوقت المتبقي الفعلي من السيرفر) وبعدها نجنّد تاني
    const remainingMs = Number(obj2.TCT) * 1000
    if (remainingMs > 0) {
        scheduleNext(castle, config, remainingMs + 1000, "waitingForTrainingToFinish")
        return 0
    }

    // 4) فحص الصفوف: الصف المشغول أو اللي RUT بتاعه 0 بيتخطى
    const freeQueues = obj2.QS.filter(q => !q.P && q.SI?.RUT != 0)
    if (freeQueues.length == 0) {
        // مفيش مكان متاح للتجنيد دلوقتي.
        // - لو ده أول فحص: ننتظر لحد ما الطابور الحالي يخلص.
        // - لو المؤقت خلص وفضل مفيش مكان: نعيد الفحص كل مدة الانتظار لحد ما مكان يتاح، وبعدها نجنّد.
        const busyMs = Number(obj2.TCT) * 1000
        if (fromTimer || !(busyMs > 0))
            scheduleNext(castle, config, retryMs, "waitingForFreeSlot")
        else
            scheduleNext(castle, config, busyMs, "queuesBusy")
        return 0
    }

    // 5) التجنيد
    let troopsRecruited = 0
    let failed = false

    for (const queue of freeQueues) {
        // نجرب المستوى المختار، ولو السيرفر رفض (مبنى ناقص) ننزل مستوى لو الخيار مفعّل
        let lvl = config.level
        let ok = false
        while (lvl >= 0) {
            await sendXT("bup", JSON.stringify({
                LID: 0,
                WID: config.troopChain[lvl],
                AMT: stackSize,
                PO: -1,
                PWR: 0,
                SK: 73,
                SID: 2,
                AID: castle.id
            }))

            const res = await waitForResult("bup", 1000 * 10)
            if (res[1] == 0) {
                ok = true
                break
            }
            console.warn("failedToRecruitTroops", `${config.name} | KID:${castle.kingdomID} AID:${castle.id} WID:${config.troopChain[lvl]} (level ${lvl}) barracks:${barracksWodID}`)
            if (!pluginOptions[AUTO_LOWER_KEY])
                break
            lvl--
        }

        if (!ok) {
            failed = true
            break
        }

        // سطر النجاح: ده اللي بيأكد إن التجنيد تم فعلًا
        console.log(`${SUCCESS_MESSAGE}: ${config.name} | KID:${castle.kingdomID} | AID:${castle.id} | مستوى ${lvl} | عدد ${stackSize}`)
        if (lvl != config.level)
            console.log("recruitedLowerLevel", `${config.name} | KID:${castle.kingdomID} AID:${castle.id} level ${lvl} instead of ${config.level}`)

        troopsRecruited += stackSize
    }

    // 6) لو في صف فشل: نستنى مدة الانتظار ونعيد الفحص (الصفوف اللي اتجندت هتتخطى وقتها)
    if (failed) {
        scheduleNext(castle, config, retryMs, "failed")
        return troopsRecruited
    }

    // 7) النجاح تم: من اللحظة دي بس نحسب إجمالي وقت التجنيد ونبدأ العد التنازلي
    sendXT("ahr", JSON.stringify({ ID: 0, T: 6 }))
    await sendXT("spl", JSON.stringify({ LID: 0 }))
    const totalMs = Number((await waitForResult("spl", 1000 * 10))[0].TCT) * 1000

    if (!(totalMs > 0)) {
        // التجنيد نجح بس مفيش وقت طابور مؤكد: نعيد الفحص بعد مدة الانتظار بدل ما نخمّن
        scheduleNext(castle, config, retryMs, "noQueueTime")
        return troopsRecruited
    }

    scheduleNext(castle, config, totalMs, "recruitSuccess")
    return troopsRecruited
}

// كل مملكة تشتغل لوحدها بتوقيت مختلف
async function runKingdom(config, startDelay) {
    await sleep(startDelay)

    const kingdomCastles = castles.filter(c => c.kingdomID == config.id)
    let total = 0

    for (let i = 0; i < kingdomCastles.length; i++) {
        const castle = kingdomCastles[i]
        try {
            if (pluginOptions.randomizeTiming)
                await sleep(randomBetween(2, 6) * 1000)

            total += await recruitTroops(castle, config)
        }
        catch (e) {
            console.warn(e)
        }
        await sleep(2000) // فاصل بسيط بين قلعة وقلعة في نفس المملكة
    }
    // ملخص الفحص الأول للمملكة (مش سطر نجاح: النجاح بيتسجل لكل قلعة بـ SUCCESS_MESSAGE)
    console.log(`انتهى الفحص الأول: ${config.name} | إجمالي الجنود اللي اتجندت في الفحص ده: ${total}`)
}

events.once("load", async () => {
    const configs = KINGDOMS.map(getKingdomConfig).filter(Boolean)

    configs.forEach((config, index) => {
        // كل مملكة تبدأ بعد اللي قبلها بـ 30 ثانية (+ عشوائي لو مفعّل)
        const base = index * 30 * 1000
        const jitter = pluginOptions.randomizeTiming ? randomBetween(0, 15) * 1000 : 0
        runKingdom(config, base + jitter).catch(console.warn)
    })
})
