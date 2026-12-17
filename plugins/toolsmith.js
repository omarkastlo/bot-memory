if (require('node:worker_threads').isMainThread)
  return module.exports = {
    pluginOptions: [
      { type: "Checkbox", key: "useScrews", default: true },
      { type: "Checkbox", key: "useBlackPowder", default: true },
      { type: "Checkbox", key: "useSaws", default: true },
      { type: "Checkbox", key: "useDrills", default: true },
      { type: "Checkbox", key: "useCrowbars", default: true },
      { type: "Checkbox", key: "useLeatherStrips", default: true },
      { type: "Checkbox", key: "useChains", default: true },
      { type: "Checkbox", key: "useMetalPlates", default: true },
    ]
  }

const { sendXT, events, waitForResult, botConfig } = require("../ggeBot")
const { resources, castles } = require("../protocols")
const craftingRecipes = require("../items/craftingRecipes.json")
const effects = require("../items/effects.json")
const effectTypes = require("../items/effecttypes.json")

const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}
//%xt%EmpireEx_19%crun%1%{"KID":0,"AID":3750279,"OID":1968,"S":[1],"ST":"production"}%
//%xt%EmpireEx_19%crun%1%{"KID":0,"AID":3750279,"OID":1968,"S":[1],"ST":"queue"}%

function getCraftingResources(CE) {
  const ungroupedActiveEffects = {}

  CE.forEach(([effectID, effectValues]) =>
    (ungroupedActiveEffects[effectID] ??= []).push(...effectValues))

  const activeEffects = {}
  for (const key in ungroupedActiveEffects) {
    const effect = effects.find(e => e.effectID == key)
    if (!effect)
      continue
    const effectType = effectTypes.find(e => e.effectTypeID == effect.effectTypeID)
    if (!effectType)
      continue
    activeEffects[effectType.name] ??= []
    activeEffects[effectType.name].push(...ungroupedActiveEffects[key])
  }

  const usedRecipeIDList = []
  const useableRecipes = (activeEffects.enableCraftingRecipes ?? []).map(recipeID => {
    const recipe = craftingRecipes.find(e => e.craftingRecipeId == recipeID)
    if (!recipe)
      return

    if (!activeEffects.enableCraftingRecipeGroups?.find(craftingRecipeGroupID => craftingRecipeGroupID == recipe.recipeGroupID))
      return

    return recipe
  }).filter(e => e !== undefined)
    .sort((a, b) => a.type.length - b.type.length)
    .sort((a, b) => b.level - a.level)
    .filter(recipes => {
      if (usedRecipeIDList.find(a => a == recipes.recipeGroupID))
        return
      usedRecipeIDList.push(recipes.recipeGroupID)
      return true
    })
    .filter(e => (e.costC2 ?? 0) == 0)

  const unlockedRecipes = {
    refinedLumber: useableRecipes.find(e => e.recipeGroupID == 1),
    refinedStone: useableRecipes.find(e => e.recipeGroupID == 2),
    screws: pluginOptions.useScrews ? useableRecipes.find(e => e.recipeGroupID == 3) : undefined,
    blackPowder: pluginOptions.useBlackPowder ? useableRecipes.find(e => e.recipeGroupID == 4) : undefined,
    saws: pluginOptions.useSaws ? useableRecipes.find(e => e.recipeGroupID == 5) : undefined,
    drills: pluginOptions.useDrills ? useableRecipes.find(e => e.recipeGroupID == 6) : undefined,
    crowbars: pluginOptions.useCrowbars ? useableRecipes.find(e => e.recipeGroupID == 7) : undefined,
    leatherStrips: pluginOptions.useLeatherStrips ? useableRecipes.find(e => e.recipeGroupID == 8) : undefined,
    chains: pluginOptions.useChains ? useableRecipes.find(e => e.recipeGroupID == 9) : undefined,
    metalPlates: pluginOptions.useMetalPlates ? useableRecipes.find(e => e.recipeGroupID == 10) : undefined,
    dragonScales: useableRecipes.find(e => e.recipeGroupID == 11),
    dragonCharms: useableRecipes.find(e => e.recipeGroupID == 12),
  }
  return unlockedRecipes
}

// Sends a craft command and waits for the server's answer.
// Returns true on success, false on failure/timeout.
async function startCraft(building, recipeID) {
  try {
    await sendXT("crst", JSON.stringify({ KID: building.KID, AID: building.AID, OID: building.OID, PWR: 0, CRID: recipeID }))
    const [, r] = await waitForResult("crst", 1000 * 10)
    if (r != 0) {
      console.warn(`[Toolsmith] Craft rejected by server (code ${r})`)
      return false
    }
    return true
  } catch (e) {
    console.warn(`[Toolsmith] Craft request failed: ${e?.message ?? e}`)
    return false
  }
}

function getSlotsAvailable(building) {
  return 2 + building.PS.RUT.length - building.PS.CRID.length +
    building.QS.RUT.length - building.QS.CRID.length
}

async function craftingAreas() {
  async function toolsmith(building, craftingResources) {
    if (building.PS.RUT.length == 0) {
      await sendXT("crun", JSON.stringify({ KID: building.KID, AID: building.AID, OID: building.OID, S: [1], ST: "production" }))
      const [obj, r] = await waitForResult("crun", 1000 * 10, (o, r) =>
        r != 0 ? true : (o.OID == building.OID && o.KID == building.KID && o.AID == building.AID))
      if (r == 0)
        building = obj
    }

    const slotsAvailable = getSlotsAvailable(building)
    if (slotsAvailable <= 0)
      return // all slots busy, nothing to do

    const castle = castles.find(a => a.kingdomID == building.KID && a.id == building.AID)
    if (!castle)
      return console.warn(`[Toolsmith] Castle not found (KID ${building.KID}, AID ${building.AID})`)

    for (let index = 0; index < slotsAvailable; index++) {
      const preferedResource = ([
        [craftingResources.screws, resources.screws, "screws"],
        [craftingResources.blackPowder, resources.blackPowder, "blackPowder"],
        [craftingResources.saws, resources.saws, "saws"],
        [craftingResources.drills, resources.drills, "drills"],
        [craftingResources.crowbars, resources.crowbars, "crowbars"],
        [craftingResources.leatherStrips, resources.leatherStrips, "leatherStrips"],
        [craftingResources.chains, resources.chains, "chains"],
        [craftingResources.metalPlates, resources.metalPlates, "metalPlates"],
      ].filter(([craftingResource]) =>
        craftingResource &&
        castle.oil >= (craftingResource.costOil ?? 0) &&
        castle.iron >= (craftingResource.costIron ?? 0) &&
        castle.glass >= (craftingResource.costGlass ?? 0) &&
        castle.coal >= (craftingResource.costCoal ?? 0) &&
        resources.refinedLumber >= (craftingResource.costRefinedLumber ?? 0) &&
        resources.refinedStone >= (craftingResource.costRefinedStone ?? 0))
        .sort((a, b) => a[1] - b[1]))?.[0]

      if (preferedResource == undefined)
        return console.log(`[Toolsmith] Could not select a resource`)

      const preferedResourceInfo = preferedResource[0]

      console.log(`[Toolsmith] Crafting resource ${preferedResource[2]}`)

      const ok = await startCraft(building, preferedResourceInfo.craftingRecipeId)
      if (!ok)
        return // don't deduct anything locally if the craft failed

      castle.coal -= (preferedResourceInfo.costCoal ?? 0)
      castle.oil -= (preferedResourceInfo.costOil ?? 0)
      castle.iron -= (preferedResourceInfo.costIron ?? 0)
      castle.glass -= (preferedResourceInfo.costGlass ?? 0)
      resources.refinedLumber -= (preferedResourceInfo.costRefinedLumber ?? 0)
      resources.refinedStone -= (preferedResourceInfo.costRefinedStone ?? 0)

      castle.emit("resourceUpdate")
    }
  }

  async function dragonHoard() {
    // Not implemented yet: dragon scales/charms recipes are computed in
    // getCraftingResources but there is no crafting logic for them here.
  }

  async function refinery(building, craftingResources) {
    const slotsAvailable = getSlotsAvailable(building)
    if (slotsAvailable <= 0)
      return // all slots busy, nothing to do

    const castle = castles.find(a => a.kingdomID == building.KID && a.id == building.AID)
    if (!castle)
      return console.warn(`[Toolsmith] Castle not found (KID ${building.KID}, AID ${building.AID})`)

    for (let index = 0; index < slotsAvailable; index++) {
      const preferedResource = ([
        [craftingResources.refinedLumber, resources.refinedLumber, "refinedLumber"],
        [craftingResources.refinedStone, resources.refinedStone, "refinedStone"]
      ].filter(([craftingResource]) =>
        craftingResource &&
        castle.wood >= (craftingResource.costWood ?? 0) &&
        castle.stone >= (craftingResource.costStone ?? 0) &&
        resources.refinedLumber >= (craftingResource.costRefinedLumber ?? 0) &&
        resources.refinedStone >= (craftingResource.costRefinedStone ?? 0))
        .sort((a, b) => a[1] - b[1]))?.[0]

      if (!preferedResource)
        break

      const preferedResourceInfo = preferedResource[0]

      console.log(`[Toolsmith] Crafting resource ${preferedResource[2]}`)

      const ok = await startCraft(building, preferedResourceInfo.craftingRecipeId)
      if (!ok)
        break // don't deduct anything locally if the craft failed

      castle.stone -= (preferedResourceInfo.costStone ?? 0)
      castle.wood -= (preferedResourceInfo.costWood ?? 0)
      resources.refinedLumber -= (preferedResourceInfo.costRefinedLumber ?? 0)
      resources.refinedStone -= (preferedResourceInfo.costRefinedStone ?? 0)

      castle.emit("resourceUpdate")
    }
  }

  try {
    await sendXT("crin", JSON.stringify({}))
    const [obj] = await waitForResult("crin", 1000 * 10)

    const tasks = []
    obj.CAI.forEach(e => {
      const craftingResources = getCraftingResources(e.CE)
      e.CBI.forEach(building => {
        const handler =
          building.CQID == 1 ? refinery :
            building.CQID == 2 ? toolsmith :
              building.CQID == 3 ? dragonHoard :
                undefined

        if (!handler)
          return console.warn(`Unknown recipe crafter: ${building.CQID}`)

        tasks.push(
          Promise.resolve(handler(building, craftingResources))
            .catch(err => console.error(`[Toolsmith] Error in crafter ${building.CQID} (OID ${building.OID}):`, err))
        )
      })
    })
    await Promise.all(tasks)
  } catch (err) {
    console.error("[Toolsmith] craftingAreas failed:", err)
  }
}

events.once("load", () => {
  craftingAreas()
  setInterval(craftingAreas, 1000 * 60 * 60)
})

module.exports = craftingAreas
