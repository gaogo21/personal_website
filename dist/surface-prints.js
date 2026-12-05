// Line drawings are kept in print coordinates. In Expo view every vertex
// goes through the same projection as its patch of coloured paper.
const tau = Math.PI * 2;
const white = "#f1ecff",
  mist = "#d4c6ff91",
  orange = "#ffab72",
  mint = "#aff6de";
const drawings = new Map();
const sample = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));

function plate(id) {
  const strokes = [];
  const line = (points, ink = white, weight = 1) =>
    strokes.push({ points, ink, weight });
  const ring = (x, y, r, ink, weight = 1) =>
    line(
      sample(24, (t) => [x + r * Math.cos(t * tau), y + r * Math.sin(t * tau)]),
      ink,
      weight,
    );

  if (id === "blue-site") {
    function torus(u, v) {
      const a = tau * u,
        b = tau * v + 1.4 * Math.sin(a);
      const radius = 1.5 + 0.56 * Math.cos(b);
      const x = radius * Math.cos(a),
        y = radius * Math.sin(a),
        z = 0.56 * Math.sin(b) + 0.3 * Math.sin(2 * a);
      return [
        297 + 94 * (x + 0.22 * y),
        132 + 79 * (0.58 * y - 0.76 * z - 0.22 * x),
      ];
    }
    for (let i = 0; i < 80; i++)
      line(
        sample(37, (v) => torus(i / 80, v)),
        i % 10 === 0 ? white : mist,
        0.9,
      );
    for (let i = 0; i < 20; i++)
      line(
        sample(96, (u) => torus(u, i / 20)),
        i === 2 ? orange : mist,
        i === 2 ? 1.7 : 0.65,
      );
  } else if (id === "knowledge") {
    const nodes = Array.from({ length: 32 }, (_, i) => {
      const a = i * 2.39996,
        r = Math.sqrt((i + 0.5) / 32);
      return [300 + 215 * r * Math.cos(a), 130 + 102 * r * Math.sin(a)];
    });
    nodes.forEach(([x, y], i) => {
      nodes.slice(i + 1).forEach((p) => {
        if (Math.hypot(p[0] - x, (p[1] - y) * 1.32) < 115)
          line([[x, y], p], mist, 1);
      });
      if (i % 5) ring(x, y, 2.6, mint, 1.5);
      else {
        line(
          [
            [x - 10, y - 9],
            [x + 10, y - 9],
            [x + 10, y + 8],
            [x - 10, y + 8],
            [x - 10, y - 9],
          ],
          mint,
          2,
        );
        for (let k = -3; k < 5; k += 4)
          line(
            [
              [x - 6, y + k],
              [x + 5, y + k],
            ],
            mint,
          );
      }
    });
    line([nodes[3], nodes[0], nodes[5], nodes[13]], orange, 1.4);
  } else if (id === "morning") {
    // River contours and the out-and-back trace, in the same green ink field.
    const river = (t, k) => [
      30 + t * 538,
      133 +
        39 * Math.sin(t * tau - 1.25) +
        24 * Math.sin(t * tau * 1.9) +
        k * (1 + 0.35 * Math.cos(t * tau)),
    ];
    for (let k = -58; k < 68; k += 8)
      line(
        sample(80, (t) => river(t, k)),
        k % 2 === 0 ? "#cff8cb51" : mist,
        0.9,
      );
    const route = [
      [87, 123],
      [139, 133],
      [179, 159],
      [239, 169],
      [277, 147],
      [295, 117],
      [350, 91],
      [398, 89],
      [463, 65],
      [489, 73],
      [463, 78],
      [413, 103],
      [354, 102],
      [312, 124],
      [286, 152],
      [243, 181],
      [178, 174],
      [134, 143],
      [87, 123],
    ];
    line(route, orange, 3);
    for (const i of [0, 5, 9]) ring(...route[i], 5, white, 2);
  } else if (id === "interface") {
    for (let k = 0; k < 6; k++)
      line(
        sample(64, (t) => [
          298 + (115 - 9 * k) * Math.cos(t * tau),
          128 + (82 - 6 * k) * Math.sin(t * tau),
        ]),
        k === 5 ? orange : mist,
        3,
      );
    line(
      [
        [305, 87],
        [305, 145],
        [321, 131],
        [337, 151],
        [349, 142],
        [334, 124],
        [355, 123],
        [305, 87],
      ],
      white,
      4,
    );
  } else if (id === "debug") {
    for (let i = 0; i < 5; i++) {
      const y = 62 + i * 34;
      line(
        [
          [70, y],
          [180, y],
          [180, y - 21],
          [240 + i * 14, y - 21],
          [240 + i * 14, y],
          [516, y],
        ],
        i === 2 ? orange : mist,
        4,
      );
    }
    line(
      [
        [300, 38],
        [300, 224],
      ],
      white,
      2,
    );
  } else if (id === "margin") {
    for (let j = 0; j < 8; j++)
      line(
        [
          [105, 56 + j * 21],
          [335 + (j % 3) * 33, 56 + j * 21],
        ],
        mist,
        3,
      );
    line(
      [
        [417, 35],
        [417, 230],
      ],
      white,
      3,
    );
    line(
      [
        [393, 111],
        [443, 89],
        [448, 68],
        [507, 68],
      ],
      orange,
      4,
    );
  } else {
    for (let i = 0; i < 30; i++)
      line(
        sample(64, (t) => [
          53 + t * 488,
          122 + 66 * Math.sin(1.15 * t * tau + i * 0.064) + (i - 15) * 2.8,
        ]),
        i === 23 ? orange : mist,
        i === 23 ? 2 : 1,
      );
  }
  return strokes;
}

function render(ctx, rect, id, camera) {
  if (!drawings.has(id)) drawings.set(id, plate(id));
  const s = Math.min(rect.w / 600, rect.h / 260);
  const left = rect.x + (rect.w - 600 * s) / 2,
    top = rect.y + (rect.h - 260 * s) / 2;
  const scale = camera
    ? camera.lens / (camera.distance - camera.row(rect.y + rect.h / 2).z)
    : 1;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { points, ink, weight } of drawings.get(id)) {
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      const px = left + x * s,
        py = top + y * s;
      const p = camera ? camera.project(px, py) : { x: px, y: py };
      if (i) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    });
    ctx.lineWidth = Math.max(0.5, weight * s * scale);
    ctx.strokeStyle = ink;
    ctx.stroke();
  }
  ctx.restore();
}

export function mountPrints() {
  const observer = new ResizeObserver((entries) => {
    for (const {
      target,
      contentRect: { width: w, height: h },
    } of entries) {
      if (!w || !h) continue;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      target.width = Math.round(w * dpr);
      target.height = Math.round(h * dpr);
      const ctx = target.getContext("2d");
      if (!ctx) continue;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(ctx, { x: 0, y: 0, w, h }, target.dataset.print);
    }
  });
  document
    .querySelectorAll("canvas[data-print]")
    .forEach((el) => observer.observe(el));
}
// Centre-crop exactly as object-fit: cover does in the flat layout, then
// project horizontal slices along the same curve as the vector illustrations.
function projectCover(ctx, camera, rect, image) {
  if (!image.naturalWidth || !rect.w || !rect.h) return;
  const scale = Math.max(
    rect.w / image.naturalWidth,
    rect.h / image.naturalHeight,
  );
  const cropWidth = rect.w / scale;
  const sx = (image.naturalWidth - cropWidth) / 2;
  const sy = (image.naturalHeight - rect.h / scale) / 2;
  for (let y = 0; y < rect.h; y += 4) {
    const height = Math.min(4, rect.h - y);
    const left = camera.project(rect.x, rect.y + y);
    const right = camera.project(rect.x + rect.w, rect.y + y);
    const bottom = camera.project(rect.x, rect.y + y + height);
    ctx.drawImage(
      image,
      sx,
      sy + y / scale,
      cropWidth,
      height / scale,
      left.x,
      left.y,
      right.x - left.x,
      bottom.y - left.y + 0.35,
    );
  }
}
export function projectPrints(ctx, camera, prints) {
  for (const { rect, id, image } of prints) {
    const top = camera.project(rect.x, rect.y).y,
      bottom = camera.project(rect.x, rect.y + rect.h).y;
    if (top >= camera.height || bottom <= 0) continue;
    if (image) projectCover(ctx, camera, rect, image);
    else render(ctx, rect, id, camera);
  }
}
