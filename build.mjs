import { metroTraces, bridge } from "./metro-traces.mjs";
import { scenery } from "./scenery.mjs";
import { diagramRivers } from "./rivers.mjs";
import { matchMetroStops, metroShapes } from "./source-map.mjs";
import { alignExtensions, diagram, diagramPaths, guideLayers,guidePoint } from "./layout.mjs";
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
let priorMetro=null;
for (const f of scripts) {
  if(f==="data/nimbi_metro_20270101_update.js")priorMetro=JSON.parse(vm.runInContext("JSON.stringify({lines:METRO_LINES,schedule:METRO_SCHED,geo:METRO_GEO,db:STATION_DB})",context));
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
function correctGwangju(lines){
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
}
correctGwangju(lines);
function mapStations({lines,schedule,geo,db}){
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
return stations;
}
const stations=mapStations({lines,schedule,geo,db});
const legacyLineExport=JSON.parse(read("data/nimbi_ingame_line_routes.json"));
const verified=matchMetroStops(lines,stations,legacyLineExport,context.NIMBI_LATEST_MAP);
const currentGeo=context.NIMBI_CURRENT_GEO_MAP,currentProof=context.NIMBI_CURRENT_METRO_GEOMETRY,currentRevision=context.NIMBI_METRO_JANUARY_REVISION;
for(const [family,sha] of Object.entries(currentProof?.source?.timetableOverrides||{}))if(currentRevision?.sourceOverrides?.[family]?.sha256!==sha)throw Error("신규 전철 노선별 시간표 원본 불일치 "+family);
if(currentProof){
 if(!currentGeo||!currentRevision||currentProof.source.geoSha256!==currentGeo.source.sha256||currentProof.source.timetableSha256!==currentRevision.source.sha256)throw Error('신규 전철 선로/시간표 원본 불일치');
 const ids=new Map(currentGeo.stations.map(s=>[s.id,s]));
 for(const [name,id] of Object.entries(currentRevision.stationIds)){
  const s=stations[name],point=ids.get(id);
  if(!s||!point||!s.xy||Math.abs(s.xy[0]-point.lon)>1e-5||Math.abs(s.xy[1]-point.lat)>1e-5)throw Error('신규 전철 역 ID/위치 불일치 '+name);
  const matched=Object.entries(currentRevision.lineRouteIds).filter(([,rows])=>rows.some(r=>r.stationIds.includes(id))).map(([line])=>line).filter(line=>s.lines.includes(line));
  if(!matched.length)continue;
  s.game={xy:[point.lon,point.lat],lines:[...new Set([...(s.game?.lines||[]),...matched])],id,source:currentGeo.source.sha256};
 }
}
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
const {railLayers,railCorridors,stationTrackLimit,stationTrackProjection,createRailDisplayLayer,railDisplayStroke,currentMetroSegments,draftMetroSegments}=await import(snapshot);
const raw=latestMap.tracks.filter(p=>Array.isArray(p)&&p.length>1);
const draftProof=context.NIMBI_METRO_DRAFT_GEOMETRY;
const validDraftSegments=draftMetroSegments(draftProof,currentGeo);
const {routingGeometry,renderGeometry:geometry}=railLayers(raw,mainline,currentProof,draftProof);
const grid = diagram(lines);
let { layout, rivers, scenery: landscape } = guideLayers(
  grid, diagramRivers(grid), scenery(grid, stations, lines),
);
// Extension changes the schematic optimiser's local placement. Keep the legacy
// 문의 marker on the north bank of the schematic Geumgang (not geographic data).
if(currentProof?.families.includes("청주선")&&JSON.stringify(layout.문의)==="[471,639]"&&!Object.values(layout).some(p=>JSON.stringify(p)==="[473,636]"))layout.문의=[473,636];
// Preserve the established schematic for all existing stations and physical landmarks.
// New stations are placed near their new schematic location without collisions or water.
if(currentProof?.strictFamilies?.length&&priorMetro){
 const oldLines=priorMetro.lines.map(l=>["청주선","인천종단선"].includes(l.name)?lines.find(n=>n.name===l.name):l);
 correctGwangju(oldLines);
 const oldGrid=diagram(oldLines),oldStations=mapStations({ ...priorMetro,lines:oldLines });
 const old=guideLayers(oldGrid,diagramRivers(oldGrid),scenery(oldGrid,{...oldStations,...stations},oldLines));
 if(JSON.stringify(old.layout.문의)==="[471,639]")old.layout.문의=[473,636];
 const next={};
 for(const n of Object.keys(layout))if(old.layout[n])next[n]=old.layout[n];
 const clear=(p)=>{
  if(Object.values(next).some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<4))return false;
  let water=false;
  for(const ring of [old.scenery.coast,...old.scenery.islands])for(let i=0;i<ring.length;i++){
   const [a,b]=ring[i],[c,e]=ring.at(i-1);if((p[1]>b)!==(p[1]>e)&&p[0]<a+(c-a)*(p[1]-b)/(e-b))water=!water;
  }
  if(water)return false;
  for(const r of old.rivers)for(let i=1;i<r.points.length;i++){
   const [x,y]=r.points[i-1],dx=r.points[i][0]-x,dy=r.points[i][1]-y,t=Math.max(0,Math.min(1,((p[0]-x)*dx+(p[1]-y)*dy)/(dx*dx+dy*dy)));
   if(Math.hypot(p[0]-x-t*dx,p[1]-y-t*dy)<1.4)return false;
  }
  return true;
 };
 for(const [n,base] of Object.entries(layout))if(!next[n]){
  const candidates=[];for(let x=-20;x<=20;x++)for(let y=-20;y<=20;y++)candidates.push([base[0]+x,base[1]+y]);
  candidates.sort((a,b)=>Math.hypot(a[0]-base[0],a[1]-base[1])-Math.hypot(b[0]-base[0],b[1]-base[1]));
  const p=candidates.find(clear);if(!p)throw Error('신규 노선도 역 배치 '+n);next[n]=p;
 }
 // Reduce turns introduced by new branches without moving unrelated legacy nodes.
 const triples=lines.flatMap(l=>l.routes.flatMap(r=>r.stations.slice(2).map((c,i)=>[r.stations[i],r.stations[i+1],c])));
 const newNodes=Object.keys(next).filter(n=>!old.layout[n]);
 for(let pass=0;pass<5;pass++)for(const n of newNodes){
  const original=next[n],local=triples.filter(t=>t.includes(n));
  if(!local.length)continue;
  const cost=p=>{
   next[n]=p;let score=.08*Math.hypot(p[0]-layout[n][0],p[1]-layout[n][1]);
   for(const [a,b,c] of local){
    const A=next[a],B=next[b],C=next[c],dx=B[0]-A[0],dy=B[1]-A[1],ex=C[0]-B[0],ey=C[1]-B[1];
    const ca=(dx*ex+dy*ey)/(Math.hypot(dx,dy)*Math.hypot(ex,ey)||1);
    score+=(ca<.5-1e-8?30:0)+2*(1-ca);
    for(const [u,v] of [[dx,dy],[ex,ey]]){const d=Math.min(Math.abs(u),Math.abs(v)),a=Math.abs(Math.abs(u)-Math.abs(v));score+=(!u||!v||Math.abs(u)===Math.abs(v)?0:.6)+.08*Math.hypot(u,v)+(d&&a&&(d===1||a===1)?25:0);}
   }
   delete next[n];return score;
  };
  delete next[n];let best=original,bestCost=cost(original);
  for(let dx=-8;dx<=8;dx++)for(let dy=-8;dy<=8;dy++){
   const p=[original[0]+dx,original[1]+dy];if(!clear(p))continue;
   const c=cost(p);if(c<bestCost){best=p;bestCost=c;}
  }
  next[n]=best;
 }
 layout=next;rivers=old.rivers;landscape=old.scenery;
 alignExtensions(layout);
}
const mapSource = latestMap.source.sha256;
const fresh=currentMetroSegments(currentProof,currentGeo,currentRevision);
const key=(line,a,b)=>JSON.stringify([line,...[a,b].sort()]);
const strict=new Set(currentProof?.strictFamilies||[]);
let traces;
if(fresh.length&&priorMetro){
 // Compute unchanged geometry from the legacy route/coordinate snapshot, not
 // from a recalculated graph containing the new stations. Reanchor only the
 // local display ends at shared stations whose exact coordinate was updated.
 correctGwangju(priorMetro.lines);
 const legacyStations=mapStations(priorMetro);
 const legacyVerified=matchMetroStops(priorMetro.lines,legacyStations,legacyLineExport,latestMap);
 traces=metroTraces(routingGeometry,legacyStations,priorMetro.lines,legacyVerified,metroShapes(routingGeometry,legacyStations,legacyVerified),railCorridors(raw),mapSource);
 const pairs=new Set(lines.flatMap(line=>line.routes.flatMap(({stations:s})=>s.slice(1).flatMap((n,i)=>n!==s[i]?[key(line.name,s[i],n)]:[]))));
 for(const s of fresh.filter(r=>r.legacySource))if(!pairs.has(key(s.family,s.from,s.to)))throw Error("Legacy source path is not a current scheduled adjacency");
 const selected=new Set(fresh.map(s=>key(s.family,s.from,s.to)));
 for(const row of currentProof.pending||[]){
  const r=currentRevision.lineRouteIds[row.family]?.find(r=>r.lineId===row.lineId&&r.stationIds.includes(row.a)&&r.stationIds.includes(row.b));
  if(r)selected.add(key(row.family,r.stations[r.stationIds.indexOf(row.a)],r.stations[r.stationIds.indexOf(row.b)]));
 }
 traces=traces.map(edge=>({...edge,names:edge.names.filter(line=>pairs.has(key(line,edge.a,edge.b))&&!selected.has(key(line,edge.a,edge.b)))})).filter(edge=>edge.names.length);
 const xy=n=>stations[n].game?.xy??stations[n].xy;
 for(const edge of traces){
  const a=xy(edge.a),b=xy(edge.b);
  if(JSON.stringify(a)!==JSON.stringify(edge.points[0])){
   if(edge.gaps.some(([i])=>i===0))edge.points[0]=a;
   else{const stub=[a,...bridge(a,edge.points[0],null,edge.points[1])];const shift=stub.length-1;edge.points=[...stub,...edge.points.slice(1)];edge.gaps=[[0,shift],...edge.gaps.map(([i,j])=>[i+shift,j+shift])];}
  }
  if(JSON.stringify(b)!==JSON.stringify(edge.points.at(-1))){
   const last=edge.points.length-1;
   if(edge.gaps.some(([,j])=>j===last))edge.points[last]=b;
   else{edge.points.push(...bridge(edge.points[last],b,edge.points[last-1],null));edge.gaps.push([last,edge.points.length-1]);}
  }
 }
}else traces=metroTraces(routingGeometry,stations,lines,verified,metroShapes(routingGeometry,stations,verified),railCorridors(raw),mapSource);
if(fresh.length){
 for(const record of fresh){
  const {family,from,to}=record, [a,b]=[from,to].sort();
  const source=from===a?record.points:[...record.points].reverse();
  const start=stations[a].game?.xy??stations[a].xy,end=stations[b].game?.xy??stations[b].xy;
  const exact=strict.has(family)||record.legacySource===true;
  const points=exact?[...source]:[start],gaps=[];
  // The route is exact; ONLY local station marker offsets are visual gaps, not graph links.
  if(!exact&&JSON.stringify(start)!==JSON.stringify(source[0])){points.push(...bridge(start,source[0],null,source[1]));gaps.push([0,points.length-1]);}
  if(!exact)points.push(...source.slice(1));
  if(!exact&&JSON.stringify(end)!==JSON.stringify(source.at(-1))){const i=points.length-1;points.push(...bridge(points[i],end,points[i-1],null));gaps.push([i,points.length-1]);}
  const directionProof={from,to,legacySource:record.legacySource||undefined,stationIds:[record.a,record.b],expectedLegMetres:record.expectedLegMetres,actualMetres:record.lengthMetres,timetableSourceSha256:record.timetableSourceSha256,rawEndpointClippingProof:record.rawEndpointClippingProof,lineId:record.routeVariant||record.legacySource?record.lineId:undefined,routeVariant:record.routeVariant,sourceSpans:record.sourceSpans,junctionProof:record.junctionProof,...(record.priorRawTrackIds?{priorRawSourceSha256:record.priorRawSourceSha256,priorRawTrackIds:record.priorRawTrackIds,verification:record.verification,sourcePolylineMaxDeviationMetres:record.sourcePolylineMaxDeviationMetres}:null)};
  const same=traces.find(edge=>edge.sourceProof&&edge.a===a&&edge.b===b&&edge.names.includes(family)&&edge.routeVariant===record.routeVariant&&JSON.stringify(edge.points)===JSON.stringify(points));
  if(same){if(same.from!==from)delete same.from;same.sourceProof.directions.push(directionProof);continue;}
  traces.push({a,b,names:[family],from,routeVariant:record.routeVariant,points,gaps,matched:true,verified:1,stationTrackAnchors:exact?[source[0],source.at(-1)]:[JSON.stringify(start)!==JSON.stringify(source[0])?source[0]:null,JSON.stringify(end)!==JSON.stringify(source.at(-1))?source.at(-1):null],strictSource:exact||undefined,sourceProof:{geoSha256:record.geometrySourceSha256,sourcePathIds:record.sourcePathIds,lineId:record.lineId,directions:[directionProof]}});
 }
}
for(const edge of traces){
  if(!edge.matched)continue;
  if(edge.sourceProof)continue;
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
// If a published scheduled adjacency has no complete proof in either direction,
// the geographic map intentionally has no coloured route/position for that pair.
const geographicPending=[];
for(const line of lines.filter(l=>strict.has(l.name))){
 const keys=new Set();
 for(const route of line.routes)for(let i=1;i<route.stations.length;i++){
  const [a,b]=[route.stations[i-1],route.stations[i]].sort(),k=key(line.name,a,b);
  if(a===b||keys.has(k))continue;keys.add(k);
  const edges=traces.filter(e=>e.a===a&&e.b===b&&e.names.includes(line.name));
  const has=n=>edges.some(e=>!e.from||e.from===n);
  if(!has(a)||!has(b))geographicPending.push({line:line.name,a,b,reason:"선형 확인 중"});
 }
}
const pendingKeys=new Set(geographicPending.map(e=>key(e.line,e.a,e.b)));
traces=traces.map(e=>({...e,names:e.names.filter(n=>!pendingKeys.has(key(n,e.a,e.b)))})).filter(e=>e.names.length);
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
fs.writeFileSync("tracks.json", JSON.stringify({ mapSource, currentMetroSource:currentProof?.source,draftMetroSource:draftProof?.source, geographicPending, geometry, traces, displayGeometry }));
// Unopened routes are a separate display layer. They never enter METRO_LINES,
// METRO_SCHED, station service DB, route search, or train movement calculations.
const draftLines=[];
for(const draft of context.NIMBI_METRO_DRAFT_LINES||[]){
 const {name,stations:names,stationIds:ids,geo:coords,xy:schematic}=draft;
 if(draft.active!==false||lines.some(l=>l.name===name)||schedule[name]||names.length!==ids.length||names.length!==coords.length||names.length!==schematic.length)throw Error('Invalid inactive metro route '+name);
 const byId=new Map(currentGeo.stations.map(s=>[s.id,s])),draftLayout={};
 const base=schematic.map(guidePoint);
 const sharedFor=(n,i)=>{const s=stations[n],g=coords[i],activeXY=s?.game?.xy??s?.xy;return !!(s&&(s.game?.id===ids[i]||(!s.game?.id&&activeXY&&Math.hypot((activeXY[0]-g[0])*88000,(activeXY[1]-g[1])*111000)<10))&&layout[n]);};
 const anchors=names.flatMap((n,i)=>sharedFor(n,i)?[{i,delta:layout[n].map((v,k)=>v-base[i][k])}]:[]);
 const stationRows=names.map((n,i)=>{
  const source=byId.get(ids[i]),g=coords[i];
  if(!source||Math.abs(g[0]-source.lon)>1e-5||Math.abs(g[1]-source.lat)>1e-5)throw Error('Draft station source identity mismatch '+n);
  const shared=sharedFor(n,i),prev=anchors.filter(a=>a.i<i).at(-1),next=anchors.find(a=>a.i>i);
  const delta=prev&&next?prev.delta.map((v,k)=>v+(next.delta[k]-v)*(i-prev.i)/(next.i-prev.i)):prev?prev.delta.map(v=>v*Math.max(0,1-(i-prev.i)/12)):next?next.delta.map(v=>v*Math.max(0,1-(next.i-i)/12)):[0,0];
  const ideal=shared?layout[n]:base[i].map((v,k)=>Math.round(v+delta[k]));
  let point=ideal;
  if(!shared){
   const occupied=[...Object.values(layout),...Object.values(draftLayout)];
   const options=[];for(let x=-20;x<=20;x++)for(let y=-20;y<=20;y++)options.push([ideal[0]+x,ideal[1]+y]);
   options.sort((a,b)=>Math.hypot(a[0]-ideal[0],a[1]-ideal[1])-Math.hypot(b[0]-ideal[0],b[1]-ideal[1]));
   point=options.find(p=>occupied.every(q=>Math.hypot(p[0]-q[0],p[1]-q[1])>=4))??ideal;
  }
  draftLayout[n]=point;
  return {name:n,stationName:draft.stationNames?.[i]??n,id:ids[i],geo:g,layout:point,sharedActive:!!shared};
 });
 // Keep the inactive schematic coherent without moving existing active interchange markers.
 for(let pass=0;pass<4;pass++)for(let i=0;i<stationRows.length;i++){
  const s=stationRows[i];if(s.sharedActive)continue;
  const original=draftLayout[s.name],neighbor=[stationRows[i-1],stationRows[i+1]].filter(Boolean).map(r=>draftLayout[r.name]);
  const cost=p=>neighbor.reduce((sum,q)=>{const x=Math.abs(p[0]-q[0]),y=Math.abs(p[1]-q[1]),d=Math.min(x,y),r=Math.abs(x-y);return sum+(d&&r&&(d===1||r===1)?25:0)+.03*Math.hypot(x,y);},.4*Math.hypot(p[0]-original[0],p[1]-original[1]));
  const occupied=[...Object.values(layout),...Object.entries(draftLayout).filter(([n])=>n!==s.name).map(([,p])=>p)];
  let best=original,bestCost=cost(original);
  for(let dx=-3;dx<=3;dx++)for(let dy=-3;dy<=3;dy++){
   const p=[original[0]+dx,original[1]+dy];if(occupied.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<4))continue;
   const v=cost(p);if(v<bestCost){best=p;bestCost=v;}
  }
  draftLayout[s.name]=s.layout=best;
 }
 const fakeLine={name,routes:[{stations:names,xy:names.map(n=>draftLayout[n])}]};
 const schematicPaths=diagramPaths([fakeLine],draftLayout),geoPaths=[];
 const proof=draftProof;
 if(proof?.source?.timetableSha256!==draft.source?.sha256)throw Error('종료되지 않은 노선의 게임 정의 원본 불일치 '+name);
 const proofRows=validDraftSegments.filter(r=>String(r.lineId??r.sourceLineId)===String(draft.sourceLineId));
 const keyset=new Set();
 for(const r of proofRows){
  const a=String(r.aID??r.a),b=String(r.bID??r.b),i=ids.indexOf(a),j=ids.indexOf(b);
  if(i<0||j<0||Math.abs(i-j)!==1||r.points.length<2||!r.sourcePathIds?.length)throw Error('Draft proof is not a defined adjacent route');
  const key=[a,b].sort().join('|');if(keyset.has(key))continue;
  // The shared Railrink validator above already verifies exact source spans and cells.
  keyset.add(key);geoPaths.push({a:stationRows[i].name,b:stationRows[j].name,points:r.points,sourcePathIds:r.sourcePathIds});
 }
 const geoPending=ids.slice(1).flatMap((id,i)=>keyset.has([id,ids[i]].sort().join('|'))?[]:[{a:names[i],b:names[i+1]}]);
 draftLines.push({name,region:draft.region,color:draft.color,sourceLineId:draft.sourceLineId,active:false,status:'미운행',source:draft.source,geometrySource:proof?.source,stations:stationRows,schematicPaths,geoPaths,geoPending});
}
const version = execFileSync(
  "git",
  ["-C", root, "rev-parse", "--short", "HEAD"],
  { encoding: "utf8" },
).trim();
const updated = new Date().toISOString();
const paths=diagramPaths(lines,layout);
// A direct unobstructed octilinear segment does not need an artificial detour.
if(strict.size)for(const [k,p] of Object.entries(paths)){
 if(p.length<3)continue;const [x,y]=p[0],[u,v]=p.at(-1);
 if(x!==u&&y!==v&&Math.abs(x-u)!==Math.abs(y-v))continue;
 const obstacle=Object.values(layout).some(([a,b])=>(a-x)*(v-y)===(b-y)*(u-x)&&(a-x)*(a-u)+(b-y)*(b-v)<0);
 if(!obstacle)paths[k]=[p[0],p.at(-1)];
}

fs.writeFileSync("services.json", JSON.stringify({ version, schedule }));
fs.writeFileSync(
  "network.json",
  JSON.stringify({
    version,
    updated,
    layout,
    rivers,
    scenery: landscape,
    paths,
    mapSource,
    currentMetroSource:currentProof?.source,
    geographicPending,
    draftLines,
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
