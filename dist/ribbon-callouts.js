import { entryById } from "./content.js";

const ns = "http://www.w3.org/2000/svg";
const clamp = (t) => Math.max(0, Math.min(1, t));

function guides(parent, name) {
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", name);
  svg.setAttribute("aria-hidden", "true");
  parent.append(svg);
  return svg;
}
function thread(svg, cls) {
  const group = document.createElementNS(ns, "g");
  const path = document.createElementNS(ns, "path");
  const ring = document.createElementNS(ns, "circle");
  group.setAttribute("class", cls);
  ring.setAttribute("r", "2.4");
  group.append(path, ring);
  svg.append(group);
  return { group, path, ring };
}
function update(line, d, end, opacity) {
  line.path.setAttribute("d", d);
  line.ring.setAttribute("cx", end.x);
  line.ring.setAttribute("cy", end.y);
  line.group.style.opacity = String(opacity);
}

// Scroll changes the endpoint's screen position, never the origin of a thread.
// Fade each eligible endpoint in its own scroll window, including on reversal.
function navigation(svg, nav) {
  const lines = [
    thread(svg, "nav-thread"),
    thread(svg, "nav-thread"),
    thread(svg, "nav-thread"),
  ];
  const dots = new Map();
  function measure() {
    for (const a of nav.querySelectorAll("a")) {
      const r = a.querySelector("i").getBoundingClientRect();
      dots.set(a.hash.slice(1), {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
      });
    }
  }
  function paint(id, ends, gain = 1) {
    const start = dots.get(id);
    const h = window.innerHeight;
    const visible = ends
      .map((p) => {
        const dist = Math.abs(p.y / h - 0.51);
        return { p, weight: clamp((0.49 - dist) / 0.23) };
      })
      .filter((t) => t.weight > 0 && t.p.x > (start?.x || 0) + 8)
      .sort((a, b) => b.weight - a.weight || a.p.x - b.p.x)
      .slice(0, lines.length);
    lines.forEach((line, i) => {
      const hit = visible[i];
      if (!start || !hit) {
        line.group.style.opacity = "0";
        return;
      }
      const p = hit.p,
        dx = p.x - start.x;
      const d = `M ${start.x} ${start.y} C ${start.x + dx * 0.28} ${start.y}, ${p.x - dx * 0.26} ${p.y}, ${p.x} ${p.y}`;
      update(line, d, p, gain * hit.weight);
    });
  }
  return { measure, paint };
}

export function flatLeaders(nav) {
  const svg = guides(document.body, "flat-guides");
  const leads = navigation(svg, nav);
  const anchors = new Map();
  function measure() {
    leads.measure();
    for (const section of document.querySelectorAll(".chapter")) {
      const points = [
        ...section.querySelectorAll(
          ".chapter-heading h2,.shelf-viewport,.work-copy,.note-copy,.run-copy,.week h3",
        ),
      ].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.left - 4,
          y: r.top + scrollY + Math.min(20, r.height * 0.2),
        };
      });
      anchors.set(section.id, points);
    }
  }
  return {
    measure,
    paint(id, y) {
      leads.paint(
        id,
        (anchors.get(id) || []).map((p) => ({ x: p.x, y: p.y - y })),
        0.64,
      );
    },
  };
}

export function makeCallouts(stage, nav) {
  const svg = guides(stage, "spatial-guides");
  const leads = navigation(svg, nav);
  const labels = [-1, 1].map((side) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ribbon-callout";
    button.hidden = true;
    button.style.transformOrigin = side < 0 ? "left bottom" : "right bottom";
    stage.append(button);
    return { side, button, line: thread(svg, "annotation-thread") };
  });
  function paint(camera, anchors, books) {
    const { height: h, width: w, mix } = camera;
    const points = anchors
      .map((a) => ({
        ...a,
        p: a.item
          ? camera.facePoint(a.item, a.u, a.v)
          : camera.project(a.x, a.y, a.lift * mix),
      }))
      .concat(books);
    const active = nav.dataset.section;
    const onPage = points.filter((a) => a.chapter === active);
    const gain = clamp((mix - 0.5) * 2);
    leads.paint(
      active,
      onPage.map((a) => a.p),
      gain * 0.86,
    );
    const compact = w < 720;
    for (const { side, button, line } of labels) {
      const picks = onPage.filter(
        (a) =>
          a.id &&
          a.side === side &&
          a.p.y > h * 0.13 &&
          a.p.y < h * 0.94 &&
          a.p.x > 0 &&
          a.p.x < w,
      );
      const nearest = picks.sort(
        (a, b) => Math.abs(a.p.y - h * 0.53) - Math.abs(b.p.y - h * 0.53),
      )[0];
      if (!nearest || gain === 0 || (compact && side < 0)) {
        button.hidden = true;
        line.group.style.opacity = "0";
        continue;
      }
      const { p, id } = nearest;
      const alpha =
        gain * clamp((p.y / h - 0.13) / 0.12) * clamp((0.94 - p.y / h) / 0.12);
      // Keep the type facing the reader while its elevation and apparent size
      // follow the same perspective as the anchor on the curved sheet.
      const depthY = nearest.item?.y ?? nearest.y;
      const foot = camera.project(camera.cx, depthY);
      const raised = camera.project(camera.cx, depthY, compact ? 31 : 68);
      const y = Math.max(68, p.y - Math.max(12, foot.y - raised.y));
      const size = Math.min(
        1.1,
        Math.max(
          0.86,
          0.6 + (camera.lens / (camera.distance - camera.row(depthY).z)) * 0.55,
        ),
      );
      const closeToNav = Math.abs(y - h * 0.51) < 95;
      const outer =
        side < 0
          ? Math.max(16, w * (closeToNav ? 0.115 : 0.07))
          : w - (compact ? 9 : w * 0.065);
      const elbow =
        side < 0
          ? Math.max(outer + 16, p.x - 30)
          : Math.min(outer - 16, p.x + 30);
      button.hidden = false;
      if (button.dataset.open !== id) {
        button.dataset.open = id;
        button.textContent = entryById.get(id).title;
      }
      button.style.opacity = String(alpha);
      button.style.transform = `translate(${outer}px,${y}px) translate(${side < 0 ? 0 : -100}%,-100%) scale(${size})`;
      update(
        line,
        `M ${outer} ${y} H ${elbow} L ${p.x} ${p.y}`,
        p,
        alpha * 0.9,
      );
    }
  }
  return { measure: leads.measure, paint };
}
