// Hands the pointer position from one page to the next, so the custom cursor is
// already there when a page loads instead of appearing on the first mouse move.
//
// Every page owns its own cursor code and starts with the arrow hidden until it
// sees a mousemove. After a click the pointer is usually still, so the new page
// had no arrow (and, on pages that only hide the real cursor once the arrow is
// live, the native cursor showed through). Here the last position is kept in
// sessionStorage and replayed as one ordinary mousemove once the page is ready,
// so each page's existing cursor code runs exactly as if the mouse had moved.
(function () {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  // Behave like the system pointer: the arrow and glow disappear the moment the
  // mouse leaves the page (tab bar, address bar, another window) or moves into an
  // embedded frame, which shows its own cursor. They return when it comes back.
  // Handled here because every page loads this file.
  var docEl = document.documentElement;
  var away = document.createElement('style');
  away.textContent = 'html.kh-away .cursor-arrow, html.kh-away .cursor-glow, ' +
    'html.kh-away .kh-ghost { opacity: 0 !important; transition: none !important; }';
  docEl.appendChild(away);
  function back() { docEl.classList.remove('kh-away'); }
  document.addEventListener('mouseout', function (e) {
    var to = e.relatedTarget;
    if (!to || to.tagName === 'IFRAME') docEl.classList.add('kh-away');
  }, { passive: true });
  document.addEventListener('mouseover', function (e) {
    if (e.target.tagName !== 'IFRAME') back();
  }, { passive: true });
  document.addEventListener('mousemove', back, { passive: true });

  // One cursor at a time, switching shape the way the system one does.
  //  kh-live: the arrow is showing, so no element may also show the system one.
  //  kh-text: over selectable text or a text field, show the system I-beam instead.
  //  kh-menu: the right-click menu is open, so step aside for the system pointer.
  var modes = document.createElement('style');
  modes.textContent =
    'html.kh-live, html.kh-live * { cursor: none !important; }' +
    'html.kh-text.kh-text, html.kh-text.kh-text * { cursor: text !important; }' +
    'html.kh-text .cursor-arrow, html.kh-menu .cursor-arrow, html.kh-menu .cursor-glow ' +
    '{ opacity: 0 !important; transition: none !important; }';
  docEl.appendChild(modes);

  var TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type]), input[type="text"], ' +
    'input[type="search"], input[type="email"], input[type="number"], input[type="url"], ' +
    'input[type="tel"], input[type="password"]';
  var NOT_TEXT = 'a, button, nav, label, summary, select, svg, canvas, video, ' +
    '[role="button"], [role="tab"], [data-clickable], .word-trigger';

  var mx = null, my = null, held = false, pending = false;

  function overText(x, y, arrow) {
    var el = document.elementFromPoint(x, y);
    if (!el) return false;
    if (el.matches(TEXT_FIELD)) return true;
    if (arrow.classList.contains('hot') || el.closest(NOT_TEXT)) return false;
    var css = getComputedStyle(el);
    if ((css.userSelect || css.webkitUserSelect) === 'none') return false;
    var range = document.createRange();
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      range.selectNodeContents(n);
      var rects = range.getClientRects();
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        // include the leading between lines so the shape does not flicker
        var pad = Math.max(0, ((parseFloat(css.lineHeight) || r.height) - r.height) / 2);
        if (x >= r.left && x <= r.right && y >= r.top - pad && y <= r.bottom + pad) return true;
      }
    }
    return false;
  }

  function sync() {
    pending = false;
    var arrow = document.querySelector('.cursor-arrow');
    if (!arrow || mx === null) return;
    var live = arrow.classList.contains('visible') && getComputedStyle(arrow).display !== 'none' &&
      !docEl.classList.contains('force-touch') && !docEl.classList.contains('kh-menu');
    docEl.classList.toggle('kh-live', live);
    // While the button is down (selecting text) the shape stays as it was.
    if (!held) docEl.classList.toggle('kh-text', live && overText(mx, my, arrow));
  }
  // Runs a frame later, after each page's own cursor code has updated.
  function queue() { if (!pending) { pending = true; requestAnimationFrame(sync); } }

  document.addEventListener('mousemove', function (e) {
    mx = e.clientX; my = e.clientY;
    docEl.classList.remove('kh-menu');
    if (!e.buttons) held = false;
    queue();
  }, { passive: true });
  document.addEventListener('mousedown', function (e) {
    docEl.classList.remove('kh-menu');
    if (e.button === 0) held = true;
    queue();
  }, true);
  document.addEventListener('mouseup', function () { held = false; queue(); }, true);
  document.addEventListener('scroll', queue, { capture: true, passive: true });
  window.addEventListener('contextmenu', function (e) {
    if (e.defaultPrevented) return;
    held = false;
    docEl.classList.add('kh-menu');
    docEl.classList.remove('kh-live', 'kh-text');
  });

  var KEY = 'khCursorPos';
  var store;
  try { store = window.sessionStorage; } catch (e) { return; }

  var pos = null;     // "x,y" of the latest real mouse move
  var queued = false;

  function save() {
    queued = false;
    try { if (pos) store.setItem(KEY, pos); } catch (e) { /* storage blocked: skip */ }
  }

  document.addEventListener('mousemove', function (e) {
    if (!e.isTrusted) return;   // ignore our own replayed event
    pos = e.clientX + ',' + e.clientY;
    if (!queued) { queued = true; requestAnimationFrame(save); }
  }, { passive: true });

  window.addEventListener('pagehide', save);

  // Pointer left the window: forget it, so the next page does not draw an arrow
  // somewhere the mouse no longer is.
  document.documentElement.addEventListener('mouseleave', function () {
    pos = null;
    try { store.removeItem(KEY); } catch (e) { /* ignore */ }
  });

  var saved;
  try { saved = store.getItem(KEY); } catch (e) { return; }
  if (!saved) return;
  var xy = saved.split(',');
  var x = parseFloat(xy[0]), y = parseFloat(xy[1]);
  if (isNaN(x) || isNaN(y)) return;
  pos = saved;

  // While the page is still loading, its own arrow does not exist yet. Hide the
  // system cursor and draw a stand-in arrow at the saved spot until it does.
  var root = document.documentElement;
  var hide = document.createElement('style');
  hide.textContent = 'html.kh-loading, html.kh-loading * { cursor: none !important; }';
  root.appendChild(hide);
  root.classList.add('kh-loading');

  var ghost = document.createElement('div');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.className = 'kh-ghost';
  ghost.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;' +
    'pointer-events:none;z-index:9999;mix-blend-mode:difference;' +
    'background:url("data:image/svg+xml,' + encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><path d='M4 3 L26 17 L16 19 L21 31 L17 33 L12 21 L4 24 Z' fill='#fff' stroke='#fff' stroke-width='1.4' stroke-linejoin='round'/></svg>"
    ) + '") center / contain no-repeat;';
  function place(px, py) { ghost.style.translate = (px - 2) + 'px ' + (py - 2) + 'px'; }
  place(x, y);
  root.appendChild(ghost);

  function follow(e) { x = e.clientX; y = e.clientY; place(x, y); }
  document.addEventListener('mousemove', follow, { passive: true });

  function done() {
    document.removeEventListener('mousemove', follow);
    root.classList.remove('kh-loading');
    ghost.remove();
    hide.remove();
  }

  function replay() {
    done();   // the page's own arrow takes over in this same frame
    if (x > window.innerWidth || y > window.innerHeight) return;
    var target = document.elementFromPoint(x, y) || document.body;
    target.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
  }

  // Wait until every page script has attached its mousemove listener.
  function ready() { requestAnimationFrame(replay); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
