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
