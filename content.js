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
    'さらに表示',
    'さらに読み込む',
    'もっと読み込む',
    '続きを読み込む',
    '以前のコメントを表示',
    'コメントをさらに表示',
    '全文を表示',
    '詳細を見る',
    'すべて表示',
    'すべて読み込む',
    '全件表示',
    '開く',
    '展開',
    'Show more',
    'Show all',
    'Show earlier',
    'Read more',
    'Read full',
    'See more',
    'See all',
    'Expand',
    'View more',
    'View all',
    'View full',
    'Load more',
    'Load all'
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
    'アクション',
    'メニュー',
    'Delete',
    'Remove',
    'Logout',
    'Buy',
    'Submit',
    'Close',
    'More actions',
    'Show actions',
    'Show more actions'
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
    if (ms <= 100) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        if (aborted || Date.now() - start >= ms) {
          resolve();
          return;
        }
        setTimeout(tick, Math.min(100, ms - (Date.now() - start)));
      };
      setTimeout(tick, Math.min(100, ms));
    });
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

  /**
   * Traverse document and open Shadow DOMs (essential for Salesforce LWC).
   */
  function querySelectorAllDeep(selector, root = document, results = [], visited = new Set()) {
    if (!root || visited.has(root)) return results;
    visited.add(root);

    try {
      const matched = root.querySelectorAll(selector);
      for (const el of matched) {
        results.push(el);
      }

      const allElements = root.querySelectorAll('*');
      for (const el of allElements) {
        if (el.shadowRoot) {
          querySelectorAllDeep(selector, el.shadowRoot, results, visited);
        }
      }
    } catch {
      // Ignore inaccessible roots
    }

    return results;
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
    if (el.getAttribute('aria-haspopup') === 'true' || el.getAttribute('aria-haspopup') === 'menu') {
      return false;
    }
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

    const ownText = (el.innerText || el.textContent || el.getAttribute('aria-label') || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!ownText || ownText.length > 60) {
      return false;
    }

    return containsKeyword(ownText, EXPAND_KEYWORDS);
  }

  function expandAllCollapsibles(clickedElements, state, includeDivSpan = true) {
    let expandedCount = 0;

    // Open all <details> elements (including inside Shadow DOM)
    const detailsList = querySelectorAllDeep('details:not([open])');
    for (const details of detailsList) {
      if (aborted) return expandedCount;
      details.open = true;
      clickedElements.add(details);
      state.openedDetails.push(details);
      expandedCount += 1;
    }

    const selector = includeDivSpan
      ? '[aria-expanded="false"], button, [role="button"], summary, a, div, span'
      : '[aria-expanded="false"], button, [role="button"], summary, a';
    const candidates = querySelectorAllDeep(selector);

    for (const el of candidates) {
      if (aborted) return expandedCount;
      if (!isElementVisible(el)) continue;
      if (!isSafeToClick(el, clickedElements)) continue;
      if (!isExpandTarget(el)) continue;

      const hadAriaExpandedFalse = el.getAttribute('aria-expanded') === 'false';
      clickedElements.add(el);
      try {
        el.click();
        state.clickedToggles.push({ el, hadAriaExpandedFalse });
        expandedCount += 1;
      } catch {
        // Ignore click errors on detached or restricted elements
      }
    }

    return expandedCount;
  }

  /**
   * Detect the active scroll container. Salesforce Lightning uses internal scrollable
   * containers (.oneWorkspace, .uiScroller, .slds-scrollable_y, .slds-modal__content)
   * rather than scrolling window directly.
   */
  function findBestScrollTarget() {
    const docEl = document.scrollingElement || document.documentElement;

    // 1. If a Salesforce SLDS modal is open and scrollable, prioritize it
    const modalScrollables = querySelectorAllDeep('.slds-modal__content');
    for (const modal of modalScrollables) {
      if (isElementVisible(modal) && modal.scrollHeight > modal.clientHeight + 20) {
        return modal;
      }
    }

    // 2. Check all visible scrollable containers (including Shadow DOM)
    const allContainers = querySelectorAllDeep('div, section, main, article');
    let bestEl = null;
    let bestScore = 0;

    for (const el of allContainers) {
      if (!el.isConnected) continue;
      const style = window.getComputedStyle(el);
      const oy = style.overflowY;
      if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
      if (el.scrollHeight <= el.clientHeight + 20) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < 250 || rect.height < 200) continue;

      // Score by visible area + scrollable room
      const area = rect.width * rect.height;
      const score = area + (el.scrollHeight - el.clientHeight) * 10;
      if (score > bestScore) {
        bestScore = score;
        bestEl = el;
      }
    }

    // Compare against document root scrollability
    const docScrollable = docEl.scrollHeight > docEl.clientHeight + 20;
    if (bestEl) {
      if (!docScrollable) {
        return bestEl;
      }
      const bestRect = bestEl.getBoundingClientRect();
      // If the inner container covers most of the viewport, prefer it
      if (bestRect.height >= window.innerHeight * 0.5) {
        return bestEl;
      }
    }

    return docEl;
  }

  function isWindowScrollTarget(target) {
    const docEl = document.scrollingElement || document.documentElement;
    return target === docEl || target === document.documentElement || target === document.body;
  }

  function getScrollMetrics(target) {
    if (isWindowScrollTarget(target)) {
      const docEl = document.scrollingElement || document.documentElement;
      return {
        scrollTop: window.scrollY ?? docEl.scrollTop,
        scrollLeft: window.scrollX ?? docEl.scrollLeft,
        scrollHeight: docEl.scrollHeight,
        clientHeight: window.innerHeight || docEl.clientHeight
      };
    }
    return {
      scrollTop: target.scrollTop,
      scrollLeft: target.scrollLeft,
      scrollHeight: target.scrollHeight,
      clientHeight: target.clientHeight
    };
  }

  function scrollTargetBy(target, deltaY) {
    if (isWindowScrollTarget(target)) {
      window.scrollBy({ top: deltaY, behavior: 'instant' });
      return;
    }
    target.scrollTop += deltaY;
    target.dispatchEvent(new Event('scroll', { bubbles: true }));
  }

  function scrollTargetTo(target, left, top) {
    if (isWindowScrollTarget(target)) {
      window.scrollTo({ left, top, behavior: 'instant' });
      return;
    }
    target.scrollLeft = left;
    target.scrollTop = top;
    target.dispatchEvent(new Event('scroll', { bubbles: true }));
  }

  function getContentSnapshot(scrollTarget) {
    const metrics = getScrollMetrics(scrollTarget);
    const bodyTextLen = document.body ? document.body.innerText.length : 0;
    return {
      scrollHeight: metrics.scrollHeight,
      textLen: bodyTextLen
    };
  }

  function hasContentGrown(before, after) {
    return after.scrollHeight > before.scrollHeight || after.textLen > before.textLen;
  }

  /**
   * After clicking expand / "View more" buttons, wait briefly to see if async content
   * or new DOM nodes appear, and return true if the page grew.
   */
  async function waitForContentGrowth(scrollTarget, beforeSnapshot, maxWaitMs = 1600) {
    const start = Date.now();
    let grew = false;

    while (!aborted && Date.now() - start < maxWaitMs) {
      await sleep(250);
      if (aborted) break;

      const current = getContentSnapshot(scrollTarget);
      if (hasContentGrown(beforeSnapshot, current)) {
        grew = true;
        await sleep(300);
        break;
      }
    }
    return grew;
  }

  async function smartExpandAndScroll(clickedElements, state, toast) {
    const startTime = Date.now();
    let stepCount = 0;
    let totalExpanded = 0;

    let scrollTarget = findBestScrollTarget();
    const initMetrics = getScrollMetrics(scrollTarget);
    state.scrollTarget = scrollTarget;
    state.initialScrollLeft = initMetrics.scrollLeft;
    state.initialScrollTop = initMetrics.scrollTop;

    const updateToast = (suffix = '') => {
      const countPart = totalExpanded > 0 ? `展開${totalExpanded}件 / ` : '';
      toast.textContent = `全展開・読み込み中...（${countPart}最大${maxScrollSeconds}秒 / Escで中断${suffix}）`;
    };

    const isTimeUp = () => Date.now() - startTime >= MAX_SCROLL_DURATION_MS;

    // Initial full expansion pass
    const initialSnapshot = getContentSnapshot(scrollTarget);
    const initialClicked = expandAllCollapsibles(clickedElements, state, true);
    if (initialClicked > 0) {
      totalExpanded += initialClicked;
      updateToast();
      await waitForContentGrowth(scrollTarget, initialSnapshot, 1200);
    }

    while (!aborted && stepCount < MAX_SCROLL_STEPS && !isTimeUp()) {
      if (!scrollTarget.isConnected) {
        scrollTarget = findBestScrollTarget();
      }

      const beforeMetrics = getScrollMetrics(scrollTarget);
      const stepDistance = Math.max(200, Math.floor(beforeMetrics.clientHeight * 0.8));

      scrollTargetBy(scrollTarget, stepDistance);
      stepCount += 1;

      await sleep(SCROLL_INTERVAL_MS);
      if (aborted || isTimeUp()) break;

      // Lightweight check for newly visible buttons / "View more" during scroll
      const midSnapshot = getContentSnapshot(scrollTarget);
      const midClicked = expandAllCollapsibles(clickedElements, state, false);
      if (midClicked > 0) {
        totalExpanded += midClicked;
        updateToast();
        await waitForContentGrowth(scrollTarget, midSnapshot, 1200);
      }

      const afterMetrics = getScrollMetrics(scrollTarget);
      const atBottom = afterMetrics.scrollTop + afterMetrics.clientHeight >= afterMetrics.scrollHeight - 2;

      if (atBottom) {
        if (afterMetrics.scrollHeight > beforeMetrics.scrollHeight) {
          continue;
        }

        // Full scan at the bottom (including clickable div/span "View more")
        const bottomSnapshot = getContentSnapshot(scrollTarget);
        const bottomClicked = expandAllCollapsibles(clickedElements, state, true);
        if (bottomClicked > 0) {
          totalExpanded += bottomClicked;
          updateToast('・追加読み込み確認中');
          const grew = await waitForContentGrowth(scrollTarget, bottomSnapshot, 1800);
          if (grew) {
            continue;
          }
        }

        // Nudge scroll slightly to re-trigger IntersectionObserver / Aura uiScroller
        const nudge = Math.min(120, Math.floor(afterMetrics.clientHeight * 0.2));
        scrollTargetBy(scrollTarget, -nudge);
        await sleep(150);
        if (aborted || isTimeUp()) break;
        scrollTargetBy(scrollTarget, nudge + 40);

        // Wait and verify twice whether lazy-load or delayed "View more" appeared
        let bottomGrew = false;
        for (let check = 0; check < 2; check++) {
          await sleep(350);
          if (aborted || isTimeUp()) break;

          const lateClicked = expandAllCollapsibles(clickedElements, state, true);
          if (lateClicked > 0) {
            totalExpanded += lateClicked;
            updateToast('・追加読み込み確認中');
            await waitForContentGrowth(scrollTarget, bottomSnapshot, 1600);
            bottomGrew = true;
            break;
          }

          const latestMetrics = getScrollMetrics(scrollTarget);
          if (latestMetrics.scrollHeight > afterMetrics.scrollHeight) {
            bottomGrew = true;
            break;
          }
        }

        if (!bottomGrew) {
          break;
        }
      }
    }

    return scrollTarget;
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

      if ((hadAriaExpandedFalse && isNowAriaExpanded) || isNowAriaExpanded || hasCollapseText) {
        try {
          el.click();
        } catch {
          // Ignore click errors
        }
      }
    }

    // 3. Restore original scroll position on the active scroll target
    const target =
      savedState.scrollTarget && savedState.scrollTarget.isConnected
        ? savedState.scrollTarget
        : findBestScrollTarget();
    scrollTargetTo(target, savedState.initialScrollLeft || 0, savedState.initialScrollTop || 0);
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
      scrollTarget: null,
      initialScrollLeft: 0,
      initialScrollTop: 0,
      openedDetails: [],
      clickedToggles: []
    };

    const toast = createToast(`全展開・読み込み中...（最大${maxScrollSeconds}秒 / Escで中断）`);

    const activeScrollTarget = await smartExpandAndScroll(clickedElements, state, toast);

    // Final top-up expansion check & return to top
    if (!aborted) {
      expandAllCollapsibles(clickedElements, state, true);
      scrollTargetTo(activeScrollTarget, state.initialScrollLeft, 0);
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
