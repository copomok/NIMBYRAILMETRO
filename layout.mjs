// 실제 선로와 분리된 표시용 역 배치. 같은 역은 모든 노선이 한 점을 공유한다.
export function diagram(lines) {
  const points = new Map(),
    edges = new Map(),
    bends = [];
  for (const line of lines)
    for (const r of line.routes) {
      const path = r.stations.map((n, i) => {
        if (!points.has(n)) {
          const [x, y] = r.xy[i];
          points.set(n, { n, x, y, x0: x, y0: y });
        }
        return points.get(n);
      });
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i];
        if (a === b) continue;
        edges.set(JSON.stringify([a.n, b.n].sort()), [a, b]);
        if (i > 1) bends.push([path[i - 2], a, b]);
      }
    }
  const all = [...points.values()];
  // 역 간격 균등화, 굴곡 완화, 45도 정렬, 인접 역 밀어내기를 반복한다.
  for (let pass = 0; pass < 180; pass++) {
    for (const a of all) {
      a.dx = (a.x0 - a.x) * 0.012;
      a.dy = (a.y0 - a.y) * 0.012;
    }
    for (const [a, b, c] of bends) {
      b.dx += 0.045 * (a.x + c.x - 2 * b.x);
      b.dy += 0.045 * (a.y + c.y - 2 * b.y);
    }
    for (const [a, b] of edges.values()) {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy);
      const angle =
        (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4;
      const target = Math.max(6, Math.min(10, d));
      const x = 0.11 * (dx - target * Math.cos(angle)),
        y = 0.11 * (dy - target * Math.sin(angle));
      a.dx += x;
      a.dy += y;
      b.dx -= x;
      b.dy -= y;
    }
    const cells = new Map();
    for (const a of all) {
      const i = Math.floor(a.x / 7),
        j = Math.floor(a.y / 7);
      for (let x = i - 1; x <= i + 1; x++)
        for (let y = j - 1; y <= j + 1; y++) {
          for (const b of cells.get(x + "," + y) || []) {
            const dx = a.x - b.x || 0.01,
              dy = a.y - b.y || 0.01,
              d = Math.hypot(dx, dy);
            if (d >= 7) continue;
            const k = (0.32 * (7 - d)) / d;
            a.dx += dx * k;
            a.dy += dy * k;
            b.dx -= dx * k;
            b.dy -= dy * k;
          }
        }
      const key = i + "," + j;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(a);
    }
    for (const a of all) {
      a.x += Math.tanh(a.dx);
      a.y += Math.tanh(a.dy);
    }
  }
  const used = new Set(),
    layout = {};
  for (const a of all) {
    let x = Math.round(a.x / 2),
      y = Math.round(a.y / 2);
    while (used.has(x + "," + y)) x++;
    used.add(x + "," + y);
    layout[a.n] = [x * 2, y * 2];
  }
  return layout;
}
