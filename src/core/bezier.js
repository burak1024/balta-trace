// Point on a PathPlanner path at a fractional waypoint position (segment index + t).
export function pointOnPath(path, pos) {
  const w = path.waypoints, last = w.length - 1;
  if (pos <= 0) return { ...w[0].anchor };
  if (pos >= last) return { ...w[last].anchor };
  const j = Math.floor(pos), t = pos - j, u = 1 - t;
  const p0 = w[j].anchor, p1 = w[j].nextControl, p2 = w[j + 1].prevControl, p3 = w[j + 1].anchor;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}
