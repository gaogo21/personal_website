// A single damped sample drives the atlas, the reading sky and the exhibition.
// The native cursor and touch scrolling retain their usual hit targets.
export function followPointer(update) {
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const state = { x: 0, y: 0, strength: 0 };
  let targetX = 0,
    targetY = 0,
    goal = 0,
    frame = 0,
    last = 0;
  let surface = null,
    bounds = null;
  function lightSurface(next) {
    if (next === surface) return;
    if (surface) {
      surface.classList.remove("lit-surface");
      for (const key of ["--light-x", "--light-y", "--turn-x", "--turn-y"])
        surface.style.removeProperty(key);
    }
    surface = next;
    bounds = next?.getBoundingClientRect();
    surface?.classList.add("lit-surface");
  }
  function tick(now) {
    frame = 0;
    const dt = last ? Math.min(now - last, 64) : 16.7;
    last = now;
    const gain = -Math.expm1(-dt / 72);
    state.x += (targetX - state.x) * gain;
    state.y += (targetY - state.y) * gain;
    state.strength += (goal - state.strength) * gain;
    const settled =
      Math.abs(state.x - targetX) + Math.abs(state.y - targetY) < 0.25 &&
      Math.abs(goal - state.strength) < 0.004;
    if (settled)
      Object.assign(state, { x: targetX, y: targetY, strength: goal });
    if (surface && bounds?.width && bounds?.height) {
      const x = Math.max(
        0,
        Math.min(1, (state.x - bounds.left) / bounds.width),
      );
      const y = Math.max(
        0,
        Math.min(1, (state.y - bounds.top) / bounds.height),
      );
      surface.style.setProperty("--light-x", (x * 100).toFixed(1) + "%");
      surface.style.setProperty("--light-y", (y * 100).toFixed(1) + "%");
      surface.style.setProperty(
        "--turn-x",
        ((0.5 - y) * 12).toFixed(2) + "deg",
      );
      surface.style.setProperty(
        "--turn-y",
        ((x - 0.5) * 16).toFixed(2) + "deg",
      );
    }
    if (!document.querySelector("dialog[open]")) update(state);
    if (!settled) frame = requestAnimationFrame(tick);
    else last = 0;
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function rest(immediate = false) {
    goal = 0;
    lightSurface(null);
    state.overAction = false;
    if (immediate) {
      if (frame) cancelAnimationFrame(frame);
      frame = last = 0;
      state.strength = 0;
      update(state);
    } else if (state.strength || frame) request();
  }
  document.addEventListener(
    "pointermove",
    (event) => {
      if (
        document.body.classList.contains("ribbon-active") ||
        !fine.matches ||
        reduce.matches ||
        event.pointerType === "touch" ||
        document.hidden
      ) {
        rest();
        return;
      }
      state.overAction = Boolean(
        event.target.closest("button,a,.ribbon-library"),
      );
      lightSurface(
        event.target.closest(".reader-art,.work-image,.run-chart,.note-swatch"),
      );
      targetX = event.clientX;
      targetY = event.clientY;
      if (!goal && !state.strength) {
        state.x = targetX;
        state.y = targetY;
      }
      goal = 1;
      request();
    },
    { passive: true },
  );
  window.addEventListener("scroll", () => lightSurface(null), {
    passive: true,
  });
  window.addEventListener("resize", () => rest(true));
  document.documentElement.addEventListener("pointerleave", () => rest());
  window.addEventListener("blur", () => rest(true));
  document.addEventListener("visibilitychange", () => rest(true));
  document.addEventListener("keydown", () => rest(true));
  reduce.addEventListener("change", () => rest(true));
  fine.addEventListener("change", () => rest(true));
  return () => rest(true);
}
