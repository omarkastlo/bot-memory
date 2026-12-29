// Outer Realms entry, account side.
// The server-side scheduler (outerRealms.js) sends this account a "outerRealmsEnter" message at the entry
// time; the account then presses the same 3 buttons as the game client:
//   tsh {}  ->  tsc {"ID":31,"OC2":1,"PWR":0,"GST":2}  ->  glt {"GST":2}
// Enable the plugin on every account that should enter automatically.
if (require('node:worker_threads').isMainThread) {
    module.exports = {
        pluginOptions: [
            { type: "Label", key: "outerRealmsSettings" },
            {
                type: "Text",
                key: "outerRealmsID",
                default: "31"
            }
        ]
    }
    return
}

// If anything this plugin needs is missing, it switches itself OFF instead of crashing the worker.
let parentPort, botConfig, sendXT, xtHandler
try {
    ({ parentPort } = require("node:worker_threads"));
    ({ botConfig, sendXT, xtHandler } = require("../ggeBot.js"))
}
catch (e) {
    console.warn("outerRealmsEnter disabled:", e?.message ?? e)
    return
}
if (!parentPort?.on || !botConfig || !sendXT || !xtHandler?.addListener) {
    console.warn("outerRealmsEnter disabled: missing helpers")
    return
}

const WORKER_MESSAGE = "outerRealmsEnter"
const REPLY_TIMEOUT = 1000 * 8

const sleep = ms => new Promise(r => setTimeout(r, ms))

// Own waiter (the bot's waitForResult stops the whole worker after a few timeouts).
const waitFor = (cmd, timeout) => new Promise(resolve => {
    let timer
    const handler = (data, result) => {
        clearTimeout(timer)
        xtHandler.removeListener(cmd, handler)
        resolve({ data: Object(data), result: Number(result) })
    }
    timer = setTimeout(() => {
        xtHandler.removeListener(cmd, handler)
        resolve(undefined)
    }, timeout)
    xtHandler.addListener(cmd, handler)
})

let running = false

// The 3 presses of the game client. Every step is tried even if the previous answer is missing.
const enterOuterRealms = async () => {
    if (running)
        return
    running = true
    try {
        const id = Number(botConfig.plugins?.outerRealmsEnter?.outerRealmsID) || 31
        const steps = [
            ["tsh", {}],
            ["tsc", { ID: id, OC2: 1, PWR: 0, GST: 2 }],
            ["glt", { GST: 2 }]
        ]
        for (const [cmd, payload] of steps) {
            try {
                const reply = waitFor(cmd, REPLY_TIMEOUT)
                await sendXT(cmd, JSON.stringify(payload))
                const answer = await reply
                console.log(`outerRealms ${cmd} ${answer ? "code=" + answer.result : "no-answer"}`)
            }
            catch (e) {
                console.warn(`outerRealms ${cmd} error=${e?.message ?? e}`)
            }
            await sleep(400 + Math.random() * 500)
        }
        console.log("outerRealms entered")
    }
    finally {
        running = false
    }
}

parentPort.on("message", obj => {
    if (obj?.[0] !== WORKER_MESSAGE)
        return
    enterOuterRealms().catch(e => console.warn("outerRealmsError", e?.message ?? e))
})
