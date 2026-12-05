/* 화면 로직 */
(function () {
  'use strict';
  const E = window.CardEngine;
  const S = window.CardStore;
  S.load();

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = E.formatWon;
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  // ------------------------------------------------------------ 탭
  function showView(name) {
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'cards') renderCards();
    if (name === 'perf') renderPerf();
    if (name === 'chat') $('#chat-input').focus();
  }
  $$('.tab').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

  const PERF_LABEL = { met: '실적 달성', unmet: '실적 미달', unknown: '실적 미확인', progress: '실적 진행중', none: '실적 조건 없음' };
  function perfBadge(p) {
    let label = PERF_LABEL[p.status];
    if (p.status === 'met' && p.tiers.length > 1) label = `실적 ${p.tier + 1}구간`;
    const tip = p.tiers.length ? `${p.months && p.months.length > 1 ? p.months[2] + "~" + p.month + " 합계" : p.month + " 기준"} ${won(p.spent)} / 구간 ${p.tiers.map((t) => won(t.minSpend)).join(' · ')}${p.manual ? ' (직접 지정)' : ''}` : '';
    return `<span class="badge ${p.status}" title="${esc(tip)}">${label}</span>`;
  }
  const basisLabel = (c) => ({ curr: '당월', prev3: '직전 3개월 합계' }[c.requirement.basis] || '전월');
  function tiersText(c) {
    const t = E.sortedTiers(c);
    if (!t.length) return '실적 조건 없음';
    return `${basisLabel(c)} 실적 ` + t.map((x) => won(x.minSpend) + (x.monthlyCap ? `(한도 ${won(x.monthlyCap)})` : '')).join(' / ');
  }
  const status = (c, month) => E.performanceStatus(c, S.perfView(), month || E.monthKey());

  // ------------------------------------------------------------ 대화
  const log = $('#chat-log');
  const CHIPS = ['스타벅스에서 아메리카노 결제', 'GS25에서 8천원', '쿠팡 3만5천원', '주유 7만원', '공항 라운지', '실적', '도움말'];
  $('#chips').innerHTML = CHIPS.map((c) => `<button type="button" class="chip">${esc(c)}</button>`).join('');
  $('#chips').addEventListener('click', (e) => { if (e.target.classList.contains('chip')) ask(e.target.textContent); });

  function addMsg(cls, html) {
    const div = document.createElement('div');
    div.className = 'msg ' + cls;
    div.innerHTML = html;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }

  function greet() {
    const n = S.data.cards.length;
    addMsg('bot', n
      ? `<p>결제할 곳을 말해 주세요. 보유 카드 <b>${n}장</b> 중 혜택이 가장 큰 카드를 찾아드릴게요.</p><p class="hint">예) "스타벅스에서 아메리카노 결제", "배민 2만5천원", "실적"</p>`
      : `<p>아직 등록된 카드가 없어요.</p>
         <p>Claude가 정리한 <button class="link" data-go="data">카드 정의 파일 합치기</button> 또는 <button class="link" data-go="cards">카드 직접 추가</button>,
         처음이라면 <button class="link" data-act="sample">예시 카드</button>로 먼저 써 보세요.</p>`);
  }

  log.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) return showView(go.dataset.go);
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'sample') { loadSample(); return; }
    const msg = act.closest('.msg');
    if (act.dataset.act === 'pay') {
      const r = msg._results[Number(act.dataset.idx)];
      const q = msg._query;
      const got = r.best && r.value > 0;
      const { perfReason } = S.addPayment({ card: r.card, benefit: got ? r.best.benefit : null, q, amount: q.amount, value: r.value, native: got ? r.best.native : 0 });
      act.disabled = true; act.textContent = '기록됨 ✓';
      toast(`${r.card.name}로 ${won(q.amount)} 결제 기록 (혜택 ${won(r.value)})${perfReason ? ' · ' + perfReason : ''}`);
    }
    if (act.dataset.act === 'cat') {
      const q = msg._query;
      if (act.dataset.cat) S.addMerchant(q.unknownName, act.dataset.cat);
      const q2 = E.parseQuery(q.raw, { keywords: E.allKeywords(S.data.cards), merchants: S.data.merchants });
      if (!act.dataset.cat) q2.unknownName = null; // 업종 없이 보기
      if (!q.amountEstimated) { q2.amount = q.amount; q2.amountEstimated = false; }
      if (act.dataset.cat) toast(`'${q.unknownName}'을(를) ${act.dataset.cat}(으)로 기억할게요`);
      renderRecommendation(msg, q2);
      return;
    }
    if (act.dataset.act === 'more') { msg.querySelectorAll('.rec.hidden').forEach((x) => x.classList.remove('hidden')); act.remove(); }
    if (act.dataset.act === 'url') window.open(act.dataset.url, '_blank', 'noopener');
  });
  log.addEventListener('change', (e) => {
    if (!e.target.matches('.amount-edit input')) return;
    const msg = e.target.closest('.msg');
    const v = E.parseWon(e.target.value + (/원$/.test(e.target.value) ? '' : '원'));
    if (!v) return;
    msg._query.amount = v; msg._query.amountEstimated = false;
    renderRecommendation(msg, msg._query);
  });

  function ask(text) {
    text = String(text || '').trim();
    if (!text) return;
    addMsg('user', esc(text));
    const n = E.norm(text);
    if (/^(도움말|help|\?)$/.test(n)) return addMsg('bot', helpHtml());
    if (/^(실적|실적현황|이번달실적)$/.test(n)) return addMsg('bot', perfSummaryHtml());
    if (!S.data.cards.length) return greet();
    const services = E.matchServices(S.data.cards, text, { perfView: S.perfView(), month: E.monthKey() });
    if (services.length) return addMsg('bot', servicesHtml(services));
    const q = E.parseQuery(text, { keywords: E.allKeywords(S.data.cards), merchants: S.data.merchants });
    const msg = addMsg('bot', '');
    renderRecommendation(msg, q);
  }

  function askCategoryHtml(q) {
    return `<p>'<b>${esc(q.unknownName)}</b>'은(는) 처음 보는 곳이에요. 어떤 업종인가요? 한 번 알려 주시면 기억할게요.</p>
      <div class="chips">${E.CATEGORIES.map((c) => `<button type="button" class="chip" data-act="cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      <button type="button" class="chip" data-act="cat" data-cat="">업종 없이 보기</button></div>`;
  }

  function renderRecommendation(msg, q) {
    const month = E.monthKey();
    msg._query = q;
    if (q.unknownName) { msg.innerHTML = askCategoryHtml(q); log.scrollTop = log.scrollHeight; return; }
    const results = E.recommend(S.data.cards, q, { perfView: S.perfView(), usage: S.usage(month), month });
    msg._results = results;
    const hits = results.filter((r) => r.best);
    const summary = `<div class="query-summary">
        ${q.merchant ? `<span class="pill">🏪 ${esc(q.merchant)}</span>` : ''}
        ${q.category ? `<span class="pill">🏷️ ${esc(q.category)}</span>` : ''}
        ${q.item ? `<span class="pill">☕ ${esc(q.item)}</span>` : ''}
        <span class="amount-edit">💰 <input value="${q.amount}" inputmode="numeric" aria-label="결제 금액">원${q.amountEstimated ? ' <span class="hint">(추정 금액, 바꾸면 다시 계산)</span>' : ''}</span>
      </div>`;
    if (!q.merchant && !q.category && !hits.some((r) => r.best.score > 1)) {
      msg.innerHTML = summary + `<p>어디서 결제하는지 잘 모르겠어요. 가맹점 이름이나 업종(카페·편의점·주유 등)을 넣어 다시 말해 주세요.</p>` +
        (hits.length ? `<p class="hint">전 가맹점 혜택 기준으로는 아래와 같아요.</p>` + recList(results, q) : '');
      return;
    }
    if (!hits.length) {
      msg.innerHTML = summary + `<p>보유 카드 중 이 결제에 해당하는 혜택이 없어요. 카드의 혜택 키워드에 <b>${esc(q.merchant || q.category)}</b>를 추가해 보세요.</p>`;
      return;
    }
    const top = results[0];
    const head = top.value > 0
      ? `<p><b>${esc(top.card.name)}</b>로 결제하면 <b>${won(top.value)}</b> ${esc(top.best.benefit.kind || '할인')} 예상이에요.</p>`
      : `<p>해당 혜택이 있지만 지금은 받을 수 있는 금액이 없어요. (실적·한도 확인)</p>`;
    msg.innerHTML = summary + head + recList(results, q);
    log.scrollTop = log.scrollHeight;
  }

  function recList(results, q) {
    const SHOW = 3;
    let html = '';
    results.forEach((r, i) => {
      const b = r.best && r.best.applied;
      // 설명은 지금 적용되는 조건만 (대상 가맹점 목록·구간별 값은 내 카드 탭에서)
      const [head, ...rest] = b ? E.benefitLines(b) : [];
      const detail = b
        ? `<div class="main">${esc(head)}` +
          (b.kind === '마일리지' && r.best.native ? ` <span class="hint">(${r.best.native.toLocaleString('ko-KR')}마일 × ${r.card.mileValue}원)</span>` : '') + `</div>` +
          rest.map((l) => `<div class="ln">${esc(l)}</div>`).join('') +
          r.best.notes.map((n, j) => `<div class="warn">⚠️ ${esc(n)}${j === 0 && r.best.blocked && r.potential ? ` (달성 시 ${won(r.potential)})` : ''}</div>`).join('')
        : '<div>해당 혜택 없음</div>';
      const kind = b && r.value ? (b.kind || '할인') : '';
      html += `<div class="rec ${i === 0 && r.value > 0 ? 'top' : ''} ${r.value ? '' : 'none'} ${i >= SHOW ? 'hidden' : ''}">
          <div class="rank">${i + 1}</div>
          <div class="name">${esc(r.card.name)}<div class="perf">${perfBadge(r.perf)}</div></div>
          <div class="value ${r.value ? '' : 'zero'}">${r.value ? won(r.value) : '0원'}${kind ? `<small>${esc(kind)}</small>` : ''}</div>
          <div class="detail">${detail}</div>
          <div class="actions">
            <button class="small ghost" data-act="pay" data-idx="${i}">결제 기록</button>
            ${safeUrl(r.card.url) ? `<button class="small ghost" data-act="url" data-url="${esc(r.card.url)}">혜택 페이지 ↗</button>` : ''}
          </div>
        </div>`;
    });
    if (results.length > SHOW) html += `<div class="more"><button class="link" data-act="more">나머지 ${results.length - SHOW}장 더 보기</button></div>`;
    return html;
  }

  /** 줄바꿈(\n)으로 나눈 글을 항목 줄로 (긴 줄이 접혀도 항목 경계가 보이게 들여쓰기) */
  const linesHtml = (text) => String(text || '').split('\n').filter((l) => l.trim()).map((l) => `<div class="ln">${esc(l)}</div>`).join('');

  /** 공항 라운지·발렛파킹 같은 서비스 답변 */
  function servicesHtml(list) {
    const ok = list.filter((x) => x.status === 'ok');
    const head = ok.length
      ? `<p><b>${esc(ok[0].card.name)}</b>의 <b>${esc(ok[0].service.name)}</b>을(를) 이용할 수 있어요.</p>`
      : `<p>이 서비스가 있는 카드는 있지만, 지금 실적으로는 이용 가능한지 확인이 필요해요.</p>`;
    const LABEL = { ok: ['met', '이용 가능'], unknown: ['unknown', '확인 필요'], blocked: ['unmet', '이용 불가'] };
    const rows = list.map((x, i) => {
      const [cls, label] = LABEL[x.status];
      return `<div class="rec ${i === 0 && x.status === 'ok' ? 'top' : ''}">
          <div class="rank">🛎</div>
          <div class="name wide">${esc(x.card.name)} <span class="badge ${cls}">${label}</span></div>
          <div class="detail"><div class="svc-name">${esc(x.service.name)}</div>${linesHtml(x.service.detail)}${x.service.condition ? `<div class="cond"><b>조건</b>${linesHtml(x.service.condition)}</div>` : ''}${x.reason ? `<div class="warn">⚠️ ${esc(x.reason)}</div>` : ''}</div>
          ${safeUrl(x.card.url) ? `<div class="actions"><button class="small ghost" data-act="url" data-url="${esc(x.card.url)}">혜택 페이지</button></div>` : ''}
        </div>`;
    }).join('');
    return head + rows;
  }

  function helpHtml() {
    return `<p><b>이렇게 물어보세요</b></p>
      <p>• "스타벅스에서 아메리카노 결제" — 금액이 없으면 품목·업종으로 추정해요<br>
      • "이마트 12만원", "배민 2만5천원", "택시 1만2천원"<br>
      • "실적" — 이번 달 카드별 실적 현황<br>
      • "공항 라운지", "발렛파킹" — 결제 할인이 아닌 카드 서비스와 이용 조건<br>
      • 추천 결과의 <b>이 카드로 결제 기록</b>을 누르면 실적과 월 한도 사용량이 쌓여요.</p>`;
  }

  function perfSummaryHtml() {
    const month = E.monthKey();
    if (!S.data.cards.length) return '<p>등록된 카드가 없어요.</p>';
    const view = S.perfView();
    const rows = S.data.cards.map((c) => {
      const v = view[month] && view[month][c.id];
      const spent = v ? v.spent : 0;
      const tiers = E.sortedTiers(c);
      const next = tiers.find((t) => t.minSpend > spent);
      const reached = tiers.filter((t) => t.minSpend <= spent).length;
      const goal = !tiers.length ? '실적 조건 없음'
        : next ? `${reached ? reached + '구간 달성 · ' : ''}${won(next.minSpend)}까지 ${won(next.minSpend - spent)} 남음`
        : `최고 구간 달성 ✓`;
      return `<div class="rec"><div class="rank">💳</div><div class="name">${esc(c.name)}</div>
        <div class="value ${tiers.length ? '' : 'zero'}">${won(spent)}</div>
        <div class="detail">${goal}${v && v.override != null ? ' (직접 입력값)' : ' (추정)'} · 이번 달 혜택 적용 ${perfBadge(status(c, month))}</div></div>`;
    }).join('');
    return `<p><b>${month} 실적 현황</b></p>${rows}<p class="hint">사용액은 앱에 기록한 결제의 합계(추정)예요. 확인한 금액은 <button class="link" data-go="perf">실적 탭</button>에서 넣을 수 있어요.</p>`;
  }

  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#chat-input');
    ask(inp.value); inp.value = '';
  });

  // ------------------------------------------------------------ 내 카드
  let editing = null;

  function renderCards() {
    const list = $('#card-list');
    if (!S.data.cards.length) {
      list.innerHTML = `<div class="empty">등록된 카드가 없습니다. 「+ 카드 추가」 또는 「백업·합치기」 탭에서 카드 정의 파일을 합치세요.</div>`;
    } else {
      const last = S.data.cards.length - 1;
      list.innerHTML = S.data.cards.map((c, i) => `
        <div class="card-item">
          <div class="title-row">
            <div class="title">${esc(c.name)}${c.last4 ? ` <span class="hint">(${esc(c.last4)})</span>` : ''}</div>
            <div class="move">
              <button class="small" data-move="-1" data-id="${c.id}" ${i === 0 ? 'disabled' : ''} aria-label="${esc(c.name)} 위로" title="위로">▲</button>
              <button class="small" data-move="1" data-id="${c.id}" ${i === last ? 'disabled' : ''} aria-label="${esc(c.name)} 아래로" title="아래로">▼</button>
            </div>
          </div>
          <div class="sub">${esc(c.issuer || '카드사 미지정')} · ${esc(tiersText(c))}${c.monthlyCap ? ` · 통합한도 ${won(c.monthlyCap)}` : ''}
            ${perfBadge(status(c))}</div>
          <ul>${c.benefits.slice(0, 4).map((b) => `<li>${esc((b.keywords || []).join(', '))}: ${esc(E.describeBenefit(b))}</li>`).join('') || '<li>혜택 없음</li>'}
            ${c.benefits.length > 4 ? `<li>외 ${c.benefits.length - 4}개</li>` : ''}</ul>
          ${(c.services || []).length ? `<ul class="services">${c.services.map((s) => `<li title="${esc(s.detail + (s.condition ? '\n조건: ' + s.condition : ''))}">🛎 ${esc(s.name)}${s.condition ? `<div class="hint">${linesHtml(s.condition)}</div>` : ''}</li>`).join('')}</ul>` : ''}
          <div class="row">
            <button class="small" data-edit="${c.id}">편집</button>
            ${safeUrl(c.url) ? `<a class="button small" href="${esc(c.url)}" target="_blank" rel="noopener">혜택 페이지</a>` : ''}
            <button class="small danger" data-del="${c.id}">삭제</button>
          </div>
        </div>`).join('');
    }
  }
  $('#card-list').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    const mv = e.target.closest('[data-move]');
    if (mv && S.moveCard(mv.dataset.id, Number(mv.dataset.move))) {
      renderCards();
      // 같은 카드의 같은 버튼에 포커스를 남겨 연달아 옮길 수 있게
      const again = $(`#card-list [data-id="${mv.dataset.id}"][data-move="${mv.dataset.move}"]`);
      if (again && !again.disabled) again.focus();
      else { const other = $(`#card-list [data-id="${mv.dataset.id}"]:not([disabled])`); if (other) other.focus(); }
      return;
    }
    if (ed) openEditor(S.card(ed.dataset.edit));
    if (del) {
      const c = S.card(del.dataset.del);
      if (confirm(`'${c.name}' 카드를 삭제할까요?`)) { S.removeCard(c.id); closeEditor(); renderCards(); }
    }
  });
  $('#btn-add-card').addEventListener('click', () => openEditor(E.newCard('')));

  function openEditor(card) {
    editing = JSON.parse(JSON.stringify(card));
    renderEditor();
    $('#card-editor').classList.remove('hidden');
    $('#card-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function closeEditor() { editing = null; $('#card-editor').classList.add('hidden'); }

  function renderEditor() {
    const c = editing;
    const el = $('#card-editor');
    const tiers = c.requirement.tiers;
    el.innerHTML = `
      <h2>${S.card(c.id) ? '카드 편집' : '새 카드'}</h2>
      <div class="form-grid">
        <label>카드 이름</label><input data-f="name" value="${esc(c.name === '새 카드' ? '' : c.name)}" placeholder="예) 우리카드 카드의정석">
        <label>카드사</label>
        <div class="inline"><input data-f="issuer" value="${esc(c.issuer)}" placeholder="예) 우리" style="width:140px">
          끝 4자리 <input data-f="last4" value="${esc(c.last4)}" inputmode="numeric" maxlength="4" placeholder="1234" style="width:80px">
          <span class="hint">(청구서 매칭용, 카드번호 전체는 저장하지 않음)</span></div>
        <label>혜택 페이지 URL</label>
        <div class="inline"><input data-f="url" value="${esc(c.url)}" placeholder="https://..." style="flex:1">
          <button type="button" class="small" data-act="open-url">열기</button></div>
        <label>실적 기준</label>
        <div class="inline">
          <select data-f="basis">${[['prev', '전월 실적'], ['curr', '당월 실적'], ['prev3', '직전 3개월 합계']].map(([v, l]) => `<option value="${v}" ${(c.requirement.basis || 'prev') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span class="hint">달력 기준 한 달(1일~말일, 승인일)</span></div>
        <label>실적 구간</label>
        <div>
          <table class="mini-table"><thead><tr><th>구간</th><th>실적 금액 이상</th><th>통합 할인한도</th><th></th></tr></thead>
          <tbody>${tiers.map((t, i) => `<tr data-ti="${i}"><td>${i + 1}구간</td>
            <td><input class="num" data-t="minSpend" type="number" min="0" step="10000" value="${t.minSpend || ''}"></td>
            <td><input class="num" data-t="monthlyCap" type="number" min="0" step="1000" value="${t.monthlyCap == null ? '' : t.monthlyCap}" placeholder="없음"></td>
            <td><button type="button" class="small danger" data-act="del-tier">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="hint">구간 없음 = 실적 조건 없음</td></tr>'}</tbody></table>
          <button type="button" class="small" data-act="add-tier">+ 구간 추가</button></div>
        <label>통합 할인한도</label>
        <div class="inline"><input data-f="monthlyCap" type="number" min="0" step="1000" value="${c.monthlyCap == null ? '' : c.monthlyCap}" placeholder="없음" style="width:140px"> 원/월
          <span class="hint">(구간에 한도가 없을 때 사용)</span></div>
        <label>마일리지 가치</label>
        <div class="inline">1마일 = <input data-f="mileValue" type="number" min="0" step="1" value="${c.mileValue}" style="width:80px"> 원</div>
        <label>실적 제외</label>
        <div><textarea data-f="exclude" rows="2">${esc(c.perfRules.exclude.join(', '))}</textarea>
          <label class="check"><input type="checkbox" data-f="excludeBenefited" ${c.perfRules.excludeBenefited ? 'checked' : ''}> 혜택(할인·적립) 받은 결제는 실적에서 제외</label></div>
        <label>메모</label><textarea data-f="memo" rows="2">${esc(c.memo)}</textarea>
      </div>

      <h3>혜택</h3>
      <p class="hint">키워드는 가맹점명(스타벅스)·업종(카페, 편의점, 주유…)을 쉼표로 적습니다. <b>*</b> 는 모든 가맹점.
        한도는 혜택 단위(원·포인트·마일)입니다. <b>구간별 월 한도</b>는 구간 순서대로 쉼표로 적습니다(예: 10000, 20000, 30000).</p>
      <div class="table-wrap"><table class="benefit-table">
        <thead><tr><th>키워드</th><th>종류</th><th>방식</th><th>값</th><th>단위(원당)</th><th>회당 한도</th><th>월 한도</th><th>구간별 월 한도</th><th>월 횟수</th><th>최소 결제</th><th>시작 구간</th><th>실적 필요</th><th>통합한도 포함</th><th></th></tr></thead>
        <tbody>${c.benefits.map(benefitRow).join('')}</tbody>
      </table></div>
      <div class="row"><button type="button" class="small" data-act="add-benefit">+ 혜택 추가</button></div>

      <h3>혜택 문구로 한 번에 추가</h3>
      <p class="hint">혜택 설명을 붙여넣으면 줄마다 자동으로 변환합니다. 결과는 위 표에서 고칠 수 있어요.</p>
      <textarea id="benefit-paste" rows="4" placeholder="스타벅스 50% 할인 (회당 최대 5천원, 월 1만원 한도)&#10;GS25, CU 10% 청구할인 월 5천원&#10;국내 모든 가맹점 1,000원당 1마일 적립 (실적무관)"></textarea>
      <div class="row"><button type="button" data-act="parse-benefits">변환해서 추가</button></div>

      <div class="row" style="justify-content:flex-end;margin-top:18px">
        <button type="button" data-act="cancel">취소</button>
        <button type="button" class="primary" data-act="save">저장</button>
      </div>`;
  }

  function benefitRow(b, i) {
    const n = (v) => (v == null || v === '' ? '' : v);
    const tierCount = Math.max(1, editing.requirement.tiers.length);
    const byTierMax = (b.byTier || []).map((t) => (t && t.monthlyMax != null ? t.monthlyMax : '')).join(', ').replace(/(, )+$/, '');
    return `<tr data-i="${i}">
      <td><input data-b="keywords" value="${esc((b.keywords || []).join(', '))}"><div class="note">${esc(b.note || '')}</div></td>
      <td><select data-b="kind">${['할인', '캐시백', '적립', '마일리지'].map((k) => `<option ${b.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
      <td><select data-b="type">${[['percent', '%'], ['fixed', '정액'], ['unit', '원당']].map(([v, l]) => `<option value="${v}" ${b.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><input class="num" data-b="rate" type="number" step="0.1" min="0" value="${n(b.rate)}"></td>
      <td><input class="num" data-b="unit" type="number" min="0" step="100" value="${n(b.unit)}" ${b.type === 'unit' ? '' : 'disabled'}></td>
      <td><input class="num" data-b="perUseMax" type="number" min="0" value="${n(b.perUseMax)}"></td>
      <td><input class="num" data-b="monthlyMax" type="number" min="0" value="${n(b.monthlyMax)}"></td>
      <td><input data-b="byTierMax" value="${esc(byTierMax)}" placeholder="-" style="width:130px" ${editing.requirement.tiers.length > 1 ? '' : 'disabled'}></td>
      <td><input class="num" data-b="monthlyCount" type="number" min="0" value="${n(b.monthlyCount)}" style="width:56px"></td>
      <td><input class="num" data-b="minPayment" type="number" min="0" value="${n(b.minPayment)}"></td>
      <td><select data-b="minTier">${Array.from({ length: tierCount }, (_, t) => `<option value="${t}" ${Number(b.minTier || 0) === t ? 'selected' : ''}>${t + 1}구간</option>`).join('')}</select></td>
      <td style="text-align:center"><input data-b="requiresPerformance" type="checkbox" ${b.requiresPerformance ? 'checked' : ''} style="width:auto"></td>
      <td style="text-align:center"><input data-b="inCap" type="checkbox" ${b.inCap !== false ? 'checked' : ''} style="width:auto"></td>
      <td><button type="button" class="small danger" data-act="del-benefit">✕</button></td>
    </tr>`;
  }

  // 편집 폼 입력 → editing 객체에 즉시 반영
  const numOrNull = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  $('#card-editor').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.f) {
      const f = t.dataset.f;
      if (f === 'basis') editing.requirement.basis = t.value;
      else if (f === 'monthlyCap') editing.monthlyCap = numOrNull(t.value);
      else if (f === 'mileValue') editing.mileValue = numOrNull(t.value) == null ? 15 : Number(t.value);
      else if (f === 'exclude') editing.perfRules.exclude = t.value.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
      else if (f === 'excludeBenefited') editing.perfRules.excludeBenefited = t.checked;
      else if (f === 'last4') editing.last4 = t.value.replace(/\D/g, '').slice(-4);
      else editing[f] = t.value;
    }
    if (t.dataset.t) {
      const tier = editing.requirement.tiers[Number(t.closest('tr').dataset.ti)];
      tier[t.dataset.t] = t.dataset.t === 'minSpend' ? Math.max(0, Number(t.value) || 0) : numOrNull(t.value);
    }
    if (t.dataset.b) {
      const b = editing.benefits[Number(t.closest('tr').dataset.i)];
      const k = t.dataset.b;
      if (k === 'keywords') b.keywords = t.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      else if (k === 'requiresPerformance' || k === 'inCap') b[k] = t.checked;
      else if (k === 'kind' || k === 'type') b[k] = t.value;
      else if (k === 'minTier') b.minTier = Number(t.value) || 0;
      else if (k === 'byTierMax') {
        const vals = t.value.split(/[,，]/).map((s) => numOrNull(s.trim()));
        b.byTier = vals.map((v, idx) => {
          const keep = Object.assign({}, (b.byTier || [])[idx] || {});
          if (v == null) delete keep.monthlyMax; else keep.monthlyMax = v;
          return Object.keys(keep).length ? keep : null;
        });
      }
      else b[k] = numOrNull(t.value);
    }
  });
  $('#card-editor').addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') e.target.dispatchEvent(new Event('input', { bubbles: true }));
    if (e.target.dataset.b === 'type') renderEditor(); // 단위 칸 켜기/끄기
  });
  $('#card-editor').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    switch (a.dataset.act) {
      case 'add-benefit': editing.benefits.push(E.emptyBenefit()); renderEditor(); break;
      case 'del-benefit': editing.benefits.splice(Number(a.closest('tr').dataset.i), 1); renderEditor(); break;
      case 'add-tier': {
        const last = editing.requirement.tiers[editing.requirement.tiers.length - 1];
        editing.requirement.tiers.push({ minSpend: last ? last.minSpend + 200000 : 300000, monthlyCap: null });
        renderEditor(); break;
      }
      case 'del-tier': editing.requirement.tiers.splice(Number(a.closest('tr').dataset.ti), 1); renderEditor(); break;
      case 'open-url':
        if (safeUrl(editing.url)) window.open(editing.url, '_blank', 'noopener'); else toast('http(s):// 로 시작하는 주소를 입력하세요');
        break;
      case 'parse-benefits': {
        const parsed = E.parseBenefitText($('#benefit-paste').value);
        if (!parsed.length) { toast('혜택(%, 원 할인/적립)을 찾지 못했습니다'); break; }
        editing.benefits.push(...parsed); renderEditor(); toast(`혜택 ${parsed.length}개 추가 — 표에서 확인 후 저장하세요`);
        break;
      }
      case 'cancel': closeEditor(); break;
      case 'save': {
        editing.name = (editing.name || '').trim();
        if (!editing.name || editing.name === '새 카드') { toast('카드 이름을 입력하세요'); break; }
        if (!editing.issuer) editing.issuer = E.detectIssuer(editing.name);
        editing.benefits = editing.benefits.filter((b) => b.keywords.length && Number(b.rate) >= 0);
        S.upsertCard(editing); closeEditor(); renderCards(); toast('저장했습니다');
        break;
      }
    }
  });

  // ------------------------------------------------------------ 실적
  const monthInput = $('#perf-month');
  monthInput.value = E.monthKey();
  monthInput.addEventListener('change', renderPerf);

  function renderPerf() {
    const month = monthInput.value || E.monthKey();
    const cards = S.data.cards;
    if (!cards.length) { $('#perf-table').innerHTML = '<div class="empty">등록된 카드가 없습니다.</div>'; $('#payment-list').innerHTML = ''; return; }
    const view = S.perfView();
    $('#perf-table').innerHTML = `<div class="table-wrap"><table class="perf-table">
      <thead><tr><th>카드</th><th>구간</th><th>사용액</th><th>달성 구간</th><th>이 달 혜택 적용</th></tr></thead>
      <tbody>${cards.map((c) => {
        const v = (view[month] && view[month][c.id]) || { spent: 0, fromPayments: 0, override: null, manualTier: null };
        const rec = S.perfRec(month, c.id) || { tier: null };
        const tiers = E.sortedTiers(c);
        const top = tiers.length ? tiers[tiers.length - 1].minSpend : 0;
        // 3개월 합계 기준 카드는 이 달 포함 3개월 합으로 판정
        const three = c.requirement.basis === 'prev3';
        const m1 = E.prevMonthKey(month), m2 = E.prevMonthKey(m1);
        const judged = three ? v.spent + [m1, m2].reduce((s, m) => s + ((view[m] && view[m][c.id] && view[m][c.id].spent) || 0), 0) : v.spent;
        const pct = top ? Math.min(100, Math.round((judged / top) * 100)) : 100;
        let autoTier = -1; tiers.forEach((t, i) => { if (judged >= t.minSpend) autoTier = i; });
        const autoLabel = !tiers.length ? '자동 (조건 없음)' : (autoTier >= 0 ? `자동 (${autoTier + 1}구간)` : '자동 (미달)') + (three ? ` · 3개월 ${won(judged)}` : '');
        const marks = tiers.map((t) => `<i style="left:${Math.round((t.minSpend / top) * 100)}%"></i>`).join('');
        return `<tr data-card="${c.id}">
          <td class="card-cell"><b>${esc(c.name)}</b></td>
          <td data-label="구간">${tiers.length ? `${basisLabel(c)} ${tiers.map((t) => won(t.minSpend)).join(' / ')}` : '-'}</td>
          <td data-label="사용액"><div><input type="number" inputmode="numeric" min="0" step="1000" data-p="spent" value="${v.override != null ? v.override : ''}" placeholder="${v.fromPayments} (기록 합계)">
            <div class="bar ${pct >= 100 ? 'done' : ''}"><span style="width:${pct}%"></span>${marks}</div>
            <div class="hint">${v.override != null ? '직접 입력값' : '결제 기록 합계(추정)'}</div></div></td>
          <td data-label="달성 구간"><select data-p="tier" ${tiers.length ? '' : 'disabled'}>
            <option value="" ${rec.tier == null ? 'selected' : ''}>${autoLabel}</option>
            <option value="-1" ${rec.tier === -1 ? 'selected' : ''}>미달</option>
            ${tiers.map((t, i) => `<option value="${i}" ${rec.tier === i ? 'selected' : ''}>${i + 1}구간 (${won(t.minSpend)} 이상)</option>`).join('')}</select></td>
          <td data-label="이 달 혜택">${perfBadge(status(c, month))}</td>
        </tr>`;
      }).join('')}</tbody></table></div>
      <p class="hint">「이 달 혜택 적용」은 전월 실적 카드라면 지난달 기록, 당월 실적 카드라면 이번 달 기록으로 판정합니다.</p>`;

    const pays = S.data.payments.filter((p) => p.month === month).slice().reverse();
    $('#payment-list').innerHTML = pays.length
      ? `<ul class="pay-list">${pays.map((p) => {
          const c = S.card(p.cardId);
          return `<li><span>${esc(new Date(p.date).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }))}</span>
            <span class="grow">${esc(c ? c.name : '(삭제된 카드)')} · ${esc(p.text)}${p.countsForPerf ? '' : ' <span class="badge none">실적 제외</span>'}</span>
            <span>${won(p.amount)}</span><span class="hint">혜택 ${won(p.value)}</span>
            <button class="small danger" data-delpay="${p.id}">✕</button></li>`;
        }).join('')}</ul>`
      : '<div class="empty">이 달 결제 기록이 없습니다. 추천 화면에서 「이 카드로 결제 기록」을 누르면 쌓입니다.</div>';
  }
  $('#perf-table').addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-card]');
    if (!tr) return;
    const month = monthInput.value || E.monthKey();
    if (e.target.dataset.p === 'spent') {
      const v = e.target.value.trim();
      S.setPerf(month, tr.dataset.card, { spentOverride: v === '' ? null : Math.max(0, Math.round(Number(v) || 0)) });
    }
    if (e.target.dataset.p === 'tier') S.setPerf(month, tr.dataset.card, { tier: e.target.value === '' ? null : Number(e.target.value) });
    renderPerf(); toast('실적을 저장했습니다');
  });
  $('#payment-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-delpay]');
    if (b && confirm('이 결제 기록을 삭제할까요? (실적·한도 사용량에서도 빠집니다)')) { S.removePayment(b.dataset.delpay); renderPerf(); }
  });

  // ------------------------------------------------------------ 백업·합치기
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([S.exportJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `card-benefit-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#file-import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const s = S.mergeJson(await f.text());
      const msg = `카드 ${s.cardsAdded}장 추가 · ${s.cardsUpdated}장 갱신 · 결제 기록 ${s.paymentsAdded}건 추가` + (s.merchantsAdded ? ` · 가맹점 ${s.merchantsAdded}곳 추가` : '');
      $('#merge-result').textContent = `${f.name}: ${msg}`;
      toast('합쳤습니다');
      log.innerHTML = ''; greet();
    } catch (err) { alert('파일을 읽지 못했습니다: ' + err.message); }
    finally { e.target.value = ''; }
  });
  $('#btn-reset').addEventListener('click', () => {
    if (confirm('모든 카드·실적·결제 기록을 삭제할까요? 되돌릴 수 없습니다.')) { S.reset(); log.innerHTML = ''; greet(); toast('삭제했습니다'); }
  });
  $('#btn-sample').addEventListener('click', loadSample);

  // 실제 상품이 아닌 사용법 확인용 예시 카드
  function loadSample() {
    const card = (name, tiers, lines, extra) => Object.assign(E.newCard(name), { issuer: '예시', requirement: { basis: 'prev', tiers }, benefits: E.parseBenefitText(lines.join('\n')) }, extra);
    const cafe = card('예시) 카페 특화 카드', [{ minSpend: 300000, monthlyCap: 10000 }, { minSpend: 700000, monthlyCap: 20000 }], [
      '스타벅스, 커피빈 50% 할인 (회당 최대 5천원)',
      '카페 10% 할인',
      '모든 가맹점 0.3% 포인트 적립',
    ]);
    const life = card('예시) 생활 할인 카드', [{ minSpend: 400000, monthlyCap: null }], [
      '편의점 10% 청구할인 월 5천원',
      '대형마트, 쿠팡 5% 할인 (5만원 이상 결제 시, 월 1만원 한도)',
      '주유 5% 할인 월 1만원 한도',
      '대중교통, 택시 10% 할인 월 5천원',
    ], { perfRules: { exclude: E.DEFAULT_PERF_EXCLUDE.slice(), excludeBenefited: true } });
    const mile = card('예시) 실적무관 마일리지 카드', [], ['국내 모든 가맹점 1,000원당 1마일 적립 (실적무관)'], { mileValue: 15 });
    [cafe, life, mile].forEach((c) => S.upsertCard(c));
    toast('예시 카드 3장을 넣었습니다');
    log.innerHTML = ''; greet();
    if ($('#view-cards').classList.contains('active')) renderCards();
  }

  greet();
  $('#chat-input').focus();
})();
