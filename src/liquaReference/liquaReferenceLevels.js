(function liquaReferenceLevels(global) {
  "use strict";

  const LEVELS = Object.freeze([
    { level: 1, powerUpPreset: 0, speciesCount: 4, pressure: 1.2, modifier: 0, spawnPeriod: 0.833333, target: 108, newlyUnlocked: ["normal_01", "normal_02", "normal_03", "normal_04"] },
    { level: 2, powerUpPreset: 1, speciesCount: 4, pressure: 2.3, modifier: 1, spawnPeriod: 0.434783, target: 206, newlyUnlocked: ["ScoreBonus"] },
    { level: 3, powerUpPreset: 1, speciesCount: 4, pressure: 2.6, modifier: 5, spawnPeriod: 0.384615, target: 349, newlyUnlocked: [] },
    { level: 4, powerUpPreset: 2, speciesCount: 5, pressure: 2.3, modifier: 2, spawnPeriod: 0.434783, target: 206, newlyUnlocked: ["normal_05", "ColorRandomizer"] },
    { level: 5, powerUpPreset: 2, speciesCount: 5, pressure: 2.5, modifier: 4, spawnPeriod: 0.4, target: 225, newlyUnlocked: [] },
    { level: 6, powerUpPreset: 2, speciesCount: 6, pressure: 2.3, modifier: 8, spawnPeriod: 0.434783, target: 206, newlyUnlocked: ["normal_06"] },
    { level: 7, powerUpPreset: 2, speciesCount: 6, pressure: 2.6, modifier: 5, spawnPeriod: 0.384615, target: 349, newlyUnlocked: [] },
    { level: 8, powerUpPreset: 3, speciesCount: 6, pressure: 3.15, modifier: 2, spawnPeriod: 0.31746, target: 283, newlyUnlocked: ["Bomb"] },
    { level: 9, powerUpPreset: 3, speciesCount: 7, pressure: 3, modifier: 4, spawnPeriod: 0.333333, target: 270, newlyUnlocked: ["normal_07"] },
    { level: 10, powerUpPreset: 3, speciesCount: 7, pressure: 2.47, modifier: 7, spawnPeriod: 0.404858, target: 222, newlyUnlocked: [] },
    { level: 11, powerUpPreset: 3, speciesCount: 6, pressure: 3.2, modifier: 5, spawnPeriod: 0.3125, target: 432, newlyUnlocked: [] },
    { level: 12, powerUpPreset: 4, speciesCount: 6, pressure: 2.2, modifier: 2, spawnPeriod: 0.454545, target: 198, newlyUnlocked: ["Freezer"] },
    { level: 13, powerUpPreset: 4, speciesCount: 7, pressure: 3.2, modifier: 4, spawnPeriod: 0.3125, target: 288, newlyUnlocked: [] },
    { level: 14, powerUpPreset: 4, speciesCount: 7, pressure: 2.2, modifier: 6, spawnPeriod: 0.454545, target: 198, newlyUnlocked: [] },
    { level: 15, powerUpPreset: 4, speciesCount: 7, pressure: 2.2, modifier: 0, spawnPeriod: 0.454545, target: 198, newlyUnlocked: [] },
    { level: 16, powerUpPreset: 5, speciesCount: 8, pressure: 2.8, modifier: 0, spawnPeriod: 0.357143, target: 251, newlyUnlocked: ["normal_08", "DeColor"] },
    { level: 17, powerUpPreset: 5, speciesCount: 8, pressure: 3.5, modifier: 4, spawnPeriod: 0.285714, target: 315, newlyUnlocked: [] },
    { level: 18, powerUpPreset: 8, speciesCount: 8, pressure: 2.5, modifier: 0, spawnPeriod: 0.4, target: 225, newlyUnlocked: ["special_preset_8"] },
    { level: 19, powerUpPreset: 9, speciesCount: 8, pressure: 2.5, modifier: 7, spawnPeriod: 0.4, target: 225, newlyUnlocked: ["special_preset_9"] },
    { level: 20, powerUpPreset: 6, speciesCount: 8, pressure: 2.7, modifier: 2, spawnPeriod: 0.37037, target: 243, newlyUnlocked: ["Tornado"] },
    { level: 21, powerUpPreset: 6, speciesCount: 6, pressure: 2.3, modifier: 5, spawnPeriod: 0.434783, target: 309, newlyUnlocked: [] },
    { level: 22, powerUpPreset: 10, speciesCount: 8, pressure: 2.9, modifier: 0, spawnPeriod: 0.344828, target: 261, newlyUnlocked: ["special_preset_10"] },
    { level: 23, powerUpPreset: 6, speciesCount: 7, pressure: 3, modifier: 0, spawnPeriod: 0.333333, target: 270, newlyUnlocked: [] },
    { level: 24, powerUpPreset: 7, speciesCount: 7, pressure: 3.1, modifier: 2, spawnPeriod: 0.322581, target: 278, newlyUnlocked: ["White"] },
    { level: 25, powerUpPreset: 11, speciesCount: 7, pressure: 2.5, modifier: 2, spawnPeriod: 0.4, target: 225, newlyUnlocked: ["special_preset_11"] },
    { level: 26, powerUpPreset: 7, speciesCount: 7, pressure: 2.2, modifier: 5, spawnPeriod: 0.454545, target: 297, newlyUnlocked: [] },
    { level: 27, powerUpPreset: 7, speciesCount: 7, pressure: 2.4, modifier: 0, spawnPeriod: 0.416667, target: 216, newlyUnlocked: [] },
    { level: 28, powerUpPreset: 9, speciesCount: 7, pressure: 2.5, modifier: 0, spawnPeriod: 0.4, target: 225, newlyUnlocked: ["special_preset_9"] },
    { level: 29, powerUpPreset: 7, speciesCount: 7, pressure: 3.6, modifier: 4, spawnPeriod: 0.277778, target: 323, newlyUnlocked: [] },
    { level: 30, powerUpPreset: 7, speciesCount: 7, pressure: 2.7, modifier: 6, spawnPeriod: 0.37037, target: 243, newlyUnlocked: [] },
    { level: 31, powerUpPreset: 7, speciesCount: 7, pressure: 2.3, modifier: 5, spawnPeriod: 0.434783, target: 309, newlyUnlocked: [] },
    { level: 32, powerUpPreset: 7, speciesCount: 8, pressure: 3, modifier: 0, spawnPeriod: 0.333333, target: 270, newlyUnlocked: [] },
    { level: 33, powerUpPreset: 7, speciesCount: 7, pressure: 3, modifier: 8, spawnPeriod: 0.333333, target: 270, newlyUnlocked: [] },
    { level: 34, powerUpPreset: 6, speciesCount: 8, pressure: 3.1, modifier: 2, spawnPeriod: 0.322581, target: 278, newlyUnlocked: [] },
  ]);

  function getLevelConfig(levelNumber) {
    const level = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(levelNumber) || 1)));
    return LEVELS[level - 1];
  }

  global.LIQUA_REFERENCE_LEVELS = Object.freeze({
    LEVELS,
    LEVEL_COUNT: LEVELS.length,
    getLevelConfig,
  });
})(window);
