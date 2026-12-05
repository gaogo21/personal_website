import { drawScenery, drawRails } from "./wire-scenery.js";

function line(ctx, a, b) {
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
}
function polygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();
}

let cachedGrid = null,
  cachedGridKey = "";

export function paintFloor(
  ctx,
  camera,
  bands,
  items,
  graphs,
  hover,
  stations,
  flatSky,
) {
  const { width: w, height: h, origin, mix } = camera;
  const start = origin - 2.55 * h,
    end = origin + 1.36 * h;
  ctx.clearRect(0, 0, w, h);
  const step = Math.max(12, h / 52);
  const rows = (a, b) => {
    const result = [camera.row(a)];
    for (let y = a + step; y < b; y += step) result.push(camera.row(y));
    result.push(camera.row(b));
    return result;
  };
  const at = (x, row) => camera.screen(camera.point(x, row));
  const strip = rows(start, end);
  // The engineering grid runs through the same bend as the paper and has a fixed pitch in world units.
  if (mix > 0.01) {
    ctx.fillStyle = "#0a0b0e";
    ctx.fillRect(0, 0, w, h);
    const spacing = w < 700 ? 40 : 46;
    // Only the horizontal rulings advance along the ribbon. Reuse the raster of
    // longitudinal lines while the camera angles and viewport stay unchanged.
    const gridKey = [
      w,
      h,
      ctx.canvas.width,
      ctx.canvas.height,
      mix,
      camera.angle,
      camera.yawSin,
    ].join("/");
    if (mix === 1 && gridKey === cachedGridKey) {
      ctx.drawImage(cachedGrid, 0, 0, w, h);
    } else {
      let target = ctx;
      if (mix === 1) {
        cachedGrid ??= document.createElement("canvas");
        if (cachedGrid.width !== ctx.canvas.width)
          cachedGrid.width = ctx.canvas.width;
        if (cachedGrid.height !== ctx.canvas.height)
          cachedGrid.height = ctx.canvas.height;
        target = cachedGrid.getContext("2d");
        target.setTransform(ctx.getTransform());
        target.clearRect(0, 0, w, h);
        cachedGridKey = gridKey;
      }
      target.beginPath();
      for (const side of [-1, 1]) {
        const edge = side < 0 ? 0 : w;
        for (let i = 0; i <= Math.ceil(w / spacing) * 2; i++) {
          const x = edge + side * i * spacing;
          for (let j = 0; j < strip.length; j++) {
            const p = at(x, strip[j]);
            if (j) target.lineTo(p.x, p.y);
            else target.moveTo(p.x, p.y);
          }
        }
      }
      target.lineWidth = 0.65;
      target.strokeStyle = "rgba(173,181,192,.24)";
      target.stroke();
      drawRails(target, camera);
      if (target !== ctx) ctx.drawImage(cachedGrid, 0, 0, w, h);
    }
    ctx.beginPath();
    for (let y = Math.ceil(start / spacing) * spacing; y < end; y += spacing) {
      const r = camera.row(y);
      line(ctx, at(-w * 2, r), at(w * 3, r));
    }
    ctx.lineWidth = 0.65;
    ctx.strokeStyle = "rgba(173,181,192,.24)";
    ctx.stroke();
    drawScenery(ctx, camera, stations);
  }

  bands.forEach((band, i) => {
    const a = Math.max(start, i === 0 ? start : band.top);
    const b = Math.min(end, i === bands.length - 1 ? end : bands[i + 1].top);
    if (b <= a) return;
    const segment = rows(a, b);
    const left = segment.map((r) => at(0, r)),
      right = segment.map((r) => at(w, r));
    ctx.fillStyle = band.color;
    polygon(ctx, [...left, ...right.slice().reverse()]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = band.color;
    ctx.stroke();
  });
  if (mix > 0.01) {
    // A grazing light describes the turn. Colour bands themselves stay attached to the page.
    const left = strip.map((r) => at(0, r)),
      right = strip.map((r) => at(w, r));
    const light = ctx.createLinearGradient(0, 0, 0, h);
    light.addColorStop(0, "rgba(2,5,11," + 0.26 * mix + ")");
    light.addColorStop(0.42, "rgba(4,6,9," + 0.075 * mix + ")");
    light.addColorStop(0.7, "rgba(255,255,255," + 0.028 * mix + ")");
    light.addColorStop(1, "rgba(255,255,255," + 0.06 * mix + ")");
    ctx.fillStyle = light;
    polygon(ctx, [...left, ...right.slice().reverse()]);
    ctx.beginPath();
    for (const edge of [left, right]) {
      edge.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    }
    ctx.strokeStyle = "rgba(223,232,249,.54)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = "#a4a9b3";
    ctx.font = "10px ui-monospace,monospace";
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      ctx.textAlign = side < 0 ? "right" : "left";
      ctx.beginPath();
      ctx.strokeStyle = "#b4bcc780";
      ctx.lineWidth = 0.7;
      for (
        let y = Math.ceil(Math.max(0, start) / 125) * 125;
        y < end;
        y += 125
      ) {
        const major = y % 500 === 0;
        const p = camera.project(edge + side * (major ? 14 : 6), y);
        line(ctx, p, camera.project(edge, y));
        if (major && p.x > 24 && p.x < w - 24)
          ctx.fillText(String(y), p.x, p.y - 2);
      }
      ctx.stroke();
      if (w >= 800)
        for (const band of bands.slice(1, -1)) {
          if (band.top < start || band.top > end) continue;
          const p = camera.project(edge + side * 19, band.top);
          ctx.fillText(band.name, p.x, p.y - 4);
        }
    }
  }

  // Keep the reading sky visible as its flat chapter first rolls into the stage.
  if (mix < 1 && flatSky.width) {
    const a = Math.max(start, bands[1].top),
      b = Math.min(end, bands.at(-1).top);
    if (b > a) {
      const sectionRows = rows(a, b);
      const outline = [
        ...sectionRows.map((r) => at(0, r)),
        ...sectionRows.reverse().map((r) => at(w, r)),
      ];
      ctx.save();
      ctx.beginPath();
      outline.forEach((p, i) =>
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
      );
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = (1 - mix) ** 3;
      ctx.drawImage(flatSky, 0, 0, w, h);
      ctx.restore();
    }
  }

  const visible = (y, r) => y + r >= start && y - r <= end;
  for (const graph of graphs) {
    if (!visible(graph.y + graph.h * 0.5, graph.h * 0.58)) continue;
    ctx.save();
    ctx.globalAlpha = mix;
    const locate = (p, lift = 0) =>
      camera.project(
        graph.x + p.x * graph.w,
        graph.y + p.y * graph.h,
        lift * mix,
      );
    ctx.lineWidth = 0.8;
    for (const hub of graph.hubs) {
      const center = locate(hub, hub.lift);
      if (mix > 0.1) {
        const cast = (p, lift) =>
          camera.project(
            graph.x + p.x * graph.w + lift * 0.68 * mix,
            graph.y + p.y * graph.h + lift * 0.38 * mix,
          );
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "rgba(0,4,18," + 0.21 * mix + ")";
        ctx.beginPath();
        const root = cast(hub, hub.lift);
        for (const point of hub.ends)
          line(ctx, root, cast(point, hub.lift * 0.65));
        for (const point of hub.leaves)
          line(ctx, root, cast(point, point.lift));
        ctx.stroke();
        ctx.lineWidth = 0.9;
      }
      const active =
        hover === hub.chapter.id ||
        hub.leaves.some((n) => n.entry.id === hover);
      ctx.beginPath();
      for (const p of hub.ends) line(ctx, center, locate(p, hub.lift * 0.65));
      ctx.strokeStyle = active ? "#dcfcff" : "#d7ebff9c";
      ctx.stroke();
      ctx.fillStyle = "#dbedff";
      for (const p of hub.ends) {
        const end = locate(p, hub.lift * 0.65);
        ctx.fillRect(end.x - 1, end.y - 1, 2, 2);
      }
      for (const leaf of hub.leaves) {
        const endpoint = locate(leaf, leaf.lift);
        ctx.beginPath();
        line(ctx, center, endpoint);
        ctx.strokeStyle = leaf.entry.id === hover ? "#fff" : "#b1dbffbc";
        ctx.stroke();
      }
      ctx.fillStyle = "#eff6ff";
      ctx.fillRect(center.x - 3, center.y - 3, 6, 6);
      if (mix > 0.7) {
        const text = hub.chapter.en;
        ctx.font = '12px "IBM Plex Mono", monospace';
        ctx.textAlign = "left";
        const size = ctx.measureText(text).width + 12;
        ctx.fillStyle = "#132366";
        ctx.fillRect(center.x + 9, center.y - 8, size, 18);
        ctx.fillStyle = "#eaf3ff";
        ctx.fillText(text, center.x + 15, center.y + 5);
      }
    }
    ctx.restore();
  }
  if (mix <= 0.001) return;
  for (const item of items) {
    if (!item.casts || !visible(item.y, item.h)) continue;
    const lift = item.lift + item.h * Math.sin(item.stand) * 0.6;
    const dx = lift * 0.68 * mix,
      dy = lift * 0.38 * mix;
    const depth = item.h * Math.max(0.18, Math.cos(item.stand));
    const x = item.x - item.w * 0.5 + dx,
      y = item.y - depth * item.pivot + dy;
    if (item.ink) {
      const footX = item.x - item.w * 0.5 + item.lift * 0.35,
        footY = item.y + item.lift * 0.24;
      const a = camera.project(footX, footY),
        b = camera.project(footX + 10, footY);
      const d = camera.project(footX - 5.3 * mix, footY - 3.8 * mix);
      ctx.save();
      ctx.transform(
        (b.x - a.x) / 10,
        (b.y - a.y) / 10,
        (d.x - a.x) / 10,
        (d.y - a.y) / 10,
        a.x,
        a.y,
      );
      ctx.font = item.ink.font;
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(0,0,16," + 0.32 * mix + ")";
      ctx.fillText(item.ink.text, 0, 0, item.w);
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(0,4,21," + 0.22 * mix + ")";
      polygon(ctx, [
        camera.project(x, y),
        camera.project(x + item.w, y),
        camera.project(x + item.w, y + depth),
        camera.project(x, y + depth),
      ]);
    }
  }
}
