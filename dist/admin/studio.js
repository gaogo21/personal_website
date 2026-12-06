import {
  workshopFields,
  bindWorkshop,
  previewBook,
} from "./catalog-import.js";
import { generationFields, bindGenerationForm, createGenerationTasks } from "./image-generation.js";
import { randomUUID } from './uuid.js';
import { enhanceCodeBlocks } from '../code-blocks.js';
import { draftsFor, draftSession } from "./local-drafts.js";
import { writingImages } from "./writing-images.js";
import { icon } from "./icons.js";
import { escapeHtml as esc } from "../prose.js";
import { shelfMarkup, mountShelf } from "../bookshelf.js";
import { createBodyEditor } from "./editor/editor.bundle.js";
import { articleContents } from "../article-reader.js";
import { articleHref, articleReferences, linkedArticleId } from "../article-links.js";
import { chapterById } from "../chapters.js";
import { mountLivePreview } from "./live-preview.js";

const app = document.querySelector("#app"),
  notice = document.querySelector("#notice");
const chapters = {
  reading: ["个人书架", "书籍"],
  study: ["学习手记", "主题"],
  training: ["健身记录", "主题"],
  works: ["创意工坊", "项目"],
};
const channel =
  "BroadcastChannel" in window
    ? new BroadcastChannel("fieldnotes-publication")
    : null;
let catalog,
  section = "reading",
  selected,
  editor,
  editing,
  images,
  livePreview,
  formattingObserver,
  localDraft,
  snapshotRevision = 0,
  backedUp = false,
  dirty = false,
  view = "",
  route = "",
  busy = false,
  shelfEvents,
  timer,
  routeSeq = 0;
const selectedIn = {},
  scrollBySection = {};
const emptyDoc = () => ({ type: "doc", content: [] });
const pathFor = (section, id) => "#" + [section, id].filter(Boolean).join("/");
const group = () => catalog.groups.find((g) => g.id === selected);
const children = (id) => catalog.articles.filter((a) => a.parent === id);
const ctl = (action, label, glyph, cls = "", text = false) =>
  `<button type="button" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}" class="${cls}">${icon(glyph)}${text ? "<span>" + esc(label) + "</span>" : ""}</button>`;
function tell(text, error = false) {
  clearTimeout(timer);
  notice.textContent = text;
  notice.classList.toggle("error", error);
  notice.classList.add("show");
  timer = setTimeout(
    () => notice.classList.remove("show"),
    error ? 6000 : 2600,
  );
}
async function api(path, options) {
  const res = await fetch("/api/" + path, options);
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "请求失败，请重试。");
  return data;
}
const post = (path, data) =>
  api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
async function upload(file, imageId) {
  if (!file?.size) throw Error("请选择文件。");
  if (file.size > (file.type.startsWith("video/") ? 32 : 12) * 1024 * 1024)
    throw Error("图片最大 12 MB，视频最大 32 MB。");
  return api("admin/media", {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      ...(imageId ? { "X-Image-Id": imageId } : {}),
    },
    body: file,
  });
}
let generationSignature = null, pendingGeneratedBooks = false;
const generationTasks = createGenerationTasks({
  api,
  onError: message => tell(message, true),
  async onUpdate({ jobs, completed }) {
    if (!catalog) return;
    const signature = jobs.filter(job => job.status === "succeeded").map(job => job.id + ":" + job.updatedAt).join("|");
    if ((generationSignature !== null && signature !== generationSignature) || completed.length) {
      const latest = await api("admin/catalog");
      if (!catalog) return;
      catalog = latest;
      pendingGeneratedBooks = true;
      channel?.postMessage("published");
    }
    generationSignature = signature;
    if (pendingGeneratedBooks && view !== "writer" && !busy && !document.querySelector("dialog[open]")) {
      pendingGeneratedBooks = false;
      await loadRoute();
    }
    if (completed.length) tell(completed.length === 1 ? "《" + completed[0].title + "》已生成并上架" : completed.length + " 本书已生成并上架");
  },
});
function changed() {
  dirty = true;
  const b = app.querySelector("#save-state");
  if (b) b.textContent = "未保存";
}
function checkpoint() {
  if (!dirty || !localDraft || !editor) return;
  const revision = ++snapshotRevision;
  const doc = editor.getJSON();
  backedUp = false;
  localDraft
    .write(doc, images.snapshot(doc))
    .then(() => {
      if (revision !== snapshotRevision || !dirty) return;
      backedUp = true;
      app.querySelector("#save-state").textContent = "已暂存到本机";
    })
    .catch(() => {
      if (revision === snapshotRevision && dirty)
        tell("本机暂存失败，请手动保存草稿。", true);
    });
}
function resetView() {
  ++snapshotRevision;
  backedUp = false;
  formattingObserver?.disconnect();
  formattingObserver = null;
  livePreview?.dispose();
  livePreview = null;
  images?.dispose();
  images = localDraft = null;
  if (shelfEvents) {
    shelfEvents.abort();
    shelfEvents = null;
  }
  editor?.destroy();
  editor = null;
  editing = null;
  dirty = false;
}
function leaveOkay() {
  return (
    !busy &&
    (!dirty || backedUp || confirm("离开会丢失尚未保存的修改。继续离开？"))
  );
}
function go(hash) {
  if (!leaveOkay()) return;
  if (location.hash === hash) return;
  history.pushState(null, "", location.pathname + hash);
  loadRoute().catch((error) => tell(error.message, true));
}
window.addEventListener("popstate", () => {
  if (!leaveOkay()) {
    history.pushState(null, "", location.pathname + route);
    return;
  }
  document.querySelector("dialog[open]")?.close();
  loadRoute().catch((error) => tell(error.message, true));
});
window.addEventListener("beforeunload", (e) => {
  if (dirty && !backedUp) {
    e.preventDefault();
    e.returnValue = "";
  }
});
function login(setup) {
  resetView();
  view = "login";
  app.innerHTML = `<main class="auth"><aside class="auth-rail">${brand()}<a class="auth-home" href="/">${icon("eye")} 查看前台</a></aside><div class="auth-work"><div class="login-header">${icon("lock")} 内容工作室</div><div class="auth-layout"><div class="login-art" aria-hidden="true"><img src="/assets/books/1.svg" alt=""><img src="/assets/books/2.svg" alt=""><img src="/assets/books/3.svg" alt=""><img src="/assets/books/4.svg" alt=""><img src="/assets/books/5.svg" alt=""></div><form class="auth-card"><div class="auth-brand"><img src="/admin/mark.svg" alt=""> Fieldnotes</div><div class="auth-mark">${icon("lock")}</div><h1>${setup ? "创建管理员账号" : "管理员登录"}</h1><p>${setup ? "设置用户名和密码，开始管理这本个人志。" : "登录内容工作室。"}</p><label>管理员用户名<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="64" placeholder="${setup ? "设置你的用户名" : "输入用户名"}"></label><label>管理员密码<input type="password" name="password" autocomplete="${setup ? "new-password" : "current-password"}" required minlength="${setup ? 10 : 1}" maxlength="256" placeholder="${setup ? "至少 10 个字符" : "输入密码"}"></label>${setup ? '<label>确认密码<input name="confirm" type="password" autocomplete="new-password" required></label>' : ""}<p class="inline-error" role="alert"></p><button class="primary">${icon("right")}${setup ? "创建管理员" : "登录"}</button><a href="/">返回个人志</a></form></div></div></main>`;
  app.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    f.querySelector("button").disabled = true;
    try {
      if (setup && !f.elements.username.value.trim())
        throw Error("请输入管理员用户名。");
      if (setup && f.password.value !== f.confirm.value)
        throw Error("两次输入的密码不一致。");
      await post(setup ? "setup" : "login", {
        username: f.elements.username.value.trim(),
        password: f.elements.password.value,
      });
      catalog = await api("admin/catalog");
      await loadRoute();
      generationSignature = null;
      generationTasks.start();
    } catch (err) {
      f.querySelector(".inline-error").textContent = err.message;
    } finally {
      f.querySelector("button").disabled = false;
    }
  };
}
function brand() {
  return '<div class="brand"><img src="/admin/mark.svg" alt=""><strong>Fieldnotes</strong></div>';
}

let collapsed = localStorage.getItem("studio-nav") === "compact";
let shelfMode = localStorage.getItem("studio-books") === "shelf";
let outlineCollapsed = false;
try { outlineCollapsed = localStorage.getItem("studio-outline") === "collapsed"; } catch { /* The outline also works without storage. */ }

function shell(main) {
  const links = Object.entries(chapters)
    .map(
      ([key, [title]]) =>
        `<button data-section="${key}" aria-label="${title}" title="${title}" aria-current="${key === section ? "page" : "false"}">
       ${icon(key)}<span>${title}</span><small>${catalog.groups.filter((g) => g.chapter === key).length}</small>
     </button>`,
    )
    .join("");
  app.innerHTML = `<div class="studio${collapsed ? " compact" : ""}">
    <aside class="sidebar"><div class="brand-row">${brand()}${ctl("collapse", collapsed ? "展开导航" : "收起导航", "panel", "side-icon")}</div>
      <button class="quick-search" data-action="search" title="搜索内容 (⌘ / Ctrl + K)" aria-label="搜索内容">${icon("search")}<span>搜索内容</span><kbd>⌘K</kbd></button>
      <nav id="chapter-nav" aria-label="内容板块">${links}</nav>
      <div class="side-bottom"><a href="/" target="_blank" rel="noopener" aria-label="查看前台" title="查看前台">${icon("eye")}<span>查看前台</span></a>
        <div class="account"><i>${icon("account")}</i><span>admin</span>${ctl("logout", "退出登录", "exit", "side-icon")}</div></div>
    </aside><main class="main">${main}</main></div>`;
  const toggle = app.querySelector("[data-action=collapse]");
  toggle.setAttribute("aria-controls", "chapter-nav");
  toggle.setAttribute("aria-expanded", String(!collapsed));
}
function breadcrumb(last = "") {
  return `<div class="crumb">${icon(section)}<span>${chapters[section][0]}</span>${last ? icon("right") + "<strong>" + esc(last) + "</strong>" : ""}</div>`;
}
function statusLabel(state) {
  return `<span class="status ${state === "已发布" ? "live" : state === "草稿" ? "draft" : "revised"}">${esc(state)}</span>`;
}
function detail() {
  const g = group();
  if (!g) return "";
  const articles = children(g.id);
  const isBook = section === "reading";
  return `<section class="detail" aria-label="条目详情">
    ${isBook ? `<div class="object-title"><small>书籍名称</small><h1>${esc(g.title)}</h1></div>` : ""}
    ${isBook && g.text ? `<p class="description">${esc(g.text)}</p>` : ""}
    <div class="list-heading"><h2>${icon("article")}${isBook ? "文章目录" : esc(g.title)} <small>${articles.length} 篇</small></h2>${ctl("new-article", "写文章", "edit", "primary action", true)}</div>
    ${!isBook && g.text ? `<p class="description">${esc(g.text)}</p>` : ""}
    <div class="article-list">${articles.length ? articles.map((a) => `<button class="article-row" data-article="${a.id}" title="编辑文章"><img src="${esc(a.image || g.thumbnail || g.image)}" alt=""><span class="row-copy"><strong>${esc(a.title)}</strong>${statusLabel(a.state)}</span>${icon("right")}</button>`).join("") : '<p class="empty">暂无文章</p>'}</div>
  </section>`;
}
function inspector() {
  const g = group();
  if (!g) return "";
  const articles = children(g.id),
    unit = chapters[section][1];
  const rows = [
    ["板块", chapters[section][0]],
    ["类型", unit],
    ["作者", g.author],
    ["分类", g.category],
    ["副标题", g.subtitle],
  ].filter(([, value]) => value);
  return `<div class="availability"><i></i>前台可见</div><div class="inspect-row">${icon("article")}<span>${articles.length} 篇文章</span></div>
    <section><div class="inspector-heading"><h2>${unit}资料</h2>${ctl("edit-group", "编辑" + unit, "edit", "icon-only")}</div>
    <dl>${rows.map(([key, value]) => `<div><dt>${key}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></section>
    <section><h2>发布情况</h2><dl><div><dt>已发布</dt><dd>${articles.filter((a) => a.state !== "草稿").length}</dd></div><div><dt>草稿</dt><dd>${articles.filter((a) => a.state === "草稿").length}</dd></div></dl></section>`;
}
function gallery(list) {
  const g = group();
  if (!g) return "";
  // Keep every cover on one horizontal strip, including when a collection grows.
  const other = list.filter((item) => item.id !== g.id);
  const tiles = other.map(
    (item) =>
      `<button class="tile" data-select="${item.id}" title="${esc(item.title)}" aria-label="${esc(item.title)}"><img src="${esc(item.thumbnail || item.image)}" alt="" loading="lazy"></button>`,
  );
  tiles.splice(
    Math.min(7, tiles.length),
    0,
    ctl("new-group", "新增" + chapters[section][1], "plus", "tile add-tile"),
  );
  return `<div class="gallery">
    <button class="hero-tile" data-action="edit-group" aria-label="编辑当前书籍" title="编辑${esc(g.title)}"><img class="cover-wash" src="${esc(g.thumbnail || g.image)}" alt=""><img class="cover-front" src="${esc(g.image)}" alt="${esc(g.title)}"></button>
    <div class="tiles" tabindex="0" aria-label="选择${chapters[section][1]}">${tiles.join("")}</div></div>`;
}
function topicDirectory(list) {
  const [name, unit] = chapters[section];
  const rows = list.map((g) => {
    const articles = children(g.id);
    const published = articles.filter((a) => a.state !== "草稿").length;
    return `<button class="article-row topic-choice" data-select="${g.id}" aria-pressed="${g.id === selected}">
      <img src="${esc(g.thumbnail || g.image)}" alt=""><span class="row-copy"><strong>${esc(g.title)}</strong><small>${articles.length} 篇文章</small></span>
      <span class="status ${published ? "live" : "draft"}">${published ? "已发布 " + published + " 篇" : "暂无发布"}</span>${icon("right")}</button>`;
  });
  return `<header class="overview-title"><h1>${name}</h1><p>${list.length} 个${unit} · ${list.reduce((sum, g) => sum + children(g.id).length, 0)} 篇文章</p></header>
    ${section === "training" ? `<form class="training-feature-form">
      <label for="featured-topic">本章推荐主题</label>
      <select id="featured-topic" name="topicId" aria-describedby="feature-hint"><option value="">不推荐主题</option>${list.map((g) =>
        `<option value="${esc(g.id)}"${g.id === catalog.trainingTopicId ? " selected" : ""}>${esc(g.title)}</option>`).join("")}</select>
      <button type="submit" class="soft action" disabled>保存推荐</button>
      <small id="feature-hint">所选主题和最新发布的文章会在前台星图中突出显示。</small></form>` : ""}
    <div class="list-heading"><h2>${icon("folder")}${unit}列表</h2>${ctl("new-group", "新增" + unit, "plus", "soft action", true)}</div>
    <div class="article-list topic-directory">${rows.join("") || '<p class="empty">暂无条目</p>'}</div>`;
}
function collection() {
  const list = catalog.groups.filter((g) => g.chapter === section),
    unit = chapters[section][1];
  view = "collection";
  const toggler =
    section === "reading"
      ? ctl(
          "shelf-mode",
          shelfMode ? "切换封面图库" : "切换立体书架",
          shelfMode ? "grid" : "reading",
          "icon-only",
        )
      : "";
  const at = list.findIndex((g) => g.id === selected);
  const picker =
    section !== "reading"
      ? topicDirectory(list)
      : shelfMode
        ? `<div class="admin-shelf">${shelfMarkup(list)}</div>`
        : gallery(list);
  shell(`<div class="topline">${breadcrumb()}<div class="toolbar"><div class="pill-tools">
    <a href="/#${section === "reading" ? "bookshelf" : section}" class="icon-only" target="_blank" rel="noopener" title="在前台查看" aria-label="在前台查看">${icon("eye")}</a>${toggler}${ctl("new-group", "新增" + unit, "plus", "icon-only")}</div>
    <div class="pill-tools steps"><button data-action="previous" title="上一个${unit}" aria-label="上一个${unit}" ${at <= 0 ? "disabled" : ""}>${icon("up")}</button><button data-action="next" title="下一个${unit}" aria-label="下一个${unit}" ${at >= list.length - 1 ? "disabled" : ""}>${icon("down")}</button></div></div></div>
    <div class="canvas${section === "reading" ? "" : " overview"}"><div class="primary-column">${picker}
    <div id="detail">${detail()}</div></div><aside class="inspector">${inspector()}</aside></div>`);
  const rail = app.querySelector(".shelf-viewport");
  const featureForm = app.querySelector(".training-feature-form");
  if (featureForm) {
    const picker = featureForm.elements.topicId;
    const save = featureForm.querySelector("button");
    picker.onchange = () => { save.disabled = picker.value === catalog.trainingTopicId; };
    featureForm.onsubmit = async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      busy = true;
      picker.disabled = save.disabled = true;
      try {
        const result = await post("admin/training-feature", { topicId: picker.value });
        catalog.trainingTopicId = result.topicId;
        channel?.postMessage("published");
        tell("本章推荐已保存");
      } catch (err) {
        tell(err.message, true);
      } finally {
        busy = false;
        picker.disabled = false;
        save.disabled = picker.value === catalog.trainingTopicId;
      }
    };
  }
  if (rail) {
    shelfEvents?.abort();
    shelfEvents = new AbortController();
    mountShelf(rail, shelfEvents.signal);
    rail.scrollLeft = scrollBySection.reading || 0;
    rail.addEventListener(
      "scroll",
      () => (scrollBySection.reading = rail.scrollLeft),
      { passive: true, signal: shelfEvents.signal },
    );
    markShelf();
  }
}
function markShelf() {
  app.querySelectorAll("[data-book]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.book === selected));
    b.removeAttribute("aria-haspopup");
    b.title = b.getAttribute("aria-label");
  });
}
function select(id) {
  selected = selectedIn[section] = id;
  route = pathFor(section, id);
  history.replaceState(null, "", location.pathname + route);
  const list = catalog.groups.filter((g) => g.chapter === section);
  const tiles = app.querySelector(".tiles"),
    scroll = tiles?.scrollLeft || 0;
  const currentGallery = app.querySelector(".gallery");
  if (currentGallery) {
    const restoreFocus = currentGallery.contains(document.activeElement);
    currentGallery.outerHTML = gallery(list);
    app.querySelector(".tiles").scrollLeft = scroll;
    if (restoreFocus)
      app.querySelector(".hero-tile").focus({ preventScroll: true });
  }
  app
    .querySelectorAll(".topic-choice")
    .forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.select === id)),
    );
  app.querySelector("#detail").innerHTML = detail();
  app.querySelector(".inspector").innerHTML = inspector();
  const at = list.findIndex((g) => g.id === selected);
  app.querySelector("[data-action=previous]").disabled = at <= 0;
  app.querySelector("[data-action=next]").disabled = at >= list.length - 1;
  markShelf();
}
async function loadRoute() {
  const seq = ++routeSeq;
  if (!catalog) return;
  const [wanted, id, articleId] = location.hash.slice(1).split("/");
  section = Object.hasOwn(chapters, wanted) ? wanted : "reading";
  const list = catalog.groups.filter((g) => g.chapter === section);
  selected =
    list.find((g) => g.id === id)?.id ||
    list.find((g) => g.id === selectedIn[section])?.id ||
    list[0]?.id;
  selectedIn[section] = selected;
  route = location.hash;
  if (articleId && selected) {
    const value =
      articleId === "new"
        ? { parent: selected, title: "", doc: emptyDoc(), state: "新草稿" }
        : await api("admin/articles/" + encodeURIComponent(articleId));
    if (seq !== routeSeq) return;
    if (value.parent !== selected) throw Error("文章与当前条目不匹配。");
    const draftPath = pathFor(section, selected) + "/" + (value.id || "new");
    let snapshots = [];
    try {
      snapshots = await draftsFor(draftPath);
    } catch {
      tell("本机暂存不可用，写作后请手动保存。", true);
    }
    if (seq !== routeSeq) return;
    const latest = snapshots[0];
    const recover =
      latest &&
      (latest.version === value.version ||
        confirm("服务器上的文章已有更新。要载入本机的旧稿进行对照编辑吗？"));
    resetView();
    writer(value, draftPath, recover ? latest : null);
  } else {
    resetView();
    collection();
  }
}
function searchCatalog() {
  if (document.querySelector("dialog[open]")) return;
  const dlg = document.createElement("dialog");
  dlg.className = "search-dialog";
  dlg.setAttribute("aria-label", "搜索内容");
  dlg.innerHTML = `<label>${icon("search")}<input type="search" placeholder="搜索书籍、主题或文章" aria-label="搜索书籍、主题或文章" autofocus></label><div class="search-results"></div>`;
  document.body.append(dlg);
  const input = dlg.querySelector("input"),
    results = dlg.querySelector(".search-results");
  const items = [];
  for (const g of catalog.groups) {
    const path = pathFor(g.chapter, g.id);
    items.push({
      title: g.title,
      context: chapters[g.chapter][0],
      path,
      glyph: g.chapter,
    });
    for (const a of children(g.id))
      items.push({
        title: a.title,
        context: g.title,
        path: path + "/" + a.id,
        glyph: "article",
      });
  }
  function show() {
    const query = input.value.trim().toLowerCase();
    const matches = items.filter((item) =>
      item.title.toLowerCase().includes(query),
    );
    results.innerHTML =
      matches
        .map(
          (item) =>
            `<button data-path="${esc(item.path)}">${icon(item.glyph)}<strong>${esc(item.title)}</strong><small>${esc(item.context)}</small></button>`,
        )
        .join("") || '<p class="empty">没有匹配的内容</p>';
    results.scrollTop = 0;
  }
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  results.onclick = (e) => {
    const target = e.target.closest("[data-path]");
    if (target) {
      dlg.close();
      go(target.dataset.path);
    }
  };
  input.oninput = show;
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing)
      results.querySelector("button")?.click();
  };
  show();
  dlg.showModal();
}
function sheet(title, body, submit, accept = "保存", onReady) {
  const dlg = document.createElement("dialog");
  dlg.className = "sheet";
  dlg.setAttribute("aria-label", title);
  dlg.innerHTML = `<form><header><h2>${esc(title)}</h2>${ctl("cancel", "关闭", "close", "icon-only")}</header><div class="fields">${body}</div><p class="inline-error" role="alert"></p><footer><button type="button" class="soft" data-action="cancel">取消</button><button class="primary" type="submit">${icon("save")}${accept}</button></footer></form>`;
  document.body.append(dlg);
  const f = dlg.querySelector("form");
  let saving = false;
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  dlg.addEventListener("cancel", (e) => {
    if (saving) e.preventDefault();
  });
  dlg.querySelectorAll("[data-action=cancel]").forEach(
    (b) =>
      (b.onclick = () => {
        if (!saving) dlg.close();
      }),
  );
  onReady?.(f);
  dlg.showModal();
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const controls = [
      ...f.querySelectorAll(
        "button:enabled, input:enabled, textarea:enabled, select:enabled",
      ),
    ];
    controls.forEach((b) => (b.disabled = true));
    try {
      await submit(f);
      dlg.close();
    } catch (err) {
      dlg.querySelector(".inline-error").textContent = err.message;
    } finally {
      saving = false;
      controls.forEach((b) => (b.disabled = false));
    }
  };
}
function coverField(label, image, hint = "", required = true) {
  return `<div class="cover-field"><div class="cover-preview">${image ? `<img src="${esc(image)}" alt="当前封面">` : icon("image")}</div><label>${label} <small>${required ? "必填" : "选填"}</small>
    <input name="cover" type="file" accept="image/png,image/jpeg,image/webp" ${image || !required ? "" : "required"}>${hint ? `<small>${hint}</small>` : ""}</label></div>`;
}
function bindCover(root, image) {
  const input = root.querySelector('[name="cover"]');
  const preview = root.querySelector(".cover-preview");
  let objectUrl, uploaded;
  function dispose() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  input.onchange = () => {
    dispose();
    uploaded = null;
    const file = input.files[0];
    input.setCustomValidity(
      file && !["image/png", "image/jpeg", "image/webp"].includes(file.type)
        ? "请选择 JPG、PNG 或 WebP 图片。"
        : "",
    );
    if (file && input.validity.valid) objectUrl = URL.createObjectURL(file);
    root.dispatchEvent(new Event("coverchange"));
    const src = objectUrl || image;
    preview.innerHTML = src
      ? `<img src="${esc(src)}" alt="封面预览">`
      : icon("image");
  };
  return {
    dispose,
    source: () => objectUrl || image,
    choose(url) {
      image = url;
      input.value = "";
      input.required = false;
      input.onchange();
    },
    async read() {
      if (!input.files.length) return image;
      if (!uploaded) uploaded = (await upload(input.files[0])).url;
      return uploaded;
    },
  };
}
function groupSheet(edit) {
  const g = edit ? group() : {},
    unit = chapters[section][1],
    book = section === "reading",
    topic = unit === "主题";
  let cover, generation;
  const requestId = randomUUID();
  sheet(
    (edit ? "编辑" : "新增") + unit,
    `${section === "works" ? workshopFields(g) : ""}<label>${unit}名称 <small>必填</small><input name="title" required maxlength="160" value="${esc(g.title)}" autofocus></label>
    ${book ? `<div class="cover-mode" role="group" aria-label="封面方式"><label><input type="radio" name="coverMode" value="ai" ${edit ? "" : "checked"}>AI 生成封面</label><label><input type="radio" name="coverMode" value="manual" ${edit ? "checked" : ""}>${edit ? "使用现有 / 上传封面" : "手动上传封面"}</label></div>${generationFields}<div data-manual-cover>` : ""}
    ${coverField(book ? "正面封面" : topic ? "主题封面" : "项目封面", g.image, book ? "书脊和封底会从封面自动生成。" : "", book || topic)}
    ${book ? '<div class="book-preview" aria-label="立体封面预览" hidden></div></div>' : ""}
    ${book ? `<label>作者 <small>选填</small><input name="author" maxlength="160" value="${esc(g.author)}"></label><label>分类 <small>选填</small><input name="category" maxlength="80" value="${esc(g.category)}"></label>` : ""}
    ${section === "works" ? `<label>副标题 <small>选填</small><input name="subtitle" maxlength="160" value="${esc(g.subtitle)}"></label>` : ""}
    <label>${topic ? "主题简介" : "简介"} <small>${topic ? "必填" : "选填"}</small><textarea name="text" ${topic ? "required" : ""} rows="3" maxlength="4000">${esc(g.text)}</textarea></label>`,
    async (f) => {
      if (!f.elements.title.value.trim())
        throw Error("请填写" + unit + "名称。");
      if (topic && !f.elements.text.value.trim())
        throw Error("请填写主题简介。");
      if (book && generation.isAI()) {
        const { job } = await post("admin/image-generation/jobs", {
          requestId,
          settings: generation.settings(),
          book: { id: g.id, version: g.version, title: f.elements.title.value,
            author: f.elements.author.value, category: f.elements.category.value, text: f.elements.text.value },
        });
        document.dispatchEvent(new CustomEvent("cover-job-created", { detail: job }));
        tell("《" + job.title + "》已提交，可关闭页面，完成后会自动上架");
        return;
      }
      const image = cover ? await cover.read() : g.image;
      const saved = await post("admin/groups", {
        id: g.id,
        version: g.version,
        chapter: section,
        image,
        title: f.elements.title.value,
        author: f.elements.author?.value || "",
        category: f.elements.category?.value || "",
        subtitle: f.elements.subtitle?.value || "",
        ...(section === "works"
          ? {
              repoUrl: f.elements.repoUrl.value.trim(),
              demoUrl: f.elements.demoUrl.value.trim(),
            }
          : {}),
        text: f.elements.text.value,
      });
      catalog = await api("admin/catalog");
      selectedIn[section] = saved.id;
      route = pathFor(section, saved.id);
      history.replaceState(null, "", location.pathname + route);
      await loadRoute();
      const slot = app.querySelector(`[data-book="${saved.id}"]`);
      const rail = app.querySelector(".shelf-viewport");
      if (slot && rail)
        rail.scrollLeft =
          slot.offsetLeft - (rail.clientWidth - slot.offsetWidth) / 2;
      channel?.postMessage("published");
      tell(unit + "已保存到前台");
    },
    "保存",
    (f) => {
      if (!f.elements.cover) return;
      cover = bindCover(f, g.image);
      if (book) {
        previewBook(f, cover);
        generation = bindGenerationForm(f, api, { hasCover: !!g.image });
      }
      if (section === "works") bindWorkshop(f, api);
      f.closest("dialog").addEventListener("close", cover.dispose, {
        once: true,
      });
    },
  );
}
function mediaSheet() {
  sheet(
    "插入媒体",
    '<button class="soft" data-photo-ocr type="button">拍照转文字</button><label>图片或视频<input type="file" name="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" required></label><label>媒体说明 <small data-caption-hint>图片选填</small><input name="caption" maxlength="200"></label>',
    async (f) => {
      const file = f.file.files[0],
        caption = f.caption.value.trim();
      if (file.type.startsWith("image/")) {
        images.paste([file], caption);
        return;
      }
      const asset = await upload(file);
      editor.insertMedia({
        type: "video",
        attrs: { mediaId: asset.id, posterMediaId: null, caption },
      });
    },
    "插入",
    (form) => {
      form.elements.file.onchange = () => {
        const video = form.elements.file.files[0]?.type.startsWith("video/") || false;
        form.elements.caption.required = video;
        form.querySelector("[data-caption-hint]").textContent = video ? "必填" : "图片选填";
      };
      form.querySelector("[data-photo-ocr]").onclick = () => {
        form.closest("dialog").close();
        images.openOCR();
      };
    },
  );
}
function outline() {
  const ol = app.querySelector("#outline");
  if (!editor || !ol) return;
  const headings = editor.getOutline();
  ol.innerHTML = headings.length
    ? headings
        .map(
          (h) =>
            `<button data-heading="${h.id}" style="padding-left:${(h.level - 1) * 10 + 8}px">${esc(h.title || "未命名标题")}</button>`,
        )
        .join("")
    : "<p>添加标题后在这里导航。</p>";
}
function updateOutlineLayout() {
  const manuscript = app.querySelector(".manuscript");
  const button = manuscript?.querySelector("[data-action=toggle-outline]");
  if (!button) return;
  manuscript.classList.toggle("outline-collapsed", outlineCollapsed);
  manuscript.querySelector("#outline").hidden = outlineCollapsed;
  button.title = outlineCollapsed ? "展开文章大纲" : "收起文章大纲";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(!outlineCollapsed));
}
async function articlePicker() {
  if (!editor || document.querySelector("dialog[open]")) return;
  const bookmark = editor.captureSelection();
  const dlg = document.createElement("dialog");
  dlg.className = "search-dialog article-picker";
  dlg.setAttribute("aria-label", "引用文章");
  dlg.innerHTML = `<header><strong>引用文章</strong>${ctl("close-picker", "关闭", "close", "icon-only")}</header>
    <label>${icon("search")}<input type="search" aria-label="搜索文章" placeholder="搜索文章标题" disabled></label>
    <div class="search-results"><p class="empty">正在载入文章…</p></div>`;
  document.body.append(dlg);
  dlg.querySelector("header button").onclick = () => dlg.close();
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  dlg.showModal();
  try {
    const latest = await api("admin/catalog");
    if (!dlg.open) return;
    catalog = latest;
    const input = dlg.querySelector("input");
    const results = dlg.querySelector(".search-results");
    const candidates = catalog.articles.filter(article => article.id !== editing.id);
    const show = () => {
      const query = input.value.trim().toLowerCase();
      results.innerHTML = candidates.filter(article => article.title.toLowerCase().includes(query)).map(article => {
        const parent = catalog.groups.find(group => group.id === article.parent);
        return `<button type="button" data-reference="${esc(article.id)}">${icon("article")}<strong>${esc(article.title)}</strong><small>${esc(parent?.title)} · ${esc(article.state)}</small></button>`;
      }).join("") || '<p class="empty">没有匹配的文章</p>';
    };
    input.oninput = show;
    input.onkeydown = event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        results.querySelector("button")?.click();
      }
    };
    results.onclick = event => {
      const id = event.target.closest("[data-reference]")?.dataset.reference;
      const article = candidates.find(article => article.id === id);
      if (!article) return;
      dlg.close();
      editor.insertArticleLink(article.title, articleHref(article.id), bookmark);
    };
    input.disabled = false;
    input.focus();
    show();
  } catch (error) {
    dlg.querySelector(".search-results").textContent = error.message;
  }
}

function previewArticle(articleId) {
  if (!editor || document.querySelector("dialog[open]")) return;
  const original = { ...editing, doc: editor.getJSON() };
  const trigger = document.activeElement;
  const dlg = document.createElement("dialog");
  dlg.className = "article-preview";
  dlg.setAttribute("aria-label", "文章预览");
  dlg.innerHTML = `<header><strong>文章预览</strong><div><button type="button" class="preview-back soft" hidden>返回当前文章</button>${ctl("close-preview", "关闭预览", "close", "icon-only")}</div></header><iframe title="文章预览内容" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>`;
  const frame = dlg.querySelector("iframe");
  const back = dlg.querySelector(".preview-back");
  const index = new Map(catalog.articles.map(article => [article.id, article]));
  if (original.id) index.set(original.id, { ...original, references: articleReferences(original.doc, original.id) });
  function paint(value) {
    const parent = catalog.groups.find(group => group.id === value.parent) || group();
    const chapter = chapterById.get(parent.chapter);
    const entry = {
      ...value,
      references: articleReferences(value.doc, value.id),
      backlinks: [...index.values()].filter(article =>
        article.id !== value.id && article.references?.includes(value.id)).map(article => article.id),
    };
    back.hidden = value === original;
    const cover = value.image || parent.image;
    frame.onload = () => {
      enhanceCodeBlocks(frame.contentDocument);
      frame.contentDocument.addEventListener("keydown", event => {
        if (event.key === "Escape") dlg.close();
      });
      frame.contentDocument.addEventListener("click", async event => {
        const link = event.target.closest("a");
        if (!link) return;
        const id = linkedArticleId(link.getAttribute("href"));
        if (id) {
          event.preventDefault();
          try { paint(id === original.id ? original : await api("admin/articles/" + encodeURIComponent(id))); }
          catch (error) { tell(error.message, true); }
        } else if (!link.getAttribute("href").startsWith("#")) {
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        }
      });
    };
    frame.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="/"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/article-tables.css"><link rel="stylesheet" href="/admin/editor/code-block.css"><style>
      html{background:#f1f0e7}body{background:#f1f0e7;color:#23251e;--line:#262d2238}#reader{--reader-color:${chapter.color};max-width:920px;margin:auto}.reader-art{align-content:start}.reader-copy{min-width:0}body{padding-bottom:28px}
      </style></head><body><main id="reader"><div id="reader-content"><div class="reader-art"><img src="${esc(cover)}" alt=""></div><article class="reader-copy">${articleContents(entry, chapter, index, images.previewUrl)}</article></div></main></body></html>`;
  }
  back.onclick = () => paint(original);
  dlg.querySelector("[data-action=close-preview]").onclick = () => dlg.close();
  dlg.addEventListener("close", () => { dlg.remove(); trigger?.focus({ preventScroll: true }); }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  if (articleId && articleId !== original.id)
    api("admin/articles/" + encodeURIComponent(articleId)).then(value => {
      if (dlg.open) paint(value);
    }).catch(error => { dlg.close(); tell(error.message, true); });
  else paint(original);
}

function writer(value, draftPath, recovered) {
  view = "writer";
  editing = value;
  shell(
    `<div class="topline editor-top"><div class="writer-path">${ctl("back", "返回文章目录", "back", "icon-only")}${breadcrumb(group().title)}</div>
     <div class="writer-actions">${ctl("draft", "保存草稿", "save", "soft action", true)}${ctl("publish", "发布", "publish", "primary action", true)}</div></div>
     <div class="canvas manuscript"><div class="paper">
      <div class="writing-context"><img src="${esc(group().image)}" alt=""><div><small>归属${chapters[section][1]}</small><strong>${esc(group().title)}</strong></div></div>
      <div class="writing-tools" id="formatting"></div><div id="body-editor"></div></div>
      <section class="live-preview" id="live-preview" aria-label="文章预览" hidden>
        <header><strong>预览</strong><button type="button" class="soft action" data-return-editor>返回编辑</button></header>
        <iframe title="文章实时预览" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
      </section>
      <aside class="inspector outline" aria-label="文章大纲"><div class="inspect-row">${icon("article")}<span id="save-state" role="status">${esc(value.state)}</span></div>
      <section class="outline-section"><div class="outline-heading"><h2>文章大纲</h2><button type="button" data-action="toggle-outline" class="icon-only outline-toggle" aria-controls="outline" aria-expanded="true" aria-label="收起文章大纲" title="收起文章大纲">${icon("panel")}</button></div><nav id="outline" aria-label="文章标题导航"></nav></section>${value.state === "已发布" || value.state === "有未发布修改" ? ctl("withdraw", "撤回发布", "withdraw", "text-action", true) : ""}</aside></div>`,
  );
  updateOutlineLayout();
  localDraft = draftSession(draftPath, value.version, recovered);
  images = writingImages({
    getEditor: () => editor,
    upload,
    sheet,
    checkpoint,
    recovered: recovered?.images,
  });
  editor = createBodyEditor(app.querySelector("#body-editor"), {
    content: recovered?.doc || value.doc,
    onPasteImages: (files) => {
      try {
        images.paste(files);
      } catch (error) {
        tell(error.message, true);
      }
    },
    imageView: images.imageView,
    toolbarElement: app.querySelector("#formatting"),
    toolbarStyle: "icons",
    onUpdate: () => {
      changed();
      checkpoint();
      outline();
      livePreview?.requestUpdate();
    },
    onInsertMedia: mediaSheet,
    onInsertArticle: articlePicker,
    onError: (msg) => tell(msg, true),
  });
  const referenceButton = document.createElement("button");
  referenceButton.type = "button";
  referenceButton.className = "editor-icon";
  referenceButton.setAttribute("aria-label", "引用文章");
  referenceButton.setAttribute("aria-haspopup", "dialog");
  referenceButton.title = "引用文章";
  referenceButton.innerHTML = icon("article");
  referenceButton.onmousedown = event => event.preventDefault();
  referenceButton.onclick = articlePicker;
  app.querySelector('#formatting [aria-label="链接"]').after(referenceButton);
  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.className = "editor-icon";
  previewButton.dataset.action = "preview";
  previewButton.setAttribute("aria-label", "预览");
  previewButton.setAttribute("aria-pressed", "false");
  previewButton.setAttribute("aria-expanded", "false");
  previewButton.setAttribute("aria-controls", "live-preview");
  previewButton.innerHTML = icon("eye");
  previewButton.onmousedown = event => event.preventDefault();
  app.querySelector("#formatting .body-editor-toolbar").append(previewButton);
  const formatting = app.querySelector("#formatting");
  const main = app.querySelector(".main");
  const updateFormattingHeight = () => main.style.setProperty("--formatting-height", formatting.offsetHeight + "px");
  formattingObserver = new ResizeObserver(updateFormattingHeight);
  formattingObserver.observe(formatting);
  updateFormattingHeight();
  livePreview = mountLivePreview({
    root: app.querySelector(".manuscript"),
    button: previewButton,
    editor,
    getArticle: () => ({ ...editing, doc: editor.getJSON() }),
    getCatalog: () => catalog,
    mediaUrl: id => images.previewUrl(id),
    openReference: previewArticle,
  });
  app
    .querySelectorAll("#formatting button[aria-label]")
    .forEach((b) => (b.title = b.getAttribute("aria-label")));
  outline();
  if (recovered) {
    dirty = backedUp = true;
    app.querySelector("#save-state").textContent = "已恢复本机草稿";
    images.resume();
  }
  if (!value.id) app.querySelector(".tiptap")?.focus({ preventScroll: true });
}
async function save(action) {
  if (busy || !editor || document.querySelector("dialog[open]")) return;
  images.ensureReady(editor.getJSON());
  if (action === "withdraw") {
    if (confirm("撤回后，访客将看不到这篇文章。草稿会保留。"))
      await saveArticle(action, editing);
    return;
  }
  const publish = action === "publish";
  let cover;
  sheet(
    publish ? "发布文章" : "保存草稿",
    `<label>文章标题 <small>必填</small><input name="title" required autofocus maxlength="240" value="${esc(editing.title)}"></label>
     <label>文章简介 <small>必填</small><textarea name="summary" rows="3" required maxlength="4000">${esc(editing.summary)}</textarea></label>
     ${coverField("文章封面", editing.image)}`,
    async (form) => {
      const title = form.elements.title.value.trim();
      const summary = form.elements.summary.value.trim();
      if (!title) throw Error("请填写文章标题。");
      if (!summary) throw Error("请填写文章简介。");
      await saveArticle(action, { title, summary }, cover);
    },
    publish ? "确认发布" : "保存草稿",
    (form) => {
      cover = bindCover(form, editing.image);
      form
        .closest("dialog")
        .addEventListener("close", cover.dispose, { once: true });
    },
  );
}
async function saveArticle(action, metadata, cover) {
  const doc = editor.getJSON();
  busy = true;
  editor.setEditable(false);
  app
    .querySelectorAll(".writer-actions button")
    .forEach((b) => (b.disabled = true));
  try {
    const saved = await post("admin/articles", {
      id: editing.id,
      version: editing.version,
      parent: selected,
      title: metadata.title,
      summary: metadata.summary,
      image: cover ? await cover.read() : metadata.image,
      doc,
      action,
    });
    editing = saved;
    livePreview?.requestUpdate();
    dirty = backedUp = false;
    ++snapshotRevision;
    await localDraft
      .clear()
      .catch(() => tell("文章已保存，本机暂存未能清理。", true));
    localDraft = draftSession(
      pathFor(section, selected) + "/" + saved.id,
      saved.version,
    );
    route = pathFor(section, selected) + "/" + saved.id;
    history.replaceState(null, "", location.pathname + route);
    const index = catalog.articles.findIndex((a) => a.id === saved.id);
    if (index < 0) catalog.articles.push(saved);
    else catalog.articles[index] = saved;
    app.querySelector("#save-state").textContent = saved.state;
    const side = app.querySelector(".outline");
    side.querySelector("[data-action=withdraw]")?.remove();
    if (saved.state !== "草稿")
      side.insertAdjacentHTML(
        "beforeend",
        ctl("withdraw", "撤回发布", "withdraw", "text-action", true),
      );
    if (action !== "draft") channel?.postMessage("published");
    tell(
      action === "publish"
        ? "文章已发布到前台"
        : action === "withdraw"
          ? "已撤回，草稿已保留"
          : "草稿已保存",
    );
  } finally {
    busy = false;
    editor.setEditable(true);
    app
      .querySelectorAll(".writer-actions button")
      .forEach((b) => (b.disabled = false));
  }
}
async function action(e) {
  const b = e.target.closest("button");
  if (!b || busy) return;
  if (b.dataset.section)
    return go(pathFor(b.dataset.section, selectedIn[b.dataset.section]));
  if (b.dataset.book || b.dataset.select)
    return select(b.dataset.book || b.dataset.select);
  if (b.dataset.article)
    return go(pathFor(section, selected) + "/" + b.dataset.article);
  if (b.dataset.heading) return editor?.scrollToHeading(b.dataset.heading);
  switch (b.dataset.action) {
    case "toggle-outline":
      outlineCollapsed = !outlineCollapsed;
      updateOutlineLayout();
      try { localStorage.setItem("studio-outline", outlineCollapsed ? "collapsed" : "expanded"); } catch { /* Keep the toggle usable without storage. */ }
      return;
    case "preview":
      return livePreview?.toggle();
    case "collapse": {
      collapsed = !collapsed;
      localStorage.setItem("studio-nav", collapsed ? "compact" : "open");
      app.querySelector(".studio").classList.toggle("compact", collapsed);
      b.title = collapsed ? "展开导航" : "收起导航";
      b.setAttribute("aria-label", b.title);
      b.setAttribute("aria-expanded", String(!collapsed));
      return;
    }
    case "search":
      return searchCatalog();
    case "shelf-mode": {
      shelfMode = !shelfMode;
      localStorage.setItem("studio-books", shelfMode ? "shelf" : "gallery");
      resetView();
      collection();
      app.querySelector("[data-action=shelf-mode]").focus();
      return;
    }
    case "previous":
    case "next": {
      const list = catalog.groups.filter((g) => g.chapter === section);
      const next =
        list[
          list.findIndex((g) => g.id === selected) +
            (b.dataset.action === "next" ? 1 : -1)
        ];
      if (next) {
        select(next.id);
        app
          .querySelector(`[data-book="${next.id}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return;
    }
    case "new-group":
      return groupSheet(false);
    case "edit-group":
      return groupSheet(true);
    case "new-article":
      return go(pathFor(section, selected) + "/new");
    case "back":
      return go(pathFor(section, selected));
    case "draft":
    case "publish":
    case "withdraw":
      return save(b.dataset.action);
    case "logout":
      if (!leaveOkay()) return;
      await post("admin/logout", {});
      generationTasks.stop();
      generationSignature = null;
      pendingGeneratedBooks = false;
      catalog = null;
      login(false);
      return;
  }
}
app.addEventListener("click", (e) =>
  action(e).catch((err) => tell(err.message, true)),
);
window.addEventListener("keydown", (e) => {
  if (
    catalog &&
    !busy &&
    !document.querySelector("dialog[open]") &&
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "k"
  ) {
    e.preventDefault();
    searchCatalog();
    return;
  }
  if (
    view === "writer" &&
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "s"
  ) {
    e.preventDefault();
    save("draft").catch((err) => tell(err.message, true));
  }
});
try {
  const session = await api("session");
  if (session.authenticated) {
    catalog = await api("admin/catalog");
    await loadRoute();
    generationTasks.start();
  } else login(session.setup);
} catch (err) {
  app.textContent = err.message;
}
app.removeAttribute("aria-busy");
