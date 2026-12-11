(function liquaReferencePowerUps(global) {
  "use strict";

  const PowerUpType = Object.freeze({
    ScoreBonus: 0,
    ColorRandomizer: 1,
    Bomb: 2,
    Freezer: 3,
    DeColor: 4,
    Tornado: 5,
    White: 6,
  });

  const PRESETS = Object.freeze({
    0: { maxAlive: 0, allowedCounts: {} },
    1: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2 } },
    2: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2 } },
    3: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2, [PowerUpType.Bomb]: 2 } },
    4: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2, [PowerUpType.Bomb]: 2, [PowerUpType.Freezer]: 1 } },
    5: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2, [PowerUpType.Bomb]: 2, [PowerUpType.Freezer]: 1, [PowerUpType.DeColor]: 1 } },
    6: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2, [PowerUpType.Bomb]: 2, [PowerUpType.Freezer]: 1, [PowerUpType.DeColor]: 1, [PowerUpType.Tornado]: 2 } },
    7: { maxAlive: 3, allowedCounts: { [PowerUpType.ScoreBonus]: 2, [PowerUpType.ColorRandomizer]: 2, [PowerUpType.Bomb]: 2, [PowerUpType.Freezer]: 1, [PowerUpType.DeColor]: 1, [PowerUpType.Tornado]: 2, [PowerUpType.White]: 1 } },
    8: { maxAlive: 3, allowedCounts: { [PowerUpType.Bomb]: 2, [PowerUpType.DeColor]: 1 } },
    9: { maxAlive: 3, allowedCounts: { [PowerUpType.Bomb]: 2, [PowerUpType.DeColor]: 1 } },
    10: { maxAlive: 4, allowedCounts: { [PowerUpType.Bomb]: 2, [PowerUpType.Tornado]: 3 } },
    11: { maxAlive: 4, allowedCounts: { [PowerUpType.Bomb]: 3, [PowerUpType.White]: 1 } },
    13: { maxAlive: 3, allowedCounts: {} },
  });

  global.LIQUA_REFERENCE_POWERUPS = Object.freeze({
    PowerUpType,
    PRESETS,
  });
})(window);
