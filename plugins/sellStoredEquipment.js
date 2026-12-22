if (require('node:worker_threads').isMainThread)
    return module.exports = {}

const { events, xtHandler, sendXT } = require('../ggeBot')
const gems = require("../items/gems.json")
const pause = () => new Promise(r => setTimeout(r, 1500 + Math.random() * 1500))
// يمنع تداخل دورتين بيع لو الدورة اللي قبلها لسه شغالة
let sellingGems = false
let sellingEquipment = false
const sellGems = async e => {
    if (sellingGems) return
    sellingGems = true
    let gemsSold = 0
    for (const [id, amount] of Array.from(e.GEM)) {
        const gem = gems.find(e => e.gemID == id)
        if(gem.setID != undefined)
            continue

        for (let i = 0; i < amount; i++) {
            sendXT("sge", JSON.stringify({GID:gem.gemID,RGEM:0,LFID:-1}))
            gemsSold++
            await pause()
        }
    }

    console.log(gemsSold, 'gemsSold')
    sellingGems = false
}
const equipmentType = {
    unique : 0,
    common : 1,
    rare : 2,
    epic : 3,
    legendary : 4,
    relic : 5,
    heroUnique : 10, 
    heroCommon : 11,
    heroRare : 12,
    heroEpic : 13,
    heroLegendary : 14,
    heroRelic : 15
}
class Equipment {
    constructor(e) {
        this.id = e[0]
        this.slotType = e[1]
        this.lordType = e[2]
        this.rarity = e[3]
        this.name = e[4]
        this.objectID = e[6]
        this.setID = e[7]
        this.enchantmentLevel = e[8]
        this.timeLeft = e[9] + Date.now() //TODO Verify
        this.temporary = e[9] > 0
        this.gemID = e[10]
    }
}

const sellEquipment = async e => {
    if (sellingEquipment) return
    sellingEquipment = true
    let equipmentSold = 0
    for (const equipment of Array.from(e.I).map(e => new Equipment(e))) {
        if([equipmentType.relic, equipmentType.heroRelic, equipmentType.unique, equipmentType.heroUnique]
            .includes(equipment.rarity))
            continue
        if(equipment.setID != -1)
            continue

        sendXT("seq", JSON.stringify({EID:equipment.id, LID:-1, EX:0, LFID:-1}))
        equipmentSold++
        await pause()
    }
    console.log("equipmentSold", equipmentSold)
    sellingEquipment = false
}

events.on("load", () => {
    sendXT("ggm", JSON.stringify({}))
    xtHandler.once("ggm", sellGems)
    sendXT("gei", JSON.stringify({}))
    xtHandler.once("gei", sellEquipment)
    
    setInterval(() => {
        sendXT("ggm", JSON.stringify({}))
        xtHandler.once("ggm", sellGems)
        sendXT("gei", JSON.stringify({}))
        xtHandler.once("gei", sellEquipment)
    }, 1000 * 10 * 30)
})