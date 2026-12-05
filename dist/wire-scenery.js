// Mesh coordinates are centimetres in a local tangent frame: across the sheet,
// along the sheet, and above it. Edges use the same camera as the HTML exhibits.
const tau = Math.PI * 2;

function box(lines, x, y, z, w, d, h) {
  const base = [
    [x, y, z],
    [x + w, y, z],
    [x + w, y + d, z],
    [x, y + d, z],
  ];
  const lid = base.map(([u, v]) => [u, v, z + h]);
  const faces = [
    base.slice().reverse(),
    lid,
    ...base.map((p, i) => {
      const j = (i + 1) % 4;
      return [p, base[j], lid[j], lid[i]];
    }),
  ];
  for (const face of faces) {
    face.closed = true;
    lines.push(face);
  }
}

function bookshelf() {
  const lines = [];
  for (const x of [-42, 40])
    for (const y of [-16, 14]) box(lines, x, y, 0, 2, 2, 90);
  for (const z of [3, 32, 60, 89]) box(lines, -44, -18, z, 88, 36, 2);
  for (let row = 0; row < 3; row++) {
    const heights = [19, 22, 17, 21, 16, 22, 19, 17];
    for (let i = 0; i < heights.length; i++) {
      if ((i + row * 3) % 7 === 4) continue;
      const x = -38 + i * 9.5,
        z = [5, 34, 62][row];
      const h = heights[(i + row) % heights.length];
      box(lines, x, -9, z, 7.8, 22, h);
      lines.push([
        [x + 1, 13.2, z + h - 4],
        [x + 6, 13.2, z + h - 4],
      ]);
    }
  }
  return lines;
}

function globe() {
  const lines = [];
  function sphere(a, b) {
    const x = 48 * Math.cos(b) * Math.cos(a),
      y = 48 * Math.cos(b) * Math.sin(a);
    const z = 48 * Math.sin(b);
    return [x * 0.91 - z * 0.41, y, 48 + x * 0.41 + z * 0.91];
  }
  for (let j = -2; j <= 2; j++)
    lines.push(
      Array.from({ length: 41 }, (_, i) =>
        sphere((tau * i) / 40, (j * Math.PI) / 7),
      ),
    );
  for (let j = 0; j < 7; j++)
    lines.push(
      Array.from({ length: 25 }, (_, i) =>
        sphere((tau * j) / 7, -Math.PI / 2 + (i * Math.PI) / 24),
      ),
    );
  return lines;
}

function workstation() {
  const lines = [];
  box(lines, -47, -24, 41, 94, 48, 2);
  for (const x of [-42, 39])
    for (const y of [-20, 17]) box(lines, x, y, 0, 3, 3, 41);
  box(lines, -30, -13, 49, 60, 3, 34);
  lines.push([
    [-27, -9.8, 52],
    [27, -9.8, 52],
    [27, -9.8, 80],
    [-27, -9.8, 80],
    [-27, -9.8, 52],
  ]);
  box(lines, -2, -12, 44, 4, 3, 5);
  box(lines, -10, -16, 43, 20, 12, 1);
  box(lines, -22, 3, 43, 39, 13, 1.5);
  for (let i = 0; i < 4; i++)
    lines.push([
      [-20, 5 + i * 2.6, 44.7],
      [15, 5 + i * 2.6, 44.7],
    ]);
  box(lines, 30, -17, 43, 10, 18, 18);
  return lines;
}

function openBook() {
  const lines = [];
  const page = (side, x, y, layer) => [
    side * x,
    y,
    1 + layer + 5 * Math.sin((x / 42) * Math.PI) + x * 0.1,
  ];
  for (const side of [-1, 1]) {
    for (const layer of [0, 1.3, 2.6, 4]) {
      const near = [],
        far = [];
      for (let j = 0; j <= 10; j++) {
        near.push(page(side, j * 4.2, 27, layer));
        far.push(page(side, j * 4.2, -27, layer));
      }
      lines.push([...near, ...far.reverse(), near[0]]);
    }
    for (let i = 0; i < 8; i++)
      lines.push(
        Array.from({ length: 7 }, (_, j) =>
          page(side, 6 + j * (i === 7 ? 3 : 5), -19 + i * 4.7, 4),
        ),
      );
  }
  return lines;
}

function track() {
  const lines = [];
  for (let lane = 0; lane < 5; lane++) {
    const r = 18 + lane * 3.1,
      rim = [];
    for (let j = 0; j <= 18; j++) {
      const a = -Math.PI / 2 + (j * Math.PI) / 18;
      rim.push([23 + Math.cos(a) * r, Math.sin(a) * r, 2]);
    }
    for (let j = 0; j <= 18; j++) {
      const a = Math.PI / 2 + (j * Math.PI) / 18;
      rim.push([-23 + Math.cos(a) * r, Math.sin(a) * r, 2]);
    }
    lines.push([...rim, rim[0]]);
  }
  box(lines, -27, -13, 0, 54, 26, 2);
  for (const x of [9, 13, 17])
    lines.push([
      [x, 18, 2],
      [x, 30, 2],
    ]);
  return lines;
}

// Project each shared vertex once. Sort solid faces back to front so the
// compartments of a bookcase occlude the volumes on the far side.
function mesh(paths) {
  const vertices = [],
    byPoint = new Map();
  const strokes = paths.map((path) => ({
    closed: !!path.closed,
    indices: path.map((p) => {
      const key = p.join("/");
      if (!byPoint.has(key)) {
        byPoint.set(key, vertices.length);
        vertices.push(p);
      }
      return byPoint.get(key);
    }),
  }));
  return { vertices, strokes, solid: strokes.some((path) => path.closed) };
}

const meshes = {
  globe: mesh(globe()),
  shelf: mesh(bookshelf()),
  desk: mesh(workstation()),
  book: mesh(openBook()),
  track: mesh(track()),
};
// Repeat in document space so objects travel past the reader with each section.
const pairs = [
  ["globe", "desk"],
  ["shelf", "book"],
  ["desk", "globe"],
  ["book", "shelf"],
  ["track", "globe"],
];

export function placeScenery(bands, w, h) {
  const stations = [];
  for (let i = 0; i < bands.length - 1; i++) {
    const top = bands[i].top,
      length = bands[i + 1].top - top;
    const count = Math.max(1, Math.round(length / (h * 0.92)));
    for (let j = 0; j < count; j++) {
      const origin = top + (j * length) / count,
        span = length / count;
      for (const side of [-1, 1]) {
        const pair = pairs[i % pairs.length];
        const model = pair[(j + (side < 0 ? 0 : 1)) % 2];
        const x = side < 0 ? -w * 0.17 : w * 1.19;
        const y = origin + (side < 0 ? 0.72 : 0.43) * span;
        stations.push({
          x,
          y,
          model,
          side,
          angle: side * 0.46 + i * 0.12,
          scale: Math.min(w / 735, h / 420),
        });
      }
    }
  }
  // The entrance has no preceding section to furnish the far end of the grid.
  stations.push({
    model: "globe",
    x: -w * 0.22,
    y: -h * 0.18,
    side: -1,
    angle: 0.3,
    scale: Math.min(w / 675, h / 390),
  });
  return stations;
}

export function drawRails(ctx, camera) {
  const { width: w, height: h, origin, mix } = camera;
  ctx.save();
  ctx.globalAlpha = mix * mix;
  ctx.lineJoin = "round";
  // Double guide rails follow the entire roll, not just a vanishing point.
  for (const side of [-1, 1]) {
    const edge = side < 0 ? 0 : w;
    for (const gap of [0.49, 0.496]) {
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) {
        const p = camera.project(
          edge + side * gap * w,
          origin + h * (-2.6 + i * 0.039),
          3 * mix,
        );
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      }
      ctx.strokeStyle = gap === 0.49 ? "#c7cbd06b" : "#787f8960";
      ctx.lineWidth = gap === 0.49 ? 1.5 : 0.8;
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawScenery(ctx, camera, stations) {
  const { width: w, height: h, origin, mix } = camera;
  ctx.save();
  ctx.globalAlpha = mix * mix;
  ctx.lineJoin = "round";
  for (const { x, y, side, angle, scale, model } of stations) {
    const delta = (y - origin) / h;
    if (delta < -2.35 || delta > 1.25) continue;
    const center = camera.project(x, y);
    if (
      center.x < -w * 0.17 ||
      center.x > w * 1.17 ||
      center.y < -h * 0.2 ||
      center.y > h * 1.22
    )
      continue;
    const row = camera.row(y);
    const a = angle + (model === "globe" ? delta * 0.25 : 0),
      c = Math.cos(a),
      s = Math.sin(a);
    const location = { ...row };
    const project = ([u, v, z]) => {
      const dx = scale * (u * c - v * s),
        dy = scale * (u * s + v * c);
      location.y = row.y + row.dy * dy;
      location.z = row.z + row.dz * dy;
      const point = camera.point(x + dx, location, scale * z * mix);
      const screen = camera.screen(point);
      screen.depth = point.z;
      return screen;
    };
    const geometry = meshes[model],
      points = geometry.vertices.map(project);
    const trace = (indices) => {
      indices.forEach((n, i) =>
        i
          ? ctx.lineTo(points[n].x, points[n].y)
          : ctx.moveTo(points[n].x, points[n].y),
      );
    };
    ctx.strokeStyle = model === "globe" ? "#d0d5dc99" : "#e3e6ebbd";
    ctx.lineWidth = model === "globe" ? 0.72 : 0.78;
    if (geometry.solid) {
      const visible = [];
      for (const stroke of geometry.strokes) {
        if (stroke.closed) {
          const [a, b, c] = stroke.indices.slice(0, 3).map((i) => points[i]);
          if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= 0)
            continue;
        }
        const depth =
          stroke.indices.reduce((total, i) => total + points[i].depth, 0) /
          stroke.indices.length;
        visible.push({ stroke, depth });
      }
      visible.sort((a, b) => a.depth - b.depth);
      ctx.fillStyle = "#101115";
      for (const { stroke } of visible) {
        ctx.beginPath();
        trace(stroke.indices);
        if (stroke.closed) {
          ctx.closePath();
          ctx.fill();
        }
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      for (const stroke of geometry.strokes) trace(stroke.indices);
      ctx.stroke();
    }
    if (w < 730 || model === "globe") continue;
    const dim =
      model === "track"
        ? 112
        : model === "desk"
          ? 94
          : model === "book"
            ? 84
            : 88;
    const a1 = project([-dim / 2, 36, 0]),
      a2 = project([dim / 2, 36, 0]);
    ctx.strokeStyle = "#becbd19c";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(a1.x, a1.y);
    ctx.lineTo(a2.x, a2.y);
    for (const p of [a1, a2]) {
      ctx.moveTo(p.x - 2, p.y + 3);
      ctx.lineTo(p.x + 2, p.y - 3);
    }
    ctx.stroke();
    ctx.font = "9px ui-monospace,monospace";
    ctx.fillStyle = "#d2d6dcac";
    ctx.textAlign = side < 0 ? "right" : "left";
    ctx.fillText(dim + " cm", (a1.x + a2.x) * 0.5, (a1.y + a2.y) * 0.5 + 11);
  }
  ctx.restore();
}
