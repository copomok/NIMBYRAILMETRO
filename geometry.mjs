// 정차 순서가 원본 노선의 연속된 부분 경로를 유일하게 결정하는 경우만 강조한다.
export function sections(line, stops) {
  const choices = new Map();
  for (const route of line.routes) {
    for (const seq of [route.stations, [...route.stations].reverse()]) {
      const loop = seq[0] === seq.at(-1);
      const path = loop ? seq.concat(seq.slice(1)) : seq;
      for (let start = 0; start < seq.length; start++) {
        if (path[start] !== stops[0]) continue;
        let end = start;
        for (const name of stops.slice(1)) {
          end = path.indexOf(name, end + 1);
          if (end < 0) break;
        }
        if (end > start && end - start < seq.length) {
          const nodes = path.slice(start, end + 1);
          choices.set(JSON.stringify(nodes), nodes);
        }
      }
    }
  }
  return choices.size === 1 ? [...choices.values()][0] : [];
}
export function affected(line, trip, closed) {
  const names = trip.s.map((p) => p.n);
  return closed.some(([a, b]) => {
    const routes = line.routes.filter((r) =>
      r.stations.some(
        (n, i) =>
          i &&
          ((n === a && r.stations[i - 1] === b) ||
            (n === b && r.stations[i - 1] === a)),
      ),
    );
    if (!routes.length) return false;
    if (crosses(names, a, b)) return true;
    const nodes = sections(line, names);
    if (nodes.length) return crosses(nodes, a, b);
    // 여러 지선을 이어 운행하는 열차는 각 정차역 쌍의 통과역을 확인한다.
    return names.slice(1).some((n, i) => {
      const from = names[i];
      const options = line.routes.filter(
        (r) => r.stations.includes(from) && r.stations.includes(n),
      );
      if (!options.length) return true;
      return options.some((r) => {
        const path = sections({ routes: [r] }, [from, n]);
        return path.length ? crosses(path, a, b) : crosses(r.stations, a, b);
      });
    });
  });
}

// 원본의 승인된 차단과 역 순서가 일치하는 구간만 주의 대상으로 삼는다.
// 기차 운휴 번호로 전철의 운휴 여부를 단정하지 않는다.
export function restrictions(events, lines, at = Date.now()) {
  return events.filter(
    (e) =>
      e.status === "operational" &&
      Date.parse(e.from) <= at &&
      at < Date.parse(e.to) &&
      lines.some((l) =>
        l.routes.some((r) => crosses(r.stations, ...e.between)),
      ),
  );
}
function crosses(nodes, a, b) {
  return nodes.some(
    (n, i) =>
      i > 0 &&
      ((n === a && nodes[i - 1] === b) || (n === b && nodes[i - 1] === a)),
  );
}

// 영업일 시작에 대한 상대 분으로 바꿔 워커와 화면이 같은 기준을 사용한다.
export function eventWindows(events, dayStart) {
  return events.map((e) => ({
    between: e.between,
    start: (Date.parse(e.from) - dayStart) / 60000,
    end: (Date.parse(e.to) - dayStart) / 60000,
  }));
}

// 통과역 시각은 보간하지 않고 양옆의 확인된 정차 시각을 범위로 사용한다.
export function blockedDuring(line, trip, windows, day = 0) {
  const offset = day * 1440;
  return windows.some(({ between, start, end }) => {
    if (trip.s[0].d + offset >= end || trip.s.at(-1).a + offset <= start)
      return false;
    if (!affected(line, trip, [between])) return false;
    for (let i = 1; i < trip.s.length; i++) {
      const prev = trip.s[i - 1],
        next = trip.s[i];
      if (prev.d + offset >= end || next.a + offset <= start) continue;
      if (affected(line, { s: [prev, next] }, [between])) return true;
    }
    return false;
  });
}

// 같은 역 쌍은 방향과 계통에 관계없이 한 번만 배치한다.
// 최초 계통의 진행 순서를 보존해 연속 구간에서 좌우가 뒤집히지 않게 한다.
export function segmentKey(a, b) {
  return JSON.stringify(a < b ? [a, b] : [b, a]);
}
export function diagramSegments(lines) {
  const edges = new Map();
  for (const line of lines)
    for (const { stations: s } of line.routes) {
      const loop = s[0] === s.at(-1);
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1],
          b = s[i];
        if (a === b) continue;
        const key = segmentKey(a, b);
        if (!edges.has(key))
          edges.set(key, {
            a,
            b,
            prev: i > 1 ? s[i - 2] : loop ? s.at(-2) : null,
            next: s[i + 1] ?? (loop ? s[1] : null),
            names: [],
          });
        const names = edges.get(key).names;
        if (!names.includes(line.name)) names.push(line.name);
      }
    }
  return edges;
}

// 양 끝에서 인접 구간의 방향을 평균하고 급격한 회차에서 제어점 길이를 제한한다.
export function diagramCurve(edge, xy, offset) {
  const { a, b, prev, next } = edge,
    A = xy(a),
    B = xy(b);
  const unit = (p, q) => {
    const x = q[0] - p[0],
      y = q[1] - p[1],
      d = Math.hypot(x, y) || 1;
    return [x / d, y / d];
  };
  const dir = unit(A, B),
    len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  function end(p, neighbor, sign) {
    const v = neighbor ? unit(xy(neighbor), p) : [0, 0];
    const t = unit([0, 0], [dir[0] + sign * v[0], dir[1] + sign * v[1]]);
    const [x, y] = t[0] * dir[0] + t[1] * dir[1] > 0.68 ? t : dir;
    const start = [p[0] - offset * y, p[1] + offset * x];
    const h = sign * Math.min(6, len * 0.14);
    return [start, [start[0] + x * h, start[1] + y * h]];
  }
  return [...end(A, prev, 1), ...end(B, next, -1).reverse()];
}
