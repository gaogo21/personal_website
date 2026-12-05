// The graph and its frame occupy the same cube. Viewed head-on, the depth
// edges disappear and the graph reads as a curve inside a square.
function drawMark(svg, fold) {
  const size = 9.5 - 3 * fold;
  const yaw = (fold * Math.PI) / 6;
  const pitch = (fold * 24 * Math.PI) / 180;
  const cx = Math.cos(yaw),
    sx = Math.sin(yaw);
  const cy = Math.cos(pitch),
    sy = Math.sin(pitch);
  function point(x, y, z) {
    return [
      size * (x * cx - z * sx),
      -size * (y * cy + (x * sx + z * cx) * sy),
    ].map((n) => n.toFixed(3));
  }
  const front = [
    point(-1, -1, -1),
    point(1, -1, -1),
    point(1, 1, -1),
    point(-1, 1, -1),
  ];
  const back = [
    point(-1, -1, 1),
    point(1, -1, 1),
    point(1, 1, 1),
    point(-1, 1, 1),
  ];
  const line = (...points) => "M" + points.join("L");
  svg
    .querySelector(".mode-outline")
    .setAttribute(
      "d",
      line(...front) +
        "Z" +
        line(front[0], back[0], back[3], back[2], front[2]) +
        line(front[3], back[3]),
    );

  const extent = 6.5 / 9.5;
  const hidden = svg.querySelector(".mode-hidden-edges");
  hidden.setAttribute(
    "d",
    line(back[0], back[1], back[2]) +
      line(front[1], back[1]) +
      line(point(-extent, -1, -extent), point(extent, -1, extent)),
  );
  hidden.setAttribute("opacity", 0.35 * fold);

  const curve = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const x = extent * (2 * t - 1);
    const y = extent * ((2 * Math.expm1(3.2 * t)) / Math.expm1(3.2) - 1);
    curve.push(point(x, y, x));
  }
  svg.querySelector(".mode-curve").setAttribute("d", line(...curve));
  const dot = svg.querySelector("circle");
  dot.setAttribute("cx", curve.at(-1)[0]);
  dot.setAttribute("cy", curve.at(-1)[1]);
}

export function mountModeSwitch(button) {
  const svg = button.querySelector("svg");
  const label = button.querySelector(".mode-label");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(hover: none)");
  let spatial = false,
    hover = false,
    fold = 0,
    target = 0,
    frame = 0;

  function refresh(immediate = false) {
    const expanded =
      spatial || hover || button.matches(":focus-visible") || touch.matches;
    button.toggleAttribute("data-expanded", expanded);
    const next = Number(expanded);
    if (target === next && !immediate && !reduced.matches) return;
    cancelAnimationFrame(frame);
    target = next;
    if (immediate || reduced.matches || fold === target) {
      fold = target;
      drawMark(svg, fold);
      return;
    }
    const from = fold,
      start = performance.now();
    const duration = 550 * Math.abs(target - from);
    function animate(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      fold = from + (target - from) * eased;
      drawMark(svg, fold);
      if (t < 1) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }
  button.addEventListener("pointerenter", (e) => {
    hover = e.pointerType !== "touch";
    refresh();
  });
  button.addEventListener("pointerleave", () => {
    hover = false;
    refresh();
  });
  button.addEventListener("focus", () => refresh());
  button.addEventListener("blur", () => refresh());
  reduced.addEventListener("change", () => refresh(true));
  touch.addEventListener("change", () => refresh(true));
  refresh(true);
  return (active, immediate) => {
    spatial = active;
    label.textContent = active ? "Back" : "Expo Mode";
    button.setAttribute("aria-label", label.textContent);
    button.setAttribute("aria-pressed", String(active));
    refresh(immediate);
  };
}
