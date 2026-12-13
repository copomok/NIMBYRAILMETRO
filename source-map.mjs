// 같은 저장 파일의 역 ID와 이름, 전철의 실제 연속 정차 순서를 모두 확인한다.
// 근접한 좌표로 역을 병합하거나 역 사이의 선로를 추론하지 않는다.
export function matchMetroStops(lines, stations, exported, map) {
  if (!exported.source.sha256 || exported.source.sha256 !== map.source.sha256)
    throw Error("계통과 지도 저장 파일이 다릅니다.");
  const points = new Map(map.stations.map((p) => [p.id, p]));
  const refs = new Map();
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
}
