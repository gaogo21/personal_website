// Both views drive the same native scroll position. In the exhibition one screen
// pixel covers a different length of paper depending on the bend and camera.
export function attachShelfRail(
  surface,
  rail,
  { bounds, center, projected = false, signal },
) {
  const books = [...surface.querySelectorAll("button[data-book]")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    last = 0,
    target = 0,
    speed = 0,
    fraction = 0;
  let press = null,
    dragged = false,
    carrying = false;

  function stop() {
    cancelAnimationFrame(frame);
    frame = last = target = speed = fraction = 0;
    carrying = false;
    surface.classList.remove("is-panning");
  }
  function advance(delta) {
    const before = rail.scrollLeft;
    const position = before + delta + fraction;
    rail.scrollLeft = position;
    fraction = Math.min(1, Math.max(-1, position - rail.scrollLeft));
    return delta < 0
      ? rail.scrollLeft > 0
      : rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 0.5;
  }
  function tick(now) {
    frame = 0;
    if (document.hidden || document.querySelector("dialog[open]"))
      return stop();
    const dt = Math.min(36, last ? now - last : 16);
    last = now;
    speed += (target - speed) * -Math.expm1(-dt / (carrying ? 145 : 85));
    if (Math.abs(speed) < 0.01 || !advance(speed * dt)) return stop();
    frame = requestAnimationFrame(tick);
  }
  function animate() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  surface.addEventListener("pointermove", (e) => {
    if (press && e.pointerId === press.id) {
      const dx = press.lastX - e.clientX;
      if (!dragged) {
        const distance = Math.abs(press.startX - e.clientX);
        if (distance < 6 || distance < Math.abs(press.startY - e.clientY))
          return;
        dragged = true;
        surface.setPointerCapture(e.pointerId);
        surface.classList.add("is-dragging");
      }
      const now = performance.now();
      advance(dx * press.units);
      press.speed = (dx * press.units) / Math.max(8, now - press.lastTime);
      press.lastX = e.clientX;
      press.lastTime = now;
      return;
    }
    if (e.pointerType !== "mouse" || e.buttons || press) return;
    const box = bounds(e.clientY);
    if (!box || box.right <= box.left) return stop();
    const zone = Math.min(116, (box.right - box.left) * 0.19);
    const depth =
      e.clientX < box.left + zone
        ? -Math.max(0, 1 - (e.clientX - box.left) / zone)
        : Math.max(0, 1 - (box.right - e.clientX) / zone);
    if (!depth) return stop();
    carrying = false;
    target =
      Math.sign(depth) *
      Math.min(1, Math.abs(depth)) ** 1.35 *
      (reduced.matches ? 0.52 : 0.88) *
      (box.units ?? 1);
    if (
      (target < 0 && rail.scrollLeft <= 0) ||
      (target > 0 &&
        rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 0.5)
    )
      return stop();
    surface.classList.add("is-panning");
    animate();
  });
  surface.addEventListener("pointerleave", () => {
    if (!press && !carrying) stop();
  });
  surface.addEventListener("pointerdown", (e) => {
    stop();
    dragged = false;
    if (
      e.button !== 0 ||
      !e.isPrimary ||
      (!projected && e.pointerType !== "mouse")
    )
      return;
    press = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      speed: 0,
      units: bounds(e.clientY)?.units ?? 1,
    };
  });
  function release(e) {
    if (press?.id !== e.pointerId) return;
    const sample = press;
    press = null;
    surface.classList.remove("is-dragging");
    if (
      !dragged ||
      e.type !== "pointerup" ||
      reduced.matches ||
      performance.now() - sample.lastTime > 100
    )
      return;
    speed = Math.max(-2.5, Math.min(2.5, sample.speed));
    carrying = true;
    animate();
  }
  window.addEventListener("pointerup", release, { signal });
  window.addEventListener("pointercancel", release, { signal });
  surface.addEventListener(
    "click",
    (e) => {
      stop();
      if (dragged && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      dragged = false;
    },
    true,
  );
  surface.addEventListener(
    "wheel",
    (e) => {
      stop();
      if (!projected || e.ctrlKey) return;
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      if (!dx || (!e.shiftKey && Math.abs(dx) <= Math.abs(e.deltaY))) return;
      e.preventDefault();
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rail.clientWidth : 1;
      advance(dx * unit * (bounds(e.clientY)?.units ?? 1));
    },
    { passive: !projected },
  );
  surface.addEventListener("keydown", (e) => {
    stop();
    const index = books.indexOf(e.target.closest("[data-book]"));
    if (
      index < 0 ||
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
    )
      return;
    e.preventDefault();
    const to =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? books.length - 1
          : Math.max(
              0,
              Math.min(
                books.length - 1,
                index + (e.key === "ArrowRight" ? 1 : -1),
              ),
            );
    center(to);
    requestAnimationFrame(() => books[to].focus({ preventScroll: true }));
  });
  window.addEventListener("blur", stop, { signal });
  window.addEventListener("scroll", stop, { passive: true, signal });
  window.addEventListener("resize", stop, { signal });
  document.addEventListener("visibilitychange", stop, { signal });
  signal?.addEventListener("abort", stop, { once: true });
  return stop;
}
