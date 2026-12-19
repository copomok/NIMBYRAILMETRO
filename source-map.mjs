// 같은 저장 파일의 역 ID와 이름, 전철의 실제 연속 정차 순서를 모두 확인한다.
// 근접한 좌표로 역을 병합하거나 역 사이의 선로를 추론하지 않는다.
export function matchMetroStops(lines, stations, exported, map) {
  if (!exported.source.sha256 || exported.source.sha256 !== map.source.sha256)
    throw Error("계통과 지도 저장 파일이 다릅니다.");
  const points = new Map(map.stations.map((p) => [p.id, p]));
  const refs = new Map();
  const verified = new Set();
  for (const l of lines) {
    const pairs = new Set();
    for (const r of l.routes)
      for (let i = 1; i < r.stations.length; i++) {
        const a = r.stations[i - 1],
          b = r.stations[i];
        pairs.add(JSON.stringify([a, b]));
        pairs.add(JSON.stringify([b, a]));
      }
    for (const route of exported.lines) {
      if (
        route.name !== l.name &&
        !route.name.startsWith(l.name + "/") &&
        !route.name.startsWith(l.name + " (")
      )
        continue;
      for (let i = 1; i < route.stations.length; i++) {
        const pair = route.stations.slice(i - 1, i + 1);
        if (!pairs.has(JSON.stringify(pair.map((p) => p.name)))) continue;
        if (
          !pair.every(
            (s) =>
              points.get(s.id)?.name === s.name &&
              stations[s.name]?.lines.includes(l.name),
          )
        )
          continue;
        verified.add(JSON.stringify([l.name, ...pair.map(p => p.name).sort()]));
        for (const { id, name } of pair) {
          if (!refs.has(name)) refs.set(name, new Map());
          const ids = refs.get(name);
          if (!ids.has(id)) ids.set(id, new Set());
          ids.get(id).add(l.name);
        }
      }
    }
  }
  for (const [name, ids] of refs) {
    if (ids.size !== 1) continue;
    const [[id, matched]] = ids;
    const { lon, lat } = points.get(id),
      s = stations[name];
    // 역 DB에 북한 동명역 좌표가 있는 두 역만 전철 계통에서 대조한 고유 역 ID로 교정한다.
    if (
      (name === "금천" &&
        String(id) === "1125899927552002" &&
        matched.has("안양마천선")) ||
      (name === "덕천" &&
        String(id) === "1125899978407938" &&
        matched.has("서부산선"))
    )
      s.xy = [lon, lat];
    // 기존 역 좌표와 반올림 오차 이상 다르면 자동 대체하지 않는다.
    if (
      !s.xy ||
      Math.abs(lon - s.xy[0]) > 1e-5 ||
      Math.abs(lat - s.xy[1]) > 1e-5
    )
      continue;
    s.game = { xy: [lon, lat], lines: [...matched] };
  }
  return verified;
}

// 같은 저장본의 연속된 원시 선형 하나가 두 역을 지나는 경우만 후보로 삼는다.
// 분기 그래프를 탐색하거나 별개 선형의 끝을 근접 거리로 연결하지 않는다.
export function metroShapes(geometry, stations, pairs) {
  const grid = new Map();
  const cell = (x, y) => Math.floor(x * 200) + ":" + Math.floor(y * 200);
  geometry.forEach((path, id) => path.forEach(([x, y], i) => {
    const key = cell(x, y);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push([id, i]);
  }));
  const distance = ([x, y], [u, v]) => Math.hypot((x-u)*88000, (y-v)*111000);
  const near = new Map();
  function candidates(n) {
    if (near.has(n)) return near.get(n);
    const points = new Map();
    const xy = stations[n].game.xy;
    for (const dx of [-.005, 0, .005])
      for (const dy of [-.005, 0, .005])
        for (const [id, i] of grid.get(cell(xy[0]+dx, xy[1]+dy)) || []) {
          const d = distance(xy, geometry[id][i]);
          if (d < (points.get(id)?.d ?? 240)) points.set(id, { d, i });
        }
    near.set(n, points);
    return points;
  }
  const result = {};
  for (const key of pairs) {
    const [line, a, b] = JSON.parse(key);
    if (![a,b].every(n => stations[n].game?.lines.includes(line))) continue;
    const direct = distance(stations[a].game.xy, stations[b].game.xy);
    const matches = [];
    for (const [id, from] of candidates(a)) {
      const to = candidates(b).get(id);
      if (!to || from.d + to.d > direct * .35) continue;
      const step = Math.sign(to.i - from.i);
      let total = from.d + to.d;
      for (let i = from.i; i !== to.i; i += step)
        total += distance(geometry[id][i], geometry[id][i + step]);
      if (total < direct * 1.35) matches.push([id, from.i, to.i]);
    }
    if (matches.length === 1) result[key] = matches[0];
  }
  return result;
}
