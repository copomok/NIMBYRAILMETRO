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

// 평행 이동한 두 직선의 교점을 모서리로 써서 공유 구간의 간격과 각도를 유지한다.
export function parallelPath(path, offset, pinStart = false, pinEnd = false) {
  if (!offset) return path;
  const normals = path.slice(1).map(([x, y], i) => {
    const [a, b] = path[i],
      len = Math.hypot(x - a, y - b);
    return [(b - y) / len, (x - a) / len];
  });
  // 직선 분기는 단일 노선 쪽 끝만 45도로 복귀시켜 역 중심에서 잇는다.
  if (path.length === 2 && (pinStart || pinEnd)) {
    const [a, b] = normals[0];
    const [[x, y], [u, v]] = path;
    const d = Math.min(Math.abs(offset), Math.hypot(u - x, v - y) * 0.4);
    const k = Math.sign(offset) * d;
    return [
      ...(pinStart ? [path[0]] : []),
      [x + a * k + (pinStart ? b * d : 0), y + b * k - (pinStart ? a * d : 0)],
      [u + a * k - (pinEnd ? b * d : 0), v + b * k + (pinEnd ? a * d : 0)],
      ...(pinEnd ? [path[1]] : []),
    ];
  }
  return path.map(([x, y], i) => {
    const [a, b] = normals[i - 1] ?? normals[0],
      [u, v] = normals[i] ?? normals.at(-1);
    // 분기 반대쪽의 단일 노선 역은 중심에 고정하고, 인접 직선의 교점만 옮긴다.
    if (path.length > 2) {
      if ((pinStart && i === 0) || (pinEnd && i === path.length - 1))
        return [x, y];
      const left = pinStart && i === 1 ? 0 : offset;
      const right = pinEnd && i === path.length - 2 ? 0 : offset;
      const det = a * v - b * u;
      if (left !== right && Math.abs(det) > 1e-8)
        return [
          x + (left * v - right * b) / det,
          y + (right * a - left * u) / det,
        ];
    }
    const k = offset / (1 + a * u + b * v);
    return [x + k * (a + u), y + k * (b + v)];
  });
}

// 환승역을 같은 방향으로 빠져나가는 별개 구간도 첫 분기까지 색이 겹치지 않도록 띄운다.
export function exitLanes(edges, paths) {
  const exits = new Map(),
    links = new Map();
  for (const [key] of edges) {
    const path = paths[key];
    for (const sign of [1, -1]) {
      const [x, y] = path.at(sign === 1 ? 0 : -1),
        [u, v] = path.at(sign === 1 ? 1 : -2);
      const id = [x, y, Math.sign(u - x), Math.sign(v - y)].join();
      const other = exits.get(id);
      if (other) {
        for (const [a, b] of [
          [other.key, key],
          [key, other.key],
        ]) {
          if (!links.has(a)) links.set(a, []);
          links.get(a).push([b, sign * other.sign]);
        }
      } else exits.set(id, { key, sign });
    }
  }
  const lanes = new Map();
  for (const first of links.keys()) {
    if (lanes.has(first)) continue;
    const group = new Map([[first, 1]]);
    for (const [key, sign] of group)
      for (const [next, k] of links.get(key))
        if (!group.has(next)) group.set(next, sign * k);
    const total = [...group.keys()].reduce(
      (n, key) => n + edges.get(key).names.length,
      0,
    );
    const sorted = [...group].sort(
      ([a], [b]) => edges.get(a).names.length - edges.get(b).names.length,
    );
    let pos = -(total - 1) / 2;
    for (const [key, sign] of sorted) {
      const size = edges.get(key).names.length;
      lanes.set(key, sign * (pos + (size - 1) / 2));
      pos += size;
    }
  }
  return lanes;
}

// 출발 목록은 시간 순서를 유지하고, 급행도 경로가 확인되면 인접역 기준으로 묶는다.
export function stationBoards(lines, station, departures) {
  const boards = new Map(),
    cache = new Map();
  for (const entry of departures) {
    const name = entry.trip.line;
    if (!boards.has(name)) {
      boards.set(name, new Map());
      cache.set(name, new Map());
    }
    const sides = boards.get(name),
      directions = cache.get(name);
    if (!directions.has(entry.next)) {
      const path = sections(lines[name], [station, entry.next]);
      directions.set(entry.next, path[1] || entry.next);
    }
    const heading = directions.get(entry.next);
    if (!sides.has(heading)) sides.set(heading, []);
    sides.get(heading).push(entry);
  }
  return boards;
}

export function stationNeighbors(line, n) {
  const before = new Set(),
    after = new Set();
  for (const { stations: s } of line.routes) {
    const loop = s.length > 2 && s[0] === s.at(-1);
    for (let i = 0; i < s.length - Number(loop); i++) {
      if (s[i] !== n) continue;
      const prev = s[i - 1] ?? (loop ? s.at(-2) : null),
        next = s[i + 1];
      // 충청선처럼 역순으로 중복되는 공유 구간은 먼저 등록된 계통의 방향을 유지한다.
      if (prev && prev !== n && !after.has(prev)) before.add(prev);
      if (next && next !== n && !before.has(next)) after.add(next);
    }
  }
  return [[...before], [...after]];
}

// 좌측 기점 방면, 우측 종점 방면. 방면 선택은 같은 쪽의 분기만 바꾼다.
export function boardColumns(line, station, sides, selected) {
  return stationNeighbors(line, station).map((names) => {
    const available = names.filter((n) => sides.has(n));
    return available.includes(selected) ? selected : available[0];
  });
}

// 지선 분기 방향은 시간표에 실제 존재하는 인접 정차 순서에서 가져온다.
export function diagramDirections(lines, edges, db) {
  const signs = new Map();
  for (const line of lines) {
    if (line.loop || line.routes.length < 2) continue;
    const degree = new Map();
    for (const { a, b, names } of edges.values())
      if (names.includes(line.name))
        for (const n of [a, b]) degree.set(n, (degree.get(n) || 0) + 1);
    const trips = db?.byLine.get(line.name) || [];
    for (const [key, { a, b, names }] of edges) {
      if (!names.includes(line.name)) continue;
      for (const [start, next] of [
        [a, b],
        [b, a],
      ]) {
        if (degree.get(start) < 3) continue;
        const trip = trips.find(
          (t) =>
            degree.get(t.dest) === 1 &&
            t.s.some((s, i) => s.n === start && t.s[i + 1]?.n === next),
        );
        if (!trip) continue;
        const id = line.name + key;
        if (!signs.has(id)) signs.set(id, []);
        signs
          .get(id)
          .push({ reverse: start === b, dest: trip.dest });
      }
    }
  }
  return signs;
}

// 병행 선로의 간격은 구간마다 다르므로 양 끝을 역 중심에 맞춘다.
// 45도 모서리의 평행 이동과 양 끝 접속에 필요한 길이를 함께 확보한다.
export function laneSpacing(path, span, pitch) {
  if (!span) return pitch;
  const shortest = Math.min(
    ...path.slice(1).map(([x, y], i) => Math.hypot(x - path[i][0], y - path[i][1])),
  );
  return Math.min(pitch, (shortest * 0.4) / span);
}

export function stationPath(path, offset) {
  if (!offset) return path;
  if (path.length === 2) return parallelPath(path, offset, true, true);
  const curve = parallelPath(path, offset);
  for (const [i, j] of [[0, 1], [path.length - 1, path.length - 2]]) {
    const [x, y] = path[i], [u, v] = path[j];
    const k = Math.abs(offset) / Math.hypot(u - x, v - y);
    curve[i][0] += (u - x) * k;
    curve[i][1] += (v - y) * k;
  }
  return [path[0], ...curve, path.at(-1)];
}

// 종로 병행 구간은 역마다 중심으로 모으지 않고 장신대에서 한 번만 꺾는다.
// 구간별 경로 강조를 위해 평행 이동 후 다시 역 단위로 나눈다.
export function jongnoLanes(edges, project, pitch) {
  const stops = ["청량리", "장신대", "종로5가", "종로1가", "서울", "한강로"];
  const keys = stops.slice(1).map((n, i) => segmentKey(stops[i], n));
  const lanes = new Map();
  const names = edges.get(keys[0])?.names;
  if (!names || names.length < 2 || keys.some((key, i) => {
    const e = edges.get(key);
    return e?.a !== stops[i] || e.names.length !== names.length ||
      names.some((name, j) => e.names[j] !== name);
  })) return lanes;
  const parts = keys.map(project);
  if (parts.some(p => p.length !== 2)) return lanes;
  const path = [...parts.map(p => p[0]), parts.at(-1)[1]];
  const half = (names.length - 1) / 2;
  const spacing = laneSpacing(path, half, pitch);
  const curves = names.map((_, i) => {
    const offset = (i - half) * spacing;
    return stationPath(path, offset);
  });
  keys.forEach((key, i) => {
    lanes.set(key, curves.map((c, j) =>
      j === half ? parts[i] : c.slice(i ? i + 1 : 0, i === keys.length - 1 ? c.length : i + 3)));
  });
  // 서울에서 같은 방향으로 나가는 GTX는 종로 선로 바깥으로 분리한다.
  const bypass = segmentKey("서울", "청량리");
  const express = edges.get(bypass);
  if (express?.a === "서울") {
    const p = project(bypass);
    if (p.length === 4 && p[1][1] === p[2][1]) {
      // 첫 대각선만 오른쪽으로 옮겨 명동을 지나는 수평 구간은 유지한다.
      const delta = Math.min(half * spacing * Math.SQRT2, (p[2][0] - p[1][0]) / 3);
      const shifted = p.map(([x, y], i) => [i < 2 ? x + delta : x, y]);
      const gap = laneSpacing(shifted, express.names.length, pitch);
      lanes.set(bypass, express.names.map((_, i) => {
        const curve = stationPath(shifted, (i + 1) * gap);
        curve[0] = p[0];
        curve[1] = [p[0][0], p[0][1] + delta + Math.SQRT2 * (i + 1) * gap];
        return curve;
      }));
    }
  }
  return lanes;
}

// Web Mercator를 경도와 동일한 단위로 투영한다.
export function mercator([lon, lat]) {
  return [lon, -Math.asinh(Math.tan(lat * Math.PI / 180)) * 180 / Math.PI];
}

// 시간표상 정차 중에는 이동하지 않고, 출발 후에는 선분 길이에 비례해 이동한다.
// 정차역 사이에서만 가속·감속한다. 속도 곡선의 적분값을 정규화해 시각표와 일치시킨다.
export function travelProgress(start,end,time) {
  if (time<=start) return 0;
  if (time>=end) return 1;
  const duration=end-start, t=(time-start)/duration;
  const ramp=Math.min(.22,20/(duration*60));
  const elapsed=Math.min(t,1-t);
  const u=elapsed/ramp;
  const distance=elapsed<ramp ? ramp*u*u*u*(1-u/2) : elapsed-ramp/2;
  const fraction=distance/(1-ramp);
  return t<=.5 ? fraction : 1-fraction;
}

const pathDistances=new WeakMap();
export function alongPath(path, start, end, time) {
  if (!path.length) return null;
  if (time <= start) return path[0];
  if (time >= end || path.length===1) return path.at(-1);
  // 확대·이동으로 투영이 바뀌면 새 경로가 생성된다. 같은 경로는 누적 거리를 재사용한다.
  let cumulative=pathDistances.get(path);
  if (!cumulative) {
    cumulative=new Float64Array(path.length);
    for (let i=1;i<path.length;i++) {
      const [x,y]=path[i-1];
      cumulative[i]=cumulative[i-1]+Math.hypot(path[i][0]-x,path[i][1]-y);
    }
    pathDistances.set(path,cumulative);
  }
  const distance=cumulative.at(-1)*(time-start)/(end-start);
  let lo=0, hi=path.length-1;
  while (hi-lo>1) {
    const mid=(hi+lo)>>1;
    if (cumulative[mid]<=distance) lo=mid;
    else hi=mid;
  }
  const fraction=(distance-cumulative[lo])/(cumulative[hi]-cumulative[lo] || 1);
  return path[lo].map((v,j)=>v+(path[hi][j]-v)*fraction);
}

// 순환선은 역 쌍만으로 양방향의 우회 경로가 모두 성립하므로 인접 정차를 먼저 확인한다.
export function mappedStops(line, a, b) {
  if (line.loop && line.routes.some(r => crosses(r.stations, a, b))) return [a, b];
  return sections(line, [a, b]);
}

// 지도 표시용 역 구내 정렬. 원본 좌표와 보완 구간 인덱스는 변경하지 않는다.
// 역 중심에서 일정 거리까지 따라가서 방향을 구한다. 매우 짧은 보완선이나
// 멀리 떨어진 다음 꼭짓점 하나가 승강장 방향을 결정하지 않도록 한다.
function approachDirection(points, reverse) {
  const last=points.length-1;
  const at=i=>points[reverse ? last-i : i];
  let target=at(0);
  for (let i=1;i<=last;i++) {
    const a=at(i-1), b=at(i);
    const radius=p=>Math.hypot(p[0]-at(0)[0],p[1]-at(0)[1]);
    if (radius(b)>=.0035) {
      const t=(.0035-radius(a))/(radius(b)-radius(a));
      target=a.map((x,k)=>x+(b[k]-x)*t);
      break;
    }

    target=b;
  }
  return Math.atan2(target[1]-at(0)[1],target[0]-at(0)[0]);
}

// 역 대표 좌표까지의 보완선은 선로 방향을 결정하는 데 사용하지 않는다.
function railDirection(edge,reverse) {
  const {points,gaps}=edge;
  const start=gaps.find(([i])=>i===0)?.[1] ?? 0;
  const end=gaps.find(([,j])=>j===points.length-1)?.[0] ?? points.length-1;
  return approachDirection(end>start ? points.slice(start,end+1) : points,reverse);
}

export function platformKey(edge,end) {
  return end ? (edge.via ? edge.b+"|"+edge.via : edge.b) : edge.a;
}

function platformGroups(edges) {
  const stations=new Map();
  for (const edge of edges) for (const reverse of [false,true]) {
    const station=platformKey(edge,reverse);
    if (!stations.has(station)) stations.set(station,[]);
    const groups=stations.get(station);
    // 같은 노선의 두 접근로가 서로 다른 각도여도 하나의 승강장을 공유한다.
    const shared=groups.filter(g=>edge.names.some(n=>g.lines.has(n)));
    const group=shared.shift() ?? {lines:new Set(),angles:[],entries:[]};
    if (!groups.includes(group)) groups.push(group);
    for (const other of shared) {
      for (const n of other.lines) group.lines.add(n);
      group.angles.push(...other.angles);
      group.entries.push(...other.entries);
      groups.splice(groups.indexOf(other),1);
    }
    for (const n of edge.names) group.lines.add(n);
    group.angles.push(railDirection(edge,reverse));
    if (edge.matched) {
      const last=edge.points.length-1;
      const gap=edge.gaps.find(([a,b])=>reverse ? b===last : a===0);
      group.entries.push(edge.points[gap ? gap[reverse?0:1] : reverse?last:0]);
    }
  }
  for (const [station,groups] of stations) {
    const axes=[];
    for (const {lines,angles,entries} of groups) {
      // 분기역에서는 가장 반대 방향에 가까운 두 진입로의 중간 축을 택한다.
      let first=angles[0], second=first, best=1;
      for (const a of angles) for (const b of angles) {
        const dot=Math.cos(a-b);
        if (dot<best) { first=a; second=b; best=dot; }
      }
      const angle=best>0 ? first : Math.atan2(Math.sin(first)-Math.sin(second),
        Math.cos(first)-Math.cos(second));
      // 방향이 비슷해도 떨어진 선로에서는 각자의 진입 각도를 유지한다.
      let axis=axes.find(g=>Math.abs(Math.cos(g.angle-angle))>.88 &&
        (!entries.length || !g.entries.length || entries.some(([x,y])=>
          g.entries.some(([a,b])=>Math.abs((x-a)*Math.sin(angle)-(y-b)*Math.cos(angle))<.0005))));
      if (!axis) axes.push(axis={angle,lines:new Set(),names:new Set(),entries:[]});
      axis.entries.push(...entries);
      // 양쪽 진입 방향이 같은 쪽으로 기울면 승강장도 완만하게 휜다.
      if (best<-.35 && axis.bend===undefined) {
        const drift=(Math.sin(first-axis.angle)+Math.sin(second-axis.angle))/2;
        axis.bend=Math.abs(drift)<.08 ? 0 : Math.max(-.13,Math.min(.13,drift*.35));
      }
      for (const n of lines) axis.lines.add(n);
    }
    stations.set(station,axes);
  }
  return stations;
}

// 공통 역 좌표로 연결한 보완선을 제외하고 각 노선의 원본 진입점만 사용한다.
// 양방향은 같은 비중으로 반영해 지선 수가 많은 쪽으로 중심이 쏠리지 않게 한다.
function transferAnchors(edges, platforms) {
  for (const edge of edges) {
    if (!edge.matched) continue;
    for (const end of [0,1]) {
      const groups=platforms.get(platformKey(edge,end));
      // 단일 노선 역도 정차 좌표와 선로가 다르면 원본 진입점을 따른다.
      const {points,gaps}=edge, last=points.length-1;
      const at=end ? last : 0;
      const gap=gaps.find(([a,b])=>end ? b===last : a===0);
      const i=gap ? gap[end ? 0 : 1] : at;
      const anchor=edge.stationTrackAnchors?.[end]||points[i];
      const [x,y]=anchor.map((v,k)=>v-points[at][k]);
      const group=groups.find(g=>g.lines.has(edge.names[0]));
      const side=Math.cos(railDirection(edge,!!end)-group.angle)<0 ? 0 : 1;
      group.samples ??= new Map();
      for (const name of edge.names) {
        if (!group.samples.has(name)) group.samples.set(name,[[],[]]);
        group.samples.get(name)[side].push([x,y]);
      }
    }
  }
}

function resolveAnchors(group) {
  const u=Math.cos(group.angle),v=Math.sin(group.angle);
  const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
  group.centers=new Map();
  for (const [name,sides] of group.samples || []) {
    const paired=sides.every(s=>s.length);
    const [x,y]=[0,1].map(k=>mean(sides.filter(s=>s.length).map(s=>mean(s.map(p=>p[k])))));
    // 한쪽 선로만 있는 경우 역에서 선로까지의 수직 편차만 사용한다.
    const along=paired ? x*u+y*v : 0, across=y*u-x*v;
    const scale=Math.min(1,Math.min(.0018,group.limit*.9)/(Math.hypot(along,across)||1));
    group.centers.set(name,{along:along*scale,across:across*scale});
  }
  delete group.samples;
}

// 같은 방향으로 이어지는 노선 중 실제 배정 승강장 집합이 일치하는 경우만 묶는다.
export function sharedPlatforms(stations,edges) {
  const result=new Map();
  const neighbors=new Map();
  for (const e of edges) for (const [n,m] of [[e.a,e.b],[e.b,e.a]]) {
    if (!neighbors.has(n)) neighbors.set(n,new Map());
    const map=neighbors.get(n);
    if (!map.has(m)) map.set(m,new Set());
    for (const line of e.names) map.get(m).add(line);
  }
  for (const [station,adj] of neighbors) {
    const guide=Object.entries(stations[station]?.metroGuide||{});
    const keys=new Map();
    for (const lines of adj.values()) for (const line of lines) {
      if (lines.size<2) continue;
      const ids=guide.filter(([,rows])=>rows.some(r=>r.line===line)).map(([id])=>id);
      if (!ids.length) continue;
      // 선부는 안산–반월 공용 구간으로 표시하도록 지정된 예외다.
      const key=station==="선부" && ["안산성남선","안산안양선"].includes(line)
        ? "안산공용" : ids.join(",");
      if (!keys.has(key)) keys.set(key,new Set());
      keys.get(key).add(line);
    }
    const pools=[];
    for (const set of keys.values()) {
      const names=[...set];
      if (names.length>1 && [...adj.values()].some(lines=>names.every(n=>lines.has(n))))
        pools.push(names);
    }
    if (pools.length) result.set(station,pools);
  }
  return result;
}

export function platformOffset(group,line,z,accepts) {
  const names=[...group.names].filter(accepts);
  const slots=[];
  for (const name of names) {
    if (slots.some(slot=>slot.includes(name))) continue;
    const pool=group.shared?.find(p=>p.includes(name));
    slots.push(pool ? names.filter(n=>pool.includes(n)) : [name]);
  }
  const slot=slots.find(pool=>pool.includes(line));
  const width=slots.length>1 ? (z<45000 ? 7 : 9) : (z<45000 ? 9 : 12);
  const u=Math.cos(group.angle),v=Math.sin(group.angle);
  const mean=(pool,axis)=>pool.reduce((a,n)=>a+(group.centers.get(n)?.[axis]||0),0)*z/pool.length;
  const half=Math.min(104,z*.00064,z*group.limit);
  const offset=(slot.indexOf(line)-(slot.length-1)/2)*2*half/slot.length;
  const along=mean(slot,"along")+offset;
  const positions=slots.map(pool=>mean(pool,"across"));
  const middle=positions.reduce((a,b)=>a+b,0)/positions.length;
  for (let i=1;i<positions.length;i++)
    positions[i]=Math.max(positions[i],positions[i-1]+(width+5)*Math.min(1,z/22000));
  const across=positions[slots.indexOf(slot)]+middle-positions.reduce((a,b)=>a+b,0)/positions.length;
  return {dx:along*u-across*v,dy:along*v+across*u,width,parts:slot.length,offset,half};
}

function projectRail(edge) {
  return {...edge,points:edge.points.map(mercator),
    stationTrackAnchors:edge.stationTrackAnchors?.map(p=>p&&mercator(p))};
}

// 운행 원본은 상하행별로 보관하되 역 구내에서 서로 다른 위치로 잘린
// 동일 본선은 한 번만 그린다. 방면이 다른 분기선은 비교 대상에서 제외한다.
function nearestRailPoint(path,p) {
  let best={distance:Infinity};
  for(let i=1;i<path.length;i++){
    const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
    const t=Math.max(0,Math.min(1,((p[0]-x)*dx+(p[1]-y)*dy)/(dx*dx+dy*dy||1)));
    const point=[x+dx*t,y+dy*t],distance=Math.hypot(point[0]-p[0],point[1]-p[1]);
    if(distance<best.distance)best={point,distance,i};
  }
  return best;
}

// 역 중심을 지나 반대편 승강장 끝까지 포함한 원본의 초과분만 잘라낸다.
function trimPlatform(path,center){
  const hit=nearestRailPoint(path,center);
  if(hit.distance>.003 || Math.hypot(...hit.point.map((x,k)=>x-path[0][k]))>.006) return path;
  const tail=path.slice(hit.i);
  if(Math.hypot(...tail[0].map((x,k)=>x-hit.point[k]))<1e-8) tail.shift();
  return tail.length?[hit.point,...tail]:path;
}

export function displayRails(traces,stations){
  const pairs=new Map();
  const distance=(x,y)=>Math.hypot(x[0]-y[0],x[1]-y[1]);
  const center=n=>mercator(stations[n].game?.xy??stations[n].xy);
  const edges=traces.map(edge=>{
    if(!edge.strictSource)return projectRail(edge,stations);
    const a=center(edge.a),b=center(edge.b);
    const points=trimPlatform(trimPlatform(edge.points.map(mercator),a).reverse(),b).reverse();
    const row={...edge,points};
    if(edge.b==="회덕" && edge.names.includes("충청선") &&
        (edge.routeVariant==="서대전" || edge.a==="서대전")) row.via="서대전";
    const key=JSON.stringify([edge.names,edge.a,edge.b,edge.routeVariant,row.via]);
    if(!pairs.has(key))pairs.set(key,[]);
    pairs.get(key).push(row);
    return row;
  });
  function sharesApproach(edge,station,path){
    const origin=center(station);
    const local=path.filter(p=>distance(p,origin)>.005 && distance(p,origin)<.012);
    return local.length>1 && local.every(p=>nearestRailPoint(edge.points,p).distance<.0003);
  }
  for(const rows of pairs.values()){
    const [one,two]=rows;
    const a=center(one.a),b=center(one.b);
    // 양 끝의 승강장 길이 차이는 허용하되 실제로 갈라지는 입체교차는 보존한다.
    const sameTrack=(x,y)=>{
      const span=distance(a,b),margin=Math.min(.006,span*.24);
      const interior=x.points.filter(p=>Math.min(distance(a,p),distance(b,p))>margin);
      return interior.length && interior.every(p=>nearestRailPoint(y.points,p).distance<.00046);
    };
    if(rows.length===2 && one.from && two.from && one.from!==two.from &&
        sameTrack(one,two) && sameTrack(two,one)){
      const score=e=>distance(e.points[0],a)+distance(e.points.at(-1),b);
      const main=score(one)<=score(two)?one:two;
      one.points=two.points=main.points;
      two.displayTwin=true;
    }
    for(const row of rows){
      let points=row.points.slice();
      // 기존 본선과 동일한 역 진입로인 경우 원래 선형을 분기점까지 공유한다.
      // 회덕처럼 방면이 다른 승강장끼리는 절대 연결하지 않는다.
      for(const end of [0,1]){
        const station=end?row.b:row.a;
        const old=edges.find(e=>!e.strictSource && e.matched && e.names.includes(row.names[0]) &&
          [e.a,e.b].includes(station) && platformKey(e,e.b===station)===platformKey(row,end) &&
          e.points.length>2 && sharesApproach(e,station,end?[...points].reverse():points));
        if(!old)continue;
        const line=old.b===station?[...old.points].reverse():old.points;
        const local=end?[...points].reverse():points;
        const join=local.findIndex(p=>distance(p,line[0])>.008 && distance(p,line[0])<.012 &&
          nearestRailPoint(line,p).distance<.00009);
        if(join<1) continue;
        const hit=nearestRailPoint(line,local[join]);
        const gap=old.gaps.find(([i,j])=>old.b===station?j===line.length-1:i===0);
        const first=gap?(old.b===station?line.length-1-gap[0]:gap[1]):0;
        if(hit.i<=first)continue;
        points=[...line.slice(first,hit.i),hit.point,...local.slice(join+1)];
        if(end)points.reverse();
      }
      row.stationTrackAnchors=[points[0],points.at(-1)];
      // DOT 이전 회덕 분기에서 확인한 동·서측 선로의 승강장 기준점.
      if(row.b==="회덕" && row.names.includes("충청선"))
        row.stationTrackAnchors[1]=mercator(row.via==="서대전"
          ? [127.42008697906965,36.36748955752907] : [127.42242738796044,36.36706239118685]);
      row.gaps=[];
      if(distance(a,points[0])>1e-9){points.unshift(a);row.gaps.push([0,1]);}
      if(distance(b,points.at(-1))>1e-9){row.gaps.push([points.length-1,points.length]);points.push(b);}
      row.points=points;
    }
  }
  return edges;
}

export function stationApproaches(edges,stations={}) {
  const shared=sharedPlatforms(stations,edges);
  const platforms = platformGroups(edges);
  transferAnchors(edges,platforms);
  for (const edge of edges) {
    edge.rawPoints=edge.points.slice();
    const p=edge.points, last=p.length-1;
    for (const reverse of [false,true]) {
      const at=i=>reverse ? last-i : i;
      const origin=p[at(0)], name=platformKey(edge,reverse);
      const delta=i=>p[at(i)].map((x,k)=>x-origin[k]);
      const distance=i=>Math.hypot(...delta(i));
      const gap=edge.gaps.find(([a,b])=>reverse ? b===last : a===0);
      const start=gap ? reverse ? last-gap[0] : gap[1] : 0;
      const limit=Math.min(distance(last)*.43,.005);
      let end=start;
      while (end<last && distance(end)<Math.min(limit,.002+distance(start)*.8)) end++;
      if (end>=last || end===start || distance(end)>limit*1.6) {
        end=1;
        while (end<last && distance(end)<.001) end++;
      }
      const target=delta(end), length=Math.hypot(...target);
      if (!length) continue;
      let angle=Math.atan2(target[1],target[0]);
      const aligned=start<end && end<last && length<=limit*1.6;
      if (aligned) {
        const tangent=delta(end).map((x,k)=>x-delta(start)[k]);
        const dir=Math.atan2(tangent[1],tangent[0]);
        if (Math.cos(dir-angle)>.65) angle=dir;
      }
      const group=platforms.get(name).find(g=>g.lines.has(edge.names[0]));
      const direction=railDirection(edge,reverse);
      // 법선 방향이 뒤집힌 구간은 노선 순서도 뒤집어 같은 쪽으로 진입시킨다.
      const side=Math.cos(group.angle-direction)<0 ? -1 : 1;
      const order=side*(reverse?-1:1)>0 ? edge.names : [...edge.names].reverse();
      const spacingLimit=distance(last)*.18;
      group.limit=Math.min(group.limit ?? Infinity,spacingLimit);
      if (order.length>(group.priority||0)) {
        group.names=new Set([...order,...group.names]);
        group.priority=order.length;
      } else for (const line of order) group.names.add(line);
      // 분기하는 방향의 횡방향 위치를 비교해 외측 노선이 내측을 가로지르지 않게 한다.
      group.exits ??= new Map();
      let probe=1;
      while (probe<last && distance(probe)<.004) probe++;
      const [px,py]=delta(probe);
      const lateral=(py*Math.cos(group.angle)-px*Math.sin(group.angle))/distance(probe);
      for (const name of order) {
        if (!group.exits.has(name)) group.exits.set(name,[]);
        group.exits.get(name).push(lateral);
      }
      edge.ends ??= [];
      edge.ends[Number(reverse)]={group,side};
      if (!aligned || !start) continue;
      const sign=side;
      const axis=[Math.cos(group.angle)*sign,Math.sin(group.angle)*sign];
      const exit=[Math.cos(angle),Math.sin(angle)];
      // 3차 곡선으로 구내 축에서 본선 접선까지 연결한다.
      const ratio=Math.min(.85,Math.max(.12,distance(start)/length));
      for (let i=1;i<end;i++) {
        const t=i<=start ? ratio*i/start : ratio+(1-ratio)*(i-start)/(end-start);
        const u=1-t;
        p[at(i)]=origin.map((x,k)=>x+target[k]*t*t*(3-2*t)
          +length*t*u*(u*axis[k]-t*exit[k]));
      }
    }
  }
  for (const [station,groups] of platforms) for (const group of groups) {
    group.shared=shared.get(station);
    const mean=name=>{
      const values=group.exits.get(name);
      return Math.round(20*values.reduce((a,b)=>a+b,0)/values.length);
    };
    resolveAnchors(group);
    group.names=new Set([...group.names].sort((a,b)=>{
      return Math.round((group.centers.get(a)?.across||0)*10000)-
        Math.round((group.centers.get(b)?.across||0)*10000) || mean(a)-mean(b);
    }));
    delete group.exits;
  }
  return platforms;
}

// 화면 좌표로 승강장과 본선을 하나의 연속 경로로 만든다.
export function platformLane(edge, line, path, lane, z, accepts) {
  const bars=edge.ends.map(({group,side},index)=>{
    const {dx,dy,width,parts,offset,half:extent}=platformOffset(group,line,z,accepts);
    const u=Math.cos(group.angle),v=Math.sin(group.angle);
    const [x,y]=path[index ? path.length-1 : 0];
    const half=extent-offset*side;
    const bend=parts>1 ? 0 : (group.bend || 0)*half;
    return {x:x+dx,y:y+dy,u:u*side,v:v*side,half,parts,displayHalf:extent/parts,width,bx:-v*bend,by:u*bend};
  });
  // 승강장이 원본 선로 위에 있으면 역 대표점까지의 가상 연결 거리를 제거한다.
  const lengths=[0];
  let first=0,last=path.length-1;
  if (edge.matched) for (const [a,b] of edge.gaps) {
    const end=a===0 ? 0 : b===path.length-1 ? 1 : -1;
    if (end<0) continue;
    if (end) last=a;
    else first=b;
  }
  if (first>=last) {first=0;last=path.length-1;}
  for (let i=1;i<path.length;i++)
    lengths.push(lengths[i-1]+(i<=first || i>last ? 0 :
      Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1])));
  const total=lengths.at(-1);
  const points=[], indices=[], distances=[];
  const joins=bars.map(({x,y,u,v,half,bx,by},end)=>{
    let reach=Math.min(total*.46,Math.max(half*3,z*.0036));
    // 역 진입부에 원본 선로의 짧은 역행 구간이 있으면 그 너머에서 합류한다.
    const maxReach=Math.min(total*.46,z*.009);
    for (;;) {
      const d=end ? total-reach : reach;
      let i=0;
      while (i<lane.length-2 && lengths[i+1]<d) i++;
      const f=(d-lengths[i])/(lengths[i+1]-lengths[i] || 1);
      const target=lane[i].map((a,k)=>a+f*(lane[i+1][k]-a));
      const tangent=lane[i].map((a,k)=>(lane[i+1][k]-a)*(end?-1:1));
      const norm=Math.hypot(...tangent)||1;
      const from=[x+half*u+bx,y+half*v+by];
      const dx=target[0]-from[0], dy=target[1]-from[1];
      const span=Math.hypot(dx,dy);
      if (reach<maxReach && (span<reach*.52 || dx*u+dy*v<span*.25 ||
          dx*tangent[0]+dy*tangent[1]<norm*span*.25)) {
        reach=Math.min(maxReach,reach+z*.0006);
        continue;
      }
      const handle=Math.min(reach-half,span)*.37;
      return {reach,from,target,entry:[u+2*bx/half,v+2*by/half],exit:tangent.map(a=>a/norm),handle};
    }
  });
  function add(i,t) {
    const d=lengths[i]+t*(lengths[i+1]-lengths[i]);
    distances.push(d);
    const end=d>total/2 ? 1 : 0;
    const {x,y,u,v,half}=bars[end], distance=end ? total-d : d;
    const {reach,from,target,entry,exit,handle}=joins[end];
    if (distance<=half) {
      const f=(distance/half)**2;
      points.push([x+distance*u+bars[end].bx*f,y+distance*v+bars[end].by*f]);
    }
    else if (distance>=reach) points.push(lane[i].map((a,k)=>a+t*(lane[i+1][k]-a)));
    else {
      // 승강장 끝과 원본 선로에서 각각 접선이 연속인 베지어 곡선.
      const r=(distance-half)/(reach-half), q=1-r;
      points.push(from.map((a,k)=>a+(target[k]-a)*r*r*(3-2*r)
        +3*handle*r*q*(q*entry[k]-r*exit[k])));
    }
  }
  for (let i=0;i<path.length-1;i++) {
    indices.push(points.length);
    add(i,0);
    const span=lengths[i+1]-lengths[i];
    for (let j=1;j<10;j++) {
      const d=bars[0].half*j/10;
      if (d>lengths[i] && d<lengths[i+1]) add(i,(d-lengths[i])/span);
    }
    for (let j=1;j<24;j++) {
      const d=bars[0].half+(joins[0].reach-bars[0].half)*(j-1)/22;
      if (d<total/2 && d>lengths[i] && d<lengths[i+1]) add(i,(d-lengths[i])/span);
    }
    for (let j=23;j>0;j--) {
      const d=total-bars[1].half-(joins[1].reach-bars[1].half)*(j-1)/22;
      if (d>=total/2 && d>lengths[i] && d<lengths[i+1]) add(i,(d-lengths[i])/span);
    }
    for (let j=9;j>0;j--) {
      const d=total-bars[1].half*j/10;
      if (d>lengths[i] && d<lengths[i+1]) add(i,(d-lengths[i])/span);
    }
  }
  indices.push(points.length);
  add(path.length-2,1);
  return {lane:points,bars,gaps:edge.strictSource ? [] : edge.gaps.flatMap(([a,b])=>{
    if (a>=first && b<=last) return [[indices[a],indices[b]]];
    const end=Number(a!==0), {x,y,width}=bars[end];
    const p=path[end?a:b];
    if (Math.hypot(x-p[0],y-p[1])<=Math.max(width*2,z*.0002)) return [];
    const reach=joins[end].reach;
    const i=distances.findIndex(d=>d>=(end ? total-reach : reach));
    return [end ? [i,indices.at(-1)] : [0,i]];
  })};
}

// 역쌍이 달라도 같은 원본 선분을 사용하면 노선별로 자리를 한 번만 배정한다.
// 방향이 반대인 운행 경로는 법선도 반대로 적용한다. 추정 곡선은 합치지 않는다.
export function indexSharedRails(edges) {
  const rails=new Map();
  for (const edge of edges) {
    const points=edge.rawPoints;
    edge.rails=[];
    for (let i=1;i<points.length;i++) {
      if (edge.gaps.some(([a,b])=>a<i && i<=b)) continue;
      const a=String(points[i-1]),b=String(points[i]);
      if (a===b) continue;
      const key=a<b ? a+"|"+b : b+"|"+a;
      if (!rails.has(key)) rails.set(key,{start:a,names:new Set()});
      const rail=rails.get(key);
      for (const name of edge.names) rail.names.add(name);
      edge.rails[i]={rail,sign:rail.start===a ? 1 : -1};
    }
  }
}

export function railOffsets(edge,names,width,accepts) {
  const slots=edge.rails.map(({rail,sign})=>{
    if (rail.names.size<=edge.names.length) return null;
    const order=[...rail.names].filter(accepts);
    if (order.length<=names.length) return null;
    return new Map(order.map((name,i)=>[name,sign*(i-(order.length-1)/2)*(width+1)]));
  });
  return (i,name,base)=>{
    const a=slots[i],b=slots[i+1];
    if (a && b) return (a.get(name)+b.get(name))/2;
    return a?.get(name) ?? b?.get(name) ?? base;
  };
}

// The timetable may still have a scheduled service where geographic geometry is pending.
// Do not interpolate across an absent path while the train is moving.
export function mapTrainPoint(path, departure, arrival, now, stationPoint) {
  return alongPath(path,0,1,travelProgress(departure,arrival,now)) ?? (now<=departure ? path[0]??stationPoint : null);
}

// A shared station pair can use distinct actual source paths per service variant.
export function indexGeographicTrace(table,edge){
 const key=segmentKey(edge.a,edge.b);
 if(edge.routeVariant){
  const k=key+"|variant:"+edge.routeVariant+(edge.from?"|from:"+edge.from:"");
  if(table.has(k))throw Error("Duplicate geographic service variant");
  table.set(k,edge);table.set(key+"|variants",true);return;
 }
 if(edge.from){table.set(key+"|from:"+edge.from,edge);return;}
 if(!edge.via||!table.has(key))table.set(key,edge);
 if(edge.via)table.set(key+"|"+edge.via,edge);
}
export function geographicTrackForTrip(table,trip,a,b){
 if(!table)return undefined;
 const key=segmentKey(a,b),via=trip.line==="충청선"&&(a==="회덕"||b==="회덕")&&trip.s.some(s=>["서대전","계룡","남대전"].includes(s.n));
 const variant=via?"서대전":"옥천";
 if(trip.line==="충청선"&&table.has(key+"|variants")){
  return table.get(key+"|variant:"+variant+"|from:"+a)||table.get(key+"|variant:"+variant);
 }
 return table.get(key+"|from:"+a)||(via&&table.get(key+"|서대전"))||table.get(key);
}
