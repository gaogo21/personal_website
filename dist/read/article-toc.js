import { escapeHtml as esc } from '/prose.js';

export function mountArticleToc({ layout, main, content, mobile, closeNavigation }) {
  const panel = document.querySelector('#article-toc');
  const list = document.querySelector('#article-toc-links');
  const toggle = document.querySelector('#article-toc-toggle');
  const restore = document.querySelector('#article-toc-restore');
  const resizer = document.querySelector('#article-toc-resize');
  const navigation = document.querySelector('#reading-navigation');
  let articleId = null, collapsed = false, headings = [], links = [], active = null, frame = 0;
  let preferredWidth = null, drag = null;
  try {
    const saved = Number(localStorage.getItem('fieldnotes-reading-toc-width'));
    if (Number.isFinite(saved) && saved >= 160 && saved <= 520) preferredWidth = saved;
  } catch { /* Resizing also works without storage. */ }

  function update() {
    const expanded = !!articleId && !collapsed;
    layout.dataset.articleToc = articleId ? (expanded ? 'expanded' : 'collapsed') : 'absent';
    panel.hidden = !expanded;
    panel.inert = !expanded || (mobile.matches && layout.classList.contains('navigation-open'));
    restore.hidden = !articleId || expanded;
    for (const button of [toggle, restore]) {
      button.setAttribute('aria-expanded', String(expanded));
      button.setAttribute('aria-label', expanded ? '收起本文目录' : '展开本文目录');
      button.title = button.getAttribute('aria-label');
    }
    if (!expanded) finishResize(false);
    applyWidth();
    schedule();
  }

  function updateActive() {
    frame = 0;
    if (!headings.length || panel.hidden) return;
    const line = main.getBoundingClientRect().top + 32;
    let index = 0;
    for (let i = 0; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top > line) break;
      index = i;
    }
    const current = links[index];
    if (current === active) return;
    active?.removeAttribute('aria-current');
    current.setAttribute('aria-current', 'location');
    active = current;
    const rect = current.getBoundingClientRect(), bounds = list.getBoundingClientRect();
    if (rect.top < bounds.top) list.scrollTop += rect.top - bounds.top;
    else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(updateActive);
  }

  function widthLimits() {
    const available = layout.clientWidth - navigation.getBoundingClientRect().width;
    const bodyWidth = Math.min(360, available * .55);
    return { min: 160, max: Math.max(160, Math.min(520, Math.floor(available - bodyWidth))) };
  }

  function applyWidth() {
    resizer.hidden = mobile.matches;
    if (mobile.matches) return;
    if (preferredWidth === null) layout.style.removeProperty('--toc-width');
    const defaultWidth = parseFloat(getComputedStyle(layout).getPropertyValue('--toc-width')) || 220;
    const { min, max } = widthLimits();
    const width = Math.round(Math.max(min, Math.min(max, preferredWidth ?? defaultWidth)));
    if (preferredWidth !== null || width !== defaultWidth) layout.style.setProperty('--toc-width', width + 'px');
    resizer.setAttribute('aria-valuemin', String(min));
    resizer.setAttribute('aria-valuemax', String(max));
    resizer.setAttribute('aria-valuenow', String(width));
    resizer.setAttribute('aria-valuetext', width + ' 像素');
    schedule();
  }

  function saveWidth() {
    try {
      if (preferredWidth === null) localStorage.removeItem('fieldnotes-reading-toc-width');
      else localStorage.setItem('fieldnotes-reading-toc-width', String(preferredWidth));
    } catch { /* Keep the chosen width for this page when storage is unavailable. */ }
  }

  function finishResize(commit) {
    if (!drag) return;
    const previous = drag;
    drag = null;
    document.documentElement.classList.remove('resizing-article-toc');
    if (resizer.hasPointerCapture(previous.id)) resizer.releasePointerCapture(previous.id);
    if (commit) saveWidth();
    else { preferredWidth = previous.preference; applyWidth(); }
  }

  resizer.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false || mobile.matches || panel.hidden) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX, width: panel.getBoundingClientRect().width, preference: preferredWidth };
    resizer.focus({ preventScroll: true });
    resizer.setPointerCapture(event.pointerId);
    document.documentElement.classList.add('resizing-article-toc');
  });
  resizer.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { min, max } = widthLimits();
    preferredWidth = Math.round(Math.max(min, Math.min(max, drag.width + event.clientX - drag.x)));
    applyWidth();
  });
  resizer.addEventListener('pointerup', event => { if (event.pointerId === drag?.id) finishResize(true); });
  resizer.addEventListener('pointercancel', event => { if (event.pointerId === drag?.id) finishResize(false); });
  resizer.addEventListener('lostpointercapture', () => finishResize(false));
  resizer.addEventListener('dblclick', () => { preferredWidth = null; saveWidth(); applyWidth(); });
  resizer.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); finishResize(false); return; }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || mobile.matches) return;
    event.preventDefault();
    const { min, max } = widthLimits();
    const width = panel.getBoundingClientRect().width;
    const step = event.shiftKey ? 32 : 16;
    preferredWidth = event.key === 'Home' ? min : event.key === 'End' ? max : Math.max(min, Math.min(max, width + (event.key === 'ArrowRight' ? step : -step)));
    applyWidth();
    saveWidth();
  });
  const resizeObserver = new ResizeObserver(() => applyWidth());
  resizeObserver.observe(layout);
  resizeObserver.observe(navigation);
  mobile.addEventListener('change', () => { finishResize(false); applyWidth(); });
  window.addEventListener('blur', () => finishResize(false));

  for (const button of [toggle, restore]) {
    button.addEventListener('click', () => {
      if (mobile.matches) closeNavigation();
      collapsed = !collapsed;
      update();
      (collapsed ? restore : toggle).focus({ preventScroll: true });
    });
  }
  main.addEventListener('scroll', schedule, { passive: true });
  content.addEventListener('load', schedule, true);
  window.addEventListener('resize', schedule, { passive: true });
  update();

  return {
    render(article) {
      if (articleId !== (article?.id || null)) collapsed = false;
      articleId = article?.id || null;
      active = null;
      headings = articleId ? [...content.querySelectorAll('.article-prose :is(h1,h2,h3,h4,h5,h6)')] : [];
      if (articleId && !headings.length) headings = [content.querySelector('#entry-title')].filter(Boolean);
      const ids = new Set();
      for (let index = 0; index < headings.length; index++) {
        const heading = headings[index];
        if (!heading.id || ids.has(heading.id)) heading.id = 'article-section-' + (index + 1);
        ids.add(heading.id);
      }
      const baseLevel = Math.min(...headings.map(heading => Number(heading.tagName.slice(1))));
      list.innerHTML = headings.map(heading => {
        const level = Number(heading.tagName.slice(1)) - baseLevel;
        return `<a href="#${encodeURIComponent(heading.id)}" style="--toc-level:${level}">${esc(heading.textContent.trim() || '未命名标题')}</a>`;
      }).join('');
      links = [...list.querySelectorAll('a')];
      list.scrollTop = 0;
      update();
    },
    schedule,
  };
}
