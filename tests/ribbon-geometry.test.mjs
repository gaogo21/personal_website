import assert from "node:assert/strict";
import test from "node:test";
import { RibbonCamera } from "../dist/ribbon-geometry.js";

function cameraAt(scroll, mix = 1, yaw = 0) {
  const camera = new RibbonCamera();
  camera.configure(1536, 900, scroll, mix, yaw, 0);
  return camera;
}
const near = (a, b, tolerance = 1e-4) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`);

test("the raised back, curved join and foreground project to visibly different edge slopes", () => {
  const camera = cameraAt(1600);
  const edge = (s) => camera.project(0, camera.origin + s * camera.height);
  const slope = (a, b) => (b.x - a.x) / (b.y - a.y);
  const back = slope(edge(-1.8), edge(-1.55));
  const turn = slope(edge(-0.95), edge(-0.75));
  const front = slope(edge(0.4), edge(0.75));
  near(back, 0);
  assert.ok(turn < back - 0.08 && front < turn - 0.25);
  assert.ok(edge(0.75).x < edge(-1.55).x - 200);
});

test("position and tangent remain continuous at both ends of the roll", () => {
  const camera = cameraAt(900);
  for (const offset of [0, -camera.angle * camera.radius]) {
    const y = camera.origin + offset;
    const left = camera.row(y - 0.001),
      right = camera.row(y + 0.001);
    for (const field of ["y", "z"]) near(left[field], right[field], 0.0021);
    for (const field of ["dy", "dz"]) near(left[field], right[field], 0.00001);
  }
});

test("CSS exhibit anchors and the drawn ribbon share a projection in both directions and during transition", () => {
  for (const scroll of [0, 450, 2600, 450])
    for (const mix of [0, 0.35, 1]) {
      const camera = cameraAt(scroll, mix, 0.09);
      const card = {
        x: 340,
        y: scroll + 380,
        w: 230,
        h: 130,
        pivot: 0.82,
        lift: 36,
        stand: 0.8,
      };
      const m = camera.pose(card).slice(9, -1).split(",").map(Number);
      const u = card.w / 2,
        v = card.h * card.pivot;
      const x = m[0] * u + m[4] * v + m[12],
        y = m[1] * u + m[5] * v + m[13],
        z = m[2] * u + m[6] * v + m[14];
      const factor = camera.lens / (camera.lens - z);
      const p = camera.project(card.x, card.y, card.lift * mix);
      near(p.x, camera.cx + (x - camera.cx) * factor, 0.003);
      near(p.y, camera.cy + (y - camera.cy) * factor, 0.003);
      if (mix === 0) {
        near(p.x, card.x);
        near(p.y, card.y - scroll);
      }
    }
});

test("callout leader hits the same off-centre face point after a drag or mode change", () => {
  for (const mix of [0, 0.45, 1]) {
    const camera = cameraAt(1300, mix, -0.14);
    const item = {
      x: 780,
      y: 1590,
      w: 520,
      h: 245,
      pivot: 0.94,
      lift: 26,
      stand: 0.72,
    };
    const m = camera.pose(item).slice(9, -1).split(",").map(Number);
    for (const [u, v] of [
      [0, 0.08],
      [0.99, 0.08],
      [0.13, 0.89],
    ]) {
      const point = camera.facePoint(item, u, v);
      const x = m[0] * u * item.w + m[4] * v * item.h + m[12];
      const y = m[1] * u * item.w + m[5] * v * item.h + m[13];
      const z = m[2] * u * item.w + m[6] * v * item.h + m[14];
      const k = camera.lens / (camera.lens - z);
      near(point.x, camera.cx + (x - camera.cx) * k, 0.005);
      near(point.y, camera.cy + (y - camera.cy) * k, 0.005);
    }
  }
});
