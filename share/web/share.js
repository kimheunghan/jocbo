// 우리의 족보 - 공유 화면.
// PC 와 같은 화면(app.js)을 그대로 띄우되, 링크로 들어오면 바로 열고, 고치는
// 단추를 감추고 가계도부터 보여 줍니다.
// app.js 보다 먼저 실행되어야 하므로 build.mjs 가 app.js 앞에 넣습니다.
(() => {
  const id = (location.pathname.match(/^\/s\/([a-z0-9]{12})\/?$/) || [])[1] || '';
  document.documentElement.classList.add('share-mode');
  // 대표 사진 ★는 보여 주기만 합니다. 키보드로 눌러도 앱의 대표 바꾸기가 돌지 않게 먼저 막습니다(2026-12-29).
  document.addEventListener('click', event => {
    if (event.target.closest?.('[data-main-file]')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  // 사진 안내 줄: 앱의 "★ 대표 · ☆ 변경 · PNG, JPG, PDF · 최대 5MB" 가운데 공유 화면은 "★ 대표"만 적습니다
  // (2026-12-29 사장님: ★ 설명도 나와야 함. 바꾸기·올리기는 공유 화면에서 할 수 없음).
  addEventListener('DOMContentLoaded', () => {
    const hint = document.getElementById('fileHint');
    if (!hint) return;
    new MutationObserver(() => {
      if (hint.querySelector('.share-star') || !hint.innerHTML) return;
      hint.innerHTML = hint.querySelector('.file-main-note') ? '<b class="file-main-note share-star">※ ★ 대표 이미지 · 첫 화면 사진</b>' : '';
    }).observe(hint, { childList: true });
    // 사진 이름은 링크라 마우스를 올리면 브라우저가 왼쪽 아래에 사진 주소를 띄웠습니다(2026-12-29 사장님).
    // 주소(href)를 빼고 누르기·Enter 로만 크게 봅니다. 크게 보기는 앱이 data-view-file 로 엽니다.
    const list = document.getElementById('fileList');
    if (list) new MutationObserver(() => {
      list.querySelectorAll('a[href][data-view-file]').forEach(link => {
        link.removeAttribute('href'); link.setAttribute('role', 'button'); link.tabIndex = 0; link.style.cursor = 'pointer';
      });
    }).observe(list, { childList: true, subtree: true });
    list?.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.matches('a[data-view-file]')) event.target.click();
    });
  });
  document.addEventListener('focusin', event => {
    if (event.target.matches?.('[data-main-file]')) event.target.tabIndex = -1, event.target.blur();
  });

  // 족보는 링크를 여는 즉시 한 번에 받아 옵니다(쿠키도 함께 받아 사진이 열립니다).
  // 화면(app.js)이 묻는 나와 족보 목록·족보 내용은 이 하나로 바로 답해, 공유 사이트에
  // 다섯 번 차례로 묻던 것을 한 번으로 줄입니다.
  const fetchOriginal = window.fetch.bind(window);
  const view = id
    ? fetchOriginal(`/api/share/${id}/view`, { method: 'POST' }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(body.detail || '공유가 끝났거나 없는 주소입니다.');
        return body.book;
      })
    : Promise.reject(Error('족보 주인에게 받은 공유 링크로 들어와 주십시오.'));
  view.catch(() => {});
  // 족보 주인이 [공유 화면의 인쇄ㆍPDF 출력금지]를 켰으면 인쇄 단추를 감추고, 브라우저 인쇄(Ctrl+P)에는
  // 안내 한 줄만 나오게 합니다(2026-12-23 손님 요청). 화면 캡처는 막을 수 없습니다.
  view.then(book => {
    if (book && book.print_locked) document.documentElement.classList.add('print-locked');
  }, () => {});
  // 이 링크를 처음 열 때만 족보 주인이 앱에서 정한 보기 설정(가계도 표시 항목·글자 크기·정렬·확대, 족보책 확대·
  // 글자 크기 등)으로 시작해 앱과 같게 보입니다. 그 뒤로는 보는 사람이 바꾼 값을 그대로 둡니다(2026-12-24 사장님).
  // app.js 가 이미 읽어 둔 값도 다시 넣습니다. 이 then 은 app.js 가 족보를 그리기 전에 돕니다.
  const seenKey = 'jocbo.shareSeen.' + id;
  let firstVisit = true;
  try { firstVisit = !localStorage.getItem(seenKey); } catch {}
  window.shareFirstVisit = firstVisit;
  view.then(book => {
    try { localStorage.setItem(seenKey, '1'); } catch {}
    const prefs = book && book.view_prefs;
    if (!firstVisit || !prefs) return;
    try { for (const [key, value] of Object.entries(prefs)) localStorage.setItem(key, value); } catch {}
    window.shareOwnerPrefs = true;
    try {
      if (prefs['jocbo.tree']) Object.assign(treeOptions, JSON.parse(prefs['jocbo.tree']));
      if (prefs['jocbo.treeSizes']) Object.assign(treeSizes, JSON.parse(prefs['jocbo.treeSizes']));
      if ('jocbo.treeAlign' in prefs) treeAlignLeft = prefs['jocbo.treeAlign'] === 'left';
      if ('jocbo.noteBreaks' in prefs) noteBreaks = prefs['jocbo.noteBreaks'] !== '0';
      if (prefs['jocbo.newLooks']) Object.assign(newLooks, JSON.parse(prefs['jocbo.newLooks']));
      if (prefs['jocbo.textSteps']) Object.assign(textSteps, JSON.parse(prefs['jocbo.textSteps']));
      // 한글·漢字 표기도 앱과 같게(2026-12-24 사장님).
      const script = key => (prefs[key] === 'hangul' ? 'hangul' : 'hanja');
      if ('jocbo.script' in prefs) scriptMode = script('jocbo.script');
      if ('jocbo.headScript' in prefs) headScriptMode = script('jocbo.headScript');
      if ('jocbo.sideScript' in prefs) sideScriptMode = script('jocbo.sideScript');
      if ('jocbo.dialogScript' in prefs) dialogScriptMode = script('jocbo.dialogScript');
      if (PEOPLE_SORTS.some(([key]) => key === prefs['jocbo.peopleSort'])) peopleSort = prefs['jocbo.peopleSort'];
    } catch {}
  }, () => {});
  const reply = (data, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('/api')) {
      const path = url.split('?')[0];
      if ((init.method || 'GET').toUpperCase() === 'GET') {
        if (path === '/api/me' || path === '/api/books' || /^\/api\/books\/\d+(\/share)?$/.test(path)) {
          let book;
          try { book = await view; } catch (err) { return reply({ detail: err.message }, 401); }
          if (path === '/api/me') return reply({ email: '' });
          if (path === '/api/books') return reply([{ id: book.id, title: book.title }]);
          if (path.endsWith('/share')) return reply({ shared: false });
          return Number(path.split('/').pop()) === book.id ? reply(book) : reply({ detail: '족보를 찾을 수 없습니다.' }, 404);
        }
      }
      // 그 밖의 요청에는 지금 연 공유의 아이디를 붙입니다. 서버는 쿠키가 연 공유와
      // 다르면 거절합니다.
      const headers = new Headers(init.headers || {});
      headers.set('X-Share', id);
      init = { ...init, headers };
    }
    return fetchOriginal(input, init);
  };

  // 인물 창은 보기 전용으로 엽니다. 칸은 읽기만 되고 저장·삭제 단추는 감춥니다.
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    showModal.call(this);
    if (this.id === 'personDialog') {
      // app.js 는 창을 연 다음에 제목을 적으므로 그 뒤에 바꿉니다.
      setTimeout(() => {
        const heading = this.querySelector('#personHeading');
        if (heading) heading.textContent = '인물 정보';
      });
      this.querySelectorAll('input, select, textarea').forEach(field => {
        if (field.type === 'file') return;
        field.readOnly = true;
        if (field.tagName === 'SELECT' || field.type === 'checkbox' || field.type === 'radio') field.disabled = true;
      });
      const cancel = this.querySelector('#cancelPerson');
      if (cancel) cancel.textContent = '닫기';
    }
  };

  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // 들어오면 앱처럼 인물 목록부터 보여 줍니다(2026-12-24 사장님. 전에는 가계도부터).
  function treeFirst() {
    const workspace = document.getElementById('workspace');
    let shown = false;
    new MutationObserver(() => {
      if (!workspace.hidden && !shown) {
        shown = true;
        document.querySelector('[data-view="people"]')?.click();
        // 휴대폰처럼 좁은 화면에서는 [가계도]를 처음 누를 때 가계도 전체가 한 화면에 들어오게 맞춰 엽니다.
        // 가계도가 다 그려진 뒤에 맞춰야 하므로, 인물 카드가 생길 때까지 기다립니다.
        const treeTab = document.querySelector('[data-view="tree"]');
        if (treeTab && window.innerWidth <= 640) {
          treeTab.addEventListener('click', () => {
            const started = Date.now();
            const fit = () => {
              if (document.querySelector('.zoom-scroll [data-tree-person]')) {
                setTimeout(() => document.querySelector('[data-zoom="fit"]')?.click(), 150);
              } else if (Date.now() - started < 15000) setTimeout(fit, 100);
            };
            fit();
          }, { once: true });
        }
      }
    }).observe(workspace, { attributes: true, attributeFilter: ['hidden'] });
  }

  // 족보가 다 그려질 때까지는 "족보 여는 중" 만 보이고, 빈 화면 틀은 감춰 둡니다.
  function revealWhenDrawn() {
    const title = document.getElementById('bookTitle');
    // 글꼴이 다 오기를 1.5초까지 기다렸다가 보입니다. 바로 보이면 한글이 PC 글꼴로 먼저 나왔다가 바뀌어 보였습니다.
    const shown = () => Promise.race([document.fonts.ready, new Promise(done => setTimeout(done, 1500))])
      .then(() => document.documentElement.classList.add('share-loaded'));
    new MutationObserver((_, watcher) => { shown(); watcher.disconnect(); })
      .observe(title, { childList: true, characterData: true, subtree: true });
  }

  // 링크로 들어오면 묻는 것 없이 바로 엽니다. 족보를 받아 오면 app.js 가 스스로 엽니다.
  async function openShare() {
    const form = document.getElementById('authForm');
    const title = document.querySelector('.intro-title');
    const lead = document.querySelector('.intro-lead');
    const text = document.querySelector('.intro-text');
    if (lead) lead.innerHTML = '가족이 함께 보는<br>우리 집안의 기록';
    if (text) text.textContent = '족보 주인이 공유한 가계도입니다.';
    form.classList.add('share-ready');
    form.onsubmit = event => event.preventDefault();
    if (!id) {
      document.documentElement.classList.add('share-failed');
      form.innerHTML = '<h2>공유 주소가 아닙니다</h2><p class="muted">족보 주인에게 받은 공유 링크로 들어와 주십시오.</p>';
      return;
    }
    form.innerHTML = '<h2>족보 여는 중…</h2>';
    try {
      const book = await view;
      if (title && book.title) title.innerHTML = `<em>${esc(book.title)}</em>`;
      // app.js 는 시작할 때 이미 enter() 를 불러 두었고, 그것이 위에서 받은 족보로 열립니다.
    } catch (err) {
      document.documentElement.classList.add('share-failed');
      form.innerHTML = `<h2>열 수 없는 공유입니다</h2><p class="muted">${esc(err.message || '공유가 끝났거나 없는 주소입니다.')}</p>`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    // 공유 화면은 열 때마다 가계도의 표시 항목(세대·본관·생몰일·나이·사진·기록 등)을
    // 모두 켜고 시작합니다. 보는 사람이 그 자리에서 끌 수 있습니다. treeOptions 는 app.js 것.
    // 족보 주인의 보기 설정이 먼저 왔으면 그것을 따릅니다.
    // 처음 열 때 족보 주인 설정이 없으면(예전 앱) 표시 항목을 모두 켜고, 다시 열 때는 보는 사람이 고른 그대로.
    if (window.shareFirstVisit && !window.shareOwnerPrefs) for (const name of Object.keys(treeOptions)) treeOptions[name] = true;
    const header = document.querySelector('header > div');
    if (header) header.insertAdjacentHTML('beforeend', '<span class="share-badge">가족 공유 · 보기 전용</span>');
    // 휴대폰에서는 검색 안내를 짧게 한 줄로 바꿔 보입니다(share.css). 컴퓨터 화면은 그대로(2026-12-26 사장님: 모바일에서 김* / 웅으로 끊기고 김).
    const hint = document.querySelector('.search-hint');
    if (hint) hint.insertAdjacentHTML('afterend', '<span class="search-hint-short">(? 한 글자 · * 여러 글자)</span>');
    // 맨 아래에 이 가계도를 만든 프로그램을 한 줄로 알립니다. 족보 화면을 가리지 않도록
    // 기존 맺음말 줄에만 붙입니다.
    const footer = document.querySelector('body > footer');
    // 족보 주인이 [공유 화면에 관리자 연락처 표시]를 켰으면 하단 오른쪽에 적은 칸만 한 줄씩(2026-12-19 손님 요청).
    // 좁은 화면에서는 가운데 글 아래로 내려옵니다(share.css).
    view.then(book => {
      const contact = book && book.contact;
      if (!footer || !contact) return;
      const email = /^[^\s@]+@[^\s@]+$/.test(contact.email || '') ? contact.email : '';
      const lines = [contact.name && `족보 관리자 : ${esc(contact.name)}`, contact.phone && esc(contact.phone),
        email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : contact.email && esc(contact.email)].filter(Boolean);
      if (lines.length) footer.insertAdjacentHTML('beforeend', `<span class="share-contact">${lines.map(line => `<span>${line}</span>`).join('')}</span>`);
    }, () => {});
    if (footer) footer.insertAdjacentHTML('beforeend', '<span class="share-made">이 가계도는 Windows 족보 프로그램 <a href="/" target="_blank" rel="noopener">우리의 족보(jocbo.pages.dev)</a>로 만들었습니다. 인물 20명까지 무료로 쓸 수 있습니다.</span>');
    // 족보책 편집 줄은 보이되 누를 수 없게 합니다. 공유 서버는 고친 것을 저장하지 않아, 누르면 편집하다가 저장할 때
    // 오류 안내만 받았습니다(2026-12-24 사장님). inert 는 마우스·키보드를 모두 막고, app.js 가 단추를 켜고 꺼도 그대로입니다.
    document.getElementById('bookEdit')?.setAttribute('inert', '');
    treeFirst();
    revealWhenDrawn();
    openShare();
  });
})();
