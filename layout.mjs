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
      a.dx = (a.x0 - a.x) * 0.006;
      a.dy = (a.y0 - a.y) * 0.006;
    }
    for (const [a, b, c] of bends) {
      b.dx += 0.078 * (a.x + c.x - 2 * b.x);
      b.dy += 0.078 * (a.y + c.y - 2 * b.y);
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
  // 정수 격자에서 노선별 직진과 8방향 정렬을 우선한다.
  // 장거리 급행 구간은 길이를 줄이려고 주변 역을 끌어당기지 않는다.
  const links = [...edges.values()];
  for (const p of all) {
    p.x = p.baseX = Math.round(p.x);
    p.y = p.baseY = Math.round(p.y);
    p.links = links.filter((pair) => pair.includes(p));
    p.turns = bends.filter((triple) => triple.includes(p));
  }
  function cost(p) {
    let value = 0.025 * ((p.x - p.baseX) ** 2 + (p.y - p.baseY) ** 2);
    for (const q of p.near) {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < 5) value += 20 * (5 - d) ** 2;
    }
    for (const [a, b] of p.links) {
      const x = Math.abs(a.x - b.x),
        y = Math.abs(a.y - b.y),
        d = Math.hypot(x, y);
      if (!d) return Infinity;
      const error = Math.min(x, y, Math.abs(x - y) * Math.SQRT1_2);
      value += 5 * error + 0.6 * error ** 2 + 0.14 * Math.min(36, (d - 7) ** 2);
    }
    for (const [a, b, c] of p.turns) {
      const x = b.x - a.x,
        y = b.y - a.y,
        u = c.x - b.x,
        v = c.y - b.y;
      const cosine =
        (x * u + y * v) / (Math.hypot(x, y) * Math.hypot(u, v) || 1);
      value += 13 * (1 - cosine) + 4 * Math.sqrt(Math.max(0, 1 - cosine));
    }
    // 역이 무관한 구간 위로 이동하는 것을 막는다.
    for (const [a, b] of p.passing) {
      const x = b.x - a.x,
        y = b.y - a.y;
      const t = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y);
      if (t > 0 && t < 1)
        value +=
          5 *
          Math.max(0, 2.6 - Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y)) **
            2;
    }
    return value;
  }
  for (let pass = 0; pass < 16; pass++) {
    for (const p of all) {
      if (pass % 4 === 0) {
        p.near = all.filter(
          (q) =>
            q !== p && Math.abs(q.x - p.x) < 24 && Math.abs(q.y - p.y) < 24,
        );
        p.passing = links.filter(
          ([a, b]) =>
            a !== p &&
            b !== p &&
            p.x > Math.min(a.x, b.x) - 20 &&
            p.x < Math.max(a.x, b.x) + 20 &&
            p.y > Math.min(a.y, b.y) - 20 &&
            p.y < Math.max(a.y, b.y) + 20,
        );
      }
      const { x, y } = p;
      let best = cost(p),
        bx = x,
        by = y;
      const radius = pass < 6 ? 2 : 1;
      for (let i = -radius; i <= radius; i++)
        for (let j = -radius; j <= radius; j++) {
          p.x = x + i;
          p.y = y + j;
          const score = cost(p);
          if (score < best) {
            best = score;
            bx = p.x;
            by = p.y;
          }
        }
      p.x = bx;
      p.y = by;
    }
  }
  const out = Object.fromEntries(all.map((p) => [p.n, [p.x, p.y]]));
  // 도심 환승 구역은 역 순서에 맞춰 별도 안내도 격자를 작성한다.
  // 일반 노선도에서만 쓰며 동명이역이나 추가 역과 충돌하면 자동 배치를 유지한다.
  if (out.서울) {
    const [x, y] = out.서울;
    const core = {
      충정로: [0, -6],
      무악: [0, -12],
      홍제: [-4, -16],
      종로1가: [4, -4],
      종로5가: [8, -8],
      장신대: [12, -12],
      청량리: [21, -12],
      장충: [9, -3],
      신당: [14, -3],
      명동: [5, 0],
      한남: [9, 2],
      한강진: [9, 7],
      서빙고: [9, 12],
      반포: [9, 17],
      후암: [0, 6],
      이태원: [2, 9],
      녹사평: [5, 7],
      이촌: [-2, 12],
      한강로: [-7, 7],
      노량진: [-15, 12],
      동노량진: [-7, 12],
      공덕: [-6, -1],
      노고산: [-10, -3],
      효창: [-6, 3],
      남가좌: [-11, -11],
      연희: [-6, -6],
      동소문: [8, -16],
      종암: [15, -16],
      안암: [15, -9],
      도선: [21, -6],
      황학: [19, -4],
      남금호: [18, 1],
      압구정: [14, 6],
      논현: [14, 13],
      교대: [8, 25],
      서역삼: [15, 22],
      역삼중앙: [18, 19],
      선릉: [21, 16],
      삼성: [22, 20],
    };
    const trial = { ...out };
    for (const [n, [u, v]] of Object.entries(core))
      if (out[n] && Math.hypot(out[n][0] - x - u, out[n][1] - y - v) < 7)
        trial[n] = [x + u, y + v];
    if (new Set(Object.values(trial).map(String)).size === all.length)
      return trial;
  }
  return out;
}
