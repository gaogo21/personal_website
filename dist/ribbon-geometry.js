// Camera space uses CSS pixels. Y points down the screen and Z points toward the viewer.
// Arc length follows the document, so two adjacent sections always meet at exactly one row.
export class RibbonCamera {
  configure(width, height, scroll, mix, yaw, pitch) {
    this.width = width;
    this.height = height;
    this.mix = mix;
    this.cx = width / 2;
    this.cy = height * 0.5;
    this.origin = scroll + this.cy;
    this.lens = height * 0.89;
    const scale = width < 700 ? 0.68 : 0.55;
    this.distance = this.lens * (1 + mix * (1 / scale - 1));
    this.angle = ((58 + pitch) * Math.PI) / 180;
    this.cos = Math.cos(this.angle);
    this.sin = Math.sin(this.angle);
    this.radius = height * 1.4;
    this.yawSin = Math.sin(yaw * mix);
    this.yawCos = Math.cos(yaw * mix);
  }

  row(docY) {
    const s = docY - this.origin;
    const angle = Math.max(
      0,
      Math.min(this.angle, this.angle + s / this.radius),
    );
    const c = Math.cos(angle),
      n = Math.sin(angle);
    // Integrate the tangent over a circular fillet. Both joins are position- and tangent-continuous.
    const arcY =
      s >= 0
        ? s * this.cos
        : this.radius * (n - this.sin) +
          Math.min(0, s + this.radius * this.angle);
    const arcZ = s >= 0 ? s * this.sin : this.radius * (this.cos - c);
    const dy = 1 + this.mix * (c - 1),
      dz = this.mix * n,
      length = Math.hypot(dy, dz);
    return {
      y: s + this.mix * (arcY - s),
      z: arcZ * this.mix,
      dy: dy / length,
      dz: dz / length,
    };
  }

  point(x, row, lift = 0) {
    const dx = x - this.cx,
      z = row.z + lift * row.dy;
    return {
      x: dx * this.yawCos + z * this.yawSin,
      y: row.y - lift * row.dz,
      z: z * this.yawCos - dx * this.yawSin,
    };
  }

  screen(p) {
    const scale = this.lens / Math.max(this.lens * 0.08, this.distance - p.z);
    return { x: this.cx + p.x * scale, y: this.cy + p.y * scale };
  }

  project(x, docY, lift = 0) {
    return this.screen(this.point(x, this.row(docY), lift));
  }

  // Project a point on the face of a standing exhibit, in the same frame used by pose().
  facePoint(item, u, v) {
    const row = this.row(item.y);
    const a = Math.atan2(row.dz, row.dy) - item.stand * this.mix;
    const base = this.point(
      item.x + (u - 0.5) * item.w,
      row,
      item.lift * this.mix,
    );
    const down = (v - item.pivot) * item.h;
    const depth = Math.sin(a) * down;
    return this.screen({
      x: base.x + this.yawSin * depth,
      y: base.y + Math.cos(a) * down,
      z: base.z + this.yawCos * depth,
    });
  }

  // A rigid exhibit rests on the tangent at its anchor. Its own face may stand up from the paper.
  pose(item) {
    const row = this.row(item.y);
    const base = this.point(item.x, row, item.lift * this.mix);
    const a = Math.atan2(row.dz, row.dy) - item.stand * this.mix;
    const c = Math.cos(a),
      s = Math.sin(a);
    const right = [this.yawCos, 0, -this.yawSin],
      down = [s * this.yawSin, c, s * this.yawCos];
    const normal = [c * this.yawSin, -s, c * this.yawCos];
    const left = item.w / 2,
      top = item.h * item.pivot;
    const tx = this.cx + base.x - left * right[0] - top * down[0];
    const ty = this.cy + base.y - top * down[1];
    const tz =
      this.lens - this.distance + base.z - left * right[2] - top * down[2];
    return (
      "matrix3d(" +
      [...right, 0, ...down, 0, ...normal, 0, tx, ty, tz, 1]
        .map((v) => +v.toFixed(5))
        .join(",") +
      ")"
    );
  }
}
