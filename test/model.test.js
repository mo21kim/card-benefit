const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/engine.js');
require('../js/model.js');
const M = globalThis.CardModel;

test('v1 데이터 변환: minSpend → 구간, achieved → tier, 누적 spent → 직접 입력값', () => {
  const v1 = {
    version: 1,
    cards: [{ id: 'c1', name: '옛 카드', requirement: { minSpend: 300000, basis: 'prev' }, benefits: [{ id: 'b1', keywords: '스타벅스, 커피빈', rate: 50 }] }],
    perf: { '2026-11': { c1: { spent: 350000, achieved: true } }, '2026-12': { c1: { spent: 5000, achieved: null } } },
    usage: { '2026-12': { c1: { b1: { count: 1, value: 2350 } } } },
    payments: [{ id: 'p1', date: '2026-12-01T01:00:00.000Z', month: '2026-12', cardId: 'c1', benefitId: 'b1', amount: 5000, value: 2350, text: '스타벅스' }],
  };
  const d = M.sanitize(v1);
  assert.equal(d.version, 2);
  assert.deepEqual(d.cards[0].requirement.tiers, [{ minSpend: 300000, monthlyCap: null }]);
  assert.deepEqual(d.cards[0].benefits[0].keywords, ['스타벅스', '커피빈']);
  assert.ok(d.cards[0].perfRules.exclude.includes('상품권'));
  assert.equal(d.perf['2026-11'].c1.spentOverride, 350000);
  assert.equal(d.perf['2026-11'].c1.tier, 0);
  assert.equal(d.perf['2026-12'], undefined); // 결제 합계와 같으면 직접 입력값이 아님
  assert.equal(d.usage, undefined);
});

test('실적·사용량은 결제 기록에서 계산 (실적 제외 결제는 빠짐)', () => {
  const d = M.sanitize({
    version: 2,
    cards: [{ id: 'c1', name: 'A' }],
    payments: [
      { id: 'p1', month: '2026-12', cardId: 'c1', benefitId: 'b1', amount: 10000, value: 1000, inCap: true },
      { id: 'p2', month: '2026-12', cardId: 'c1', benefitId: 'b2', amount: 20000, value: 200, native: 200, inCap: false, countsForPerf: false },
    ],
    perf: {},
  });
  const v = M.perfView(d);
  assert.equal(v['2026-12'].c1.spent, 10000);
  const u = M.usageFor(d, '2026-12');
  assert.equal(u.c1.capUsed, 1000);
  assert.equal(u.c1.benefits.b1.count, 1);
  assert.equal(u.c1.benefits.b2.native, 200);
});

test('직접 입력 사용액이 결제 합계보다 우선', () => {
  const d = M.sanitize({ version: 2, cards: [], payments: [{ id: 'p1', month: '2026-11', cardId: 'c1', amount: 10000 }], perf: { '2026-11': { c1: { spentOverride: 420000, tier: null, updatedAt: 1 } } } });
  assert.equal(M.perfView(d)['2026-11'].c1.spent, 420000);
});

test('합치기: 카드는 최신 쪽, 결제는 합집합, 지운 항목은 되살아나지 않음', () => {
  const pc = {
    version: 2,
    cards: [{ id: 'c1', name: 'PC에서 고침', updatedAt: 200 }, { id: 'c2', name: '지울 카드', updatedAt: 10 }],
    payments: [{ id: 'p1', month: '2026-12', cardId: 'c1', amount: 1000 }],
    perf: { '2026-11': { c1: { spentOverride: 300000, tier: null, updatedAt: 50 } } },
    merchants: [], tombstones: {},
  };
  const phone = {
    version: 2,
    cards: [{ id: 'c1', name: '폰 옛 이름', updatedAt: 100 }, { id: 'c3', name: '폰에서 추가', updatedAt: 150 }],
    payments: [{ id: 'p2', month: '2026-12', cardId: 'c1', amount: 2000 }, { id: 'p9', month: '2026-12', cardId: 'c1', amount: 9 }],
    perf: { '2026-11': { c1: { spentOverride: 310000, tier: 0, updatedAt: 80 } } },
    merchants: [{ name: '모던하우스', category: '생활', updatedAt: 5 }],
    tombstones: { c2: 300, p9: 300 },
  };
  const { data, stats } = M.merge(pc, phone);
  assert.deepEqual(data.cards.map((c) => c.name).sort(), ['PC에서 고침', '폰에서 추가']);
  assert.deepEqual(data.payments.map((p) => p.id).sort(), ['p1', 'p2']);
  assert.equal(data.perf['2026-11'].c1.spentOverride, 310000);
  assert.equal(data.merchants[0].name, '모던하우스');
  assert.equal(stats.cardsAdded, 1);
  assert.equal(stats.cardsUpdated, 0);
  assert.equal(stats.paymentsAdded, 1);
});

test('합치기: 카드 정의 파일(카드만 있음)을 넣어도 기존 실적·결제 유지', () => {
  const local = M.sanitize({ version: 2, cards: [{ id: 'woori-1', name: '옛 정의', updatedAt: 1 }], payments: [{ id: 'p1', month: '2026-12', cardId: 'woori-1', amount: 5000 }] });
  const defs = { version: 2, cards: [{ id: 'woori-1', name: '새 정의', updatedAt: 1000, requirement: { tiers: [{ minSpend: 400000, monthlyCap: 20000 }] } }] };
  const { data, stats } = M.merge(local, defs);
  assert.equal(data.cards[0].name, '새 정의');
  assert.equal(data.cards[0].requirement.tiers[0].monthlyCap, 20000);
  assert.equal(data.payments.length, 1);
  assert.equal(stats.cardsUpdated, 1);
});
