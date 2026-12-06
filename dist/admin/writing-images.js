import { icon } from "./icons.js";
import { randomUUID } from './uuid.js';

const formats = ["image/png", "image/jpeg", "image/webp"];
function checkImage(file) {
  if (!file || !formats.includes(file.type))
    throw Error("请选择 JPG、PNG 或 WebP 图片。");
  if (!file.size || file.size > 12 * 1024 * 1024)
    throw Error("请选择 12 MB 以内的图片。");
}
function imageNode(id, alt, caption = "") {
  return {
    type: "image",
    attrs: {
      mediaId: id,
      alt,
      caption,
      displayMeta: {
        alt,
        caption,
        credit: "",
        sourceUrl: "",
        licenseName: "",
        licenseUrl: "",
      },
    },
  };
}
function paragraphs(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    }));
}
function imageIds(doc, ids = new Set()) {
  if (doc.type === "image") ids.add(doc.attrs.mediaId);
  doc.content?.forEach((node) => imageIds(node, ids));
  return ids;
}
export function writingImages({
  getEditor,
  upload,
  sheet,
  checkpoint,
  recovered = [],
}) {
  let closed = false;
  const assets = new Map(),
    views = new Set();
  function track(id, file, ready = false) {
    const asset = { id, file, ready, url: URL.createObjectURL(file) };
    assets.set(id, asset);
    return asset;
  }
  for (const item of recovered) track(item.id, item.file, item.ready);
  function refresh() {
    for (const draw of views) draw();
  }
  async function send(asset) {
    if (asset.ready || asset.sending || closed) return;
    asset.sending = true;
    asset.error = "";
    refresh();
    try {
      await upload(asset.file, asset.id);
      asset.ready = true;
    } catch (error) {
      asset.error = error.message || "图片上传失败";
    } finally {
      asset.sending = false;
      if (!closed) {
        refresh();
        checkpoint();
      }
    }
  }
  function paste(files, caption = "") {
    files.forEach(checkImage);
    const added = files.map((file) => track(randomUUID(), file));
    const nodes = added.map((a) =>
      imageNode(a.id, caption || "文章插图", caption),
    );
    try {
      if (!getEditor().insertBlocks(nodes))
        throw Error("请将光标放在正文中插入图片。");
    } catch (error) {
      for (const a of added) {
        assets.delete(a.id);
        URL.revokeObjectURL(a.url);
      }
      throw error;
    }
    for (const asset of added) send(asset);
  }
  function ocrDialog(getFile, imageAt) {
    let file, preview, cancel, request;
    sheet(
      "提取图片文字",
      `${imageAt ? "" : '<label>选择笔记图片<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" class="soft camera-action" data-camera>用相机拍摄</button><input name="camera" type="file" capture="environment" accept="image/jpeg,image/png,image/webp" hidden>'}
       <div class="ocr-review"><img class="ocr-preview" hidden alt="待识别原图"><label>识别结果<textarea name="transcript" required rows="8" placeholder="识别后可在这里校对"></textarea></label></div>
       <p class="recognition-source" role="status"></p><button class="soft" type="button" data-recognize>开始识别</button>
       <label class="keep-photo"><input name="keep" type="checkbox" ${imageAt ? "checked" : ""}>保留图片和识别文字</label>`,
      async (form) => {
        const text = form.elements.transcript.value;
        if (!file || !text.trim())
          throw Error("请先选择图片，并填写或校对文字。");
        const blocks = paragraphs(text);
        const keep = form.elements.keep.checked;
        let asset;
        if (!imageAt && keep) {
          asset = track(randomUUID(), file);
          blocks.unshift(imageNode(asset.id, "笔记原图"));
        }
        if (!getEditor()?.insertBlocks(blocks, imageAt, keep))
          throw Error("原插入位置已改变，请重新选择。");
        if (asset) send(asset);
      },
      "插入正文",
      (form) => {
        const dialog = form.closest("dialog");
        dialog.classList.add("ocr-sheet");
        const status = form.querySelector(".recognition-source");
        const button = form.querySelector("[data-recognize]");
        const img = form.querySelector(".ocr-preview");
        const submit = form.querySelector('[type="submit"]');
        const transcript = form.elements.transcript;
        const photo = form.elements.photo;
        const controller = new AbortController();
        cancel = () => {
          controller.abort();
          request?.abort();
          if (preview) URL.revokeObjectURL(preview);
        };
        dialog.addEventListener("close", cancel, { once: true });
        let mode;
        button.disabled = true;
        submit.disabled = true;
        transcript.oninput = () => {
          submit.disabled = !file || !transcript.value.trim();
        };
        const show = (f) => {
          if (controller.signal.aborted) return;
          request?.abort();
          request = null;
          if (preview) URL.revokeObjectURL(preview);
          img.hidden = true;
          file = null;
          transcript.value = "";
          submit.disabled = true;
          button.disabled = true;
          transcript.readOnly = false;
          checkImage(f);
          file = f;
          preview = URL.createObjectURL(f);
          img.src = preview;
          img.hidden = false;
          button.disabled = !mode?.available;
          status.textContent = mode?.notice || "正在读取识别设置…";
        };
        if (photo) {
          const camera = form.elements.camera;
          const choose = (input) => {
            if (!input.files.length) return;
            try {
              show(input.files[0]);
            } catch (e) {
              status.textContent = e.message;
            }
          };
          photo.onchange = () => choose(photo);
          camera.onchange = () => choose(camera);
          form.querySelector("[data-camera]").onclick = () => camera.click();
        }
        (async () => {
          try {
            const res = await fetch("/api/admin/ocr", {
              signal: controller.signal,
            });
            mode = await res.json();
            if (!res.ok) throw Error(mode.error);
            status.textContent = mode.notice;
            if (getFile) show(await getFile());
            button.disabled = !file || !mode.available;
          } catch (e) {
            if (!controller.signal.aborted) status.textContent = e.message;
          }
        })();
        button.onclick = async () => {
          if (!file || !mode?.available) return;
          const run = new AbortController();
          request = run;
          button.disabled = true;
          submit.disabled = true;
          transcript.readOnly = true;
          status.textContent = "正在识别…";
          try {
            const res = await fetch("/api/admin/ocr", {
              method: "POST",
              body: file,
              headers: { "Content-Type": file.type },
              signal: run.signal,
            });
            const output = await res.json();
            if (!res.ok) throw Error(output.error || "识别失败，请重试。");
            transcript.value = output.text;
            status.textContent = output.text
              ? "请对照原图校对文字。"
              : "没有识别到文字，可以重新拍摄或手动输入。";
          } catch (e) {
            if (!run.signal.aborted) status.textContent = e.message;
          } finally {
            if (!controller.signal.aborted && request === run) {
              button.disabled = false;
              submit.disabled = !transcript.value.trim();
              transcript.readOnly = false;
            }
          }
        };
      },
    );
  }
  function imageView(node, getPos) {
    const id = node.attrs.mediaId;
    const figure = document.createElement("figure");
    figure.className = "writing-image";
    figure.contentEditable = "false";
    figure.innerHTML = `<div class="writing-image-row">
        <button type="button" class="writing-image-select" aria-expanded="false" title="选择图片"><img alt="" draggable="false"></button>
        <div class="image-actions" role="group" aria-label="图片操作" hidden>
          <button type="button" data-ocr title="提取图片文字">${icon("article")}<span>提取文字</span></button>
          <button type="button" data-caption title="编辑图片说明">${icon("edit")}<span>编辑说明</span></button>
          <button type="button" data-delete title="从正文删除图片">${icon("trash")}<span>删除图片</span></button>
        </div>
      </div>
      <div class="image-upload"><small role="status"></small><button type="button" data-retry hidden>重试上传</button></div>
      <figcaption hidden></figcaption>`;
    const select = figure.querySelector(".writing-image-select");
    const img = select.querySelector("img");
    const actions = figure.querySelector(".image-actions");
    const caption = figure.querySelector("figcaption");
    const retry = figure.querySelector("[data-retry]"),
      status = figure.querySelector("small");
    const asset = assets.get(id);
    img.src = asset?.url || "/media/" + id;
    function display(attrs) {
      img.alt = attrs.alt;
      select.setAttribute("aria-label", "选择图片，" + attrs.alt);
      caption.textContent = attrs.caption || "";
      caption.hidden = !attrs.caption;
    }
    function selected(value) {
      select.setAttribute("aria-expanded", String(value));
      actions.hidden = !value;
    }
    display(node.attrs);
    select.onclick = () => getEditor()?.selectImage(getPos);
    figure.querySelector("[data-delete]").onclick = () =>
      getEditor()?.deleteSelectedImage(getPos);
    figure.querySelector("[data-caption]").onclick = () => {
      sheet(
        "编辑图片说明",
        '<label>图片说明 <small>选填</small><input name="caption" maxlength="200" autofocus></label>',
        (form) =>
          getEditor()?.setImageCaption(
            getPos,
            form.elements.caption.value.trim(),
          ),
        "保存",
        (form) => {
          form.elements.caption.value = caption.textContent;
        },
      );
    };
    retry.onclick = () => send(asset);
    figure.querySelector("[data-ocr]").onclick = () =>
      ocrDialog(async () => {
        if (asset) return asset.file;
        const res = await fetch("/media/" + id);
        if (!res.ok) throw Error("无法读取图片。");
        return res.blob();
      }, getPos);
    const draw = () => {
      retry.hidden = !asset?.error;
      status.textContent = asset?.error || (asset?.sending ? "正在上传…" : "");
    };
    views.add(draw);
    draw();
    return {
      dom: figure,
      stopEvent: (event) => !!event.target.closest("button"),
      ignoreMutation: () => true,
      selectNode() {
        selected(true);
      },
      deselectNode() {
        selected(false);
      },
      update(newNode) {
        if (newNode.type !== node.type || newNode.attrs.mediaId !== id)
          return false;
        display(newNode.attrs);
        return true;
      },
      destroy() {
        views.delete(draw);
      },
    };
  }
  return {
    paste,
    previewUrl: (id) => assets.get(id)?.url,
    imageView,
    openOCR: () => ocrDialog(null, null),
    resume() {
      for (const a of assets.values()) if (!a.ready) send(a);
    },
    snapshot(doc) {
      return [...imageIds(doc)]
        .filter((id) => assets.has(id))
        .map((id) => {
          const { file, ready } = assets.get(id);
          return { id, file, ready };
        });
    },
    ensureReady(doc) {
      if (
        [...imageIds(doc)].some((id) => assets.has(id) && !assets.get(id).ready)
      )
        throw Error("请先完成正文图片上传。上传失败的图片可在图下重试。");
    },
    dispose() {
      closed = true;
      for (const a of assets.values()) URL.revokeObjectURL(a.url);
    },
  };
}
