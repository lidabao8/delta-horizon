/**
 * Splits a screen polyline into dashes of an exact length with exact gaps, carrying the phase across vertices, so the
 * dashes are evenly spaced however finely or unevenly the line was sampled (2026-12-16, the user: "uniformly spaced
 * dashes"). A point marked `gap` starts a new run (the line is broken there) and restarts the pattern.
 */
export interface DashPoint {
  readonly x: number;
  readonly y: number;
  readonly gap?: boolean;
}

export interface DashSegment {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function dashPolyline(points: readonly DashPoint[], dashPx: number, gapPx: number): DashSegment[] {
  const dash = Math.max(0.5, dashPx);
  const gap = Math.max(0.5, gapPx);
  const out: DashSegment[] = [];
  if (points.length < 2) return out;
  let drawing = true;
  let remaining = dash;
  // An open dash carried over vertices is merged into one segment chain: emit its pieces as they come.
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (b.gap) {
      drawing = true;
      remaining = dash;
      continue;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-9)) continue;
    const ux = dx / len;
    const uy = dy / len;
    let offset = 0;
    while (offset < len - 1e-9) {
      const take = Math.min(remaining, len - offset);
      if (drawing) out.push({ x0: a.x + ux * offset, y0: a.y + uy * offset, x1: a.x + ux * (offset + take), y1: a.y + uy * (offset + take) });
      offset += take;
      remaining -= take;
      if (remaining <= 1e-9) {
        drawing = !drawing;
        remaining = drawing ? dash : gap;
      }
    }
  }
  return out;
}
