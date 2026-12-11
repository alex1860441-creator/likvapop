(() => {
  "use strict";

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function getVocabularySet(type, level) {
    const source = type === "hsk" ? window.HSK_VOCABULARY : window.IELTS_VOCABULARY;
    return [...(source?.[level] || [])];
  }

  function selectRoundItems(items, count, previousIds = []) {
    const previous = new Set(previousIds);
    const fresh = shuffle(items.filter((item) => !previous.has(item.id)));
    const repeated = shuffle(items.filter((item) => previous.has(item.id)));
    return [...fresh, ...repeated].slice(0, Math.min(count, items.length));
  }

  function generateEducationPairs(items, type, languagePair) {
    return items.flatMap((item) => {
      const sourceLabel = type === "hsk" ? item.chinese : item.word;
      const targetLabel = type === "hsk"
        ? (languagePair === "zh-ru" ? item.russian : item.english)
        : (languagePair === "en-ru" ? item.russian : item.chinese);
      const common = {
        pairId: item.id,
        item,
        sourceLabel,
        targetLabel,
      };
      return [
        { ...common, id: `${item.id}_source`, role: "source", label: sourceLabel, pinyin: type === "hsk" ? item.pinyin : "" },
        { ...common, id: `${item.id}_target`, role: "target", label: targetLabel, pinyin: "" },
      ];
    });
  }

  function validateEducationMatch(dropA, dropB) {
    if (!dropA || !dropB || dropA.pairId !== dropB.pairId) return false;
    return (dropA.role === "source" && dropB.role === "target")
      || (dropA.role === "target" && dropB.role === "source");
  }

  window.EducationMatching = {
    getVocabularySet,
    selectRoundItems,
    generateEducationPairs,
    shuffleEducationDrops: shuffle,
    validateEducationMatch,
  };
})();
