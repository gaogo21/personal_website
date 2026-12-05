import { attachShelfRail } from "./bookshelf-rail.js";

// Each narrow strip sits on the local tangent of the same arc as the coloured
// paper. Its neighbours meet along a sampled row, including during the fold.
const slices = 12;
const flightPoses = new WeakMap();
export const projectedBookPose = (button) => flightPoses.get(button);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;
function outline(camera, left, right, rows) {
  const near = [],
    far = [];
  for (const row of rows) {
    near.push(camera.screen(camera.point(left, row)));
    far.push(camera.screen(camera.point(right, row)));
  }
  return { left: near, right: far, ring: [...near, ...far.slice().reverse()] };
}
function polygon(points, x = 0, y = 0) {
  return (
    "polygon(" +
    points
      .map((p) => (p.x - x).toFixed(2) + "px " + (p.y - y).toFixed(2) + "px")
      .join(",") +
    ")"
  );
}
function edgeAt(points, y) {
  if (y <= points[0].y) return points[0].x;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (b.y >= y) return lerp(a.x, b.x, (y - a.y) / (b.y - a.y || 1));
  }
  return points.at(-1).x;
}

export function mountRibbonBooks(stage, rail, repaint) {
  const area = document.createElement("div");
  area.className = "ribbon-library";
  area.hidden = true;
  area.setAttribute("role", "group");
  area.setAttribute("aria-label", "幕布上的藏书");
  stage.append(area);
  const slots = [...rail.querySelectorAll("[data-book]")];
  const books = slots.map((slot) => {
    const hit = document.createElement("button");
    hit.type = "button";
    hit.className = "surface-book";
    hit.dataset.book = slot.dataset.book;
    hit.setAttribute("aria-label", slot.getAttribute("aria-label"));
    hit.setAttribute("aria-haspopup", "dialog");
    const print = document.createElement("div");
    print.className = "surface-print";
    print.setAttribute("aria-hidden", "true");
    print.style.setProperty(
      "--cover",
      'url("' + slot.querySelector(".jacket-front img").src + '")',
    );
    const strips = Array.from({ length: slices }, () => {
      const strip = document.createElement("i");
      strip.className = "paper-strip";
      strip.innerHTML =
        '<i class="strip-front"></i><i class="strip-spine"></i>';
      print.append(strip);
      return strip;
    });
    area.append(hit, print);
    return { hit, print, strips };
  });
  let box,
    height,
    depth,
    step,
    restMax,
    openMax;
  let anchors = [];
  let edges = null,
    range = 0,
    lastMix = -1;
  function measure() {
    const r = rail.getBoundingClientRect(),
      slot = slots[0],
      model = slot?.querySelector(".book-model");
    if (!model) { box = null; return; }
    box = { x: r.left, y: r.top + scrollY, w: r.width, h: r.height };
    height = slot.offsetHeight;
    depth = model.querySelector(".jacket-spine").offsetWidth;
    step = height / slices;
    const gap = Math.max(14, parseFloat(getComputedStyle(rail.querySelector('.shelf-row')).columnGap) || 0);
    let openLeft = 16;
    books.forEach((book, i) => {
      const source = slots[i];
      book.width = parseFloat(getComputedStyle(source.querySelector('.book-model')).width);
      book.restCenter = source.offsetLeft + source.offsetWidth / 2;
      book.openCenter = openLeft + book.width / 2;
      openLeft += book.width + gap;
      book.print.style.setProperty('--jacket-width', book.width + 'px');
    });
    restMax = Math.max(0, rail.scrollWidth - rail.clientWidth);
    openMax = Math.max(0, openLeft - gap + 16 - box.w);
    area.style.setProperty("--jacket-height", height + "px");
    area.style.setProperty("--lens", innerHeight * 0.89 + "px");
    for (const book of books) {
      book.strips.forEach((strip, j) => {
        // A subpixel overlap closes antialiasing seams between coplanar edges.
        strip.style.height = step + (j === slices - 1 ? 0 : 0.4) + "px";
        strip.style.setProperty("--slice-top", -j * step + "px");
      });
    }
    box.top = box.y + slot.offsetTop;
    lastMix = -1;
  }
  function center(index) {
    if (!openMax) return;
    rail.scrollLeft =
      restMax *
      clamp01((books[index].openCenter - box.w / 2) / openMax);
    repaint();
  }
  const stop = attachShelfRail(area, rail, {
    projected: true,
    center,
    bounds: (y) => {
      if (!edges || !range) return null;
      const left = edgeAt(edges.left, y),
        right = edgeAt(edges.right, y);
      return {
        left,
        right,
        units: ((restMax / range) * box.w) / Math.max(1, right - left),
      };
    },
  });
  rail.addEventListener("scroll", repaint, { passive: true });
  function hide() {
    if (!area.hidden) {
      area.hidden = true;
      stop();
    }
    edges = null;
    anchors = [];
  }
  function paint(camera) {
    if (!box) return;
    const bottom = box.y + box.h;
    if (
      bottom < camera.origin - 2.55 * camera.height ||
      box.y > camera.origin + 1.36 * camera.height
    )
      return hide();
    area.hidden = false;
    const mix = camera.mix,
      yaw = 74 * (1 - mix);
    if (mix !== lastMix) {
      area.style.setProperty("--jacket-yaw", yaw + "deg");
      area.style.setProperty("--edge-depth", depth * (1 - mix) + "px");
      area.classList.toggle("fully-laid", mix === 1);
      lastMix = mix;
    }
    const rows = Array.from({ length: slices + 1 }, (_, i) =>
      camera.row(box.top + i * step),
    );
    const regionRows = [camera.row(box.y), ...rows, camera.row(bottom)];
    edges = outline(camera, box.x, box.x + box.w, regionRows);
    area.style.clipPath = polygon(edges.ring);
    range = lerp(restMax, openMax, mix);
    const scroll = restMax ? (rail.scrollLeft / restMax) * range : 0;
    const angle = (yaw * Math.PI) / 180;
    // The camera's curved row is shared by all books along a shelf, so compute
    // the row matrices once. A local X translation then places each jacket.
    const poses = Array.from({ length: slices }, (_, j) =>
      camera.pose({
        x: camera.cx,
        y: box.top + (j + 0.5) * step,
        w: 0,
        h: step,
        pivot: 0.5,
        stand: 0,
        lift: 0,
      }),
    );
    const middle = rows[slices / 2];
    const fullBooks = [];
    for (const book of books) {
      const width = book.width;
      const half = (width * Math.cos(angle) + depth * (1 - mix) * Math.sin(angle)) * 0.5;
      const x = box.x + lerp(book.restCenter, book.openCenter, mix) - scroll,
        left = Math.max(x - half, box.x),
        right = Math.min(x + half, box.x + box.w);
      const visible = right - left > 1;
      if (visible === book.hit.hidden)
        book.hit.hidden = book.print.hidden = !visible;
      if (!visible) continue;
      const center3d = camera.point(x, middle);
      const center = camera.screen(center3d);
      flightPoses.set(book.hit, {
        ...center,
        height: (height * camera.lens) / (camera.distance - center3d.z),
        pitch: (Math.atan2(middle.dz, middle.dy) * 180) / Math.PI,
        yaw: yaw + (Math.asin(camera.yawSin) * 180) / Math.PI,
      });
      const delta = " translateX(" + (x - camera.cx - width / 2).toFixed(3) + "px)";
      book.strips.forEach((strip, j) => {
        strip.style.transform = poses[j] + delta;
      });
      if (right - left >= width * 0.9)
        fullBooks.push({
          id: book.hit.dataset.book,
          chapter: "reading",
          y: box.top + step,
          p: camera.project(x - half, box.top + step),
        });
      // The outline is also the actual hit target. Clip the partly visible first
      // and last books to the same edges as their printed covers.
      const { ring } = outline(camera, left, right, rows);
      const xs = ring.map((p) => p.x),
        ys = ring.map((p) => p.y);
      const l = Math.min(...xs),
        t = Math.min(...ys);
      Object.assign(book.hit.style, {
        left: l + "px",
        top: t + "px",
        width: Math.max(...xs) - l + "px",
        height: Math.max(...ys) - t + "px",
        clipPath: polygon(ring, l, t),
      });
    }
    anchors = fullBooks.length ? [{ ...fullBooks[0], side: -1 }] : [];
    if (fullBooks.length > 1) anchors.push({ ...fullBooks.at(-1), side: 1 });
  }
  return {
    anchors: () => anchors,
    measure,
    paint,
    hide,
    focus(id) {
      const i = books.findIndex((book) => book.hit.dataset.book === id);
      if (i < 0) return false;
      center(i);
      requestAnimationFrame(() => books[i].hit.focus({ preventScroll: true }));
      return true;
    },
  };
}
