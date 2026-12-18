/* 매장 관리 화면(manage.html): 펫 등록과 전체 수정, 이름·상태 빠른 변경, 사진 올리기, 삭제, 직원 계정 일괄 생성. */
(function () {
  'use strict';
  var A = window.PetApi;
  if (!A) return;
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var CATEGORY_ID = { Dogs: 1, Cats: 2, Birds: 3, Rabbits: 4, Fish: 5 };
  var UPLOADED = '/photos/uploaded.jpg';
  var loaded = null;   // 전체 수정 폼에 불러온 펫

  function petBody(data) {
    var category = String(data.get('category') || '');
    var tags = String(data.get('tags') || '').split(/[,\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
    var body = {
      name: String(data.get('name')).trim(),
      tags: tags.map(function (t) { return { name: t }; }),
      status: String(data.get('status') || 'available')
    };
    if (category) body.category = { id: CATEGORY_ID[category], name: category };
    return body;
  }
  function line(pet) {
    return pet.id + '번 ' + String(pet.name) + ' (' + A.categoryOf(pet) + ', ' + A.statusOf(pet) + ')';
  }
  function useId(id) {
    ['#update-id', '#quick-id', '#photo-id', '#remove-id'].forEach(function (s) { var f = $(s); if (f && !f.value) f.value = String(id); });
  }

  /* POST /pet */
  function addPet(form, data) {
    var body = petBody(data);
    body.photoUrls = [UPLOADED];
    return A.call('POST', '/pet', { json: body }).then(function (r) {
      if (!r.ok) { A.fail(form, '등록', r); return; }
      form.reset();
      A.say(form, '진열에 올렸습니다: ' + line(r.data), 'ok');
      useId(r.data.id);
    });
  }

  /* GET /pet/{petId}: 전체 수정 폼에 지금 값을 채운다 */
  function loadPet(form) {
    var id = String(form.elements.id.value).trim();
    if (!/^[0-9]+$/.test(id)) { A.say(form, '불러올 진열 번호를 숫자로 적어 주세요.', 'error'); form.elements.id.focus(); return; }
    return A.call('GET', '/pet/' + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { A.fail(form, '불러오기', r); return; }
      loaded = r.data;
      form.elements.name.value = String(loaded.name || '');
      form.elements.category.value = loaded.category && CATEGORY_ID[loaded.category.name] ? loaded.category.name : '';
      form.elements.tags.value = A.tagsOf(loaded).join(', ');
      form.elements.status.value = loaded.status || 'available';
      A.say(form, '불러왔습니다: ' + line(loaded) + '. 고칠 칸을 바꾼 뒤 전체 수정을 누르세요.', 'ok');
    });
  }

  /* PUT /pet */
  function updatePet(form, data) {
    var id = String(data.get('id')).trim();
    var body = petBody(data);
    body.id = Number(id);
    body.photoUrls = loaded && String(loaded.id) === id && Array.isArray(loaded.photoUrls) ? loaded.photoUrls : [UPLOADED];
    return A.call('PUT', '/pet', { json: body }).then(function (r) {
      if (!r.ok) { A.fail(form, '전체 수정', r); return; }
      loaded = r.data;
      A.say(form, '고쳤습니다: ' + line(r.data), 'ok');
    });
  }

  /* POST /pet/{petId}?name=&status= */
  function quickChange(form, data) {
    var id = String(data.get('id')).trim();
    return A.call('POST', '/pet/' + encodeURIComponent(id), { query: { name: String(data.get('name')).trim(), status: String(data.get('status')) } }).then(function (r) {
      if (!r.ok) { A.fail(form, '빠른 변경', r); return; }
      A.say(form, '바꿨습니다: ' + line(r.data), 'ok');
    });
  }

  /* POST /pet/{petId}/uploadImage (application/octet-stream) */
  function uploadPhoto(form, data) {
    var id = String(data.get('id')).trim();
    var file = form.elements.file.files[0];
    if (!file) { A.say(form, '올릴 사진 파일을 골라 주세요.', 'error'); return; }
    return A.call('POST', '/pet/' + encodeURIComponent(id) + '/uploadImage', {
      query: { additionalMetadata: String(data.get('note')).trim() },
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file
    }).then(function (r) {
      if (!r.ok) { A.fail(form, '사진 올리기', r); return; }
      A.say(form, id + '번 아이에게 사진을 올렸습니다. ' + String((r.data && r.data.message) || ''), 'ok');
    });
  }

  /* DELETE /pet/{petId} */
  function removePet(form, data) {
    var id = String(data.get('id')).trim();
    var key = String(data.get('apiKey')).trim();
    return A.call('DELETE', '/pet/' + encodeURIComponent(id), key ? { headers: { api_key: key } } : {}).then(function (r) {
      if (!r.ok) { A.fail(form, '삭제', r); return; }
      form.reset();
      A.say(form, id + '번 아이를 진열에서 내렸습니다.', 'ok');
    });
  }

  /* POST /user/createWithList */
  function addStaff(form, data) {
    var password = String(data.get('password'));
    var users = [];
    var bad = '';
    String(data.get('list')).split(/\n+/).forEach(function (row) {
      var parts = row.split(',').map(function (p) { return p.trim(); });
      if (!parts[0]) return;
      if (!/^[A-Za-z0-9._-]{1,40}$/.test(parts[0])) { bad = parts[0]; return; }
      users.push({ username: parts[0], email: parts[1] || '', password: password, userStatus: 1 });
    });
    if (bad) { A.say(form, '아이디 "' + bad + '"는 영문, 숫자, 점, 밑줄, 붙임표만 쓸 수 있습니다.', 'error'); return; }
    if (!users.length) { A.say(form, '한 줄에 한 명씩 아이디를 적어 주세요.', 'error'); return; }
    return A.call('POST', '/user/createWithList', { json: users }).then(function (r) {
      if (!r.ok) { A.fail(form, '계정 만들기', r); return; }
      form.elements.list.value = '';
      A.say(form, '계정 ' + users.length + '개를 만들었습니다. 마지막 계정은 ' + String((r.data && r.data.username) || '') + '입니다.', 'ok');
    });
  }

  /* 로그인 상태: POST /user/login 으로 받은 JWT 를 api.js 가 이후 호출에 붙인다. */
  function showSignedIn() {
    var user = A.session.token() ? A.session.user() : null;
    document.querySelectorAll('[data-signin="out"]').forEach(function (n) { n.hidden = !!user; });
    document.querySelectorAll('[data-signin="in"]').forEach(function (n) { n.hidden = !user; });
    var name = $('[data-signin-user]');
    if (name) name.textContent = user || '';
  }
  function staffLogin(form, data) {
    var username = String(data.get('username')).trim();
    return A.call('POST', '/user/login', { json: { username: username, password: String(data.get('password')) } }).then(function (r) {
      if (!r.ok || !r.data || !r.data.token) { A.fail(form, '로그인', r); return; }
      A.session.save(String(r.data.token), username);
      form.reset();
      A.say(form, '', null);
      showSignedIn();
    });
  }
  function staffLogout(form) {
    return A.call('GET', '/user/logout').then(function (r) {
      if (!r.ok && r.status !== 401) { A.fail(form, '로그아웃', r); return; }
      A.session.clear();
      showSignedIn();
      A.say($('#staff-login-form'), '로그아웃했습니다.', 'ok');
    });
  }

  function init() {
    var signin = $('#staff-login-form'); A.onSubmit(signin, function (d) { return staffLogin(signin, d); });
    var signout = $('#staff-logout-form'); A.onSubmit(signout, function () { return staffLogout(signout); });
    document.addEventListener('petstore:signedout', showSignedIn);
    showSignedIn();
    var add = $('#add-form'); A.onSubmit(add, function (d) { return addPet(add, d); });
    var update = $('#update-form'); A.onSubmit(update, function (d) { return updatePet(update, d); });
    var load = $('#update-load'); if (load && update) load.addEventListener('click', function () { loadPet(update); });
    var quick = $('#quick-form'); A.onSubmit(quick, function (d) { return quickChange(quick, d); });
    var photo = $('#photo-form'); A.onSubmit(photo, function (d) { return uploadPhoto(photo, d); });
    var remove = $('#remove-form'); A.onSubmit(remove, function (d) { return removePet(remove, d); });
    var staff = $('#staff-form'); A.onSubmit(staff, function (d) { return addStaff(staff, d); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
