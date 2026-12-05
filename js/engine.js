/*
 * 카드 혜택 추천 엔진 (순수 로직, DOM 의존 없음)
 *  - 자연어 결제 문장 해석 (parseQuery)
 *  - 혜택 문구 → 구조화 (parseBenefitLine / parseBenefitText)
 *  - 실적 구간 판정 / 실적 제외 판정
 *  - 카드별 예상 혜택 계산(혜택·통합 한도, 마일리지 환산) / 추천 순위 (recommend)
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- 사전
  const MERCHANTS = [
    // 카페
    { name: '스타벅스', aliases: ['starbucks', '스벅'], category: '카페' },
    { name: '투썸플레이스', aliases: ['투썸', 'twosome'], category: '카페' },
    { name: '이디야', aliases: ['ediya'], category: '카페' },
    { name: '메가커피', aliases: ['메가mgc커피', '메가MGC', '메가'], category: '카페' },
    { name: '컴포즈커피', aliases: ['컴포즈'], category: '카페' },
    { name: '빽다방', aliases: [], category: '카페' },
    { name: '커피빈', aliases: ['coffeebean'], category: '카페' },
    { name: '폴바셋', aliases: [], category: '카페' },
    { name: '할리스', aliases: [], category: '카페' },
    { name: '블루보틀', aliases: [], category: '카페' },
    { name: '엔제리너스', aliases: ['엔젤리너스'], category: '카페' },
    { name: '카페베네', aliases: [], category: '카페' },
    // 외식 브랜드
    { name: '아웃백', aliases: ['아웃백스테이크하우스'], category: '외식' },
    { name: '온더보더', aliases: [], category: '외식' },
    // 베이커리·패스트푸드
    { name: '파리바게뜨', aliases: ['파리바게트', '파바'], category: '베이커리' },
    { name: '뚜레쥬르', aliases: [], category: '베이커리' },
    { name: '던킨', aliases: ['던킨도너츠'], category: '베이커리' },
    { name: '배스킨라빈스', aliases: ['베스킨라빈스', '배라'], category: '베이커리' },
    { name: '맥도날드', aliases: ['맥날'], category: '패스트푸드' },
    { name: '버거킹', aliases: [], category: '패스트푸드' },
    { name: '롯데리아', aliases: [], category: '패스트푸드' },
    { name: 'KFC', aliases: [], category: '패스트푸드' },
    { name: '맘스터치', aliases: [], category: '패스트푸드' },
    // 편의점
    { name: 'GS25', aliases: ['지에스25'], category: '편의점' },
    { name: 'CU', aliases: ['씨유'], category: '편의점' },
    { name: '세븐일레븐', aliases: ['7-eleven', '세븐'], category: '편의점' },
    { name: '이마트24', aliases: [], category: '편의점' },
    // 마트
    { name: '이마트', aliases: ['emart'], category: '대형마트' },
    { name: '홈플러스', aliases: [], category: '대형마트' },
    { name: '롯데마트', aliases: [], category: '대형마트' },
    { name: '코스트코', aliases: ['costco'], category: '대형마트' },
    { name: '트레이더스', aliases: [], category: '대형마트' },
    // 온라인쇼핑
    { name: '쿠팡', aliases: ['coupang'], category: '온라인쇼핑' },
    { name: '네이버쇼핑', aliases: ['네이버페이', '네이버', '스마트스토어'], category: '온라인쇼핑' },
    { name: '11번가', aliases: [], category: '온라인쇼핑' },
    { name: 'G마켓', aliases: ['지마켓', 'gmarket'], category: '온라인쇼핑' },
    { name: '옥션', aliases: [], category: '온라인쇼핑' },
    { name: 'SSG닷컴', aliases: ['ssg', '쓱'], category: '온라인쇼핑' },
    { name: '마켓컬리', aliases: ['컬리'], category: '온라인쇼핑' },
    { name: '무신사', aliases: [], category: '온라인쇼핑' },
    // 배달
    { name: '배달의민족', aliases: ['배민'], category: '배달' },
    { name: '요기요', aliases: [], category: '배달' },
    { name: '쿠팡이츠', aliases: [], category: '배달' },
    // 교통
    { name: '대중교통', aliases: ['버스', '지하철', '전철'], category: '교통' },
    { name: '택시', aliases: ['카카오택시', '카카오T', '카카오t'], category: '교통' },
    { name: 'KTX', aliases: ['코레일', 'SRT'], category: '교통' },
    // 주유
    { name: 'GS칼텍스', aliases: [], category: '주유' },
    { name: 'SK에너지', aliases: ['SK주유소'], category: '주유' },
    { name: 'S-OIL', aliases: ['에쓰오일', '에스오일'], category: '주유' },
    { name: '현대오일뱅크', aliases: ['오일뱅크'], category: '주유' },
    { name: 'SK충전소', aliases: ['SK가스', 'LPG충전'], category: '주유' },
    // 통신
    { name: 'SKT', aliases: ['SK텔레콤'], category: '통신' },
    { name: 'KT', aliases: [], category: '통신' },
    { name: 'LG U+', aliases: ['LGU+', '엘지유플러스', '유플러스'], category: '통신' },
    // 구독·OTT
    { name: '넷플릭스', aliases: ['netflix'], category: '구독' },
    { name: '유튜브프리미엄', aliases: ['유튜브', 'youtube'], category: '구독' },
    { name: '디즈니플러스', aliases: ['디즈니+', '디즈니'], category: '구독' },
    { name: '티빙', aliases: ['tving'], category: '구독' },
    { name: '웨이브', aliases: ['wavve'], category: '구독' },
    { name: '쿠팡플레이', aliases: [], category: '구독' },
    { name: '멜론', aliases: [], category: '구독' },
    // 영화·문화
    { name: 'CGV', aliases: [], category: '영화' },
    { name: '메가박스', aliases: [], category: '영화' },
    { name: '롯데시네마', aliases: [], category: '영화' },
    // 뷰티·생활
    { name: '올리브영', aliases: ['올영'], category: '뷰티' },
    { name: '다이소', aliases: [], category: '생활' },
    // 백화점
    { name: '신세계백화점', aliases: [], category: '백화점' },
    { name: '롯데백화점', aliases: [], category: '백화점' },
    { name: '현대백화점', aliases: [], category: '백화점' },
  ];

  // 가맹점명이 없을 때 문장 속 단어로 업종을 추정
  const CATEGORY_WORDS = {
    '카페': ['카페', '커피', '아메리카노', '라떼', '음료'],
    '베이커리': ['빵집', '베이커리', '케이크', '도넛'],
    '패스트푸드': ['햄버거', '버거', '패스트푸드'],
    '편의점': ['편의점'],
    '대형마트': ['마트', '장보기'],
    '온라인쇼핑': ['온라인', '인터넷쇼핑', '쇼핑몰', '온라인쇼핑'],
    '배달': ['배달', '배달앱'],
    '교통': ['교통', '교통비'],
    '주유': ['주유', '주유소', '기름', '휘발유', '경유'],
    '통신': ['통신비', '휴대폰요금', '핸드폰요금', '통신'],
    '구독': ['구독', 'OTT'],
    '영화': ['영화', '영화관'],
    '뷰티': ['화장품'],
    '백화점': ['백화점', '아울렛'],
    '생활': ['생활용품', '잡화'],
    '외식': ['식당', '음식점', '외식', '레스토랑', '점심', '저녁'],
    '병원': ['병원', '약국', '의원'],
    '교육': ['학원', '학원비', '유치원', '도서관'],
    '여행': ['항공', '호텔', '여행', '면세점'],
  };

  // 금액을 말하지 않았을 때 쓰는 대략적인 가격
  const ITEM_PRICES = {
    '아메리카노': 4700, '카페라떼': 5200, '라떼': 5200, '콜드브루': 5100, '프라푸치노': 6300,
    '커피': 4700, '케이크': 6500, '샌드위치': 6000, '도넛': 2500,
    '삼각김밥': 1500, '도시락': 5000, '담배': 4500, '맥주': 3500,
    '햄버거': 8000, '버거': 8000, '치킨': 23000, '피자': 25000, '점심': 11000, '저녁': 20000,
    '영화': 15000, '택시': 12000, '주유': 70000, '기름': 70000, '장보기': 80000,
  };
  const CATEGORY_DEFAULT_PRICE = {
    '카페': 5000, '베이커리': 8000, '패스트푸드': 9000, '편의점': 6000, '대형마트': 80000,
    '온라인쇼핑': 30000, '배달': 25000, '교통': 1500, '주유': 70000, '통신': 60000,
    '구독': 14000, '영화': 15000, '뷰티': 30000, '생활': 10000, '백화점': 100000,
    '외식': 15000, '병원': 20000, '여행': 300000, '교육': 300000,
  };

  const ISSUERS = [
    ['KB국민', ['kb국민', '국민', 'kb']], ['신한', ['신한']], ['삼성', ['삼성']], ['현대', ['현대']],
    ['롯데', ['롯데']], ['하나', ['하나']], ['우리', ['우리']], ['NH농협', ['nh농협', '농협', 'nh']],
    ['BC', ['bc', '비씨']], ['IBK기업', ['ibk', '기업']], ['씨티', ['씨티', 'citi']],
    ['카카오뱅크', ['카카오뱅크']], ['토스', ['토스']], ['케이뱅크', ['케이뱅크']], ['SC제일', ['sc제일']],
  ];

  // ---------------------------------------------------------------- 유틸
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /** "1만2천원", "12,000원", "1.5만원", "만원", "4500원" → 숫자(원). 못 찾으면 null */
  function parseWon(text) {
    if (!text) return null;
    const s = String(text);
    // 앞에 글자가 붙은 숫자(GS25, 11번가)는 금액이 아님
    const re = /(?<![A-Za-z\d])((?:\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*)+)원/;
    const m = s.match(re);
    if (m) {
      let total = 0;
      const partRe = /(\d[\d,]*(?:\.\d+)?)\s*(만|천|백)?/g;
      let p;
      while ((p = partRe.exec(m[1])) !== null) {
        const n = parseFloat(p[1].replace(/,/g, ''));
        const mult = p[2] === '만' ? 10000 : p[2] === '천' ? 1000 : p[2] === '백' ? 100 : 1;
        total += n * mult;
      }
      return Math.round(total);
    }
    if (/(^|[^\d])만\s*원/.test(s)) return 10000;
    return null;
  }

  /** 문장 안에 있는 모든 금액 문자열 위치를 지움 (키워드 추출용) */
  const WON_RE_G = /(?<![A-Za-z\d])(?:\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*)+원/g;

  function formatWon(n) {
    if (n == null || isNaN(n)) return '-';
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }

  function monthKey(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function prevMonthKey(key) {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return monthKey(d);
  }

  // ---------------------------------------------------------------- 결제 문장 해석
  const CATEGORIES = [...new Set([...MERCHANTS.map((m) => m.category), ...Object.keys(CATEGORY_WORDS)])];

  // 사전에 없는 가맹점 이름을 문장에서 뽑을 때 버리는 말
  const QUERY_STOP = new Set(['결제', '구매', '사용', '계산', '할부', '일시불', '카드', '카드로', '오늘', '지금', '에서', '주문', '이용']);

  /** "모던하우스에서 3만원 결제" → "모던하우스" (못 찾으면 null) */
  function guessMerchantName(text) {
    let s = String(text || '').replace(WON_RE_G, ' ');
    const at = s.indexOf('에서');
    if (at > 0) s = s.slice(0, at);
    const items = Object.keys(ITEM_PRICES).map(norm);
    const tok = s.split(/[\s,.!?]+/)
      .map((t) => t.replace(/(에서|에|으로|로|을|를|은|는|이|가)$/, '').trim())
      .find((t) => t.length >= 2 && !QUERY_STOP.has(t) && !items.includes(norm(t)) && !/^\d/.test(t));
    return tok || null;
  }

  /**
   * "스타벅스에서 아메리카노 결제" → { merchant, category, item, amount, amountEstimated, unknownName, ... }
   * opts.keywords: 카드 혜택에만 있는 키워드, opts.merchants: 사용자가 알려준 가맹점 [{ name, category }]
   */
  function parseQuery(text, opts) {
    const o = Array.isArray(opts) ? { keywords: opts } : opts || {};
    const raw = String(text || '').trim();
    const n = norm(raw);
    const dict = [...(o.merchants || []).map((m) => ({ name: m.name, aliases: [], category: m.category })), ...MERCHANTS];
    const extraKeywords = o.keywords;

    // 1) 가맹점: 가장 길게 일치하는 이름/별칭 (사용자 사전 우선)
    let merchant = null, best = 0;
    for (const m of dict) {
      for (const k of [m.name, ...m.aliases]) {
        const nk = norm(k);
        if (nk.length >= 2 && n.includes(nk) && nk.length > best) { merchant = m; best = nk.length; }
      }
    }
    // 2) 사용자 카드 혜택에만 있는 키워드 (예: 사용자가 직접 등록한 가맹점)
    let customKeyword = null;
    if (!merchant && Array.isArray(extraKeywords)) {
      for (const k of extraKeywords) {
        const nk = norm(k);
        if (nk.length >= 2 && n.includes(nk) && nk.length > best) { customKeyword = k; best = nk.length; }
      }
    }
    // 3) 업종
    let category = merchant ? merchant.category : null;
    if (!category) {
      for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
        if (words.some((w) => n.includes(norm(w)))) { category = cat; break; }
      }
    }
    // 4) 품목
    let item = null;
    for (const k of Object.keys(ITEM_PRICES).sort((a, b) => b.length - a.length)) {
      if (n.includes(norm(k))) { item = k; break; }
    }
    // 5) 금액
    let amount = parseWon(raw);
    let amountEstimated = false;
    if (amount == null) {
      amountEstimated = true;
      amount = (item && ITEM_PRICES[item]) || (category && CATEGORY_DEFAULT_PRICE[category]) || 10000;
    }
    const online = /온라인|인터넷|앱결제|앱으로|모바일/.test(raw);

    return {
      raw,
      merchant: merchant ? merchant.name : customKeyword,
      merchantAliases: merchant ? [merchant.name, ...merchant.aliases] : customKeyword ? [customKeyword] : [],
      category,
      item,
      amount,
      amountEstimated,
      online,
      // 가맹점도 업종도 모를 때: 사용자에게 업종을 물어볼 이름
      unknownName: !merchant && !customKeyword && !category ? guessMerchantName(raw) : null,
    };
  }

  // ---------------------------------------------------------------- 혜택 문구 해석
  const ALL_WORDS = ['*', '전체', '전가맹점', '모든가맹점', '국내가맹점', '국내외가맹점', '전 가맹점', '모든 가맹점', '국내 가맹점', '기본'];
  const KEYWORD_STOP = new Set([
    '에서', '할인', '적립', '캐시백', '결제', '결제시', '시', '이용', '이용시', '사용', '청구', '혜택', '최대', '이상',
    '월', '회당', '건당', '일', '및', '등', '각', '전월', '실적', '전월실적', '포인트', '마일리지', '제공', '서비스',
    '영역', '업종', '가맹점', '이용금액', '금액', '의', '중', '또는', '단', '즉시', '현장', '당일',
  ]);

  /**
   * 혜택
   *  kind: 할인 | 캐시백 | 적립(포인트, 1P = 1원) | 마일리지(카드의 mileValue 원/마일)
   *  type: percent(rate %) | fixed(건당 rate) | unit(unit원당 rate)
   *  perUseMax / monthlyMax: 혜택 자체 단위(원·포인트·마일) 기준 한도
   *  minTier: 이 혜택이 시작되는 실적 구간 번호(0부터), byTier[i]: i 구간에서 덮어쓸 값 { rate, perUseMax, monthlyMax, monthlyCount }
   *  byMonth: 특정 달에만 덮어쓸 값 [{ months: [11, 12], monthlyMax }] (예: 연말 한도 상향)
   *  exclude: 이 말이 결제 문장에 있으면 혜택 대상 아님 (예: 충전, 백화점)
   *  inCap: 카드 통합 할인한도에 포함되는지
   */
  function emptyBenefit() {
    return {
      id: uid(), keywords: [], kind: '할인', type: 'percent', rate: 0, unit: null,
      perUseMax: null, monthlyMax: null, monthlyCount: null, minPayment: null,
      requiresPerformance: true, minTier: 0, byTier: [], byMonth: [], inCap: true, exclude: [], note: '',
    };
  }

  /** "스타벅스, 커피빈 50% 할인 (회당 최대 5천원, 월 1만원 한도, 1만원 이상 결제 시)" → 혜택 객체 (해석 실패 시 null) */
  function parseBenefitLine(line) {
    let s = String(line || '').replace(/^[\s\-•·*◦▪▶►○●☞※>]+/, '').trim();
    if (!s) return null;
    const b = emptyBenefit();
    b.note = s;

    // 할인 방식
    let rateIdx = -1;
    const per = s.match(/((?:\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*)+원)\s*당\s*(\d+(?:\.\d+)?)\s*(마일|포인트|[pP]|점)/);
    const pct = s.match(/(\d+(?:\.\d+)?)\s*%/);
    const fixed = s.match(/((?:\d[\d,]*(?:\.\d+)?\s*(?:만|천|백)?\s*)+원)\s*(?:즉시\s*|청구\s*)?(?:할인|캐시백|적립|차감)/);
    if (per) {
      b.type = 'unit'; b.unit = parseWon(per[1]); b.rate = parseFloat(per[2]); rateIdx = per.index;
    } else if (pct) {
      b.type = 'percent'; b.rate = parseFloat(pct[1]); rateIdx = pct.index;
    } else if (fixed) {
      b.type = 'fixed'; b.rate = parseWon(fixed[1]); rateIdx = fixed.index;
    } else {
      const lp = s.match(/리터당\s*((?:\d[\d,]*\s*)+원)/);
      if (lp) { b.type = 'fixed'; b.rate = 0; rateIdx = lp.index; b.note += ' (리터당 할인: 금액 직접 입력 필요)'; }
      else return null;
    }

    if (/마일/.test(s)) { b.kind = '마일리지'; b.inCap = false; }
    else if (/포인트|적립/.test(s)) { b.kind = '적립'; b.inCap = false; }
    else if (/캐시백/.test(s)) b.kind = '캐시백';
    else b.kind = '할인';

    const won = '((?:\\d[\\d,]*(?:\\.\\d+)?\\s*(?:만|천|백)?\\s*)+원)';
    let m;
    if ((m = s.match(new RegExp('(?:회당|건당|1회|일회)\\s*(?:최대)?\\s*' + won)))) b.perUseMax = parseWon(m[1]);
    if ((m = s.match(new RegExp('(?:월|통합)\\s*(?:최대|할인\\s*한도|한도|통합\\s*한도)?\\s*' + won)))) b.monthlyMax = parseWon(m[1]);
    else if ((m = s.match(new RegExp(won + '\\s*(?:까지|한도)')))) b.monthlyMax = parseWon(m[1]);
    if ((m = s.match(/월\s*(?:최대)?\s*(\d+)\s*(?:회|번)/))) b.monthlyCount = parseInt(m[1], 10);
    if ((m = s.match(new RegExp(won + '\\s*이상\\s*(?:결제|이용|구매)')))) b.minPayment = parseWon(m[1]);
    if (/실적\s*(?:무관|없이|제외\s*없)|조건\s*없/.test(s)) b.requiresPerformance = false;

    // 키워드: 혜택률 앞부분에서 추출
    const head = s.slice(0, rateIdx);
    const headN = norm(head);
    if (ALL_WORDS.some((w) => headN.includes(norm(w)) && norm(w).length > 1) || /모든|전\s*가맹점|국내\s*가맹점/.test(head)) {
      b.keywords = ['*'];
    } else {
      b.keywords = head
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(WON_RE_G, ' ')
        .split(/[\s,/·|+&]+/)
        .map((t) => t.replace(/(에서|에서의|이용시|결제시|이용|결제)$/,'').trim())
        .filter((t) => t && !KEYWORD_STOP.has(t) && !/^\d+$/.test(t) && t.length >= 2);
      if (!b.keywords.length) b.keywords = ['*'];
    }
    return b;
  }

  function parseBenefitText(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(parseBenefitLine)
      .filter(Boolean);
  }

  // ---------------------------------------------------------------- 카드
  function detectIssuer(text) {
    const n = norm(text);
    for (const [name, keys] of ISSUERS) {
      if (keys.some((k) => n.includes(k))) return name;
    }
    return '';
  }

  // 대부분 카드가 실적에서 빼는 결제 (카드별로 고칠 수 있음)
  const DEFAULT_PERF_EXCLUDE = ['세금', '국세', '지방세', '공과금', '상품권', '기프트카드', '선불카드', '아파트관리비', '관리비', '등록금', '연회비', '수수료', '현금서비스', '카드론'];

  /**
   * 카드
   *  last4: 카드번호 끝 4자리 (청구서 행 매칭용)
   *  requirement.tiers: 실적 구간 [{ minSpend, monthlyCap }] (minSpend 오름차순, 비어 있으면 실적 조건 없음)
   *  monthlyCap: 실적 조건이 없을 때(또는 구간에 값이 없을 때) 카드 통합 할인한도
   *  mileValue: 마일리지 1마일의 원화 가치
   *  perfRules: 실적에서 빼는 결제 { exclude: [키워드], excludeBenefited: 혜택 받은 결제 제외 }
   */
  function newCard(name) {
    return {
      id: uid(), name: name || '새 카드', issuer: detectIssuer(name || ''), last4: '', url: '', memo: '',
      requirement: { basis: 'prev', tiers: [] }, monthlyCap: null, mileValue: 15,
      perfRules: { exclude: DEFAULT_PERF_EXCLUDE.slice(), excludeBenefited: false },
      benefits: [], services: [], updatedAt: 0,
    };
  }

  function sortedTiers(card) {
    const t = (card.requirement && card.requirement.tiers) || [];
    return t.filter((x) => x && Number(x.minSpend) > 0).slice().sort((a, b) => a.minSpend - b.minSpend);
  }

  /** 이 결제가 카드 실적에 들어가는지: { counts, reason } */
  function countsForPerformance(card, pay, benefitValue) {
    const rules = card.perfRules || {};
    if (rules.excludeBenefited && benefitValue > 0) return { counts: false, reason: '혜택 받은 결제는 실적 제외' };
    const hay = [pay.raw || pay.text, pay.merchant, pay.category].filter(Boolean).map(norm);
    for (const kw of rules.exclude || []) {
      const k = norm(kw);
      if (k && hay.some((h) => h.includes(k))) return { counts: false, reason: `'${kw}'은(는) 실적 제외` };
    }
    return { counts: true, reason: '' };
  }

  // ---------------------------------------------------------------- 실적
  /**
   * view: { 'YYYY-MM': { cardId: { spent, manualTier: null|-1|i, hasData } } }  (model.perfView가 만듦)
   * 반환: { status: 'met'|'unmet'|'unknown'|'progress'|'none', tier, tiers, month, spent, minSpend, nextMinSpend, basis, manual }
   *  tier: 달성한 구간 번호 (-1 = 미달, null = 조건 없음/모름)
   *  basis: prev(전월) | curr(당월) | prev3(직전 3개월 합계, 구간 금액도 3개월 합계)
   */
  function performanceStatus(card, view, month) {
    const tiers = sortedTiers(card);
    const basis = (card.requirement && card.requirement.basis) || 'prev';
    const target = basis === 'curr' ? month : prevMonthKey(month);
    const months = basis === 'prev3' ? [target, prevMonthKey(target), prevMonthKey(prevMonthKey(target))] : [target];
    const recs = months.map((m) => view && view[m] && view[m][card.id]).filter(Boolean);
    const rec = view && view[target] && view[target][card.id]; // 직접 지정한 구간은 가장 최근 달 기록에
    const spent = recs.reduce((s, r) => s + (r.spent || 0), 0);
    const known = recs.filter((r) => r.hasData).length;
    const base = { month: target, months, spent, tiers, basis, minSpend: tiers.length ? tiers[0].minSpend : 0 };
    if (!tiers.length) return Object.assign(base, { status: 'none', tier: null });
    let tier, manual = false;
    if (rec && rec.manualTier != null) { tier = Math.min(rec.manualTier, tiers.length - 1); manual = true; }
    else if (!known) return Object.assign(base, { status: 'unknown', tier: null, nextMinSpend: tiers[0].minSpend });
    else {
      tier = -1; tiers.forEach((t, i) => { if (spent >= t.minSpend) tier = i; });
      // 3개월 중 기록 없는 달이 있으면 합계가 모자랄 수 있음 → 미달 대신 '모름'
      if (known < months.length && tier < 0) return Object.assign(base, { status: 'unknown', tier: null, nextMinSpend: tiers[0].minSpend, partial: true });
    }
    const next = tiers[tier + 1];
    const status = tier >= 0 ? 'met' : basis === 'curr' && !manual ? 'progress' : 'unmet';
    return Object.assign(base, { status, tier, manual, nextMinSpend: next ? next.minSpend : null });
  }

  /** 혜택 계산에 쓸 구간: 모르면/채우는 중이면 가장 낮은 구간으로 가정 */
  function effectiveTier(perf) {
    if (perf.status === 'none') return null;
    if (perf.status === 'met') return perf.tier;
    if (perf.status === 'unknown' || perf.status === 'progress') return 0;
    return -1;
  }

  function cardMonthlyCap(card, perf) {
    const t = effectiveTier(perf);
    const tier = t != null && t >= 0 ? perf.tiers[t] : null;
    const v = tier && tier.monthlyCap != null && tier.monthlyCap !== '' ? tier.monthlyCap : card.monthlyCap;
    return v == null || v === '' || Number(v) <= 0 ? null : Number(v);
  }

  // ---------------------------------------------------------------- 매칭 & 계산
  /**
   * 키워드가 업종 자체를 뜻하는지: '카페' = 카페, '영화관'·'편의점업종' = 영화/편의점 업종, '온라인' ⊂ 온라인쇼핑.
   * 'SK주유소'·'대중교통'처럼 업종 이름을 품은 특정 브랜드/세부 업종은 아님.
   */
  const CATEGORY_SUFFIX = ['관', '점', '소', '업', '업종', '전문점', '가맹점'];
  function isCategoryKeyword(k, cat) {
    if (k === cat) return true;
    if (k.startsWith(cat) && CATEGORY_SUFFIX.includes(k.slice(cat.length))) return true;
    return k.length >= 2 && cat.startsWith(k);
  }

  /** 혜택이 이번 결제에 해당하는지: 0 = 아님, 1 = 전 가맹점, 2 = 업종, 3 = 가맹점 */
  function matchScore(benefit, q) {
    let best = 0;
    const nraw = norm(q.raw);
    // 혜택 제외 조건 (예: 선불카드 충전, 백화점·마트 입점 점포)
    if ((benefit.exclude || []).some((x) => norm(x) && nraw.includes(norm(x)))) return 0;
    for (const kw of benefit.keywords || []) {
      const k = norm(kw);
      if (!k) continue;
      if (k === '*' || ALL_WORDS.some((w) => norm(w) === k)) { best = Math.max(best, 1); continue; }
      if (q.merchantAliases.some((a) => { const na = norm(a); return na === k || (k.length >= 2 && (na.includes(k) || k.includes(na))); })) { best = 3; continue; }
      if (k.length >= 2 && nraw.includes(k)) { best = Math.max(best, 3); continue; }
      if (q.category && isCategoryKeyword(k, norm(q.category))) { best = Math.max(best, 2); continue; }
      const words = (q.category && CATEGORY_WORDS[q.category]) || [];
      if (words.some((w) => norm(w) === k)) best = Math.max(best, 2);
      if (k === '온라인' && q.online) best = Math.max(best, 2);
    }
    return best;
  }

  const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));

  const OVERRIDABLE = ['rate', 'unit', 'perUseMax', 'monthlyMax', 'monthlyCount'];

  /** 구간 값을 덮어쓴 혜택 (tier: 구간 번호 또는 null) */
  function benefitAtTier(benefit, tier) {
    const over = tier != null && tier >= 0 && Array.isArray(benefit.byTier) ? benefit.byTier[tier] : null;
    if (!over) return benefit;
    const out = Object.assign({}, benefit);
    for (const k of OVERRIDABLE) if (num(over[k]) != null) out[k] = num(over[k]);
    return out;
  }

  /** 특정 달에만 바뀌는 값을 덮어쓴 혜택. byMonth: [{ months: [11, 12], monthlyMax: 22000 }] (month: 'YYYY-MM') */
  function benefitAtMonth(benefit, month) {
    const m = Number(String(month || '').slice(5, 7));
    const over = (benefit.byMonth || []).find((x) => x && Array.isArray(x.months) && x.months.map(Number).includes(m));
    if (!over) return benefit;
    const out = Object.assign({}, benefit);
    for (const k of OVERRIDABLE) if (num(over[k]) != null) out[k] = num(over[k]);
    out.byMonth = []; // 이번 달 값이 이미 반영됨 (설명 중복 방지)
    return out;
  }

  /**
   * 혜택 한 건의 예상 금액
   *  usage: { count, native } 이번 달 이 혜택 사용 기록 (native = 혜택 자체 단위)
   *  반환: { value: 원, native, potential: 한도 무시한 원, notes }
   */
  function computeValue(benefit, amount, usage, mileValue) {
    const used = usage || { count: 0, native: 0 };
    const toWon = (x) => Math.floor(benefit.kind === '마일리지' ? x * (num(mileValue) != null ? num(mileValue) : 15) : x);
    const notes = [];
    if (benefit.minPayment && amount < benefit.minPayment) {
      return { value: 0, native: 0, potential: 0, notes: [formatWon(benefit.minPayment) + ' 이상 결제 시 적용'] };
    }
    const rate = Number(benefit.rate) || 0;
    let v;
    if (benefit.type === 'unit') v = benefit.unit > 0 ? Math.floor(amount / benefit.unit) * rate : 0;
    else if (benefit.type === 'fixed') v = rate;
    else v = (amount * rate) / 100;
    if (benefit.kind === '할인' || benefit.kind === '캐시백') v = Math.min(v, amount);
    if (benefit.perUseMax) { if (v > benefit.perUseMax) notes.push('회당 최대 ' + fmtNative(benefit, benefit.perUseMax)); v = Math.min(v, benefit.perUseMax); }
    const potential = toWon(v);
    if (benefit.monthlyCount && used.count >= benefit.monthlyCount) {
      return { value: 0, native: 0, potential, notes: ['이번 달 횟수(' + benefit.monthlyCount + '회) 소진'] };
    }
    if (benefit.monthlyMax) {
      const remain = Math.max(0, benefit.monthlyMax - (used.native || 0));
      if (remain < v) notes.push(remain === 0 ? '이번 달 한도 소진' : (used.native ? '월 한도 잔여 ' : '월 한도 ') + fmtNative(benefit, remain));
      v = Math.min(v, remain);
    }
    v = Math.floor(v);
    return { value: toWon(v), native: v, potential, notes };
  }

  function fmtNative(b, n) {
    if (b.kind === '마일리지') return Math.round(n).toLocaleString('ko-KR') + '마일';
    if (b.kind === '적립') return Math.round(n).toLocaleString('ko-KR') + 'P';
    return formatWon(n);
  }

  /**
   * 혜택 설명. opts.compact: 추천 결과용 — 이번 달·이번 구간에 이미 맞춘 혜택(applied)이라
   * 구간별·달별 값과 실적무관/통합한도 같은 부가 표시는 빼고 지금 조건만
   */
  /** 추천 결과용 줄 나눈 설명: [혜택률, 회당 최대, 월 최대, 월 횟수, 최소 결제] (지금 적용되는 값만) */
  function benefitLines(b) {
    const rate = b.type === 'percent' ? b.rate + '%'
      : b.type === 'unit' ? formatWon(b.unit) + '당 ' + fmtNative(b, b.rate)
      : fmtNative(b, b.rate);
    const lines = [rate + ' ' + (b.kind || '할인')];
    if (b.perUseMax) lines.push('회당 최대 ' + fmtNative(b, b.perUseMax));
    if (b.monthlyMax) lines.push('월 최대 ' + fmtNative(b, b.monthlyMax));
    if (b.monthlyCount) lines.push('월 ' + b.monthlyCount + '회까지');
    if (b.minPayment) lines.push(formatWon(b.minPayment) + ' 이상 결제 시');
    return lines;
  }

  function describeBenefit(b, opts) {
    const compact = !!(opts && opts.compact);
    const rate = b.type === 'percent' ? b.rate + '%'
      : b.type === 'unit' ? formatWon(b.unit) + '당 ' + fmtNative(b, b.rate)
      : fmtNative(b, b.rate);
    const parts = [rate + ' ' + (b.kind || '할인')];
    if (b.perUseMax) parts.push('회당 ' + fmtNative(b, b.perUseMax));
    if (b.monthlyMax) parts.push('월 ' + fmtNative(b, b.monthlyMax));
    if (compact) {
      if (b.monthlyCount) parts.push('월 ' + b.monthlyCount + '회');
      if (b.minPayment) parts.push(formatWon(b.minPayment) + ' 이상');
      return parts.join(' · ');
    }
    // 실적 구간마다 비율·금액이 바뀌면 구간별로 보여줌 (덮어쓰지 않은 구간은 기본값)
    const fmtRate = (r) => (b.type === 'percent' ? r + '%' : fmtNative(b, r));
    const tierRate = (b.byTier || []).map((t) => (t && num(t.rate) != null ? num(t.rate) : null));
    if (tierRate.some((x) => x != null)) parts.push('구간별 ' + tierRate.map((x) => fmtRate(x != null ? x : b.rate)).join('/'));
    const tierMax = (b.byTier || []).map((t) => (t && num(t.monthlyMax) != null ? fmtNative(b, t.monthlyMax) : null));
    const baseMax = b.monthlyMax ? fmtNative(b, b.monthlyMax) : '-';
    if (tierMax.some(Boolean)) parts.push('구간별 월 ' + tierMax.map((x) => x || baseMax).join('/'));
    for (const o of b.byMonth || []) {
      if (o && Array.isArray(o.months) && num(o.monthlyMax) != null) parts.push(o.months.join('·') + '월은 월 ' + fmtNative(b, o.monthlyMax));
    }
    if (b.monthlyCount) parts.push('월 ' + b.monthlyCount + '회');
    if (b.minPayment) parts.push(formatWon(b.minPayment) + ' 이상');
    if (b.minTier > 0) parts.push((b.minTier + 1) + '구간부터');
    if (!b.requiresPerformance) parts.push('실적무관');
    if (b.inCap === false) parts.push('통합한도 별도');
    return parts.join(' · ');
  }

  /**
   * state: { perfView, usage, month }
   *   usage: { cardId: { benefits: { benefitId: { count, native, value } }, capUsed } }  (이번 달, model.usageFor가 만듦)
   * 반환: 카드별 결과 배열 (예상 혜택 큰 순)
   */
  function recommend(cards, q, state) {
    const month = (state && state.month) || monthKey();
    const usage = (state && state.usage) || {};
    const results = [];
    for (const card of cards || []) {
      const perf = performanceStatus(card, state && state.perfView, month);
      const tier = effectiveTier(perf);
      const cu = usage[card.id] || { benefits: {}, capUsed: 0 };
      const cap = cardMonthlyCap(card, perf);
      const capRemain = cap == null ? null : Math.max(0, cap - (cu.capUsed || 0));
      let best = null;
      for (const raw of card.benefits || []) {
        const score = matchScore(raw, q);
        if (!score) continue;
        const b = benefitAtTier(benefitAtMonth(raw, month), raw.requiresPerformance ? tier : null);
        const calc = computeValue(b, q.amount, cu.benefits[raw.id], card.mileValue);
        const notes = calc.notes.slice();
        let blocked = false;
        if (raw.requiresPerformance) {
          if (perf.status === 'unmet') { blocked = true; notes.unshift('실적 미달로 혜택 제외'); }
          else if ((raw.minTier || 0) > 0 && (tier == null || tier < raw.minTier)) {
            blocked = true;
            const need = perf.tiers[raw.minTier];
            notes.unshift((need ? formatWon(need.minSpend) + ' 이상 실적 구간' : '상위 실적 구간') + '에서만 제공' + (perf.status === 'unknown' ? ' (실적 확인 필요)' : ''));
          } else if (perf.status === 'unknown') notes.unshift('실적 기록 없음 (확인 필요)');
          else if (perf.status === 'progress') notes.unshift('당월 실적 채우는 중');
        }
        if (blocked) notes.splice(1); // 막힌 이유만 (한도 안내는 의미 없음)
        let value = blocked ? 0 : calc.value;
        if (!blocked && raw.inCap !== false && capRemain != null && value > capRemain) {
          notes.push(capRemain === 0 ? '통합 할인한도 소진' : '통합 할인한도 잔여 ' + formatWon(capRemain));
          value = capRemain;
        }
        const native = blocked ? 0 : value === calc.value ? calc.native : Math.floor(calc.native * (calc.value ? value / calc.value : 0));
        const cand = { benefit: raw, applied: b, score, value, native, potential: calc.potential, notes, blocked };
        if (!best || cand.value > best.value || (cand.value === best.value && (cand.score > best.score || cand.potential > best.potential))) best = cand;
      }
      results.push({ card, perf, best, value: best ? best.value : 0, potential: best ? best.potential : 0 });
    }
    results.sort((a, b) =>
      b.value - a.value ||
      b.potential - a.potential ||
      ((b.best ? b.best.score : 0) - (a.best ? a.best.score : 0)) ||
      String(a.card.name).localeCompare(String(b.card.name), 'ko'));
    return results;
  }

  /**
   * 결제 할인이 아닌 서비스 (공항 라운지, 발렛파킹 등)
   *  card.services: [{ id, name, keywords, detail, condition, requiresPerformance, minTier }]
   *  문장에 서비스 키워드가 있으면 카드별 이용 가능 여부를 돌려줌
   *  반환: [{ card, service, perf, status: 'ok'|'unknown'|'blocked', reason }] (이용 가능 → 확인 필요 → 불가 순, 같은 상태면 카드 순서)
   */
  function matchServices(cards, text, state) {
    const n = norm(text);
    if (!n) return [];
    const month = (state && state.month) || monthKey();
    const out = [];
    (cards || []).forEach((card, order) => {
      for (const s of card.services || []) {
        if (!(s.keywords || []).some((k) => norm(k) && n.includes(norm(k)))) continue;
        const perf = performanceStatus(card, state && state.perfView, month);
        const tier = effectiveTier(perf);
        const need = (s.minTier || 0) > 0 ? perf.tiers[s.minTier] : null;
        const needText = need ? formatWon(need.minSpend) + ' 이상 실적 구간' : '';
        let status = 'ok', reason = '';
        if (s.requiresPerformance !== false && perf.status !== 'none') {
          if (perf.status === 'unmet') { status = 'blocked'; reason = '실적 미달'; }
          else if (need && perf.status === 'met' && tier < s.minTier) { status = 'blocked'; reason = needText + '에서만 제공'; }
          else if (perf.status === 'unknown') { status = 'unknown'; reason = '실적 기록 없음 (확인 필요)' + (need ? ' · ' + needText + ' 필요' : ''); }
          else if (perf.status === 'progress') { status = 'unknown'; reason = '당월 실적 채우는 중' + (need ? ' · ' + needText + ' 필요' : ''); }
        }
        out.push({ card, service: s, perf, status, reason, order });
      }
    });
    const rank = { ok: 0, unknown: 1, blocked: 2 };
    return out.sort((a, b) => rank[a.status] - rank[b.status] || a.order - b.order);
  }

  function allKeywords(cards) {
    const set = new Set();
    for (const c of cards || []) for (const b of c.benefits || []) for (const k of b.keywords || []) if (k && k !== '*') set.add(k);
    return [...set];
  }

  global.CardEngine = {
    MERCHANTS, CATEGORY_WORDS, CATEGORIES, ITEM_PRICES, DEFAULT_PERF_EXCLUDE,
    norm, uid, parseWon, formatWon, monthKey, prevMonthKey,
    parseQuery, guessMerchantName, parseBenefitLine, parseBenefitText, detectIssuer,
    emptyBenefit, newCard, sortedTiers, countsForPerformance,
    performanceStatus, effectiveTier, cardMonthlyCap, matchScore, benefitAtTier, benefitAtMonth, computeValue, describeBenefit, benefitLines,
    recommend, matchServices, allKeywords,
  };
})(typeof window !== 'undefined' ? window : globalThis);
