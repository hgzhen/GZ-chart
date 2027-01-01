(function () {
  if (window.top !== window.self) return;
  if (window.__gzchartDesktopTitlebarInstalled) return;
  window.__gzchartDesktopTitlebarInstalled = true;

  var PREFIX = '__gzchart_titlebar__:';
  var INTERACTIVE_SELECTOR = [
    'button',
    'a',
    'input',
    'select',
    'textarea',
    'label',
    '[role="button"]',
    '[role="menuitem"]',
    '[role="tab"]',
    '.of-browser-tab',
    '.of-browser-tabbar-btn',
    '.of-browser-tabbar-actions',
    '.of-tab-ctx-menu',
    '.of-ws-dropdown',
    '.of-auth-dropdown',
    '.of-auth-menu',
    '.of-ws-menu',
    '[data-gz-no-drag]'
  ].join(', ');

  var isMaximized = false;
  var isFullscreen = false;
  var isSecondaryWindow = false;
  var lastDragDownTs = 0;
  var lastDragX = 0;
  var lastDragY = 0;
  var reconcileRaf = 0;
  var observer = null;

  function post(action) {
    try {
      if (
        window.chrome &&
        window.chrome.webview &&
        typeof window.chrome.webview.postMessage === 'function'
      ) {
        window.chrome.webview.postMessage(PREFIX + action);
      }
    } catch (_) {
      // Ignore bridge unavailability during early teardown.
    }
  }

  window.__gzchartDesktop = {
    isDesktop: true,
    openNewWindow: function (query) {
      if (typeof query === 'string' && query.length > 0 && query.charAt(0) === '?') {
        post('new_window:' + query);
      } else {
        post('new_window');
      }
    }
  };

  function svgEl(pathMarkup) {
    var span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.style.display = 'inline-flex';
    span.style.alignItems = 'center';
    span.style.justifyContent = 'center';
    span.style.pointerEvents = 'none';
    span.innerHTML =
      '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      pathMarkup +
      '</svg>';
    return span;
  }

  function reloadIcon() {
    var span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.style.display = 'inline-flex';
    span.style.alignItems = 'center';
    span.style.justifyContent = 'center';
    span.style.pointerEvents = 'none';
    span.innerHTML =
      '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M9.8 6A3.8 3.8 0 1 1 8.5 3.15" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>' +
      '<path d="M8.85 1.35V3.55H6.65" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
    return span;
  }

  function minimizeIcon() {
    return svgEl('<path d="M1 5.5H9" stroke="currentColor" stroke-width="1"/>');
  }

  function maximizeIcon(maximized) {
    if (maximized) {
      return svgEl(
        '<path d="M3 3V1.5H8.5V7H7M1.5 3H7V8.5H1.5Z" fill="none" stroke="currentColor" stroke-width="1"/>'
      );
    }
    return svgEl(
      '<rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1"/>'
    );
  }

  function closeIcon() {
    return svgEl(
      '<path d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5" stroke="currentColor" stroke-width="1.1"/>'
    );
  }

  function gripIcon() {
    var span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.style.display = 'inline-flex';
    span.style.alignItems = 'center';
    span.style.justifyContent = 'center';
    span.style.pointerEvents = 'none';
    span.innerHTML =
      '<svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' +
      '<circle cx="3" cy="2.5" r="0.9"/><circle cx="7" cy="2.5" r="0.9"/>' +
      '<circle cx="3" cy="6" r="0.9"/><circle cx="7" cy="6" r="0.9"/>' +
      '<circle cx="3" cy="9.5" r="0.9"/><circle cx="7" cy="9.5" r="0.9"/>' +
      '</svg>';
    return span;
  }

  function handleDragMouseDown(e, allowChildrenCheck) {
    if (e.button !== 0) return;
    if (allowChildrenCheck && e.target && typeof e.target.closest === 'function') {
      if (e.target.closest(INTERACTIVE_SELECTOR)) return;
    }

    var now = Date.now();
    var dx = Math.abs(e.clientX - lastDragX);
    var dy = Math.abs(e.clientY - lastDragY);

    if (e.detail >= 2 || (now - lastDragDownTs <= 350 && dx <= 5 && dy <= 5)) {
      lastDragDownTs = 0;
      e.preventDefault();
      post('toggle_maximize');
    } else {
      lastDragDownTs = now;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      post('start_drag');
    }
  }

  function makeControlButton(kind) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-gz-no-drag', '1');
    btn.className = 'gz-tb-btn' + (kind === 'close' ? ' gz-tb-close' : '');

    if (kind === 'reload') {
      btn.title = '刷新页面 (F5)';
      btn.setAttribute('aria-label', '刷新页面');
      btn.appendChild(reloadIcon());
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        post('reload');
      });
    } else if (kind === 'minimize') {
      btn.title = '最小化';
      btn.setAttribute('aria-label', '最小化');
      btn.appendChild(minimizeIcon());
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        post('minimize');
      });
    } else if (kind === 'maximize') {
      btn.setAttribute('data-gz-tb-max-btn', '1');
      updateMaxButtonVisual(btn);
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        post('toggle_maximize');
      });
    } else {
      btn.setAttribute('data-gz-tb-close-btn', '1');
      btn.appendChild(closeIcon());
      updateCloseButtonVisual(btn);
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        post('close');
      });
    }

    return btn;
  }

  function updateCloseButtonVisual(btn) {
    var label = isSecondaryWindow ? '关闭此窗口' : '关闭（隐藏到托盘）';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function refreshCloseButtons() {
    var btns = document.querySelectorAll('[data-gz-tb-close-btn="1"]');
    for (var i = 0; i < btns.length; i++) {
      updateCloseButtonVisual(btns[i]);
    }
  }

  function updateMaxButtonVisual(btn) {
    var state = isMaximized ? '1' : '0';
    if (btn.dataset.gzMaxState === state && btn.firstChild) return;
    btn.dataset.gzMaxState = state;
    var label = isMaximized ? '还原' : '最大化';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = '';
    btn.appendChild(maximizeIcon(isMaximized));
  }

  function refreshMaxButtons() {
    var btns = document.querySelectorAll('[data-gz-tb-max-btn="1"]');
    for (var i = 0; i < btns.length; i++) {
      updateMaxButtonVisual(btns[i]);
    }
  }

  function ensureStyles() {
    if (document.getElementById('gz-desktop-titlebar-style')) return;
    var host = document.head || document.documentElement;
    if (!host) return;

    var style = document.createElement('style');
    style.id = 'gz-desktop-titlebar-style';
    style.textContent = [
      '.of-browser-tabbar.gz-desktop-integrated { padding-right: 0 !important; }',
      '.of-browser-tabbar.gz-desktop-integrated .gz-tb-controls, .of-browser-tabbar.gz-desktop-integrated .gz-tb-btn { height: 36px; }',
      '.of-browser-tabbar.gz-desktop-integrated .gz-tb-divider { margin: 0 2px 0 4px; }',
      '.of-ws-strip.gz-desktop-integrated { padding-right: 0 !important; }',
      '.of-ws-strip.gz-desktop-integrated .of-ws-trigger { max-width: 260px; }',
      '.gz-tb-divider { width: 1px; height: 16px; margin: 0 2px 0 4px; background: var(--of-border, rgba(255,255,255,0.14)); flex-shrink: 0; }',
      '.gz-tb-controls { display: inline-flex; align-items: stretch; height: 34px; flex-shrink: 0; margin-left: 0; }',
      '.gz-tb-btn { width: 42px; height: 34px; padding: 0; margin: 0; border: none; outline: none; background: transparent; color: var(--of-text-muted, #94a3b8); display: inline-flex; align-items: center; justify-content: center; cursor: default; transition: background-color 0.12s ease, color 0.12s ease; flex-shrink: 0; user-select: none; }',
      '.gz-tb-btn:hover { background: var(--of-surface-hover, rgba(255,255,255,0.08)); color: var(--of-text-strong, #f1f5f9); }',
      '.gz-tb-btn:focus-visible { outline: 1px solid var(--of-accent, #2962ff); outline-offset: -2px; }',
      '.gz-tb-btn.gz-tb-close:hover { background: #c42b1c; color: #ffffff; }',
      '.gz-tb-btn.gz-tb-close:active { background: #b02517; color: #ffffff; }',
      '.gz-tb-capsule { display: inline-flex; align-items: center; height: 26px; border-radius: 6px; overflow: hidden; border: 1px solid var(--of-border, rgba(255,255,255,0.14)); background: var(--of-surface, rgba(24,26,32,0.92)); backdrop-filter: blur(8px); box-shadow: 0 2px 8px rgba(0,0,0,0.22); }',
      '.gz-tb-capsule .gz-tb-drag-grip { width: 24px; height: 26px; display: inline-flex; align-items: center; justify-content: center; color: var(--of-text-muted, #94a3b8); cursor: grab; user-select: none; }',
      '.gz-tb-capsule .gz-tb-drag-grip:hover { background: var(--of-surface-hover, rgba(255,255,255,0.08)); color: var(--of-text-strong, #f1f5f9); }',
      '.gz-tb-capsule .gz-tb-drag-grip:active { cursor: grabbing; }',
      '.gz-tb-capsule .gz-tb-btn { width: 30px; height: 26px; }',
      '.gz-tb-fallback { position: fixed; top: 6px; right: 8px; z-index: 2147483640; }',
      '.gz-tb-top-resize { position: fixed; top: 0; left: 6px; right: 6px; height: 3px; z-index: 2147483641; cursor: ns-resize; user-select: none; }',
      'body.gz-desktop-maximized .gz-tb-top-resize, body.gz-desktop-fullscreen .gz-tb-top-resize { display: none !important; }',
      'body.gz-desktop-fullscreen .gz-tb-divider, body.gz-desktop-fullscreen .gz-tb-controls, body.gz-desktop-fullscreen .gz-tb-collapsed-controls, body.gz-desktop-fullscreen .gz-tb-fallback { display: none !important; }'
    ].join('\n');
    host.appendChild(style);
  }

  function ensureTopResizeHandle() {
    var root = document.body || document.documentElement;
    if (!root) return;
    if (document.getElementById('gz-tb-top-resize')) return;
    var handle = document.createElement('div');
    handle.id = 'gz-tb-top-resize';
    handle.className = 'gz-tb-top-resize';
    handle.setAttribute('data-gz-no-drag', '1');
    handle.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || isMaximized || isFullscreen) return;
      e.preventDefault();
      e.stopPropagation();
      post('resize_north');
    });
    root.appendChild(handle);
  }

  function buildCapsule(wrapperClass) {
    var wrapper = document.createElement('div');
    wrapper.className = wrapperClass;
    wrapper.setAttribute('data-gz-no-drag', '1');

    var capsule = document.createElement('div');
    capsule.className = 'gz-tb-capsule';

    var grip = document.createElement('div');
    grip.className = 'gz-tb-drag-grip';
    grip.title = '拖动窗口（双击最大化 / 还原）';
    grip.appendChild(gripIcon());
    grip.addEventListener('mousedown', function (e) {
      handleDragMouseDown(e, false);
    });

    capsule.appendChild(grip);
    capsule.appendChild(makeControlButton('reload'));
    capsule.appendChild(makeControlButton('minimize'));
    capsule.appendChild(makeControlButton('maximize'));
    capsule.appendChild(makeControlButton('close'));
    wrapper.appendChild(capsule);
    return wrapper;
  }

  function removeById(id) {
    var el = document.getElementById(id);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  function ensureMounted() {
    ensureStyles();
    ensureTopResizeHandle();

    var tabbar = document.querySelector('.of-browser-tabbar');
    var tabbarRight = tabbar && tabbar.querySelector('.of-browser-tabbar-right');
    var wsStrip = document.querySelector('.of-chart-topbar, .of-ws-strip');
    var wsStripRight = wsStrip && wsStrip.querySelector('.of-chart-topbar-right, .of-ws-strip-right');
    var strip = tabbar && tabbarRight ? tabbar : wsStrip;
    var stripRight = tabbar && tabbarRight ? tabbarRight : wsStripRight;
    var collapsedBar = document.querySelector('.of-ws-strip-collapsed-bar');

    if (strip && stripRight) {
      removeById('gz-tb-fallback');
      removeById('gz-tb-collapsed-controls');

      if (wsStrip && strip !== wsStrip) {
        wsStrip.classList.remove('gz-desktop-integrated');
      }

      if (!strip.classList.contains('gz-desktop-integrated')) {
        strip.classList.add('gz-desktop-integrated');
      }
      if (strip.dataset.gzDragBound !== '1') {
        strip.dataset.gzDragBound = '1';
        strip.addEventListener('mousedown', function (e) {
          handleDragMouseDown(e, true);
        });
      }

      var divider = stripRight.querySelector('#gz-tb-divider');
      if (!divider) {
        divider = document.createElement('div');
        divider.id = 'gz-tb-divider';
        divider.className = 'gz-tb-divider';
        divider.setAttribute('data-gz-no-drag', '1');
      }

      var controls = stripRight.querySelector('#gz-tb-controls');
      if (!controls) {
        controls = document.createElement('div');
        controls.id = 'gz-tb-controls';
        controls.className = 'gz-tb-controls';
        controls.setAttribute('data-gz-no-drag', '1');
        controls.appendChild(makeControlButton('reload'));
        controls.appendChild(makeControlButton('minimize'));
        controls.appendChild(makeControlButton('maximize'));
        controls.appendChild(makeControlButton('close'));
      }

      if (divider.parentNode !== stripRight || controls.previousSibling !== divider || stripRight.lastChild !== controls) {
        stripRight.appendChild(divider);
        stripRight.appendChild(controls);
      }
    } else if (collapsedBar) {
      removeById('gz-tb-fallback');
      var collapsed = collapsedBar.querySelector('#gz-tb-collapsed-controls');
      if (!collapsed) {
        collapsed = buildCapsule('gz-tb-collapsed-controls');
        collapsed.id = 'gz-tb-collapsed-controls';
      }
      if (collapsed.parentNode !== collapsedBar || collapsedBar.lastChild !== collapsed) {
        collapsedBar.appendChild(collapsed);
      }
    } else {
      removeById('gz-tb-collapsed-controls');
      var root = document.body || document.documentElement;
      if (root && !document.getElementById('gz-tb-fallback')) {
        var fallback = buildCapsule('gz-tb-fallback');
        fallback.id = 'gz-tb-fallback';
        root.appendChild(fallback);
      }
    }

    refreshMaxButtons();
    refreshCloseButtons();
  }

  function scheduleReconcile() {
    if (reconcileRaf) return;
    reconcileRaf = window.requestAnimationFrame(function () {
      reconcileRaf = 0;
      ensureMounted();
    });
  }

  window.__gzchartDesktopSyncState = function (maximized, fullscreen, isSecondary) {
    isMaximized = !!maximized;
    isFullscreen = !!fullscreen;
    if (typeof isSecondary !== 'undefined') {
      isSecondaryWindow = !!isSecondary;
    }
    if (document.body) {
      document.body.classList.toggle('gz-desktop-maximized', isMaximized);
      document.body.classList.toggle('gz-desktop-fullscreen', isFullscreen);
      document.body.classList.toggle('gz-desktop-secondary', isSecondaryWindow);
    }
    refreshMaxButtons();
    refreshCloseButtons();
  };

  function onKeyDownFallback(e) {
    if (e.isComposing) return;
    var isF5 = e.key === 'F5' && !e.altKey;
    var isCtrlR =
      (e.key === 'r' || e.key === 'R') && e.ctrlKey && !e.altKey && !e.metaKey;
    if (isF5 || isCtrlR) {
      e.preventDefault();
      post('reload');
    }
  }

  function boot() {
    ensureMounted();
    post('query_state');

    if (!window.__gzchartDesktopKeyFallbackBound) {
      window.__gzchartDesktopKeyFallbackBound = true;
      window.addEventListener('keydown', onKeyDownFallback, true);
    }

    if (!observer && document.documentElement) {
      observer = new MutationObserver(function (records) {
        var allOwn = records.length > 0;
        for (var i = 0; i < records.length; i++) {
          var t = records[i].target;
          var el = t && t.nodeType === 1 ? t : t && t.parentElement;
          if (!el || !el.closest || !el.closest('#gz-tb-controls, #gz-tb-collapsed-controls, #gz-tb-fallback')) {
            allOwn = false;
            break;
          }
        }
        if (allOwn) return;
        scheduleReconcile();
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
