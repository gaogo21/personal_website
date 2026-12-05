import assert from "node:assert/strict";
import test from "node:test";
import { colourAt } from "../dist/reading-sky.js";
import { chapters } from "../dist/content.js";

test("each chapter settles on its own colour and the boundary is smoothly reversible", () => {
  const tops = [900, 2100, 3450, 4750],
    height = 900;
  for (let i = 1; i < tops.length; i++) {
    const start = tops[i] - height * 0.5,
      end = tops[i] + height * 0.5;
    assert.equal(colourAt(start, tops, height), chapters[i - 1].color);
    assert.equal(colourAt(end, tops, height), chapters[i].color);
    const samples = [];
    for (let y = start; y <= end; y += 10)
      samples.push(colourAt(y, tops, height));
    assert.ok(new Set(samples).size > 40);
    const rgb = (hex) => hex.match(/\w\w/g).map((s) => parseInt(s, 16));
    for (let j = 1; j < samples.length; j++) {
      const before = rgb(samples[j - 1]);
      assert.ok(rgb(samples[j]).every((c, k) => Math.abs(c - before[k]) < 6));
    }
    for (let j = samples.length - 1; j >= 0; j--)
      assert.equal(colourAt(start + j * 10, tops, height), samples[j]);
  }
});
