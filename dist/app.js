import { escapeHtml as esc } from "./prose.js";
import {
  chapters,
  chapterById,
  entries,
  entryById,
  inChapter,
  number,
  thumbnail,
  trainingFeature,
} from "./content.js";
import { linkedArticleId } from "./article-links.js";
import { readingHref } from "./reading-state.js";

import { colourAt, mountReadingSky } from "./reading-sky.js";
import { mountCurrent } from "./code-current.js";
import { mountPrints } from "./surface-prints.js";
import { flatLeaders } from "./ribbon-callouts.js";
import { followPointer } from "./pointer.js";
import { makeRibbon } from "./ribbon.js";
import { mountModeSwitch } from "./mode-switch.js";
import { shelfMarkup, mountShelf } from "./bookshelf.js";

let ribbon;
const $ = (selector) => document.querySelector(selector);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let currentSection = "";
let spatial = false;
const navLinks = chapters
  .map(
    (ch) =>
      `<a href="#${ch.id}" style="--tab:${ch.light}"><span>${ch.title}</span><em>${String(inChapter(ch.id).length).padStart(2, "0")}</em></a>`,
  )
  .join("");
const chapterRail = $("#chapter-rail");
chapterRail.innerHTML = [{ id: "atlas", title: "本期总览" }, ...chapters]
  .map(
    (ch) =>
      `<a href="#${ch.id}" aria-label="${ch.title}"><span>${ch.title}</span><i aria-hidden="true"></i></a>`,
  )
  .join("");
$(".opening-index").innerHTML = chapters
  .map(
    (ch) =>
      `<a class="opening-link" href="#${ch.id}"><small lang="en">${ch.en}</small><span>${ch.title}</span><i aria-hidden="true">↗</i></a>`,
  )
  .join("");
$("#menu").innerHTML =
  '<a href="#atlas"><span>本期总览</span><em>00</em></a>' +
  navLinks +
  '<a href="/admin/"><span>管理员后台</span><em>↗</em></a>';

function groupArt(entry) {
  return entry.image.startsWith("/media/")
    ? `<img data-cover-print src="${esc(entry.image)}" alt="">`
    : `<canvas data-print="${esc(entry.print || entry.id)}" aria-hidden="true"></canvas>`;
}
function works() {
  return `<div class="works-grid">${inChapter("works")
    .map(
      (e) =>
        `<button class="work-piece" data-open="${e.id}"><div class="work-image">${groupArt(e)}</div><div class="work-copy"><div class="piece-meta">${esc(e.subtitle || e.kind)}<i aria-hidden="true">↗</i></div><h3>${esc(e.title)}</h3><p>${esc(e.text)}</p></div></button>`,
    )
    .join("")}</div>`;
}
function notes() {
  return `<div class="notebook">${inChapter("study")
    .map(
      (e, i) =>
        `<button class="${i === 0 ? "note-feature" : "note-line"}" data-open="${e.id}"><em>${number(i)}</em><div class="note-copy"><small>${e.articles.length} 篇文章</small><h3>${esc(e.title)}</h3></div><div class="note-swatch">${groupArt(e)}</div></button>`,
    )
    .join("")}</div>`;
}
function training() {
  return `<div class="run-display">${inChapter("training")
    .map(
      (e) =>
        `<button class="run-card" data-open="${e.id}"><div class="run-chart">${groupArt(e)}</div><div class="run-copy"><span class="piece-meta">${e.articles.length} 篇文章</span><h3>${esc(e.title)}</h3></div></button>`,
    )
    .join("")}</div>`;
}
function trainingCallout() {
  const topic = entryById.get(trainingFeature?.topicId);
  if (!topic) return "";
  const article = entryById.get(trainingFeature.articleId);
  return `<div class="sky-feature" hidden>
    <button class="sky-feature-topic" data-open="${esc(topic.id)}" aria-label="${esc(topic.title)}" title="${esc(topic.title)}">
      <img src="${esc(thumbnail(topic))}" alt=""><strong>${esc(topic.title)}</strong><span aria-hidden="true">↗</span>
    </button>
    ${article ? `<button class="sky-feature-article" data-open="${esc(article.id)}" title="${esc(article.title)}">${esc(article.title)}</button>` : ""}
  </div>`;
}

const layouts = [
  () => shelfMarkup(inChapter("reading")),
  works,
  notes,
  training,
];
$("#chapters").innerHTML = chapters
  .map(
    (ch, i) =>
      `<section id="${ch.id}" class="chapter" style="--field:${ch.color};--glint:${ch.light}">
    <div class="chapter-grid">
    <div class="exhibit"><header class="chapter-banner"><div class="chapter-heading"><span>${number(i)} / ${ch.en}</span><h2>${ch.title}</h2></div>${ch.id === "training" ? trainingCallout() : ""}</header>
    <div class="chapter-intro"><span>${ch.desc}</span><span>${String(inChapter(ch.id).length).padStart(2, "0")} ${["本藏书", "件作品", "个主题", "个主题"][i]}</span></div>
    ${layouts[i]()}</div></div></section>`,
  )
  .join("");

const openingInk = mountCurrent($(".code-current"));
mountPrints();
const navThreads = flatLeaders(chapterRail);

mountShelf($(".shelf-viewport"));

const world = $("#world");
world.addEventListener('bookgeometrychange', () => ribbon?.refresh());
const sections = [$("#atlas"), ...document.querySelectorAll(".chapter")];
const modeButton = $("#mode");
const updateModeSwitch = mountModeSwitch(modeButton);
const colors = new Map(chapters.map((ch) => [ch.id, ch.color]));
const offsets = new Map();
const topFor = (el) => {
  let y = 0;
  for (let p = el; p; p = p.offsetParent) y += p.offsetTop;
  return y;
};
const navigationLinks = [...chapterRail.children];
let frame = 0,
  chapterTops = [],
  lastColor = "",
  gaze = { x: 0, y: 0, strength: 0 };
const readingSky = mountReadingSky($("#reading-sky"), schedulePosition);
function positionScene() {
  frame = 0;
  const y = window.scrollY;
  const current =
    sections.findLast(
      (section) => offsets.get(section.id) <= y + innerHeight * 0.38,
    ) || sections[0];
  if (currentSection !== current.id) {
    currentSection = current.id;
    chapterRail.dataset.section = current.id;
    if (spatial) ribbon?.request();
    for (const a of navigationLinks) {
      if (a.hash === "#" + current.id)
        a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    }
  }
  const color = spatial
    ? colors.get(current.id) || chapters[0].color
    : colourAt(y + innerHeight * 0.38, chapterTops, innerHeight);
  if (color !== lastColor) {
    document.body.style.setProperty("--current", color);
    document.querySelector('meta[name="theme-color"]').content = color;
    lastColor = color;
  }
  if (!spatial) {
    navThreads.paint(current.id, y);
    readingSky.draw(y, chapterTops, reduced.matches, gaze);
    for (const [i, top] of chapterTops.entries()) {
      if (top - y > innerHeight || y - top > innerHeight) continue;
      const reveal = reduced.matches
        ? 1
        : Math.min(
            1,
            Math.max(0, (y - top + innerHeight * 0.79) / (innerHeight * 0.77)),
          );
      sections[i + 1].style.setProperty(
        "--type-fill",
        (reveal * 100).toFixed(1) + "%",
      );
    }
  }
}
function schedulePosition() {
  if (!frame) frame = requestAnimationFrame(positionScene);
}
function measure() {
  sections.forEach((s) => offsets.set(s.id, topFor(s)));
  chapterTops = chapters.map((ch) => offsets.get(ch.id));
  readingSky.resize(document.documentElement.clientWidth, innerHeight);
  navThreads.measure();
  pageScroll.refresh();
  ribbon?.refresh();
  schedulePosition();
}
new ResizeObserver(measure).observe(world);
document.fonts.ready.then(measure);
window.addEventListener("resize", measure);
// The native scroller drives both the reading sky and the exhibition. No pinning
// or scroll interception: wheel, touch, keyboard and history use one position.
gsap.registerPlugin(ScrollTrigger);
const pageScroll = ScrollTrigger.create({
  start: 0,
  end: "max",
  onUpdate: schedulePosition,
  onRefresh: schedulePosition,
});
document.addEventListener("visibilitychange", schedulePosition);
reduced.addEventListener("change", schedulePosition);
measure();
positionScene();

ribbon = makeRibbon(world, () => {
  openingInk.setPaused(false);
  schedulePosition();
});
const restPointer = followPointer((state) => {
  gaze = state;
  if (!spatial) {
    openingInk.track(state);
    if (scrollY + innerHeight > chapterTops[0]) schedulePosition();
  }
});
function setView(next, immediate = false) {
  if (next) openingInk.setPaused(true);
  else readingSky.draw(scrollY, chapterTops, reduced.matches, gaze);
  spatial = ribbon.set(next, immediate) && next;
  const url = new URL(location.href);
  if (spatial) url.searchParams.set("view", "3d");
  else url.searchParams.delete("view");
  if (url.href !== location.href) history.replaceState(null, "", url);
  updateModeSwitch(spatial, immediate);
  if (next && !spatial) openingInk.setPaused(false);
  positionScene();
}
modeButton.addEventListener("click", () => setView(!spatial));
if (new URLSearchParams(location.search).get("view") === "3d")
  setView(true, true);

function navigate(id, smooth = true) {
  const section = document.getElementById(id);
  const atShelf = id === "bookshelf";
  if (!atShelf && !sections.includes(section)) return;
  if (location.hash !== "#" + id) history.pushState(null, "", "#" + id);
  window.scrollTo({
    top: atShelf
      ? topFor(section) + section.offsetHeight / 2 - innerHeight * 0.61
      : offsets.get(id) || 0,
    behavior: smooth && !reduced.matches ? "smooth" : "instant",
  });
  if (!smooth || reduced.matches) ribbon.snap();
  closeMenu();
}
window.addEventListener("popstate", () => {
  setView(new URLSearchParams(location.search).get("view") === "3d");
  navigate(location.hash.slice(1) || "atlas", false);
  const id = new URLSearchParams(location.search).get("article");
  if (id) openEntry(id);
});
if (location.hash)
  requestAnimationFrame(() => navigate(location.hash.slice(1), false));

function closeMenu() {
  $("#menu").hidden = true;
  $("#menu-toggle").setAttribute("aria-expanded", "false");
}
$("#menu-toggle").addEventListener("click", () => {
  const visible = $("#menu").hidden;
  $("#menu").hidden = !visible;
  $("#menu-toggle").setAttribute("aria-expanded", String(visible));
});
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#menu,#menu-toggle")) closeMenu();
});

function showDialog(dialog) {
  restPointer();
  if (!dialog.open) dialog.showModal();
  document.body.classList.add("modal-open");
}
const search = $("#search");
function openEntry(id) {
  const entry = entryById.get(id);
  if (entry) location.assign(readingHref(entry.kind === "文章" ? { article: id } : { group: id }));
}
function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}
for (const d of [search]) {
  d.addEventListener("click", (e) => {
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        closeDialog(d);
    }
  });
  d.addEventListener("close", () => {
    if (!document.querySelector("dialog[open]"))
      document.body.classList.remove("modal-open");
  });
}
function results() {
  const term = $("#query").value.trim().toLocaleLowerCase();
  const found = entries.filter((e) =>
    [e.title, e.en, e.author, e.kind, chapterById.get(e.chapter).title]
      .filter(Boolean)
      .some((s) => s.toLocaleLowerCase().includes(term)),
  );
  $("#matches").innerHTML = found.length
    ? found
        .map(
          (e) =>
            `<button data-result="${e.id}"><img src="${thumbnail(e)}" alt=""><span>${esc(e.title)}</span><small>${e.kind}</small></button>`,
        )
        .join("")
    : "<p>没有找到相关条目。</p>";
}
function openSearch() {
  closeMenu();
  $("#query").value = "";
  results();
  showDialog(search);
  $("#query").focus();
}
$("#search-toggle").addEventListener("click", openSearch);
$("#query").addEventListener("input", results);

document.addEventListener("click", (e) => {
  const btn = e.target.closest("button,a");
  if (!btn) return;
  const d = btn.dataset;
  const articleId = btn.matches("a") && linkedArticleId(btn.getAttribute("href"));
  if (articleId && entryById.has(articleId)) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openEntry(articleId);
    return;
  }
  if (
    btn.matches('a[href^="#"]') &&
    (btn.hash === "#bookshelf" || sections.some((s) => "#" + s.id === btn.hash))
  ) {
    e.preventDefault();
    navigate(btn.hash.slice(1));
  } else if ("unfold" in d) {
    setView(!spatial);
    modeButton.focus({ preventScroll: true });
  } else if (d.go) navigate(d.go);
  else if (d.open || d.book) openEntry(d.open || d.book);
  else if (d.related) openEntry(d.related);
  else if (d.result) {
    closeDialog(search);
    openEntry(d.result);
  } else if ("dismiss" in d) closeDialog(btn.closest("dialog"));
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "k"
  ) {
    e.preventDefault();
    openSearch();
  }
});
