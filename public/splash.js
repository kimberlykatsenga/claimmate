// ClaimMate opening animation.
// Add to any page:  <link rel="stylesheet" href="/splash.css">  and  <script src="/splash.js"></script>
// It plays once per visit (skip button included), then fires a "splash:done" event on window.
(function () {
  var KEY = 'cm-splash-seen';
  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  if (seen && !location.search.includes('splash')) {
    window.dispatchEvent(new Event('splash:done'));
    return;
  }

  var el = document.createElement('div');
  el.id = 'cm-splash';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'ClaimMate is opening');
  el.innerHTML =
    '<img class="cm-car cm-top" src="/images/car-top.jpg" alt="">' +
    '<img class="cm-car cm-front" src="/images/car-front.jpg" alt="">' +
    '<div class="cm-flash"></div>' +
    '<div class="cm-brand"><h1>ClaimMate</h1><p>From crash to claim, step by step.</p></div>' +
    '<button class="cm-skip" type="button">Skip</button>';

  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
    el.classList.add('cm-done');
    setTimeout(function () {
      el.remove();
      window.dispatchEvent(new Event('splash:done'));
    }, 450);
  }

  el.querySelector('.cm-skip').addEventListener('click', finish);

  function start() {
    document.body.appendChild(el);
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(finish, reduced ? 1200 : 3300);
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
