import { bookModel } from "../bookshelf.js";
import { escapeHtml as esc } from "../prose.js";

export const bookSearchFields = `<div class="catalog-lookup"><label>按书名或 ISBN 查封面<input name="bookQuery" type="search" maxlength="240"></label><button class="soft" type="button" data-books>查找封面</button><p role="status"></p><div class="book-matches"></div></div>`;
export const workshopFields = (group) =>
  `<div class="catalog-lookup"><label>GitHub 仓库 <small>选填</small><input name="repoUrl" type="url" maxlength="2048" placeholder="https://github.com/用户名/仓库名" value="${esc(group.repoUrl)}"></label><button class="soft" type="button" data-github>导入仓库资料</button><p role="status"></p></div><label>演示地址 <small>选填</small><input name="demoUrl" type="url" maxlength="2048" value="${esc(group.demoUrl)}"></label>`;
export function bindWorkshop(form, api) {
  const button = form.querySelector("[data-github]");
  const status = form.querySelector("[role=status]");
  let seq = 0;
  form.elements.repoUrl.addEventListener("input", () => {
    ++seq;
    status.textContent = "";
    button.disabled = false;
  });
  button.onclick = async () => {
    const current = ++seq;
    button.disabled = true;
    status.textContent = "正在读取公开仓库…";
    try {
      const data = await api(
        "admin/github?url=" +
          encodeURIComponent(form.elements.repoUrl.value.trim()),
      );
      if (current !== seq || !form.isConnected) return;
      for (const name of ["title", "text", "subtitle", "repoUrl", "demoUrl"]) {
        if (data[name]) form.elements[name].value = data[name];
      }
      status.textContent = "已导入，可编辑后保存。";
    } catch (e) {
      if (current === seq) status.textContent = e.message;
    } finally {
      if (current === seq) button.disabled = false;
    }
  };
}
export function bindBookSearch(form, cover, api) {
  const results = form.querySelector(".book-matches"),
    info = form.querySelector("[role=status]");
  const search = form.querySelector("[data-books]"),
    query = form.elements.bookQuery;
  let seq = 0;
  async function find(work = "", author = "") {
    const current = ++seq;
    results.replaceChildren();
    info.textContent = "正在查询 Open Library…";
    try {
      const data = await api(
        "admin/books?" + new URLSearchParams({ q: query.value.trim(), work }),
      );
      if (seq !== current || !form.isConnected) return;
      info.textContent = data.length
        ? "选择与你手中书籍一致的版本。"
        : "没有找到匹配的封面，可换用 ISBN 或上传。";
      for (const book of data) {
        const row = document.createElement("div");
        row.className = "book-match";
        row.innerHTML = `<button type="button" data-pick ${book.image ? "" : "disabled"}>${book.image ? `<img src="${esc(book.image)}" alt="" loading="lazy">` : ""}<span><strong>${esc(book.title)}</strong><small>${esc([book.author || author, book.edition].filter(Boolean).join(" · "))}</small></span></button>${book.key ? '<button type="button" class="soft" data-editions>其他版本</button>' : ""}`;
        row.querySelector("[data-pick]").onclick = () => {
          cover.choose(book.image);
          form.elements.title.value = book.title;
          form.elements.author.value = book.author || author;
          form.elements.title.dispatchEvent(new Event("input"));
          results.replaceChildren();
          info.textContent = "已选用这个版本。";
        };
        const editions = row.querySelector("[data-editions]");
        if (editions) editions.onclick = () => find(book.key, book.author);
        results.append(row);
      }
    } catch (e) {
      if (seq === current) info.textContent = e.message;
    }
  }
  search.onclick = () => find();
  query.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      find();
    }
  };
  query.oninput = () => {
    ++seq;
    results.replaceChildren();
    info.textContent = "";
  };
}
export function previewBook(form, cover) {
  const preview = form.querySelector(".book-preview");
  function show() {
    const image = cover.source();
    preview.hidden = !image;
    preview.innerHTML = image
      ? bookModel({ image, title: form.elements.title.value })
      : "";
  }
  form.elements.title.addEventListener("input", show);
  form.addEventListener("coverchange", show);
  show();
}
