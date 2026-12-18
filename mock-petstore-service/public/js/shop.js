/* 진열 화면(index.html): 진열과 찾기, 상세, 주문, 주문 조회와 취소, 재고 현황, 계정.
   HTML 에 담긴 초기 진열은 API 가 응답하면 그 내용으로 바꿔 그린다. */
(function () {
  'use strict';
  var A = window.PetApi;
  if (!A) return;
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var PER_PAGE = 12;

  var state = { pets: [], page: 0, selected: null, user: null };

  /* ---------------------------------------------------------------- 재고 현황: GET /store/inventory */
  function loadInventory(quiet) {
    return A.call('GET', '/store/inventory').then(function (r) {
      var line = $('[data-inventory-status]');
      if (!r.ok || !r.data || typeof r.data !== 'object') {
        if (line) line.textContent = quiet ? '' : '재고 현황 실패 (' + (r.status || '연결 없음') + '): ' + r.message;
        return false;
      }
      ['available', 'pending', 'sold'].forEach(function (k) {
        var out = $('[data-inv="' + k + '"]');
        if (out) out.textContent = String(Number(r.data[k]) || 0);
      });
      if (line) line.textContent = '';
      return true;
    });
  }

  /* ---------------------------------------------------------------- 진열: findByStatus, findByTags */
  function tile(pet) {
    var img = A.el('img', { src: A.photoOf(pet), alt: '', width: '800', height: '600', loading: 'lazy', decoding: 'async' });
    img.alt = A.categoryOf(pet) + ' ' + String(pet.name || '');
    var facts = [A.categoryOf(pet)].concat(A.tagsOf(pet).length ? [A.tagsOf(pet).join(', ')] : []).join(' · ');
    return A.el('a', { class: 'pet', href: '#order', dataset: { petId: String(pet.id) } }, [
      A.el('span', { class: 'pet__pic' }, [img]),
      A.el('span', { class: 'pet__head' }, [
        A.el('strong', { class: 'pet__name', text: String(pet.name || '이름 없음') }),
        A.el('span', { class: 'pet__state', text: A.statusOf(pet) })
      ]),
      A.el('span', { class: 'pet__facts', text: facts })
    ]);
  }

  /* 종류별 묶음으로 그린다: 강아지, 고양이, 새, 토끼, 물고기, 그 밖의 종류 순 */
  var SPECIES = ['강아지', '고양이', '새', '토끼', '물고기'];
  function renderPets() {
    var box = $('[data-pets]');
    if (!box) return;
    var start = state.page * PER_PAGE;
    var shown = state.pets.slice(start, start + PER_PAGE);
    var names = SPECIES.slice(), by = {};
    shown.forEach(function (pet) {
      var c = A.categoryOf(pet);
      if (names.indexOf(c) < 0) names.push(c);
      (by[c] = by[c] || []).push(pet);
    });
    var blocks = names.filter(function (c) { return by[c]; }).map(function (c) {
      return A.el('div', { class: 'species' }, [
        A.el('h3', { class: 'species__name', text: c }),
        A.el('div', { class: 'species__list' }, by[c].map(tile))
      ]);
    });
    box.replaceChildren.apply(box, blocks);
    var pager = $('[data-pets-pager]');
    if (pager) {
      var pages = Math.ceil(state.pets.length / PER_PAGE);
      pager.hidden = pages <= 1;
      var label = $('[data-pets-range]', pager);
      if (label) label.textContent = state.pets.length + '마리 가운데 ' + (start + 1) + '~' + (start + shown.length) + '번째';
      var prev = $('[data-pets-prev]', pager), next = $('[data-pets-next]', pager);
      if (prev) prev.disabled = state.page <= 0;
      if (next) next.disabled = state.page >= pages - 1;
    }
  }

  function byId(a, b) { return Number(a.id) - Number(b.id); }

  function findPets(form, status, tagText) {
    var tags = String(tagText || '').split(/[,\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
    var job;
    if (tags.length) {
      job = A.call('GET', '/pet/findByTags', { query: { tags: tags } }).then(function (r) {
        if (!r.ok) return r;
        var list = Array.isArray(r.data) ? r.data : [];
        if (status) list = list.filter(function (p) { return p.status === status; });
        return { ok: true, list: list, what: '태그 ' + tags.join(', ') };
      });
    } else {
      var wanted = status ? [status] : ['available', 'pending', 'sold'];
      job = Promise.all(wanted.map(function (s) { return A.call('GET', '/pet/findByStatus', { query: { status: s } }); })).then(function (rs) {
        var bad = rs.filter(function (r) { return !r.ok; })[0];
        if (bad) return bad;
        var list = [];
        rs.forEach(function (r) { if (Array.isArray(r.data)) list = list.concat(r.data); });
        return { ok: true, list: list, what: status ? A.STATUS[status] : '전체' };
      });
    }
    return job.then(function (r) {
      if (!r.ok) { A.fail(form, '아이 찾기', r); return false; }
      state.pets = r.list.sort(byId);
      state.page = 0;
      renderPets();
      A.say(form, r.list.length
        ? r.what + ' 조건으로 ' + r.list.length + '마리를 찾았습니다.'
        : r.what + ' 조건에 맞는 아이가 없습니다. 상태나 태그를 바꿔 보세요.', 'ok');
      return true;
    });
  }

  /* ---------------------------------------------------------------- 상세: GET /pet/{petId} */
  function showPet(pet) {
    state.selected = pet;
    var box = $('[data-pet-detail]');
    if (!box) return;
    var set = function (key, text) { var n = $('[data-d="' + key + '"]', box); if (n) n.textContent = text; };
    set('name', String(pet.name || '이름 없음'));
    set('status', A.statusOf(pet));
    set('category', A.categoryOf(pet));
    set('tags', A.tagsOf(pet).join(', ') || '없음');
    set('id', String(pet.id));
    set('photos', (Array.isArray(pet.photoUrls) ? pet.photoUrls.length : 0) + '장');
    var img = $('[data-pet-photo]');
    if (img) { img.src = A.photoOf(pet); img.alt = A.categoryOf(pet) + ' ' + String(pet.name || ''); }
    var field = $('#order-pet');
    if (field) field.value = String(pet.id);
  }

  function selectPet(id) {
    var note = $('[data-detail-status]');
    return A.call('GET', '/pet/' + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) {
        if (note) note.textContent = '상세 보기 실패 (' + (r.status || '연결 없음') + '): ' + r.message;
        return null;
      }
      if (note) note.textContent = '';
      showPet(r.data);
      return r.data;
    });
  }

  /* ---------------------------------------------------------------- 주문: POST /store/order */
  function placeOrder(form, data) {
    var petId = Number(data.get('petId'));
    var body = {
      petId: petId,
      quantity: Number(data.get('quantity')) || 1,
      shipDate: String(data.get('shipDate')) + 'T09:00:00.000Z',
      status: 'placed',
      complete: false
    };
    return A.call('POST', '/store/order', { json: body }).then(function (r) {
      if (!r.ok) { A.fail(form, '주문', r); return; }
      var o = r.data || {};
      var name = state.selected && Number(state.selected.id) === petId ? String(state.selected.name) : petId + '번 아이';
      A.say(form, '주문 번호 ' + o.id + '번이 나왔습니다. ' + name + ' ' + (o.quantity || body.quantity) + '마리, 받는 날 ' + A.day(o.shipDate) + '.', 'ok');
      var lookup = $('#lookup-id');
      if (lookup) lookup.value = String(o.id);
      loadInventory();
    });
  }

  /* ---------------------------------------------------------------- 조회와 취소: GET, DELETE /store/order/{orderId} */
  function showOrder(o, pet) {
    var box = $('[data-order-result]');
    if (!box) return;
    var set = function (key, text) { var n = $('[data-o="' + key + '"]', box); if (n) n.textContent = text; };
    set('id', String(o.id) + '번');
    set('pet', pet ? String(pet.name) + ' (' + A.categoryOf(pet) + ')' : o.petId + '번 아이, 진열에서 내려감');
    set('quantity', (o.quantity || 0) + '마리');
    set('shipDate', A.day(o.shipDate));
    set('status', (A.ORDER_STATUS[o.status] || String(o.status || '미정')) + (o.complete ? ', 완료' : ''));
    box.hidden = false;
    var img = $('[data-order-photo]');
    if (img && pet) { img.src = A.photoOf(pet); img.alt = A.categoryOf(pet) + ' ' + String(pet.name || ''); }
  }

  function lookupOrder(form, data, submitter) {
    var id = String(data.get('orderId')).trim();
    var path = '/store/order/' + encodeURIComponent(id);
    if (submitter && submitter.value === 'cancel') {
      return A.call('DELETE', path).then(function (r) {
        if (!r.ok) { A.fail(form, '주문 취소', r); return; }
        var box = $('[data-order-result]');
        if (box) box.hidden = true;
        A.say(form, '주문 ' + id + '번을 취소했습니다.', 'ok');
        loadInventory();
      });
    }
    return A.call('GET', path).then(function (r) {
      if (!r.ok) { A.fail(form, '주문 조회', r); return; }
      var o = r.data || {};
      return A.call('GET', '/pet/' + encodeURIComponent(o.petId)).then(function (p) {
        showOrder(o, p.ok ? p.data : null);
        A.say(form, '주문 ' + o.id + '번을 찾았습니다.', 'ok');
      });
    });
  }

  /* ---------------------------------------------------------------- 계정 */
  function showUser(user) {
    state.user = user;
    document.querySelectorAll('[data-account="out"]').forEach(function (n) { n.hidden = !!user; });
    document.querySelectorAll('[data-account="in"]').forEach(function (n) { n.hidden = !user; });
    if (!user) return;
    var set = function (key, text) { var n = $('[data-u="' + key + '"]'); if (n) n.textContent = text || '없음'; };
    set('username', String(user.username || ''));
    set('name', [user.lastName, user.firstName].filter(Boolean).join(' '));
    set('email', String(user.email || ''));
    set('phone', String(user.phone || ''));
    var f = $('#profile-form');
    if (f) {
      f.elements.lastName.value = user.lastName || '';
      f.elements.firstName.value = user.firstName || '';
      f.elements.email.value = user.email || '';
      f.elements.phone.value = user.phone || '';
    }
  }

  function loadUser(username) {
    return A.call('GET', '/user/' + encodeURIComponent(username)).then(function (r) {
      if (!r.ok) { A.session.clear(); showUser(null); return r; }
      showUser(r.data);
      return r;
    });
  }

  /* POST /user/login: 아이디와 비밀번호는 JSON 본문으로 보내고, 돌려받은 JWT 를 이후 호출에 쓴다. */
  function login(form, data) {
    var username = String(data.get('username')).trim();
    return A.call('POST', '/user/login', { json: { username: username, password: String(data.get('password')) } }).then(function (r) {
      if (!r.ok || !r.data || !r.data.token) { A.fail(form, '로그인', r); return; }
      A.session.save(String(r.data.token), username);
      form.reset();
      A.say(form, '', null);
      return loadUser(username).then(function (u) {
        var f = $('#session-form');
        if (f && u.ok) A.say(f, username + ' 님으로 로그인했습니다. 토큰은 ' + A.day(r.data.expiresAt) + ' ' + String(r.data.expiresAt).slice(11, 16) + ' (UTC)까지 유효합니다.', 'ok');
        if (!u.ok) A.fail(form, '내 정보 보기', u);
      });
    });
  }

  function signup(form, data) {
    var body = {
      username: String(data.get('username')).trim(),
      password: String(data.get('password')),
      userStatus: 1
    };
    return A.call('POST', '/user', { json: body }).then(function (r) {
      if (!r.ok) { A.fail(form, '가입', r); return; }
      form.reset();
      A.say(form, String((r.data && r.data.username) || body.username) + ' 계정을 만들었습니다. 이제 로그인하세요.', 'ok');
    });
  }

  function signedOut(message) {
    A.session.clear();
    showUser(null);
    var f = $('#login-form');
    if (f) A.say(f, message, 'ok');
  }

  function sessionAction(form, data, submitter) {
    var username = state.user && state.user.username;
    if (!username) return;
    if (submitter && submitter.value === 'delete') {
      /* 탈퇴하면 서버가 그 토큰도 함께 끝낸다. 따로 로그아웃하지 않는다. */
      return A.call('DELETE', '/user/' + encodeURIComponent(username)).then(function (r) {
        if (!r.ok) { A.fail(form, '탈퇴', r); return; }
        signedOut(username + ' 계정을 지웠습니다.');
      });
    }
    return A.call('GET', '/user/logout').then(function (r) {
      if (!r.ok && r.status !== 401) { A.fail(form, '로그아웃', r); return; }
      signedOut('로그아웃했습니다.');
    });
  }

  function updateProfile(form, data) {
    var u = state.user;
    if (!u) return;
    var body = {
      id: u.id, username: u.username, userStatus: u.userStatus,
      lastName: String(data.get('lastName')).trim(),
      firstName: String(data.get('firstName')).trim(),
      email: String(data.get('email')).trim(),
      phone: String(data.get('phone')).trim()
    };
    return A.call('PUT', '/user/' + encodeURIComponent(u.username), { json: body }).then(function (r) {
      if (!r.ok) { A.fail(form, '내 정보 수정', r); return; }
      return loadUser(u.username).then(function (g) {
        if (g.ok) A.say(form, '내 정보를 고쳤습니다.', 'ok'); else A.fail(form, '내 정보 보기', g);
      });
    });
  }

  /* ---------------------------------------------------------------- 시작 */
  function init() {
    var filter = $('#pets-form');
    A.onSubmit(filter, function (data) { return findPets(filter, String(data.get('status')), String(data.get('tags'))); });

    var pager = $('[data-pets-pager]');
    if (pager) pager.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      state.page += b.hasAttribute('data-pets-next') ? 1 : -1;
      renderPets();
    });

    var pets = $('#pets');
    if (pets) pets.addEventListener('click', function (e) {
      var a = e.target.closest('a[data-pet-id]');
      if (a) selectPet(a.dataset.petId);
    });

    var refresh = $('[data-inventory-refresh]');
    if (refresh) refresh.addEventListener('click', function () { loadInventory(); });

    var order = $('#order-form');
    if (order) {
      var ship = order.elements.shipDate;
      if (ship && !ship.value) {
        var d = new Date(Date.now() + 3 * 86400000);
        ship.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      }
      A.onSubmit(order, function (data) { return placeOrder(order, data); });
    }
    var lookup = $('#lookup-form');
    A.onSubmit(lookup, function (data, submitter) { return lookupOrder(lookup, data, submitter); });

    var loginForm = $('#login-form');
    A.onSubmit(loginForm, function (data) { return login(loginForm, data); });
    var signupForm = $('#signup-form');
    A.onSubmit(signupForm, function (data) { return signup(signupForm, data); });
    var sessionForm = $('#session-form');
    A.onSubmit(sessionForm, function (data, submitter) { return sessionAction(sessionForm, data, submitter); });
    var profileForm = $('#profile-form');
    A.onSubmit(profileForm, function (data) { return updateProfile(profileForm, data); });

    document.addEventListener('petstore:signedout', function () { showUser(null); });

    /* 첫 호출 하나로 API 가 있는지 본다. 없으면 HTML 의 초기 진열을 그대로 둔다. */
    loadInventory(true).then(function (up) {
      if (!up) return;
      if (filter) findPets(filter, '', '');
      var saved = A.session.user();
      if (saved && A.session.token()) loadUser(saved);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
