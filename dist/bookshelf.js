import { escapeHtml as escape, renderDocument } from "./prose.js";
import { projectedBookPose } from "./ribbon-books.js";
import { attachShelfRail } from "./bookshelf-rail.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const fittedImages = new WeakSet();

// Fit the solid to the displayed cover, preserving every edge of the artwork.
export function fitBookModels(root, signal) {
  for (const model of root.querySelectorAll('.book-model')) {
    const image = model.querySelector('.jacket-front img');
    if (!image || fittedImages.has(image)) continue;
    fittedImages.add(image);
    const fit = () => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      const ratio = image.naturalWidth / image.naturalHeight;
      const owner = model.closest('.shelf-book, .book-preview, .book-flight') || model;
      owner.style.setProperty('--cover-ratio', String(ratio));
      const rail = owner.closest('.shelf-viewport');
      if (rail) {
        // Reserve enough space at either end and when a wide cover turns forward.
        const widest = Math.max(2 / 3, ...[...rail.querySelectorAll('.shelf-book')]
          .map(book => Number(book.style.getPropertyValue('--cover-ratio')) || 2 / 3));
        rail.style.setProperty('--cover-ratio', String(widest));
      }
      owner.dispatchEvent(new CustomEvent('bookgeometrychange', { bubbles: true }));
    };
    image.addEventListener('load', fit, { signal });
    if (image.complete) fit();
  }
}
// All the shelf and flight faces come from the same jacket, including the cropped spine.
export function bookModel(book, small = false) {
  const image = (face) =>
    `<img class="jacket-image ${face}" alt="" draggable="false" decoding="async" src="${escape(small ? book.thumbnail : book.image)}">`;
  return `<span class="book-model" aria-hidden="true" style="--jacket-sample:0%">
    <span class="jacket-back">${image("derived-back")}</span>
    <span class="jacket-edge"></span><span class="jacket-head"></span><span class="jacket-foot"></span>
    <span class="jacket-leaf"></span>
    <span class="jacket-spine">${image("jacket-crop")}<span class="jacket-lettering">${escape(book.title)}</span></span>
    <span class="jacket-front">${image("original")}</span>
  </span>`;
}

export function shelfMarkup(library) {
  return `<div id="bookshelf" class="library-slot">
    <div class="shelf-viewport" role="group" aria-label="个人书架"><div class="shelf-row">${library
      .map(
        (book) =>
          `<button type="button" class="shelf-book" data-book="${book.id}" aria-label="${escape(book.title)} · ${escape(book.author)}" aria-haspopup="dialog">
        ${bookModel(book, true)}<span class="shelf-caption" aria-hidden="true">${escape(book.title)}</span></button>`,
      )
      .join("")}</div></div></div>`;
}

export function mountShelf(rail, signal) {
  fitBookModels(rail, signal);
  const books = [...rail.querySelectorAll(".shelf-book")];
  attachShelfRail(rail, rail, {
    signal,
    bounds: () => rail.getBoundingClientRect(),
    center: (index) => {
      const book = books[index];
      rail.scrollLeft =
        book.offsetLeft - (rail.clientWidth - book.offsetWidth) / 2;
    },
  });
}

function shelfPose(source) {
  const solid = source?.querySelector(".book-model");
  if (!source?.isConnected) return null;
  const projected = projectedBookPose(source);
  if (projected) return projected;
  const box = source.getBoundingClientRect();
  const transform = solid && getComputedStyle(solid).transform;
  const m = new DOMMatrixReadOnly(
    transform && transform !== "none" ? transform : undefined,
  );
  return {
    x: box.x + box.width / 2 + m.m41,
    y: box.y + box.height / 2 + m.m42,
    height: box.height,
    yaw: solid ? (Math.atan2(m.m31, m.m11) * 180) / Math.PI : 38,
  };
}

function shelfTransform(flight, pose) {
  const to = flight.getBoundingClientRect();
  if (!pose || !to.height) return "translate3d(0,18px,0) scale(.75)";
  return `translate3d(${pose.x - to.x - to.width / 2}px,${pose.y - to.y - to.height / 2}px,0) scale(${pose.height / to.height})`;
}

function applyJacketPalette(el, image) {
  if (!image?.naturalWidth) return;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, 32, 32);
    const pixels = ctx.getImageData(0, 0, 32, 32).data,
      bins = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      if (pixels[i + 3] < 128) continue;
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      const bin = bins.get(key) || { weight: 0, count: 0, r: 0, g: 0, b: 0 };
      // Give printed colour more weight than paper and black lettering.
      bin.weight += 1 + (Math.max(r, g, b) - Math.min(r, g, b)) / 48;
      bin.count++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bins.set(key, bin);
    }
    let dominant;
    for (const bin of bins.values())
      if (!dominant || bin.weight > dominant.weight) dominant = bin;
    if (!dominant) return;
    const rgb = ["r", "g", "b"].map((k) =>
      Math.round(dominant[k] / dominant.count),
    );
    const [r, g, b] = rgb.map((v) =>
      v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    el.style.setProperty("--jacket-scene", `rgb(${rgb.join(" ")})`);
    el.style.setProperty("--scene-ink", lum > 0.179 ? "#070707" : "#fff");
    el.style.setProperty(
      "--scene-link",
      lum >= 0.29
        ? "#002078"
        : lum <= 0.12
          ? "#d6e8ff"
          : lum > 0.179
            ? "#000529"
            : "#eff6ff",
    );
  } catch {
    /* Unreadable legacy artwork keeps the neutral exhibition palette. */
  }
}

function contents(book) {
  return `<section class="contents-index-page">
    <div class="contents-masthead"><span>私人藏书 &nbsp; / &nbsp; READING JOURNAL</span><span>${escape(book.category)}</span></div>
    <div class="contents-book-title"><h2 id="volume-title">${escape(book.title)}</h2><p>${escape(book.author)}</p></div>
    <p class="contents-intro">${escape(book.text)}</p>
    <div class="contents-section-label"><h3>文章目录</h3><span lang="en">CONTENTS</span></div>
    <ol class="contents-list">${book.articles.map(({ title }, i) => `<li><span>${String(i + 1).padStart(2, "0")}</span><button data-book-note="${i}">${escape(title)}</button></li>`).join("")}</ol>
    <div class="contents-tools"><span>共 ${book.articles.length} 篇笔记</span><button data-volume-locate>在展台中定位 ↗</button></div>
  </section>`;
}

export function makeBookReader(locateBook) {
  const dialog = document.createElement("dialog");
  dialog.className = "bookshelf-reader";
  document.body.append(dialog);
  let book,
    source,
    flight,
    spread,
    solid,
    opener,
    sequence = 0,
    closing;
  const animate = (node, keyframes, ms) => {
    if (reduced.matches || !node.animate) return Promise.resolve();
    return node
      .animate(keyframes, {
        duration: ms,
        easing: "cubic-bezier(.22,.7,.22,1)",
        fill: "forwards",
      })
      .finished.catch(() => {});
  };
  function cancelFlights() {
    for (const a of flight.getAnimations({ subtree: true })) a.cancel();
  }
  async function open(entry, trigger, focusBack = trigger) {
    if (dialog.open || closing) return;
    const token = ++sequence;
    book = entry;
    source = trigger;
    opener = focusBack;
    const launch = shelfPose(trigger);
    dialog.removeAttribute("style");
    dialog.setAttribute("aria-label", book.title + " · 读书笔记");
    dialog.innerHTML = `<div class="book-gallery"><div class="book-flight" role="img" aria-label="${escape(book.title)}的立体封面">${bookModel(book)}</div>
      <div class="book-spread" inert>${contents(book)}</div><button type="button" class="contents-close" aria-label="合上书本" autofocus>×</button></div>`;
    flight = dialog.querySelector(".book-flight");
    spread = dialog.querySelector(".book-spread");
    solid = flight.querySelector(".book-model");
    fitBookModels(dialog);
    const cover = flight.querySelector(".jacket-front img");
    applyJacketPalette(dialog, trigger?.querySelector("img"));
    if (cover.complete) applyJacketPalette(dialog, cover);
    else
      cover.addEventListener(
        "load",
        () => {
          if (token === sequence) applyJacketPalette(dialog, cover);
        },
        { once: true },
      );
    dialog.showModal();
    document.body.classList.add("modal-open");
    if (trigger?.hasAttribute("data-book"))
      trigger.classList.add("is-extracted");
    await Promise.all([
      animate(
        flight,
        [
          { transform: shelfTransform(flight, launch) },
          { transform: "translate3d(0,0,0) scale(1)" },
        ],
        1150,
      ),
      animate(
        solid,
        [
          {
            transform: `rotateZ(0deg) rotateX(${launch?.pitch ?? -4}deg) rotateY(${launch?.yaw ?? 74}deg)`,
          },
          {
            transform: "rotateZ(-7deg) rotateX(-11deg) rotateY(-168deg)",
            offset: 0.45,
          },
          { transform: "rotateZ(0deg) rotateX(0deg) rotateY(-360deg)" },
        ],
        1150,
      ),
    ]);
    if (token !== sequence) return;
    await animate(flight, [{ opacity: 1 }, { opacity: 1 }], 700);
    if (token !== sequence) return;
    solid.classList.add("on-display");
    cancelFlights();
    spread.inert = false;
    spread.classList.add("is-visible");
  }
  function close() {
    if (!dialog.open) return Promise.resolve();
    if (closing) return closing;
    ++sequence;
    spread.inert = true;
    spread.classList.remove("is-visible");
    const carrier = getComputedStyle(flight).transform;
    const rotation = getComputedStyle(solid).transform;
    cancelFlights();
    solid.classList.remove("on-display");
    const landing = shelfPose(source);
    closing = Promise.all([
      animate(
        flight,
        [
          { transform: carrier, opacity: 1 },
          { transform: shelfTransform(flight, landing), opacity: 0 },
        ],
        480,
      ),
      animate(
        solid,
        [
          { transform: rotation },
          {
            transform: `rotateX(${landing?.pitch ?? -4}deg) rotateY(${landing?.yaw ?? 74}deg)`,
          },
        ],
        480,
      ),
    ]).then(() => {
      source?.classList.remove("is-extracted");
      dialog.close();
      dialog.replaceChildren();
      if (!document.querySelector("dialog[open]"))
        document.body.classList.remove("modal-open");
      if (opener?.isConnected && !opener.closest("[inert]"))
        opener.focus({ preventScroll: true });
      source = opener = book = null;
      closing = null;
    });
    return closing;
  }
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (btn?.matches(".contents-close") || e.target === dialog) {
      close();
      return;
    }
    if (!btn || spread.inert) return;
    if (btn.hasAttribute("data-volume-locate")) {
      const id = book.id;
      await close();
      locateBook(id);
    } else if (btn.hasAttribute("data-book-note")) {
      const i = Number(btn.dataset.bookNote);
      const { title, summary, doc, image } = book.articles[i];
      spread.innerHTML = `<article class="contents-index-page note-page"><div class="contents-masthead"><span>${escape(book.title)}</span><span>${String(i + 1).padStart(2, "0")} / ${String(book.articles.length).padStart(2, "0")}</span></div>
      <div class="contents-book-title"><h2 tabindex="-1">${escape(title)}</h2></div>
      ${summary ? `<p class="contents-intro">${escape(summary)}</p>` : ""}
      <div class="article-prose">${image && image !== book.image ? `<img class="note-cover" src="${escape(image)}" alt="文章封面">` : ""}${renderDocument(doc)}</div><button class="contents-back" data-note-back="${i}">← 返回目录</button></article>`;
      spread.scrollTop = 0;
      spread.querySelector("h2").focus({ preventScroll: true });
    } else if (btn.hasAttribute("data-note-back")) {
      const i = btn.dataset.noteBack;
      spread.innerHTML = contents(book);
      spread
        .querySelector(`[data-book-note="${i}"]`)
        .focus({ preventScroll: true });
    }
  });
  return { open, dialog };
}
