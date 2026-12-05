/*
 * 저장소: 브라우저 localStorage에 저장하고 JSON 파일로 백업 / 합치기
 * 데이터 구조는 model.js 참고
 */
(function (global) {
  'use strict';
  const KEY = 'cardBenefit.v1';
  const E = global.CardEngine;
  const M = global.CardModel;

  let data = M.empty();

  const Store = {
    load() {
      try { data = M.sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')); }
      catch (e) { console.warn('저장 데이터를 읽지 못했습니다', e); data = M.empty(); }
      return data;
    },
    save() { localStorage.setItem(KEY, JSON.stringify(data)); },
    get data() { return data; },
    reset() { data = M.empty(); Store.save(); },

    // 카드
    card(id) { return data.cards.find((c) => c.id === id); },
    upsertCard(card) {
      const c = M.sanitizeCard(Object.assign({}, card, { updatedAt: Date.now() }));
      const i = data.cards.findIndex((x) => x.id === c.id);
      if (i >= 0) data.cards[i] = c; else data.cards.push(c);
      Store.save();
      return c;
    },
    /** 카드를 delta칸(-1 위, +1 아래) 옮기고 순서를 저장 */
    moveCard(id, delta) {
      const i = data.cards.findIndex((c) => c.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= data.cards.length) return false;
      const [c] = data.cards.splice(i, 1);
      data.cards.splice(j, 0, c);
      data.cardOrder = { ids: data.cards.map((x) => x.id), updatedAt: Date.now() };
      Store.save();
      return true;
    },
    removeCard(id) {
      data.cards = data.cards.filter((c) => c.id !== id);
      data.tombstones[id] = Date.now();
      Store.save();
    },

    // 실적
    perfView() { return M.perfView(data); },
    usage(month) { return M.usageFor(data, month); },
    perfRec(month, cardId) { return (data.perf[month] && data.perf[month][cardId]) || null; },
    setPerf(month, cardId, patch) {
      const byCard = (data.perf[month] = data.perf[month] || {});
      const r = Object.assign({ spentOverride: null, tier: null }, byCard[cardId], patch, { updatedAt: Date.now() });
      byCard[cardId] = r;
      Store.save();
    },

    // 결제 기록 (실적·혜택 사용량은 여기서 계산됨)
    addPayment({ card, benefit, q, amount, value, native }) {
      const now = new Date();
      const perf = E.countsForPerformance(card, q, value);
      const p = {
        id: E.uid(), date: now.toISOString(), month: E.monthKey(now), cardId: card.id,
        benefitId: benefit ? benefit.id : null,
        amount: Math.round(amount) || 0, value: Math.round(value) || 0, native: Math.round(native == null ? value : native) || 0,
        inCap: benefit ? benefit.inCap !== false : true, countsForPerf: perf.counts,
        text: q.raw || '', merchant: q.merchant || null, category: q.category || null,
      };
      data.payments.push(p);
      Store.save();
      return { payment: p, perfReason: perf.reason };
    },
    removePayment(id) {
      data.payments = data.payments.filter((x) => x.id !== id);
      data.tombstones[id] = Date.now();
      Store.save();
    },

    // 사용자가 알려준 가맹점 업종
    addMerchant(name, category) {
      const i = data.merchants.findIndex((m) => E.norm(m.name) === E.norm(name));
      const m = { name, category, updatedAt: Date.now() };
      if (i >= 0) data.merchants[i] = m; else data.merchants.push(m);
      Store.save();
    },

    exportJson() { return JSON.stringify(data, null, 2); },
    /** 백업 파일이나 카드 정의 파일(my-cards.json)을 현재 데이터에 합침 */
    mergeJson(text) {
      const { data: merged, stats } = M.merge(data, JSON.parse(text));
      data = merged; Store.save();
      return stats;
    },
  };

  global.CardStore = Store;
})(window);
