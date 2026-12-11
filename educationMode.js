(() => {
  "use strict";

  const hintIconImage = typeof Image === "function" ? new Image() : null;
  if (hintIconImage) hintIconImage.src = "assets/education-hint.svg";

  const HSK_LEVELS = ["HSK1", "HSK2", "HSK3", "HSK4", "HSK5", "HSK6"];
  const IELTS_LEVELS = ["Beginner", "Intermediate", "Upper-Intermediate", "Advanced", "Academic / High Band"];
  const DROP_COLORS = [
    { name: "blue", fill: "#194cff", dark: "#071895", glow: "#8fb2ff" },
    { name: "cyan", fill: "#20dfff", dark: "#087897", glow: "#9ff4ff" },
    { name: "purple", fill: "#b366ff", dark: "#6a0dad", glow: "#d699ff" },
    { name: "gold", fill: "#ffd84f", dark: "#9d6c14", glow: "#fff0a2" },
    { name: "orange", fill: "#ff8a21", dark: "#9b3d05", glow: "#ffc078" },
    { name: "green", fill: "#25f14d", dark: "#057f27", glow: "#70ff95" },
    { name: "red", fill: "#ec232d", dark: "#8f0610", glow: "#ff9099" },
    { name: "pink", fill: "#ff8ba5", dark: "#b3395d", glow: "#ffd1dc" },
  ];
  const COPY = {};

  Object.assign(COPY, {
    en: {
      title: "EDUCATION MODE", source: "VOCABULARY", hsk: "HSK", ielts: "IELTS",
      level: "LEVEL", pair: "LANGUAGE PAIR", enPair: "CHINESE -> ENGLISH", ruPair: "CHINESE -> RUSSIAN",
      ieltsZhPair: "ENGLISH -> CHINESE", ieltsRuPair: "ENGLISH -> RUSSIAN",
      tutorialAgain: "SHOW TUTORIAL", start: "START", back: "BACK", pause: "PAUSED", resume: "RESUME",
      restart: "RESTART", exit: "EXIT TO SETUP", correct: "CORRECT!", wrong: "TRY AGAIN",
      score: "SCORE", remaining: "PAIRS", results: "ROUND COMPLETE", matches: "CORRECT MATCHES",
      mistakes: "MISTAKES", accuracy: "ACCURACY", review: "REVIEW", next: "NEXT ROUND",
      change: "CHANGE LEVEL", menu: "BACK TO MENU",
      tutorial: ["Find matching word pairs.", "Drag a word into its translation.", "Correct pairs merge into one drop.", "Double tap a merged drop to pop it early."],
    },
    ru: {
      title: "ОБУЧЕНИЕ", source: "СЛОВАРЬ", hsk: "HSK", ielts: "IELTS",
      level: "УРОВЕНЬ", pair: "ЯЗЫКОВАЯ ПАРА", enPair: "КИТАЙСКИЙ -> АНГЛИЙСКИЙ", ruPair: "КИТАЙСКИЙ -> РУССКИЙ",
      ieltsZhPair: "АНГЛИЙСКИЙ -> КИТАЙСКИЙ", ieltsRuPair: "АНГЛИЙСКИЙ -> РУССКИЙ",
      tutorialAgain: "ПОКАЗАТЬ ОБУЧЕНИЕ", start: "НАЧАТЬ", back: "НАЗАД", pause: "ПАУЗА", resume: "ПРОДОЛЖИТЬ",
      restart: "ЗАНОВО", exit: "К ВЫБОРУ", correct: "ВЕРНО!", wrong: "ПОПРОБУЙ ЕЩЁ",
      score: "СЧЁТ", remaining: "ПАРЫ", results: "РАУНД ПРОЙДЕН", matches: "ВЕРНЫЕ ПАРЫ",
      mistakes: "ОШИБКИ", accuracy: "ТОЧНОСТЬ", review: "ПОВТОРЕНИЕ", next: "СЛЕДУЮЩИЙ РАУНД",
      change: "СМЕНИТЬ УРОВЕНЬ", menu: "В МЕНЮ",
      tutorial: ["Найди правильные пары слов.", "Соедини слово с его переводом.", "Правильные пары сливаются в каплю.", "Двойной тап по слитой капле лопает её."],
    },
    zh: {
      title: "学习模式", source: "词汇", hsk: "HSK", ielts: "IELTS",
      level: "级别", pair: "语言配对", enPair: "中文 -> 英文", ruPair: "中文 -> 俄文",
      ieltsZhPair: "英文 -> 中文", ieltsRuPair: "英文 -> 俄文",
      tutorialAgain: "显示教程", start: "开始", back: "返回", pause: "暂停", resume: "继续",
      restart: "重来", exit: "返回设置", correct: "正确!", wrong: "再试一次",
      score: "分数", remaining: "剩余", results: "本轮完成", matches: "正确配对",
      mistakes: "错误", accuracy: "准确率", review: "复习", next: "下一轮",
      change: "更换级别", menu: "返回菜单",
      tutorial: ["找到正确的词语配对。", "把单词拖到它的翻译上。", "正确配对会合并成水滴。", "双击合并后的水滴可提前爆开。"],
    },
  });

  Object.assign(COPY, {
    en: {
      title: "EDUCATION MODE", source: "VOCABULARY", hsk: "HSK", ielts: "IELTS",
      level: "LEVEL", pair: "LANGUAGE PAIR", enPair: "CHINESE -> ENGLISH", ruPair: "CHINESE -> RUSSIAN",
      ieltsZhPair: "ENGLISH -> CHINESE", ieltsRuPair: "ENGLISH -> RUSSIAN",
      tutorialAgain: "SHOW TUTORIAL", start: "START", back: "BACK", pause: "PAUSED", resume: "RESUME",
      restart: "RESTART", exit: "EXIT TO SETUP", correct: "CORRECT!", wrong: "TRY AGAIN",
      score: "SCORE", remaining: "PAIRS", results: "ROUND COMPLETE", matches: "CORRECT MATCHES",
      mistakes: "MISTAKES", accuracy: "ACCURACY", review: "REVIEW", next: "NEXT ROUND",
      change: "CHANGE LEVEL", menu: "BACK TO MENU",
      tutorial: ["Find matching word pairs.", "Drag a word into its translation.", "Correct pairs merge into one drop.", "Double tap a merged drop to pop it early."],
    },
    ru: {
      title: "ОБУЧЕНИЕ", source: "СЛОВАРЬ", hsk: "HSK", ielts: "IELTS",
      level: "УРОВЕНЬ", pair: "ЯЗЫКОВАЯ ПАРА", enPair: "КИТАЙСКИЙ -> АНГЛИЙСКИЙ", ruPair: "КИТАЙСКИЙ -> РУССКИЙ",
      ieltsZhPair: "АНГЛИЙСКИЙ -> КИТАЙСКИЙ", ieltsRuPair: "АНГЛИЙСКИЙ -> РУССКИЙ",
      tutorialAgain: "ПОКАЗАТЬ ОБУЧЕНИЕ", start: "НАЧАТЬ", back: "НАЗАД", pause: "ПАУЗА", resume: "ПРОДОЛЖИТЬ",
      restart: "ЗАНОВО", exit: "К ВЫБОРУ", correct: "ВЕРНО!", wrong: "ПОПРОБУЙ ЕЩЁ",
      score: "СЧЁТ", remaining: "ПАРЫ", results: "РАУНД ПРОЙДЕН", matches: "ВЕРНЫЕ ПАРЫ",
      mistakes: "ОШИБКИ", accuracy: "ТОЧНОСТЬ", review: "ПОВТОРЕНИЕ", next: "СЛЕДУЮЩИЙ РАУНД",
      change: "СМЕНИТЬ УРОВЕНЬ", menu: "В МЕНЮ",
      tutorial: ["Найди правильные пары слов.", "Соедини слово с его переводом.", "Правильные пары сливаются в каплю.", "Двойной тап по слитой капле лопает её."],
    },
    zh: {
      title: "学习模式", source: "词汇", hsk: "HSK", ielts: "IELTS",
      level: "级别", pair: "语言配对", enPair: "中文 -> 英文", ruPair: "中文 -> 俄文",
      ieltsZhPair: "英文 -> 中文", ieltsRuPair: "英文 -> 俄文",
      tutorialAgain: "显示教程", start: "开始", back: "返回", pause: "暂停", resume: "继续",
      restart: "重来", exit: "返回设置", correct: "正确!", wrong: "再试一次",
      score: "分数", remaining: "剩余", results: "本轮完成", matches: "正确配对",
      mistakes: "错误", accuracy: "准确率", review: "复习", next: "下一轮",
      change: "更换级别", menu: "返回菜单",
      tutorial: ["找到正确的词语配对。", "把单词拖到它的翻译上。", "正确配对会合并成水滴。", "双击合并后的水滴可提前爆开。"],
    },
  });

  Object.assign(COPY, {
    en: {
      title: "EDUCATION MODE", source: "VOCABULARY", hsk: "HSK", ielts: "IELTS",
      level: "LEVEL", pair: "LANGUAGE PAIR", enPair: "CHINESE -> ENGLISH", ruPair: "CHINESE -> RUSSIAN",
      ieltsZhPair: "ENGLISH -> CHINESE", ieltsRuPair: "ENGLISH -> RUSSIAN",
      tutorialAgain: "SHOW TUTORIAL", start: "START", back: "BACK", pause: "PAUSED", resume: "RESUME",
      restart: "RESTART", exit: "EXIT TO SETUP", correct: "CORRECT!", wrong: "TRY AGAIN",
      score: "SCORE", remaining: "PAIRS", results: "ROUND COMPLETE", matches: "CORRECT MATCHES",
      mistakes: "MISTAKES", accuracy: "ACCURACY", review: "REVIEW", next: "NEXT ROUND",
      change: "CHANGE LEVEL", menu: "BACK TO MENU",
      tutorial: ["Find matching word pairs.", "Drag a word into its translation.", "Correct pairs merge into one drop.", "Double tap a merged drop to pop it early."],
    },
    ru: {
      title: "ОБУЧЕНИЕ", source: "СЛОВАРЬ", hsk: "HSK", ielts: "IELTS",
      level: "УРОВЕНЬ", pair: "ЯЗЫКОВАЯ ПАРА", enPair: "КИТАЙСКИЙ -> АНГЛИЙСКИЙ", ruPair: "КИТАЙСКИЙ -> РУССКИЙ",
      ieltsZhPair: "АНГЛИЙСКИЙ -> КИТАЙСКИЙ", ieltsRuPair: "АНГЛИЙСКИЙ -> РУССКИЙ",
      tutorialAgain: "ПОКАЗАТЬ ОБУЧЕНИЕ", start: "НАЧАТЬ", back: "НАЗАД", pause: "ПАУЗА", resume: "ПРОДОЛЖИТЬ",
      restart: "ЗАНОВО", exit: "К ВЫБОРУ", correct: "ВЕРНО!", wrong: "ПОПРОБУЙ ЕЩЁ",
      score: "СЧЁТ", remaining: "ПАРЫ", results: "РАУНД ПРОЙДЕН", matches: "ВЕРНЫЕ ПАРЫ",
      mistakes: "ОШИБКИ", accuracy: "ТОЧНОСТЬ", review: "ПОВТОРЕНИЕ", next: "СЛЕДУЮЩИЙ РАУНД",
      change: "СМЕНИТЬ УРОВЕНЬ", menu: "В МЕНЮ",
      tutorial: ["Найди правильные пары слов.", "Соедини слово с его переводом.", "Правильные пары сливаются в каплю.", "Двойной тап по слитой капле лопает её."],
    },
    zh: {
      title: "学习模式", source: "词汇", hsk: "HSK", ielts: "IELTS",
      level: "级别", pair: "语言配对", enPair: "中文 -> 英文", ruPair: "中文 -> 俄文",
      ieltsZhPair: "英文 -> 中文", ieltsRuPair: "英文 -> 俄文",
      tutorialAgain: "显示教程", start: "开始", back: "返回", pause: "暂停", resume: "继续",
      restart: "重来", exit: "返回设置", correct: "正确!", wrong: "再试一次",
      score: "分数", remaining: "剩余", results: "本轮完成", matches: "正确配对",
      mistakes: "错误", accuracy: "准确率", review: "复习", next: "下一轮",
      change: "更换级别", menu: "返回菜单",
      tutorial: ["找到正确的词语配对。", "把单词拖到它的翻译上。", "正确配对会合并成水滴。", "双击合并后的水滴可提前爆开。"],
    },
  });

  Object.assign(COPY, {
    ru: {
      title: "\u041e\u0411\u0423\u0427\u0415\u041d\u0418\u0415",
      source: "\u0421\u041b\u041e\u0412\u0410\u0420\u042c",
      hsk: "HSK",
      ielts: "IELTS",
      level: "\u0423\u0420\u041e\u0412\u0415\u041d\u042c",
      pair: "\u042f\u0417\u042b\u041a\u041e\u0412\u0410\u042f \u041f\u0410\u0420\u0410",
      enPair: "\u041a\u0418\u0422\u0410\u0419\u0421\u041a\u0418\u0419 -> \u0410\u041d\u0413\u041b\u0418\u0419\u0421\u041a\u0418\u0419",
      ruPair: "\u041a\u0418\u0422\u0410\u0419\u0421\u041a\u0418\u0419 -> \u0420\u0423\u0421\u0421\u041a\u0418\u0419",
      ieltsZhPair: "\u0410\u041d\u0413\u041b\u0418\u0419\u0421\u041a\u0418\u0419 -> \u041a\u0418\u0422\u0410\u0419\u0421\u041a\u0418\u0419",
      ieltsRuPair: "\u0410\u041d\u0413\u041b\u0418\u0419\u0421\u041a\u0418\u0419 -> \u0420\u0423\u0421\u0421\u041a\u0418\u0419",
      tutorialAgain: "\u041f\u041e\u041a\u0410\u0417\u0410\u0422\u042c \u041e\u0411\u0423\u0427\u0415\u041d\u0418\u0415",
      start: "\u041d\u0410\u0427\u0410\u0422\u042c",
      back: "\u041d\u0410\u0417\u0410\u0414",
      pause: "\u041f\u0410\u0423\u0417\u0410",
      resume: "\u041f\u0420\u041e\u0414\u041e\u041b\u0416\u0418\u0422\u042c",
      restart: "\u0417\u0410\u041d\u041e\u0412\u041e",
      exit: "\u041a \u0412\u042b\u0411\u041e\u0420\u0423",
      correct: "\u0412\u0415\u0420\u041d\u041e!",
      wrong: "\u041f\u041e\u041f\u0420\u041e\u0411\u0423\u0419 \u0415\u0429\u0401",
      score: "\u0421\u0427\u0401\u0422",
      remaining: "\u041f\u0410\u0420\u042b",
      results: "\u0420\u0410\u0423\u041d\u0414 \u041f\u0420\u041e\u0419\u0414\u0415\u041d",
      matches: "\u0412\u0415\u0420\u041d\u042b\u0415 \u041f\u0410\u0420\u042b",
      mistakes: "\u041e\u0428\u0418\u0411\u041a\u0418",
      accuracy: "\u0422\u041e\u0427\u041d\u041e\u0421\u0422\u042c",
      review: "\u041f\u041e\u0412\u0422\u041e\u0420\u0415\u041d\u0418\u0415",
      next: "\u0421\u041b\u0415\u0414\u0423\u042e\u0429\u0418\u0419 \u0420\u0410\u0423\u041d\u0414",
      change: "\u0421\u041c\u0415\u041d\u0418\u0422\u042c \u0423\u0420\u041e\u0412\u0415\u041d\u042c",
      menu: "\u0412 \u041c\u0415\u041d\u042e",
      tutorial: [
        "\u041d\u0430\u0439\u0434\u0438 \u043f\u0440\u0430\u0432\u0438\u043b\u044c\u043d\u044b\u0435 \u043f\u0430\u0440\u044b \u0441\u043b\u043e\u0432.",
        "\u0421\u043e\u0435\u0434\u0438\u043d\u0438 \u0441\u043b\u043e\u0432\u043e \u0441 \u0435\u0433\u043e \u043f\u0435\u0440\u0435\u0432\u043e\u0434\u043e\u043c.",
        "\u041f\u0440\u0430\u0432\u0438\u043b\u044c\u043d\u044b\u0435 \u043f\u0430\u0440\u044b \u0441\u043b\u0438\u0432\u0430\u044e\u0442\u0441\u044f \u0432 \u043a\u0430\u043f\u043b\u044e.",
        "\u0414\u0432\u043e\u0439\u043d\u043e\u0439 \u0442\u0430\u043f \u043f\u043e \u0441\u043b\u0438\u0442\u043e\u0439 \u043a\u0430\u043f\u043b\u0435 \u043b\u043e\u043f\u0430\u0435\u0442 \u0435\u0451.",
      ],
    },
    zh: {
      title: "\u5b66\u4e60\u6a21\u5f0f",
      source: "\u8bcd\u6c47",
      hsk: "HSK",
      ielts: "IELTS",
      level: "\u7ea7\u522b",
      pair: "\u8bed\u8a00\u914d\u5bf9",
      enPair: "\u4e2d\u6587 -> \u82f1\u6587",
      ruPair: "\u4e2d\u6587 -> \u4fc4\u6587",
      ieltsZhPair: "\u82f1\u6587 -> \u4e2d\u6587",
      ieltsRuPair: "\u82f1\u6587 -> \u4fc4\u6587",
      tutorialAgain: "\u663e\u793a\u6559\u7a0b",
      start: "\u5f00\u59cb",
      back: "\u8fd4\u56de",
      pause: "\u6682\u505c",
      resume: "\u7ee7\u7eed",
      restart: "\u91cd\u6765",
      exit: "\u8fd4\u56de\u8bbe\u7f6e",
      correct: "\u6b63\u786e!",
      wrong: "\u518d\u8bd5\u4e00\u6b21",
      score: "\u5206\u6570",
      remaining: "\u5269\u4f59",
      results: "\u672c\u8f6e\u5b8c\u6210",
      matches: "\u6b63\u786e\u914d\u5bf9",
      mistakes: "\u9519\u8bef",
      accuracy: "\u51c6\u786e\u7387",
      review: "\u590d\u4e60",
      next: "\u4e0b\u4e00\u8f6e",
      change: "\u66f4\u6362\u7ea7\u522b",
      menu: "\u8fd4\u56de\u83dc\u5355",
      tutorial: [
        "\u627e\u5230\u6b63\u786e\u7684\u8bcd\u8bed\u914d\u5bf9\u3002",
        "\u628a\u5355\u8bcd\u62d6\u5230\u5b83\u7684\u7ffb\u8bd1\u4e0a\u3002",
        "\u6b63\u786e\u914d\u5bf9\u4f1a\u5408\u5e76\u6210\u6c34\u6ef4\u3002",
        "\u53cc\u51fb\u5408\u5e76\u540e\u7684\u6c34\u6ef4\u53ef\u63d0\u524d\u7206\u5f00\u3002",
      ],
    },
  });

  for (const copy of Object.values(COPY)) {
    copy.hsk = "HSK";
    copy.ielts = "IELTS";
  }

  // Round stars + "repeat mistakes" strings (merged key by key so earlier tables stay intact).
  const COPY_EXTRA = {
    en: { starAccuracy: "NO MISTAKES", starNoHints: "NO HINTS", starSpeed: "FAST", repeatMistakes: "REPEAT MISTAKES" },
    ru: { starAccuracy: "БЕЗ ОШИБОК", starNoHints: "БЕЗ ПОДСКАЗОК", starSpeed: "БЫСТРО", repeatMistakes: "ПОВТОРИТЬ ОШИБКИ" },
    zh: { starAccuracy: "零失误", starNoHints: "不用提示", starSpeed: "快速", repeatMistakes: "复习错词" },
  };
  for (const [lang, extra] of Object.entries(COPY_EXTRA)) COPY[lang] = { ...(COPY[lang] || {}), ...extra };

  function createEducationMode(adapter) {
    const { ctx } = adapter;
    const state = {
      screen: "setup",
      type: "hsk",
      level: "HSK1",
      languagePair: "zh-en",
      showTutorial: true,
      controls: [],
      drops: [],
      merged: [],
      particles: [],
      matchLinks: [],
      roundItems: [],
      previousIds: {},
      score: 0,
      correct: 0,
      mistakes: 0,
      remaining: 0,
      selectedId: null,
      pointer: { x: 0, y: 0, active: false },
      attemptedThisDrag: false,
      feedback: "",
      feedbackKind: "correct",
      feedbackTimer: 0,
      hintPairId: null,
      hintTimer: 0,
      hintCursor: 0,
      roundEnding: false,
      lastTapId: null,
      lastTapTime: 0,
      tapCandidate: null,
      roundNumber: 0,
      currentPairCount: 3,
      physicsAccumulator: 0,
      floaters: [],
      letters: [],
      shake: 0,
      hintsUsed: 0,
      roundStartAt: 0,
      lastMatchAt: 0,
      resultsAt: 0,
      starsSounded: 0,
      mistakeItems: new Map(),
      wrongPairs: new Map(),
    };

    function metrics() { return adapter.getMetrics(); }
    function locale(useRound = false) {
      if (adapter.getLanguage() === "zh") return "zh";
      if (adapter.getLanguage() === "ru") return "ru";
      if (useRound && state.type === "hsk" && state.languagePair === "zh-ru") return "ru";
      return "en";
    }
    function tr(key, useRound = false) {
      const lang = locale(useRound);
      return COPY[lang]?.[key] || COPY.en[key] || key;
    }
    function roundPairCount() {
      return Math.min(7, 3 + state.roundNumber);
    }

    function roundedPath(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    // ---- Render caches -------------------------------------------------
    // Text measuring loops and blurred shadows were redone for every label on
    // every frame. Results are cached; sprites are rendered at the current
    // device resolution so they look identical to live drawing.
    const fitCache = new Map();
    const widthCache = new Map();
    const splitCache = new Map();
    const textSprites = new Map();
    const panelSprites = new Map();
    function boundedSet(map, key, value, limit) {
      if (map.size >= limit) map.clear();
      map.set(key, value);
      return value;
    }
    function deviceScale() {
      const m = ctx.getTransform();
      return Math.max(0.25, Math.round(Math.hypot(m.a, m.b) * 4) / 4);
    }

    function panel(x, y, w, h, alpha = 0.78) {
      const res = deviceScale();
      const key = `${Math.round(w)}x${Math.round(h)}|${alpha}|${res}`;
      let sprite = panelSprites.get(key);
      if (!sprite) {
        const pad = 24 / res;
        const canvasEl = document.createElement("canvas");
        canvasEl.width = Math.max(1, Math.ceil((w + pad * 2) * res));
        canvasEl.height = Math.max(1, Math.ceil((h + pad * 2) * res));
        const g = canvasEl.getContext("2d");
        g.scale(res, res);
        g.translate(pad, pad);
        g.shadowColor = "rgba(0,0,0,0.25)";
        g.shadowBlur = 14;
        g.beginPath();
        g.moveTo(8, 0);
        g.arcTo(w, 0, w, h, 8);
        g.arcTo(w, h, 0, h, 8);
        g.arcTo(0, h, 0, 0, 8);
        g.arcTo(0, 0, w, 0, 8);
        g.closePath();
        g.fillStyle = `rgba(18,70,77,${alpha})`;
        g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = "rgba(255,255,255,0.34)";
        g.lineWidth = 1.5;
        g.stroke();
        sprite = boundedSet(panelSprites, key, { canvas: canvasEl, pad }, 40);
      }
      ctx.drawImage(sprite.canvas, x - sprite.pad, y - sprite.pad, sprite.canvas.width / res, sprite.canvas.height / res);
    }

    function panelLive(x, y, w, h, alpha = 0.78) {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.25)";
      ctx.shadowBlur = 14;
      roundedPath(x, y, w, h, 8);
      ctx.fillStyle = `rgba(18,70,77,${alpha})`;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.34)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    function addControl(id, x, y, w, h, action) {
      const target = metrics().minTouchTarget || 40;
      const hitW = Math.max(w, target);
      const hitH = Math.max(h, target);
      state.controls.push({
        id,
        x: x - (hitW - w) * 0.5,
        y: y - (hitH - h) * 0.5,
        w: hitW,
        h: hitH,
        action,
      });
    }

    function button(label, x, y, w, h, selected, action, id, primary = false, options = {}) {
      const time = performance.now() / 1000;
      const lensW = options.lensW || w;
      const lensH = options.lensH || h;
      const alwaysLens = options.alwaysLens ?? false;
      const round = options.round || false;
      let textSize = options.textSize || (label.length > 20 ? 12 : 15);
      const maxTextWidth = Math.max(24, w * 0.86);
      while (textSize > 8 && textWidth(label, textSize) > maxTextWidth) textSize -= 1;
      if (selected || primary || alwaysLens) {
        ctx.save();
        ctx.globalAlpha = selected || primary ? 1 : 0.58;
        const selectorBaseW = round ? lensH : Math.max(lensW, textWidth(label, textSize) + 42);
        const selectorW = selectorBaseW * (round ? 1.08 : 1.12);
        const selectorH = lensH * (round ? 1.08 : 1.16);
        if (adapter.drawSelector) adapter.drawSelector(x + w / 2, y + h / 2, selectorW, selectorH);
        else adapter.drawLens(x + w / 2, y + h / 2, selectorW, selectorH, time + x * 0.01, 0.4);
        ctx.restore();
      }
      adapter.drawText(label, x + w / 2, y + h / 2, textSize, selected || primary ? 0.98 : 0.7);
      addControl(id, x, y, w, h, action);
    }

    // Uniform round glass icon button: same lens, same glyph weight for every icon.
    function iconButton(kind, x, y, w, h, action, id) {
      button("", x, y, w, h, false, action, id, false, { alwaysLens: true, round: true });
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (kind === "restart") {
        ctx.beginPath();
        ctx.arc(cx, cy, 6.5, -0.35, Math.PI * 1.45);
        ctx.stroke();
        const ax = cx + 6.5 * Math.cos(-0.35);
        const ay = cy + 6.5 * Math.sin(-0.35);
        ctx.beginPath();
        ctx.moveTo(ax + 3.2, ay - 4.2);
        ctx.lineTo(ax + 1.8, ay + 2.2);
        ctx.lineTo(ax - 4.2, ay - 1);
        ctx.closePath();
        ctx.fill();
      } else if (kind === "pause") {
        roundedPath(cx - 5.5, cy - 6.5, 3.6, 13, 1.6);
        ctx.fill();
        roundedPath(cx + 1.9, cy - 6.5, 3.6, 13, 1.6);
        ctx.fill();
      } else if (kind === "hint") {
        if (hintIconImage?.complete && hintIconImage.naturalWidth) {
          const s = 17;
          ctx.globalAlpha = 0.95;
          ctx.drawImage(hintIconImage, cx - s / 2, cy - s / 2, s, s);
        } else {
          ctx.font = `900 15px ${adapter.getFont()}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("?", cx, cy + 1);
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - 7.5, cy - 0.5);
        ctx.lineTo(cx, cy - 7.5);
        ctx.lineTo(cx + 7.5, cy - 0.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy - 2.5);
        ctx.lineTo(cx - 5, cy + 6.5);
        ctx.lineTo(cx + 5, cy + 6.5);
        ctx.lineTo(cx + 5, cy - 2.5);
        ctx.stroke();
      }
      ctx.restore();
    }

    function speechLanguageForDrop(drop) {
      if (state.type === "hsk") return drop.role === "source" ? "zh-CN" : (state.languagePair === "zh-ru" ? "ru-RU" : "en-US");
      return drop.role === "source" ? "en-US" : (state.languagePair === "en-ru" ? "ru-RU" : "zh-CN");
    }

    function speakDrop(drop) {
      if (!drop || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(drop.label);
      utterance.lang = speechLanguageForDrop(drop);
      utterance.rate = 0.86;
      window.speechSynthesis.speak(utterance);
    }

    function textWidth(text, size) {
      const key = `${size}|${text}`;
      const cached = widthCache.get(key);
      if (cached !== undefined) return cached;
      return boundedSet(widthCache, key, textWidthLive(text, size), 600);
    }

    function textWidthLive(text, size) {
      ctx.save();
      ctx.font = `900 ${size}px ${adapter.getFont()}`;
      const measured = ctx.measureText(text).width;
      ctx.restore();
      return Math.max(measured, Array.from(text).length * size * 0.68);
    }

    function wrapTextLine(text, size, maxWidth) {
      if (textWidth(text, size) <= maxWidth) return [text];
      const words = String(text).trim().split(/\s+/).filter(Boolean);
      const parts = words.length > 1 ? words : Array.from(String(text));
      const lines = [];
      let current = "";
      for (const part of parts) {
        const spacer = words.length > 1 && current ? " " : "";
        const next = `${current}${spacer}${part}`;
        if (current && textWidth(next, size) > maxWidth) {
          lines.push(current);
          current = part;
        } else {
          current = next;
        }
      }
      if (current) lines.push(current);
      return lines;
    }

    function tutorialTextLayout(lines, maxWidth, maxHeight) {
      for (let size = 15; size >= 10; size -= 1) {
        const rows = [];
        for (let i = 0; i < lines.length; i++) {
          const wrapped = wrapTextLine(lines[i], size, maxWidth);
          wrapped.forEach((text, index) => rows.push({ text, paragraphEnd: i < lines.length - 1 && index === wrapped.length - 1 }));
        }
        const lineHeight = size * 1.48;
        const gap = size * 0.58;
        const totalHeight = rows.reduce((sum, row) => sum + lineHeight + (row.paragraphEnd ? gap : 0), 0);
        if (totalHeight <= maxHeight || size === 10) return { rows, size, lineHeight, gap, totalHeight };
      }
      return { rows: [], size: 10, lineHeight: 15, gap: 6, totalHeight: 0 };
    }

    function drawSetup() {
      const { W, H, safeArea, viewportProfile } = metrics();
      state.controls = [];
      adapter.drawBackground();
      const compact = viewportProfile?.compact || H - safeArea.top - safeArea.bottom < 610;
      adapter.drawText(tr("title"), W / 2, safeArea.top + (compact ? 36 : 48), locale() === "zh" ? 25 : 27, 0.98);
      const cardX = 18;
      const cardY = safeArea.top + (compact ? 58 : 82);
      const cardW = W - 36;
      const footerHeight = compact ? 58 : 70;
      const maxCardH = H - cardY - safeArea.bottom - footerHeight;
      // Size the card to its content instead of stretching it to the footer.
      const setupLevels = state.type === "hsk" ? HSK_LEVELS : IELTS_LEVELS;
      const setupColumns = state.type === "hsk" ? 3 : 1;
      const setupLevelH = state.type === "hsk" ? (compact ? 34 : 44) : (compact ? 27 : 35);
      const setupRowGap = compact ? 3 : 8;
      const contentH = (compact ? 18 : 30) + (compact ? 13 : 20) + (compact ? 47 : 66) + (compact ? 13 : 18)
        + Math.ceil(setupLevels.length / setupColumns) * (setupLevelH + setupRowGap) + (compact ? 5 : 12)
        + (compact ? 13 : 18) + (compact ? 32 : 43) + (compact ? 34 : 48) + 4 + (compact ? 24 : 32);
      const cardH = Math.min(maxCardH, contentH);
      panel(cardX, cardY, cardW, cardH);

      let y = cardY + (compact ? 18 : 30);
      adapter.drawText(tr("source"), W / 2, y, 14, 0.76);
      y += compact ? 13 : 20;
      const half = (cardW - 54) / 2;
      const typeHeight = compact ? 34 : 42;
      button(tr("hsk"), cardX + 18, y, half, typeHeight, state.type === "hsk", () => {
        state.type = "hsk"; state.level = "HSK1"; state.languagePair = "zh-en";
      }, "type-hsk");
      button(tr("ielts"), cardX + 36 + half, y, half, typeHeight, state.type === "ielts", () => {
        state.type = "ielts"; state.level = "Beginner"; state.languagePair = "en-zh";
      }, "type-ielts");

      y += compact ? 47 : 66;
      adapter.drawText(tr("level"), W / 2, y, 14, 0.76);
      y += compact ? 13 : 18;
      const levels = state.type === "hsk" ? HSK_LEVELS : IELTS_LEVELS;
      const columns = state.type === "hsk" ? 3 : 1;
      const gap = state.type === "hsk" ? (compact ? 7 : 10) : (compact ? 3 : 8);
      const levelW = state.type === "hsk" ? 58 : (cardW - 36);
      const levelH = state.type === "hsk" ? (compact ? 34 : 44) : (compact ? 27 : 35);
      const levelsBlockW = columns * levelW + (columns - 1) * gap;
      const levelsStartX = state.type === "hsk" ? (W - levelsBlockW) / 2 : cardX + 18;
      levels.forEach((level, index) => {
        const row = Math.floor(index / columns);
        const col = index % columns;
        const label = state.type === "hsk" ? level.replace("HSK", "") : level;
        const levelLens = state.type === "hsk"
          ? { round: true, textSize: 18 }
          : { lensW: cardW - 4, lensH: 48, textSize: level.length > 20 ? 11 : 14 };
        button(label, levelsStartX + col * (levelW + gap), y + row * (levelH + (compact ? 3 : 8)), levelW, levelH,
          state.level === level, () => { state.level = level; }, `level-${index}`, false,
          levelLens);
      });
      y += Math.ceil(levels.length / columns) * (levelH + (compact ? 3 : 8)) + (compact ? 5 : 12);

      adapter.drawText(tr("pair"), W / 2, y, 14, 0.76);
      y += compact ? 13 : 18;
      const pairLens = { lensW: cardW - 64, lensH: compact ? 42 : 50, textSize: locale() === "ru" ? 12 : 13 };
      const pairHeight = compact ? 28 : 36;
      const pairStep = compact ? 32 : 43;
      if (state.type === "hsk") {
        button(tr("enPair"), cardX + 18, y, cardW - 36, pairHeight, state.languagePair === "zh-en",
          () => { state.languagePair = "zh-en"; }, "pair-en", false, pairLens);
        y += pairStep;
        button(tr("ruPair"), cardX + 18, y, cardW - 36, pairHeight, state.languagePair === "zh-ru",
          () => { state.languagePair = "zh-ru"; }, "pair-ru", false, pairLens);
      } else {
        button(tr("ieltsZhPair"), cardX + 18, y, cardW - 36, pairHeight, state.languagePair === "en-zh",
          () => { state.languagePair = "en-zh"; }, "pair-zh", false, pairLens);
        y += pairStep;
        button(tr("ieltsRuPair"), cardX + 18, y, cardW - 36, pairHeight, state.languagePair === "en-ru",
          () => { state.languagePair = "en-ru"; }, "pair-ru", false, pairLens);
      }
      y += compact ? 34 : 48;

      const toggleY = Math.min(cardY + cardH - (compact ? 20 : 26), y + 4);
      drawSetupSwitch(cardX, toggleY, cardW, state.showTutorial, tr("tutorialAgain"));
      addControl("tutorial-toggle", cardX + 18, toggleY - 18, cardW - 36, 36, () => { state.showTutorial = !state.showTutorial; });

      drawFooterButtons(tr("back"), () => adapter.exit(), "setup-back", tr("start"), () => {
        if (state.showTutorial) state.screen = "tutorial";
        else startRound({ resetProgress: true });
      }, "setup-start", compact);
    }

    // Label on the left, iOS-style liquid switch on the right.
    function drawSetupSwitch(cardX, y, cardW, on, label) {
      const switchW = 44;
      const switchH = 24;
      const sx = cardX + cardW - 22 - switchW;
      const labelSize = 13;
      const labelW = Math.min(textWidth(label, labelSize), sx - cardX - 34);
      adapter.drawText(label, cardX + 22 + labelW / 2, y, labelSize, 0.82);
      ctx.save();
      roundedPath(sx, y - switchH / 2, switchW, switchH, switchH / 2);
      ctx.fillStyle = on ? "rgba(96,226,150,0.9)" : "rgba(255,255,255,0.16)";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.stroke();
      const knobX = on ? sx + switchW - switchH / 2 : sx + switchH / 2;
      const knob = ctx.createRadialGradient(knobX - 3, y - 4, 1, knobX, y, switchH / 2);
      knob.addColorStop(0, "#ffffff");
      knob.addColorStop(1, "#d8ecee");
      ctx.shadowColor = "rgba(0,0,0,0.25)";
      ctx.shadowBlur = 4;
      ctx.fillStyle = knob;
      ctx.beginPath();
      ctx.arc(knobX, y, switchH / 2 - 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Secondary (left) and primary (right) buttons centred on one baseline.
    function drawFooterButtons(backLabel, backAction, backId, mainLabel, mainAction, mainId, compact = false) {
      const { W, H, safeArea } = metrics();
      const h = compact ? 42 : 48;
      const cy = H - safeArea.bottom - (compact ? 30 : 36);
      const backW = 100;
      button(backLabel, 20, cy - h / 2, backW, h, false, backAction, backId, false, { alwaysLens: true });
      button(mainLabel, 20 + backW + 12, cy - h / 2, W - 52 - backW, h, true, mainAction, mainId, true);
    }

    function drawTutorial() {
      const { W, H, safeArea } = metrics();
      state.controls = [];
      adapter.drawBackground();
      const panelX = 20;
      const usableHeight = H - safeArea.top - safeArea.bottom;
      const panelY = safeArea.top + usableHeight * 0.18;
      const panelW = W - 40;
      const panelH = Math.min(usableHeight * 0.5, H - panelY - safeArea.bottom - 76);
      panel(panelX, panelY, panelW, panelH, 0.82);
      adapter.drawText(tr("title", true), W / 2, panelY + 58, locale(true) === "zh" ? 27 : 25, 0.98);
      const lines = COPY[locale(true)]?.tutorial || COPY.en.tutorial;
      const layout = tutorialTextLayout(lines, panelW - 44, Math.max(80, panelH - 146));
      let textY = panelY + 116 + Math.max(0, (panelH - 146 - layout.totalHeight) * 0.5);
      for (const row of layout.rows) {
        adapter.drawText(row.text, W / 2, textY, layout.size, 0.86);
        textY += layout.lineHeight + (row.paragraphEnd ? layout.gap : 0);
      }
      drawFooterButtons(tr("back"), () => { state.screen = "setup"; }, "tutorial-back",
        tr("start", true), () => startRound({ resetProgress: true }), "tutorial-start");
    }

    function startRound(options = {}) {
      if (Array.isArray(options.repeatItems) && options.repeatItems.length) {
        // Replay only the words that were mistaken last round.
        state.roundItems = options.repeatItems.slice(0, 7);
        state.currentPairCount = state.roundItems.length;
      } else {
        if (options.resetProgress) state.roundNumber = 0;
        else if (options.advance) state.roundNumber = Math.min(4, state.roundNumber + 1);
        state.currentPairCount = roundPairCount();
        const all = EducationMatching.getVocabularySet(state.type, state.level);
        const key = `${state.type}:${state.level}:${state.languagePair}`;
        state.roundItems = EducationMatching.selectRoundItems(all, state.currentPairCount, state.previousIds[key] || []);
        state.previousIds[key] = state.roundItems.map((item) => item.id);
      }
      state.hintsUsed = 0;
      state.roundStartAt = performance.now();
      state.lastMatchAt = 0;
      state.resultsAt = 0;
      state.starsSounded = 0;
      state.mistakeItems = new Map();
      const definitions = EducationMatching.generateEducationPairs(state.roundItems, state.type, state.languagePair);
      state.score = 0;
      state.correct = 0;
      state.mistakes = 0;
      state.remaining = state.roundItems.length;
      state.merged = [];
      state.particles = [];
      state.floaters = [];
      state.letters = [];
      state.shake = 0;
      state.matchLinks = [];
      state.feedback = "";
      state.feedbackTimer = 0;
      state.hintPairId = null;
      state.hintTimer = 0;
      state.hintCursor = 0;
      state.roundEnding = false;
      state.selectedId = null;
      state.tapCandidate = null;
      state.pointer.active = false;
      state.drops = placeDrops(EducationMatching.shuffleEducationDrops(definitions));
      state.screen = "game";
      state.lastTapId = null;
      state.lastTapTime = 0;
      state.physicsAccumulator = 0;
    }

    function placeDrops(definitions) {
      const { W, H, safeArea } = metrics();
      const top = safeArea.top + 104;
      const bottom = H - safeArea.bottom - 62;
      const r = adapter.getStandardRadius?.() || ((definitions.length > 16 ? 28 : 31) * 1.15);
      const placed = [];
      for (const definition of definitions) {
        let best = null;
        let bestClearance = -Infinity;
        for (let attempt = 0; attempt < 90; attempt++) {
          const x = 30 + r + Math.random() * Math.max(1, W - 60 - r * 2);
          const y = top + r + Math.random() * Math.max(1, bottom - top - r * 2);
          let clearance = Infinity;
          for (const other of placed) {
            const distance = Math.hypot(x - other.x, y - other.y) - r - other.r;
            const pairPenalty = other.pairId === definition.pairId ? r * 2.3 : 0;
            clearance = Math.min(clearance, distance - pairPenalty);
          }
          if (clearance > bestClearance) { bestClearance = clearance; best = { x, y }; }
          if (clearance > 5) break;
        }
        const palette = adapter.getDropColors?.() || DROP_COLORS;
        const color = palette[Math.floor(Math.random() * palette.length)];
        placed.push({
          ...definition,
          physicsId: placed.length + 1,
          x: best.x, y: best.y, r,
          vx: (Math.random() - 0.5) * 0.18,
          vy: 0.04 + Math.random() * 0.08,
          phase: Math.random() * Math.PI * 2,
          color,
          wrongTimer: 0,
          spawnAge: 1,
          squish: 0,
          contactAngle: 0,
          contactStrength: 0,
          contactPatches: [],
          type: "normal",
          isSecret: false,
          mergeCount: 1,
          popTimer: null,
          lastFlowX: best.x,
          lastFlowY: best.y,
          stallTime: 0,
          escapeBias: Math.random() < 0.5 ? -1 : 1,
        });
      }
      return placed;
    }

    function updateGame(dt) {
      const { W, H, safeArea } = metrics();
      const top = safeArea.top + 98;
      const bottom = H - safeArea.bottom - 54;
      const bounds = { minX: safeArea.left + 8, maxX: W - safeArea.right - 8, minY: top, maxY: bottom };
      if (state.feedbackTimer > 0) state.feedbackTimer = Math.max(0, state.feedbackTimer - dt);
      if (state.hintTimer > 0) {
        state.hintTimer = Math.max(0, state.hintTimer - dt);
        if (state.hintTimer === 0) state.hintPairId = null;
      }
      for (const drop of state.drops) {
        drop.wrongTimer = Math.max(0, drop.wrongTimer - dt);
      }
      state.matchLinks = state.matchLinks.filter((link) => {
        link.life -= dt;
        return link.life > 0;
      });
      const physicalDrops = [...state.drops, ...state.merged];
      adapter.stepDrops(physicalDrops, state.pointer, state.selectedId, dt, bounds);

      if (state.pointer.active && !state.attemptedThisDrag) {
        const selected = state.drops.find((drop) => drop.id === state.selectedId);
        if (selected) {
          const touching = state.drops.filter((drop) => (
            drop.id !== selected.id
            && Math.hypot(selected.x - drop.x, selected.y - drop.y) < selected.r + drop.r
          ));
          const match = touching.find((drop) => EducationMatching.validateEducationMatch(selected, drop));
          if (!match) {
            for (const other of touching) bounceWrongPair(selected, other);
          }
          if (match) {
            state.attemptedThisDrag = true;
            handleCorrectMatch(selected, match);
            // The finger keeps dragging the freshly merged drop.
            const mergedNow = state.merged[state.merged.length - 1];
            if (mergedNow) state.selectedId = mergedNow.id;
            state.tapCandidate = null;
            const updatedPhysicalDrops = [...state.drops, ...state.merged];
            adapter.resolveContacts(updatedPhysicalDrops, state.pointer, state.selectedId, dt, bounds);
            return;
          }
        }
      }
      adapter.resolveContacts(physicalDrops, state.pointer, state.selectedId, dt, bounds);

      for (let i = state.merged.length - 1; i >= 0; i--) {
        const bubble = state.merged[i];
        if (state.pointer.active && state.selectedId === bubble.id) {
          bubble.timer = Math.max(bubble.timer, 0.65);
        }
        bubble.timer -= dt;
        if (bubble.timer <= 0) {
          popMergedBubble(bubble);
          state.merged.splice(i, 1);
        }
      }
      updateParticles(dt);
      updateFloaters(dt);
      updateLetters(dt);
      if (state.remaining === 0 && state.merged.length === 0 && state.particles.length === 0 && state.letters.length === 0 && !state.roundEnding) {
        state.roundEnding = true;
        state.screen = "results";
        state.resultsAt = performance.now();
        state.starsSounded = 0;
        adapter.playSfx("complete");
      }
    }

    // Wrong pair: the two drops spring apart, flash red, and the phone gives a short buzz.
    function bounceWrongPair(a, b) {
      // Brushing past a drop is not a mistake; only a deliberate push into it counts.
      if (Math.hypot(b.x - a.x, b.y - a.y) > (a.r + b.r) * 0.82) return;
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      const now = performance.now();
      if (now - (state.wrongPairs.get(key) || -Infinity) < 650) return;
      state.wrongPairs.set(key, now);
      if (state.wrongPairs.size > 40) state.wrongPairs.clear();
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      const kick = 5.2;
      a.vx -= dx * kick; a.vy -= dy * kick;
      b.vx += dx * kick * 0.8; b.vy += dy * kick * 0.8;
      for (const drop of [a, b]) {
        drop.wrongTimer = 0.55;
        drop.squish = Math.max(drop.squish || 0, 0.22);
        drop.deformTimer = Math.max(drop.deformTimer || 0, 0.35);
        drop.settleFrames = 0;
      }
      // Nudge the finger target back too, so the dragged drop visibly rebounds.
      if (state.pointer.active && state.selectedId === a.id) {
        state.pointer.x -= dx * a.r * 0.6;
        state.pointer.y -= dy * a.r * 0.6;
      }
      // One drag counts as at most one mistake, however many times it bounces.
      if (!state.wrongCountedThisDrag) {
        state.wrongCountedThisDrag = true;
        state.mistakes++;
        if (a.item) state.mistakeItems.set(a.item.id, a.item);
      }
      state.feedback = tr("wrong", true);
      state.feedbackKind = "wrong";
      state.feedbackTimer = 0.9;
      adapter.playSfx("impact", 0.9, 0.8);
      adapter.haptic?.("eduWrong", { kind: "notification", type: "error", ms: 28, minInterval: 0.3 });
    }

    function addFloater(text, x, y, color, size) {
      state.floaters.push({ text, x, y, color, size, age: 0, life: 1.05 });
      if (state.floaters.length > 8) state.floaters.shift();
    }

    function updateFloaters(dt) {
      for (const f of state.floaters) f.age += dt;
      state.floaters = state.floaters.filter((f) => f.age < f.life);
      state.shake = Math.max(0, state.shake - dt * 22);
    }

    function drawFloaters() {
      for (const f of state.floaters) {
        const t = f.age / f.life;
        const pop = t < 0.18 ? 0.5 + 0.7 * (t / 0.18) : (t < 0.3 ? 1.2 - (t - 0.18) / 0.12 * 0.2 : 1);
        const y = f.y - 46 * Math.min(1, t * 1.6) - 10 * t;
        ctx.save();
        ctx.globalAlpha = t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
        ctx.translate(f.x, y);
        ctx.scale(pop, pop);
        if (adapter.drawOutlinedText) adapter.drawOutlinedText(f.text, 0, 0, f.size, f.color, "rgba(10,40,50,0.6)");
        else adapter.drawText(f.text, 0, 0, f.size, 1);
        ctx.restore();
      }
    }

    function handleCorrectMatch(a, b) {
      const item = a.item;
      const source = a.role === "source" ? a : b;
      const target = a.role === "target" ? a : b;
      const mergedX = (a.x + b.x) / 2;
      const mergedY = (a.y + b.y) / 2;
      state.matchLinks.push({
        fromX: source.x, fromY: source.y,
        toX: target.x, toY: target.y,
        colorA: source.color.fill, colorB: target.color.fill,
        life: 0.42, duration: 0.42,
      });
      state.drops = state.drops.filter((drop) => drop.id !== a.id && drop.id !== b.id);
      state.merged.push({
        id: `merged-${item.id}-${performance.now()}`,
        pairId: item.id,
        item,
        sourceLabel: source.label,
        targetLabel: target.label,
        pinyin: source.pinyin,
        x: mergedX,
        y: mergedY,
        r: adapter.getMergedRadius?.(2) || Math.min(78, Math.sqrt(a.r * a.r + b.r * b.r) * 1.18),
        color: source.color,
        gradientColors: [source.color, target.color],
        gradientSmooth: true,
        timer: 3,
        timerDuration: 3,
        // Keep the pair's momentum so the merged drop flows on instead of stalling.
        vx: (a.vx + b.vx) * 0.5,
        vy: (a.vy + b.vy) * 0.5,
        phase: Math.random() * Math.PI * 2,
        physicsId: 1000 + state.correct,
        spawnAge: 1,
        squish: 0.24,
        deformTimer: 0.3,
        mergeVisualFromRadius: Math.max(a.r, b.r),
        mergeGrowthAge: 0,
        mergeGrowthDuration: 0.26,
        contactAngle: 0,
        contactStrength: 0,
        contactPatches: [],
        type: "normal",
        isSecret: false,
        mergeCount: 2,
        popTimer: null,
        lastFlowX: mergedX,
        lastFlowY: mergedY,
        stallTime: 0,
        escapeBias: Math.random() < 0.5 ? -1 : 1,
      });
      state.score += 100;
      state.lastMatchAt = performance.now();
      const floaterColor = adapter.scoreColor?.(source.color) || "#ffffff";
      addFloater("+100", mergedX, mergedY - 34, floaterColor, 26);
      state.correct++;
      state.remaining--;
      if (state.hintPairId === item.id) {
        state.hintPairId = null;
        state.hintTimer = 0;
      }
      // Finger stays down: the caller hands control to the merged drop.
      state.tapCandidate = null;
      state.feedback = tr("correct", true);
      state.feedbackKind = "correct";
      state.feedbackTimer = 1.15;
      adapter.playSfx("group");
    }

    function popMergedBubbleNow(bubble) {
      const index = state.merged.indexOf(bubble);
      if (index < 0) return false;
      popMergedBubble(bubble);
      state.merged.splice(index, 1);
      state.pointer.active = false;
      state.selectedId = null;
      state.attemptedThisDrag = false;
      return true;
    }

    // On pop, every letter of the bubble's words flies off on its own, spinning and falling.
    function burstBubbleLetters(bubble) {
      const hasPinyin = Boolean(bubble.pinyin);
      const lines = [
        { text: bubble.sourceLabel, y: bubble.y - (hasPinyin ? 18 : 11), size: 17, maxW: bubble.r * 1.5 },
        hasPinyin ? { text: bubble.pinyin, y: bubble.y, size: 10, maxW: bubble.r * 1.45 } : null,
        { text: bubble.targetLabel, y: bubble.y + (hasPinyin ? 18 : 12), size: 14, maxW: bubble.r * 1.5 },
      ].filter((line) => line && line.text);
      const font = adapter.getFont();
      ctx.save();
      for (const line of lines) {
        const chars = Array.from(String(line.text));
        let size = line.size;
        ctx.font = `900 ${size}px ${font}`;
        let width = ctx.measureText(line.text).width;
        if (width > line.maxW) {
          size = Math.max(8, Math.floor(size * line.maxW / width));
          ctx.font = `900 ${size}px ${font}`;
          width = ctx.measureText(line.text).width;
        }
        let x = bubble.x - width / 2;
        for (const ch of chars) {
          const w = ctx.measureText(ch).width;
          if (ch.trim()) {
            const cx = x + w / 2;
            const dx = cx - bubble.x;
            const dy = line.y - bubble.y;
            const d = Math.hypot(dx, dy) || 1;
            const speed = 2.2 + Math.random() * 2.4;
            state.letters.push({
              ch, size,
              x: cx, y: line.y,
              vx: (dx / d) * speed + (Math.random() - 0.5) * 1.6,
              vy: (dy / d) * speed * 0.6 - 2.6 - Math.random() * 2,
              rot: 0,
              vrot: (Math.random() - 0.5) * 0.35,
              age: 0,
              life: 1 + Math.random() * 0.35,
            });
          }
          x += w;
        }
      }
      ctx.restore();
      if (state.letters.length > 80) state.letters.splice(0, state.letters.length - 80);
    }

    function updateLetters(dt) {
      const f = dt * 60;
      for (const l of state.letters) {
        l.age += dt;
        l.vy += 0.16 * f;
        l.vx *= Math.pow(0.99, f);
        l.x += l.vx * f;
        l.y += l.vy * f;
        l.rot += l.vrot * f;
      }
      state.letters = state.letters.filter((l) => l.age < l.life);
    }

    function drawLetters() {
      for (const l of state.letters) {
        const t = l.age / l.life;
        const pop = t < 0.12 ? 1 + 0.35 * (t / 0.12) : 1.35 - Math.min(0.35, (t - 0.12) * 0.8);
        ctx.save();
        ctx.globalAlpha = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
        ctx.translate(l.x, l.y);
        ctx.rotate(l.rot);
        ctx.scale(pop, pop);
        if (adapter.drawOutlinedText) adapter.drawOutlinedText(l.ch, 0, 0, l.size, "#ffffff", "rgba(10,40,50,0.6)");
        else adapter.drawText(l.ch, 0, 0, l.size, 1);
        ctx.restore();
      }
    }

    function popMergedBubble(bubble) {
      adapter.playSfx("pop", 0.55);
      burstBubbleLetters(bubble);
      if (adapter.spawnPopSplash) {
        adapter.spawnPopSplash(state.particles, bubble.x, bubble.y, bubble.r, bubble.gradientColors || [bubble.color]);
        return;
      }
      for (let i = 0; i < 18; i++) {
        const angle = i / 18 * Math.PI * 2;
        const particleColor = bubble.gradientColors?.[i % bubble.gradientColors.length] || bubble.color;
        state.particles.push({
          x: bubble.x, y: bubble.y,
          vx: Math.cos(angle) * (0.7 + Math.random() * 1.3),
          vy: Math.sin(angle) * (0.7 + Math.random() * 1.3),
          r: 2 + Math.random() * 3,
          life: 0.65,
          color: particleColor.glow || particleColor.fill,
        });
      }
    }

    function updateParticles(dt) {
      if (adapter.paintParticles) return; // shared painter advances and expires particles
      for (const particle of state.particles) {
        particle.life -= dt;
        particle.x += particle.vx * dt * 60;
        particle.y += particle.vy * dt * 60;
        particle.vy += 0.01;
      }
      state.particles = state.particles.filter((particle) => particle.life > 0);
    }

    function bubblePath(drop, scale = 1) {
      ctx.beginPath();
      const points = 48;
      for (let i = 0; i <= points; i++) {
        const angle = i / points * Math.PI * 2;
        const wobble = Math.sin(angle * 3 + drop.phase) * drop.r * 0.018;
        const radius = (drop.r + wobble) * scale;
        const x = drop.x + Math.cos(angle) * radius;
        const y = drop.y + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }

    function drawBubble(drop, merged = false) {
      const pulse = merged && drop.timer < 0.35 ? 1 + (0.35 - drop.timer) * 0.24 : 1;
      const originalRadius = drop.r;
      drop.r *= pulse;
      const timerProgress = merged && adapter.mainPopTimer
        ? Math.max(0, Math.min(1, drop.timer / Math.max(0.01, drop.timerDuration || 3)))
        : undefined;
      adapter.drawDrop(drop, {
        selected: drop.id === state.selectedId,
        alpha: 0.9,
        timerProgress,
      });
      if (merged && !adapter.mainPopTimer) drawMergedPopTimer(drop);
      if (drop.wrongTimer > 0) {
        ctx.save();
        ctx.shadowColor = "rgba(255,45,55,0.9)";
        ctx.shadowBlur = 14;
        ctx.strokeStyle = "rgba(255,70,80,0.9)";
        ctx.lineWidth = 2.5;
        bubblePath(drop);
        ctx.stroke();
        ctx.restore();
      }
      drop.r = originalRadius;
    }

    function drawMergedPopTimer(drop) {
      const duration = Math.max(0.01, drop.timerDuration || 3);
      const remaining = Math.max(0, Math.min(1, drop.timer / duration));
      const warning = remaining < 0.28;
      const time = performance.now() / 1000;
      const pulse = 1 + Math.sin(time * (warning ? 15 : 7)) * (warning ? 0.035 : 0.012);
      const radius = drop.r * 0.86 * pulse;
      const start = -Math.PI / 2;
      const end = start + Math.PI * 2 * remaining;

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.2)";
      ctx.lineWidth = Math.max(2, drop.r * 0.052);
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = warning ? "rgba(255,226,96,0.98)" : "rgba(225,255,245,0.94)";
      ctx.shadowColor = warning ? "rgba(255,168,40,0.95)" : "rgba(145,255,230,0.86)";
      ctx.shadowBlur = warning ? 15 : 9;
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, radius, start, end);
      ctx.stroke();

      const markerX = drop.x + Math.cos(end) * radius;
      const markerY = drop.y + Math.sin(end) * radius;
      ctx.fillStyle = "rgba(255,255,255,0.98)";
      ctx.beginPath();
      ctx.arc(markerX, markerY, Math.max(2.2, drop.r * 0.045), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    function showHint() {
      const availablePairIds = [...new Set(state.drops.map((drop) => drop.pairId))]
        .filter((pairId) => state.drops.filter((drop) => drop.pairId === pairId).length === 2);
      if (!availablePairIds.length) return;
      state.hintsUsed++;
      state.hintPairId = availablePairIds[state.hintCursor % availablePairIds.length];
      state.hintCursor = (state.hintCursor + 1) % availablePairIds.length;
      state.hintTimer = 3;
    }

    function drawHintGlow(drop) {
      if (state.hintTimer <= 0 || drop.pairId !== state.hintPairId) return;
      const pulse = 1 + Math.sin(performance.now() / 120) * 0.06;
      ctx.save();
      ctx.strokeStyle = "rgba(255,244,105,0.96)";
      ctx.lineWidth = 4;
      ctx.shadowColor = "rgba(255,235,70,0.95)";
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, drop.r * 1.12 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    function drawHintButton(x, y, size) {
      const time = performance.now() / 1000;
      if (adapter.drawSelector) adapter.drawSelector(x + size / 2, y + size / 2, size * 1.5, size * 1.26);
      else adapter.drawLens(x + size / 2, y + size / 2, size * 1.28, size * 1.08, time + 0.4, 0.35);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.strokeStyle = "rgba(255,255,255,0.62)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(x + size / 2, y + size / 2, size * 0.56, size * 0.46, -0.08, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (hintIconImage?.complete && hintIconImage.naturalWidth) {
        const iconSize = Math.max(1, size * 0.62 - 2);
        ctx.save();
        ctx.globalAlpha = 0.94;
        ctx.drawImage(hintIconImage, x + (size - iconSize) / 2, y + (size - iconSize) / 2, iconSize, iconSize);
        ctx.restore();
      }
      addControl("game-hint", x, y, size, size, showHint);
    }

    function fittedFont(text, maxWidth, preferred, minimum = 9) {
      const key = `${adapter.getFont()}|${text}|${Math.round(maxWidth * 2)}|${preferred}|${minimum}`;
      const cached = fitCache.get(key);
      if (cached !== undefined) {
        ctx.font = `900 ${cached}px ${adapter.getFont()}`;
        return cached;
      }
      let size = preferred;
      while (size > minimum) {
        ctx.font = `900 ${size}px ${adapter.getFont()}`;
        if (ctx.measureText(text).width <= maxWidth) break;
        size--;
      }
      return boundedSet(fitCache, key, size, 1500);
    }

    function liquidText(text, x, y, maxWidth, preferred, alpha = 1) {
      if (!text) return;
      const size = fittedFont(text, maxWidth, preferred);
      const font = adapter.getFont();
      const res = deviceScale();
      const key = `${font}|${size}|${alpha}|${res}|${text}`;
      let sprite = textSprites.get(key);
      if (!sprite) {
        ctx.save();
        ctx.font = `900 ${size}px ${font}`;
        const width = ctx.measureText(text).width * 1.015;
        ctx.restore();
        const pad = 8 / res;
        const w = width + pad * 2;
        const h = size * 1.6 + pad * 2;
        const canvasEl = document.createElement("canvas");
        canvasEl.width = Math.max(1, Math.ceil(w * res));
        canvasEl.height = Math.max(1, Math.ceil(h * res));
        const g = canvasEl.getContext("2d");
        g.scale(res, res);
        g.translate(w / 2, h / 2);
        g.scale(1.015, 0.985);
        g.font = `900 ${size}px ${font}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.shadowColor = "rgba(0,25,35,0.45)";
        g.shadowBlur = 3;
        g.shadowOffsetY = 1;
        g.fillStyle = `rgba(255,255,255,${alpha})`;
        g.fillText(text, 0, 0);
        sprite = boundedSet(textSprites, key, { canvas: canvasEl, w, h }, 400);
      }
      ctx.drawImage(sprite.canvas, x - sprite.w / 2, y - sprite.h / 2, sprite.w, sprite.h);
    }

    function liquidTextLive(text, x, y, maxWidth, preferred, alpha = 1) {
      const size = fittedFont(text, maxWidth, preferred);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.015, 0.985);
      ctx.font = `900 ${size}px ${adapter.getFont()}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,25,35,0.45)";
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }

    function liquidTextBlock(text, x, y, maxWidth, preferred, alpha = 1) {
      const key = `${adapter.getFont()}|${Math.round(maxWidth * 2)}|${text}`;
      let split = splitCache.get(key);
      if (!split) split = boundedSet(splitCache, key, splitTextBlock(text, maxWidth), 600);
      if (split.length === 1) {
        liquidText(text, x, y, maxWidth, preferred, alpha);
        return;
      }
      liquidText(split[0], x, y - 6, maxWidth, Math.max(10, preferred - 2), alpha);
      liquidText(split[1], x, y + 7, maxWidth, Math.max(10, preferred - 2), alpha);
    }

    function splitTextBlock(text, maxWidth) {
      const words = String(text).split(/\s+/).filter(Boolean);
      const minimumSize = 9;
      ctx.font = `900 ${minimumSize}px ${adapter.getFont()}`;
      if (words.length < 2 || ctx.measureText(text).width <= maxWidth) return [text];
      let best = [text];
      let bestWidth = Infinity;
      for (let split = 1; split < words.length; split++) {
        const lines = [words.slice(0, split).join(" "), words.slice(split).join(" ")];
        const width = Math.max(...lines.map((line) => ctx.measureText(line).width));
        if (width < bestWidth) { bestWidth = width; best = lines; }
      }
      return best;
    }

    function drawDropText(drop) {
      if (drop.role === "source" && drop.pinyin) {
        liquidText(drop.label, drop.x, drop.y - 7, drop.r * 1.55, 17);
        liquidText(drop.pinyin, drop.x, drop.y + 11, drop.r * 1.5, 10, 0.86);
      } else {
        liquidTextBlock(drop.label, drop.x, drop.y, drop.r * 1.55, drop.label.length > 12 ? 12 : 16);
      }
    }

    function drawMergedText(bubble) {
      const hasPinyin = Boolean(bubble.pinyin);
      liquidText(bubble.sourceLabel, bubble.x, bubble.y - (hasPinyin ? 18 : 11), bubble.r * 1.5, 17);
      if (hasPinyin) liquidText(bubble.pinyin, bubble.x, bubble.y, bubble.r * 1.45, 10, 0.84);
      liquidTextBlock(bubble.targetLabel, bubble.x, bubble.y + (hasPinyin ? 18 : 12), bubble.r * 1.5, 14);
    }

    // "Label  value" chip: small dim label, bigger bright value.
    function drawHudStat(label, value, cx, cy) {
      const labelSize = 11;
      const valueSize = 16;
      const valueText = String(value);
      const lw = textWidth(label, labelSize);
      const vw = textWidth(valueText, valueSize);
      const total = lw + 6 + vw;
      const x0 = cx - total / 2;
      ctx.save();
      roundedPath(x0 - 10, cy - 12, total + 20, 24, 12);
      ctx.fillStyle = "rgba(0,30,36,0.28)";
      ctx.fill();
      ctx.restore();
      adapter.drawText(label, x0 + lw / 2, cy + 1, labelSize, 0.72);
      adapter.drawText(valueText, x0 + lw + 6 + vw / 2, cy, valueSize, 0.98);
    }

    function drawTopBar() {
      const { W, safeArea } = metrics();
      const y = safeArea.top + 8;
      const barH = 78;
      panel(8, y, W - 16, barH, 0.68);
      // Two icon columns (left: pause / hint, right: restart / home), same size,
      // rows centred in the bar; text lives only between the columns.
      const size = 30;
      const row1 = y + 21 - size / 2;
      const row2 = y + barH - 21 - size / 2;
      const leftX = 16;
      const rightX = W - 16 - size;
      const titleMax = W - 2 * (leftX + size + 10);
      const titleText = tr("title");
      const titleSize = Math.min(locale() === "zh" ? 17 : 15, fittedFont(titleText, titleMax, locale() === "zh" ? 17 : 15));
      adapter.drawText(titleText, W / 2, y + 16, titleSize, 0.92);
      adapter.drawText(state.type === "hsk" ? state.level.replace("HSK", "HSK ") : `IELTS ${state.level}`, W / 2, y + 36, 12, 0.74);
      const statsGap = (W - 2 * (leftX + size + 8)) / 4;
      drawHudStat(tr("score"), state.score, W / 2 - statsGap, y + 60);
      drawHudStat(tr("remaining"), state.remaining, W / 2 + statsGap, y + 60);
      iconButton("pause", leftX, row1, size, size, () => { state.screen = "paused"; }, "game-pause");
      iconButton("hint", leftX, row2, size, size, showHint, "game-hint");
      iconButton("restart", rightX, row1, size, size, () => startRound(), "game-restart");
      iconButton("home", rightX, row2, size, size, () => { state.screen = "setup"; state.tapCandidate = null; }, "game-exit");
    }

    function drawMatchLinks() {
      for (const link of state.matchLinks) {
        const alpha = Math.max(0, link.life / link.duration);
        const dx = link.toX - link.fromX;
        const dy = link.toY - link.fromY;
        const length = Math.max(1, Math.hypot(dx, dy));
        const bend = Math.min(42, length * 0.22);
        const midX = (link.fromX + link.toX) / 2 - dy / length * bend;
        const midY = (link.fromY + link.toY) / 2 + dx / length * bend;
        const gradient = ctx.createLinearGradient(link.fromX, link.fromY, link.toX, link.toY);
        gradient.addColorStop(0, link.colorA);
        gradient.addColorStop(1, link.colorB);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 6 * alpha + 2;
        ctx.shadowColor = "rgba(255,255,255,0.9)";
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.moveTo(link.fromX, link.fromY);
        ctx.quadraticCurveTo(midX, midY, link.toX, link.toY);
        ctx.stroke();
        ctx.restore();
      }
    }

    function advanceGame(frameDt) {
      const timing = adapter.getPhysicsTiming?.() || { step: 1 / 60, maxSubsteps: 6 };
      state.physicsAccumulator += Math.min(timing.step * timing.maxSubsteps, Math.max(0, frameDt));
      let substeps = 0;
      while (state.physicsAccumulator + 1e-9 >= timing.step && substeps < timing.maxSubsteps) {
        updateGame(timing.step);
        state.physicsAccumulator -= timing.step;
        substeps++;
        if (state.screen !== "game") break;
      }
      if (substeps >= timing.maxSubsteps && state.physicsAccumulator >= timing.step) {
        state.physicsAccumulator %= timing.step;
      }
    }

    function drawGame(dt, update = true) {
      state.controls = [];
      if (update) advanceGame(dt);
      adapter.drawBackground();
      ctx.save();
      drawMatchLinks();
      for (const drop of state.drops) { drawHintGlow(drop); drawBubble(drop); drawDropText(drop); }
      for (const bubble of state.merged) { drawBubble(bubble, true); drawMergedText(bubble); }
      if (adapter.paintParticles) adapter.paintParticles(state.particles, update && state.screen === "game" ? dt : 0);
      else for (const particle of state.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, particle.life / 0.65);
        ctx.fillStyle = particle.color;
        ctx.beginPath(); ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      drawLetters();
      drawFloaters();
      ctx.restore();
      drawTopBar();
      if (state.feedbackTimer > 0) {
        const { W, H } = metrics();
        const color = state.feedbackKind === "correct" ? "rgba(100,255,170,0.95)" : "rgba(255,100,110,0.95)";
        ctx.save();
        ctx.globalAlpha = Math.min(1, state.feedbackTimer * 2);
        ctx.font = `900 ${locale(true) === "zh" ? 23 : 20}px ${adapter.getFont()}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,25,30,0.48)";
        ctx.shadowBlur = 4;
        ctx.fillStyle = color;
        ctx.fillText(state.feedback, W / 2, H * 0.18);
        ctx.restore();
      }
    }

    function drawPaused() {
      const { W, H } = metrics();
      drawGame(0, false);
      ctx.fillStyle = "rgba(0,20,28,0.62)";
      ctx.fillRect(0, 0, W, H);
      state.controls = [];
      panel(28, H / 2 - 142, W - 56, 284, 0.88);
      adapter.drawText(tr("pause"), W / 2, H / 2 - 100, 27, 0.98);
      button(tr("resume"), 48, H / 2 - 62, W - 96, 48, true, () => { state.screen = "game"; }, "pause-resume", true);
      button(tr("restart"), 48, H / 2 + 2, W - 96, 44, false, startRound, "pause-restart");
      button(tr("exit"), 48, H / 2 + 62, W - 96, 44, false, () => { state.screen = "setup"; }, "pause-exit");
    }

    function drawResults() {
      const { W, H, safeArea } = metrics();
      state.controls = [];
      adapter.drawBackground();
      const top = safeArea.top + 24;
      const repeatList = [...state.mistakeItems.values()];
      // Buttons stacked from the bottom: [next] / [change | menu] / [repeat mistakes].
      const nextH = 48;
      const nextY = H - safeArea.bottom - 14 - nextH;
      const rowH = 38;
      const rowY = nextY - 10 - rowH;
      const repeatH = 42;
      const repeatY = rowY - 10 - repeatH;
      const buttonsTop = repeatList.length ? repeatY : rowY;
      const panelBottom = buttonsTop - 14;
      panel(16, top, W - 32, panelBottom - top, 0.86);
      adapter.drawText(tr("results"), W / 2, top + 34, locale() === "zh" ? 25 : 24, 0.98);
      drawRoundStars(W / 2, top + 80);
      adapter.drawText(`${tr("score")}: ${state.score}`, W / 2, top + 136, 19, 0.92);
      adapter.drawText(`${tr("matches")}: ${state.correct}`, W / 2, top + 160, 14, 0.82);
      adapter.drawText(tr("review"), W / 2, top + 190, 16, 0.9);
      const listTop = top + 214;
      const repeatItems = repeatList;
      const available = panelBottom - 18 - listTop;
      const rowHeight = Math.max(16, Math.min(27, available / Math.max(1, state.roundItems.length)));
      state.roundItems.forEach((item, index) => {
        const target = state.type === "hsk"
          ? (state.languagePair === "zh-ru" ? item.russian : item.english)
          : (state.languagePair === "en-ru" ? item.russian : item.chinese);
        const line = state.type === "hsk" ? `${item.chinese} / ${item.pinyin} / ${target}` : `${item.word} / ${target}`;
        adapter.drawText(line, W / 2, listTop + index * rowHeight, line.length > 30 ? 10 : 12, 0.78);
      });
      const halfW = (W - 52) / 2;
      button(tr("change"), 20, rowY, halfW, rowH, false, () => { state.screen = "setup"; }, "result-change", false, { alwaysLens: true });
      button(tr("menu"), 32 + halfW, rowY, halfW, rowH, false, adapter.exit, "result-menu", false, { alwaysLens: true });
      button(tr("next"), 20, nextY, W - 40, nextH, true, () => startRound({ advance: true }), "result-next", true);
      if (repeatItems.length) {
        button(`${tr("repeatMistakes")} (${repeatItems.length})`, 20, repeatY, W - 40, repeatH, false,
          () => startRound({ repeatItems }), "result-repeat", false, { alwaysLens: true });
      }
    }

    function roundStars() {
      const seconds = state.lastMatchAt && state.roundStartAt ? (state.lastMatchAt - state.roundStartAt) / 1000 : Infinity;
      return [
        { key: "starAccuracy", earned: state.mistakes === 0 },
        { key: "starNoHints", earned: state.hintsUsed === 0 },
        { key: "starSpeed", earned: seconds <= Math.max(1, state.roundItems.length) * 6 },
      ];
    }

    function starPath(cx, cy, outer, inner) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const radius = i % 2 ? inner : outer;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }

    // Three stars pop in one after another; earned ones are gold, the rest stay as outlines.
    function drawRoundStars(cx, cy) {
      const stars = roundStars();
      const age = (performance.now() - (state.resultsAt || performance.now())) / 1000;
      const gap = Math.min(96, (metrics().W - 80) / 3);
      stars.forEach((star, index) => {
        const t = Math.max(0, Math.min(1, (age - 0.25 - index * 0.28) / 0.35));
        if (t > 0 && state.starsSounded <= index) {
          state.starsSounded = index + 1;
          if (star.earned) adapter.playSfx("group", 0.7, Math.pow(2, (index * 3) / 12));
        }
        const x = cx + (index - 1) * gap;
        const pop = t <= 0 ? 0 : (t < 0.7 ? 1.25 * (t / 0.7) : 1.25 - 0.25 * ((t - 0.7) / 0.3));
        const size = 21;
        ctx.save();
        ctx.translate(x, cy);
        ctx.scale(Math.max(0.001, pop), Math.max(0.001, pop));
        starPath(0, 0, size, size * 0.46);
        if (star.earned) {
          const g = ctx.createLinearGradient(0, -size, 0, size);
          g.addColorStop(0, "#fff6a8");
          g.addColorStop(0.55, "#ffd23f");
          g.addColorStop(1, "#f29a12");
          ctx.fillStyle = g;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.stroke();
        } else {
          ctx.fillStyle = "rgba(255,255,255,0.12)";
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "rgba(255,255,255,0.4)";
          ctx.stroke();
        }
        ctx.restore();
        if (t > 0) adapter.drawText(tr(star.key), x, cy + 33, locale() === "zh" ? 11 : 9, star.earned ? 0.9 : 0.5);
      });
    }

    function draw(dt) {
      if (state.screen === "setup") drawSetup();
      else if (state.screen === "tutorial") drawTutorial();
      else if (state.screen === "game") drawGame(dt, true);
      else if (state.screen === "paused") drawPaused();
      else drawResults();
    }

    function pointerDown(point) {
      for (const control of state.controls) {
        if (point.x >= control.x && point.x <= control.x + control.w && point.y >= control.y && point.y <= control.y + control.h) {
          adapter.playSfx("ui");
          control.action();
          return true;
        }
      }
      if (state.screen !== "game") return false;
      const now = performance.now();
      // Pick the drop actually under the finger (closest relative to its radius), so a big
      // merged bubble no longer steals touches meant for the drops next to it.
      let best = null;
      let bestScore = Infinity;
      for (const bubble of state.merged) {
        const score = Math.hypot(point.x - bubble.x, point.y - bubble.y) / bubble.r;
        if (score <= 1.24 && score < bestScore) { best = bubble; bestScore = score; }
      }
      for (const drop of state.drops) {
        const score = Math.hypot(point.x - drop.x, point.y - drop.y) / drop.r - 0.04;
        if (score <= 1.16 && score < bestScore) { best = drop; bestScore = score; }
      }
      for (let i = state.merged.length - 1; i >= 0; i--) {
        const bubble = state.merged[i];
        if (bubble === best) {
          const isDoubleTap = state.lastTapId === bubble.id && now - state.lastTapTime < 380;
          state.lastTapId = bubble.id;
          state.lastTapTime = now;
          if (isDoubleTap) return popMergedBubbleNow(bubble);
          state.selectedId = bubble.id;
          state.pointer = { x: point.x, y: point.y, active: true };
          state.attemptedThisDrag = true;
          bubble.timer = Math.max(bubble.timer, 0.65);
          return true;
        }
      }
      for (let i = state.drops.length - 1; i >= 0; i--) {
        const drop = state.drops[i];
        if (drop === best) {
          state.lastTapId = drop.id;
          state.lastTapTime = now;
          state.selectedId = drop.id;
          state.pointer = { x: point.x, y: point.y, active: true };
          state.attemptedThisDrag = false;
          state.wrongCountedThisDrag = false;
          state.tapCandidate = { id: drop.id, startX: point.x, startY: point.y, moved: false };
          return true;
        }
      }
      return false;
    }

    function pointerMove(point) {
      if (!state.pointer.active) return;
      state.pointer.x = point.x;
      state.pointer.y = point.y;
      if (state.tapCandidate && Math.hypot(point.x - state.tapCandidate.startX, point.y - state.tapCandidate.startY) > 8) {
        state.tapCandidate.moved = true;
      }
    }

    function pointerUp() {
      const candidate = state.tapCandidate;
      if (candidate && !candidate.moved) speakDrop(state.drops.find((drop) => drop.id === candidate.id));
      state.tapCandidate = null;
      state.pointer.active = false;
      state.selectedId = null;
      state.attemptedThisDrag = false;
    }

    function openSetup() {
      state.screen = "setup";
      state.pointer.active = false;
      state.selectedId = null;
      state.tapCandidate = null;
    }

    // Cached text measurements/sprites are stale once a web font finishes loading.
    function clearTextCaches() {
      fitCache.clear();
      widthCache.clear();
      splitCache.clear();
      textSprites.clear();
    }

    return { state, draw, pointerDown, pointerMove, pointerUp, openSetup, clearTextCaches };
  }

  window.createEducationMode = createEducationMode;
})();
