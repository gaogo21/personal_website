import { chapters, chapterById } from '/chapters.js';
import { escapeHtml as esc, renderDocument } from '/prose.js';
import { linkedArticleId } from '/article-links.js';
import { readingHref, resolveReading } from '/reading-state.js';

const $ = selector => document.querySelector(selector);
const main = $('#reading-main'), content = $('#reading-content');
let groups = [], articles = new Map(), selection = {}, opened = new Set();
const themeButton = $('#theme-toggle');
function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButton.textContent = dark ? '浅色 ◐' : '深色 ◑';
  themeButton.setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式');
  document.querySelector('meta[name="theme-color"]').content = dark ? '#111111' : '#ffffff';
}
themeButton.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('fieldnotes-reading-theme', theme); } catch { /* Reading still works without storage. */ }
  updateThemeButton();
});
updateThemeButton();

function closeNavigation() {
  $('.reading-layout').classList.remove('navigation-open');
  $('#directory-toggle').setAttribute('aria-expanded', 'false');
  main.inert = false;
}
$('#directory-toggle').addEventListener('click', () => {
  const open = $('.reading-layout').classList.toggle('navigation-open');
  $('#directory-toggle').setAttribute('aria-expanded', String(open));
  main.inert = open;
  if (open) $('#reading-topics a[aria-current]')?.focus();
});
matchMedia('(max-width: 760px)').addEventListener('change', closeNavigation);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('.reading-layout').classList.contains('navigation-open')) {
    closeNavigation();
    $('#directory-toggle').focus();
  }
});

function renderTopics() {
  $('#reading-topics').innerHTML = '<p class="column-label">全部主题</p>' + chapters.map(ch =>
    `<a class="topic-link" href="${readingHref({ chapter: ch.id })}" ${selection.chapter === ch.id ? 'aria-current="true"' : ''}>${esc(ch.title)}<span class="topic-en" lang="en">${esc(ch.en)}</span></a>`).join('');
}

function renderDirectory() {
  const chapter = chapterById.get(selection.chapter);
  $('#directory-title').textContent = chapter?.title || '内容目录';
  const term = $('#directory-search').value.trim().toLocaleLowerCase();
  const catalog = groups.filter(g => g.chapter === selection.chapter);
  let matches = 0;
  $('#directory-tree').innerHTML = catalog.map(group => {
    const groupMatches = group.title.toLocaleLowerCase().includes(term);
    const visible = group.articles.filter(a => groupMatches || a.title.toLocaleLowerCase().includes(term));
    if (term && !groupMatches && !visible.length) return '';
    matches++;
    return `<details class="directory-group" data-group="${esc(group.id)}" ${opened.has(group.id) || term ? 'open' : ''}>
      <summary><span>${esc(group.title)}</span><span class="directory-count">${group.articles.length}</span></summary>
      <div class="directory-leaves"><a class="directory-overview" href="${readingHref({ group: group.id })}" ${selection.group?.id === group.id && !selection.article ? 'aria-current="page"' : ''}>目录概览 ↗</a>
      ${visible.map(a => `<a href="${readingHref({ article: a.id })}" ${selection.article?.id === a.id ? 'aria-current="page"' : ''}>${esc(a.title)}</a>`).join('')}
      ${!group.articles.length ? '<p class="directory-empty">暂无已发布文章</p>' : ''}</div></details>`;
  }).join('') || `<p class="directory-empty">${term ? '没有匹配的目录或文章。' : '这个主题还没有内容。'}</p>`;
  $('#directory-tree').querySelectorAll('details').forEach(details => {
    details.addEventListener('toggle', () => {
      if (!details.isConnected) return;
      if ($('#directory-search').value.trim()) return;
      if (details.open) opened.add(details.dataset.group);
      else opened.delete(details.dataset.group);
    });
  });
}
$('#directory-search').addEventListener('input', renderDirectory);

function breadcrumb(chapter, group, article) {
  return `<nav class="reading-breadcrumb" aria-label="当前位置"><a href="${readingHref({ chapter: chapter.id })}">${esc(chapter.title)}</a>
    ${group ? `<span>/</span><a href="${readingHref({ group: group.id })}">${esc(group.title)}</a>` : ''}
    ${article ? `<span>/</span><span aria-current="page">${esc(article.title)}</span>` : ''}</nav>`;
}
function projectLinks(group) {
  return group?.repoUrl || group?.demoUrl ? `<div class="project-links">${group.repoUrl ? `<a href="${esc(group.repoUrl)}" target="_blank" rel="noopener noreferrer">看源码 ↗</a>` : ''}${group.demoUrl ? `<a href="${esc(group.demoUrl)}" target="_blank" rel="noopener noreferrer">看演示 ↗</a>` : ''}</div>` : '';
}
function overviewItem(item, isGroup) {
  return `<a class="overview-item" href="${readingHref(isGroup ? { group: item.id } : { article: item.id })}"><span class="overview-title">${esc(item.title)}<span aria-hidden="true">↗</span></span>
    ${item.summary || (isGroup && item.text) ? `<p>${esc(item.summary || item.text)}</p>` : ''}
    ${isGroup ? `<small>${item.articles.length} 篇文章${item.author ? ' · ' + esc(item.author) : ''}</small>` : ''}</a>`;
}
function referenceList(label, ids) {
  const targets = (ids || []).map(id => articles.get(id)).filter(Boolean);
  return targets.length ? `<section class="article-references" aria-label="${label}"><h2>${label}</h2>${targets.map(a => `<a href="${readingHref({ article: a.id })}"><span>${esc(a.title)}</span><span aria-hidden="true">↗</span></a>`).join('')}</section>` : '';
}
function relatedList(ids) {
  const targets = (ids || []).map(id => articles.get(id) || groups.find(g => g.id === id)).filter(Boolean);
  return targets.length ? `<section class="article-references" aria-label="相关条目"><h2>相关条目</h2>${targets.map(item => `<a href="${readingHref(articles.has(item.id) ? { article: item.id } : { group: item.id })}"><span>${esc(item.title)}</span><span aria-hidden="true">↗</span></a>`).join('')}</section>` : '';
}
function renderContent() {
  const { group, article, error } = selection, chapter = chapterById.get(selection.chapter);
  if (error) {
    document.title = '内容暂不可访问 · Fieldnotes';
    content.innerHTML = `<p class="reading-eyebrow">FIELDNOTES / 阅读</p><h1 id="entry-title">内容暂不可访问</h1><p class="empty-state">${esc(error)}</p><a class="overview-item" href="${readingHref({ chapter: 'study' })}">浏览学习手记 ↗</a>`;
    return;
  }
  const title = article?.title || group?.title || chapter.title;
  document.title = `${title} · Fieldnotes 个人志`;
  $('#home-link').href = '/#' + chapter.id;
  const intro = breadcrumb(chapter, group, article);
  if (article) {
    const index = group.articles.findIndex(a => a.id === article.id);
    const previous = group.articles[index - 1], next = group.articles[index + 1];
    content.innerHTML = `${intro}<p class="reading-eyebrow">${esc(chapter.en.toUpperCase())} / ${esc(group.title)}</p><h1 id="entry-title">${esc(article.title)}</h1>
      <div class="reading-meta"><span>${esc(chapter.title)}</span><span>${String(index + 1).padStart(2, '0')} / ${String(group.articles.length).padStart(2, '0')}</span></div>
      ${article.summary ? `<p class="reading-summary">${esc(article.summary)}</p>` : ''}
      <div class="article-prose">${renderDocument(article.doc, { articles })}</div>
      ${referenceList('本文引用', article.references)}${referenceList('引用本文', article.backlinks)}${relatedList(article.related)}
      <nav class="reading-pagination" aria-label="继续阅读">
      ${previous ? `<a href="${readingHref({ article: previous.id })}"><small>← 上一篇</small>${esc(previous.title)}</a>` : ''}
      ${next ? `<a class="next" href="${readingHref({ article: next.id })}"><small>下一篇 →</small>${esc(next.title)}</a>` : ''}</nav>`;
  } else {
    const items = group ? group.articles : groups.filter(g => g.chapter === chapter.id);
    content.innerHTML = `${intro}<p class="reading-eyebrow">${esc(chapter.en.toUpperCase())} / ${group ? '目录概览' : '主题概览'}</p><h1 id="entry-title">${esc(title)}</h1>
      <div class="reading-meta"><span>${group ? `${items.length} 篇文章` : `${items.length} 个目录`}</span>${group?.author ? `<span>${esc(group.author)}</span>` : ''}</div>
      <p class="reading-summary">${esc(group?.text || chapter.desc)}</p>${projectLinks(group)}
      <div class="overview-list">${items.map(item => overviewItem(item, !group)).join('') || '<p class="empty-state">暂无已发布文章。</p>'}</div>${relatedList(group?.related)}`;
  }
}

function render({ focus = false, scroll = 0 } = {}) {
  const previousChapter = selection.chapter;
  selection = resolveReading(groups, chapters, new URLSearchParams(location.search));
  if (previousChapter !== selection.chapter) {
    opened = new Set();
    $('#directory-search').value = '';
    $('.reading-directory').scrollTop = 0;
  }
  if (selection.group) opened.add(selection.group.id);
  renderTopics();
  renderDirectory();
  renderContent();
  content.setAttribute('aria-busy', 'false');
  main.scrollTop = scroll;
  if (location.hash) {
    try { document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ block: 'start' }); } catch { /* Invalid fragments do not prevent reading. */ }
  }
  const active = $('#directory-tree a[aria-current="page"]');
  if (active) {
    const container = $('.reading-directory'), rect = active.getBoundingClientRect(), bounds = container.getBoundingClientRect();
    if (rect.bottom > bounds.bottom || rect.top < bounds.top) container.scrollTop += rect.top - bounds.top - 110;
  }
  if (focus) {
    const heading = $('#entry-title');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
  const href = link.getAttribute('href'), legacyId = linkedArticleId(href);
  const url = new URL(legacyId ? readingHref({ article: legacyId }) : href, location.href);
  if (url.origin !== location.origin || url.pathname !== '/read/') return;
  event.preventDefault();
  // Let heading fragments in the current article scroll without resetting its state.
  if (url.search === location.search && url.hash) {
    history.pushState({ scroll: main.scrollTop }, '', url);
    try { document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ block: 'start' }); } catch { /* Ignore malformed fragments. */ }
    return;
  }
  history.replaceState({ scroll: main.scrollTop }, '', location.href);
  history.pushState({ scroll: 0 }, '', url);
  $('#directory-search').value = '';
  closeNavigation();
  render({ focus: true });
});
history.scrollRestoration = 'manual';
window.addEventListener('popstate', event => { closeNavigation(); render({ focus: true, scroll: event.state?.scroll || 0 }); });

async function load() {
  try {
    const response = await fetch('/api/site', { cache: 'no-store' });
    if (!response.ok) throw Error();
    const site = await response.json();
    groups = site.groups;
    articles = new Map(groups.flatMap(g => g.articles).map(a => [a.id, a]));
    render();
  } catch {
    content.setAttribute('aria-busy', 'false');
    content.innerHTML = '<h1>内容暂时无法载入</h1><p class="empty-state" role="alert">请检查连接后重试。</p><button class="retry-button" id="retry-load">重新载入</button>';
    $('#retry-load').addEventListener('click', load);
  }
}
renderTopics();
load();
