if (require('node:worker_threads').isMainThread) {
    return module.exports = {
        pluginOptions: [
            {
                type: "Text",
                key: "ticketAmmount"
            },
            {
                type: "Text",
                key: "minDelay" // أقل تأخير بين كل لفة (ms) - الافتراضي 2500
            },
            {
                type: "Text",
                key: "maxDelay" // أقصى تأخير بين كل لفة (ms) - الافتراضي 5000
            }
        ]
    }
}

const { events, sendXT, waitForResult, botConfig } = require('../ggeBot')
const { resources } = require('../protocols')

const eventID = 89
const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const toInt = (value, fallback) => {
    const n = parseInt(value)
    return isNaN(n) ? fallback : n
}

const spendTix = async eventInfo => {
    if (eventInfo.EID != eventID)
        return

    events.off("eventStart", spendTix)

    let ticketAmmount = toInt(pluginOptions.ticketAmmount, Infinity)
    const minDelay = Math.max(1000, toInt(pluginOptions.minDelay, 2500))
    const maxDelay = Math.max(minDelay, toInt(pluginOptions.maxDelay, 5000))

    let spins = 0
    let failures = 0

    while (resources.saleDaysLuckyWheelTicket != 0 && 0 < ticketAmmount) {
        try {
            await sendXT("lws", JSON.stringify({ LWET: 1 }))
            const result = await waitForResult("sce", 1000 * 8)
            spins++
            ticketAmmount--
            failures = 0
            // سجل نتيجة كل لفة لتعرف ماذا ربحت فعلا
            console.log(`affluence spin #${spins}:`, JSON.stringify(result))
        } catch (e) {
            // لا تستمر بالإرسال إذا السيرفر لا يرد أو رفض الطلب
            console.log("affluence spin failed:", e?.message ?? e)
            if (++failures >= 3)
                break
        }

        // تأخير عشوائي بين اللفات حتى لا يكون سريعا ومكشوفا
        await sleep(minDelay + Math.random() * (maxDelay - minDelay))
    }
    console.log(`affluenceTicketsSpent (${spins} spins)`)
}
events.on("eventStart", spendTix)
