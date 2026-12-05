import { plot } from "./atlas.js";
import { chapters, thumbnail, trainingFeature } from "./content.js";

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const smooth = (t) => t * t * (3 - 2 * t);
const tau = Math.PI * 2;
const rgb = (hex) => hex.match(/\w\w/g).map((s) => parseInt(s, 16));
const inks = chapters.map((ch) => rgb(ch.color));
const transitionInks = chapters.map(
  (ch) => ch.transitionInk && rgb(ch.transitionInk),
);

// Sample the same colour field at several heights. A boundary takes nearly a
// viewport to pass, and reversing the wheel retraces precisely the same colours.
export function colourAt(position, tops, height) {
  let color = chapters[0].color;
  for (let i = 1; i < tops.length; i++) {
    const span = transitionInks[i] ? height : height * 0.86;
    const t = clamp((position - tops[i]) / span + 0.5, 0, 1);
    if (t <= 0) break;
    if (t >= 1) color = chapters[i].color;
    else {
      const k = smooth(t);
      // An amber wash carries the rose chapter into forest green. A straight
      // mix of those complementary colours would turn the whole page grey.
      const via = transitionInks[i];
      return (
        "#" +
        inks[i]
          .map((v, j) =>
            Math.round(
              via
                ? (1 - k) ** 2 * inks[i - 1][j] +
                    2 * k * (1 - k) * via[j] +
                    k * k * v
                : inks[i - 1][j] + (v - inks[i - 1][j]) * k,
            )
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")
      );
    }
  }
  return color;
}

const skyCharts = plot.map((hub) => {
  const points = [...hub.ends, ...hub.leaves].map((p, i) => {
    const featured = Boolean(p.entry && p.entry.id === trainingFeature?.topicId);
    // Give the recommendation a near-facing seat in the rotating constellation.
    return {
      x: featured ? 0.5 : (p.x - hub.x) / hub.rx,
      y: featured ? -0.16 : (p.y - hub.y) / hub.ry,
      z: featured ? 0.64 : Math.sin(i * 2.39996 + hub.phase) * (p.entry ? 0.46 : 0.66),
      bright: p.bright ?? 1,
      entry: p.entry,
      featured,
    };
  });
  return { points, phase: hub.phase, chapter: hub.chapter.id };
});

function softDisc() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d");
  const shade = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  shade.addColorStop(0, "rgba(0,5,12,.64)");
  shade.addColorStop(0.5, "rgba(0,5,12,.32)");
  shade.addColorStop(1, "rgba(0,5,12,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 256, 256);
  return tile;
}

function makeThumb(entry, invalidate) {
  const tile = document.createElement("canvas");
  tile.width = entry.kind === "藏书" ? 38 : 60;
  tile.height = 52;
  const ctx = tile.getContext("2d");
  ctx.fillStyle = entry.spine || "#c5c6ad";
  ctx.fillRect(0, 0, tile.width, tile.height);
  const img = new Image();
  img.onload = () => {
    const scale = Math.max(
      tile.width / img.naturalWidth,
      tile.height / img.naturalHeight,
    );
    const w = img.naturalWidth * scale,
      h = img.naturalHeight * scale;
    ctx.drawImage(img, (tile.width - w) / 2, (tile.height - h) / 2, w, h);
    invalidate();
  };
  img.src = thumbnail(entry);
  return tile;
}

function drawChart(
  ctx,
  chart,
  thumbnails,
  disc,
  cx,
  cy,
  radius,
  angle,
  opacity,
  foreground,
  placePin,
) {
  const { points, phase } = chart;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const tilt = 0.19 * Math.sin(angle * 0.7 + phase);
  const ct = Math.cos(tilt),
    st = Math.sin(tilt);
  ctx.save();
  ctx.translate(cx, cy);
  if (foreground) {
    ctx.globalAlpha = opacity;
    ctx.drawImage(
      disc,
      -radius * 1.6,
      -radius * 1.35,
      radius * 3.2,
      radius * 2.7,
    );
  }
  // Rotate the original constellation in depth, keeping the little covers facing the reader.
  for (const [i, p] of points.entries()) {
    const z = p.x * sin + p.z * cos;
    const perspective = 1 / (1 - z * 0.19);
    const x = (p.x * cos - p.z * sin) * radius * perspective;
    const y = p.y * radius * 0.86 * perspective;
    const u = x * ct - y * st;
    const v = x * st + y * ct;
    const featured = foreground && p.featured;
    const light = clamp(0.51 + z * 0.36 + p.bright * 0.16, 0.15, 1);
    const accent = foreground && (chart.chapter === "training" ? featured : i === 4);
    ctx.globalAlpha = opacity * (accent ? 0.96 : 0.24 + light * 0.37);
    ctx.strokeStyle = accent ? "#95ffd1" : p.entry ? "#b1e9e3" : "#c3e7e0";
    ctx.lineWidth = featured ? 1.8 : accent ? 1.25 : light * 0.68 + 0.42;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(u, v);
    ctx.stroke();
    ctx.globalAlpha = opacity * (0.45 + light * 0.53);
    if (p.entry) {
      placePin?.(p.entry.id, cx + u, cy + v, perspective);
      if (featured) continue; // The interactive card paints this cover at the same endpoint.
      const tile = thumbnails.get(p.entry.id);
      const h = clamp(radius * 0.054, 8, 20) * (0.86 + light * 0.36);
      const w = (h * tile.width) / tile.height;
      ctx.fillStyle = "#102526";
      ctx.fillRect(u - w / 2 - 2, v - h / 2 - 2, w + 4, h + 4);
      ctx.drawImage(tile, u - w / 2, v - h / 2, w, h);
      ctx.strokeStyle = "#b2d6d3";
      ctx.lineWidth = 0.7;
      ctx.strokeRect(u - w / 2 - 2, v - h / 2 - 2, w + 4, h + 4);
    } else if (accent) {
      ctx.beginPath();
      ctx.arc(u, v, 4.8, 0, tau);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#d2f2e7";
      const d = (0.7 + light * 1.65) * (foreground ? 1 : 0.8);
      ctx.fillRect(u - d / 2, v - d / 2, d, d);
      if (foreground && i % 11 === 3) {
        const phase = (((angle * 0.23 + i * 0.31) % 1) + 1) % 1;
        ctx.fillRect(u * phase - 1, v * phase - 1, 2, 2);
      }
    }
  }
  ctx.globalAlpha = opacity;
  ctx.fillStyle = "#edfff4";
  ctx.fillRect(-3, -3, 6, 6);
  ctx.fillStyle = "#e7fff836";
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();
}

export function mountReadingSky(canvas, invalidate) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const thumbs = new Map();
  for (const hub of plot)
    for (const { entry } of hub.leaves)
      thumbs.set(entry.id, makeThumb(entry, invalidate));
  const banners = chapters.map((ch) =>
    document.querySelector(`#${ch.id} .chapter-banner`),
  );
  const feature = document.querySelector(".sky-feature");
  const pins = new Map();
  for (const [i, hub] of plot.entries()) {
    for (const { entry } of hub.leaves) {
      if (feature && entry.id === trainingFeature.topicId) {
        pins.set(entry.id, feature);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.hidden = true;
      button.className = "sky-pin";
      button.dataset.open = entry.id;
      button.setAttribute("aria-label", entry.title);
      const label = document.createElement("span");
      label.textContent = entry.title;
      button.append(label);
      banners[i].prepend(button);
      pins.set(entry.id, button);
    }
  }
  let bounds = [];
  const disc = softDisc();
  let width = 0,
    height = 0,
    ratio = 1;
  function resize(w, h) {
    bounds = banners.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left,
        top: r.top + window.scrollY,
        width: r.width,
        height: r.height,
      };
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w === width && h === height && dpr === ratio) return;
    width = w;
    height = h;
    ratio = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function draw(y, tops, reduced, pointer) {
    if (!ctx || !width || !height || y + height < tops[0] || document.hidden)
      return;
    const w = width,
      h = height;
    const ground = ctx.createLinearGradient(0, 0, w * 0.05, h);
    for (const t of [0, 0.25, 0.5, 0.75, 1])
      ground.addColorStop(t, colourAt(y + h * (0.38 + t * 0.5), tops, h));
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, w, h);
    const weight = reduced ? 0 : pointer?.strength || 0;
    const lookX = ((pointer?.x || 0) / w - 0.5) * weight,
      lookY = ((pointer?.y || 0) / h - 0.5) * weight;
    const travel = reduced ? 0 : y / h;
    const radius = Math.min(w * 0.32, h * 0.51);
    // The two distant systems move slowly while the chapter's nearer system passes through.
    for (let i = 0; i < 2; i++) {
      const x = w * (i ? 0.94 : 0.12) + Math.sin(travel * 0.35 + i) * w * 0.07;
      const cy = h * (i ? 0.29 : 0.64) + Math.cos(travel * 0.46 + i) * h * 0.12;
      drawChart(
        ctx,
        skyCharts[i + 1],
        thumbs,
        disc,
        x,
        cy,
        radius * 1.32,
        travel * 0.13 + i + lookX * 0.12,
        0.17,
        false,
      );
    }
    for (let j = 0; j < 74; j++) {
      const x = ((j * 0.618034 + 0.03) % 1) * w;
      const v =
        j * 0.381461 +
        Math.sin(j * 3.2) * 0.26 -
        travel * (0.033 + (j % 4) * 0.009);
      ctx.fillStyle = j % 5 ? "#bbffd52d" : "#c9ffed68";
      ctx.fillRect(
        x,
        (v - Math.floor(v)) * h,
        j % 3 ? 1.3 : 2,
        j % 3 ? 1.3 : 2,
      );
    }
    tops.forEach((top, i) => {
      const delta = (y - top) / h;
      const featuredChapter = feature && skyCharts[i].chapter === "training";
      const restY = featuredChapter ? bounds[i].height * 0.52 : h * 0.36;
      const cy = restY - h * delta * 0.82 + lookY * 21;
      if (cy < -radius * 1.25 || cy > h + radius * 1.25) {
        for (const { entry } of plot[i].leaves) {
          const pin = pins.get(entry.id);
          if (pin) pin.hidden = true;
        }
        return;
      }
      const phase = reduced ? 0 : delta;
      const r = radius * (1 + 0.22 * Math.tanh(phase + 0.45));
      const x = w * (0.65 + (reduced ? 0 : 0.055 * Math.sin(delta * 1.35 + i)));
      const turn = phase * 0.9 + lookX * 0.36;
      drawChart(
        ctx,
        skyCharts[i],
        thumbs,
        disc,
        x + lookX * 30,
        cy,
        r,
        0.25 + turn,
        0.86,
        true,
        (id, px, py, perspective) => {
          const pin = pins.get(id),
            banner = bounds[i];
          const left = px - banner.x,
            top = py + y - banner.top;
          const visible =
            left >= 14 &&
            left < banner.width - 14 &&
            top >= 14 &&
            top < banner.height - 14 &&
            py > 42 &&
            py < h - 10;
          if (pin.hidden === visible) pin.hidden = !visible;
          if (!visible) return;
          const position = `translate(${left}px,${top}px)`;
          if (pin === feature) {
            const scale = reduced ? 1 : clamp(r / radius * perspective, 0.78, 1.35);
            const roll = reduced ? 0 : 0.26 * Math.sin(turn);
            pin.style.setProperty("--room-left", `${(px - 12) / scale}px`);
            pin.style.setProperty("--room-right", `${(w - px - 12) / scale}px`);
            pin.style.transform = `${position} rotate(${roll}rad) scale(${scale}) translate(var(--cover-offset), -50%)`;
          } else {
            pin.style.transform = `${position} translate(-50%,-50%)`;
          }
        },
      );
    });
  }
  return { resize, draw };
}
