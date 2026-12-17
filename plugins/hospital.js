if (require('node:worker_threads').isMainThread) {
    module.exports = {
        description: 'hospital',
        pluginOptions: [
            {
                type: "Text",
                key: "checkInterval",
                default: "10"
            },
            { type: "Checkbox", key: "greatEmpire", default: true },
            { type: "Checkbox", key: "burningSands", default: true },
            { type: "Checkbox", key: "everwinterGlacier", default: true },
            { type: "Checkbox", key: "firePeaks", default: true },
            { type: "Checkbox", key: "stormIslands", default: true },
            {
                type: "Checkbox",
                key: "requestHelp",
                default: false
            },
            {
                type: "Text",
                key: "castleDelay",
                default: "8"
            },
            {
                type: "Text",
                key: "maxSlotLimit",
                default: "50"
            }
        ]
    };
    return;
}

const { botConfig, events, sendXT, waitForResult, playerInfo } = require("../ggeBot.js");
const { setCastle, castles } = require("../protocols.js");
const unitsData = require("../items/units.json");
const path = require("path");

const pluginOptions = botConfig.plugins[path.basename(__filename).slice(0, -3)] ?? {};

const TOO_MUCH_UNITS = 88;
const NO_ALLIANCE_HELP = 271;
const FALLBACK_BATCH = 5;
const DEFAULT_BATCH = 50;
const MAX_INTERVAL_MIN = 15; // never wait longer than this between checks

const toBool = (v, def) => v === undefined ? def : (v === true || v === "true" || v === 1 || v === "1");

// Alliance help is OFF unless the checkbox is explicitly on
const requestHelp = toBool(pluginOptions.requestHelp, false);

// Alliance help request. Several payload shapes are tried because the real one is not verified.
const HELP_CMD = "ahc";
// Each variant is tried in order until one returns 0. The working one is remembered.
const helpPayloadBuilders = [
    (i, slot, castle) => ({ LID: 2, SID: i }),
    (i, slot, castle) => ({ LID: 2, SID: i, PID: slot[5] }),
    (i, slot, castle) => ({ LID: 2, PID: slot[5] }),
    (i, slot, castle) => ({ LID: 2, ID: slot[5] }),
    (i, slot, castle) => ({ LID: 2, SID: i, ID: slot[5] }),
    (i, slot, castle) => ({ LT: 2, LID: 2, SID: i, PID: slot[5] }),
    (i, slot, castle) => ({ LID: 2, SID: i, AID: castle.id, KID: castle.kingdomID }),
    (i, slot, castle) => ({ LID: 2, SID: i, PID: slot[5], AID: castle.id, KID: castle.kingdomID })
];
let workingVariant = -1;

// kingdomID -> option key (IDs: 0 Great Empire, 1 Burning Sands, 2 Everwinter Glacier, 3 Fire Peaks, 4 Storm Islands)
const kingdomOptionKeys = {
    0: "greatEmpire",
    1: "burningSands",
    2: "everwinterGlacier",
    3: "firePeaks",
    4: "stormIslands"
};
const isKingdomEnabled = id => {
    const key = kingdomOptionKeys[Number(id)];
    return key ? toBool(pluginOptions[key], true) : true;
};

// Batch size: a saved value above 5 is respected, otherwise start with 50.
// If the server refuses (error 88) the plugin drops to 5 and remembers it.
const configuredBatch = Number(pluginOptions.maxSlotLimit);
let learnedMax = configuredBatch > FALLBACK_BATCH ? configuredBatch : DEFAULT_BATCH;

const castleDelaySec = Math.max(1, Number(pluginOptions.castleDelay || 8) || 8);
const castleDelayMs = () => Math.round((castleDelaySec + (Math.random() * 2 - 1)) * 1000);

const unitsByID = new Map(unitsData.map(u => [Number(u.wodID), u]));
const helpedSlots = new Set();
let helpDisabled = false;

let isChecking = false;
let totalHealedCount = 0;
let totalSlotsUsed = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tag = castle => `castle ${castle.id} (kingdom ${castle.kingdomID})`;

// Accepts [wodID, amount] arrays or objects, returns coin-healable unit or null
function normalizeWounded(w) {
    if (!w) return null;
    const wodID = Number(Array.isArray(w) ? w[0] : (w.wodID ?? w.unitInfo?.wodID));
    const amount = Number(Array.isArray(w) ? w[1] : w.amount);
    const def = unitsByID.get(wodID);
    if (!def || !(amount > 0)) return null;
    const c1 = Number(def.healingCostC1 || 0);
    const c2 = Number(def.healingCostC2 || 0);
    if (!(c1 > 0 && c2 === 0)) return null; // coins only
    return { wodID, amount, coinCost: c1, name: def.comment2 || def.name || String(wodID) };
}

const isOccupied = slot => slot && slot[0] !== -1;

async function sendHelpForSlots(castle, pidl) {
    for (let i = 0; i < pidl.length; i++) {
        const slot = pidl[i];
        if (!isOccupied(slot)) continue;

        const key = `${castle.kingdomID}:${castle.id}:${i}:${JSON.stringify(slot)}`;
        if (helpedSlots.has(key)) continue;

        // Use the remembered working variant first, otherwise try all of them
        const order = workingVariant >= 0
            ? [workingVariant]
            : helpPayloadBuilders.map((_, idx) => idx);

        let sent = false;
        for (const idx of order) {
            const payload = helpPayloadBuilders[idx](i, slot, castle);
            await sleep(1000 + Math.floor(Math.random() * 1000));
            await sendXT(HELP_CMD, JSON.stringify(payload));
            const [, helpRes] = await waitForResult(HELP_CMD, 1000 * 10).catch(() => [null, -1]);
            console.log(`[Hospital] ahc variant ${idx} ${JSON.stringify(payload)} -> result ${helpRes}`);

            if (helpRes === 0) {
                workingVariant = idx;
                helpedSlots.add(key);
                sent = true;
                console.log(`[Hospital] HELP OK with variant ${idx} (${tag(castle)} slot ${i})`);
                break;
            }
        }

        if (!sent) {
            helpDisabled = true;
            console.log("[Hospital] all ahc variants failed. Alliance help disabled until restart. Healing is not affected. Send these ahc lines to get it fixed.");
            return;
        }
    }
    if (helpedSlots.size > 500) helpedSlots.clear();
}

async function healInCastle(castle) {
    // Refresh hospital inventory
    await sendXT("hfl", JSON.stringify({ KID: castle.kingdomID, AID: castle.id, HRF: -1 }));
    await waitForResult("hfl", 1000 * 10).catch(() => null);

    // Hospital queue slots
    await sendXT("spl", JSON.stringify({ LID: 2 }));
    const [splObj, splRes] = await waitForResult("spl", 1000 * 10).catch(() => [null, -1]);
    if (splRes !== 0 || !splObj || !splObj.PIDL) {
        console.log(`[Hospital] ${tag(castle)}: spl failed (result ${splRes}), skipped`);
        return;
    }

    let pidl = splObj.PIDL;
    const slotsCount = pidl.length;
    let freeSlots = slotsCount - pidl.filter(isOccupied).length;

    const healable = (castle.hospitalInventory || []).map(normalizeWounded).filter(Boolean);
    const woundedTotal = healable.reduce((s, w) => s + w.amount, 0);

    if (healable.length === 0) {
        console.log(`[Hospital] ${tag(castle)}: nothing healable with coins`);
    } else if (freeSlots <= 0) {
        console.log(`[Hospital] ${tag(castle)}: no free slots (${woundedTotal} wounded waiting, slots busy)`);
    } else {
        console.log(`[Hospital] ${tag(castle)}: ${woundedTotal} wounded, ${freeSlots} free slot(s), coins ${playerInfo.coin}`);

        for (const wounded of healable) {
            let remaining = wounded.amount;

            while (remaining > 0 && freeSlots > 0) {
                const coins = Number.isFinite(playerInfo.coin) ? playerInfo.coin : 0;
                let amount = Math.min(remaining, learnedMax);
                amount = Math.min(amount, Math.floor(coins / wounded.coinCost));
                if (amount <= 0) {
                    if (!Number.isFinite(playerInfo.coin)) {
                        console.log("[Hospital] playerInfo.coin is not available, cannot heal");
                    }
                    break;
                }

                let success = false;
                while (amount > 0) {
                    await sendXT("hru", JSON.stringify({ U: wounded.wodID, A: amount }));
                    const [res, code] = await waitForResult("hru", 1000 * 10).catch(() => [null, -1]);

                    if (code === 0 && res) {
                        totalHealedCount += amount;
                        totalSlotsUsed += 1;
                        remaining -= amount;
                        success = true;
                        console.log(`[Hospital] ${tag(castle)}: healing ${amount} x unit ${wounded.wodID}`);

                        if (Number.isFinite(playerInfo.coin)) {
                            playerInfo.coin -= wounded.coinCost * amount;
                        }
                        if (res.spl && res.spl.PIDL) {
                            pidl = res.spl.PIDL;
                            freeSlots = slotsCount - pidl.filter(isOccupied).length;
                        } else {
                            freeSlots--;
                        }
                        break;
                    } else if (code === TOO_MUCH_UNITS && amount > FALLBACK_BATCH) {
                        // Try a middle size first, then the minimum
                        const next = amount > 20 ? 20 : FALLBACK_BATCH;
                        console.log(`[Hospital] TOO_MUCH_UNITS for ${amount}, falling back to ${next}`);
                        learnedMax = next;
                        amount = next;
                    } else {
                        console.log(`[Hospital] ${tag(castle)}: hru failed for unit ${wounded.wodID}, result ${code}`);
                        break;
                    }
                }
                if (!success) break;
            }
        }
    }

    // Ask the alliance for help on busy slots (only if enabled)
    if (requestHelp && !helpDisabled) {
        await sendXT("spl", JSON.stringify({ LID: 2 }));
        const [finalObj, finalRes] = await waitForResult("spl", 1000 * 10).catch(() => [null, -1]);
        if (finalRes === 0 && finalObj && finalObj.PIDL) pidl = finalObj.PIDL;
        await sendHelpForSlots(castle, pidl);
    }
}

async function checkAndHeal() {
    if (isChecking) return;
    isChecking = true;
    totalHealedCount = 0;
    totalSlotsUsed = 0;

    try {
        console.log("hospitalPluginStartChecking");

        let processed = 0;

        for (const castle of castles) {
            if (!isKingdomEnabled(castle.kingdomID)) continue;

            if (processed > 0) {
                await sleep(castleDelayMs());
            }
            processed++;

            try {
                await setCastle(castle, () => healInCastle(castle));
            } catch (castleErr) {
                console.error(`[Hospital] error in ${tag(castle)}:`, castleErr);
            }
        }

        if (totalHealedCount > 0) {
            console.log("hospitalFinishedHealingTotalStart", totalHealedCount, "hospitalFinishedHealingSlots", totalSlotsUsed, "hospitalFinishedHealingSlotsEnd");
        } else {
            console.log("hospitalNoHealingDone");
        }
    } catch (err) {
        console.error("Uncaught error in hospital checkAndHeal loop:", err);
    } finally {
        isChecking = false;
    }
}

let timer = null;
events.on("load", async () => {
    clearInterval(timer);
    setTimeout(checkAndHeal, 5000);

    // Saved intervals longer than 15 minutes are capped so free slots get refilled quickly
    const configured = parseFloat(pluginOptions.checkInterval || "10") || 10;
    const intervalMin = Math.min(MAX_INTERVAL_MIN, Math.max(1, configured));
    timer = setInterval(checkAndHeal, intervalMin * 60 * 1000);
    timer.unref();
});
