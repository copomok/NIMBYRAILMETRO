// 탑승 횟수별로 전 라인의 실제 운행 leg를 스캔한다.
// 역방향은 출발/도착, 정차 순서, 환승 여유 시간의 부호를 바꾼다.
export function routes(
  trips,
  {
    from,
    to,
    via = "",
    time = 0,
    walk = 5,
    reverse = false,
    mode = "최소시간",
    day = 0,
    exclude = "",
    before = Infinity,
    firstAt = null,
    blocked,
    closed = [],
    adjacent = false,
  },
) {
  if (!from || !to || from === to) return [];
  // 첫차는 역방향 탐색에서 환승이 가능한 출발 시각을 모은 후 그 시각의 최단 경로를 다시 찾는다.
  const earliest = mode === "첫차";
  if (earliest) {
    reverse = true;
    time = Infinity;
  }
  let first = Infinity;
  const sign = reverse ? -1 : 1,
    origin = reverse ? to : from,
    goal = reverse ? from : to;
  const express = mode === "급행 우선";
  const key = (n, v, x = false) => (x ? "!" : "") + (v ? n : "?" + n);
  let best = new Map([
      [key(origin, !via || via === origin), { time, path: [] }],
    ]),
    answers = [];
  const candidates = trips.filter(
    (t) =>
      t.id !== exclude &&
      !closed.some(([a, b]) =>
        t.s.some(
          (p, i) =>
            i &&
            ((p.n === a && t.s[i - 1].n === b) ||
              (p.n === b && t.s[i - 1].n === a)),
        ),
      ),
  );
  // 영업일을 넘는 조회에서는 실제 시간표를 하루 단위로 투영한다.
  // 첫차·막차는 선택한 영업일의 범위를 유지한다.
  const days =
    adjacent && !earliest && mode !== "막차" ? [day, day + sign] : [day];
  for (let round = 0; round < 12; round++) {
    const updated = new Map(best);
    for (const runDay of days)
      for (const t of candidates) {
        if (blocked?.get(runDay)?.has(t.id)) continue;
        const s = t.s,
          len = s.length,
          offset = runDay * 1440;
        for (let fast = 0; fast <= (express ? 1 : 0); fast++) {
          if (express && t.cls && !fast) continue;
          let aboard = [null, null];
          for (let j = 0; j < len; j++) {
            const i = reverse ? len - j - 1 : j,
              p = s[i];
            if (via === p.n && aboard[0]) {
              aboard[1] ??= aboard[0];
              aboard[0] = null;
            }
            for (let v = via ? 0 : 1; v <= 1; v++) {
              if (via === p.n && !v) continue;
              const k = key(p.n, v, fast),
                on = aboard[v],
                end = (reverse ? p.d : p.a) + offset;
              if (
                earliest &&
                on &&
                k === goal &&
                end >= day * 1440 &&
                end < (day + 1) * 1440 &&
                !on.path.some((leg) =>
                  leg.stops.some((stop) => stop.n === goal),
                )
              )
                first = Math.min(first, end);
              if (
                on &&
                !(
                  reverse &&
                  p.n === goal &&
                  (end < offset || end >= offset + 1440)
                ) &&
                !(reverse && p.n === goal && end >= before) &&
                (!updated.has(k) || sign * (end - updated.get(k).time) < 0)
              ) {
                const a = reverse ? i : on.i,
                  b = reverse ? on.i : i;
                const leg = {
                  line: t.line,
                  id: t.id,
                  dest: t.dest,
                  cls: t.cls,
                  d: s[a].d + offset,
                  a: s[b].a + offset,
                  stops: s.slice(a, b + 1),
                  day: runDay,
                };
                updated.set(k, {
                  time: end,
                  path: reverse ? [leg, ...on.path] : [...on.path, leg],
                });
              }
              if (on || j === len - 1) continue;
              let prev = best.get(k);
              if (fast && t.cls) {
                const ordinary = best.get(key(p.n, v));
                if (
                  ordinary &&
                  (!prev || sign * (ordinary.time - prev.time) < 0)
                )
                  prev = ordinary;
              }
              const depart = (reverse ? p.a : p.d) + offset;
              // 자정과 달리 04시에는 같은 편성이 두 영업일에 걸쳐 보일 수 있다.
              if (!reverse && (p.d < 0 || p.d >= 1440)) continue;
              if (reverse && p.a < 0) continue;
              if (
                prev &&
                !prev.path.length &&
                firstAt !== null &&
                depart !== firstAt
              )
                continue;
              if (
                prev &&
                !prev.path.length &&
                !reverse &&
                (depart < offset || depart >= offset + 1440)
              )
                continue;
              if (
                prev &&
                sign * (depart - prev.time) >= (prev.path.length ? walk : 0)
              )
                aboard[v] = { i, path: prev.path };
            }
          }
        }
      }
    for (const dest of express ? [goal, "!" + goal] : [goal]) {
      const goalLabel = updated.get(dest);
      if (goalLabel && goalLabel !== best.get(dest)) {
        answers.push(goalLabel.path);
        if (mode === "최소환승" || mode === "최소도보") return answers;
      }
    }
    if ([...updated].every(([k, v]) => best.get(k) === v)) break;
    best = updated;
  }
  if (earliest)
    return Number.isFinite(first)
      ? routes(trips, {
          from,
          to,
          via,
          walk,
          day,
          exclude,
          blocked,
          closed,
          firstAt: first,
          time: first,
        })
      : [];
  const score = (path) =>
    sign * (reverse ? path[0].d : path.at(-1).a) -
    (mode === "급행 우선" && path.some((l) => l.cls) ? 20 : 0);
  return answers.sort((a, b) => score(a) - score(b));
}
