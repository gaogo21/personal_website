import { plot, artwork } from "./atlas.js";
import { chapters } from "./content.js";
import { RibbonCamera } from "./ribbon-geometry.js";
import { placeScenery } from "./wire-scenery.js";
import { makeCallouts } from "./ribbon-callouts.js";
import { paintFloor } from "./ribbon-floor.js";
import { mountCurrent } from "./code-current.js";
import { projectPrints } from "./surface-prints.js";
import { mountRibbonBooks } from "./ribbon-books.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rad = (n) => (n * Math.PI) / 180;
const ease = (t) => t * t * (3 - 2 * t);

export function makeRibbon(world, onSettled) {
  const stage = document.createElement("div");
  stage.id = "ribbon-scene";
  stage.hidden = true;
  stage.setAttribute("role", "region");
  stage.setAttribute("aria-label", "立体内容展台");
  stage.innerHTML =
    '<canvas aria-hidden="true"></canvas><canvas class="current-projection" aria-hidden="true"></canvas><div class="ribbon-objects"></div>';
  document.body.insertBefore(stage, document.querySelector(".view-dock"));
  const canvas = stage.querySelector("canvas"),
    ctx = canvas.getContext("2d", { alpha: false });
  const layer = stage.querySelector(".ribbon-objects"),
    nav = document.querySelector("#chapter-rail");
  const flatSky = document.querySelector("#reading-sky");
  for (const image of world.querySelectorAll("img[data-cover-print]")) {
    if (!image.complete)
      image.addEventListener("load", request, { once: true });
  }
  const callouts = makeCallouts(stage, nav);
  const currentInk = mountCurrent(
    stage.querySelector(".current-projection"),
    true,
  );
  let stations = [],
    anchors = [],
    prints = [],
    hits = [],
    flowRect;
  const camera = new RibbonCamera();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let items = [],
    bands = [],
    graphs = [],
    width = 0,
    height = 0;
  let pendingNodes = null;
  let active = false,
    wanted = false,
    progress = 0,
    scroll = 0,
    last = 0,
    frame = 0,
    dirty = true;
  let hover = "";
  // The opening extends up the back wall as the paper unfolds. Its trailing
  // edge is fixed to the first chapter's seam, just like the rest of the ink.
  const openingY = (y, mix) => y - (bands[1].top - y) * mix * 0.98;
  const docRect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top + window.scrollY, w: r.width, h: r.height };
  };
  const shelf = mountRibbonBooks(
    stage,
    world.querySelector(".shelf-viewport"),
    request,
  );
  function actor(node, rect, options = {}) {
    if (rect.w <= 0 || rect.h <= 0) return;
    const {
      lift = 0,
      stand = 0,
      pivot = 0.5,
      thickness = 0,
      kind = "",
      casts = lift > 0,
      context = "",
    } = options;
    const shell = document.createElement("div");
    shell.className = "ribbon-actor " + context;
    shell.style.width = rect.w + "px";
    shell.style.height = rect.h + "px";
    shell.style.setProperty("--field", options.color || "#0b20ab");
    shell.dataset.kind = kind;
    if (thickness) {
      shell.style.setProperty("--thickness", thickness + "px");
      shell.innerHTML =
        '<i class="slab-front" aria-hidden="true"></i><i class="slab-side" aria-hidden="true"></i>';
    }
    const face = node.cloneNode(true);
    face.removeAttribute("id");
    face.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    face.setAttribute("data-face", "");
    let ink;
    if (kind === "title") {
      // Separate cross-sections form the sides of the letters. The front remains selectable HTML.
      const type = getComputedStyle(node);
      ink = {
        text: node.textContent,
        font: type.fontWeight + " " + type.fontSize + " " + type.fontFamily,
      };
      for (let i = 9; i > 0; i -= 2) {
        const edge = face.cloneNode(true);
        edge.classList.add("title-edge");
        edge.setAttribute("aria-hidden", "true");
        edge.style.transform = "translateZ(-" + i + "px)";
        shell.append(edge);
      }
    }
    shell.append(face);
    pendingNodes.append(shell);
    const item = {
      el: shell,
      x: rect.x + rect.w / 2,
      y: rect.y + rect.h * pivot,
      w: rect.w,
      h: rect.h,
      pivot,
      lift,
      stand: rad(stand),
      casts,
      ink,
    };
    items.push(item);
    return item;
  }
  function build() {
    // Read all layout from the normal, untransformed document. Nothing in the frame loop measures DOM.
    width = document.documentElement.clientWidth;
    height = window.innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    layer.style.perspective = height * 0.89 + "px";
    const sections = [
      world.querySelector("#atlas"),
      ...world.querySelectorAll(".chapter"),
      world.querySelector("footer"),
    ];
    bands = sections.map((s, i) => ({
      top: docRect(s).y,
      id: s.id,
      name: chapters[i - 1]?.en,
      color: i === 0 ? "#0b20ab" : chapters[i - 1]?.color || "#151820",
    }));
    stations = placeScenery(bands, width, height);
    anchors = [];
    prints = [];
    for (const hit of hits) hit.button.remove();
    hits = [];
    items = [];
    graphs = [];
    pendingNodes = document.createDocumentFragment();
    const add = (node, opts) => node && actor(node, docRect(node), opts);
    const find = (s) => world.querySelector(s);
    flowRect = docRect(find(".code-current"));
    for (const node of world.querySelectorAll(
      ".opening-heading > *, .opening-index a",
    )) {
      const item = add(node, { kind: "opening" });
      if (item) item.openingY = item.y;
      if (node.matches("h1, a")) {
        const r = docRect(node);
        anchors.push({
          chapter: "atlas",
          x: r.x,
          y: r.y + r.h * 0.5,
          openingY: r.y + r.h * 0.5,
          lift: 0,
        });
      }
    }
    sections.slice(1, -1).forEach((section, i) => {
      const color = chapters[i].color;
      const heading = section.querySelector(".chapter-heading h2");
      add(heading, {
        kind: "title",
        context: "chapter-heading",
        lift: 10,
        stand: 57,
        pivot: 0.94,
        color,
      });
      add(section.querySelector(".chapter-heading span"), {
        context: "chapter-heading",
        lift: 3,
      });
      const rect = docRect(section.querySelector(".chapter-banner"));
      const hub = plot[i],
        center = { x: width < 700 ? 0.71 : 0.63, y: 0.39 };
      const local = (p) => ({
        x: center.x + ((p.x - hub.x) / hub.rx) * 0.235,
        y: center.y + ((p.y - hub.y) / hub.ry) * 0.31,
      });
      const cluster = {
        ...hub,
        ...center,
        lift: 48,
        ends: hub.ends.map(local),
        leaves: hub.leaves.map((leaf, j) => ({
          ...leaf,
          ...local(leaf),
          lift: 62 + (j % 3) * 12,
        })),
      };
      graphs.push({ ...rect, hubs: [cluster] });
      anchors.push({
        chapter: section.id,
        x: rect.x + center.x * rect.w,
        y: rect.y + center.y * rect.h,
        lift: cluster.lift,
      });
      for (const leaf of cluster.leaves) {
        const thumb = document.createElement("button");
        thumb.type = "button";
        thumb.className = "ribbon-thumb";
        thumb.dataset.open = leaf.entry.id;
        thumb.setAttribute("aria-label", leaf.entry.title);
        thumb.innerHTML = artwork(leaf.entry, true);
        const h = Math.max(23, Math.min(50, rect.w * 0.046)),
          w = h * (leaf.entry.kind === "藏书" ? 0.67 : 1.1);
        actor(
          thumb,
          {
            x: rect.x + leaf.x * rect.w - w * 0.5,
            y: rect.y + leaf.y * rect.h - h * 0.5,
            w,
            h,
          },
          {
            stand: 52,
            lift: leaf.lift,
            thickness: 3,
            kind: "satellite",
            color,
          },
        );
      }
      add(section.querySelector(".chapter-intro"));
      section
        .querySelectorAll("canvas[data-print], img[data-cover-print]")
        .forEach((element) => {
          prints.push({
            rect: docRect(element),
            id: element.dataset.print,
            image: element.matches("img") ? element : null,
          });
        });
      section
        .querySelectorAll(".work-piece,.notebook button,.run-card,.week")
        .forEach((el, j) => {
          // Typeset at each text group's own local tangent. Larger illustrations
          // are sampled on the curve itself, with a matching curved hit region.
          const heading = el.querySelector("h3");
          let titleItem;
          const children = el.querySelectorAll(
            ".work-copy, .note-copy, em, .run-copy, .week > *",
          );
          for (const node of children) {
            const item = add(node, {
              kind: "ink",
              context: el.closest(".notebook")
                ? "notebook"
                : el.closest(".run-display")
                  ? "run-display"
                  : "work-piece",
            });
            if (node.contains(heading)) titleItem = item;
          }
          const rect = docRect(el),
            side = j % 2 ? 1 : -1;
          const button = document.createElement("button");
          button.type = "button";
          button.className = "print-hit";
          button.dataset.open = el.dataset.open;
          button.setAttribute("aria-label", heading.textContent);
          stage.insertBefore(button, stage.querySelector(".spatial-guides"));
          hits.push({ rect, button });
          const range = document.createRange();
          range.selectNodeContents(heading);
          const title = range.getBoundingClientRect();
          if (titleItem)
            anchors.push({
              id: el.dataset.open,
              chapter: section.id,
              side,
              item: titleItem,
              u:
                0.5 +
                ((side < 0 ? title.left - 7 : title.right + 7) - titleItem.x) /
                  titleItem.w,
              v:
                titleItem.pivot +
                (title.top + scrollY + title.height / 2 - titleItem.y) /
                  titleItem.h,
            });
        });
    });
    add(world.querySelector("footer a"));
    layer.replaceChildren(pendingNodes);
    shelf.measure();
    callouts.measure();
    pendingNodes = null;
    dirty = false;
  }
  function request() {
    if (active && !frame) frame = requestAnimationFrame(paint);
  }
  function paint(time) {
    frame = 0;
    if (!active) return;
    if (dirty) build();
    const dt = last ? Math.min(70, time - last) : 16.7;
    last = time;
    const target = window.scrollY,
      goal = wanted ? 1 : 0;
    progress = motion.matches
      ? goal
      : clamp(progress + ((wanted ? 1 : -1) * dt) / 680, 0, 1);
    const mix = ease(progress);
    // Damping is a function of elapsed time; trackpad, wheel and touch use the same native scroll source.
    if (motion.matches || Math.abs(target - scroll) < 0.18) scroll = target;
    else scroll += (target - scroll) * -Math.expm1(-dt / 50);
    camera.configure(width, height, scroll, mix, 0, 0);
    paintFloor(ctx, camera, bands, items, graphs, hover, stations, flatSky);
    projectPrints(ctx, camera, prints);
    const flowTop = openingY(flowRect.y, mix);
    currentInk.project(camera, {
      ...flowRect,
      y: flowTop,
      h: openingY(flowRect.y + flowRect.h, mix) - flowTop,
    });
    for (const a of anchors)
      if (a.openingY !== undefined) a.y = openingY(a.openingY, mix);
    for (const { button, rect: r } of hits) {
      const y1 = camera.project(r.x, r.y).y,
        y2 = camera.project(r.x, r.y + r.h).y;
      button.hidden = y2 < 0 || y1 > height;
      if (button.hidden) continue;
      const left = [],
        right = [];
      for (let i = 0; i <= 8; i++) {
        const row = camera.row(r.y + (r.h * i) / 8);
        left.push(camera.screen(camera.point(r.x, row)));
        right.push(camera.screen(camera.point(r.x + r.w, row)));
      }
      const x1 = Math.min(...left.map((p) => p.x)),
        x2 = Math.max(...right.map((p) => p.x));
      Object.assign(button.style, {
        left: x1 + "px",
        top: y1 + "px",
        width: x2 - x1 + "px",
        height: y2 - y1 + "px",
        clipPath:
          "polygon(" +
          [...left, ...right.reverse()]
            .map((p) => p.x - x1 + "px " + (p.y - y1) + "px")
            .join(",") +
          ")",
      });
    }
    shelf.paint(camera);
    callouts.paint(camera, anchors, shelf.anchors());
    for (const item of items) {
      if (item.openingY !== undefined) item.y = openingY(item.openingY, mix);
      const dy = item.y - camera.origin;
      const show =
        dy + item.h >= -2.55 * height && dy - item.h <= 1.39 * height;
      if (show !== item.visible) {
        item.el.hidden = !show;
        item.visible = show;
      }
      if (show) item.el.style.transform = camera.pose(item);
    }
    if (!wanted && progress === 0) {
      active = false;
      document.body.insertBefore(nav, document.querySelector("#universe"));
      shelf.hide();
      currentInk.setPaused(true);
      stage.hidden = true;
      world.inert = false;
      document.body.classList.remove("ribbon-active");
      document.documentElement.classList.remove("ribbon-scroll");
      layer.replaceChildren();
      items = [];
      graphs = [];
      last = 0;
      onSettled();
      return;
    }
    if (progress !== goal || scroll !== target) request();
    else last = 0;
  }
  function set(open, immediate = false) {
    if (!ctx) return false;
    wanted = open;
    if (open && !active) {
      active = true;
      scroll = window.scrollY;
      dirty = true;
      stage.append(nav);
      stage.hidden = false;
      document.body.classList.add("ribbon-active");
      document.documentElement.classList.add("ribbon-scroll");
      world.inert = true;
    }
    if (immediate || motion.matches) progress = open ? 1 : 0;
    if (active) {
      if (frame) cancelAnimationFrame(frame);
      last = 0;
      paint(performance.now());
    }
    return true;
  }
  stage.addEventListener("pointerover", (e) => {
    const id = e.target.closest("button")?.dataset;
    const next = id?.open || id?.go || "";
    if (next !== hover) {
      hover = next;
      request();
    }
  });
  stage.addEventListener("pointerleave", () => {
    hover = "";
    request();
  });
  window.addEventListener("scroll", request, { passive: true });
  motion.addEventListener("change", request);
  const refresh = () => {
    dirty = true;
    request();
  };
  return {
    set,
    refresh,
    request,
    snap() {
      scroll = window.scrollY;
      request();
    },
    focusEntry(id) {
      if (shelf.focus(id)) return;
      const key = CSS.escape(id);
      const btn = stage.querySelector(`.print-hit[data-open="${key}"]`);
      btn?.focus({ preventScroll: true });
    },
  };
}
