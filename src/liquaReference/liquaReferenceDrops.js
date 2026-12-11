(function liquaReferenceDrops(global) {
  "use strict";

  const NORMAL_DROPS = Object.freeze([
    { id: "normal_01", speciesId: 1, includeInNormalSpawn: true, levelUnlock: 1, averageColorHex: "#890400" },
    { id: "normal_02", speciesId: 2, includeInNormalSpawn: true, levelUnlock: 1, averageColorHex: "#027000" },
    { id: "normal_03", speciesId: 3, includeInNormalSpawn: true, levelUnlock: 1, averageColorHex: "#000373" },
    { id: "normal_04", speciesId: 4, includeInNormalSpawn: true, levelUnlock: 1, averageColorHex: "#a95b00" },
    { id: "normal_05", speciesId: 5, includeInNormalSpawn: true, levelUnlock: 4, averageColorHex: "#00a0c6" },
    { id: "normal_06", speciesId: 6, includeInNormalSpawn: true, levelUnlock: 6, averageColorHex: "#8600a8" },
    { id: "normal_07", speciesId: 7, includeInNormalSpawn: true, levelUnlock: 9, averageColorHex: "#a9a100" },
    { id: "normal_08", speciesId: 8, includeInNormalSpawn: true, levelUnlock: 16, averageColorHex: "#1c0053" },
  ]);

  const EXTRA_DROPS = Object.freeze([
    { id: "extra_09", speciesId: 9, includeInNormalSpawn: false, averageColorHex: "#20be50" },
    { id: "extra_10", speciesId: 10, includeInNormalSpawn: false, averageColorHex: "#4106b8" },
    { id: "extra_11", speciesId: 11, includeInNormalSpawn: false, averageColorHex: "#bc8712" },
    { id: "extra_12", speciesId: 12, includeInNormalSpawn: false, averageColorHex: "#ca6900" },
  ]);

  function getUnlockedSpecies(levelNumber) {
    const level = Number(levelNumber) || 1;
    return NORMAL_DROPS
      .filter((drop) => drop.levelUnlock <= level)
      .map((drop) => drop.speciesId);
  }

  global.LIQUA_REFERENCE_DROPS = Object.freeze({
    NORMAL_DROPS,
    EXTRA_DROPS,
    getUnlockedSpecies,
  });
})(window);
