// Both views use the same ink coordinates. The spatial renderer projects each
// sample onto the sheet, including the tangent used to print each code fragment.
const tau = Math.PI * 2;
const fragments = [
  "notes.write()",
  "git diff",
  "yield frame",
  "shelf.find()",
  "path(t)",
  "readLine()",
  "→",
  "{ }",
];
const threads = 44;

function printCurrent(ctx, box, camera, time, gaze) {
  const project = camera
    ? (u, v) => camera.project(box.x + u * box.w, box.y + v * box.h)
    : (u, v) => ({ x: u * box.w, y: v * box.h });
  const slow = time * 0.19;
  function sample(u, lane) {
    const t = u * tau;
    const twist = t * 0.99 - 1.18 + 0.16 * Math.sin(slow);
    const center =
      0.57 + 0.16 * Math.sin(t - 0.45) - 0.075 * Math.sin(2 * t + slow * 0.5);
    const width = (0.15 + 0.14 * Math.sin(Math.PI * u)) * Math.cos(twist);
    const x = u + Math.sin(Math.PI * u) * lane * 0.044 * Math.sin(twist);
    const y =
      center +
      lane * width +
      0.075 * (1 - lane * lane) * Math.sin(1.8 * t - slow) +
      gaze * 0.028 * Math.sin(Math.PI * u);
    return project(x, y);
  }

  ctx.lineJoin = "round";
  for (let i = 0; i < threads; i++) {
    const lane = (2 * i) / (threads - 1) - 1;
    const accent = i === 5 || i === 6 || i === threads - 4;
    ctx.strokeStyle = accent
      ? "#ffa260"
      : i % 5 === 0
        ? "#def4ffdc"
        : "#aacbff8f";
    ctx.lineWidth = accent ? 1.5 : 0.8;
    ctx.beginPath();
    for (let j = 0; j <= 84; j++) {
      const p = sample(0.016 + (0.967 * j) / 84, lane);
      if (j) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // A few moving marks make direction legible even where the ruled lines cross.
  for (let i = 0; i < 15; i++) {
    const t = (0.04 + i * 0.618034 + time * (0.021 + (i % 3) * 0.003)) % 1;
    const lane = i % 2 ? -1.12 : 1.1;
    const p = sample(t, lane);
    const q = sample(t + 0.003, lane);
    const dx = q.x - p.x,
      dy = q.y - p.y;
    const opacity = Math.min(1, t * 16, (1 - t) * 16);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(dy, dx));
    const scale = camera
      ? Math.max(0.74, Math.hypot(dx, dy) / (box.w * 0.003))
      : 1;
    ctx.scale(scale, scale);
    ctx.fillStyle = i % 4 === 0 ? "#ffbb81" : "#d6eaff";
    ctx.fillRect(-2, -2, 4, 4);
    if (t < (box.w < 700 ? 0.75 : 0.88) && i % (box.w < 700 ? 4 : 2) === 0) {
      ctx.font = '13px "IBM Plex Mono", monospace';
      ctx.fillText(
        fragments[(i >> 1) % fragments.length],
        7,
        lane > 0 ? 13 : -6,
      );
    }
    ctx.restore();
  }
}

export function mountCurrent(canvas, projected = false) {
  const ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let camera,
    box,
    intersecting = false,
    paused = projected,
    frame = 0,
    last = 0,
    gaze = 0;
  function draw(now, force = false) {
    frame = 0;
    if (!ctx || !box || paused || !intersecting || document.hidden) return;
    if (force || now - last >= 32) {
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      printCurrent(
        ctx,
        box,
        camera,
        reduced.matches ? 0 : now / 1000,
        reduced.matches ? 0 : gaze,
      );
      last = now;
    }
    if (!reduced.matches && !document.body.classList.contains("modal-open"))
      frame = requestAnimationFrame(draw);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    draw(performance.now(), true);
  }
  function size(w, h) {
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    const pw = Math.round(w * ratio),
      ph = Math.round(h * ratio);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }
  if (!projected) {
    new ResizeObserver(() => {
      box = { x: 0, y: 0, w: canvas.clientWidth, h: canvas.clientHeight };
      size(box.w, box.h);
      refresh();
    }).observe(canvas);
    new IntersectionObserver(([entry]) => {
      intersecting = entry.isIntersecting;
      refresh();
    }).observe(canvas);
  }
  document.addEventListener("visibilitychange", refresh);
  reduced.addEventListener("change", refresh);
  new MutationObserver(refresh).observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return {
    setPaused(value) {
      paused = value;
      refresh();
    },
    track(state) {
      gaze = (state.y / innerHeight - 0.5) * state.strength;
    },
    project(view, rect) {
      camera = view;
      box = rect;
      size(view.width, view.height);
      const visible =
        camera.project(box.x, box.y + box.h).y > 0 &&
        camera.project(box.x, box.y).y < view.height;
      if (intersecting && !visible)
        ctx?.clearRect(0, 0, view.width, view.height);
      intersecting = visible;
      paused = false;
      refresh();
    },
  };
}
