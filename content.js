(async () => {
  const RUN_FLAG = '__pageExpandScrollAllRunning';
  const STATE_KEY = '__pageExpandScrollAllState';
  const CONFIG_KEY = '__pageExpandScrollAllConfig';

  if (window[RUN_FLAG]) {
    return;
  }
  window[RUN_FLAG] = true;

  const config = window[CONFIG_KEY] || {};
  delete window[CONFIG_KEY];

  const requestedMode = config.mode || 'toggle';
  const maxScrollSeconds = Math.min(180, Math.max(5, Number(config.maxScrollSeconds) || 15));

  const EXPAND_KEYWORDS = [
    '続きを読む',
    'もっと見る',
    '全文を表示',
    '詳細を見る',
    'すべて表示',
    '開く',
    '展開',
    'Show more',
    'Read more',
    'See more',
    'Expand',
    'View all',
    'Load more'
  ];

  const COLLAPSE_KEYWORDS = [
    '折りたたむ',
    '少なく表示',
    '一部を表示',
    '元に戻す',
    '非表示',
    'Show less',
    'Read less',
    'See less',
    'Collapse',
    'Hide'
  ];

  const DANGER_KEYWORDS = [
    '削除',
    '退会',
    '解約',
    '購入',
    '決済',
    '送信',
    'ログアウト',
    '閉じる',
    'Delete',
    'Remove',
    'Logout',
    'Buy',
    'Submit',
    'Close'
  ];

  const SCROLL_INTERVAL_MS = 180;
  const MAX_SCROLL_DURATION_MS = maxScrollSeconds * 1000;
  const MAX_SCROLL_STEPS = Math.max(35, Math.ceil(MAX_SCROLL_DURATION_MS / SCROLL_INTERVAL_MS) + 100);
  const TOAST_ID = '__page-expand-scroll-all-toast';

  let aborted = false;

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      aborted = true;
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function createToast(initialText) {
    const existing = document.getElementById(TOAST_ID);
    if (existing) {
      existing.remove();
    }

    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.textContent = initialText;
    Object.assign(toast.style, {
      position: 'fixed',
      right: '16px',
      bottom: '16px',
      zIndex: '2147483647',
      padding: '10px 14px',
      borderRadius: '8px',
      backgroundColor: 'rgba(15, 23, 42, 0.85)',
      color: '#F8FAFC',
      fontSize: '13px',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontWeight: '500',
      lineHeight: '1.4',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)',
      backdropFilter: 'blur(4px)',
      pointerEvents: 'none',
      transition: 'opacity 0.25s ease'
    });

    (document.body || document.documentElement).appendChild(toast);
    return toast;
  }

  function removeToastLater(toast, delayMs) {
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => {
        toast.remove();
      }, 260);
    }, delayMs);
  }

  function notifyComplete(payload) {
    try {
      chrome.runtime.sendMessage({
        type: 'PAGE_EXPAND_COMPLETE',
        ...payload
      });
    } catch {
      // Ignore if extension context was invalidated
    }
  }

  function getElementLabelText(el) {
    const parts = [
      el.innerText || el.textContent || '',
      el.getAttribute('aria-label') || '',
      el.getAttribute('title') || '',
      el.getAttribute('value') || ''
    ];
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function containsKeyword(text, keywords) {
    if (!text) return false;
    const lower = text.toLowerCase();
    return keywords.some((kw) => lower.includes(kw.toLowerCase()));
  }

  function isNavigatingLink(el) {
    const link = el.tagName === 'A' ? el : el.closest('a');
    if (!link) return false;
    const rawHref = (link.getAttribute('href') || '').trim();
    if (rawHref === '' || rawHref === '#' || /^javascript:/i.test(rawHref)) {
      return false;
    }
    return true;
  }

  function isElementVisible(el) {
    if (!el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isSafeToClick(el, clickedElements) {
    if (clickedElements && clickedElements.has(el)) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (isNavigatingLink(el)) return false;

    const labelText = getElementLabelText(el);
    if (containsKeyword(labelText, DANGER_KEYWORDS)) {
      return false;
    }
    return true;
  }

  function isExpandTarget(el) {
    if (el.getAttribute('aria-expanded') === 'false') {
      return true;
    }

    const tag = el.tagName;
    const role = el.getAttribute('role');
    const isStandardClickable =
      tag === 'BUTTON' ||
      tag === 'SUMMARY' ||
      role === 'button' ||
      (tag === 'A' && !isNavigatingLink(el));

    let isPointerContainer = false;
    if (!isStandardClickable && (tag === 'DIV' || tag === 'SPAN')) {
      isPointerContainer = window.getComputedStyle(el).cursor === 'pointer';
    }

    if (!isStandardClickable && !isPointerContainer) {
      return false;
    }

    const ownText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!ownText || ownText.length > 60) {
      return false;
    }

    return containsKeyword(ownText, EXPAND_KEYWORDS);
  }

  function expandAllCollapsibles(clickedElements, state) {
    // Open all <details> elements directly and record them for restore
    const detailsList = document.querySelectorAll('details:not([open])');
    for (const details of detailsList) {
      if (aborted) return;
      details.open = true;
      clickedElements.add(details);
      state.openedDetails.push(details);
    }

    // Collect candidate elements for click-based expansion
    const candidates = document.querySelectorAll(
      '[aria-expanded="false"], button, [role="button"], summary, a, div, span'
    );

    for (const el of candidates) {
      if (aborted) return;
      if (!isElementVisible(el)) continue;
      if (!isSafeToClick(el, clickedElements)) continue;
      if (!isExpandTarget(el)) continue;

      const hadAriaExpandedFalse = el.getAttribute('aria-expanded') === 'false';
      clickedElements.add(el);
      try {
        el.click();
        state.clickedToggles.push({ el, hadAriaExpandedFalse });
      } catch {
        // Ignore click errors on detached or restricted elements
      }
    }
  }

  async function scrollToBottomWithLazyLoad() {
    const startTime = Date.now();
    let stepCount = 0;
    let stagnatedAtBottom = 0;

    while (!aborted) {
      if (stepCount >= MAX_SCROLL_STEPS) break;
      if (Date.now() - startTime >= MAX_SCROLL_DURATION_MS) break;

      const docEl = document.documentElement;
      const beforeScrollHeight = docEl.scrollHeight;
      const viewportHeight = window.innerHeight || 800;
      const stepDistance = Math.max(200, Math.floor(viewportHeight * 0.8));

      window.scrollBy({ top: stepDistance, behavior: 'instant' });
      stepCount += 1;

      await sleep(SCROLL_INTERVAL_MS);
      if (aborted) break;

      const afterScrollHeight = docEl.scrollHeight;
      const atBottom = window.scrollY + viewportHeight >= afterScrollHeight - 2;

      if (atBottom) {
        if (afterScrollHeight > beforeScrollHeight) {
          stagnatedAtBottom = 0;
          continue;
        }
        await sleep(300);
        if (aborted) break;

        if (docEl.scrollHeight > afterScrollHeight) {
          stagnatedAtBottom = 0;
        } else {
          stagnatedAtBottom += 1;
          if (stagnatedAtBottom >= 2) {
            break;
          }
        }
      } else {
        stagnatedAtBottom = 0;
      }
    }
  }

  function restorePreviousState(savedState) {
    // 1. Close <details> elements that were opened by the extension
    for (const details of savedState.openedDetails) {
      if (details && details.isConnected) {
        details.open = false;
      }
    }

    // 2. Collapse toggle elements that were expanded (in reverse order)
    for (let i = savedState.clickedToggles.length - 1; i >= 0; i--) {
      const { el, hadAriaExpandedFalse } = savedState.clickedToggles[i];
      if (!el || !el.isConnected || !isElementVisible(el)) continue;
      if (!isSafeToClick(el, null)) continue;

      const isNowAriaExpanded = el.getAttribute('aria-expanded') === 'true';
      const ownText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const hasCollapseText = ownText.length <= 60 && containsKeyword(ownText, COLLAPSE_KEYWORDS);

      // Only click back if it's clearly a collapsible toggle (avoid re-triggering "Load more")
      if ((hadAriaExpandedFalse && isNowAriaExpanded) || isNowAriaExpanded || hasCollapseText) {
        try {
          el.click();
        } catch {
          // Ignore click errors
        }
      }
    }

    // 3. Restore original scroll position
    window.scrollTo({
      left: savedState.initialScrollX,
      top: savedState.initialScrollY,
      behavior: 'instant'
    });
  }

  try {
    const existingState = window[STATE_KEY];
    const shouldRestore =
      requestedMode === 'restore' ||
      (requestedMode === 'toggle' && existingState && existingState.canRestore);

    if (shouldRestore) {
      if (!existingState || !existingState.canRestore) {
        const toast = createToast('元に戻す履歴がありません');
        removeToastLater(toast, 1500);
        notifyComplete({ action: 'nothing-to-restore', aborted: false });
        return;
      }

      const toast = createToast('元の状態に戻しています...');
      restorePreviousState(existingState);
      window[STATE_KEY] = null;

      toast.textContent = '元の状態に戻しました';
      removeToastLater(toast, 2000);
      notifyComplete({ action: 'restore', aborted: false });
      return;
    }

    // Expand & Scroll mode
    const clickedElements = new WeakSet();
    const state = {
      canRestore: false,
      initialScrollX: window.scrollX || 0,
      initialScrollY: window.scrollY || 0,
      openedDetails: [],
      clickedToggles: []
    };

    const toast = createToast(`全展開・読み込み中...（最大${maxScrollSeconds}秒 / Escキーで中断）`);

    // Step 1: Initial expansion
    expandAllCollapsibles(clickedElements, state);

    // Step 2: Fast step-scroll to trigger lazy loading
    if (!aborted) {
      await scrollToBottomWithLazyLoad();
    }

    // Step 3: Re-expand newly loaded regions and return to top
    if (!aborted) {
      expandAllCollapsibles(clickedElements, state);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    state.canRestore = true;
    window[STATE_KEY] = state;

    if (aborted) {
      toast.textContent = '中断しました（再クリックで元に戻せます）';
      removeToastLater(toast, 2000);
    } else {
      toast.textContent = '展開・読み込み完了（再クリックで元に戻せます）';
      removeToastLater(toast, 2000);
    }

    notifyComplete({ action: 'expand', aborted });
  } finally {
    window.removeEventListener('keydown', onKeyDown, true);
    window[RUN_FLAG] = false;
  }
})();
