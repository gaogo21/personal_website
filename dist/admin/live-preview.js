import { articleContents } from "../article-reader.js";
import { articleReferences, linkedArticleId } from "../article-links.js";
import { chapterById } from "../chapters.js";
import { enhanceCodeBlocks } from '../code-blocks.js';

// Preserve existing image and video elements as the surrounding text changes.
function patchChildren(parent, incoming) {
  for (let i = 0; i < incoming.childNodes.length; i++) {
    const next = incoming.childNodes[i];
    const current = parent.childNodes[i];
    if (!current) {
      parent.append(next.cloneNode(true));
    } else if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
      current.replaceWith(next.cloneNode(true));
    } else if (current.nodeType === Node.TEXT_NODE) {
      if (current.textContent !== next.textContent) current.textContent = next.textContent;
    } else if (current.nodeType === Node.ELEMENT_NODE) {
      if (current.matches('.reading-code')) {
        if (current.dataset.language !== next.dataset.language || current.querySelector('pre code')?.textContent !== next.querySelector('pre code')?.textContent)
          current.replaceWith(next.cloneNode(true));
        continue;
      }
      for (const attr of [...current.attributes])
        if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
      for (const attr of next.attributes)
        if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
      patchChildren(current, next);
    }
  }
  while (parent.childNodes.length > incoming.childNodes.length) parent.lastChild.remove();
}

export function mountLivePreview({ root, button, editor, getArticle, getCatalog, mediaUrl, openReference }) {
  const main = root.closest(".main");
  const paper = root.querySelector(".paper");
  const body = paper.querySelector(".tiptap");
  const panel = root.querySelector(".live-preview");
  const frame = panel.querySelector("iframe");
  const mobile = matchMedia("(max-width: 1000px)");
  const events = new AbortController();
  let opened = false, ready = false, disposed = false, composing = false;
  let timer, scrollFrame, mainScroll = 0, sourceScroll = 0, following = true;

  function syncScroll() {
    scrollFrame = 0;
    if (!opened || !ready || mobile.matches || !following) return;
    const source = [...body.children];
    const targets = frame.contentDocument.querySelector(".article-prose")?.children;
    if (!source.length || !targets?.length) return;
    const line = paper.getBoundingClientRect().top + root.querySelector(".writing-tools").offsetHeight + 12;
    const index = Math.max(0, source.findLastIndex(node => node.getBoundingClientRect().top <= line));
    const from = source[index].getBoundingClientRect();
    const target = targets[Math.min(index, targets.length - 1)].getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (line - from.top) / Math.max(1, from.height)));
    frame.contentWindow.scrollTo(0, frame.contentWindow.scrollY + target.top + fraction * target.height - 24);
  }
  function scheduleScroll() {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(syncScroll);
  }
  function render() {
    timer = undefined;
    if (!opened || !ready || disposed || composing) return;
    const value = getArticle();
    const catalog = getCatalog();
    const parent = catalog.groups.find(group => group.id === value.parent);
    const index = new Map(catalog.articles.map(article => [article.id, article]));
    if (value.id) index.set(value.id, value);
    const entry = {
      ...value,
      references: articleReferences(value.doc, value.id),
      backlinks: catalog.articles.filter(article =>
        article.id !== value.id && article.references?.includes(value.id)).map(article => article.id),
    };
    const doc = frame.contentDocument;
    const content = doc.querySelector("[data-preview-content]");
    const next = doc.createElement("div");
    next.innerHTML = articleContents(entry, chapterById.get(parent.chapter), index, mediaUrl);
    const scroll = frame.contentWindow.scrollY;
    patchChildren(content, next);
    enhanceCodeBlocks(content);
    const cover = doc.querySelector(".preview-cover img");
    const src = value.image || parent.image;
    if (cover.getAttribute("src") !== src) cover.setAttribute("src", src);
    frame.contentWindow.scrollTo(0, scroll);
  }
  function requestUpdate() {
    clearTimeout(timer);
    if (opened && !composing) timer = setTimeout(render, 150);
  }
  function editorAnchor() {
    if (mobile.matches) return null;
    const container = opened ? paper : main;
    if (!container.scrollTop) return null;
    const inset = root.querySelector(".writing-tools").offsetHeight + (opened ? 0 : main.querySelector(".editor-top").offsetHeight);
    const line = container.getBoundingClientRect().top + inset + 12;
    const blocks = [...body.children];
    const index = blocks.findLastIndex(node => node.getBoundingClientRect().top <= line);
    if (index < 0) return null;
    const rect = blocks[index].getBoundingClientRect();
    return { index, fraction: Math.min(1, (line - rect.top) / Math.max(1, rect.height)) };
  }
  function initialize() {
    frame.onload = () => {
      if (disposed) return;
      ready = true;
      const doc = frame.contentDocument;
      doc.addEventListener("click", event => {
        const link = event.target.closest("a");
        if (!link) return;
        const id = linkedArticleId(link.getAttribute("href"));
        if (id) {
          event.preventDefault();
          openReference(id);
        } else if (!link.getAttribute("href").startsWith("#")) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      });
      doc.addEventListener("wheel", () => { following = false; }, { passive: true });
      doc.addEventListener("touchmove", () => { following = false; }, { passive: true });
      doc.addEventListener("load", () => { if (following) scheduleScroll(); }, true);
      render();
    };
    frame.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <base href="/"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/article-tables.css"><link rel="stylesheet" href="/admin/editor/code-block.css"><style>
      html,body{background:#f1f0e7;color:#23251e;--line:#262d2238}
      body{padding-bottom:40px}.reader-copy{padding:24px;min-width:0}
      .preview-cover{margin-bottom:20px}.preview-cover img{display:block;width:100%;max-height:180px;object-fit:contain}
      .article-prose :is(img,video){height:auto;max-width:100%}
      .reader-copy #entry-title{overflow-wrap:anywhere}
      </style></head><body><main class="reader-copy"><div class="preview-cover"><img alt=""></div><div data-preview-content></div></main></body></html>`;
  }
  function toggle() {
    const anchor = editorAnchor();
    opened = !opened;
    if (opened) sourceScroll = mainScroll = main.scrollTop;
    panel.hidden = !opened;
    root.classList.toggle("preview-open", opened);
    main.classList.toggle("preview-layout", opened);
    button.setAttribute("aria-pressed", String(opened));
    button.setAttribute("aria-expanded", String(opened));
    if (opened) {
      paper.scrollTop = mainScroll;
      if (!frame.hasAttribute("srcdoc")) initialize();
      else render();
    } else {
      clearTimeout(timer);
      main.scrollTop = mobile.matches ? mainScroll : sourceScroll;
      editor.focusSelection();
    }
    if (anchor) {
      const container = opened ? paper : main;
      const inset = root.querySelector(".writing-tools").offsetHeight + (opened ? 0 : main.querySelector(".editor-top").offsetHeight);
      const rect = body.children[anchor.index].getBoundingClientRect();
      container.scrollTop += rect.top + anchor.fraction * rect.height - container.getBoundingClientRect().top - inset - 12;
    }
  }
  body.addEventListener("compositionstart", () => {
    composing = true;
    clearTimeout(timer);
  }, { signal: events.signal });
  body.addEventListener("compositionend", () => {
    composing = false;
    requestUpdate();
  }, { signal: events.signal });
  paper.addEventListener("scroll", () => {
    if (!opened || mobile.matches) return;
    sourceScroll = paper.scrollTop;
    following = true;
    scheduleScroll();
  }, { passive: true, signal: events.signal });
  mobile.addEventListener("change", () => {
    if (opened && !mobile.matches) paper.scrollTop = sourceScroll;
  }, { signal: events.signal });
  panel.querySelector("[data-return-editor]").onclick = toggle;
  return {
    toggle,
    requestUpdate,
    dispose() {
      disposed = true;
      opened = false;
      events.abort();
      clearTimeout(timer);
      cancelAnimationFrame(scrollFrame);
      main.classList.remove("preview-layout");
      frame.onload = null;
    },
  };
}
