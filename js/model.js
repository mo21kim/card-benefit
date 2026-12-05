/*
 * 데이터 모델 (순수 로직, 저장소·DOM 의존 없음)
 *
 * data = {
 *   version: 2,
 *   cards:      [ card ]                                         // engine.newCard 참고
 *   perf:       { 'YYYY-MM': { cardId: { spentOverride, tier, updatedAt } } }
 *                 spentOverride: 직접 입력/청구서 확정 사용액 (null = 결제 기록 합계 사용)
 *                 tier: 직접 정한 달성 구간 (null = 자동, -1 = 미달, 0.. = 구간 번호)
 *   payments:   [ { id, date, month, cardId, benefitId, amount, value, native, inCap, countsForPerf, text, merchant, category } ]
 *   merchants:  [ { name, category, updatedAt } ]                // 사용자가 알려준 가맹점 → 업종
 *   tombstones: { id: 삭제시각 }                                   // 합치기에서 지운 카드·결제가 되살아나지 않게
 *   cardOrder:  { ids: [cardId], updatedAt }                     // 사용자가 정한 카드 순서 (목록에 없는 카드는 뒤에)
 * }
 *
 * 이번 달 사용액·혜택 사용량은 저장하지 않고 결제 기록에서 계산한다 (기기 간 합치기가 단순해짐).
 */
(function (global) {
  'use strict';
  const E = global.CardEngine;
  const VERSION = 2;

  function empty() {
    return { version: VERSION, cards: [], perf: {}, payments: [], merchants: [], tombstones: {}, cardOrder: { ids: [], updatedAt: 0 } };
  }

  /** cardOrder.ids 순서로 카드 정렬. 목록에 없는 카드는 원래 순서대로 뒤에 */
  function orderCards(cards, ids) {
    const pos = new Map((ids || []).map((id, i) => [id, i]));
    return cards
      .map((c, i) => ({ c, k: pos.has(c.id) ? pos.get(c.id) : ids.length + i }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.c);
  }

  const numOrNull = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

  function sanitizeBenefit(b) {
    const out = Object.assign(E.emptyBenefit(), b || {});
    out.id = out.id || E.uid();
    out.keywords = Array.isArray(out.keywords) ? out.keywords : String(out.keywords || '').split(',').map((s) => s.trim()).filter(Boolean);
    out.requiresPerformance = out.requiresPerformance !== false;
    out.minTier = Math.max(0, Number(out.minTier) || 0);
    out.byTier = Array.isArray(out.byTier) ? out.byTier.map((t) => (t && typeof t === 'object' ? t : null)) : [];
    out.byMonth = Array.isArray(out.byMonth) ? out.byMonth.filter((x) => x && Array.isArray(x.months)) : [];
    out.exclude = Array.isArray(out.exclude) ? out.exclude.map(String).filter(Boolean) : [];
    out.inCap = out.inCap !== false;
    for (const k of ['rate', 'unit', 'perUseMax', 'monthlyMax', 'monthlyCount', 'minPayment']) out[k] = numOrNull(out[k]);
    out.rate = out.rate || 0;
    return out;
  }

  function sanitizeCard(c) {
    const out = Object.assign(E.newCard(''), c || {});
    out.id = out.id || E.uid();
    out.name = String(out.name || '').trim() || '이름 없는 카드';
    out.last4 = String(out.last4 || '').replace(/\D/g, '').slice(-4);
    const req = obj(c && c.requirement);
    let tiers = Array.isArray(req.tiers) ? req.tiers : [];
    if (!tiers.length && Number(req.minSpend) > 0) tiers = [{ minSpend: Number(req.minSpend), monthlyCap: null }]; // v1
    out.requirement = {
      basis: ['curr', 'prev3'].includes(req.basis) ? req.basis : 'prev',
      tiers: tiers
        .map((t) => ({ minSpend: Math.max(0, Number(t && t.minSpend) || 0), monthlyCap: numOrNull(t && t.monthlyCap) }))
        .filter((t) => t.minSpend > 0)
        .sort((a, b) => a.minSpend - b.minSpend),
    };
    out.monthlyCap = numOrNull(out.monthlyCap);
    out.mileValue = numOrNull(out.mileValue) != null ? Number(out.mileValue) : 15;
    const rules = obj(c && c.perfRules);
    out.perfRules = {
      exclude: Array.isArray(rules.exclude) ? rules.exclude.map(String).filter(Boolean) : E.DEFAULT_PERF_EXCLUDE.slice(),
      excludeBenefited: !!rules.excludeBenefited,
    };
    out.benefits = (Array.isArray(out.benefits) ? out.benefits : []).map(sanitizeBenefit);
    out.services = (Array.isArray(out.services) ? out.services : []).filter((s) => s && s.name).map((s) => ({
      id: s.id || E.uid(),
      name: String(s.name),
      keywords: Array.isArray(s.keywords) ? s.keywords.map(String).filter(Boolean) : [],
      detail: String(s.detail || ''),
      condition: String(s.condition || ''),
      requiresPerformance: s.requiresPerformance !== false,
      minTier: Math.max(0, Number(s.minTier) || 0),
    }));
    out.updatedAt = Number(out.updatedAt) || 0;
    return out;
  }

  function sanitizePayment(p) {
    const out = Object.assign({ benefitId: null, value: 0, native: null, inCap: true, countsForPerf: true, text: '', merchant: null, category: null }, p || {});
    out.id = out.id || E.uid();
    out.amount = Math.round(Number(out.amount) || 0);
    out.value = Math.round(Number(out.value) || 0);
    out.native = out.native == null ? out.value : Number(out.native) || 0;
    out.date = out.date || new Date().toISOString();
    out.month = out.month || E.monthKey(new Date(out.date));
    out.inCap = out.inCap !== false;
    out.countsForPerf = out.countsForPerf !== false;
    return out;
  }

  /** 저장된 값/백업 파일/카드 정의 파일 → 현재 구조 (v1 자동 변환) */
  function sanitize(d) {
    const src = obj(d);
    const out = empty();
    out.cards = (Array.isArray(src.cards) ? src.cards : []).map(sanitizeCard);
    out.payments = (Array.isArray(src.payments) ? src.payments : []).filter((p) => p && p.cardId).map(sanitizePayment);
    out.merchants = (Array.isArray(src.merchants) ? src.merchants : [])
      .filter((m) => m && m.name && m.category)
      .map((m) => ({ name: String(m.name), category: String(m.category), updatedAt: Number(m.updatedAt) || 0 }));
    out.tombstones = Object.assign({}, obj(src.tombstones));
    const order = obj(src.cardOrder);
    out.cardOrder = { ids: Array.isArray(order.ids) ? order.ids.map(String) : [], updatedAt: Number(order.updatedAt) || 0 };
    out.cards = orderCards(out.cards, out.cardOrder.ids);

    const isV1 = !src.version || src.version < 2;
    for (const [month, byCard] of Object.entries(obj(src.perf))) {
      for (const [cardId, rec] of Object.entries(obj(byCard))) {
        const r = obj(rec);
        let spentOverride = numOrNull(r.spentOverride);
        let tier = r.tier === undefined ? null : numOrNull(r.tier);
        if (isV1) {
          // v1: spent = 결제 합계 + 직접 수정이 섞인 누적값, achieved = true/false/null
          const fromPays = sumSpent(out.payments, month, cardId);
          spentOverride = Number(r.spent) > 0 && Number(r.spent) !== fromPays ? Number(r.spent) : null;
          tier = r.achieved === true ? 0 : r.achieved === false ? -1 : null;
        }
        if (spentOverride == null && tier == null) continue;
        (out.perf[month] = out.perf[month] || {})[cardId] = { spentOverride, tier, updatedAt: Number(r.updatedAt) || 0 };
      }
    }
    return out;
  }

  function sumSpent(payments, month, cardId) {
    return payments.filter((p) => p.month === month && p.cardId === cardId && p.countsForPerf).reduce((s, p) => s + p.amount, 0);
  }

  /** engine.performanceStatus 용 월별·카드별 실적 { month: { cardId: { spent, manualTier, hasData, fromPayments, override } } } */
  function perfView(data) {
    const view = {};
    const cell = (m, id) => ((view[m] = view[m] || {})[id] = view[m][id] || { spent: 0, fromPayments: 0, override: null, manualTier: null, hasData: false });
    for (const p of data.payments) {
      if (!p.countsForPerf) continue;
      const c = cell(p.month, p.cardId);
      c.fromPayments += p.amount; c.hasData = true;
    }
    for (const [m, byCard] of Object.entries(data.perf)) {
      for (const [id, r] of Object.entries(byCard)) {
        const c = cell(m, id);
        if (r.spentOverride != null) { c.override = r.spentOverride; c.hasData = true; }
        if (r.tier != null) c.manualTier = r.tier;
      }
    }
    for (const byCard of Object.values(view)) for (const c of Object.values(byCard)) c.spent = c.override != null ? c.override : c.fromPayments;
    return view;
  }

  /** 한 달의 카드별 혜택 사용량 { cardId: { benefits: { benefitId: { count, native, value } }, capUsed } } */
  function usageFor(data, month) {
    const out = {};
    for (const p of data.payments) {
      if (p.month !== month || !p.benefitId) continue;
      const c = (out[p.cardId] = out[p.cardId] || { benefits: {}, capUsed: 0 });
      const u = (c.benefits[p.benefitId] = c.benefits[p.benefitId] || { count: 0, native: 0, value: 0 });
      u.count += 1; u.native += p.native; u.value += p.value;
      if (p.inCap) c.capUsed += p.value;
    }
    return out;
  }

  /**
   * 다른 기기의 백업이나 카드 정의 파일을 합친다 (덮어쓰지 않음).
   *  카드: id가 같으면 updatedAt이 더 최근인 쪽 / 결제: 양쪽 합침 / 실적 수정값: 더 최근 쪽 / 지운 항목: 지운 쪽이 이김
   * 반환: { data, stats: { cardsAdded, cardsUpdated, paymentsAdded, merchantsAdded } }
   */
  function merge(localRaw, incomingRaw) {
    const local = sanitize(localRaw);
    const inc = sanitize(incomingRaw);
    const stats = { cardsAdded: 0, cardsUpdated: 0, paymentsAdded: 0, merchantsAdded: 0 };
    const out = local;

    for (const [id, ts] of Object.entries(inc.tombstones)) out.tombstones[id] = Math.max(Number(out.tombstones[id]) || 0, Number(ts) || 0);
    const dead = (id, updatedAt) => out.tombstones[id] != null && out.tombstones[id] >= (updatedAt || 0);

    const cardIdx = new Map(out.cards.map((c, i) => [c.id, i]));
    for (const c of inc.cards) {
      if (dead(c.id, c.updatedAt)) continue;
      if (!cardIdx.has(c.id)) { out.cards.push(c); cardIdx.set(c.id, out.cards.length - 1); stats.cardsAdded++; }
      else if (c.updatedAt > out.cards[cardIdx.get(c.id)].updatedAt) { out.cards[cardIdx.get(c.id)] = c; stats.cardsUpdated++; }
    }
    out.cards = out.cards.filter((c) => !dead(c.id, c.updatedAt));
    if (inc.cardOrder.updatedAt > out.cardOrder.updatedAt) out.cardOrder = inc.cardOrder;
    out.cards = orderCards(out.cards, out.cardOrder.ids);

    const payIds = new Set(out.payments.map((p) => p.id));
    for (const p of inc.payments) {
      if (payIds.has(p.id) || out.tombstones[p.id] != null) continue;
      out.payments.push(p); payIds.add(p.id); stats.paymentsAdded++;
    }
    out.payments = out.payments.filter((p) => out.tombstones[p.id] == null);
    out.payments.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    for (const [m, byCard] of Object.entries(inc.perf)) {
      for (const [id, r] of Object.entries(byCard)) {
        const cur = out.perf[m] && out.perf[m][id];
        if (!cur || r.updatedAt > cur.updatedAt) (out.perf[m] = out.perf[m] || {})[id] = r;
      }
    }

    for (const m of inc.merchants) {
      const i = out.merchants.findIndex((x) => E.norm(x.name) === E.norm(m.name));
      if (i < 0) { out.merchants.push(m); stats.merchantsAdded++; }
      else if (m.updatedAt > out.merchants[i].updatedAt) out.merchants[i] = m;
    }
    return { data: out, stats };
  }

  global.CardModel = { VERSION, empty, sanitize, sanitizeCard, sanitizeBenefit, orderCards, perfView, usageFor, merge };
})(typeof window !== 'undefined' ? window : globalThis);
