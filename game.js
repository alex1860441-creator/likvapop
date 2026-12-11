(() => {
  "use strict";

  const canvas = document.getElementById("game");
  // No `desynchronized`: the low-latency overlay mode makes the whole canvas
  // flicker/brighten on some GPUs (hybrid AMD+NVIDIA laptops).
  const ctx = canvas.getContext("2d", { alpha: false }) || canvas.getContext("2d");
  const nativeLayoutPreview = new URLSearchParams(location.search).has("native-preview");
  const telegramWebApp = window.Telegram?.WebApp || null;
  const telegramLikeUserAgent = /Telegram|TgWebView|TelegramBot/i.test(navigator.userAgent || "");
  const isTelegramWebApp = Boolean(telegramWebApp && (
    telegramWebApp.initData
    || telegramWebApp.initDataUnsafe?.query_id
    || (telegramWebApp.platform && telegramWebApp.platform !== "unknown")
    || telegramLikeUserAgent
  ));
  const isCoarseMobile = window.matchMedia?.("(pointer: coarse)")?.matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isIOSDevice = window.Capacitor?.getPlatform?.() === "ios"
    || /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const lowPerformanceMode = isTelegramWebApp || isCoarseMobile;
  const debugPerf = false
    || window.Telegram?.WebApp?.initDataUnsafe?.start_param === "perf";
  const perfStats = { frames: 0, cpuMs: 0, physicsMs: 0, steps: 0, longFrames: 0, flatReflections: 0, warpedReflections: 0, startedAt: performance.now() };
  const debugLiquaReference = false;
  const liquaReference = window.LIQUA_REFERENCE || null;
  const liquaFlags = liquaReference?.flags || {};
  let renderDpr = 1;
  // Only iOS adapts resolution: every canvas resize resamples the whole
  // screen and reads as a full-screen flicker, so other devices stay fixed.
  const adaptiveDprEnabled = isIOSDevice;
  const maxAdaptiveDpr = 1.25;
  let targetRenderDpr = adaptiveDprEnabled ? maxAdaptiveDpr : 1;
  let canvasClientRect = { left: 0, top: 0, width: 1, height: 1 };
  let canvasPixelWidth = 0;
  let canvasPixelHeight = 0;
  let adaptiveDprCooldown = 0;
  // After lowering resolution, wait before raising it again so the image
  // doesn't pulse sharp/soft on devices hovering near the FPS threshold.
  let lastDprDowngradeAt = -Infinity;
  let lowFpsSeconds = 0;
  let frameCounter = 0;
  let fpsSampleStartedAt = performance.now();
  let fpsEstimate = 0;
  let canvasContextLost = false;
  let renderFailureCount = 0;
  // ?perf on-screen diagnostics: what happened when a flicker was seen.
  const flickerDiag = { resizes: 0, renderErrors: 0, longFrames: 0, lastEvent: "", lastEventAt: 0 };
  let lastRenderFailureLogAt = 0;
  const FIXED_PHYSICS_STEP = 1 / 60;
  const MAX_PHYSICS_SUBSTEPS = 6;
  let physicsAccumulator = 0;
  document.documentElement.classList.toggle("telegram-webapp", isTelegramWebApp);
  document.documentElement.classList.toggle("browser-preview", !nativeLayoutPreview && !isTelegramWebApp && !window.Capacitor?.isNativePlatform?.());
  document.documentElement.classList.toggle("mobile-webapp", isCoarseMobile);
  document.documentElement.classList.toggle("low-performance", lowPerformanceMode);
  if (isTelegramWebApp) {
    const tgAtLeast = (v) => { try { return telegramWebApp.isVersionAtLeast?.(v); } catch { return false; } };
    try { telegramWebApp.ready(); } catch {}
    try { telegramWebApp.expand(); } catch {}
    // Dragging drops downward must not swipe the Mini App closed.
    if (tgAtLeast("7.7")) { try { telegramWebApp.disableVerticalSwipes(); } catch {} }
    if (tgAtLeast("6.1")) {
      try { telegramWebApp.setHeaderColor("#1d5a20"); } catch {}
      try { telegramWebApp.setBackgroundColor("#1d5a20"); } catch {}
    }
    if (tgAtLeast("7.10")) { try { telegramWebApp.setBottomBarColor?.("#1d5a20"); } catch {} }
  }
  // Telegram's own insets (fullscreen mode, header controls), in CSS px.
  function telegramSafeInsets() {
    if (!isTelegramWebApp) return null;
    const a = telegramWebApp.safeAreaInset || {};
    const c = telegramWebApp.contentSafeAreaInset || {};
    return {
      top: (Number(a.top) || 0) + (Number(c.top) || 0),
      bottom: (Number(a.bottom) || 0) + (Number(c.bottom) || 0),
      left: (Number(a.left) || 0) + (Number(c.left) || 0),
      right: (Number(a.right) || 0) + (Number(c.right) || 0),
    };
  }
  // Default UI language: the first supported one in the user's own order.
  // Inside Telegram the account language comes first.
  const SUPPORTED_UI_LANGUAGES = ["en", "zh", "ru", "kk", "be", "tt"];
  const systemLanguages = [
    telegramWebApp?.initDataUnsafe?.user?.language_code || "",
    ...(navigator.languages?.length ? navigator.languages : [navigator.language || ""]),
  ];
  const systemUiLanguage = (() => {
    for (const language of systemLanguages) {
      const code = String(language || "").toLowerCase().split(/[-_]/)[0];
      if (SUPPORTED_UI_LANGUAGES.includes(code)) return code;
    }
    return "en";
  })();
  const savedUiLanguage = (() => {
    try {
      return localStorage.getItem("liquaUiLanguage") || "";
    } catch {
      return "";
    }
  })();
  let uiLanguage = SUPPORTED_UI_LANGUAGES.includes(savedUiLanguage) ? savedUiLanguage : systemUiLanguage;
  let isChineseUi = uiLanguage === "zh";
  let isRussianUi = uiLanguage === "ru";
  let isKazakhUi = uiLanguage === "kk";
  let isBelarusianUi = uiLanguage === "be";
  let isTatarUi = uiLanguage === "tt";
  const universalUiFont = '"LikvaRound", "LikvaZh", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans SC", "Microsoft YaHei", Arial, sans-serif';
  const APP_VERSION_LABEL = isIOSDevice ? "v1.0.5 · iOS r2" : "v1.0.5";
  const latinUiFont = universalUiFont;
  const chineseUiFont = universalUiFont;
  let uiFont = universalUiFont;
  const savedMusicEnabled = (() => {
    try {
      return localStorage.getItem("liquaMusicEnabled");
    } catch {
      return null;
    }
  })();
  const ORIGINAL_ASSET_ROOT = "assets/original";
  const originalImages = {};
  const mainBackground = new Image();
  mainBackground.src = "assets/bg.png";
  const logoPartsImage = new Image();
  logoPartsImage.src = "assets/logo_parts.png?v=1";
  const menuLevel10Background = new Image();
  menuLevel10Background.src = "assets/bg_menu_level10.png";
  const zenCycleBackground = new Image();
  zenCycleBackground.src = "assets/bg_zen_cycle.png";
  const educationBackgroundImage = new Image();
  educationBackgroundImage.src = "assets/bg_education.png";
  const settingsIconImage = new Image();
  settingsIconImage.src = "assets/settings.svg";
  const backArrowIconImage = new Image();
  backArrowIconImage.src = "assets/back-arrow.svg";
  const soundOnIconImage = new Image();
  soundOnIconImage.src = "assets/sound-on.svg";
  const soundOffIconImage = new Image();
  soundOffIconImage.src = "assets/sound-off.svg";
  for (const name of [
    "menu00b.png", "bug01.png", "bug01_fly.png", "bug02.png", "bug02_fly.png", "bug03.png", "bug03_fly.png", "bug04.png", "bug04_fly.png", "bug05.png", "bug05_fly.png",
    "bug06.png", "bug06_fly.png", "bug07.png", "bug07_fly.png", "buglegs.png", "unknown_bug.png",
    "bugshadow.png", "shadow_fly.png",
    "menu_glow01.png", "caustic_main.png", "drop_reflection.png", "bo_reflect.png", "bl_reflect2.png", "br_reflect2.png", "main_shadow.png", "main_caustic.png",
    "main_reflect.png", "timer.png", "cau02_1.png", "cau02_2.png", "_cau_03.png", "_cau_04_1.png", "_cau_06.png",
    "cau_012.png", "cau_012_1.png", "cau_016_0.png", "fx_bomb_03.png", "explosion.png", "glow_01.png",
    "c01.bmp", "c02.bmp", "c03.bmp", "c04.bmp", "c05.bmp", "c06.bmp", "c07.bmp", "c08.bmp", "c09.bmp",
    "c_frozen.bmp", "c_mono.bmp", "c_void.bmp", "c_white.bmp", "star.png", "star_dust.png", "star_white.png", "ring.png", "shake.png",
  ]) {
    const image = new Image();
    image.src = `${ORIGINAL_ASSET_ROOT}/graphics/${name}`;
    originalImages[name] = image;
  }
  originalImages["bl_music_shadow.png"] = new Image();
  originalImages["bl_music_shadow.png"].src = `${ORIGINAL_ASSET_ROOT}/bl_music_shadow.png`;
  // Boot loader: the menu appears only once its pictures are in (slow networks,
  // Telegram), otherwise every texture would show its plain fallback first.
  const bootImages = [
    mainBackground, logoPartsImage, menuLevel10Background, settingsIconImage, backArrowIconImage,
    soundOnIconImage, soundOffIconImage, ...Object.values(originalImages),
  ];
  const BOOT_TIMEOUT_MS = 20000;
  const boot = { startedAt: performance.now(), readyAt: 0, shown: 0 };
  function bootProgress() {
    let done = 0;
    for (const image of bootImages) if (image.complete) done++;
    return done / bootImages.length;
  }
  function bootReady() {
    if (boot.readyAt) return true;
    if (bootProgress() >= 1 || performance.now() - boot.startedAt > BOOT_TIMEOUT_MS) {
      boot.readyAt = performance.now();
      return true;
    }
    return false;
  }
  // Event groups and volumes recovered from FXSoundMachine::Init in Liqua Pop 1.1.3.
  const sfxEvents = {
    ui: { files: ["fx_68.wav", "fx_68_1.wav", "fx_68_2.wav"], volume: 0.12, minInterval: 0.08 },
    tick: { files: ["fx_68.wav", "fx_68_1.wav", "fx_68_2.wav"], volume: 0.08, minInterval: 0.05 },
    bugFlap: { files: ["flap_01.wav", "flap_05.wav"], volume: 0.32, minInterval: 0.2 },
    bomb: { files: ["drop_30_01.wav"], volume: 1, minInterval: 0.2 },
    bonus: { files: ["fx_62_01.wav"], volume: 0.5, minInterval: 0.15 },
    tornado: { files: ["wind_15.wav"], volume: 1, minInterval: 0.35 },
    decolor: { files: ["wind_17.wav"], volume: 0.99, minInterval: 0.35 },
    painter: { files: ["fx_17.wav"], volume: 0.99, minInterval: 0.25 },
    black: { files: ["fx_30.wav"], volume: 0.99, minInterval: 0.2 },
    white: { files: ["fx_58.wav"], volume: 0.99, minInterval: 0.2 },
    pop: { files: ["water_02.wav", "water_03.wav", "water_04.wav"], volume: 0.99, minInterval: 0.06 },
    secondaryPop: { files: ["water_02.wav", "water_03.wav", "water_04.wav"], volume: 0.4, minInterval: 0.05 },
    impact: { files: ["drop_14.wav", "splash_14.wav", "drop_59.wav", "drop_62.wav", "drop_78.wav"], volume: 0.3, minInterval: 0.09 },
    land: { files: ["drop_14.wav", "drop_59.wav", "drop_62.wav"], volume: 0.26, minInterval: 0.06 },
    group: { files: ["drop_70.wav", "drop_71.wav", "drop_72.wav", "drop_73.wav", "drop_74.wav", "drop_75.wav", "drop_76.wav"], volume: 0.4, minInterval: 0.035 },
    combo: { files: ["fx_07.wav", "fx_08.wav", "fx_09.wav"], volume: 0.5, minInterval: 0.25 },
    pressure: { files: ["pm27.wav"], volume: 0.5, minInterval: 1.2 },
    alarm: { files: ["alarm1.wav"], volume: 1, minInterval: 0.8 },
    complete: { files: ["level_up_01.wav"], volume: 0.99, minInterval: 0.8 },
    lost: { files: ["pm28.wav"], volume: 0.99, minInterval: 1.5 },
  };
  const ambientChannels = [
    { files: ["ambi_02.wav", "ambi_03.wav", "ambi_04.wav"], delay: [18, 32], volume: 0.15 },
    { files: ["bird_01.wav", "bird_04.wav", "bird_28.wav", "bird_31.wav"], delay: [6, 9], volume: 0.12 },
    { files: ["bird_34.wav", "bird_38.wav", "bird_45.wav", "bird_47.wav"], delay: [5, 10], volume: 0.11 },
    { files: ["bird_30.wav", "bird_32.wav"], delay: [11, 15], volume: 0.09, loopFor: [5, 8], fadeIn: 0.1, fadeOut: 0.8 },
    { files: ["bird_13.wav", "bird_27.wav"], delay: [6, 12], volume: 0.08, loopFor: [4, 6], fadeIn: 0.1, fadeOut: 2 },
    { files: ["bird_11.wav"], delay: [60, 120], volume: 0.11, loopFor: [10, 10], fadeIn: 0.1, fadeOut: 1 },
    { files: ["cric_20.wav"], delay: [30, 60], volume: 0.07, loopFor: [18, 18], fadeIn: 6, fadeOut: 12 },
    { files: ["cric_02.wav"], delay: [14, 40], volume: 0.06, loopFor: [24, 24], fadeIn: 14, fadeOut: 20 },
    { files: ["thunder_05.wav"], delay: [60, 130], volume: 0.08 },
    { files: ["rain_05.wav"], delay: [70, 130], volume: 0.07, loopFor: [35, 35], fadeIn: 12, fadeOut: 15 },
    { files: ["bird_52.wav"], delay: [30, 80], volume: 0.1 },
  ];
  const sfxLastPlayed = new Map();

  // Haptic feedback mirrors the sound events. Telegram and Capacitor give real
  // haptic engines (incl. iOS); plain browsers fall back to navigator.vibrate
  // (Android only). Works even when sound is muted; has its own toggle.
  let hapticsEnabled = true;
  try { hapticsEnabled = localStorage.getItem("liquaHapticsEnabled") !== "false"; } catch {}
  const hapticEvents = {
    ui: { kind: "selection", ms: 6 },
    pop: { kind: "impact", style: "light", ms: 12 },
    group: { kind: "impact", style: "soft", ms: 8, minInterval: 0.09 },
    combo: { kind: "impact", style: "medium", ms: 22 },
    bomb: { kind: "impact", style: "heavy", ms: 45 },
    bonus: { kind: "impact", style: "medium", ms: 20 },
    tornado: { kind: "impact", style: "medium", ms: 28 },
    decolor: { kind: "impact", style: "medium", ms: 20 },
    painter: { kind: "impact", style: "medium", ms: 20 },
    black: { kind: "impact", style: "rigid", ms: 25 },
    white: { kind: "impact", style: "medium", ms: 20 },
    alarm: { kind: "notification", type: "warning", ms: [30, 60, 30] },
    complete: { kind: "notification", type: "success", ms: [20, 40, 40] },
    lost: { kind: "notification", type: "error", ms: [60, 50, 90] },
  };
  const hapticLastFired = new Map();
  const hapticDiag = { calls: 0, route: "-", error: "" };

  // ---- Player statistics (settings -> statistics) ---------------------------------
  const playerStats = (() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("liquaStats") || "{}") || {}; } catch {}
    return Object.assign({ popped: 0, merges: 0, bestCombo: 0, playSeconds: 0, games: 0, levelsWon: 0, eduPairs: 0, bestStreak: 0 }, saved);
  })();
  let statsDirty = false;
  let statsSavedAt = 0;
  let statsEduCorrectSeen = 0;
  function bumpStat(key, n = 1) {
    playerStats[key] = (playerStats[key] || 0) + n;
    statsDirty = true;
  }
  function maxStat(key, value) {
    if (value > (playerStats[key] || 0)) { playerStats[key] = value; statsDirty = true; }
  }
  function saveStats(force = false) {
    const now = performance.now();
    if (!statsDirty || (!force && now - statsSavedAt < 5000)) return;
    statsSavedAt = now;
    statsDirty = false;
    try { localStorage.setItem("liquaStats", JSON.stringify(playerStats)); } catch {}
  }

  // ---- Daily reward: once per calendar day, streak of consecutive days ------------
  function localDateKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
  const dailyReward = (() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("liquaDailyReward") || "{}") || {}; } catch {}
    return { lastClaim: saved.lastClaim || "", streak: Number(saved.streak) || 0, claimedAt: 0, boostPending: Number(saved.boostPending) || 0 };
  })();
  function saveDailyReward() {
    try {
      localStorage.setItem("liquaDailyReward", JSON.stringify({ lastClaim: dailyReward.lastClaim, streak: dailyReward.streak, boostPending: dailyReward.boostPending }));
    } catch {}
  }
  function dailyRewardAvailable() {
    return dailyReward.lastClaim !== localDateKey();
  }
  // Streak the player would reach by claiming today.
  function dailyStreakIfClaimed() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return dailyReward.lastClaim === localDateKey(yesterday) ? dailyReward.streak + 1 : 1;
  }

  function triggerHaptic(name, override = null) {
    const event = override || hapticEvents[name];
    if (!hapticsEnabled || !event) return;
    const now = performance.now() / 1000;
    const minInterval = event.minInterval ?? sfxEvents[name]?.minInterval ?? 0.05;
    if (now - (hapticLastFired.get(name) || -Infinity) < minInterval) return;
    hapticLastFired.set(name, now);
    try {
      const telegramHaptics = window.Telegram?.WebApp?.HapticFeedback;
      hapticDiag.calls++;
      if (telegramHaptics && window.Telegram?.WebApp?.isVersionAtLeast?.("6.1")) {
        hapticDiag.route = "tg";
        if (event.kind === "selection") telegramHaptics.selectionChanged();
        else if (event.kind === "notification") telegramHaptics.notificationOccurred(event.type);
        else telegramHaptics.impactOccurred(event.style);
        return;
      }
      const nativeHaptics = window.Capacitor?.Plugins?.Haptics;
      if (nativeHaptics) {
        if (event.kind === "selection") nativeHaptics.selectionChanged?.();
        else if (event.kind === "notification") nativeHaptics.notification?.({ type: event.type.toUpperCase() });
        else nativeHaptics.impact?.({ style: event.style === "heavy" || event.style === "rigid" ? "HEAVY" : (event.style === "medium" ? "MEDIUM" : "LIGHT") });
        return;
      }
      // navigator.vibrate is ignored until the user has interacted with the page.
      hapticDiag.route = typeof navigator.vibrate === "function" ? "vibrate" : "none";
      if (audioUnlocked && typeof navigator.vibrate === "function") navigator.vibrate(event.ms);
    } catch (error) {
      hapticDiag.error = String(error?.message || error).slice(0, 40);
    }
  }

  function toggleHaptics() {
    hapticsEnabled = !hapticsEnabled;
    try { localStorage.setItem("liquaHapticsEnabled", String(hapticsEnabled)); } catch {}
    if (hapticsEnabled) triggerHaptic("ui");
  }
  const ambientState = { running: false, timers: new Set(), active: new Set(), envelopes: new Map() };
  let audioUnlocked = false;
  const isNativeApp = nativeLayoutPreview || Boolean(window.Capacitor?.isNativePlatform?.());
  const hasMotionShakeInput = typeof window.DeviceMotionEvent !== "undefined";
  const SHAKE_TRIGGER_THRESHOLD = 5.5;
  const SHAKE_RELEASE_THRESHOLD = 3.0;
  const SHAKE_PEAK_WINDOW_MS = 760;
  const SHAKE_COOLDOWN_MS = 900;
  const shakeMotion = {
    gravityX: null,
    gravityY: null,
    gravityZ: null,
    linearX: 0,
    linearY: 0,
    linearZ: 0,
    lastSampleAt: 0,
    lastPeakAt: 0,
    peakCount: 0,
    energy: 0,
    aboveThreshold: false,
  };
  let motionPermissionState = hasMotionShakeInput ? "available" : "unavailable";
  document.documentElement.classList.toggle("native-app", isNativeApp);
  document.documentElement.classList.toggle("browser-preview", !isNativeApp && !isTelegramWebApp);
  if (document.fonts) {
    document.fonts.load(`900 24px ${uiFont}`, "Aa Яя Әә");
    document.fonts.load(`900 24px ${uiFont}`, "主游戏");
  }
  const zhText = {
    "LEVEL 1": "第1关",
    "LEVEL 2": "第2关",
    "LEVEL 3": "第3关",
    "LEVEL 4": "第4关",
    "LEVEL 5": "第5关",
    "LEVEL 6": "第6关",
    "LEVEL 7": "第7关",
    "LEVEL 8": "第8关",
    "LEVEL 9": "第9关",
    "LEVEL 10": "第10关",
    "LEVEL 11": "第11关",
    "LEVEL 12": "第12关",
    "LEVEL 13": "第13关",
    "LEVEL 14": "第14关",
    "LEVEL 15": "第15关",
    "LEVEL 16": "第16关",
    "LEVEL 17": "第17关",
    "LEVEL 18": "第18关",
    "3 colors - 250 pts - 60 sec": "3色 - 250分 - 60秒",
    "4 colors - 600 pts - 60 sec": "4色 - 600分 - 60秒",
    "5 colors + secret - 850 pts - 75 sec": "5色+隐藏 - 850分 - 75秒",
    "6 colors + wave - 1300 pts - 90 sec": "6色+水波 - 1300分 - 90秒",
    "7 colors + secret + wave - 2400 pts - 150 sec": "7色+隐藏+水波 - 2400分 - 150秒",
    "freeze drop - 3100 pts - 180 sec": "冰冻滴 - 3100分 - 180秒",
    "clean drop - 4100 pts - 210 sec": "清洁滴 - 4100分 - 210秒",
    "double tap + bombs - 5000 pts - 210 sec": "双击+炸弹 - 5000分 - 210秒",
    "all mechanics - 6500 pts - 240 sec": "全部机制 - 6500分 - 240秒",
    "CONTINUE": "继续",
    "START LEVEL": "选择关卡",
    "INFINITY MODE": "无限模式",
    "SCORE ATTACK": "限时得分",
    "MAIN GAME": "主游戏",
    "GAME TYPES": "游戏模式",
    "EDUCATION MODE": "学习模式",
    "BACK": "返回",
    "ENDLESS": "无尽",
    "TIME RUSH": "限时冲刺",
    "KEEP-UP": "坚持模式",
    "MERGE TEST": "合并测试",
    "15 SAME COLOR + BONUS BUG": "15个同色 + 奖励甲虫",
    "15 SAME COLOR + BOMB BUG": "15个同色 + 炸弹甲虫",
    "SPAWN": "生成",
    "SURVIVAL": "生存",
    "ZEN": "禅模式",
    "TOADIE RUN": "青蛙冲刺",
    "TUTORIAL": "教程",
    "TIMER RESET": "计时重置",
    "TOADIE LOST": "青蛙掉落",
    "SNAIL LOST": "蜗牛掉落",
    "SELECT LEVEL": "选择关卡",
    "SELECT STAGE": "选择阶段",
    "LOCKED": "未解锁",
    "PAUSED": "暂停",
    "RESUME": "继续",
    "MUSIC ON": "音乐开",
    "MUSIC OFF": "音乐关",
    "SETTINGS": "设置",
    "LANGUAGE": "语言",
    "VIBRATION ON": "振动开",
    "VIBRATION OFF": "振动关",
    "COMBO": "连击",
    "SOUNDS": "音效",
    "DAILY CHALLENGE": "每日挑战",
    "TODAY BEST": "今日最佳",
    "LEVEL GOAL": "完成目标",
    "NO ALARM": "无警报",
    "COMBO x3": "连击 x3",
    "ENGLISH": "英语",
    "CHINESE": "中文",
    "MUSIC": "音乐",
    "ON": "开",
    "OFF": "关",
    "MENU": "菜单",
    "TARGET": "目标",
    "TORNADO TEST": "龙卷测试",
    "3 COLORS - TORNADO + PEARL": "3色 - 龙卷 + 珍珠",
    "34 ORIGINAL PRESETS": "34个原始预设",
    "90 Seconds to score": "90秒得分",
    "Keep Toadie on the screen": "让青蛙留在屏幕上",
    "Speed increases over time": "速度逐渐加快",
    "Just pop bubbles, no pressure": "轻松爆泡，无压力",
    "VERSION LOGS": "版本记录",
    "VERSION 0.0": "版本 0.0",
    "Web test build": "网页测试版",
    "Mobile layout fixes": "移动布局修正",
    "Bug sprites replace old icons": "甲虫精灵替代旧图标",
    "DRAG THE DROP": "拖动水滴",
    "MATCH SAME COLORS": "匹配同色",
    "NICE! SAME COLORS MERGE": "很好！同色合并",
    "REACH 250 POINTS": "达到250分",
    "MAKE SPACE BY MERGING": "合并来腾空间",
    "MERGE TO SCORE": "合并得分",
    "KEEP THE BOARD CLEAR": "保持空间",
    "HALFWAY THERE": "已经过半",
    "SECRET DROPS AHEAD": "隐藏滴出现",
    "BLACK DROP HIDES A COLOR": "黑滴藏着颜色",
    "KEEP MERGING": "继续合并",
    "WAVE UNLOCKED": "水波解锁",
    "TAP WAVE TO CLEAR SPACE": "点击水波清空间",
    "WAVE MERGES MATCHES": "水波合并同色",
    "NICE WAVE CHAIN": "漂亮连锁",
    "FINAL CHALLENGE": "最终挑战",
    "USE EVERYTHING YOU LEARNED": "用上所有技巧",
    "SECRET BONUS AVAILABLE": "隐藏奖励可用",
    "HALFWAY - WAVE CHARGE +1": "过半 - 水波+1",
    "FINAL PUSH - WAVE CHARGE +1": "最后冲刺 - 水波+1",
    "CRITICAL SPACE": "空间危险",
    "FREEZE DROP UNLOCKED": "冰冻滴解锁",
    "MERGE BLUE DROP TO FREEZE": "合并蓝滴来冰冻",
    "FREEZE ENDED": "冰冻结束",
    "FREEZE!": "冰冻！",
    "FREEZE SLOWS THE BOARD": "冰冻减慢全场",
    "FREEZE OR WAVE TO SURVIVE": "用冰冻或水波求生",
    "CLEAN DROP UNLOCKED": "清洁滴解锁",
    "MERGE MINT DROP TO CLEAN": "合并薄荷滴来清理",
    "CLEAN!": "清理！",
    "CLEAN REMOVES SMALL DROPS": "清洁滴移除小滴",
    "CLEAN OR WAVE TO SURVIVE": "用清洁或水波求生",
    "MAKE SPACE FAST": "快腾空间",
    "USE WAVE OR MERGE FAST": "用水波或快合并",
    "SECRET BONUS +25": "隐藏奖励+25",
    "BOARD SLOWED": "全场减速",
    "WAVE": "水波",
    "MAKE SPACE": "腾出空间",
    "DANGER": "危险",
    "LEVEL COMPLETE": "关卡完成",
    "YOU LEARNED MERGING!": "你学会了合并！",
    "tap to continue": "点击继续",
    "CAMPAIGN COMPLETE": "战役完成",
    "INFINITY MODE UNLOCKED": "无限模式解锁",
    "GOAL": "目标达成",
    "tap for menu": "点击返回菜单",
    "LOSE": "失败",
    "NO SPACE": "空间不足",
    "TIME": "时间到",
    "YOUR SCORE:": "你的分数：",
    "RECORDS": "纪录",
    "RESTART": "重试",
    "DOUBLE TAP BIG DROPS": "双击大水滴",
    "DRAG": "拖动",
    "MAKE 4": "组成4个",
    "GESTURE TIP": "手势提示",
    "DOUBLE TAP POPS READY DROPS": "双击爆开已准备的水滴",
    "TRIPLE TAP RESETS TIMER": "三击重置计时环",
    "DOUBLE TAP": "双击",
    "Double tap to pop the ready drop": "双击爆开已准备的水滴",
    "TRIPLE TAP": "三击",
    "Triple tap to reset the timer": "三击重置计时环",
    "Great. Now pop it": "很好，现在爆开它",
    "TUTORIAL TARGET": "目标",
    "Collect points": "获得分数",
    "MERGE MORE": "继续合并",
    "BASICS": "基础",
    "TIMER RING": "计时环",
    "WAIT": "等待",
    "Let the ring finish": "等待计时环结束",
    "WAIT FOR TIMER": "等待计时结束",
    "POP": "爆开",
    "Drag 4 or more drops of the same color together": "将4个或更多同色水滴拖到一起",
    "BONUS BUG": "奖励甲虫",
    "Pop a drop with this bug to get extra score. Bigger groups give a bigger bonus.": "让带甲虫的水滴爆开可获得额外分数，组合越大奖励越高。",
    "PAINTER BUG": "彩绘甲虫",
    "Pop a drop with this bug to paint nearby drops the same color.": "让带甲虫的水滴爆开，把附近水滴染成相同颜色。",
    "BOMB BUG": "炸弹甲虫",
    "Pop a drop with this bug to blast nearby drops.": "让带甲虫的水滴爆开，冲击附近的水滴。",
    "VOID BUG": "虚空甲虫",
    "Pop a drop with this bug to create frozen void drops. Use bombs to clear them.": "让带甲虫的水滴爆开以生成冻结虚空滴。使用炸弹清除它们。",
    "MONO BUG": "单色甲虫",
    "Pop a drop with this bug to hide drop colors for a short time. Remember where the colors were.": "让带甲虫的水滴爆开，短暂隐藏水滴颜色。记住它们原来的颜色。",
    "PEARL BUG": "珍珠甲虫",
    "UNKNOWN BUG": "随机甲虫",
    "Pop a drop with this bug to reveal and activate a random bonus bug.": "让带有此甲虫的水滴爆开，随机揭示并激活一种奖励甲虫。",
    "Pop a drop with this bug to pull matching drops together.": "让带甲虫的水滴爆开，把同色水滴吸到一起。",
    "BONUS GUIDE": "奖励说明",
    "Adds bonus score when": "爆开时增加奖励分",
    "its drop pops.": "组合越大奖励越多",
    "Paints nearby drops": "把附近水滴染成",
    "the same color.": "相同颜色",
    "Blasts nearby drops": "爆开时冲击",
    "when its drop pops.": "附近水滴",
    "Creates frozen void drops.": "生成冻结虚空滴",
    "Bombs clear them.": "炸弹可以清除它们",
    "Temporarily hides colors.": "暂时隐藏颜色",
    "Remember their positions.": "记住它们的位置",
    "TORNADO BUG": "龙卷甲虫",
    "Creates a tornado": "生成龙卷",
    "that moves nearby drops.": "移动附近水滴",
    "Pulls matching drops": "吸引同色水滴",
    "toward the pearl.": "靠近珍珠中心",
    "I'm a bug": "我是小虫",
    "BLACK DROP": "黑色水滴",
    "DRAG IT INTO THE MATCHING COLOR": "将它拖到匹配的颜色",
    "RIGHT COLOR!": "颜色正确！",
    "LEVEL STARTS NOW": "关卡即将开始",
    "BEST": "最高纪录",
  };
  const ruText = {
    "LEVEL 1": "УРОВЕНЬ 1", "LEVEL 2": "УРОВЕНЬ 2", "LEVEL 3": "УРОВЕНЬ 3",
    "LEVEL 4": "УРОВЕНЬ 4", "LEVEL 5": "УРОВЕНЬ 5", "LEVEL 6": "УРОВЕНЬ 6",
    "LEVEL 7": "УРОВЕНЬ 7", "LEVEL 8": "УРОВЕНЬ 8", "LEVEL 9": "УРОВЕНЬ 9", "LEVEL 10": "УРОВЕНЬ 10", "LEVEL 11": "УРОВЕНЬ 11", "LEVEL 12": "УРОВЕНЬ 12", "LEVEL 13": "УРОВЕНЬ 13", "LEVEL 14": "УРОВЕНЬ 14", "LEVEL 15": "УРОВЕНЬ 15", "LEVEL 16": "УРОВЕНЬ 16", "LEVEL 17": "УРОВЕНЬ 17", "LEVEL 18": "УРОВЕНЬ 18",
    "3 colors - 250 pts - 60 sec": "3 цвета - 250 очков - 60 сек",
    "4 colors - 600 pts - 60 sec": "4 цвета - 600 очков - 60 сек",
    "5 colors + secret - 850 pts - 75 sec": "5 цветов + секрет - 850 очков - 75 сек",
    "6 colors + wave - 1300 pts - 90 sec": "6 цветов + волна - 1300 очков - 90 сек",
    "7 colors + secret + wave - 2400 pts - 150 sec": "7 цветов + секрет + волна - 2400 очков - 150 сек",
    "freeze drop - 3100 pts - 180 sec": "заморозка - 3100 очков - 180 сек",
    "clean drop - 4100 pts - 210 sec": "очищающая капля - 4100 очков - 210 сек",
    "double tap + bombs - 5000 pts - 210 sec": "двойное касание + бомбы - 5000 очков - 210 сек",
    "all mechanics - 6500 pts - 240 sec": "все механики - 6500 очков - 240 сек",
    "CONTINUE": "ПРОДОЛЖИТЬ", "START LEVEL": "ВЫБРАТЬ УРОВЕНЬ", "INFINITY MODE": "БЕСКОНЕЧНЫЙ РЕЖИМ",
    "SCORE ATTACK": "ГОНКА ЗА ОЧКАМИ", "MAIN GAME": "ОСНОВНАЯ ИГРА", "GAME TYPES": "РЕЖИМЫ ИГРЫ",
    "EDUCATION MODE": "ОБУЧЕНИЕ", "BACK": "НАЗАД", "ENDLESS": "БЕСКОНЕЧНЫЙ",
    "TIME RUSH": "ГОНКА НА ВРЕМЯ", "KEEP-UP": "ДЕРЖИ ТЕМП", "SURVIVAL": "ВЫЖИВАНИЕ", "ZEN": "ДЗЕН",
    "MERGE TEST": "ТЕСТ СЛИЯНИЯ",
    "15 SAME COLOR + BONUS BUG": "15 ОДНОГО ЦВЕТА + БОНУСНЫЙ ЖУК",
    "15 SAME COLOR + BOMB BUG": "15 ОДНОГО ЦВЕТА + ЖУК-БОМБА",
    "SPAWN": "СПАВН",
    "TOADIE RUN": "ЗАБЕГ ТОАДИ", "TUTORIAL": "ОБУЧЕНИЕ", "TIMER RESET": "ТАЙМЕР СБРОШЕН",
    "TOADIE LOST": "ТОАДИ ПОТЕРЯН", "SNAIL LOST": "УЛИТКА ПОТЕРЯНА", "SELECT LEVEL": "ВЫБЕРИТЕ УРОВЕНЬ", "SELECT STAGE": "ВЫБЕРИТЕ ЭТАП",
    "LOCKED": "ЗАКРЫТО", "PAUSED": "ПАУЗА", "RESUME": "ПРОДОЛЖИТЬ", "MUSIC ON": "МУЗЫКА ВКЛ",
    "MUSIC OFF": "МУЗЫКА ВЫКЛ", "SETTINGS": "НАСТРОЙКИ", "LANGUAGE": "ЯЗЫК", "VIBRATION ON": "ВИБРАЦИЯ ВКЛ", "VIBRATION OFF": "ВИБРАЦИЯ ВЫКЛ", "COMBO": "КОМБО", "SOUNDS": "ЗВУКИ", "DAILY CHALLENGE": "ЗАДАНИЕ ДНЯ", "TODAY BEST": "РЕКОРД ДНЯ", "LEVEL GOAL": "ЦЕЛЬ УРОВНЯ", "NO ALARM": "БЕЗ ТРЕВОГИ", "COMBO x3": "КОМБО x3", "ENGLISH": "АНГЛИЙСКИЙ",
    "CHINESE": "КИТАЙСКИЙ", "MUSIC": "МУЗЫКА", "ON": "ВКЛ", "OFF": "ВЫКЛ", "MENU": "МЕНЮ",
    "TARGET": "ЦЕЛЬ",
    "TORNADO TEST": "ТЕСТ ТОРНАДО",
    "3 COLORS - TORNADO + PEARL": "3 ЦВЕТА - ТОРНАДО + ЖЕМЧУГ",
    "34 ORIGINAL PRESETS": "34 ОРИГИНАЛЬНЫХ ПРЕСЕТА",
    "90 Seconds to score": "90 СЕКУНД НА ОЧКИ",
    "Keep Toadie on the screen": "ДЕРЖИ ТОАДИ НА ЭКРАНЕ",
    "Speed increases over time": "СКОРОСТЬ РАСТЁТ",
    "Just pop bubbles, no pressure": "ЛОПАЙ ПУЗЫРИ БЕЗ ДАВЛЕНИЯ",
    "VERSION LOGS": "ИСТОРИЯ ВЕРСИЙ",
    "VERSION 0.0": "ВЕРСИЯ 0.0",
    "Web test build": "Веб-сборка для тестов",
    "Mobile layout fixes": "Исправления мобильного вида",
    "Bug sprites replace old icons": "Жуки-спрайты вместо старых иконок",
    "DRAG THE DROP": "ПЕРЕТАЩИ КАПЛЮ", "MATCH SAME COLORS": "СОЕДИНЯЙ ОДИНАКОВЫЕ ЦВЕТА",
    "NICE! SAME COLORS MERGE": "ОТЛИЧНО! ЦВЕТА СЛИВАЮТСЯ", "REACH 250 POINTS": "НАБЕРИ 250 ОЧКОВ",
    "MAKE SPACE BY MERGING": "ОСВОБОЖДАЙ МЕСТО СЛИЯНИЕМ", "MERGE TO SCORE": "СЛИВАЙ ДЛЯ ОЧКОВ",
    "KEEP THE BOARD CLEAR": "ОСВОБОЖДАЙ ПОЛЕ", "HALFWAY THERE": "ПОЛОВИНА ПОЗАДИ",
    "SECRET DROPS AHEAD": "ВПЕРЕДИ СЕКРЕТНЫЕ КАПЛИ", "BLACK DROP HIDES A COLOR": "ЧЁРНАЯ КАПЛЯ СКРЫВАЕТ ЦВЕТ",
    "KEEP MERGING": "ПРОДОЛЖАЙ СЛИВАТЬ", "WAVE UNLOCKED": "ВОЛНА ОТКРЫТА",
    "TAP WAVE TO CLEAR SPACE": "НАЖМИ ВОЛНУ, ЧТОБЫ ОСВОБОДИТЬ МЕСТО", "WAVE MERGES MATCHES": "ВОЛНА СЛИВАЕТ СОВПАДЕНИЯ",
    "NICE WAVE CHAIN": "ОТЛИЧНАЯ ЦЕПОЧКА", "FINAL CHALLENGE": "ФИНАЛЬНОЕ ИСПЫТАНИЕ",
    "USE EVERYTHING YOU LEARNED": "ИСПОЛЬЗУЙ ВСЁ, ЧЕМУ НАУЧИЛСЯ", "SECRET BONUS AVAILABLE": "ДОСТУПЕН СЕКРЕТНЫЙ БОНУС",
    "HALFWAY - WAVE CHARGE +1": "ПОЛОВИНА - ЗАРЯД ВОЛНЫ +1", "FINAL PUSH - WAVE CHARGE +1": "ФИНАЛЬНЫЙ РЫВОК - ВОЛНА +1",
    "CRITICAL SPACE": "МЕСТО НА ИСХОДЕ", "FREEZE DROP UNLOCKED": "ЗАМОРОЗКА ОТКРЫТА",
    "MERGE BLUE DROP TO FREEZE": "СЛЕЙ СИНЮЮ КАПЛЮ ДЛЯ ЗАМОРОЗКИ", "FREEZE ENDED": "ЗАМОРОЗКА ЗАКОНЧИЛАСЬ",
    "FREEZE!": "ЗАМОРОЗКА!", "FREEZE SLOWS THE BOARD": "ЗАМОРОЗКА ЗАМЕДЛЯЕТ ПОЛЕ",
    "FREEZE OR WAVE TO SURVIVE": "ЗАМОРОЗЬ ИЛИ ИСПОЛЬЗУЙ ВОЛНУ", "CLEAN DROP UNLOCKED": "ОЧИЩАЮЩАЯ КАПЛЯ ОТКРЫТА",
    "MERGE MINT DROP TO CLEAN": "СЛЕЙ МЯТНУЮ КАПЛЮ ДЛЯ ОЧИСТКИ", "CLEAN!": "ОЧИСТКА!",
    "CLEAN REMOVES SMALL DROPS": "ОЧИСТКА УБИРАЕТ МАЛЫЕ КАПЛИ", "CLEAN OR WAVE TO SURVIVE": "ОЧИСТИ ИЛИ ИСПОЛЬЗУЙ ВОЛНУ",
    "MAKE SPACE FAST": "БЫСТРО ОСВОБОДИ МЕСТО", "USE WAVE OR MERGE FAST": "ВОЛНА ИЛИ БЫСТРОЕ СЛИЯНИЕ",
    "SECRET BONUS +25": "СЕКРЕТНЫЙ БОНУС +25", "BOARD SLOWED": "ПОЛЕ ЗАМЕДЛЕНО", "WAVE": "ВОЛНА",
    "MAKE SPACE": "ОСВОБОДИ МЕСТО", "DANGER": "ОПАСНОСТЬ", "LEVEL COMPLETE": "УРОВЕНЬ ПРОЙДЕН",
    "LEVEL START": "СТАРТ УРОВНЯ",
    "MAX MERGE": "МАКСИМУМ",
    "YOU LEARNED MERGING!": "ТЫ НАУЧИЛСЯ СЛИЯНИЮ!", "tap to continue": "нажми, чтобы продолжить",
    "CAMPAIGN COMPLETE": "КАМПАНИЯ ПРОЙДЕНА", "INFINITY MODE UNLOCKED": "БЕСКОНЕЧНЫЙ РЕЖИМ ОТКРЫТ",
    "GOAL": "ЦЕЛЬ ДОСТИГНУТА", "tap for menu": "нажми для выхода в меню", "LOSE": "ПОРАЖЕНИЕ",
    "NO SPACE": "НЕТ МЕСТА", "TIME": "ВРЕМЯ ВЫШЛО", "YOUR SCORE:": "ТВОЙ СЧЁТ:", "RECORDS": "РЕКОРДЫ",
    "RESTART": "ЗАНОВО", "DOUBLE TAP BIG DROPS": "ДВОЙНОЕ КАСАНИЕ БОЛЬШИХ КАПЕЛЬ", "MERGE MORE": "СЛИВАЙ ЕЩЁ",
    "DRAG": "ТАЩИ",
    "MAKE 4": "СОБЕРИ 4",
    "GESTURE TIP": "ЖЕСТЫ",
    "DOUBLE TAP POPS READY DROPS": "ДВОЙНОЙ ТАП ЛОПАЕТ ГОТОВУЮ КАПЛЮ",
    "TRIPLE TAP RESETS TIMER": "ТРОЙНОЙ ТАП СБРАСЫВАЕТ ТАЙМЕР",
    "DOUBLE TAP": "ДВОЙНОЙ ТАП",
    "Double tap to pop the ready drop": "ДВАЖДЫ ТАПНИ, ЧТОБЫ ВЗОРВАТЬ ГОТОВУЮ КАПЛЮ",
    "TRIPLE TAP": "ТРОЙНОЙ ТАП",
    "Triple tap to reset the timer": "ТРИЖДЫ ТАПНИ, ЧТОБЫ СБРОСИТЬ ТАЙМЕР",
    "Great. Now pop it": "ОТЛИЧНО. ТЕПЕРЬ ЛОПНИ КАПЛЮ",
    "TUTORIAL TARGET": "ЦЕЛЬ",
    "Collect points": "СОБЕРИ ОЧКИ",
    "BASICS": "ОСНОВЫ", "Drag 4 or more drops of the same color together": "Соедини 4 или больше капель одного цвета",
    "TIMER RING": "КОЛЬЦО ТАЙМЕРА",
    "WAIT": "ЖДИ",
    "Let the ring finish": "ДОЖДИСЬ КОНЦА КОЛЬЦА",
    "WAIT FOR TIMER": "ДОЖДИСЬ ТАЙМЕРА",
    "POP": "ЛОПНИ",
    "BONUS BUG": "БОНУСНЫЙ ЖУК",
    "Pop a drop with this bug to get extra score. Bigger groups give a bigger bonus.": "Лопни каплю с жуком, чтобы получить дополнительные очки. Чем больше группа, тем больше бонус.",
    "PAINTER BUG": "ЖУК-МАЛЯР",
    "Pop a drop with this bug to paint nearby drops the same color.": "Лопни каплю с этим жуком, чтобы покрасить соседние капли в тот же цвет.",
    "BOMB BUG": "ЖУК-БОМБА",
    "Pop a drop with this bug to blast nearby drops.": "Лопни каплю с этим жуком, чтобы отбросить соседние капли.",
    "VOID BUG": "ЖУК ПУСТОТЫ",
    "Pop a drop with this bug to create frozen void drops. Use bombs to clear them.": "Лопни каплю с этим жуком, чтобы создать замороженные капли пустоты. Убирай их бомбами.",
    "MONO BUG": "МОНО-ЖУК",
    "Pop a drop with this bug to hide drop colors for a short time. Remember where the colors were.": "Лопни каплю с этим жуком, чтобы ненадолго скрыть цвета. Запомни, где они были.",
    "PEARL BUG": "ЖУК-ЖЕМЧУГ",
    "UNKNOWN BUG": "СЛУЧАЙНЫЙ ЖУК",
    "Pop a drop with this bug to reveal and activate a random bonus bug.": "Лопни каплю с этим жуком: он превратится в случайного бонусного жука и сразу активирует его эффект.",
    "Pop a drop with this bug to pull matching drops together.": "Лопни каплю с этим жуком, чтобы притянуть капли того же цвета.",
    "BONUS GUIDE": "БОНУСЫ",
    "Adds bonus score when": "Даёт бонусные очки",
    "its drop pops.": "при взрыве капли",
    "Paints nearby drops": "Красит соседние капли",
    "the same color.": "в один цвет",
    "Blasts nearby drops": "Отбрасывает соседние",
    "when its drop pops.": "капли при взрыве",
    "Creates frozen void drops.": "Создаёт замороженные капли",
    "Bombs clear them.": "Бомбы убирают их",
    "Temporarily hides colors.": "Временно скрывает цвета",
    "Remember their positions.": "Запомни их расположение",
    "TORNADO BUG": "ЖУК-ТОРНАДО",
    "Creates a tornado": "Создаёт торнадо",
    "that moves nearby drops.": "двигает соседние капли",
    "Pulls matching drops": "Притягивает капли",
    "toward the pearl.": "того же цвета",
    "I'm a bug": "я баг",
    "BLACK DROP": "ЧЁРНАЯ КАПЛЯ",
    "DRAG IT INTO THE MATCHING COLOR": "ПЕРЕТАЩИ ЕЁ К ПОДХОДЯЩЕМУ ЦВЕТУ",
    "RIGHT COLOR!": "ЦВЕТ УГАДАН!",
    "LEVEL STARTS NOW": "УРОВЕНЬ НАЧИНАЕТСЯ",
    "BEST": "РЕКОРД",
  };
  const kkText = {
    "CONTINUE": "ЖАЛҒАСТЫРУ",
    "START LEVEL": "ДЕҢГЕЙ ТАҢДАУ",
    "INFINITY MODE": "ШЕКСІЗ РЕЖИМ",
    "SCORE ATTACK": "ҰПАЙ ЖАРЫСЫ",
    "MAIN GAME": "НЕГІЗГІ ОЙЫН",
    "GAME TYPES": "ОЙЫН РЕЖИМДЕРІ",
    "EDUCATION MODE": "ОҚУ РЕЖИМІ",
    "BACK": "АРТҚА",
    "ENDLESS": "ШЕКСІЗ",
    "TIME RUSH": "УАҚЫТ ЖАРЫСЫ",
    "KEEP-UP": "ҚАРҚЫНДЫ ҰСТА",
    "SURVIVAL": "ТІРІ ҚАЛУ",
    "ZEN": "ДЗЕН",
    "MERGE TEST": "БІРІГУ ТЕСТІ",
    "15 SAME COLOR + BONUS BUG": "15 БІР ТҮС + БОНУС ҚОҢЫЗ",
    "15 SAME COLOR + BOMB BUG": "15 БІР ТҮС + БОМБА ҚОҢЫЗ",
    "SPAWN": "ШЫҒАРУ",
    "TOADIE RUN": "TOADIE ЖҮГІРІСІ",
    "TUTORIAL": "ОҚЫТУ",
    "TIMER RESET": "ТАЙМЕР ҚАЙТА ҚОСЫЛДЫ",
    "TOADIE LOST": "TOADIE ЖОҒАЛДЫ",
    "SNAIL LOST": "ҰЛУ ЖОҒАЛДЫ",
    "SELECT LEVEL": "ДЕҢГЕЙ ТАҢДА",
    "SELECT STAGE": "КЕЗЕҢ ТАҢДА",
    "LOCKED": "ЖАБЫҚ",
    "PAUSED": "ҮЗІЛІС",
    "RESUME": "ЖАЛҒАСТЫРУ",
    "MUSIC ON": "МУЗЫКА ҚОСУЛЫ",
    "MUSIC OFF": "МУЗЫКА ӨШІРУЛІ",
    "SETTINGS": "БАПТАУЛАР",
    "LANGUAGE": "ТІЛ",
    "VIBRATION ON": "ДІРІЛ ҚОСУЛЫ",
    "VIBRATION OFF": "ДІРІЛ ӨШІРУЛІ",
    "COMBO": "КОМБО",
    "SOUNDS": "ДЫБЫСТАР",
    "DAILY CHALLENGE": "КҮН ТАПСЫРМАСЫ",
    "TODAY BEST": "КҮН РЕКОРДЫ",
    "LEVEL GOAL": "ДЕҢГЕЙ МАҚСАТЫ",
    "NO ALARM": "ДАБЫЛСЫЗ",
    "COMBO x3": "КОМБО x3",
    "ENGLISH": "АҒЫЛШЫН",
    "CHINESE": "ҚЫТАЙ",
    "KAZAKH": "ҚАЗАҚ",
    "MUSIC": "МУЗЫКА",
    "ON": "ҚОСУ",
    "OFF": "ӨШІРУ",
    "MENU": "МӘЗІР",
    "TARGET": "МАҚСАТ",
    "TORNADO TEST": "ТОРНАДО ТЕСТІ",
    "3 COLORS - TORNADO + PEARL": "3 ТҮС - ТОРНАДО + МАРЖАН",
    "34 ORIGINAL PRESETS": "34 ТҮПНҰСҚА ПРЕСЕТ",
    "90 Seconds to score": "90 секундта ұпай жина",
    "Keep Toadie on the screen": "Toadie экранда қалсын",
    "Speed increases over time": "ЖЫЛДАМДЫҚ АРТАДЫ",
    "Just pop bubbles, no pressure": "Көпіршіктерді жай жар",
    "VERSION LOGS": "НҰСҚАЛАР ТАРИХЫ",
    "VERSION 0.0": "НҰСҚА 0.0",
    "Web test build": "Веб тест жинағы",
    "Mobile layout fixes": "Мобильді көрініс түзетілді",
    "Bug sprites replace old icons": "Ескі белгішелерді қоңыздар ауыстырды",
    "DRAG THE DROP": "ТАМШЫНЫ СҮЙРЕ",
    "MATCH SAME COLORS": "БІРДЕЙ ТҮСТЕРДІ ҚОС",
    "NICE! SAME COLORS MERGE": "ЖАҚСЫ! БІРДЕЙ ТҮСТЕР ҚОСЫЛАДЫ",
    "REACH 250 POINTS": "250 ҰПАЙ ЖИНА",
    "MAKE SPACE BY MERGING": "БІРІКТІРІП ОРЫН АШ",
    "MERGE TO SCORE": "ҰПАЙ ҮШІН БІРІКТІР",
    "KEEP THE BOARD CLEAR": "АЛАҢДЫ БОС ҰСТА",
    "HALFWAY THERE": "ЖАРТЫ ЖОЛ",
    "SECRET DROPS AHEAD": "ҚҰПИЯ ТАМШЫЛАР АЛДА",
    "BLACK DROP HIDES A COLOR": "ҚАРА ТАМШЫ ТҮСТІ ЖАСЫРАДЫ",
    "KEEP MERGING": "БІРІКТІРЕ БЕР",
    "MAKE SPACE FAST": "ТЕЗ ОРЫН АШ",
    "USE WAVE OR MERGE FAST": "ТОЛҚЫНДЫ ҚОЛДАН НЕМЕСЕ ТЕЗ БІРІКТІР",
    "SECRET BONUS +25": "ҚҰПИЯ БОНУС +25",
    "BOARD SLOWED": "АЛАҢ БАЯУЛАДЫ",
    "WAVE": "ТОЛҚЫН",
    "MAKE SPACE": "ОРЫН АШ",
    "DANGER": "ҚАУІП",
    "LEVEL COMPLETE": "ДЕҢГЕЙ ӨТТІ",
    "LEVEL START": "ДЕҢГЕЙ БАСТАЛДЫ",
    "MAX MERGE": "МАКСИМУМ",
    "YOU LEARNED MERGING!": "БІРІКТІРУДІ ҮЙРЕНДІҢ!",
    "tap to continue": "жалғастыру үшін бас",
    "CAMPAIGN COMPLETE": "КАМПАНИЯ АЯҚТАЛДЫ",
    "INFINITY MODE UNLOCKED": "ШЕКСІЗ РЕЖИМ АШЫЛДЫ",
    "GOAL": "МАҚСАТ",
    "tap for menu": "мәзір үшін бас",
    "LOSE": "ЖЕҢІЛІС",
    "NO SPACE": "ОРЫН ЖОҚ",
    "TIME": "УАҚЫТ БІТТІ",
    "YOUR SCORE:": "СЕНІҢ ҰПАЙЫҢ:",
    "RECORDS": "РЕКОРДТАР",
    "RESTART": "ҚАЙТА",
    "DOUBLE TAP BIG DROPS": "ҮЛКЕН ТАМШЫНЫ ЕКІ РЕТ БАС",
    "MERGE MORE": "ТАҒЫ БІРІКТІР",
    "DRAG": "СҮЙРЕ",
    "MAKE 4": "4 ЖИНА",
    "GESTURE TIP": "ҚИМЫЛДАР",
    "DOUBLE TAP POPS READY DROPS": "ЕКІ РЕТ БАСУ ДАЙЫН ТАМШЫНЫ ЖАРАДЫ",
    "TRIPLE TAP RESETS TIMER": "ҮШ РЕТ БАСУ ТАЙМЕРДІ ҚАЙТАРАДЫ",
    "DOUBLE TAP": "ЕКІ РЕТ БАС",
    "Double tap to pop the ready drop": "Дайын тамшыны жару үшін екі рет бас",
    "TRIPLE TAP": "ҮШ РЕТ БАС",
    "Triple tap to reset the timer": "Таймерді қайтару үшін үш рет бас",
    "Great. Now pop it": "Жақсы. Енді жарып жібер",
    "TUTORIAL TARGET": "МАҚСАТ",
    "Collect points": "Ұпай жина",
    "BASICS": "НЕГІЗДЕР",
    "TIMER RING": "ТАЙМЕР ШЕҢБЕРІ",
    "WAIT": "КҮТ",
    "Let the ring finish": "ШЕҢБЕРДІҢ АЯҚТАЛУЫН КҮТ",
    "WAIT FOR TIMER": "ТАЙМЕРДІ КҮТ",
    "POP": "ЖАР",
    "Drag 4 or more drops of the same color together": "Бір түсті 4 немесе одан көп тамшыны біріктір",
    "BONUS BUG": "БОНУС ҚОҢЫЗ",
    "Pop a drop with this bug to get extra score. Bigger groups give a bigger bonus.": "Осы қоңызы бар тамшыны жарсаң, қосымша ұпай аласың. Топ үлкен болса, бонус та үлкен.",
    "PAINTER BUG": "БОЯУШЫ ҚОҢЫЗ",
    "Pop a drop with this bug to paint nearby drops the same color.": "Осы қоңызы бар тамшы жарылса, жақын тамшыларды сол түске бояйды.",
    "BOMB BUG": "БОМБА ҚОҢЫЗ",
    "Pop a drop with this bug to blast nearby drops.": "Осы қоңызы бар тамшы жарылса, жақын тамшыларды жарып жібереді.",
    "VOID BUG": "БОС ҚОҢЫЗ",
    "Pop a drop with this bug to create frozen void drops. Use bombs to clear them.": "Осы қоңызы бар тамшы мұзды бос тамшылар жасайды. Оларды бомбамен тазала.",
    "MONO BUG": "МОНО ҚОҢЫЗ",
    "Pop a drop with this bug to hide drop colors for a short time. Remember where the colors were.": "Осы қоңызы бар тамшы түстерді аз уақытқа жасырады. Орындарын есте сақта.",
    "TORNADO BUG": "ТОРНАДО ҚОҢЫЗ",
    "PEARL BUG": "МАРЖАН ҚОҢЫЗ",
    "UNKNOWN BUG": "КЕЗДЕЙСОҚ ҚОҢЫЗ",
    "Pop a drop with this bug to reveal and activate a random bonus bug.": "Осы қоңызы бар тамшы жарылғанда, кездейсоқ бонус қоңызы ашылып, әсері іске қосылады.",
    "Pop a drop with this bug to pull matching drops together.": "Осы қоңызы бар тамшы бір түсті тамшыларды өзіне тартады.",
    "BONUS GUIDE": "БОНУСТАР",
    "Adds bonus score when": "Тамшысы жарылғанда",
    "its drop pops.": "қосымша ұпай береді",
    "Paints nearby drops": "Жақын тамшыларды",
    "the same color.": "бір түске бояйды",
    "Blasts nearby drops": "Жарылғанда жақын",
    "when its drop pops.": "тамшыларды итереді",
    "Creates frozen void drops.": "Мұзды бос тамшылар жасайды",
    "Bombs clear them.": "Бомбалар оларды тазалайды",
    "Temporarily hides colors.": "Түстерді уақытша жасырады",
    "Remember their positions.": "Орындарын есте сақта",
    "Creates a tornado": "Торнадо жасайды",
    "that moves nearby drops.": "жақын тамшыларды қозғайды",
    "Pulls matching drops": "Бір түсті тамшыларды",
    "toward the pearl.": "маржанға тартады",
    "I'm a bug": "Мен қоңызбын",
    "BLACK DROP": "ҚАРА ТАМШЫ",
    "DRAG IT INTO THE MATCHING COLOR": "ОНЫ СӘЙКЕС ТҮСКЕ СҮЙРЕ",
    "RIGHT COLOR!": "ТҮС ДҰРЫС!",
    "LEVEL STARTS NOW": "ДЕҢГЕЙ БАСТАЛАДЫ",
    "BEST": "РЕКОРД",
  };
  const beText = {
    ...ruText,
    "CONTINUE": "ПРАЦЯГНУЦЬ",
    "START LEVEL": "ВЫБРАЦЬ УЗРОВЕНЬ",
    "INFINITY MODE": "БЯСКОНЦЫ РЭЖЫМ",
    "SCORE ATTACK": "ГУЛЬНЯ НА АЧКІ",
    "MAIN GAME": "АСНОЎНАЯ ГУЛЬНЯ",
    "GAME TYPES": "РЭЖЫМЫ ГУЛЬНІ",
    "EDUCATION MODE": "НАВУЧАННЕ",
    "BACK": "НАЗАД",
    "ENDLESS": "БЯСКОНЦЫ",
    "TIME RUSH": "ГОНКА НА ЧАС",
    "KEEP-UP": "ТРЫМАЙ ТЭМП",
    "SURVIVAL": "ВЫЖЫВАННЕ",
    "ZEN": "ДЗЭН",
    "MERGE TEST": "ТЭСТ ЗЛІЦЦЯ",
    "SPAWN": "СТВАРЫЦЬ",
    "TUTORIAL": "НАВУЧАННЕ",
    "TIMER RESET": "ТАЙМЕР СКІНУТЫ",
    "SNAIL LOST": "СЛІМАК СТРАЧАНЫ",
    "SELECT LEVEL": "ВЫБЕРЫ ЎЗРОВЕНЬ",
    "SELECT STAGE": "ВЫБЕРЫ ЭТАП",
    "LOCKED": "ЗАБЛАКАВАНА",
    "PAUSED": "ПАЎЗА",
    "RESUME": "ПРАЦЯГНУЦЬ",
    "SETTINGS": "НАЛАДЫ",
    "LANGUAGE": "МОВА",
    "VIBRATION ON": "ВІБРАЦЫЯ ЎКЛ",
    "VIBRATION OFF": "ВІБРАЦЫЯ ВЫКЛ",
    "COMBO": "КОМБА",
    "SOUNDS": "ГУКІ",
    "DAILY CHALLENGE": "ЗАДАННЕ ДНЯ",
    "TODAY BEST": "РЭКОРД ДНЯ",
    "LEVEL GOAL": "МЭТА ЎЗРОЎНЮ",
    "NO ALARM": "БЕЗ ТРЫВОГІ",
    "COMBO x3": "КОМБА x3",
    "ENGLISH": "АНГЛІЙСКАЯ",
    "CHINESE": "КІТАЙСКАЯ",
    "KAZAKH": "КАЗАХСКАЯ",
    "BELARUSIAN": "БЕЛАРУСКАЯ",
    "TATAR": "ТАТАРСКАЯ",
    "MUSIC": "МУЗЫКА",
    "ON": "УКЛ",
    "OFF": "ВЫКЛ",
    "MENU": "МЕНЮ",
    "TARGET": "МЭТА",
    "DANGER": "НЕБЯСПЕКА",
    "NO SPACE": "НЯМА МЕСЦА",
    "TIME": "ЧАС",
    "YOUR SCORE:": "ТВОЙ ЛІК:",
    "LEVEL COMPLETE": "УЗРОВЕНЬ ПРОЙДЗЕНЫ",
    "CAMPAIGN COMPLETE": "КАМПАНІЯ ЗАВЕРШАНА",
    "INFINITY MODE UNLOCKED": "БЯСКОНЦЫ РЭЖЫМ АДКРЫТЫ",
    "LEVEL START": "ПАЧАТАК УЗРОЎНЮ",
    "MAX MERGE": "МАКСІМУМ",
    "MAKE 4": "ЗБЯРЫ 4",
    "DRAG": "ЦЯГНІ",
    "BONUS BUG": "БОНУСНЫ ЖУК",
    "PAINTER BUG": "ЖУК-МАЛЯР",
    "BOMB BUG": "ЖУК-БОМБА",
    "VOID BUG": "ЖУК ПУСТЭЧЫ",
    "MONO BUG": "МОНА-ЖУК",
    "TORNADO BUG": "ЖУК-ТАРНАДА",
    "PEARL BUG": "ЖУК-ЖАМЧУЖЫНА",
    "BONUS GUIDE": "БОНУСЫ",
    "Speed increases over time": "ХУТКАСЦЬ ПАВЯЛІЧВАЕЦЦА",
    "Just pop bubbles, no pressure": "ЛОПАЙ БУРБАЛКІ БЕЗ ЦІСКУ",
    "I'm a bug": "Я БАГ",
    "3 colors - 250 pts - 60 sec": "3 КОЛЕРЫ - 250 АЧКОЎ - 60 СЕК",
    "4 colors - 600 pts - 60 sec": "4 КОЛЕРЫ - 600 АЧКОЎ - 60 СЕК",
    "5 colors + secret - 850 pts - 75 sec": "5 КОЛЕРАЎ + САКРЭТ - 850 АЧКОЎ - 75 СЕК",
    "6 colors + wave - 1300 pts - 90 sec": "6 КОЛЕРАЎ + ХВАЛЯ - 1300 АЧКОЎ - 90 СЕК",
    "7 colors + secret + wave - 2400 pts - 150 sec": "7 КОЛЕРАЎ + САКРЭТ + ХВАЛЯ - 2400 АЧКОЎ - 150 СЕК",
    "freeze drop - 3100 pts - 180 sec": "ЗАМАРОЗКА - 3100 АЧКОЎ - 180 СЕК",
    "clean drop - 4100 pts - 210 sec": "АЧЫШЧАЛЬНАЯ КРОПЛЯ - 4100 АЧКОЎ - 210 СЕК",
    "double tap + bombs - 5000 pts - 210 sec": "ПАДВОЙНЫ ДОТЫК + БОМБЫ - 5000 АЧКОЎ - 210 СЕК",
    "all mechanics - 6500 pts - 240 sec": "УСЕ МЕХАНІКІ - 6500 АЧКОЎ - 240 СЕК",
    "15 SAME COLOR + BONUS BUG": "15 АДНАГО КОЛЕРУ + БОНУСНЫ ЖУК",
    "15 SAME COLOR + BOMB BUG": "15 АДНАГО КОЛЕРУ + ЖУК-БОМБА",
    "TOADIE RUN": "ЗАБЕГ СЛІМАКА",
    "TOADIE LOST": "СЛІМАК СТРАЧАНЫ",
    "MUSIC ON": "МУЗЫКА ЎКЛ",
    "MUSIC OFF": "МУЗЫКА ВЫКЛ",
    "TORNADO TEST": "ТЭСТ ТАРНАДА",
    "3 COLORS - TORNADO + PEARL": "3 КОЛЕРЫ - ТАРНАДА + ЖАМЧУЖЫНА",
    "34 ORIGINAL PRESETS": "34 АРЫГІНАЛЬНЫЯ ПРЭСЭТЫ",
    "90 Seconds to score": "90 СЕКУНД НА АЧКІ",
    "Keep Toadie on the screen": "ТРЫМАЙ СЛІМАКА НА ЭКРАНЕ",
    "VERSION LOGS": "ГІСТОРЫЯ ВЕРСІЙ",
    "VERSION 0.0": "ВЕРСІЯ 0.0",
    "Web test build": "ВЭБ-ЗБОРКА ДЛЯ ТЭСТАЎ",
    "Mobile layout fixes": "ВЫПРАЎЛЕННІ МАБІЛЬНАГА ВЫГЛЯДУ",
    "Bug sprites replace old icons": "СПРАЙТЫ ЖУКОЎ ЗАМЯНІЛІ СТАРЫЯ ЗНАЧКІ",
    "DRAG THE DROP": "ЦЯГНІ КРОПЛЮ",
    "MATCH SAME COLORS": "ЗЛУЧАЙ АДНОЛЬКАВЫЯ КОЛЕРЫ",
    "NICE! SAME COLORS MERGE": "ВЫДАТНА! АДНОЛЬКАВЫЯ КОЛЕРЫ ЗЛІВАЮЦЦА",
    "REACH 250 POINTS": "НАБЯРЫ 250 АЧКОЎ",
    "MAKE SPACE BY MERGING": "ВЫЗВАЛЯЙ МЕСЦА ЗЛІЦЦЁМ",
    "MERGE TO SCORE": "ЗЛІВАЙ ДЛЯ АЧКОЎ",
    "KEEP THE BOARD CLEAR": "ТРОМАЙ ПОЛЕ ВОЛЬНЫМ",
    "HALFWAY THERE": "ПАЛОВА ШЛЯХУ",
    "SECRET DROPS AHEAD": "НАПЕРАДЗЕ САКРЭТНЫЯ КРОПЛІ",
    "BLACK DROP HIDES A COLOR": "ЧОРНАЯ КРОПЛЯ ХАВАЕ КОЛЕР",
    "KEEP MERGING": "ПРАЦЯГВАЙ ЗЛІВАЦЬ",
    "WAVE UNLOCKED": "ХВАЛЯ АДКРЫТА",
    "TAP WAVE TO CLEAR SPACE": "НАЦІСНІ ХВАЛЮ, КАБ ВЫЗВАЛІЦЬ МЕСЦА",
    "WAVE MERGES MATCHES": "ХВАЛЯ ЗЛІВАЕ СУПАДЗЕННІ",
    "NICE WAVE CHAIN": "ВЫДАТНЫ ЛАНЦУГ ХВАЛІ",
    "FINAL CHALLENGE": "ФІНАЛЬНАЕ ВЫПРАБАВАННЕ",
    "USE EVERYTHING YOU LEARNED": "ВЫКАРЫСТАЙ УСЁ, ЧАМУ НАВУЧЫЎСЯ",
    "SECRET BONUS AVAILABLE": "САКРЭТНЫ БОНУС ДАСТУПНЫ",
    "HALFWAY - WAVE CHARGE +1": "ПАЛОВА - ЗАРАД ХВАЛІ +1",
    "FINAL PUSH - WAVE CHARGE +1": "ФІНАЛЬНЫ РЫВОК - ХВАЛЯ +1",
    "CRITICAL SPACE": "МЕСЦА АМАЛЬ НЯМА",
    "FREEZE DROP UNLOCKED": "ЗАМАРОЗКА АДКРЫТА",
    "MERGE BLUE DROP TO FREEZE": "ЗЛІ СІНЮЮ КРОПЛЮ ДЛЯ ЗАМАРОЗКІ",
    "FREEZE ENDED": "ЗАМАРОЗКА СКОНЧЫЛАСЯ",
    "FREEZE!": "ЗАМАРОЗКА!",
    "FREEZE SLOWS THE BOARD": "ЗАМАРОЗКА ЗАПАВОЛЬВАЕ ПОЛЕ",
    "FREEZE OR WAVE TO SURVIVE": "ЗАМАРОЗЬ АБО ЎЖЫЙ ХВАЛЮ",
    "CLEAN DROP UNLOCKED": "АЧЫШЧАЛЬНАЯ КРОПЛЯ АДКРЫТА",
    "MERGE MINT DROP TO CLEAN": "ЗЛІ МЯТНУЮ КРОПЛЮ ДЛЯ АЧЫСТКІ",
    "CLEAN!": "АЧЫСТКА!",
    "CLEAN REMOVES SMALL DROPS": "АЧЫСТКА ПРЫБІРАЕ МАЛЫЯ КРОПЛІ",
    "CLEAN OR WAVE TO SURVIVE": "АЧЫСЦІ АБО ЎЖЫЙ ХВАЛЮ",
    "MAKE SPACE FAST": "ХУТКА ВЫЗВАЛІ МЕСЦА",
    "USE WAVE OR MERGE FAST": "ХВАЛЯ АБО ХУТКАЕ ЗЛІЦЦЁ",
    "SECRET BONUS +25": "САКРЭТНЫ БОНУС +25",
    "BOARD SLOWED": "ПОЛЕ ЗАПАВОЛЕНА",
    "WAVE": "ХВАЛЯ",
    "MAKE SPACE": "ВЫЗВАЛІ МЕСЦА",
    "YOU LEARNED MERGING!": "ТЫ НАВУЧЫЎСЯ ЗЛІЦЦЮ!",
    "tap to continue": "націсні, каб працягнуць",
    "GOAL": "МЭТА",
    "tap for menu": "націсні для меню",
    "LOSE": "ПАРАЖЭННЕ",
    "RECORDS": "РЭКОРДЫ",
    "RESTART": "ЗАНОВА",
    "DOUBLE TAP BIG DROPS": "ПАДВОЙНЫ ДОТЫК ПА ВЯЛІКІХ КРОПЛЯХ",
    "MERGE MORE": "ЗЛІВАЙ ЯШЧЭ",
    "GESTURE TIP": "ЖЭСТЫ",
    "DOUBLE TAP POPS READY DROPS": "ПАДВОЙНЫ ДОТЫК ЛОПАЕ ГАТОВУЮ КРОПЛЮ",
    "TRIPLE TAP RESETS TIMER": "ТРОЙНЫ ДОТЫК СКІДАЕ ТАЙМЕР",
    "DOUBLE TAP": "ПАДВОЙНЫ ДОТЫК",
    "Double tap to pop the ready drop": "ДВА РАЗЫ НАЦІСНІ, КАБ ЛОПНУЦЬ ГАТОВУЮ КРОПЛЮ",
    "TRIPLE TAP": "ТРОЙНЫ ДОТЫК",
    "Triple tap to reset the timer": "ТРЫ РАЗЫ НАЦІСНІ, КАБ СКІНУЦЬ ТАЙМЕР",
    "Great. Now pop it": "ВЫДАТНА. ЦЯПЕР ЛОПНІ КРОПЛЮ",
    "TUTORIAL TARGET": "МЭТА",
    "Collect points": "ЗБЯРЫ АЧКІ",
    "BASICS": "АСНОВЫ",
    "Drag 4 or more drops of the same color together": "ЗЛУЧЫ 4 АБО БОЛЬШ КРОПЕЛЬ АДНАГО КОЛЕРУ",
    "TIMER RING": "КОЛЬЦА ТАЙМЕРА",
    "WAIT": "ЧАКАЙ",
    "Let the ring finish": "ДАЧАКАЙСЯ КАНЦА КОЛЬЦА",
    "WAIT FOR TIMER": "ДАЧАКАЙСЯ ТАЙМЕРА",
    "POP": "ЛОПНІ",
    "Pop a drop with this bug to get extra score. Bigger groups give a bigger bonus.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ АТРЫМАЦЬ ДАДАТКОВЫЯ АЧКІ. БОЛЬШАЯ ГРУПА ДАЕ БОЛЬШЫ БОНУС.",
    "Pop a drop with this bug to paint nearby drops the same color.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ АФАРБАВАЦЬ СУСЕДНІЯ КРОПЛІ Ў АДЗІН КОЛЕР.",
    "Pop a drop with this bug to blast nearby drops.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ АДКІНУЦЬ СУСЕДНІЯ КРОПЛІ.",
    "Pop a drop with this bug to create frozen void drops. Use bombs to clear them.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ СТВАРЫЦЬ ЗАМАРОЖАНЫЯ КРОПЛІ ПУСТЭЧЫ. ПРЫБІРАЙ ІХ БОМБАМІ.",
    "Pop a drop with this bug to hide drop colors for a short time. Remember where the colors were.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ НЕНАДОЎГА СХАВАЦЬ КОЛЕРЫ. ЗАПОМНІ ІХ МЕСЦЫ.",
    "Pop a drop with this bug to pull matching drops together.": "ЛОПНІ КРОПЛЮ З ГЭТЫМ ЖУКОМ, КАБ ПРЫЦЯГНУЦЬ КРОПЛІ ТАГО Ж КОЛЕРУ.",
    "Adds bonus score when": "ДАЕ БОНУСНЫЯ АЧКІ",
    "its drop pops.": "КАЛІ КРОПЛЯ ЛОПАЕЦЦА",
    "Paints nearby drops": "АФАРБОЎВАЕ СУСЕДНІЯ КРОПЛІ",
    "the same color.": "У АДЗІН КОЛЕР",
    "Blasts nearby drops": "АДКІДАЕ СУСЕДНІЯ КРОПЛІ",
    "when its drop pops.": "КАЛІ ЯГО КРОПЛЯ ЛОПАЕЦЦА",
    "Creates frozen void drops.": "СТВАРАЕ ЗАМАРОЖАНЫЯ КРОПЛІ ПУСТЭЧЫ",
    "Bombs clear them.": "БОМБЫ ПРЫБІРАЮЦЬ ІХ",
    "Temporarily hides colors.": "ЧАСОВА ХАВАЕ КОЛЕРЫ",
    "Remember their positions.": "ЗАПОМНІ ІХ МЕСЦЫ",
    "Creates a tornado": "СТВАРАЕ ТАРНАДА",
    "that moves nearby drops.": "ЯКОЕ РУХАЕ СУСЕДНІЯ КРОПЛІ",
    "Pulls matching drops": "ПРЫЦЯГВАЕ КРОПЛІ",
    "toward the pearl.": "ТАГО Ж КОЛЕРУ ДА ЖАМЧУЖЫНЫ",
    "BLACK DROP": "ЧОРНАЯ КРОПЛЯ",
    "DRAG IT INTO THE MATCHING COLOR": "ПЕРАЦЯГНІ ЯЕ ДА АДПАВЕДНАГА КОЛЕРУ",
    "RIGHT COLOR!": "КОЛЕР УГАДАНЫ!",
    "LEVEL STARTS NOW": "УЗРОВЕНЬ ПАЧЫНАЕЦЦА",
    "BEST": "РЭКОРД",
  };
  const ttText = {
    ...ruText,
    "CONTINUE": "ДӘВАМ ИТҮ",
    "START LEVEL": "ДӘРӘҖӘ САЙЛАУ",
    "INFINITY MODE": "ЧИКСЕЗ РЕЖИМ",
    "SCORE ATTACK": "ИСӘП ЯРЫШЫ",
    "MAIN GAME": "ТӨП УЕН",
    "GAME TYPES": "УЕН РЕЖИМНАРЫ",
    "EDUCATION MODE": "ӨЙРӘНҮ",
    "BACK": "АРТКА",
    "ENDLESS": "ЧИКСЕЗ",
    "TIME RUSH": "ВАКЫТ ЯРЫШЫ",
    "KEEP-UP": "ТЕМПНЫ САКЛА",
    "SURVIVAL": "ИСӘН КАЛУ",
    "MERGE TEST": "КУШЫЛУ ТЕСТЫ",
    "SPAWN": "ЧЫГАРУ",
    "TUTORIAL": "ӨЙРӘТҮ",
    "TIMER RESET": "ТАЙМЕР ЯҢАРТЫЛДЫ",
    "SNAIL LOST": "ӘКӘМ-ТӨКӘМ ЮГАЛДЫ",
    "SELECT LEVEL": "ДӘРӘҖӘ САЙЛА",
    "SELECT STAGE": "ЭТАП САЙЛА",
    "LOCKED": "ЯБЫК",
    "PAUSED": "ПАУЗА",
    "RESUME": "ДӘВАМ ИТҮ",
    "SETTINGS": "КӨЙЛӘҮЛӘР",
    "LANGUAGE": "ТЕЛ",
    "VIBRATION ON": "ВИБРАЦИЯ КАБЫЗЫЛГАН",
    "VIBRATION OFF": "ВИБРАЦИЯ СҮНДЕРЕЛГӘН",
    "COMBO": "КОМБО",
    "SOUNDS": "ТАВЫШЛАР",
    "DAILY CHALLENGE": "КӨН БИРЕМӘСЕ",
    "TODAY BEST": "КӨН РЕКОРДЫ",
    "LEVEL GOAL": "ДӘРӘҖӘ МАКСАТЫ",
    "NO ALARM": "КУРКЫНЫЧСЫЗ",
    "COMBO x3": "КОМБО x3",
    "ENGLISH": "ИНГЛИЗ",
    "CHINESE": "КЫТАЙ",
    "KAZAKH": "КАЗАКЪ",
    "BELARUSIAN": "БЕЛАРУС",
    "TATAR": "ТАТАР",
    "MUSIC": "МУЗЫКА",
    "ON": "КАБЫЗУ",
    "OFF": "СҮНДЕРҮ",
    "MENU": "МЕНЮ",
    "TARGET": "МАКСАТ",
    "DANGER": "КУРКЫНЫЧ",
    "NO SPACE": "УРЫН ЮК",
    "TIME": "ВАКЫТ",
    "YOUR SCORE:": "СИНЕҢ ИСӘБЕҢ:",
    "LEVEL COMPLETE": "ДӘРӘҖӘ ҮТЕЛДЕ",
    "CAMPAIGN COMPLETE": "КАМПАНИЯ ТӘМАМ",
    "INFINITY MODE UNLOCKED": "ЧИКСЕЗ РЕЖИМ АЧЫЛДЫ",
    "LEVEL START": "ДӘРӘҖӘ БАШЛАНА",
    "MAX MERGE": "МАКСИМУМ",
    "MAKE 4": "4НЕ ҖЫЙ",
    "DRAG": "ӨСТЕРӘ",
    "BONUS BUG": "БОНУС КОҢГЫЗЫ",
    "PAINTER BUG": "БУЯУЧЫ КОҢГЫЗ",
    "BOMB BUG": "БОМБА КОҢГЫЗЫ",
    "VOID BUG": "БУШЛЫК КОҢГЫЗЫ",
    "MONO BUG": "МОНО КОҢГЫЗ",
    "TORNADO BUG": "ТОРНАДО КОҢГЫЗЫ",
    "PEARL BUG": "ЭНҖЕ КОҢГЫЗЫ",
    "BONUS GUIDE": "БОНУСЛАР",
    "Speed increases over time": "ТИЗЛЕК АРТА",
    "Just pop bubbles, no pressure": "КУЫКЛАРНЫ ИРКЕН ШАРЛАТ",
    "I'm a bug": "МИН БАГ",
    "BLACK DROP HIDES A COLOR": "КАРА ТАМЧЫ ТӨСНЕ ЯШЕРӘ",
    "BLACK DROP": "КАРА ТАМЧЫ",
    "DRAG IT INTO THE MATCHING COLOR": "АНЫ ТИЕШЛЕ ТӨСКӘ ӨСТЕРӘ",
    "RIGHT COLOR!": "ТӨС ДӨРЕС!",
    "LEVEL STARTS NOW": "ДӘРӘҖӘ БАШЛАНА",
    "BEST": "РЕКОРД",
  };
  zhText["NEW RECORD!"] = "新纪录！";
  zhText["SHAKE TO SHUFFLE!"] = "摇一摇打乱水滴！";
  ruText["SHAKE TO SHUFFLE!"] = "ПОТРЯСИ, ЧТОБЫ ПЕРЕМЕШАТЬ!";
  kkText["SHAKE TO SHUFFLE!"] = "АРАЛАСТЫРУ ҮШІН СІЛКІ!";
  beText["SHAKE TO SHUFFLE!"] = "ПАТРАСІ, КАБ ПЕРАМЯШАЦЬ!";
  ttText["SHAKE TO SHUFFLE!"] = "БУТАР ӨЧЕН СЕЛКЕТ!";
  zhText["SHUFFLE!"] = "打乱！";
  ruText["SHUFFLE!"] = "ПЕРЕМЕШАНО!";
  kkText["SHUFFLE!"] = "АРАЛАСТЫ!";
  beText["SHUFFLE!"] = "ПЕРАМЯШАНА!";
  ttText["SHUFFLE!"] = "БУТАЛДЫ!";
  ruText["NEW RECORD!"] = "НОВЫЙ РЕКОРД!";
  kkText["NEW RECORD!"] = "ЖАҢА РЕКОРД!";
  beText["NEW RECORD!"] = "НОВЫ РЭКОРД!";
  ttText["NEW RECORD!"] = "ЯҢА РЕКОРД!";
  [
    // key, zh, ru, kk, be, tt
    ["DAILY REWARD", "每日奖励", "НАГРАДА ДНЯ", "КҮНДЕЛІКТІ СЫЙЛЫҚ", "УЗНАГАРОДА ДНЯ", "КӨН БҮЛӘГЕ"],
    ["DAY", "第", "ДЕНЬ", "КҮН", "ДЗЕНЬ", "КӨН"],
    ["CLAIM", "领取", "ЗАБРАТЬ", "АЛУ", "ЗАБРАЦЬ", "АЛУ"],
    ["HEAD START IN YOUR FIRST GAME", "今天第一局获得领先优势", "ФОРА В ПЕРВОЙ ИГРЕ", "АЛҒАШҚЫ ОЙЫНДА БАСЫМДЫҚ", "ФОРА Ў ПЕРШАЙ ГУЛЬНІ", "БЕРЕНЧЕ УЕНДА ӨСТЕНЛЕК"],
    ["COME BACK TOMORROW FOR MORE", "明天再来领取更多", "ЗАВТРА НАГРАДА БОЛЬШЕ", "ЕРТЕҢ СЫЙЛЫҚ КӨБІРЕК", "ЗАЎТРА ЎЗНАГАРОДА БОЛЬШАЯ", "ИРТӘГӘ БҮЛӘК ЗУРРАК"],
    ["DAILY BONUS", "每日奖励", "БОНУС ДНЯ", "КҮН БОНУСЫ", "БОНУС ДНЯ", "КӨН БОНУСЫ"],
    ["STATISTICS", "统计", "СТАТИСТИКА", "СТАТИСТИКА", "СТАТЫСТЫКА", "СТАТИСТИКА"],
    ["DROPS POPPED", "爆破水滴", "ЛОПНУТО КАПЕЛЬ", "ЖАРЫЛҒАН ТАМШЫ", "ЛОПНУТА КАПЕЛЬ", "ШАРТЛАГАН ТАМЧЫ"],
    ["MERGES", "合并次数", "СЛИЯНИЙ", "ҚОСЫЛУ", "ЗЛІЦЦЯЎ", "КУШЫЛУ"],
    ["BEST COMBO", "最佳连击", "ЛУЧШЕЕ КОМБО", "ҮЗДІК КОМБО", "ЛЕПШАЕ КОМБА", "ИҢ ЯХШЫ КОМБО"],
    ["PLAY TIME", "游戏时间", "ВРЕМЯ В ИГРЕ", "ОЙЫН УАҚЫТЫ", "ЧАС У ГУЛЬНІ", "УЕН ВАКЫТЫ"],
    ["GAMES PLAYED", "游戏局数", "СЫГРАНО ИГР", "ОЙЫНДАР", "ГУЛЬНЯЎ", "УЕННАР"],
    ["LEVELS WON", "通关次数", "ПРОЙДЕНО УРОВНЕЙ", "ӨТКЕН ДЕҢГЕЙ", "ПРОЙДЗЕНА ЎЗРОЎНЯЎ", "ҮТЕЛГӘН ДӘРӘҖӘ"],
    ["WORD PAIRS", "单词配对", "ПАР СЛОВ", "СӨЗ ЖҰБЫ", "ПАР СЛОЎ", "СҮЗ ПАРЫ"],
    ["BEST STREAK", "最长连续天数", "ЛУЧШАЯ СЕРИЯ ДНЕЙ", "ҮЗДІК СЕРИЯ", "ЛЕПШАЯ СЕРЫЯ", "ИҢ ОЗЫН СЕРИЯ"],
    ["TAP TO GO BACK", "点击返回", "НАЖМИ, ЧТОБЫ ВЕРНУТЬСЯ", "ҚАЙТУ ҮШІН БАС", "НАЦІСНІ, КАБ ВЯРНУЦЦА", "КИРЕ КАЙТУ ӨЧЕН БАС"],
  ].forEach(([key, zh, ru, kk, be, tt]) => {
    zhText[key] = zh; ruText[key] = ru; kkText[key] = kk; beText[key] = be; ttText[key] = tt;
  });
  const t = (text) => {
    if (isChineseUi) {
      const levelMatch = /^LEVEL\s+(\d+)$/i.exec(text);
      if (levelMatch) return `第${levelMatch[1]}关`;
      return zhText[text] || text;
    }
    if (isRussianUi) {
      const levelMatch = /^LEVEL\s+(\d+)$/i.exec(text);
      if (levelMatch) return `УРОВЕНЬ ${levelMatch[1]}`;
      return ruText[text] || text;
    }
    if (isKazakhUi) {
      const levelMatch = /^LEVEL\s+(\d+)$/i.exec(text);
      if (levelMatch) return `ДЕҢГЕЙ ${levelMatch[1]}`;
      return kkText[text] || text;
    }
    if (isBelarusianUi) {
      const levelMatch = /^LEVEL\s+(\d+)$/i.exec(text);
      if (levelMatch) return `УЗРОВЕНЬ ${levelMatch[1]}`;
      return beText[text] || text;
    }
    if (isTatarUi) {
      const levelMatch = /^LEVEL\s+(\d+)$/i.exec(text);
      if (levelMatch) return `ДӘРӘҖӘ ${levelMatch[1]}`;
      return ttText[text] || text;
    }
    return text;
  };
  const bonusScoreText = (value) => isChineseUi ? `+${value} 奖励` : (isRussianUi || isBelarusianUi || isTatarUi ? `+${value} БОНУС` : (isKazakhUi ? `+${value} БОНУС` : `+${value} BONUS`));
  const paintScoreText = (value) => isChineseUi ? `染色 ${value}` : (isBelarusianUi ? `АФАРБОЎКА ${value}` : (isTatarUi ? `БУЯУ ${value}` : (isRussianUi ? `КРАСКА ${value}` : (isKazakhUi ? `БОЯУ ${value}` : `PAINT ${value}`))));
  const blastScoreText = (value) => isChineseUi ? `冲击 ${value}` : (isBelarusianUi ? `ВЫБУХ ${value}` : (isTatarUi ? `ШАРТЛАУ ${value}` : (isRussianUi ? `ВЗРЫВ ${value}` : (isKazakhUi ? `ЖАРЫЛЫС ${value}` : `BLAST ${value}`))));
  const dropCountText = (value) => isChineseUi ? `${value} 水滴` : (isBelarusianUi ? `${value} КРОПЕЛЬ` : (isTatarUi ? `${value} ТАМЧЫ` : (isRussianUi ? `${value} КАПЕЛЬ` : (isKazakhUi ? `${value} ТАМШЫ` : `${value} DROP`))));
  const colorCountText = (value) => isChineseUi ? `${value} 色` : (isBelarusianUi ? `${value} КОЛЕРАЎ` : (isTatarUi ? `${value} ТӨС` : (isRussianUi ? `${value} ЦВЕТОВ` : (isKazakhUi ? `${value} ТҮС` : `${value} COLORS`))));
  const voidScoreText = (value) => isChineseUi ? `虚空 ${value}` : (isBelarusianUi ? `ПУСТЭЧА ${value}` : (isTatarUi ? `БУШЛЫК ${value}` : (isRussianUi ? `ПУСТОТА ${value}` : (isKazakhUi ? `БОС ${value}` : `VOID ${value}`))));
  const monoScoreText = (value) => isChineseUi ? `单色 ${value}` : (isRussianUi || isKazakhUi || isBelarusianUi || isTatarUi ? `МОНО ${value}` : `MONO ${value}`);
  const tornadoText = () => isChineseUi ? "龙卷" : (isBelarusianUi ? "ТАРНАДА" : (isRussianUi || isKazakhUi || isTatarUi ? "ТОРНАДО" : "TORNADO"));
  const pearlText = (value = null) => {
    const label = isChineseUi ? "珍珠" : (isBelarusianUi ? "ЖАМЧУЖЫНА" : (isTatarUi ? "ЭНҖЕ" : (isRussianUi ? "ЖЕМЧУГ" : (isKazakhUi ? "МАРЖАН" : "PEARL"))));
    return value === null ? label : `${label} ${value}`;
  };
  const nextLevelText = (level) => isChineseUi ? `下一关：${level}` : (isBelarusianUi ? `Наступны ўзровень: ${level}` : (isTatarUi ? `Киләсе дәрәҗә: ${level}` : (isRussianUi ? `Следующий уровень: ${level}` : (isKazakhUi ? `Келесі деңгей: ${level}` : `Next Level: ${level}`))));
  const completedLevelText = () => {
    const config = levelConfig[state.level];
    const levelNumber = config?.ipaMode === "campaign"
      ? config.ipaPresetIndex + 1
      : (Number.isInteger(state.level) ? state.level : "");
    if (isChineseUi) return `第 ${levelNumber} 关完成`;
    if (isRussianUi) return `УРОВЕНЬ ${levelNumber} ПРОЙДЕН`;
    if (isKazakhUi) return `ДЕҢГЕЙ ${levelNumber} ӨТТІ`;
    if (isBelarusianUi) return `УЗРОВЕНЬ ${levelNumber} ПРОЙДЗЕНЫ`;
    if (isTatarUi) return `ДӘРӘҖӘ ${levelNumber} ҮТЕЛДЕ`;
    return `LEVEL ${levelNumber} COMPLETE`;
  };
  const BASE_W = 314;
  const REFERENCE_VIEWPORT = Object.freeze({ width: 1080, height: 2400 });
  const SUPPORTED_PORTRAIT_ASPECT = Object.freeze({ min: 16 / 9, max: 21 / 9 });
  const MIN_TOUCH_TARGET_CSS = 48;
  const MIN_EDGE_GUTTER_CSS = 12;
  let W = BASE_W;
  let H = 474;
  let app = { x: 0, y: 0, w: 314, h: 474 };
  let scale = 1;
  let safeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  let systemSafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  let viewportProfile = {
    cssWidth: 393,
    cssHeight: 852,
    aspect: 852 / 393,
    virtualWidth: BASE_W,
    virtualHeight: BASE_W * 852 / 393,
    referenceScale: 393 / REFERENCE_VIEWPORT.width,
    compact: false,
  };

  const IPA_MATERIAL_SAMPLE_OFFSETS = [0, 24 / 255, 64 / 255, 112 / 255, 160 / 255, 208 / 255, 1];
  const IPA_DROP_BODY_ALPHA = 0.88;

  // Brighter "jelly" look: light core, saturated middle, a coloured (not black)
  // edge. Built from each colour's glow/fill/dark, cached per colour.
  const juicyDropCache = new Map();
  function parseHexColor(hex) {
    const v = parseInt(String(hex).slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function mixRgb(a, b, t) {
    return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
  }
  const rgbCss = (c, a = 1) => (a === 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);
  function juicyDropColors(displayColor) {
    const key = displayColor.name || displayColor.fill;
    let entry = juicyDropCache.get(key);
    if (entry) return entry;
    const glow = parseHexColor(displayColor.glow || displayColor.fill);
    const fill = parseHexColor(displayColor.fill);
    const dark = parseHexColor(displayColor.dark || displayColor.fill);
    const white = [255, 255, 255];
    entry = {
      stops: [
        { offset: 0, color: rgbCss(mixRgb(glow, white, 0.5)) },
        { offset: 0.3, color: rgbCss(mixRgb(glow, white, 0.08)) },
        { offset: 0.62, color: rgbCss(mixRgb(glow, fill, 0.55)) },
        { offset: 0.86, color: rgbCss(fill) },
        { offset: 1, color: rgbCss(mixRgb(fill, dark, 0.45)) },
      ],
      caustic: rgbCss(mixRgb(glow, white, 0.35), 0.5),
      causticClear: rgbCss(mixRgb(glow, white, 0.35), 0),
      splash: rgbCss(mixRgb(glow, white, 0.12)),
      splashLight: rgbCss(mixRgb(glow, white, 0.7)),
      scoreText: rgbCss(mixRgb(glow, white, 0.55)),
    };
    juicyDropCache.set(key, entry);
    return entry;
  }
  const ipaMergeColors = [
    { name: "ipa-01", fill: "#c00800", dark: "#1b0000", glow: "#f70600", ipaMaterial: "c01.bmp", ipaMaterialStops: ["#f70600", "#dd0e00", "#c00800", "#9c0400", "#6f0100", "#3f0100", "#1b0000"] },
    { name: "ipa-02", fill: "#03ad00", dark: "#000c00", glow: "#09dd00", ipaMaterial: "c02.bmp", ipaMaterialStops: ["#09dd00", "#06d000", "#03ad00", "#017b00", "#014b00", "#012500", "#000c00"] },
    { name: "ipa-03", fill: "#0000aa", dark: "#000000", glow: "#002efd", ipaMaterial: "c03.bmp", ipaMaterialStops: ["#002efd", "#0006d2", "#0000aa", "#000076", "#000042", "#000019", "#000000"] },
    { name: "ipa-04", fill: "#ff8800", dark: "#100700", glow: "#ffbd00", ipaMaterial: "c04.bmp", ipaMaterialStops: ["#ffbd00", "#ffa100", "#ff8800", "#d96900", "#8b4200", "#411f00", "#100700"] },
    { name: "ipa-05", fill: "#00d8ff", dark: "#002935", glow: "#00ebff", ipaMaterial: "c05.bmp", ipaMaterialStops: ["#00ebff", "#00e0ff", "#00d8ff", "#00b9f0", "#0095c2", "#005f7c", "#002935"] },
    { name: "ipa-06", fill: "#c400f1", dark: "#160020", glow: "#ea00fe", ipaMaterial: "c06.bmp", ipaMaterialStops: ["#ea00fe", "#df00fd", "#c400f1", "#9b00cc", "#69008f", "#37004c", "#160020"] },
    { name: "ipa-07", fill: "#ddde00", dark: "#5c4800", glow: "#fefe00", ipaMaterial: "c07.bmp", ipaMaterialStops: ["#fefe00", "#fafb00", "#ddde00", "#ada800", "#8c8000", "#705e00", "#5c4800"] },
    { name: "ipa-08", fill: "#2a0071", dark: "#000001", glow: "#8a00f6", ipaMaterial: "c08.bmp", ipaMaterialStops: ["#8a00f6", "#5800ac", "#2a0071", "#0c004a", "#040032", "#010018", "#000001"] },
  ];
  const colors = [
    ...ipaMergeColors,
    { name: "ipa-09", fill: "#baff00", dark: "#5f8f00", glow: "#e5ff6b", ipaMaterial: "c09.bmp", ipaMaterialStops: ["#e5ff6b", "#d9f64f", "#baff00", "#92cc00", "#6b9900", "#456800", "#243900"] },
  ];
  const ipaMaterialPaletteCache = new Map();

  function getIpaMaterialStops(displayColor) {
    if (!displayColor?.ipaMaterial) return null;
    const cached = ipaMaterialPaletteCache.get(displayColor.ipaMaterial);
    if (cached) return cached;
    const fallback = IPA_MATERIAL_SAMPLE_OFFSETS.map((offset, index) => ({
      offset,
      color: displayColor.ipaMaterialStops[index],
    }));
    const image = originalImages[displayColor.ipaMaterial];
    if (!image?.complete || !image.naturalWidth || typeof document.createElement !== "function") return fallback;
    try {
      const sampler = document.createElement("canvas");
      sampler.width = image.naturalWidth;
      sampler.height = image.naturalHeight;
      const samplerCtx = sampler.getContext("2d", { willReadFrequently: true });
      if (!samplerCtx) return fallback;
      samplerCtx.drawImage(image, 0, 0);
      const pixels = samplerCtx.getImageData(0, 0, sampler.width, sampler.height).data;
      const y = Math.floor(sampler.height / 2);
      const stops = IPA_MATERIAL_SAMPLE_OFFSETS.map((offset) => {
        const x = Math.round(offset * (sampler.width - 1));
        const pixel = (y * sampler.width + x) * 4;
        return { offset, color: `rgb(${pixels[pixel]},${pixels[pixel + 1]},${pixels[pixel + 2]})` };
      });
      ipaMaterialPaletteCache.set(displayColor.ipaMaterial, stops);
      return stops;
    } catch {
      return fallback;
    }
  }
  const blackSecretColor = { name: "secret", fill: "#161616", dark: "#020202", glow: "#555555" };
  const bombColor = { name: "bomb", fill: "#333333", dark: "#050505", glow: "#ff6655" };
  const bonusColor = { name: "bonus", fill: "#fff45c", dark: "#d97706", glow: "#fff7b0" };
  const BASE_BLOB_RADIUS = 42;
  const NEW_DROP_PHYSICS = {
    softPoints: 28,
    spacing: 1,
    softness: 0.7,
    elasticity: 0.15,
    push: 0.3,
    slide: 2,
    squeeze: 1.8,
    speedWarp: 0.35,
    spokeWarp: 0.45,
    spokeBend: 1.75,
    spokeDepth: 0.5,
    squeezeThrough: 1,
    innerRadius: 0.3,
    innerSqueeze: 0,
    gravity: 2,
    merge: true,
    centerGrab: true,
    standardRadius: 42,
  };
  const IPA_MERGE_BASE_RADIUS = 53;
  const IPA_MERGE_RADIUS_STEP = 16;
  const IPA_MERGE_RADIUS_DECAY = 0.93;
  const IPA_MERGE_MAX_RADIUS = 175;
  const MAX_MERGED_BLOB_RADIUS = BASE_BLOB_RADIUS * (IPA_MERGE_MAX_RADIUS / IPA_MERGE_BASE_RADIUS);
  const MAX_MERGE_COUNT = 12;
  const INFINITY_BASE_SPAWN_INTERVAL = 2.8;
  const INFINITY_SPAWN_SPEED_STEP = 1.2;
  const INFINITY_SPAWN_STEP_SECONDS = 15;
  const INFINITY_MIN_SPAWN_INTERVAL = 2.0;
  const SPAWN_INTERVAL_SCALE = 1.25;
  const GLASS_SELECTOR_HEIGHT_SCALE = 1.25;
  const DROP_ENTRY_GRAVITY = 0.021;
  const DROP_GRAVITY = 0.017;
  const gravityResponse = () => {
    const gravity = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.gravity || 0));
    return gravity * gravity;
  };

  const PASSIVE_CONTACT_DENT = 0.035;
  const ACTIVE_CONTACT_DENT = 0.34;
  const PASSIVE_SQUISH_LIMIT = 0.045;
  const ACTIVE_SQUISH_LIMIT = 0.42;
  const freezeColor = { name: "freeze", fill: "#7eeeff", dark: "#157da6", glow: "#d8fbff", ipaMaterial: "c_frozen.bmp", ipaMaterialStops: ["#f0e8ff", "#c8b3ef", "#9577c6", "#654993", "#3c2865", "#21153d", "#10091f"] };
  const cleanColor = { name: "clean", fill: "#d9fff0", dark: "#36b877", glow: "#f2fff9" };
  const monoColor = { name: "mono", fill: "#d8d9d7", dark: "#50555b", glow: "#ffffff", ipaMaterial: "c_mono.bmp", ipaMaterialStops: ["#ffffff", "#e7ecef", "#c4cdd2", "#9ca8af", "#747f87", "#525c63", "#30363b"] };
  const voidColor = { name: "void", fill: "#39334d", dark: "#0b0911", glow: "#9183ad", ipaMaterial: "c_void.bmp", ipaMaterialStops: ["#b7abd0", "#847795", "#5c526c", "#393347", "#24202e", "#15121d", "#08070c"] };
  const pearlWhiteColor = {
    name: "pearl-white",
    fill: "#d7d2c9",
    dark: "#77736f",
    glow: "#fffef0",
    ipaMaterial: "c_white.bmp",
    ipaMaterialStops: ["#fffef0", "#f4f0e7", "#d7d2c9", "#bbb6ae", "#99958f", "#85817c", "#77736f"],
  };
  function liquaReferenceActive(flagName) {
    return Boolean(liquaReference && liquaFlags[flagName]);
  }

  function campaignLevelNumberForConfig(config) {
    if (Number.isInteger(config?.level)) return config.level;
    if (Number.isInteger(config?.ipaPresetIndex)) return config.ipaPresetIndex + 1;
    return 1;
  }

  function blobGroupCount(blob) {
    return Math.max(0, (blob?.mergeCount || 1) - 1);
  }

  function blobTotalDrops(blob) {
    return liquaReference?.getTotalDrops?.(blobGroupCount(blob)) || Math.max(1, blob?.mergeCount || 1);
  }

  function liquaRadiusForTotalDrops(totalDrops) {
    return liquaReference?.calculateLiquaRadius?.(Math.max(0, totalDrops - 1)) || BASE_BLOB_RADIUS;
  }

  const levelConfig = {
    1: { targetScore: 250, timer: 60, maxBlobs: 28, colorCount: 3, hasSecret: false, spawnInterval: 1.6 },
    2: { targetScore: 600, timer: 60, maxBlobs: 36, colorCount: 4, hasSecret: false, spawnInterval: 1.15 },
    3: { targetScore: 850, timer: 75, maxBlobs: 40, colorCount: 5, hasSecret: true, spawnInterval: 1.05 },
    4: { targetScore: 1300, timer: 90, maxBlobs: 44, colorCount: 6, hasSecret: true, hasSpiralWave: true, spawnInterval: 0.95, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3 },
    5: { targetScore: 2400, timer: 150, maxBlobs: 46, colorCount: 7, hasSecret: true, maxSecretBlobs: 2, secretChance: 0.12, hasSpiralWave: true, spawnInterval: 0.9, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasBombs: false },
    6: { targetScore: 3100, timer: 180, maxBlobs: 48, colorCount: 7, hasSecret: true, maxSecretBlobs: 2, secretChance: 0.12, hasSpiralWave: true, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasFreezeDrop: true, freezeDropChance: 0.08, freezeDropCooldown: 20, forceFirstFreezeDrop: true, firstFreezeDropMinTime: 8, firstFreezeDropMaxTime: 15, freezeDuration: 4, spawnInterval: 0.88, hasBombs: false },
    7: { targetScore: 4100, timer: 210, maxBlobs: 50, colorCount: 8, hasSecret: true, maxSecretBlobs: 2, secretChance: 0.12, hasSpiralWave: true, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasFreezeDrop: true, freezeDropChance: 0.08, freezeDropCooldown: 20, freezeDuration: 4, hasCleanDrop: true, cleanDropChance: 0.07, cleanDropCooldown: 22, forceFirstCleanDrop: true, firstCleanDropMinTime: 10, firstCleanDropMaxTime: 18, cleanRemoveCount: 4, cleanActivationScore: 10, cleanRemovedBlobScore: 5, spawnInterval: 0.86, hasBombs: false },
    8: { targetScore: 5000, timer: 210, maxBlobs: 52, colorCount: 9, hasSecret: true, maxSecretBlobs: 2, secretChance: 0.12, hasSpiralWave: true, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasFreezeDrop: true, freezeDropChance: 0.07, freezeDropCooldown: 20, freezeDuration: 4, hasCleanDrop: true, cleanDropChance: 0.06, cleanDropCooldown: 22, cleanRemoveCount: 4, cleanActivationScore: 10, cleanRemovedBlobScore: 5, hasBombs: true, bombInterval: 70, hasBonusDrops: true, bonusChance: 0.06, bonusCooldown: 24, spawnInterval: 0.82 },
    9: { targetScore: 6500, timer: 240, maxBlobs: 54, colorCount: 9, hasSecret: true, maxSecretBlobs: 3, secretChance: 0.13, hasSpiralWave: true, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasFreezeDrop: true, freezeDropChance: 0.08, freezeDropCooldown: 18, freezeDuration: 4, hasCleanDrop: true, cleanDropChance: 0.07, cleanDropCooldown: 20, cleanRemoveCount: 4, cleanActivationScore: 10, cleanRemovedBlobScore: 5, hasBombs: true, bombInterval: 55, hasBonusDrops: true, bonusChance: 0.07, bonusCooldown: 20, spawnInterval: 0.76 },
    scoreAttack: { targetScore: Infinity, timer: 120, maxBlobs: 48, colorCount: 7, hasSecret: true, maxSecretBlobs: 99, secretChance: 0.1, hasSpiralWave: true, waveCharges: 1, maxWaveCharges: 2, waveDuration: 3, hasFreezeDrop: true, freezeDropChance: 0.06, freezeDropCooldown: 18, freezeDuration: 4, hasCleanDrop: true, cleanDropChance: 0.05, cleanDropCooldown: 20, cleanRemoveCount: 4, hasBombs: true, bombInterval: 60, hasBonusDrops: true, bonusChance: 0.07, bonusCooldown: 20, spawnInterval: 0.88, scoreAttack: true },
    infinity: { targetScore: Infinity, timer: Infinity, maxBlobs: 48, colorCount: 9, hasSecret: true, infinity: true },
  };
  const legacyLevelSelectItems = [
    { label: "LEVEL 1", y: 0, phase: 0, desc: "3 colors - 250 pts - 60 sec" },
    { label: "LEVEL 2", y: 0, phase: 0.6, desc: "4 colors - 600 pts - 60 sec" },
    { label: "LEVEL 3", y: 0, phase: 1.2, desc: "5 colors + secret - 850 pts - 75 sec" },
    { label: "LEVEL 4", y: 0, phase: 1.8, desc: "6 colors + wave - 1300 pts - 90 sec" },
    { label: "LEVEL 5", y: 0, phase: 2.4, desc: "7 colors + secret + wave - 2400 pts - 150 sec" },
    { label: "LEVEL 6", y: 0, phase: 3.0, desc: "freeze drop - 3100 pts - 180 sec" },
    { label: "LEVEL 7", y: 0, phase: 3.6, desc: "clean drop - 4100 pts - 210 sec" },
    { label: "LEVEL 8", y: 0, phase: 4.2, desc: "double tap + bombs - 5000 pts - 210 sec" },
    { label: "LEVEL 9", y: 0, phase: 4.8, desc: "all mechanics - 6500 pts - 240 sec" },
  ];

  // Exact 34-entry level preset table recovered from g_LevelPresets in Liqua Pop 1.1.3.
  // Fields: power-up preset, species minus one, pressure coefficient, game modifier.
  const ipaLevelPresets = [
    [0, 3, 1.2, 0], [1, 3, 2.3, 1], [1, 3, 2.6, 5], [2, 4, 2.3, 2],
    [2, 4, 2.5, 4], [2, 5, 2.3, 8], [2, 5, 2.6, 5], [3, 5, 3.15, 2],
    [3, 6, 3.0, 4], [3, 6, 2.47, 7], [3, 5, 3.2, 5], [4, 5, 2.2, 2],
    [4, 6, 3.2, 4], [4, 6, 2.2, 6], [4, 6, 2.2, 0], [5, 7, 2.8, 0],
    [5, 7, 3.5, 4], [8, 7, 2.5, 0], [9, 7, 2.5, 7], [6, 7, 2.7, 2],
    [6, 5, 2.3, 5], [10, 7, 2.9, 0], [6, 6, 3.0, 0], [7, 6, 3.1, 2],
    [11, 6, 2.5, 2], [7, 6, 2.2, 5], [7, 6, 2.4, 0], [9, 6, 2.5, 0],
    [7, 6, 3.6, 4], [7, 6, 2.7, 6], [7, 6, 2.3, 5], [7, 7, 3.0, 0],
    [7, 6, 3.0, 8], [6, 7, 3.1, 2],
  ];
  const ipaModifierNames = {
    0: "STANDARD", 1: "SLOW FLOW", 2: "ONE BUG", 4: "DUALITY",
    5: "TRIPLETTES", 6: "BLACK RAIN", 7: "BOMB-A-LOT", 8: "OVERPAINT",
  };
  const localizedIpaModifierName = (name) => {
    if (isChineseUi) {
      return {
        "STANDARD": "标准", "SLOW FLOW": "慢流", "ONE BUG": "单甲虫", "DUALITY": "双重",
        "TRIPLETTES": "三连", "BLACK RAIN": "黑雨", "BOMB-A-LOT": "大量炸弹", "OVERPAINT": "重染",
      }[name] || name;
    }
    if (isRussianUi) {
      return {
        "STANDARD": "СТАНДАРТ", "SLOW FLOW": "МЕДЛЕННЫЙ ПОТОК", "ONE BUG": "ОДИН ЖУК", "DUALITY": "ДВОЙНОЙ РЕЖИМ",
        "TRIPLETTES": "ТРОЙКИ", "BLACK RAIN": "ЧЁРНЫЙ ДОЖДЬ", "BOMB-A-LOT": "МНОГО БОМБ", "OVERPAINT": "ПЕРЕКРАСКА",
      }[name] || name;
    }
    if (isKazakhUi) {
      return {
        "STANDARD": "СТАНДАРТ", "SLOW FLOW": "БАЯУ АҒЫН", "ONE BUG": "БІР ҚОҢЫЗ", "DUALITY": "ҚОС РЕЖИМ",
        "TRIPLETTES": "ҮШТІКТЕР", "BLACK RAIN": "ҚАРА ЖАҢБЫР", "BOMB-A-LOT": "КӨП БОМБА", "OVERPAINT": "ҚАЙТА БОЯУ",
      }[name] || name;
    }
    if (isBelarusianUi) {
      return {
        "STANDARD": "СТАНДАРТ", "SLOW FLOW": "ПАВОЛЬНАЯ ПЛЫНЬ", "ONE BUG": "АДЗІН ЖУК", "DUALITY": "ПАДВОЙНЫ РЭЖЫМ",
        "TRIPLETTES": "ТРОЙКІ", "BLACK RAIN": "ЧОРНЫ ДОЖДЖ", "BOMB-A-LOT": "ШМАТ БОМБ", "OVERPAINT": "ПЕРАФАРБОЎКА",
      }[name] || name;
    }
    if (isTatarUi) {
      return {
        "STANDARD": "СТАНДАРТ", "SLOW FLOW": "ӘКРЕН АГЫМ", "ONE BUG": "БЕР КОҢГЫЗ", "DUALITY": "ИКЕЛЕ РЕЖИМ",
        "TRIPLETTES": "ӨЧЛЕКЛӘР", "BLACK RAIN": "КАРА ЯҢГЫР", "BOMB-A-LOT": "КҮП БОМБА", "OVERPAINT": "КАБАТ БУЯУ",
      }[name] || name;
    }
    return name;
  };
  const localizedIpaDesc = (desc) => {
    const match = /^(\d+)\s+colors\s+-\s+(.+)$/i.exec(desc || "");
    if (!match) return t(desc);
    const colorCount = match[1];
    const modifier = localizedIpaModifierName(match[2]);
    if (isChineseUi) return `${colorCount}色 - ${modifier}`;
    if (isRussianUi) return `${colorCount} ЦВЕТОВ - ${modifier}`;
    if (isKazakhUi) return `${colorCount} ТҮС - ${modifier}`;
    if (isBelarusianUi) return `${colorCount} КОЛЕРАЎ - ${modifier}`;
    if (isTatarUi) return `${colorCount} ТӨС - ${modifier}`;
    return desc;
  };
  const PowerUpType = Object.freeze({
    BonusScore: 0,
    Painter: 1,
    Bomb: 2,
    VoidFreezer: 3,
    MonoDeColor: 4,
    Tornado: 5,
    PearlWhite: 6,
    Unknown: 7,
  });
  const ENDLESS_START_CONFIG = Object.freeze({
    colors: 4,
    powerUpPreset: 0,
    maxColors: 8,
    maxPowerUpPreset: 7,
    maxActiveDrops: 30,
    hasLevelTarget: false,
    canLevelComplete: false,
    saveHighScore: true,
  });
  // Exact integer targets recovered from GameSessionParams::ApplyLevelParamsPresetIdx.
  // Kept for reference / rollback; the game now uses the smooth curve below.
  const CAMPAIGN_TARGET_ORIGINAL = Object.freeze({
    1: 108, 2: 206, 3: 349, 4: 206, 5: 225, 6: 206, 7: 349, 8: 283,
    9: 270, 10: 222, 11: 432, 12: 198, 13: 288, 14: 198, 15: 198, 16: 251,
    17: 315, 18: 225, 19: 225, 20: 243, 21: 309, 22: 261, 23: 270, 24: 278,
    25: 225, 26: 297, 27: 216, 28: 225, 29: 323, 30: 243, 31: 309, 32: 270,
    33: 270, 34: 278,
  });

  // Smooth difficulty curve: 108 + 9 per level, with -12% on levels that
  // introduce a new mechanic, so each new idea gets a breather.
  const CAMPAIGN_TARGET_OVERRIDES = Object.freeze({
    1: 108, 2: 103, 3: 126, 4: 119, 5: 144, 6: 135, 7: 162, 8: 150,
    9: 158, 10: 189, 11: 198, 12: 182, 13: 216, 14: 225, 15: 234, 16: 214,
    17: 252, 18: 261, 19: 270, 20: 246, 21: 288, 22: 297, 23: 306, 24: 277,
    25: 324, 26: 333, 27: 342, 28: 351, 29: 360, 30: 369, 31: 378, 32: 387,
    33: 396, 34: 405,
  });

  function getCampaignLevelTarget(config) {
    const override = CAMPAIGN_TARGET_OVERRIDES[campaignLevelNumberForConfig(config)];
    if (override !== undefined) return override;
    if (config?.ipaMode === "campaign" && liquaReferenceActive("USE_LIQUA_LEVELS")) {
      const referenceConfig = liquaReference.getLevelConfig(campaignLevelNumberForConfig(config));
      if (Number.isFinite(referenceConfig?.target)) return referenceConfig.target;
    }
    let target = 90 * (config?.factor || config?.ipaPressure || 1);
    if (config?.mod === 5 || config?.ipaModifier === 5) target *= 1.5;
    return Math.round(target);
  }

  function getMaxActiveDrops(level) {
    if (level <= 1) return 14;
    if (level <= 3) return 17;
    if (level <= 5) return 18;
    if (level <= 7) return 20;
    if (level <= 11) return 21;
    return 23;
  }
  const POWERUP_PRESETS = Object.freeze({
    0: Object.freeze({
      maxTotalAlive: 0,
      types: Object.freeze({}),
    }),
    1: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
      }),
    }),
    2: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
      }),
    }),
    3: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
        [PowerUpType.Bomb]: 2,
      }),
    }),
    4: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
        [PowerUpType.Bomb]: 2,
        [PowerUpType.VoidFreezer]: 1,
      }),
    }),
    5: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
        [PowerUpType.Bomb]: 2,
        [PowerUpType.VoidFreezer]: 1,
        [PowerUpType.MonoDeColor]: 1,
      }),
    }),
    6: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
        [PowerUpType.Bomb]: 2,
        [PowerUpType.VoidFreezer]: 1,
        [PowerUpType.MonoDeColor]: 1,
        [PowerUpType.Tornado]: 2,
      }),
    }),
    7: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.BonusScore]: 2,
        [PowerUpType.Painter]: 2,
        [PowerUpType.Bomb]: 2,
        [PowerUpType.VoidFreezer]: 1,
        [PowerUpType.MonoDeColor]: 1,
        [PowerUpType.Tornado]: 2,
        [PowerUpType.PearlWhite]: 1,
      }),
    }),
    8: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.Bomb]: 2,
        [PowerUpType.MonoDeColor]: 1,
      }),
    }),
    9: Object.freeze({
      maxTotalAlive: 3,
      types: Object.freeze({
        [PowerUpType.Bomb]: 2,
        [PowerUpType.MonoDeColor]: 1,
      }),
    }),
    10: Object.freeze({
      maxTotalAlive: 4,
      types: Object.freeze({
        [PowerUpType.Bomb]: 2,
        [PowerUpType.Tornado]: 3,
      }),
    }),
    11: Object.freeze({
      maxTotalAlive: 4,
      types: Object.freeze({
        [PowerUpType.Bomb]: 3,
        [PowerUpType.PearlWhite]: 1,
      }),
    }),
    12: Object.freeze({
      maxTotalAlive: 4,
      types: Object.freeze({
        [PowerUpType.Tornado]: 3,
        [PowerUpType.PearlWhite]: 2,
      }),
    }),
  });
  const POWERUP_UNLOCK_LEVELS = Object.freeze({
    2: "BonusScore",
    4: "Painter",
    8: "Bomb",
    12: "VoidFreezer",
    16: "MonoDeColor",
    20: "Tornado",
    24: "PearlWhite",
    28: "Unknown",
  });
  const ipaLevelSelectItems = ipaLevelPresets.map((preset, index) => {
    const [powerPreset, speciesMinusOne, pressure, modifier] = preset;
    const key = `ipa-${index}`;
    levelConfig[key] = {
      targetScore: Infinity,
      timer: Infinity,
      maxBlobs: Math.max(25, Math.round(90 / pressure)),
      colorCount: speciesMinusOne + 1,
      hasSecret: modifier === 6,
      maxSecretBlobs: modifier === 6 ? 99 : 0,
      secretChance: modifier === 6 ? 0.2 : 0,
      spawnInterval: Math.max(0.28, 1 / pressure),
      ipaMode: "campaign",
      ipaPresetIndex: index,
      ipaPowerPreset: powerPreset,
      ipaPressure: pressure,
      ipaModifier: modifier,
      ipaGroupSize: modifier === 5 ? 3 : 4,
      ipaFlowScale: modifier === 1 ? 0.58 : 1,
      hasBonusDrops: powerPreset >= 1,
      bonusChance: modifier === 2 ? 0.04 : 0.075,
      bonusCooldown: modifier === 2 ? 28 : 18,
      hasBombs: powerPreset >= 2 || modifier === 7,
      bombInterval: modifier === 7 ? 14 : Math.max(35, 82 - powerPreset * 5),
      hasSpiralWave: powerPreset >= 3,
      waveCharges: powerPreset >= 3 ? 1 : 0,
      maxWaveCharges: 2,
      waveDuration: 3,
      hasFreezeDrop: powerPreset >= 4,
      freezeDropChance: powerPreset >= 4 ? 0.035 : 0,
      freezeDropCooldown: 28,
      freezeDuration: 3.5,
      hasCleanDrop: powerPreset >= 5,
      cleanDropChance: powerPreset >= 5 ? 0.03 : 0,
      cleanDropCooldown: 30,
      cleanRemoveCount: 3,
    };
    if (index === 0) {
      Object.assign(levelConfig[key], {
        level: 1,
        idx: 0,
        stage: 0,
        pup: 0,
        colors: 4,
        factor: 1.2,
        mod: 0,
        unlock: null,
        hasBonusDrops: false,
      });
    }
    if (index === 1) {
      Object.assign(levelConfig[key], {
        level: 2,
        idx: 1,
        stage: 0,
        pup: 1,
        colors: 4,
        factor: 2.3,
        mod: 1,
        unlock: "BonusScore",
        powerUpPreset: 1,
        hasBonusDrops: false,
      });
    }
    if (index === 2) {
      const factor = 2.6;
      const mod = 5;
      Object.assign(levelConfig[key], {
        level: 3,
        idx: 2,
        stage: 0,
        pup: 1,
        colors: 4,
        factor,
        mod,
        unlock: null,
        powerUpPreset: 1,
        hasBonusDrops: false,
        ipaGroupSize: 4,
        progressTarget: 90 * factor * (mod === 5 ? 1.5 : 1),
      });
    }
    if (index === 3) {
      Object.assign(levelConfig[key], {
        level: 4,
        idx: 3,
        stage: 1,
        pup: 2,
        colors: 5,
        factor: 2.3,
        mod: 2,
        unlock: "Painter",
        powerUpPreset: 2,
        hasBonusDrops: false,
        hasBombs: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 4) {
      Object.assign(levelConfig[key], {
        level: 5,
        idx: 4,
        stage: 1,
        pup: 2,
        colors: 5,
        factor: 2.5,
        mod: 4,
        unlock: null,
        powerUpPreset: 2,
        hasBonusDrops: false,
        hasBombs: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 5) {
      Object.assign(levelConfig[key], {
        level: 6,
        idx: 5,
        stage: 1,
        pup: 2,
        colors: 6,
        factor: 2.3,
        mod: 8,
        unlock: null,
        powerUpPreset: 2,
        hasBonusDrops: false,
        hasBombs: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 6) {
      const factor = 2.6;
      const mod = 5;
      Object.assign(levelConfig[key], {
        level: 7,
        idx: 6,
        stage: 1,
        pup: 2,
        colors: 6,
        factor,
        mod,
        unlock: null,
        powerUpPreset: 2,
        hasBonusDrops: false,
        hasBombs: false,
        ipaGroupSize: 4,
        progressTarget: 90 * factor * (mod === 5 ? 1.5 : 1),
      });
    }
    if (index === 7) {
      Object.assign(levelConfig[key], {
        level: 8,
        idx: 7,
        stage: 2,
        pup: 3,
        colors: 6,
        factor: 3.15,
        mod: 2,
        unlock: "Bomb",
        powerUpPreset: 3,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 8) {
      Object.assign(levelConfig[key], {
        level: 9,
        idx: 8,
        stage: 2,
        pup: 3,
        colors: 7,
        colorCount: 7,
        factor: 3.0,
        mod: 4,
        unlock: null,
        powerUpPreset: 3,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 9) {
      Object.assign(levelConfig[key], {
        level: 10,
        idx: 9,
        stage: 2,
        pup: 3,
        colors: 7,
        colorCount: 7,
        factor: 2.47,
        mod: 7,
        unlock: null,
        powerUpPreset: 3,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 10) {
      Object.assign(levelConfig[key], {
        level: 11,
        idx: 10,
        stage: 2,
        pup: 3,
        colors: 6,
        colorCount: 6,
        factor: 3.2,
        mod: 5,
        unlock: null,
        powerUpPreset: 3,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 11) {
      Object.assign(levelConfig[key], {
        level: 12,
        idx: 11,
        stage: 2,
        pup: 4,
        colors: 6,
        colorCount: 6,
        factor: 2.2,
        mod: 2,
        unlock: "VoidFreezer",
        powerUpPreset: 4,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 12) {
      Object.assign(levelConfig[key], {
        level: 13,
        idx: 12,
        stage: 3,
        pup: 4,
        colors: 7,
        colorCount: 7,
        factor: 3.2,
        mod: 4,
        unlock: null,
        powerUpPreset: 4,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 13) {
      Object.assign(levelConfig[key], {
        level: 14,
        idx: 13,
        stage: 3,
        pup: 4,
        colors: 7,
        colorCount: 7,
        factor: 2.2,
        mod: 6,
        unlock: null,
        powerUpPreset: 4,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 14) {
      Object.assign(levelConfig[key], {
        level: 15,
        idx: 14,
        stage: 3,
        pup: 4,
        colors: 7,
        colorCount: 7,
        factor: 2.2,
        mod: 0,
        unlock: null,
        powerUpPreset: 4,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 15) {
      Object.assign(levelConfig[key], {
        level: 16,
        idx: 15,
        stage: 3,
        pup: 5,
        colors: 8,
        colorCount: 8,
        factor: 2.8,
        mod: 0,
        unlock: "MonoDeColor",
        powerUpPreset: 5,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 16) {
      Object.assign(levelConfig[key], {
        level: 17,
        idx: 16,
        stage: 3,
        pup: 5,
        colors: 8,
        colorCount: 8,
        factor: 3.5,
        mod: 4,
        unlock: null,
        powerUpPreset: 5,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 17) {
      Object.assign(levelConfig[key], {
        level: 18,
        idx: 17,
        stage: 4,
        pup: 8,
        colors: 8,
        colorCount: 8,
        factor: 2.5,
        mod: 0,
        unlock: null,
        powerUpPreset: 8,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 18) {
      Object.assign(levelConfig[key], {
        level: 19,
        idx: 18,
        stage: 4,
        pup: 9,
        colors: 8,
        colorCount: 8,
        factor: 2.5,
        mod: 7,
        unlock: null,
        powerUpPreset: 9,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 19) {
      Object.assign(levelConfig[key], {
        level: 20,
        idx: 19,
        stage: 4,
        pup: 6,
        colors: 8,
        colorCount: 8,
        factor: 2.7,
        mod: 2,
        unlock: "Tornado",
        powerUpPreset: 6,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 20) {
      Object.assign(levelConfig[key], {
        level: 21,
        idx: 20,
        stage: 4,
        pup: 6,
        colors: 6,
        colorCount: 6,
        factor: 2.3,
        mod: 5,
        unlock: null,
        powerUpPreset: 6,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 21) {
      Object.assign(levelConfig[key], {
        level: 22,
        idx: 21,
        stage: 4,
        pup: 10,
        colors: 8,
        colorCount: 8,
        factor: 2.9,
        mod: 0,
        unlock: null,
        powerUpPreset: 10,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 22) {
      Object.assign(levelConfig[key], {
        level: 23,
        idx: 22,
        stage: 5,
        pup: 6,
        colors: 7,
        colorCount: 7,
        factor: 3.0,
        mod: 0,
        unlock: null,
        powerUpPreset: 6,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 23) {
      Object.assign(levelConfig[key], {
        level: 24,
        idx: 23,
        stage: 5,
        pup: 7,
        colors: 7,
        colorCount: 7,
        factor: 3.1,
        mod: 2,
        unlock: "PearlWhite",
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 24) {
      Object.assign(levelConfig[key], {
        level: 25,
        idx: 24,
        stage: 5,
        pup: 11,
        colors: 7,
        colorCount: 7,
        factor: 2.5,
        mod: 2,
        unlock: null,
        powerUpPreset: 11,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 25) {
      Object.assign(levelConfig[key], {
        level: 26,
        idx: 25,
        stage: 5,
        pup: 7,
        colors: 7,
        colorCount: 7,
        factor: 2.2,
        mod: 5,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 26) {
      Object.assign(levelConfig[key], {
        level: 27,
        idx: 26,
        stage: 5,
        pup: 7,
        colors: 7,
        colorCount: 7,
        factor: 2.4,
        mod: 0,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 27) {
      Object.assign(levelConfig[key], {
        level: 28,
        idx: 27,
        stage: 5,
        pup: 9,
        colors: 7,
        colorCount: 7,
        factor: 2.5,
        mod: 0,
        unlock: "Unknown",
        powerUpPreset: 9,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 28) {
      Object.assign(levelConfig[key], {
        level: 29,
        idx: 28,
        stage: 5,
        pup: 7,
        colors: 7,
        colorCount: 7,
        factor: 2.6,
        mod: 4,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 29) {
      Object.assign(levelConfig[key], {
        level: 30,
        idx: 29,
        stage: 6,
        pup: 7,
        colors: 8,
        colorCount: 8,
        factor: 2.8,
        mod: 6,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 30) {
      Object.assign(levelConfig[key], {
        level: 31,
        idx: 30,
        stage: 6,
        pup: 7,
        colors: 8,
        colorCount: 8,
        factor: 3,
        mod: 7,
        ipaModifier: 7,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 31) {
      Object.assign(levelConfig[key], {
        level: 32,
        idx: 31,
        stage: 6,
        pup: 7,
        colors: 8,
        colorCount: 8,
        factor: 3.2,
        mod: 8,
        ipaModifier: 8,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 32) {
      Object.assign(levelConfig[key], {
        level: 33,
        idx: 32,
        stage: 7,
        pup: 7,
        colors: 8,
        colorCount: 8,
        factor: 3.1,
        mod: 3,
        ipaModifier: 3,
        unlock: null,
        powerUpPreset: 7,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    if (index === 33) {
      Object.assign(levelConfig[key], {
        level: 34,
        idx: 33,
        stage: 7,
        pup: 6,
        colors: 8,
        colorCount: 8,
        factor: 3.1,
        mod: 2,
        ipaModifier: 2,
        unlock: null,
        powerUpPreset: 6,
        ipaPowerPreset: 6,
        maxAttachedPowerUps: 1,
        hasBonusDrops: false,
        hasBombs: false,
        hasSpiralWave: false,
        hasFreezeDrop: false,
        hasCleanDrop: false,
        ipaGroupSize: 4,
      });
    }
    return {
      key,
      label: `LEVEL ${index + 1}`,
      y: 0,
      phase: index * 0.34,
      desc: `${speciesMinusOne + 1} colors - ${ipaModifierNames[modifier] || "STANDARD"}`,
    };
  });
  for (let level = 1; level <= 27; level++) {
    const config = levelConfig[`ipa-${level - 1}`];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(level);
  }
  {
    const config = levelConfig["ipa-28"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(29);
  }
  {
    const config = levelConfig["ipa-29"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(30);
  }
  {
    const config = levelConfig["ipa-30"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(31);
  }
  {
    const config = levelConfig["ipa-31"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(32) + 2;
  }
  {
    const config = levelConfig["ipa-32"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(33) + 1;
  }
  {
    const config = levelConfig["ipa-33"];
    config.progressTarget = getCampaignLevelTarget(config);
    config.maxBlobs = getMaxActiveDrops(34) + 1;
  }
  Object.assign(levelConfig, {
    ipaTutorial: {
      targetScore: Infinity,
      timer: Infinity,
      maxBlobs: 18,
      colorCount: 4,
      spawnInterval: 1.15,
      ipaMode: "tutorial",
      ipaPowerPreset: 0,
      ipaGroupSize: 4,
      ipaFlowScale: 1,
      hasSecret: false,
      hasBonusDrops: false,
      hasBombs: false,
      hasSpiralWave: false,
      hasFreezeDrop: false,
      hasCleanDrop: false,
      noDanger: true,
    },
    ipaTimeRush: { targetScore: Infinity, timer: 90, maxBlobs: 42, colorCount: 7, spawnInterval: 0.48, ipaMode: "timeRush", ipaPowerPreset: 7, powerUpPreset: 7, hasSecret: true, maxSecretBlobs: 99, secretChance: 0.1, hasBonusDrops: false, hasBombs: false, hasSpiralWave: false, waveCharges: 0, maxWaveCharges: 0, waveDuration: 0, hasFreezeDrop: false, freezeDropChance: 0, freezeDropCooldown: 26, hasCleanDrop: false, cleanDropChance: 0, cleanDropCooldown: 28 },
    ipaKeepUp: { targetScore: Infinity, timer: Infinity, maxBlobs: 46, colorCount: 7, spawnInterval: 0.55, ipaMode: "keepUp", ipaPowerPreset: 7, powerUpPreset: 7, hasSecret: true, maxSecretBlobs: 99, secretChance: 0.08, hasBonusDrops: false, hasBombs: false, bombInterval: 0, hasSpiralWave: false, waveCharges: 0, maxWaveCharges: 0, waveDuration: 0, hasFreezeDrop: false, freezeDropChance: 0, freezeDropCooldown: 28, hasCleanDrop: false, cleanDropChance: 0, cleanDropCooldown: 30 },
    ipaTornadoTest: { targetScore: Infinity, timer: Infinity, maxBlobs: 34, colorCount: 3, spawnInterval: 0.64, ipaMode: "tornadoTest", ipaPowerPreset: 12, powerUpPreset: 12, ipaGroupSize: 4, noDanger: true, hasSecret: false, hasBonusDrops: false, hasBombs: false, hasSpiralWave: false, hasFreezeDrop: false, hasCleanDrop: false },
    ipaMergeStressTest: { targetScore: Infinity, timer: Infinity, maxBlobs: 90, colorCount: 8, spawnInterval: Infinity, ipaMode: "mergeStressTest", ipaPowerPreset: 0, powerUpPreset: 0, ipaGroupSize: 4, noDanger: true, manualSpawnOnly: true, hasSecret: false, hasBonusDrops: false, hasBombs: false, hasSpiralWave: false, hasFreezeDrop: false, hasCleanDrop: false },
    ipaZen: {
      targetScore: Infinity,
      timer: Infinity,
      maxBlobs: ENDLESS_START_CONFIG.maxActiveDrops,
      colorCount: ENDLESS_START_CONFIG.colors,
      spawnInterval: 0.8,
      ipaMode: "zen",
      ipaPowerPreset: ENDLESS_START_CONFIG.powerUpPreset,
      powerUpPreset: ENDLESS_START_CONFIG.powerUpPreset,
      ipaGroupSize: 4,
      noDanger: true,
      hasBonusDrops: false,
      hasBombs: false,
      hasSpiralWave: false,
      hasFreezeDrop: false,
      hasCleanDrop: false,
      endless: true,
    },
  });
  function applyLiquaReferenceLevelConfig(config) {
    if (!config || config.ipaMode !== "campaign" || !liquaReferenceActive("USE_LIQUA_LEVELS")) return config;
    const levelNumber = campaignLevelNumberForConfig(config);
    const referenceConfig = liquaReference.getLevelConfig(levelNumber);
    if (!referenceConfig) return config;

    const unlocked = referenceConfig.newlyUnlocked || [];
    Object.assign(config, {
      colorCount: referenceConfig.speciesCount,
      colors: referenceConfig.speciesCount,
      speciesCount: referenceConfig.speciesCount,
      spawnInterval: referenceConfig.spawnPeriod,
      progressTarget: referenceConfig.target,
      targetScore: referenceConfig.target,
      ipaPowerPreset: referenceConfig.powerUpPreset,
      powerUpPreset: referenceConfig.powerUpPreset,
      ipaPressure: referenceConfig.pressure,
      factor: referenceConfig.pressure,
      ipaModifier: referenceConfig.modifier,
      mod: referenceConfig.modifier,
      ipaGroupSize: liquaReferenceActive("USE_LIQUA_COLLAPSE_RULES")
        ? liquaReference.physics.COLLAPSE_MIN_TOTAL_DROPS
        : (config.ipaGroupSize || 4),
      liquaReferenceLevel: referenceConfig,
    });
    const unlockedPowerUp = unlocked.find((item) => !item.startsWith("normal_"));
    if (unlockedPowerUp && !unlockedPowerUp.startsWith("special_preset_")) {
      config.unlock = unlockedPowerUp;
    }
    return config;
  }

  function applyLiquaReferenceCampaignLevels() {
    if (!liquaReferenceActive("USE_LIQUA_LEVELS")) return;
    for (let index = 0; index < ipaLevelPresets.length; index += 1) {
      applyLiquaReferenceLevelConfig(levelConfig[`ipa-${index}`]);
    }
  }

  function refreshCampaignProgressTargets() {
    for (let index = 0; index < ipaLevelPresets.length; index += 1) {
      const config = levelConfig[`ipa-${index}`];
      if (!config || config.ipaMode !== "campaign") continue;
      const target = getCampaignLevelTarget(config);
      config.progressTarget = target;
      config.targetScore = target;
    }
  }

  applyLiquaReferenceCampaignLevels();
  refreshCampaignProgressTargets();
  ipaLevelSelectItems.unshift({
    key: "ipaTutorial",
    label: "TUTORIAL",
    y: 0,
    phase: -0.34,
    desc: "BASICS",
  });
  // ---- Daily challenge -------------------------------------------------
  // A Time Rush variant whose rules come from a date-seeded RNG, so every
  // player gets the same challenge each (local) day. Best score is per day.
  function dailyKey(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function seededRandom(seedText) {
    let h = 1779033703 ^ seedText.length;
    for (let i = 0; i < seedText.length; i++) {
      h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildDailyConfig() {
    const key = dailyKey();
    const rnd = seededRandom(`likva-daily-${key}`);
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const powerPreset = pick([3, 5, 6, 7]);
    return {
      ...levelConfig.ipaTimeRush,
      daily: true,
      dailyKey: key,
      timer: pick([60, 90, 90, 120]),
      colorCount: pick([5, 6, 6, 7, 7, 8]),
      spawnInterval: +(0.42 + rnd() * 0.18).toFixed(3),
      maxBlobs: pick([38, 42, 46]),
      ipaPowerPreset: powerPreset,
      powerUpPreset: powerPreset,
      secretChance: pick([0.06, 0.1, 0.14]),
    };
  }

  function refreshDailyConfig() {
    levelConfig.ipaDaily = buildDailyConfig();
  }
  refreshDailyConfig();

  function isDailyChallenge() {
    return levelConfig[state.level]?.daily === true;
  }

  function loadDailyBest() {
    try {
      const saved = JSON.parse(localStorage.getItem("liquaDailyBest") || "null");
      return saved && saved.key === dailyKey() ? Math.max(0, Number(saved.score) || 0) : 0;
    } catch {
      return 0;
    }
  }

  function saveDailyBest() {
    if (!isDailyChallenge()) return;
    const key = levelConfig[state.level].dailyKey;
    if (key !== dailyKey()) return; // started yesterday, finished after midnight
    if (state.score <= loadDailyBest()) return;
    try { localStorage.setItem("liquaDailyBest", JSON.stringify({ key, score: state.score })); } catch {}
  }

  const ipaGameTypeItems = [
    { key: "ipa-0", label: "MAIN GAME", desc: "34 ORIGINAL PRESETS", y: 0, phase: 0 },
    // Daily challenge removed from the menu (code kept, not reachable).
    { key: "ipaTimeRush", label: "TIME RUSH", desc: "90 Seconds to score", y: 0, phase: 0.7 },
    { key: "ipaKeepUp", label: "KEEP-UP", desc: "Speed increases over time", y: 0, phase: 1.4 },
    { key: "ipaTornadoTest", label: "TORNADO TEST", desc: "3 COLORS - TORNADO + PEARL", y: 0, phase: 2.1 },
    { key: "ipaMergeStressTest", label: "MERGE TEST", desc: "15 SAME COLOR + BOMB BUG", y: 0, phase: 2.8 },
    { key: "ipaZen", label: "ENDLESS", desc: "Just pop bubbles, no pressure", y: 0, phase: 3.5 },
  ];
  const getTargetScore = () => levelConfig[state.level]?.targetScore || 500;
  const formatTimer = () => Number.isFinite(state.timer) ? String(Math.ceil(state.timer)) : "INF";
  const hudScoreValue = () => {
    if (isCoreProgressCampaignLevel()) return state.levelProgress;
    if (isIpaCampaign()) return Math.round(state.ipaProgress * 100);
    return state.score;
  };
  const hudTargetValue = () => {
    const config = levelConfig[state.level];
    if (isIpaCampaign() && Number.isFinite(config?.progressTarget)) return config.progressTarget;
    const targetScore = getTargetScore();
    return Number.isFinite(targetScore) ? targetScore : null;
  };
  const formatScore = (scoreValue = hudScoreValue()) => {
    const value = Math.round(scoreValue);
    if (isIpaCampaign() && !isCoreProgressCampaignLevel()) return `${value}%`;
    return `${value}`;
  };
  const levelTitle = () => {
    if (isInfinityMode()) return "INFINITY MODE";
    if (isScoreAttackMode()) return "SCORE ATTACK";
    const config = levelConfig[state.level];
    if (config?.ipaMode === "tutorial") return "TUTORIAL";
    if (config?.ipaMode === "campaign") return `LEVEL ${config.ipaPresetIndex + 1}`;
    if (config?.daily) return "DAILY CHALLENGE";
    if (config?.ipaMode === "timeRush") return "TIME RUSH";
    if (config?.ipaMode === "keepUp") return "KEEP-UP";
    if (config?.ipaMode === "tornadoTest") return "TORNADO TEST";
    if (config?.ipaMode === "mergeStressTest") return "MERGE TEST";
    if (config?.ipaMode === "zen") return "ENDLESS";
    return `LEVEL ${state.level}`;
  };
  const levelTitleSize = () => isInfinityMode() || isScoreAttackMode() ? (isChineseUi ? 12 : 11) : (isChineseUi ? 13 : 14);
  function levelTitleForKey(key) {
    const config = levelConfig[key];
    if (config?.ipaMode === "tutorial") return t("TUTORIAL");
    if (config?.ipaMode === "campaign") return t(`LEVEL ${config.ipaPresetIndex + 1}`);
    return String(key);
  }
  const mainMenuItems = [
    { label: "CONTINUE", y: 0, phase: 0 },
    { label: "MAIN GAME", y: 0, phase: 0.9 },
    { label: "GAME TYPES", y: 0, phase: 1.8 },
    { label: "EDUCATION MODE", y: 0, phase: 2.7 },
  ];

  function currentMenuItems() {
    if (state.menuContext === "logs") return [{ label: "BACK", y: 0, phase: 0 }];
    return mainMenuItems;
  }

  function currentLevelSelectItems() {
    if (state.levelSelectMode === "gameTypes") return ipaGameTypeItems;
    return ipaLevelSelectItems;
  }

  function isIpaStageLocked(item) {
    const config = levelConfig[item?.key];
    return config?.ipaMode === "campaign" && config.ipaPresetIndex > state.ipaUnlockedStage;
  }

  function loadLastIpaStage() {
    try {
      const saved = localStorage.getItem("liquaLastIpaStage") || "ipa-0";
      const config = levelConfig[saved];
      const unlocked = Math.max(0, Number(localStorage.getItem("liquaIpaUnlockedStage")) || 0);
      return config?.ipaMode === "campaign" && config.ipaPresetIndex <= unlocked ? saved : "ipa-0";
    } catch {
      return "ipa-0";
    }
  }

  function enterMenuContext(context, activeIndex = 0) {
    state.menuContext = context;
    state.activeMenuItem = activeIndex;
    updateLayout();
    state.menuBlobY = pickerCenterY();
    state.menuBlobFromY = state.menuBlobY;
    state.menuBlobVy = 0;
    state.menuScrollOffset = 0;
    state.menuFlow = 0;
    state.menuGesture = null;
    if (context === "logs") {
      state.logsScrollOffset = 0;
      state.logsScrollMax = 0;
    }
  }

  function menuSpacing() {
    const usableHeight = H - safeArea.top - safeArea.bottom;
    const compact = lowPerformanceMode || usableHeight < 720;
    return Math.min(compact ? 70 : 78, Math.max(compact ? 54 : 66, (usableHeight - 120) / (compact ? 4.8 : 4.2)));
  }

  function levelSelectSpacing() {
    const usableHeight = H - safeArea.top - safeArea.bottom;
    const compact = lowPerformanceMode || usableHeight < 720;
    if (state.levelSelectMode === "ipa") return Math.min(compact ? 70 : 82, Math.max(compact ? 50 : 62, usableHeight / (compact ? 7.6 : 7.1)));
    return Math.min(compact ? 72 : 82, Math.max(compact ? 54 : 66, (usableHeight - 210) / (compact ? 3.8 : 3.2)));
  }

  function pickerCenterY() {
    const usableHeight = H - safeArea.top - safeArea.bottom;
    return safeArea.top + usableHeight * 0.5;
  }

  function selectMenuItem(index, withSound = true) {
    const items = currentMenuItems();
    const nextIndex = Math.max(0, Math.min(items.length - 1, index));
    if (nextIndex === state.activeMenuItem) return false;
    const previousIndex = state.activeMenuItem;
    if (withSound) playSfx("group", 0.75);
    state.menuBlobFromY = state.menuBlobY;
    state.menuFlow = 1;
    state.activeMenuItem = nextIndex;
    state.menuScrollOffset = 0;
    state.menuBlobVy += (nextIndex - previousIndex) * 1.35;
    return true;
  }

  function activateMenuItem(item) {
    playSfx("ui");
    if (state.menuContext === "logs" && item.label === "BACK") {
      enterMenuContext("main", 1);
      return;
    }
    if (item.label === "CONTINUE") resetGame(state.lastIpaStage);
    if (item.label === "MAIN GAME") enterLevelSelect("ipa", Math.max(0, levelConfig[state.level]?.ipaPresetIndex || 0));
    if (item.label === "GAME TYPES") enterLevelSelect("gameTypes", 0);
    if (item.label === "EDUCATION MODE") {
      educationMode.openSetup();
      state.screen = "education";
    }
  }

  function menuItemIndexAtPoint(p) {
    return currentMenuItems().findIndex((item) => (
      p.x > 20 && p.x < W - 20 && p.y > item.y - 50 && p.y < item.y + 50
    ));
  }

  function selectorHit(p, y = pickerCenterY()) {
    return p.x > 20 && p.x < W - 20 && p.y > y - 48 && p.y < y + 48;
  }

  function gameTypeItemIndexAtPoint(p) {
    if (state.levelSelectMode !== "gameTypes") return -1;
    return currentLevelSelectItems().findIndex((item) => (
      p.x > safeArea.left + 16
      && p.x < W - safeArea.right - 16
      && p.y > item.y - 34
      && p.y < item.y + 50
    ));
  }

  function selectLevelSelectItem(index, withSound = true) {
    const items = currentLevelSelectItems();
    const nextIndex = Math.max(0, Math.min(items.length - 1, index));
    if (nextIndex === state.activeLevelSelect) return false;
    const previousIndex = state.activeLevelSelect;
    if (withSound) playSfx("group", 0.75);
    state.levelSelectBlobFromY = state.levelSelectBlobY;
    state.levelSelectFlow = 1;
    state.activeLevelSelect = nextIndex;
    if (state.levelSelectMode !== "gameTypes") {
      state.levelSelectScrollOffset += (nextIndex - previousIndex) * levelSelectSpacing();
    } else {
      state.levelSelectScrollOffset = 0;
    }
    state.levelSelectBlobVy += (nextIndex - previousIndex) * 1.35;
    layoutLevelSelectItems();
    return true;
  }

  function enterLevelSelect(mode, activeIndex = 0) {
    state.settingsOpen = false;
    state.infoOpen = false;
    state.levelSelectMode = mode;
    state.activeLevelSelect = activeIndex;
    state.screen = "levelSelect";
    layoutLevelSelectItems();
    state.levelSelectBlobY = mode === "gameTypes"
      ? (currentLevelSelectItems()[state.activeLevelSelect]?.y || pickerCenterY())
      : pickerCenterY();
    state.levelSelectBlobFromY = state.levelSelectBlobY;
    state.levelSelectBlobVy = 0;
    state.levelSelectScrollOffset = 0;
    state.levelSelectFlow = 0;
    if (mode === "ipa") {
      scrollLevelGridTo(Math.min(ipaLevelSelectItems.length - 1, (state.ipaUnlockedStage || 0) + 1));
      queueLevelUnlockAnimation();
    }
  }

  // Remembers which stage the player last saw unlocked, so a newly opened level
  // gets a one-time "padlock pops like a drop" animation on the grid.
  function queueLevelUnlockAnimation() {
    const current = state.ipaUnlockedStage || 0;
    let seen = null;
    try { seen = localStorage.getItem("liquaSeenUnlockedStage"); } catch {}
    try { localStorage.setItem("liquaSeenUnlockedStage", String(current)); } catch {}
    if (seen === null || !(current > Number(seen))) return;
    const index = Math.min(ipaLevelSelectItems.length - 1, current + 1);
    if (index <= Number(seen) + 1 || index < 1) return;
    levelGrid.unlockIndex = index;
    levelGrid.unlockAt = performance.now() + 850;
    levelGrid.unlockPopped = false;
  }

  function drawLevelUnlockBurst(x, y, r, age, palette) {
    if (age < 0 || age > 0.9) return;
    const t = age / 0.9;
    ctx.save();
    // Expanding ring.
    ctx.globalAlpha *= (1 - t) * 0.8;
    ctx.strokeStyle = "rgba(255,255,220,1)";
    ctx.lineWidth = 3 * (1 - t) + 0.5;
    ctx.beginPath();
    ctx.arc(x, y, r * (1 + t * 1.1), 0, Math.PI * 2);
    ctx.stroke();
    // Droplets flying out with a little gravity.
    const colors = [palette?.[1] || "#9ff07a", palette?.[2] || "#5cc93b", "#ffffff"];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.2;
      const speed = r * (1.5 + (i % 3) * 0.45);
      const dx = Math.cos(a) * speed * t;
      const dy = Math.sin(a) * speed * t + r * 1.6 * t * t;
      const dr = Math.max(0.5, r * (0.16 - (i % 3) * 0.03) * (1 - t));
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, dr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const state = {
    screen: "menu",
    menuContext: "main",
    levelSelectMode: "ipa",
    gameFamily: "ipa",
    activeMenuItem: 1,
    menuBlobY: -1,
    menuBlobVy: 0,
    menuBlobFromY: -1,
    menuScrollOffset: 0,
    menuFlow: 0,
    menuGesture: null,
    logsScrollOffset: 0,
    logsScrollMax: 0,
    activeLevelSelect: 0,
    levelSelectBlobY: 0,
    levelSelectBlobVy: 0,
    levelSelectBlobFromY: 0,
    levelSelectScrollOffset: 0,
    levelSelectFlow: 0,
    levelSelectGesture: null,
    settingsOpen: false,
    settingsLanguageSelector: null,
    infoOpen: false,
    menuBugMessageUntil: 0,
    menuBugMessageX: 0,
    menuBugMessageY: 0,
    menuBugLastTapTime: 0,
    blobs: [],
    bugs: [],
    powerUpFlights: [],
    bonusBugBursts: [],
    particles: [],
    mergeBursts: [],
    floatingScores: [],
    goalRewardFlights: [],
    waves: [],
    explosionQueue: [],
    selected: new Set(),
    controlledId: null,
    pointer: { x: app.x + app.w / 2, y: app.y + app.h / 2, active: false },
    score: 0,
    displayScore: 0,
    scorePulse: 0,
    targetIntroTimer: 0,
    targetScorePeekTimer: 0,
    endlessBestScore: loadEndlessBestScore(),
    keepUpBestScore: loadKeepUpBestScore(),
    currentColors: ENDLESS_START_CONFIG.colors,
    currentPowerUpPreset: ENDLESS_START_CONFIG.powerUpPreset,
    mergeStressColorIndex: 0,
    randomOpeningDropsRemaining: 0,
    spawnColorBag: [],
    lastBagColorIndex: -1,
    colorRampTimer: 15,
    powerRampTimer: 20,
    ipaProgress: 0,
    levelProgress: 0,
    campaignProgressPoints: 0,
    lastIpaStage: loadLastIpaStage(),
    ipaUnlockedStage: (() => {
      try {
        return Math.max(0, Math.min(ipaLevelPresets.length - 1, Number(localStorage.getItem("liquaIpaUnlockedStage")) || 0));
      } catch {
        return 0;
      }
    })(),
    toadieProgress: 0.62,
    ipaCombo: 0,
    ipaComboTimer: 0,
    campaignComboCount: 0,
    campaignComboTimer: 0,
    gameOver: false,
    gameOverReason: "",
    dangerTimer: null,
    noSpacePressureActive: false,
    spawnBlockConfirmedByAttempt: false,
    blockedSpawnAttempts: 0,
    overflowPressure: 0,
    noSpaceBlockedFor: 0,
    noSpaceClearFor: 0,
    paused: false,
    pauseActiveIndex: 0,
    pauseSelectorY: 0,
    pauseSelectorVy: 0,
    pauseGesture: null,
    musicEnabled: savedMusicEnabled === null ? true : savedMusicEnabled !== "false",
    // The speaker button is the master switch; these split it in Settings.
    ambientEnabled: (() => { try { return localStorage.getItem("liquaAmbientEnabled") !== "false"; } catch { return true; } })(),
    sfxEnabled: (() => { try { return localStorage.getItem("liquaSfxEnabled") !== "false"; } catch { return true; } })(),
    elapsedTime: 0,
    level: 1,
    timer: 30,
    last: performance.now(),
    shake: 0,
    spawnTimer: 0,
    spawnBatchRemaining: 0,
    spawnCyclePauseActive: false,
    nextId: 1,
    maxBlobs: 34,
    secretBlobSpawned: false,
    secretBlobsSpawned: 0,
    lastTapBlobId: null,
    lastTapTime: 0,
    lastTapCount: 0,
    pendingReadyPop: null,
    mergesSinceBomb: 0,
    bombQueued: false,
    lastBombTime: 0,
    lastBonusDropTime: -999,
    powerUpSpawnTimer: Infinity,
    powerUpSpawnSequence: 0,
    monoEffectActive: false,
    monoEffectTimer: 0,
    activeTornado: null,
    activePearlHarmonizer: null,
    powerUpUnlockTitle: "",
    powerUpUnlockText: "",
    powerUpUnlockType: null,
    powerUpUnlockTimer: 0,
    powerUpIntroPending: false,
    powerUpIntroActive: false,
    powerUpIntroType: null,
    powerUpIntroLevel: null,
    powerUpIntroFinishTimer: 0,
    powerUpIntroAutoTimer: 0,
    secretIntroActive: false,
    secretIntroLevel: null,
    secretIntroSolved: false,
    secretIntroFinishTimer: 0,
    infinityScoreSaved: false,
    tutorialStep: null,
    tutorialTimer: 0,
    tutorialHasDragged: false,
    tutorialHasMerged: false,
    tutorialCanSpawn: false,
    tutorialDragStart: null,
    tutorialScriptTimer: 0,
    tutorialScriptStarted: false,
    tutorialComplete: false,
    tutorialReadyCount: 0,
    tutorialLastReadyBlobId: null,
    tutorialPopCount: 0,
    tutorialTimerResetDone: false,
    tutorialGoalActive: false,
    tutorialGoalScore: 50,
    tutorialScoreAtGoalStart: 0,
    tutorialCoachBugVisible: false,
    mainGestureHintTimer: 0,
    level2HelperText: "",
    level2HelperTimer: 0,
    level2HasMerged: false,
    level2HalfwayShown: false,
    level2DangerShown: false,
    level3HelperText: "",
    level3HelperTimer: 0,
    level3SecretAppearedHintShown: false,
    level3SecretBonusHintShown: false,
    level3HalfwayHintShown: false,
    level3DangerHintShown: false,
    level4HelperText: "",
    level4HelperTimer: 0,
    level4IntroTimer: 0,
    level4FirstWaveUsed: false,
    level4WaveChainHintShown: false,
    level4HalfwayHintShown: false,
    level4DangerHintShown: false,
    spiralWaveActive: false,
    spiralWaveTimer: 0,
    waveCharges: 0,
    level5HelperText: "",
    level5HelperTimer: 0,
    level5IntroTimer: 0,
    level5SecretHintShown: false,
    level5HalfwayHintShown: false,
    level5FinalPushHintShown: false,
    level5DangerHintShown: false,
    level6HelperText: "",
    level6HelperTimer: 0,
    level6FreezeHintShown: false,
    level6FreezeActivatedHintShown: false,
    level6HalfwayHintShown: false,
    level6DangerHintShown: false,
    freezeActive: false,
    freezeTimer: 0,
    freezeDropCooldownTimer: 0,
    firstFreezeDropSpawned: false,
    firstFreezeDropTargetTime: 0,
    level7HelperText: "",
    level7HelperTimer: 0,
    level7CleanHintShown: false,
    level7CleanActivatedHintShown: false,
    level7HalfwayHintShown: false,
    level7DangerHintShown: false,
    cleanDropCooldownTimer: 0,
    firstCleanDropSpawned: false,
    firstCleanDropTargetTime: 0,
    completionSoundPlayed: false,
    dangerSoundActive: false,
    gameOverSoundPlayed: false,
    toadieAlarmActive: false,
  };
  const activePointers = new Map();
  let lastShakePopTime = 0;
  const educationMode = window.createEducationMode({
    ctx,
    getMetrics: () => ({
      W,
      H,
      safeArea,
      systemSafeArea,
      viewportProfile,
      minTouchTarget: minimumTouchTarget(),
    }),
    getLanguage: () => uiLanguage,
    getFont: () => uiFont,
    drawBackground: educationBackground,
    drawText,
    drawLens: drawLiquidLens,
    drawSelector: drawOriginalMenuSelector,
    getStandardRadius: standardBlobRadius,
    getMergedRadius: ipaScaledMergeRadius,
    getPhysicsTiming: () => ({ step: FIXED_PHYSICS_STEP, maxSubsteps: MAX_PHYSICS_SUBSTEPS }),
    drawDrop: drawEducationLiquidDrop,
    // Same drop palette (with juicy material) and pop splash as the main game.
    getDropColors: () => ipaMergeColors,
    mainPopTimer: true,
    drawOutlinedText: (...args) => drawOutlinedText(...args),
    scoreColor: (color) => (color?.glow ? juicyDropColors(color).scoreText : null),
    haptic: (name, override) => triggerHaptic(name, override),
    spawnPopSplash: spawnEducationPopSplash,
    paintParticles: paintParticleList,
    stepDrops: debugPerf ? (...args) => measurePhysicsWork(stepEducationLiquidDrops, args, true) : stepEducationLiquidDrops,
    resolveContacts: debugPerf ? (...args) => measurePhysicsWork(resolveEducationLiquidContacts, args, false) : resolveEducationLiquidContacts,
    playSfx,
    exit: () => {
      state.screen = "menu";
      enterMenuContext("main", 3);
    },
  });
  // Web fonts load asynchronously: drop cached text layouts when they arrive.
  if (document.fonts) {
    document.fonts.addEventListener?.("loadingdone", () => educationMode.clearTextCaches?.());
    document.fonts.ready.then(() => educationMode.clearTextCaches?.());
  }

  function clampLayout(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function cssCustomPixel(style, name) {
    const value = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  function minimumTouchTarget() {
    return Math.max(38, MIN_TOUCH_TARGET_CSS / Math.max(0.001, scale));
  }

  function buildViewportProfile(cssWidth, cssHeight) {
    const aspect = cssHeight / Math.max(1, cssWidth);
    return {
      cssWidth,
      cssHeight,
      aspect,
      virtualWidth: BASE_W,
      virtualHeight: BASE_W * aspect,
      referenceScale: Math.min(cssWidth / REFERENCE_VIEWPORT.width, cssHeight / REFERENCE_VIEWPORT.height),
      compact: aspect <= 1.82,
      tall: aspect >= 2.15,
      supportedPortrait: aspect >= SUPPORTED_PORTRAIT_ASPECT.min - 0.02 && aspect <= SUPPORTED_PORTRAIT_ASPECT.max + 0.08,
    };
  }

  function requestPortraitOrientation() {
    if (!isNativeApp && !window.matchMedia?.("(display-mode: standalone)")?.matches) return;
    try {
      const result = window.screen?.orientation?.lock?.("portrait");
      result?.catch?.(() => {});
    } catch {}
  }

  function updateLayout() {
    const telegramHeight = telegramWebApp?.viewportHeight || telegramWebApp?.stableViewportHeight || 0;
    const visualHeight = window.visualViewport?.height || 0;
    const viewportHeight = Math.max(1, Math.floor(telegramHeight || visualHeight || window.innerHeight || document.documentElement.clientHeight || 1));
    const viewportWidth = Math.max(1, Math.floor(window.visualViewport?.width || window.innerWidth || document.documentElement.clientWidth || 1));
    document.documentElement?.style?.setProperty?.("--viewport-width", `${viewportWidth}px`);
    document.documentElement?.style?.setProperty?.("--viewport-height", `${viewportHeight}px`);
    document.documentElement?.style?.setProperty?.("--app-height", `${viewportHeight}px`);
    const dprCap = isIOSDevice ? targetRenderDpr : (lowPerformanceMode ? 1.5 : 2);
    renderDpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const rect = canvas.getBoundingClientRect();
    canvasClientRect = {
      left: rect.left,
      top: rect.top,
      width: rect.width || viewportWidth,
      height: rect.height || viewportHeight,
    };
    const winW = rect.width || viewportWidth;
    const winH = rect.height || viewportHeight;
    if (winW === 0 || winH === 0) return;

    // Render into the CSS-sized canvas. Browser preview can be phone-sized,
    // while the Android WebView remains fullscreen.
    scale = winW / BASE_W;
    W = BASE_W;
    H = winH / scale;
    viewportProfile = buildViewportProfile(winW, winH);

    const nextCanvasWidth = Math.floor(winW * renderDpr);
    const nextCanvasHeight = Math.floor(winH * renderDpr);
    if (nextCanvasWidth !== canvasPixelWidth || nextCanvasHeight !== canvasPixelHeight) {
      canvasPixelWidth = nextCanvasWidth;
      canvasPixelHeight = nextCanvasHeight;
      canvas.width = nextCanvasWidth;
      canvas.height = nextCanvasHeight;
      flickerDiag.resizes += 1;
      flickerDiag.lastEvent = `resize ${nextCanvasWidth}x${nextCanvasHeight} dpr ${renderDpr.toFixed(2)}`;
      flickerDiag.lastEventAt = performance.now();
    }

    const style = getComputedStyle(document.documentElement);
    const edgeGutterCss = Math.max(MIN_EDGE_GUTTER_CSS, cssCustomPixel(style, "--ui-edge-gutter"));
    systemSafeArea.top = cssCustomPixel(style, "--safe-top") / scale;
    systemSafeArea.bottom = cssCustomPixel(style, "--safe-bottom") / scale;
    systemSafeArea.left = cssCustomPixel(style, "--safe-left") / scale;
    systemSafeArea.right = cssCustomPixel(style, "--safe-right") / scale;
    const tgInsets = telegramSafeInsets();
    if (tgInsets) {
      systemSafeArea.top = Math.max(systemSafeArea.top, tgInsets.top / scale);
      systemSafeArea.bottom = Math.max(systemSafeArea.bottom, tgInsets.bottom / scale);
      systemSafeArea.left = Math.max(systemSafeArea.left, tgInsets.left / scale);
      systemSafeArea.right = Math.max(systemSafeArea.right, tgInsets.right / scale);
    }
    safeArea.top = systemSafeArea.top + edgeGutterCss / scale;
    safeArea.bottom = systemSafeArea.bottom + edgeGutterCss / scale;
    safeArea.left = systemSafeArea.left + edgeGutterCss / scale;
    safeArea.right = systemSafeArea.right + edgeGutterCss / scale;

    // Physics/Droplet bounds now fill the full scaled screen
    app.x = 0;
    app.y = 0;
    app.w = W;
    app.h = H;

    layoutMenuItems();

    // Position Level Select relative to the center
    layoutLevelSelectItems();

    const isInit = (state.menuBlobY === -1);
    if (isInit) {
      state.menuBlobY = pickerCenterY();
      state.menuBlobFromY = state.menuBlobY;
      const levelSelectItems = currentLevelSelectItems();
      state.levelSelectBlobY = pickerCenterY();
      state.levelSelectBlobFromY = state.levelSelectBlobY;
      state.pointer.x = W / 2;
      state.pointer.y = H / 2;
    }

    if (debugPerf) {
      console.info("[Liqua layout]", {
        screen: `${viewportWidth}x${viewportHeight}`,
        canvasCss: `${Math.round(winW)}x${Math.round(winH)}`,
        canvasPixels: `${canvas.width}x${canvas.height}`,
        dpr: renderDpr,
        aspect: Number(viewportProfile.aspect.toFixed(4)),
        virtualSize: `${W.toFixed(1)}x${H.toFixed(1)}`,
        safeArea,
        telegramViewportHeight: telegramHeight || null,
        lowPerformanceMode,
      });
    }
  }

  function layoutLevelSelectItems() {
    const items = currentLevelSelectItems();
    if (state.levelSelectMode === "gameTypes") {
      const top = safeArea.top + 142;
      const bottom = H - safeArea.bottom - 72;
      const spacing = items.length > 1
        ? Math.min(106, Math.max(82, (bottom - top) / (items.length - 1)))
        : 0;
      for (let i = 0; i < items.length; i++) items[i].y = top + i * spacing;
      state.levelSelectScrollOffset = 0;
      return;
    }
    const centerY = pickerCenterY();
    const spacing = levelSelectSpacing();
    for (let i = 0; i < items.length; i++) {
      items[i].y = centerY + (i - state.activeLevelSelect) * spacing + state.levelSelectScrollOffset;
    }
  }

  function layoutMenuItems() {
    const items = currentMenuItems();
    if (state.menuContext === "logs") {
      for (let i = 0; i < items.length; i++) items[i].y = H - safeArea.bottom - 58;
      return;
    }
    const usableHeight = H - safeArea.top - safeArea.bottom;
    const compact = viewportProfile.compact || usableHeight < 620;
    const logo = menuLogoLayout();
    const selectorHalfHeight = glassSelectorHeight(compact ? 70 : 82) * 0.5;
    const firstY = Math.max(
      safeArea.top + usableHeight * (compact ? 0.43 : 0.45),
      logo.bottom + selectorHalfHeight + 10
    );
    const lastLimit = H - safeArea.bottom - selectorHalfHeight - 38;
    const availableSpacing = items.length > 1 ? (lastLimit - firstY) / (items.length - 1) : 0;
    const spacing = items.length > 1 ? clampLayout(availableSpacing, compact ? 52 : 62, compact ? 68 : 82) : 0;
    const centerY = firstY + spacing * (items.length - 1) * 0.5;
    const offset = (items.length - 1) * spacing * 0.5;
    for (let i = 0; i < items.length; i++) {
      items[i].y = centerY - offset + i * spacing;
    }
  }

  let layoutRaf = 0;
  function scheduleUpdateLayout() {
    if (layoutRaf) return;
    layoutRaf = requestAnimationFrame(() => {
      layoutRaf = 0;
      updateLayout();
    });
  }
  window.addEventListener("resize", scheduleUpdateLayout);
  if (isTelegramWebApp) {
    for (const name of ["viewportChanged", "safeAreaChanged", "contentSafeAreaChanged", "fullscreenChanged"]) {
      try { telegramWebApp.onEvent?.(name, scheduleUpdateLayout); } catch {}
    }
  }
  window.addEventListener("orientationchange", () => setTimeout(updateLayout, 120));
  window.visualViewport?.addEventListener("resize", scheduleUpdateLayout);
  window.visualViewport?.addEventListener("scroll", scheduleUpdateLayout);
  telegramWebApp?.onEvent?.("viewportChanged", scheduleUpdateLayout);
  document.addEventListener?.("touchmove", (evt) => evt.preventDefault(), { passive: false });
  document.addEventListener?.("gesturestart", (evt) => evt.preventDefault(), { passive: false });
  requestPortraitOrientation();
  updateLayout();
  setTimeout(updateLayout, 100);
  setTimeout(updateLayout, 450);
  setTimeout(updateLayout, 500);

  function randomBetween(range) {
    return range[0] + Math.random() * (range[1] - range[0]);
  }

  function stopAmbientSoundscape() {
    ambientState.running = false;
    for (const timer of ambientState.timers) clearTimeout(timer);
    ambientState.timers.clear();
    for (const timer of ambientState.envelopes.values()) clearInterval(timer);
    ambientState.envelopes.clear();
    for (const audio of ambientState.active) {
      audio.pause();
      audio.currentTime = 0;
    }
    ambientState.active.clear();
  }

  function scheduleAmbientChannel(channel, firstRun = false) {
    if (!ambientState.running) return;
    const delaySeconds = firstRun ? randomBetween([0.8, Math.max(1.5, channel.delay[0] * 0.45)]) : randomBetween(channel.delay);
    const timer = setTimeout(() => {
      ambientState.timers.delete(timer);
      if (!ambientState.running || !state.musicEnabled || !state.ambientEnabled) return;
      const file = channel.files[Math.floor(Math.random() * channel.files.length)];
      const audio = new Audio(`${ORIGINAL_ASSET_ROOT}/audio/${file}`);
      const loopFor = channel.loopFor ? randomBetween(channel.loopFor) : 0;
      const fadeIn = Math.min(channel.fadeIn || 0, loopFor || Infinity);
      const fadeOut = Math.min(channel.fadeOut || 0, loopFor || Infinity);
      const startedAt = performance.now();
      audio.loop = loopFor > 0;
      audio.volume = fadeIn > 0 ? 0 : channel.volume;
      ambientState.active.add(audio);

      let envelopeTimer = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (envelopeTimer !== null) clearInterval(envelopeTimer);
        ambientState.envelopes.delete(audio);
        audio.pause();
        ambientState.active.delete(audio);
        scheduleAmbientChannel(channel);
      };
      if (loopFor > 0) {
        envelopeTimer = setInterval(() => {
          const elapsed = (performance.now() - startedAt) / 1000;
          const fadeInGain = fadeIn > 0 ? Math.min(1, elapsed / fadeIn) : 1;
          const fadeOutGain = fadeOut > 0 ? Math.min(1, Math.max(0, loopFor - elapsed) / fadeOut) : 1;
          audio.volume = channel.volume * Math.min(fadeInGain, fadeOutGain);
          if (elapsed >= loopFor) finish();
        }, 100);
        ambientState.envelopes.set(audio, envelopeTimer);
      } else {
        audio.addEventListener("ended", finish, { once: true });
        audio.addEventListener("error", finish, { once: true });
      }
      audio.play().catch(finish);
    }, delaySeconds * 1000);
    ambientState.timers.add(timer);
  }

  function startAmbientSoundscape() {
    if (ambientState.running || !state.musicEnabled || !state.ambientEnabled || !audioUnlocked) return;
    ambientState.running = true;
    for (const channel of ambientChannels) scheduleAmbientChannel(channel, true);
  }

  function syncMusic() {
    if (state.musicEnabled && state.ambientEnabled && audioUnlocked) startAmbientSoundscape();
    else stopAmbientSoundscape();
  }

  function playSfx(name, volumeScale = 1, playbackRate = 1) {
    triggerHaptic(name);
    const event = sfxEvents[name];
    if (!state.musicEnabled || !state.sfxEnabled || !audioUnlocked || !event) return;
    const now = performance.now() / 1000;
    if (now - (sfxLastPlayed.get(name) || -Infinity) < (event.minInterval || 0)) return;
    sfxLastPlayed.set(name, now);
    const file = event.files[Math.floor(Math.random() * event.files.length)];
    if (playSfxBuffer(file, Math.min(1, event.volume * volumeScale), playbackRate)) return;
    const sound = new Audio(`${ORIGINAL_ASSET_ROOT}/audio/${file}`);
    sound.volume = Math.min(1, event.volume * volumeScale);
    if (playbackRate !== 1) {
      sound.preservesPitch = false;
      sound.playbackRate = playbackRate;
    }
    sound.play().catch(() => {});
  }

  function toggleAmbient() {
    state.ambientEnabled = !state.ambientEnabled;
    try { localStorage.setItem("liquaAmbientEnabled", String(state.ambientEnabled)); } catch {}
    syncMusic();
  }

  function toggleSfx() {
    state.sfxEnabled = !state.sfxEnabled;
    try { localStorage.setItem("liquaSfxEnabled", String(state.sfxEnabled)); } catch {}
  }

  function toggleMusic() {
    state.musicEnabled = !state.musicEnabled;
    try {
      localStorage.setItem("liquaMusicEnabled", String(state.musicEnabled));
    } catch {}
    syncMusic();
  }

  function setUiLanguage(language) {
    uiLanguage = ["en", "zh", "ru", "kk", "be", "tt"].includes(language) ? language : "en";
    isChineseUi = uiLanguage === "zh";
    isRussianUi = uiLanguage === "ru";
    isKazakhUi = uiLanguage === "kk";
    isBelarusianUi = uiLanguage === "be";
    isTatarUi = uiLanguage === "tt";
    uiFont = universalUiFont;
    if (document.fonts) {
      document.fonts.load(`900 24px ${uiFont}`, isChineseUi ? "主游戏" : "Aa Яя Әә");
    }
    try {
      localStorage.setItem("liquaUiLanguage", uiLanguage);
    } catch {}
  }

  function isInfinityMode() {
    return levelConfig[state.level]?.infinity === true;
  }

  function isScoreAttackMode() {
    return levelConfig[state.level]?.scoreAttack === true;
  }

  function isIpaMode() {
    return Boolean(levelConfig[state.level]?.ipaMode);
  }

  function isIpaCampaign() {
    return levelConfig[state.level]?.ipaMode === "campaign";
  }

  function shouldShowMainGestureHint() {
    const config = levelConfig[state.level];
    return config?.ipaMode === "campaign" && config.ipaPresetIndex >= 0 && config.ipaPresetIndex <= 4;
  }

  function isIpaTutorial() {
    return levelConfig[state.level]?.ipaMode === "tutorial";
  }

  function activeAttachedPowerUpPreset() {
    const config = levelConfig[state.level];
    if (config?.ipaMode === "zen") {
      for (let preset = state.currentPowerUpPreset; preset >= 0; preset--) {
        if (POWERUP_PRESETS[preset]) return preset;
      }
      return 0;
    }
    return config?.powerUpPreset ?? config?.ipaPowerPreset ?? 0;
  }

  function activePowerUpPresetDefinition(presetId = activeAttachedPowerUpPreset()) {
    const configuredCap = levelConfig[state.level]?.maxAttachedPowerUps;
    const maxAliveCap = Number.isFinite(configuredCap) ? Math.max(0, configuredCap) : Infinity;
    if (liquaReferenceActive("USE_LIQUA_POWERUP_PRESETS")) {
      const referencePreset = liquaReference.powerUps.PRESETS[presetId];
      if (referencePreset) {
        return {
          maxTotalAlive: Math.min(referencePreset.maxAlive, maxAliveCap),
          types: referencePreset.allowedCounts,
        };
      }
    }
    const preset = POWERUP_PRESETS[presetId] || null;
    if (!preset || !Number.isFinite(maxAliveCap)) return preset;
    return {
      maxTotalAlive: Math.min(preset.maxTotalAlive, maxAliveCap),
      types: preset.types,
    };
  }

  function usesAttachedPowerUps() {
    const config = levelConfig[state.level];
    const campaignUsesAttachments = config?.ipaMode === "campaign"
      && config.ipaPresetIndex >= 1
      && config.ipaPresetIndex <= 33;
    const gameTypeUsesAttachments = ["zen", "timeRush", "keepUp", "tornadoTest", "mergeStressTest"].includes(config?.ipaMode);
    return config?.ipaMode === "mergeStressTest"
      || ((campaignUsesAttachments || gameTypeUsesAttachments) && activeAttachedPowerUpPreset() > 0);
  }

  function isIpaKeepUp() {
    return levelConfig[state.level]?.ipaMode === "keepUp";
  }

  function isIpaTimeRush() {
    return levelConfig[state.level]?.ipaMode === "timeRush";
  }

  function isIpaTornadoTest() {
    return levelConfig[state.level]?.ipaMode === "tornadoTest";
  }

  function isIpaMergeStressTest() {
    return levelConfig[state.level]?.ipaMode === "mergeStressTest";
  }
  function isIpaZen() {
    return levelConfig[state.level]?.ipaMode === "zen";
  }

  function mergeStressSpawnButtonRect() {
    const w = Math.min(168, W - safeArea.left - safeArea.right - 48);
    const h = 52;
    return {
      x: (W - w) / 2,
      y: H - safeArea.bottom - h - 24,
      w,
      h,
    };
  }

  function mergeStressSpawnButtonHit(p) {
    if (!isIpaMergeStressTest()) return false;
    const rect = mergeStressSpawnButtonRect();
    return p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
  }

  function spawnMergeStressBatch() {
    const config = levelConfig[state.level] || {};
    const speciesCount = Math.max(1, config.colorCount || ipaMergeColors.length);
    const colorLimit = Math.min(speciesCount, ipaMergeColors.length);
    const colorIndex = state.mergeStressColorIndex % colorLimit;
    const color = ipaMergeColors[colorIndex];
    state.mergeStressColorIndex = (state.mergeStressColorIndex + 1) % colorLimit;
    const count = 15;
    const r = standardBlobRadius();
    const columns = 5;
    const spacingX = Math.max(r * 1.34, (W - safeArea.left - safeArea.right - r * 2.2) / Math.max(1, columns - 1));
    const startX = W / 2 - spacingX * (columns - 1) * 0.5;
    const startY = safeArea.top - r - 34;
    for (let i = 0; i < count; i++) {
      const column = i % columns;
      const row = Math.floor(i / columns);
      const x = Math.max(safeArea.left + r, Math.min(W - safeArea.right - r, startX + column * spacingX + (Math.random() - 0.5) * r * 0.28));
      const y = startY - row * r * 1.22 - Math.random() * r * 0.24;
      const blob = spawnBlob(x, y, false, r, true, color);
      if (i === Math.floor(count / 2)) {
        blob.powerUp = { type: PowerUpType.Bomb, age: 0 };
        blob.powerUpSpawnLock = true;
      }
      blob.vx += (column - 2) * 0.035;
      blob.vy += row * 0.045;
    }
    state.controlledId = null;
    state.selected.clear();
    state.pointer.active = false;
    state.noSpacePressureActive = false;
    state.spawnBlockConfirmedByAttempt = false;
    state.blockedSpawnAttempts = 0;
    state.overflowPressure = 0;
    state.noSpaceBlockedFor = 0;
    state.noSpaceClearFor = 0;
    state.dangerTimer = null;
    playSfx("ui", 0.65);
    addFloatingScore(colorCountText(count), W / 2, Math.max(safeArea.top + 98, H * 0.2), 18, 1.05);
  }

  function hideEdgeGameplayBugs() {
    return isIpaTimeRush() || isIpaKeepUp() || isIpaTornadoTest() || isIpaMergeStressTest();
  }

  function shouldShowPopTimerRing() {
    const config = levelConfig[state.level];
    return Boolean(config?.ipaMode);
  }

  function isCoreProgressCampaignLevel() {
    const config = levelConfig[state.level];
    return config?.ipaMode === "campaign";
  }

  function isLevel29TornadoFocus() {
    return false;
  }

  function isLevel31EndgameVariation() {
    return false;
  }

  function isLevel32MaxChaosLayer() {
    return false;
  }

  function isLevel33ControlledEndgameLayer() {
    return false;
  }

  function tornadoFieldRadius(baseRadius = 0) {
    return Math.max(baseRadius, Math.hypot(W, H) * 0.72);
  }

  function beginTornadoField(blob, radius, duration, strength) {
    state.activeTornado = {
      x: W / 2,
      y: H * 0.5,
      sourceX: blob.x,
      sourceY: blob.y,
      radius: tornadoFieldRadius(radius),
      duration,
      totalDuration: duration,
      age: 0,
      strength,
      mergeAssist: true,
    };
  }

  function isLevelComplete() {
    if (isIpaTutorial()) return state.tutorialComplete;
    if (isCoreProgressCampaignLevel()) {
      return state.levelProgress >= getCampaignLevelTarget(levelConfig[state.level]);
    }
    if (isIpaCampaign()) return state.ipaProgress >= 1;
    const target = getTargetScore();
    return Number.isFinite(target) && state.score >= target;
  }

  function coreCampaignScoringLocked() {
    return isCoreProgressCampaignLevel() && isLevelComplete();
  }

  function nextLevelKey() {
    const config = levelConfig[state.level];
    if (config?.ipaMode === "tutorial") return "ipa-0";
    if (config?.ipaMode === "campaign" && config.ipaPresetIndex < ipaLevelPresets.length - 1) {
      return `ipa-${config.ipaPresetIndex + 1}`;
    }
    if (Number.isInteger(state.level) && levelConfig[state.level + 1]) return state.level + 1;
    return null;
  }

  function isFinalCampaignLevel() {
    const config = levelConfig[state.level];
    return state.level === 9 || (config?.ipaMode === "campaign" && config.ipaPresetIndex === ipaLevelPresets.length - 1);
  }

  function isTutorialLevel() {
    return isIpaTutorial();
  }

  function isLevel2Challenge() {
    return state.level === 2;
  }

  function isLevel3Special() {
    return state.level === 3;
  }

  function isLevel4Advanced() {
    return state.level === 4;
  }

  function isLevel5Final() {
    return state.level === 5;
  }

  function isLevel6Freeze() {
    return state.level === 6;
  }

  function isLevel7Clean() {
    return state.level === 7;
  }

  function isWaveLevel() {
    return levelConfig[state.level]?.hasSpiralWave === true;
  }

  function setTutorialStep(step, timer = Infinity) {
    if (!isTutorialLevel()) return;
    state.tutorialStep = step;
    state.tutorialTimer = timer;
  }

  function tutorialTitle() {
    if (!isTutorialLevel()) return "";
    if (state.tutorialStep === "basics") return "BASICS";
    if (state.tutorialStep === "drag") return "DRAG";
    if (state.tutorialStep === "make4") return "MAKE 4";
    if (state.tutorialStep === "ring") return "TIMER RING";
    if (state.tutorialStep === "wait") return "WAIT";
    if (state.tutorialStep === "tap") return "DOUBLE TAP";
    if (state.tutorialStep === "reset") return "TRIPLE TAP";
    if (state.tutorialStep === "popAfterReset") return "POP";
    if (state.tutorialStep === "goal") return isRussianUi || isChineseUi || isBelarusianUi || isTatarUi ? "TUTORIAL TARGET" : "GOAL";
    if (state.tutorialStep === "complete") return "LEVEL COMPLETE";
    return "";
  }

  function tutorialText() {
    if (!isTutorialLevel()) return "";
    if (state.tutorialStep === "basics") return "Drag 4 or more drops of the same color together";
    if (state.tutorialStep === "drag") return "Drag one drop into matching drops";
    if (state.tutorialStep === "make4") return "Make a group of 4 same drops";
    if (state.tutorialStep === "ring") return "The ring means the drop is ready";
    if (state.tutorialStep === "wait") return "Let the ring finish";
    if (state.tutorialStep === "tap") return "Double tap to pop the ready drop";
    if (state.tutorialStep === "reset") return "Triple tap to reset the timer";
    if (state.tutorialStep === "popAfterReset") return "Great. Now pop it";
    if (state.tutorialStep === "goal") return "Collect points";
    if (state.tutorialStep === "complete") return "YOU LEARNED MERGING!";
    return "";
  }

  function powerUpTypeFromUnlock(unlock) {
    if (unlock === "Unknown") return PowerUpType.Unknown;
    if (unlock === "PearlWhite") return PowerUpType.PearlWhite;
    if (unlock === "Tornado") return PowerUpType.Tornado;
    if (unlock === "MonoDeColor") return PowerUpType.MonoDeColor;
    if (unlock === "VoidFreezer") return PowerUpType.VoidFreezer;
    if (unlock === "Bomb") return PowerUpType.Bomb;
    if (unlock === "Painter") return PowerUpType.Painter;
    if (unlock === "BonusScore") return PowerUpType.BonusScore;
    return null;
  }

  function powerUpUnlockTitle(unlock) {
    if (unlock === "Unknown") return "UNKNOWN BUG";
    if (unlock === "PearlWhite") return "PEARL BUG";
    if (unlock === "Tornado") return "TORNADO BUG";
    if (unlock === "MonoDeColor") return "MONO BUG";
    if (unlock === "VoidFreezer") return "VOID BUG";
    if (unlock === "Bomb") return "BOMB BUG";
    if (unlock === "Painter") return "PAINTER BUG";
    return "BONUS BUG";
  }

  function powerUpUnlockText(unlock) {
    if (unlock === "Unknown") return "Pop a drop with this bug to reveal and activate a random bonus bug.";
    if (unlock === "PearlWhite") return "Pop a drop with this bug to create a pearl that gathers the most common color.";
    if (unlock === "Tornado") return "Pop a drop with this bug to create a tornado that moves nearby drops.";
    if (unlock === "MonoDeColor") return "Pop a drop with this bug to hide drop colors for a short time. Remember where the colors were.";
    if (unlock === "VoidFreezer") return "Pop a drop with this bug to create frozen void drops. Use bombs to clear them.";
    if (unlock === "Bomb") return "Pop a drop with this bug to blast nearby drops.";
    if (unlock === "Painter") return "Pop a drop with this bug to paint nearby drops the same color.";
    return "Pop a drop with this bug to get extra score. Bigger groups give a bigger bonus.";
  }

  function spawnPowerUpIntroDrop(x, y, color, makeControlled = false) {
    const blob = spawnBlob(x, y, makeControlled, standardBlobRadius(), false, color);
    blob.vx = 0;
    blob.vy = makeControlled ? 0.42 : 0.08;
    blob.spawnAge = 1;
    return blob;
  }

  function spawnPowerUpIntroScene(type) {
    const r = standardBlobRadius();
    const baseY = Math.max(safeArea.top + 210, H * 0.38);
    const mainColor = colors[Math.min(2, colors.length - 1)];
    const owner = spawnBlob(W / 2, safeArea.top - r - 42, true, r, true, mainColor);
    owner.powerUp = { type };
    owner.vx = 0;
    owner.vy = 0.58;
    owner.enteringFromTop = true;
    owner.spawnAge = 0;

    spawnPowerUpIntroDrop(W / 2 - r * 1.12, baseY, mainColor);
    spawnPowerUpIntroDrop(W / 2 + r * 1.12, baseY, mainColor);
    spawnPowerUpIntroDrop(W / 2, baseY + r * 0.95, mainColor);

    const sideColors = [colors[0], colors[1], colors[3], colors[4], colors[5], colors[6], colors[7]].filter(Boolean);
    const extra = [
      [W / 2 - r * 2.4, baseY + r * 1.65, sideColors[0]],
      [W / 2 + r * 2.4, baseY + r * 1.65, sideColors[1]],
      [W / 2 - r * 1.8, baseY + r * 2.85, sideColors[2]],
      [W / 2 + r * 1.8, baseY + r * 2.85, sideColors[3]],
    ];
    if ([PowerUpType.Bomb, PowerUpType.VoidFreezer, PowerUpType.MonoDeColor, PowerUpType.Tornado].includes(type)) {
      extra.forEach(([x, y, color]) => spawnPowerUpIntroDrop(x, y, color || colors[0]));
    }
    if (type === PowerUpType.Painter) {
      extra.slice(0, 3).forEach(([x, y, color]) => spawnPowerUpIntroDrop(x, y, color || colors[0]));
    }
    if (type === PowerUpType.PearlWhite) {
      spawnPowerUpIntroDrop(W / 2 - r * 2.6, baseY + r * 2.35, mainColor);
      spawnPowerUpIntroDrop(W / 2 + r * 2.6, baseY + r * 2.35, mainColor);
      spawnPowerUpIntroDrop(W / 2, baseY + r * 3.25, mainColor);
    }
    state.spawnTimer = Infinity;
    state.powerUpSpawnTimer = Infinity;
    addFloatingScore(t("MAKE 4"), W / 2, safeArea.top + 116, isChineseUi ? 17 : 16, 2.2);
  }

  function beginPowerUpIntro(levelNum, type) {
    state.powerUpIntroActive = true;
    state.powerUpIntroType = type;
    state.powerUpIntroLevel = levelNum;
    state.powerUpIntroFinishTimer = 0;
    state.powerUpIntroAutoTimer = 5.2;
    state.spawnTimer = Infinity;
    state.powerUpSpawnTimer = Infinity;
    spawnPowerUpIntroScene(type);
  }

  function startRealLevelAfterPowerUpIntro() {
    const levelToStart = state.powerUpIntroLevel;
    if (levelToStart === null || levelToStart === undefined) return;
    resetGame(levelToStart, { skipPowerUpIntro: true, skipUnlockHelp: true });
  }

  function completePowerUpIntroIfNeeded(type) {
    if (!state.powerUpIntroActive || state.powerUpIntroType !== type || state.powerUpIntroFinishTimer > 0) return;
    state.powerUpIntroFinishTimer = 0.9;
    state.powerUpIntroAutoTimer = 0;
    state.spawnTimer = Infinity;
    state.powerUpSpawnTimer = Infinity;
    addFloatingScore(t("LEVEL START"), W / 2, safeArea.top + 132, isChineseUi ? 18 : 17, 1.0);
  }

  function updatePowerUpIntro(dt) {
    if (state.powerUpIntroPending && state.powerUpIntroAutoTimer > 0) {
      state.powerUpIntroAutoTimer = Math.max(0, state.powerUpIntroAutoTimer - dt);
      if (state.powerUpIntroAutoTimer <= 0) {
        confirmPowerUpUnlockOverlay();
        return;
      }
    }
    if (!state.powerUpIntroActive) return;
    if (state.powerUpIntroFinishTimer > 0) {
      state.powerUpIntroFinishTimer = Math.max(0, state.powerUpIntroFinishTimer - dt);
      if (state.powerUpIntroFinishTimer <= 0) startRealLevelAfterPowerUpIntro();
      return;
    }
    if (state.powerUpIntroAutoTimer > 0) {
      state.powerUpIntroAutoTimer = Math.max(0, state.powerUpIntroAutoTimer - dt);
      if (state.powerUpIntroAutoTimer <= 0 || state.blobs.length === 0) {
        addFloatingScore(t("LEVEL START"), W / 2, safeArea.top + 132, isChineseUi ? 18 : 17, 0.8);
        startRealLevelAfterPowerUpIntro();
      }
    }
  }

  function isSecretDropTutorialLevel(config = levelConfig[state.level]) {
    return config?.ipaMode === "campaign" && campaignLevelNumberForConfig(config) === 14;
  }

  function spawnSecretDropIntroScene() {
    const config = levelConfig[state.level] || {};
    const speciesCount = Math.max(4, Math.min(colors.length, config.speciesCount || config.colorCount || 4));
    const candidates = colors.slice(0, speciesCount)
      .sort(() => Math.random() - 0.5)
      .slice(0, 4);
    const targetColor = candidates[Math.floor(Math.random() * candidates.length)];
    const r = standardBlobRadius();
    const baseY = Math.max(safeArea.top + 300, H * 0.43);
    const positions = [
      [W * 0.27, baseY],
      [W * 0.73, baseY],
      [W * 0.27, baseY + r * 2.35],
      [W * 0.73, baseY + r * 2.35],
    ];

    candidates.forEach((color, index) => {
      const [x, y] = positions[index];
      const blob = spawnBlob(x, y, true, r, false, color);
      blob.isSecret = false;
      blob.hiddenColor = null;
      blob.vx = 0;
      blob.vy = 0;
      blob.spawnAge = 1;
    });

    const secret = spawnBlob(W / 2, safeArea.top - r - 24, true, r, true, targetColor);
    secret.isSecret = true;
    secret.hiddenColor = targetColor;
    secret.vx = 0;
    secret.vy = 0.52;
    secret.spawnAge = 0;
    secret.enteringFromTop = true;
    state.secretBlobSpawned = true;
    state.secretBlobsSpawned = 1;
    state.controlledId = secret.id;
    state.selected = new Set([secret.id]);
    state.pointer.x = secret.x;
    state.pointer.y = secret.y;
  }

  function beginSecretDropIntro(levelNum) {
    state.secretIntroActive = true;
    state.secretIntroLevel = levelNum;
    state.secretIntroSolved = false;
    state.secretIntroFinishTimer = 0;
    state.targetIntroTimer = 0;
    state.spawnTimer = Infinity;
    state.powerUpSpawnTimer = Infinity;
    spawnSecretDropIntroScene();
  }

  function completeSecretDropIntro() {
    if (!state.secretIntroActive || state.secretIntroSolved) return;
    state.secretIntroSolved = true;
    state.secretIntroFinishTimer = 1.15;
    state.pointer.active = false;
    state.spawnTimer = Infinity;
    state.powerUpSpawnTimer = Infinity;
    addFloatingScore(t("RIGHT COLOR!"), W / 2, safeArea.top + 176, isChineseUi ? 18 : 17, 1.05);
  }

  function updateSecretDropIntro(dt) {
    if (!state.secretIntroActive || !state.secretIntroSolved) return;
    state.secretIntroFinishTimer = Math.max(0, state.secretIntroFinishTimer - dt);
    if (state.secretIntroFinishTimer > 0) return;
    const levelToStart = state.secretIntroLevel;
    if (levelToStart === null || levelToStart === undefined) return;
    resetGame(levelToStart, { skipSecretDropIntro: true });
  }

  function showLevel2Helper(text, timer = 2.2) {
    if (!isLevel2Challenge()) return;
    state.level2HelperText = text;
    state.level2HelperTimer = timer;
  }

  function showLevel3Helper(text, timer = 2.4) {
    if (!isLevel3Special()) return;
    state.level3HelperText = text;
    state.level3HelperTimer = timer;
  }

  function showLevel4Helper(text, timer = 2.4) {
    if (!isLevel4Advanced()) return;
    state.level4HelperText = text;
    state.level4HelperTimer = timer;
  }

  function showLevel5Helper(text, timer = 2.4) {
    if (!isLevel5Final()) return;
    state.level5HelperText = text;
    state.level5HelperTimer = timer;
  }

  function showLevel6Helper(text, timer = 2.4) {
    if (!isLevel6Freeze()) return;
    state.level6HelperText = text;
    state.level6HelperTimer = timer;
  }

  function showLevel7Helper(text, timer = 2.4) {
    if (!isLevel7Clean()) return;
    state.level7HelperText = text;
    state.level7HelperTimer = timer;
  }

  function loadInfinityScores() {
    try {
      const saved = JSON.parse(localStorage.getItem("liquaInfinityScores") || "[]");
      return Array.isArray(saved) ? saved.filter(Number.isFinite).slice(0, 5) : [];
    } catch {
      return [];
    }
  }

  function saveInfinityScore() {
    if (!isInfinityMode() || state.infinityScoreSaved) return loadInfinityScores();
    state.infinityScoreSaved = true;
    const scores = [...loadInfinityScores(), state.score]
      .sort((left, right) => right - left)
      .slice(0, 5);
    try {
      localStorage.setItem("liquaInfinityScores", JSON.stringify(scores));
    } catch {}
    return scores;
  }

  function loadEndlessBestScore() {
    try {
      return Math.max(0, Number(localStorage.getItem("liquaEndlessBestScore")) || 0);
    } catch {
      return 0;
    }
  }

  function saveEndlessBestScore() {
    if (!isIpaZen() || !ENDLESS_START_CONFIG.saveHighScore || state.score <= state.endlessBestScore) return;
    state.endlessBestScore = state.score;
    try {
      localStorage.setItem("liquaEndlessBestScore", String(state.endlessBestScore));
    } catch {}
  }

  function loadKeepUpBestScore() {
    try {
      return Math.max(0, Number(localStorage.getItem("liquaKeepUpBestScore")) || 0);
    } catch {
      return 0;
    }
  }

  function saveKeepUpBestScore() {
    if (!isIpaKeepUp() || state.score <= state.keepUpBestScore) return;
    state.keepUpBestScore = state.score;
    try {
      localStorage.setItem("liquaKeepUpBestScore", String(state.keepUpBestScore));
    } catch {}
  }

  function unlockAudio() {
    audioUnlocked = true;
    initSfxAudioContext();
    syncMusic();
  }

  // ---- Sound effects through Web Audio -------------------------------------------
  // One AudioContext, unlocked by the first touch, plays every effect. iOS (and
  // Telegram's WKWebView) block HTMLAudio started outside a touch, ignore its
  // volume, and a fresh <audio> per pop is expensive there.
  let sfxAudioCtx = null;
  let sfxMasterGain = null;
  const sfxBuffers = new Map();
  function initSfxAudioContext() {
    if (sfxAudioCtx) { resumeSfxAudioContext(); return; }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      sfxAudioCtx = new AudioCtx();
      sfxMasterGain = sfxAudioCtx.createGain();
      sfxMasterGain.connect(sfxAudioCtx.destination);
      // A silent blip inside the touch fully unlocks output on iOS.
      const blip = sfxAudioCtx.createBuffer(1, 1, 22050);
      const source = sfxAudioCtx.createBufferSource();
      source.buffer = blip;
      source.connect(sfxAudioCtx.destination);
      source.start(0);
      resumeSfxAudioContext();
    } catch {
      sfxAudioCtx = null;
      return;
    }
    const files = new Set();
    for (const event of Object.values(sfxEvents)) for (const file of event.files) files.add(file);
    for (const file of files) loadSfxBuffer(file);
  }
  function resumeSfxAudioContext() {
    if (sfxAudioCtx && sfxAudioCtx.state !== "running") {
      try { sfxAudioCtx.resume?.().catch?.(() => {}); } catch {}
    }
  }
  function loadSfxBuffer(file) {
    if (sfxBuffers.has(file)) return;
    sfxBuffers.set(file, null);
    fetch(`${ORIGINAL_ASSET_ROOT}/audio/${file}`)
      .then((response) => response.arrayBuffer())
      .then((data) => new Promise((resolve, reject) => {
        // Callback form too: older Safari has no promise-returning decodeAudioData.
        const result = sfxAudioCtx.decodeAudioData(data, resolve, reject);
        if (result?.then) result.then(resolve, reject);
      }))
      .then((buffer) => sfxBuffers.set(file, buffer))
      .catch(() => sfxBuffers.delete(file));
  }
  function playSfxBuffer(file, volume, playbackRate) {
    const buffer = sfxAudioCtx && sfxBuffers.get(file);
    if (!buffer) return false;
    resumeSfxAudioContext();
    const source = sfxAudioCtx.createBufferSource();
    source.buffer = buffer;
    if (playbackRate !== 1) source.playbackRate.value = playbackRate;
    const gain = sfxAudioCtx.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(sfxMasterGain);
    source.start(0);
    return true;
  }
  // iOS suspends the context when the app goes to the background: wake it on the next touch.
  window.addEventListener("pointerdown", resumeSfxAudioContext, { capture: true });

  window.addEventListener("pointerdown", unlockAudio, { once: true, capture: true });
  window.addEventListener("keydown", unlockAudio, { once: true, capture: true });

  class Blob {
    constructor(x, y, r, color, id, isSecret = false, type = "normal") {
      this.id = id;
      this.x = x;
      this.y = y;
      this.px = x;
      this.py = y;
      this.vx = (Math.random() - 0.5) * 0.4;
      this.vy = (Math.random() - 0.5) * 0.4;
      this.r = r;
      this.color = color;
      this.isSecret = isSecret;
      this.hiddenColor = isSecret ? color : null;
      this.type = type;
      this.powerUp = null;
      this.frozen = false;
      this.frozenVoid = false;
      this.isMono = false;
      this.inactive = false;
      this.state = "active";
      this.colorFlash = 0;
      this.mergeAssistTimer = 0;
      this.mergeVisualFromRadius = r;
      this.mergeGrowthAge = 0;
      this.mergeGrowthDuration = 0;
      this.squish = 0;
      this.deformTimer = 0;
      this.phase = Math.random() * Math.PI * 2;
      this.pop = 0;
      this.mergeCount = 1;
      this.popTimer = null;
      this.spawnAge = 1;
      this.enteringFromTop = false;
      this.entryLastY = y;
      this.entryStallTime = 0;
      this.contactAngle = 0;
      this.contactStrength = 0;
      this.contactPatches = [];
      this.innerCompression = 0;
      this.stallTime = 0;
      this.settleFrames = 0;
      this.escapeBias = Math.random() < 0.5 ? -1 : 1;
      this.lastFlowX = x;
      this.lastFlowY = y;
      this.maxMergeTextTimer = 0;
      this.maxMergeTextCooldown = 0;
      this.mergeBlockedTimer = 0;
      this.pendingExplosion = false;
      this.exploding = false;
      this.softNodes = [];
      this.setSoftNodeCount(NEW_DROP_PHYSICS.softPoints);
    }

    setSoftNodeCount(count) {
      const nextCount = Math.max(8, Math.min(80, Math.round(count)));
      if (this.softNodes.length === nextCount) return;
      const previous = this.softNodes;
      this.softNodes = Array.from({ length: nextCount }, (_, index) => {
        const angle = index / nextCount * Math.PI * 2;
        const old = previous.length ? previous[Math.round(index / nextCount * previous.length) % previous.length] : null;
        return {
          angle,
          offset: old ? old.offset : (Math.random() - 0.5) * 0.05,
          velocity: old ? old.velocity * 0.6 : 0,
        };
      });
    }

    preserveSoftArea() {
      if (!this.softNodes.length) return;
      const average = this.softNodes.reduce((sum, node) => sum + node.offset, 0) / this.softNodes.length;
      for (const node of this.softNodes) node.offset -= average * 0.82;
    }

    effectiveInnerRadiusRatio() {
      const base = Math.max(0.08, Math.min(0.92, NEW_DROP_PHYSICS.innerRadius));
      const squeeze = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.innerSqueeze || 0));
      const pressure = Math.max(0, Math.min(1, this.innerCompression || 0));
      return Math.max(0.06, base * (1 - squeeze * pressure * 0.82));
    }

    effectiveSpokeDepth() {
      const depth = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.spokeDepth || 0));
      const squeezeDepth = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.innerSqueeze || 0))
        * Math.max(0, Math.min(1, this.innerCompression || 0));
      return Math.max(depth, squeezeDepth);
    }

    dentSoftBody(nx, ny, amount, width = 0.82) {
      const hitAngle = Math.atan2(ny, nx);
      const spokeDepthValue = Math.max(0, Math.min(5, NEW_DROP_PHYSICS.spokeDepth || 0));
      const spokeDepth = this.effectiveSpokeDepth();
      const spokeDepthOverdrive = 1 + Math.max(0, spokeDepthValue - 1) * 0.15;
            const maximumDentImpulse = 0.78 + spokeDepth * 0.42;
      const dent = Math.min(Math.max(0, amount) * NEW_DROP_PHYSICS.softness, maximumDentImpulse);
      if (dent <= 0) return;
      const deepResponse = (1 + spokeDepth * 1.5) * spokeDepthOverdrive;
      const bendDent = dent * NEW_DROP_PHYSICS.spokeBend * deepResponse;
      const spokeWarpT = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.spokeWarp / 2.5));
      const fullTurn = Math.PI * 2;
      const edge = width + 1e-6;
      const wrapStart = fullTurn - edge;
      const wrapEnd = fullTurn + edge;
      const widthDivisor = Math.max(0.001, width);
      const rimVelocity = 0.0015 + spokeWarpT * 0.0045;
      const rimOffset = 0.0005 + spokeWarpT * 0.0022;
      for (const node of this.softNodes) {
        const difference = node.angle - hitAngle;
        const separation = Math.abs(difference);
        let smooth = 0;
        let rimWave = 0;
        // The short angular distance is either separation or its distance to
        // a full turn here. Use the original calculation near either edge.
        const outsideDent = separation <= 3 * Math.PI && separation > edge
          && (separation < wrapStart || separation > wrapEnd);
        if (!outsideDent) {
          const delta = Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)));
          if (delta < width) {
            const normalized = Math.max(0, Math.min(1, delta / widthDivisor));
            smooth = 0.5 + Math.cos(Math.PI * normalized) * 0.5;
            rimWave = Math.sin(Math.PI * normalized);
          }
        }
        const rim = rimWave * rimWave;
        node.velocity -= bendDent * smooth * 0.058;
        node.offset -= bendDent * smooth * 0.019;
        node.velocity += bendDent * rim * rimVelocity;
        node.offset += bendDent * rim * rimOffset;
      }
      this.preserveSoftArea();
    }

    updateSoftBody(dt) {
      if (!this.softNodes.length) return;
      const frameScale = Math.max(0.25, Math.min(2, dt * 60));
      const springStrength = 0.32 * NEW_DROP_PHYSICS.elasticity;
      const elasticityT = Math.max(0, Math.min(1, (NEW_DROP_PHYSICS.elasticity - 0.15) / 2.35));
      const damping = 0.82 + (0.54 - 0.82) * elasticityT;
      const renderScale = 0.54 + (0.82 - 0.54) * NEW_DROP_PHYSICS.speedWarp / 2;
      const baseVisibleDent = 0.105 + NEW_DROP_PHYSICS.speedWarp * 0.045 + NEW_DROP_PHYSICS.softness * 0.03;
      const spokeDepthValue = Math.max(0, Math.min(5, NEW_DROP_PHYSICS.spokeDepth || 0));
      const spokeDepth = this.effectiveSpokeDepth();
      const innerRadiusLimit = Math.max(baseVisibleDent, 1 - this.effectiveInnerRadiusRatio() + 0.16);
      const visibleDentLimit = baseVisibleDent + (innerRadiusLimit - baseVisibleDent) * spokeDepth;
      const maxDent = visibleDentLimit / Math.max(0.35, renderScale);
      const maxBulge = maxDent + 0.04;
      const phaseId = Number.isFinite(this.id) ? this.id : (this.physicsId || 0);
      const wave = Math.sin(this.phase * 0.96 + phaseId) * 0.0015 * 0.25;
      const velocityDamping = Math.pow(damping, frameScale);
      for (const node of this.softNodes) {
        node.velocity = (node.velocity - node.offset * springStrength * frameScale + wave) * velocityDamping;
        node.offset = Math.max(-maxDent, Math.min(maxBulge, node.offset + node.velocity * frameScale));
      }
      const passageSmoothing = spokeDepth * Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeezeThrough || 0));
      const smoothingPasses = 1 + Math.round(passageSmoothing * 2);
      // Scratch storage belongs to the blob and survives subsequent fixed steps.
      if (this.softScratchOffsets?.length !== this.softNodes.length) {
        this.softScratchOffsets = new Float64Array(this.softNodes.length);
        this.softScratchVelocities = new Float64Array(this.softNodes.length);
      }
      const offsets = this.softScratchOffsets;
      const velocities = this.softScratchVelocities;
      for (let pass = 0; pass < smoothingPasses; pass++) {
        for (let index = 0; index < this.softNodes.length; index++) {
          offsets[index] = this.softNodes[index].offset;
          velocities[index] = this.softNodes[index].velocity;
        }
        for (let index = 0; index < this.softNodes.length; index++) {
          const prev = (index - 1 + this.softNodes.length) % this.softNodes.length;
          const next = (index + 1) % this.softNodes.length;
          this.softNodes[index].offset = offsets[index] * 0.56 + (offsets[prev] + offsets[next]) * 0.22;
          this.softNodes[index].velocity = velocities[index] * 0.72 + (velocities[prev] + velocities[next]) * 0.14;
        }
      }
      if (passageSmoothing > 0.01) {
        for (let index = 0; index < this.softNodes.length; index++) offsets[index] = this.softNodes[index].offset;
        const curvatureLimit = 0.12 + (0.055 - 0.12) * passageSmoothing;
        for (let index = 0; index < this.softNodes.length; index++) {
          const prev = (index - 1 + this.softNodes.length) % this.softNodes.length;
          const next = (index + 1) % this.softNodes.length;
          const neighborAverage = (offsets[prev] + offsets[next]) * 0.5;
          this.softNodes[index].offset = Math.max(neighborAverage - curvatureLimit, Math.min(neighborAverage + curvatureLimit, this.softNodes[index].offset));
        }
      }
      this.preserveSoftArea();
    }

    softOffsetAt(angle) {
      const count = this.softNodes.length;
      if (!count) return 0;
      const normalized = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const position = normalized / (Math.PI * 2) * count;
      const index = Math.floor(position) % count;
      const fraction = position - Math.floor(position);
      const prev = (index - 1 + count) % count;
      const next = (index + 1) % count;
      const after = (index + 2) % count;
      const sampledOffset = interpolateSoftOffset(this.softNodes, index, prev, next, after, fraction)
        * (0.54 + (0.82 - 0.54) * NEW_DROP_PHYSICS.speedWarp / 2);
      const minimumOffset = -(1 - this.effectiveInnerRadiusRatio());
      return Math.max(minimumOffset, sampledOffset);
    }

    softPointAt(angle, inflate = 1) {
      const radius = this.r * (1 + this.softOffsetAt(angle)) * inflate;
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    }
  }

  function resetGame(levelNum = 1, options = {}) {
    if (levelNum === "ipaDaily") refreshDailyConfig();
    physicsAccumulator = 0;
    state.screen = "game";
    state.resetSerial = (state.resetSerial || 0) + 1;
    state.resultShownAt = 0;
    state.finale = null;
    state.shuffleUsed = false;
    state.shuffleHintShown = false;
    state.gameStartedAt = performance.now();
    bumpStat("games");
    state.levelDangerSeen = false;
    state.levelMaxCombo = 0;
    state.levelStars = 0;
    state.levelStarCriteria = null;
    state.level = levelNum;
    const config = levelConfig[levelNum];
    state.gameFamily = config.ipaMode ? "ipa" : "legacy";
    if (config.ipaMode === "campaign") {
      state.lastIpaStage = levelNum;
      try {
        localStorage.setItem("liquaLastIpaStage", String(levelNum));
      } catch {}
    }
    state.blobs = [];
    const suppressBonusBugs = Boolean(config.ipaMode);
    state.bugs = suppressBonusBugs ? [] : [
      { x: W / 2 + 100, y: safeArea.top + 60, a: 0.2, blink: 1.7 },
    ];
    state.particles = [];
    state.powerUpFlights = [];
    state.bonusBugBursts = [];
    state.mergeBursts = [];
    state.floatingScores = [];
    state.goalRewardFlights = [];
    state.waves = [];
    state.explosionQueue = [];
    state.selected.clear();
    state.controlledId = null;
    state.score = 0;
    state.displayScore = 0;
    state.scorePulse = 0;
    state.targetIntroTimer = hudTargetValue() !== null ? 2.45 : 0;
    state.targetScorePeekTimer = 0;
    state.endlessBestScore = loadEndlessBestScore();
    state.keepUpBestScore = loadKeepUpBestScore();
    state.currentColors = ENDLESS_START_CONFIG.colors;
    state.currentPowerUpPreset = ENDLESS_START_CONFIG.powerUpPreset;
    state.mergeStressColorIndex = 0;
    state.randomOpeningDropsRemaining = ["zen", "timeRush", "keepUp"].includes(config.ipaMode) ? 8 : 0;
    state.spawnColorBag = [];
    state.lastBagColorIndex = -1;
    state.colorRampTimer = 15;
    state.powerRampTimer = 20;
    state.ipaProgress = 0;
    state.levelProgress = 0;
    state.campaignProgressPoints = 0;
    state.toadieProgress = 0.62;
    state.ipaCombo = 0;
    state.ipaComboTimer = 0;
    state.campaignComboCount = 0;
    state.campaignComboTimer = 0;
    state.gameOver = false;
    state.gameOverReason = "";
    state.dangerTimer = null;
    state.noSpacePressureActive = false;
    state.spawnBlockConfirmedByAttempt = false;
    state.blockedSpawnAttempts = 0;
    state.overflowPressure = 0;
    state.noSpaceBlockedFor = 0;
    state.noSpaceClearFor = 0;
    state.paused = false;
    state.elapsedTime = 0;
    state.timer = config.timer;
    state.maxBlobs = config.maxBlobs;
    state.spawnTimer = 0;
    const spawnCycle = campaignSpawnCycleConfig(config);
    state.spawnBatchRemaining = randomCampaignBatchSize(spawnCycle);
    state.spawnCyclePauseActive = false;
    state.nextId = 1;
    state.secretBlobSpawned = false;
    state.secretBlobsSpawned = 0;
    state.lastTapBlobId = null;
    state.lastTapTime = 0;
    state.lastTapCount = 0;
    state.pendingReadyPop = null;
    state.mergesSinceBomb = 0;
    state.bombQueued = false;
    state.lastBombTime = 0;
    state.lastBonusDropTime = -999;
    const attachedPreset = activeAttachedPowerUpPreset();
    state.powerUpSpawnTimer = attachedPreset > 0 && activePowerUpPresetDefinition(attachedPreset) ? 3.5 : Infinity;
    state.powerUpSpawnSequence = 0;
    state.monoEffectActive = false;
    state.monoEffectTimer = 0;
    state.activeTornado = null;
    state.activePearlHarmonizer = null;
    const expectedUnlock = POWERUP_UNLOCK_LEVELS[config.level];
    const showsUnlock = Boolean(expectedUnlock && config.unlock === expectedUnlock);
    const startsPowerUpIntro = showsUnlock && !options.skipPowerUpIntro;
    const startsSecretDropIntro = isSecretDropTutorialLevel(config) && !options.skipSecretDropIntro;
    const showUnlockHelp = showsUnlock && !options.skipUnlockHelp;
    if (showUnlockHelp) state.targetIntroTimer = 0;
    state.powerUpUnlockTitle = showsUnlock ? powerUpUnlockTitle(expectedUnlock) : "";
    state.powerUpUnlockType = showsUnlock ? powerUpTypeFromUnlock(expectedUnlock) : null;
    state.powerUpUnlockText = showsUnlock ? powerUpUnlockText(expectedUnlock) : "";
    state.powerUpUnlockTimer = showUnlockHelp ? (startsPowerUpIntro ? Infinity : 7.5) : 0;
    state.powerUpIntroPending = startsPowerUpIntro && showUnlockHelp;
    state.powerUpIntroActive = false;
    state.powerUpIntroType = null;
    state.powerUpIntroLevel = null;
    state.powerUpIntroFinishTimer = 0;
    state.powerUpIntroAutoTimer = 0;
    state.secretIntroActive = false;
    state.secretIntroLevel = null;
    state.secretIntroSolved = false;
    state.secretIntroFinishTimer = 0;
    state.infinityScoreSaved = false;
    state.completionSoundPlayed = false;
    state.dangerSoundActive = false;
    state.gameOverSoundPlayed = false;
    state.toadieAlarmActive = false;
    state.tutorialStep = null;
    state.tutorialTimer = 0;
    state.tutorialHasDragged = false;
    state.tutorialHasMerged = false;
    state.tutorialCanSpawn = !isTutorialLevel();
    state.tutorialDragStart = null;
    state.tutorialScriptTimer = isTutorialLevel() ? 0.3 : 0;
    state.tutorialScriptStarted = false;
    state.tutorialComplete = false;
    state.tutorialReadyCount = 0;
    state.tutorialLastReadyBlobId = null;
    state.tutorialPopCount = 0;
    state.tutorialTimerResetDone = false;
    state.tutorialGoalActive = false;
    state.tutorialGoalScore = 50;
    state.tutorialScoreAtGoalStart = 0;
    state.tutorialCoachBugVisible = false;
    state.mainGestureHintTimer = shouldShowMainGestureHint() ? 5.2 : 0;
    state.level2HelperText = "";
    state.level2HelperTimer = 0;
    state.level2HasMerged = false;
    state.level2HalfwayShown = false;
    state.level2DangerShown = false;
    state.level3HelperText = "";
    state.level3HelperTimer = 0;
    state.level3SecretAppearedHintShown = false;
    state.level3SecretBonusHintShown = false;
    state.level3HalfwayHintShown = false;
    state.level3DangerHintShown = false;
    state.level4HelperText = "";
    state.level4HelperTimer = 0;
    state.level4IntroTimer = 0;
    state.level4FirstWaveUsed = false;
    state.level4WaveChainHintShown = false;
    state.level4HalfwayHintShown = false;
    state.level4DangerHintShown = false;
    state.spiralWaveActive = false;
    state.spiralWaveTimer = 0;
    state.waveCharges = config.waveCharges || 0;
    state.level5HelperText = "";
    state.level5HelperTimer = 0;
    state.level5IntroTimer = 0;
    state.level5SecretHintShown = false;
    state.level5HalfwayHintShown = false;
    state.level5FinalPushHintShown = false;
    state.level5DangerHintShown = false;
    state.level6HelperText = "";
    state.level6HelperTimer = 0;
    state.level6FreezeHintShown = false;
    state.level6FreezeActivatedHintShown = false;
    state.level6HalfwayHintShown = false;
    state.level6DangerHintShown = false;
    state.freezeActive = false;
    state.freezeTimer = 0;
    state.freezeDropCooldownTimer = 0;
    state.firstFreezeDropSpawned = false;
    state.firstFreezeDropTargetTime = (config.firstFreezeDropMinTime || 8) + Math.random() * ((config.firstFreezeDropMaxTime || 15) - (config.firstFreezeDropMinTime || 8));
    state.level7HelperText = "";
    state.level7HelperTimer = 0;
    state.level7CleanHintShown = false;
    state.level7CleanActivatedHintShown = false;
    state.level7HalfwayHintShown = false;
    state.level7DangerHintShown = false;
    state.cleanDropCooldownTimer = 0;
    state.firstCleanDropSpawned = false;
    state.firstCleanDropTargetTime = (config.firstCleanDropMinTime || 10) + Math.random() * ((config.firstCleanDropMaxTime || 18) - (config.firstCleanDropMinTime || 10));
    if (isTutorialLevel()) {
      state.spawnTimer = Infinity;
    } else if (startsSecretDropIntro) {
      beginSecretDropIntro(levelNum);
    } else if (state.powerUpIntroPending) {
      state.spawnTimer = Infinity;
      state.powerUpSpawnTimer = Infinity;
    } else if (startsPowerUpIntro) {
      beginPowerUpIntro(levelNum, state.powerUpUnlockType);
    } else {
      spawnBlob(W / 2, safeArea.top + 70, true);
      if (levelNum === 2) showLevel2Helper("MERGE TO SCORE", 2.4);
      if (levelNum === 3) showLevel3Helper("SECRET DROPS AHEAD", 2.5);
      if (levelNum === 4) {
        showLevel4Helper("WAVE UNLOCKED", 2.3);
        state.level4IntroTimer = 2;
      }
      if (levelNum === 5) {
        showLevel5Helper("FINAL CHALLENGE", 2.4);
        state.level5IntroTimer = 2;
      }
      if (levelNum === 6) showLevel6Helper("FREEZE DROP UNLOCKED", 2.5);
      if (levelNum === 7) showLevel7Helper("CLEAN DROP UNLOCKED", 2.5);
      if (levelNum === 8 || levelNum === 9 || levelNum === "scoreAttack") {
        addFloatingScore(t("DOUBLE TAP BIG DROPS"), W / 2, safeArea.top + 122, isChineseUi ? 17 : 16, 2.4);
      }
    }
  }

  function spawnIpaTutorialBasics() {
    const r = standardBlobRadius();
    const scriptedDrops = [
      [W * 0.2, colors[0]],
      [W * 0.35, colors[1]],
      [W * 0.72, colors[1]],
      [W * 0.16, colors[2]],
      [W * 0.4, colors[2]],
      [W * 0.64, colors[2]],
      [W * 0.84, colors[2]],
    ];
    for (let index = 0; index < scriptedDrops.length; index++) {
      const [x, color] = scriptedDrops[index];
      const spawnY = safeArea.top - r - 18 - index * 14;
      const blob = spawnBlob(x, spawnY, index === 3, r, true, color);
      blob.vx = 0;
      blob.vy = 0.38 + index * 0.018;
    }
  }

  function spawnIpaTutorialMergeSet(color = colors[2], makeFirstControlled = true) {
    const r = standardBlobRadius();
    const positions = [W * 0.22, W * 0.42, W * 0.62, W * 0.8];
    for (let index = 0; index < positions.length; index++) {
      const blob = spawnBlob(positions[index], safeArea.top - r - 24 - index * 18, makeFirstControlled && index === 0, r, true, color);
      blob.vx = (index - 1.5) * 0.025;
      blob.vy = 0.42 + index * 0.025;
    }
  }

  function startTutorialGoalStage() {
    if (state.tutorialGoalActive) return;
    state.tutorialGoalActive = true;
    state.tutorialCanSpawn = true;
    state.tutorialCoachBugVisible = false;
    state.score = 0;
    state.displayScore = 0;
    state.scorePulse = 0;
    state.tutorialScoreAtGoalStart = 0;
    state.spawnTimer = 0.45;
    setTutorialStep("goal", Infinity);
  }

  function tutorialGoalProgress() {
    if (!state.tutorialGoalActive) return 0;
    return Math.max(0, state.score - state.tutorialScoreAtGoalStart);
  }

  function standardBlobRadius() {
    return NEW_DROP_PHYSICS.standardRadius;
  }

  function takeBaggedSpawnColor(speciesCount) {
    if (!state.spawnColorBag.length || state.spawnColorBag.some((index) => index >= speciesCount)) {
      state.spawnColorBag = [];
      for (let copy = 0; copy < 2; copy++) {
        for (let index = 0; index < speciesCount; index++) state.spawnColorBag.push(index);
      }
      for (let index = state.spawnColorBag.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [state.spawnColorBag[index], state.spawnColorBag[swapIndex]] = [state.spawnColorBag[swapIndex], state.spawnColorBag[index]];
      }
      if (speciesCount > 1 && state.spawnColorBag[0] === state.lastBagColorIndex) {
        const differentIndex = state.spawnColorBag.findIndex((index) => index !== state.lastBagColorIndex);
        [state.spawnColorBag[0], state.spawnColorBag[differentIndex]] = [state.spawnColorBag[differentIndex], state.spawnColorBag[0]];
      }
    }
    const colorIndex = state.spawnColorBag.shift();
    state.lastBagColorIndex = colorIndex;
    return colors[colorIndex];
  }
  function chooseNormalSpawnColor(config, forcedColor = null) {
    if (forcedColor) return forcedColor;
    const configuredSpecies = isIpaZen() ? state.currentColors : (config.speciesCount || config.colorCount || 5);
    const speciesCount = Math.max(1, Math.min(colors.length, configuredSpecies));
    const hasNormalDrops = state.blobs.some((blob) => blob.type === "normal" && !blob.isSecret && !blob.frozenVoid);
    const randomOpeningMode = ["zen", "timeRush", "keepUp"].includes(config.ipaMode);
    if (randomOpeningMode && state.randomOpeningDropsRemaining > 0) {
      state.randomOpeningDropsRemaining--;
      return takeBaggedSpawnColor(speciesCount);
    }
    if (!liquaReferenceActive("USE_LIQUA_SPAWN")) {
      return takeBaggedSpawnColor(speciesCount);
    }
    const boardUnits = state.blobs
      .filter((blob) => blob.type === "normal" && !blob.isSecret && !blob.frozenVoid)
      .map((blob) => ({
        speciesId: blob.speciesId || Math.max(1, colors.indexOf(blob.color) + 1),
        totalDrops: blobTotalDrops(blob),
      }));
    const speciesId = liquaReference.chooseAdaptiveSpecies(boardUnits, speciesCount);
    return colors[Math.max(0, Math.min(speciesCount - 1, speciesId - 1))];
  }

  function spawnBlob(x, y, makeControlled = false, r = standardBlobRadius(), fromTop = false, forcedColor = null) {
    const config = levelConfig[state.level] || levelConfig[1];
    const hasSecret = config.hasSecret || false;
    const maxSecretBlobs = config.maxSecretBlobs ?? (hasSecret ? 1 : 0);
    const secretChance = config.secretChance ?? 0.15;
    const isInfinity = config.infinity === true;
    const allowsBombs = isInfinity || config.hasBombs === true;
    const bombInterval = config.bombInterval || 120;
    if (allowsBombs && !makeControlled && state.elapsedTime - state.lastBombTime >= bombInterval) {
      state.bombQueued = true;
    }
    const isBomb = allowsBombs && !makeControlled && state.bombQueued;
    const allowsBonusDrops = isInfinity || config.hasBonusDrops === true;
    const bonusCooldown = config.bonusCooldown || 18;
    const bonusChance = config.bonusChance || 0.08;
    const isBonus = allowsBonusDrops && !makeControlled && !isBomb && state.elapsedTime - state.lastBonusDropTime >= bonusCooldown && Math.random() < bonusChance;
    const forceFreeze = config.forceFirstFreezeDrop && !state.firstFreezeDropSpawned && state.elapsedTime >= state.firstFreezeDropTargetTime;
    const randomFreeze = (!config.forceFirstFreezeDrop || state.firstFreezeDropSpawned) && Math.random() < (config.freezeDropChance || 0);
    const isFreeze = config.hasFreezeDrop && !makeControlled && !isBomb && state.freezeDropCooldownTimer <= 0 && (forceFreeze || randomFreeze);
    const forceClean = config.forceFirstCleanDrop && !state.firstCleanDropSpawned && state.elapsedTime >= state.firstCleanDropTargetTime;
    const randomClean = (!config.forceFirstCleanDrop || state.firstCleanDropSpawned) && Math.random() < (config.cleanDropChance || 0);
    const isClean = config.hasCleanDrop && !makeControlled && !isBomb && !isFreeze && state.cleanDropCooldownTimer <= 0 && (forceClean || randomClean);
    const isSecret = hasSecret && !isFreeze && !isClean && !isBonus && state.secretBlobsSpawned < maxSecretBlobs && Math.random() < secretChance && !makeControlled && !isBomb;

    if (isBomb) {
      state.bombQueued = false;
      state.mergesSinceBomb = 0;
      state.lastBombTime = state.elapsedTime;
    }
    if (isBonus) {
      state.lastBonusDropTime = state.elapsedTime;
    }
    if (isSecret) {
      state.secretBlobSpawned = true;
      state.secretBlobsSpawned++;
      if (isLevel3Special() && !state.level3SecretAppearedHintShown) {
        state.level3SecretAppearedHintShown = true;
        showLevel3Helper("BLACK DROP HIDES A COLOR", 2.6);
      }
      if (isLevel5Final() && !state.level5SecretHintShown) {
        state.level5SecretHintShown = true;
        showLevel5Helper("SECRET BONUS AVAILABLE", 2.5);
      }
    }
    if (isFreeze) {
      state.firstFreezeDropSpawned = true;
      state.freezeDropCooldownTimer = config.freezeDropCooldown || 20;
      if (isLevel6Freeze() && !state.level6FreezeHintShown) {
        state.level6FreezeHintShown = true;
        showLevel6Helper("MERGE BLUE DROP TO FREEZE", 2.7);
      }
    }
    if (isClean) {
      state.firstCleanDropSpawned = true;
      state.cleanDropCooldownTimer = config.cleanDropCooldown || 22;
      if (isLevel7Clean() && !state.level7CleanHintShown) {
        state.level7CleanHintShown = true;
        showLevel7Helper("MERGE MINT DROP TO CLEAN", 2.7);
      }
    }

    const color = forcedColor || (isBonus ? bonusColor : (isClean ? cleanColor : (isFreeze ? freezeColor : (isBomb ? bombColor : chooseNormalSpawnColor(config)))));
    const blob = new Blob(x, y, r, color, state.nextId++, isSecret, isBonus ? "bonus" : (isClean ? "clean" : (isFreeze ? "freeze" : (isBomb ? "bomb" : "normal"))));
    blob.speciesId = blob.type === "normal" ? Math.max(1, colors.indexOf(color) + 1) : null;
    blob.isMono = state.monoEffectActive && blob.type === "normal" && !blob.isSecret;
    blob.vx = (Math.random() - 0.5) * 0.9;
    blob.vy = fromTop ? 0.28 + Math.random() * 0.18 : 0.35 + Math.random() * 0.35;
    blob.spawnAge = fromTop ? 0 : 1;
    blob.enteringFromTop = fromTop;
    blob.entryLastY = blob.y;
    blob.entryStallTime = 0;
    state.blobs.push(blob);
    if (makeControlled || state.controlledId === null) {
      state.controlledId = blob.id;
      state.selected = new Set([blob.id]);
      state.pointer.x = blob.x;
      state.pointer.y = blob.y;
    }
    return blob;
  }

  function canPlaceBlob(x, y, r) {
    for (const blob of state.blobs) {
      if (Math.hypot(blob.x - x, blob.y - y) < (blob.r + r) * 1.04) return false;
    }
    return true;
  }

  function spawnPopulationLimit() {
    if (isIpaZen()) return ENDLESS_START_CONFIG.maxActiveDrops;
    if (isEarlyCampaignLevel()) return state.maxBlobs;
    return state.maxBlobs + 6;
  }

  function spawnLaneObstruction(x, y, r) {
    let score = 0;
    for (const blob of state.blobs) {
      const required = (blob.r + r) * 1.04;
      const distance = Math.hypot(blob.x - x, blob.y - y);
      if (distance < required) score += 1 + (required - distance) / required;
    }
    return score;
  }


  function spawnLaneClearance(x, r) {
    const spawnY = safeArea.top - r - 34;
    const entryY = safeArea.top - Math.max(3, r * 0.12);
    let clearance = Infinity;
    for (const blob of state.blobs) {
      if (blob.pendingExplosion || blob.exploding) continue;
      const closestY = Math.max(spawnY, Math.min(entryY, blob.y));
      const distance = Math.hypot(blob.x - x, blob.y - closestY);
      clearance = Math.min(clearance, distance - (blob.r + r) * 1.005);
    }
    return clearance;
  }

  function bestSpawnLaneScore(r, jitter = 0) {
    const checkY = safeArea.top + 36;
    const left = safeArea.left + 42;
    const right = W - safeArea.right - 42;
    let bestX = left;
    let bestScore = Infinity;
    let bestClearance = -Infinity;
    let foundClearLane = false;
    for (let i = 0; i <= 36; i++) {
      const baseX = left + (right - left) * (i / 36);
      const x = Math.max(left, Math.min(right, baseX + (jitter ? (Math.random() - 0.5) * jitter : 0)));
      const score = spawnLaneObstruction(x, checkY, r);
      const clearance = spawnLaneClearance(x, r);
      const clearLane = clearance >= 0;
      if (
        (clearLane && !foundClearLane)
        || (clearLane === foundClearLane && (clearLane ? score < bestScore : clearance > bestClearance))
      ) {
        bestScore = score;
        bestX = x;
        bestClearance = clearance;
        foundClearLane = clearLane;
      }
    }
    return { bestX, bestScore, bestClearance };
  }

  function trySpawnFallingBlob() {
    if (levelConfig[state.level]?.noDanger && state.blobs.length >= spawnPopulationLimit()) return false;
    const r = standardBlobRadius();
    const spawnY = safeArea.top - r - 34;
    const { bestX, bestClearance } = bestSpawnLaneScore(r, 10);
    if (bestClearance < 0) return false;
    const blob = spawnBlob(bestX, spawnY, false, r, true);
    blob.vy = Math.max(blob.vy, 0.48);
    return true;
  }

  function spawnDangerScore() {
    return bestSpawnLaneScore(standardBlobRadius()).bestClearance;
  }

  function hasSpawnRoom() {
    return spawnDangerScore() >= 0;
  }

  function campaignSpawnCycleConfig(config = levelConfig[state.level]) {
    if (config?.ipaMode !== "campaign") return null;
    const levelNumber = campaignLevelNumberForConfig(config);
    if (levelNumber < 5) return null;
    const tiers = [
      { maxLevel: 8, minBatch: 10, maxBatch: 12, pause: 5.0 },
      { maxLevel: 12, minBatch: 11, maxBatch: 13, pause: 4.7 },
      { maxLevel: 16, minBatch: 12, maxBatch: 14, pause: 4.4 },
      { maxLevel: 20, minBatch: 13, maxBatch: 15, pause: 4.1 },
      { maxLevel: 24, minBatch: 14, maxBatch: 16, pause: 3.8 },
      { maxLevel: 28, minBatch: 15, maxBatch: 17, pause: 3.5 },
      { maxLevel: 31, minBatch: 16, maxBatch: 18, pause: 3.25 },
      { maxLevel: 34, minBatch: 17, maxBatch: 20, pause: 3.0 },
    ];
    return tiers.find((tier) => levelNumber <= tier.maxLevel) || tiers[tiers.length - 1];
  }

  function randomCampaignBatchSize(cycle) {
    if (!cycle) return 0;
    const originalSize = cycle.minBatch + Math.floor(Math.random() * (cycle.maxBatch - cycle.minBatch + 1));
    return Math.max(1, originalSize - 1);
  }

  function campaignBatchSpawnInterval() {
    return Math.max(0.2, currentSpawnInterval() * 0.72);
  }

  function currentSpawnInterval() {
    if (levelConfig[state.level]?.infinity) {
      const steps = Math.floor(state.elapsedTime / INFINITY_SPAWN_STEP_SECONDS);
      const speedMultiplier = INFINITY_SPAWN_SPEED_STEP ** steps;
      return Math.max(INFINITY_MIN_SPAWN_INTERVAL, INFINITY_BASE_SPAWN_INTERVAL / speedMultiplier);
    }
    const config = levelConfig[state.level];
    if (config?.ipaMode === "keepUp") {
      const speedSteps = Math.floor(state.elapsedTime / 15);
      const speedMultiplier = 1.1725 ** speedSteps;
      return Math.max(0.28, (config.spawnInterval || 0.55) * SPAWN_INTERVAL_SCALE / speedMultiplier);
    }
    if (config?.ipaMode === "campaign" && liquaReferenceActive("USE_LIQUA_SPAWN")) {
      const referenceConfig = liquaReference.getLevelConfig(campaignLevelNumberForConfig(config));
      if (Number.isFinite(referenceConfig?.spawnPeriod)) {
        return referenceConfig.spawnPeriod * SPAWN_INTERVAL_SCALE;
      }
    }
    return (config?.spawnInterval || 0.85) * SPAWN_INTERVAL_SCALE;
  }

  function hasEnteringDrop() {
    return state.blobs.some((blob) => (
      blob.enteringFromTop
      && (blob.entryStallTime || 0) < 0.9
      && !blob.pendingExplosion
      && !blob.exploding
    ));
  }

  function overflowIntrusionDepth() {
    const overflowLine = safeArea.top + Math.max(8, standardBlobRadius() * 0.2);
    let depth = 0;
    for (const blob of state.blobs) {
      if (blob.enteringFromTop || blob.pendingExplosion || blob.exploding) continue;
      const visualRadius = blob.r * (1 + Math.max(0, blob.squish || 0) * 0.08);
      depth = Math.max(depth, overflowLine - (blob.y - visualRadius));
    }
    return depth;
  }

  function updateDangerPressure(dt) {
    if (levelConfig[state.level]?.noDanger || isLevelComplete()) {
      state.noSpacePressureActive = false;
      state.spawnBlockConfirmedByAttempt = false;
      state.blockedSpawnAttempts = 0;
      state.overflowPressure = 0;
      state.noSpaceBlockedFor = 0;
      state.noSpaceClearFor = 0;
      return;
    }

    const entering = hasEnteringDrop();
    const clearance = spawnDangerScore();
    const intrusion = overflowIntrusionDepth();
    const clearlyOpen = clearance >= 3;
    state.noSpaceClearFor = clearlyOpen ? state.noSpaceClearFor + dt : 0;
    // Require sustained clearance so a single moving gap cannot flicker DANGER.
    if (state.noSpaceClearFor >= 0.35) {
      state.noSpacePressureActive = false;
      state.spawnBlockConfirmedByAttempt = false;
      state.blockedSpawnAttempts = 0;
      state.overflowPressure = 0;
      state.noSpaceBlockedFor = 0;
      state.dangerTimer = null;
      return;
    }
    const blocked = state.spawnBlockConfirmedByAttempt
      && state.blockedSpawnAttempts >= 2
      && !entering
      && clearance < 0;
    const activationDelay = intrusion > 0 ? 0.8 : 1.15;
    state.overflowPressure = blocked
      ? Math.min(1, state.overflowPressure + dt / activationDelay)
      : Math.max(0, state.overflowPressure - dt / 0.45);
    state.noSpaceBlockedFor = blocked ? state.noSpaceBlockedFor + dt : 0;

    if (!state.noSpacePressureActive && state.overflowPressure >= 1) {
      state.noSpacePressureActive = true;
      state.noSpaceClearFor = 0;
    } else if (state.noSpacePressureActive && state.overflowPressure <= 0.05 && state.noSpaceClearFor >= 0.12) {
      state.noSpacePressureActive = false;
      state.spawnBlockConfirmedByAttempt = false;
      state.blockedSpawnAttempts = 0;
      state.noSpaceBlockedFor = 0;
    }
  }

  function isDangerCleared() {
    if (levelConfig[state.level]?.noDanger) return true;
    return spawnDangerScore() >= 3;
  }

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function activeLeafBackground() {
    const config = levelConfig[state.level];
    const useDarkLeaf = state.screen === "menu"
      || state.screen === "levelSelect"
      || (state.screen === "game" && config?.ipaMode === "campaign" && config.level >= 10);
    return useDarkLeaf ? menuLevel10Background : mainBackground;
  }

  function drawCoverImage(image) {
    const imageRatio = image.naturalWidth / image.naturalHeight;
    const targetRatio = app.w / app.h;
    let sx = 0;
    let sy = 0;
    let sw = image.naturalWidth;
    let sh = image.naturalHeight;
    if (imageRatio > targetRatio) {
      sw = sh * targetRatio;
      sx = (image.naturalWidth - sw) / 2;
    } else {
      sh = sw / targetRatio;
      sy = (image.naturalHeight - sh) / 2;
    }
    ctx.drawImage(image, sx, sy, sw, sh, app.x, app.y, app.w, app.h);
  }

  const zenFilterPalette = Object.freeze([
    "#9cff63",
    "#ff2da8",
    "#063f1f",
    "#062a80",
    "#ff8a19",
    "#ffe94a",
    "#7d37ff",
  ]);

  function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return {
      r: (value >> 16) & 255,
      g: (value >> 8) & 255,
      b: value & 255,
    };
  }

  function zenFilterColor(time) {
    const hold = 10;
    const transition = 15;
    const segment = hold + transition;
    const total = zenFilterPalette.length * segment;
    const wrapped = ((time % total) + total) % total;
    const index = Math.floor(wrapped / segment);
    const local = wrapped - index * segment;
    const current = hexToRgb(zenFilterPalette[index]);
    const next = hexToRgb(zenFilterPalette[(index + 1) % zenFilterPalette.length]);
    if (local <= hold) return current;
    const p = (local - hold) / transition;
    const smooth = p * p * (3 - 2 * p);
    return {
      r: current.r + (next.r - current.r) * smooth,
      g: current.g + (next.g - current.g) * smooth,
      b: current.b + (next.b - current.b) * smooth,
    };
  }

  function drawZenColorFilter(time) {
    const color = zenFilterColor(time);
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;
    ctx.fillRect(app.x, app.y, app.w, app.h);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.22;
    const glow = ctx.createRadialGradient(app.x + app.w * 0.5, app.y + app.h * 0.36, 0, app.x + app.w * 0.5, app.y + app.h * 0.36, Math.max(app.w, app.h) * 0.62);
    glow.addColorStop(0, `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, 0.72)`);
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(app.x, app.y, app.w, app.h);
    ctx.restore();
  }

  function leafBackground() {
    ctx.save();
    if (state.screen === "game" && isIpaZen() && zenCycleBackground.complete && zenCycleBackground.naturalWidth) {
      drawCoverImage(zenCycleBackground);
      drawZenColorFilter(state.elapsedTime || performance.now() / 1000);
      ctx.restore();
      return;
    }
    const background = activeLeafBackground();
    if (background.complete && background.naturalWidth) {
      drawCoverImage(background);
      ctx.restore();
      return;
    }
    const fallbackBg = ctx.createLinearGradient(app.x, app.y, app.x, app.y + app.h);
    fallbackBg.addColorStop(0, "#176f18");
    fallbackBg.addColorStop(0.5, "#2d9a24");
    fallbackBg.addColorStop(1, "#0b4e12");
    ctx.fillStyle = fallbackBg;
    ctx.fillRect(app.x, app.y, app.w, app.h);

    const leafTexture = originalImages["menu00b.png"];
    if (leafTexture?.complete && leafTexture.naturalWidth) {
      const imageRatio = leafTexture.naturalWidth / leafTexture.naturalHeight;
      const targetRatio = app.w / app.h;
      let sx = 0;
      let sy = 0;
      let sw = leafTexture.naturalWidth;
      let sh = leafTexture.naturalHeight;
      if (imageRatio > targetRatio) {
        sw = sh * targetRatio;
        sx = (leafTexture.naturalWidth - sw) / 2;
      } else {
        sh = sw / targetRatio;
        sy = (leafTexture.naturalHeight - sh) / 2;
      }
      ctx.save();
      ctx.globalAlpha = 0.44;
      ctx.globalCompositeOperation = "soft-light";
      ctx.drawImage(leafTexture, sx, sy, sw, sh, app.x, app.y, app.w, app.h);
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(45,87,28,0.34)";
    ctx.lineWidth = 5;
    for (let i = -4; i < (H / 86) + 4; i++) {
      ctx.beginPath();
      ctx.moveTo(app.x - 20, app.y + 90 + i * 86);
      ctx.bezierCurveTo(app.x + 100, app.y + 80 + i * 70, app.x + 170, app.y + 40 + i * 95, app.x + app.w + 20, app.y + 20 + i * 80);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(119,205,36,0.95)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(app.x + 15, app.y - 100);
    ctx.bezierCurveTo(app.x + 8, app.y + 100, app.x + 6, app.y + 310, app.x + 28, app.y + H + 100);
    ctx.stroke();
    ctx.restore();
  }

  function educationBackground() {
    ctx.save();
    if (educationBackgroundImage.complete && educationBackgroundImage.naturalWidth) {
      drawCoverImage(educationBackgroundImage);
      ctx.restore();
      return;
    }
    ctx.restore();
    leafBackground();
  }

  function drawText(text, x, y, size, alpha = 1) {
    ctx.save();
    const px = Math.round(x);
    const py = Math.round(y);
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${size}px ${uiFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(32,38,28,0.42)";
    ctx.shadowBlur = isIOSDevice ? 0 : Math.max(3, size * 0.18);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = isIOSDevice ? 0 : Math.max(1, size * 0.07);
    ctx.fillStyle = "rgba(255,255,255,0.97)";
    ctx.fillText(text, px, py);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.restore();
  }

  function fitTextSize(text, preferredSize, minimumSize, maxWidth) {
    ctx.save();
    let size = preferredSize;
    while (size > minimumSize) {
      ctx.font = `900 ${size}px ${uiFont}`;
      const measuredWidth = ctx.measureText(text).width;
      const conservativeWidth = Array.from(text).length * size * 0.92;
      if (Math.max(measuredWidth, conservativeWidth) <= maxWidth) break;
      size -= 0.5;
    }
    ctx.restore();
    return Math.max(minimumSize, size);
  }

  function textVisualWidth(text, size) {
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    const measuredWidth = ctx.measureText(text).width;
    ctx.restore();
    const conservativeWidth = Array.from(String(text)).length * size * 0.92;
    return Math.max(measuredWidth, conservativeWidth);
  }

  function selectorWidthForLabels(labels, sizes, baseWidth, innerRatio = 0.72) {
    const labelList = Array.isArray(labels) ? labels : [labels];
    const sizeList = Array.isArray(sizes) ? sizes : [sizes];
    const required = labelList.reduce((maxWidth, label, index) => {
      const size = sizeList[index] ?? sizeList[0] ?? 24;
      return Math.max(maxWidth, textVisualWidth(label, size) / innerRatio + 56);
    }, 0);
    const cap = Math.max(160, Math.min(W - safeArea.left - safeArea.right - 10, app.w - 4));
    return Math.min(cap, Math.max(baseWidth, required));
  }

  function liquidEllipsePath(x, y, w, h, time, strength = 6) {
    const steps = 36;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = Math.sin(a * 2 + time * 2.1) * strength + Math.sin(a * 5 - time * 1.4) * (strength * 0.35);
      const px = x + Math.cos(a) * (w * 0.5 + wobble);
      const py = y + Math.sin(a) * (h * 0.5 + wobble * 0.45);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function glassSelectorHeight(height) {
    return height * GLASS_SELECTOR_HEIGHT_SCALE;
  }

  function drawLiquidLens(x, y, w, h, time, phase = 0, scaleHeight = true) {
    if (scaleHeight) h = glassSelectorHeight(h);
    ctx.save();
    ctx.shadowColor = "rgba(220,255,230,0.24)";
    ctx.shadowBlur = 14;
    liquidEllipsePath(x, y, w, h, time + phase, 5);
    ctx.fillStyle = "rgba(210,255,222,0.2)";
    ctx.fill();
    ctx.shadowBlur = 0;

    liquidEllipsePath(x, y, w, h, time + phase, 5);
    ctx.clip();

    const fill = ctx.createLinearGradient(x - w * 0.45, y - h * 0.55, x + w * 0.45, y + h * 0.55);
    fill.addColorStop(0, "rgba(255,255,255,0.52)");
    fill.addColorStop(0.28, "rgba(222,255,232,0.56)");
    fill.addColorStop(0.55, "rgba(119,235,135,0.58)");
    fill.addColorStop(1, "rgba(14,120,44,0.5)");
    ctx.fillStyle = fill;
    ctx.fillRect(x - w, y - h, w * 2, h * 2);

    const lens = ctx.createRadialGradient(
      x - w * 0.18,
      y - h * 0.28,
      h * 0.05,
      x,
      y,
      Math.max(w, h) * 0.62
    );
    lens.addColorStop(0, "rgba(255,255,255,0.5)");
    lens.addColorStop(0.2, "rgba(255,255,255,0.14)");
    lens.addColorStop(0.48, "rgba(165,255,185,0.08)");
    lens.addColorStop(0.72, "rgba(0,80,30,0.18)");
    lens.addColorStop(1, "rgba(0,30,15,0.34)");
    ctx.fillStyle = lens;
    ctx.fillRect(x - w, y - h, w * 2, h * 2);

    const waveY = y + Math.sin(time * 1.7) * 7;
    const wave = ctx.createLinearGradient(x - w * 0.5, waveY - h * 0.3, x + w * 0.5, waveY + h * 0.3);
    wave.addColorStop(0, "rgba(255,255,255,0)");
    wave.addColorStop(0.45, "rgba(255,255,255,0.23)");
    wave.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = wave;
    ctx.beginPath();
    ctx.ellipse(x + Math.sin(time) * 16, waveY - 8, w * 0.45, h * 0.22, -0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = "screen";
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(x + w * 0.1, y + h * 0.12, w * 0.38, h * 0.2, -0.15, 0.1, Math.PI * 1.05);
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";

    ctx.strokeStyle = "rgba(255,255,255,0.54)";
    ctx.lineWidth = 2;
    liquidEllipsePath(x, y, w, h, time + phase + 0.5, 3);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.fillStyle = "rgba(255,255,255,0.52)";
    ctx.beginPath();
    ctx.ellipse(x - w * 0.22, y - h * 0.25, w * 0.24, h * 0.16, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawOriginalMenuSelector(x, y, w, h, scaleHeight = true) {
    if (scaleHeight) h = glassSelectorHeight(h);
    const layers = [
      ["main_shadow.png", 0.82, "source-over"],
      ["main_caustic.png", 0.94, "screen"],
      ["main_reflect.png", 0.9, "screen"],
    ];
    // Never expose a partial selector or the old procedural green fallback
    // while the three original texture layers are still loading.
    if (!layers.every(([name]) => {
      const image = originalImages[name];
      return image?.complete && image.naturalWidth > 0;
    })) return;

    ctx.save();
    for (const [name, alpha, operation] of layers) {
      const image = originalImages[name];
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = operation;
      ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
    }
    ctx.restore();
  }

  // Liquid buttons squash while a finger holds them and wobble back on release;
  // the first touch throws a few droplets.
  const buttonFx = { states: new Map(), drops: [], lastAt: 0 };

  function buttonPressAmount(key, x, y, w, h) {
    let inside = false;
    for (const p of activePointers.values()) {
      if (Math.abs(p.x - x) < w / 2 && Math.abs(p.y - y) < h / 2) { inside = true; break; }
    }
    let st = buttonFx.states.get(key);
    if (!st) {
      st = { v: 0, vel: 0, inside: false, at: 0 };
      buttonFx.states.set(key, st);
    }
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0, now - (st.at || now)));
    st.at = now;
    if (inside && !st.inside) spawnButtonSplash(x, y, w, h);
    st.inside = inside;
    const target = inside ? 1 : 0;
    st.vel += ((target - st.v) * 260 - st.vel * 13) * dt;
    st.v += st.vel * dt;
    if (!inside && Math.abs(st.v) < 0.002 && Math.abs(st.vel) < 0.01) { st.v = 0; st.vel = 0; }
    return st.v;
  }

  function spawnButtonSplash(x, y, w, h) {
    const count = lowPerformanceMode ? 6 : 10;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const a = side > 0 ? -0.35 - Math.random() * 0.9 : Math.PI + 0.35 + Math.random() * 0.9;
      const speed = 70 + Math.random() * 90;
      buttonFx.drops.push({
        x: x + side * w * (0.18 + Math.random() * 0.2),
        y: y - h * 0.2,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 1.8 + Math.random() * 2.4,
        life: 0.45 + Math.random() * 0.2,
      });
    }
  }

  function drawButtonSplashes() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0, now - (buttonFx.lastAt || now)));
    buttonFx.lastAt = now;
    if (!buttonFx.drops.length) return;
    ctx.save();
    for (let i = buttonFx.drops.length - 1; i >= 0; i--) {
      const d = buttonFx.drops[i];
      d.life -= dt;
      if (d.life <= 0) { buttonFx.drops.splice(i, 1); continue; }
      d.vy += 380 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      ctx.globalAlpha = Math.min(1, d.life * 3) * 0.9;
      ctx.fillStyle = "rgba(225,255,215,1)";
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha *= 0.8;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawLiquidButton(label, x, y, w, h, time, originalSelector = true) {
    const translatedLabel = t(label);
    const preferredSize = isChineseUi ? 23 : 25;
    const innerRatio = originalSelector ? 0.62 : 0.72;
    const selectorW = selectorWidthForLabels(translatedLabel, preferredSize, w, innerRatio);
    const textSize = fitTextSize(translatedLabel, preferredSize, 9, selectorW * innerRatio);
    const press = buttonPressAmount(`${state.screen}|${label}`, x, y, selectorW, h);

    ctx.save();
    if (press) {
      ctx.translate(x, y);
      ctx.scale(1 + press * 0.07, 1 - press * 0.12);
      ctx.translate(-x, -y);
    }
    if (originalSelector) drawOriginalMenuSelector(x, y, selectorW, h);
    else drawLiquidLens(x, y, selectorW, h, time);
    drawText(translatedLabel, x, y, textSize, 1);
    ctx.restore();
  }

  function drawSoftInactiveText(label, x, y, size, alpha) {
    const text = t(label);
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.globalAlpha = Math.min(0.8, Math.max(0.48, alpha * 1.5));
    ctx.fillText(text, Math.round(x), Math.round(y));
    ctx.restore();
  }

  function drawInactiveMenuItem(label, x, y, size, time, phase) {
    const drift = Math.sin(time * 1.5 + phase) * 3;
    const alpha = 0.34 + Math.sin(time * 1.2 + phase) * 0.04;
    drawSoftInactiveText(label, x + drift, y, isChineseUi ? Math.max(14, size - 1) : size, alpha);
  }

  function updateMenuBlob() {
    const items = currentMenuItems();
    const activeItem = items[state.activeMenuItem];
    const targetY = state.menuContext === "logs" ? H - safeArea.bottom - 58 : (activeItem?.y || pickerCenterY());
    state.menuScrollOffset *= 0.78;
    if (Math.abs(state.menuScrollOffset) < 0.08) state.menuScrollOffset = 0;
    const pull = (targetY - state.menuBlobY) * 0.16;
    state.menuBlobVy = (state.menuBlobVy + pull) * 0.72;
    state.menuBlobY += state.menuBlobVy;
    state.menuFlow = Math.max(0, state.menuFlow - 0.018);
    if (Math.abs(targetY - state.menuBlobY) < 0.25 && Math.abs(state.menuBlobVy) < 0.18) {
      state.menuBlobY = targetY;
      state.menuBlobVy = 0;
    }
  }

  function updateLevelSelectBlob() {
    if (state.levelSelectMode === "gameTypes") {
      state.levelSelectScrollOffset = 0;
    } else {
      state.levelSelectScrollOffset *= 0.78;
      if (Math.abs(state.levelSelectScrollOffset) < 0.08) state.levelSelectScrollOffset = 0;
    }
    layoutLevelSelectItems();
    const targetY = state.levelSelectMode === "gameTypes"
      ? (currentLevelSelectItems()[state.activeLevelSelect]?.y || pickerCenterY())
      : pickerCenterY();
    const pull = (targetY - state.levelSelectBlobY) * 0.16;
    state.levelSelectBlobVy = (state.levelSelectBlobVy + pull) * 0.72;
    state.levelSelectBlobY += state.levelSelectBlobVy;
    state.levelSelectFlow = Math.max(0, state.levelSelectFlow - 0.018);
    if (Math.abs(targetY - state.levelSelectBlobY) < 0.25 && Math.abs(state.levelSelectBlobVy) < 0.18) {
      state.levelSelectBlobY = targetY;
      state.levelSelectBlobVy = 0;
    }
  }

  function drawMenuBackButton(time) {
    const x = safeArea.left + 24;
    const y = safeArea.top + 24;
    const w = 36;
    const h = 18;
    ctx.save();
    liquidEllipsePath(x, y, w, h, time, 1.2);
    const g = ctx.createLinearGradient(x - w * 0.45, y - h * 0.45, x + w * 0.45, y + h * 0.45);
    g.addColorStop(0, "rgba(255,255,255,0.44)");
    g.addColorStop(0.55, "rgba(180,255,196,0.48)");
    g.addColorStop(1, "rgba(40,175,72,0.38)");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 1.2;
    liquidEllipsePath(x, y, w, h, time + 0.4, 0.8);
    ctx.stroke();
    ctx.restore();
    // Draw pause icon
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - 4.8, y - 6.2);
    ctx.lineTo(x - 4.8, y + 6.2);
    ctx.moveTo(x + 4.8, y - 6.2);
    ctx.lineTo(x + 4.8, y + 6.2);
    ctx.stroke();
    ctx.restore();
  }

  function shakeButtonVisible() {
    return false;
  }

  function shakeButtonRect() {
    return {
      x: W - safeArea.right - 32,
      y: safeArea.top + 72,
      r: 22,
    };
  }

  function shakeButtonHit(p) {
    if (!shakeButtonVisible()) return false;
    const button = shakeButtonRect();
    return Math.hypot(p.x - button.x, p.y - button.y) <= button.r * 1.35;
  }

  function drawShakeButton(time) {
    if (!shakeButtonVisible() || state.paused || state.gameOver) return;
    const button = shakeButtonRect();
    const ready = state.blobs.some((blob) => blob.popTimer !== null && blob.type === "normal");
    const pulse = ready ? 1 + Math.sin(time * 7) * 0.08 : 1;
    ctx.save();
    ctx.translate(button.x, button.y);
    ctx.scale(pulse, pulse);
    const g = ctx.createRadialGradient(-button.r * 0.35, -button.r * 0.45, button.r * 0.12, 0, 0, button.r);
    g.addColorStop(0, ready ? "rgba(255,255,255,0.84)" : "rgba(255,255,255,0.42)");
    g.addColorStop(0.55, "rgba(170,235,206,0.58)");
    g.addColorStop(1, "rgba(48,116,96,0.54)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, button.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ready ? "rgba(255,255,255,0.72)" : "rgba(255,255,255,0.36)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.82)";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-7, -8);
    ctx.lineTo(7, 8);
    ctx.moveTo(7, -8);
    ctx.lineTo(-7, 8);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * 13, 0, 5, -Math.PI * 0.45 * side, Math.PI * 0.45 * side, side < 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBackArrowButton(time) {
    const x = safeArea.left + 34;
    const y = safeArea.top + 34;
    const size = 46 * (1 + Math.sin(time * 2.1) * 0.02);
    drawOriginalMenuSelector(x, y, size, size);
    if (backArrowIconImage.complete && backArrowIconImage.naturalWidth) {
      const iconHeight = 16;
      const iconWidth = iconHeight * 4 / 7;
      ctx.save();
      ctx.globalAlpha = 0.96;
      ctx.drawImage(backArrowIconImage, x - iconWidth / 2, y - iconHeight / 2, iconWidth, iconHeight);
      ctx.restore();
    }
  }

  function settingsButtonRect() {
    return {
      x: W - safeArea.right - 38,
      y: safeArea.top + 38,
      r: 24,
    };
  }

  function musicButtonRect() {
    const settings = settingsButtonRect();
    return { x: settings.x - 58, y: settings.y, r: 22 };
  }

  function infoButtonRect() {
    const music = musicButtonRect();
    return { x: music.x - 58, y: music.y, r: 22 };
  }

  function infoPanelRect() {
    const w = Math.min(286, W - safeArea.left - safeArea.right - 28);
    const h = Math.min(430, H - safeArea.top - safeArea.bottom - 112);
    return { x: (W - w) / 2, y: safeArea.top + 78, w, h };
  }

  function settingsPanelRect() {
    const w = Math.min(260, W - safeArea.left - safeArea.right - 44);
    const h = 346;
    return {
      x: W - safeArea.right - w - 18,
      y: safeArea.top + 78,
      w,
      h,
    };
  }

  function settingsHitRects() {
    const panel = settingsPanelRect();
    const languageGap = 10;
    const languageWidth = (panel.w - 40 - languageGap) / 2;
    const leftX = panel.x + 20;
    const rightX = leftX + languageWidth + languageGap;
    const row1Y = panel.y + 72;
    const row2Y = panel.y + 112;
    const row3Y = panel.y + 152;
    return {
      panel,
      english: { x: leftX, y: row1Y, w: languageWidth, h: 38 },
      russian: { x: rightX, y: row1Y, w: languageWidth, h: 38 },
      chinese: { x: leftX, y: row2Y, w: languageWidth, h: 38 },
      kazakh: { x: rightX, y: row2Y, w: languageWidth, h: 38 },
      belarusian: { x: leftX, y: row3Y, w: languageWidth, h: 38 },
      tatar: { x: rightX, y: row3Y, w: languageWidth, h: 38 },
      ambient: { x: leftX, y: row3Y + 50, w: languageWidth, h: 38 },
      sfx: { x: rightX, y: row3Y + 50, w: languageWidth, h: 38 },
      haptics: { x: leftX, y: row3Y + 98, w: panel.w - 40, h: 38 },
      stats: { x: leftX, y: row3Y + 142, w: panel.w - 40, h: 38 },
    };
  }

  function animateSelectorRect(slotName, rect) {
    const slot = state[slotName] || { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    slot.x += (rect.x - slot.x) * 0.24;
    slot.y += (rect.y - slot.y) * 0.24;
    slot.w += (rect.w - slot.w) * 0.24;
    slot.h += (rect.h - slot.h) * 0.24;
    state[slotName] = slot;
    return slot;
  }

  function drawSettingsOption(rect, label, selected, slotName) {
    // The selector texture has soft transparent edges: its visible pill is
    // ~70% of the drawn width. Widen it (a little past the slot) for long
    // labels, then shrink the label if it still would not fit inside.
    ctx.save();
    ctx.font = `900 15px ${uiFont}`;
    const textW = ctx.measureText(label).width;
    ctx.restore();
    const selW = Math.min(rect.w + 30, Math.max(rect.w, textW / 0.66 + 10));
    const fontSize = Math.max(11, Math.min(15, Math.floor(15 * (selW * 0.56) / Math.max(1, textW))));
    if (selected) {
      const selRect = { x: rect.x + rect.w / 2 - selW / 2, y: rect.y, w: selW, h: rect.h };
      const selector = animateSelectorRect(slotName, selRect);
      ctx.save();
      ctx.globalAlpha = 1;
      drawOriginalMenuSelector(selector.x + selector.w / 2, selector.y + selector.h / 2, selector.w, selector.h);
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = selected ? 1 : 0.58;
    drawText(label, rect.x + rect.w / 2, rect.y + rect.h / 2, fontSize, selected ? 0.98 : 0.62);
    ctx.restore();
  }

  function musicToggleLabel() {
    return state.musicEnabled ? "ON" : "OFF";
  }

  function drawMusicStateIcon(x, y, size) {
    const icon = state.musicEnabled ? soundOnIconImage : soundOffIconImage;
    if (icon?.complete && icon.naturalWidth) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      const renderSize = Math.max(1, size - 2);
      ctx.drawImage(icon, x - renderSize / 2, y - renderSize / 2, renderSize, renderSize);
      ctx.restore();
    } else {
      drawText("♪", x, y, Math.max(16, size * 0.52), 0.78);
    }
  }

  function drawGearIcon(x, y, r, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 0.8) * 0.05);
    const size = Math.max(1, r * 1.5 - 2);
    if (settingsIconImage.complete && settingsIconImage.naturalWidth) {
      ctx.globalAlpha = 0.9;
      ctx.drawImage(settingsIconImage, -size / 2, -size / 2, size, size);
    } else {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.43, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRoundSelectorButtonBase(button, pulse) {
    const size = button.r * 2.18 * pulse;
    drawOriginalMenuSelector(button.x, button.y, size, size, false);
  }

  function drawSettingsButton(time) {
    const button = settingsButtonRect();
    const pulse = state.settingsOpen ? 1.08 : 1 + Math.sin(time * 2.2) * 0.025;
    drawRoundSelectorButtonBase(button, pulse);
    drawGearIcon(button.x, button.y, button.r * 0.58, time);
  }

  function drawInfoButton(time) {
    const button = infoButtonRect();
    const pulse = state.infoOpen ? 1.08 : 1 + Math.sin(time * 2 + 0.8) * 0.025;
    drawRoundSelectorButtonBase(button, pulse);
    drawText("i", button.x, button.y - 1, 23, 0.96);
  }

  function drawMusicButton(time) {
    const button = musicButtonRect();
    const pulse = 1 + Math.sin(time * 2.05 + 0.4) * 0.025;
    drawRoundSelectorButtonBase(button, pulse);
    drawMusicStateIcon(button.x, button.y, button.r * 1.12);
  }

  function powerUpGuideRows() {
    return [
      [PowerUpType.BonusScore, "BONUS BUG", ["Adds bonus score when", "its drop pops."], 1],
      [PowerUpType.Painter, "PAINTER BUG", ["Paints nearby drops", "the same color."], 3],
      [PowerUpType.Bomb, "BOMB BUG", ["Blasts nearby drops", "when its drop pops."], 7],
      [PowerUpType.VoidFreezer, "VOID BUG", ["Creates frozen void drops.", "Bombs clear them."], 11],
      [PowerUpType.MonoDeColor, "MONO BUG", ["Temporarily hides colors.", "Remember their positions."], 15],
      [PowerUpType.Tornado, "TORNADO BUG", ["Creates a tornado", "that moves nearby drops."], 19],
      [PowerUpType.PearlWhite, "PEARL BUG", ["Creates a pearl", "that gathers the most common color."], 23],
      [PowerUpType.Unknown, "UNKNOWN BUG", ["Reveals a random bonus bug", "after its drop pops."], 27],
    ];
  }

  function powerUpGuideLayout() {
    const panel = infoPanelRect();
    const firstRowY = panel.y + 104;
    const lastRowY = panel.y + panel.h - 35;
    const rows = powerUpGuideRows();
    const gap = (lastRowY - firstRowY) / Math.max(1, rows.length - 1);
    return {
      panel,
      rows,
      firstRowY,
      gap,
      rowScale: Math.max(0.66, Math.min(0.88, gap / 62)),
      tutorial: { x: panel.x + 15, y: panel.y + 47, w: panel.w * 0.47 - 19, h: 34 },
      blackDrop: { x: panel.x + panel.w * 0.5 + 4, y: panel.y + 47, w: panel.w * 0.47 - 19, h: 34 },
    };
  }

  function drawGuideReplayButton(rect, label) {
    ctx.save();
    ctx.fillStyle = "rgba(15,83,47,0.64)";
    roundedRect(rect.x, rect.y, rect.w, rect.h, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(235,255,236,0.48)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawText(t(label), rect.x + rect.w / 2, rect.y + rect.h / 2, isChineseUi ? 11 : 10, 0.9);
    ctx.restore();
  }

  function localizedGuideLevel(level) {
    return t("LEVEL 1").replace("1", String(level));
  }

  function drawPowerUpGuideRow(type, y, title, lines, unlockIndex, scale = 1) {
    const panel = infoPanelRect();
    const unlocked = state.ipaUnlockedStage >= unlockIndex;
    const bugX = panel.x + 48;
    ctx.save();
    if (!unlocked) {
      ctx.globalAlpha = 0.44;
      ctx.filter = "brightness(0) saturate(0)";
    }
    drawBug({ x: bugX, y: y - 1 * scale, a: -0.12, blink: 0, type, flying: false, scale: 0.68 * scale, staticPreview: true });
    ctx.restore();
    const textX = panel.x + 158;
    drawText(unlocked ? t(title) : "???", textX, y - 14 * scale, isChineseUi ? 12 : 11, unlocked ? 0.96 : 0.62);
    const rowLines = unlocked ? lines : [localizedGuideLevel(unlockIndex + 1)];
    rowLines.forEach((line, index) => drawText(t(line), textX, y + 3 + index * 13 * scale, isChineseUi ? 8.5 : 8, unlocked ? 0.74 : 0.55));
  }

  function drawPowerUpInfoOverlay(time) {
    if (!state.infoOpen) return;
    const layout = powerUpGuideLayout();
    const { panel } = layout;
    ctx.save();
    ctx.fillStyle = "rgba(0,20,32,0.22)";
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(panel.x, panel.y, panel.x + panel.w, panel.y + panel.h);
    g.addColorStop(0, "rgba(218,255,238,0.28)");
    g.addColorStop(0.42, "rgba(154,232,200,0.2)");
    g.addColorStop(1, "rgba(70,142,116,0.24)");
    ctx.fillStyle = g;
    roundedRect(panel.x, panel.y, panel.w, panel.h, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(235,255,236,0.68)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    drawText(t("BONUS GUIDE"), panel.x + panel.w / 2, panel.y + 26, isChineseUi ? 18 : 19, 0.98);
    drawGuideReplayButton(layout.tutorial, "TUTORIAL");
    drawGuideReplayButton(layout.blackDrop, "BLACK DROP");
    layout.rows.forEach((row, index) => drawPowerUpGuideRow(
      row[0],
      layout.firstRowY + layout.gap * index,
      row[1],
      row[2],
      row[3],
      layout.rowScale,
    ));
    ctx.restore();
  }

  function pointInsideRect(point, rect) {
    return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
  }

  function handlePowerUpGuideTap(point) {
    const layout = powerUpGuideLayout();
    if (pointInsideRect(point, layout.tutorial)) {
      state.infoOpen = false;
      resetGame("ipaTutorial");
      return true;
    }
    if (pointInsideRect(point, layout.blackDrop)) {
      state.infoOpen = false;
      resetGame("ipa-13");
      return true;
    }
    for (let index = 0; index < layout.rows.length; index++) {
      const row = layout.rows[index];
      const rowY = layout.firstRowY + layout.gap * index;
      if (Math.abs(point.y - rowY) <= layout.gap * 0.46 && state.ipaUnlockedStage >= row[3]) {
        state.infoOpen = false;
        resetGame(`ipa-${row[3]}`);
        return true;
      }
    }
    return false;
  }

  function drawSettingsOverlay(time) {
    if (!state.settingsOpen) { state.statsOpen = false; return; }
    const hit = settingsHitRects();
    const panel = hit.panel;
    ctx.save();
    ctx.fillStyle = "rgba(0,20,32,0.36)";
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(panel.x, panel.y, panel.x + panel.w, panel.y + panel.h);
    g.addColorStop(0, "rgba(84,184,93,0.74)");
    g.addColorStop(0.55, "rgba(34,124,62,0.82)");
    g.addColorStop(1, "rgba(16,72,40,0.78)");
    ctx.fillStyle = g;
    roundedRect(panel.x, panel.y, panel.w, panel.h, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();

    drawText(t("SETTINGS"), panel.x + panel.w / 2, panel.y + 32, isChineseUi ? 21 : 22, 0.96);
    drawText(t("LANGUAGE"), panel.x + panel.w / 2, panel.y + 62, isChineseUi ? 14 : 15, 0.78);

    drawSettingsOption(hit.english, "ENG", uiLanguage === "en", "settingsLanguageSelector");
    drawSettingsOption(hit.russian, "RUS", uiLanguage === "ru", "settingsLanguageSelector");
    drawSettingsOption(hit.chinese, "CHI", uiLanguage === "zh", "settingsLanguageSelector");
    drawSettingsOption(hit.kazakh, "KAZ", uiLanguage === "kk", "settingsLanguageSelector");
    drawSettingsOption(hit.belarusian, "BEL", uiLanguage === "be", "settingsLanguageSelector");
    drawSettingsOption(hit.tatar, "TAT", uiLanguage === "tt", "settingsLanguageSelector");
    drawSettingsOption(hit.ambient, t("MUSIC"), state.ambientEnabled, "settingsAmbientSelector");
    drawSettingsOption(hit.sfx, t("SOUNDS"), state.sfxEnabled, "settingsSfxSelector");
    drawSettingsOption(hit.haptics, t(hapticsEnabled ? "VIBRATION ON" : "VIBRATION OFF"), hapticsEnabled, "settingsHapticsSelector");
    // Statistics entry: a thin divider, then a label with a chevron.
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hit.stats.x + 10, hit.stats.y - 2);
    ctx.lineTo(hit.stats.x + hit.stats.w - 10, hit.stats.y - 2);
    ctx.stroke();
    ctx.restore();
    drawText(`${t("STATISTICS")}  ›`, hit.stats.x + hit.stats.w / 2, hit.stats.y + hit.stats.h / 2 + 1, 15, 0.86);
    ctx.restore();
    if (state.statsOpen) drawStatsOverlay();
  }

  function formatPlayTime(seconds) {
    const total = Math.floor(seconds || 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    if (h > 0) return `${h}:${String(m).padStart(2, "0")} h`;
    return `${m} min`;
  }

  function formatStatNumber(value) {
    return Math.round(value || 0).toLocaleString("en-US").replace(/,/g, " ");
  }

  function drawStatsOverlay() {
    const panel = settingsPanelRect();
    ctx.save();
    const g = ctx.createLinearGradient(panel.x, panel.y, panel.x + panel.w, panel.y + panel.h);
    g.addColorStop(0, "rgba(84,184,93,0.96)");
    g.addColorStop(0.55, "rgba(34,124,62,0.97)");
    g.addColorStop(1, "rgba(16,72,40,0.96)");
    ctx.fillStyle = g;
    roundedRect(panel.x, panel.y, panel.w, panel.h, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(t("STATISTICS"), panel.x + panel.w / 2, panel.y + 32, isChineseUi ? 21 : 22, 0.96);
    const rows = [
      ["DROPS POPPED", formatStatNumber(playerStats.popped)],
      ["MERGES", formatStatNumber(playerStats.merges)],
      ["BEST COMBO", `x${playerStats.bestCombo || 0}`],
      ["PLAY TIME", formatPlayTime(playerStats.playSeconds)],
      ["GAMES PLAYED", formatStatNumber(playerStats.games)],
      ["LEVELS WON", formatStatNumber(playerStats.levelsWon)],
      ["WORD PAIRS", formatStatNumber(playerStats.eduPairs)],
      ["BEST STREAK", formatStatNumber(playerStats.bestStreak)],
    ];
    const top = panel.y + 60;
    const rowH = (panel.h - 60 - 40) / rows.length;
    for (let i = 0; i < rows.length; i++) {
      const [label, value] = rows[i];
      const cy = top + rowH * i + rowH / 2;
      if (i % 2 === 0) {
        roundedRect(panel.x + 12, cy - rowH / 2 + 2, panel.w - 24, rowH - 4, 8);
        ctx.fillStyle = "rgba(0,40,14,0.16)";
        ctx.fill();
      }
      const labelText = t(label);
      const valueSize = 15;
      ctx.font = `900 ${valueSize}px ${uiFont}`;
      const valueW = ctx.measureText(value).width;
      const labelMax = panel.w - 48 - valueW - 10;
      const labelSize = fitTextSize(labelText, isChineseUi ? 13 : 12, 8, labelMax);
      ctx.font = `800 ${labelSize}px ${uiFont}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      ctx.fillText(labelText, panel.x + 22, cy + 1);
      ctx.font = `900 ${valueSize}px ${uiFont}`;
      ctx.textAlign = "right";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(value, panel.x + panel.w - 22, cy + 1);
    }
    drawText(t("TAP TO GO BACK"), panel.x + panel.w / 2, panel.y + panel.h - 20, 11, 0.6);
    ctx.restore();
  }

  function drawStreakChip() {
    if (state.menuContext === "logs" || dailyRewardAvailable() || dailyReward.streak <= 0) return;
    const label = isChineseUi ? `${t("DAY")}${dailyReward.streak}天` : `${t("DAY")} ${dailyReward.streak}`;
    const x = app.x + safeArea.left + 8;
    const y = app.y + safeArea.top + 30;
    ctx.save();
    ctx.font = `900 11px ${uiFont}`;
    const tw = ctx.measureText(label).width;
    drawDropButton(DROP_BUTTON_PALETTES[2], x + 9, y, 8);
    roundedRect(x + 20, y - 9, tw + 14, 18, 9);
    ctx.fillStyle = "rgba(0,40,14,0.26)";
    ctx.fill();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillText(label, x + 27, y + 1);
    ctx.restore();
  }

  // ---- Daily reward popup (menu) ----------------------------------------------------
  function dailyPopupVisible() {
    return state.screen === "menu"
      && state.menuContext !== "logs"
      && !state.infoOpen
      && !state.settingsOpen
      && !sceneTransition.active
      && (dailyRewardAvailable() || (dailyReward.claimedAt > 0 && performance.now() - dailyReward.claimedAt < 900));
  }

  function dailyPopupRect() {
    const w = Math.min(280, W - 40);
    const h = 250;
    return { x: (W - w) / 2, y: Math.max(safeArea.top + 70, H * 0.5 - h / 2 - 20), w, h };
  }

  function claimDailyReward() {
    if (!dailyRewardAvailable()) return;
    const streak = dailyStreakIfClaimed();
    dailyReward.streak = streak;
    dailyReward.lastClaim = localDateKey();
    dailyReward.claimedAt = performance.now();
    dailyReward.boostPending = Math.min(7, streak);
    saveDailyReward();
    maxStat("bestStreak", streak);
    saveStats(true);
    const r = dailyPopupRect();
    spawnButtonSplash(W / 2 - 60, r.y + r.h - 58, 120, 40);
    playSfx("bonus", 0.9, 1.05);
    triggerHaptic("dailyReward", { kind: "notification", type: "success", ms: [20, 40, 30], minInterval: 0.5 });
  }

  function drawDailyRewardPopup(time) {
    if (!dailyPopupVisible()) return;
    const claimedAge = dailyReward.claimedAt ? (performance.now() - dailyReward.claimedAt) / 1000 : 0;
    const closing = !dailyRewardAvailable();
    const appear = closing ? 1 - clamp01(claimedAge / 0.9) : 1;
    if (appear <= 0) return;
    const r = dailyPopupRect();
    const streak = closing ? dailyReward.streak : dailyStreakIfClaimed();
    const dayInWeek = ((streak - 1) % 7) + 1;
    ctx.save();
    ctx.globalAlpha = appear;
    ctx.fillStyle = "rgba(0,20,32,0.42)";
    ctx.fillRect(0, 0, W, H);
    const pop = closing ? 1 + (1 - appear) * 0.08 : 1;
    ctx.translate(W / 2, r.y + r.h / 2);
    ctx.scale(pop, pop);
    ctx.translate(-W / 2, -(r.y + r.h / 2));
    const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
    g.addColorStop(0, "rgba(84,184,93,0.92)");
    g.addColorStop(0.55, "rgba(34,124,62,0.95)");
    g.addColorStop(1, "rgba(16,72,40,0.93)");
    ctx.fillStyle = g;
    roundedRect(r.x, r.y, r.w, r.h, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(t("DAILY REWARD"), W / 2, r.y + 30, fitTextSize(t("DAILY REWARD"), 21, 12, r.w - 30), 0.98);
    const dayLabel = isChineseUi ? `${t("DAY")}${streak}天` : `${t("DAY")} ${streak}`;
    drawText(dayLabel, W / 2, r.y + 58, 15, 0.8);
    // Seven drops: past days full, today bouncing, future days dim.
    const gap = (r.w - 40) / 7;
    for (let i = 0; i < 7; i++) {
      const cx = r.x + 20 + gap * (i + 0.5);
      const cy = r.y + 100;
      const day = i + 1;
      const isToday = day === dayInWeek;
      const done = day < dayInWeek || (closing && isToday);
      const palette = DROP_BUTTON_PALETTES[i % DROP_BUTTON_PALETTES.length];
      const bounce = isToday && !closing ? Math.abs(Math.sin(time * 4)) * 4 : 0;
      const radius = isToday ? 15 : 11.5;
      drawDropButton(done || isToday ? palette : LOCKED_DROP_PALETTE, cx, cy - bounce, radius, done || isToday ? 1 : 0.55);
      drawText(String(day), cx, cy - bounce + 1, isToday ? 13 : 10, done || isToday ? 0.98 : 0.6);
    }
    drawText(t("HEAD START IN YOUR FIRST GAME"), W / 2, r.y + 140, fitTextSize(t("HEAD START IN YOUR FIRST GAME"), 14, 9, r.w - 30), 0.92);
    drawText(t("COME BACK TOMORROW FOR MORE"), W / 2, r.y + 160, fitTextSize(t("COME BACK TOMORROW FOR MORE"), 11, 8, r.w - 30), 0.62);
    drawLiquidButton("CLAIM", W / 2, r.y + r.h - 40, Math.min(200, r.w - 50), 58, time + 0.3, true);
    ctx.restore();
  }

  // Head start in the first game after claiming: a slice of the level target in
  // campaign levels, bonus points in endless modes.
  function applyDailyBoostIfDue() {
    if (!dailyReward.boostPending || state.screen !== "game") return;
    if (state.paused || state.gameOver || isLevelComplete() || state.powerUpIntroActive || state.secretIntroActive) return;
    if (isIpaTutorial() || isTutorialLevel?.()) return;
    if (performance.now() - (state.gameStartedAt || 0) < 900) return;
    const day = dailyReward.boostPending;
    let label = "";
    if (isCoreProgressCampaignLevel()) {
      const target = getCampaignLevelTarget(levelConfig[state.level]);
      const bonus = Math.max(1, Math.round(target * (0.04 + 0.01 * day)));
      state.levelProgress += bonus;
      label = `+${bonus}`;
    } else if (isIpaCampaign()) {
      const share = 0.04 + 0.01 * day;
      state.ipaProgress = Math.min(0.9, (state.ipaProgress || 0) + share);
      label = `+${Math.round(share * 100)}%`;
    } else {
      const bonus = 50 * day;
      state.score += bonus;
      label = `+${bonus}`;
    }
    dailyReward.boostPending = 0;
    saveDailyReward();
    state.scorePulse = Math.max(state.scorePulse || 0, 1);
    addFloatingScore(`${t("DAILY BONUS")} ${label}`, W / 2, H * 0.34, isChineseUi ? 22 : 20, 1.6, "#fff2a0");
    resultFxBurst(W / 2, H * 0.34, 18);
    playSfx("bonus", 0.8, 1.15);
  }

  function interpolateSoftOffset(nodes, index, prev, next, after, fraction) {
    const left = nodes[index].offset * 0.72 + (nodes[prev].offset + nodes[next].offset) * 0.14;
    const right = nodes[next].offset * 0.72 + (nodes[index].offset + nodes[after].offset) * 0.14;
    return left + (right - left) * fraction;
  }

  const outlineSampleDirections = new Map();

  function sampleBlobOutline(blob, inflate = 1) {
    const nodes = blob.softNodes;
    const count = nodes?.length || NEW_DROP_PHYSICS.softPoints;
    const points = new Array(count);
    if (!nodes?.length || blob.softPointAt !== Blob.prototype.softPointAt || blob.softOffsetAt !== Blob.prototype.softOffsetAt) {
      for (let index = 0; index < count; index++) {
        points[index] = blob.softPointAt(index / count * Math.PI * 2, inflate);
      }
      return points;
    }

    let directions = outlineSampleDirections.get(count);
    if (!directions) {
      // Use the same angular interpolation as softOffsetAt, including the
      // fractional position from floating-point angle normalization.
      directions = Array.from({ length: count }, (_, sample) => {
        const angle = sample / count * Math.PI * 2;
        const normalized = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const position = normalized / (Math.PI * 2) * count;
        const index = Math.floor(position) % count;
        return {
          index,
          prev: (index - 1 + count) % count,
          next: (index + 1) % count,
          after: (index + 2) % count,
          fraction: position - Math.floor(position),
          cos: Math.cos(angle),
          sin: Math.sin(angle),
        };
      });
      outlineSampleDirections.set(count, directions);
    }

    const renderScale = 0.54 + (0.82 - 0.54) * NEW_DROP_PHYSICS.speedWarp / 2;
    const minimumOffset = -(1 - blob.effectiveInnerRadiusRatio());
    for (let sample = 0; sample < count; sample++) {
      const { index, prev, next, after, fraction, cos, sin } = directions[sample];
      const offset = interpolateSoftOffset(nodes, index, prev, next, after, fraction) * renderScale;
      const radius = blob.r * (1 + Math.max(minimumOffset, offset)) * inflate;
      points[sample] = { x: cos * radius, y: sin * radius };
    }
    return points;
  }

  function blobShapePath(blob, t, inflate = 1) {
    traceBlobOutline(sampleBlobOutline(blob, inflate));
  }

  function traceBlobOutline(points) {
    ctx.beginPath();
    if (!points.length) return;
    const firstMid = {
      x: (points[0].x + points[1 % points.length].x) * 0.5,
      y: (points[0].y + points[1 % points.length].y) * 0.5,
    };
    ctx.moveTo(firstMid.x, firstMid.y);
    for (let index = 1; index <= points.length; index++) {
      const current = points[index % points.length];
      const next = points[(index + 1) % points.length];
      const mid = { x: (current.x + next.x) * 0.5, y: (current.y + next.y) * 0.5 };
      ctx.quadraticCurveTo(current.x, current.y, mid.x, mid.y);
    }
    ctx.closePath();
  }

  function blobShapePointAt(blob, t, angle, inflate = 1) {
    return blob.softPointAt(angle, inflate);
  }
  function blobTriangleTransform(source, destination) {
    const [s0, s1, s2] = source;
    const [d0, d1, d2] = destination;
    const denominator = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
    if (Math.abs(denominator) < 1e-6) return null;
    return {
      a: (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denominator,
      b: (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denominator,
      c: (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denominator,
      d: (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denominator,
      e: (d0.x * (s1.x * s2.y - s2.x * s1.y) + d1.x * (s2.x * s0.y - s0.x * s2.y) + d2.x * (s0.x * s1.y - s1.x * s0.y)) / denominator,
      f: (d0.y * (s1.x * s2.y - s2.x * s1.y) + d1.y * (s2.x * s0.y - s0.x * s2.y) + d2.y * (s0.x * s1.y - s1.x * s0.y)) / denominator,
    };
  }

  // Drop highlight. Near-round drops get one pinned texture draw (cheap,
  // stable). As a drop deforms, the original piecewise warp that follows the
  // outline fades in while the pinned draw fades out, so there is never a hard
  // switch between the two (hard switching read as flicker) and strongly
  // deformed drops keep a highlight that hugs their shape.
  const REFLECTION_BLEND_START = 0.05;
  const REFLECTION_BLEND_FULL = 0.12;

  // Phone tilt swings the highlight around the drop (smoothed accelerometer value).
  let glareTilt = 0;
  const GLARE_TILT_ANGLE = 0.6;
  function updateGlareTilt(dt) {
    const target = logoSoft.tiltRaw || 0;
    glareTilt += (target - glareTilt) * Math.min(1, dt * 5);
    if (Math.abs(glareTilt) < 0.002) glareTilt = 0;
  }

  // Centre, principal axis and stretch of a drop outline (points relative to the
  // drop centre). A circle of radius r gives sx = sy = 1.
  function outlineEllipseFit(outline, r) {
    const n = outline.length;
    let cx = 0;
    let cy = 0;
    for (const p of outline) { cx += p.x; cy += p.y; }
    cx /= n;
    cy /= n;
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (const p of outline) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
    }
    xx /= n;
    yy /= n;
    xy /= n;
    const mean = (xx + yy) / 2;
    const diff = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
    const l1 = mean + diff;
    const l2 = Math.max(0, mean - diff);
    const base = r * r / 2;
    if (!(base > 0)) return null;
    return {
      cx,
      cy,
      angle: 0.5 * Math.atan2(2 * xy, xx - yy),
      sx: Math.max(0.55, Math.min(1.7, Math.sqrt(l1 / base))),
      sy: Math.max(0.55, Math.min(1.7, Math.sqrt(l2 / base))),
    };
  }

  function drawPinnedReflection(image, blob, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = "screen";
    const sourceRadius = Math.min(image.naturalWidth, image.naturalHeight) * 0.5;
    const imageScale = blob.r * 1.018 / sourceRadius;
    ctx.rotate(-((blob.renderAngle || 0) + Math.PI) + glareTilt * GLARE_TILT_ANGLE);
    ctx.scale(imageScale, imageScale);
    ctx.drawImage(image, -image.naturalWidth * 0.5, -image.naturalHeight * 0.5);
    ctx.restore();
  }

  function drawShapeFollowingReflection(image, blob, t, alpha) {
    // iOS GPUs pay per clip: fewer, larger triangles there.
    const segmentCount = isIOSDevice ? 10 : (lowPerformanceMode ? 12 : 18);
    // Same affine map per triangle, but radii grown so the polygon
    // circumscribes the circle (no gaps between chords and the outline).
    const chordGrow = 1 / Math.cos(Math.PI / segmentCount);
    const sourceRadius = Math.min(image.naturalWidth, image.naturalHeight) * 0.5 * chordGrow;
    const sourceRotation = (blob.renderAngle || 0) + Math.PI - glareTilt * GLARE_TILT_ANGLE;
    const sourceCenter = { x: image.naturalWidth * 0.5, y: image.naturalHeight * 0.5 };
    const destinationCenter = { x: 0, y: 0 };
    const destinationAt = (angle) => {
      const point = blobShapePointAt(blob, t, angle, 1.018);
      return { x: point.x * chordGrow, y: point.y * chordGrow };
    };
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = "screen";
    let sourceB = {
      x: sourceCenter.x + Math.cos(sourceRotation) * sourceRadius,
      y: sourceCenter.y + Math.sin(sourceRotation) * sourceRadius,
    };
    let destinationB = destinationAt(0);
    for (let index = 0; index < segmentCount; index++) {
      const sourceA = sourceB;
      const destinationA = destinationB;
      const nextAngle = ((index + 1) / segmentCount) * Math.PI * 2;
      const sourceNextAngle = nextAngle + sourceRotation;
      sourceB = { x: sourceCenter.x + Math.cos(sourceNextAngle) * sourceRadius, y: sourceCenter.y + Math.sin(sourceNextAngle) * sourceRadius };
      destinationB = destinationAt(nextAngle);
      const transform = blobTriangleTransform(
        [sourceCenter, sourceA, sourceB],
        [destinationCenter, destinationA, destinationB],
      );
      if (!transform) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(destinationCenter.x, destinationCenter.y);
      ctx.lineTo(destinationA.x, destinationA.y);
      ctx.lineTo(destinationB.x, destinationB.y);
      ctx.closePath();
      ctx.clip();
      ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
      ctx.drawImage(image, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawWarpedBlobReflection(blob, t, alpha = 0.72, outline = null) {
    const image = originalImages["drop_reflection.png"];
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return false;
    let blend = 1;
    if (outline?.length && blob.r > 0) {
      let minRadius = Infinity;
      let maxRadius = 0;
      for (const point of outline) {
        const radius = Math.hypot(point.x, point.y);
        if (radius < minRadius) minRadius = radius;
        if (radius > maxRadius) maxRadius = radius;
      }
      const spread = (maxRadius - minRadius) / blob.r;
      const p = Math.max(0, Math.min(1, (spread - REFLECTION_BLEND_START) / (REFLECTION_BLEND_FULL - REFLECTION_BLEND_START)));
      blend = p * p * (3 - 2 * p);
    }
    if (blend < 0.999) drawPinnedReflection(image, blob, alpha * (1 - blend));
    if (blend > 0.001) drawShapeFollowingReflection(image, blob, t, alpha * blend);
    return true;
  }

  function drawSoftBlobHighlight(blob, t, speed, wobble = 0, activeDeform = false, outline = null) {
    if (drawWarpedBlobReflection(blob, t, 0.72 + Math.min(0.08, wobble * 0.3), outline)) return;
    const drift = Math.sin(t * 1.25 + blob.phase) * blob.r * 0.018;
    const speedAlpha = Math.min(0.05, speed * 0.006);
    let contactBias = 0;
    let contactX = 0;
    let contactY = 0;
    for (const patch of blob.contactPatches || []) {
      if (patch.visual === false) continue;
      const strength = Math.max(0, patch.strength || 0);
      const localAngle = patch.angle - (blob.renderAngle || 0);
      contactBias += strength;
      contactX += Math.cos(localAngle) * strength;
      contactY += Math.sin(localAngle) * strength;
    }
    contactBias = Math.min(1, contactBias * 5.5);
    const capSkew = Math.max(-0.18, Math.min(0.18, contactX * 1.4));
    const capSink = Math.max(-0.05, Math.min(0.08, contactY * 0.7));
    const highlightDeform = activeDeform
      ? Math.min(0.22, wobble * 1.35 + contactBias * 0.08 + Math.min(blob.squish || 0, ACTIVE_SQUISH_LIMIT) * 0.28)
      : Math.min(0.045, wobble * 0.75 + contactBias * 0.025);
    const reflectVariant = Math.abs(capSkew) > 0.045 || (activeDeform && (wobble > 0.045 || Math.abs(blob.vx) > Math.abs(blob.vy) * 0.7))
      ? (capSkew < 0 || blob.vx < -0.18 ? "bl_reflect2.png" : "br_reflect2.png")
      : "bo_reflect.png";
    const reflectSprite = originalImages[reflectVariant] || originalImages["bo_reflect.png"];
    if (reflectSprite?.complete && reflectSprite.naturalWidth) {
      const isSideReflect = reflectVariant === "bl_reflect2.png" || reflectVariant === "br_reflect2.png";
      const reflectBounds = reflectVariant === "bl_reflect2.png"
        ? { x: 17, y: 4, w: 224, h: 169 }
        : (reflectVariant === "br_reflect2.png"
          ? { x: 15, y: 4, w: 224, h: 169 }
          : {
            x: reflectSprite.naturalWidth * (8 / 64),
            y: reflectSprite.naturalHeight * (1 / 64),
            w: reflectSprite.naturalWidth * (48 / 64),
            h: reflectSprite.naturalHeight * (48 / 64),
          });
      ctx.save();
      ctx.rotate(-(blob.renderAngle || 0));
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.86 + speedAlpha + (activeDeform ? 0.04 : 0);
      const reflectBaseScale = isSideReflect ? 2.2 : 2.04;
      const reflectW = blob.r * (reflectBaseScale + highlightDeform * 0.24);
      const reflectH = blob.r * (reflectBaseScale - highlightDeform * 0.08);
      const reflectX = -reflectW / 2 + drift + capSkew * blob.r * 0.22;
      const reflectY = -reflectH / 2 + capSink * blob.r * 0.28;
      ctx.drawImage(
        reflectSprite,
        reflectBounds.x,
        reflectBounds.y,
        reflectBounds.w,
        reflectBounds.h,
        reflectX,
        reflectY,
        reflectW,
        reflectH,
      );
      ctx.restore();
      return;
    }
    const capRx = blob.r * (0.76 + highlightDeform * 0.54);
    const capRy = blob.r * (0.44 - highlightDeform * 0.12);
    const capY = -blob.r * (0.46 - capSink + highlightDeform * 0.05);
    const topY = capY - capRy * (0.56 - highlightDeform * 0.14);
    const bottomY = capY + capRy * (0.6 + highlightDeform * 0.18);
    const leftX = drift - capRx;
    const rightX = drift + capRx;
    const skewX = blob.r * capSkew;
    const shineRx = blob.r * (0.2 + highlightDeform * 0.09);
    const shineRy = blob.r * (0.12 - highlightDeform * 0.025);
    ctx.save();
    ctx.rotate(-(blob.renderAngle || 0));
    ctx.globalCompositeOperation = "screen";
    const cap = ctx.createLinearGradient(0, -blob.r * 0.9, 0, blob.r * 0.18);
    cap.addColorStop(0, `rgba(255,255,255,${0.7 + speedAlpha})`);
    cap.addColorStop(0.28, `rgba(238,242,244,${0.56 + speedAlpha})`);
    cap.addColorStop(0.68, "rgba(176,187,196,0.34)");
    cap.addColorStop(1, "rgba(142,154,166,0.06)");
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.moveTo(leftX + blob.r * 0.05, capY);
    ctx.bezierCurveTo(
      leftX + capRx * 0.12 + skewX * 0.25,
      topY,
      rightX - capRx * 0.22 + skewX,
      topY - blob.r * highlightDeform * 0.14,
      rightX - blob.r * 0.05 + skewX * 0.3,
      capY - capRy * 0.05,
    );
    ctx.bezierCurveTo(
      rightX - capRx * 0.18 - skewX * 0.2,
      bottomY,
      leftX + capRx * 0.24 - skewX,
      bottomY + blob.r * highlightDeform * 0.12,
      leftX + blob.r * 0.05,
      capY,
    );
    ctx.closePath();
    ctx.fill();

    const lowerLens = ctx.createRadialGradient(
      drift + capSkew * blob.r * 0.22,
      capY + capRy * 0.55,
      blob.r * 0.08,
      drift + capSkew * blob.r * 0.12,
      capY + capRy * 0.36,
      blob.r * 1.08,
    );
    lowerLens.addColorStop(0, `rgba(245,248,250,${0.18 + highlightDeform * 0.12})`);
    lowerLens.addColorStop(0.48, "rgba(190,200,206,0.12)");
    lowerLens.addColorStop(1, "rgba(70,82,100,0)");
    ctx.fillStyle = lowerLens;
    ctx.beginPath();
    ctx.ellipse(
      drift + capSkew * blob.r * 0.1,
      capY + capRy * 0.42,
      capRx * 0.92,
      capRy * 0.88,
      capSkew * 0.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    const shine = ctx.createRadialGradient(
      -blob.r * 0.46 + drift, -blob.r * 0.72, 0,
      -blob.r * 0.46 + drift, -blob.r * 0.72, blob.r * 0.26
    );
    shine.addColorStop(0, "rgba(255,255,255,0.96)");
    shine.addColorStop(0.24, "rgba(255,255,255,0.58)");
    shine.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = shine;
    ctx.beginPath();
    ctx.ellipse(
      -blob.r * 0.46 + drift + skewX * 0.25,
      -blob.r * 0.72 + capSink * blob.r * 0.45,
      shineRx,
      shineRy,
      -0.22 - highlightDeform * 0.45 + capSkew * 0.35,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    ctx.strokeStyle = `rgba(255,255,255,${0.13 + highlightDeform * 0.18})`;
    ctx.lineWidth = Math.max(0.8, blob.r * 0.018);
    ctx.beginPath();
    ctx.moveTo(leftX + capRx * 0.18, bottomY - capRy * 0.2);
    ctx.bezierCurveTo(
      drift - capRx * 0.22 - skewX * 0.15,
      bottomY + capRy * 0.08,
      drift + capRx * 0.32 + skewX * 0.25,
      bottomY - capRy * 0.02,
      rightX - capRx * 0.14,
      capY + capRy * 0.15,
    );
    ctx.stroke();
    ctx.restore();
  }

  const SELECTED_GLOW_LAYERS = [
    { inflate: 1.28, alpha: 0.13, blur: 20 },
    { inflate: 1.18, alpha: 0.2, blur: 12 },
    { inflate: 1.08, alpha: 0.18, blur: 5 },
  ];
  const selectedGlowSprites = new Map();

  // The blurred halo is soft enough that a round sprite matches the deformed
  // outline; rendering it once per radius removes three live shadowBlur fills
  // per selected drop per frame (the costliest canvas op on mobile GPUs).
  // The sprite is built at device resolution, so shadowBlur (which ignores
  // the transform and is measured in device pixels) looks exactly as before.
  function selectedGlowSprite(radius) {
    const resolution = Math.max(0.5, Math.round(scale * renderDpr * 8) / 8);
    const r = Math.max(4, Math.round(radius));
    const key = `${r}@${resolution}`;
    let sprite = selectedGlowSprites.get(key);
    if (sprite) return sprite;
    const extent = r * 1.28 + 24 / resolution * 1.6;
    const canvasEl = document.createElement("canvas");
    canvasEl.width = canvasEl.height = Math.max(1, Math.ceil(extent * 2 * resolution));
    const g = canvasEl.getContext("2d");
    g.scale(resolution, resolution);
    g.translate(extent, extent);
    g.globalCompositeOperation = "screen";
    for (const layer of SELECTED_GLOW_LAYERS) {
      g.shadowColor = `rgba(40,190,255,${layer.alpha * 1.8})`;
      g.shadowBlur = layer.blur;
      g.fillStyle = `rgba(35,180,255,${layer.alpha})`;
      g.beginPath();
      g.arc(0, 0, r * layer.inflate, 0, Math.PI * 2);
      g.fill();
    }
    sprite = { canvas: canvasEl, extent, radius: r };
    if (selectedGlowSprites.size > 48) selectedGlowSprites.clear();
    selectedGlowSprites.set(key, sprite);
    return sprite;
  }

  function drawSelectedBlobGlow(blob, t) {
    const pulse = 1 + Math.sin(t * 6.5) * 0.035;

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const sprite = selectedGlowSprite(blob.r);
    const size = sprite.extent * 2 * pulse * (blob.r / sprite.radius);
    ctx.drawImage(sprite.canvas, -size / 2, -size / 2, size, size);
    ctx.fillStyle = "rgba(155,235,255,0.12)";
    blobShapePath(blob, t, 1.03 * pulse);
    ctx.fill();
    ctx.restore();
  }

  function blobMergeGrowthScale(blob) {
    const duration = Math.max(0, blob.mergeGrowthDuration || 0);
    if (duration <= 0 || !Number.isFinite(blob.mergeVisualFromRadius) || blob.r <= 0) return 1;
    const p = Math.max(0, Math.min(1, (blob.mergeGrowthAge || 0) / duration));
    const eased = p * p * (3 - 2 * p);
    const startScale = Math.max(0.15, Math.min(1, blob.mergeVisualFromRadius / blob.r));
    return startScale + (1 - startScale) * eased;
  }

  function currentBlobVisualRadius(blob) {
    return blob.r * blobMergeGrowthScale(blob);
  }
  function blobPopPulseScale(blob) {
    if (blob.popTimer === null || !shouldShowPopTimerRing()) return 1;
    const charge = Math.max(0, Math.min(1, 1 - blob.popTimer / getPopTimerDuration()));
    const urgent = blobPopUrgency(blob);
    return 1 + Math.sin(charge * Math.PI * 14) * 0.008 + charge * 0.006
      + (urgent ? urgent.amount * (0.5 + 0.5 * Math.sin(urgent.phase)) * 0.045 : 0);
  }

  // Last ~0.6 s before a timed pop: pulse/blink with rising frequency (5 -> ~14 Hz).
  const POP_URGENT_WINDOW = 0.6;
  function blobPopUrgency(blob) {
    if (blob.popTimer === null || !(blob.popTimer < POP_URGENT_WINDOW) || !shouldShowPopTimerRing()) return null;
    const e = POP_URGENT_WINDOW - Math.max(0, blob.popTimer);
    const amount = Math.min(1, e / 0.15);
    const phase = Math.PI * 2 * (5 * e + 7.5 * e * e) - Math.PI / 2;
    return { amount, phase };
  }

  function drawBlob(blob, options = {}) {
    const timeSeconds = options.staticPreview ? 0 : performance.now() / 1000;
    const speed = Math.hypot(blob.vx, blob.vy);
    const actionDeform = Math.max(0, blob.deformTimer || 0);
    const impactDeform = actionDeform > 0 && blob.squish > 0.075 && !(blob.contactPatches || []).some((patch) => patch.visual === false);
    const activeDeform = (blob.id === state.controlledId && state.pointer.active) || blob.mergeAssistTimer > 0 || blob.popTimer !== null || impactDeform;
    const wobble = actionDeform > 0
      ? Math.min(activeDeform ? 0.18 : 0.035, speed * (activeDeform ? 0.006 : 0.0015) + Math.min(blob.squish, activeDeform ? ACTIVE_SQUISH_LIMIT : PASSIVE_SQUISH_LIMIT) * (activeDeform ? 0.76 : 0.22))
      : 0;
    const spawnEase = Math.sin(Math.min(1, blob.spawnAge) * Math.PI * 0.5);
    const sx = 1 + wobble * 0.55;
    const sy = 1 - wobble * 0.25;
    const angle = 0;
    const displayColor = blob.frozenVoid ? voidColor : (blob.isMono ? monoColor : (blob.isSecret ? blackSecretColor : blob.color));
    const ipaDropMaterial = Boolean(displayColor?.ipaMaterial) && !blob.isSecret && !Array.isArray(blob.gradientColors);
    const materialGradient = Array.isArray(blob.gradientColors) && blob.gradientColors.every((c) => c?.ipaMaterial);

    ctx.save();
    const renderAlpha = options.alpha ?? 1;
    const blobRenderAlpha = (0.22 + spawnEase * 0.78) * renderAlpha;
    ctx.globalAlpha = blobRenderAlpha * (ipaDropMaterial || materialGradient ? 1 : 0.68);
    ctx.translate(blob.x, blob.y);
    ctx.rotate(angle);
    blob.renderAngle = angle;

    const showTimerRing = shouldShowPopTimerRing();
    const pulseScale = blobPopPulseScale(blob);

    const spawnScale = 0.45 + spawnEase * 0.55;
    const mergeGrowthScale = blobMergeGrowthScale(blob);
    ctx.scale(pulseScale * spawnScale * mergeGrowthScale, pulseScale * spawnScale * mergeGrowthScale);


    const selected = options.selected ?? state.selected.has(blob.id);
    if (selected) {
      drawSelectedBlobGlow(blob, timeSeconds);
    }

    const juicy = ipaDropMaterial ? juicyDropColors(displayColor) : null;
    const ipaMaterialStops = juicy ? juicy.stops : null;
    const gradientColors = Array.isArray(blob.gradientColors) && blob.gradientColors.length >= 2
      ? blob.gradientColors
      : null;
    const body = gradientColors
      ? ctx.createLinearGradient(-blob.r * 0.82, -blob.r * 0.42, blob.r * 0.84, blob.r * 0.5)
      : ctx.createRadialGradient(-blob.r * 0.32, -blob.r * 0.55, blob.r * 0.1, 0, 0, blob.r);
    if (ipaMaterialStops) {
      for (const stop of ipaMaterialStops) body.addColorStop(stop.offset, stop.color);
    } else if (gradientColors) {
      body.addColorStop(0, gradientColors[0].fill);
      body.addColorStop(0.18, gradientColors[0].fill);
      body.addColorStop(0.36, gradientColors[0].glow || gradientColors[0].fill);
      body.addColorStop(0.5, gradientColors[1].glow || gradientColors[1].fill);
      body.addColorStop(0.64, gradientColors[1].fill);
      body.addColorStop(0.84, gradientColors[1].fill);
      body.addColorStop(1, gradientColors[1].dark || gradientColors[1].fill);
    } else {
      body.addColorStop(0, displayColor.fill);
      body.addColorStop(0.58, displayColor.fill);
      body.addColorStop(1, displayColor.dark);
    }

    // All unscaled layers in this draw use the same deformed outline.
    const outline = sampleBlobOutline(blob);
    ctx.save();
    if (ipaDropMaterial || materialGradient) ctx.globalAlpha = blobRenderAlpha * IPA_DROP_BODY_ALPHA;
    ctx.fillStyle = body;
    traceBlobOutline(outline);
    ctx.fill();
    ctx.restore();
    ctx.save();
    traceBlobOutline(outline);
    ctx.clip();
    if (juicy && !lowPerformanceMode) {
      // Light gathered at the bottom of the drop, like a lens.
      const caustic = ctx.createRadialGradient(0, blob.r * 0.58, 0, 0, blob.r * 0.58, blob.r * 0.78);
      caustic.addColorStop(0, juicy.caustic);
      caustic.addColorStop(1, juicy.causticClear);
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = caustic;
      ctx.fillRect(-blob.r, -blob.r * 0.1, blob.r * 2, blob.r * 1.3);
      ctx.globalCompositeOperation = "source-over";
    }
    drawSoftBlobHighlight(blob, timeSeconds, speed, wobble, activeDeform, outline);
    ctx.restore();
    if (blob.frozenVoid) {
      ctx.save();
      traceBlobOutline(outline);
      ctx.clip();
      const voidBody = ctx.createRadialGradient(-blob.r * 0.28, -blob.r * 0.42, blob.r * 0.08, 0, 0, blob.r);
      voidBody.addColorStop(0, "rgba(140,210,255,0.72)");
      voidBody.addColorStop(0.38, "rgba(54,54,105,0.88)");
      voidBody.addColorStop(1, "rgba(5,4,20,0.96)");
      ctx.fillStyle = voidBody;
      ctx.fillRect(-blob.r * 1.2, -blob.r * 1.2, blob.r * 2.4, blob.r * 2.4);
      ctx.globalCompositeOperation = "screen";
      ctx.strokeStyle = "rgba(175,230,255,0.72)";
      ctx.lineWidth = Math.max(1.2, blob.r * 0.035);
      for (let i = 0; i < 3; i++) {
        const a = blob.phase * 0.15 + i * Math.PI * 0.67;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * blob.r * 0.14, Math.sin(a) * blob.r * 0.14);
        ctx.lineTo(Math.cos(a + 0.18) * blob.r * 0.58, Math.sin(a + 0.18) * blob.r * 0.58);
        ctx.stroke();
      }
      ctx.restore();
    }
    const popUrgent = blobPopUrgency(blob);
    const urgentFlash = popUrgent ? popUrgent.amount * Math.max(0, Math.sin(popUrgent.phase)) * 0.7 : 0;
    if (blob.colorFlash > 0.01 || urgentFlash > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = Math.min(0.55, Math.max(blob.colorFlash * 0.5, urgentFlash));
      ctx.fillStyle = blob.color.glow;
      traceBlobOutline(outline);
      ctx.fill();
      ctx.restore();
    }

    traceBlobOutline(outline);
    ctx.strokeStyle = "rgba(24,35,48,0.34)";
    ctx.lineWidth = Math.max(1.2, blob.r * 0.035);
    ctx.stroke();

    if (blob.type === "freeze") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.strokeStyle = "rgba(210,250,255,0.9)";
      ctx.lineWidth = Math.max(1.5, blob.r * 0.05);
      ctx.beginPath();
      ctx.arc(0, 0, blob.r * 0.74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.88)";
      ctx.lineWidth = Math.max(1.4, blob.r * 0.045);
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -blob.r * 0.34, Math.sin(a) * -blob.r * 0.34);
        ctx.lineTo(Math.cos(a) * blob.r * 0.34, Math.sin(a) * blob.r * 0.34);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (blob.type === "clean") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.strokeStyle = "rgba(235,255,246,0.92)";
      ctx.lineWidth = Math.max(1.4, blob.r * 0.045);
      ctx.beginPath();
      ctx.arc(0, 0, blob.r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.76)";
      for (let i = 0; i < 3; i++) {
        const a = blob.phase + i * Math.PI * 0.68;
        const px = Math.cos(a) * blob.r * 0.32;
        const py = Math.sin(a) * blob.r * 0.24;
        ctx.beginPath();
        ctx.ellipse(px, py, blob.r * 0.08, blob.r * 0.03, -a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (blob.type === "bonus") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = Math.max(2, blob.r * 0.07);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-blob.r * 0.34, 0);
      ctx.lineTo(blob.r * 0.34, 0);
      ctx.moveTo(0, -blob.r * 0.34);
      ctx.lineTo(0, blob.r * 0.34);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,245,120,0.72)";
      ctx.lineWidth = Math.max(1.5, blob.r * 0.045);
      ctx.beginPath();
      ctx.arc(0, 0, blob.r * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (blob.type === "bomb") {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#ffef7a";
      ctx.lineWidth = Math.max(2, blob.r * 0.08);
      ctx.beginPath();
      ctx.moveTo(-blob.r * 0.22, -blob.r * 0.22);
      ctx.lineTo(blob.r * 0.22, blob.r * 0.22);
      ctx.moveTo(blob.r * 0.22, -blob.r * 0.22);
      ctx.lineTo(-blob.r * 0.22, blob.r * 0.22);
      ctx.stroke();
      ctx.restore();
    }
    // Education passes its own countdown so merged pairs show the same timer as the main game.
    const forcedTimerProgress = Number.isFinite(options.timerProgress) ? options.timerProgress : null;
    if ((blob.popTimer !== null && showTimerRing) || forcedTimerProgress !== null) {
      const ringProgress = forcedTimerProgress !== null
        ? Math.max(0, Math.min(1, forcedTimerProgress))
        : Math.max(0, Math.min(1, blob.popTimer / getPopTimerDuration()));
      const innerScale = 0.84;
      ctx.save();
      const timerTexture = originalImages["timer.png"];
      if (timerTexture?.complete && timerTexture.naturalWidth) {
        blobShapePath(blob, timeSeconds, innerScale);
        ctx.clip();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = 0.92 * renderAlpha;
        ctx.shadowColor = "rgba(100,225,255,0.68)";
        ctx.shadowBlur = 6;
        const frame = getTimerFrameIndex(ringProgress);
        const sourceSize = 128;
        const sourceX = (frame % 4) * sourceSize;
        const sourceY = Math.floor(frame / 4) * sourceSize;
        const timerSize = blob.r * 1.76;
        ctx.drawImage(timerTexture, sourceX, sourceY, sourceSize, sourceSize, -timerSize / 2, -timerSize / 2, timerSize, timerSize);
      }
      ctx.restore();
    }
    if (blob.maxMergeTextTimer > 0) {
      const alpha = Math.min(1, blob.maxMergeTextTimer / 0.18) * Math.min(1, (0.9 - blob.maxMergeTextTimer) / 0.12 + 1);
      const text = t("MAX MERGE");
      const textSize = fitTextSize(text, Math.max(10, blob.r * 0.28), 7, blob.r * 1.42);
      ctx.save();
      blobShapePath(blob, timeSeconds, 0.9);
      ctx.clip();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.shadowColor = "rgba(0,0,0,0.42)";
      ctx.shadowBlur = Math.max(2, blob.r * 0.08);
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `900 ${textSize}px ${uiFont}`;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  function getTimerFrameIndex(progress) {
    return Math.max(0, Math.min(15, Math.round(progress * 15)));
  }

  function getBugShadowFrameIndex(timeMs, seed = 0) {
    return Math.floor(timeMs / 110 + seed) % 16;
  }

  function powerUpBugNumber(type) {
    // Bug filenames follow the shell artwork, not the ePowerUpTypes enum order.
    if (type === PowerUpType.PearlWhite) return "07";
    if (type === PowerUpType.Tornado) return "03";
    if (type === PowerUpType.MonoDeColor) return "05";
    if (type === PowerUpType.VoidFreezer) return "06";
    if (type === PowerUpType.Painter) return "04";
    if (type === PowerUpType.Bomb) return "02";
    return "01";
  }

  function drawBug(bug) {
    ctx.save();
    ctx.translate(bug.x, bug.y);
    const bugScale = bug.scale || 1;
    ctx.scale(bugScale, bugScale);
    const nowMs = performance.now();
    ctx.rotate(bug.a + (bug.staticPreview ? 0 : Math.sin(nowMs / 700 + bug.blink) * 0.08));
    const bugNumber = powerUpBugNumber(bug.type);
    const flying = bug.flying ?? bug.blink >= 1;
    const isUnknownBug = bug.type === PowerUpType.Unknown;
    const sprite = isUnknownBug
      ? originalImages["unknown_bug.png"]
      : originalImages[`bug${bugNumber}${flying ? "_fly" : ""}.png`];
    const legsSprite = originalImages["buglegs.png"];
    const shadowSprite = originalImages[flying ? "shadow_fly.png" : "bugshadow.png"];
    if (sprite?.complete && sprite.naturalWidth >= 64) {
      const frame = isUnknownBug || bug.staticPreview ? 0 : Math.floor(nowMs / 150 + bug.blink) % 4;
      const sx = (frame % 2) * 64;
      const sy = Math.floor(frame / 2) * 64;
      if (shadowSprite?.complete && shadowSprite.naturalWidth) {
        ctx.globalAlpha = flying ? 0.38 : 0.42;
        const shadowSize = flying ? 28 : 36;
        const shadowFrame = bug.staticPreview ? 0 : getBugShadowFrameIndex(nowMs, bug.blink);
        const shadowCols = flying ? Math.max(1, Math.floor(shadowSprite.naturalWidth / 32)) : Math.max(1, Math.floor(shadowSprite.naturalWidth / 16));
        const shadowFrameSize = flying ? 32 : 16;
        const shadowRows = Math.max(1, Math.floor(shadowSprite.naturalHeight / shadowFrameSize));
        const shadowCount = Math.max(1, shadowCols * shadowRows);
        const safeFrame = shadowFrame % shadowCount;
        const shx = (safeFrame % shadowCols) * shadowFrameSize;
        const shy = Math.floor(safeFrame / shadowCols) * shadowFrameSize;
        ctx.drawImage(
          shadowSprite,
          shx,
          shy,
          shadowFrameSize,
          shadowFrameSize,
          -shadowSize / 2 + 2,
          flying ? 6 : -shadowSize / 2 + 8,
          shadowSize,
          shadowSize,
        );
      } else {
        ctx.globalAlpha = 0.32;
        ctx.fillStyle = "#14210c";
        ctx.beginPath();
        ctx.ellipse(2, 4, 17, 11, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!flying && legsSprite?.complete && legsSprite.naturalWidth >= 256) {
        const legFrame = bug.staticPreview || !bug.walking ? 0 : Math.floor(nowMs / 78 + (bug.walkPhase || 0)) % 16;
        const legSx = (legFrame % 4) * 64;
        const legSy = Math.floor(legFrame / 4) * 64;
        ctx.drawImage(legsSprite, legSx, legSy, 64, 64, -24, -24, 48, 48);
      }
      const walkBob = !flying && bug.walking && !bug.staticPreview
        ? -Math.abs(Math.sin(nowMs / 78 * Math.PI + (bug.walkPhase || 0))) * 0.9
        : 0;
      if (isUnknownBug) ctx.drawImage(sprite, -24, -24 + walkBob, 48, 48);
      else ctx.drawImage(sprite, sx, sy, 64, 64, -24, -24 + walkBob, 48, 48);
      ctx.restore();
      return;
    }
    ctx.fillStyle = "#14120f";
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bug.blink < 1 ? "#df2630" : "#87d83c";
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#161616";
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(-10, i * 6);
      ctx.lineTo(-19, i * 8 - 5);
      ctx.moveTo(10, i * 6);
      ctx.lineTo(19, i * 8 - 5);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.beginPath();
    ctx.arc(-4, -7, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawAttachedPowerUps() {
    if (!usesAttachedPowerUps()) return;
    const time = performance.now() / 1000;
    for (const blob of state.blobs) {
      if (!blob.powerUp) continue;
      const orbit = blob.phase + time * 0.92;
      const visualRadius = currentBlobVisualRadius(blob);
      const bugX = blob.x + Math.cos(orbit) * visualRadius * 0.24;
      const bugY = blob.y - visualRadius * 0.2 + Math.sin(orbit) * visualRadius * 0.1;
      const velocityX = -Math.sin(orbit) * visualRadius * 0.24;
      const velocityY = Math.cos(orbit) * visualRadius * 0.1;
      const walkHeading = Math.atan2(velocityY, velocityX) + Math.PI / 2;
      drawBug({
        x: bugX,
        y: bugY,
        a: walkHeading,
        blink: blob.powerUp.type === PowerUpType.Painter ? 2 : 0,
        type: blob.powerUp.type,
        flying: false,
        walking: true,
        walkPhase: blob.id * 1.73,
        scale: Math.max(0.53, Math.min(0.75, (visualRadius / 70) * 1.1)),
      });
    }
  }

  function drawPowerUpFlights() {
    for (const bug of state.powerUpFlights) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, bug.life / 0.9);
      drawBug({ ...bug, a: -0.45, scale: 0.62, flying: true });
      ctx.restore();
    }
  }

  function startBonusBugBurst(blob) {
    state.bonusBugBursts.push({
      x: blob.x,
      y: blob.y,
      size: Math.max(104, blob.r * 3.15),
      age: 0,
      duration: 0.88 / 1.5,
      phase: blob.phase || 0,
    });
  }

  function drawBonusBugBursts(dt) {
    const sprite = originalImages["_cau_04_1.png"];
    const starSprite = originalImages["star.png"];
    const dustSprite = originalImages["star_dust.png"];
    let writeIndex = 0;
    for (const burst of state.bonusBugBursts) {
      burst.age += dt;
      const progress = Math.min(0.999, burst.age / burst.duration);
      const frame = Math.min(15, Math.floor(progress * 16));
      const fadeIn = Math.min(1, progress * 7);
      const fadeOut = Math.min(1, (1 - progress) * 8);
      const alpha = Math.min(fadeIn, fadeOut);
      const size = burst.size * (0.88 + progress * 0.18);
      if (sprite?.complete && sprite.naturalWidth >= 512) {
        const sx = (frame % 4) * 128;
        const sy = Math.floor(frame / 4) * 128;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(burst.x, burst.y);
        ctx.rotate(Math.sin(burst.phase) * 0.08);
        ctx.drawImage(sprite, sx, sy, 128, 128, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
      drawFxAtlasFrame("_cau_06.png", burst.age, burst.duration, burst.x, burst.y, size * 0.92, {
        alpha: alpha * 0.82,
        rotation: -Math.sin(burst.phase) * 0.06,
      });
      if (starSprite?.complete && starSprite.naturalWidth) {
        const starCount = lowPerformanceMode ? 5 : 9;
        for (let index = 0; index < starCount; index++) {
          const angle = burst.phase + index / starCount * Math.PI * 2 + progress * 0.4;
          const distance = size * (0.1 + progress * (0.28 + (index % 3) * 0.035));
          const particle = index % 2 === 0 || !dustSprite?.complete ? starSprite : dustSprite;
          const particleSize = size * (0.075 + (index % 3) * 0.012) * (1 - progress * 0.35);
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          ctx.globalAlpha = alpha * (index % 2 === 0 ? 0.9 : 0.62);
          ctx.translate(burst.x + Math.cos(angle) * distance, burst.y + Math.sin(angle) * distance);
          ctx.rotate(angle + progress * 1.8);
          ctx.drawImage(particle, -particleSize / 2, -particleSize / 2, particleSize, particleSize);
          ctx.restore();
        }
      }
      if (burst.age < burst.duration) state.bonusBugBursts[writeIndex++] = burst;
    }
    state.bonusBugBursts.length = writeIndex;
  }

  function drawProgressBug() {
    const targetScore = getTargetScore();
    const progress = isCoreProgressCampaignLevel()
      ? Math.min(1, state.levelProgress / getCampaignLevelTarget(levelConfig[state.level]))
      : (isIpaCampaign()
        ? state.ipaProgress
      : (isIpaKeepUp() ? state.toadieProgress : (Number.isFinite(targetScore) ? Math.min(1, state.score / targetScore) : 0)));
    const topLimit = safeArea.top + 80;
    const bottomLimit = H - safeArea.bottom - 60;
    const y = bottomLimit - progress * (bottomLimit - topLimit);
    const stemX = safeArea.left + 5;
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(39,105,24,0.38)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(stemX, bottomLimit + 8);
    ctx.lineTo(stemX, topLimit - 8);
    ctx.stroke();
    ctx.strokeStyle = "rgba(157,230,54,0.62)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(stemX, bottomLimit + 8);
    ctx.lineTo(stemX, y);
    ctx.stroke();
    ctx.restore();

  }

  function menuBugSpots() {
    return [
      { x: W / 2 + 70, y: H - safeArea.bottom - 65, a: -0.1, blink: 0, scale: 0.8 },
    ];
  }

  function logsViewportRect() {
    return {
      x: safeArea.left + 18,
      y: safeArea.top + 72,
      w: W - safeArea.left - safeArea.right - 36,
      h: Math.max(170, H - safeArea.top - safeArea.bottom - 190),
    };
  }

  function logEntries() {
    const release105 = isChineseUi
      ? {
          title: "版本 1.0.5",
          lines: [
            "第14关新增黑色水滴互动教学，完成后才开始正式关卡",
            "危险警告仅在生成区域接近堵塞时触发，并能更快解除",
            "通关后立即停止水滴和奖励虫生成",
            "所有语言均已补全秘密水滴与最高纪录文本",
          ],
        }
      : (isRussianUi
        ? {
            title: "ВЕРСИЯ 1.0.5",
            lines: [
              "На уровне 14 добавлено интерактивное обучение чёрной капле до начала уровня",
              "DANGER срабатывает ближе к реальной блокировке и быстрее отключается",
              "После завершения уровня спаун капель и бонусных жуков сразу прекращается",
              "Переводы секретной капли и подписи рекорда добавлены для всех языков",
            ],
          }
        : (isKazakhUi
          ? {
              title: "НҰСҚА 1.0.5",
              lines: [
                "14-деңгейдің алдында қара тамшыға арналған интерактивті оқыту қосылды",
                "Қауіп белгісі тек шығу аймағы бітелуге жақындағанда жанады",
                "Деңгей аяқталғаннан кейін тамшылар мен бонус қоңыздар шықпайды",
                "Құпия тамшы мен рекорд мәтіндері барлық тілге аударылды",
              ],
            }
          : (isBelarusianUi
            ? {
                title: "ВЕРСІЯ 1.0.5",
                lines: [
                  "Перад узроўнем 14 дададзена інтэрактыўнае навучанне чорнай кроплі",
                  "Небяспека ўключаецца бліжэй да сапраўднай блакіроўкі і хутчэй знікае",
                  "Пасля завяршэння ўзроўню кроплі і бонусныя жукі больш не з'яўляюцца",
                  "Тэксты сакрэтнай кроплі і рэкорду перакладзены на ўсе мовы",
                ],
              }
            : (isTatarUi
              ? {
                  title: "1.0.5 ВЕРСИЯСЕ",
                  lines: [
                    "14 нче дәрәҗә алдыннан кара тамчы өчен интерактив өйрәтү өстәлде",
                    "Куркыныч билгесе чыгу урыны чынлап та томаланганда гына кабына",
                    "Дәрәҗә тәмамлангач тамчылар һәм бонус коңгызлары чыгудан туктый",
                    "Яшерен тамчы һәм рекорд текстлары барлык телләргә тәрҗемә ителде",
                  ],
                }
              : {
                  title: "VERSION 1.0.5",
                  lines: [
                    "Level 14 now teaches the secret black drop before the level begins",
                    "DANGER triggers closer to a real spawn blockage and clears sooner",
                    "Drop and bonus-bug spawning stops as soon as a level is complete",
                    "Secret-drop and record labels are localized in every language",
                  ],
                }))));

    if (isChineseUi) {
      return [
        release105,
        {
          title: "版本 1.0.4",
          lines: [
            "水滴升级为 28 点柔体物理，形变更加自然",
            "水滴轮廓紧密接触，不再出现明显重叠或缝隙",
            "水滴堆叠更加稳定，消除抖动并隐藏生成区域",
          ],
        },
        {
          title: "版本 0.1c",
          lines: [
            "所有长形玻璃选择器高度增加 25%",
            "通关后只有点击继续按钮才会进入下一关",
            "循环生成的每批水滴增加 2 个",
          ],
        },
        {
          title: "版本 0.1a",
          lines: [
            "主线目标改为 Variant A 混合曲线",
            "1-34 关目标更平滑，减少后期刷分感",
            "点击顶部分数会短暂显示当前关卡目标",
            "版本日志改为可滚动页面，返回按钮固定在下方",
          ],
        },
        {
          title: "版本 0.1",
          lines: [
            "珍珠虫会吸收同色水滴后爆开",
            "龙卷风覆盖全场并帮助同色合并",
            "限时 / 节奏 / 龙卷测试隐藏边缘虫",
            "手势提示改为清晰文字提示",
          ],
        },
        {
          title: "版本 0.0",
          lines: ["Web 测试版", "移动布局修复", "原版虫子资源接入"],
        },
      ];
    }
    if (isBelarusianUi) {
      return [
        release105,
        {
          title: "ВЕРСІЯ 1.0.4",
          lines: [
            "Кроплі атрымалі новую 28-кропкавую soft-body фізіку і мякчэйшую дэфармацыю",
            "Контуры кропель датыкаюцца без бачных перакрыццяў і зазораў",
            "Стосы стабілізаваныя: прыбраны дрыжанне і бачная зона з'яўлення",
          ],
        },
        {
          title: "ВЕРСІЯ 0.1c",
          lines: [
            "Вышыня ўсіх доўгіх шкляных селектараў павялічана на 25%",
            "Пасля перамогі наступны ўзровень запускаецца толькі кнопкай Працягнуць",
            "У кожнай цыклічнай партыі цяпер на 2 кроплі больш",
          ],
        },
        {
          title: "ВЕРСІЯ 0.1a",
          lines: [
            "Мэты асноўнай гульні пераведзены на гібрыдную шкалу Variant A",
            "Узроўні 1-34 сталі карацейшымі і раўнейшымі па тэмпе",
            "Дотык да ліку зверху на некалькі секунд паказвае мэту ўзроўню",
            "Гісторыю версій можна пракручваць, кнопка Назад не закрывае тэкст",
          ],
        },
        {
          title: "ВЕРСІЯ 0.1",
          lines: [
            "Жук-жамчужына ўсмоктвае свой колер і потым лопаецца",
            "Жук-тарнада стаў мацнейшым і дзейнічае на ўсё поле",
            "У часавой гонцы і тэмпе крайнія жукі схаваныя",
            "Падказка жэстаў стала простай і чытэльнай",
          ],
        },
        {
          title: "ВЕРСІЯ 0.0",
          lines: ["Вэб-зборка для тэстаў", "Выпраўлены мабільны выгляд", "Спрайты жукоў замянілі старыя значкі"],
        },
      ];
    }
    if (isRussianUi) {
      return [
        release105,
        {
          title: "ВЕРСИЯ 1.0.4",
          lines: [
            "Новая 28-точечная soft-body физика и более мягкая деформация капель",
            "Контуры капель соприкасаются без видимых перекрытий и зазоров",
            "Стабилизированы стопки: устранены дрожание и видимая зона спауна",
          ],
        },
        {
          title: "ВЕРСИЯ 0.1c",
          lines: [
            "Высота всех продолговатых стеклянных селекторов увеличена на 25%",
            "После победы следующий уровень запускается только кнопкой Продолжить",
            "В каждой циклической партии спауна теперь на 2 капли больше",
          ],
        },
        {
          title: "ВЕРСИЯ 0.1a",
          lines: [
            "MAIN GAME: цели переведены на гибридную шкалу Variant A",
            "Уровни 1-34 стали короче и ровнее по темпу",
            "Тап по счёту сверху показывает цель уровня на пару секунд",
            "Logs теперь скроллится, Back вынесен вниз и не перекрывает текст",
          ],
        },
        {
          title: "ВЕРСИЯ 0.1",
          lines: [
            "Жук-жемчуг всасывает свой цвет и затем лопается",
            "Жук-торнадо стал сильнее и работает по всему полю",
            "Time Rush / Держи темп / Тест торнадо: крайние жуки скрыты",
            "Подсказка жестов стала простой и читаемой",
          ],
        },
        {
          title: "ВЕРСИЯ 0.0",
          lines: ["Web test build", "Mobile layout fixes", "Bug sprites replace old icons"],
        },
      ];
    }
    return [
      release105,
      {
        title: "VERSION 1.0.4",
        lines: [
          "New 28-point soft-body physics with smoother drop deformation",
          "Drop contours now touch without visible overlaps or gaps",
          "Stacks are stable with jitter and the visible spawn area removed",
        ],
      },
      {
        title: "VERSION 0.1c",
        lines: [
          "All long glass selectors are 25% taller",
          "The next level starts only from the Continue button",
          "Cyclic spawn batches now contain 2 more drops",
        ],
      },
      {
        title: "VERSION 0.1a",
        lines: [
          "MAIN GAME targets now use the Variant A hybrid curve",
          "Levels 1-34 are shorter and smoother in pacing",
          "Tap the top score to show the current level target for a moment",
          "Logs now scroll, with Back fixed below the text",
        ],
      },
      {
        title: "VERSION 0.1",
        lines: [
          "Pearl bug absorbs matching drops before it pops",
          "Tornado bug is stronger and affects the full board",
          "Time Rush / Keep-Up / Tornado Test hide edge bugs",
          "Gesture hint is now plain and readable",
        ],
      },
      {
        title: "VERSION 0.0",
        lines: ["Web test build", "Mobile layout fixes", "Bug sprites replace old icons"],
      },
    ];
  }

  function wrapLogLine(text, maxWidth, size) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    if (!words.length) return [""];
    const lines = [];
    let line = "";
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      const measured = Math.max(ctx.measureText(next).width, Array.from(next).length * size * 0.7);
      if (line && measured > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    ctx.restore();
    return lines;
  }

  function buildLogRows(maxWidth) {
    const rows = [{ text: t("VERSION LOGS"), size: isChineseUi ? 22 : 23, alpha: 0.98, gap: 32 }];
    for (const entry of logEntries()) {
      rows.push({ text: entry.title, size: isChineseUi ? 16 : 17, alpha: 0.94, gap: 28 });
      for (const line of entry.lines) {
        const lineSize = isChineseUi ? 12 : (isRussianUi || isBelarusianUi ? 11.5 : 12);
        for (const wrapped of wrapLogLine(line, maxWidth, lineSize)) {
          rows.push({ text: wrapped, size: lineSize, alpha: 0.76, gap: 18 });
        }
      }
      rows.push({ text: "", size: 1, alpha: 0, gap: 16 });
    }
    return rows;
  }

  function clampLogsScroll() {
    const view = logsViewportRect();
    const rows = buildLogRows(view.w - 14);
    const contentHeight = rows.reduce((sum, row) => sum + row.gap, 18);
    state.logsScrollMax = Math.min(0, view.h - contentHeight - 10);
    state.logsScrollOffset = Math.max(state.logsScrollMax, Math.min(0, state.logsScrollOffset));
  }

  function drawLogsMenu(time) {
    const view = logsViewportRect();
    clampLogsScroll();
    const rows = buildLogRows(view.w - 14);
    ctx.save();
    ctx.beginPath();
    ctx.rect(view.x, view.y, view.w, view.h);
    ctx.clip();
    let y = view.y + 18 + state.logsScrollOffset;
    for (const row of rows) {
      if (row.text && y > view.y - 24 && y < view.y + view.h + 24) {
        const size = fitTextSize(row.text, row.size, 7.5, view.w - 12);
        drawText(row.text, W / 2, y, size, row.alpha);
      }
      y += row.gap;
    }
    ctx.restore();

    if (state.logsScrollMax < -4) {
      const tPulse = (Math.sin(time * 4) + 1) * 0.5;
      ctx.save();
      ctx.globalAlpha = 0.34 + tPulse * 0.12;
      ctx.strokeStyle = "rgba(255,255,255,0.72)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 13, view.y + view.h + 8);
      ctx.lineTo(W / 2, view.y + view.h + 16);
      ctx.lineTo(W / 2 + 13, view.y + view.h + 8);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawMenuBugMessage(time) {
    if (time >= state.menuBugMessageUntil) return;
    const alpha = Math.min(1, (state.menuBugMessageUntil - time) * 2.8);
    const x = state.menuBugMessageX;
    const y = state.menuBugMessageY;
    drawText(t("I'm a bug"), x, y - 7, 15, alpha);
  }

  function menuLogoLayout() {
    const usableHeight = H - safeArea.top - safeArea.bottom;
    const aspect = 720 / 583; // logo_menu.png proportions (the logo is drawn from logo_parts.png)
    const maxByHeight = usableHeight * (viewportProfile.compact ? 0.29 : 0.31) * aspect;
    const width = Math.min(app.w * 0.68, W - safeArea.left - safeArea.right - 64, maxByHeight, 260);
    const height = width / aspect;
    const top = safeArea.top + Math.max(minimumTouchTarget() + 18, usableHeight * 0.09);
    const centerY = top + height * 0.5;
    return { width, height, top, bottom: top + height, centerY };
  }

  // ---- Soft-body logo --------------------------------------------------------------
  // The logo is cut into letters and droplets (assets/logo_parts.png, made by splitting
  // logo_menu.png). Each part is its own springy body: taps send a wave through the
  // parts, letters push their neighbours, and any part can be grabbed and pulled.
  const LOGO_SRC_W = 720;
  const LOGO_SRC_H = 583;
  // [atlasX, atlasY, w, h, logoX, logoY, area]
  const LOGO_PARTS = [[0,0,203,281,124,301,35707],[205,0,187,297,26,29,31137],[394,0,185,290,260,23,30779],[581,0,184,259,458,324,28696],[767,0,174,196,305,346,24081],[0,299,177,190,543,143,22547],[179,299,200,207,413,107,20972],[381,299,74,152,190,151,7677],[457,299,112,109,519,26,4740],[571,299,82,80,173,74,4597],[655,299,114,85,26,405,4597],[771,299,131,85,571,471,4331],[904,299,89,119,49,331,3752],[0,508,91,93,629,393,3470],[93,508,41,60,126,0,1405],[136,508,46,50,426,56,1316],[184,508,42,59,0,95,1285],[228,508,49,46,636,339,1284],[279,508,43,49,262,475,1264],[324,508,30,48,487,86,787],[356,508,45,33,429,310,774],[403,508,52,29,595,538,754],[457,508,32,33,215,39,635],[491,508,32,32,305,527,621],[525,508,49,18,73,474,429],[576,508,27,25,611,86,369],[605,508,23,23,27,160,261],[630,508,19,18,158,53,161]];
  const logoSoft = {
    parts: LOGO_PARTS.map((m, index) => ({
      index,
      ax: m[0], ay: m[1], w: m[2], h: m[3],
      cx: m[4] + m[2] / 2, cy: m[5] + m[3] / 2,
      letter: m[6] > 3000,
      mass: 0.6 + Math.min(2.4, m[6] / 14000),
      ox: 0, oy: 0, vx: 0, vy: 0,
      rot: 0, vrot: 0,
      sq: 0, vsq: 0, sqAngle: 0,
      sprite: null,
    })),
    alpha: null,
    spriteKey: "",
    pending: [],
    grab: null,
    lastAt: 0,
    active: false,
    tilt: 0,          // smoothed sideways tilt, -1..1
    tiltRaw: 0,
    tapTimes: [],
    scatterAt: -10,   // easter egg: parts fly apart, then reassemble
  };
  // Phone tilt: letters lean and slide a little downhill (droplets more than letters).
  window.addEventListener("devicemotion", (evt) => {
    if (state.screen !== "menu") return;
    const g = evt.accelerationIncludingGravity;
    if (!g || !Number.isFinite(g.x)) return;
    // Android reports +9.8 on the axis pointing up; iOS reports the opposite sign.
    const x = isIOSDevice ? g.x : -g.x;
    logoSoft.tiltRaw = Math.max(-1, Math.min(1, x / 9.81));
  });
  logoPartsImage.addEventListener?.("load", () => {
    try {
      const c = document.createElement("canvas");
      c.width = logoPartsImage.naturalWidth;
      c.height = logoPartsImage.naturalHeight;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(logoPartsImage, 0, 0);
      logoSoft.alpha = { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width };
    } catch {
      logoSoft.alpha = null;
    }
  });

  function menuLogoGeometry() {
    const layout = menuLogoLayout();
    const k = layout.width / LOGO_SRC_W;
    return { k, left: app.x + app.w / 2 - layout.width / 2, top: layout.top, layout };
  }

  function logoPartSprites(k) {
    const resolution = Math.max(1, Math.round(scale * renderDpr * 4) / 4);
    const key = `${k.toFixed(4)}@${resolution}`;
    if (logoSoft.spriteKey === key) return;
    logoSoft.spriteKey = key;
    const shadow = isIOSDevice ? 0 : 8;
    for (const part of logoSoft.parts) {
      const pad = 10;
      const w = part.w * k;
      const h = part.h * k;
      const el = document.createElement("canvas");
      el.width = Math.ceil((w + pad * 2) * resolution);
      el.height = Math.ceil((h + pad * 2) * resolution);
      const g = el.getContext("2d");
      g.scale(resolution, resolution);
      g.shadowColor = "rgba(0,45,20,0.26)";
      g.shadowBlur = shadow;
      g.shadowOffsetY = 4;
      g.drawImage(logoPartsImage, part.ax, part.ay, part.w, part.h, pad, pad, w, h);
      part.sprite = { canvas: el, pad, w, h };
    }
  }

  function logoPartAt(p) {
    if (!logoSoft.alpha) return null;
    const geo = menuLogoGeometry();
    let best = null;
    // Topmost first: small droplets were drawn last.
    for (let i = logoSoft.parts.length - 1; i >= 0; i--) {
      const part = logoSoft.parts[i];
      const lx = (p.x - geo.left - part.ox) / geo.k - (part.cx - part.w / 2);
      const ly = (p.y - geo.top - part.oy) / geo.k - (part.cy - part.h / 2);
      const slack = part.letter ? 4 : 10;
      if (lx < -slack || ly < -slack || lx > part.w + slack || ly > part.h + slack) continue;
      // Sample a small neighbourhood so thin strokes and droplets are easy to hit.
      const { data, w } = logoSoft.alpha;
      for (let dy = -slack; dy <= slack && !best; dy += slack) {
        for (let dx = -slack; dx <= slack; dx += slack) {
          const sx = Math.round(lx + dx);
          const sy = Math.round(ly + dy);
          if (sx < 0 || sy < 0 || sx >= part.w || sy >= part.h) continue;
          if (data[((part.ay + sy) * w + part.ax + sx) * 4 + 3] > 60) { best = part; break; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  function kickLogoPart(part, dirX, dirY, power, squash) {
    const inv = 1 / part.mass;
    part.vx += dirX * power * inv;
    part.vy += dirY * power * inv;
    part.vrot += (dirX * 0.9 - dirY * 0.25) * power * inv * 0.0045 * (part.index % 2 ? 1 : -1);
    part.vsq += squash * inv;
    part.sqAngle = Math.atan2(dirY, dirX);
    logoSoft.active = true;
  }

  function menuLogoHit(p, pointerId) {
    if (state.menuContext === "logs" || state.settingsOpen || state.infoOpen || !logoPartsImage.naturalWidth) return false;
    const part = logoPartAt(p);
    if (!part) return false;
    const geo = menuLogoGeometry();
    const now = performance.now() / 1000;
    logoSoft.tapTimes = logoSoft.tapTimes.filter((t) => now - t < 1.6);
    logoSoft.tapTimes.push(now);
    if (logoSoft.tapTimes.length >= 5 && now - logoSoft.scatterAt > 2.5) {
      logoSoft.tapTimes = [];
      scatterLogo(geo, now);
      return true;
    }
    // Hit part squashes at once; the rest get a ripple that travels outward.
    for (const other of logoSoft.parts) {
      const ox = geo.left + (other.cx * geo.k) + other.ox;
      const oy = geo.top + (other.cy * geo.k) + other.oy;
      let dx = ox - p.x;
      let dy = oy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      if (other === part) {
        kickLogoPart(other, dx * 0.4, 0.6 + dy * 0.4, 120, 2.6);
      } else {
        const reach = geo.layout.width * 0.75;
        if (d > reach) continue;
        const power = 150 * Math.pow(1 - d / reach, 1.4);
        logoSoft.pending.push({ part: other, at: now + d / 520, dx, dy, power, squash: 1.2 * (1 - d / reach) });
      }
    }
    logoSoft.grab = {
      part,
      pointerId,
      startX: p.x, startY: p.y,
      x: p.x, y: p.y,
      baseOx: part.ox, baseOy: part.oy,
      moved: false,
    };
    playSfx("pop", 0.35);
    triggerHaptic("logoTap", { kind: "impact", style: "light", ms: 8, minInterval: 0.08 });
    return true;
  }

  // Easter egg (5 quick taps): every part flies off spinning, then springs home.
  function scatterLogo(geo, now) {
    logoSoft.scatterAt = now;
    logoSoft.pending = [];
    logoSoft.grab = null;
    const cx = geo.layout.width / 2;
    const cy = geo.layout.height / 2;
    for (const part of logoSoft.parts) {
      let dx = part.cx * geo.k - cx;
      let dy = part.cy * geo.k - cy;
      const d = Math.hypot(dx, dy) || 1;
      dx = dx / d + (Math.random() - 0.5) * 0.6;
      dy = dy / d + (Math.random() - 0.5) * 0.6 - 0.35;
      const speed = (420 + Math.random() * 380) * (part.letter ? 1 : 1.5);
      part.vx = dx * speed;
      part.vy = dy * speed;
      part.vrot = (Math.random() - 0.5) * 18;
      part.vsq = 2.5;
    }
    logoSoft.active = true;
    playSfx("group", 0.8);
    triggerHaptic("logoScatter", { kind: "impact", style: "heavy", ms: 30, minInterval: 0.5 });
  }

  function menuLogoPointerMove(p, pointerId) {
    const grab = logoSoft.grab;
    if (!grab || grab.pointerId !== pointerId) return false;
    grab.x = p.x;
    grab.y = p.y;
    if (Math.hypot(p.x - grab.startX, p.y - grab.startY) > 6) grab.moved = true;
    logoSoft.active = true;
    return true;
  }

  function menuLogoPointerUp(pointerId) {
    const grab = logoSoft.grab;
    if (!grab || grab.pointerId !== pointerId) return false;
    logoSoft.grab = null;
    if (grab.moved) {
      // Snap back: a wobble proportional to how far it was pulled.
      const pull = Math.hypot(grab.part.ox, grab.part.oy);
      grab.part.vsq += Math.min(3, pull * 0.03);
      playSfx("pop", 0.22);
    }
    return true;
  }

  function stepLogoSoftBodies(dt, geo) {
    const now = performance.now() / 1000;
    if (logoSoft.pending.length) {
      logoSoft.pending = logoSoft.pending.filter((item) => {
        if (item.at > now) return true;
        kickLogoPart(item.part, item.dx, item.dy, item.power, item.squash);
        return false;
      });
    }
    logoSoft.tilt += (logoSoft.tiltRaw - logoSoft.tilt) * Math.min(1, dt * 6);
    if (Math.abs(logoSoft.tilt) > 0.015) logoSoft.active = true;
    if (!logoSoft.active && !logoSoft.grab) return;
    const grab = logoSoft.grab;
    // During the easter egg the springs start almost slack and tighten back up.
    const scatterAge = now - logoSoft.scatterAt;
    const springScale = scatterAge < 0.45 ? 0.04 : (scatterAge < 1.4 ? 0.04 + 0.96 * ((scatterAge - 0.45) / 0.95) ** 2 : 1);
    const rotLimit = scatterAge < 1.6 ? 3 : 0.35;
    const tiltPx = logoSoft.tilt * geo.layout.width;
    const maxPull = geo.layout.width * 0.22;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    let energy = 0;
    for (let s = 0; s < steps; s++) {
      for (const part of logoSoft.parts) {
        const stiff = (part.letter ? 150 : 110) * springScale;
        const damp = (part.letter ? 7.5 : 6) * (springScale < 1 ? 0.45 + 0.55 * springScale : 1);
        let tx = tiltPx * (part.letter ? 0.035 : 0.07);
        let ty = Math.abs(tiltPx) * (part.letter ? 0.004 : 0.012);
        let pullK = stiff;
        if (grab && grab.part === part) {
          let gx = grab.baseOx + (grab.x - grab.startX);
          let gy = grab.baseOy + (grab.y - grab.startY);
          const gl = Math.hypot(gx, gy);
          if (gl > maxPull) { gx *= maxPull / gl; gy *= maxPull / gl; } // elastic limit
          tx = gx; ty = gy; pullK = 420;
        }
        const ax = (-(part.ox - tx) * pullK - part.vx * damp * (pullK > stiff ? 2.2 : 1)) / part.mass;
        const ay = (-(part.oy - ty) * pullK - part.vy * damp * (pullK > stiff ? 2.2 : 1)) / part.mass;
        part.vx += ax * h;
        part.vy += ay * h;
        part.ox += part.vx * h;
        part.oy += part.vy * h;
        const tiltRot = logoSoft.tilt * (part.letter ? 0.12 : 0.25);
        part.vrot += (-(part.rot - tiltRot) * 120 * Math.max(0.15, springScale) - part.vrot * 8 * (springScale < 1 ? 0.3 : 1)) * h / part.mass;
        part.rot += part.vrot * h;
        part.rot = Math.max(-rotLimit, Math.min(rotLimit, part.rot));
        part.vsq += (-part.sq * 210 - part.vsq * 9) * h;
        part.sq += part.vsq * h;
        part.sq = Math.max(-0.32, Math.min(0.32, part.sq));
      }
      // Letters push each other when they move into a neighbour.
      for (let i = 0; i < logoSoft.parts.length; i++) {
        const a = logoSoft.parts[i];
        if (!a.letter) continue;
        for (let j = i + 1; j < logoSoft.parts.length; j++) {
          const b = logoSoft.parts[j];
          if (!b.letter) continue;
          const restX = (b.cx - a.cx) * geo.k;
          const restY = (b.cy - a.cy) * geo.k;
          const rest = Math.hypot(restX, restY);
          if (rest > geo.layout.width * 0.42) continue;
          const curX = restX + b.ox - a.ox;
          const curY = restY + b.oy - a.oy;
          const cur = Math.hypot(curX, curY) || 1;
          const overlap = rest * 0.985 - cur;
          if (overlap <= 0) continue;
          const nx = curX / cur;
          const ny = curY / cur;
          const push = overlap * 0.5;
          const total = a.mass + b.mass;
          a.ox -= nx * push * (b.mass / total);
          a.oy -= ny * push * (b.mass / total);
          b.ox += nx * push * (a.mass / total);
          b.oy += ny * push * (a.mass / total);
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) {
            a.vx += nx * rel * 0.5; a.vy += ny * rel * 0.5;
            b.vx -= nx * rel * 0.5; b.vy -= ny * rel * 0.5;
            a.vsq += Math.min(0.6, -rel * 0.002);
            b.vsq += Math.min(0.6, -rel * 0.002);
          }
        }
      }
    }
    for (const part of logoSoft.parts) {
      energy += Math.abs(part.ox) + Math.abs(part.oy) + Math.abs(part.vx) * 0.05 + Math.abs(part.vy) * 0.05
        + Math.abs(part.rot) * 40 + Math.abs(part.sq) * 40 + Math.abs(part.vsq);
    }
    if (energy < 0.4 && !grab && !logoSoft.pending.length && Math.abs(logoSoft.tilt) <= 0.015) {
      for (const part of logoSoft.parts) {
        part.ox = part.oy = part.vx = part.vy = part.rot = part.vrot = part.sq = part.vsq = 0;
      }
      logoSoft.active = false;
    }
  }

  function drawMenuLogo(time) {
    if (state.menuContext === "logs") return;
    if (!logoPartsImage.complete || !logoPartsImage.naturalWidth) return;
    const geo = menuLogoGeometry();
    const nowMs = performance.now();
    const dt = logoSoft.lastAt ? Math.min(0.05, (nowMs - logoSoft.lastAt) / 1000) : 0;
    logoSoft.lastAt = nowMs;
    stepLogoSoftBodies(dt, geo);
    logoPartSprites(geo.k);
    const breathe = 1 + Math.sin(time * 1.4) * 0.01;
    const centerX = geo.left + geo.layout.width / 2;
    const centerY = geo.top + geo.layout.height / 2;
    for (const part of logoSoft.parts) {
      const sprite = part.sprite;
      if (!sprite) continue;
      // Idle: each part bobs gently on its own phase.
      const bob = Math.sin(time * 1.7 + part.index * 0.9) * (part.letter ? 0.9 : 1.6);
      const restX = centerX + (geo.left + part.cx * geo.k - centerX) * breathe;
      const restY = centerY + (geo.top + part.cy * geo.k - centerY) * breathe;
      const x = restX + part.ox;
      const y = restY + part.oy + bob;
      // Stretch along velocity, plus the springy squash.
      const speed = Math.hypot(part.vx, part.vy);
      const stretch = Math.min(0.22, speed * 0.00055);
      const velAngle = Math.atan2(part.vy, part.vx);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(part.rot);
      if (part.sq !== 0) {
        ctx.rotate(part.sqAngle);
        ctx.scale(1 - part.sq, 1 + part.sq * 0.8);
        ctx.rotate(-part.sqAngle);
      }
      if (stretch > 0.004) {
        ctx.rotate(velAngle);
        ctx.scale(1 + stretch, 1 - stretch * 0.6);
        ctx.rotate(-velAngle);
      }
      const sw = (sprite.w + sprite.pad * 2) * breathe;
      const sh = (sprite.h + sprite.pad * 2) * breathe;
      ctx.drawImage(sprite.canvas, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();
    }
  }

  function drawVersionLabel() {
    ctx.save();
    ctx.font = `700 9px ${uiFont}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(255,255,255,0.62)";
    ctx.shadowColor = "rgba(0,35,12,0.4)";
    ctx.shadowBlur = isIOSDevice ? 0 : 2;
    const label = isIOSDevice ? `${APP_VERSION_LABEL} · ${fpsEstimate || "—"} FPS` : APP_VERSION_LABEL;
    ctx.fillText(label, app.x + safeArea.left + 8, app.y + safeArea.top + 7);
    ctx.restore();
  }

  // ---- Menu ambient drops: a few liquid drops float up the sides; tap to pop -------
  const MENU_AMBIENT_DROPS = false; // switched off for now at the user's request
  const menuDrops = { list: [], particles: [], lastAt: 0, nextId: 1 };
  function menuDropCount() {
    return lowPerformanceMode ? 4 : 6;
  }
  function spawnMenuDrop(drop, initial) {
    const side = drop.side ?? (menuDrops.nextId % 2 ? -1 : 1);
    const r = 15 + Math.random() * 11;
    const band = Math.max(r + 6, app.w * 0.2);
    const edge = side < 0 ? app.x + safeArea.left + r + 6 : app.x + app.w - safeArea.right - r - 6;
    const baseX = edge - side * Math.random() * Math.max(0, band - r);
    const y = initial
      ? safeArea.top + 40 + Math.random() * Math.max(1, H - safeArea.top - safeArea.bottom - 80)
      : H + r + Math.random() * 60;
    Object.assign(drop, {
      id: `menu-drop-${menuDrops.nextId++}`,
      side,
      baseX,
      x: baseX,
      y,
      r,
      vx: 0,
      vy: 0,
      riseSpeed: 9 + Math.random() * 10,
      swayAmp: 6 + Math.random() * 10,
      swayFreq: 0.35 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
      color: ipaMergeColors[Math.floor(Math.random() * ipaMergeColors.length)],
      respawnIn: 0,
      hidden: false,
      spawnAge: initial ? 1 : 0.2,
      squish: 0,
      deformTimer: 0,
    });
    ensureEducationLiquidBlob(drop);
    return drop;
  }
  function updateMenuDrops(dt) {
    const want = menuDropCount();
    while (menuDrops.list.length < want) menuDrops.list.push(spawnMenuDrop({ side: menuDrops.list.length % 2 ? 1 : -1 }, true));
    if (menuDrops.list.length > want) menuDrops.list.length = want;
    const t = performance.now() / 1000;
    for (const drop of menuDrops.list) {
      if (drop.hidden) {
        drop.respawnIn -= dt;
        if (drop.respawnIn <= 0) spawnMenuDrop(drop, false);
        continue;
      }
      drop.spawnAge = Math.min(1, drop.spawnAge + dt * 1.2);
      drop.y -= drop.riseSpeed * dt;
      const nextX = drop.baseX + Math.sin(t * drop.swayFreq * Math.PI * 2 * 0.5 + drop.phase) * drop.swayAmp;
      drop.vx = (nextX - drop.x) / Math.max(dt, 0.001) / 60;
      drop.vy = -drop.riseSpeed / 60;
      drop.x = nextX;
      drop.phase += dt * 0.2;
      drop.deformTimer = Math.max(0, (drop.deformTimer || 0) - dt);
      drop.squish *= Math.pow(0.9, dt * 60);
      if (drop.y + drop.r < safeArea.top - 10) spawnMenuDrop(drop, false);
    }
  }
  function drawMenuDrops(dt) {
    if (!MENU_AMBIENT_DROPS || state.menuContext === "logs") return;
    updateMenuDrops(dt);
    for (const drop of menuDrops.list) {
      if (!drop.hidden) drawBlob(drop, { alpha: 0.92, selected: false });
    }
    if (menuDrops.particles.length) paintParticleList(menuDrops.particles, dt);
  }
  function menuDropHit(p) {
    if (!MENU_AMBIENT_DROPS) return false;
    if (state.menuContext === "logs" || state.infoOpen || state.settingsOpen) return false;
    // The active menu button wins over drops floating behind it.
    if (Math.abs(p.y - state.menuBlobY) < 46) return false;
    let best = null;
    let bestD = Infinity;
    for (const drop of menuDrops.list) {
      if (drop.hidden) continue;
      const d = Math.hypot(p.x - drop.x, p.y - drop.y);
      if (d <= drop.r * 1.25 && d < bestD) { best = drop; bestD = d; }
    }
    if (!best) return false;
    spawnEducationPopSplash(menuDrops.particles, best.x, best.y, best.r, [best.color]);
    playSfx("pop", 0.5);
    triggerHaptic("menuDropPop", { kind: "impact", style: "light", ms: 10, minInterval: 0.06 });
    best.hidden = true;
    best.respawnIn = 1.2 + Math.random() * 2;
    return true;
  }

  function drawMenu() {
    leafBackground();
    {
      const nowMs = performance.now();
      const menuDt = menuDrops.lastAt ? Math.min(0.05, (nowMs - menuDrops.lastAt) / 1000) : 0;
      menuDrops.lastAt = nowMs;
      drawMenuDrops(menuDt);
    }
    ctx.save();
    const time = performance.now() / 1000;
    drawVersionLabel();
    drawStreakChip();
    const menuItems = currentMenuItems();
    if (state.menuContext !== "logs") {
      drawInfoButton(time);
      drawMusicButton(time);
      drawSettingsButton(time);
    }
    layoutMenuItems();
    updateMenuBlob();
    drawMenuLogo(time);
    const active = menuItems[state.activeMenuItem];
    if (!state.infoOpen && !state.settingsOpen) {
      if (state.menuContext === "logs") drawLogsMenu(time);
      const speed = state.menuBlobVy;
      const stretch = Math.min(1, Math.abs(speed) / 8);
      const pulse = 1 + Math.sin(time * 2.6) * 0.035;
      for (let i = 0; i < menuItems.length; i++) {
        const item = menuItems[i];
        if (i !== state.activeMenuItem) {
          drawInactiveMenuItem(item.label, app.x + app.w / 2, item.y, 21, time, item.phase);
        }
      }
      drawLiquidButton(
        active.label,
        app.x + app.w / 2,
        state.menuBlobY,
        Math.min(app.w - safeArea.left - safeArea.right - 18, app.w - 20) * (1 - stretch * 0.06) * pulse,
        (lowPerformanceMode ? 70 : 82) * (1 + stretch * 0.34) * pulse,
        time + active.phase,
        true
      );
      if (state.menuContext !== "logs") {
        const bugs = menuBugSpots();
        for (const bug of bugs) drawBug(bug);
        drawMenuBugMessage(time);
      }
    }
    drawPowerUpInfoOverlay(time);
    drawSettingsOverlay(time);
    drawDailyRewardPopup(time);
    ctx.restore();
  }

  function drawLevelSelect() {
    if (state.levelSelectMode === "ipa") {
      drawLevelGrid();
      return;
    }
    leafBackground();
    ctx.save();
    const time = performance.now() / 1000;
    const levelSelectItems = currentLevelSelectItems();
    drawBackArrowButton(time);
    updateLevelSelectBlob();
    layoutLevelSelectItems();
    const active = levelSelectItems[state.activeLevelSelect];
    const targetY = active.y;
    const speed = state.levelSelectBlobVy;
    const stretch = Math.min(1, Math.abs(speed) / 8);
    const pulse = 1 + Math.sin(time * 2.6) * 0.035;
    
    const selectTitle = state.levelSelectMode === "gameTypes" ? "GAME TYPES" : (state.levelSelectMode === "ipa" ? "SELECT STAGE" : "SELECT LEVEL");
    drawText(t(selectTitle), W / 2, safeArea.top + 60, isChineseUi ? 23 : 24, 0.9);
    
    for (let i = 0; i < levelSelectItems.length; i++) {
      const item = levelSelectItems[i];
      if (i !== state.activeLevelSelect && item.y > safeArea.top + 78 && item.y < H - safeArea.bottom - 40) {
        const drift = Math.sin(time * 1.5 + item.phase) * 3;
        drawSoftInactiveText(t(item.label), app.x + app.w / 2 + drift, item.y, isChineseUi ? 21 : 22, 0.32 + Math.sin(time * 1.2 + item.phase) * 0.05);
        const itemDescription = state.levelSelectMode === "ipa" && isIpaStageLocked(item) ? "LOCKED" : item.desc;
        drawSoftInactiveText(localizedIpaDesc(itemDescription), app.x + app.w / 2 + drift, item.y + 28, isChineseUi ? 12 : 13, 0.2 + Math.sin(time * 1.2 + item.phase) * 0.03);
      }
    }
    
    const activeLabel = t(active.label);
    const activeDescription = state.levelSelectMode === "ipa" && isIpaStageLocked(active) ? "LOCKED" : active.desc;
    const activeDescLabel = localizedIpaDesc(activeDescription);
    const activeLabelPreferredSize = isChineseUi ? 23 : 24;
    const selectorW = selectorWidthForLabels(
      activeLabel,
      activeLabelPreferredSize,
      0,
      0.62
    ) * (1 - stretch * 0.06) * pulse;
    const selectorH = (lowPerformanceMode ? 58 : 64) * (1 + stretch * 0.26) * pulse;
    drawOriginalMenuSelector(
      app.x + app.w / 2,
      state.levelSelectBlobY,
      selectorW,
      selectorH
    );
    const activeLabelSize = fitTextSize(activeLabel, activeLabelPreferredSize, 11, selectorW * 0.62);
    const activeDescSize = fitTextSize(activeDescLabel, isChineseUi ? 12 : 14, 8, W - safeArea.left - safeArea.right - 52);
    drawText(activeLabel, app.x + app.w / 2, state.levelSelectBlobY - 1, activeLabelSize, 1);
    drawText(activeDescLabel, app.x + app.w / 2, state.levelSelectBlobY + glassSelectorHeight(selectorH) * 0.5 + 5, activeDescSize, 0.92);
    
    ctx.restore();
  }

  function pauseMenuItems() {
    return [
      { label: "RESUME", action: () => { state.paused = false; state.pauseGesture = null; } },
      { label: "RESTART", action: () => { playSfx("ui"); resetGame(state.level); } },
      { label: "MENU", action: () => { playSfx("ui"); state.paused = false; state.pauseGesture = null; state.screen = "menu"; } },
    ];
  }

  function pauseMusicButtonRect() {
    return {
      x: W - safeArea.right - 39,
      y: safeArea.top + 38,
      r: 24,
    };
  }

  function pauseMusicButtonHit(p) {
    const button = pauseMusicButtonRect();
    return Math.hypot(p.x - button.x, p.y - button.y) <= button.r * 1.35;
  }

  function drawPauseMusicButton(time) {
    const button = pauseMusicButtonRect();
    const pulse = 1 + Math.sin(time * 2.1 + 0.4) * 0.025;
    drawRoundSelectorButtonBase(button, pulse);
    drawMusicStateIcon(button.x, button.y, button.r * 1.12);
  }

  function drawMergeStressSpawnButton(time) {
    if (!isIpaMergeStressTest() || state.gameOver || state.paused) return;
    const rect = mergeStressSpawnButtonRect();
    const pulse = 1 + Math.sin(time * 2.4) * 0.025;
    drawLiquidButton("SPAWN", rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w * pulse, rect.h, time, true);
    const colorLimit = Math.min(levelConfig[state.level]?.colorCount || ipaMergeColors.length, ipaMergeColors.length);
    const nextColor = ipaMergeColors[state.mergeStressColorIndex % colorLimit];
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = nextColor.fill;
    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rect.x + rect.w - 23, rect.y + rect.h / 2, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function pauseMenuLayout() {
    const usableTop = safeArea.top + minimumTouchTarget() + 30;
    const usableBottom = H - safeArea.bottom - 28;
    const centerY = (usableTop + usableBottom) * 0.5;
    const buttonW = Math.min(W - safeArea.left - safeArea.right - 16, app.w - 20, 390);
    const spacing = clampLayout((usableBottom - usableTop) * 0.16, 58, 72);
    const startY = centerY - spacing * 0.72;
    const items = pauseMenuItems().map((item, index) => ({ ...item, y: startY + index * spacing }));
    return { centerY, buttonW, spacing, items };
  }

  function resetPauseSelector() {
    const layout = pauseMenuLayout();
    state.pauseActiveIndex = 0;
    state.pauseSelectorY = layout.items[0]?.y || H / 2;
    state.pauseSelectorVy = 0;
    state.pauseGesture = null;
  }

  function pauseIndexAtPoint(p) {
    const layout = pauseMenuLayout();
    const left = W / 2 - layout.buttonW / 2;
    const right = W / 2 + layout.buttonW / 2;
    if (p.x < left || p.x > right) return -1;
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < layout.items.length; i++) {
      const distance = Math.abs(p.y - layout.items[i].y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    }
    return bestDistance <= glassSelectorHeight(58) / 2 + 2 ? best : -1;
  }

  function selectPauseItem(index) {
    state.pauseActiveIndex = Math.max(0, Math.min(pauseMenuItems().length - 1, index));
  }

  function activatePauseItem(index) {
    const item = pauseMenuItems()[Math.max(0, Math.min(pauseMenuItems().length - 1, index))];
    if (item) item.action();
  }

  function drawPauseOverlay() {
    const time = performance.now() / 1000;
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.fillRect(0, 0, W, H);
    const layout = pauseMenuLayout();
    const active = layout.items[state.pauseActiveIndex] || layout.items[0];
    const targetY = active?.y || layout.centerY;
    if (!state.pauseSelectorY) state.pauseSelectorY = targetY;
    state.pauseSelectorVy = (state.pauseSelectorVy + (targetY - state.pauseSelectorY) * 0.16) * 0.74;
    state.pauseSelectorY += state.pauseSelectorVy;
    const stretch = Math.min(1, Math.abs(state.pauseSelectorVy) / 8);
    const pulse = 1 + Math.sin(time * 2.6) * 0.035;
    drawPauseMusicButton(time);
    drawText(t("PAUSED"), W / 2, Math.max(safeArea.top + 58, layout.items[0].y - layout.spacing * 1.32), isChineseUi ? 32 : 34, 0.96);
    for (let i = 0; i < layout.items.length; i++) {
      const item = layout.items[i];
      if (i !== state.pauseActiveIndex) {
        drawSoftInactiveText(t(item.label), W / 2, item.y, isChineseUi ? 22 : 23, 0.42);
      }
    }
    drawLiquidButton(
      t(active.label),
      W / 2,
      state.pauseSelectorY,
      layout.buttonW * (1 - stretch * 0.05) * pulse,
      58 * (1 + stretch * 0.22) * pulse,
      time,
      true
    );
  }

  // ---- Level 1 swipe hint: a finger drags a drop onto a same-colour drop -----------
  const swipeHint = { serial: -1, startedAt: 0, done: false, from: null, to: null, pickedAt: 0 };
  function swipeHintActive() {
    const config = levelConfig[state.level];
    if (config?.ipaMode !== "campaign") return false;
    if (state.screen !== "game" || state.paused || state.gameOver || isLevelComplete()) return false;
    if (swipeHint.serial !== state.resetSerial) {
      swipeHint.serial = state.resetSerial;
      swipeHint.startedAt = performance.now();
      swipeHint.done = false;
      swipeHint.from = swipeHint.to = null;
    }
    const now = performance.now();
    if (config.level === 1 && !swipeHint.done) {
      if (state.blobs.some((b) => (b.mergeCount || 1) >= 2) || state.score > 0) swipeHint.done = true;
      else return now - swipeHint.startedAt > 1600;
    }
    // On every campaign level: show the hint again after 8 s without a touch.
    const lastInput = Math.max(swipeHint.startedAt, lastTapPoint?.at || 0);
    const idle = now - lastInput > 8000;
    if (!idle) swipeHint.from = swipeHint.to = null;
    return idle;
  }
  function pickSwipeHintPair() {
    let best = null;
    let bestD = Infinity;
    const list = state.blobs.filter((b) => b.type === "normal" && !b.isSecret && !b.enteringFromTop && !b.pendingExplosion);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (!sameBlobColor(list[i], list[j])) continue;
        const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
        if (d > list[i].r + list[j].r + 8 && d < bestD) { best = [list[i], list[j]]; bestD = d; }
      }
    }
    return best;
  }
  function drawSwipeHint() {
    if (!swipeHintActive()) return;
    const now = performance.now();
    const alive = (b) => b && state.blobs.includes(b);
    if (!alive(swipeHint.from) || !alive(swipeHint.to) || now - swipeHint.pickedAt > 4800) {
      const pair = pickSwipeHintPair();
      if (!pair) return;
      [swipeHint.from, swipeHint.to] = pair;
      swipeHint.pickedAt = now;
    }
    const a = swipeHint.from;
    const b = swipeHint.to;
    const cycle = 2.2;
    const t = ((now - swipeHint.pickedAt) / 1000) % cycle;
    // 0-0.35 press, 0.35-1.35 drag, 1.35-1.7 hold, then fade.
    const move = easeInOutCubic(clamp01((t - 0.35) / 1.0));
    const fade = t < 0.2 ? t / 0.2 : (t > 1.75 ? Math.max(0, 1 - (t - 1.75) / 0.35) : 1);
    const press = t < 0.35 ? t / 0.35 : (t > 1.35 ? Math.max(0, 1 - (t - 1.35) / 0.3) : 1);
    const x = a.x + (b.x - a.x) * move;
    const y = a.y + (b.y - a.y) * move;
    ctx.save();
    ctx.globalAlpha = fade;
    // Dotted trail from the start drop.
    if (move > 0.02) {
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 3;
      ctx.setLineDash([2, 9]);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Touch ring.
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + press * 0.5})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 14 + (1 - press) * 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${0.25 * press})`;
    ctx.fill();
    // Fingertip: a rounded white finger coming in from the lower right.
    ctx.translate(x + 8, y + 10 - press * 4);
    ctx.rotate(-0.55);
    if (!isIOSDevice) {
      ctx.shadowColor = "rgba(0,30,10,0.35)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
    }
    const fw = 22;
    const fl = 58;
    roundedRectPath(-fw / 2, 0, fw, fl, fw / 2);
    const skin = ctx.createLinearGradient(-fw / 2, 0, fw / 2, 0);
    skin.addColorStop(0, "#ffffff");
    skin.addColorStop(1, "#dfe9e2");
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(20,70,35,0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Nail.
    roundedRectPath(-fw * 0.28, 4, fw * 0.56, fw * 0.62, fw * 0.24);
    ctx.fillStyle = "rgba(255,214,222,0.9)";
    ctx.fill();
    ctx.restore();
  }

  function updateTutorial(dt) {
    if (!isTutorialLevel()) return;
    if (state.tutorialTimer !== Infinity && state.tutorialTimer > 0) {
      state.tutorialTimer = Math.max(0, state.tutorialTimer - dt);
    }
    if (!state.tutorialScriptStarted) {
      state.tutorialScriptTimer = Math.max(0, state.tutorialScriptTimer - dt);
      if (state.tutorialScriptTimer <= 0) {
        state.tutorialScriptStarted = true;
        setTutorialStep("basics", 3);
        spawnIpaTutorialBasics();
      }
      return;
    }
    if (state.tutorialStep === "basics" && state.tutorialTimer <= 0) {
      setTutorialStep("drag");
    }
    const readyDrop = state.blobs.find((blob) => blob.type === "normal" && blob.mergeCount >= 4 && blob.popTimer !== null);
    if (readyDrop && readyDrop.id !== state.tutorialLastReadyBlobId) {
      state.tutorialLastReadyBlobId = readyDrop.id;
      state.tutorialReadyCount++;
    }
    if (readyDrop && !state.tutorialHasMerged) {
      state.tutorialHasMerged = true;
      setTutorialStep("ring", 2.8);
    }
    if (state.tutorialStep === "ring" && state.tutorialTimer <= 0 && readyDrop) {
      setTutorialStep("wait");
    }
    if (readyDrop && state.tutorialPopCount === 1 && state.tutorialStep !== "tap") {
      setTutorialStep("tap");
    }
    if (readyDrop && state.tutorialPopCount === 1 && state.tutorialStep === "tap") {
      readyDrop.popTimer = Math.max(readyDrop.popTimer, getPopTimerDuration() * 0.38);
    }
    if (readyDrop && state.tutorialPopCount >= 2 && !state.tutorialTimerResetDone && state.tutorialStep !== "reset" && state.tutorialStep !== "popAfterReset") {
      setTutorialStep("reset");
    }
    if (readyDrop && state.tutorialPopCount >= 2 && !state.tutorialTimerResetDone && state.tutorialStep === "reset") {
      readyDrop.popTimer = Math.max(readyDrop.popTimer, getPopTimerDuration() * 0.46);
    }
    if (state.tutorialGoalActive && tutorialGoalProgress() >= state.tutorialGoalScore) {
      state.ipaProgress = 1;
      state.tutorialComplete = true;
      state.tutorialCanSpawn = false;
      state.tutorialCoachBugVisible = false;
      setTutorialStep("complete", 2.8);
    }
  }

  function updateLevel2Helper(dt) {
    if (!isLevel2Challenge()) return;
    if (state.level2HelperTimer > 0) {
      state.level2HelperTimer = Math.max(0, state.level2HelperTimer - dt);
    }
    const targetScore = getTargetScore();
    if (!state.level2HalfwayShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level2HalfwayShown = true;
      showLevel2Helper("HALFWAY THERE");
    }
  }

  function updateLevel3Helper(dt) {
    if (!isLevel3Special()) return;
    if (state.level3HelperTimer > 0) {
      state.level3HelperTimer = Math.max(0, state.level3HelperTimer - dt);
    }
    const targetScore = getTargetScore();
    if (!state.level3HalfwayHintShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level3HalfwayHintShown = true;
      showLevel3Helper("KEEP MERGING");
    }
  }

  function updateLevel4Helper(dt) {
    if (!isLevel4Advanced()) return;
    if (state.level4HelperTimer > 0) {
      state.level4HelperTimer = Math.max(0, state.level4HelperTimer - dt);
    }
    if (state.level4IntroTimer > 0) {
      state.level4IntroTimer -= dt;
      if (state.level4IntroTimer <= 0) showLevel4Helper("TAP WAVE TO CLEAR SPACE", 2.6);
    }
    const targetScore = getTargetScore();
    if (!state.level4HalfwayHintShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level4HalfwayHintShown = true;
      const config = levelConfig[state.level];
      state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      showLevel4Helper("HALFWAY THERE");
    }
  }

  function updateSpiralWave(dt) {
    if (!isWaveLevel() || !state.spiralWaveActive) return;
    state.spiralWaveTimer -= dt;
    if (state.spiralWaveTimer <= 0) {
      state.spiralWaveActive = false;
      state.spiralWaveTimer = 0;
    }
  }

  function updateLevel5Helper(dt) {
    if (!isLevel5Final()) return;
    if (state.level5HelperTimer > 0) {
      state.level5HelperTimer = Math.max(0, state.level5HelperTimer - dt);
    }
    if (state.level5IntroTimer > 0) {
      state.level5IntroTimer -= dt;
      if (state.level5IntroTimer <= 0) showLevel5Helper("USE EVERYTHING YOU LEARNED", 2.8);
    }
    const targetScore = getTargetScore();
    const config = levelConfig[state.level];
    if (!state.level5HalfwayHintShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level5HalfwayHintShown = true;
      state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      showLevel5Helper("HALFWAY - WAVE CHARGE +1", 2.7);
    }
    if (!state.level5FinalPushHintShown && state.score >= targetScore * 0.8 && state.score < targetScore) {
      state.level5FinalPushHintShown = true;
      state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      showLevel5Helper("FINAL PUSH - WAVE CHARGE +1", 2.7);
    }
  }

  function updateFreeze(dt) {
    if (!state.freezeActive) return;
    state.freezeTimer -= dt;
    if (state.freezeTimer <= 0) {
      state.freezeActive = false;
      state.freezeTimer = 0;
      if (isLevel6Freeze()) showLevel6Helper("FREEZE ENDED", 1.5);
    }
  }

  function updateLevel6Helper(dt) {
    if (!isLevel6Freeze()) return;
    if (state.level6HelperTimer > 0) {
      state.level6HelperTimer = Math.max(0, state.level6HelperTimer - dt);
    }
    const targetScore = getTargetScore();
    if (!state.level6HalfwayHintShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level6HalfwayHintShown = true;
      const config = levelConfig[state.level];
      state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      showLevel6Helper("HALFWAY THERE");
    }
  }

  function updateLevel7Helper(dt) {
    if (!isLevel7Clean()) return;
    if (state.level7HelperTimer > 0) {
      state.level7HelperTimer = Math.max(0, state.level7HelperTimer - dt);
    }
    const targetScore = getTargetScore();
    if (!state.level7HalfwayHintShown && state.score >= targetScore * 0.5 && state.score < targetScore) {
      state.level7HalfwayHintShown = true;
      const config = levelConfig[state.level];
      state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      showLevel7Helper("HALFWAY THERE");
    }
  }

  function drawTutorialOverlay() {
    const text = tutorialText();
    if (!text || state.gameOver || state.paused) return;
    const label = t(text);
    const title = tutorialTitle();
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 100, H * 0.2);
    const alpha = 0.78 + Math.sin(time * 3.6) * 0.1;

    drawText(t(title), W / 2, y - 16, isChineseUi ? 20 : 21, alpha);
    const lines = (() => {
      if (isChineseUi) return state.tutorialStep === "goal" ? [label, `${tutorialGoalProgress()} / ${state.tutorialGoalScore}`] : [label];
      if (isRussianUi) {
        if (state.tutorialStep === "basics") return ["Соедини 4 или больше капель", "одного цвета"];
        if (state.tutorialStep === "drag") return ["Тащи каплю к таким же"];
        if (state.tutorialStep === "make4") return ["Собери 4 одинаковые капли"];
        if (state.tutorialStep === "ring") return ["Кольцо значит капля готова"];
        if (state.tutorialStep === "wait") return ["Дождись конца кольца"];
        if (state.tutorialStep === "tap") return ["Дважды тапни,", "чтобы взорвать каплю"];
        if (state.tutorialStep === "reset") return ["Трижды тапни,", "чтобы сбросить таймер"];
        if (state.tutorialStep === "popAfterReset") return ["Отлично.", "Теперь лопни каплю"];
        if (state.tutorialStep === "goal") return [`Собери ${state.tutorialGoalScore} очков`, `Сейчас: ${tutorialGoalProgress()}`];
        return ["Ты освоил основу"];
      }
      if (isKazakhUi) {
        if (state.tutorialStep === "basics") return ["Бір түсті 4 немесе одан көп", "тамшыны біріктір"];
        if (state.tutorialStep === "drag") return ["Тамшыны сол түстілерге сүйре"];
        if (state.tutorialStep === "make4") return ["Бір түсті 4 тамшыны жина"];
        if (state.tutorialStep === "ring") return ["Шеңбер тамшының дайын", "екенін білдіреді"];
        if (state.tutorialStep === "wait") return ["Шеңбердің аяқталуын күт"];
        if (state.tutorialStep === "tap") return ["Дайын тамшыны жару үшін", "екі рет бас"];
        if (state.tutorialStep === "reset") return ["Таймерді қайтару үшін", "үш рет бас"];
        if (state.tutorialStep === "popAfterReset") return ["Жақсы. Енді тамшыны жар"];
        if (state.tutorialStep === "goal") return [`${state.tutorialGoalScore} ұпай жина`, `Қазір: ${tutorialGoalProgress()}`];
        return ["Негіздерді үйрендің"];
      }
      if (isBelarusianUi) {
        if (state.tutorialStep === "basics") return ["Злучы 4 або больш кропель", "аднаго колеру"];
        if (state.tutorialStep === "drag") return ["Цягні кроплю да такіх жа"];
        if (state.tutorialStep === "make4") return ["Збяры 4 аднолькавыя кроплі"];
        if (state.tutorialStep === "ring") return ["Кольца азначае, што", "кропля гатовая"];
        if (state.tutorialStep === "wait") return ["Дачакайся канца кольца"];
        if (state.tutorialStep === "tap") return ["Двойчы націсні,", "каб лопнуць кроплю"];
        if (state.tutorialStep === "reset") return ["Тройчы націсні,", "каб скінуць таймер"];
        if (state.tutorialStep === "popAfterReset") return ["Выдатна.", "Цяпер лопні кроплю"];
        if (state.tutorialStep === "goal") return [`Збяры ${state.tutorialGoalScore} ачкоў`, `Цяпер: ${tutorialGoalProgress()}`];
        return ["Ты вывучыў асновы"];
      }
      if (isTatarUi) {
        if (state.tutorialStep === "basics") return ["Бер төстәге 4 яки күбрәк", "тамчыны куш"];
        if (state.tutorialStep === "drag") return ["Тамчыны шул төстәгеләргә күчер"];
        if (state.tutorialStep === "make4") return ["Бер төстәге 4 тамчыны җый"];
        if (state.tutorialStep === "ring") return ["Боҗра тамчының", "әзер булуын күрсәтә"];
        if (state.tutorialStep === "wait") return ["Боҗра беткәнче көт"];
        if (state.tutorialStep === "tap") return ["Тамчыны шартлату өчен", "ике тапкыр бас"];
        if (state.tutorialStep === "reset") return ["Таймерны яңарту өчен", "өч тапкыр бас"];
        if (state.tutorialStep === "popAfterReset") return ["Яхшы.", "Хәзер тамчыны шартлат"];
        if (state.tutorialStep === "goal") return [`${state.tutorialGoalScore} очко җый`, `Хәзер: ${tutorialGoalProgress()}`];
        return ["Син нигезләрне өйрәндең"];
      }
      if (state.tutorialStep === "basics") return ["Drag 4 or more drops of", "the same color together"];
      if (state.tutorialStep === "drag") return ["Drag one drop into", "matching drops"];
      if (state.tutorialStep === "make4") return ["Make a group of", "4 same drops"];
      if (state.tutorialStep === "ring") return ["The ring means", "the drop is ready"];
      if (state.tutorialStep === "wait") return ["Let the ring", "finish"];
      if (state.tutorialStep === "tap") return ["Double tap to", "pop the ready drop"];
      if (state.tutorialStep === "reset") return ["Triple tap to", "reset the timer"];
      if (state.tutorialStep === "popAfterReset") return ["Good. Now", "pop the drop"];
      if (state.tutorialStep === "goal") return [`Collect ${state.tutorialGoalScore} points`, `${tutorialGoalProgress()} / ${state.tutorialGoalScore}`];
      return ["You learned", "the basics"];
    })();
    lines.forEach((line, index) => drawText(line, W / 2, y + 10 + index * 17, isChineseUi ? 13 : 12, alpha));
    if (state.tutorialCoachBugVisible) {
      const bugX = safeArea.left + 34;
      const bugY = Math.min(H - safeArea.bottom - 86, y + 96);
      drawBug({ x: bugX, y: bugY, a: -0.28, blink: 0, type: PowerUpType.BonusScore, flying: false, scale: 0.92 });
    }
  }

  function drawDemoDrop(x, y, r, color, alpha = 1, type = null, phase = 0) {
    const sample = new Blob(x, y, r, color, -900 - Math.round(x + y + phase * 10));
    sample.spawnAge = 1;
    sample.phase = phase;
    sample.vx = 0;
    sample.vy = 0;
    for (const node of sample.softNodes) {
      node.offset = 0;
      node.velocity = 0;
    }
    drawBlob(sample, { alpha, staticPreview: true });
    if (type !== null) {
      ctx.save();
      ctx.globalAlpha = alpha;
      drawBug({ x, y: y - r * 0.04, a: -0.08, blink: 0, type, flying: false, scale: Math.max(0.48, r / 48), staticPreview: true });
      ctx.restore();
    }
  }

  function drawPowerUpUnlockDemo(type, x, y, alpha, time) {
    const bob = Math.sin(time * 4.2) * 2;
    const ownerColor = type === PowerUpType.Painter ? colors[3]
      : (type === PowerUpType.Bomb ? colors[5]
      : (type === PowerUpType.VoidFreezer ? colors[2]
      : (type === PowerUpType.MonoDeColor ? colors[7]
      : (type === PowerUpType.Tornado ? colors[1]
      : (type === PowerUpType.PearlWhite ? colors[8] : colors[0])))));
    const sideColor = type === PowerUpType.Painter || type === PowerUpType.PearlWhite ? ownerColor : colors[4];
    ctx.save();
    ctx.globalAlpha = alpha;
    drawDemoDrop(x - 74, y + bob, 21, sideColor, 0.95, null, 0.1);
    drawDemoDrop(x - 35, y - 4 - bob, 18, type === PowerUpType.VoidFreezer ? monoColor : colors[6], 0.95, null, 0.7);
    drawDemoDrop(x + 4, y + bob * 0.5, 25, ownerColor, 1, type, 1.3);
    drawDemoDrop(x + 53, y - 2 + bob, 20, sideColor, 0.95, null, 2.1);
    if (type === PowerUpType.Bomb) {
      ctx.strokeStyle = "rgba(255,255,255,0.64)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + 4, y, 42 + Math.sin(time * 5) * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (type === PowerUpType.Tornado) {
      ctx.strokeStyle = "rgba(210,250,255,0.72)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(x + 7, y + 2, 31 - i * 7, 10 + i * 4, time * 1.8 + i * 0.6, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (type === PowerUpType.VoidFreezer) {
      ctx.strokeStyle = "rgba(210,250,255,0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 44, y - 16);
      ctx.lineTo(x - 27, y + 3);
      ctx.moveTo(x - 28, y - 16);
      ctx.lineTo(x - 43, y + 3);
      ctx.stroke();
    } else if (type === PowerUpType.MonoDeColor) {
      ctx.fillStyle = "rgba(230,235,230,0.28)";
      ctx.beginPath();
      ctx.ellipse(x - 45, y - 4, 24, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x + 54, y - 2, 23, 21, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === PowerUpType.PearlWhite) {
      ctx.strokeStyle = "rgba(255,255,255,0.68)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 58, y);
      ctx.quadraticCurveTo(x - 24, y - 20, x + 2, y - 2);
      ctx.moveTo(x + 52, y - 2);
      ctx.quadraticCurveTo(x + 26, y - 19, x + 4, y - 2);
      ctx.stroke();
    } else if (type === PowerUpType.BonusScore) {
      drawText("+12", x + 56, y - 28, 15, 0.92);
    }
    ctx.restore();
  }

  function powerUpUnlockOverlayVisible() {
    return isIpaCampaign() && state.powerUpUnlockTimer > 0 && !state.gameOver && !state.paused;
  }

  function powerUpUnlockNextRect() {
    const w = Math.min(W - 72, 240);
    const h = 58;
    const y = Math.min(H - safeArea.bottom - 82, H * 0.75);
    return { x: W / 2 - w / 2, y, w, h };
  }

  function confirmPowerUpUnlockOverlay() {
    if (!powerUpUnlockOverlayVisible()) return false;
    const shouldStartIntro = state.powerUpIntroPending && state.powerUpUnlockType !== null;
    const introLevel = state.level;
    state.powerUpUnlockTimer = 0;
    state.powerUpIntroPending = false;
    state.powerUpIntroAutoTimer = 0;
    if (shouldStartIntro) resetGame(introLevel, { skipPowerUpIntro: true, skipUnlockHelp: true });
    return true;
  }

  function handlePowerUpUnlockOverlayTap(p) {
    if (!powerUpUnlockOverlayVisible()) return false;
    const button = powerUpUnlockNextRect();
    const insideButton = p.x > button.x && p.x < button.x + button.w && p.y > button.y && p.y < button.y + button.h;
    if (insideButton) {
      playSfx("ui");
      confirmPowerUpUnlockOverlay();
    }
    return true;
  }

  function wrapPowerUpUnlockText(text, maxWidth, size) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      const measured = Math.max(ctx.measureText(next).width, Array.from(next).length * size * 0.78);
      if (line && measured > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    ctx.restore();
    return lines.slice(0, 4);
  }

  function drawPowerUpUnlockOverlay() {
    if (!powerUpUnlockOverlayVisible()) return;
    try {
      const time = performance.now() / 1000;
      const alpha = (Number.isFinite(state.powerUpUnlockTimer) ? Math.min(1, state.powerUpUnlockTimer / 0.55) : 1);
      const dropY = Math.max(safeArea.top + 172, H * 0.31);
      const dropR = Math.min(82, Math.max(60, W * 0.19));
      const title = t(state.powerUpUnlockTitle);
      const body = t(state.powerUpUnlockText);
      const textWidth = Math.min(W - 54, 300);
      const textSize = isChineseUi ? 15 : (isRussianUi ? 13.5 : 14.5);
      const lines = wrapPowerUpUnlockText(body, textWidth, textSize);
      const button = powerUpUnlockNextRect();
      const titleSize = fitTextSize(title, isChineseUi ? 25 : 28, 15, W - 40);

      ctx.save();
      ctx.globalAlpha = 0.34 * alpha;
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "rgba(18,58,10,0.18)");
      bg.addColorStop(1, "rgba(4,18,4,0.52)");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();

      drawText(title, W / 2, Math.max(safeArea.top + 78, dropY - dropR - 54), titleSize, alpha);
      drawDemoDrop(W / 2, dropY, dropR, colors[(state.powerUpUnlockType ?? 0) % colors.length], alpha, state.powerUpUnlockType, 0.35);
      lines.forEach((line, index) => {
        const size = fitTextSize(line, textSize, 9.5, textWidth);
        drawText(line, W / 2, dropY + dropR + 38 + index * (size + 8), size, alpha);
      });
      drawLiquidButton("CONTINUE", W / 2, button.y + button.h / 2, button.w, button.h, time, true);
    } catch (error) {
      ctx.fillStyle = "rgba(0,40,12,0.58)";
      ctx.fillRect(0, 0, W, H);
      drawText(t(state.powerUpUnlockTitle || "BONUS BUG"), W / 2, H * 0.36, 26, 1);
      drawText(t(state.powerUpUnlockText || ""), W / 2, H * 0.46, 12, 0.9);
      drawLiquidButton("CONTINUE", W / 2, H * 0.68, Math.min(W - 72, 240), 58, performance.now() / 1000, true);
    }
  }

  function drawSecretDropIntroOverlay() {
    if (!state.secretIntroActive || state.gameOver || state.paused) return;
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 100, H * 0.14);
    const width = Math.min(W - 34, 292);
    const title = t(state.secretIntroSolved ? "RIGHT COLOR!" : "BLACK DROP");
    const body = t(state.secretIntroSolved ? "LEVEL STARTS NOW" : "DRAG IT INTO THE MATCHING COLOR");
    const titleSize = fitTextSize(title, isChineseUi ? 23 : 25, 15, width - 22);
    const bodySize = fitTextSize(body, isChineseUi ? 15 : 14, 9.5, width - 24);

    ctx.save();
    ctx.globalAlpha = 0.9;
    drawLiquidLens(W / 2, y, width, 86, time, state.secretIntroSolved ? 0.18 : 0.68);
    ctx.restore();
    drawText(title, W / 2, y - 14, titleSize, 0.98);
    drawText(body, W / 2, y + 19, bodySize, 0.88);
  }

  function drawLevel2HelperOverlay() {
    if (!isLevel2Challenge() || !state.level2HelperText || state.level2HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level2HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level2HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 268), 52, time, 0.5);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 20 : (state.level2HelperText.length > 16 ? 18 : 21), alpha);
  }

  function drawLevel3HelperOverlay() {
    if (!isLevel3Special() || !state.level3HelperText || state.level3HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level3HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level3HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 284), 52, time, 0.7);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 19 : (state.level3HelperText.length > 19 ? 16 : 21), alpha);
  }

  function drawLevel4HelperOverlay() {
    if (!isLevel4Advanced() || !state.level4HelperText || state.level4HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level4HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level4HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 292), 52, time, 0.9);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 18 : (state.level4HelperText.length > 21 ? 15 : 20), alpha);
  }

  function drawLevel5HelperOverlay() {
    if (!isLevel5Final() || !state.level5HelperText || state.level5HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level5HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level5HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 300), 52, time, 1.1);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 17 : (state.level5HelperText.length > 24 ? 14 : 18), alpha);
  }

  function drawLevel6HelperOverlay() {
    if (!isLevel6Freeze() || !state.level6HelperText || state.level6HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level6HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level6HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 292), 52, time, 1.3);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 18 : (state.level6HelperText.length > 22 ? 15 : 19), alpha);
  }

  function drawLevel7HelperOverlay() {
    if (!isLevel7Clean() || !state.level7HelperText || state.level7HelperTimer <= 0 || state.gameOver || state.paused) return;
    const label = t(state.level7HelperText);
    const time = performance.now() / 1000;
    const y = Math.max(safeArea.top + 92, H * 0.18);
    const alpha = Math.min(1, state.level7HelperTimer / 0.45) * (0.74 + Math.sin(time * 3.2) * 0.08);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidLens(W / 2, y, Math.min(W - 48, 292), 52, time, 1.5);
    ctx.restore();
    drawText(label, W / 2, y, isChineseUi ? 18 : (state.level7HelperText.length > 22 ? 15 : 19), alpha);
  }

  function drawFreezeOverlay() {
    if (!state.freezeActive) return;
    const alpha = 0.14 + Math.sin(performance.now() / 160) * 0.035;
    ctx.save();
    ctx.fillStyle = `rgba(120,235,255,${alpha})`;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(210,250,255,0.38)";
    ctx.lineWidth = 2;
    for (let y = safeArea.top + 80; y < H - safeArea.bottom; y += 54) {
      ctx.beginPath();
      ctx.moveTo(safeArea.left, y);
      ctx.lineTo(W - safeArea.right, y + Math.sin(y) * 8);
      ctx.stroke();
    }
    drawText(t("BOARD SLOWED"), W / 2, H - safeArea.bottom - 126, isChineseUi ? 17 : 18, 0.75);
    drawText(String(Math.ceil(state.freezeTimer)), W / 2, H - safeArea.bottom - 100, 24, 0.85);
    ctx.restore();
  }

  function roundedRectPath(x, y, w, h, r) {
    const radius = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function gameOverLayout() {
    const scoreMode = isInfinityMode() || isScoreAttackMode() || isIpaMode();
    const availableHeight = H - safeArea.top - safeArea.bottom - 20;
    const requestedHeight = isInfinityMode() ? 430 : (scoreMode ? 300 : 252);
    const modalH = Math.min(requestedHeight, availableHeight);
    const modalW = Math.min(W - safeArea.left - safeArea.right - 18, 286);
    const x = (W - modalW) / 2;
    const y = safeArea.top + (H - safeArea.top - safeArea.bottom - modalH) / 2;
    const restartW = Math.max(150, modalW - 50);
    return {
      x,
      y,
      modalW,
      modalH,
      restart: { x: W / 2 - restartW / 2, y: y + modalH - 108, w: restartW, h: 54 },
      menu: { x: W / 2 - 62, y: y + modalH - 49, w: 124, h: 42 },
    };
  }

  function gameOverRestartRect() {
    return gameOverLayout().restart;
  }

  function gameOverMenuRect() {
    return gameOverLayout().menu;
  }

  function drawGameOverModal() {
    const time = performance.now() / 1000;
    if (!state.resultShownAt) {
      state.resultShownAt = time;
      startResultEffects(false);
    }
    const age = time - state.resultShownAt;
    const infinityScores = isInfinityMode() ? saveInfinityScore() : [];
    const scoreMode = isInfinityMode() || isScoreAttackMode() || isIpaMode();
    const visibleFinalScore = Math.round(hudScoreValue());
    const layout = gameOverLayout();
    const { modalW, modalH, x, y, restart, menu } = layout;

    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.42 * clamp01(age / 0.25)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    withCardAppear({ x, y, w: modalW, h: modalH }, age, () => {
      drawGlassCard(x, y, modalW, modalH);
      drawGameOverBadge(W / 2, y + 2, 28, state.gameOverReason, time);
      const title = state.gameOverReason === "TIME" ? "TIME" : "LOSE";
      drawOutlinedText(t(title), W / 2, y + 54, isChineseUi ? 32 : 34);
      drawOutlinedText(t(state.gameOverReason), W / 2, y + 86, isChineseUi ? 16 : 17, "rgba(255,255,255,0.88)");

      if (scoreMode) {
        drawOutlinedText(t("YOUR SCORE:"), W / 2, y + 116, isChineseUi ? 16 : 17, "rgba(255,255,255,0.88)");
        drawOutlinedText(String(countUp(visibleFinalScore, age, 0.2, 0.8)), W / 2, y + 146, 31, "#fff6c4");
      }
      if (isIpaKeepUp()) {
        drawOutlinedText(`${t("BEST")} ${state.keepUpBestScore}`, W / 2, y + 174, isChineseUi ? 14 : 15, "rgba(255,255,255,0.86)");
      }
      if (isDailyChallenge()) {
        drawOutlinedText(`${t("TODAY BEST")} ${Math.max(loadDailyBest(), state.score)}`, W / 2, y + 174, isChineseUi ? 14 : 15, "rgba(255,255,255,0.86)");
      }
      if (isInfinityMode()) {
        drawOutlinedText(t("RECORDS"), W / 2, y + 180, isChineseUi ? 15 : 16, "rgba(255,255,255,0.86)");
        for (let i = 0; i < Math.min(5, infinityScores.length); i++) {
          drawOutlinedText(`${i + 1}. ${infinityScores[i]}`, W / 2, y + 206 + i * 18, 15, i === 0 ? "#fff6c4" : "rgba(255,255,255,0.8)");
        }
      }

      drawLiquidButton("RESTART", restart.x + restart.w / 2, restart.y + restart.h / 2, restart.w, restart.h, time);
      drawOutlinedText(t("MENU"), menu.x + menu.w / 2, menu.y + menu.h / 2, isChineseUi ? 15 : 16, "rgba(255,255,255,0.86)");
    });
  }

  function drawLevel4WaveField() {
    if (!isWaveLevel() || !state.spiralWaveActive) return;
    const t = performance.now() / 1000;
    const progress = 1 - state.spiralWaveTimer / (levelConfig[state.level].waveDuration || 3);
    ctx.save();
    ctx.globalAlpha = 0.22 + Math.sin(t * 8) * 0.06;
    ctx.strokeStyle = "rgba(95,230,255,0.9)";
    ctx.lineWidth = 4;
    for (let ring = 0; ring < 3; ring++) {
      ctx.beginPath();
      const radius = 42 + ring * 72 + progress * 240;
      ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const p = i / 90;
      const a = p * Math.PI * 8 + t * 5;
      const r = p * Math.max(W, H) * 0.55;
      const x = W / 2 + Math.cos(a) * r;
      const y = H / 2 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawWaveButton(time) {
    if (!isWaveLevel() || state.gameOver) return;
    const x = W - safeArea.right - 58;
    const y = H - safeArea.bottom - 74;
    const alpha = state.waveCharges > 0 && !state.spiralWaveActive ? 1 : 0.45;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawLiquidButton("WAVE", x, y, 94, 42, time);
    ctx.restore();
    drawText(String(state.waveCharges), x + 38, y - 18, 16, 0.86);
  }

  function waveButtonHit(p) {
    if (!isWaveLevel()) return false;
    const x = W - safeArea.right - 58;
    const y = H - safeArea.bottom - 74;
    return p.x > x - 50 && p.x < x + 50 && p.y > y - 28 && p.y < y + 28;
  }

  function activateSpiralWave() {
    if (!isWaveLevel() || state.waveCharges <= 0 || state.spiralWaveActive) return false;
    const config = levelConfig[state.level];
    state.waveCharges--;
    playSfx("tornado");
    state.spiralWaveActive = true;
    state.spiralWaveTimer = config.waveDuration || 3;
    createExplosionWave(W / 2, H / 2, 7, Math.max(W, H) * 0.7, "spiral");
    if (!state.level4FirstWaveUsed) {
      state.level4FirstWaveUsed = true;
      showLevel4Helper("WAVE MERGES MATCHES", 2.5);
    }
    return true;
  }

  function activateFreeze() {
    const config = levelConfig[state.level] || {};
    state.freezeActive = true;
    state.freezeTimer = config.freezeDuration || 4;
    for (const blob of state.blobs) {
      blob.vx *= 0.25;
      blob.vy *= 0.25;
    }
    showLevel6Helper(state.level6FreezeActivatedHintShown ? "FREEZE!" : "FREEZE SLOWS THE BOARD", 2.4);
    state.level6FreezeActivatedHintShown = true;
  }

  function activateFreezeDrop(freezeBlob, otherBlob) {
    playSfx("white");
    awardPoints(15, { goalPoints: 15, x: freezeBlob.x, y: freezeBlob.y, color: 'rgba(166,244,255,0.98)' });
    addFloatingScore("+15", freezeBlob.x, freezeBlob.y - freezeBlob.r * 0.45, 19);
    activateFreeze();
    state.shake = Math.max(state.shake, 5);
    for (let p = 0; p < 14; p++) {
      const angle = (p / 14) * Math.PI * 2;
      state.particles.push({
        x: freezeBlob.x,
        y: freezeBlob.y,
        vx: Math.cos(angle) * (2 + Math.random() * 2),
        vy: Math.sin(angle) * (2 + Math.random() * 2),
        r: 3 + Math.random() * 4,
        color: freezeColor.glow,
        life: 0.65 + Math.random() * 0.25,
      });
    }
    if (state.controlledId === freezeBlob.id && otherBlob) {
      state.controlledId = otherBlob.id;
      state.selected = new Set([otherBlob.id]);
    }
    state.blobs = state.blobs.filter((blob) => blob.id !== freezeBlob.id);
  }

  function activateCleanDrop(cleanBlob, otherBlob) {
    playSfx("painter");
    const config = levelConfig[state.level] || {};
    const removeCount = config.cleanRemoveCount || 4;
    const activationScore = config.cleanActivationScore || 10;
    const removedScore = config.cleanRemovedBlobScore || 5;
    const controlledId = otherBlob?.id ?? state.controlledId;
    const removable = state.blobs
      .filter((blob) => blob.id !== cleanBlob.id && blob.id !== controlledId && blob.type === "normal" && !blob.isSecret && blob.popTimer === null)
      .sort((left, right) => left.r - right.r)
      .slice(0, removeCount);
    const removedIds = new Set(removable.map((blob) => blob.id));

    const scoreGain = activationScore + removedIds.size * removedScore;
    awardPoints(scoreGain, { goalPoints: scoreGain, x: cleanBlob.x, y: cleanBlob.y, color: 'rgba(169,255,170,0.98)' });
    addFloatingScore(`+${scoreGain}`, cleanBlob.x, cleanBlob.y - cleanBlob.r * 0.45, 20);
    state.shake = Math.max(state.shake, 6);
    for (const blob of [cleanBlob, ...removable]) {
      for (let p = 0; p < 8; p++) {
        const angle = Math.random() * Math.PI * 2;
        state.particles.push({
          x: blob.x,
          y: blob.y,
          vx: Math.cos(angle) * (2 + Math.random() * 2.5),
          vy: Math.sin(angle) * (2 + Math.random() * 2.5),
          r: 2.5 + Math.random() * 3.5,
          color: cleanColor.glow,
          life: 0.55 + Math.random() * 0.25,
        });
      }
    }
    if (state.controlledId === cleanBlob.id && otherBlob) {
      state.controlledId = otherBlob.id;
      state.selected = new Set([otherBlob.id]);
    }
    state.blobs = state.blobs.filter((blob) => blob.id !== cleanBlob.id && !removedIds.has(blob.id));
    if (isLevel7Clean()) {
      showLevel7Helper(state.level7CleanActivatedHintShown ? "CLEAN!" : "CLEAN REMOVES SMALL DROPS", 2.5);
      state.level7CleanActivatedHintShown = true;
    }
  }

  function blobCollisionRadius(blob) {
    return blob.r;
  }

  const CONTACT_GRID_MIN_BLOBS = 16;

  // Valid only while membership and local shapes stay unchanged. Rebuild after
  // merges, removals or soft-node updates; translations use update().
  function createContactNeighborhood(blobs, cache, spacing = 1.001, padding = 2) {
    const enabled = blobs.length >= CONTACT_GRID_MIN_BLOBS;
    const radii = enabled ? blobs.map(blob => blobContactGeometry(blob, cache).bound * spacing + padding / 2) : [];
    const maxRadius = enabled ? Math.max(0, ...radii) : 0;
    const cellSize = Math.max(48, maxRadius * 2);
    const cells = new Map();
    const keys = new Array(blobs.length);
    function update(index) {
      if (!enabled) return;
      const blob = blobs[index];
      const key = `${Math.floor(blob.x / cellSize)},${Math.floor(blob.y / cellSize)}`;
      if (keys[index] === key) return;
      if (keys[index] !== undefined) {
        const previous = cells.get(keys[index]);
        previous.delete(index);
        if (!previous.size) cells.delete(keys[index]);
      }
      let bucket = cells.get(key);
      if (!bucket) cells.set(key, bucket = new Set());
      bucket.add(index);
      keys[index] = key;
    }
    function neighbors(index, after = -1, reverse = false, precise = true) {
      const result = [];
      if (!enabled) {
        for (let j = 0; j < blobs.length; j++) {
          if (j !== index && (reverse ? j < after : j > after)) result.push(j);
        }
      } else {
        const blob = blobs[index];
        const reach = radii[index] + maxRadius + 1e-7;
        const minX = Math.floor((blob.x - reach) / cellSize);
        const maxX = Math.floor((blob.x + reach) / cellSize);
        const minY = Math.floor((blob.y - reach) / cellSize);
        const maxY = Math.floor((blob.y + reach) / cellSize);
        result.cellBounds = { minX, maxX, minY, maxY };
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const bucket = cells.get(`${x},${y}`);
            if (!bucket) continue;
            for (const j of bucket) {
              if (j === index || (reverse ? j >= after : j <= after)) continue;
              if (!precise) { result.push(j); continue; }
              const other = blobs[j];
              const limit = radii[index] + radii[j] + 1e-7;
              const dx = other.x - blob.x, dy = other.y - blob.y;
              if (dx * dx + dy * dy <= limit * limit) result.push(j);
            }
          }
        }
      }
      // Keep the exhaustive solver's order, including its alternating passes.
      result.sort(reverse ? (a, b) => b - a : (a, b) => a - b);
      return result;
    }
    function covers(index, candidates) {
      const blob = blobs[index];
      const reach = radii[index] + maxRadius + 1e-7;
      const bounds = candidates.cellBounds;
      return Math.floor((blob.x - reach) / cellSize) >= bounds.minX
        && Math.floor((blob.x + reach) / cellSize) <= bounds.maxX
        && Math.floor((blob.y - reach) / cellSize) >= bounds.minY
        && Math.floor((blob.y + reach) / cellSize) <= bounds.maxY;
    }
    for (let i = 0; i < blobs.length; i++) update(i);
    return { enabled, update, neighbors, covers };
  }

  function visitContactPairs(blobs, neighborhood, visit, reverse = false) {
    if (!neighborhood.enabled) {
      for (let outer = 0; outer < blobs.length; outer++) {
        const i = reverse ? blobs.length - 1 - outer : outer;
        for (let j = reverse ? i - 1 : i + 1; reverse ? j >= 0 : j < blobs.length; j += reverse ? -1 : 1) {
          visit(blobs[i], blobs[j]);
        }
      }
      return;
    }
    for (let outer = 0; outer < blobs.length; outer++) {
      const i = reverse ? blobs.length - 1 - outer : outer;
      const a = blobs[i];
      // Keep whole-cell candidates while correcting positions, so tiny moves
      // inside the queried rectangle do not need another allocation and sort.
      let candidates = neighborhood.neighbors(i, i, reverse, false);
      for (let cursor = 0; cursor < candidates.length;) {
        const j = candidates[cursor++];
        const b = blobs[j];
        const oldX = a.x, oldY = a.y;
        const oldBX = b.x, oldBY = b.y;
        visit(a, b);
        if (b.x !== oldBX || b.y !== oldBY) neighborhood.update(j);
        if (a.x !== oldX || a.y !== oldY) {
          neighborhood.update(i);
          // Correction can move a into a cell that was absent from the first
          // query. Discover the remaining neighbors immediately, not next frame.
          if (!neighborhood.covers(i, candidates)) {
            candidates = neighborhood.neighbors(i, j, reverse, false);
            cursor = 0;
          }
        }
      }
    }
  }

  function blobContactGeometry(blob, cache = null) {
    if (cache?.has(blob)) return cache.get(blob);
    const points = sampleBlobOutline(blob);
    const count = points.length;
    const pulse = Math.max(1, blobPopPulseScale(blob));
    let bound = 0;
    for (let index = 0; index < count; index++) {
      const point = points[index];
      point.x *= pulse;
      point.y *= pulse;
      bound = Math.max(bound, Math.hypot(point.x, point.y));
    }
    // Precompute the exact quadratic coefficients once per unchanged shape.
    // Translation and velocity changes do not invalidate this local geometry.
    const segments = new Float64Array(count * 6);
    let startX = 0;
    let startY = 0;
    if (count) {
      const last = points[count - 1];
      startX = (last.x + points[0].x) * 0.5;
      startY = (last.y + points[0].y) * 0.5;
    }
    for (let index = 0; index < count; index++) {
      const current = points[index];
      const next = points[index + 1] ?? points[0];
      const endX = (next.x + current.x) * 0.5;
      const endY = (next.y + current.y) * 0.5;
      const offset = index * 6;
      segments[offset] = startX;
      segments[offset + 1] = startY;
      segments[offset + 2] = 2 * (current.x - startX);
      segments[offset + 3] = 2 * (current.y - startY);
      segments[offset + 4] = startX - 2 * current.x + endX;
      segments[offset + 5] = startY - 2 * current.y + endY;
      startX = endX;
      startY = endY;
    }
    const geometry = { points, bound, segments, axisSupports: new Map() };
    if (cache) cache.set(blob, geometry);
    return geometry;
  }

  function blobSupportRadius(blob, axisAngle, cache = null) {
    const geometry = blobContactGeometry(blob, cache);
    // Wall directions repeat in every projection pass. Do not cache arbitrary
    // pair angles: those change as centers move and would grow an unbounded map.
    const wallAxis = axisAngle === 0 || axisAngle === Math.PI
      || axisAngle === Math.PI / 2 || axisAngle === -Math.PI / 2;
    if (wallAxis && geometry.axisSupports.has(axisAngle)) return geometry.axisSupports.get(axisAngle);
    const segments = geometry.segments;
    const nx = Math.cos(axisAngle);
    const ny = Math.sin(axisAngle);
    let maximum = 0;
    // Find the exact maximum projection on each quadratic segment used by blobShapePath.
    for (let index = 0; index < segments.length; index += 6) {
      const start = segments[index] * nx + segments[index + 1] * ny;
      const linear = segments[index + 2] * nx + segments[index + 3] * ny;
      const curvature = segments[index + 4] * nx + segments[index + 5] * ny;
      const end = start + linear + curvature;
      if (start > maximum) maximum = start;
      if (end > maximum) maximum = end;
      // A Bezier lies inside the convex hull of its control points.
      if (start + linear * 0.5 <= maximum) continue;
      if (curvature >= -1e-12) continue;
      const t = -linear / (2 * curvature);
      if (t > 0 && t < 1) {
        const projection = start + t * (linear + t * curvature);
        if (projection > maximum) maximum = projection;
      }
    }
    if (wallAxis) geometry.axisSupports.set(axisAngle, maximum);
    return maximum;
  }
  function squeezeThroughRatioForPair(a, b, isControlled = null) {
    const controlledPair = isControlled ?? ((a.id === state.controlledId || b.id === state.controlledId) && state.pointer.active);
    if (!controlledPair) return 0;
    const strength = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeezeThrough || 0));
    const squeezeT = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeeze / 1.8));
    const depthT = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.spokeDepth || 0));
    return strength * (0.24 + 0.18 * squeezeT) * (0.75 + 0.25 * depthT);
  }

  function setBlobContact(blob, angle, strength, width = 0.82, visual = true) {
    if (!blob.contactPatches) blob.contactPatches = [];
    const wrappedAngle = Math.atan2(Math.sin(angle), Math.cos(angle));
    const existing = blob.contactPatches.find((patch) => {
      const diff = Math.atan2(Math.sin(patch.angle - wrappedAngle), Math.cos(patch.angle - wrappedAngle));
      return Math.abs(diff) < 0.18;
    });
    if (existing) {
      existing.strength = Math.max(existing.strength, strength);
      existing.width = Math.max(existing.width || 0, width);
      existing.visual = existing.visual || visual;
    } else if (blob.contactPatches.length < 6) {
      blob.contactPatches.push({ angle: wrappedAngle, strength, width, visual });
    }
    blob.contactAngle = wrappedAngle;
    blob.contactStrength = Math.max(blob.contactStrength, strength);
  }

  function separateBlobPair(a, b, targetScale = 1.0, pushScale = 0.34, geometryCache = null) {
    if (!a || !b || a.pendingExplosion || b.pendingExplosion || a.exploding || b.exploding) return false;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const ar = blobCollisionRadius(a);
    const br = blobCollisionRadius(b);
    const aKey = Number.isFinite(a.id) ? a.id : (a.physicsId || 1);
    const bKey = Number.isFinite(b.id) ? b.id : (b.physicsId || 2);
    const fallbackAngle = ((aKey * 12.9898 + bKey * 78.233) % 6.283185307179586);
    const pairAngle = d > 0.001 ? Math.atan2(dy, dx) : fallbackAngle;
    const bounds = blobContactGeometry(a, geometryCache).bound + blobContactGeometry(b, geometryCache).bound;
    if (d > bounds * Math.max(1, NEW_DROP_PHYSICS.spacing) * targetScale) return false;
    const visibleRadius = blobSupportRadius(a, pairAngle, geometryCache)
      + blobSupportRadius(b, pairAngle + Math.PI, geometryCache);
    const contactSpacing = NEW_DROP_PHYSICS.spacing > 1 ? NEW_DROP_PHYSICS.spacing : 1.001;
    const combinedRadius = visibleRadius * contactSpacing * targetScale;
    const isControlled = (a.id === state.controlledId || b.id === state.controlledId) && state.pointer.active;
    const slide = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.slide));
    const dragSlip = Math.max(0, Math.min(1, slide - 1));
    const visualDeform = isControlled || a.mergeAssistTimer > 0 || b.mergeAssistTimer > 0;
    const squeezeDrive = squeezeThroughRatioForPair(a, b, isControlled);
    if (d >= combinedRadius) return false;

    const nx = Math.cos(pairAngle);
    const ny = Math.sin(pairAngle);
    const compression = Math.max(0, combinedRadius - Math.max(d, 0.001));
    const correction = Math.max(0, combinedRadius - Math.max(d, 0.001));
    const incomingPair = a.enteringFromTop || b.enteringFromTop;
    const boundedCorrection = incomingPair ? Math.min(correction, 1.5) : correction;
    const solverScale = Math.max(0, Math.min(1, pushScale));
    const threadingAssist = isControlled ? Math.max(0, Math.min(1, squeezeDrive / 0.42)) : 0;
    const push = boundedCorrection * solverScale * NEW_DROP_PHYSICS.push * (1 - threadingAssist * 0.82);
    const totalR = ar + br;
    let aShare = br / totalR;
    let bShare = ar / totalR;
    if (isControlled) {
      const aControlled = a.id === state.controlledId;
      const otherShare = 0.14 + (0.82 - 0.14) * NEW_DROP_PHYSICS.push;
      const selectedShare = 1 - otherShare;
      const lowPushT = Math.max(0, Math.min(1, (NEW_DROP_PHYSICS.push - 0.05) / 0.55));
      const highPushT = Math.max(0, Math.min(1, (NEW_DROP_PHYSICS.push - 0.6) / 0.6));
      const slipperyControlledShare = NEW_DROP_PHYSICS.push <= 0.6
        ? 0.96 + (0.84 - 0.96) * lowPushT
        : 0.84 + (0.18 - 0.84) * highPushT;
      const controlledShare = selectedShare + (slipperyControlledShare - selectedShare) * dragSlip;
      const neighborShare = 1 - controlledShare;
      aShare = aControlled ? controlledShare : neighborShare;
      bShare = aControlled ? neighborShare : controlledShare;
    }
    const relativeSpeed = Math.hypot(b.vx - a.vx, b.vy - a.vy);
    const wakeFromContact = isControlled || incomingPair || relativeSpeed > 0.35;
    if (wakeFromContact && (a.settleFrames || 0) >= 5 && push * aShare > 0.18) a.settleFrames = 0;
    if (wakeFromContact && (b.settleFrames || 0) >= 5 && push * bShare > 0.18) b.settleFrames = 0;
    a.x -= nx * push * aShare;
    a.y -= ny * push * aShare;
    b.x += nx * push * bShare;
    b.y += ny * push * bShare;

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const normalSpeed = rvx * nx + rvy * ny;
    if (normalSpeed < -0.38 && compression > 1.2) {
      playSfx("impact", Math.min(1, 0.65 + Math.abs(normalSpeed) * 0.25));
    }
    if (normalSpeed < 0) {
      const impulse = -normalSpeed * (isControlled ? 0.055 * NEW_DROP_PHYSICS.push : 0.22);
      a.vx -= nx * impulse * aShare;
      a.vy -= ny * impulse * aShare;
      b.vx += nx * impulse * bShare;
      b.vy += ny * impulse * bShare;
    }
    const tx = -ny;
    const ty = nx;
    const tangentSpeed = rvx * tx + rvy * ty;
    const contactFriction = Math.max(0, 0.08 * (2 - slide));
    const tangentDamp = tangentSpeed * (isControlled ? 0.004 * NEW_DROP_PHYSICS.push * (2 - slide) : contactFriction);
    a.vx += tx * tangentDamp * aShare;
    a.vy += ty * tangentDamp * aShare;
    b.vx -= tx * tangentDamp * bShare;
    b.vy -= ty * tangentDamp * bShare;
    if (isControlled) {
      const controlledBlob = a.id === state.controlledId ? a : b;
      const pointerSlide = ((state.pointer.x - controlledBlob.x) * tx + (state.pointer.y - controlledBlob.y) * ty) * 0.01;
      controlledBlob.vx += tx * pointerSlide;
      controlledBlob.vy += ty * pointerSlide;
    }

    const squeezeT = NEW_DROP_PHYSICS.squeeze / 1.8;
    let pointerPressure = 0;
    let controlledBlob = null;
    if (isControlled) {
      controlledBlob = a.id === state.controlledId ? a : b;
      const towardOtherX = controlledBlob === a ? nx : -nx;
      const towardOtherY = controlledBlob === a ? ny : -ny;
      pointerPressure = Math.max(0,
        (state.pointer.x - controlledBlob.x) * towardOtherX
        + (state.pointer.y - controlledBlob.y) * towardOtherY);
      const pressureRatio = Math.max(0, Math.min(1, (pointerPressure + compression) / Math.max(1, controlledBlob.r * 0.9)));
      controlledBlob.innerCompression = Math.max(controlledBlob.innerCompression || 0, pressureRatio);
      const neighborBlob = controlledBlob === a ? b : a;
      neighborBlob.innerCompression = Math.max(neighborBlob.innerCompression || 0, pressureRatio * 0.48);
    }
    const spokeDepthValue = Math.max(0, Math.min(5, NEW_DROP_PHYSICS.spokeDepth || 0));
    const spokeDepthOverdrive = 1 + Math.max(0, spokeDepthValue - 1) * 0.15;
    const innerSqueezeDrive = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.innerSqueeze || 0));
    const deformationCompression = compression
      + pointerPressure * Math.max(squeezeDrive, innerSqueezeDrive * 0.55) * spokeDepthOverdrive;
    const contactDepth = Math.max(a.effectiveSpokeDepth(), b.effectiveSpokeDepth());
    const effectiveInnerRadius = Math.min(a.effectiveInnerRadiusRatio(), b.effectiveInnerRadiusRatio());
    const innerDentLimit = Math.max(0, 1 - effectiveInnerRadius - 0.015);
    const dentLimit = isControlled
      ? Math.max(ACTIVE_CONTACT_DENT * (0.18 + (1.42 - 0.18) * squeezeT), innerDentLimit * contactDepth)
      : PASSIVE_CONTACT_DENT;
    const dentScale = isControlled ? 0.18 + (3.0 - 0.18) * squeezeT : (visualDeform ? 1.0 : 0.26);
    const spokeWarpT = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.spokeWarp / 2.5));
    const restingDent = isControlled ? 0 : PASSIVE_CONTACT_DENT * (0.08 + spokeWarpT * 0.72);
    const aDent = Math.min(dentLimit, Math.max(restingDent * aShare * 2, deformationCompression * aShare / Math.max(a.r, 1) * dentScale));
    const bDent = Math.min(dentLimit, Math.max(restingDent * bShare * 2, deformationCompression * bShare / Math.max(b.r, 1) * dentScale));
    // A held drop can press hard while slip keeps positional correction tiny.
    // Wake from meaningful inward pressure as well as displacement; otherwise
    // the neighbor receives a contact patch but skips its soft-body update.
    // This runs only for an actual contact (the distance check above passed).
    if (isControlled && pointerPressure > 0.5) {
      if (aDent > 0.002) a.settleFrames = 0;
      if (bDent > 0.002) b.settleFrames = 0;
    }
    const aAngle = Math.atan2(ny, nx);
    const bAngle = Math.atan2(-ny, -nx);
    setBlobContact(a, aAngle, aDent, isControlled ? 1.7 : 0.98, visualDeform);
    setBlobContact(b, bAngle, bDent, isControlled ? 1.7 : 0.98, visualDeform);
    if (visualDeform) {
      a.deformTimer = Math.max(a.deformTimer || 0, isControlled ? 0.44 : 0.12);
      b.deformTimer = Math.max(b.deformTimer || 0, isControlled ? 0.44 : 0.12);
      a.squish = Math.min(ACTIVE_SQUISH_LIMIT, Math.max(a.squish, (isControlled ? 0.12 : 0.035) + aDent * (isControlled ? 1.15 : 0.32)));
      b.squish = Math.min(ACTIVE_SQUISH_LIMIT, Math.max(b.squish, (isControlled ? 0.12 : 0.035) + bDent * (isControlled ? 1.15 : 0.32)));
    }
    const contactVelocityDamping = isControlled ? 0.992 : 0.985;
    a.vx *= contactVelocityDamping;
    a.vy *= contactVelocityDamping;
    b.vx *= contactVelocityDamping;
    b.vy *= contactVelocityDamping;
    return true;
  }

  function addBlobContact(blob, angle, strength, visual = false) {
    setBlobContact(blob, angle, Math.min(0.18, strength), 0.9, visual);
  }

  function applyPassiveWeightDeformation(blobs, floorY) {
    const ordered = blobs
      .filter((blob) => !blob.pendingExplosion && !blob.exploding && !blob.enteringFromTop)
      .sort((a, b) => a.y - b.y);
    if (!ordered.length) return;

    const carriedWeight = new Map();
    const baseRadius = Math.max(1, NEW_DROP_PHYSICS.standardRadius);
    for (const blob of ordered) {
      const radiusMass = (blob.r / baseRadius) ** 2;
      const dropCount = Math.max(1, blob.mergeCount || 1);
      carriedWeight.set(blob, Math.max(0.7, radiusMass * 0.5 + dropCount * 0.5));
    }

    const spacingPressure = Math.max(0, 1 - NEW_DROP_PHYSICS.spacing) * 2;
    for (const upper of ordered) {
      const supports = [];
      for (const lower of ordered) {
        if (lower === upper || lower.y <= upper.y) continue;
        const dx = lower.x - upper.x;
        const dy = lower.y - upper.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.001) continue;
        const verticality = dy / distance;
        if (verticality < 0.28) continue;
        const reach = (blobCollisionRadius(upper) + blobCollisionRadius(lower)) * 1.075;
        if (distance > reach) continue;
        const closeness = Math.max(0.18, Math.min(1, 1 - Math.max(0, distance - reach * 0.92) / (reach * 0.08)));
        supports.push({ lower, dx, dy, distance, verticality, factor: verticality * verticality * closeness });
      }
      if (!supports.length) continue;

      const totalFactor = supports.reduce((sum, support) => sum + support.factor, 0);
      const load = carriedWeight.get(upper) || 1;
      for (const support of supports) {
        const transmitted = load * support.factor / Math.max(totalFactor, 0.001);
        carriedWeight.set(support.lower, (carriedWeight.get(support.lower) || 0) + transmitted);
        const angle = Math.atan2(support.dy, support.dx);
        const pressure = Math.max(0.04, Math.min(0.3, 0.04 + transmitted * 0.05 + spacingPressure))
          * (0.55 + 0.45 * support.verticality);
        setBlobContact(upper, angle, pressure * 0.55, 0.9, false);
        setBlobContact(support.lower, angle + Math.PI, pressure, 0.98, false);
      }
    }

    for (const blob of ordered) {
      const load = carriedWeight.get(blob) || 1;
      if (blob.y + blob.r < floorY - blob.r * 0.12) continue;
      const floorPressure = Math.max(0.025, Math.min(0.24, 0.025 + Math.max(0, load - 0.7) * 0.035 + spacingPressure));
      setBlobContact(blob, Math.PI / 2, floorPressure, 1.06, false);
    }
  }
  function hasResidualBlobPenetration(blobs, neighborhood, contactSpacing, supportCache) {
    for (let i = 0; i < blobs.length - 1; i++) {
      const a = blobs[i];
      const candidates = neighborhood.enabled ? neighborhood.neighbors(i, i, false, false) : null;
      const count = candidates ? candidates.length : blobs.length - i - 1;
      const aBound = blobContactGeometry(a, supportCache).bound;
      for (let index = 0; index < count; index++) {
        const b = blobs[candidates ? candidates[index] : i + index + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        const bound = aBound + blobContactGeometry(b, supportCache).bound;
        if (distance > bound * contactSpacing + 2) continue;
        const angle = distance > 0.001 ? Math.atan2(dy, dx) : 0;
        const visibleReach = (blobSupportRadius(a, angle, supportCache)
          + blobSupportRadius(b, angle + Math.PI, supportCache)) * contactSpacing;
        if (distance > visibleReach + 2) continue;
        // One contact above the tolerance is enough to require another pass.
        if (!(visibleReach - distance <= 0.05)) return true;
      }
    }
    return false;
  }

  function projectDeformedBlobContacts(blobs, minX, maxX, minY, maxY, maximumPasses = 6, supportCache = new Map()) {
    const contactSpacing = NEW_DROP_PHYSICS.spacing > 1 ? NEW_DROP_PHYSICS.spacing : 1.001;
    const slide = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.slide));
    const passes = Math.min(6, Math.max(1, maximumPasses));
    const neighborhood = createContactNeighborhood(blobs, supportCache, contactSpacing, 2);
    for (let pass = 0; pass < passes; pass++) {
      const hasAnotherPass = pass + 1 < passes;
      const reverse = pass % 2 === 1;
      visitContactPairs(blobs, neighborhood, (a, b) => {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distance = Math.hypot(dx, dy);
          const bound = blobContactGeometry(a, supportCache).bound + blobContactGeometry(b, supportCache).bound;
          if (distance > bound * contactSpacing + 2) return;
          const angle = distance > 0.001 ? Math.atan2(dy, dx) : 0;
          const visibleReach = (blobSupportRadius(a, angle, supportCache)
            + blobSupportRadius(b, angle + Math.PI, supportCache)) * contactSpacing;

          const projectedReach = visibleReach;
          const error = projectedReach - distance;
          if (error <= 0.02) return;
          const nx = Math.cos(angle);
          const ny = Math.sin(angle);
          const totalR = a.r + b.r;
          let aShare = b.r / totalR;
          let bShare = a.r / totalR;
          const verticality = Math.abs(ny);
          if (verticality > 0.28) {
            const lowerShare = 0.12 + (1 - verticality) * 0.32;
            if (dy > 0) {
              aShare = 1 - lowerShare;
              bShare = lowerShare;
            } else {
              aShare = lowerShare;
              bShare = 1 - lowerShare;
            }
          }
          if (state.pointer.active && (a.id === state.controlledId || b.id === state.controlledId)) {
            const aControlled = a.id === state.controlledId;
            const dragSlip = Math.max(0, Math.min(1, slide - 1));
            const otherShare = 0.14 + (0.82 - 0.14) * NEW_DROP_PHYSICS.push;
            const selectedShare = 1 - otherShare;
            const lowPushT = Math.max(0, Math.min(1, (NEW_DROP_PHYSICS.push - 0.05) / 0.55));
            const highPushT = Math.max(0, Math.min(1, (NEW_DROP_PHYSICS.push - 0.6) / 0.6));
            const slipperyControlledShare = NEW_DROP_PHYSICS.push <= 0.6
              ? 0.96 + (0.84 - 0.96) * lowPushT
              : 0.84 + (0.18 - 0.84) * highPushT;
            const baseControlledShare = selectedShare + (slipperyControlledShare - selectedShare) * dragSlip;
            const controlledBlob = aControlled ? a : b;
            const towardNeighborX = aControlled ? nx : -nx;
            const towardNeighborY = aControlled ? ny : -ny;
            const pointerDrive = Math.max(0,
              (state.pointer.x - controlledBlob.x) * towardNeighborX
              + (state.pointer.y - controlledBlob.y) * towardNeighborY);
            const threadingStrength = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeezeThrough || 0))
              * Math.max(0, Math.min(1, pointerDrive / Math.max(1, controlledBlob.r * 0.65)));
            const controlledShare = baseControlledShare + (0.42 - baseControlledShare) * threadingStrength;
            const neighborShare = 1 - controlledShare;
            aShare = aControlled ? controlledShare : neighborShare;
            bShare = aControlled ? neighborShare : controlledShare;
          }
          const correction = (a.enteringFromTop || b.enteringFromTop) ? Math.min(error, 4.5) : error;

          a.x -= nx * correction * aShare;
          a.y -= ny * correction * aShare;
          b.x += nx * correction * bShare;
          b.y += ny * correction * bShare;
      }, reverse);
      for (let index = 0; index < blobs.length; index++) {
        const blob = blobs[index];
        const leftReach = blobSupportRadius(blob, Math.PI, supportCache) * 1.003;
        const rightReach = blobSupportRadius(blob, 0, supportCache) * 1.003;
        const topReach = blobSupportRadius(blob, -Math.PI / 2, supportCache) * 1.003;
        const bottomReach = blobSupportRadius(blob, Math.PI / 2, supportCache) * 1.003;
        const oldX = blob.x, oldY = blob.y;
        blob.x = Math.max(minX + leftReach, Math.min(maxX - rightReach, blob.x));
        const maximumY = maxY - bottomReach;
        blob.y = blob.enteringFromTop
          ? Math.min(maximumY, blob.y)
          : Math.max(minY + topReach, Math.min(maximumY, blob.y));
        if (hasAnotherPass && (blob.x !== oldX || blob.y !== oldY)) neighborhood.update(index);
      }
      if (!hasAnotherPass || !hasResidualBlobPenetration(blobs, neighborhood, contactSpacing, supportCache)) break;
    }
  }
  function resolveCatastrophicBlobOverlaps(blobs) {
    for (let i = 0; i < blobs.length; i++) {
      for (let j = i + 1; j < blobs.length; j++) {
        const a = blobs[i];
        const b = blobs[j];
        if (state.pointer.active && (a.id === state.controlledId || b.id === state.controlledId)) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        const minimumCoreScale = (a.enteringFromTop || b.enteringFromTop) ? 0.9 : 0.84;
        const minimumCoreDistance = (blobCollisionRadius(a) + blobCollisionRadius(b)) * minimumCoreScale;
        if (distance >= minimumCoreDistance) continue;
        const nx = distance > 0.001 ? dx / distance : ((a.id < b.id) ? -1 : 1);
        const ny = distance > 0.001 ? dy / distance : 0;
        const correction = Math.min(5, (minimumCoreDistance - distance) * 0.64);
        const totalRadius = Math.max(1, a.r + b.r);
        const aShare = b.r / totalRadius;
        const bShare = a.r / totalRadius;
        a.x -= nx * correction * aShare;
        a.y -= ny * correction * aShare;
        b.x += nx * correction * bShare;
        b.y += ny * correction * bShare;
        a.vx *= 0.72;
        a.vy *= 0.72;
        b.vx *= 0.72;
        b.vy *= 0.72;
        a.settleFrames = 0;
        b.settleFrames = 0;
      }
    }
  }
  function applySlopeSliding(blob, floorY, dt) {
    const slide = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.slide));
    if (slide <= 0 || blob.enteringFromTop || state.freezeActive) return 0;
    if (state.pointer.active && blob.id === state.controlledId) return 0;
    const bottomReach = blob.r * (1 + blob.softOffsetAt(Math.PI / 2));
    if (blob.y + bottomReach >= floorY - 1) return 0;

    const supportCradle = (blob.contactPatches || []).reduce(
      (cradle, patch) => {
        const nx = Math.cos(patch.angle);
        const ny = Math.sin(patch.angle);
        if (ny <= 0.2) return cradle;
        cradle.count += 1;
        if (nx < -0.08) cradle.left = true;
        if (nx > 0.08) cradle.right = true;
        return cradle;
      },
      { left: false, right: false, count: 0 },
    );
    if (supportCradle.count >= 2 || (supportCradle.left && supportCradle.right)) return 0;

    const frameScale = Math.max(0.25, Math.min(2, dt * 60));
    const drive = 0.16 * Math.max(0, slide - 1) ** 2 * frameScale;
    let accelerationX = 0;
    let accelerationY = 0;
    for (const patch of blob.contactPatches || []) {
      const nx = Math.cos(patch.angle);
      const ny = Math.sin(patch.angle);
      if (ny <= 0.2 || ny >= 0.99995) continue;
      const contactWeight = 0.7 + Math.min(1, Math.max(0, patch.strength || 0) * 4) * 0.3;
      accelerationX += -nx * ny * drive * contactWeight;
      accelerationY += nx * nx * drive * contactWeight;
    }
    accelerationX = Math.max(-0.12, Math.min(0.12, accelerationX));
    accelerationY = Math.max(0, Math.min(0.08, accelerationY));
    const positionScale = 0.8 + slide * 0.85;
    blob.x += accelerationX * positionScale;
    blob.y += accelerationY * positionScale;
    blob.vx += accelerationX;
    blob.vy += accelerationY;
    const wakeThreshold = (blob.contactPatches || []).length >= 2 ? 0.08 : 0.002;
    if (Math.abs(accelerationX) > wakeThreshold) blob.settleFrames = 0;
    return accelerationX;
  }

  function stabilizeSettledBlobMotion(blobs, floorY, supportCache = new Map()) {
    const neighborhood = createContactNeighborhood(blobs, supportCache, Math.max(1.001, NEW_DROP_PHYSICS.spacing), 2);
    for (let index = 0; index < blobs.length; index++) {
      const blob = blobs[index];
      if (blob.enteringFromTop) {
        blob.settleFrames = 0;
        continue;
      }
      if (state.pointer.active && blob.id === state.controlledId) {
        blob.settleFrames = 0;
        continue;
      }
      const supportPatches = [...(blob.contactPatches || [])];
      for (const neighbor of neighborhood.neighbors(index)) {
        const other = blobs[neighbor];
        if (other === blob || other.enteringFromTop || other.y <= blob.y + 0.1) continue;
        const dx = other.x - blob.x;
        const dy = other.y - blob.y;
        const bound = (blobContactGeometry(blob, supportCache).bound
          + blobContactGeometry(other, supportCache).bound)
          * (NEW_DROP_PHYSICS.spacing > 1 ? NEW_DROP_PHYSICS.spacing : 1.001) + 2;
        if (Math.abs(dx) > bound || Math.abs(dy) > bound || dx * dx + dy * dy > bound * bound) continue;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.001) continue;
        const angle = Math.atan2(dy, dx);
        const visibleReach = (blobSupportRadius(blob, angle, supportCache)
          + blobSupportRadius(other, angle + Math.PI, supportCache)) * (NEW_DROP_PHYSICS.spacing > 1 ? NEW_DROP_PHYSICS.spacing : 1.001);
        if (distance - visibleReach > 2) continue;
        supportPatches.push({ angle, strength: 0, width: 0.82, visual: false });
      }
      const supportAlignment = supportPatches.reduce(
        (maximum, patch) => Math.max(maximum, Math.sin(patch.angle)),
        0,
      );
      const supportSlope = supportPatches.reduce((maximum, patch) => {
        const ny = Math.sin(patch.angle);
        return ny > 0 ? Math.max(maximum, Math.abs(Math.cos(patch.angle) * ny)) : maximum;
      }, 0);
      const bottomReach = blob.r * (1 + blob.softOffsetAt(Math.PI / 2));
      const onFloor = blob.y + bottomReach >= floorY - 0.8;
      const slide = Math.max(0, Math.min(2, NEW_DROP_PHYSICS.slide));
      const supportThreshold = 0.38 + slide * 0.2 + slide * (slide - 1) * 0.09;
      const sleepSlopeLimit = 0.55 * Math.max(0.02, 1 - slide * 0.5);
      const contactCount = supportPatches.length;
      const crowded = contactCount >= 2;
      const crowdedRest = crowded && slide <= 1.15 && supportAlignment > 0.2;
      const previousRestX = Number.isFinite(blob.restProbeX) ? blob.restProbeX : blob.x;
      const previousRestY = Number.isFinite(blob.restProbeY) ? blob.restProbeY : blob.y;
      const projectedMotion = Math.hypot(blob.x - previousRestX, blob.y - previousRestY);
      blob.restProbeX = blob.x;
      blob.restProbeY = blob.y;
      const supportCradle = supportPatches.reduce(
        (cradle, patch) => {
          const nx = Math.cos(patch.angle);
          const ny = Math.sin(patch.angle);
          if (ny <= 0.2) return cradle;
          cradle.count += 1;
          if (nx < -0.08) cradle.left = true;
          if (nx > 0.08) cradle.right = true;
          return cradle;
        },
        { count: 0, left: false, right: false },
      );
      const cradled = supportCradle.count >= 2 && supportCradle.left && supportCradle.right;
      const positionallySupported = cradled || supportAlignment > 0.2;
      const speed = Math.hypot(blob.vx, blob.vy);
      const restMotionTolerance = 0.075 + gravityResponse() * 0.04;
      const positionalRest = positionallySupported && projectedMotion < restMotionTolerance && speed < 1.4;
      const supported = onFloor || positionalRest || crowdedRest || (supportAlignment > supportThreshold && supportSlope <= sleepSlopeLimit);
      if (supported && speed < 1.6) blob.settleFrames = Math.min(60, (blob.settleFrames || 0) + 1);
      else blob.settleFrames = Math.max(0, (blob.settleFrames || 0) - 2);
      if (blob.settleFrames < 2 + slide * slide) continue;

      blob.vx *= crowded ? 0.22 + slide * 0.2 : 0.42 + slide * 0.2;
      blob.vy *= 0.12;
      if (Math.abs(blob.vx) < Math.max(0.03, 0.2 - slide * 0.08)) blob.vx = 0;
      if (Math.abs(blob.vy) < 0.45) blob.vy = 0;
      blob.stallTime = 0;
      for (const node of blob.softNodes || []) {
        node.velocity *= 0.58;
        if (Math.abs(node.velocity) < 0.03) node.velocity = 0;
      }
    }
  }
  function showMaxMergeMessage(blob) {
    if (!blob || blob.maxMergeTextCooldown > 0) return;
    blob.maxMergeTextTimer = 0.9;
    blob.maxMergeTextCooldown = 0.65;
    blob.deformTimer = Math.max(blob.deformTimer || 0, 0.28);
    blob.squish = Math.max(blob.squish, 0.18);
    playSfx("impact", 0.45);
  }

  function safeMergeCount(blob) {
    const value = Number(blob?.mergeCount);
    return Number.isFinite(value) && value > 0 ? value : 1;
  }

  function ipaScaledMergeRadius(totalDrops) {
    const count = Math.max(1, Math.floor(Number(totalDrops) || 1));
    let ipaRadius = IPA_MERGE_BASE_RADIUS;
    let step = IPA_MERGE_RADIUS_STEP;
    for (let index = 1; index < count; index += 1) {
      ipaRadius += step;
      step *= IPA_MERGE_RADIUS_DECAY;
    }
    const normalizedRadius = Math.min(ipaRadius, IPA_MERGE_MAX_RADIUS) / IPA_MERGE_BASE_RADIUS;
    return Math.min(MAX_MERGED_BLOB_RADIUS, BASE_BLOB_RADIUS * normalizedRadius);
  }

  function sameBlobColor(a, b) {
    if (!a || !b) return false;
    if (a.color === b.color) return true;
    return Boolean(a.color?.name && b.color?.name && a.color.name === b.color.name);
  }

  function isNormalMergePair(a, b) {
    return Boolean(a && b
      && !a.frozenVoid
      && !b.frozenVoid
      && a.type !== "bomb"
      && b.type !== "bomb"
      && a.type !== "freeze"
      && b.type !== "freeze"
      && a.type !== "clean"
      && b.type !== "clean");
  }

  function wouldExceedMergeLimit(a, b) {
    return safeMergeCount(a) + safeMergeCount(b) > MAX_MERGE_COUNT;
  }

  function maxMergeMessageTarget(a, b) {
    const aCount = safeMergeCount(a);
    const bCount = safeMergeCount(b);
    if (aCount >= MAX_MERGE_COUNT) return a;
    if (bCount >= MAX_MERGE_COUNT) return b;
    return aCount >= bCount ? a : b;
  }

  function blockImpossibleMerge(a, b) {
    showMaxMergeMessage(maxMergeMessageTarget(a, b));
    a.mergeAssistTimer = 0;
    b.mergeAssistTimer = 0;
    a.mergeBlockedTimer = Math.max(a.mergeBlockedTimer || 0, 0.22);
    b.mergeBlockedTimer = Math.max(b.mergeBlockedTimer || 0, 0.22);
    separateBlobPair(a, b, 1.0, 0.58);
  }

  function isEarlyCampaignLevel() {
    const config = levelConfig[state.level];
    return config?.ipaMode === "campaign" && config.level >= 1 && config.level <= 27;
  }

  function getPopProgress(groupSize) {
    // Campaign objectives count popped drops; large groups earn a small strategic bonus.
    const drops = Math.max(0, Math.round(groupSize));
    const largeGroupBonus = drops >= 8 ? Math.floor((drops - 6) / 2) : 0;
    return drops + largeGroupBonus;
  }

  function getComboMultiplier(comboCount) {
    if (comboCount <= 1) return 1;
    if (comboCount === 2) return 1.25;
    if (comboCount === 3) return 1.5;
    if (comboCount === 4) return 1.8;
    if (comboCount === 5) return 2.1;
    return 2.5;
  }

  function registerCampaignPopCombo() {
    if (!isCoreProgressCampaignLevel()) return 1;
    state.campaignComboCount = state.campaignComboTimer > 0
      ? state.campaignComboCount + 1
      : 1;
    state.campaignComboTimer = 0.5;
    state.ipaCombo = state.campaignComboCount;
    state.ipaComboTimer = 0.5;
    state.levelMaxCombo = Math.max(state.levelMaxCombo || 0, state.campaignComboCount);
    if (state.campaignComboCount >= 2) {
      // Rising pitch + stronger haptic as the chain grows.
      const step = Math.min(6, state.campaignComboCount) - 2;
      playSfx("combo", 0.85 + step * 0.06, 1 + step * 0.09);
      if (state.campaignComboCount >= 4) {
        comboScreenFlash.amount = 1;
        comboScreenFlash.level = Math.min(COMBO_COLORS.length - 1, state.campaignComboCount - 2);
      }
      if (state.campaignComboCount >= 4) triggerHaptic("comboBig", { kind: "impact", style: "heavy", ms: 35, minInterval: 0.2 });
    }
    return getComboMultiplier(state.campaignComboCount);
  }

  function getPopTimerDuration() {
    if (isIpaTutorial()) return 5;
    const config = levelConfig[state.level];
    if (config?.ipaMode === "campaign" && config.level <= 3) return 4;
    if (config?.ipaMode === "campaign" && config.level <= 7) return 3.5;
    if (config?.ipaMode === "campaign" && config.level === 8) return 3.2;
    return 5;
  }

  function addIpaProgress(amount) {
    if (!isIpaCampaign()) return;
    const config = levelConfig[state.level];
    state.ipaProgress = Math.min(1, state.ipaProgress + amount);
  }

  function addEarlyCampaignProgress(groupSize) {
    if (!isCoreProgressCampaignLevel()) return;
    addEarlyCampaignProgressPoints(getPopProgress(groupSize));
  }

  function addEarlyCampaignProgressPoints(points) {
    if (!isCoreProgressCampaignLevel()) return;
    const config = levelConfig[state.level];
    const target = getCampaignLevelTarget(config);
    if (state.levelProgress >= target) {
      state.levelProgress = target;
      state.campaignProgressPoints = target;
      state.ipaProgress = 1;
      return;
    }
    state.levelProgress = Math.min(target, state.levelProgress + Math.max(0, Math.round(points)));
    state.campaignProgressPoints = state.levelProgress;
    state.ipaProgress = Math.min(1, state.levelProgress / target);
  }

  function awardPoints(amount, options = {}) {
    const points = Math.max(0, Math.round(Number(amount) || 0));
    if (points <= 0) return 0;
    if (options.score !== false) state.score += points;

    let goalPoints = 0;
    if (isCoreProgressCampaignLevel() && !coreCampaignScoringLocked()) {
      goalPoints = Math.max(0, Math.round(Number(options.goalPoints) || 0));
      if (goalPoints > 0) addEarlyCampaignProgressPoints(goalPoints);
    } else if (isIpaCampaign() && Number(options.progressFraction) > 0) {
      addIpaProgress(Number(options.progressFraction));
    }

    if (Number.isFinite(options.x) && Number.isFinite(options.y) && (goalPoints > 0 || options.flyToHud)) {
      state.goalRewardFlights.push({
        x: options.x,
        y: options.y,
        startX: options.x,
        startY: options.y,
        amount: goalPoints || points,
        age: 0,
        duration: 0.58,
        color: options.color || "rgba(220,255,116,0.96)",
      });
      if (state.goalRewardFlights.length > 18) state.goalRewardFlights.splice(0, state.goalRewardFlights.length - 18);
    }
    return points;
  }
  function attachedPowerUpCount(type = null) {
    return state.blobs.reduce((count, blob) => {
      if (!blob.powerUp) return count;
      return type === null || blob.powerUp.type === type ? count + 1 : count;
    }, 0);
  }

  function updateEndlessDifficulty(dt) {
    if (!isIpaZen() || state.gameOver || state.paused) return;
    state.colorRampTimer -= dt;
    if (state.colorRampTimer <= 0 && state.currentColors < ENDLESS_START_CONFIG.maxColors) {
      state.currentColors++;
      state.colorRampTimer = 6 + state.currentColors * 3;
      addFloatingScore(colorCountText(state.currentColors), W / 2, safeArea.top + 118, 18, 1.2);
    }
    state.powerRampTimer -= dt;
    if (state.powerRampTimer <= 0 && state.currentPowerUpPreset < ENDLESS_START_CONFIG.maxPowerUpPreset) {
      state.currentPowerUpPreset++;
      state.powerRampTimer = 20 + state.currentPowerUpPreset * 3;
      if (activeAttachedPowerUpPreset() > 0 && !Number.isFinite(state.powerUpSpawnTimer)) {
        state.powerUpSpawnTimer = 2.5;
      }
    }
  }

  function mysteryBugAvailable() {
    const config = levelConfig[state.level];
    return isIpaZen() || (config?.ipaMode === "campaign" && campaignLevelNumberForConfig(config) >= 28);
  }

  function chooseEndlessPowerUpType(availableTypes) {
    const choices = [...availableTypes, PowerUpType.Unknown];
    return choices[Math.floor(Math.random() * choices.length)];
  }

  function resolveUnknownPowerUpType() {
    const preset = activePowerUpPresetDefinition();
    const choices = Object.keys(preset?.types || {})
      .map(Number)
      .filter((type) => type >= PowerUpType.BonusScore && type <= PowerUpType.PearlWhite);
    return choices.length
      ? choices[Math.floor(Math.random() * choices.length)]
      : PowerUpType.BonusScore;
  }

  function updateAttachedPowerUps(dt) {
    if (state.powerUpUnlockTimer > 0) state.powerUpUnlockTimer = Math.max(0, state.powerUpUnlockTimer - dt);
    if (!usesAttachedPowerUps() || state.gameOver || state.paused || state.powerUpIntroActive || state.secretIntroActive || isLevelComplete()) return;
    state.powerUpSpawnTimer -= dt;
    if (state.powerUpSpawnTimer > 0) return;

    const preset = activePowerUpPresetDefinition();
    if (!preset) {
      state.powerUpSpawnTimer = 2;
      return;
    }
    const totalAlive = attachedPowerUpCount();
    const maxTotalAlive = isLevel32MaxChaosLayer() ? preset.maxTotalAlive + 1 : preset.maxTotalAlive;
    if (totalAlive >= maxTotalAlive) {
      state.powerUpSpawnTimer = 2;
      return;
    }
    const availableTypes = Object.keys(preset.types)
      .map(Number)
      .filter((type) => attachedPowerUpCount(type) < preset.types[type])
      .filter((type) => type !== PowerUpType.VoidFreezer || !state.blobs.some((blob) => blob.frozenVoid))
      .filter((type) => type !== PowerUpType.MonoDeColor || !state.monoEffectActive)
      .filter((type) => type !== PowerUpType.PearlWhite || !state.activePearlHarmonizer);
    if (!availableTypes.length) {
      state.powerUpSpawnTimer = 2;
      return;
    }
    let powerUpType = availableTypes[state.powerUpSpawnSequence % availableTypes.length];
    if (mysteryBugAvailable()) powerUpType = chooseEndlessPowerUpType(availableTypes);
    if (isLevel31EndgameVariation() || isLevel32MaxChaosLayer() || isLevel33ControlledEndgameLayer()) {
      const interactionOrder = [
        PowerUpType.Tornado,
        PowerUpType.MonoDeColor,
        PowerUpType.PearlWhite,
        PowerUpType.VoidFreezer,
        PowerUpType.Bomb,
        PowerUpType.Painter,
        PowerUpType.BonusScore,
      ];
      if (isLevel31EndgameVariation()) {
        interactionOrder.splice(0, interactionOrder.length,
          PowerUpType.VoidFreezer,
          PowerUpType.Tornado,
          PowerUpType.PearlWhite,
          PowerUpType.Painter,
          PowerUpType.Bomb,
          PowerUpType.MonoDeColor,
          PowerUpType.BonusScore,
        );
      }
      if (isLevel33ControlledEndgameLayer()) {
        interactionOrder.splice(0, interactionOrder.length,
          PowerUpType.PearlWhite,
          PowerUpType.Bomb,
          PowerUpType.Tornado,
          PowerUpType.MonoDeColor,
          PowerUpType.Painter,
          PowerUpType.VoidFreezer,
          PowerUpType.BonusScore,
        );
      }
      powerUpType = interactionOrder.find((type) => availableTypes.includes(type)) ?? powerUpType;
    }
    if (isLevel29TornadoFocus() && availableTypes.includes(PowerUpType.Tornado)) {
      powerUpType = PowerUpType.Tornado;
    }

    const occupiedColors = new Set(state.blobs.filter((blob) => blob.powerUp).map((blob) => blob.color));
    const candidates = state.blobs.filter((blob) => (
      blob.type === "normal"
      && !blob.isSecret
      && !blob.frozen
      && !blob.frozenVoid
      && !blob.inactive
      && !blob.enteringFromTop
      && blob.spawnAge >= 0.95
      && blob.popTimer === null
      && blob.powerUp === null
      && !occupiedColors.has(blob.color)
    ));
    if (candidates.length) {
      const target = candidates[Math.floor(Math.random() * candidates.length)];
      target.powerUp = { type: powerUpType };
      state.powerUpSpawnSequence++;
      playSfx("bugFlap", 0.8);
    }
    state.powerUpSpawnTimer = isLevel32MaxChaosLayer()
      ? 4.5 + Math.random() * 3
      : (isLevel33ControlledEndgameLayer() ? 6 + Math.random() * 3.5 : 7 + Math.random() * 5);
  }

  function pearlColorKey(color) {
    return color?.name || color?.fill || color?.dark || "";
  }

  function isPearlTarget(drop) {
    return drop.type === "normal"
      && !drop.isSecret
      && !drop.frozen
      && !drop.frozenVoid
      && !drop.inactive
      && !drop.enteringFromTop
      && !drop.pendingExplosion
      && !drop.exploding;
  }

  function mostPopulousPearlColor() {
    const counts = new Map();
    let targetColor = null;
    let highestCount = 0;
    for (const drop of state.blobs) {
      if (!isPearlTarget(drop)) continue;
      const key = pearlColorKey(drop.color);
      if (!key) continue;
      const count = (counts.get(key) || 0) + Math.max(1, Math.round(drop.mergeCount || 1));
      counts.set(key, count);
      if (count > highestCount) {
        highestCount = count;
        targetColor = drop.color;
      }
    }
    return targetColor;
  }

  function emitPearlWhiteFx(x, y, radius) {
    const passes = [
      { count: 16, baseSpeed: 1.1, speedRange: 2.2, baseSize: 3.2, sizeRange: 3.8, life: 0.68 },
      { count: 22, baseSpeed: 3.2, speedRange: 3.8, baseSize: 1.8, sizeRange: 2.8, life: 0.52 },
    ];
    for (let passIndex = 0; passIndex < passes.length; passIndex++) {
      const pass = passes[passIndex];
      for (let index = 0; index < pass.count; index++) {
        const angle = index / pass.count * Math.PI * 2 + Math.random() * 0.18 + passIndex * 0.11;
        const speed = pass.baseSpeed + Math.random() * pass.speedRange;
        state.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: pass.baseSize + Math.random() * pass.sizeRange,
          color: passIndex === 0 ? pearlWhiteColor.glow : "#ffffff",
          life: pass.life + Math.random() * 0.22,
        });
      }
    }
    createExplosionWave(x, y, 3.2, radius * 1.75, "normal");
    playSfx("white");
    state.shake = Math.max(state.shake, 4);
  }

  function beginPearlHarmonizer(blob) {
    const radius = standardBlobRadius();
    const pearl = new Blob(blob.x, blob.y, radius, pearlWhiteColor, state.nextId++, false, "pearl");
    pearl.vx = blob.vx * 0.18;
    pearl.vy = Math.min(-0.35, blob.vy * 0.12);
    pearl.spawnAge = 0;
    pearl.isPearlHarmonizer = true;
    pearl.pearlTimer = Math.max(2.4, Math.min(4, getPopTimerDuration() * 0.72));
    pearl.deformTimer = 0.3;
    pearl.squish = 0.16;
    state.blobs.push(pearl);
    state.activePearlHarmonizer = {
      phase: "waiting",
      pearlId: pearl.id,
      x: pearl.x,
      y: pearl.y,
      duration: pearl.pearlTimer,
      totalDuration: pearl.pearlTimer,
      age: 0,
      targetColor: null,
      targetColorKey: "",
    };
  }

  function triggerPearlHarmonizer(pearlState) {
    const pearl = state.blobs.find((drop) => drop.id === pearlState.pearlId);
    if (!pearl) {
      state.activePearlHarmonizer = null;
      return;
    }
    const targetColor = mostPopulousPearlColor();
    pearlState.x = pearl.x;
    pearlState.y = pearl.y;
    pearlState.phase = "pulling";
    pearlState.duration = 3.6;
    pearlState.totalDuration = 3.6;
    pearlState.age = 0;
    pearlState.targetColor = targetColor;
    pearlState.targetColorKey = pearlColorKey(targetColor);
    pearlState.fxDuration = 0.78;
    pearlState.flash = 1;
    if (pearl.id === state.controlledId) {
      state.controlledId = null;
      state.pointer.active = false;
    }
    state.selected.delete(pearl.id);
    state.blobs = state.blobs.filter((drop) => drop.id !== pearl.id);
    emitPearlWhiteFx(pearlState.x, pearlState.y, pearl.r);
    addFloatingScore(pearlText(), pearlState.x, pearlState.y - pearl.r * 0.7, 18, 0.9);
    if (!targetColor) state.activePearlHarmonizer = null;
  }


  function activateAttachedPowerUp(blob) {
    const powerUpType = blob.powerUp?.type;
    if (![PowerUpType.BonusScore, PowerUpType.Painter, PowerUpType.Bomb, PowerUpType.VoidFreezer, PowerUpType.MonoDeColor, PowerUpType.Tornado, PowerUpType.PearlWhite].includes(powerUpType)) return 0;
    blob.powerUp = null;
    let effectValue = 0;
    if (powerUpType === PowerUpType.BonusScore) {
      effectValue = liquaReferenceActive("USE_LIQUA_SCORE")
        ? liquaReference.getScoreBonus(blobGroupCount(blob))
        : 3 * blob.mergeCount;
      awardPoints(effectValue, { goalPoints: effectValue, x: blob.x, y: blob.y, color: 'rgba(255,238,94,0.98)' });
      addFloatingScore(bonusScoreText(effectValue), blob.x, blob.y - blob.r * 0.7, 20, 1.15);
      playSfx("bonus");
    } else if (powerUpType === PowerUpType.Painter) {
      const ownerColor = blob.color;
      const radius = blob.r * (isLevel32MaxChaosLayer() ? 3.45 : (isLevel33ControlledEndgameLayer() ? 3.2 : 3));
      const targets = state.blobs.filter((drop) => (
        drop.id !== blob.id
        && drop.type === "normal"
        && !drop.isSecret
        && !drop.frozen
        && !drop.frozenVoid
        && !drop.inactive
        && !drop.enteringFromTop
        && drop.popTimer === null
        && Math.hypot(drop.x - blob.x, drop.y - blob.y) <= radius
      ));
      for (const drop of targets) {
        drop.color = ownerColor;
        drop.colorFlash = 1;
      }
      effectValue = targets.length;
      addFloatingScore(paintScoreText(effectValue), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("painter");
    } else if (powerUpType === PowerUpType.Bomb) {
      const radius = blob.r * (isLevel32MaxChaosLayer() ? 3.7 : (isLevel33ControlledEndgameLayer() ? 3.35 : 3.2));
      const frozenTargets = state.blobs.filter((drop) => (
        drop.id !== blob.id
        && drop.frozenVoid
        && !drop.inactive
        && Math.hypot(drop.x - blob.x, drop.y - blob.y) <= radius
      ));
      const targets = state.blobs
        .filter((drop) => (
          drop.id !== blob.id
          && drop.type === "normal"
          && !drop.inactive
          && !drop.frozen
          && !drop.frozenVoid
          && !drop.enteringFromTop
          && Math.hypot(drop.x - blob.x, drop.y - blob.y) <= radius
        ))
        .sort((left, right) => left.r - right.r);
      const removedIds = new Set(frozenTargets.map((drop) => drop.id));
      for (const drop of targets) {
        const dx = drop.x - blob.x;
        const dy = drop.y - blob.y;
        const distance = Math.hypot(dx, dy) || 1;
        const pressure = Math.max(0, 1 - distance / radius);
        const impulse = 0.8 + pressure * 2.6;
        removedIds.add(drop.id);
        drop.vx += dx / distance * impulse;
        drop.vy += dy / distance * impulse;
        drop.deformTimer = Math.max(drop.deformTimer || 0, 0.25);
        drop.squish = Math.max(drop.squish, 0.12 + pressure * 0.12);
        for (let p = 0; p < 8; p++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 3.2;
          state.particles.push({
            x: drop.x,
            y: drop.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            r: 3 + Math.random() * 4,
            color: drop.color?.fill || "#ffffff",
            life: 0.52 + Math.random() * 0.32,
          });
        }
      }
      for (const drop of frozenTargets) {
        for (let p = 0; p < 12; p++) {
          const angle = Math.random() * Math.PI * 2;
          state.particles.push({
            x: drop.x,
            y: drop.y,
            vx: Math.cos(angle) * (2 + Math.random() * 3),
            vy: Math.sin(angle) * (2 + Math.random() * 3),
            r: 3 + Math.random() * 4,
            color: "#9fdcff",
            life: 0.55 + Math.random() * 0.35,
          });
        }
      }
      if (removedIds.size) {
        const removedDropCount = state.blobs.reduce((total, drop) => (
          removedIds.has(drop.id) ? total + blobTotalDrops(drop) : total
        ), 0);
        state.blobs = state.blobs.filter((drop) => !removedIds.has(drop.id));
        awardPoints(removedDropCount, { goalPoints: removedDropCount, x: blob.x, y: blob.y, color: 'rgba(255,132,92,0.98)' });
      }
      effectValue = targets.length + frozenTargets.length;
      createExplosionWave(blob.x, blob.y, 7, radius, "bomb");
      addFloatingScore(blastScoreText(effectValue), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("bomb");
      state.shake = Math.max(state.shake, 14);
    } else if (powerUpType === PowerUpType.VoidFreezer) {
      const targetCount = (isLevel32MaxChaosLayer() ? 6 : (isLevel31EndgameVariation() ? 5 : 4)) + Math.floor(Math.random() * 3);
      const candidates = state.blobs.filter((drop) => (
        drop.id !== blob.id
        && drop.id !== state.controlledId
        && drop.type === "normal"
        && !drop.isSecret
        && !drop.frozen
        && !drop.frozenVoid
        && !drop.inactive
        && !drop.enteringFromTop
        && drop.mergeCount <= 3
        && drop.popTimer === null
      ));
      for (let index = candidates.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
      }
      const targets = candidates.slice(0, targetCount);
      for (const drop of targets) {
        drop.powerUp = null;
        drop.frozen = true;
        drop.frozenVoid = true;
        drop.state = "frozenVoid";
        drop.mergeAssistTimer = 0;
        drop.colorFlash = 0;
        drop.vx *= 0.25;
        drop.vy *= 0.25;
      }
      effectValue = targets.length;
      createExplosionWave(blob.x, blob.y, isLevel32MaxChaosLayer() ? 5.8 : (isLevel31EndgameVariation() ? 5.2 : 4.5), blob.r * (isLevel32MaxChaosLayer() ? 5.2 : (isLevel31EndgameVariation() ? 4.8 : 4.2)), "normal");
      addFloatingScore(voidScoreText(effectValue), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("black");
      state.shake = Math.max(state.shake, 5);
    } else if (powerUpType === PowerUpType.Tornado) {
      const focus = isLevel29TornadoFocus();
      const endgame = isLevel31EndgameVariation();
      const maxChaos = isLevel32MaxChaosLayer();
      const controlled = isLevel33ControlledEndgameLayer();
      const radius = blob.r * (focus ? 5.4 : (maxChaos ? 5 : (controlled ? 4.3 : (endgame ? 4.6 : 4))));
      const duration = focus ? 5.2 : (maxChaos ? 5.1 : (controlled ? 4.4 : (endgame ? 4.8 : 4)));
      const strength = (focus ? 1.65 : (maxChaos ? 1.35 : (controlled ? 1.1 : (endgame ? 1.2 : 1)))) * 7.5;
      beginTornadoField(blob, radius, duration, strength);
      effectValue = 0;
      createExplosionWave(W / 2, H * 0.5, 4.8, tornadoFieldRadius(radius) * 0.72, "spiral");
      addFloatingScore(tornadoText(), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("tornado");
      state.shake = Math.max(state.shake, 5);
    } else if (powerUpType === PowerUpType.PearlWhite) {
      beginPearlHarmonizer(blob);
      effectValue = 0;
      createExplosionWave(blob.x, blob.y, 2.4, standardBlobRadius() * 1.5, "normal");
      addFloatingScore(pearlText(), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("white");
      state.shake = Math.max(state.shake, 3);
    } else {
      state.monoEffectActive = true;
      state.monoEffectTimer = isLevel32MaxChaosLayer() ? 7 : (isLevel33ControlledEndgameLayer() ? 6.4 : 6);
      const targets = state.blobs.filter((drop) => (
        drop.type === "normal"
        && !drop.isSecret
        && !drop.frozenVoid
        && !drop.inactive
      ));
      for (const drop of targets) drop.isMono = true;
      effectValue = targets.length;
      addFloatingScore(monoScoreText(effectValue), blob.x, blob.y - blob.r * 0.7, 19, 1.05);
      playSfx("black");
      state.shake = Math.max(state.shake, 4);
    }
    state.powerUpFlights.push({
      x: blob.x + blob.r * 0.22,
      y: blob.y - blob.r * 0.18,
      vx: 1.2 + Math.random() * 0.8,
      vy: -1.8 - Math.random() * 0.9,
      life: 0.9,
      blink: powerUpType === PowerUpType.Painter ? 2 : 0,
      type: powerUpType,
    });
    completePowerUpIntroIfNeeded(powerUpType);
    return effectValue;
  }

  function updateMonoDeColor(dt) {
    if (!state.monoEffectActive) return;
    state.monoEffectTimer = Math.max(0, state.monoEffectTimer - dt);
    for (const drop of state.blobs) {
      drop.isMono = drop.type === "normal" && !drop.isSecret && !drop.frozenVoid && !drop.inactive;
    }
    if (state.monoEffectTimer > 0) return;
    state.monoEffectActive = false;
    for (const drop of state.blobs) drop.isMono = false;
  }

  function updateTornado(dt) {
    const tornado = state.activeTornado;
    if (!tornado) return;
    tornado.duration -= dt;
    tornado.age += dt;
    const totalDuration = Math.max(0.1, tornado.totalDuration || 4);
    const life = Math.max(0, Math.min(1, tornado.duration / totalDuration));
    const pulse = 0.88 + Math.sin(tornado.age * 8.5) * 0.12;
    for (const drop of state.blobs) {
      if (drop.inactive || drop.frozenVoid || drop.type !== "normal") continue;
      const dx = drop.x - tornado.x;
      const dy = drop.y - tornado.y;
      const dist = Math.hypot(dx, dy);
      if (dist > tornado.radius || dist <= 1) continue;
      const range = 1 - dist / tornado.radius;
      const force = range * tornado.strength * pulse;
      const swirl = 0.74 + range * 0.28;
      const inward = 0.24 + range * 0.18;
      drop.vx += (-dy / dist) * force * swirl;
      drop.vy += (dx / dist) * force * swirl;
      drop.vx += (-dx / dist) * force * inward;
      drop.vy += (-dy / dist) * force * inward;
      drop.vx += Math.sin(tornado.age * 2.4 + drop.id * 0.13) * force * 0.08;
      drop.vy += Math.cos(tornado.age * 2.1 + drop.id * 0.11) * force * 0.08;
      if (tornado.mergeAssist) drop.mergeAssistTimer = Math.max(drop.mergeAssistTimer || 0, 0.55 + life * 0.35);
      drop.deformTimer = Math.max(drop.deformTimer || 0, 0.18);
      drop.squish = Math.max(drop.squish, Math.min(0.42, force * 0.16));
      drop.phase += dt * 18 * force;
    }
    if (tornado.duration <= 0) state.activeTornado = null;
  }

  function updatePearlHarmonizer(dt) {
    const pearl = state.activePearlHarmonizer;
    if (!pearl) return;
    pearl.age += dt;
    if (pearl.phase === "waiting") {
      const pearlDrop = state.blobs.find((drop) => drop.id === pearl.pearlId);
      if (!pearlDrop) {
        state.activePearlHarmonizer = null;
        return;
      }
      pearl.x = pearlDrop.x;
      pearl.y = pearlDrop.y;
      pearl.duration = Math.max(0, pearl.duration - dt);
      pearlDrop.pearlTimer = pearl.duration;
      pearlDrop.deformTimer = Math.max(pearlDrop.deformTimer || 0, 0.08);
      pearlDrop.squish = Math.max(pearlDrop.squish || 0, 0.035 + Math.sin(pearl.age * 6) * 0.012);
      if (pearl.duration <= 0) triggerPearlHarmonizer(pearl);
      return;
    }

    pearl.duration = Math.max(0, pearl.duration - dt);
    pearl.flash = Math.max(0, 1 - pearl.age / Math.max(0.1, pearl.fxDuration || 0.78));
    const targetKey = pearl.targetColorKey;
    const life = Math.max(0, Math.min(1, pearl.duration / Math.max(0.1, pearl.totalDuration)));
    for (const drop of state.blobs) {
      if (!isPearlTarget(drop) || pearlColorKey(drop.color) !== targetKey) continue;
      const dx = pearl.x - drop.x;
      const dy = pearl.y - drop.y;
      const distance = Math.hypot(dx, dy);
      if (distance <= 3) continue;
      const desiredSpeed = Math.min(5.8, 1.7 + distance * 0.018);
      const desiredVx = dx / distance * desiredSpeed;
      const desiredVy = dy / distance * desiredSpeed;
      const steering = Math.min(0.2, dt * (7.5 + life * 2));
      drop.vx += (desiredVx - drop.vx) * steering;
      drop.vy += (desiredVy - drop.vy) * steering;
      drop.mergeAssistTimer = Math.max(drop.mergeAssistTimer || 0, 0.34);
      drop.deformTimer = Math.max(drop.deformTimer || 0, 0.16);
      drop.squish = Math.max(drop.squish || 0, Math.min(0.2, desiredSpeed * 0.022));
    }
    if (pearl.duration <= 0) state.activePearlHarmonizer = null;
  }

  function drawTornadoField() {
    const tornado = state.activeTornado;
    if (!tornado) return;
    const life = Math.max(0, Math.min(1, tornado.duration / 4));
    const time = performance.now() / 1000;
    ctx.save();
    drawFxAtlasFrame("cau_016_0.png", tornado.age, 0.78, tornado.x, tornado.y, tornado.radius * 1.72, {
      alpha: 0.18 + life * 0.34,
      rotation: tornado.age * 0.32,
      scaleY: 0.86,
      loop: true,
    });
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.18 + life * 0.28;
    ctx.strokeStyle = "rgba(180,245,255,0.9)";
    ctx.lineWidth = 4;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const p = i / 96;
        const a = p * Math.PI * 5.2 + time * 5.5 + arm * Math.PI * 2 / 3;
        const r = tornado.radius * p;
        const x = tornado.x + Math.cos(a) * r;
        const y = tornado.y + Math.sin(a) * r * 0.72;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const pulse = Math.sin(time * 9) * 0.08 + 0.92;
    ctx.globalAlpha = life * 0.26;
    ctx.fillStyle = "rgba(130,220,255,0.44)";
    ctx.beginPath();
    ctx.arc(tornado.x, tornado.y, tornado.radius * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPearlHarmonizerField() {
    const pearl = state.activePearlHarmonizer;
    if (!pearl) return;
    const life = Math.max(0, Math.min(1, pearl.duration / Math.max(0.1, pearl.totalDuration)));
    const star = originalImages["star_white.png"];
    const time = performance.now() / 1000;
    const radius = standardBlobRadius();
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    if (pearl.phase === "waiting") {
      ctx.globalAlpha = 0.3 + Math.sin(time * 4.8) * 0.05;
      ctx.strokeStyle = "rgba(255,255,240,0.92)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pearl.x, pearl.y, radius * 1.08, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * life);
      ctx.stroke();
      if (star?.complete && star.naturalWidth) {
        const size = radius * (0.3 + Math.sin(time * 5.4) * 0.04);
        ctx.globalAlpha = 0.42 + Math.sin(time * 4.2) * 0.08;
        ctx.drawImage(star, pearl.x - size / 2, pearl.y - size / 2, size, size);
      }
    } else {
      const flash = Math.max(0, pearl.flash || 0);
      if (flash > 0) {
        const flashRadius = radius * (0.42 + (1 - flash) * 2.5);
        const gradient = ctx.createRadialGradient(pearl.x, pearl.y, 0, pearl.x, pearl.y, flashRadius);
        gradient.addColorStop(0, `rgba(255,255,250,${0.88 * flash})`);
        gradient.addColorStop(0.3, `rgba(255,252,220,${0.46 * flash})`);
        gradient.addColorStop(1, "rgba(255,255,240,0)");
        ctx.globalAlpha = 1;
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(pearl.x, pearl.y, flashRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      if (star?.complete && star.naturalWidth) {
        const passes = [
          { delay: 0, duration: 0.54, count: 10, distance: 2.05, rotation: 0.55, size: 0.42 },
          { delay: 0.12, duration: 0.62, count: 16, distance: 2.85, rotation: -0.42, size: 0.3 },
        ];
        for (const pass of passes) {
          const progress = Math.max(0, Math.min(1, (pearl.age - pass.delay) / pass.duration));
          if (pearl.age < pass.delay || progress >= 1) continue;
          const alpha = Math.sin(progress * Math.PI) * 0.88;
          const distance = radius * (0.12 + progress * pass.distance);
          for (let index = 0; index < pass.count; index++) {
            const angle = index / pass.count * Math.PI * 2 + progress * pass.rotation;
            const size = radius * pass.size * (1 - progress * 0.45);
            const x = pearl.x + Math.cos(angle) * distance;
            const y = pearl.y + Math.sin(angle) * distance;
            ctx.globalAlpha = alpha;
            ctx.drawImage(star, x - size / 2, y - size / 2, size, size);
          }
        }
      }
    }
    ctx.restore();
  }

  function updatePowerUpFlights(dt) {
    let writeIndex = 0;
    for (const bug of state.powerUpFlights) {
      bug.life -= dt;
      bug.x += bug.vx * dt * 60;
      bug.y += bug.vy * dt * 60;
      bug.vx *= 0.985;
      bug.vy -= 0.01;
      if (bug.life > 0) state.powerUpFlights[writeIndex++] = bug;
    }
    state.powerUpFlights.length = writeIndex;
  }

  function updatePaintMergeAssist(dt) {
    for (const blob of state.blobs) {
      blob.mergeAssistTimer = Math.max(0, (blob.mergeAssistTimer || 0) - dt);
    }
    for (let i = 0; i < state.blobs.length; i++) {
      for (let j = i + 1; j < state.blobs.length; j++) {
        const a = state.blobs[i];
        const b = state.blobs[j];
        if (a.mergeAssistTimer <= 0 && b.mergeAssistTimer <= 0) continue;
        if (a.type !== "normal" || b.type !== "normal" || a.isSecret || b.isSecret || a.frozenVoid || b.frozenVoid || !sameBlobColor(a, b)) continue;
        if (a.popTimer !== null || b.popTimer !== null) continue;
        if (wouldExceedMergeLimit(a, b)) {
          a.mergeAssistTimer = 0;
          b.mergeAssistTimer = 0;
          continue;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const target = blobCollisionRadius(a) + blobCollisionRadius(b);
        if (distance > Math.min(240, target * 3.2)) continue;
        const nx = dx / distance;
        const ny = dy / distance;
        const gap = Math.max(0, distance - target * 0.92);
        const pull = Math.min(0.085, 0.018 + gap * 0.0012);
        a.vx += nx * pull;
        a.vy += ny * pull;
        b.vx -= nx * pull;
        b.vy -= ny * pull;
        if (distance < target * 1.28) {
          const approach = Math.max(0, 1 - (distance - target) / (target * 0.28));
          a.deformTimer = Math.max(a.deformTimer || 0, 0.12);
          b.deformTimer = Math.max(b.deformTimer || 0, 0.12);
          a.squish = Math.max(a.squish, 0.05 + approach * 0.09);
          b.squish = Math.max(b.squish, 0.05 + approach * 0.09);
          setBlobContact(a, Math.atan2(ny, nx), approach * 0.06, 0.9);
          setBlobContact(b, Math.atan2(-ny, -nx), approach * 0.06, 0.9);
        }
      }
    }
  }

  function chooseBlobEscapeDirection(blob, minX, maxX) {
    let leftPressure = blob.x - blob.r < minX + 12 ? 4 : 0;
    let rightPressure = blob.x + blob.r > maxX - 12 ? 4 : 0;
    for (const other of state.blobs) {
      if (other.id === blob.id) continue;
      const dy = Math.abs(other.y - blob.y);
      const influence = blob.r + other.r;
      if (dy > influence * 1.25) continue;
      const dx = other.x - blob.x;
      const weight = Math.max(0, 1 - Math.abs(dx) / (influence * 1.6));
      if (dx < 0) leftPressure += weight;
      else rightPressure += weight;
    }
    if (Math.abs(leftPressure - rightPressure) < 0.15) return blob.escapeBias;
    return leftPressure < rightPressure ? -1 : 1;
  }

  function ensureEducationLiquidBlob(blob) {
    if (!Number.isFinite(blob.spawnAge)) blob.spawnAge = 1;
    if (!Number.isFinite(blob.squish)) blob.squish = 0;
    if (!Number.isFinite(blob.deformTimer)) blob.deformTimer = 0;
    if (!Number.isFinite(blob.contactAngle)) blob.contactAngle = 0;
    if (!Number.isFinite(blob.contactStrength)) blob.contactStrength = 0;
    if (!Array.isArray(blob.contactPatches)) blob.contactPatches = [];
    if (!Number.isFinite(blob.phase)) blob.phase = Math.random() * Math.PI * 2;
    if (!Number.isFinite(blob.vx)) blob.vx = 0;
    if (!Number.isFinite(blob.vy)) blob.vy = 0;
    if (!Number.isFinite(blob.lastFlowX)) blob.lastFlowX = blob.x;
    if (!Number.isFinite(blob.lastFlowY)) blob.lastFlowY = blob.y;
    if (!Number.isFinite(blob.stallTime)) blob.stallTime = 0;
    if (!Number.isFinite(blob.escapeBias)) blob.escapeBias = Math.random() < 0.5 ? -1 : 1;
    if (!Number.isFinite(blob.mergeCount)) blob.mergeCount = 1;
    if (!Number.isFinite(blob.settleFrames)) blob.settleFrames = 0;
    if (!Number.isFinite(blob.innerCompression)) blob.innerCompression = 0;
    if (!Number.isFinite(blob.colorFlash)) blob.colorFlash = 0;
    if (blob.enteringFromTop === undefined) blob.enteringFromTop = false;
    if (!Number.isFinite(blob.entryLastY)) blob.entryLastY = blob.y;
    if (!Number.isFinite(blob.entryStallTime)) blob.entryStallTime = 0;
    if (blob.pendingExplosion === undefined) blob.pendingExplosion = false;
    if (blob.exploding === undefined) blob.exploding = false;
    if (blob.popTimer === undefined) blob.popTimer = null;
    if (!blob.type) blob.type = "normal";
    if (blob.isSecret === undefined) blob.isSecret = false;
    if (typeof blob.softPointAt !== "function") Object.setPrototypeOf(blob, Blob.prototype);
    if (!Array.isArray(blob.softNodes)) blob.softNodes = [];
    blob.setSoftNodeCount(NEW_DROP_PHYSICS.softPoints);
  }

  function drawEducationLiquidDrop(blob, options = {}) {
    ensureEducationLiquidBlob(blob);
    drawBlob(blob, options);
  }

  function stepEducationLiquidDrops(blobs, pointer, controlledId, dt, bounds) {
    const { minX, maxX, minY, maxY } = bounds;
    const physicsNow = performance.now();
    for (const blob of blobs) {
      ensureEducationLiquidBlob(blob);
      blob.sleepFrameX = blob.x;
      blob.sleepFrameY = blob.y;
      blob.wasSleepingAtFrameStart = (blob.settleFrames || 0) >= 5;
      blob.spawnAge = Math.min(1, blob.spawnAge + dt * 1.35);
      const controlled = blob.id === controlledId && pointer.active;
      if (controlled) {
        const dx = pointer.x - blob.x;
        const dy = pointer.y - blob.y;
        blob.vx += dx * 0.04;
        blob.vy += dy * 0.04;
        blob.deformTimer = Math.max(blob.deformTimer || 0, 0.42);
        blob.squish = Math.max(blob.squish, Math.min(ACTIVE_SQUISH_LIMIT, 0.055 + Math.hypot(dx, dy) * 0.0044));
      }
      if (NEW_DROP_PHYSICS.slide < 1.5) blob.vx += Math.sin(physicsNow / 2600 + blob.phase) * 0.0015;
      const gravityFrameScale = Math.max(0.25, Math.min(2, dt * 60));
      const settledGravityScale = !controlled && (blob.settleFrames || 0) >= 1 ? 0 : 1;
      blob.vy += (blob.spawnAge < 1 ? DROP_ENTRY_GRAVITY : DROP_GRAVITY) * gravityResponse() * gravityFrameScale * settledGravityScale;
      blob.vx *= controlled ? 0.86 : 0.995;
      blob.vy *= controlled ? 0.86 : 0.995;
      const maxHorizontalSpeed = controlled ? 8.8 : 3.2;
      const maxDownSpeed = controlled ? 8.8 : 4;
      blob.vx = Math.max(-maxHorizontalSpeed, Math.min(maxHorizontalSpeed, blob.vx));
      blob.vy = Math.max(controlled ? -8.8 : -2.2, Math.min(maxDownSpeed, blob.vy));
      const moveFactor = controlled ? 1.04 : 1;
      blob.x += blob.vx * dt * 60 * moveFactor;
      blob.y += blob.vy * dt * 60 * moveFactor;
      blob.deformTimer = Math.max(0, (blob.deformTimer || 0) - dt * (controlled ? 0.52 : 1.85));
      blob.squish *= controlled ? 0.92 : 0.52;
      if (!controlled) blob.squish = Math.min(blob.squish, PASSIVE_SQUISH_LIMIT);
      blob.colorFlash *= 0.88;
      if (blob.squish < 0.003) blob.squish = 0;
      blob.contactStrength *= 0.72;
      if (blob.contactStrength < 0.003) blob.contactStrength = 0;
      blob.contactPatches = [];
      blob.innerCompression = Math.max(0, (blob.innerCompression || 0) * Math.pow(0.78, dt * 60) - dt * 0.04);
      if ((blob.mergeGrowthDuration || 0) > 0) {
        blob.mergeGrowthAge = Math.min(blob.mergeGrowthDuration, (blob.mergeGrowthAge || 0) + dt);
        if (blob.mergeGrowthAge >= blob.mergeGrowthDuration) {
          blob.mergeGrowthDuration = 0;
          blob.mergeVisualFromRadius = blob.r;
        }
      }
      blob.phase += dt * 2.3;

      const wallCompression = controlled ? 0.1 : 0.025;
      const wallRadius = blob.r * (1 - wallCompression);
      if (blob.x - wallRadius < minX) {
        blob.x = minX + wallRadius;
        if (blob.vx < 0) blob.vx = -blob.vx * 0.18;
        blob.vy *= 0.82;
        if (controlled) { blob.deformTimer = Math.max(blob.deformTimer || 0, 0.16); blob.squish = Math.max(blob.squish, 0.16); }
        addBlobContact(blob, Math.PI, wallCompression, controlled);
      }
      if (blob.x + wallRadius > maxX) {
        blob.x = maxX - wallRadius;
        if (blob.vx > 0) blob.vx = -blob.vx * 0.18;
        blob.vy *= 0.82;
        if (controlled) { blob.deformTimer = Math.max(blob.deformTimer || 0, 0.16); blob.squish = Math.max(blob.squish, 0.16); }
        addBlobContact(blob, 0, wallCompression, controlled);
      }
      if (blob.y - wallRadius < minY) {
        blob.y = minY + wallRadius;
        if (blob.vy < 0) blob.vy = -blob.vy * 0.18;
        blob.vx *= 0.82;
        if (controlled) { blob.deformTimer = Math.max(blob.deformTimer || 0, 0.16); blob.squish = Math.max(blob.squish, 0.16); }
        addBlobContact(blob, -Math.PI / 2, wallCompression, controlled);
      }
      if (blob.y + wallRadius > maxY) {
        blob.y = maxY - wallRadius;
        if (blob.vy > 0) blob.vy = -blob.vy * 0.22;
        blob.vx *= 0.78;
        if (controlled) { blob.deformTimer = Math.max(blob.deformTimer || 0, 0.18); blob.squish = Math.max(blob.squish, 0.2); }
        addBlobContact(blob, Math.PI / 2, wallCompression, controlled);
      }
    }
  }

  function resolveEducationLiquidContacts(blobs, pointer, controlledId, dt, bounds) {
    const { minX, maxX, minY, maxY } = bounds;
    for (const blob of blobs) ensureEducationLiquidBlob(blob);
    const previousBlobs = state.blobs;
    const previousControlledId = state.controlledId;
    const previousPointer = { x: state.pointer.x, y: state.pointer.y, active: state.pointer.active };
    state.blobs = blobs;
    state.controlledId = controlledId;
    state.pointer.x = pointer.x;
    state.pointer.y = pointer.y;
    state.pointer.active = pointer.active;
    try {
      for (let i = 0; i < blobs.length; i++) {
        for (let j = i + 1; j < blobs.length; j++) {
          const a = blobs[i];
          const b = blobs[j];
          const target = blobCollisionRadius(a) + blobCollisionRadius(b);
          if (Math.hypot(b.x - a.x, b.y - a.y) < target) separateBlobPair(a, b);
        }
      }
      const solverPasses = lowPerformanceMode ? 3 : 4;
      const solverPush = lowPerformanceMode ? 0.72 : 0.65;
      const pairGeometryCache = new Map();
      const pairNeighborhood = createContactNeighborhood(blobs, pairGeometryCache, Math.max(1.001, NEW_DROP_PHYSICS.spacing));
      for (let pass = 0; pass < solverPasses; pass++) {
        visitContactPairs(blobs, pairNeighborhood, (a, b) => separateBlobPair(a, b, 1, solverPush, pairGeometryCache));
      }
      applyPassiveWeightDeformation(blobs, maxY);
      for (const blob of blobs) {
        const controlledSoftBody = blob.id === controlledId && pointer.active;
        const squeezeT = NEW_DROP_PHYSICS.squeeze / 1.8;
        const visualContactScale = 0.22 + (2.4 - 0.22) * squeezeT;
        const passageWidth = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeezeThrough || 0)) * 0.48;
        const contactWidth = 0.52 + (0.82 - 0.52) * squeezeT + passageWidth;
        const sleepingSoftBody = !controlledSoftBody && (blob.settleFrames || 0) >= 5;
        if (!sleepingSoftBody) {
          for (const patch of blob.contactPatches || []) {
            const scale = patch.visual ? visualContactScale : 0.9;
            blob.dentSoftBody(
              Math.cos(patch.angle),
              Math.sin(patch.angle),
              patch.strength * scale,
              Math.min(patch.width || 0.82, contactWidth),
            );
          }
          if (controlledSoftBody) {
            const dx = pointer.x - blob.x;
            const dy = pointer.y - blob.y;
            const dragDistance = Math.hypot(dx, dy);
            const speed = Math.hypot(blob.vx, blob.vy);
            blob.dentSoftBody(-dx, -dy, Math.min(0.44, dragDistance / 360) * NEW_DROP_PHYSICS.squeeze, 0.82 + passageWidth * 0.7);
            if (speed > 0.2) blob.dentSoftBody(blob.vx, blob.vy, Math.min(1.45, speed / 8.8) * NEW_DROP_PHYSICS.speedWarp * 0.72, 1.02 + passageWidth * 0.42);
          }
          blob.updateSoftBody(dt);
        } else {
          for (const node of blob.softNodes || []) node.velocity = 0;
        }
        if (blob.contactPatches?.length >= 3) {
          blob.vx *= 0.92;
          blob.vy *= blob.vy > 0 ? 1.012 : 0.9;
          blob.squish *= 0.72;
        }
        const controlled = blob.id === controlledId && pointer.active;
        const aboveRestingZone = blob.y + blob.r < maxY - 10;
        const actualMovement = Math.hypot(blob.x - blob.lastFlowX, blob.y - blob.lastFlowY);
        blob.lastFlowX = blob.x;
        blob.lastFlowY = blob.y;
        if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && aboveRestingZone && blob.contactPatches?.length >= 1) {
          const heightPressure = Math.max(0, Math.min(1, (maxY - blob.y) / Math.max(1, maxY - minY)));
          const contactLoad = Math.min(4, blob.contactPatches.length);
          blob.vy = Math.max(blob.vy, 0.3 + contactLoad * 0.06);
          blob.vy += 0.052 + heightPressure * 0.045 + contactLoad * 0.024;
          if (blob.contactPatches.length >= 2) blob.vx += blob.escapeBias * (0.014 + contactLoad * 0.01);
        }
        if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && aboveRestingZone && blob.contactPatches?.length >= 2) {
          const heightPressure = Math.max(0, Math.min(1, (maxY - blob.y) / Math.max(1, maxY - minY)));
          blob.vy += 0.04 + heightPressure * 0.032;
        }
        if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && aboveRestingZone && actualMovement < 0.34) {
          blob.stallTime += dt;
          if (blob.stallTime > 0.14) {
            const release = Math.min(1, (blob.stallTime - 0.14) / 0.48);
            if (blob.stallTime < 0.22) blob.escapeBias = chooseBlobEscapeDirection(blob, minX, maxX);
            blob.vx += blob.escapeBias * (0.04 + 0.075 * release);
            blob.vy = Math.max(blob.vy, 0.34 + 0.34 * release);
          }
          if (blob.stallTime > 1.35) {
            blob.escapeBias = -chooseBlobEscapeDirection(blob, minX, maxX);
            blob.stallTime = 0.4;
          }
        } else {
          blob.stallTime = Math.max(0, blob.stallTime - dt * 3);
        }
      }
      // Soft nodes have changed above: start a fresh cache, then reuse it
      // across position-only projection/sliding/stabilization.
      const projectionGeometryCache = new Map();
      projectDeformedBlobContacts(blobs, minX, maxX, minY, maxY, 6, projectionGeometryCache);
      for (const blob of blobs) applySlopeSliding(blob, maxY, dt);
      projectDeformedBlobContacts(blobs, minX, maxX, minY, maxY, 2, projectionGeometryCache);
      resolveCatastrophicBlobOverlaps(blobs);
      projectDeformedBlobContacts(blobs, minX, maxX, minY, maxY, 6, projectionGeometryCache);
      for (const blob of blobs) {
        const frameMotion = Math.hypot(blob.x - blob.sleepFrameX, blob.y - blob.sleepFrameY);
        const dynamicMotion = Math.hypot(blob.vx, blob.vy) > 0.35
          || blob.enteringFromTop
          || (pointer.active && blob.id === controlledId);
        if (frameMotion > 0.18 && dynamicMotion) blob.settleFrames = 0;
        blob.wasSleepingAtFrameStart = false;
      }
      stabilizeSettledBlobMotion(blobs, maxY, projectionGeometryCache);
    } finally {
      state.blobs = previousBlobs;
      state.controlledId = previousControlledId;
      state.pointer.x = previousPointer.x;
      state.pointer.y = previousPointer.y;
      state.pointer.active = previousPointer.active;
    }
  }

  function physics(dt) {
    const minX = safeArea.left + 8;
    const maxX = W - safeArea.right - 4;
    const minY = safeArea.top + 10;
    const maxY = H - safeArea.bottom - 4;
    const targetScore = getTargetScore();
    const flowScale = levelConfig[state.level]?.ipaFlowScale || 1;
    const physicsNow = performance.now();
    state.elapsedTime += dt;
    if (state.ipaComboTimer > 0) state.ipaComboTimer = Math.max(0, state.ipaComboTimer - dt);
    if (state.campaignComboTimer > 0) {
      state.campaignComboTimer = Math.max(0, state.campaignComboTimer - dt);
      if (state.campaignComboTimer === 0) state.campaignComboCount = 0;
    }
    if (isIpaKeepUp()) {
      state.toadieProgress = Math.max(0, state.toadieProgress - dt * 0.017);
      if (state.toadieProgress <= 0.22 && !state.toadieAlarmActive) {
        state.toadieAlarmActive = true;
        playSfx("alarm");
      } else if (state.toadieProgress >= 0.32) {
        state.toadieAlarmActive = false;
      }
      if (state.toadieProgress <= 0) {
        saveKeepUpBestScore();
        state.gameOver = true;
        state.gameOverReason = "SNAIL LOST";
        return;
      }
    }
    updateTutorial(dt);
    updatePowerUpIntro(dt);
    updateSecretDropIntro(dt);
    updateLevel2Helper(dt);
    updateLevel3Helper(dt);
    updateLevel4Helper(dt);
    updateLevel5Helper(dt);
    updateLevel6Helper(dt);
    updateLevel7Helper(dt);
    updateEndlessDifficulty(dt);
    updateAttachedPowerUps(dt);
    updatePowerUpFlights(dt);
    updateMonoDeColor(dt);
    updateTornado(dt);
    updatePearlHarmonizer(dt);
    updateSpiralWave(dt);
    updateFreeze(dt);
    const manualSpawnOnly = levelConfig[state.level]?.manualSpawnOnly === true;
    const canSpawnForTutorial = !manualSpawnOnly
      && !state.secretIntroActive
      && (!isTutorialLevel() || state.tutorialCanSpawn);
    const freezeFactor = state.freezeActive ? 0.25 : 1;
    if (state.freezeDropCooldownTimer > 0) state.freezeDropCooldownTimer = Math.max(0, state.freezeDropCooldownTimer - dt);
    if (state.cleanDropCooldownTimer > 0) state.cleanDropCooldownTimer = Math.max(0, state.cleanDropCooldownTimer - dt);
    updateDangerPressure(dt);
    updateEndlessShuffleHint();
    if (!state.powerUpIntroActive && !state.secretIntroActive && state.noSpacePressureActive && !isLevelComplete()) {
      if (state.dangerTimer === null) state.dangerTimer = 8;
    } else if (!state.noSpacePressureActive) {
      state.dangerTimer = null;
    }
    if (
      canSpawnForTutorial
      && !state.powerUpIntroActive
      && !state.powerUpIntroPending
      && !state.gameOver
      && !isLevelComplete()
      && state.blobs.length === 0
      && !campaignSpawnCycleConfig()
    ) {
      state.controlledId = null;
      state.selected.clear();
      state.spawnTimer = 0;
    }
    if (canSpawnForTutorial && !state.powerUpIntroActive && !isLevelComplete()) state.spawnTimer -= dt * freezeFactor;
    if (canSpawnForTutorial && !state.powerUpIntroActive && !isLevelComplete() && state.spawnTimer <= 0) {
      const spawnCycle = campaignSpawnCycleConfig();
      if (spawnCycle && state.spawnCyclePauseActive) {
        state.spawnCyclePauseActive = false;
        state.spawnBatchRemaining = randomCampaignBatchSize(spawnCycle);
      }
      const spawned = trySpawnFallingBlob();
      if (spawned) {
        state.spawnBlockConfirmedByAttempt = false;
        state.blockedSpawnAttempts = 0;
        if (isDangerCleared()) {
          state.noSpacePressureActive = false;
          state.dangerTimer = null;
        }
      }
      const spawnDeferred = !spawned;
      const noSpacePressure = spawnDeferred && !hasEnteringDrop();
      if (noSpacePressure) {
        state.spawnBlockConfirmedByAttempt = true;
        state.blockedSpawnAttempts = Math.min(4, state.blockedSpawnAttempts + 1);
      }
      if (noSpacePressure && state.noSpacePressureActive && !isLevelComplete() && !levelConfig[state.level]?.noDanger) {
        if (state.dangerTimer === null) state.dangerTimer = 8;
        if (isTutorialLevel() && state.tutorialHasMerged) setTutorialStep("danger");
        if (isLevel2Challenge() && !state.level2DangerShown) {
          state.level2DangerShown = true;
          showLevel2Helper("MAKE SPACE FAST", 2.4);
        }
        if (isLevel3Special() && !state.level3DangerHintShown) {
          state.level3DangerHintShown = true;
          showLevel3Helper("MAKE SPACE FAST", 2.4);
        }
        if (isLevel4Advanced() && !state.level4DangerHintShown) {
          state.level4DangerHintShown = true;
          showLevel4Helper("USE WAVE OR MERGE FAST", 2.6);
        }
        if (isLevel5Final() && !state.level5DangerHintShown) {
          state.level5DangerHintShown = true;
          showLevel5Helper("CRITICAL SPACE", 2.4);
        }
        if (isLevel6Freeze() && !state.level6DangerHintShown) {
          state.level6DangerHintShown = true;
          showLevel6Helper("FREEZE OR WAVE TO SURVIVE", 2.6);
        }
        if (isLevel7Clean() && !state.level7DangerHintShown) {
          state.level7DangerHintShown = true;
          showLevel7Helper("CLEAN OR WAVE TO SURVIVE", 2.6);
        }
      } else if (!noSpacePressure && spawned && isDangerCleared()) {
        state.dangerTimer = null;
        state.noSpacePressureActive = false;
        state.spawnBlockConfirmedByAttempt = false;
        state.blockedSpawnAttempts = 0;
        state.overflowPressure = 0;
      }
      if (spawned && spawnCycle) {
        state.spawnBatchRemaining = Math.max(0, state.spawnBatchRemaining - 1);
        if (state.spawnBatchRemaining === 0) {
          state.spawnCyclePauseActive = true;
          state.spawnTimer = spawnCycle.pause;
        } else {
          state.spawnTimer = campaignBatchSpawnInterval();
        }
      } else if (spawnDeferred) {
        // Retry without consuming the batch; sustained blockage is handled by DANGER pressure.
        state.spawnTimer = Math.min(0.35, spawnCycle ? campaignBatchSpawnInterval() : currentSpawnInterval());
      } else {
        state.spawnTimer = currentSpawnInterval();
      }
    }
    for (const b of state.blobs) {
      if (b.pendingExplosion || b.exploding) continue;
      b.sleepFrameX = b.x;
      b.sleepFrameY = b.y;
      b.wasSleepingAtFrameStart = (b.settleFrames || 0) >= 5;
      b.spawnAge = Math.min(1, b.spawnAge + dt * 1.35);
      if (b.popTimer !== null) {
        b.popTimer -= dt;
        if (b.popTimer <= 0) {
          queueBlobExplosion(b);
          continue;
        }
      }
      if (b.maxMergeTextTimer > 0) b.maxMergeTextTimer = Math.max(0, b.maxMergeTextTimer - dt);
      if (b.maxMergeTextCooldown > 0) b.maxMergeTextCooldown = Math.max(0, b.maxMergeTextCooldown - dt);
      b.mergeBlockedTimer = Math.max(0, (b.mergeBlockedTimer || 0) - dt);
      if (b.id === state.controlledId && state.pointer.active) {
        const dx = state.pointer.x - b.x;
        const dy = state.pointer.y - b.y;
        b.vx += dx * 0.04;
        b.vy += dy * 0.04;
        b.deformTimer = Math.max(b.deformTimer || 0, 0.42);
        b.squish = Math.max(b.squish, Math.min(ACTIVE_SQUISH_LIMIT, 0.055 + Math.hypot(dx, dy) * 0.0044));
      }
      const controlledDrag = b.id === state.controlledId && state.pointer.active;
      const moveFactor = controlledDrag ? 1.04 : freezeFactor;
      if (NEW_DROP_PHYSICS.slide < 1.5) b.vx += Math.sin(physicsNow / 2600 + b.phase) * 0.0015 * freezeFactor;
      const gravityFrameScale = Math.max(0.25, Math.min(2, dt * 60));
      const settledGravityScale = !controlledDrag && (b.settleFrames || 0) >= 1 ? 0 : 1;
      b.vy += (b.spawnAge < 1 ? DROP_ENTRY_GRAVITY : DROP_GRAVITY) * gravityResponse() * gravityFrameScale * freezeFactor * flowScale * settledGravityScale;
      b.vx *= controlledDrag ? 0.86 : 0.995;
      b.vy *= controlledDrag ? 0.86 : 0.995;
      const maxHorizontalSpeed = controlledDrag ? 8.8 : 3.2;
      const maxDownSpeed = controlledDrag ? 8.8 : 4;
      b.vx = Math.max(-maxHorizontalSpeed, Math.min(maxHorizontalSpeed, b.vx));
      b.vy = Math.max(controlledDrag ? -8.8 : -2.2, Math.min(maxDownSpeed, b.vy));
      b.x += b.vx * dt * 60 * moveFactor;
      b.y += b.vy * dt * 60 * moveFactor;
      // Drag bubble trail removed by request.
      // if (controlledDrag) emitDragTrail(b, dt);
      b.deformTimer = Math.max(0, (b.deformTimer || 0) - dt * (controlledDrag ? 0.52 : 1.85));
      b.squish *= controlledDrag ? 0.92 : 0.52;
      if (!controlledDrag) b.squish = Math.min(b.squish, PASSIVE_SQUISH_LIMIT);
      b.colorFlash *= 0.88;
      if (b.squish < 0.003) b.squish = 0;
      b.contactStrength *= 0.72;
      if (b.contactStrength < 0.003) b.contactStrength = 0;
      b.contactPatches = [];
      b.innerCompression = Math.max(0, (b.innerCompression || 0) * Math.pow(0.78, dt * 60) - dt * 0.04);
      if ((b.mergeGrowthDuration || 0) > 0) {
        b.mergeGrowthAge = Math.min(b.mergeGrowthDuration, (b.mergeGrowthAge || 0) + dt);
        if (b.mergeGrowthAge >= b.mergeGrowthDuration) {
          b.mergeGrowthDuration = 0;
          b.mergeVisualFromRadius = b.r;
        }
      }
      b.phase += dt * 2.3;

      const wallCompression = b.id === state.controlledId && state.pointer.active ? 0.1 : 0.025;
      const wallRadius = b.r * (1 - wallCompression);
      if (b.enteringFromTop) {
        b.vy = Math.max(b.vy, b.spawnAge >= 0.85 ? 0.52 : 0.34);
        if (b.y - b.r >= minY + 2) b.enteringFromTop = false;
      }
      if (b.x - wallRadius < minX) {
        b.x = minX + wallRadius;
        if (b.vx < 0) b.vx = -b.vx * 0.18;
        b.vy *= 0.82;
        if (controlledDrag) {
          b.deformTimer = Math.max(b.deformTimer || 0, 0.16);
          b.squish = Math.max(b.squish, 0.16);
        }
        addBlobContact(b, Math.PI, wallCompression, controlledDrag);
      }
      if (b.x + wallRadius > maxX) {
        b.x = maxX - wallRadius;
        if (b.vx > 0) b.vx = -b.vx * 0.18;
        b.vy *= 0.82;
        if (controlledDrag) {
          b.deformTimer = Math.max(b.deformTimer || 0, 0.16);
          b.squish = Math.max(b.squish, 0.16);
        }
        addBlobContact(b, 0, wallCompression, controlledDrag);
      }
      if (!b.enteringFromTop && b.y - wallRadius < minY) {
        b.y = minY + wallRadius;
        if (b.vy < 0) b.vy = -b.vy * 0.18;
        b.vx *= 0.82;
        if (controlledDrag) {
          b.deformTimer = Math.max(b.deformTimer || 0, 0.16);
          b.squish = Math.max(b.squish, 0.16);
        }
        addBlobContact(b, -Math.PI / 2, wallCompression, controlledDrag);
      }
      if (b.y + wallRadius > maxY) {
        b.y = maxY - wallRadius;
        // Landing "plop": louder and lower the harder the drop hits the floor.
        if (b.vy > 2.6 && state.screen === "game") {
          const hit = Math.min(1, (b.vy - 2.6) / 7);
          playSfx("land", 0.35 + hit * 0.65, Math.max(0.7, 1.18 - hit * 0.32 - Math.min(0.15, b.r / 400)));
        }
        if (b.vy > 0) b.vy = -b.vy * 0.22;
        b.vx *= 0.78;
        if (controlledDrag) {
          b.deformTimer = Math.max(b.deformTimer || 0, 0.18);
          b.squish = Math.max(b.squish, 0.2);
        }
        addBlobContact(b, Math.PI / 2, wallCompression, controlledDrag);
      }
    }
    updatePaintMergeAssist(dt);
    for (let i = 0; i < state.blobs.length; i++) {
      for (let j = i + 1; j < state.blobs.length; j++) {
        const a = state.blobs[i];
        const b = state.blobs[j];
        if (a.pendingExplosion || b.pendingExplosion || a.exploding || b.exploding) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const target = (blobCollisionRadius(a) + blobCollisionRadius(b)) * 1.0;
        if (d < target) {
          const aSecret = a.isSecret;
          const bSecret = b.isSecret;
          const colorsMatch = sameBlobColor(a, b);
          const isControlledA = a.id === state.controlledId && state.pointer.active;
          const isControlledB = b.id === state.controlledId && state.pointer.active;
          const spiralAutoMerge = hasActiveSpiralWave();
          const freezeActivation = (a.type === "freeze" || b.type === "freeze") && (isControlledA || isControlledB);
          const cleanActivation = (a.type === "clean" || b.type === "clean") && (isControlledA || isControlledB);
          const bonusMerge = (a.type === "bonus" || b.type === "bonus") && (isControlledA || isControlledB || spiralAutoMerge);
          const painterAutoMerge = colorsMatch && (a.mergeAssistTimer > 0 || b.mergeAssistTimer > 0);
          const mergeBlocked = (a.mergeBlockedTimer > 0 || b.mergeBlockedTimer > 0) && !isControlledA && !isControlledB;
          const mergeRequested = !mergeBlocked && (isControlledA || isControlledB || spiralAutoMerge || painterAutoMerge);
          const normalMergePair = isNormalMergePair(a, b);
          const mergeLimitExceeded = normalMergePair && mergeRequested && colorsMatch && wouldExceedMergeLimit(a, b);
          const canMerge = mergeRequested && normalMergePair && !wouldExceedMergeLimit(a, b);
          
          // Merges require player control or an active bonus effect.
          if (freezeActivation) {
            activateFreezeDrop(a.type === "freeze" ? a : b, a.type === "freeze" ? b : a);
            i = Math.max(-1, i - 1);
            break;
          }
          if (cleanActivation) {
            activateCleanDrop(a.type === "clean" ? a : b, a.type === "clean" ? b : a);
            i = Math.max(-1, i - 1);
            break;
          }
          if (mergeLimitExceeded) {
            blockImpossibleMerge(a, b);
            continue;
          }
          if (canMerge) {
            // Handle secret blob merging
            if (bonusMerge) {
              mergeBlobs(i, j);
              i = Math.max(-1, i - 1);
              break;
            } else if ((aSecret || bSecret) && colorsMatch) {
              if (!state.secretIntroActive && !isLevel3Special() && !isLevel4Advanced() && !isLevel5Final()) {
                if (aSecret) a.isSecret = false;
                if (bSecret) b.isSecret = false;
              }
              if (isLevel4Advanced() && state.spiralWaveActive && !state.level4WaveChainHintShown && !isControlledA && !isControlledB) {
                state.level4WaveChainHintShown = true;
                showLevel4Helper("NICE WAVE CHAIN", 2.3);
              }
              mergeBlobs(i, j);
              i = Math.max(-1, i - 1);
              break;
            } else if (!aSecret && !bSecret && colorsMatch) {
              if (isIpaMode()) {
                const minimumGroup = levelConfig[state.level]?.ipaGroupSize || 4;
                mergeBlobs(i, j);
                const merged = state.blobs.find((blob) => blob.id === state.controlledId)
                  || state.blobs.find((blob) => blob.id === a.id || blob.id === b.id);
                if (merged && merged.mergeCount >= minimumGroup) {
                  merged.popTimer = merged.popTimer ?? getPopTimerDuration();
                  if (!isCoreProgressCampaignLevel()) addIpaProgress(Math.min(0.12, 0.018 * merged.mergeCount));
                  addFloatingScore(dropCountText(merged.mergeCount), merged.x, merged.y - merged.r * 0.68, 16, 0.9);
                }
                i = Math.max(-1, i - 1);
                break;
              }
              if (isLevel4Advanced() && state.spiralWaveActive && !state.level4WaveChainHintShown && !isControlledA && !isControlledB) {
                state.level4WaveChainHintShown = true;
                showLevel4Helper("NICE WAVE CHAIN", 2.3);
              }
              mergeBlobs(i, j);
              i = Math.max(-1, i - 1);
              break;
            }
          }
          
          separateBlobPair(a, b);
        }
      }
    }
    const solverPasses = lowPerformanceMode ? 3 : 4;
    const solverPush = lowPerformanceMode ? 0.72 : 0.65;
    const pairGeometryCache = new Map();
    const pairNeighborhood = createContactNeighborhood(state.blobs, pairGeometryCache, Math.max(1.001, NEW_DROP_PHYSICS.spacing));
    for (let pass = 0; pass < solverPasses; pass++) {
      visitContactPairs(state.blobs, pairNeighborhood, (a, b) => separateBlobPair(a, b, 1, solverPush, pairGeometryCache));
    }
    applyPassiveWeightDeformation(state.blobs, maxY);
    for (const blob of state.blobs) {
      const controlledSoftBody = blob.id === state.controlledId && state.pointer.active;
      const squeezeT = NEW_DROP_PHYSICS.squeeze / 1.8;
      const visualContactScale = 0.22 + (2.4 - 0.22) * squeezeT;
      const passageWidth = Math.max(0, Math.min(1, NEW_DROP_PHYSICS.squeezeThrough || 0)) * 0.48;
      const contactWidth = 0.52 + (0.82 - 0.52) * squeezeT + passageWidth;
      const sleepingSoftBody = !controlledSoftBody && (blob.settleFrames || 0) >= 5;
      if (!sleepingSoftBody) {
        for (const patch of blob.contactPatches || []) {
          const scale = patch.visual ? visualContactScale : 0.9;
          blob.dentSoftBody(Math.cos(patch.angle), Math.sin(patch.angle), patch.strength * scale, Math.min(patch.width || 0.82, contactWidth));
        }
        if (controlledSoftBody) {
          const dx = state.pointer.x - blob.x;
          const dy = state.pointer.y - blob.y;
          const dragDistance = Math.hypot(dx, dy);
          const speed = Math.hypot(blob.vx, blob.vy);
          blob.dentSoftBody(-dx, -dy, Math.min(0.44, dragDistance / 360) * NEW_DROP_PHYSICS.squeeze, 0.82 + passageWidth * 0.7);
          if (speed > 0.2) blob.dentSoftBody(blob.vx, blob.vy, Math.min(1.45, speed / 8.8) * NEW_DROP_PHYSICS.speedWarp * 0.72, 1.02 + passageWidth * 0.42);
        }
        blob.updateSoftBody(dt);
      } else {
        for (const node of blob.softNodes || []) node.velocity = 0;
      }
      if (blob.contactPatches?.length >= 3) {
        blob.vx *= 0.92;
        blob.vy *= blob.vy > 0 ? 1.012 : 0.9;
        blob.squish *= 0.72;
      }
      const controlled = blob.id === state.controlledId && state.pointer.active;
      const aboveRestingZone = blob.y + blob.r < maxY - 10;
      const actualMovement = Math.hypot(blob.x - blob.lastFlowX, blob.y - blob.lastFlowY);
      blob.lastFlowX = blob.x;
      blob.lastFlowY = blob.y;
      if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && !state.freezeActive && aboveRestingZone && blob.contactPatches?.length >= 1) {
        const heightPressure = Math.max(0, Math.min(1, (maxY - blob.y) / Math.max(1, maxY - minY)));
        const contactLoad = Math.min(4, blob.contactPatches.length);
        blob.vy = Math.max(blob.vy, 0.3 + contactLoad * 0.06);
        blob.vy += 0.052 + heightPressure * 0.045 + contactLoad * 0.024;
        if (blob.contactPatches.length >= 2) {
          blob.vx += blob.escapeBias * (0.014 + contactLoad * 0.01);
        }
      }
      if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && !state.freezeActive && aboveRestingZone && blob.contactPatches?.length >= 2) {
        const heightPressure = Math.max(0, Math.min(1, (maxY - blob.y) / Math.max(1, maxY - minY)));
        blob.vy += 0.04 + heightPressure * 0.032;
      }
      if (NEW_DROP_PHYSICS.slide < 1.5 && !controlled && !state.freezeActive && aboveRestingZone && actualMovement < 0.34) {
        blob.stallTime += dt;
        if (blob.stallTime > 0.14) {
          const release = Math.min(1, (blob.stallTime - 0.14) / 0.48);
          if (blob.stallTime < 0.22) blob.escapeBias = chooseBlobEscapeDirection(blob, minX, maxX);
          blob.vx += blob.escapeBias * (0.04 + 0.075 * release);
          blob.vy = Math.max(blob.vy, 0.34 + 0.34 * release);
        }
        if (blob.stallTime > 1.35) {
          blob.escapeBias = -chooseBlobEscapeDirection(blob, minX, maxX);
          blob.stallTime = 0.4;
        }
      } else {
        blob.stallTime = Math.max(0, blob.stallTime - dt * 3);
      }
    }
    const projectionGeometryCache = new Map();
    projectDeformedBlobContacts(state.blobs, minX, maxX, minY, maxY, 6, projectionGeometryCache);
    for (const blob of state.blobs) applySlopeSliding(blob, maxY, dt);
    projectDeformedBlobContacts(state.blobs, minX, maxX, minY, maxY, 2, projectionGeometryCache);
    resolveCatastrophicBlobOverlaps(state.blobs);
    projectDeformedBlobContacts(state.blobs, minX, maxX, minY, maxY, 6, projectionGeometryCache);
    for (const blob of state.blobs) {
      if (blob.enteringFromTop) {
        const entryProgress = blob.y - (Number.isFinite(blob.entryLastY) ? blob.entryLastY : blob.y);
        if (entryProgress > 0.5) {
          blob.entryLastY = blob.y;
          blob.entryStallTime = Math.max(0, (blob.entryStallTime || 0) - dt * 3);
        } else {
          blob.entryStallTime = Math.min(3, (blob.entryStallTime || 0) + dt);
        }
      } else {
        blob.entryStallTime = 0;
        blob.entryLastY = blob.y;
      }
      const frameMotion = Math.hypot(blob.x - blob.sleepFrameX, blob.y - blob.sleepFrameY);
      const dynamicMotion = Math.hypot(blob.vx, blob.vy) > 0.35
        || blob.enteringFromTop
        || (state.pointer.active && blob.id === state.controlledId);
      if (frameMotion > 0.18 && dynamicMotion) {
        blob.settleFrames = 0;
      }
      blob.wasSleepingAtFrameStart = false;
    }
    stabilizeSettledBlobMotion(state.blobs, maxY, projectionGeometryCache);
  }

  // Fast drag leaves a short liquid trail: glossy droplets shed from the back of the drop.
  function emitDragTrail(b, dt) {
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 3.4 || !b.color) {
      b.trailAcc = 0;
      return;
    }
    b.trailAcc = (b.trailAcc || 0) + dt * (speed - 3.4) * (lowPerformanceMode ? 5 : 9);
    if (b.trailAcc < 1) return;
    const palette = b.color.glow ? juicyDropColors(b.color) : null;
    const nx = b.vx / speed;
    const ny = b.vy / speed;
    while (b.trailAcc >= 1) {
      b.trailAcc -= 1;
      const side = (Math.random() - 0.5) * b.r * 0.9;
      state.particles.push({
        x: b.x - nx * b.r * 0.82 - ny * side,
        y: b.y - ny * b.r * 0.82 + nx * side,
        vx: -b.vx * 0.12 + (Math.random() - 0.5) * 0.6,
        vy: -b.vy * 0.12 + (Math.random() - 0.5) * 0.6 - 0.4,
        r: b.r * (0.09 + Math.random() * 0.1),
        color: palette?.splash || b.color.fill,
        light: palette?.splashLight,
        gloss: true,
        life: 0.32 + Math.random() * 0.22,
      });
    }
  }

  function mergeBlobs(i, j) {
    const a = state.blobs[i];
    const b = state.blobs[j];
    if (!a || !b || a === b) return null;
    if (state.blobs.indexOf(a) < 0 || state.blobs.indexOf(b) < 0) return null;
    const normalMergePair = isNormalMergePair(a, b);
    if (normalMergePair && sameBlobColor(a, b) && wouldExceedMergeLimit(a, b)) {
      blockImpossibleMerge(a, b);
      return null;
    }
    bumpStat("merges");
    const wasSecret = a.isSecret || b.isSecret;
    const wasBonus = a.type === "bonus" || b.type === "bonus";
    const nonBonus = a.type === "bonus" ? b : (b.type === "bonus" ? a : null);
    const areaA = a.r * a.r;
    const areaB = b.r * b.r;

    const keep = areaA >= areaB ? a : b;
    const keepVisualRadiusBeforeMerge = currentBlobVisualRadius(keep);
    const remove = keep === a ? b : a;
    const mergedDropCount = Math.min(MAX_MERGE_COUNT, safeMergeCount(keep) + safeMergeCount(remove));
    const carriedPopTimer = [a.popTimer, b.popTimer].filter((timer) => timer !== null).sort((left, right) => left - right)[0] ?? null;
    const total = areaA + areaB;
    keep.x = (a.x * areaA + b.x * areaB) / total;
    keep.y = (a.y * areaA + b.y * areaB) / total;
    keep.vx = (a.vx * areaA + b.vx * areaB) / total;
    keep.vy = (a.vy * areaA + b.vy * areaB) / total;
    keep.r = ipaScaledMergeRadius(mergedDropCount);
    keep.mergeVisualFromRadius = Math.min(keep.r, keepVisualRadiusBeforeMerge);
    keep.mergeGrowthAge = 0;
    keep.mergeGrowthDuration = 0.26;
    keep.deformTimer = Math.max(keep.deformTimer || 0, 0.28);
    keep.squish = 0.24;
    keep.phase += 0.8;
    keep.mergeCount = mergedDropCount;

    if (keep.mergeCount >= MAX_MERGE_COUNT) {
      keep.mergeAssistTimer = 0;
      keep.mergeBlockedTimer = Math.max(keep.mergeBlockedTimer || 0, 0.28);
      showMaxMergeMessage(keep);
    }
    keep.isSecret = false;
    keep.hiddenColor = null;
    if (wasBonus) {
      keep.type = "normal";
      if (nonBonus) keep.color = nonBonus.color;
    }
    keep.popTimer = carriedPopTimer;
    if (!keep.powerUp && remove.powerUp) keep.powerUp = remove.powerUp;
    if (levelConfig[state.level]?.infinity) {
      state.mergesSinceBomb++;
      if (state.mergesSinceBomb >= 50 || keep.mergeCount >= MAX_MERGE_COUNT) {
        state.bombQueued = true;
      }
    }
    state.shake = Math.max(state.shake, 3);
    // Pitch climbs a whole tone per merged drop, so you can hear a drop getting close to popping.
    const mergeSemitones = -2 + Math.min(12, Math.max(0, (safeMergeCount(keep) - 2) * 2));
    playSfx("group", 1, Math.pow(2, mergeSemitones / 12));
    createMergeBurst(remove, keep);
    
    // Create reveal effect for secret blobs
    if (wasSecret) {
      playSfx("black");
      for (let p = 0; p < 16; p++) {
        const angle = (p / 16) * Math.PI * 2;
        const speed = 3 + Math.random() * 2;
        state.particles.push({
          x: keep.x,
          y: keep.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 5 + Math.random() * 4,
          color: keep.color.fill,
          life: 0.8 + Math.random() * 0.2,
        });
      }
      awardPoints(25, { goalPoints: 25, x: keep.x, y: keep.y, color: 'rgba(200,200,220,0.98)' });
      addFloatingScore("+25", keep.x - 10, keep.y - keep.r * 0.45, 18);
      state.shake = Math.max(state.shake, 5);
      if (state.secretIntroActive) completeSecretDropIntro();
    }
    if (wasBonus) {
      playSfx("bonus");
      for (let p = 0; p < 20; p++) {
        const angle = (p / 20) * Math.PI * 2;
        const speed = 3.5 + Math.random() * 2.5;
        state.particles.push({
          x: keep.x,
          y: keep.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 4 + Math.random() * 5,
          color: bonusColor.glow,
          life: 0.75 + Math.random() * 0.35,
        });
      }
      awardPoints(75, { goalPoints: 75, x: keep.x, y: keep.y, color: 'rgba(255,231,104,0.98)' });
      if (isIpaMode() && isWaveLevel()) {
        const config = levelConfig[state.level];
        state.waveCharges = Math.min(config.maxWaveCharges || 2, state.waveCharges + 1);
      }
      addFloatingScore("+75", keep.x + 12, keep.y - keep.r * 0.62, 21);
      state.shake = Math.max(state.shake, 6);
      createExplosionWave(keep.x, keep.y, 5.5, Math.min(W, H) * 0.85, "normal");
    }
    
    if (!isCoreProgressCampaignLevel() && !(isIpaMode() && liquaReferenceActive("USE_LIQUA_SCORE"))) {
      awardPoints(10);
      addFloatingScore("+10", keep.x, keep.y - keep.r * 0.28, 17);
    }
    if (isLevel2Challenge() && !state.level2HasMerged) {
      state.level2HasMerged = true;
      showLevel2Helper("KEEP THE BOARD CLEAR");
    }
    if (isLevel3Special() && wasSecret && !state.level3SecretBonusHintShown) {
      state.level3SecretBonusHintShown = true;
      showLevel3Helper("SECRET BONUS +25", 2.5);
    }
    const canCollapseByReference = isIpaMode()
      && liquaReferenceActive("USE_LIQUA_COLLAPSE_RULES")
      && liquaReference.canCollapse(blobGroupCount(keep));
    if ((canCollapseByReference || (!isIpaMode() && keep.mergeCount >= 5)) && keep.popTimer === null) {
      keep.popTimer = getPopTimerDuration();
      state.shake = Math.max(state.shake, 4);
    }
    if (remove.id === state.controlledId) {
      state.controlledId = keep.id;
      state.selected = new Set([keep.id]);
    }
    const removeIndex = state.blobs.indexOf(remove);
    if (removeIndex < 0) return keep;
    state.blobs.splice(removeIndex, 1);
    return keep;
  }

  function queueBlobExplosion(blob, scoreGain = 50) {
    if (!blob || blob.pendingExplosion || blob.exploding || !state.blobs.includes(blob)) return false;
    blob.pendingExplosion = true;
    blob.popTimer = null;
    state.explosionQueue.push({ blobId: blob.id, scoreGain });
    return true;
  }

  function drainExplosionQueue(maxPerFrame = 2) {
    let processed = 0;
    while (processed < maxPerFrame && state.explosionQueue.length > 0) {
      const pending = state.explosionQueue.shift();
      const blob = state.blobs.find((item) => item.id === pending.blobId);
      if (!blob) continue;
      blob.pendingExplosion = false;
      if (explodeBlob(blob, pending.scoreGain)) processed++;
    }
  }

  function explodeBlob(blob, scoreGain = 50) {
    if (!blob || blob.exploding || !state.blobs.includes(blob)) return false;
    blob.exploding = true;
    blob.pendingExplosion = false;
    bumpStat("popped");
    if (blob.type === "freeze") {
      activateFreezeDrop(blob, null);
      return true;
    }
    if (blob.type === "clean") {
      activateCleanDrop(blob, null);
      return true;
    }
    const scoringLocked = coreCampaignScoringLocked();
    let attachedPowerUpType = blob.powerUp?.type;
    if (scoringLocked) {
      blob.powerUp = null;
    } else {
      if (attachedPowerUpType === PowerUpType.Unknown) {
        attachedPowerUpType = resolveUnknownPowerUpType();
        blob.powerUp = { type: attachedPowerUpType };
        playSfx("bugFlap", 0.9);
      }
      if (attachedPowerUpType === PowerUpType.BonusScore) startBonusBugBurst(blob);
      activateAttachedPowerUp(blob);
    }
    const liquaBaseScore = liquaReferenceActive("USE_LIQUA_SCORE")
      ? liquaReference.getBaseScore(blobGroupCount(blob))
      : null;
    const awardedScore = liquaBaseScore !== null
      ? liquaBaseScore
      : (isCoreProgressCampaignLevel() ? blob.mergeCount : scoreGain);
    let comboScore = 0;
    let campaignGoalPoints = 0;
    if (isCoreProgressCampaignLevel() && !scoringLocked) {
      const comboMultiplier = registerCampaignPopCombo();
      comboScore = Math.max(0, Math.round(awardedScore * (comboMultiplier - 1)));
      campaignGoalPoints = getPopProgress(blob.mergeCount);
    }
    const displayedScore = awardedScore + comboScore;
    if (!scoringLocked) {
      awardPoints(displayedScore, {
        goalPoints: campaignGoalPoints,
        progressFraction: !isCoreProgressCampaignLevel() && isIpaCampaign()
          ? Math.min(0.16, 0.025 + blob.mergeCount * 0.014)
          : 0,
        x: blob.x,
        y: blob.y,
        color: blob.color?.glow || "rgba(220,255,116,0.96)",
      });
    }
    if (isIpaZen()) saveEndlessBestScore();
    if (isIpaKeepUp()) saveKeepUpBestScore();
    if (isDailyChallenge()) saveDailyBest();
    if (isIpaTutorial()) state.tutorialPopCount++;
    if (isIpaTimeRush() && blob.mergeCount >= 8) {
      const timeBonus = Math.min(3, 0.6 + (blob.mergeCount - 8) * 0.22);
      state.timer += timeBonus;
      addFloatingScore(`+${timeBonus.toFixed(1)}s`, blob.x, blob.y - blob.r * 0.68, 18, 1.05);
    }
    if (isIpaKeepUp()) state.toadieProgress = Math.min(1, state.toadieProgress + 0.035 + blob.mergeCount * 0.018);
    const popColors = blob.color?.glow ? juicyDropColors(blob.color) : null;
    if (!scoringLocked) {
      const scoreSize = Math.min(44, 21 + Math.max(0, (blob.mergeCount || 1) - 4) * 2.6 + (state.campaignComboCount > 1 ? 3 : 0));
      addFloatingScore(`+${displayedScore}`, blob.x, blob.y - blob.r * 0.35, scoreSize, 1.05, popColors?.scoreText);
    }
    playSfx("pop");
    const comboKick = Math.max(0, (state.campaignComboCount || 1) - 1) * 2.5;
    state.shake = Math.max(state.shake, Math.min(18, 5 + Math.min(8, (blob.mergeCount || 1) * 0.8) + comboKick));
    // Glossy droplets fly out (biased upwards), plus a fine mist.
    // Bigger drops burst harder: more, larger and faster droplets.
    const burstScale = Math.min(1, Math.max(0, ((blob.mergeCount || 1) - 4) / 8));
    const dropletCount = Math.round((lowPerformanceMode ? 14 : 22) + burstScale * (lowPerformanceMode ? 8 : 20));
    for (let p = 0; p < dropletCount; p++) {
      const angle = (p / dropletCount) * Math.PI * 2 + Math.random() * 0.3;
      const speed = (2.6 + Math.random() * 4.6) * (1 + burstScale * 0.6);
      state.particles.push({
        x: blob.x + Math.cos(angle) * blob.r * 0.5,
        y: blob.y + Math.sin(angle) * blob.r * 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        r: (3 + Math.random() * Math.min(7, blob.r * 0.16)) * (1 + burstScale * 0.45),
        color: popColors?.splash || blob.color.fill,
        light: popColors?.splashLight,
        gloss: true,
        life: 0.7 + Math.random() * 0.4,
        maxLife: 1.1,
      });
    }
    if (!lowPerformanceMode) {
      for (let p = 0; p < 10; p++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 5 + Math.random() * 5;
        state.particles.push({
          x: blob.x,
          y: blob.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1,
          r: 1.2 + Math.random() * 1.8,
          color: popColors?.splashLight || "#fff",
          life: 0.35 + Math.random() * 0.25,
        });
      }
    }
    createExplosionWave(blob.x, blob.y, blob.mergeCount >= 7 ? 9 : 5, null, (isTutorialLevel() || isLevel2Challenge() || isLevel3Special()) ? "normal" : (blob.mergeCount >= 7 ? "spiral" : "normal"));
    if (blob.id === state.controlledId) {
      state.controlledId = null;
      state.selected.clear();
    }
    state.blobs = state.blobs.filter((item) => item.id !== blob.id);
    if (isIpaTutorial()) {
      state.tutorialLastReadyBlobId = null;
      if (state.tutorialPopCount === 1) {
        state.tutorialHasMerged = true;
        setTutorialStep("make4");
        spawnIpaTutorialMergeSet(colors[3], true);
      } else if (state.tutorialPopCount === 2) {
        setTutorialStep("make4");
        spawnIpaTutorialMergeSet(colors[4], true);
      } else if (state.tutorialPopCount >= 3 && !state.tutorialGoalActive) {
        startTutorialGoalStage();
        spawnIpaTutorialMergeSet(colors[0], true);
      }
    }
    return true;
  }

  function popIpaTimedDrops() {
    if (!isIpaMode() || state.paused || state.gameOver) return false;
    const targets = state.blobs.filter((blob) => blob.popTimer !== null && blob.type === "normal");
    if (!targets.length) return false;
    for (const blob of targets) {
      queueBlobExplosion(blob, 30 + blob.mergeCount * 10);
    }
    if (targets.length > 1) {
      playSfx("combo");
      const comboBonus = getShakeComboBonus(targets.length);
      awardPoints(comboBonus, { goalPoints: comboBonus, x: W / 2, y: H * 0.42, color: 'rgba(255,244,120,0.98)' });

      state.ipaCombo = targets.length;
      state.ipaComboTimer = 1.4;
      const comboText = `${t("COMBO")} x${targets.length} +${comboBonus}`;
      addFloatingScore(comboText, W / 2, H * 0.42, 23, 1.35);
      if (isIpaKeepUp()) state.toadieProgress = Math.min(1, state.toadieProgress + targets.length * 0.05);
    }
    return true;
  }

  // The original Analyzer awards a separate bonus when one shake collapses
  // several ready groups. Keep that simultaneous-collapse relationship here.
  function getShakeComboBonus(readyDropCount) {
    const count = Math.max(0, Math.floor(readyDropCount));
    return count > 1 ? count * (count - 1) * 15 : 0;
  }

  function resetTapChain() {
    state.lastTapBlobId = null;
    state.lastTapTime = 0;
    state.lastTapCount = 0;
  }

  function resetReadyDropTimer(blob) {
    if (!blob || blob.popTimer === null || blob.type !== "normal") return false;
    blob.popTimer = getPopTimerDuration();
    blob.deformTimer = Math.max(blob.deformTimer || 0, 0.22);
    blob.squish = Math.max(blob.squish, 0.2);
    playSfx("group");
    addFloatingScore(t("TIMER RESET"), blob.x, blob.y - blob.r * 0.58, isChineseUi ? 16 : 15, 0.9);
    if (isIpaTutorial() && state.tutorialPopCount >= 2 && state.tutorialStep === "reset" && !state.tutorialTimerResetDone) {
      state.tutorialTimerResetDone = true;
      setTutorialStep("popAfterReset", 3.4);
    }
    return true;
  }

  function scheduleReadyDropPop(blob, now) {
    const delay = isIpaTutorial() && state.tutorialStep === "reset" ? 520 : 210;
    state.pendingReadyPop = {
      blobId: blob.id,
      due: now + delay,
    };
  }

  function updatePendingReadyPop() {
    const pending = state.pendingReadyPop;
    if (!pending || state.paused || state.gameOver) return;
    if (performance.now() < pending.due) return;
    state.pendingReadyPop = null;
    const blob = state.blobs.find((item) => item.id === pending.blobId);
    if (blob && blob.popTimer !== null && blob.type === "normal") {
      state.pointer.active = false;
      queueBlobExplosion(blob, 30 + blob.mergeCount * 10);
      resetTapChain();
    }
  }

  function triggerIpaShake() {
    const popped = popIpaTimedDrops();
    if (popped) {
      state.shake = Math.max(state.shake, 12);
      playSfx("ui", 0.7);
    } else {
      addFloatingScore(t("MERGE MORE"), W - safeArea.right - 74, safeArea.top + 108, isChineseUi ? 14 : 13, 0.75);
      playSfx("impact", 0.45);
    }
    return popped;
  }

  function resetMotionShakeDetector(now = 0) {
    shakeMotion.lastSampleAt = now;
    shakeMotion.lastPeakAt = 0;
    shakeMotion.peakCount = 0;
    shakeMotion.energy = 0;
    shakeMotion.aboveThreshold = false;
    shakeMotion.linearX = 0;
    shakeMotion.linearY = 0;
    shakeMotion.linearZ = 0;
  }

  function processMotionShakeSample(acceleration, now, alreadyLinear = false) {
    if (!acceleration) return false;
    const rawX = Number(acceleration.x) || 0;
    const rawY = Number(acceleration.y) || 0;
    const rawZ = Number(acceleration.z) || 0;
    const previousSampleAt = shakeMotion.lastSampleAt || now;
    const elapsedMs = Math.max(8, Math.min(80, now - previousSampleAt || 16));
    shakeMotion.lastSampleAt = now;

    let linearX = rawX;
    let linearY = rawY;
    let linearZ = rawZ;
    if (!alreadyLinear) {
      if (shakeMotion.gravityX === null) {
        shakeMotion.gravityX = rawX;
        shakeMotion.gravityY = rawY;
        shakeMotion.gravityZ = rawZ;
        return false;
      }
      const gravityBlend = 1 - Math.exp(-elapsedMs / 180);
      shakeMotion.gravityX += (rawX - shakeMotion.gravityX) * gravityBlend;
      shakeMotion.gravityY += (rawY - shakeMotion.gravityY) * gravityBlend;
      shakeMotion.gravityZ += (rawZ - shakeMotion.gravityZ) * gravityBlend;
      linearX -= shakeMotion.gravityX;
      linearY -= shakeMotion.gravityY;
      linearZ -= shakeMotion.gravityZ;
    }

    const magnitude = Math.hypot(linearX, linearY, linearZ);
    const previousMagnitude = Math.hypot(shakeMotion.linearX, shakeMotion.linearY, shakeMotion.linearZ);
    const directionReversed = linearX * shakeMotion.linearX + linearY * shakeMotion.linearY + linearZ * shakeMotion.linearZ < 0;
    const jerk = Math.abs(magnitude - previousMagnitude) / Math.max(0.008, elapsedMs / 1000);
    shakeMotion.linearX = linearX;
    shakeMotion.linearY = linearY;
    shakeMotion.linearZ = linearZ;
    shakeMotion.energy = Math.max(0, shakeMotion.energy - elapsedMs * 0.012) + Math.max(0, magnitude - 2.2);

    if (now - shakeMotion.lastPeakAt > SHAKE_PEAK_WINDOW_MS) shakeMotion.peakCount = 0;
    const newPeak = magnitude >= SHAKE_TRIGGER_THRESHOLD
      && jerk >= 35
      && (!shakeMotion.aboveThreshold || directionReversed)
      && now - shakeMotion.lastPeakAt >= 70;
    if (newPeak) {
      shakeMotion.peakCount += 1;
      shakeMotion.lastPeakAt = now;
    }
    shakeMotion.aboveThreshold = magnitude >= SHAKE_RELEASE_THRESHOLD;

    if (shakeMotion.peakCount < 2 || shakeMotion.energy < 5.5) return false;
    resetMotionShakeDetector(now);
    return true;
  }

  function requestMotionPermissionFromGesture() {
    if (!hasMotionShakeInput || motionPermissionState === "granted" || motionPermissionState === "requesting" || motionPermissionState === "denied") return;
    const requestPermission = window.DeviceMotionEvent?.requestPermission;
    if (typeof requestPermission !== "function") {
      motionPermissionState = "granted";
      return;
    }
    motionPermissionState = "requesting";
    try {
      Promise.resolve(requestPermission.call(window.DeviceMotionEvent)).then((result) => {
        motionPermissionState = result === "granted" ? "granted" : "denied";
      }).catch(() => {
        motionPermissionState = "denied";
      });
    } catch {
      motionPermissionState = "denied";
    }
  }

  function canDoubleTapPop(blob) {
    return !isIpaMode() && blob.type === "normal" && blob.mergeCount >= 3;
  }

  function doubleTapPop(blob) {
    const scoreGain = 20 + blob.mergeCount * 10;
    state.pointer.active = false;
    queueBlobExplosion(blob, scoreGain);
  }

  function detonateBomb(bomb) {
    playSfx("bomb");
    let removed = 0;
    const blastRadius = isIpaMode() ? Math.min(W, H) * 0.43 : Infinity;
    const removedIds = new Set([bomb.id]);
    for (const blob of state.blobs) {
      if (blob.id === bomb.id || Math.hypot(blob.x - bomb.x, blob.y - bomb.y) > blastRadius) continue;
      removed++;
      removedIds.add(blob.id);
      for (let p = 0; p < 8; p++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 3;
        state.particles.push({
          x: blob.x,
          y: blob.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 3 + Math.random() * 4,
          color: blob.color.fill,
          life: 0.55 + Math.random() * 0.25,
        });
      }
    }
    state.blobs = state.blobs.filter((blob) => !removedIds.has(blob.id));
    if (removed > 0) playSfx("secondaryPop", 0.75);
    const scoreGain = removed * 10;
    awardPoints(scoreGain, { goalPoints: scoreGain, x: bomb.x, y: bomb.y, color: 'rgba(255,126,88,0.98)' });
    if (scoreGain > 0) addFloatingScore(`+${scoreGain}`, bomb.x, bomb.y, 24);
    state.shake = Math.max(state.shake, 14);
    createExplosionWave(bomb.x, bomb.y, 12, null, "bomb");
    if (state.controlledId === bomb.id) {
      state.controlledId = null;
      state.selected.clear();
    }
  }

  function hasActiveSpiralWave() {
    return state.spiralWaveActive || state.waves.some((wave) => wave.type === "spiral");
  }

  function updateWaves(dt) {
    for (let w = state.waves.length - 1; w >= 0; w--) {
      const wave = state.waves[w];
      wave.radius += wave.speed * dt * 60;
      wave.age += dt;
      if (wave.maxRadius !== null && wave.radius > wave.maxRadius) wave.radius = wave.maxRadius;
      wave.opacity = Math.max(0, 1 - wave.age / wave.lifetime);
      
      // Apply wave force to blobs
      if (!wave.hitIds) wave.hitIds = new Set();
      for (const blob of state.blobs) {
        const dx = blob.x - wave.x;
        const dy = blob.y - wave.y;
        const dist = Math.hypot(dx, dy) || 0.1;
        // First touch of the wave front: dent the side facing the pop and wake the drop,
        // so neighbours visibly flinch and wobble.
        if (!wave.hitIds.has(blob.id) && dist <= wave.radius + blob.r && wave.opacity > 0.15) {
          wave.hitIds.add(blob.id);
          const reach = Math.max(0, 1 - dist / 460);
          if (reach > 0 && typeof blob.dentSoftBody === "function") {
            blob.settleFrames = 0;
            blob.dentSoftBody(-dx / dist, -dy / dist, (0.22 + 0.5 * reach) * (wave.type === "spiral" ? 1.2 : 1), 0.9);
            blob.deformTimer = Math.max(blob.deformTimer || 0, 0.35 + 0.25 * reach);
            blob.squish = Math.max(blob.squish, 0.08 + 0.16 * reach);
            blob.colorFlash = Math.max(blob.colorFlash || 0, 0.25 * reach);
          }
        }
        const waveWidth = wave.type === "spiral" ? 190 : 170;
        const distToWave = Math.abs(dist - wave.radius);
        
        // Only affect blobs in wave zone
        if (distToWave < waveWidth && dist > 0) {
          const force = (1 - distToWave / waveWidth) * wave.force * wave.opacity;
          const nx = dx / dist;
          const ny = dy / dist;
          
          if (wave.type === "spiral") {
            const tangentX = -ny;
            const tangentY = nx;
            blob.vx += (nx * force * 0.18 + tangentX * force * 0.46);
            blob.vy += (ny * force * 0.18 + tangentY * force * 0.46);
            blob.phase += dt * 34;
          } else {
            blob.vx += nx * force * 0.58;
            blob.vy += ny * force * 0.58;
          }
          blob.deformTimer = Math.max(blob.deformTimer || 0, 0.22);
          blob.squish = Math.max(blob.squish, force * 0.46);
        }
      }
      
      if (wave.age >= wave.lifetime) {
        state.waves.splice(w, 1);
      }
    }
  }

  function drawWaves() {
    for (const wave of state.waves) {
      ctx.save();
      const ringTexture = originalImages["ring.png"];
      if (ringTexture?.complete && ringTexture.naturalWidth && wave.age < 0.72) {
        const progress = Math.min(1, wave.age / 0.72);
        const ringSize = 34 + progress * Math.max(70, wave.radius * 1.45);
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.sin(progress * Math.PI) * (wave.type === "bomb" ? 0.64 : 0.42);
        ctx.drawImage(ringTexture, wave.x - ringSize / 2, wave.y - ringSize / 2, ringSize, ringSize);
        ctx.restore();
      }
      const explosionTexture = originalImages[wave.type === "bomb" ? "fx_bomb_03.png" : "cau02_1.png"];
      const hasPrimaryExplosion = explosionTexture?.complete && explosionTexture.naturalWidth;
      if (hasPrimaryExplosion && wave.age < 0.9) {
        const source = wave.type === "bomb"
          ? { x: 0, y: 0, width: explosionTexture.naturalWidth, height: explosionTexture.naturalHeight }
          : getExplosionFrameRect(explosionTexture, wave.age);
        const size = wave.type === "bomb" ? 78 + wave.age * 160 : 42 + wave.age * 105;
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.max(0, (wave.type === "bomb" ? 0.98 : 0.88) - wave.age * 0.8);
        ctx.drawImage(explosionTexture, source.x, source.y, source.width, source.height, wave.x - size / 2, wave.y - size / 2, size, size);
        ctx.restore();
      } else if (originalImages["explosion.png"]?.complete && originalImages["explosion.png"].naturalWidth && wave.age < 0.9) {
        const fallback = originalImages["explosion.png"];
        const source = getExplosionFrameRect(fallback, wave.age, 0.9, 4, 4);
        const size = 42 + wave.age * 90;
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.max(0, 0.55 - wave.age * 0.5);
        ctx.drawImage(fallback, source.x, source.y, source.width, source.height, wave.x - size / 2, wave.y - size / 2, size, size);
        ctx.restore();
      }
      if (wave.type !== "bomb" && wave.age < 0.9) {
        drawFxAtlasFrame("cau02_2.png", wave.age, 0.9, wave.x, wave.y, 48 + wave.age * 118, {
          alpha: Math.max(0, 0.72 - wave.age * 0.7),
          rotation: wave.type === "spiral" ? wave.age * 0.55 : 0,
        });
      }
      const detailExplosion = originalImages["explosion.png"];
      if (wave.type === "bomb" && hasPrimaryExplosion && detailExplosion?.complete && detailExplosion.naturalWidth && wave.age < 0.9) {
        const source = getExplosionFrameRect(detailExplosion, wave.age, 0.9, 4, 4);
        const size = 52 + wave.age * 118;
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.max(0, 0.76 - wave.age * 0.72);
        ctx.drawImage(detailExplosion, source.x, source.y, source.width, source.height, wave.x - size / 2, wave.y - size / 2, size, size);
        ctx.restore();
      }
      if (wave.type === "bomb" && wave.age < 0.9) {
        const shakeTexture = originalImages["shake.png"];
        if (shakeTexture?.complete && shakeTexture.naturalWidth && wave.age < 0.42) {
          const shakeProgress = wave.age / 0.42;
          const shakeSize = 54 + shakeProgress * 120;
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          ctx.globalAlpha = Math.sin(shakeProgress * Math.PI) * 0.58;
          ctx.translate(wave.x, wave.y);
          ctx.rotate(shakeProgress * 0.28);
          ctx.drawImage(shakeTexture, -shakeSize / 2, -shakeSize / 2, shakeSize, shakeSize);
          ctx.restore();
        }
        const particleSize = 68 + wave.age * 150;
        drawFxAtlasFrame("cau_012.png", wave.age, 0.9, wave.x, wave.y, particleSize, {
          alpha: Math.max(0, 0.7 - wave.age * 0.68),
          rotation: -0.08,
        });
        drawFxAtlasFrame("cau_012_1.png", wave.age, 0.9, wave.x, wave.y, particleSize * 1.08, {
          alpha: Math.max(0, 0.58 - wave.age * 0.56),
          rotation: 0.1,
        });
      }
      const glowTexture = originalImages["glow_01.png"];
      if (glowTexture?.complete && wave.age < 0.45 && !lowPerformanceMode) {
        const glowSize = Math.max(64, wave.radius * 0.9);
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.max(0, 0.32 - wave.age * 0.45);
        ctx.drawImage(glowTexture, wave.x - glowSize / 2, wave.y - glowSize / 2, glowSize, glowSize);
        ctx.restore();
      }
      ctx.globalAlpha = wave.opacity * (wave.type === "spiral" ? 0.84 : 0.9);
      ctx.strokeStyle = wave.type === "spiral" ? "rgba(80,220,255,0.95)" : "rgba(255,255,255,0.9)";
      ctx.lineWidth = wave.type === "spiral" ? 14 : 16;
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = wave.opacity * (wave.type === "spiral" ? 0.4 : 0.48);
      ctx.fillStyle = wave.type === "spiral" ? "rgba(60,180,255,0.58)" : "rgba(255,255,255,0.58)";
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
      ctx.arc(wave.x, wave.y, Math.max(0, wave.radius - (wave.type === "spiral" ? 110 : 96)), 0, Math.PI * 2, true);
      ctx.fill();
      
      ctx.globalAlpha = wave.opacity * 0.68;
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = wave.type === "spiral" ? 5 : 6;
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, Math.max(0, wave.radius - 18), 0, Math.PI * 2);
      ctx.stroke();
      if (wave.type !== "spiral") {
        ctx.globalAlpha = wave.opacity * 0.58;
        ctx.strokeStyle = "rgba(160,235,255,0.95)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(wave.x, wave.y, Math.max(0, wave.radius - 38), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function getExplosionFrameIndex(age, duration = 0.9, frameCount = 16) {
    const progress = Math.max(0, Math.min(1, age / duration));
    const safeFrameCount = Math.max(1, Math.floor(frameCount));
    return Math.min(safeFrameCount - 1, Math.floor(progress * safeFrameCount));
  }

  function getExplosionFrameRect(texture, age, duration = 0.9, columns = 4, rows = columns) {
    const safeColumns = Math.max(1, Math.floor(columns));
    const safeRows = Math.max(1, Math.floor(rows));
    const frame = getExplosionFrameIndex(age, duration, safeColumns * safeRows);
    const width = texture.naturalWidth / safeColumns;
    const height = texture.naturalHeight / safeRows;
    return {
      x: (frame % safeColumns) * width,
      y: Math.floor(frame / safeColumns) * height,
      width,
      height,
    };
  }

  function drawFxAtlasFrame(textureName, age, duration, x, y, size, options = {}) {
    const texture = originalImages[textureName];
    if (!texture?.complete || !texture.naturalWidth || !texture.naturalHeight) return false;
    const columns = Math.max(1, Math.floor(options.columns || 4));
    const rows = Math.max(1, Math.floor(options.rows || columns));
    const safeDuration = Math.max(0.001, duration);
    const sampleAge = options.loop
      ? ((age % safeDuration) + safeDuration) % safeDuration
      : Math.max(0, age);
    const source = getExplosionFrameRect(texture, sampleAge, safeDuration, columns, rows);
    ctx.save();
    ctx.globalCompositeOperation = options.blend || "screen";
    ctx.globalAlpha = Math.max(0, Math.min(1, options.alpha ?? 1));
    ctx.translate(x, y);
    ctx.rotate(options.rotation || 0);
    ctx.scale(options.scaleX || 1, options.scaleY || 1);
    ctx.drawImage(texture, source.x, source.y, source.width, source.height, -size / 2, -size / 2, size, size);
    ctx.restore();
    return true;
  }

  function createExplosionWave(x, y, force, maxRadius = null, type = "normal") {
    state.waves.push({
      x,
      y,
      radius: 0,
      speed: type === "spiral" ? 1180 : 650,
      force: force * (type === "spiral" ? 11.0 : 8.5),
      age: 0,
      lifetime: type === "spiral" ? 1.75 : 1.45,
      opacity: 1,
      maxRadius,
      type,
    });
  }

  function createMergeBurst(sourceBlob, targetBlob) {
    const sourceVisualRadius = currentBlobVisualRadius(sourceBlob);
    const maxMergeBursts = lowPerformanceMode ? 14 : 24;
    if (state.mergeBursts.length >= maxMergeBursts) {
      state.mergeBursts.splice(0, state.mergeBursts.length - maxMergeBursts + 1);
    }
    state.mergeBursts.push({
      fromX: sourceBlob.x,
      fromY: sourceBlob.y,
      toX: targetBlob.x,
      toY: targetBlob.y,
      targetId: targetBlob.id,
      radius: targetBlob.r,
      color: sourceBlob.color,
      sourceBlob: {
        ...sourceBlob,
        r: sourceVisualRadius,
        mergeVisualFromRadius: sourceVisualRadius,
        mergeGrowthAge: 0,
        mergeGrowthDuration: 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        spawnAge: 1,
        softNodes: (sourceBlob.softNodes || []).map((node) => ({ ...node, velocity: 0 })),
      },
      age: 0,
      life: 0.28,
      phase: Math.random() * Math.PI * 2,
    });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 0.8 + Math.random() * 1.4;
      state.particles.push({
        x: targetBlob.x + Math.cos(a) * targetBlob.r * 0.18,
        y: targetBlob.y + Math.sin(a) * targetBlob.r * 0.18,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 2.2 + Math.random() * 2.2,
        color: sourceBlob.color.glow || sourceBlob.color.fill,
        life: 0.28 + Math.random() * 0.18,
      });
    }
  }

  function paintMergeAbsorptions(dt) {
    let writeIndex = 0;
    for (const burst of state.mergeBursts) {
      burst.age += dt;
      const p = Math.min(1, burst.age / burst.life);
      const target = state.blobs.find((blob) => blob.id === burst.targetId);
      if (target) {
        burst.toX = target.x;
        burst.toY = target.y;
      }
      const travel = 1 - Math.pow(1 - p, 3);
      const x = burst.fromX + (burst.toX - burst.fromX) * travel;
      const y = burst.fromY + (burst.toY - burst.fromY) * travel;
      const angle = Math.atan2(burst.toY - burst.fromY, burst.toX - burst.fromX);
      const pinch = Math.sin(p * Math.PI);
      const scaleAlong = Math.max(0.12, 1 - p * 0.74 + pinch * 0.12);
      const scaleAcross = Math.max(0.08, 1 - p * 0.9 - pinch * 0.18);
      const alpha = Math.max(0, 1 - Math.max(0, p - 0.18) / 0.82);
      const source = burst.sourceBlob;
      Object.setPrototypeOf(source, Blob.prototype);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(scaleAlong, scaleAcross);
      drawBlob(source, { alpha, selected: false });
      ctx.restore();

      if (burst.age < burst.life) state.mergeBursts[writeIndex++] = burst;
    }
    state.mergeBursts.length = writeIndex;
  }

  function paintMergeBursts() {
    for (const burst of state.mergeBursts) {
      const p = Math.min(1, burst.age / burst.life);
      const alpha = (1 - p) * 0.72;
      const ease = 1 - (1 - p) * (1 - p);
      const x = burst.fromX + (burst.toX - burst.fromX) * ease;
      const y = burst.fromY + (burst.toY - burst.fromY) * ease;
      const wobble = Math.sin(p * Math.PI + burst.phase) * burst.radius * 0.08;

      drawFxAtlasFrame("_cau_03.png", burst.age, burst.life, burst.toX, burst.toY, burst.radius * (1.8 + p * 0.8), {
        alpha: alpha * 0.9,
        rotation: burst.phase * 0.05,
      });
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = burst.color.glow || "rgba(255,255,255,0.9)";
      ctx.lineWidth = Math.max(2, burst.radius * (0.08 + p * 0.04));
      ctx.lineCap = "round";
      const dx = burst.toX - burst.fromX;
      const dy = burst.toY - burst.fromY;
      const distance = Math.hypot(dx, dy) || 1;
      const nx = dx / distance;
      const ny = dy / distance;
      const px = -ny;
      const py = nx;
      const bridgeWidth = burst.radius * (0.2 + (1 - p) * 0.18);
      ctx.fillStyle = burst.color.fill || "#fff";
      ctx.globalAlpha = alpha * 0.22;
      ctx.beginPath();
      ctx.moveTo(burst.fromX + px * bridgeWidth, burst.fromY + py * bridgeWidth);
      ctx.quadraticCurveTo(
        (burst.fromX + burst.toX) / 2 + wobble,
        (burst.fromY + burst.toY) / 2 - wobble,
        x + px * bridgeWidth * (1 - p * 0.35),
        y + py * bridgeWidth * (1 - p * 0.35)
      );
      ctx.lineTo(x - px * bridgeWidth * (1 - p * 0.35), y - py * bridgeWidth * (1 - p * 0.35));
      ctx.quadraticCurveTo(
        (burst.fromX + burst.toX) / 2 - wobble,
        (burst.fromY + burst.toY) / 2 + wobble,
        burst.fromX - px * bridgeWidth,
        burst.fromY - py * bridgeWidth
      );
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(burst.fromX, burst.fromY);
      ctx.quadraticCurveTo(
        (burst.fromX + burst.toX) / 2 + wobble,
        (burst.fromY + burst.toY) / 2 - wobble,
        x,
        y
      );
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = Math.max(1.6, burst.radius * 0.045);
      ctx.beginPath();
      ctx.arc(burst.toX, burst.toY, burst.radius * (0.42 + p * 0.32), 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = burst.color.fill || "#fff";
      ctx.globalAlpha = alpha * 0.5;
      ctx.beginPath();
      ctx.ellipse(x, y, burst.radius * (0.16 + p * 0.08), burst.radius * (0.08 + p * 0.04), burst.phase + p * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function addFloatingScore(text, x, y, size = 19, life = 0.95, color = null) {
    state.floatingScores.push({
      text,
      x,
      y,
      size,
      life,
      maxLife: life,
      color,
      drift: (Math.random() - 0.5) * 8,
    });
  }

  function paintFloatingScores(dt) {
    let writeIndex = 0;
    for (const item of state.floatingScores) {
      item.life -= dt;
      item.y -= dt * 38;
      item.x += item.drift * dt;
      const progress = 1 - Math.max(0, item.life) / item.maxLife;
      const alpha = Math.sin(Math.min(1, progress * 2.4) * Math.PI * 0.5) * Math.min(1, item.life / 0.25);
      if (item.color) {
        // Coloured score: pops in with an overshoot, outlined (no blur).
        const pop = easeOutBack(Math.min(1, progress * 5));
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(item.x, item.y);
        ctx.scale(0.4 + pop * 0.6, 0.4 + pop * 0.6);
        drawOutlinedText(item.text, 0, 0, Math.round(item.size), item.color, "rgba(10,40,16,0.7)");
        ctx.restore();
      } else {
        const scaleUp = 0.78 + Math.min(1, progress * 4) * 0.22;
        drawText(item.text, item.x, item.y, item.size * scaleUp, Math.max(0, alpha));
      }
      if (item.life > 0) state.floatingScores[writeIndex++] = item;
    }
    state.floatingScores.length = writeIndex;
  }

  function paintGoalRewardFlights(dt) {
    let writeIndex = 0;
    const targetX = W / 2;
    const targetY = hudScoreCenterY();
    for (const flight of state.goalRewardFlights) {
      flight.age += dt;
      const p = Math.min(1, flight.age / flight.duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const arc = Math.sin(p * Math.PI) * Math.min(72, Math.abs(targetY - flight.startY) * 0.18 + 24);
      flight.x = flight.startX + (targetX - flight.startX) * eased;
      flight.y = flight.startY + (targetY - flight.startY) * eased - arc;
      const alpha = Math.min(1, p * 7) * Math.min(1, (1 - p) * 8);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = alpha;
      ctx.shadowColor = flight.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = flight.color;
      ctx.beginPath();
      ctx.arc(flight.x, flight.y, 4 + (1 - p) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawText(`+${flight.amount}`, flight.x, flight.y - 13, 12, alpha * 0.92);
      if (flight.age < flight.duration) state.goalRewardFlights[writeIndex++] = flight;
      else state.scorePulse = Math.max(state.scorePulse, 0.9);
    }
    state.goalRewardFlights.length = writeIndex;
  }
  function updateHudScore(dt) {
    const target = hudScoreValue();
    if (!Number.isFinite(state.displayScore)) state.displayScore = target;
    const previous = state.displayScore;
    const delta = target - state.displayScore;
    const snap = Math.max(0.35, Math.abs(target) * 0.001);
    if (Math.abs(delta) <= snap) {
      state.displayScore = target;
    } else {
      const speed = 1 - Math.pow(0.0018, Math.min(1, dt * 3.6));
      state.displayScore += delta * speed;
    }
    if (target > previous + 0.45) state.scorePulse = Math.min(1, state.scorePulse + 0.55);
    state.scorePulse = Math.max(0, state.scorePulse - dt * 2.8);
    if (state.targetIntroTimer > 0 && !state.paused && !state.gameOver && !powerUpUnlockOverlayVisible() && !state.powerUpIntroActive) {
      state.targetIntroTimer = Math.max(0, state.targetIntroTimer - dt);
    }
    if (state.targetScorePeekTimer > 0 && !state.paused && !state.gameOver) {
      state.targetScorePeekTimer = Math.max(0, state.targetScorePeekTimer - dt);
    }
    if (state.mainGestureHintTimer > 0 && !state.paused && !state.gameOver) {
      state.mainGestureHintTimer = Math.max(0, state.mainGestureHintTimer - dt);
    }
  }

  const HUD_CAPSULE_W = 156;
  let hudBadgeLayoutCache = null;
  // Level badge sits right of the score capsule, never on top of it: the text shrinks
  // to fit; if it still cannot fit, the capsule moves down below the badge.
  function hudBadgeLayout() {
    const text = t(levelTitle());
    const baseSize = levelTitleSize();
    const timerMode = Number.isFinite(state.timer);
    const key = `${text}|${baseSize}|${W}|${safeArea.top}|${safeArea.right}|${timerMode}|${uiFont}`;
    if (hudBadgeLayoutCache?.key === key) return hudBadgeLayoutCache;
    const rightEdge = W - safeArea.right - 8;
    const capsuleRight = W / 2 + HUD_CAPSULE_W / 2;
    const avail = rightEdge - capsuleRight - 6;
    let size = baseSize;
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    let tw = ctx.measureText(text).width;
    while (tw + 20 > avail && size > 11) {
      size--;
      ctx.font = `900 ${size}px ${uiFont}`;
      tw = ctx.measureText(text).width;
    }
    ctx.restore();
    const bw = tw + 20;
    const bh = size + 12;
    const y = safeArea.top + 26;
    const baseCenter = safeArea.top + (timerMode ? 78 : 38);
    const capsuleTop = baseCenter - 22;
    const overlapsX = rightEdge - bw < capsuleRight + 2;
    const shift = overlapsX ? Math.max(0, y + bh / 2 + 4 - capsuleTop) : 0;
    hudBadgeLayoutCache = { key, text, size, x: rightEdge - bw / 2, y, shift };
    return hudBadgeLayoutCache;
  }

  function hudScoreCenterY() {
    return safeArea.top + (Number.isFinite(state.timer) ? 78 : 38) + hudBadgeLayout().shift;
  }

  function hudScoreHit(p) {
    const y = hudScoreCenterY();
    return Math.abs(p.x - W / 2) <= Math.min(84, W * 0.24) && Math.abs(p.y - y) <= 34;
  }

  // Glass capsule behind the score, cached at device resolution.
  const hudCapsuleSprites = new Map();
  function hudCapsuleSprite(w, h) {
    const resolution = Math.max(1, Math.round(scale * renderDpr * 4) / 4);
    const key = `${w}x${h}@${resolution}`;
    let sprite = hudCapsuleSprites.get(key);
    if (sprite) return sprite;
    const pad = 12;
    const el = document.createElement("canvas");
    el.width = Math.ceil((w + pad * 2) * resolution);
    el.height = Math.ceil((h + pad * 2) * resolution);
    const g = el.getContext("2d");
    g.scale(resolution, resolution);
    const r = h / 2;
    const pill = () => {
      g.beginPath();
      g.moveTo(pad + r, pad);
      g.lineTo(pad + w - r, pad);
      g.arc(pad + w - r, pad + r, r, -Math.PI / 2, Math.PI / 2);
      g.lineTo(pad + r, pad + h);
      g.arc(pad + r, pad + r, r, Math.PI / 2, Math.PI * 1.5);
      g.closePath();
    };
    g.save();
    g.shadowColor = "rgba(0,35,10,0.35)";
    g.shadowBlur = 10;
    g.shadowOffsetY = 3;
    pill();
    const body = g.createLinearGradient(0, pad, 0, pad + h);
    body.addColorStop(0, "rgba(255,255,255,0.34)");
    body.addColorStop(0.5, "rgba(120,215,110,0.26)");
    body.addColorStop(1, "rgba(18,92,34,0.42)");
    g.fillStyle = body;
    g.fill();
    g.restore();
    g.save();
    pill();
    g.clip();
    const shine = g.createLinearGradient(0, pad, 0, pad + h * 0.5);
    shine.addColorStop(0, "rgba(255,255,255,0.55)");
    shine.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = shine;
    g.beginPath();
    g.ellipse(pad + w / 2, pad + h * 0.2, w * 0.42, h * 0.32, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    pill();
    g.lineWidth = 1.6;
    g.strokeStyle = "rgba(255,255,255,0.62)";
    g.stroke();
    sprite = { canvas: el, pad, w, h };
    if (hudCapsuleSprites.size > 12) hudCapsuleSprites.clear();
    hudCapsuleSprites.set(key, sprite);
    return sprite;
  }

  function hudGoalProgress() {
    if (isIpaCampaign() && !isCoreProgressCampaignLevel()) return { p: Math.max(0, Math.min(1, state.ipaProgress || 0)), target: null };
    if (!isCoreProgressCampaignLevel()) return null;
    const target = hudTargetValue();
    if (!Number.isFinite(target) || target <= 0) return null;
    return { p: Math.max(0, Math.min(1, (state.displayScore ?? hudScoreValue()) / target)), target };
  }

  function drawHudScore(time) {
    const pulse = state.scorePulse;
    const y = hudScoreCenterY();
    const goal = hudGoalProgress();
    const w = HUD_CAPSULE_W;
    const h = goal ? 56 : 44;
    const sprite = hudCapsuleSprite(w, h);
    const top = y - (goal ? 22 : h / 2);
    const capsuleScale = hudCapsuleBounceScale();
    ctx.save();
    if (capsuleScale !== 1) {
      ctx.translate(W / 2, top + h / 2);
      ctx.scale(capsuleScale, 2 - capsuleScale);
      ctx.translate(-W / 2, -(top + h / 2));
    }
    void sprite; // capsule plate removed by request

    const scoreText = formatScore(state.displayScore ?? hudScoreValue());
    const targetText = goal?.target ? ` / ${goal.target}` : "";
    const textY = top + (goal ? 20 : h / 2);
    let mainSize = 25;
    const smallSize = 14;
    ctx.save();
    ctx.font = `900 ${mainSize}px ${uiFont}`;
    let mainW = ctx.measureText(scoreText).width;
    ctx.font = `900 ${smallSize}px ${uiFont}`;
    const smallW = targetText ? ctx.measureText(targetText).width : 0;
    if (mainW + smallW > w - 26) {
      mainSize = Math.max(13, Math.floor(mainSize * (w - 26 - smallW) / mainW));
      ctx.font = `900 ${mainSize}px ${uiFont}`;
      mainW = ctx.measureText(scoreText).width;
    }
    ctx.restore();
    const startX = W / 2 - (mainW + smallW) / 2;
    ctx.save();
    ctx.translate(startX + mainW / 2, textY);
    ctx.scale(1 + pulse * 0.12, 1 + pulse * 0.12);
    drawOutlinedText(scoreText, 0, 0, mainSize, "#ffffff", "rgba(10,60,20,0.55)");
    ctx.restore();
    if (targetText) drawOutlinedText(targetText, startX + mainW + smallW / 2, textY + 3, smallSize, "rgba(255,255,255,0.78)", "rgba(10,60,20,0.5)");

    if (goal) {
      const barW = w - 36;
      const barH = 7;
      const barX = W / 2 - barW / 2;
      const barY = top + h - 16;
      ctx.save();
      roundedRectPath(barX, barY, barW, barH, barH / 2);
      ctx.fillStyle = "rgba(0,40,12,0.42)";
      ctx.fill();
      const fillW = Math.max(barH, barW * goal.p);
      if (goal.p > 0.001) {
        const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        grad.addColorStop(0, "#9dff5a");
        grad.addColorStop(0.7, "#e8ff5a");
        grad.addColorStop(1, "#ffd84a");
        roundedRectPath(barX, barY, fillW, barH, barH / 2);
        ctx.fillStyle = grad;
        ctx.fill();
        roundedRectPath(barX + 2, barY + 1, Math.max(0, fillW - 4), barH * 0.38, barH * 0.2);
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.fill();
        if (pulse > 0.05) {
          ctx.globalCompositeOperation = "screen";
          ctx.globalAlpha = pulse * 0.6;
          ctx.fillStyle = "#fffbd0";
          ctx.beginPath();
          ctx.arc(barX + fillW - 2, barY + barH / 2, 6 + pulse * 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawHudBadge(text, x, y, size) {
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    const tw = ctx.measureText(text).width;
    const bw = tw + 20;
    const bh = size + 12;
    roundedRectPath(x - bw / 2, y - bh / 2, bw, bh, bh / 2);
    ctx.fillStyle = "rgba(0,45,14,0.34)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.32)";
    ctx.stroke();
    ctx.restore();
    drawOutlinedText(text, x, y + 0.5, size, "rgba(255,255,255,0.95)", "rgba(10,50,18,0.45)");
  }

  const comboScreenFlash = { amount: 0, level: 0 };
  function drawComboScreenFlash(dt) {
    if (comboScreenFlash.amount <= 0.01) { comboScreenFlash.amount = 0; return; }
    const [r, g, b] = COMBO_COLORS[comboScreenFlash.level] || COMBO_COLORS[0];
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const glow = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.75);
    glow.addColorStop(0, `rgba(${r},${g},${b},${0.1 * comboScreenFlash.amount})`);
    glow.addColorStop(1, `rgba(${r},${g},${b},${0.32 * comboScreenFlash.amount})`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    comboScreenFlash.amount *= Math.exp(-dt * 5);
  }
  const COMBO_COLORS = [
    [218, 255, 112], // x2  lime
    [255, 236, 92],  // x3  yellow
    [255, 184, 64],  // x4  orange
    [255, 120, 70],  // x5  coral
    [255, 84, 150],  // x6+ hot pink
  ];
  let comboMeterShownCount = 0;
  let comboMeterPulse = 0;
  let comboMeterLastAt = 0;
  const comboFlyers = [];
  let hudCapsuleBounce = 0;

  function hudCapsuleBounceScale() {
    if (hudCapsuleBounce <= 0) return 1;
    return 1 + Math.sin((1 - hudCapsuleBounce) * Math.PI * 3) * 0.11 * hudCapsuleBounce;
  }

  function updateDrawComboFlyers(dt) {
    hudCapsuleBounce = Math.max(0, hudCapsuleBounce - dt * 2.2);
    if (!comboFlyers.length) return;
    const toY = hudScoreCenterY();
    for (let i = comboFlyers.length - 1; i >= 0; i--) {
      const f = comboFlyers[i];
      f.t += dt / 0.5;
      if (f.t >= 1) {
        comboFlyers.splice(i, 1);
        hudCapsuleBounce = 1;
        state.scorePulse = Math.min(1, state.scorePulse + 0.6);
        continue;
      }
      // Ease-in along a curve that swings out to the side, then dives into the capsule.
      const k = f.t * f.t * (3 - 2 * f.t);
      const ease = f.t * f.t;
      const x = W / 2 + Math.sin(k * Math.PI) * f.side * 46;
      const y = f.fromY + (toY - f.fromY) * ease - Math.sin(k * Math.PI) * 22;
      const scale = (1 + Math.sin(Math.min(1, f.t * 3) * Math.PI) * 0.35) * (1 - ease * 0.55);
      const [r, g, b] = f.rgb;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - f.t) * 3);
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.font = `900 ${f.size}px ${uiFont}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(20,48,24,0.6)";
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  function drawComboMeter() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - (comboMeterLastAt || now)));
    comboMeterLastAt = now;
    comboMeterPulse = Math.max(0, comboMeterPulse - dt * 3.2);
    updateDrawComboFlyers(dt);
    if (state.ipaComboTimer <= 0 || state.ipaCombo < 2 || state.gameOver) {
      comboMeterShownCount = 0;
      return;
    }
    const comboStepped = state.ipaCombo > comboMeterShownCount;
    if (comboStepped) comboMeterPulse = 1;
    comboMeterShownCount = state.ipaCombo;

    const isCampaignChain = state.campaignComboTimer > 0;
    const maxDuration = isCampaignChain ? 0.5 : 1.4;
    const progress = Math.max(0, Math.min(1, state.ipaComboTimer / maxDuration));
    const level = Math.min(COMBO_COLORS.length - 1, state.ipaCombo - 2);
    const [r, g, b] = COMBO_COLORS[level];
    const color = (a) => `rgba(${r},${g},${b},${a})`;
    const y = hudScoreCenterY() + 54;
    const baseSize = 15 + level * 2;
    // Overshoot bounce on each new step.
    const bounce = 1 + Math.sin(comboMeterPulse * Math.PI) * 0.35 * comboMeterPulse;
    const fadeOut = Math.min(1, progress * 4 + 0.35);
    const label = `${t("COMBO")} x${state.ipaCombo}`;
    const multiplier = isCampaignChain ? getComboMultiplier(state.ipaCombo) : null;
    if (comboStepped && comboFlyers.length < 6) {
      comboFlyers.push({ text: `x${state.ipaCombo}`, rgb: [r, g, b], t: 0, fromY: y, size: baseSize + 4, side: state.ipaCombo % 2 ? 1 : -1 });
    }

    ctx.save();
    ctx.globalAlpha = fadeOut;
    ctx.translate(W / 2, y);
    ctx.scale(bounce, bounce);
    ctx.font = `900 ${baseSize}px ${uiFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(20,48,24,0.55)";
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = color(0.98);
    ctx.fillText(label, 0, 0);
    if (multiplier) {
      const multText = `×${+multiplier.toFixed(2)}`;
      ctx.font = `900 ${Math.round(baseSize * 0.72)}px ${uiFont}`;
      ctx.lineWidth = 3;
      ctx.strokeText(multText, 0, baseSize * 0.95);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillText(multText, 0, baseSize * 0.95);
    }
    ctx.restore();

    // Draining timer bar, glowing brighter on each new step.
    const barY = y + (multiplier ? baseSize * 1.55 : baseSize * 0.9) + 4;
    const width = 104 + level * 10;
    ctx.save();
    ctx.globalAlpha = fadeOut;
    ctx.fillStyle = "rgba(0,38,30,0.42)";
    roundedRect(W / 2 - width / 2, barY, width, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = color(0.95);
    roundedRect(W / 2 - width / 2, barY, Math.max(5, width * progress), 5, 2.5);
    ctx.fill();
    if (comboMeterPulse > 0.01) {
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = color(0.5 * comboMeterPulse);
      roundedRect(W / 2 - width / 2 - 3, barY - 3, width + 6, 11, 5.5);
      ctx.fill();
    }
    ctx.restore();
  }
  function drawTargetIntro(time) {
    const target = hudTargetValue();
    if (target === null || state.targetIntroTimer <= 0 || state.gameOver || state.paused || powerUpUnlockOverlayVisible() || state.powerUpIntroActive) return;
    const fadeIn = Math.min(1, (2.45 - state.targetIntroTimer) / 0.28);
    const fadeOut = Math.min(1, state.targetIntroTimer / 0.45);
    const alpha = Math.min(fadeIn, fadeOut) * 0.92;
    if (alpha <= 0) return;
    const gestureHintVisible = state.mainGestureHintTimer > 0
      && !state.gameOver
      && !state.paused
      && shouldShowMainGestureHint();
    const gestureHintY = Math.max(safeArea.top + 112, H * 0.22);
    const y = gestureHintVisible ? Math.max(H * 0.31, gestureHintY + 96) : H * 0.31;
    drawText(t("TARGET"), W / 2, y - 8, 20, alpha * 0.78);
    drawText(String(target), W / 2, y + 25, 34, alpha);
  }

  function drawMainGestureHintOverlay(time) {
    if (state.mainGestureHintTimer <= 0 || state.gameOver || state.paused || !shouldShowMainGestureHint()) return;
    const fadeIn = Math.min(1, (5.2 - state.mainGestureHintTimer) / 0.35);
    const fadeOut = Math.min(1, state.mainGestureHintTimer / 0.55);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0) return;
    const y = Math.max(safeArea.top + 112, H * 0.22);
    const width = Math.min(W - 30, 300);
    const height = 92;
    const line1 = t("DOUBLE TAP POPS READY DROPS");
    const line2 = t("TRIPLE TAP RESETS TIMER");
    const titleSize = fitTextSize(t("GESTURE TIP"), isChineseUi ? 20 : 21, 13, width - 34);
    const lineSize = Math.min(
      fitTextSize(line1, isChineseUi ? 13.5 : 13.5, 8.5, width - 34),
      fitTextSize(line2, isChineseUi ? 13.5 : 13.5, 8.5, width - 34)
    );
    ctx.save();
    ctx.globalAlpha = alpha * 0.78;
    roundedRect(W / 2 - width / 2, y - height / 2, width, height, 18);
    ctx.fillStyle = "rgba(28,72,44,0.74)";
    ctx.fill();
    ctx.globalAlpha = alpha * 0.52;
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(235,255,220,0.72)";
    ctx.stroke();
    ctx.restore();
    drawText(t("GESTURE TIP"), W / 2, y - 24, titleSize, alpha);
    drawText(line1, W / 2, y + 5, lineSize, alpha * 0.96);
    drawText(line2, W / 2, y + 25, lineSize, alpha * 0.96);
  }

  function drawLiquaReferenceDebugOverlay() {
    if (!debugLiquaReference || state.screen !== "game") return;
    const config = levelConfig[state.level] || {};
    const levelNumber = campaignLevelNumberForConfig(config);
    const referenceConfig = config.ipaMode === "campaign" ? liquaReference?.getLevelConfig?.(levelNumber) : null;
    const activeBlob = state.controlledId !== null
      ? state.blobs.find((blob) => blob.id === state.controlledId)
      : state.blobs.find((blob) => blob.type === "normal");
    const groupCount = blobGroupCount(activeBlob);
    const totalDrops = blobTotalDrops(activeBlob);
    const lines = [
      `level: ${levelNumber}`,
      `target: ${hudTargetValue() ?? "none"}`,
      `speciesCount: ${referenceConfig?.speciesCount ?? config.speciesCount ?? config.colorCount ?? "v2"}`,
      `pressure: ${referenceConfig?.pressure ?? config.ipaPressure ?? "v2"}`,
      `spawnPeriod: ${referenceConfig?.spawnPeriod ?? config.spawnInterval ?? "v2"}`,
      `modifier: ${referenceConfig?.modifier ?? config.ipaModifier ?? config.mod ?? "v2"}`,
      `rules: ${liquaReferenceActive("USE_LIQUA_LEVELS") ? "liqua-reference" : "v2"}`,
      `physics: ${liquaReferenceActive("USE_LIQUA_PAIR_PHYSICS") ? "liqua-reference" : (liquaReferenceActive("USE_LIQUA_RADIUS") ? "hybrid" : "v2")}`,
      `flags L/S/R/C/Sc/P: ${Number(!!liquaFlags.USE_LIQUA_LEVELS)}/${Number(!!liquaFlags.USE_LIQUA_SPAWN)}/${Number(!!liquaFlags.USE_LIQUA_RADIUS)}/${Number(!!liquaFlags.USE_LIQUA_COLLAPSE_RULES)}/${Number(!!liquaFlags.USE_LIQUA_SCORE)}/${Number(!!liquaFlags.USE_LIQUA_POWERUP_PRESETS)}`,
      `groupCount: ${groupCount}`,
      `totalDrops: ${totalDrops}`,
      `canCollapse: ${liquaReference?.canCollapse?.(groupCount) ?? "n/a"}`,
      `score: totalDrops; bonus: 3*totalDrops`,
      `next species: ${liquaReferenceActive("USE_LIQUA_SPAWN") ? "adaptive liqua-reference" : "v2 random"}`,
    ];
    const x = safeArea.left + 10;
    const y = safeArea.top + 96;
    const width = 214;
    const lineHeight = 11;
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = "rgba(0,0,0,0.58)";
    roundedRectPath(x - 6, y - 12, width, lines.length * lineHeight + 16, 8);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.fillStyle = "rgba(235,255,245,0.9)";
    for (let i = 0; i < lines.length; i += 1) {
      ctx.fillText(lines[i], x, y + i * lineHeight);
    }
    ctx.restore();
  }

  function paintParticles(dt) {
    paintParticleList(state.particles, dt);
  }

  function paintParticleList(particles, dt) {
    const maxParticles = lowPerformanceMode ? 90 : 220;
    if (particles.length > maxParticles) particles.splice(0, particles.length - maxParticles);
    const skipStep = lowPerformanceMode && particles.length > 45 ? 2 : 1;
    for (let index = 0; index < particles.length; index++) {
      const p = particles[index];
      p.life -= dt;
      p.vy += 0.07;
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      if (skipStep > 1 && index % skipStep !== 0) continue;
      if (p.gloss) {
        p.vy += 0.09;
        const k = Math.max(0, Math.min(1, p.life / 0.5));
        const r = p.r * (0.35 + 0.65 * k);
        ctx.globalAlpha = Math.min(1, p.life * 2.2);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (p.light && !lowPerformanceMode) {
          ctx.fillStyle = p.light;
          ctx.beginPath();
          ctx.arc(p.x - r * 0.3, p.y - r * 0.35, r * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    let writeIndex = 0;
    for (const p of particles) {
      if (p.life > 0) particles[writeIndex++] = p;
    }
    particles.length = writeIndex;
  }

  // Education pop: the same glossy droplets + mist as explodeBlob, colored by both pair colors.
  function spawnEducationPopSplash(particles, x, y, r, colorList) {
    const list = (Array.isArray(colorList) ? colorList : [colorList]).filter((c) => c && c.fill);
    if (!list.length) return;
    const palettes = list.map((c) => (c.glow ? juicyDropColors(c) : null));
    const dropletCount = lowPerformanceMode ? 14 : 22;
    for (let p = 0; p < dropletCount; p++) {
      const k = p % list.length;
      const angle = (p / dropletCount) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 2.6 + Math.random() * 4.6;
      particles.push({
        x: x + Math.cos(angle) * r * 0.5,
        y: y + Math.sin(angle) * r * 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        r: 3 + Math.random() * Math.min(7, r * 0.16),
        color: palettes[k]?.splash || list[k].fill,
        light: palettes[k]?.splashLight,
        gloss: true,
        life: 0.7 + Math.random() * 0.4,
      });
    }
    if (!lowPerformanceMode) {
      for (let p = 0; p < 10; p++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 5 + Math.random() * 5;
        particles.push({
          x, y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1,
          r: 1.2 + Math.random() * 1.8,
          color: palettes[p % list.length]?.splashLight || "#fff",
          life: 0.35 + Math.random() * 0.25,
        });
      }
    }
  }

  // Victory "final wave": remaining drops pop in a chain (top to bottom) for bonus points
  // before the result window appears.
  // Zen / keep-up: once per run, celebrate passing the previous best score.
  const runRecord = { serial: -1, base: 0, shown: false };
  function checkRunRecordBanner() {
    if (!isIpaZen() && !isIpaKeepUp()) return;
    if (runRecord.serial !== state.resetSerial) {
      runRecord.serial = state.resetSerial;
      runRecord.base = isIpaZen() ? state.endlessBestScore : state.keepUpBestScore;
      runRecord.shown = false;
    }
    if (runRecord.shown || runRecord.base <= 0 || state.score <= runRecord.base) return;
    runRecord.shown = true;
    addFloatingScore(t("NEW RECORD!"), W / 2, H * 0.32, 30, 1.8, "#fff2a0");
    playSfx("bonus", 0.9, 1.1);
    resultFxBurst(W / 2, H * 0.32, 26);
  }

  // Campaign: best score per level, compared when the result window opens.
  function updateLevelBestRecord() {
    state.resultNewRecord = false;
    if (levelConfig[state.level]?.ipaMode !== "campaign") return;
    let bests = {};
    try { bests = JSON.parse(localStorage.getItem("liquaLevelBest") || "{}") || {}; } catch {}
    const key = String(state.level);
    const prev = Number(bests[key]) || 0;
    const score = Math.round(hudScoreValue());
    if (score > prev) {
      state.resultNewRecord = prev > 0;
      bests[key] = score;
      try { localStorage.setItem("liquaLevelBest", JSON.stringify(bests)); } catch {}
    }
  }

  function resultFxBurst(x, y, count) {
    for (let i = 0; i < count; i++) {
      const palette = DROP_BUTTON_PALETTES[i % DROP_BUTTON_PALETTES.length];
      const a = (i / count) * Math.PI * 2;
      const speed = 2.5 + Math.random() * 4;
      state.particles.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 2,
        r: 2.5 + Math.random() * 3.5,
        color: palette[1],
        light: palette[0],
        gloss: true,
        life: 0.8 + Math.random() * 0.4,
        maxLife: 1.2,
      });
    }
  }

  function drawNewRecordBadge(x, y, age) {
    const appearAt = 1.25;
    const p = clamp01((age - appearAt) / 0.35);
    if (p <= 0) return;
    if (!state.resultRecordSounded) {
      state.resultRecordSounded = true;
      playSfx("bonus", 0.9, 1.08);
    }
    const label = t("NEW RECORD!");
    const size = isChineseUi ? 13 : 12;
    ctx.save();
    ctx.font = `900 ${size}px ${uiFont}`;
    const w = ctx.measureText(label).width + 18;
    const h = size + 12;
    ctx.translate(x, y);
    ctx.rotate(-0.16);
    const s = easeOutBack(p) * (1 + Math.sin(age * 5) * 0.03);
    ctx.scale(s, s);
    roundedRectPath(-w / 2, -h / 2, w, h, h / 2);
    const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    grad.addColorStop(0, "#ffe27a");
    grad.addColorStop(1, "#f29a1c");
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(120,60,0,0.45)";
    ctx.stroke();
    roundedRectPath(-w / 2 + 4, -h / 2 + 2, w - 8, h * 0.36, h * 0.18);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.16);
    ctx.scale(easeOutBack(p), easeOutBack(p));
    drawOutlinedText(label, 0, 1, size, "#fff", "rgba(110,50,0,0.55)");
    ctx.restore();
    if (p < 1) {
      ctx.save();
      ctx.globalAlpha *= (1 - p) * 0.8;
      ctx.strokeStyle = "#fff6a8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 18 + p * 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function startLevelFinale() {
    state.finale = null;
    if (!isCoreProgressCampaignLevel()) return;
    const list = state.blobs
      .filter((b) => !b.exploding && !b.pendingExplosion && b.type === "normal" && !b.isSecret)
      .sort((a, b) => a.y - b.y)
      .slice(0, 18);
    if (!list.length) return;
    state.finale = { ids: list.map((b) => b.id), nextAt: performance.now() / 1000 + 0.4, step: 0, endAt: Infinity, bonus: 0 };
  }

  function levelFinaleActive() {
    return !!state.finale;
  }

  function updateLevelFinale() {
    const f = state.finale;
    if (!f) return false;
    const now = performance.now() / 1000;
    if (state.paused) {
      f.nextAt = now + 0.2;
      return true;
    }
    if (now - f.nextAt > 1) f.nextAt = now;
    while (f.ids.length && now >= f.nextAt) {
      const id = f.ids.shift();
      f.nextAt += Math.max(0.06, 0.13 - f.step * 0.005);
      const b = state.blobs.find((x) => x.id === id);
      if (!b) continue;
      f.step++;
      const bonus = 1 + Math.floor(f.step / 4);
      f.bonus += bonus;
      state.levelProgress += bonus;
      spawnEducationPopSplash(state.particles, b.x, b.y, b.r, [b.color]);
      const colors = b.color?.glow ? juicyDropColors(b.color) : null;
      addFloatingScore(`+${bonus}`, b.x, b.y - b.r * 0.3, 18 + Math.min(10, f.step * 0.7), 0.9, colors?.scoreText);
      playSfx("pop", 0.75, Math.min(1.9, 0.92 + f.step * 0.055));
      state.scorePulse = Math.min(1, state.scorePulse + 0.35);
      if (state.controlledId === id) {
        state.controlledId = null;
        state.selected.clear();
      }
      state.blobs = state.blobs.filter((x) => x.id !== id);
    }
    if (!f.ids.length && !Number.isFinite(f.endAt)) f.endAt = now + 0.6;
    if (now >= f.endAt) {
      state.finale = null;
      return false;
    }
    return true;
  }

  function levelCompleteContinueRect() {
    return resultCardLayout(resultKind()).button;
  }

  function advancePhysics(frameDt) {
    // Bound catch-up work without discarding the previous fractional step.
    physicsAccumulator += Math.min(FIXED_PHYSICS_STEP * MAX_PHYSICS_SUBSTEPS, Math.max(0, frameDt));
    let substeps = 0;
    while (physicsAccumulator + 1e-9 >= FIXED_PHYSICS_STEP && substeps < MAX_PHYSICS_SUBSTEPS) {
      if (debugPerf) measurePhysicsWork(physics, [FIXED_PHYSICS_STEP], true);
      else physics(FIXED_PHYSICS_STEP);
      physicsAccumulator -= FIXED_PHYSICS_STEP;
      substeps++;
      if (state.gameOver || isLevelComplete()) break;
    }
    if (substeps >= MAX_PHYSICS_SUBSTEPS && physicsAccumulator >= FIXED_PHYSICS_STEP) {
      physicsAccumulator %= FIXED_PHYSICS_STEP;
    }
  }

  function measurePhysicsWork(run, args, countStep) {
    const started = performance.now();
    try { return run(...args); }
    finally {
      perfStats.physicsMs += performance.now() - started;
      if (countStep) perfStats.steps++;
    }
  }

  function recordFramePerformance(started, elapsed) {
    perfStats.frames++;
    perfStats.cpuMs += performance.now() - started;
    if (elapsed > 0.05) perfStats.longFrames++;
    const now = performance.now();
    const duration = now - perfStats.startedAt;
    if (duration < 1000) return;
    const frames = perfStats.frames;
    // CPU timings exclude GPU/compositor work. No network telemetry.
    window.liquaPerf = {
      fps: Math.round(frames * 1000 / duration),
      frameCpuMs: +(perfStats.cpuMs / frames).toFixed(2),
      physicsCpuMs: +(perfStats.physicsMs / frames).toFixed(2),
      otherCpuMs: +(Math.max(0, perfStats.cpuMs - perfStats.physicsMs) / frames).toFixed(2),
      stepsPerFrame: +(perfStats.steps / frames).toFixed(2),
      longFrames: perfStats.longFrames,
            screen: state.screen,
    };
    console.debug("[Liqua performance]", window.liquaPerf);
    Object.assign(perfStats, { frames: 0, cpuMs: 0, physicsMs: 0, steps: 0, longFrames: 0, flatReflections: 0, warpedReflections: 0, startedAt: now });
  }

  function drawGame(dt) {
    const frameTime = performance.now() / 1000;
    const levelComplete = isLevelComplete();
    const followingLevel = nextLevelKey();
    const nextLevelExists = followingLevel !== null;
    if (levelComplete && !state.completionSoundPlayed) {
      state.completionSoundPlayed = true;
      playSfx("complete");
      if (levelConfig[state.level]?.ipaMode === "campaign") evaluateLevelStars();
      startLevelFinale();
      bumpStat("levelsWon");
      saveStats(true);
      if (isIpaCampaign()) {
        const unlocked = Math.min(ipaLevelPresets.length - 1, levelConfig[state.level].ipaPresetIndex + 1);
        state.ipaUnlockedStage = Math.max(state.ipaUnlockedStage, unlocked);
        try {
          localStorage.setItem("liquaIpaUnlockedStage", String(state.ipaUnlockedStage));
        } catch {}
      }
    }
    if (!state.paused && !state.gameOver && !levelComplete && state.dangerTimer !== null) {
      state.dangerTimer -= dt;
      if (state.dangerTimer <= 0) {
        state.gameOver = true;
        state.gameOverReason = "NO SPACE";
      }
    }
    if (!state.paused && !state.gameOver && !levelComplete && Number.isFinite(state.timer) && state.timer <= 0) {
      state.gameOver = true;
      state.gameOverReason = "TIME";
    }
    const ended = state.gameOver || (levelComplete && !nextLevelExists) || state.timer <= 0;
    const isDanger = state.dangerTimer !== null && !state.gameOver && !levelComplete;
    if (isDanger) state.levelDangerSeen = true;
    
    if (!ended && !state.paused && !powerUpUnlockOverlayVisible() && !state.powerUpIntroPending && !state.powerUpIntroActive && !state.secretIntroActive && Number.isFinite(state.timer)) {
      state.timer = Math.max(0, state.timer - dt);
      if (!levelComplete && state.timer <= 0) {
        state.gameOver = true;
        state.gameOverReason = "TIME";
      }
    }
    if (isDanger && !state.dangerSoundActive) {
      state.dangerSoundActive = true;
      playSfx("pressure");
    } else if (!isDanger) {
      state.dangerSoundActive = false;
    }
    if (state.gameOver && !state.gameOverSoundPlayed) {
      state.gameOverSoundPlayed = true;
      playSfx(state.gameOverReason === "SNAIL LOST" ? "alarm" : "lost");
    }
    updateHudScore(dt);
    updatePendingReadyPop();
    if (!ended && !state.paused) drainExplosionQueue();
    ctx.save();
    if (state.shake > 0.05) {
      const amplitude = state.shake;
      const shakeX = (Math.random() - 0.5) * amplitude;
      const shakeY = (Math.random() - 0.5) * amplitude;
      const overscan = 1 + Math.min(0.035, amplitude / 520);
      ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
      ctx.scale(overscan, overscan);
      ctx.translate(-W / 2, -H / 2);
      state.shake *= 0.82;
    } else {
      state.shake = 0;
    }
    leafBackground();
    updateGlareTilt(dt);
    drawComboScreenFlash(dt);
    ctx.save();
    if (!ended && !state.paused) advancePhysics(dt);
    else physicsAccumulator = 0;
    if (!ended && !state.paused) updateWaves(dt);
    checkRunRecordBanner();
    if (isIpaZen()) saveEndlessBestScore();
    if (isIpaKeepUp()) saveKeepUpBestScore();
    if (isDailyChallenge()) saveDailyBest();
    drawAttachedPowerUps();
    paintMergeAbsorptions(dt);
    for (const b of state.blobs) drawBlob(b);
    drawPowerUpFlights();
    paintMergeBursts();
    drawWaves();
    drawTornadoField();
    drawPearlHarmonizerField();
    if (!hideEdgeGameplayBugs()) {
      for (const bug of state.bugs) drawBug(bug);
    }
    const hideBonusBugs = isIpaTutorial() || isIpaZen()
      || hideEdgeGameplayBugs()
      || (isIpaCampaign() && levelConfig[state.level]?.ipaPresetIndex === 0);
    // Left progress stem removed by request.
    // if (!hideBonusBugs) drawProgressBug();
    paintParticles(dt);
    drawBonusBugBursts(dt);
    paintFloatingScores(dt);
    paintGoalRewardFlights(dt);
    drawLevel4WaveField();
    drawFreezeOverlay();
    ctx.restore();
    
    // Danger pulsing overlay
    if (isDanger) {
      const pulse = (Math.sin(frameTime * 9) + 1) * 0.5;
      const pulseAlpha = 0.18 + pulse * 0.24;
      ctx.fillStyle = `rgba(255, 0, 0, ${pulseAlpha})`;
      ctx.fillRect(0, 0, W, H);
      const edgeGradient = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.18, W / 2, H / 2, Math.max(W, H) * 0.58);
      edgeGradient.addColorStop(0, "rgba(255,0,0,0)");
      edgeGradient.addColorStop(1, `rgba(120,0,0,${0.28 + pulse * 0.22})`);
      ctx.fillStyle = edgeGradient;
      ctx.fillRect(0, 0, W, H);
      const dangerAlpha = 0.78 + pulse * 0.22;
      ctx.save();
      ctx.shadowColor = `rgba(255,0,0,${0.65 + pulse * 0.25})`;
      ctx.shadowBlur = 18 + pulse * 18;
      const dangerLabel = t("DANGER");
      const dangerSize = fitTextSize(
        dangerLabel,
        isChineseUi ? 34 : 36,
        20,
        W - safeArea.left - safeArea.right - 72
      );
      drawText(dangerLabel, W / 2, H / 2 - 18, dangerSize, dangerAlpha);
      drawText(String(Math.max(0, Math.ceil(state.dangerTimer))), W / 2, H / 2 + 28, 32, dangerAlpha);
      ctx.restore();
    }
    
    drawSwipeHint();
    drawMenuBackButton(frameTime);
    drawShakeButton(frameTime);
    drawWaveButton(frameTime);
    drawTargetIntro(frameTime);
    if (Number.isFinite(state.timer)) drawText(formatTimer(), W / 2, safeArea.top + 34, 34);
    drawHudScore(frameTime);
    drawComboMeter();
    if (!state.paused) {
      // The pause screen puts its music button here, so the badge steps aside.
      const badge = hudBadgeLayout();
      drawHudBadge(badge.text, badge.x, badge.y, badge.size);
    }
    drawMergeStressSpawnButton(frameTime);
    drawLiquaReferenceDebugOverlay();
    if (isIpaZen()) {
      drawText(`${t("BEST")} ${state.endlessBestScore}`, safeArea.left + 58, H - safeArea.bottom - 24, 14, 0.72);
      drawText(`${Math.floor(state.elapsedTime)}s`, W / 2, safeArea.top + 62, 14, 0.68);
    }
    if (isIpaKeepUp()) {
      drawText(`${t("BEST")} ${state.keepUpBestScore}`, safeArea.left + 58, H - safeArea.bottom - 24, 14, 0.72);
    }
    
    if (levelComplete) {
      if (updateLevelFinale()) {
        ctx.restore();
        return;
      }
      drawLevelResultModal(frameTime);
      ctx.restore();
      return;
    }
    if (state.gameOver) {
      drawGameOverModal();
      ctx.restore();
      return;
    }
    if (state.timer <= 0) {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, 0, W, H);
      drawText(t("TIME"), W / 2, H / 2 - 20, isChineseUi ? 42 : 44);
      drawText(t("tap for menu"), W / 2, H / 2 + 30, isChineseUi ? 17 : 18, 0.8);
    }
    drawMainGestureHintOverlay(frameTime);
    drawTutorialOverlay();
    drawPowerUpUnlockOverlay();
    drawSecretDropIntroOverlay();
    drawLevel2HelperOverlay();
    drawLevel3HelperOverlay();
    drawLevel4HelperOverlay();
    drawLevel5HelperOverlay();
    drawLevel6HelperOverlay();
    drawLevel7HelperOverlay();
    if (state.paused) drawPauseOverlay();
    ctx.restore();
  }

  function pointer(evt) {
    // Convert client coordinates directly to virtual coordinates
    return {
      x: (evt.clientX - canvasClientRect.left) / scale,
      y: (evt.clientY - canvasClientRect.top) / scale,
    };
  }

  canvas.addEventListener("pointerdown", (evt) => {
    evt.preventDefault();
    requestMotionPermissionFromGesture();
    const p = pointer(evt);
    activePointers.set(evt.pointerId, p);
    lastTapPoint = { x: p.x, y: p.y, at: performance.now() };
    syncMusic();
    if (state.screen === "education") {
      educationMode.pointerDown(p);
      return;
    }
    if (state.screen === "menu" && dailyPopupVisible()) {
      if (dailyRewardAvailable()) claimDailyReward();
      return;
    }
    if (state.screen === "menu" && menuLogoHit(p, evt.pointerId)) {
      try { canvas.setPointerCapture(evt.pointerId); } catch {}
      return;
    }
    const targetScore = getTargetScore();
    const levelComplete = isLevelComplete();
    const followingLevel = nextLevelKey();
    const nextLevelExists = followingLevel !== null;

    if (state.screen === "game" && powerUpUnlockOverlayVisible()) {
      handlePowerUpUnlockOverlayTap(p);
      return;
    }


    if (state.screen === "game" && isIpaMode() && activePointers.size >= 2 && !state.paused) {
      popIpaTimedDrops();
      state.pointer.active = false;
      return;
    }
    
    if (state.screen === "levelSelect") {
      // Back button
      if (p.x > safeArea.left && p.x < safeArea.left + 80 && p.y > safeArea.top && p.y < safeArea.top + 80) {
        playSfx("ui");
        state.screen = "menu";
        enterMenuContext("main", 1);
        return;
      }
      if (state.levelSelectMode === "ipa") {
        levelGridPointerDown(p, evt.pointerId);
        try { canvas.setPointerCapture(evt.pointerId); } catch {}
        return;
      }
      state.levelSelectGesture = {
        pointerId: evt.pointerId,
        startX: p.x,
        startY: p.y,
        lastY: p.y,
        startIndex: state.activeLevelSelect,
        moved: false,
      };
      try { canvas.setPointerCapture(evt.pointerId); } catch {}
      return;
    }
    
    if (state.screen === "menu") {
      if (state.menuContext !== "logs") {
        const infoButton = infoButtonRect();
        const infoDistance = Math.hypot(p.x - infoButton.x, p.y - infoButton.y);
        if (infoDistance <= infoButton.r * 1.35) {
          playSfx("ui");
          state.infoOpen = !state.infoOpen;
          state.settingsOpen = false;
          return;
        }
        const musicButton = musicButtonRect();
        const musicDistance = Math.hypot(p.x - musicButton.x, p.y - musicButton.y);
        if (musicDistance <= musicButton.r * 1.35) {
          toggleMusic();
          return;
        }
        const settingsButton = settingsButtonRect();
        const settingsDistance = Math.hypot(p.x - settingsButton.x, p.y - settingsButton.y);
        if (settingsDistance <= settingsButton.r * 1.35) {
          playSfx("ui");
          state.settingsOpen = !state.settingsOpen;
          state.infoOpen = false;
          return;
        }
      }
      if (state.infoOpen) {
        const panel = infoPanelRect();
        const insidePanel = p.x > panel.x && p.x < panel.x + panel.w && p.y > panel.y && p.y < panel.y + panel.h;
        if (!insidePanel) state.infoOpen = false;
        else if (handlePowerUpGuideTap(p)) playSfx("ui");
        return;
      }
      if (state.settingsOpen) {
        const hit = settingsHitRects();
        if (state.statsOpen) {
          playSfx("ui");
          state.statsOpen = false;
          if (!pointInsideRect(p, hit.panel)) state.settingsOpen = false;
          return;
        }
        if (pointInsideRect(p, hit.stats)) {
          playSfx("ui");
          saveStats(true);
          state.statsOpen = true;
          return;
        }
        if (p.x > hit.english.x && p.x < hit.english.x + hit.english.w && p.y > hit.english.y && p.y < hit.english.y + hit.english.h) {
          playSfx("ui");
          setUiLanguage("en");
          return;
        }
        if (p.x > hit.chinese.x && p.x < hit.chinese.x + hit.chinese.w && p.y > hit.chinese.y && p.y < hit.chinese.y + hit.chinese.h) {
          playSfx("ui");
          setUiLanguage("zh");
          return;
        }
        if (p.x > hit.russian.x && p.x < hit.russian.x + hit.russian.w && p.y > hit.russian.y && p.y < hit.russian.y + hit.russian.h) {
          playSfx("ui");
          setUiLanguage("ru");
          return;
        }
        if (p.x > hit.kazakh.x && p.x < hit.kazakh.x + hit.kazakh.w && p.y > hit.kazakh.y && p.y < hit.kazakh.y + hit.kazakh.h) {
          playSfx("ui");
          setUiLanguage("kk");
          return;
        }
        if (p.x > hit.belarusian.x && p.x < hit.belarusian.x + hit.belarusian.w && p.y > hit.belarusian.y && p.y < hit.belarusian.y + hit.belarusian.h) {
          playSfx("ui");
          setUiLanguage("be");
          return;
        }
        if (p.x > hit.tatar.x && p.x < hit.tatar.x + hit.tatar.w && p.y > hit.tatar.y && p.y < hit.tatar.y + hit.tatar.h) {
          playSfx("ui");
          setUiLanguage("tt");
          return;
        }
        if (pointInsideRect(p, hit.ambient)) {
          toggleAmbient();
          playSfx("ui");
          return;
        }
        if (pointInsideRect(p, hit.sfx)) {
          toggleSfx();
          playSfx("ui");
          return;
        }
        if (pointInsideRect(p, hit.haptics)) {
          playSfx("ui");
          toggleHaptics();
          return;
        }
        const insidePanel = p.x > hit.panel.x && p.x < hit.panel.x + hit.panel.w && p.y > hit.panel.y && p.y < hit.panel.y + hit.panel.h;
        if (!insidePanel) state.settingsOpen = false;
        return;
      }
      if (state.menuContext !== "logs") {
        for (const bug of menuBugSpots()) {
          if (Math.hypot(p.x - bug.x, p.y - bug.y) <= 34) {
            playSfx("bugFlap");
            const nowSeconds = performance.now() / 1000;
            if (nowSeconds - state.menuBugLastTapTime < 0.38) {
              state.menuBugLastTapTime = 0;
              state.menuBugMessageUntil = 0;
              enterMenuContext("logs", 0);
              return;
            }
            state.menuBugLastTapTime = nowSeconds;
            state.menuBugMessageUntil = nowSeconds + 2.2;
            state.menuBugMessageX = Math.min(W - safeArea.right - 62, bug.x + 38);
            state.menuBugMessageY = Math.max(safeArea.top + 42, bug.y - 22);
            return;
          }
        }
      }
      if (menuDropHit(p)) return;
      state.menuGesture = {
        pointerId: evt.pointerId,
        startX: p.x,
        startY: p.y,
        lastY: p.y,
        startIndex: state.activeMenuItem,
        moved: false,
      };
      try { canvas.setPointerCapture(evt.pointerId); } catch {}
      return;
    }
    
    // Handle level completion or game over
    if (levelComplete && levelFinaleActive()) return;
    if (levelComplete && nextLevelExists) {
      const continueButton = levelCompleteContinueRect();
      if (
        p.x >= continueButton.x
        && p.x <= continueButton.x + continueButton.w
        && p.y >= continueButton.y
        && p.y <= continueButton.y + continueButton.h
      ) {
        playSfx("ui");
        resetGame(followingLevel);
        return;
      }
      const menuButton = resultCardLayout(resultKind()).menu;
      if (p.x >= menuButton.x && p.x <= menuButton.x + menuButton.w && p.y >= menuButton.y && p.y <= menuButton.y + menuButton.h) {
        playSfx("ui");
        state.screen = "menu";
      }
      return;
    }
    if (state.gameOver) {
      const restart = gameOverRestartRect();
      const menu = gameOverMenuRect();
      if (p.x > restart.x && p.x < restart.x + restart.w && p.y > restart.y && p.y < restart.y + restart.h) {
        playSfx("ui");
        resetGame(state.level);
      } else if (p.x > menu.x && p.x < menu.x + menu.w && p.y > menu.y && p.y < menu.y + menu.h) {
        playSfx("ui");
        state.screen = "menu";
      }
      return;
    }
    if (state.timer <= 0 || (levelComplete && !nextLevelExists)) {
      state.screen = "menu";
      return;
    }
    
    if (state.paused) {
      if (pauseMusicButtonHit(p)) {
        toggleMusic();
        state.pauseGesture = null;
        return;
      }
      const hitIndex = pauseIndexAtPoint(p);
      if (hitIndex >= 0) selectPauseItem(hitIndex);
      state.pauseGesture = {
        pointerId: evt.pointerId,
        startX: p.x,
        startY: p.y,
        lastY: p.y,
        startIndex: state.pauseActiveIndex,
        startedOnItem: hitIndex >= 0,
        moved: false,
      };
      try { canvas.setPointerCapture(evt.pointerId); } catch {}
      return;
    }

    if (hudTargetValue() !== null && hudScoreHit(p)) {
      playSfx("ui", 0.45);
      state.targetScorePeekTimer = 2.2;
      state.pointer.active = false;
      return;
    }

    if (p.x > safeArea.left && p.x < safeArea.left + 60 && p.y > safeArea.top && p.y < safeArea.top + 60) {
      playSfx("ui");
      state.paused = true;
      resetPauseSelector();
      state.pointer.active = false;
      return;
    }
    if (mergeStressSpawnButtonHit(p)) {
      spawnMergeStressBatch();
      state.pointer.active = false;
      return;
    }
    if (shakeButtonHit(p)) {
      triggerIpaShake();
      state.pointer.active = false;
      return;
    }
    if (waveButtonHit(p)) {
      activateSpiralWave();
      state.pointer.active = false;
      return;
    }
    state.pointer.x = p.x;
    state.pointer.y = p.y;
    state.pointer.active = true;
    if (isTutorialLevel()) {
      state.tutorialDragStart = { x: p.x, y: p.y };
    }
    let hit = null;
    for (let i = state.blobs.length - 1; i >= 0; i--) {
      const b = state.blobs[i];
      if (!b.frozenVoid && Math.hypot(p.x - b.x, p.y - b.y) <= b.r * 1.35) {
        hit = b;
        break;
      }
    }
    if (hit) {
      const now = performance.now();
      const tapWindow = isIpaTutorial() && state.tutorialStep === "reset" ? 520 : 360;
      const isDoubleTap = state.lastTapBlobId === hit.id && now - state.lastTapTime < tapWindow;
      const tapCount = isDoubleTap ? state.lastTapCount + 1 : 1;
      if (isDoubleTap && isIpaTutorial() && state.tutorialPopCount === 0 && hit.type === "normal") {
        state.pointer.active = false;
        state.pendingReadyPop = null;
        addFloatingScore(t("WAIT FOR TIMER"), hit.x, hit.y - hit.r * 0.55, isChineseUi ? 15 : 14, 0.85);
        resetTapChain();
        return;
      }
      if (isDoubleTap && hit.type === "bomb") {
        state.pointer.active = false;
        detonateBomb(hit);
        state.pendingReadyPop = null;
        resetTapChain();
        return;
      }
      if (isDoubleTap && hit.type === "pearl" && state.activePearlHarmonizer?.pearlId === hit.id) {
        state.pointer.active = false;
        triggerPearlHarmonizer(state.activePearlHarmonizer);
        state.pendingReadyPop = null;
        resetTapChain();
        return;
      }
      if (isDoubleTap && tapCount >= 3 && isIpaMode() && hit.type === "normal") {
        state.pointer.active = false;
        state.pendingReadyPop = null;
        if (!resetReadyDropTimer(hit)) {
          addFloatingScore(t("MERGE MORE"), hit.x, hit.y - hit.r * 0.55, isChineseUi ? 16 : 15, 0.8);
        }
        resetTapChain();
        return;
      }
      if (isDoubleTap && tapCount === 2 && isIpaMode() && hit.type === "normal") {
        state.pointer.active = false;
        if (hit.popTimer !== null) {
          scheduleReadyDropPop(hit, now);
        } else {
          addFloatingScore(t("MERGE MORE"), hit.x, hit.y - hit.r * 0.55, isChineseUi ? 16 : 15, 0.8);
        }
        state.lastTapBlobId = hit.id;
        state.lastTapTime = now;
        state.lastTapCount = 2;
        return;
      }
      if (isDoubleTap && canDoubleTapPop(hit)) {
        doubleTapPop(hit);
        state.pendingReadyPop = null;
        resetTapChain();
        return;
      }
      if (isDoubleTap && hit.type === "normal") {
        state.pointer.active = false;
        addFloatingScore(t("MERGE MORE"), hit.x, hit.y - hit.r * 0.55, isChineseUi ? 16 : 15, 0.8);
        state.pendingReadyPop = null;
        resetTapChain();
        return;
      }
      state.lastTapBlobId = hit.id;
      state.lastTapTime = now;
      state.lastTapCount = 1;
      state.controlledId = hit.id;
      state.selected = new Set([hit.id]);
    }
  });

  canvas.addEventListener("pointermove", (evt) => {
    evt.preventDefault();
    const p = pointer(evt);
    if (state.screen === "education") {
      educationMode.pointerMove(p);
      return;
    }
    if (menuLogoPointerMove(p, evt.pointerId)) return;
    if (state.screen === "levelSelect" && levelGrid.gesture?.pointerId === evt.pointerId) {
      levelGridPointerMove(p);
      return;
    }
    if (state.screen === "levelSelect" && state.levelSelectGesture?.pointerId === evt.pointerId) {
      const gesture = state.levelSelectGesture;
      if (state.levelSelectMode === "gameTypes") {
        gesture.lastY = p.y;
        return;
      }
      const deltaY = gesture.startY - p.y;
      const deltaX = p.x - gesture.startX;
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX) * 0.6) gesture.moved = true;
      if (gesture.moved) {
        const desiredIndex = gesture.startIndex + Math.round(deltaY / levelSelectSpacing());
        selectLevelSelectItem(desiredIndex);
      }
      gesture.lastY = p.y;
      return;
    }
    if (state.screen === "menu" && state.menuGesture?.pointerId === evt.pointerId) {
      const gesture = state.menuGesture;
      if (state.menuContext === "logs") {
        const deltaY = p.y - gesture.lastY;
        if (Math.abs(p.y - gesture.startY) > 6 || Math.abs(p.x - gesture.startX) > 12) gesture.moved = true;
        state.logsScrollOffset += deltaY;
        clampLogsScroll();
        gesture.lastY = p.y;
        return;
      }
      const deltaY = gesture.startY - p.y;
      const deltaX = p.x - gesture.startX;
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX) * 0.6) gesture.moved = true;
      if (gesture.moved) {
        const desiredIndex = gesture.startIndex + Math.round(deltaY / menuSpacing());
        selectMenuItem(desiredIndex);
      }
      gesture.lastY = p.y;
      return;
    }
    if (state.screen === "game" && state.paused && state.pauseGesture?.pointerId === evt.pointerId) {
      const gesture = state.pauseGesture;
      const deltaY = gesture.startY - p.y;
      const deltaX = p.x - gesture.startX;
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX) * 0.6) gesture.moved = true;
      if (gesture.moved) {
        const desiredIndex = gesture.startIndex + Math.round(deltaY / pauseMenuLayout().spacing);
        selectPauseItem(desiredIndex);
      }
      gesture.lastY = p.y;
      return;
    }
    state.pointer.x = p.x;
    state.pointer.y = p.y;
    if (isTutorialLevel() && state.pointer.active && ["basics", "drag"].includes(state.tutorialStep) && state.tutorialDragStart) {
      const dx = p.x - state.tutorialDragStart.x;
      const dy = p.y - state.tutorialDragStart.y;
      if (Math.hypot(dx, dy) > 8) {
        state.tutorialHasDragged = true;
        setTutorialStep("make4");
      }
    }
  });

  canvas.addEventListener("pointerup", (evt) => {
    evt.preventDefault();
    const p = pointer(evt);
    activePointers.delete(evt.pointerId);
    if (state.screen === "education") {
      educationMode.pointerUp();
      return;
    }
    if (menuLogoPointerUp(evt.pointerId)) return;
    if (state.screen === "levelSelect" && levelGrid.gesture?.pointerId === evt.pointerId) {
      levelGridPointerUp(p);
      try { canvas.releasePointerCapture(evt.pointerId); } catch {}
      return;
    }
    if (state.screen === "levelSelect" && state.levelSelectGesture?.pointerId === evt.pointerId) {
      const gesture = state.levelSelectGesture;
      state.levelSelectGesture = null;
      if (state.levelSelectMode === "gameTypes") {
        const itemIndex = gameTypeItemIndexAtPoint(p);
        if (itemIndex >= 0 && itemIndex !== state.activeLevelSelect) {
          selectLevelSelectItem(itemIndex);
        } else if (itemIndex === state.activeLevelSelect) {
          const item = currentLevelSelectItems()[state.activeLevelSelect];
          playSfx("ui");
          if (item.label === "MAIN GAME") enterLevelSelect("ipa", 0);
          else resetGame(item.key);
        }
        try { canvas.releasePointerCapture(evt.pointerId); } catch {}
        return;
      }
      if (!gesture.moved && selectorHit(p, state.levelSelectBlobY)) {
        const item = currentLevelSelectItems()[state.activeLevelSelect];
        if (state.levelSelectMode === "ipa" && isIpaStageLocked(item)) {
          playSfx("impact", 0.55);
        } else {
          playSfx("ui");
          if (state.levelSelectMode === "gameTypes" && item.label === "MAIN GAME") {
            enterLevelSelect("ipa", 0);
          } else {
            resetGame(item.key);
          }
        }
      }
      try { canvas.releasePointerCapture(evt.pointerId); } catch {}
      return;
    }
    if (state.screen === "menu" && state.menuGesture?.pointerId === evt.pointerId) {
      const gesture = state.menuGesture;
      state.menuGesture = null;
      if (!gesture.moved) {
        if (selectorHit(p, state.menuBlobY)) activateMenuItem(currentMenuItems()[state.activeMenuItem]);
        else {
          const itemIndex = menuItemIndexAtPoint(p);
          if (itemIndex >= 0) selectMenuItem(itemIndex);
        }
      }
      try { canvas.releasePointerCapture(evt.pointerId); } catch {}
      return;
    }
    if (state.screen === "game" && state.paused && state.pauseGesture?.pointerId === evt.pointerId) {
      const gesture = state.pauseGesture;
      state.pauseGesture = null;
      if (!gesture.moved) {
        const hitIndex = pauseIndexAtPoint(p);
        if (hitIndex >= 0) selectPauseItem(hitIndex);
        if (gesture.startedOnItem || hitIndex >= 0) activatePauseItem(state.pauseActiveIndex);
      }
      try { canvas.releasePointerCapture(evt.pointerId); } catch {}
      return;
    }
    state.pointer.active = false;
  });

  canvas.addEventListener("pointercancel", (evt) => {
    evt.preventDefault();
    activePointers.delete(evt.pointerId);
    menuLogoPointerUp(evt.pointerId);
    if (state.screen === "education") {
      educationMode.pointerUp();
      return;
    }
    if (state.levelSelectGesture?.pointerId === evt.pointerId) state.levelSelectGesture = null;
    if (levelGrid.gesture?.pointerId === evt.pointerId) {
      levelGrid.gesture = null;
      levelGrid.pressIndex = -1;
    }
    if (state.menuGesture?.pointerId === evt.pointerId) state.menuGesture = null;
    if (state.pauseGesture?.pointerId === evt.pointerId) state.pauseGesture = null;
    state.pointer.active = false;
  });

  window.addEventListener("devicemotion", (evt) => {
    if (!isIpaMode() || state.screen !== "game" || state.paused || state.gameOver || isLevelComplete()) return;
    const hasLinearAcceleration = evt.acceleration && [evt.acceleration.x, evt.acceleration.y, evt.acceleration.z].some(Number.isFinite);
    const acceleration = hasLinearAcceleration ? evt.acceleration : evt.accelerationIncludingGravity;
    if (!acceleration) return;
    const now = performance.now();
    if (processMotionShakeSample(acceleration, now, hasLinearAcceleration)) triggerDeviceShake(now);
  });

  function triggerDeviceShake(now = performance.now()) {
    if (!isIpaMode() || state.screen !== "game" || state.paused || state.gameOver || isLevelComplete()) return false;
    if (now - lastShakePopTime <= SHAKE_COOLDOWN_MS) return false;
    lastShakePopTime = now;
    if (endlessShuffleAvailable()) return triggerEndlessShuffle();
    return triggerIpaShake();
  }

  // Endless modes: once per run, shaking the phone while the field is choking
  // tosses every drop up so the pile resettles in a new order.
  function endlessShuffleAvailable() {
    return (isIpaZen() || isIpaKeepUp()) && state.dangerTimer !== null && !state.shuffleUsed;
  }

  function triggerEndlessShuffle() {
    state.shuffleUsed = true;
    for (const b of state.blobs) {
      if (!b || b.enteringFromTop || b.exploding || b.pendingExplosion) continue;
      b.vy = -(4.5 + Math.random() * 3.5);
      b.vx = (Math.random() - 0.5) * 7;
      b.settleFrames = 0;
      b.squish = Math.max(b.squish || 0, 0.18);
      b.deformTimer = Math.max(b.deformTimer || 0, 0.35);
    }
    state.dangerTimer = Math.min(8, state.dangerTimer + 3);
    state.shake = Math.max(state.shake || 0, 14);
    addFloatingScore(t("SHUFFLE!"), W / 2, H * 0.36, 28, 1.3, "#bff3ff");
    playSfx("bonus", 0.8, 0.9);
    triggerHaptic("shuffle", { kind: "impact", style: "heavy", ms: 40, minInterval: 0.3 });
    return true;
  }

  function updateEndlessShuffleHint() {
    if (state.shuffleHintShown || !endlessShuffleAvailable()) return;
    if (!("DeviceMotionEvent" in window) || !(navigator.maxTouchPoints > 0)) return;
    state.shuffleHintShown = true;
    addFloatingScore(t("SHAKE TO SHUFFLE!"), W / 2, H * 0.3, isChineseUi ? 20 : 18, 2.2, "#ffffff");
  }

  window.addEventListener("likvapop-native-shake", () => triggerDeviceShake());

  function pruneInvalidRenderState() {
    state.blobs = state.blobs.filter((blob) => blob && Number.isFinite(blob.x) && Number.isFinite(blob.y) && Number.isFinite(blob.r) && blob.r > 0);
    state.particles = state.particles.filter((item) => item && Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.r)).slice(-220);
    state.waves = state.waves.filter((item) => item && Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.radius)).slice(-24);
    state.bonusBugBursts = state.bonusBugBursts.filter((item) => item && Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.size)).slice(-12);
    state.mergeBursts = state.mergeBursts.filter((item) => item && Number.isFinite(item.fromX) && Number.isFinite(item.fromY)).slice(-24);
    state.floatingScores = state.floatingScores.filter((item) => item && Number.isFinite(item.x) && Number.isFinite(item.y)).slice(-32);
    state.powerUpFlights = state.powerUpFlights.filter((item) => item && Number.isFinite(item.x) && Number.isFinite(item.y)).slice(-12);
  }

  function recoverFromRenderFailure(error, now) {
    renderFailureCount += 1;
    flickerDiag.renderErrors += 1;
    flickerDiag.lastEvent = `render error: ${String(error?.message || error).slice(0, 60)}`;
    flickerDiag.lastEventAt = performance.now();
    if (now - lastRenderFailureLogAt > 2000) {
      lastRenderFailureLogAt = now;
      console.error("[Liqua render recovered]", error);
    }
    try {
      pruneInvalidRenderState();
      canvas.width = Math.max(1, canvas.width);
      canvas.height = Math.max(1, canvas.height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#176f18";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (renderFailureCount >= 2) {
        targetRenderDpr = Math.max(1, Math.min(targetRenderDpr, 1.25));
        canvasPixelWidth = 0;
        canvasPixelHeight = 0;
        updateLayout();
      }
    } catch {}
  }

  // ===========================================================================
  // Visual polish: scene transitions, campaign level grid, result windows.
  // ===========================================================================

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const easeOutBack = (p) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  };
  const easeInOutCubic = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);

  // ---- Scene transitions ----------------------------------------------------
  // The previous frame is kept as a snapshot and peeled away by a growing,
  // gently wobbling liquid circle that starts where the player tapped.
  const SCENE_TRANSITION_DURATION = 0.55;
  const sceneTransition = { active: false, startedAt: 0, snapshot: null, originX: 0, originY: 0 };
  let lastSceneKey = null;
  let lastTapPoint = null;

  function currentSceneKey() {
    if (state.screen === "game") return `game|${state.level}|${state.resetSerial || 0}`;
    if (state.screen === "levelSelect") return `levelSelect|${state.levelSelectMode}`;
    if (state.screen === "menu") return `menu|${state.menuContext}`;
    return state.screen;
  }

  function beginSceneTransition(now) {
    if (!canvas.width || !canvas.height) return;
    let snapshot = sceneTransition.snapshot;
    if (!snapshot) snapshot = sceneTransition.snapshot = document.createElement("canvas");
    if (snapshot.width !== canvas.width || snapshot.height !== canvas.height) {
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
    }
    const g = snapshot.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(canvas, 0, 0);
    const tapIsRecent = lastTapPoint && now - lastTapPoint.at < 1200;
    sceneTransition.originX = tapIsRecent ? lastTapPoint.x : W / 2;
    sceneTransition.originY = tapIsRecent ? lastTapPoint.y : H / 2;
    sceneTransition.startedAt = now;
    sceneTransition.active = true;
  }

  function wobblyCirclePath(target, cx, cy, radius, time) {
    const steps = 56;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = radius * (1 + Math.sin(a * 5 + time * 7) * 0.03 + Math.sin(a * 9 - time * 5) * 0.018);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) target.moveTo(x, y);
      else target.lineTo(x, y);
    }
    target.closePath();
  }

  const FLOOD_TRANSITION_DURATION = 1.0;
  function floodSurfaceY(x, base, time, amp) {
    // Wavy edge with a few lagging drip tails.
    let y = base + Math.sin(x * 0.045 + time * 6) * amp * 0.35 + Math.sin(x * 0.11 - time * 4) * amp * 0.18;
    for (let i = 0; i < 6; i++) {
      const cx = (i + 0.5) * (W / 6) + Math.sin(i * 12.9898) * 14;
      const width = 9 + (i % 3) * 5;
      const d = (x - cx) / width;
      if (Math.abs(d) < 1.6) y -= Math.exp(-d * d * 1.6) * amp * (1.6 + (i % 2) * 1.3);
    }
    return y;
  }

  function drawFloodTransition(now) {
    const p = (now - sceneTransition.startedAt) / 1000 / FLOOD_TRANSITION_DURATION;
    if (p >= 1 || !sceneTransition.snapshot) {
      sceneTransition.active = false;
      return;
    }
    const time = now / 1000;
    const k = scale * renderDpr;
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const liquid = () => {
      const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
      g.addColorStop(0, "#9df06e");
      g.addColorStop(0.45, "#46c43c");
      g.addColorStop(1, "#1d7a25");
      return g;
    };
    if (p < 0.42) {
      // Phase 1: the old scene stays, a liquid drop swells from the tap point.
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sceneTransition.snapshot, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      const e = easeInOutCubic(clamp01(p / 0.42));
      const ox = sceneTransition.originX;
      const oy = sceneTransition.originY;
      const maxR = Math.max(Math.hypot(ox, oy), Math.hypot(W - ox, oy), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy)) * 1.12;
      const radius = Math.max(1, maxR * e);
      ctx.beginPath();
      wobblyCirclePath(ctx, ox, oy, radius, time);
      ctx.fillStyle = liquid();
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.stroke();
      // Glossy highlight inside the swelling drop.
      ctx.save();
      ctx.clip();
      const hl = ctx.createRadialGradient(ox - radius * 0.35, oy - radius * 0.45, 0, ox - radius * 0.35, oy - radius * 0.45, radius * 0.7);
      hl.addColorStop(0, "rgba(255,255,255,0.45)");
      hl.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = hl;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else {
      // Phase 2: the liquid sheet drains down, revealing the level.
      const q = clamp01((p - 0.42) / 0.58);
      const e = q * q;
      const amp = 16;
      const base = -amp * 2 + (H + amp * 6) * e;
      ctx.beginPath();
      ctx.moveTo(0, H + 4);
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        ctx.lineTo(x, floodSurfaceY(x, base, time, amp));
      }
      ctx.lineTo(W, H + 4);
      ctx.closePath();
      ctx.fillStyle = liquid();
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        const y = floodSurfaceY(x, base, time, amp) + 3;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSceneTransition(now) {
    if (!sceneTransition.active) return;
    if (sceneTransition.style === "flood") {
      drawFloodTransition(now);
      return;
    }
    const p = (now - sceneTransition.startedAt) / 1000 / SCENE_TRANSITION_DURATION;
    if (p >= 1 || !sceneTransition.snapshot) {
      sceneTransition.active = false;
      return;
    }
    const e = easeInOutCubic(clamp01(p));
    const k = scale * renderDpr;
    const cw = canvas.width;
    const ch = canvas.height;
    const ox = sceneTransition.originX * k;
    const oy = sceneTransition.originY * k;
    const maxR = Math.max(
      Math.hypot(ox, oy), Math.hypot(cw - ox, oy), Math.hypot(ox, ch - oy), Math.hypot(cw - ox, ch - oy),
    ) * 1.1;
    const radius = maxR * e;
    const time = now / 1000;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    if (radius > 0.5) wobblyCirclePath(ctx, ox, oy, radius, time);
    ctx.save();
    ctx.clip("evenodd");
    ctx.drawImage(sceneTransition.snapshot, 0, 0, cw, ch);
    ctx.fillStyle = `rgba(8,40,14,${0.28 * e})`;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
    if (radius > 1) {
      const fade = 1 - p;
      ctx.beginPath();
      wobblyCirclePath(ctx, ox, oy, radius, time);
      ctx.lineWidth = 12 * k * (1 - e * 0.4);
      ctx.strokeStyle = `rgba(210,255,190,${0.45 * fade})`;
      ctx.stroke();
      ctx.lineWidth = 3 * k;
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * fade})`;
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- Shared drawing helpers -------------------------------------------------
  function starPath(target, cx, cy, outer, inner = outer * 0.48) {
    target.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outer : inner;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) target.moveTo(x, y);
      else target.lineTo(x, y);
    }
    target.closePath();
  }

  function drawStar(cx, cy, size, filled, alpha = 1) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    starPath(ctx, cx, cy, size);
    if (filled) {
      const g = ctx.createLinearGradient(cx, cy - size, cx, cy + size);
      g.addColorStop(0, "#fff6a8");
      g.addColorStop(0.45, "#ffd23f");
      g.addColorStop(1, "#f08c00");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(1, size * 0.16);
      ctx.strokeStyle = "rgba(140,70,0,0.75)";
      ctx.stroke();
      starPath(ctx, cx - size * 0.12, cy - size * 0.18, size * 0.42);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fill();
    } else {
      ctx.fillStyle = "rgba(0,45,15,0.32)";
      ctx.fill();
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(1, size * 0.13);
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGlassCard(x, y, w, h, radius = 26) {
    ctx.save();
    if (!isIOSDevice) {
      ctx.shadowColor = "rgba(0,30,8,0.4)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
    }
    roundedRectPath(x, y, w, h, radius);
    const body = ctx.createLinearGradient(x, y, x, y + h);
    body.addColorStop(0, "rgba(128,214,104,0.96)");
    body.addColorStop(0.5, "rgba(52,150,62,0.96)");
    body.addColorStop(1, "rgba(24,102,40,0.97)");
    ctx.fillStyle = body;
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundedRectPath(x, y, w, h, radius);
    ctx.clip();
    const shine = ctx.createLinearGradient(x, y, x, y + h * 0.42);
    shine.addColorStop(0, "rgba(255,255,255,0.42)");
    shine.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = shine;
    roundedRectPath(x + 8, y + 6, w - 16, h * 0.4, radius * 0.8);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundedRectPath(x, y, w, h, radius);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.stroke();
    roundedRectPath(x + 4, y + 4, w - 8, h - 8, radius - 4);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(10,70,20,0.35)";
    ctx.stroke();
    ctx.restore();
  }

  function drawOutlinedText(text, x, y, size, fill = "#fff", outline = "rgba(14,60,22,0.6)", weight = 900) {
    ctx.save();
    ctx.font = `${weight} ${size}px ${uiFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, size * 0.16);
    ctx.strokeStyle = outline;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // Glossy drop sprites (level buttons, badges), cached at device resolution.
  const DROP_BUTTON_PALETTES = Object.freeze([
    ["#b8ff8a", "#46c43c", "#15601c"],
    ["#a6ecff", "#2fa2e6", "#123f7a"],
    ["#ffe08a", "#f39a1f", "#7d3f06"],
    ["#ffb3dc", "#e8509b", "#6e1543"],
    ["#d9bfff", "#8a52ee", "#341478"],
    ["#fff7a0", "#e3c21c", "#6b5506"],
  ]);
  const LOCKED_DROP_PALETTE = ["#d7e8d0", "#7d9a78", "#2f4630"];
  const dropButtonSprites = new Map();

  function dropButtonSprite(palette, radius) {
    const resolution = Math.max(1, Math.round(scale * renderDpr * 4) / 4);
    const key = `${palette.join()}|${Math.round(radius * 2) / 2}|${resolution}`;
    let sprite = dropButtonSprites.get(key);
    if (sprite) return sprite;
    const pad = Math.ceil(radius * 0.32);
    const size = Math.ceil((radius + pad) * 2);
    const el = document.createElement("canvas");
    el.width = Math.ceil(size * resolution);
    el.height = Math.ceil(size * resolution);
    const g = el.getContext("2d");
    g.scale(resolution, resolution);
    const c = size / 2;
    // Soft contact shadow.
    const shadow = g.createRadialGradient(c, c + radius * 0.9, 0, c, c + radius * 0.9, radius * 1.05);
    shadow.addColorStop(0, "rgba(0,35,10,0.34)");
    shadow.addColorStop(1, "rgba(0,35,10,0)");
    g.fillStyle = shadow;
    g.beginPath();
    g.ellipse(c, c + radius * 0.9, radius * 1.05, radius * 0.32, 0, 0, Math.PI * 2);
    g.fill();
    // Body.
    const body = g.createRadialGradient(c - radius * 0.32, c - radius * 0.38, radius * 0.1, c, c, radius);
    body.addColorStop(0, palette[0]);
    body.addColorStop(0.55, palette[1]);
    body.addColorStop(1, palette[2]);
    g.fillStyle = body;
    g.beginPath();
    g.arc(c, c, radius, 0, Math.PI * 2);
    g.fill();
    // Light gathered at the bottom, like a lens.
    const caustic = g.createRadialGradient(c, c + radius * 0.62, 0, c, c + radius * 0.62, radius * 0.7);
    caustic.addColorStop(0, "rgba(255,255,255,0.42)");
    caustic.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = caustic;
    g.beginPath();
    g.arc(c, c, radius, 0, Math.PI * 2);
    g.fill();
    // Top highlight.
    const shine = g.createLinearGradient(0, c - radius * 0.92, 0, c - radius * 0.1);
    shine.addColorStop(0, "rgba(255,255,255,0.85)");
    shine.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = shine;
    g.beginPath();
    g.ellipse(c, c - radius * 0.5, radius * 0.66, radius * 0.4, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.9)";
    g.beginPath();
    g.ellipse(c - radius * 0.42, c - radius * 0.2, radius * 0.09, radius * 0.14, -0.5, 0, Math.PI * 2);
    g.fill();
    // Rim.
    g.lineWidth = Math.max(1, radius * 0.05);
    g.strokeStyle = "rgba(255,255,255,0.45)";
    g.beginPath();
    g.arc(c, c, radius - g.lineWidth / 2, 0, Math.PI * 2);
    g.stroke();
    sprite = { canvas: el, size };
    if (dropButtonSprites.size > 80) dropButtonSprites.clear();
    dropButtonSprites.set(key, sprite);
    return sprite;
  }

  function drawDropButton(palette, x, y, radius, alpha = 1) {
    const sprite = dropButtonSprite(palette, radius);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(sprite.canvas, x - sprite.size / 2, y - sprite.size / 2, sprite.size, sprite.size);
    ctx.restore();
  }

  function drawPadlock(x, y, size, alpha = 1) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.arc(x, y - size * 0.12, size * 0.3, Math.PI, 0);
    ctx.stroke();
    roundedRectPath(x - size * 0.45, y - size * 0.12, size * 0.9, size * 0.7, size * 0.14);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fill();
    ctx.fillStyle = "rgba(47,70,48,0.8)";
    ctx.beginPath();
    ctx.arc(x, y + size * 0.16, size * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---- Stars (campaign progress) ---------------------------------------------
  // 1 star: reach the level goal. +1: never let the alarm start. +1: chain a
  // combo of 3 or more pops.
  let levelStarsCache = null;
  function loadLevelStars() {
    if (levelStarsCache) return levelStarsCache;
    try { levelStarsCache = JSON.parse(localStorage.getItem("liquaIpaStars") || "{}") || {}; } catch { levelStarsCache = {}; }
    return levelStarsCache;
  }

  function saveLevelStars(key, stars) {
    const all = loadLevelStars();
    if ((all[key] || 0) >= stars) return;
    all[key] = stars;
    try { localStorage.setItem("liquaIpaStars", JSON.stringify(all)); } catch {}
  }

  function evaluateLevelStars() {
    const criteria = [true, !state.levelDangerSeen, (state.levelMaxCombo || 0) >= 3];
    const stars = criteria.filter(Boolean).length;
    state.levelStarCriteria = criteria;
    state.levelStars = stars;
    saveLevelStars(state.level, stars);
    return stars;
  }

  // ---- Campaign level grid ------------------------------------------------------
  const levelGrid = { scroll: 0, velocity: 0, gesture: null, pressIndex: -1, shakeIndex: -1, shakeAt: 0, lastAt: 0, unlockIndex: -1, unlockAt: 0, unlockPopped: false };

  function levelGridLayout() {
    const items = ipaLevelSelectItems;
    const top = safeArea.top + 100;
    const bottom = H - safeArea.bottom - 6;
    const left = safeArea.left + 12;
    const right = W - safeArea.right - 12;
    const cols = right - left < 290 ? 3 : 4;
    const cellW = (right - left) / cols;
    const radius = Math.min(cellW * 0.34, 33);
    const rowH = radius * 2 + 40;
    const cells = [];
    const tutorialW = Math.min(right - left - 40, 236);
    cells.push({ index: 0, kind: "tutorial", x: W / 2, y: 40, w: tutorialW, h: 56, cellW: tutorialW });
    const gridTop = 96;
    for (let i = 1; i < items.length; i++) {
      const n = i - 1;
      const col = n % cols;
      const row = Math.floor(n / cols);
      cells.push({ index: i, kind: "level", x: left + cellW * (col + 0.5), y: gridTop + row * rowH + radius, r: radius, row, cellW });
    }
    const rows = Math.ceil((items.length - 1) / cols);
    const contentH = gridTop + rows * rowH + 24;
    const viewH = bottom - top;
    return { top, bottom, viewH, cells, contentH, maxScroll: Math.max(0, contentH - viewH), radius, rowH };
  }

  function scrollLevelGridTo(index) {
    const layout = levelGridLayout();
    const cell = layout.cells[Math.max(0, Math.min(layout.cells.length - 1, index))];
    levelGrid.scroll = Math.max(0, Math.min(layout.maxScroll, (cell?.y || 0) - layout.viewH * 0.42));
    levelGrid.velocity = 0;
    levelGrid.gesture = null;
    levelGrid.pressIndex = -1;
  }

  function levelGridCellAt(p) {
    const layout = levelGridLayout();
    if (p.y < layout.top || p.y > layout.bottom) return -1;
    const contentY = p.y - layout.top + levelGrid.scroll;
    for (const cell of layout.cells) {
      if (cell.kind === "tutorial") {
        if (Math.abs(p.x - cell.x) <= cell.w / 2 && Math.abs(contentY - cell.y) <= cell.h / 2 + 4) return cell.index;
      } else if (Math.abs(p.x - cell.x) <= cell.cellW / 2 && contentY >= cell.y - cell.r - 8 && contentY <= cell.y + cell.r + 26) {
        return cell.index;
      }
    }
    return -1;
  }

  function levelGridPointerDown(p, pointerId) {
    const now = performance.now();
    levelGrid.velocity = 0;
    levelGrid.gesture = { pointerId, startX: p.x, startY: p.y, startScroll: levelGrid.scroll, lastY: p.y, lastAt: now, speed: 0, moved: false };
    levelGrid.pressIndex = levelGridCellAt(p);
  }

  function levelGridPointerMove(p) {
    const gesture = levelGrid.gesture;
    if (!gesture) return;
    const now = performance.now();
    const dy = p.y - gesture.startY;
    if (!gesture.moved && Math.abs(dy) > 9) {
      gesture.moved = true;
      levelGrid.pressIndex = -1;
    }
    if (gesture.moved) {
      const layout = levelGridLayout();
      let next = gesture.startScroll - dy;
      if (next < 0) next *= 0.4;
      else if (next > layout.maxScroll) next = layout.maxScroll + (next - layout.maxScroll) * 0.4;
      levelGrid.scroll = next;
      const dt = Math.max(1, now - gesture.lastAt) / 1000;
      const instant = -(p.y - gesture.lastY) / dt;
      gesture.speed = gesture.speed * 0.6 + instant * 0.4;
    }
    gesture.lastY = p.y;
    gesture.lastAt = now;
  }

  function levelGridPointerUp(p) {
    const gesture = levelGrid.gesture;
    levelGrid.gesture = null;
    if (!gesture) return;
    if (gesture.moved) {
      levelGrid.velocity = performance.now() - gesture.lastAt > 90 ? 0 : Math.max(-3200, Math.min(3200, gesture.speed));
      return;
    }
    const index = levelGridCellAt(p);
    const pressed = levelGrid.pressIndex;
    levelGrid.pressIndex = -1;
    if (index < 0 || index !== pressed) return;
    const item = ipaLevelSelectItems[index];
    if (isIpaStageLocked(item)) {
      playSfx("impact", 0.55);
      triggerHaptic("lockedTap", { kind: "notification", type: "warning", ms: 20, minInterval: 0.2 });
      levelGrid.shakeIndex = index;
      levelGrid.shakeAt = performance.now();
      return;
    }
    playSfx("ui");
    state.activeLevelSelect = index;
    resetGame(item.key);
  }

  function levelGridWheel(deltaY) {
    const layout = levelGridLayout();
    levelGrid.velocity = 0;
    levelGrid.scroll = Math.max(0, Math.min(layout.maxScroll, levelGrid.scroll + deltaY));
  }

  function updateLevelGrid(layout) {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - (levelGrid.lastAt || now)) / 1000));
    levelGrid.lastAt = now;
    if (levelGrid.gesture) return;
    levelGrid.scroll += levelGrid.velocity * dt;
    levelGrid.velocity *= Math.pow(0.04, dt);
    if (Math.abs(levelGrid.velocity) < 6) levelGrid.velocity = 0;
    if (levelGrid.scroll < 0) {
      levelGrid.scroll += (0 - levelGrid.scroll) * Math.min(1, dt * 14);
      levelGrid.velocity *= 0.7;
      if (levelGrid.scroll > -0.3) levelGrid.scroll = 0;
    } else if (levelGrid.scroll > layout.maxScroll) {
      levelGrid.scroll += (layout.maxScroll - levelGrid.scroll) * Math.min(1, dt * 14);
      levelGrid.velocity *= 0.7;
      if (levelGrid.scroll - layout.maxScroll < 0.3) levelGrid.scroll = layout.maxScroll;
    }
  }

  // Overall star progress under the star counter, with a tick every 9 levels' worth of stars.
  function drawLevelStarsProgress(earned, total, y, time) {
    if (total <= 0) return;
    const w = Math.min(190, W - safeArea.left - safeArea.right - 120);
    const h = 7;
    const x = W / 2 - w / 2;
    const p = clamp01(earned / total);
    ctx.save();
    roundedRectPath(x, y, w, h, h / 2);
    ctx.fillStyle = "rgba(0,40,12,0.42)";
    ctx.fill();
    if (p > 0) {
      const fillW = Math.max(h, w * p);
      roundedRectPath(x, y, fillW, h, h / 2);
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, "#fff3a0");
      grad.addColorStop(1, "#f2b230");
      ctx.fillStyle = grad;
      ctx.fill();
      roundedRectPath(x + 2, y + 1, Math.max(0, fillW - 4), h * 0.38, h * 0.2);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fill();
      // Small travelling glint.
      const gx = x + ((time * 0.35) % 1) * fillW;
      ctx.save();
      roundedRectPath(x, y, fillW, h, h / 2);
      ctx.clip();
      const glint = ctx.createLinearGradient(gx - 14, 0, gx + 14, 0);
      glint.addColorStop(0, "rgba(255,255,255,0)");
      glint.addColorStop(0.5, "rgba(255,255,255,0.6)");
      glint.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = glint;
      ctx.fillRect(gx - 14, y, 28, h);
      ctx.restore();
    }
    const step = 27;
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    for (let s = step; s < total; s += step) {
      const tx = x + w * (s / total);
      ctx.fillRect(tx - 0.75, y + 1.5, 1.5, h - 3);
    }
    ctx.restore();
  }

  function drawLevelGrid() {
    leafBackground();
    const time = performance.now() / 1000;
    const layout = levelGridLayout();
    updateLevelGrid(layout);
    const items = ipaLevelSelectItems;
    const stars = loadLevelStars();
    const nextIndex = Math.min(items.length - 1, (state.ipaUnlockedStage || 0) + 1);

    ctx.save();
    drawBackArrowButton(time);
    const title = t("SELECT STAGE");
    let titleSize = isChineseUi ? 26 : 27;
    ctx.font = `900 ${titleSize}px ${uiFont}`;
    const titleMaxW = W - safeArea.left - safeArea.right - 128;
    const titleW = ctx.measureText(title).width;
    if (titleW > titleMaxW) titleSize = Math.max(14, Math.floor(titleSize * titleMaxW / titleW));
    drawOutlinedText(title, W / 2, safeArea.top + 34, titleSize);
    let earned = 0;
    for (let i = 1; i < items.length; i++) earned += stars[items[i].key] || 0;
    const totalLabel = `${earned} / ${(items.length - 1) * 3}`;
    ctx.font = `900 15px ${uiFont}`;
    const labelW = ctx.measureText(totalLabel).width;
    const pillW = labelW + 46;
    roundedRectPath(W / 2 - pillW / 2, safeArea.top + 56, pillW, 26, 13);
    ctx.fillStyle = "rgba(0,50,16,0.32)";
    ctx.fill();
    drawStar(W / 2 - pillW / 2 + 16, safeArea.top + 69, 8, true);
    drawOutlinedText(totalLabel, W / 2 + 10, safeArea.top + 70, 15);
    drawLevelStarsProgress(earned, (items.length - 1) * 3, safeArea.top + 88, time);

    ctx.beginPath();
    ctx.rect(0, layout.top, W, layout.viewH);
    ctx.clip();
    const fadeBand = 26;
    for (const cell of layout.cells) {
      const y = layout.top + cell.y - levelGrid.scroll;
      const extent = cell.kind === "tutorial" ? cell.h / 2 : cell.r + 26;
      if (y + extent < layout.top || y - extent > layout.bottom) continue;
      const edgeAlpha = clamp01((y + extent * 0.4 - layout.top) / fadeBand) * clamp01((layout.bottom - (y - extent * 0.4)) / fadeBand);
      if (edgeAlpha <= 0.01) continue;
      const item = items[cell.index];
      const pressed = levelGrid.pressIndex === cell.index && levelGrid.gesture && !levelGrid.gesture.moved;
      ctx.save();
      ctx.globalAlpha = edgeAlpha;
      if (cell.kind === "tutorial") {
        const s = pressed ? 0.95 : 1;
        drawLiquidButton("TUTORIAL", cell.x, y, cell.w * s, cell.h * s, time, true);
        ctx.restore();
        continue;
      }
      const palette = DROP_BUTTON_PALETTES[cell.row % DROP_BUTTON_PALETTES.length];
      const unlockAge = levelGrid.unlockIndex === cell.index ? (performance.now() - levelGrid.unlockAt) / 1000 : null;
      if (unlockAge !== null && unlockAge > 1.4) levelGrid.unlockIndex = -1;
      const unlocking = unlockAge !== null && unlockAge <= 1.4;
      // Before the pop the new level still shows its padlock.
      const locked = unlocking ? unlockAge < 0 : isIpaStageLocked(item);
      let x = cell.x;
      if (levelGrid.shakeIndex === cell.index) {
        const age = (performance.now() - levelGrid.shakeAt) / 1000;
        if (age < 0.4) x += Math.sin(age * 55) * 6 * (1 - age / 0.4);
      }
      const isNext = cell.index === nextIndex && !locked;
      const bob = locked ? 0 : Math.sin(time * 2.2 + cell.index * 0.7) * 1.5;
      const pulse = isNext ? 1 + Math.sin(time * 4) * 0.045 : 1;
      let radius = cell.r * pulse * (pressed ? 0.9 : 1);
      let padlockScale = 1;
      let padlockAlpha = 0.9;
      if (unlocking) {
        if (unlockAge < 0) {
          // Anticipation: the padlock trembles and swells.
          const k = clamp01(1 + unlockAge / 0.45);
          x += Math.sin(unlockAge * 70) * 2.2 * k;
          padlockScale = 1 + k * k * 0.22;
        } else {
          if (!levelGrid.unlockPopped) {
            levelGrid.unlockPopped = true;
            playSfx("pop", 0.9, 1.15);
            triggerHaptic("levelUnlock", { kind: "impact", style: "medium", ms: 25, minInterval: 0.3 });
          }
          // The drop springs in with an elastic overshoot.
          const e = clamp01(unlockAge / 0.6);
          radius *= 1 - Math.exp(-7 * e) * Math.cos(e * Math.PI * 3.2) * 0.55;
        }
      }
      if (isNext) {
        const glow = ctx.createRadialGradient(x, y + bob, radius * 0.8, x, y + bob, radius * 1.55);
        glow.addColorStop(0, "rgba(255,255,190,0.55)");
        glow.addColorStop(1, "rgba(255,255,190,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y + bob, radius * 1.55, 0, Math.PI * 2);
        ctx.fill();
      }
      if (locked) {
        drawDropButton(LOCKED_DROP_PALETTE, x, y + bob, radius, 0.55);
        drawDropButton(palette, x, y + bob, radius, 0.38);
      } else {
        drawDropButton(palette, x, y + bob, radius);
      }
      if (unlocking && unlockAge >= 0) drawLevelUnlockBurst(x, y + bob, cell.r, unlockAge, palette);
      if (locked) {
        drawPadlock(x, y + bob, radius * 0.62 * padlockScale, padlockAlpha);
      } else {
        drawOutlinedText(String(cell.index), x, y + bob + radius * 0.04, Math.round(radius * 0.82), "#fff", "rgba(0,0,0,0.28)");
        const got = stars[item.key] || 0;
        const starY = y + cell.r + 15;
        const starSize = Math.min(8, cell.r * 0.24);
        for (let s = 0; s < 3; s++) {
          drawStar(x + (s - 1) * starSize * 2.3, starY - (s === 1 ? 2 : 0), starSize, s < got);
        }
      }
      ctx.restore();
    }
    ctx.restore();

    if (layout.maxScroll > 0) {
      const trackH = layout.viewH - 20;
      const thumbH = Math.max(36, trackH * layout.viewH / layout.contentH);
      const thumbY = layout.top + 10 + (trackH - thumbH) * clamp01(levelGrid.scroll / layout.maxScroll);
      ctx.save();
      roundedRectPath(W - safeArea.right - 7, thumbY, 4, thumbH, 2);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- Result windows ---------------------------------------------------------
  const resultFx = { confetti: [], lastAt: 0, starsPlayed: 0, splashes: [], lastCount: -1 };

  function spawnStarSplash(x, y) {
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI * (0.1 + 0.8 * (i / 11)) + (Math.random() - 0.5) * 0.2;
      const speed = 90 + Math.random() * 120;
      resultFx.splashes.push({
        x, y: y + 6,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 2 + Math.random() * 2.5,
        life: 0.55 + Math.random() * 0.25,
        color: i % 3 === 0 ? "#ffffff" : "#ffe36a",
      });
    }
  }

  function drawStarSplashes(dt) {
    if (!resultFx.splashes.length) return;
    ctx.save();
    for (let i = resultFx.splashes.length - 1; i >= 0; i--) {
      const d = resultFx.splashes[i];
      d.life -= dt;
      if (d.life <= 0) { resultFx.splashes.splice(i, 1); continue; }
      d.vy += 420 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      ctx.globalAlpha = Math.min(1, d.life * 3);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Score count-up on the result card ticks while the number rolls.
  function resultCountTick(value, age, delay, duration) {
    const shown = countUp(value, age, delay, duration);
    if (shown !== resultFx.lastCount) {
      if (resultFx.lastCount >= 0 && shown > resultFx.lastCount && shown < value) {
        playSfx("tick", 0.8, 0.9 + 0.6 * (shown / Math.max(1, value)));
      }
      resultFx.lastCount = shown;
    }
    return shown;
  }

  function startResultEffects(withConfetti) {
    resultFx.confetti = [];
    resultFx.starsPlayed = 0;
    resultFx.splashes = [];
    resultFx.lastCount = -1;
    resultFx.lastAt = performance.now();
    if (!withConfetti) return;
    const count = lowPerformanceMode ? 42 : 70;
    for (let i = 0; i < count; i++) {
      const palette = DROP_BUTTON_PALETTES[i % DROP_BUTTON_PALETTES.length];
      resultFx.confetti.push({
        x: Math.random() * W,
        y: -20 - Math.random() * H * 0.5,
        vx: (Math.random() - 0.5) * 60,
        vy: 60 + Math.random() * 120,
        size: 3 + Math.random() * 5,
        wobble: Math.random() * Math.PI * 2,
        color: palette[1],
        light: palette[0],
      });
    }
  }

  function drawResultConfetti() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - resultFx.lastAt) / 1000));
    resultFx.lastAt = now;
    if (!resultFx.confetti.length) return;
    ctx.save();
    let alive = 0;
    for (const d of resultFx.confetti) {
      if (d.y > H + 20) continue;
      alive++;
      d.vy += 260 * dt;
      d.vy = Math.min(d.vy, 340);
      d.wobble += dt * 5;
      d.x += (d.vx + Math.sin(d.wobble) * 30) * dt;
      d.y += d.vy * dt;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = d.light;
      ctx.beginPath();
      ctx.arc(d.x - d.size * 0.3, d.y - d.size * 0.35, d.size * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (!alive) resultFx.confetti = [];
  }

  function resultCardLayout(kind) {
    const maxW = W - safeArea.left - safeArea.right - 28;
    const w = Math.min(maxW, 300);
    const heights = { stars: 372, plain: 236, final: 352 };
    const availableH = H - safeArea.top - safeArea.bottom - 24;
    const h = Math.min(heights[kind] || 300, availableH);
    const x = (W - w) / 2;
    const y = safeArea.top + (H - safeArea.top - safeArea.bottom - h) / 2;
    const buttonW = Math.min(w - 44, 236);
    const drawH = 56;
    const buttonH = glassSelectorHeight(drawH);
    const buttonCenterY = y + h - 82;
    return {
      x, y, w, h,
      button: { x: W / 2 - buttonW / 2, y: buttonCenterY - buttonH / 2, w: buttonW, h: buttonH, drawH, centerY: buttonCenterY },
      menu: { x: W / 2 - 70, y: y + h - 44, w: 140, h: 38 },
    };
  }

  function resultKind() {
    const config = levelConfig[state.level];
    const campaign = config?.ipaMode === "campaign";
    if (!nextLevelKey()) return campaign ? "final" : "plain";
    return campaign ? "stars" : "plain";
  }

  function resultAppear(age) {
    const p = clamp01(age / 0.42);
    return { scale: 0.82 + 0.18 * easeOutBack(p), alpha: clamp01(age / 0.18) };
  }

  function withCardAppear(layout, age, draw) {
    const { scale: s, alpha } = resultAppear(age);
    const cx = layout.x + layout.w / 2;
    const cy = layout.y + layout.h / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.translate(-cx, -cy);
    draw();
    ctx.restore();
  }

  function drawStarsRow(layout, age, criteria, y) {
    const labels = ["LEVEL GOAL", "NO ALARM", "COMBO x3"];
    for (let i = 0; i < 3; i++) {
      const appearAt = 0.45 + i * 0.3;
      const fallTime = 0.26;
      const p = clamp01((age - appearAt) / 0.32);
      const earned = criteria[i];
      const size = i === 1 ? 31 : 25;
      const sx = W / 2 + (i - 1) * 74;
      const sy = y + (i === 1 ? -8 : 4);
      const landed = age - appearAt >= fallTime;
      if (earned && landed && resultFx.starsPlayed <= i) {
        resultFx.starsPlayed = i + 1;
        playSfx("combo", 0.75, 1 + i * 0.12);
        spawnStarSplash(sx, sy + size * 0.55);
      }
      drawStar(sx, sy, size, false);
      if (earned && age > appearAt) {
        // The star falls in from above, lands with a squash and a splash.
        const f = clamp01((age - appearAt) / fallTime);
        const dropY = (1 - f * f) * -90;
        const since = Math.max(0, age - appearAt - fallTime);
        const squash = landed ? Math.exp(-since * 9) * Math.cos(since * 30) * 0.28 : 0;
        ctx.save();
        ctx.globalAlpha *= Math.min(1, f * 3);
        ctx.translate(sx, sy + dropY);
        ctx.scale(1 + squash, 1 - squash);
        ctx.rotate((1 - f) * (i - 1) * 0.6);
        drawStar(0, 0, size, true);
        ctx.restore();
        if (landed && p < 1) {
          ctx.save();
          ctx.globalAlpha = (1 - p) * 0.7;
          ctx.strokeStyle = "#fff6a8";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(sx, sy, size * (1 + p * 0.9), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    for (let i = 0; i < 3; i++) {
      const rowY = y + 50 + i * 24;
      const earned = criteria[i];
      const shown = clamp01((age - 0.45 - i * 0.3) / 0.25);
      const label = t(labels[i]);
      ctx.save();
      ctx.globalAlpha *= 0.45 + 0.55 * shown;
      ctx.font = `900 15px ${uiFont}`;
      const textW = ctx.measureText(label).width;
      const startX = W / 2 - (textW + 24) / 2;
      drawStar(startX + 7, rowY, 7, earned && shown > 0.5);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha *= earned ? 0.45 + 0.55 * shown : 0.5;
      drawOutlinedText(label, startX + 24 + textW / 2, rowY + 1, 15, earned ? "#fff" : "rgba(255,255,255,0.75)");
      ctx.restore();
    }
  }

  function countUp(value, age, delay = 0.3, duration = 0.9) {
    const p = easeOutCubic(clamp01((age - delay) / duration));
    return Math.round(value * p);
  }

  function drawLevelResultModal(frameTime) {
    const now = performance.now() / 1000;
    const kind = resultKind();
    if (!state.resultShownAt) {
      state.resultShownAt = now;
      state.resultRecordSounded = false;
      updateLevelBestRecord();
      startResultEffects(true);
    }
    const age = now - state.resultShownAt;
    ctx.save();
    ctx.fillStyle = `rgba(4,36,12,${0.4 * clamp01(age / 0.25)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    drawResultConfetti();
    const layout = resultCardLayout(kind);
    const splashDt = Math.min(0.05, Math.max(0, now - (resultFx.splashAt || now)));
    resultFx.splashAt = now;
    withCardAppear(layout, age, () => {
      drawGlassCard(layout.x, layout.y, layout.w, layout.h);
      const title = isTutorialLevel() ? t("LEVEL COMPLETE")
        : (kind === "final" ? t(isFinalCampaignLevel() ? "CAMPAIGN COMPLETE" : "LEVEL COMPLETE") : completedLevelText());
      const titleSize = fitTextSize(title, isChineseUi ? 25 : 27, 14, layout.w - 36);
      drawOutlinedText(title, W / 2, layout.y + 40, titleSize);
      if (kind === "stars" || kind === "final") {
        drawStarsRow(layout, age, state.levelStarCriteria || [true, false, false], layout.y + 104);
        drawStarSplashes(splashDt);
        drawOutlinedText(String(resultCountTick(Math.round(hudScoreValue()), age, 0.3, 0.9)), W / 2, layout.y + 236, 30, "#fff6c4");
        if (state.resultNewRecord) drawNewRecordBadge(W / 2 + 74, layout.y + 226, age);
      } else {
        drawOutlinedText(String(resultCountTick(Math.round(hudScoreValue()), age, 0.15, 0.9)), W / 2, layout.y + 96, 32, "#fff6c4");
        if (state.resultNewRecord) drawNewRecordBadge(W / 2 + 74, layout.y + 86, age);
      }
      if (kind === "final") {
        drawOutlinedText(t(isFinalCampaignLevel() ? "INFINITY MODE UNLOCKED" : "tap for menu"), W / 2, layout.y + layout.h - 62, isChineseUi ? 15 : 16);
        if (isFinalCampaignLevel()) drawOutlinedText(t("tap for menu"), W / 2, layout.y + layout.h - 32, isChineseUi ? 14 : 15, "rgba(255,255,255,0.8)");
      } else {
        const b = layout.button;
        drawLiquidButton("CONTINUE", W / 2, b.centerY, b.w, b.drawH, frameTime + 0.2, true);
        drawOutlinedText(t("MENU"), W / 2, layout.menu.y + layout.menu.h / 2, isChineseUi ? 15 : 16, "rgba(255,255,255,0.86)");
      }
    });
  }

  function drawGameOverBadge(x, y, radius, reason, time) {
    const palette = reason === "TIME" ? DROP_BUTTON_PALETTES[1] : DROP_BUTTON_PALETTES[3];
    const bob = Math.sin(time * 2.4) * 2;
    drawDropButton(palette, x, y + bob, radius);
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineCap = "round";
    if (reason === "TIME") {
      ctx.lineWidth = radius * 0.12;
      ctx.beginPath();
      ctx.arc(0, radius * 0.04, radius * 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, radius * 0.04);
      ctx.lineTo(0, -radius * 0.3);
      ctx.moveTo(0, radius * 0.04);
      ctx.lineTo(radius * 0.26, radius * 0.18);
      ctx.stroke();
    } else {
      drawOutlinedText("!", 0, radius * 0.06, Math.round(radius * 1.05), "#fff", "rgba(0,0,0,0.25)");
    }
    ctx.restore();
  }

  // ?perf only: shortcuts for checking the result windows.
  if (debugPerf) {
    window.liquaDebug = {
      completeLevel: () => { state.levelProgress = 1e9; state.ipaProgress = 1; },
      lose: (reason = "NO SPACE") => { state.gameOver = true; state.gameOverReason = reason; },
      transitionActive: () => sceneTransition.active,
      education: () => educationMode.state,
      shuffle: () => { state.dangerTimer = state.dangerTimer ?? 8; return triggerEndlessShuffle(); },
      resetDaily: (lastClaim = "") => { dailyReward.lastClaim = lastClaim; dailyReward.claimedAt = 0; saveDailyReward(); },
      daily: () => ({ ...dailyReward }),
      stats: () => ({ ...playerStats }),
      sfx: (name = "pop") => playSfx(name),
      audio: () => ({ ctx: sfxAudioCtx?.state || null, loaded: [...sfxBuffers.values()].filter(Boolean).length, total: sfxBuffers.size, unlocked: audioUnlocked }),
      openEducation: () => { educationMode.openSetup(); state.screen = "education"; },
      levelSelect: () => enterLevelSelect("ipa"),
      startLevel: (index = 1) => resetGame(ipaLevelSelectItems[index].key),
      state: () => state,
    };
  }

  // Wheel scrolling for the level grid (desktop / preview).
  canvas.addEventListener("wheel", (evt) => {
    if (state.screen !== "levelSelect" || state.levelSelectMode !== "ipa") return;
    evt.preventDefault();
    levelGridWheel(evt.deltaY);
  }, { passive: false });

  canvas.addEventListener("contextlost", (event) => {
    event.preventDefault();
    canvasContextLost = true;
  });

  canvas.addEventListener("contextrestored", () => {
    canvasContextLost = false;
    renderFailureCount = 0;
    canvasPixelWidth = 0;
    canvasPixelHeight = 0;
    state.last = performance.now();
    physicsAccumulator = 0;
    updateLayout();
  });

  function updatePlayStats(dt) {
    const eduState = educationMode.state;
    const playing = (state.screen === "game" && !state.paused && !state.gameOver && !isLevelComplete())
      || (state.screen === "education" && eduState.screen === "game");
    if (playing && dt > 0 && dt < 0.5) {
      playerStats.playSeconds += dt;
      statsDirty = true;
    }
    if (state.screen === "game") maxStat("bestCombo", state.ipaCombo || 0);
    const eduCorrect = eduState.correct || 0;
    if (eduCorrect > statsEduCorrectSeen) bumpStat("eduPairs", eduCorrect - statsEduCorrectSeen);
    statsEduCorrectSeen = eduCorrect;
    saveStats(false);
  }

  // Inside Telegram, ask before closing the Mini App in the middle of a level.
  let telegramClosingConfirm = false;
  function syncTelegramClosingConfirmation() {
    if (!isTelegramWebApp || !telegramWebApp.isVersionAtLeast?.("6.2")) return;
    const wanted = (state.screen === "game" && !state.gameOver && !isLevelComplete())
      || (state.screen === "education" && educationMode.state.screen === "game");
    if (wanted === telegramClosingConfirm) return;
    telegramClosingConfirm = wanted;
    try {
      if (wanted) telegramWebApp.enableClosingConfirmation();
      else telegramWebApp.disableClosingConfirmation();
    } catch {}
  }

  // Leaving the app mid-level pauses it, so nothing overflows in the background.
  function autoPauseOnHide() {
    if (state.screen === "education" && educationMode.state.screen === "game") {
      educationMode.pointerUp();
      educationMode.state.screen = "paused";
      return;
    }
    if (state.screen !== "game" || state.paused || state.gameOver || isLevelComplete()) return;
    state.paused = true;
    resetPauseSelector();
    state.pointer.active = false;
    activePointers.clear?.();
  }
  window.addEventListener?.("pagehide", autoPauseOnHide);
  document.addEventListener?.("visibilitychange", () => {
    if (document.hidden) { autoPauseOnHide(); saveStats(true); return; }
    state.last = performance.now();
    physicsAccumulator = 0;
    frameCounter = 0;
    fpsSampleStartedAt = state.last;
    if (debugPerf) Object.assign(perfStats, {
      frames: 0, cpuMs: 0, physicsMs: 0, steps: 0, longFrames: 0, flatReflections: 0, warpedReflections: 0, startedAt: state.last,
    });
    updateLayout();
  });

  function tick(now) {
    requestAnimationFrame(tick);
    if (canvasContextLost || document.hidden) return;
    const cpuStarted = debugPerf ? performance.now() : 0;
    const dt = Math.max(0, (now - state.last) / 1000);
    try {
      // Gameplay clocks use elapsed foreground time. Physics has its own
      // bounded catch-up budget, rather than slowing all clocks below 30 FPS.
      state.last = now;
      frameCounter++;
      updatePlayStats(dt);
      applyDailyBoostIfDue();
      syncTelegramClosingConfirmation();
      if (now - fpsSampleStartedAt >= 1000) {
        fpsEstimate = Math.round((frameCounter * 1000) / (now - fpsSampleStartedAt));
        frameCounter = 0;
        fpsSampleStartedAt = now;
        if (adaptiveDprEnabled && adaptiveDprCooldown <= 0) {
          const previousTarget = targetRenderDpr;
          // Every resolution change resamples the whole picture, which reads
          // as a pulse. So: lower it only after two consecutive slow seconds,
          // and raise it back only outside gameplay (menus), in one step.
          lowFpsSeconds = fpsEstimate > 0 && fpsEstimate < 46 ? lowFpsSeconds + 1 : 0;
          if (lowFpsSeconds >= 2) {
            lowFpsSeconds = 0;
            targetRenderDpr = Math.max(1, targetRenderDpr - 0.125);
            if (targetRenderDpr < previousTarget) lastDprDowngradeAt = now;
          } else if (state.screen !== "game" && fpsEstimate >= 57 && now - lastDprDowngradeAt > 20000) {
            targetRenderDpr = maxAdaptiveDpr;
          }
          if (Math.abs(previousTarget - targetRenderDpr) > 0.001) {
            adaptiveDprCooldown = 2.5;
            updateLayout();
          }
        }
      }
      if (adaptiveDprCooldown > 0) adaptiveDprCooldown = Math.max(0, adaptiveDprCooldown - dt);
      const sceneKey = currentSceneKey();
      if (sceneKey !== lastSceneKey) {
        if (lastSceneKey !== null) {
          beginSceneTransition(now);
          // Entering a level from the menu / grid: liquid floods the screen, then drains down.
          sceneTransition.style = sceneKey.startsWith("game|") && !lastSceneKey.startsWith("game|") ? "flood" : "circle";
        }
        lastSceneKey = sceneKey;
      }
      const dpr = renderDpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
      if (!bootReady()) {
        drawBootScreen();
        return;
      }
      if (state.screen === "menu") drawMenu();
      else if (state.screen === "levelSelect") drawLevelSelect();
      else if (state.screen === "education") educationMode.draw(dt);
      else drawGame(dt);
      drawButtonSplashes();
      drawSceneTransition(now);
      drawBootFadeOut();
      renderFailureCount = 0;
    } catch (error) {
      recoverFromRenderFailure(error, now);
    } finally {
      if (debugPerf) {
        recordFramePerformance(cpuStarted, dt);
        drawFlickerDiagnostics(now, dt);
      }
    }
  }

  function drawBootBackdrop() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#3f9a2e");
    g.addColorStop(1, "#16501c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawBootScreen() {
    drawBootBackdrop();
    const time = performance.now() / 1000;
    const target = bootProgress();
    boot.shown += (target - boot.shown) * 0.2;
    drawText("LikvaPop", W / 2, H * 0.4 + Math.sin(time * 2.4) * 3, 34, 0.96);
    const barW = Math.min(200, W * 0.62);
    const barH = 10;
    const x = W / 2 - barW / 2;
    const y = H * 0.62;
    ctx.save();
    roundedRectPath(x, y, barW, barH, barH / 2);
    ctx.fillStyle = "rgba(0,40,12,0.45)";
    ctx.fill();
    const fillW = Math.max(barH, barW * boot.shown);
    const grad = ctx.createLinearGradient(x, 0, x + barW, 0);
    grad.addColorStop(0, "#9dff5a");
    grad.addColorStop(1, "#e8ff5a");
    roundedRectPath(x, y, fillW, barH, barH / 2);
    ctx.fillStyle = grad;
    ctx.fill();
    roundedRectPath(x + 2, y + 1.5, Math.max(0, fillW - 4), barH * 0.36, barH * 0.2);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fill();
    ctx.restore();
    drawText(`${Math.round(boot.shown * 100)}%`, W / 2, y + 30, 14, 0.85);
  }

  // Short cross-fade from the loader into the menu.
  function drawBootFadeOut() {
    const age = (performance.now() - boot.readyAt) / 1000;
    if (age >= 0.45) return;
    ctx.save();
    ctx.globalAlpha = 1 - age / 0.45;
    drawBootBackdrop();
    ctx.restore();
  }

  function drawFlickerDiagnostics(now, dt) {
    if (dt > 0.05 && dt < 1) {
      flickerDiag.longFrames += 1;
      flickerDiag.lastEvent = `long frame ${Math.round(dt * 1000)}ms`;
      flickerDiag.lastEventAt = now;
    }
    const recent = now - flickerDiag.lastEventAt < 1500;
    const lines = [
      `fps ${fpsEstimate}  dpr ${renderDpr.toFixed(2)}  ${canvas.width}x${canvas.height}`,
      `resize ${flickerDiag.resizes}  err ${flickerDiag.renderErrors}  long ${flickerDiag.longFrames}`,
      flickerDiag.lastEvent ? `last: ${flickerDiag.lastEvent} (${((now - flickerDiag.lastEventAt) / 1000).toFixed(0)}s ago)` : "last: -",
      `tg ${window.Telegram?.WebApp?.version || "-"} ${window.Telegram?.WebApp?.platform || ""}  hap ${hapticsEnabled ? "on" : "off"} ${hapticDiag.route} x${hapticDiag.calls} ${hapticDiag.error}`,
    ];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fs = Math.round(11 * renderDpr);
    ctx.font = `600 ${fs}px monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = recent ? "rgba(160,0,0,0.75)" : "rgba(0,0,0,0.55)";
    const boxH = fs * (lines.length * 1.15 + 0.15);
    ctx.fillRect(0, canvas.height - boxH, canvas.width, boxH);
    ctx.fillStyle = "#fff";
    lines.forEach((line, i) => ctx.fillText(line, 4, canvas.height - boxH + fs * 0.1 + i * fs * 1.15));
    ctx.restore();
  }

  requestAnimationFrame(tick);
  syncMusic();
})();
