(function liquaReferencePhysics(global) {
  "use strict";

  const BASE_RADIUS = 53;
  const RADIUS_STEP = 16;
  const RADIUS_STEP_DECAY = 0.93;
  const MAX_RADIUS = 175;
  const COLLAPSE_MIN_TOTAL_DROPS = 4;
  const SCORE_BONUS_MULTIPLIER = 3;

  function calculateLiquaRadius(groupCount) {
    let radius = BASE_RADIUS;
    let step = RADIUS_STEP;
    for (let i = 0; i < Math.max(0, Math.floor(groupCount)); i += 1) {
      radius += step;
      step *= RADIUS_STEP_DECAY;
    }
    return Math.min(radius, MAX_RADIUS);
  }

  function getTotalDrops(groupCount) {
    return Math.max(1, Math.floor(groupCount) + 1);
  }

  global.LIQUA_REFERENCE_PHYSICS = Object.freeze({
    BASE_RADIUS,
    RADIUS_STEP,
    RADIUS_STEP_DECAY,
    MAX_RADIUS,
    GRAVITY_DEFAULT: 36,
    FORCE_DAMP_SCALE: 0.9,
    COLLAPSE_MIN_TOTAL_DROPS,
    SCORE_BONUS_MULTIPLIER,
    PAIR_PHYSICS: Object.freeze({
      collisionRadiusOffset: 70,
      collisionRadiusScale: 0.55,
      collisionMinRadius: 60,
      pairResponseShrink: -0.4,
      pairForceScale: 0.5,
      responseBiasScale: 0.85,
      pairVerticalOffset: 0.1,
    }),
    TUNING: Object.freeze({
      collapseDelayMs: 650,
      damping: 0.9,
      gravity: 36,
      mergeContactFrames: 1,
    }),
    calculateLiquaRadius,
    getTotalDrops,
  });
})(window);
