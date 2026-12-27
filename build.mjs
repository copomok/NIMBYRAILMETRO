import { metroTraces } from "./metro-traces.mjs";
import { scenery } from "./scenery.mjs";
import { diagramRivers } from "./rivers.mjs";
import { matchMetroStops, metroShapes } from "./source-map.mjs";
import { diagram, diagramPaths, guideLayers } from "./layout.mjs";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const root = resolve(process.argv[2] || "../NIMBYRAILTABLE");
const read = (f) => fs.readFileSync(resolve(root, f), "utf8");
const context = vm.createContext({ console, setInterval: () => {} });
context.window = context;
const scripts = [
  ...read("index.html").matchAll(/<script[^>]+src="(data\/[\w.-]+\.js)/g),
].map((m) => m[1]);
if (!scripts.includes("data/nimbi_rail_notices.js"))
  throw Error("원본 로드 순서 확인 필요");
for (const f of scripts) {
  vm.runInContext(read(f), context, { filename: f });
  if (f === "data/nimbi_incident_plan.js") break;
}
const { lines, schedule, geo, db, platforms, notices } = vm.runInContext(
  "({lines:METRO_LINES,schedule:METRO_SCHED,geo:METRO_GEO,db:STATION_DB,platforms:METRO_PLATFORM_DIRECTIONS.lines,notices:NOTICES})",
  context,
);
vm.runInContext(read("data/nimbi_pax.js"), context);
const pax = vm.runInContext("STATION_PAX", context);
const events = [];
const source = context.NIMBI_INCIDENT;
if (source) {
  const { incident, rainShadow, rainPlan } = source;
  for (const e of [incident, rainShadow]) {
    if (!e) continue;
    const approved = rainPlan?.id === e.id && rainPlan.status === "operational";
    events.push({
      id: e.id,
      line: e.line,
      between: e.between,
      type: e.type,
      from: e.occurredAt,
      to: e.reopenedAt,
      status: approved
        ? "operational"
        : e === incident
          ? "operational"
          : "record",
    });
  }
}
// 원본 보정본의 일곡→광주 연결은 실제 운행에 없다. 본선 순서와 기존 역 좌표를 재사용한다.
const gwangju = lines.find((l) => l.name === "광주1호선");
if (gwangju?.loop && gwangju.stations.at(-1) === "일곡") {
  const seq = gwangju.stations;
  const coords = new Map(
    gwangju.routes.flatMap((r) => r.stations.map((n, i) => [n, r.xy[i]])),
  );
  if (seq.some((n) => !coords.has(n)))
    throw Error("광주1호선 안내도 좌표 확인 필요");
  Object.assign(gwangju, {
    loop: false,
    from: seq[0],
    to: seq.at(-1),
    n: seq.length,
    routes: [{ stations: [...seq], xy: seq.map((n) => coords.get(n)) }],
  });
}
const stations = {};
for (const l of lines) {
  const e = schedule[l.name];
  for (const n of new Set([
    ...l.routes.flatMap((r) => r.stations),
    ...l.stations,
    ...(e?.s || []),
  ])) {
    const d = db[n] || db[n + "역"];
    const s = (stations[n] ??= {
      lines: [],
      xy: d?.lon ? [d.lon, d.lat] : undefined,
      platforms: d?.platforms,
      pax: pax[n],
    });
    s.lines.push(l.name);
  }
  const g = geo[l.name];
  if (g?.m.length === l.stations.length)
    l.stations.forEach((n, i) => (stations[n].xy ??= g.m[i]));
}
const verified = matchMetroStops(
  lines,
  stations,
  JSON.parse(read("data/nimbi_ingame_line_routes.json")),
  context.NIMBI_LATEST_MAP,
);
// 간선 서비스의 등급 묶음과 통과역 판정은 원본과 공유한다.
vm.runInContext(read("js/shared/nimbi_rail_domain.js"), context);
for (const train of vm.runInContext("ALL_TRAINS", context)) {
  const brand = context.gc(train.grade);
  for (const stop of train.stops) {
    const station = stations[stop.s];
    if (!station || !(stop.arr || stop.dep) || context.isPassStop(train, stop.s))
      continue;
    // 간선 DB와 전철 계통의 실제 좌표가 다른 동명역은 연결하지 않는다.
    const record = db[stop.s] || db[stop.s + "역"];
    if (record?.lon && station.game &&
        (Math.abs(record.lon - station.game.xy[0]) > 1e-5 ||
         Math.abs(record.lat - station.game.xy[1]) > 1e-5)) continue;
    station.railStop = true;
    if (brand !== "KTX" && brand !== "SRT") continue;
    const brands = (station.highSpeed ??= []);
    if (!brands.includes(brand)) brands.push(brand);
    brands.sort();
  }
}
// 원본 승강장 자료에 지역 접미사가 빠진 경우 같은 노선의 양옆 역까지 대조한다.
const baseName = n => n?.replace(/\([^()]+\)$/, "");
for (const line of lines) {
  const raw = platforms[line.name];
  if (!raw) continue;
  const aliases = new Map();
  const stops = new Set(line.routes.flatMap(r => r.stations));
  for (const n of stops) {
    if (raw.platforms[n]) continue;
    const matches = Object.keys(raw.platforms).filter(k => baseName(k) === baseName(n));
    if (matches.length !== 1 || stops.has(matches[0])) continue;
    const key = matches[0];
    const adjacent = (s, i) => [s[i-1], s[i+1]].map(baseName).sort().join("|");
    const found = line.routes.some(({stations: s}) => s.some((v, i) =>
      n === v && i && i < s.length-1 && raw.platforms[key].some(({i:j}) =>
        adjacent(s, i) === adjacent(raw.route, j))));
    if (found) aliases.set(key, aliases.has(key) ? null : n);
  }
  for (const [key,n] of aliases) {
    if (!n) continue;
    raw.platforms[n] = raw.platforms[key];
    delete raw.platforms[key];
    raw.route = raw.route.map(v => v === key ? n : v);
  }
}
// 원본 회귀 테스트와 같은 방식으로 빌드 시 승강장 계산 함수만 사용한다.
// 브라우저에는 편성별 중간 데이터 없이 승강장·노선·방면만 전달한다.
const rail = read("js/nimbi_rail.js");
context._isTrainStn = n => !!stations[n]?.railStop;
for (const [from, to] of [
  ["function _metroLineColor", "function _metroBoardSectionContains"],
  ["function _metroBoardPlatforms", "function _metroDirEntries"],
  ["let _metroXYCache", "function _metroSharedDirGroups"],
  ["function _metroPlatformOccurrence", "function _metroPlatformUses"],
  ["function _metroServicePath", "function _metroPlatformGuideHTML"],
]) {
  const start = rail.indexOf(from), end = rail.indexOf("\n" + to, start);
  if (start < 0 || end <= start) throw Error("승강장 계산 함수 확인 필요 " + from);
  vm.runInContext(rail.slice(start, end), context);
}
for (const [n, s] of Object.entries(stations)) {
  const guide = {};
  for (const row of context._metroPlatformGuideRows(n)) {
    if (!s.lines.includes(row.line)) continue;
    const via = context._metroDirectionLandmarks(n, row).map(p => p.name);
    if (!via.length && !row.terminating) continue;
    (guide[row.platform] ??= []).push({ line: row.line, via });
  }
  // 지선 등에서 방면 자료가 빠져도 승강장 DB가 명시한 노선은 보존한다.
  for (const line of s.lines) {
    if (Object.values(guide).some(rows => rows.some(r => r.line === line))) continue;
    for (const number of context._metroBoardPlatforms(n, line))
      (guide[number] ??= []).push({ line, via: null });
  }
  if (Object.keys(guide).length) s.metroGuide = guide;
}
// 좌표가 바뀌면 기존 주소를 재사용하지 않는다.
const districts = JSON.parse(fs.readFileSync("districts.json", "utf8"));
for (const s of Object.values(stations))
  s.address = districts[(s.game?.xy ?? s.xy)?.join(",")];
// Railrink가 관리하는 선로망. 단독 빌드에는 같은 모듈의 동기화된 사본을 쓴다.
const latestMap=context.NIMBI_LATEST_MAP, mainline=context.NIMBI_MAINLINE_MAP;
if (!mainline || mainline.source.sourceVersion!==latestMap.source.sha256)
  throw Error("선로 저장본 버전 불일치");
const modulePath=resolve(process.env.RAILRINK_ROOT || "../Railrink","js/rail-infrastructure.js");
const snapshot=resolve("rail-infrastructure.mjs");
if (process.env.RAILRINK_ROOT && !fs.existsSync(modulePath)) throw Error("Railrink 모듈 없음");
if (fs.existsSync(modulePath)) fs.copyFileSync(modulePath,snapshot);
const {railLayers,railCorridors,stationTrackLimit,stationTrackProjection,createRailDisplayLayer,railDisplayStroke}=await import(snapshot);
const raw=latestMap.tracks.filter(p=>Array.isArray(p)&&p.length>1);
const {routingGeometry,renderGeometry:geometry}=railLayers(raw,mainline);
const grid = diagram(lines);
const { layout, rivers, scenery: landscape } = guideLayers(
  grid, diagramRivers(grid), scenery(grid, stations, lines),
);
const mapSource = latestMap.source.sha256;
const shapes = metroShapes(routingGeometry, stations, verified);
const traces = metroTraces(routingGeometry, stations, lines, verified, shapes, railCorridors(raw), mapSource);
for(const edge of traces){
  if(!edge.matched)continue;
  const last=edge.points.length-1;
  const anchors=[edge.a,edge.b].map((name,end)=>{
    const station=stations[name],limit=stationTrackLimit(name,Object.keys(station?.metroGuide||{}).length);
    if(!limit)return null;
    const gap=edge.gaps.find(([a,b])=>end?b===last:a===0);
    if(!gap)return null;
    const entry=gap[end?0:1],adjacent=entry+(end?-1:1);
    if(!edge.points[adjacent])return null;
    return stationTrackProjection(edge.points[end?last:0],edge.points[entry],edge.points[adjacent],limit)?.point??null;
  });
  if(anchors.some(Boolean))edge.stationTrackAnchors=anchors;
}
const display = createRailDisplayLayer({mergeParallel:false});
for(const edge of traces){
  if(!edge.matched)continue;
  const family=[edge.a,edge.b].sort().join("|");
  let start=0;
  for(const [left,right] of edge.gaps||[]){
    display.add(edge.points.slice(start,left+1),{family});
    start=right;
  }
  display.add(edge.points.slice(start),{family});
}
const displayGeometry=railDisplayStroke(display.paths);
fs.writeFileSync("tracks.json", JSON.stringify({ mapSource, geometry, traces, displayGeometry }));
const version = execFileSync(
  "git",
  ["-C", root, "rev-parse", "--short", "HEAD"],
  { encoding: "utf8" },
).trim();
const updated = new Date().toISOString();
fs.writeFileSync("services.json", JSON.stringify({ version, schedule }));
fs.writeFileSync(
  "network.json",
  JSON.stringify({
    version,
    updated,
    layout,
    rivers,
    scenery: landscape,
    paths: diagramPaths(lines, layout),
    mapSource,
    stations,
    events,
    lines,
    platforms,
    notices: notices
      .filter((n) => n.cat !== "update")
      .reverse()
      .slice(0, 30),
  }),
);
console.log(
  version,
  lines.length,
  Object.keys(stations).length,
  Object.values(stations).filter((s) => !s.xy).length,
);
// 데이터 또는 앱이 바뀌면 브라우저가 새 오프라인 묶음을 설치하도록 한다.
const { createHash } = await import("node:crypto");
const hash = createHash("sha256");
for (const file of [
  "network.json",
  "tracks.json",
  "basemap.json",
  "services.json",
  "index.html",
  "app.js",
  "core.mjs",
  "worker.mjs",
  "route.mjs",
  "geometry.mjs",
  "style.css",
  "ktx.png",
  "srt.png",
  "manifest.json",
  "192.png",
  "512.png",
])
  hash.update(fs.readFileSync(file));
fs.writeFileSync(
  "sw.js",
  fs
    .readFileSync("sw.template.js", "utf8")
    .replace(/\n\/\/ build: .*/g, "")
    .trimEnd() +
    "\n// build: " +
    hash.digest("hex") +
    "\n",
);
