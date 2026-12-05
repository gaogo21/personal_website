import { bookModel, fitBookModels } from "../bookshelf.js";
import { escapeHtml as esc } from "../prose.js";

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
export function previewBook(form, cover) {
  const preview = form.querySelector(".book-preview");
  function show() {
    const image = cover.source();
    preview.hidden = !image;
    preview.innerHTML = image
      ? bookModel({ image, title: form.elements.title.value })
      : "";
    fitBookModels(preview);
  }
  form.elements.title.addEventListener("input", show);
  form.addEventListener("coverchange", show);
  show();
}
