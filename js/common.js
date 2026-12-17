// 공통 UI: 상단 메뉴, 통화 모드, 모달, 토스트, 상태 표시줄
window.App = (function () {
  const MODES = [
    { code: 'KRW', label: '원화환산' },
    { code: 'USD', label: '달러환산' },
    { code: 'MIXED', label: '통화별' },
    { code: 'GOLD', label: '금환산' } // 원화 환산 금액 ÷ 금 1g 가격 = 금 몇 g
  ];
  const PAGES = [
    { key: 'dashboard', href: 'index.html', label: 'Dashboard' },
    { key: 'groups', href: 'groups.html', label: '자산 현황' },
    { key: 'accounts', href: 'accounts.html', label: '계좌 현황' },
    { key: 'stats', href: 'stats.html', label: '통계분석' },
    { key: 'history', href: 'history.html', label: '이력' },
    { key: 'invest', href: 'invest.html', label: '투자' },
    { key: 'market', href: 'market.html', label: '시장 지표' },
    { key: 'manage', href: 'manage.html', label: '계좌/자산관리' }
  ];
  // 배포 버전 확인: 브라우저가 예전 화면 파일을 기억하고 있으면 최신 버전으로 한 번 새로고침합니다.
  // (이 파일 주소의 ?v= 값과 서버의 version.txt 를 비교. 배포할 때마다 둘을 같이 올립니다)
  (function checkVersion() {
    const cur = (document.currentScript && /[?&]v=([^&]+)/.exec(document.currentScript.src) || [])[1];
    if (!cur || location.protocol === 'file:') return;
    fetch('version.txt?t=' + Date.now(), { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(v => {
      v = v.trim();
      const key = 'myAsset.reloadedFor';
      if (v && v !== cur && sessionStorage.getItem(key) !== v) {
        sessionStorage.setItem(key, v);
        location.reload();
      }
    }).catch(() => {});
  })();

  // 환산 방식(원화·달러·통화별·금): 고르면 모든 화면에 같이 적용 — 이 브라우저에 기억 (처음은 원화환산)
  const MODE_KEY = 'myAsset.mode';
  const app = { mode: 'KRW' };
  try { const s = localStorage.getItem(MODE_KEY); if (MODES.some(m => m.code === s)) app.mode = s; } catch (e) { /* 무시 */ }
  // 다른 창(탭)에서 바꾸면 이 창도 따라 바꿈
  window.addEventListener('storage', e => {
    if (e.key !== MODE_KEY || !MODES.some(m => m.code === e.newValue) || e.newValue === app.mode) return;
    app.mode = e.newValue;
    const el = document.getElementById('app-header');
    if (el) {
      el.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x.dataset.mode === app.mode));
      const gc = el.querySelector('#hdr-gold'); if (gc) gc.hidden = app.mode !== 'GOLD';
    }
    rerender();
  });
  let renderFn = null;
  let rendering = false, pending = false;

  async function rerender() {
    if (!renderFn) return;
    if (rendering) { pending = true; return; }
    rendering = true;
    // 다시 그려도 보던 자리 유지: 표(.tbl-wrap) 안 스크롤 위치를 기억했다가 되돌림
    // (페이지 스크롤은 그대로 유지되므로 건드리지 않음 — 화면이 직접 특정 행으로 옮기는 경우를 막지 않게)
    const keepTbl = [...document.querySelectorAll('#main .tbl-wrap')].map(el => [el.scrollTop, el.scrollLeft]);
    try {
      await renderFn(); updatePriceInfo();
      document.querySelectorAll('#main .tbl-wrap').forEach((el, i) => { if (keepTbl[i]) { el.scrollTop = keepTbl[i][0]; el.scrollLeft = keepTbl[i][1]; } });
    }
    catch (e) { console.error(e); toast('화면을 그리는 중 오류가 발생했습니다: ' + e.message, 'error'); }
    rendering = false;
    if (pending) { pending = false; rerender(); }
  }

  function header(pageKey, session) {
    const el = document.getElementById('app-header');
    el.innerHTML = `
      <div class="hdr-inner">
        <a class="brand" href="index.html">my<b>Asset</b>${session ? '' : ' <span class="badge-mock" title="로그인하지 않아 이 브라우저에만 저장됩니다">Mock</span>'}</a>
        <nav class="nav">${PAGES.map(p => `<a href="${p.href}" class="${p.key === pageKey ? 'active' : ''}">${p.label}</a>`).join('')}<button type="button" class="nav-set" id="btn-settings" title="화면 전체에 적용되는 설정">⚙ 설정</button></nav>
        <div class="hdr-right">
          <span class="chip fx-chip" id="hdr-fx" title="적용 환율 (USD/KRW) — 손익 계산에 쓰는 현재 환율">$1 = <b>…</b> <span class="asof" id="hdr-asof"></span></span>
          <span class="chip fx-chip" id="hdr-gold" ${app.mode === 'GOLD' ? '' : 'hidden'} title="금환산에 쓰는 금 1g 가격 = 국제 금시세(달러/온스) ÷ 31.1035">금 1g = <b>…</b></span>
          <button type="button" class="btn btn-sm" id="btn-refresh-prices" title="Google Finance·업비트에서 지금 현재가를 다시 가져옵니다 (자동: 매시 정각)">↻ 시세 갱신</button>
          <div class="seg" role="group" aria-label="통화 표시">
            ${MODES.map(m => `<button type="button" data-mode="${m.code}" class="${m.code === app.mode ? 'on' : ''}">${m.label}</button>`).join('')}
          </div>
          ${session ? `<span class="cloud-chip" id="hdr-cloud"></span>` : '<button type="button" class="btn btn-ghost btn-sm" id="btn-reset-mock" title="이 브라우저에 저장된 Mock 변경 내용을 지우고 처음 상태로 되돌립니다">Mock 초기화</button>'}
          ${session ? `<span class="user-chip" title="로그인한 계정">${esc(Auth.toId(session.user.email))}</span><button type="button" class="btn btn-ghost btn-sm" id="btn-logout">로그아웃</button>` : ''}
          ${window.Theme ? `<button type="button" class="btn btn-sm theme-btn" id="btn-theme"></button>` : ''}
        </div>
      </div>`;
    el.querySelector('#btn-refresh-prices').addEventListener('click', refreshPricesNow);
    el.querySelector('#btn-settings').addEventListener('click', settingsDialog);
    // 나이트 모드 전환 (js/theme.js): 색은 바로 바뀌고, 차트는 다시 그림
    const tb = el.querySelector('#btn-theme');
    if (tb) {
      const label = () => { const d = Theme.isDark(); tb.textContent = d ? '☀ 주간' : '🌙 야간'; tb.title = d ? '밝은 화면으로 전환' : '어두운 화면(나이트 모드)으로 전환 — 불을 껐을 때 눈부심이 적습니다'; };
      label();
      tb.addEventListener('click', () => { Theme.toggle(); label(); rerender(); });
    }
    const lo = el.querySelector('#btn-logout');
    if (lo) lo.addEventListener('click', async () => {
      if (!(await confirm('로그아웃할까요?<br><small>데이터는 서버(Supabase)에 저장되어 있어 다시 로그인하면 그대로 보입니다.</small>', { okLabel: '로그아웃' }))) return;
      await DataService.flushAndClearLocal(); // 남은 변경 저장 후 이 브라우저 사본 삭제
      Auth.signOut();
    });
    // 서버 저장 상태 표시
    const cloudEl = el.querySelector('#hdr-cloud');
    if (cloudEl) DataService.onCloudStatus(s => {
      const L = {
        loading: ['불러오는 중…', ''], loaded: ['☁ 저장됨', 'ok'], saved: ['☁ 저장됨', 'ok'], empty: ['☁ 서버 비어 있음', ''],
        pending: ['저장 대기…', 'busy'], saving: ['저장 중…', 'busy'], error: ['⚠ 저장 실패', 'bad'], local: ['이 브라우저만', '']
      }[s.state] || ['', ''];
      cloudEl.textContent = L[0];
      cloudEl.className = 'cloud-chip ' + L[1];
      cloudEl.title = s.state === 'error'
        ? `서버(Supabase)에 저장하지 못했습니다: ${s.message}\n인터넷 연결을 확인하세요. 다시 연결되면 자동으로 저장을 이어갑니다. (클릭하면 다시 시도)`
        : `데이터는 서버(Supabase)에 저장되어 다른 PC에서도 같게 보입니다.${s.at ? `\n마지막 동기화 ${Fmt.mdhm(s.at)}` : ''}`;
    });
    if (cloudEl) cloudEl.addEventListener('click', () => { if (DataService.getCloudStatus().state === 'error') DataService.syncFromCloud(); });
    el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
      app.mode = b.dataset.mode;
      try { localStorage.setItem(MODE_KEY, app.mode); } catch (e) { /* 무시 */ }
      const gc = el.querySelector('#hdr-gold'); if (gc) gc.hidden = app.mode !== 'GOLD';
      el.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x.dataset.mode === app.mode));
      rerender();
    }));
    const rm = el.querySelector('#btn-reset-mock');
    if (rm) rm.addEventListener('click', async () => {
      if (await confirm('Mock 데이터를 처음 상태로 되돌릴까요?<br><small>계좌·보유·자산군 변경, XLSX 업로드, 시뮬레이션 스냅샷이 모두 초기화됩니다.</small>', { okLabel: '초기화', danger: true })) {
        await DataService.resetMock();
        toast('Mock 데이터를 초기화했습니다.');
      }
    });
  }

  // ---------------- 현재가 기준 시각 표시 + [↻ 시세 갱신] ----------------
  const SOURCE_NAME = { GOOGLE: 'Google Finance', NAVER: '네이버 금융', YAHOO: 'Yahoo Finance', UPBIT: '업비트', GOLD: '국제 금시세 환산', ER_API: 'open.er-api.com (일 1회)', MANUAL: '직접 입력', MOCK: '예시 가격(Mock)' };
  async function updatePriceInfo() {
    const st = await DataService.getPriceStatus();
    const fxB = document.querySelector('#hdr-fx b'), asof = document.querySelector('#hdr-asof');
    if (fxB) {
      fxB.textContent = Fmt.fx(st.fx.rate);
      document.querySelector('#hdr-fx').title = `적용 환율 USD/KRW · ${SOURCE_NAME[st.fx.source] || st.fx.source} · ${Fmt.mdhm(st.fx.as_of)} 기준`;
    }
    if (asof) asof.textContent = st.latestAsOf ? `· 시세 ${Fmt.mdhm(st.latestAsOf)}` : '· 예시 시세';
    // 금환산 모드: 금 1g 가격(달러) 표시
    const goldB = document.querySelector('#hdr-gold b');
    if (goldB) DataService.getGoldRate().then(gr => { if (gr) { goldB.textContent = Fmt.usd(gr.usdPerOz / 31.1034768); document.querySelector('#hdr-gold').title = `금 1g = 국제 금시세 $${Fmt.plain(gr.usdPerOz, 2)}/온스 ÷ 31.1035 (원화 ${Fmt.krw(gr.krwPerGram)}) · ${Fmt.mdhm(gr.as_of)} 기준`; } }).catch(() => {});
    // 각 화면 상태 줄의 '현재가 기준' 칩
    const parts = [];
    parts.push(st.latestAsOf ? `현재가 기준 <b>${Fmt.mdhm(st.latestAsOf)}</b>` : '현재가 <b>예시 가격</b>');
    if (st.liveCount) parts.push(`실시세 ${st.liveCount}종목`);
    if (st.mockCount) parts.push(`<span class="warn-text">예시 가격 ${st.mockCount}종목</span>`);
    if (st.missing) parts.push(`<span class="warn-text">가격 없음 ${st.missing}종목</span>`);
    const title = [
      '자동 갱신: 매시 정각 (Google Finance 는 최대 약 20분 지연될 수 있음)',
      st.run ? `마지막 실행: ${Fmt.mdhm(st.run.started_at)} (${st.run.trigger === 'cron' ? '자동' : '수동'}) — ${st.run.message || ''}` : '',
      st.ok ? '' : `시세 DB 연결 실패: ${st.error || ''}`
    ].filter(Boolean).join('\n');
    document.querySelectorAll('[data-price-status]').forEach(elm => { elm.innerHTML = parts.join(' · '); elm.title = title; });
  }
  async function refreshPricesNow(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = '갱신 중…';
    try {
      const r = await DataService.refreshPrices();
      if (r.ok) toast(`시세를 갱신했습니다 (${Fmt.mdhm(r.as_of)} 기준) — 성공 ${r.updated} · 실패 ${r.failed}`);
      else toast(r.message || '시세를 갱신하지 못했습니다.', 'error');
    } catch (err) { toast('시세 서버에 연결하지 못했습니다: ' + err.message, 'error'); }
    btn.disabled = false;
    btn.textContent = label;
  }

  // 로그인 확인 후 화면을 그립니다 (로그인하지 않았으면 로그인 화면으로 이동)
  async function init(pageKey, fn) {
    renderFn = fn;
    const session = window.Auth ? await Auth.require() : null;
    header(pageKey, session);
    if (session) await DataService.syncFromCloud(); // 서버(Supabase)의 최신 데이터를 먼저 불러옴
    DataService.onChange(rerender); // 저장 즉시 화면 재계산 (19-1항)
    rerender();
    // 이력: 처음이면 지금 현황을 '최초 데이터'로 저장, 이후에는 매일 08:00 스냅샷이 없으면 저장
    if (session) DataService.ensureHistory().then(r => {
      if (r && r.started) toast(`이력을 새로 시작했습니다. 지금 현황을 ${Fmt.md(r.started.snapshot_date)} 최초 데이터로 저장했습니다.`);
    }).catch(e => console.warn('이력 저장 실패', e));
    // 외부 종목 목록 정기(월 1회) 갱신 — 갱신 시각이 지났으면 자동 최신화 (새 종목명 반영)
    DataService.autoSyncCatalogIfDue().then(r => { if (r && r.renamed.length) toast(`종목 목록 정기 갱신을 반영했습니다. 종목명 변경 ${r.renamed.length}건`); }).catch(() => {});
    DataService.trackDaily(); // 등록된 종목의 현재가를 서버가 가져오도록 하루 한 번 알림
  }

  // ---------------- 설정 (상단 ⚙) ----------------
  function settingsDialog() {
    const on = DataService.getLoanInclude();
    modal({
      title: '설정',
      body: `
        <div class="set-sec">
          <h4>현금(차용)</h4>
          <label class="check"><input type="checkbox" id="set-loan" ${on ? 'checked' : ''}> 차용금액도 자산에 합산</label>
          <p class="small muted">빌린 돈을 <b>현금(차용)</b> 종목으로 보유에 넣어 두었을 때 적용됩니다.<br>
          · 체크: 총액·자산군·통계·이력에 합산하고, 자산 성향은 <b>현금</b>으로 둡니다.<br>
          · 해제: 모든 합계에서 뺍니다. (계좌/자산관리에서는 계속 보이고 고칠 수 있습니다)<br>
          · 지난 이력(차트·목록)도 이 설정을 따라 다시 계산해 보여 줍니다. (저장된 원본은 그대로)</p>
        </div>`,
      buttons: [
        { label: '취소' },
        { label: '적용', kind: 'primary', onClick: async api => {
          const v = api.body.querySelector('#set-loan').checked;
          api.close();
          if (v !== on) { await DataService.setLoanInclude(v); toast(v ? '현금(차용)을 자산에 합산합니다.' : '현금(차용)을 합계에서 뺍니다.'); rerender(); }
        } }
      ]
    });
  }

  // ---------------- 모달 ----------------
  function modal({ title, body, buttons = [], size = '', onClose }) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal ${size}" role="dialog" aria-modal="true">
        <div class="modal-hd"><h3>${title}</h3><button type="button" class="x" aria-label="닫기">×</button></div>
        <div class="modal-bd"></div>
        <div class="modal-ft"></div>
      </div>`;
    const bd = wrap.querySelector('.modal-bd');
    if (typeof body === 'string') bd.innerHTML = body; else if (body) bd.appendChild(body);
    const ft = wrap.querySelector('.modal-ft');
    const api = {
      el: wrap, body: bd, footer: ft,
      close() { wrap.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); },
      setButtons(list) {
        ft.innerHTML = '';
        list.forEach(b => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn ' + (b.kind ? 'btn-' + b.kind : '');
          btn.textContent = b.label;
          if (b.disabled) btn.disabled = true;
          if (b.id) btn.id = b.id;
          btn.addEventListener('click', () => b.onClick ? b.onClick(api, btn) : api.close());
          ft.appendChild(btn);
        });
        ft.style.display = list.length ? '' : 'none';
      }
    };
    const onKey = e => { if (e.key === 'Escape') api.close(); };
    document.addEventListener('keydown', onKey);
    wrap.querySelector('.x').addEventListener('click', () => api.close());
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) api.close(); });
    api.setButtons(buttons);
    document.body.appendChild(wrap);
    const first = bd.querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 30);
    return api;
  }
  function confirm(message, { title = '확인', okLabel = '확인', cancelLabel = '취소', danger = false } = {}) {
    return new Promise(resolve => {
      let done = false;
      const m = modal({
        title, body: `<div class="confirm-msg">${message}</div>`,
        onClose: () => { if (!done) resolve(false); },
        buttons: [
          { label: cancelLabel, onClick: api => api.close() },
          { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: api => { done = true; api.close(); resolve(true); } }
        ]
      });
      setTimeout(() => m.footer.querySelector('.btn-primary, .btn-danger').focus(), 30);
    });
  }
  function alert(message, title = '안내') {
    return new Promise(resolve => {
      modal({ title, body: `<div class="confirm-msg">${message}</div>`, onClose: resolve, buttons: [{ label: '확인', kind: 'primary', onClick: api => api.close() }] });
    });
  }
  function toast(msg, kind = '') {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.classList.add('hide'), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  // ---------------- 상태 표시줄 (19-3항) ----------------
  function statusBar(st, { showBase = true, showSnapshot = true } = {}) {
    const parts = [];
    if (showBase) parts.push(`<span class="chip">현황 기준일 <b>${st.baseDate}</b> · ${esc(st.baseSource)}</span>`);
    if (showSnapshot && st.lastSnapshot) {
      parts.push(`<span class="chip">최근 스냅샷: <b>${Fmt.md(st.lastSnapshot.date)} ${st.lastSnapshot.time}</b>${st.lastSnapshot.simulated ? ' (시뮬레이션)' : ''} · 다음 스냅샷: <b>${Fmt.md(st.nextSnapshotDate)} 08:00</b></span>`);
    }
    parts.push('<span class="chip" data-price-status title="">현재가 기준 …</span>');
    let html = `<div class="status-chips">${parts.join('')}</div>`;
    if (showSnapshot && st.changedSinceSnapshot) {
      html += `<div class="notice">마지막 스냅샷 이후 변경된 보유가 있습니다. 다음 스냅샷(${Fmt.md(st.nextSnapshotDate)} 08:00)에 저장됩니다.</div>`;
    }
    return html;
  }

  // 현재 현황 모델 로드
  // all: 현금(차용)을 합산하지 않는 설정이어도 모두 포함 (계좌/자산관리에서 보유를 고칠 수 있게)
  async function loadCurrentModel({ all = false } = {}) {
    const [accounts, allHoldings, instruments, priceMeta, fxInfo, status] = await Promise.all([
      DataService.getAccounts(), DataService.getHoldings(), DataService.getInstruments(),
      DataService.getPriceMeta(), DataService.getFxRate(), DataService.getStatus()
    ]);
    const holdings = all ? allHoldings : DataService.countedHoldings(allHoldings, instruments);
    const prices = Object.fromEntries(Object.entries(priceMeta).map(([id, m]) => [id, m.price]));
    const model = Calc.buildModel({ accounts, holdings, instruments, prices, priceMeta, fx: fxInfo.rate });
    // 금환산 모드용: 지금 국제 금시세
    const goldInfo = await DataService.getGoldRate().catch(() => null);
    Calc.setGold(goldInfo && goldInfo.usdPerOz); // 금환산: 지금 국제 금시세(달러/온스)
    model.gold = goldInfo ? goldInfo.usdPerOz : null;
    return { model, accounts, holdings, instruments, prices, fxInfo, goldInfo, status };
  }

  return {
    get mode() { return app.mode; },
    MODES, init, rerender, modal, confirm, alert, toast, statusBar, loadCurrentModel
  };
})();
