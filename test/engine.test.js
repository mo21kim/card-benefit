const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/engine.js');
const E = globalThis.CardEngine;

const card = (over) => Object.assign(E.newCard('테스트 카드'), over);
const benefit = (over) => Object.assign(E.emptyBenefit(), over);
const view = (month, cardId, rec) => ({ [month]: { [cardId]: Object.assign({ spent: 0, manualTier: null, hasData: true }, rec) } });
const q = (text) => E.parseQuery(text);

test('문장 해석: 가맹점·업종·품목·추정 금액', () => {
  const r = q('스타벅스에서 아메리카노 결제');
  assert.equal(r.merchant, '스타벅스');
  assert.equal(r.category, '카페');
  assert.equal(r.item, '아메리카노');
  assert.equal(r.amount, 4700);
  assert.equal(r.amountEstimated, true);
  assert.equal(r.unknownName, null);
});

test('문장 해석: 금액이 있으면 그 금액', () => {
  const r = q('GS25 8천원');
  assert.equal(r.merchant, 'GS25');
  assert.equal(r.amount, 8000);
  assert.equal(r.amountEstimated, false);
});

test('문장 해석: 모르는 가맹점은 이름을 뽑아 업종을 물을 수 있게', () => {
  const r = q('모던하우스에서 3만원 결제');
  assert.equal(r.merchant, null);
  assert.equal(r.category, null);
  assert.equal(r.unknownName, '모던하우스');
});

test('문장 해석: 사용자가 알려준 가맹점은 업종으로 해석', () => {
  const r = E.parseQuery('모던하우스에서 3만원', { merchants: [{ name: '모던하우스', category: '생활' }] });
  assert.equal(r.merchant, '모던하우스');
  assert.equal(r.category, '생활');
  assert.equal(r.unknownName, null);
});

test('혜택 문구: 원당 마일리지', () => {
  const b = E.parseBenefitLine('국내 모든 가맹점 1,000원당 1마일 적립 (실적무관)');
  assert.equal(b.type, 'unit');
  assert.equal(b.unit, 1000);
  assert.equal(b.rate, 1);
  assert.equal(b.kind, '마일리지');
  assert.equal(b.requiresPerformance, false);
  assert.equal(b.inCap, false);
  assert.deepEqual(b.keywords, ['*']);
});

test('혜택 문구: 퍼센트 할인과 한도', () => {
  const b = E.parseBenefitLine('스타벅스, 커피빈 50% 할인 (회당 최대 5천원, 월 1만원 한도, 1만원 이상 결제 시)');
  assert.equal(b.rate, 50);
  assert.equal(b.perUseMax, 5000);
  assert.equal(b.monthlyMax, 10000);
  assert.equal(b.minPayment, 10000);
  assert.deepEqual(b.keywords, ['스타벅스', '커피빈']);
});

test('실적 구간: 사용액으로 달성 구간 판정 (전월 기준)', () => {
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }, { minSpend: 500000 }] } });
  const st = (spent) => E.performanceStatus(c, view('2026-11', c.id, { spent }), '2026-12');
  assert.equal(st(100000).status, 'unmet');
  assert.equal(st(100000).tier, -1);
  assert.equal(st(300000).tier, 0);
  assert.equal(st(650000).tier, 1);
  assert.equal(st(650000).nextMinSpend, null);
});

test('실적 구간: 기록 없으면 unknown, 직접 지정하면 그 구간', () => {
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }, { minSpend: 500000 }] } });
  assert.equal(E.performanceStatus(c, {}, '2026-12').status, 'unknown');
  const s = E.performanceStatus(c, view('2026-11', c.id, { spent: 0, hasData: false, manualTier: 1 }), '2026-12');
  assert.equal(s.status, 'met');
  assert.equal(s.tier, 1);
  assert.equal(s.manual, true);
});

test('실적 제외: 키워드와 혜택 받은 결제', () => {
  const c = card({ perfRules: { exclude: ['상품권', '아파트관리비'], excludeBenefited: true } });
  assert.equal(E.countsForPerformance(c, { raw: '백화점 상품권 10만원' }, 0).counts, false);
  assert.equal(E.countsForPerformance(c, { raw: '스타벅스 라떼' }, 500).counts, false);
  assert.equal(E.countsForPerformance(c, { raw: '스타벅스 라떼' }, 0).counts, true);
});

test('계산: 마일리지는 카드의 마일 가치로 원화 환산', () => {
  const b = benefit({ kind: '마일리지', type: 'unit', unit: 1000, rate: 1, requiresPerformance: false, inCap: false, keywords: ['*'] });
  const r = E.computeValue(b, 45000, null, 15);
  assert.equal(r.native, 45);
  assert.equal(r.value, 675);
});

test('계산: 월 한도는 혜택 단위 기준으로 잔여 적용', () => {
  const b = benefit({ type: 'percent', rate: 50, monthlyMax: 10000 });
  const r = E.computeValue(b, 4700, { count: 3, native: 8000 }, 15);
  assert.equal(r.value, 2000);
  assert.match(r.notes.join(), /월 한도 잔여/);
});

test('추천: 구간별 월 한도(byTier)를 달성 구간에 맞춰 적용', () => {
  const b = benefit({ keywords: ['스타벅스'], rate: 50, monthlyMax: 5000, byTier: [null, { monthlyMax: 20000 }] });
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }, { minSpend: 500000 }] }, benefits: [b] });
  const usage = { [c.id]: { benefits: { [b.id]: { count: 1, native: 4000, value: 4000 } }, capUsed: 4000 } };
  const run = (spent) => E.recommend([c], E.parseQuery('스타벅스 1만원'), { perfView: view('2026-11', c.id, { spent }), usage, month: '2026-12' })[0];
  assert.equal(run(300000).value, 1000);   // 1구간: 월 5천 중 4천 사용 → 1천
  assert.equal(run(500000).value, 5000);   // 2구간: 월 2만 → 50% = 5천
  assert.equal(run(100000).value, 0);      // 미달
});

test('추천: 카드 통합 할인한도가 혜택 한도보다 먼저 막음', () => {
  const b = benefit({ keywords: ['스타벅스'], rate: 50 });
  const pts = benefit({ keywords: ['*'], kind: '적립', rate: 1, inCap: false });
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000, monthlyCap: 10000 }] }, benefits: [b, pts] });
  const usage = { [c.id]: { benefits: {}, capUsed: 9000 } };
  const r = E.recommend([c], E.parseQuery('스타벅스 1만원'), { perfView: view('2026-11', c.id, { spent: 400000 }), usage, month: '2026-12' })[0];
  assert.equal(r.value, 1000);
  assert.equal(r.best.benefit.id, b.id);
  assert.match(r.best.notes.join(), /통합 할인한도 잔여/);
});

test('추천: 상위 구간 전용 혜택은 낮은 구간에서 0원', () => {
  const b = benefit({ keywords: ['스타벅스'], rate: 50, minTier: 1 });
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }, { minSpend: 500000 }] }, benefits: [b] });
  const r = E.recommend([c], E.parseQuery('스타벅스 1만원'), { perfView: view('2026-11', c.id, { spent: 350000 }), usage: {}, month: '2026-12' })[0];
  assert.equal(r.value, 0);
  assert.equal(r.best.blocked, true);
});

test('추천: 혜택 금액 큰 순으로 정렬, 실적무관 마일리지와 비교', () => {
  const cafe = card({ name: '카페', requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }] }, benefits: [benefit({ keywords: ['스타벅스'], rate: 50, perUseMax: 5000 })] });
  const mile = card({ name: '마일', mileValue: 15, benefits: [benefit({ keywords: ['*'], kind: '마일리지', type: 'unit', unit: 1000, rate: 1, requiresPerformance: false, inCap: false })] });
  const pv = view('2026-11', cafe.id, { spent: 300000 });
  const res = E.recommend([mile, cafe], q('스타벅스에서 아메리카노 결제'), { perfView: pv, usage: {}, month: '2026-12' });
  assert.equal(res[0].card.name, '카페');
  assert.equal(res[0].value, 2350);
  assert.equal(res[1].value, 60); // 4마일 × 15원
});

test('달마다 다른 한도(byMonth): 11~12월만 월 한도 상향', () => {
  const b = benefit({ keywords: ['스타벅스'], rate: 55, perUseMax: 3300, monthlyMax: 11000, byMonth: [{ months: [11, 12], monthlyMax: 22000 }] });
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 300000 }] }, benefits: [b] });
  const used = (m) => ({ [c.id]: { benefits: { [b.id]: { count: 4, native: 11000, value: 11000 } }, capUsed: 11000 } });
  const run = (month, prev) => E.recommend([c], E.parseQuery('스타벅스 1만원'), { perfView: view(prev, c.id, { spent: 300000 }), usage: used(month), month })[0];
  assert.equal(run('2026-10', '2026-09').value, 0);
  assert.equal(run('2026-12', '2026-11').value, 3300);
  assert.equal(E.describeBenefit(run('2026-12', '2026-11').best.applied), '55% 할인 · 회당 3,300원 · 월 22,000원');
});

test('당월 실적 구간별 비율(byTier.rate): 100만원 넘으면 7%, 설명에 구간별 비율 표시', () => {
  const c = card({
    requirement: { basis: 'curr', tiers: [{ minSpend: 500000, monthlyCap: 30000 }, { minSpend: 1000000, monthlyCap: 50000 }] },
    benefits: [benefit({ id: 'edu', keywords: ['학원'], kind: '캐시백', rate: 3, byTier: [null, { rate: 7 }] })],
  });
  const run = (rec) => E.recommend([c], q('영어학원 30만원'), { perfView: rec ? view('2026-12', c.id, rec) : {}, usage: {}, month: '2026-12' })[0];
  assert.equal(run(null).value, 9000); // 실적 모름 → 1구간 가정
  assert.equal(run({ spent: 600000 }).value, 9000);
  assert.equal(run({ spent: 1200000 }).value, 21000);
  assert.equal(run({ spent: 0, manualTier: 1 }).value, 21000); // 실적 탭에서 2구간 직접 지정
  assert.equal(E.describeBenefit(c.benefits[0]), '3% 캐시백 · 구간별 3%/7%');
  // 추천 결과용 짧은 설명: 이번 구간에 맞춘 값만
  assert.equal(E.describeBenefit(run({ spent: 1200000 }).best.applied, { compact: true }), '7% 캐시백');
  const kb = benefit({ rate: 5, monthlyMax: 5000, minPayment: 10000, monthlyCount: 2, requiresPerformance: false, byTier: [null, { monthlyMax: 10000 }] });
  assert.equal(E.describeBenefit(kb, { compact: true }), '5% 할인 · 월 5,000원 · 월 2회 · 10,000원 이상');
  assert.deepEqual(E.benefitLines(kb), ['5% 할인', '월 최대 5,000원', '월 2회까지', '10,000원 이상 결제 시']);
});

test('서비스(라운지 등): 키워드로 찾고 실적 구간에 따라 이용 가능/확인 필요/불가', () => {
  const lounge = { id: 's1', name: '공항 라운지', keywords: ['라운지'], detail: '', condition: '', requiresPerformance: true, minTier: 1 };
  const c = card({ requirement: { basis: 'prev', tiers: [{ minSpend: 200000 }, { minSpend: 500000 }] }, services: [lounge] });
  const free = card({ name: '무조건 카드', services: [Object.assign({}, lounge, { id: 's2', requiresPerformance: false })] });
  const run = (rec) => E.matchServices([c, free], '공항 라운지 이용', { perfView: rec ? view('2026-11', c.id, rec) : {}, month: '2026-12' });
  assert.equal(E.matchServices([c], '스타벅스 1만원', { perfView: {}, month: '2026-12' }).length, 0);
  assert.deepEqual(run({ spent: 600000 }).map((x) => x.status), ['ok', 'ok']);
  const low = run({ spent: 300000 }); // 1구간만 달성 → 2구간 서비스 불가, 실적 무관 카드가 먼저
  assert.deepEqual(low.map((x) => [x.card.name, x.status]), [['무조건 카드', 'ok'], ['테스트 카드', 'blocked']]);
  assert.match(low[1].reason, /500,000원 이상/);
  assert.equal(run(null)[1].status, 'unknown');
  assert.equal(run({ spent: 100000 })[1].status, 'blocked');
});

test('혜택 제외 키워드(exclude): 문장에 있으면 혜택 대상 아님', () => {
  const b = benefit({ keywords: ['스타벅스'], rate: 55, exclude: ['충전', '백화점'] });
  assert.equal(E.matchScore(b, E.parseQuery('스타벅스 카드 충전 5만원')), 0);
  assert.equal(E.matchScore(b, E.parseQuery('신세계백화점 스타벅스 라떼')), 0);
  assert.equal(E.matchScore(b, E.parseQuery('스타벅스 라떼')), 3);
});

test('업종 매칭: 업종 이름을 품은 브랜드/세부 업종 키워드는 업종 전체로 보지 않음', () => {
  const sk = benefit({ keywords: ['SK에너지', 'SK주유소'] });
  assert.equal(E.matchScore(sk, E.parseQuery('GS칼텍스 주유 7만원')), 0);
  assert.equal(E.matchScore(sk, E.parseQuery('SK주유소 7만원')), 3);
  const transit = benefit({ keywords: ['대중교통'] });
  assert.equal(E.matchScore(transit, E.parseQuery('택시 1만2천원')), 0);
  assert.equal(E.matchScore(transit, E.parseQuery('버스')), 3);
  const movie = benefit({ keywords: ['영화관'] });
  assert.equal(E.matchScore(movie, E.parseQuery('CGV 1만5천원')), 2);
  const cafe = benefit({ keywords: ['카페'] });
  assert.equal(E.matchScore(cafe, E.parseQuery('스타벅스 라떼')), 2);
});

test('실적 기준 직전 3개월 합계(prev3)', () => {
  const c = card({ requirement: { basis: 'prev3', tiers: [{ minSpend: 600000 }, { minSpend: 900000 }] } });
  const rec = (spent) => ({ spent, manualTier: null, hasData: true });
  const v = { '2026-09': { [c.id]: rec(300000) }, '2026-10': { [c.id]: rec(300000) }, '2026-11': { [c.id]: rec(350000) } };
  const s = E.performanceStatus(c, v, '2026-12');
  assert.equal(s.spent, 950000);
  assert.equal(s.tier, 1);
  assert.deepEqual(s.months, ['2026-11', '2026-10', '2026-09']);
  // 지난달만 기록 → 합계가 모자라도 '미달'이 아니라 '모름'
  const partial = E.performanceStatus(c, { '2026-11': { [c.id]: rec(350000) } }, '2026-12');
  assert.equal(partial.status, 'unknown');
  // 지난달 하나로 이미 넘으면 달성
  assert.equal(E.performanceStatus(c, { '2026-11': { [c.id]: rec(700000) } }, '2026-12').tier, 0);
});
