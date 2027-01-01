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
      value += 7 * error + 0.8 * error ** 2 + 0.14 * Math.min(36, (d - 7) ** 2);
    }
    for (const [a, b, c] of p.turns) {
      const x = b.x - a.x,
        y = b.y - a.y,
        u = c.x - b.x,
        v = c.y - b.y;
      const cosine =
        (x * u + y * v) / (Math.hypot(x, y) * Math.hypot(u, v) || 1);
      value += 19 * (1 - cosine) + 6 * Math.sqrt(Math.max(0, 1 - cosine));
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
  const fixed = new Set();
  function align(base, reference, coords) {
    if (!out[base]) return;
    const [x, y] = out[base];
    for (const [n, [u, v]] of Object.entries(coords)) {
      const a = x + u - reference[0],
        b = y + v - reference[1];
      if (out[n] && Math.hypot(out[n][0] - a, out[n][1] - b) < 12) {
        out[n] = [a, b];
        fixed.add(n);
      }
    }
  }
  align("전주", [221, 639], {
    논산: [221, 542],
    남논산: [221, 550],
    연무: [221, 559],
    여산: [221, 578],
    봉동: [221, 598],
    송원: [221, 618],
    전주: [221, 639],
    강변: [221, 665],
    중인: [221, 671],
    익산: [189, 618],
    중앙: [194, 613],
    남중: [199, 608],
    영등: [209, 598],
    부송: [213, 598],
    익산산단: [217, 598],
    둔산공원: [229, 598],
    삼례: [200, 618],
    팔복: [215, 633],
  });
  align("김포공항", [160, 136], {
    임진강: [164, 70],
    문산: [164, 78],
    월롱: [156, 78],
    덕은: [156, 83],
    금릉: [156, 88],
    운정: [156, 92],
    야당: [156, 96],
    탄현: [160, 100],
    일산: [164, 100],
    풍산: [168, 104],
    백마: [168, 110],
    "내곡(고양)": [168, 114],
    능곡: [168, 120],
    행신: [172, 124],
    화전: [176, 124],
    수색: [182, 130],
    금촌: [161, 83],
    와동: [152, 92],
    남운정: [148, 96],
    서일산: [144, 100],
    교하: [144, 94],
    킨텍스: [154, 110],
    마두: [160, 110],
    덕양: [177, 110],
    삼송: [183, 110],
    고양종합운동장: [149, 100],
    주엽: [153, 100],
    일산호수공원: [157, 104],
    백석: [164, 114],
    화정: [177, 114],
    고양중앙로: [177, 119],
    원당: [177, 104],
    관산: [183, 98],
    강화: [119, 91],
    "월곶(김포)": [124, 96],
    통진: [130, 102],
    구래: [136, 108],
    장기감정: [142, 114],
    북변: [148, 120],
    풍무: [148, 126],
    장기노오지: [154, 132],
    김포공항: [160, 136],
    방화: [166, 130],
    송정: [164, 140],
    신월: [168, 144],
    화곡: [174, 138],
    등촌: [176, 136],
    목동: [180, 140],
    선유도: [184, 144],
    당산: [188, 148],
    신등촌: [170, 136],
    우장산: [170, 138],
    신화곡: [174, 144],
    신월중앙: [174, 150],
    월정: [168, 150],
  });
  // 도심 환승 구역은 역 순서에 맞춰 별도 안내도 격자를 작성한다.
  // 일반 노선도에서만 쓰며 동명이역이나 추가 역과 충돌하면 자동 배치를 유지한다.
  if (out.서울) {
    const [x, y] = out.서울;
    const core = {
      남목동: [-24, 3],
      연서공원: [-15, -21],
      사당: [4, 33],
      충정로: [0, -6],
      무악: [0, -12],
      홍제: [-4, -16],
      종로1가: [4, -4],
      종로5가: [9, -9],
      장신대: [11, -11],
      청량리: [21, -11],
      장충: [9, -6],
      신당: [11, -6],
      명동: [3, 0],
      한남: [9, 1],
      한강진: [9, 7],
      // 이촌·서빙고는 북안에, 압구정·청담은 남안에 배치해 한강 횡단 공간을 둔다.
      서빙고: [9, 11],
      반포: [9, 16],
      후암: [0, 7],
      이태원: [2, 7],
      녹사평: [4, 9],
      이촌: [-1, 11],
      한강로: [-7, 7],
      노량진: [-15, 12],
      동노량진: [-7, 12],
      공덕: [-7, 0],
      노고산: [-10, -3],
      효창: [-7, 3],
      남가좌: [-12, -12],
      연희: [-6, -6],
      동소문: [9, -16],
      종암: [16, -16],
      안암: [16, -8],
      도선: [21, -6],
      황학: [18, -6],
      남금호: [18, 1],
      압구정: [14, 11],
      논현: [14, 14],
      청담: [19, 11],
      경일: [21, 4],
      성수: [24, 4],
      서자양: [30, 4],
      자양: [30, 8],
      군자송정: [26, 0],
      구의: [35, 0],
      암사: [41, 0],
      천호: [41, 8],
      성내: [35, 14],
      이수: [-1, 28],
      내방: [3, 28],
      대법원: [6, 25],
      교대: [9, 22],
      서강남: [12, 19],
      서역삼: [15, 19],
      역삼중앙: [18, 19],
      선릉: [21, 19],
      삼성: [24, 19],
      종합운동장: [27, 19],
      잠실새내: [30, 19],
      잠실: [33, 19],
      역삼: [20, 26],
      도곡: [20, 30],
      삼전: [28, 26],
      일원: [28, 33],
      가락: [35, 25],
      복정: [35, 31],
      개롱: [40, 25],
      서초: [12, 30],
      남양재: [12, 38],
    };
    const trial = { ...out };
    for (const [n, [u, v]] of Object.entries(core))
      if (out[n] && Math.hypot(out[n][0] - x - u, out[n][1] - y - v) < 14)
        trial[n] = [x + u, y + v];
    if (new Set(Object.values(trial).map(String)).size === all.length)
      return straighten(
        trial,
        lines,
        new Set([...fixed, ...Object.keys(core)]),
      );
  }
  return straighten(out, lines, fixed);
}

// 전체 안내도의 경로를 한 번 계산한다. 지역·노선 필터를 바꿔도 꺾이는 위치는 동일하다.
import { diagramSegments } from "./geometry.mjs";
export function diagramPaths(lines, layout) {
  const occupied = new Set(),
    result = {};
  const stations = Object.values(layout);
  const priority = (e) => {
    const [x, y] = layout[e.a],
      [u, v] = layout[e.b];
    return (
      Number(x === u || y === v || Math.abs(x - u) === Math.abs(y - v)) * 100 +
      e.names.length * 10 -
      Math.hypot(x - u, y - v) * 0.01
    );
  };
  const sorted = [...diagramSegments(lines)].sort(
    ([, a], [, b]) => priority(b) - priority(a),
  );
  for (const [key, e] of sorted) {
    const a = layout[e.a],
      b = layout[e.b],
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const d = Math.min(Math.abs(dx), Math.abs(dy)),
      axis = [dx - Math.sign(dx) * d, dy - Math.sign(dy) * d],
      diag = [Math.sign(dx) * d, Math.sign(dy) * d];
    const paths = [];
    const add = (p, v, f = 1) => [p[0] + v[0] * f, p[1] + v[1] * f];
    if (!d || (!axis[0] && !axis[1])) paths.push([a, b]);
    else
      for (const [u, v] of [
        [axis, diag],
        [diag, axis],
      ]) {
        paths.push([a, add(a, u), b]);
        const size = Math.max(...u.map(Math.abs));
        for (let k = 1; k < size; k++) {
          const mid = add(a, u, k / size).map(Math.round);
          paths.push([a, mid, add(mid, v), b]);
        }
      }
    // 같은 축에서 서로 다른 노선이 겹칠 경우 양쪽의 평행 경로도 비교한다.
    const direct = paths.length === 1;
    if (direct) {
      for (const side of [-1, 1])
        for (const step of [1, 2, 3]) {
          const unit = step / Math.max(Math.abs(dx), Math.abs(dy));
          if (unit >= 0.5) continue;
          const shift = [-dy * side * unit, dx * side * unit];
          paths.push([
            a,
            add(add(a, [dx, dy], unit), shift),
            add(add(b, [dx, dy], -unit), shift),
            b,
          ]);
        }
    }
    const nearby = stations.filter(
      (p) =>
        p !== a &&
        p !== b &&
        p[0] >= Math.min(a[0], b[0]) - 3 &&
        p[0] <= Math.max(a[0], b[0]) + 3 &&
        p[1] >= Math.min(a[1], b[1]) - 3 &&
        p[1] <= Math.max(a[1], b[1]) + 3,
    );
    let best = Infinity,
      chosen,
      slots;
    for (const path of paths) {
      let score = (path.length - 2) * (direct ? 200 : 32);
      const cells = [];
      for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i - 1],
          [u, v] = path[i],
          h = u - x,
          k = v - y,
          len = Math.hypot(h, k);
        if (len < 2) score += 300;
        for (const [m, n] of nearby) {
          const t = Math.max(
            0,
            Math.min(1, ((m - x) * h + (n - y) * k) / (len * len)),
          );
          const distance = Math.hypot(m - x - t * h, n - y - t * k);
          if (distance < 2)
            score += distance < 0.1 ? 1000 : 12 * (2 - distance) ** 2;
        }
        const count = Math.round(Math.max(Math.abs(h), Math.abs(k)));
        for (let j = 0; j < count; j++) {
          const cell = [
            Math.round(2 * x + ((2 * j + 1) * h) / count),
            Math.round(2 * y + ((2 * j + 1) * k) / count),
            Math.sign(h * k),
          ].join();
          if (occupied.has(cell)) score += 14;
          cells.push(cell);
        }
      }
      for (const [prev, p, q] of [
        [layout[e.prev], a, path[1]],
        [layout[e.next], b, path.at(-2)],
      ]) {
        if (!prev) continue;
        const x = p[0] - prev[0],
          y = p[1] - prev[1],
          u = q[0] - p[0],
          v = q[1] - p[1];
        score +=
          6 *
          (1 - (x * u + y * v) / (Math.hypot(x, y) * Math.hypot(u, v) || 1));
      }
      if (score < best) {
        best = score;
        chosen = path;
        slots = cells;
      }
    }
    slots.forEach((s) => occupied.add(s));
    result[key] = chosen;
  }
  return result;
}
// 역 쌍별 정렬 후에도 남는 한두 칸짜리 계단을 노선 전체에서 줄인다.
// 같은 축을 공유하는 연속 구간을 함께 옮겨 개별 역 이동의 한계를 보완한다.
function straighten(layout, lines, fixed) {
  const names = Object.keys(layout);
  const origin = structuredClone(layout);
  const edges = [...diagramSegments(lines).values()].map((e) => [e.a, e.b]);
  const triples = [];
  for (const line of lines)
    for (const { stations: s } of line.routes)
      for (let i = 2; i < s.length; i++) triples.push(s.slice(i - 2, i + 1));
  const adjacent = new Map(names.map((n) => [n, []]));
  for (const [a, b] of edges) {
    adjacent.get(a).push(b);
    adjacent.get(b).push(a);
  }
  const axes = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  const axis = (n, [u, v]) => layout[n][0] * u + layout[n][1] * v;
  function improve(group, range) {
    if (group.some((n) => fixed.has(n))) return;
    const has = new Set(group);
    const links = edges.filter(([a, b]) => has.has(a) !== has.has(b));
    const turns = triples.filter(
      (t) => t.some((n) => has.has(n)) && !t.every((n) => has.has(n)),
    );
    const near = group.map((n) => {
      const [x, y] = layout[n];
      return [
        n,
        names.filter(
          (k) =>
            !has.has(k) &&
            Math.abs(layout[k][0] - x) < 10 &&
            Math.abs(layout[k][1] - y) < 10,
        ),
      ];
    });
    const start = group.map((n) => layout[n]);
    function cost(dx, dy) {
      let c = 0;
      for (let i = 0; i < group.length; i++) {
        const [n, others] = near[i],
          x = start[i][0] + dx,
          y = start[i][1] + dy;
        layout[n] = [x, y];
        const shift = (origin[n][0] - x) ** 2 + (origin[n][1] - y) ** 2;
        c += shift * 0.65;
        if (shift > 49) c += 1000;
        for (const k of others) {
          const [u, v] = layout[k],
            d = (x - u) ** 2 + (y - v) ** 2;
          if (d < 16) c += (16 - d) * 6;
          if (d < 6) c += 5000;
        }
      }
      for (const [a, b] of links) {
        const [x, y] = layout[a],
          [u, v] = layout[b];
        const h = Math.abs(x - u),
          k = Math.abs(y - v),
          err = Math.min(h, k, Math.abs(h - k));
        if (err) c += 38 + (err === 1 ? 65 : 0);
        const len = Math.hypot(h, k),
          prior = Math.hypot(
            origin[a][0] - origin[b][0],
            origin[a][1] - origin[b][1],
          );
        c += 0.35 * (len - prior) ** 2;
      }
      for (const [a, b, d] of turns) {
        const [x, y] = layout[a],
          [u, v] = layout[b],
          [m, n] = layout[d];
        const cosine =
          ((u - x) * (m - u) + (v - y) * (n - v)) /
          (Math.hypot(u - x, v - y) * Math.hypot(m - u, n - v) || 1);
        c +=
          Math.max(0, 0.48 - cosine) * 75 +
          24 * (1 - cosine) +
          (cosine < 0.99999 ? 9 : 0);
      }
      return c;
    }
    let best = cost(0, 0),
      bx = 0,
      by = 0;
    for (let x = -range; x <= range; x++)
      for (let y = -range; y <= range; y++) {
        const c = cost(x, y);
        if (c < best) {
          best = c;
          bx = x;
          by = y;
        }
      }
    cost(bx, by);
  }
  for (let round = 0; round < 4; round++) {
    for (const n of names) improve([n], round === 0 ? 4 : 2);
    for (const direction of axes) {
      const seen = new Set();
      for (const n of names) {
        if (seen.has(n)) continue;
        const chain = [n];
        seen.add(n);
        for (const p of chain)
          for (const k of adjacent.get(p))
            if (!seen.has(k) && axis(k, direction) === axis(p, direction)) {
              seen.add(k);
              chain.push(k);
            }
        if (chain.length > 1) improve(chain, 2);
      }
    }
  }
  // 인게임에서 평택안성선은 평택 동쪽으로 이어지며 남평택은 별도 분기다.
  const corridor = "평택 신평택 평택시청 평택대 용이 공도 중앙대".split(" ");
  if (layout.남평택 && corridor.every((n) => layout[n])) {
    const [x, y] = layout.평택;
    const trial = { ...layout, 남평택: [x + 6, y + 6] };
    corridor.forEach((n, i) => (trial[n] = [x + 4 * i, y]));
    if (new Set(Object.values(trial).map(String)).size === names.length)
      return trial;
  }
  return layout;
}

// 원본 안내도의 동서·남북 순위를 유지하면서 밀집한 도시 축에 격자를 추가한다.
// 서울·수원, 대구·부산의 중심부에서 두 축을 함께 늘려 대각선도 그대로 유지한다.
const urbanBands = [
  [[119, 277], [530, 590], [613, 720]],
  [[83, 272], [592, 647], [730, 849]],
];
function stretch(v, axis) {
  return urbanBands[axis].reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(v, b) - a), v);
}
export function guidePoint([x, y]) {
  return [stretch(x, 0), stretch(y, 1)];
}

// 축별 배율이 바뀌는 경계에서 하천·해안선도 같은 격자로 다시 꺾는다.
function guideOutline(path, closed = false, maxSpan = 120) {
  const out = [];
  function connect(start, end) {
    const [x, y] = guidePoint(start), [u, v] = guidePoint(end);
    const dx = u - x, dy = v - y;
    const d = Math.min(Math.abs(dx), Math.abs(dy));
    if (d && Math.abs(dx) !== Math.abs(dy)) {
      const mid = start.map((p, i) => Math.round((p + end[i]) / 2));
      if (Math.abs(dx) + Math.abs(dy) > maxSpan) {
        connect(start, mid);
        connect(mid, end);
        return;
      }
      const k = Math.floor(d / 2);
      if (k) out.push([x + Math.sign(dx)*k, y + Math.sign(dy)*k]);
      out.push([u - Math.sign(dx)*(d-k), v - Math.sign(dy)*(d-k)]);
    }
    out.push([u,v]);
  }
  for (const [i, point] of path.entries()) {
    if (!i && !closed) out.push(guidePoint(point));
    else connect(path.at(i-1), point);
  }
  return out.filter(([x,y],i) => {
    if (!closed && (!i || i === out.length-1)) return true;
    const [a,b] = out.at(i-1), [u,v] = out[(i+1)%out.length];
    return (x-a)*(v-y) !== (y-b)*(u-x);
  });
}
export function guideLayers(layout, rivers, scenery) {
  for (const r of rivers) r.points = guideOutline(r.points);
  scenery.coast = guideOutline(scenery.coast, true);
  scenery.islands = scenery.islands.map(p => guideOutline(p, true, 12));
  for (const p of scenery.places) p.at = guidePoint(p.at);
  for (const p of scenery.parks) {
    const [x, y] = guidePoint([p.x, p.y]);
    const [u, v] = guidePoint([p.x+p.w, p.y+p.h]);
    Object.assign(p, {x, y, w:u-x, h:v-y});
  }
  return {
    layout: Object.fromEntries(Object.entries(layout).map(([n,p]) => [n,guidePoint(p)])),
    rivers, scenery,
  };
}

// 개통·연장으로 순서가 달라진 구간은 전후역을 한 묶음으로 재배치한다.
export function alignExtensions(layout) {
  const corridors = [
    {암사:[369,201],천호공원:[369,209],천호:[369,217],
     상일동:[381,201],명일:[381,211],생태공원:[381,223],
     길동:[375,223],"강동(서울)":[369,223],중앙보훈병원:[375,229],
     둔촌:[370,234],오금:[365,239],구리경찰서:[375,195],"교문(구리시청)":[375,184]},
    {서청주:[471,593],구성:[496,577],내수:[503,570],증평:[510,563]},
    {세천:[487,680],신하대청:[492,675],대정:[492,665]},
    {경희대:[335,379],남서천:[335,391],서동탄:[335,403],"반송(화성)":[344,403]},
    {하길:[267,459],"구문천(향남제약공단)":[277,469],신향남:[277,457]},
  ];
  for (const row of corridors) {
    if (Object.keys(row).every(n=>layout[n] && Math.hypot(...row[n].map((x,i)=>x-layout[n][i]))<40))
      Object.assign(layout,row);
  }
}
