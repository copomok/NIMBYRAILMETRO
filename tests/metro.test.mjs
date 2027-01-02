import { guidePoint } from "../layout.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  index,
  clock,
  service,
  initials,
  position,
  platform,
} from "../core.mjs";
import { routes } from "../route.mjs";
import { affected, sections } from "../geometry.mjs";
import data from "../network.json" with { type: "json" };
import raw from "../services.json" with { type: "json" };
const db = index(raw.schedule);
const source = {
  L: {
    s: ["A", "C", "B"],
    t: [[1430, 1430, 0, 10, 10, 2, 30, 30, 1, 35, 35, 1, 50, 50, 2, 60, 60, 0]],
  },
};
const sample = index(source);
test("모든 노선의 정차역·좌표·시간·지도 키", () => {
  assert.equal(data.version, raw.version);
  assert.equal(data.lines.length, Object.keys(raw.schedule).length);
  assert.equal(db.byStation.size, Object.keys(data.stations).length);
  for (const l of data.lines) {
    const names = new Set(l.routes.flatMap((r) => r.stations));
    for (const t of db.byLine.get(l.name)) {
      for (const [i, p] of t.s.entries()) {
        assert.ok(
          names.has(p.n) && data.stations[p.n].xy.every(Number.isFinite),
        );
        assert.ok(p.d >= p.a && (!i || t.s[i - 1].d <= p.a));
      }
    }
  }
});
test("동명이역과 초성", () => {
  assert.notDeepEqual(data.stations["월곶(김포)"].xy, data.stations.월곶.xy);
  assert.equal(initials("서울"), "ㅅㅇ");
});
test("방면별 승강장", () => {
  assert.equal(platform(data.platforms, "경부선", "서울", "한강로"), "19");
  assert.equal(platform(data.platforms, "경부선", "서울", "종로1가"), "20");
});
test("경부선 급행 개정과 심야 시발 정책", () => {
  const t = db.byLine.get("경부선").filter((t) => t.cls === 1);
  assert.ok(t.length > 0 && t.every((t) => t.s[0].d < 1200));
  assert.ok(t.some((t) => t.dest === "수원" && t.s[0].n === "양주"));
  const special = index({ L: { ...source.L, c: [2] } });
  assert.ok(
    special.trips.length === 2 && special.trips.every((t) => t.cls === 2),
  );
});
test("23시 출발 00시 환승 및 회차 전후", () => {
  const [a, b] = sample.trips;
  assert.deepEqual(
    a.s.map((p) => p.d),
    [1190, 1210, 1230],
  );
  assert.equal(clock(a.s[2].a), "00:30");
  assert.equal(position(a, 1236), null);
  assert.equal(position(b, 1236).next, "B");
  assert.equal(sample.byStation.get("C").length, 1);
  assert.equal(sample.byStation.get("C")[0].trip, b);
  assert.equal(
    routes(sample.trips, { from: "B", to: "C", time: 1200 })[0][0].a,
    1230,
  );
});
test("A-B-A 단일 회차점", () => {
  const { trips } = index({
    L: { s: ["A", "B"], t: [[300, 300, 0, 310, 311, 1, 320, 320, 0]] },
  });
  assert.equal(trips.length, 2);
  assert.equal(position(trips[0], 71), null);
});
test("03:59 경계와 지연된 전날 열차", () => {
  assert.equal(service(239), 1439);
  assert.equal(service(240), 0);
  const { trips } = index(
    { L: { s: ["A", "B"], t: [[230, 230, 0, 239, 239, 1]] } },
    { "L/0/0": { delay: 5 } },
  );
  assert.ok(trips.some((t) => position(t, 2)));
  assert.ok(trips.some((t) => position(t, 1439)));
});
test("심야 환승과 막차·지연·취소·차단", () => {
  const net = { ...source, M: { s: ["C", "D"], t: [[35, 35, 0, 50, 50, 1]] } };
  const q = { from: "A", to: "D", via: "B", time: 1180, walk: 5 };
  const { trips } = index(net);
  assert.equal(routes(trips, q)[0].length, 2);
  assert.equal(
    routes(trips, { ...q, reverse: true, time: Infinity })[0][0].d,
    1190,
  );
  assert.deepEqual(routes(trips, { ...q, walk: 6 }), []);
  assert.deepEqual(routes(trips, { ...q, closed: [["B", "C"]] }), []);
  assert.deepEqual(routes(index(net, { "L/0/0": { delay: 1 } }).trips, q), []);
  assert.deepEqual(
    routes(index(net, { "M/0/0": { cancelled: true } }).trips, q),
    [],
  );
  assert.deepEqual(routes(trips, { ...q, time: 1300 }), []);
  assert.equal(routes(trips, { ...q, time: 1440, day: 1 })[0][0].d, 2630);
});
test("급행 통과역, 지선, 우회 금지", () => {
  const l = {
    routes: [{ stations: ["A", "B", "C"] }, { stations: ["B", "D"] }],
  };
  assert.deepEqual(sections(l, ["A", "C"]), ["A", "B", "C"]);
  assert.deepEqual(sections(l, ["A", "D"]), []);
  assert.ok(affected(l, { s: [{ n: "A" }, { n: "C" }] }, [["B", "C"]]));
});
test("순환선과 분기 노선의 실제 열차", () => {
  const t = db.byLine.get("수원외곽순환선").find((t) => t.dest === t.s[0].n);
  assert.ok(t && position(t, t.s[1].d));
  const l = data.lines.find((l) => l.routes.length > 1);
  const b = l.routes[1].stations;
  assert.ok(
    db.byLine.get(l.name).some((t) => t.s.some((p) => b.includes(p.n))),
  );
});
test("서울 수원 직통과 환승 연결", () => {
  const a = routes(db.trips, { from: "서울", to: "수원", time: 240 });
  assert.ok(a.some((p) => p.length === 1));
  for (const p of a)
    for (let i = 1; i < p.length; i++) assert.ok(p[i].d >= p[i - 1].a + 5);
});
test("더 늦게 도착해도 연결 가능한 첫 출발편을 찾는다", () => {
  const { trips } = index({
    L: {
      s: ["A", "B"],
      t: [
        [300, 300, 0, 360, 360, 1],
        [310, 310, 0, 320, 320, 1],
      ],
    },
  });
  assert.equal(routes(trips, { from: "A", to: "B", mode: "첫차" })[0][0].d, 60);
  assert.equal(routes(trips, { from: "A", to: "B" })[0][0].d, 70);
});
test("03:59 도착 열차에서 다음 영업일 04:05 출발 열차로 환승", () => {
  const net = {
    L: { s: ["A", "B"], t: [[230, 230, 0, 239, 239, 1]] },
    M: { s: ["B", "C"], t: [[245, 245, 0, 251, 251, 1]] },
  };
  const { trips } = index(net);
  const q = { from: "A", to: "C", time: 1429, walk: 5, adjacent: true };
  const [out] = routes(trips, q);
  assert.deepEqual(
    out.map((l) => [l.day, l.d, l.a]),
    [
      [0, 1430, 1439],
      [1, 1445, 1451],
    ],
  );
  const [back] = routes(trips, { ...q, reverse: true, time: 11 });
  assert.deepEqual(
    back.map((l) => l.day),
    [-1, 0],
  );
  assert.equal(clock(back[0].d), "03:50");
  assert.deepEqual(routes(trips, { ...q, walk: 7 }), []);
});
import { restrictions } from "../geometry.mjs";
test("공식 적용 구간의 유효 시간과 미승인 초안 분리", () => {
  const event = {
    status: "operational",
    between: ["회덕", "대전"],
    from: "2026-12-05T18:20:00+09:00",
    to: "2026-12-06T11:00:00+09:00",
  };
  assert.equal(
    restrictions([event], data.lines, Date.parse(event.from)).length,
    1,
  );
  assert.deepEqual(restrictions([event], data.lines, Date.parse(event.to)), []);
  assert.deepEqual(
    restrictions(
      [{ ...event, status: "record" }],
      data.lines,
      Date.parse(event.from),
    ),
    [],
  );
  const l = data.lines.find((l) => l.name === "충청선");
  const testPath = (names) =>
    affected(l, { s: names.map((n) => ({ n })) }, [event.between]);
  assert.equal(testPath(["신탄진", "판암"]), true);
  assert.equal(testPath(["신탄진", "회덕", "서대전"]), false);
});
test("역 통계는 원본에 있는 경우에만 노출", () => {
  assert.equal(data.stations.서울.pax, 100);
  assert.ok(Object.values(data.stations).some((s) => s.pax === undefined));
});
import { blockedDuring, eventWindows } from "../geometry.mjs";
test("차단 시작 전 통과, 재개 후 진입 및 급행 통과역의 제한 시간", () => {
  const line = { routes: [{ stations: ["A", "B", "C", "D"] }] };
  const trip = {
    s: [
      { n: "A", d: 15 },
      { n: "B", a: 20, d: 21 },
      { n: "C", a: 30, d: 31 },
      { n: "D", a: 40 },
    ],
  };
  const windows = (start, end) => [{ between: ["B", "C"], start, end }];
  assert.equal(blockedDuring(line, trip, windows(10, 21)), false);
  assert.equal(blockedDuring(line, trip, windows(30, 37)), false);
  assert.equal(blockedDuring(line, trip, windows(26, 34)), true);
  assert.equal(blockedDuring(line, trip, windows(26, 34), 1), false);
  assert.equal(
    blockedDuring(line, { s: [trip.s[0], trip.s[3]] }, windows(26, 34)),
    true,
  );
  assert.deepEqual(
    eventWindows(
      [
        {
          between: ["B", "C"],
          from: "2026-12-05T03:59:00+09:00",
          to: "2026-12-05T04:05:00+09:00",
        },
      ],
      Date.parse("2026-12-05T04:00:00+09:00"),
    ),
    windows(-1, 5),
  );
});
test("차단된 편성은 같은 영업일 추천에서만 제외", () => {
  const blocked = new Map([[0, new Set(sample.trips.map((t) => t.id))]]);
  const q = { from: "A", to: "B", time: 1180, blocked };
  assert.deepEqual(routes(sample.trips, q), []);
  assert.equal(routes(sample.trips, { ...q, adjacent: true })[0][0].day, 1);
});
import { matchMetroStops } from "../source-map.mjs";
test("같은 저장본과 연속 역 ID를 확인하고 간선과 동명이역을 배제한다", () => {
  const lines = [{ name: "선", routes: [{ stations: ["가", "나", "다"] }] }];
  const stations = Object.fromEntries(
    ["가", "나", "다"].map((n) => [n, { lines: ["선"], xy: [1, 2] }]),
  );
  const points = ["가", "나", "다", "나"].map((name, i) => ({
    id: String(i),
    name,
    lon: 1,
    lat: 2,
  }));
  const source = { sha256: "test" };
  const routes = {
    source,
    lines: [
      { name: "선", stations: points.slice(0, 2) },
      { name: "선 KTX", stations: points.slice(1, 3) },
    ],
  };
  const map = { source, stations: points };
  assert.throws(() =>
    matchMetroStops(lines, stations, routes, {
      ...map,
      source: { sha256: "other" },
    }),
  );
  matchMetroStops(lines, stations, routes, map);
  assert.deepEqual(stations.가.game.lines, ["선"]);
  assert.equal(stations.다.game, undefined);
  const fresh = { 나: { lines: ["선"], xy: [1, 2] }, 가: stations.가 };
  routes.lines.push({ name: "선", stations: [points[0], points[3]] });
  matchMetroStops(lines, fresh, routes, map);
  assert.equal(fresh.나.game, undefined);
});

import tracks from "../tracks.json" with { type: "json" };
test("일반 노선도에서 모든 역이 고유한 위치를 갖는다", () => {
  const coords = Object.values(data.layout);
  assert.deepEqual(
    Object.keys(data.layout).sort(),
    Object.keys(data.stations).sort(),
  );
  assert.equal(new Set(coords.map(String)).size, coords.length);
  assert.ok(coords.every((p) => p.length === 2 && p.every(Number.isFinite)));
});
test("정밀 선로와 역 좌표의 저장본 일치", () => {
  assert.ok(data.mapSource);
  assert.equal(tracks.mapSource, data.mapSource);
  assert.ok(tracks.geometry.length > 0);
  for (const path of tracks.geometry)
    assert.ok(
      path.length >= 2 &&
        path.every((p) => p.length === 2 && p.every(Number.isFinite)),
    );
});

import { jongnoLanes, diagramSegments, parallelPath, segmentKey, exitLanes, laneSpacing, stationPath } from "../geometry.mjs";
test("공유 구간은 역방향과 중복 계통을 합치고 각 노선의 선을 분리한다", () => {
  const edges = diagramSegments(data.lines);
  assert.deepEqual(
    edges.get(segmentKey("서울", "종로1가")).names.slice().sort(),
    ["경부선", "구인선", "신노원선"].sort(),
  );
  assert.deepEqual(
    edges.get(segmentKey("죽산", "동아방송대")).names.slice().sort(),
    ["장호원선", "평택안성선"].sort(),
  );
  for (const l of data.lines)
    for (const r of l.routes)
      r.stations.slice(1).forEach((b, i) => {
        const a = r.stations[i];
        if (a !== b)
          assert.ok(edges.get(segmentKey(b, a)).names.includes(l.name));
      });
  for (const e of edges.values()) {
    assert.equal(e.names.length, new Set(e.names).size);
    const paths = e.names.map((_, i) =>
      parallelPath(data.paths[segmentKey(e.a, e.b)], i),
    );
    assert.ok(paths.flat(2).every(Number.isFinite));
    assert.equal(new Set(paths.map((p) => String(p[0]))).size, e.names.length);
  }
});

test("안내도에서 수평·수직·대각선 구간이 다수이고 급회전은 제한된다", () => {
  let count = 0,
    aligned = 0,
    turns = 0,
    sharp = 0;
  for (const line of data.lines)
    for (const r of line.routes) {
      let last;
      for (let i = 1; i < r.stations.length; i++) {
        const [a, b] = data.layout[r.stations[i - 1]],
          [x, y] = data.layout[r.stations[i]];
        const angle = Math.atan2(y - b, x - a);
        if (a === x || b === y || Math.abs(x - a) === Math.abs(y - b))
          aligned++;
        count++;
        if (last !== undefined) {
          turns++;
          if (Math.cos(angle - last) < 0.5 - 1e-8) sharp++;
        }
        last = angle;
      }
    }
  assert.ok(aligned / count > 0.65);
  assert.ok(sharp / turns < 0.08);
});

test("전체 안내도의 모든 선분은 8방향이고 중간 굴절은 45도다", () => {
  const edges = diagramSegments(data.lines);
  assert.equal(edges.size, Object.keys(data.paths).length);
  for (const [key, e] of edges) {
    const path = data.paths[key];
    assert.deepEqual(path[0], data.layout[e.a]);
    assert.deepEqual(path.at(-1), data.layout[e.b]);
    for (const offset of [-0.3, 0, 0.3]) {
      const shifted = parallelPath(path, offset);
      let prev;
      for (let i = 1; i < shifted.length; i++) {
        const [x, y] = shifted[i - 1],
          [u, v] = shifted[i],
          dx = u - x,
          dy = v - y;
        const angle = Math.atan2(dy, dx);
        assert.ok(
          Math.hypot(dx, dy) > 0 && Math.abs(Math.sin(angle * 4)) < 1e-8,
          key,
        );
        if (prev !== undefined)
          assert.ok(
            Math.abs(Math.cos(angle - prev) - Math.SQRT1_2) < 1e-8,
            key,
          );
        prev = angle;
      }
    }
  }
});
test("일반 노선도의 구간이 무관한 역 중심을 지나지 않는다", () => {
  const points = Object.entries(data.layout);
  for (const [key, path] of Object.entries(data.paths)) {
    const pair = JSON.parse(key);
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1],
        [u, v] = path[i];
      for (const [n, [a, b]] of points) {
        if (
          (a - x) * (v - y) === (b - y) * (u - x) &&
          (a - x) * (a - u) + (b - y) * (b - v) <= 0
        )
          assert.ok(pair.includes(n), key + n);
      }
    }
  }
});

test("선릉부터 잠실까지 강서선이 역 순서대로 직진한다", () => {
  const points = ["선릉", "삼성", "종합운동장", "잠실새내", "잠실"].map(
    (n) => data.layout[n],
  );
  for (let i = 1; i < points.length; i++) {
    assert.equal(points[i][1], points[0][1]);
    assert.ok(points[i][0] > points[i - 1][0]);
  }
});
test("전체 노선도의 짧은 계단과 장애물이 없는 직선 구간의 우회를 방지한다", () => {
  const stations = Object.values(data.layout);
  for (const [key, path] of Object.entries(data.paths)) {
    const [x, y] = path[0],
      [u, v] = path.at(-1);
    if (path.length <= 2) continue;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = path[i - 1],
        [m, n] = path[i];
      assert.ok(Math.hypot(m - a, n - b) >= 2, key);
    }
    if (x === u || y === v || Math.abs(u - x) === Math.abs(v - y)) {
      assert.ok(
        stations.some(
          ([a, b]) =>
            (a - x) * (v - y) === (b - y) * (u - x) &&
            (a - x) * (a - u) + (b - y) * (b - v) < 0,
        ),
        key,
      );
    }
  }
});
test("전북선과 익산선의 연속 역을 한 축에 정렬한다", () => {
  for (const [axis, route] of [
    [0, "논산 남논산 연무 여산 봉동 송원 전주 강변 중인"],
    [1, "영등 부송 익산산단 봉동 둔산공원"],
  ]) {
    const stops = route.split(" ");
    assert.equal(new Set(stops.map((n) => data.layout[n][axis])).size, 1);
    for (let i = 1; i < stops.length; i++)
      assert.equal(data.paths[segmentKey(stops[i - 1], stops[i])].length, 2);
  }
});

import { stationNeighbors, stationBoards } from "../geometry.mjs";
test("노선별 방면 묶음은 급행과 일반을 합치고 모든 출발편을 한 번씩 표시한다", () => {
  const lines = Object.fromEntries(data.lines.map((l) => [l.name, l]));
  for (const [n, list] of db.byStation) {
    const seen = new Set();
    for (const [name, sides] of stationBoards(lines, n, list)) {
      for (const departures of sides.values()) {
        let last = -Infinity;
        for (const entry of departures) {
          assert.equal(entry.trip.line, name);
          assert.ok(entry.d >= last && !seen.has(entry));
          last = entry.d;
          seen.add(entry);
        }
      }
    }
    assert.equal(seen.size, list.length);
  }
  const line = { routes: [{ stations: ["가", "나", "다"] }] };
  const entries = ["나", "다"].map((next) => ({
    trip: { line: "본선" },
    next,
  }));
  assert.deepEqual(
    stationBoards({ 본선: line }, "가", entries).get("본선").get("나"),
    entries,
  );
});
test("노선도에서 종점, 순환선, 지선의 인접역을 구분한다", () => {
  const routes = [
    { stations: ["가", "나", "다"] },
    { stations: ["가", "나", "라"] },
  ];
  assert.deepEqual(stationNeighbors({ routes }, "가"), [[], ["나"]]);
  assert.deepEqual(stationNeighbors({ routes }, "나"), [["가"], ["다", "라"]]);
  assert.deepEqual(
    stationNeighbors(
      { routes: [{ stations: ["가", "나", "다", "가"] }] },
      "가",
    ),
    [["다"], ["나"]],
  );
});
import { boardColumns } from "../geometry.mjs";
test("방면 선택과 무관하게 모든 출발편은 상행 왼쪽, 하행 오른쪽에만 표시된다", () => {
  const lines = Object.fromEntries(data.lines.map((l) => [l.name, l]));
  for (const [station, list] of db.byStation) {
    for (const [name, sides] of stationBoards(lines, station, list)) {
      const line = lines[name],
        [up, down] = stationNeighbors(line, station);
      for (const dir of sides.keys()) {
        assert.notEqual(up.includes(dir), down.includes(dir));
        const [left, right] = boardColumns(line, station, sides, dir);
        assert.equal(up.includes(dir) ? left : right, dir);
        assert.ok(!left || up.includes(left));
        assert.ok(!right || down.includes(right));
      }
    }
  }
});

test("수진 분기에서 고등과 탄천의 선로 중심과 45도 각도를 유지한다", () => {
  for (const n of ["고등", "탄천"]) {
    const path = data.paths[segmentKey(n, "수진")];
    const start =
      path[0] === data.layout[n] || String(path[0]) === String(data.layout[n]);
    const shifted = parallelPath(path, 0.25, start, !start);
    assert.deepEqual(shifted.at(start ? 0 : -1), data.layout[n]);
    for (let i = 1; i < shifted.length; i++) {
      const dx = shifted[i][0] - shifted[i - 1][0],
        dy = shifted[i][1] - shifted[i - 1][1];
      assert.ok(Math.abs(Math.sin(4 * Math.atan2(dy, dx))) < 1e-8);
    }
  }
});
test("평택시청은 평택과 평택대 사이의 동서축에 위치한다", () => {
  const corridor = "평택 신평택 평택시청 평택대 용이 공도 중앙대".split(" ");
  corridor.forEach((n, i) => {
    assert.equal(data.layout[n][1], data.layout.평택[1]);
    if (i) assert.ok(data.layout[n][0] > data.layout[corridor[i - 1]][0]);
  });
});
test("직선 분기 단일 노선 쪽은 45도로 역 중심에 연결된다", () => {
  for (const [a, b] of [
    ["김포공항", "오정"],
    ["고읍", "의정부"],
    ["부산", "청학"],
  ]) {
    const path = data.paths[segmentKey(a, b)];
    const pin = (point) =>
      [a, b].some(
        (n) =>
          data.stations[n].lines.length === 1 &&
          String(data.layout[n]) === String(point),
      );
    const curve = parallelPath(path, 0.3, pin(path[0]), pin(path.at(-1)));
    assert.equal(curve.length, 3);
    const end = pin(path[0]) ? 0 : -1;
    assert.deepEqual(curve.at(end), path.at(end));
    const angle = ([x, y], [u, v]) => Math.atan2(v - y, u - x);
    assert.ok(
      Math.abs(
        Math.cos(angle(curve[0], curve[1]) - angle(curve[1], curve[2])) -
          Math.SQRT1_2,
      ) < 1e-8,
    );
  }
});

import { lineStats, lineMarkers } from "../core.mjs";
test("개봉서정선은 원본의 첫차·막차와 주 방향 배차 간격을 사용한다", () => {
  assert.deepEqual(lineStats(raw.schedule.개봉서정선), {
    first: "4:39",
    last: "23:29",
    peak: 8,
    off: 8,
  });
});
test("운행 중인 열차가 분기·순환 구간에서도 하나의 레인에만 표시된다", () => {
  for (const line of data.lines) {
    const group = db.byLine.get(line.name) || [];
    for (const time of [0, 240, 567, 810, 1150, 1230]) {
      const markers = lineMarkers(line, group, time);
      const expected = group.filter((t) => position(t, time));
      assert.equal(
        new Set(markers.flat().map((m) => m.trip)).size,
        expected.length,
        line.name,
      );
      assert.equal(markers.flat().length, expected.length);
      markers.forEach((items, k) =>
        items.forEach((m) =>
          assert.ok(m.row >= 0 && m.row < line.routes[k].stations.length),
        ),
      );
    }
  }
});
test("중간 정차역을 통과하는 열차와 반대편 열차는 각 선로의 시간 비율로 표시된다", () => {
  const line = { routes: [{ stations: ["A", "B", "C"] }] };
  const trips = ["A", "C"].map((n, i) => ({
    s: [
      { n, a: 0, d: 2 },
      { n: i ? "A" : "C", a: 10, d: 11 },
    ],
  }));
  const [a, b] = lineMarkers(line, trips, 4)[0];
  assert.deepEqual([a.down, a.row, b.down, b.row], [true, 0.5, false, 1.5]);
});

test("광주1호선은 평동에서 일곡까지 11역이며 광주로 순환하지 않는다", () => {
  const line = data.lines.find((l) => l.name === "광주1호선");
  const seq =
    "평동 광주 공항 광주시청 유스퀘어 임동 광주중앙 전남대 오치 예향 일곡".split(
      " ",
    );
  assert.deepEqual(
    [line.from, line.to, line.n, line.loop],
    ["평동", "일곡", 11, false],
  );
  assert.deepEqual(
    line.routes.map((r) => r.stations),
    [seq],
  );
  assert.deepEqual(stationNeighbors(line, "일곡"), [["예향"], []]);
  assert.ok(!diagramSegments([line]).has(segmentKey("일곡", "광주")));
  for (const trip of db.byLine.get(line.name))
    for (let i = 1; i < trip.s.length; i++)
      assert.equal(
        Math.abs(seq.indexOf(trip.s[i].n) - seq.indexOf(trip.s[i - 1].n)),
        1,
      );
});
test("역 위치와 행정동 주소가 연결되고 동명역은 전철 좌표를 사용한다", () => {
  for (const [n, s] of Object.entries(data.stations)) assert.ok(s.address, n);
  assert.match(data.stations.금천.address, /서울특별시 금천구/);
  assert.match(data.stations.덕천.address, /부산광역시 북구/);
  assert.match(data.stations.일곡.address, /북구 일곡동/);
});

test("고속철도 정차 표시는 계열별로 중복 없이 집계하고 통과역은 제외한다", () => {
  const brands = (name) => data.stations[name].highSpeed;
  assert.deepEqual(brands("서울"), ["KTX"]);
  assert.deepEqual(brands("잠실"), ["SRT"]);
  assert.deepEqual(brands("천안"), ["KTX", "SRT"]);
  assert.equal(brands("장성"), undefined);
});

test("레일링크 연결은 일반열차 정차역도 포함하고 다른 지역 동명역은 제외한다", () => {
  const stops = data.stations;
  assert.equal(stops.수원.railStop, true);
  assert.equal(stops.수원.highSpeed, undefined);
  for (const name of ["금천", "덕천"]) assert.ok(!stops[name].railStop);
  for (const s of Object.values(stops)) if (s.highSpeed) assert.ok(s.railStop);
});

test("하천 격자는 45도 단위이며 모든 역을 수면 밖에 둔다", () => {
  for (const { name, points } of data.rivers) {
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const dx = points[i][0] - x,
        dy = points[i][1] - y;
      const length2 = dx * dx + dy * dy;
      assert.ok(length2 && (!dx || !dy || Math.abs(dx) === Math.abs(dy)), name);
      for (const [station, [u, v]] of Object.entries(data.layout)) {
        const t = Math.min(
          1,
          Math.max(0, ((u - x) * dx + (v - y) * dy) / length2),
        );
        assert.ok(
          Math.hypot(u - x - t * dx, v - y - t * dy) >= 1.4,
          name + " " + station,
        );
      }
    }
  }
});

test("양안 사이의 실제 노선 구간은 강을 한 번만 건넌다", () => {
  for (const [name, a, b] of [
    ["한강", "이촌", "동작"],
    ["한강", "서빙고", "반포"],
    ["한강", "청담", "성수"],
    ["한강", "한강로", "동노량진"],
    ["낙동강", "대저", "덕천"],
    ["낙동강", "삼랑진", "이작"],
    ["서낙동강", "장유", "남대저"],
    ["영산강", "공항", "광주시청"],
    ["금강", "규암", "부여"],
    ["금강", "새롬나성", "대평"],
    ["태화강", "우정", "신정(울산)"],
  ]) {
    const river = data.rivers.find((r) => r.name === name).points;
    const path = data.paths[segmentKey(a, b)];
    let crossings = 0;
    for (let j = 1; j < path.length; j++) {
      const [x, y] = path[j - 1],
        [u, v] = path[j];
      const side = ([p, q]) => (p - x) * (v - y) - (q - y) * (u - x);
      for (let i = 1; i < river.length; i++) {
        const p = river[i - 1],
          q = river[i];
        if (side(p) > 0 === side(q) > 0) continue;
        const t = side(p) / (side(p) - side(q));
        const dot =
          (p[0] + t * (q[0] - p[0]) - x) * (u - x) +
          (p[1] + t * (q[1] - p[1]) - y) * (v - y);
        if (dot > 0 && dot < (u - x) ** 2 + (v - y) ** 2) crossings++;
      }
    }
    assert.equal(crossings, 1, name + " " + a + "–" + b);
  }
});

import { diagramDirections } from "../geometry.mjs";
test("해안선은 45도 격자를 따르고 섬을 포함한 모든 역을 육지에 둔다", () => {
  const { coast, islands, parks, places } = data.scenery;
  const water = ([x, y]) => {
    let inside = false;
    for (const path of [coast, ...islands]) {
      path.forEach(([a, b], i) => {
        const [c, e] = path.at(i - 1);
        if (y > b !== y > e && x < a + ((c - a) * (y - b)) / (e - b))
          inside = !inside;
      });
    }
    return inside;
  };
  for (const ring of [coast, ...islands])
    ring.forEach(([a, b], i) => {
      const [u, v] = ring.at(i - 1);
      assert.ok(a === u || b === v || Math.abs(u - a) === Math.abs(v - b));
    });
  for (const [name, point] of Object.entries(data.layout))
    assert.equal(water(point), false, name);
  for (const p of [
    [90, 150],
    [750, 790],
    [625, 860],
  ])
    assert.ok(water(guidePoint(p)));
  assert.ok(parks.some((p) => p.lake));
  assert.ok(places.some((p) => p.name === "서울특별시"));
  assert.ok(places.some((p) => p.name === "팔달구" && p.level === 1));
});

test("시간표 기반 지선 방면은 유지하고 순환선 화살표는 제외한다", () => {
  const edges = diagramSegments(data.lines);
  const signs = diagramDirections(data.lines, edges, db);
  assert.equal(
    signs.get("경부선" + segmentKey("천안", "남천안"))[0].dest,
    "조치원",
  );
  for (const line of data.lines.filter(l => l.loop))
    for (const key of edges.keys()) assert.ok(!signs.has(line.name + key));
  assert.equal(diagramDirections(data.lines, edges, undefined).size, 0);
});

test("전체·지역별 병행 노선은 각 색을 유지하며 두 역 중심까지 45도 단위로 연결된다", () => {
  const regions = new Set(data.lines.map(l => l.region));
  for (const region of [null, ...regions]) {
    const edges = diagramSegments(data.lines.filter(l => !region || l.region === region));
    const lanes = exitLanes(edges, data.paths);
    for (const [key, { names }] of edges) {
      const shift = lanes.get(key) || 0, half = (names.length - 1) / 2;
      if (!half && !shift) continue;
      for (const zoom of [4, 20]) {
        const path = data.paths[key].map(([x, y]) => [x * zoom, y * zoom]);
        const spacing = laneSpacing(path, Math.abs(shift) + half, zoom === 4 ? 4.9 : 6.7);
        const curves = names.map((_, i) => stationPath(path, (shift + i - half) * spacing));
        assert.equal(new Set(curves.map(c => JSON.stringify(c))).size, names.length, key);
        for (const c of curves) {
          assert.deepEqual(c[0], path[0], key);
          assert.deepEqual(c.at(-1), path.at(-1), key);
          for (let i = 1; i < c.length; i++) {
            const dx = c[i][0] - c[i - 1][0], dy = c[i][1] - c[i - 1][1];
            assert.ok(Math.hypot(dx, dy) > 0, key);
            assert.ok(Math.abs(Math.sin(4 * Math.atan2(dy, dx))) < 1e-7, key);
          }
        }
      }
    }
  }
});

test("서울에서 장신대까지 세 노선이 종로1가와 종로5가에서 꺾이지 않는다", () => {
  const edges = diagramSegments(data.lines);
  for (const zoom of [4, 16, 32]) {
    const project = key => data.paths[key].map(([x, y]) => [x * zoom, y * zoom]);
    const lanes = jongnoLanes(edges, project, 6.7);
    const stops = ["장신대", "종로5가", "종로1가", "서울"];
    const axes = new Set();
    for (let i = 0; i < 3; i++) {
      let prev;
      for (let j = 1; j < stops.length; j++) {
        const c = lanes.get(segmentKey(stops[j - 1], stops[j]))[i];
        assert.equal(c.length, 2);
        if (prev) assert.deepEqual(prev, c[0]);
        const [[x, y], [u, v]] = c;
        assert.ok(Math.abs(x + y - u - v) < 1e-8);
        if (j === 1) axes.add(x + y);
        prev = c[1];
      }
    }
    assert.equal(axes.size, 3);
  }
});

import { alongPath, mercator, mappedStops } from "../geometry.mjs";
import { metroShapes } from "../source-map.mjs";

test("열차는 출발 전 정차하고 출발 후 꺾인 선형의 거리에 비례해 이동한다", () => {
  const path = [[0,0],[0,3],[0,3],[7,3]];
  assert.deepEqual(alongPath(path, 10, 20, 9), [0,0]);
  assert.deepEqual(alongPath(path, 10, 20, 12), [0,2]);
  assert.deepEqual(alongPath(path, 10, 20, 15), [2,3]);
  assert.deepEqual(alongPath(path, 10, 20, 20), [7,3]);
  assert.deepEqual(alongPath([...path].reverse(), 10, 20, 15), [2,3]);
  assert.deepEqual(mercator([0, 0]).map(Math.abs), [0,0]);
  assert.ok(mercator([127,38])[1] < mercator([127,37])[1]);
});

test("순환선 양방향과 급행을 포함한 모든 연속 정차역 사이에 해당 노선의 도식 경로가 있다", () => {
  const edges = diagramSegments(data.lines);
  for (const line of data.lines) {
    const pairs = new Set();
    for (const {s} of db.byLine.get(line.name) || [])
      for (let i = 1; i < s.length; i++)
        pairs.add(JSON.stringify([s[i-1].n, s[i].n]));
    for (const key of pairs) {
      const [a,b] = JSON.parse(key);
      const nodes = mappedStops(line, a, b);
      assert.equal(nodes[0], a);
      assert.equal(nodes.at(-1), b);
      for (let i = 1; i < nodes.length; i++)
        assert.ok(edges.get(segmentKey(nodes[i-1], nodes[i])).names.includes(line.name));
    }
  }
});

test("지리 지도는 대조된 전철 구간에서 단일 선형만 채택하고 끊긴 선로나 중복 후보를 연결하지 않는다", () => {
  const a = [127,37], b = [127.02,37], mid = [127.01,37];
  const stations = { A:{game:{xy:a,lines:["L"]}}, B:{game:{xy:b,lines:["L"]}} };
  const key = JSON.stringify(["L","A","B"]);
  const match = geometry => metroShapes(geometry, stations, [key]);
  assert.deepEqual(match([[a,mid,b]])[key], [0,0,2]);
  assert.deepEqual(match([[a,mid],[mid,b]]), {});
  assert.deepEqual(match([[a,mid,b],[b,mid,a]]), {});
  assert.deepEqual(match([[a,[128,37],b]]), {});
});

test("도심에서는 양 축의 간격을 넓히고 외곽의 기준 간격과 동서남북 순서를 유지한다", () => {
  for (const [x,y] of [[203,142], [209,228], [568,620], [674,814], [687,793]]) {
    const [u,v] = guidePoint([x,y]);
    assert.deepEqual(guidePoint([x+4,y+4]), [u+8,v+8]);
  }
  const [a,b] = guidePoint([420,450]);
  assert.deepEqual(guidePoint([424,454]), [a+4,b+4]);
  for (let i = 0; i < 910; i++) {
    const prev = guidePoint([i,i]);
    assert.ok(guidePoint([i+1,i+1]).every((x,j) => x > prev[j]));
  }
});

test("수원 전철 승강장은 보조 홈을 포함하고 같은 홈의 노선별 방면을 분리한다", () => {
  const guide = data.stations.수원.metroGuide;
  assert.deepEqual(Object.keys(guide), ["8", "9", "10", "11", "12"]);
  assert.deepEqual(guide[8], [
    {line:"경부선", via:["곡정","오산","평택","천안","당진"]},
    {line:"장호원선", via:["곡정","오산","죽산","일죽","능암"]},
  ]);
  assert.equal(guide[11][0].via[0], "고색");
  assert.equal(guide[12][0].via[0], "팔달문");
});

test("전철 승강장에 경유 노선만 표시하고 방면 미제공과 당역종착을 구분한다", () => {
  assert.deepEqual(data.stations.양주.metroGuide[6].find(r=>r.line==="경부선").via, []);
  assert.equal(data.stations.남천안.metroGuide[1][0].via, null);
  assert.ok(data.stations["월곶(김포)"].metroGuide);
  for (const [n, s] of Object.entries(data.stations)) {
    for (const [number, rows] of Object.entries(s.metroGuide || {})) {
      assert.ok(Number.isFinite(Number(number)), n);
      for (const {line, via} of rows) {
        assert.ok(s.lines.includes(line), n);
        if (via) assert.ok(via.length <= 5 && new Set(via).size === via.length, n);
      }
    }
  }
});

import { metroTraces } from "../metro-traces.mjs";
test("선로 단절은 마주 보는 끝점만 곡선으로 연결하고 직교하는 선로는 제외", () => {
  const A=[127,37], X=[127.004,37], Y=[127.005,37.00025], B=[127.009,37.00025];
  const trace = paths => metroTraces(paths,{A:{xy:A},B:{xy:B}},
    [{name:"L",routes:[{stations:["A","B"]}]}],new Set(),{})[0];
  const t=trace([[A,X],[Y,B]]);
  assert.ok(t.matched);
  assert.equal(t.gaps.length,1);
  const [i,j]=t.gaps[0];
  assert.deepEqual(t.points[i],X);
  assert.deepEqual(t.points[j],Y);
  const [x,y]=t.points[i+2];
  assert.ok(Math.abs((x-X[0])*(Y[1]-X[1])-(y-X[1])*(Y[0]-X[0]))>1e-10);
  assert.equal(trace([[A,X],[Y,[Y[0],37.004],B]]).matched,false);
});
test("전체 노선별 역간 선형과 보완 범위 검증", () => {
  const expected=new Set(), actual=new Set();
  for (const l of data.lines) for (const {stations:s} of l.routes)
    for (let i=1;i<s.length;i++) if (s[i-1]!==s[i])
      expected.add(JSON.stringify([l.name,...[s[i-1],s[i]].sort()]));
  const xy=n=>data.stations[n].game?.xy ?? data.stations[n].xy;
  for (const {a,b,points,gaps,names,matched,strictSource,stationTrackAnchors} of tracks.traces) {
    for (const name of names) actual.add(JSON.stringify([name,a,b]));
    if(strictSource){assert.deepEqual(points[0],stationTrackAnchors[0]);assert.deepEqual(points.at(-1),stationTrackAnchors[1]);assert.deepEqual(gaps,[]);}else{
    assert.deepEqual(points[0],xy(a));assert.deepEqual(points.at(-1),xy(b));}
    for (const [i,j] of gaps) assert.ok(i>=0 && j>i+1 && j<points.length);
    if (!matched) assert.deepEqual(gaps,[[0,points.length-1]]);
  }
  const pending=new Set((tracks.geographicPending||[]).map(e=>JSON.stringify([e.line,e.a,e.b])));
  assert.ok([...pending].every(k=>expected.has(k)&&!actual.has(k)));
  assert.deepEqual(new Set([...actual,...pending]),expected);
  assert.ok(tracks.traces.filter(t=>t.matched).length>tracks.traces.length*.8);
});

test("분기점의 접선이 맞는 단절만 보완하고 공용 구간의 좌우 순서를 유지", () => {
  const A=[127,37], X=[127.005,37], Y=[127.006,37.0001], B=[127.012,37.0001];
  const lines=["가선","나선"].map(name=>({name,routes:[{stations:["B","A"]}]}));
  const trace = tail => metroTraces([[A,X],[X,[127.005,37.005]],[Y,...tail]],
    {A:{xy:A},B:{xy:B}},lines,new Set(),{})[0];
  const t=trace([B]);
  assert.deepEqual(t.names,["나선","가선"]);
  assert.ok(t.matched);
  assert.equal(t.gaps.length,1);
  const [i,j]=t.gaps[0];
  assert.deepEqual(t.points[i],X);
  assert.deepEqual(t.points[j],Y);
  assert.equal(trace([[127.006,37.008],B]).matched,false);
});

import { platformKey, stationApproaches } from "../geometry.mjs";
test("구로역 진입 선형과 승강장 축을 정렬하고 모든 역의 끝점과 구간 인덱스를 보존", () => {
  const edges=tracks.traces.map(e=>({...e,points:e.points.map(mercator)}));
  const axes=stationApproaches(edges);
  assert.equal(axes.get("구로").length,2);
  assert.ok(axes.get("구로").some(g=>g.names.has("경부선") && g.names.has("구인선")));
  for (const [i,e] of edges.entries()) {
    const source=tracks.traces[i].points;
    assert.equal(e.points.length,source.length);
    for (const j of [0,source.length-1]) assert.deepEqual(e.points[j],mercator(source[j]));
    if (![e.a,e.b].includes("구로")) continue;
    const p=e.a==="구로" ? e.points : [...e.points].reverse();
    const d=p.map(([x,y])=>Math.hypot(x-p[0][0],y-p[0][1]));
    for (let k=1;k<=8;k++) assert.ok(d[k]>d[k-1]);
  }
});

import { platformLane, displayRails } from "../geometry.mjs";
test("병행 승강장 간격과 앞뒤 진입선 접선이 확대 배율과 무관하게 유지된다",()=>{
  const points=Array.from({length:21},(_,i)=>[i*.0005,0]);
  const edges=[0,1].map(i=>({a:i?"C":"A", b:"B", names:i?["Y","X"]:["X","Y"],
    points:points.map(([x,y])=>[i?.02-x:x,y]),gaps:[[0,8]]}));
  stationApproaches(edges);
  for (const z of [46000,93000,370000]) {
    const paths=edges.map(e=>e.names.map(name=>{
      const path=e.rawPoints.map(p=>p.map(x=>x*z));
      const {lane,bars,gaps}=platformLane(e,name,path,path,z,()=>true);
      const {x,y,u,v,half}=bars[1];
      assert.deepEqual(lane.at(-1),[x,y]);
      assert.ok(lane.some(([a,b])=>Math.hypot(a-x-u*half,b-y-v*half)<1e-6));
      assert.ok(gaps[0][1]<lane.length);
      return lane.at(-1);
    }));
    assert.deepEqual(paths[0],paths[1].reverse());
    assert.ok(Math.abs(paths[0][0][1]-paths[0][1][1])>9);
  }
});

test("수영역 포함 전 역에서 같은 노선 승강장을 하나로 연결하고 역 앞 급회전을 방지",()=>{
  const edges=tracks.traces.map(e=>({...e,points:e.points.map(mercator)}));
  const axes=stationApproaches(edges);
  assert.equal(axes.get("수영").length,2);
  for (const [station,groups] of axes) {
    const names=groups.flatMap(g=>[...g.names]);
    assert.equal(names.length,new Set(names).size,station);
  }
  for (const z of [46603,93206,186412,372824]) for (const e of edges) {
    const path=e.rawPoints.map(p=>p.map(x=>x*z));
    for (const line of e.names) {
      const {lane}=platformLane(e,line,path,path,z,()=>true);
      for (const station of [e.a,e.b]) {
        if (station===e.b) lane.reverse();
        let previous, distance=0;
        for (let i=1;i<lane.length && distance<z*.0031;i++) {
          const dx=lane[i][0]-lane[i-1][0],dy=lane[i][1]-lane[i-1][1];
          const span=Math.hypot(dx,dy);
          if (span<.001) continue;
          const angle=Math.atan2(dy,dx);
          if (previous!==undefined)
            assert.ok(Math.cos(angle-previous)>Math.cos(40*Math.PI/180),station+" "+line);
          previous=angle;
          distance+=span;
        }
      }
    }
  }
});

test("곡선 승강장의 양쪽 선로가 동일한 중심과 휘어진 승강장 끝에 연결된다",()=>{
  const edges=[-1,1].map(sign=>({
    a:"A", b:String(sign), names:["L"], gaps:[],
    points:[[0,0],[sign*.004,.0015],[sign*.01,.004]]
  }));
  stationApproaches(edges);
  const lanes=edges.map(e=>{
    const path=e.points.map(p=>p.map(x=>x*93000));
    return platformLane(e,"L",path,path,93000,()=>true);
  });
  const [left,right]=lanes.map(l=>l.bars[0]);
  assert.ok(Math.abs(left.by)>1);
  assert.equal(left.by,right.by);
  assert.deepEqual(lanes[0].lane[0],lanes[1].lane[0]);
  for (const {lane,bars:[{x,y,u,v,half,bx,by}]} of lanes)
    assert.ok(lane.some(([a,b])=>Math.hypot(a-x-u*half-bx,b-y-v*half-by)<1e-6));
});

test("환승역의 노선별 원본 진입점과 화면 승강장 중심 일치 및 양방향 연결",()=>{
  const edges=displayRails(tracks.traces,data.stations);
  const groups=stationApproaches(edges);
  const centers=new Map();
  const z=93000;
  for (const edge of edges) {
    const path=edge.rawPoints.map(p=>p.map(x=>x*z));
    for (const line of edge.names) {
      const {bars}=platformLane(edge,line,path,path,z,()=>true);
      bars.forEach(({x,y},i)=>{
        const key=JSON.stringify([platformKey(edge,i),line]);
        assert.ok(Number.isFinite(x+y));
        if (centers.has(key)) assert.deepEqual([x,y],centers.get(key),key);
        centers.set(key,[x,y]);
      });
    }
  }
  for (const station of ["수영","수원","구로"]) {
    const positions=groups.get(station).map(g=>centers.get(JSON.stringify([station,[...g.names][0]])));
    assert.ok(Math.hypot(...positions[0].map((v,i)=>v-positions[1][i]))>15);
  }
});

test("수직으로 교차하는 두 노선의 위치는 서로 다른 선로의 원본 좌표로 결정",()=>{
  const edges=[
    [[-.005,.0004],[-.001,.0004]],[[.005,.0004],[.001,.0004]],
    [[.0007,-.005],[.0007,-.001]],[[.0007,.005],[.0007,.001]]
  ].map(([other,entry],i)=>({a:"환승",b:String(i),names:[i<2?"A":"B"],
    matched:true,points:[[0,0],entry,other],gaps:[[0,1]]}));
  stationApproaches(edges);
  const bars=edges.map(e=>{
    const path=e.points.map(p=>p.map(v=>v*100000));
    return platformLane(e,e.names[0],path,path,100000,()=>true).bars[0];
  });
  assert.deepEqual(bars.map(b=>[Math.round(Math.abs(b.x)),Math.round(Math.abs(b.y))]),
    [[0,40],[0,40],[70,0],[70,0]]);
});

import {travelProgress} from "../geometry.mjs";
test("출발 가속과 도착 감속은 정차 시간을 침범하지 않고 구간 중간과 끝 시각을 지킨다",()=>{
  for (const duration of [.25,1,5,20]) {
    const at=f=>travelProgress(1439,1439+duration,1439+duration*f);
    assert.equal(at(-1),0);
    assert.equal(at(0),0);
    assert.equal(at(.5),.5);
    assert.equal(at(1),1);
    assert.equal(at(2),1);
    assert.ok(at(.01)<.01 && at(.99)>.99);
    for(let i=1;i<=100;i++) assert.ok(at(i/100)>at((i-1)/100));
  }
});

test("공릉에서 월계·하계 진입 선로를 신묵까지 노선별로 유지한다",()=>{
  const edges=tracks.traces.filter(e=>[e.a,e.b].includes("공릉"))
    .map(e=>({...e,points:e.points.map(mercator)}));
  stationApproaches(edges);
  const bars=[];
  for (const [line,prev] of [["경부선","월계"],["신노원선","하계"]]) {
    const [a,b]=[prev,"신묵"].map(n=>edges.find(e=>e.a==="공릉" && e.b===n && e.names.includes(line)));
    const entry=e=>e.rawPoints[e.gaps.find(([i])=>!i)?.[1]??0];
    const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
    assert.ok(distance(entry(a),entry(b))<.00012);
    const z=186412;
    const path=b.rawPoints.map(p=>p.map(v=>v*z));
    const {bars:[{x,y}]}=platformLane(b,line,path,path,z,()=>true);
    bars.push([x/z,y/z]);
    assert.ok(distance(bars.at(-1),entry(a))<.00012);
  }
  assert.ok(Math.hypot(bars[0][0]-bars[1][0],bars[0][1]-bars[1][1])>.0008);
});

import { indexSharedRails, railOffsets } from "../geometry.mjs";
test("역쌍이 다른 합류 노선도 반대 순서의 동일 원본 선분에서 겹치지 않는다",()=>{
  const a={rawPoints:[[0,0],[1,0],[2,0]],names:["A"],gaps:[]};
  const b={rawPoints:[[3,1],[2,0],[1,0]],names:["B"],gaps:[]};
  indexSharedRails([a,b]);
  const shift=(edge,i)=>railOffsets(edge,edge.names,5,()=>true)(i,edge.names[0],0);
  assert.equal(Math.abs(shift(a,1)+shift(b,2)),6);
  assert.equal(shift(a,0),0);
  assert.equal(railOffsets(a,a.names,5,n=>n==="A")(1,"A",0),0);
});

test("충청선 서대전 북쪽 삼각선과 회덕 양 방면 홈의 접속",()=>{
  const rows=tracks.traces.filter(e=>e.names.includes("충청선"));
  if(rows.some(e=>e.strictSource)||tracks.geographicPending?.length){
    for(const [a,b] of [["대전","서대전"],["서대전","회덕"],["와동(대전)","회덕"]]){
      const pending=tracks.geographicPending.some(e=>e.line==="충청선"&&e.a===a&&e.b===b),actual=rows.filter(e=>e.a===a&&e.b===b);
      if(pending)assert.equal(actual.length,0);else{assert.ok(actual.length>=2);assert.ok(actual.every(e=>e.strictSource&&e.sourceProof&&e.gaps.length===0));}
    }return;
  }
  const link=rows.find(e=>e.a==="대전" && e.b==="서대전");
  assert.ok(link.points.some(([x,y])=>x===127.418347 && y===36.344806));
  assert.ok(!link.points.some(([x,y])=>x>127.416 && x<127.424 && y<36.33));
  const platforms=rows.filter(e=>e.b==="회덕").map(e=>({...e,points:e.points.map(mercator)}));
  stationApproaches(platforms);
  const centers=[undefined,"서대전"].map(via=>{
    const pair=platforms.filter(e=>e.via===via);
    assert.equal(pair.length,2);
    const positions=pair.map(e=>{
      const path=e.rawPoints.map(p=>p.map(v=>v*93000));
      const {lane,bars}=platformLane(e,"충청선",path,path,93000,()=>true);
      assert.deepEqual(lane.at(-1),[bars[1].x,bars[1].y]);
      return lane.at(-1);
    });
    assert.deepEqual(...positions);
    return positions[0];
  });
  assert.ok(centers[0][0]-centers[1][0]>100);
});

test("입체 분기 후보는 양단이 평행하고 원본으로 이어진 두 선로만 분리한다",()=>{
  const high=[[127,37.00003],[127.003,37.00003],[127.006,37.0008],[127.009,37.00003],[127.012,37.00003]];
  const low=high.map(([x,y])=>[x,74-y]);
  const trace=geometry=>metroTraces(geometry,{A:{xy:[127,37]},B:{xy:[127.012,37]}},
    [{name:"시험선",routes:[{stations:["A","B"]}]}],new Set(),{});
  const paths=trace([high,low]);
  assert.equal(paths.length,2);
  assert.ok(paths.find(p=>p.from==="A").points.some(([,y])=>y<36.9995));
  assert.ok(paths.find(p=>p.from==="B").points.some(([,y])=>y>37.0005));
  assert.equal(trace([high,low.slice(0,2),low.slice(3)]).length,1);
  assert.equal(trace([high,[[127.006,36.99],[127.006,37.01]]]).length,1);
});

test("성주 하빈은 북쪽 연결곡선을 거치고 모든 방향별 선형이 쌍을 이룬다",()=>{
  const directional=tracks.traces.filter(e=>e.from);
  for (const e of directional) {
    const pair=directional.filter(f=>e.a===f.a && e.b===f.b && f.names.includes(e.names[0])&&e.routeVariant===f.routeVariant);
    assert.deepEqual(pair.map(f=>f.from).sort(),[e.a,e.b]);
    assert.notDeepEqual(pair[0].points,pair[1].points);
  }
  const paths=directional.filter(e=>e.a==="성주" && e.b==="하빈");
  assert.equal(paths.length,2);
  for (const e of paths) {
    assert.ok(e.points.some(([x,y])=>x>128.35 && x<128.38 && y>35.973));
    const tip=e.from==="성주" ? 128.35164 : 128.358732;
    assert.ok(e.points.some(([x])=>x===tip));
  }
});

test("천안 경부선 조치원 계통은 쌍용 방면과 분리된 동쪽 끝선에서 출발한다",()=>{
  const rows=tracks.traces.filter(e=>e.b==="천안").map(e=>({...e,points:e.points.map(mercator)}));
  stationApproaches(rows);
  for (const z of [22000,93000,180000]) {
    const center=a=>{
      const edge=rows.find(e=>e.a===a);
      const path=edge.rawPoints.map(p=>p.map(v=>v*z));
      const {lane,bars}=platformLane(edge,"경부선",path,path,z,()=>true);
      assert.deepEqual(lane.at(-1),[bars[1].x,bars[1].y]);
      return bars[1];
    };
    const east=center("남천안"), west=center("쌍용");
    assert.equal(west.x,center("신부").x);
    assert.ok(east.x-west.x>(east.width+west.width)/2);
    assert.ok(east.x/z>127.14715);
  }
});

import {sharedPlatforms,platformOffset} from "../geometry.mjs";
test("공용 홈은 같은 축에서 앞뒤로 분할하고 오류·개봉의 별도 홈은 유지",()=>{
  const edges=tracks.traces.map(e=>({...e,points:e.points.map(mercator)}));
  const groups=stationApproaches(edges,data.stations);
  const shared=sharedPlatforms(data.stations,edges);
  for (const n of "안산 선부 단원 성포 남고잔 감골 본오 팔곡 반월".split(" "))
    assert.ok(shared.get(n).some(p=>p.includes("안산성남선")&&p.includes("안산안양선")),n);
  for (const n of ["오류","개봉","대야미"]) assert.ok(!shared.has(n));
  for (const [n,pools] of shared) for (const pool of pools) {
    const group=groups.get(n).find(g=>pool.every(name=>g.names.has(name)));
    assert.ok(group,n);
    for (const z of [22000,93000,370000]) {
      const slots=pool.map(name=>platformOffset(group,name,z,()=>true)).sort((a,b)=>a.offset-b.offset);
      const u=Math.cos(group.angle),v=Math.sin(group.angle);
      for (let i=1;i<slots.length;i++) {
        const a=slots[i-1], b=slots[i], x=b.dx-a.dx,y=b.dy-a.dy;
        assert.ok(Math.abs(x*v-y*u)<1e-6,n);
        assert.ok(Math.abs(x*u+y*v-2*a.half/pool.length)<1e-6,n);
      }
      assert.equal(platformOffset(group,pool[0],z,name=>name===pool[0]).parts,1);
    }
  }
});

test("신부 진입선, 노량진 분기와 용산 곡선을 계통별로 선택한다",()=>{
  const route=(a,b,line)=>tracks.traces.find(e=>e.a===a&&e.b===b&&e.names.includes(line)).points;
  const has=(path,x,y)=>path.some(([u,v])=>x===u&&y===v);
  const sinbu=route("신부","천안","경부선"),west=route("쌍용","천안","경부선");
  assert.ok(has(sinbu,127.158199,36.821466)&&has(sinbu,127.157397,36.820619));
  assert.deepEqual(sinbu.at(-9),west.at(-9));
  const local=route("노량진","영등포중앙","신강서선");
  const b=route("구로","서울","GTX-B"), c=route("남목동","서울","GTX-C");
  assert.ok(has(b,126.941596,37.514736));
  assert.ok(has(b,126.91852,37.514365)&&has(local,126.91852,37.514365));
  assert.ok(!has(c,126.941596,37.514736));
  for (const line of ["경부선","구인선"]) {
    const trunk=route("노량진","영등포중앙",line);
    assert.notEqual(trunk,local);
    assert.ok(has(trunk,126.916848,37.517061)&&has(c,126.916848,37.517061));
  }
  for (const path of [route("녹사평","서울","경의중앙선"),route("서울","잠실","GTX-A")]) {
    assert.ok(has(path,126.97351,37.537432)&&has(path,126.979608,37.535061));
    assert.ok(path.every(([x,y])=>x<126.98||x>127.0||y<37.545));
  }
});

test("대형역 승강장 표시는 메트로 시간표의 방면과 저장본 접근선을 함께 사용",()=>{
  const names=new Set();
  for(const edge of tracks.traces)for(const [end,anchor] of (edge.stationTrackAnchors||[]).entries()){
    if(!anchor)continue;
    if(edge.strictSource){assert.deepEqual(anchor,edge.points[end?edge.points.length-1:0]);continue;}
    const station=end?edge.b:edge.a;
    const gap=edge.gaps.find(([a,b])=>end?b===edge.points.length-1:a===0);
    assert.ok(edge.matched&&gap);
    assert.ok(anchor.every(Number.isFinite));
    const guide=data.stations[station].metroGuide;
    assert.ok(Object.keys(guide).length,station);
    names.add(station);
  }
  for(const name of ["수원","한강로","광주","대전","부산","천안","구미"])
    assert.ok(names.has(name),name);
});

test("개봉서정선 서정–진목은 검증된 원본 남쪽 우회 선로만 사용한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="서정"&&e.b==="진목"&&e.names.includes("개봉서정선"));
  assert.ok(edge?.matched&&edge.verified);
  assert.ok(edge.points.some(p=>p[0]===127.142163&&p[1]===37.07218));
  assert.equal(edge.gaps.length,2);
  const last=edge.points.length-1;
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],last);
  // 플랫폼 중심에서 원본 선로까지의 두 끝 연결 외 임의 중간 연결은 금지.
  assert.ok(edge.gaps[0][1]<edge.gaps[1][0]);
});

test("남북선 면목–중랑은 하나의 원본 경로의 수선 발 사이를 사용한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="면목"&&e.b==="중랑"&&e.names.includes("남북선"));
  assert.ok(edge?.matched&&edge.verified);
  assert.ok(edge.points.some(p=>p[0]===127.098319&&p[1]===37.592927));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  assert.ok(edge.gaps[0][1]<edge.gaps[1][0]);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  assert.ok(near(edge.points[0],edge.points[edge.gaps[0][1]])<20);
  assert.ok(near(edge.points.at(-1),edge.points[edge.gaps[1][0]])<20);
});

test("고남-합덕 통근 서산–승산은 최신 원본의 북쪽 우회 선로를 사용한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="서산"&&e.b==="승산"&&e.names.includes("고남-합덕 통근"));
  assert.ok(edge?.matched&&edge.verified);
  for(const [x,y] of [[126.454987,36.785928],[126.488909,36.861052],[126.506542,36.882049]])
    assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  assert.ok(edge.gaps[0][1]<edge.gaps[1][0]);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  assert.ok(near(edge.points[0],edge.points[edge.gaps[0][1]])<60);
  assert.ok(near(edge.points.at(-1),edge.points[edge.gaps[1][0]])<35);
});

test("서산의 승산·태안 방면은 같은 원본 선로 진입점을 공유한다",()=>{
  const east=tracks.traces.find(e=>e.a==="서산"&&e.b==="승산"&&e.names.includes("고남-합덕 통근"));
  const west=tracks.traces.find(e=>e.a==="서산"&&e.b==="태안"&&e.names.includes("고남-합덕 통근"));
  assert.ok(east?.matched&&west?.matched&&east.verified&&west.verified);
  assert.deepEqual(east.points[east.gaps[0][1]],west.points[west.gaps[0][1]]);
  assert.ok(west.points.some(p=>p[0]===126.410402&&p[1]===36.770561));
});

test("동일 저장본 초기 추출에서 누락된 고달–수지 및 새솔–원시 선형을 복원한다",()=>{
  for(const [a,b,line,anchor,limits] of [
    ["고달","수지","광주남원선",[127.355571,35.322782],[5,75]],
    ["새솔","원시","안산안양선",[126.814386,37.287757],[2,20]]
  ]) {
    const edge=tracks.traces.find(e=>e.a===a&&e.b===b&&e.names.includes(line));
    assert.ok(edge?.matched&&edge.verified);
    assert.ok(edge.points.some(p=>p[0]===anchor[0]&&p[1]===anchor[1]));
    assert.equal(edge.gaps.length,2);
    assert.equal(edge.gaps[0][0],0);
    assert.equal(edge.gaps[1][1],edge.points.length-1);
    assert.ok(edge.gaps[0][1]<edge.gaps[1][0]);
    const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
    assert.ok(near(edge.points[0],edge.points[edge.gaps[0][1]])<=limits[0]);
    assert.ok(near(edge.points.at(-1),edge.points[edge.gaps[1][0]])<=limits[1]);
  }
});

test("강서선 장기노오지–풍무는 같은 원본 분기 좌표를 이용한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="장기노오지"&&e.b==="풍무"&&e.names.includes("강서선"));
  assert.ok(edge?.matched&&edge.verified);
  for(const [x,y] of [[126.736241,37.576604],[126.721264,37.578353]])
    assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
});
test("당진–합덕 두 계통의 공용 본선은 실제 원본 접속으로 이어진다",()=>{
  for(const l of ["경부선","고남-합덕 통근"]) {
    const edge=tracks.traces.find(e=>e.a==="당진"&&e.b==="합덕"&&e.names.includes(l));
    assert.ok(edge?.matched&&edge.verified);
    for(const [x,y] of [[126.735217,36.862822],[126.759283,36.802914]])
      assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
    assert.equal(edge.gaps.length,2);
    assert.equal(edge.gaps[0][0],0);
    assert.equal(edge.gaps[1][1],edge.points.length-1);
  }
});
test("서울대–서울대남부의 같은 저장본 원본 곡선을 복원한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="서울대"&&e.b==="서울대남부"&&e.names.includes("안산안양선"));
  assert.ok(edge?.matched&&edge.verified);
  assert.ok(edge.points.some(p=>p[0]===126.949876&&p[1]===37.454703));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  assert.ok(near(edge.points[0],edge.points[edge.gaps[0][1]])<5);
  assert.ok(near(edge.points.at(-1),edge.points[edge.gaps[1][0]])<5);
});

test("장기노오지의 김포공항·풍무 방면은 같은 원본 진입점을 공유한다",()=>{
  const east=tracks.traces.find(e=>e.a==="김포공항"&&e.b==="장기노오지"&&e.names.includes("강서선"));
  const west=tracks.traces.find(e=>e.a==="장기노오지"&&e.b==="풍무"&&e.names.includes("강서선"));
  assert.ok(east?.matched&&west?.matched);
  assert.deepEqual(east.points[east.gaps.at(-1)[0]],west.points[west.gaps[0][1]]);
});

test("수원외곽순환선 고색–호매실은 원본 선분 안의 정확한 분기점에서 역행 없이 연결한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="고색"&&e.b==="호매실"&&e.names.includes("수원외곽순환선"));
  assert.ok(edge?.matched&&edge.verified);
  for(const [x,y] of [[126.970111,37.248088],[126.95875,37.246125],[126.948498,37.261769]])
    assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  const a=edge.gaps[0][1],b=edge.gaps[1][0];
  assert.ok(near(edge.points[0],edge.points[a])<5);
  assert.ok(near(edge.points.at(-1),edge.points[b])<5);
  assert.equal(edge.points.slice(a,b+1).some(p=>p[0]===126.98131&&p[1]===37.250805),false);
  const len=edge.points.slice(a+1,b+1).reduce((sum,p,i)=>sum+near(p,edge.points[a+i]),0);
  assert.ok(len>4780&&len<4800);
});

test("전남선 계림–나산은 동일 저장본의 두 정확 접속점을 통과한다",()=>{
  const edge=tracks.traces.find(e=>e.a==="계림"&&e.b==="나산"&&e.names.includes("전남선"));
  assert.ok(edge?.matched&&edge.verified);
  for(const [x,y] of [[126.67331,35.101863],[126.632437,35.111637]])
    assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  const a=edge.gaps[0][1],b=edge.gaps[1][0];
  assert.ok(near(edge.points[0],edge.points[a])<7);
  assert.ok(near(edge.points.at(-1),edge.points[b])<2);
  const len=edge.points.slice(a+1,b+1).reduce((sum,p,i)=>sum+near(p,edge.points[a+i]),0);
  assert.ok(len>9090&&len<9110);
});

test("전남선 나산–함평은 동일 저장본의 접속과 나산 공유 진입점을 이용한다",()=>{
  const east=tracks.traces.find(e=>e.a==="계림"&&e.b==="나산"&&e.names.includes("전남선"));
  const edge=tracks.traces.find(e=>e.a==="나산"&&e.b==="함평"&&e.names.includes("전남선"));
  assert.ok(east?.matched&&edge?.matched&&edge.verified);
  for(const [x,y] of [[126.587497,35.11167],[126.572398,35.108548],[126.555546,35.103062],[126.516626,35.067672]])
    assert.ok(edge.points.some(p=>p[0]===x&&p[1]===y));
  assert.equal(edge.gaps.length,2);
  assert.equal(edge.gaps[0][0],0);
  assert.equal(edge.gaps[1][1],edge.points.length-1);
  const near=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  const a=edge.gaps[0][1],b=edge.gaps[1][0];
  assert.ok(near(edge.points[0],edge.points[a])<2);
  assert.ok(near(edge.points.at(-1),edge.points[b])<5);
  assert.ok(near(east.points[east.gaps[1][0]],edge.points[a])<.001);
  const len=edge.points.slice(a+1,b+1).reduce((sum,p,i)=>sum+near(p,edge.points[a+i]),0);
  assert.ok(len>9960&&len<9975);
});

test("남은 미확정 구간은 공유본 표시용 보간만 사용하고 원본 매칭으로 승격하지 않는다",()=>{
  const approx=tracks.traces.filter(e=>e.approximation);
  const retired=data.lines.some(l=>l.name==="강남선")?1:0;
  const recovered=Boolean(data.currentMetroSource?.legacyTimetableSha256);
  assert.equal(approx.length,12-retired-(recovered?3:0));
  assert.equal(approx.filter(e=>e.approximation.kind==="shared-preview").length,11-retired-(recovered?2:0));
  assert.equal(approx.filter(e=>e.approximation.kind==="endpoint-interpolation").length,recovered?0:1);
  const distance=(p,q)=>Math.hypot((p[0]-q[0])*88000,(p[1]-q[1])*111000);
  for(const e of approx){
    assert.equal(e.matched,false,e.a+"–"+e.b);
    assert.deepEqual(e.gaps,[[0,e.points.length-1]]);
    assert.ok(e.points.length>=5);
    const len=e.points.slice(1).reduce((sum,p,i)=>sum+distance(p,e.points[i]),0);
    assert.ok(len>=distance(e.points[0],e.points.at(-1))*.999);
    assert.ok(len<distance(e.points[0],e.points.at(-1))*1.9);
    assert.ok(e.points.every(p=>p.every(Number.isFinite)));
  }
  if(!retired)assert.equal(approx.find(e=>e.a==="성도아파트").verified,0);
  if(!recovered)assert.equal(approx.find(e=>e.a==="국사봉").approximation.kind,"endpoint-interpolation");
  else assert.deepEqual(approx.map(e=>e.a+"–"+e.b).sort(),["고서–창평","고양종합운동장–서일산","과학기술원–언양","남원–수지","대구고령차량사업소–호림","십정–인천국제공항2터미널","옥과–창평","가평–화도"].sort());
});

test("지리 지도 배경은 보간 구간을 선로로 그리지 않는다",()=>{
  const key=(a,b)=>[a.join(","),b.join(",")].sort().join("|");
  const allowed=new Set();
  for(const trace of tracks.traces){
    if(!trace.matched)continue;
    for(let i=1;i<trace.points.length;i++){
      if((trace.gaps||[]).some(([a,b])=>a<i&&i<=b))continue;
      if(trace.points[i-1].join()!==trace.points[i].join())allowed.add(key(trace.points[i-1],trace.points[i]));
    }
  }
  const visible=new Set(tracks.displayGeometry.flatMap(path=>path.slice(1).map((b,i)=>key(path[i],b))));
  assert.ok(visible.size>1000);
  assert.deepEqual(visible,allowed);
});

// New source records are explicitly separate from legacy raw-save topology.
test("1월 검증 전철 선형은 해당 개편 시간표와 원본 좌표를 함께 사용한다",()=>{
 if(!data.currentMetroSource)return;
 assert.deepEqual(data.currentMetroSource,tracks.currentMetroSource);
 assert.notEqual(data.currentMetroSource.geoSha256,data.mapSource);
 const rows=tracks.traces.filter(e=>e.sourceProof);
 const sourceGeometry=new Set(tracks.geometry.map(path=>JSON.stringify(path)));
 assert.ok(rows.flatMap(e=>e.sourceProof.directions).length>=6);
 assert.equal(rows.filter(e=>!e.strictSource).flatMap(e=>e.sourceProof.directions).length,6);
 const ids={구성:"562950043533313",부평시장:"562950017581057"};
 for(const [name,id] of Object.entries(ids)){
  assert.equal(data.stations[name].game.id,id);
  assert.equal(data.stations[name].game.source,data.currentMetroSource.geoSha256);
 }
 assert.ok(!data.stations["센트럴뷰1차 아파트"]);
 for(const e of rows){
  assert.equal(e.sourceProof.geoSha256,data.currentMetroSource.geoSha256);
  assert.ok(e.matched&&e.verified&&e.names.every(n=>["청주선","인천종단선","교하선","충청선","노원선","동부선","서산선","남북선","강남선","안산안양선","경의중앙선"].includes(n)));
  assert.ok(e.gaps.every(([a,b])=>a===0||b===e.points.length-1));
  const first=e.gaps.find(([a])=>a===0)?.[1]??0,last=e.gaps.find(([,b])=>b===e.points.length-1)?.[0]??e.points.length-1;
  const segment=e.points.slice(first,last+1);
  assert.ok(sourceGeometry.has(JSON.stringify(segment))||sourceGeometry.has(JSON.stringify(segment.slice().reverse())));
  for(const d of e.sourceProof.directions)assert.ok(Math.abs(d.actualMetres-d.expectedLegMetres)<Math.max(350,d.expectedLegMetres*.17));
 }
});

import {mapTrainPoint} from "../geometry.mjs";
test("미확인 지리 선형은 운행 중 위치나 경로를 가상 직선으로 표시하지 않는다",()=>{
 assert.deepEqual(mapTrainPoint([],10,20,9,[4,5]),[4,5]);
 assert.equal(mapTrainPoint([],10,20,15,[4,5]),null);
 assert.equal(mapTrainPoint([],10,20,20,[4,5]),null);
 const path=[[0,0],[0,10],[10,10]];
 assert.deepEqual(mapTrainPoint(path,10,20,15,[4,5]),[0,10]);
 for(const p of tracks.geographicPending||[])assert.ok(!tracks.traces.some(e=>e.a===p.a&&e.b===p.b&&e.names.includes(p.line)));
});

// Geographic uncertainty never changes confirmed timetable adjacency in the schematic.
test("지리 선형 확인 중인 구간도 확정된 노선도 정차 순서와 이동 위치를 유지한다",()=>{
 const edges=diagramSegments(data.lines);
 for(const {line,a,b} of data.geographicPending||[]){
  const key=segmentKey(a,b),edge=edges.get(key),path=data.paths[key];
  assert.ok(edge?.names.includes(line),`${line} ${a}–${b}`);
  assert.ok(path?.length>=2);
  assert.deepEqual(mappedStops(data.lines.find(l=>l.name===line),a,b),[a,b]);
  assert.ok(mapTrainPoint(path,10,20,15,data.layout[a]));
  assert.ok(!tracks.traces.some(e=>e.a===a&&e.b===b&&e.names.includes(line)));
 }
});

// Recovered routes must use a continuous source polyline, not the old station bridge.
test("추가 복원 선로는 최신 원본과 이전 실제 선로 ID 근거를 함께 보존한다",()=>{
 const recovered=tracks.traces.filter(e=>e.sourceProof?.directions.some(d=>d.priorRawTrackIds));
 if(!recovered.length)return;
 const pairs=new Map();
 for(const e of recovered){
  assert.ok(e.strictSource&&e.matched);assert.deepEqual(e.gaps,[]);
  assert.deepEqual(e.points[0],e.stationTrackAnchors[0]);assert.deepEqual(e.points.at(-1),e.stationTrackAnchors[1]);
  assert.ok(!(tracks.geographicPending||[]).some(p=>p.line===e.names[0]&&p.a===e.a&&p.b===e.b));
  const key=JSON.stringify([e.names[0],e.a,e.b]);if(!pairs.has(key))pairs.set(key,new Set());
  for(const d of e.sourceProof.directions){
   assert.ok(d.priorRawTrackIds.length>=2);assert.match(d.priorRawSourceSha256,/^[0-9a-f]{64}$/);
   assert.ok(d.sourcePolylineMaxDeviationMetres<=.2);
   if(d.sourceSpans?.length>1){
    const points=d.from===e.a?e.points:[...e.points].reverse();let end=0;
    for(const span of d.sourceSpans){assert.equal(span.start,end);assert.deepEqual(points[span.start].map(v=>Math.round(v*1e6)),span.entryCell);assert.deepEqual(points[span.end].map(v=>Math.round(v*1e6)),span.exitCell);end=span.end;}
    assert.equal(end,points.length-1);assert.equal(d.junctionProof.length,d.sourceSpans.length-1);
   }
   pairs.get(key).add(d.from);
  }
 }
 for(const [key,dirs] of pairs){assert.equal(dirs.size,2,key);}
 assert.equal(pairs.size,data.currentMetroSource?.legacyTimetableSha256?21:18);assert.equal(tracks.geographicPending.length,0);
 for(const [line,a,b] of [["동부선","고속터미널","서반포"],["서산선","성내","천호"],["강남선","서초","역삼"],["강남선","명일","상일동"],["강남선","교문(구리시청)","구리시청"],["강남선","구리시청","동구릉"],["남북선","광나루","구의"],["강남선","상일동","구리경찰서"],["충청선","와동(대전)","회덕"],["충청선","회덕","서대전"],["충청선","대전","서대전"],["노원선","고읍","의정부"],["동부선","곤지암","수하"],["서산선","성내","잠실"],["강남선","아시아선수촌","잠실"],["강남선","가산","남광명"],["교하선","서강남","서초"],["충청선","구성","서청주"]])assert.ok(pairs.has(JSON.stringify([line,...[a,b].sort()])),line+":"+a+"–"+b);
});

import {indexGeographicTrace,geographicTrackForTrip} from "../geometry.mjs";
test("충청선 와동–회덕은 운행 계통별 실제 선형을 우선하고 다른 방향으로 대체하지 않는다",()=>{
 const rows=tracks.traces.filter(e=>e.routeVariant&&e.names.includes("충청선"));if(!rows.length)return;
 assert.equal(rows.length,4);const table=new Map();for(const e of rows)indexGeographicTrace(table,e);
 for(const variant of ["옥천","서대전"]){
  const matching=db.byLine.get("충청선").filter(t=>t.s.some(s=>s.n==="회덕")&&t.s.some(s=>s.n==="와동(대전)")&&(variant==="서대전"?t.s.some(s=>["서대전","계룡","남대전"].includes(s.n)):!t.s.some(s=>["서대전","계룡","남대전"].includes(s.n))));
  assert.ok(matching.length,variant);
  for(const [a,b] of [["와동(대전)","회덕"],["회덕","와동(대전)"]]){const e=geographicTrackForTrip(table,matching[0],a,b);assert.equal(e?.routeVariant,variant);assert.equal(e.from,a);assert.ok(e.sourceProof.directions.every(d=>d.routeVariant===variant));}
 }
 const via=rows.find(e=>e.routeVariant==="서대전"),other=rows.find(e=>e.routeVariant==="옥천"&&e.from===via.from);assert.notDeepEqual(via.points,other.points);
 assert.throws(()=>indexGeographicTrace(table,via));
});

// A defined but unopened route must not leak into active timetable or route search.
test("경춘선은 두 지도에 정의된 역을 표시하지만 시간표·운행 열차·환승 경로에는 포함하지 않는다",()=>{
 const draft=data.draftLines?.find(d=>d.name==="경춘선");assert.ok(draft);assert.equal(draft.active,false);assert.equal(draft.status,"미운행");assert.equal(draft.stations.length,19);
 assert.equal(Object.keys(draft.schematicPaths).length,18);assert.equal(new Set(draft.stations.map(s=>s.id)).size,19);
 assert.ok(draft.stations.every(s=>s.geo.every(Number.isFinite)&&s.layout.every(Number.isFinite)));
 assert.ok(!data.lines.some(l=>l.name===draft.name));assert.equal(raw.schedule[draft.name],undefined);assert.equal(db.byLine.get(draft.name),undefined);
 assert.ok(!tracks.traces.some(e=>e.names.includes(draft.name)));
 assert.equal(draft.geoPaths.length,18);assert.deepEqual(draft.geoPending,[]);
 const sourceGeometry=new Set(tracks.geometry.map(p=>JSON.stringify(p)));
 for(const e of draft.geoPaths)assert.ok(sourceGeometry.has(JSON.stringify(e.points)));
 for(let i=1;i<draft.geoPaths.length;i++)assert.deepEqual(draft.geoPaths[i-1].points.at(-1),draft.geoPaths[i].points[0]);
 assert.equal(draft.geometrySource.stationJoinDiscrepancyMetres,0);
 const pairs=new Set(draft.geoPaths.map(e=>segmentKey(e.a,e.b)));assert.equal(pairs.size,draft.geoPaths.length);
 for(const p of draft.geoPending)assert.ok(!pairs.has(segmentKey(p.a,p.b)));
});
test("충청선 새 시간표 108개 운행과 최종 구성–서청주 양방향 실제 선형을 함께 반영한다",()=>{
 assert.equal(raw.schedule['충청선'].t.length,108);
 assert.equal(data.currentMetroSource.timetableOverrides['충청선'],'f6b3585fa1a8791633280cd29a04cf6b1663d53f33fab16c422fa67a1f2ca9e3');
 const rows=tracks.traces.filter(e=>e.names.includes('충청선')&&e.a==='구성'&&e.b==='서청주');assert.equal(rows.length,2);
 for(const e of rows){assert.ok(e.strictSource);assert.deepEqual(e.gaps,[]);const d=e.sourceProof.directions[0];assert.equal(d.timetableSourceSha256,data.currentMetroSource.timetableOverrides['충청선']);assert.ok(d.rawEndpointClippingProof);}
});

test("연장 구간의 신규 역이 본선을 따라 순서대로 배치된다",()=>{
  for(const names of [["암사","천호공원","천호"],["상일동","명일","생태공원"],
    ["오금","둔촌","중앙보훈병원","생태공원"],["서청주","구성","내수","증평"]]){
    const p=names.map(n=>data.layout[n]);
    for(let i=2;i<p.length;i++){
      const [a,b,c]=p.slice(i-2,i+1);
      assert.ok((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])>0,names.join("–"));
    }
  }
});

test("새 원본 선로의 확대 승강장과 진입 곡선이 이어지고 역행하지 않는다",()=>{
  const edges=displayRails(tracks.traces,data.stations);
  stationApproaches(edges,data.stations);
  for(const edge of edges.filter(e=>e.sourceProof)){
    const z=93000,path=edge.rawPoints.map(p=>p.map(x=>x*z));
    const {lane,bars}=platformLane(edge,edge.names[0],path,path,z,()=>true);
    const label=edge.a+"–"+edge.b;
    for(const [i,b] of bars.entries()){
      assert.ok(b.displayHalf>0,label);
      assert.deepEqual(lane.at(i?-1:0),[b.x,b.y],label);
    }
    let prev;
    for(let i=1;i<lane.length;i++){
      const v=lane[i].map((x,j)=>x-lane[i-1][j]),n=Math.hypot(...v);
      if(n<.1)continue;
      const dir=v.map(x=>x/n);
      if(prev && bars.some(b=>Math.hypot(b.x-lane[i][0],b.y-lane[i][1])<z*.005))
        assert.ok(dir[0]*prev[0]+dir[1]*prev[1]>.7,label);
      prev=dir;
    }
  }
});

test("DOT 회덕은 계룡·옥천 승강장에 양방향 운행 경로가 각각 연결된다",()=>{
  const edges=displayRails(tracks.traces,data.stations);
  stationApproaches(edges,data.stations);
  const rows=edges.filter(e=>e.b==="회덕"&&e.names.includes("충청선"));
  const table=new Map();
  for(const e of rows)indexGeographicTrace(table,e);
  for(const z of [22000,93000,170000]){
    const positions=[];
    for(const next of ["서대전","대전"]){
      const t={line:"충청선",s:["와동(대전)","회덕",next].map(n=>({n}))};
      const home=[];
      for(const other of ["와동(대전)",next])for(const pair of [[other,"회덕"],["회덕",other]]){
        const e=geographicTrackForTrip(table,t,...pair);
        assert.equal(platformKey(e,1),next==="서대전"?"회덕|서대전":"회덕");
        const path=e.rawPoints.map(p=>p.map(x=>x*z));
        const {lane,bars}=platformLane(e,"충청선",path,path,z,()=>true);
        assert.deepEqual(lane.at(-1),[bars[1].x,bars[1].y]);
        home.push(lane.at(-1));
      }
      for(const p of home)assert.deepEqual(p,home[0]);
      positions.push(home[0]);
    }
    assert.ok(positions[1][0]-positions[0][0]>z*.002);
  }
});

test("서청주 북측은 구성·북청주 공용 진입로를 따라가고 실제 분기선은 보존한다",()=>{
  const edges=displayRails(tracks.traces,data.stations);
  stationApproaches(edges,data.stations);
  const north=edges.filter(e=>e.b==="서청주" && ["구성","북청주"].includes(e.a));
  assert.equal(north.length,3);
  assert.equal(north.filter(e=>e.displayTwin).length,1);
  const paths=north.map(e=>{
    const path=e.rawPoints.map(p=>p.map(x=>x*93000));
    return platformLane(e,"충청선",path,path,93000,()=>true).lane.reverse();
  });
  // 역 중심의 중복 표본 수와 무관하게 공용 구간 600px의 실제 궤적을 비교한다.
  const at=(path,d)=>{
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],span=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(span>0 && d<=span)return a.map((x,k)=>x+(b[k]-x)*d/span);
      d-=span;
    }
    assert.fail("공용 진입로가 짧음");
  };
  for(const path of paths.slice(1))for(let d=0;d<=600;d+=10){
    const [x,y]=at(paths[0],d),[a,b]=at(path,d);
    assert.ok(Math.hypot(a-x,b-y)<.1,"공용 진입로 분리 "+d);
  }
  const pair={strictSource:true,a:"A",b:"B",names:["L"],gaps:[],matched:true};
  const separate=displayRails([1,-1].map(k=>({...pair,from:k>0?"A":"B",
    points:[[0,0],[.01,.002*k],[.02,0]]})),{A:{xy:[0,0]},B:{xy:[.02,0]}});
  assert.ok(separate.every(e=>!e.displayTwin));
});

test("이전 보간 3구간은 최신 게임 선형 양방향으로 운행 지도와 열차의 위치를 일치시킨다",()=>{
 if(!data.currentMetroSource?.legacyTimetableSha256)return;
 const records=tracks.traces.filter(e=>e.sourceProof?.directions.some(d=>d.legacySource));
 assert.equal(records.length,6);
 assert.equal(records.flatMap(e=>e.sourceProof.directions).length,8);
 const targets=[["안산안양선","국사봉","봉천"],["안산안양선","비산","서울대남부"],["경의중앙선","문산","임진강"]];
 const table=new Map();
 for(const e of records){
  indexGeographicTrace(table,e);
  assert.ok(e.matched&&e.verified&&e.strictSource);assert.deepEqual(e.gaps,[]);
  assert.ok(!e.approximation);assert.ok(e.sourceProof.directions.every(d=>d.timetableSourceSha256===data.currentMetroSource.legacyTimetableSha256));
 }
 for(const [line,a,b] of targets){
  for(const [from,to] of [[a,b],[b,a]]){
   const trips=db.byLine.get(line).filter(t=>t.s.some((s,i)=>s.n===from&&t.s[i+1]?.n===to));
   assert.ok(trips.length,line+" "+from);
   for(const trip of trips){
    const trace=geographicTrackForTrip(table,trip,from,to);
    assert.ok(trace?.sourceProof?.directions.some(d=>d.from===from&&d.to===to&&d.legacySource));assert.equal(trace.from,from);
    const points=trace.a===from?trace.points:trace.points.slice().reverse();
    assert.ok(mapTrainPoint(points,0,10,5,points[0]).every(Number.isFinite));
   }
  }
 }
});

test("legacy supplement rejects wrong adjacency and provenance before emitting geometry",async()=>{
 const {currentMetroSegments}=await import("../rail-infrastructure.mjs");
 const source={geoSha256:"a",timetableSha256:"b",legacyTimetableSha256:"f".repeat(64)};
 const row={family:"test",lineId:"1",from:"A",to:"B",a:"10",b:"20",fromIndex:0,toIndex:1,points:[[0,0],[.001,.001]],sourcePathIds:[0],
   geometrySourceSha256:"a",legacySource:true,timetableSourceSha256:source.legacyTimetableSha256,priorRawTrackIds:["1","2"],priorRawSourceSha256:"e".repeat(64),
   sourceSpans:[{sourcePathId:0,start:0,end:1,entryCell:[0,0],exitCell:[1000,1000]}],junctionProof:[]};
 const proof={source,families:["test"],segments:[row],legacyLineRouteIds:{test:[{lineId:"1",stationIds:["10","20"],stations:["A","B"]}]}};
 assert.equal(currentMetroSegments(proof).length,1);
 assert.throws(()=>currentMetroSegments({...proof,segments:[{...row,toIndex:2}]}),/legacy metro source adjacency/);
 assert.throws(()=>currentMetroSegments({...proof,segments:[{...row,timetableSourceSha256:"bad"}]}),/legacy metro source adjacency/);
 assert.throws(()=>currentMetroSegments({...proof,segments:[{...row,sourceSpans:[]}]}),/evidence missing/);
});
