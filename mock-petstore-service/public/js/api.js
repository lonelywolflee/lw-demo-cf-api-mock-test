/* 같은 출처의 /api/v3 만 호출하는 얇은 도우미. 화면 두 장(index.html, manage.html)이 함께 쓴다.
   API 가 돌려준 문자열은 언제나 textContent 로만 넣는다 (innerHTML 을 쓰지 않는다). */
(function () {
  'use strict';
  var BASE = '/api/v3';

  var STATUS = { available: '분양 가능', pending: '예약 중', sold: '분양 완료' };
  var CATEGORY = { dogs: '강아지', cats: '고양이', birds: '새', rabbits: '토끼', fish: '물고기' };
  var ORDER_STATUS = { placed: '접수', approved: '승인', delivered: '전달 완료' };

  /* 로그인 토큰(JWT)과 아이디. 이 탭에서만 기억하고(sessionStorage), 모든 호출에 Authorization 헤더로 붙인다. */
  var TOKEN_KEY = 'petstore_token', USER_KEY = 'petstore_user';
  var session = {
    token: function () { return sessionStorage.getItem(TOKEN_KEY); },
    user: function () { return sessionStorage.getItem(USER_KEY); },
    save: function (token, username) { sessionStorage.setItem(TOKEN_KEY, token); sessionStorage.setItem(USER_KEY, username); },
    clear: function () { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); }
  };

  /* 한 번의 호출. 결과는 항상 { ok, status, data, message } 이고 예외를 던지지 않는다. */
  function call(method, path, opts) {
    opts = opts || {};
    var url = BASE + path;
    if (opts.query) {
      var q = new URLSearchParams();
      Object.keys(opts.query).forEach(function (k) {
        var v = opts.query[k];
        if (v === undefined || v === null || v === '') return;
        if (Array.isArray(v)) v.forEach(function (x) { q.append(k, x); });
        else q.append(k, v);
      });
      var s = q.toString();
      if (s) url += '?' + s;
    }
    var init = { method: method, headers: { Accept: 'application/json' } };
    if (session.token()) init.headers.Authorization = 'Bearer ' + session.token();
    if (opts.headers) Object.keys(opts.headers).forEach(function (k) { init.headers[k] = opts.headers[k]; });
    if (opts.json !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      init.body = opts.body;
    }
    return fetch(url, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
        var message = '';
        if (!res.ok) message = (data && typeof data === 'object' && data.message) ? String(data.message) : (res.statusText || '요청을 처리하지 못했습니다');
        /* 토큰이 없거나 끝났으면 로그인 상태를 지우고, 화면이 다시 그리도록 알린다. */
        if (res.status === 401) {
          if (session.token()) { session.clear(); document.dispatchEvent(new CustomEvent('petstore:signedout')); }
          message = '로그인이 필요합니다. ' + message;
        }
        return { ok: res.ok, status: res.status, data: data, message: message };
      });
    }).catch(function () {
      return { ok: false, status: 0, data: null, message: '서버에 연결하지 못했습니다' };
    });
  }

  /* 폼 아래 상태 줄에 결과를 적는다. */
  function say(form, text, state) {
    if (!form) return;
    var line = form.querySelector('[data-form-status]');
    if (!line) return;
    line.textContent = text || '';
    if (state) line.dataset.state = state; else delete line.dataset.state;
  }
  function fail(form, what, r) {
    say(form, what + ' 실패 (' + (r.status || '연결 없음') + '): ' + r.message, 'error');
  }

  /* 빈 칸과 형식은 브라우저의 기본 폼 검사가 막는다. 통과한 제출만 받아 fetch 로 보낸다. */
  function onSubmit(form, handler) {
    if (!form) return;
    form.addEventListener('submit', function (e) {
      if (!form.checkValidity()) { e.preventDefault(); return; }
      e.preventDefault();
      var btn = e.submitter || form.querySelector('[type="submit"]');
      if (btn) btn.setAttribute('aria-busy', 'true');
      Promise.resolve(handler(new FormData(form), e.submitter)).then(function () {
        if (btn) btn.removeAttribute('aria-busy');
      });
    });
  }

  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else if (k === 'dataset') Object.keys(props[k]).forEach(function (d) { n.dataset[d] = props[k][d]; });
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) n.append(c); });
    return n;
  }

  /* 그림 주소는 같은 출처의 /photos/ 아래 것만 받는다. 그 밖의 값은 고정 그림으로 바꾼다. */
  function photoOf(pet) {
    var urls = pet && Array.isArray(pet.photoUrls) ? pet.photoUrls : [];
    for (var i = 0; i < urls.length; i++) {
      var u = String(urls[i] || '');
      if (/^\/?photos\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(u)) return u.charAt(0) === '/' ? u : '/' + u;
    }
    return '/photos/uploaded.jpg';
  }
  function categoryOf(pet) {
    var name = pet && pet.category && pet.category.name ? String(pet.category.name) : '';
    return CATEGORY[name.toLowerCase()] || name || '종류 미정';
  }
  function tagsOf(pet) {
    var tags = pet && Array.isArray(pet.tags) ? pet.tags : [];
    return tags.map(function (t) { return t && t.name ? String(t.name) : ''; }).filter(Boolean);
  }
  function statusOf(pet) {
    var s = pet && pet.status ? String(pet.status) : '';
    return STATUS[s] || s || '상태 미정';
  }
  function day(iso) {
    var s = String(iso || '');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : (s || '미정');
  }

  window.PetApi = {
    call: call, say: say, fail: fail, onSubmit: onSubmit, el: el, session: session,
    photoOf: photoOf, categoryOf: categoryOf, tagsOf: tagsOf, statusOf: statusOf, day: day,
    STATUS: STATUS, ORDER_STATUS: ORDER_STATUS
  };
})();
