(function liquaReferenceRules(global) {
  "use strict";

  const levels = global.LIQUA_REFERENCE_LEVELS;
  const physics = global.LIQUA_REFERENCE_PHYSICS;
  const drops = global.LIQUA_REFERENCE_DROPS;
  const powerUps = global.LIQUA_REFERENCE_POWERUPS;
  const flags = global.LIQUA_REFERENCE_FLAGS;

  function getLevelConfig(levelNumber) {
    return levels.getLevelConfig(levelNumber);
  }

  function getUnlockedSpecies(levelNumber) {
    const config = getLevelConfig(levelNumber);
    return drops.getUnlockedSpecies(config.level).slice(0, config.speciesCount);
  }

  function getSpeciesCount(levelNumber) {
    return getLevelConfig(levelNumber).speciesCount;
  }

  function getSpawnPeriod(levelNumber) {
    return getLevelConfig(levelNumber).spawnPeriod;
  }

  function getTargetScore(levelNumber) {
    return getLevelConfig(levelNumber).target;
  }

  function calculateLiquaRadius(groupCount) {
    return physics.calculateLiquaRadius(groupCount);
  }

  function getTotalDrops(groupCount) {
    return physics.getTotalDrops(groupCount);
  }

  function canCollapse(groupCount) {
    return getTotalDrops(groupCount) >= physics.COLLAPSE_MIN_TOTAL_DROPS;
  }

  function getBaseScore(groupCount) {
    return getTotalDrops(groupCount);
  }

  function getScoreBonus(groupCount) {
    return physics.SCORE_BONUS_MULTIPLIER * getTotalDrops(groupCount);
  }

  function chooseAdaptiveSpecies(boardUnits, speciesCount) {
    const count = Math.max(1, Math.min(8, Math.floor(speciesCount || 1)));
    const board = Array.isArray(boardUnits) ? boardUnits : [];
    const totalDrops = board.reduce((sum, unit) => sum + Math.max(1, Number(unit.totalDrops) || 1), 0);
    if (totalDrops <= 5 && count >= 2) return 2;

    const counts = Array.from({ length: count }, () => 0);
    for (const unit of board) {
      const speciesId = Math.max(1, Math.min(count, Math.floor(Number(unit.speciesId) || 1)));
      counts[speciesId - 1] += Math.max(1, Number(unit.totalDrops) || 1);
    }

    let min = Infinity;
    for (const value of counts) min = Math.min(min, value);
    const candidates = counts
      .map((value, index) => ({ value, speciesId: index + 1 }))
      .filter((entry) => entry.value === min);
    return candidates[Math.floor(Math.random() * candidates.length)].speciesId;
  }

  global.LIQUA_REFERENCE = Object.freeze({
    flags,
    physics,
    drops,
    levels,
    powerUps,
    getLevelConfig,
    getUnlockedSpecies,
    getSpeciesCount,
    getSpawnPeriod,
    getTargetScore,
    calculateLiquaRadius,
    getTotalDrops,
    canCollapse,
    getBaseScore,
    getScoreBonus,
    chooseAdaptiveSpecies,
  });
})(window);
