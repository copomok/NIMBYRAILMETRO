export const service = (m) => (((m - 240) % 1440) + 1440) % 1440;
export const clock = (t) =>
  [Math.floor(service(t + 480) / 60), Math.floor(service(t + 480)) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const initials = (s) =>
  [...s]
    .map((c) => {
      const i = c.charCodeAt(0) - 44032;
      return i >= 0 && i < 11172
        ? "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"[Math.floor(i / 588)]
        : c;
    })
    .join("");
export function index(schedule, changes = {}) {
  const trips = [],
    byStation = new Map(),
    byLine = new Map();
  for (const [line, e] of Object.entries(schedule)) {
    const group = [];
    byLine.set(line, group);
    e.t.forEach((f, svc) => {
      let last = -1;
      function mono(x) {
        let t = service(x);
        while (t < last) t += 1440;
        return (last = t);
      }
      const stops = [];
      for (let i = 0; i < f.length; i += 3)
        stops.push({ a: mono(f[i]), d: mono(f[i + 1]), n: e.s[f[i + 2]] });
      let start = 0;
      function emit(end) {
        if (end <= start) return;
        const id = line + "/" + svc + "/" + start,
          change = changes[id] || {},
          delay = change.delay || 0;
        if (change.cancelled) return;
        const raw = stops
          .slice(start, end + 1)
          .map((p) => ({ n: p.n, a: p.a + delay, d: p.d + delay }));
        // 전날부터 이어지는 운행은 자정 대신 04시를 기준으로 현재 영업일에 투영한다.
        for (const shift of raw.at(-1).a >= 1440 ? [-1440, 0] : [0]) {
          const s = shift
            ? raw.map((p) => ({ ...p, a: p.a + shift, d: p.d + shift }))
            : raw;
          if (s[0].d >= 1440) continue;
          const trip = {
            line,
            svc,
            id: id + (shift ? "@previous" : ""),
            s,
            delay,
            cls: e.c?.[svc] || 0,
            dest: s.at(-1).n,
          };
          trips.push(trip);
          group.push(trip);
          s.slice(0, -1).forEach((p, i) => {
            if (p.d < 0 || p.d >= 1440 || (p.n === trip.dest && i > 0)) return;
            if (!byStation.has(p.n)) byStation.set(p.n, []);
            byStation.get(p.n).push({ trip, i, d: p.d, next: s[i + 1].n });
          });
        }
      }
      for (let j = 1; j < stops.length - 1; j++) {
        if (stops[j - 1].n === stops[j + 1].n) {
          emit(j);
          start = j;
        } else if (stops[j].n === stops[j + 1].n) {
          emit(j);
          start = j + 1;
        }
      }
      emit(stops.length - 1);
    });
  }
  for (const list of byStation.values()) list.sort((a, b) => a.d - b.d);
  return { trips, byStation, byLine };
}
export function position({ s }, t) {
  if (t < s[0].a || t >= s.at(-1).a) return null;
  const i = s.findIndex((p, k) => k < s.length - 1 && s[k + 1].a > t);
  const p = s[i],
    next = s[i + 1];
  return {
    i,
    n: p.n,
    next: next.n,
    state: t <= p.d ? "정차" : next.a - t <= 1 ? "접근" : "출발",
  };
}
export function platform(data, line, n, next) {
  const info = data[line];
  let gap = Infinity,
    result;
  for (const row of info?.platforms[n] || []) {
    for (let k = row.i + 1; k < info.route.length && info.route[k] !== n; k++) {
      if (info.route[k] === next && k - row.i < gap) {
        gap = k - row.i;
        result = row.p.join("·");
        break;
      }
    }
  }
  return result;
}
