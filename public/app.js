// ClaimMate front end: switches screens and talks to the server (/api/...).
// The driver answers 2 questions and adds photos. The agents do the rest.
(function () {
  'use strict';

  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  var state = { caseFile: null, scene: null, answers: {}, qStep: 0, poll: null, dirty: false };

  var QUESTIONS = [
    { key: 'anyoneHurt', title: 'Is anyone hurt?', helper: 'If anyone is injured, call emergency services first.' },
    { key: 'atScene', title: 'Are you still at the accident scene?', helper: 'If yes, the Scene Agent will tell you what to do right now.' },
  ];

  var DOC_LABEL = {
    driver_licence: 'Licence', number_plate: 'Number plate', police_report: 'Police report',
    insurance_disc: 'Insurance', damage: 'Damage', scene: 'Scene', quotation: 'Quotation', other: 'Not needed',
  };

  // Fields on the review screen: [path, label]
  var PACK_GROUPS = [
    ['When and where', [['scene.date', 'Date'], ['scene.time', 'Time'], ['scene.location', 'Place']]],
    ['You', [['me.name', 'Full name'], ['me.licenceNumber', 'Licence number'], ['me.plate', 'Number plate'], ['me.car', 'Car'], ['me.insurer', 'Insurer'], ['me.policyNumber', 'Policy number']]],
    ['The other driver', [['otherDriver.name', 'Full name'], ['otherDriver.licenceNumber', 'Licence number'], ['otherDriver.plate', 'Number plate'], ['otherDriver.car', 'Car'], ['otherDriver.insurer', 'Insurer'], ['otherDriver.phone', 'Phone number']]],
    ['Police', [['police.reportNumber', 'Report number (RRB / TAB)'], ['police.station', 'Police station'], ['police.chargedDriver', 'Driver charged']]],
  ];

  // ---------- helpers ----------
  function get(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(name, cls) {
    var s = el('span', 'material-symbols-outlined ' + (cls || ''), name);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.add('hidden'); }, 4000);
  }
  function remember(id) { try { localStorage.setItem('cm-case', id); } catch (e) {} }
  function remembered() { try { return localStorage.getItem('cm-case'); } catch (e) { return null; } }
  function caseUrl(extra) { return '/api/cases/' + encodeURIComponent(state.caseFile.caseId) + (extra || ''); }

  async function api(method, url, body, isForm) {
    var opts = { method: method, headers: {} };
    if (body && !isForm) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    if (isForm) opts.body = body;
    var res = await fetch(url, opts);
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(data.error || 'Something went wrong, please try again.');
    return data;
  }

  function missingItems(c) {
    return (c.checklist || []).filter(function (i) { return !i.done; }).map(function (i) { return i.item; });
  }
  function shortDate(iso) {
    try { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (e) { return ''; }
  }

  // ---------- intro video ----------
  function playIntro(force) {
    var seen = false;
    try { seen = sessionStorage.getItem('cm-intro') === '1'; } catch (e) {}
    if (seen && !force) return;
    var box = $('#intro');
    var video = $('#intro-video');
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      try { sessionStorage.setItem('cm-intro', '1'); } catch (e) {}
      box.classList.add('fade');
      setTimeout(function () { box.classList.add('hidden'); box.classList.remove('fade'); video.pause(); }, 500);
    }
    video.onended = finish;
    video.onerror = function () { box.classList.add('hidden'); }; // no intro.mp4 yet: skip silently
    $('#intro-skip').onclick = finish;
    var soundBtn = $('#intro-sound');
    soundBtn.onclick = function () { video.muted = false; soundBtn.classList.add('hidden'); };
    video.src = '/intro.mp4';
    video.currentTime = 0;
    box.classList.remove('hidden');
    // Replay button = the person tapped, so the browser allows sound. First visit starts muted.
    video.muted = !force;
    soundBtn.classList.toggle('hidden', !!force);
    var p = video.play();
    if (p && p.catch) p.catch(function () {
      if (!video.muted) { video.muted = true; soundBtn.classList.remove('hidden'); video.play().catch(finish); }
      else finish();
    });
    setTimeout(finish, 15000); // safety net
  }

  // ---------- screens ----------
  function show(name) {
    if (name !== 'agents') stopPolling();
    $$('.screen').forEach(function (s) { s.classList.toggle('hidden', s.dataset.screen !== name); });
    $('#bottom-nav').classList.toggle('hidden', !(name === 'home' || name === 'help'));
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.nav === name); });
    window.scrollTo(0, 0);
    if (name === 'home') loadHome();
    if (name === 'photos') renderPhotos();
    if (name === 'agents') { renderAgents(); startPolling(); }
    if (name === 'review') renderReview();
    placeTowReminder(name);
    if (name === 'scene') $('#tow-card').classList.toggle('hidden', towDone());
  }

  function needCase(next) {
    if (state.caseFile) return show(next);
    toast('Start a claim first.');
    show('home');
  }

  // ---------- HOME ----------
  async function loadHome() {
    var h = new Date().getHours();
    $('#greeting-time').textContent = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    var list = $('#claims-list');
    list.innerHTML = '';
    var cases = [];
    try { cases = await api('GET', '/api/cases'); } catch (e) { cases = []; }

    var named = cases.find(function (c) { return c.me && c.me.name; });
    var first = named ? named.me.name.split(/\s+/).filter(function (w) { return w && w !== w.toUpperCase(); })[0] || named.me.name.split(' ')[0] : '';
    $('#greeting-name').textContent = first ? 'Hi, ' + first : 'Hi there';

    if (!cases.length) list.appendChild(el('p', 'text-body-md text-dark-on-surface-variant', 'No claims yet. Your claims will show here.'));
    cases.slice(0, 6).forEach(function (c) {
      var b = el('button', 'w-full p-gutter-lg rounded-lg glass glass-hover flex items-center justify-between gap-gutter-md text-left');
      b.type = 'button';
      var left = el('span', 'flex flex-col gap-gutter-xs min-w-0');
      var place = (c.scene && c.scene.location ? c.scene.location.split(',')[0] : '') || ((c.photos || []).length + ' photos');
      left.appendChild(el('span', 'font-title text-title-md truncate', c.caseId.slice(-4) + ' · ' + place));
      var miss = missingItems(c).length;
      left.appendChild(el('span', 'text-body-md text-dark-on-surface-variant', shortDate(c.createdAt) + (c.status === 'in_progress' ? ' · ' + miss + ' missing' : '')));
      var label = c.status === 'sent' ? 'Sent' : c.status === 'ready' ? 'Ready' : 'In progress';
      var cls = c.status === 'sent' ? 'badge badge-sent' : c.status === 'ready' ? 'badge badge-ready' : 'badge badge-progress';
      b.appendChild(left);
      b.appendChild(el('span', cls, label));
      b.addEventListener('click', function () { openCase(c.caseId); });
      list.appendChild(b);
    });
  }

  async function openCase(id) {
    try {
      state.caseFile = await api('GET', '/api/cases/' + encodeURIComponent(id));
      remember(id);
      var c = state.caseFile;
      if (c.agentStatus === 'running') show('agents');
      else if (!(c.activity || []).length) show('photos');
      else show('review');
    } catch (e) { toast(e.message); }
  }

  // ---------- QUESTIONS ----------
  function startQuestions() {
    state.answers = {};
    state.qStep = 0;
    renderQuestion();
    show('questions');
  }

  function renderQuestion() {
    var q = QUESTIONS[state.qStep];
    $('#q-counter').textContent = 'Question ' + (state.qStep + 1) + ' of ' + QUESTIONS.length;
    $('#q-title').textContent = q.title;
    $('#q-helper').textContent = q.helper;
  }

  async function answer(yes) {
    var q = QUESTIONS[state.qStep];
    state.answers[q.key] = yes;
    if (q.key === 'anyoneHurt' && yes) $('#emergency-sheet').classList.remove('hidden');
    if (state.qStep < QUESTIONS.length - 1) { state.qStep += 1; renderQuestion(); return; }

    $('#q-busy').classList.remove('hidden');
    $$('[data-answer]').forEach(function (b) { b.disabled = true; });
    try {
      var data = await api('POST', '/api/cases', { anyoneHurt: !!state.answers.anyoneHurt, atScene: !!state.answers.atScene });
      state.caseFile = data.case;
      state.scene = data.scene;
      remember(data.case.caseId);
      if (data.scene) { renderScene(); show('scene'); } else show('photos');
    } catch (e) {
      toast(e.message);
    } finally {
      $('#q-busy').classList.add('hidden');
      $$('[data-answer]').forEach(function (b) { b.disabled = false; });
    }
  }

  // ---------- SCENE ----------
  function renderScene() {
    var sc = state.scene || {};
    $('#scene-emergency').classList.toggle('hidden', !sc.emergency);
    var warn = $('#scene-warnings');
    warn.innerHTML = '';
    (sc.warnings || []).forEach(function (w) {
      var box = el('div', 'p-gutter-lg rounded-lg bg-[#FF8A3D] text-[#092742] flex items-start gap-gutter-md');
      box.appendChild(icon('warning', 'text-title-lg shrink-0'));
      box.appendChild(el('p', 'font-title text-title-md text-pretty', w));
      warn.appendChild(box);
    });
    var ol = $('#scene-steps');
    ol.innerHTML = '';
    (sc.steps || []).forEach(function (step, i) {
      var li = el('li', 'p-gutter-lg rounded-lg glass flex items-start gap-gutter-md');
      li.appendChild(el('span', 'inline-flex items-center justify-center shrink-0 w-7 h-7 rounded-full bg-dark-primary text-dark-on-primary font-label text-label-sm', String(i + 1)));
      li.appendChild(el('span', 'text-body-lg', step));
      ol.appendChild(li);
    });
    var ph = $('#scene-photos');
    ph.innerHTML = '';
    (sc.photosToTake || []).forEach(function (p) {
      var row = el('div', 'flex items-center gap-gutter-md');
      row.appendChild(icon('photo_camera', 'text-dark-primary'));
      row.appendChild(el('span', 'text-body-lg', p));
      ph.appendChild(row);
    });
  }

  // ---------- PHOTOS ----------
  function renderPhotos() {
    var c = state.caseFile;
    if (!c) return;
    var photos = c.photos || [];
    var wrap = $('#thumbs');
    wrap.innerHTML = '';
    $('#thumbs-title').textContent = photos.length ? photos.length + ' photo' + (photos.length === 1 ? '' : 's') + ' added' : 'No photos yet';
    photos.forEach(function (p) {
      var t = el('div', 'thumb');
      var img = el('img');
      img.src = p.url;
      img.alt = 'Photo ' + p.no;
      img.loading = 'lazy';
      t.appendChild(img);
      t.appendChild(el('span', 'num', String(p.no)));
      var label = p.status === 'waiting' ? 'New' : p.status === 'reading' ? 'Reading…' : p.status === 'error' ? 'Try again' : (DOC_LABEL[p.docType] || 'Read') + (p.status === 'unclear' ? ' ?' : '');
      t.appendChild(el('span', 'tag ' + p.status, label));
      if (p.problem) t.title = p.problem;
      var x = el('button', 'remove');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove photo ' + p.no);
      x.textContent = '✕';
      x.addEventListener('click', function () { removePhoto(p); });
      t.appendChild(x);
      wrap.appendChild(t);
    });
    // While the Document Agent reads photos in the background, check every 2 seconds so the tags update.
    var reading = photos.filter(function (p) { return p.status === 'waiting' || p.status === 'reading'; }).length;
    if (reading && photos.length) {
      $('#thumbs-title').textContent = photos.length + ' photo' + (photos.length === 1 ? '' : 's') + ' added · the Document Agent is reading them now. You can keep adding more.';
      if (!state.photoPoll) state.photoPoll = setTimeout(async function () {
        state.photoPoll = null;
        if ($('[data-screen="photos"]').classList.contains('hidden')) return;
        try { state.caseFile = await api('GET', caseUrl()); } catch (e) {}
        renderPhotos();
      }, 2000);
    }
    var waiting = photos.some(function (p) { return p.status === 'waiting' || p.status === 'error'; });
    var btn = $('#run-btn');
    btn.disabled = !photos.length;
    btn.lastChild.textContent = waiting || !(c.activity || []).length ? 'Let the agents work' : 'Run the agents again';
    $('#assessment-toggle').checked = !!c.insurerAssessment;
    if (document.activeElement !== $('#note')) $('#note').value = (c.scene && c.scene.whatHappened) || '';
  }

  // Big phone photos are shrunk in the browser before upload, so any size works
  // and uploads are faster on mobile data. Text on licences stays readable.
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('cannot read image')); };
      img.src = url;
    });
  }
  function toJpeg(img, maxSide, quality) {
    return new Promise(function (resolve) {
      var scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) { resolve(b); }, 'image/jpeg', quality);
    });
  }
  async function shrinkPhoto(file) {
    var LIMIT = 4 * 1024 * 1024; // aim well under the server limit
    if (file.size <= LIMIT && /jpe?g|png|webp/i.test(file.type) && file.size <= 1.5 * 1024 * 1024) return file;
    try {
      var img = await loadImage(file);
      var tries = [[2000, 0.85], [1600, 0.75], [1280, 0.7]];
      for (var i = 0; i < tries.length; i++) {
        var blob = await toJpeg(img, tries[i][0], tries[i][1]);
        if (blob && blob.size <= LIMIT) {
          var name = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
          return new File([blob], name, { type: 'image/jpeg' });
        }
      }
    } catch (e) { /* browser can't read this format; send the original if it fits */ }
    return file.size <= 8 * 1024 * 1024 ? file : null;
  }

  async function removePhoto(p) {
    try {
      state.caseFile = await api('DELETE', caseUrl('/photos/' + p.id));
      renderPhotos();
      toast('Photo ' + p.no + ' removed');
    } catch (e) {
      toast(e.message || 'Could not remove the photo.');
    }
  }

  async function uploadPhotos(fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || ''); });
    if (!files.length) { toast('Choose photos (image files).'); return; }
    files = files.slice(0, 15);
    $('#upload-busy').classList.remove('hidden');
    var shrunk = [];
    for (var k = 0; k < files.length; k++) shrunk.push(await shrinkPhoto(files[k]));
    var skipped = shrunk.filter(function (f) { return !f; }).length;
    files = shrunk.filter(Boolean);
    if (skipped) toast(skipped + ' photo(s) could not be read. Try taking a screenshot of them and adding that instead.');
    if (!files.length) { $('#upload-busy').classList.add('hidden'); return; }
    try {
      var form = new FormData();
      files.forEach(function (f) { form.append('photos', f); });
      var res = await api('POST', caseUrl('/photos'), form, true);
      var dup = res.duplicatesSkipped || 0;
      delete res.duplicatesSkipped;
      state.caseFile = res;
      renderPhotos();
      var added = files.length - dup;
      if (!added) toast(dup === 1 ? 'That photo is already added.' : 'These photos are already added.');
      else toast(added + ' photo' + (added === 1 ? '' : 's') + ' added' + (dup ? ' · ' + dup + ' already there, skipped' : ''));
    } catch (e) {
      toast(e.message);
    } finally {
      $('#upload-busy').classList.add('hidden');
    }
  }

  // Judges and testers: fetch the FAKE sample photos from the server and add them like any other photos.
  async function useSamples() {
    var btn = $('#use-samples');
    btn.disabled = true;
    try {
      var urls = await api('GET', '/api/samples');
      if (!urls || !urls.length) { toast('No sample photos found.'); return; }
      var files = [];
      for (var i = 0; i < urls.length; i++) {
        var r = await fetch(urls[i]);
        if (!r.ok) continue;
        var blob = await r.blob();
        var name = decodeURIComponent(urls[i].split('/').pop());
        files.push(new File([blob], name, { type: blob.type || 'image/jpeg' }));
      }
      await uploadPhotos(files);
    } catch (e) {
      toast(e.message || 'Could not load the sample photos.');
    } finally {
      btn.disabled = false;
    }
  }

  async function runAgents() {
    var btn = $('#run-btn');
    btn.disabled = true;
    try {
      var note = $('#note').value.trim();
      var edits = { insurerAssessment: $('#assessment-toggle').checked };
      if (note !== ((state.caseFile.scene && state.caseFile.scene.whatHappened) || '')) edits['scene.whatHappened'] = note;
      await api('PATCH', caseUrl(), edits);
      state.caseFile = await api('POST', caseUrl('/run'));
      show('agents');
    } catch (e) {
      toast(e.message);
      btn.disabled = false;
    }
  }

  // ---------- AGENTS AT WORK ----------
  function startPolling() {
    stopPolling();
    state.poll = setInterval(async function () {
      try {
        state.caseFile = await api('GET', caseUrl());
        renderAgents();
        if (state.caseFile.agentStatus !== 'running') stopPolling();
      } catch (e) { /* try again next tick */ }
    }, 1200);
  }
  function stopPolling() { if (state.poll) { clearInterval(state.poll); state.poll = null; } }

  function renderAgents() {
    var c = state.caseFile;
    if (!c) return;
    var all = c.activity || [];
    // Show only the latest run.
    var start = 0;
    for (var i = all.length - 1; i >= 0; i--) { if (all[i].agent === 'Orchestrator' && /^Starting run/.test(all[i].text)) { start = i; break; } }
    var running = c.agentStatus === 'running';
    // Hide "Looking at…" lines once the agent has moved on, so the list stays short.
    var items = all.slice(start).filter(function (a, idx, arr) { return a.kind !== 'busy' || (running && idx === arr.length - 1); });

    var feed = $('#feed');
    var sig = start + ':' + all.length + ':' + running;
    if (feed.dataset.sig !== sig) {
      feed.innerHTML = '';
      feed.dataset.sig = sig;
      items.forEach(function (a, idx) {
        var latest = idx === items.length - 1;
        var li = el('li', 'feed-item ' + (a.kind || ''));
        if (a.kind === 'busy' && latest && running) li.appendChild(el('span', 'spinner mt-0.5'));
        else li.appendChild(icon(a.kind === 'warn' ? 'error' : a.kind === 'error' ? 'cancel' : a.kind === 'busy' ? 'more_horiz' : 'check_circle',
          'text-title-lg shrink-0 ' + (a.kind === 'warn' ? 'text-[#FF8A3D]' : a.kind === 'error' ? 'text-[#FF4D5E]' : 'text-dark-primary')));
        var body = el('div', 'flex flex-col gap-gutter-xs min-w-0');
        body.appendChild(el('span', 'who', a.agent));
        body.appendChild(el('span', 'text-body-md text-pretty', a.text));
        li.appendChild(body);
        feed.appendChild(li);
      });
      if (running && feed.lastChild) feed.lastChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    var current = running ? (items.slice().reverse().find(function (a) { return a.agent !== 'Orchestrator'; }) || {}).agent : null;
    var seen = {};
    items.forEach(function (a) { seen[a.agent] = true; });
    $$('.agent-chip').forEach(function (chip) {
      var name = chip.dataset.agent;
      chip.classList.toggle('working', name === current);
      chip.classList.toggle('done', !!seen[name] && name !== current);
    });

    $('#agents-sub').textContent = running
      ? 'Step 3 of 4 · You can relax. Watch what each agent is doing.'
      : c.agentStatus === 'error' ? 'Step 3 of 4 · Something went wrong. Go back and run the agents again.'
      : 'Step 3 of 4 · The agents have finished.';
    $('#to-review').disabled = running;
  }

  // ---------- REVIEW ----------
  function selectType(type) {
    $$('[data-claimtype]').forEach(function (b) {
      var on = b.dataset.claimtype === type;
      b.classList.toggle('selected', on);
      b.querySelector('.material-symbols-outlined').textContent = on ? 'check_circle' : 'radio_button_unchecked';
    });
  }

  function renderReview() {
    var c = state.caseFile;
    if (!c) return;
    state.dirty = false;
    $('#save-btn').classList.add('hidden');
    $('#sent-banner').classList.toggle('hidden', c.status !== 'sent');
    if (c.status === 'sent') $('#sent-text').textContent = 'Approved by you on ' + new Date(c.sentAt).toLocaleString('en-GB') + '. Demo only: nothing was sent to a real insurer.';
    $('#pack-id').textContent = c.caseId;
    selectType(c.claimType || 'own_insurer');

    var missing = missingItems(c);
    var badge = $('#pack-badge');
    badge.innerHTML = '';
    if (c.status === 'sent') { badge.className = 'badge badge-sent'; badge.textContent = 'Sent'; }
    else if (!missing.length) { badge.className = 'badge badge-ready'; badge.appendChild(icon('check_circle', 'text-[14px]')); badge.appendChild(document.createTextNode('Ready')); }
    else { badge.className = 'badge badge-progress'; badge.textContent = missing.length + ' missing'; }

    // Missing items + follow-up messages drafted by the Claim Agent
    $('#missing-wrap').classList.toggle('hidden', !missing.length);
    $('#missing-text').textContent = 'Still missing: ' + missing.join(', ') + '.';
    var fu = $('#followups');
    fu.innerHTML = '';
    (missing.length ? (c.followUps || []) : []).forEach(function (f) {
      // Something only the driver can do (e.g. take damage photos): show a to-do, not a message to yourself.
      if (/^(you|me|driver)$/i.test(String(f.to || '').trim())) {
        var todo = el('div', 'p-gutter-lg rounded-lg glass flex flex-col gap-gutter-sm');
        todo.appendChild(el('span', 'font-label text-label-sm text-dark-primary', 'Your to-do · ' + f.why));
        var isDamage = /damage/i.test(f.why || '');
        todo.appendChild(el('p', 'text-body-md', isDamage
          ? 'Take 4 or more clear photos of the damage: from the front, the back, each side, and close-ups of every dent or scratch. Then add them here.'
          : 'Add a photo of this to your claim: ' + f.why + '.'));
        var add = el('button', 'btn-small');
        add.type = 'button';
        add.appendChild(icon('add_photo_alternate'));
        add.appendChild(document.createTextNode('Add photos'));
        add.addEventListener('click', function () { show('photos'); });
        todo.appendChild(add);
        fu.appendChild(todo);
        return;
      }
      var card = el('div', 'p-gutter-lg rounded-lg glass flex flex-col gap-gutter-sm');
      card.appendChild(el('span', 'font-label text-label-sm text-dark-primary', 'Message to: ' + f.to + ' · for ' + f.why));
      card.appendChild(el('p', 'text-body-md', f.message));
      var row = el('div', 'flex gap-gutter-sm flex-wrap');
      var copy = el('button', 'btn-small');
      copy.type = 'button';
      copy.appendChild(icon('content_copy'));
      copy.appendChild(document.createTextNode('Copy'));
      copy.addEventListener('click', function () {
        (navigator.clipboard ? navigator.clipboard.writeText(f.message) : Promise.reject()).then(function () { toast('Copied'); }, function () { toast('Select the text and copy it.'); });
      });
      var wa = el('a', 'btn-small');
      wa.href = 'https://wa.me/?text=' + encodeURIComponent(f.message);
      wa.target = '_blank';
      wa.rel = 'noopener';
      wa.appendChild(icon('chat'));
      wa.appendChild(document.createTextNode('WhatsApp'));
      row.appendChild(copy);
      row.appendChild(wa);
      card.appendChild(row);
      fu.appendChild(card);
    });

    // Decisions
    var d = c.decisions || {};
    var dl = $('#decision-list');
    dl.innerHTML = '';
    var addDecision = function (iconName, text, warn) {
      if (!text) return;
      var row = el('div', 'flex items-start gap-gutter-sm');
      row.appendChild(icon(iconName, 'shrink-0 ' + (warn ? 'text-[#FF8A3D]' : 'text-dark-primary')));
      row.appendChild(el('span', '', text));
      dl.appendChild(row);
    };
    addDecision('gavel', d.claimTypeReason);
    addDecision('request_quote', d.quoteSummary);
    (d.issues || []).forEach(function (i) { addDecision('error', i, true); });
    var reads = (c.photos || []).filter(function (p) { return p.status === 'read'; }).length;
    addDecision('document_scanner', reads + ' of ' + (c.photos || []).length + ' photos read and filed automatically.');
    $('#decisions').classList.toggle('hidden', !dl.childElementCount);

    renderConnections(c);

    // Editable fields
    var wrap = $('#pack-fields');
    wrap.innerHTML = '';
    PACK_GROUPS.forEach(function (g) {
      var sec = el('section', 'flex flex-col gap-gutter-sm');
      sec.appendChild(el('h3', 'font-title text-title-md', g[0]));
      var grid = el('div', 'grid grid-cols-2 gap-gutter-sm');
      g[1].forEach(function (f) {
        var lab = el('label', 'flex flex-col gap-gutter-xs' + (f[0] === 'scene.location' || f[0].indexOf('.name') > 0 ? ' col-span-2' : ''));
        lab.appendChild(el('span', 'font-label text-label-sm text-dark-on-surface-variant', f[1]));
        var inp = el('input', 'field');
        inp.type = 'text';
        inp.dataset.path = f[0];
        inp.value = get(c, f[0]) || '';
        inp.placeholder = 'Not found';
        lab.appendChild(inp);
        grid.appendChild(lab);
      });
      sec.appendChild(grid);
      wrap.appendChild(sec);
    });
    $('#f-description').value = c.description || '';

    var quotes = (c.quotations || []).map(function (q) { return (q.panelBeater || 'Panel beater') + (q.amount ? ' (' + q.amount + ')' : ''); });
    var chosen = d.chosenQuote ? ' · Recommended: ' + d.chosenQuote.panelBeater + ' ' + d.chosenQuote.amount : '';
    $('#pack-quotes').textContent = c.insurerAssessment ? 'Your insurer will assess the car.' : (quotes.length ? quotes.join('; ') + chosen : 'None yet');
    var dmg = (c.damage || []).map(function (x) { return x.summary; }).filter(Boolean);
    $('#pack-damage').textContent = dmg.length ? dmg.join(' ') : 'No damage photos yet';
    $('#pack-email').textContent = c.emailToInsurer || '';
    renderAttachments(c);

    var approve = $('#approve-btn');
    approve.disabled = !!missing.length || c.status === 'sent';
    approve.lastChild.textContent = c.status === 'sent' ? 'Sent' : missing.length ? 'Add the missing items to approve' : 'Approve and send to insurer';
  }

  // ---------- CONNECTIONS (Relate graph) ----------
  var GRAPH_COLORS = {
    Case: '#D2FA00', Person: '#7DD3FC', Vehicle: '#C4B5FD', Insurer: '#34D399',
    PoliceReport: '#FEFFFA', Station: '#94A3B8', PanelBeater: '#F9A8D4', Quote: '#FCD34D',
  };
  var GRAPH_NAMES = {
    Case: 'Claim', Person: 'Person', Vehicle: 'Car', Insurer: 'Insurer',
    PoliceReport: 'Police report', Station: 'Police station', PanelBeater: 'Panel beater', Quote: 'Quotation',
  };
  function svgEl(tag, attrs) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function shortLabel(t) { t = String(t || ''); return t.length > 18 ? t.slice(0, 17) + '…' : t; }

  // Simple picture: this claim in the middle, its direct links in a ring,
  // and anything further out (insurers, panel beaters, other claims) in an outer ring.
  function drawGraph(box, g) {
    box.innerHTML = '';
    var main = g.nodes.find(function (n) { return n.main; });
    if (!main) return;
    var W = 400, C = 200, R1 = 105, R2 = 175;
    var pos = {};
    pos[main.id] = { x: C, y: C };
    var near = {};
    g.links.forEach(function (l) {
      if (l.source === main.id) near[l.target] = true;
      if (l.target === main.id) near[l.source] = true;
    });
    var ring1 = g.nodes.filter(function (n) { return near[n.id]; });
    ring1.forEach(function (n, i) {
      var a = (i / ring1.length) * Math.PI * 2 - Math.PI / 2;
      pos[n.id] = { x: C + R1 * Math.cos(a), y: C + R1 * Math.sin(a), a: a };
    });
    var ring2 = g.nodes.filter(function (n) { return !pos[n.id]; });
    // Put each outer node near the inner nodes it is linked to, then spread them out.
    ring2.forEach(function (n) {
      var sx = 0, sy = 0, k = 0;
      g.links.forEach(function (l) {
        var other = l.source === n.id ? l.target : l.target === n.id ? l.source : null;
        if (other && pos[other] && other !== main.id) { sx += Math.cos(pos[other].a); sy += Math.sin(pos[other].a); k += 1; }
      });
      n._a = k ? Math.atan2(sy, sx) : 0;
    });
    ring2.sort(function (a, b) { return a._a - b._a; });
    var minGap = (Math.PI * 2) / Math.max(ring2.length, 1) * 0.8;
    for (var i = 1; i < ring2.length; i += 1) if (ring2[i]._a - ring2[i - 1]._a < minGap) ring2[i]._a = ring2[i - 1]._a + minGap;
    ring2.forEach(function (n) { pos[n.id] = { x: C + R2 * Math.cos(n._a), y: C + R2 * Math.sin(n._a) }; });

    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + W, role: 'img', 'aria-label': 'Graph of this claim and its connections' });
    g.links.forEach(function (l) {
      var a = pos[l.source], b = pos[l.target];
      if (!a || !b) return;
      var toCase = g.nodes.some(function (n) { return (n.id === l.source || n.id === l.target) && n.type === 'Case' && !n.main; });
      svg.appendChild(svgEl('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: toCase ? '#FF8A3D' : 'rgba(254,255,250,.28)', 'stroke-width': toCase ? 1.6 : 1, 'stroke-dasharray': toCase ? '4 3' : '' }));
    });
    g.nodes.forEach(function (n) {
      var p = pos[n.id];
      var r = n.main ? 16 : n.type === 'Case' ? 11 : 8;
      var grp = svgEl('g', {});
      var circle = svgEl('circle', { cx: p.x, cy: p.y, r: r, fill: GRAPH_COLORS[n.type] || '#FEFFFA', 'fill-opacity': n.type === 'Case' && !n.main ? 0.55 : 1, stroke: '#092742', 'stroke-width': 2 });
      var title = svgEl('title', {});
      title.textContent = (GRAPH_NAMES[n.type] || n.type) + ': ' + n.label + (n.demo ? ' (demo history)' : '');
      circle.appendChild(title);
      grp.appendChild(circle);
      var below = p.y >= C - 2;
      var anchor = p.x < 70 ? 'start' : p.x > W - 70 ? 'end' : 'middle';
      var tx = anchor === 'start' ? Math.max(4, p.x - r) : anchor === 'end' ? Math.min(W - 4, p.x + r) : p.x;
      var t = svgEl('text', { x: tx, y: below ? p.y + r + 11 : p.y - r - 5, 'text-anchor': anchor });
      t.textContent = shortLabel(n.main ? 'This claim' : n.label);
      grp.appendChild(t);
      svg.appendChild(grp);
    });
    box.appendChild(svg);
  }

  async function renderConnections(c) {
    var wrap = $('#connections');
    try {
      var g = await api('GET', caseUrl('/graph'));
      if (!g.on || !g.nodes.length || state.caseFile !== c) { wrap.classList.add('hidden'); return; }
      wrap.classList.remove('hidden');
      drawGraph($('#graph-box'), g);
      var legend = $('#graph-legend');
      legend.innerHTML = '';
      var types = {};
      g.nodes.forEach(function (n) { types[n.type] = true; });
      Object.keys(GRAPH_NAMES).filter(function (t) { return types[t]; }).forEach(function (t) {
        var s = el('span', '');
        var dot = el('i', '');
        dot.style.background = GRAPH_COLORS[t];
        s.appendChild(dot);
        s.appendChild(document.createTextNode(GRAPH_NAMES[t]));
        legend.appendChild(s);
      });
      if (g.nodes.some(function (n) { return n.demo; })) legend.appendChild(el('span', '', 'Orange dashed lines = links to other claims (DEMO-… claims are fake demo history)'));
      var list = $('#connection-list');
      list.innerHTML = '';
      (g.connections.length ? g.connections : [{ text: 'No links to other claims found. Every fact has a photo behind it.' }]).forEach(function (f) {
        var row = el('div', 'flex items-start gap-gutter-sm');
        row.appendChild(icon(f.warn ? 'error' : 'link', 'shrink-0 ' + (f.warn ? 'text-[#FF8A3D]' : 'text-dark-primary')));
        row.appendChild(el('span', '', f.text));
        list.appendChild(row);
      });
    } catch (e) {
      wrap.classList.add('hidden');
    }
  }

  function collectEdits() {
    var edits = {};
    $$('#pack [data-path]').forEach(function (inp) {
      var now = inp.value.trim();
      if (now !== String(get(state.caseFile, inp.dataset.path) || '').trim()) edits[inp.dataset.path] = now;
    });
    return edits;
  }

  async function saveEdits(quiet) {
    var edits = collectEdits();
    if (!Object.keys(edits).length) return true;
    try {
      state.caseFile = await api('PATCH', caseUrl(), edits);
      renderReview();
      if (!quiet) toast('Changes saved');
      return true;
    } catch (e) { toast(e.message); return false; }
  }

  async function changeType(type) {
    try {
      await saveEdits(true);
      state.caseFile = await api('PATCH', caseUrl(), { claimType: type });
      renderReview();
    } catch (e) { toast(e.message); }
  }

  async function approve() {
    if (!(await saveEdits(true))) return;
    try {
      var data = await api('POST', caseUrl('/approve'));
      state.caseFile = data.case;
      renderReview();
      toast('Approved and sent (demo)');
    } catch (e) { toast(e.message); }
  }

  async function rerun() {
    if (!(await saveEdits(true))) return;
    try {
      state.caseFile = await api('POST', caseUrl('/run'));
      show('agents');
    } catch (e) { toast(e.message); }
  }



  // ---------- CLAIM PACK PDF (summary + every photo attached automatically) ----------
  function photoLabel(p) {
    var f = p.fields || {};
    var key = f.reportNumber || f.name || f.plate || f.insurer || (f.panelBeater ? f.panelBeater + (f.amount ? ', ' + f.amount : '') : '') || f.summary || '';
    return 'Photo ' + p.no + ' · ' + (DOC_LABEL[p.docType] || 'Document') + (key ? ' — ' + key : '');
  }
  function attachablePhotos(c) {
    return (c.photos || []).filter(function (p) { return (p.status === 'read' || p.status === 'unclear') && p.docType && p.docType !== 'other'; });
  }
  function renderAttachments(c) {
    var wrap = $('#pack-attachments');
    wrap.innerHTML = '';
    var list = attachablePhotos(c);
    if (!list.length) { wrap.appendChild(el('p', 'text-body-md col-span-3', 'No photos yet')); return; }
    list.forEach(function (p) {
      var t = el('div', 'thumb');
      var img = el('img'); img.src = p.url; img.alt = photoLabel(p); img.loading = 'lazy';
      t.appendChild(img);
      t.appendChild(el('span', 'tag read', DOC_LABEL[p.docType] || 'Document'));
      t.title = photoLabel(p);
      wrap.appendChild(t);
    });
  }
  async function photoDataUrl(url) {
    var blob = await (await fetch(url)).blob();
    var img = await loadImage(blob);
    var jpg = await toJpeg(img, 1600, 0.8);
    var data = await new Promise(function (resolve) { var r = new FileReader(); r.onload = function () { resolve(r.result); }; r.readAsDataURL(jpg); });
    return { data: data, w: img.naturalWidth, h: img.naturalHeight };
  }
  function fieldValue(path) {
    var inp = document.querySelector('#pack [data-path="' + path + '"]');
    return inp ? inp.value.trim() : (get(state.caseFile, path) || '');
  }
  async function buildPdf() {
    if (!window.jspdf) throw new Error('PDF maker did not load. Refresh the page and try again.');
    var c = state.caseFile;
    var doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    var W = 210, H = 297, M = 16, y = M;
    function ensure(h) { if (y + h > H - M) { doc.addPage(); y = M; } }
    function write(str, size, bold, color, x, width) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color || '#111111');
      doc.splitTextToSize(String(str || ''), width || (W - 2 * M)).forEach(function (line) { ensure(size * 0.45); doc.text(line, x || M, y); y += size * 0.45; });
    }
    // Header band
    doc.setFillColor('#092742'); doc.rect(0, 0, W, 30, 'F');
    doc.setFillColor('#D2FA00'); doc.rect(0, 30, W, 1.5, 'F');
    doc.setTextColor('#FEFFFA'); doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.text('ClaimMate · Claim pack', M, 15);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text('Case ' + c.caseId + '   ·   Prepared ' + new Date().toLocaleString('en-GB'), M, 23);
    y = 42;
    write(c.claimType === 'other_driver_insurer' ? "Claim to: the other driver's insurer" : 'Claim to: my own insurer', 11, true);
    y += 3;
    PACK_GROUPS.forEach(function (g) {
      ensure(14); y += 2;
      write(g[0], 13, true, '#092742');
      doc.setDrawColor('#CCCCCC'); doc.line(M, y - 2, W - M, y - 2); y += 2;
      g[1].forEach(function (f) {
        var v = fieldValue(f[0]) || '—';
        ensure(6);
        var top = y;
        write(f[1], 10, false, '#555555', M, 55);
        var labelEnd = y; y = top;
        write(v, 10, true, '#111111', M + 58, W - 2 * M - 58);
        y = Math.max(y, labelEnd) + 1.5;
      });
      y += 2;
    });
    ensure(14); y += 2;
    write('Accident description', 13, true, '#092742'); y += 1;
    write(($('#f-description').value || c.description || '—'), 10);
    y += 4; write('Repair quotations', 13, true, '#092742'); y += 1; write($('#pack-quotes').textContent || '—', 10);
    y += 4; write('Damage', 13, true, '#092742'); y += 1; write($('#pack-damage').textContent || '—', 10);
    var photos = attachablePhotos(c);
    y += 4; write('Attachments', 13, true, '#092742'); y += 1;
    photos.forEach(function (p, i) { write((i + 1) + '. ' + photoLabel(p), 10); });
    if (!photos.length) write('No photos.', 10);
    y += 6; write('Prepared with ClaimMate. The original photos follow, one per page. General guidance, not legal advice.', 8, false, '#777777');
    // One photo per page, with its label
    for (var i = 0; i < photos.length; i++) {
      var p = photos[i];
      try {
        var im = await photoDataUrl(p.url);
        doc.addPage(); y = M;
        write('Attachment ' + (i + 1) + ' of ' + photos.length + ': ' + photoLabel(p), 12, true, '#092742');
        y += 3;
        var maxW = W - 2 * M, maxH = H - y - M;
        var scale = Math.min(maxW / im.w, maxH / im.h);
        doc.addImage(im.data, 'JPEG', M, y, im.w * scale, im.h * scale);
      } catch (e) { /* skip a photo that can't be loaded */ }
    }
    return { doc: doc, name: 'ClaimMate-' + c.caseId + '.pdf' };
  }
  async function withBusy(btn, fn) {
    var old = btn.lastChild.textContent;
    btn.disabled = true; btn.lastChild.textContent = 'Making the PDF…';
    try { await fn(); } catch (e) { toast(e.message || 'Could not make the PDF.'); }
    finally { btn.disabled = false; btn.lastChild.textContent = old; }
  }
  function savePdf() {
    return withBusy($('#pdf-btn'), async function () { var r = await buildPdf(); r.doc.save(r.name); toast('PDF saved: ' + r.name); });
  }
  function shareClaim() {
    return withBusy($('#share-btn'), async function () {
      var c = state.caseFile;
      var r = await buildPdf();
      var file = new File([r.doc.output('blob')], r.name, { type: 'application/pdf' });
      var text = c.emailToInsurer || ('Claim pack ' + c.caseId + ' attached.');
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Claim ' + c.caseId, text: text }); }
        catch (e) { if (e && e.name !== 'AbortError') throw e; }
        return;
      }
      // This device can't share files: save the PDF and open an email with the message ready.
      r.doc.save(r.name);
      toast('PDF saved. Attach it to the email that opens.');
      window.location.href = 'mailto:?subject=' + encodeURIComponent('Insurance claim ' + c.caseId) + '&body=' + encodeURIComponent(text);
    });
  }

  // ---------- PHONE CALLS ----------
  // Phones open the dialler. Laptops can't call, and browsers block tel: links there,
  // so we show the number big with a Copy button instead.
  function canCall() { return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent); }
  function openCallSheet(number, name) {
    $('#call-name').textContent = name || 'Call';
    $('#call-number').textContent = number;
    $('#try-call').setAttribute('href', 'tel:' + number);
    $('#call-sheet').classList.remove('hidden');
  }
  function wireCalls() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href^="tel:"]');
      if (!a || a.id === 'try-call') return;
      if (a.closest('#tow-reminder, #tow-card, #emergency-sheet') && a.getAttribute('href') === 'tel:' + TOW_NUMBER) markTowCalled();
      if (canCall()) return; // let the phone open its dialler
      e.preventDefault();
      var label = a.dataset.callname || (a.querySelector('.font-title') ? a.querySelector('.font-title').textContent : 'Call');
      openCallSheet(a.getAttribute('href').slice(4), label);
    });
    $('#close-call').addEventListener('click', function () { $('#call-sheet').classList.add('hidden'); });
    $('#copy-number').addEventListener('click', function () {
      var n = $('#call-number').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(n).then(function () { toast('Number copied: ' + n); }, function () { toast(n); });
      else toast(n);
    });
  }

  // ---------- TOW TRUCK ----------
  var TOW_NUMBER = '0770000000'; // DEMO number - replace with a real tow company before launch
  var TOW_SMS = 'Hi, I need a tow truck. My car was in an accident. I am at: (type where you are). Please call me back on this number.';
  function towKey() { return 'claimmate-tow-' + (state.caseFile && state.caseFile.caseId ? state.caseFile.caseId : 'current'); }
  function towDone() { try { return localStorage.getItem(towKey()) === 'done'; } catch (e) { return false; } }
  function setTowDone() {
    try { localStorage.setItem(towKey(), 'done'); } catch (e) {}
    $('#tow-reminder').classList.add('hidden');
    $('#tow-card').classList.add('hidden');
    toast('Great. We will stop reminding you about the tow truck.');
  }
  function markTowCalled() { state.towCalled = true; }
  function placeTowReminder(name) {
    var r = $('#tow-reminder');
    var screen = document.querySelector('[data-screen="' + name + '"]');
    if (!screen || towDone() || ['photos', 'agents', 'review'].indexOf(name) < 0) { r.classList.add('hidden'); return; }
    var box = screen.firstElementChild;
    var header = box.querySelector('header');
    box.insertBefore(r, header ? header.nextSibling : box.firstChild);
    r.classList.remove('hidden');
  }
  function wireTow() {
    $$('[data-tow-done]').forEach(function (b) { b.addEventListener('click', setTowDone); });
    $('#tow-sms').addEventListener('click', function (e) {
      e.preventDefault();
      if (!canCall()) { openCallSheet(TOW_NUMBER, 'Message Harare Rapid Tow (demo)'); return; }
      var sep = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? '&' : '?';
      window.location.href = 'sms:' + TOW_NUMBER + sep + 'body=' + encodeURIComponent(TOW_SMS);
      setTimeout(function () { toast('Message sent? Please call them too. Messages can be slow.'); }, 1500);
    });
  }

  // ---------- wiring ----------
  function wire() {
    $('#start-claim').addEventListener('click', startQuestions);
    $$('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.go;
        if (t === 'home' || t === 'help') return show(t);
        needCase(t);
      });
    });
    $$('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.nav;
        if (t === 'review') return state.caseFile ? openCase(state.caseFile.caseId) : needCase(t);
        show(t);
      });
    });
    $$('[data-emergency]').forEach(function (b) {
      b.addEventListener('click', function () { $('#emergency-sheet').classList.remove('hidden'); });
    });
    $('#close-emergency').addEventListener('click', function () { $('#emergency-sheet').classList.add('hidden'); });
    $$('[data-answer]').forEach(function (b) {
      b.addEventListener('click', function () { answer(b.dataset.answer === 'yes'); });
    });
    $('#q-back').addEventListener('click', function () {
      if (state.qStep > 0) { state.qStep -= 1; renderQuestion(); } else show('home');
    });

    $('#pick-files').addEventListener('click', function () { $('#file-input').value = ''; $('#file-input').click(); });
    $('#pick-camera').addEventListener('click', function () { $('#camera-input').value = ''; $('#camera-input').click(); });
    $('#file-input').addEventListener('change', function (e) { uploadPhotos(e.target.files); });
    $('#camera-input').addEventListener('change', function (e) { uploadPhotos(e.target.files); });
    var drop = $('#drop');
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { uploadPhotos(e.dataTransfer.files); });
    $('#run-btn').addEventListener('click', runAgents);
    $('#use-samples').addEventListener('click', useSamples);
    $('#to-review').addEventListener('click', function () { show('review'); });

    $$('[data-claimtype]').forEach(function (b) { b.addEventListener('click', function () { changeType(b.dataset.claimtype); }); });
    $('#pack').addEventListener('input', function () { state.dirty = true; $('#save-btn').classList.remove('hidden'); });
    $('#save-btn').addEventListener('click', function () { saveEdits(false); });
    $('#approve-btn').addEventListener('click', approve);
    $('#rerun-btn').addEventListener('click', rerun);
    $('#pdf-btn').addEventListener('click', savePdf);
    $('#share-btn').addEventListener('click', shareClaim);
    $('#replay-intro').addEventListener('click', function () { playIntro(true); });
  }

  wire();
  wireCalls();
  wireTow();
  playIntro(false);
  show('home');
  var last = remembered();
  if (last) api('GET', '/api/cases/' + encodeURIComponent(last)).then(function (c) { state.caseFile = c; }).catch(function () {});
})();
