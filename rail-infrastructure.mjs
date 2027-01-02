// A supplemental current metro route has independent paired GeoJSON and timetable
// provenance. It is NOT merged into the legacy intercity operational topology.
// Current source export uses a six-decimal coordinate grid. Multi-feature
// geometry is only accepted when contiguous spans share the SAME exported cell.
// It is a physical display overlay, never a routing graph edge.
function validateCurrentMetroSpans(segment,geo,draft=false){
 const {points,sourcePathIds,sourceSpans,priorRawTrackIds,priorRawSourceSha256,junctionProof}=segment;
 if(!Array.isArray(sourceSpans)||sourceSpans.length!==sourcePathIds.length||
    (!draft&&(!Array.isArray(priorRawTrackIds)||priorRawTrackIds.length<2||!/^[0-9a-f]{64}$/.test(priorRawSourceSha256||'')))||
    !Array.isArray(junctionProof)||junctionProof.length!==sourceSpans.length-1)throw Error('Current metro multi-source evidence missing');
 const cell=p=>p.map(x=>Math.round(x*1e6));
 const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===2&&b.length===2&&a.every((v,i)=>v===b[i]);
 const distance=(p,a,b)=>{
  const x=(p[0]-a[0])*88000,y=(p[1]-a[1])*111000,dx=(b[0]-a[0])*88000,dy=(b[1]-a[1])*111000;
  const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-t*dx,y-t*dy);
 };
 let end=0;
 for(let i=0;i<sourceSpans.length;i++){
  const span=sourceSpans[i];
  if(!Number.isInteger(span.sourcePathId)||span.sourcePathId!==sourcePathIds[i]||span.start!==end||!Number.isInteger(span.end)||span.end<=span.start||span.end>=points.length||
     !same(cell(points[span.start]),span.entryCell)||!same(cell(points[span.end]),span.exitCell))throw Error('Invalid current metro source span');
  if(i){
   const prev=sourceSpans[i-1],proof=junctionProof[i-1];
   if(!same(prev.exitCell,span.entryCell)||!same(proof.cell,span.entryCell)||proof.fromPathId!==prev.sourcePathId||proof.toPathId!==span.sourcePathId||
      (!draft&&(!Array.isArray(proof.rawTrackIds)||proof.rawTrackIds.length<2||!proof.rawTrackIds.every(id=>priorRawTrackIds.includes(id))||!proof.rawTrackIds.slice(1).every((id,j)=>Math.abs(priorRawTrackIds.indexOf(id)-priorRawTrackIds.indexOf(proof.rawTrackIds[j]))===1)))||
      (draft&&(!(proof.projectionDiscrepancyMetres>=0&&proof.projectionDiscrepancyMetres<=.1)||!(proof.turnAngleDeg>=0&&proof.turnAngleDeg<=3))))throw Error('Unproven current metro feature junction');
  }
  if(geo){
   const source=geo.tracks[span.sourcePathId];
   if(!Array.isArray(source)||source.length<2)throw Error('Current metro source path missing');
   for(let j=span.start;j<=span.end;j++){
    const p=points[j];let best=Infinity;
    for(let k=1;k<source.length;k++)best=Math.min(best,distance(p,source[k-1],source[k]));
    if(best>2)throw Error('Current metro source path offset exceeds source simplification');
   }
  }
  end=span.end;
 }
 if(end!==points.length-1)throw Error('Incomplete current metro source spans');
}
export function currentMetroSegments(proof,geo=null,revision=null) {
 if(!proof)return [];
 const {source,segments,families}=proof;
 if(!source?.geoSha256||!source?.timetableSha256||!Array.isArray(segments)||!Array.isArray(families))throw Error('Current metro geometry provenance missing');
 if(geo&&source.geoSha256!==geo.source.sha256)throw Error('Current metro geometry source mismatch');
 if(revision&&source.timetableSha256!==revision.source.sha256)throw Error('Current metro timetable source mismatch');
 return segments.map(segment=>{
  const {family,lineId,a,b,points,sourcePathIds,geometrySourceSha256}=segment;
  if(!families.includes(family)||geometrySourceSha256!==source.geoSha256||!Array.isArray(points)||points.length<2||!Array.isArray(sourcePathIds)||!sourcePathIds.length||!sourcePathIds.every(id=>Number.isInteger(id)&&id>=0)||!points.every(p=>p.length===2&&p.every(Number.isFinite)))throw Error('Invalid current metro geometry record');
  if(sourcePathIds.length>1||segment.legacySource===true)validateCurrentMetroSpans(segment,geo);
  // Older unchanged services use the same current geographic source but are not
  // members of January's timetable overlay. Validate their separately attested
  // source route identity and exact directed adjacency without changing schedules.
  if(segment.legacySource===true){
   const route=proof.legacyLineRouteIds?.[family]?.find(r=>String(r.lineId)===lineId);
   const i=segment.fromIndex,j=segment.toIndex;
   if(!route||!Number.isInteger(i)||j!==i+1||route.stationIds[i]!==a||route.stationIds[j]!==b||
      route.stations[i]!==segment.from||route.stations[j]!==segment.to||
      !/^[0-9a-f]{64}$/.test(source.legacyTimetableSha256||'')||segment.timetableSourceSha256!==source.legacyTimetableSha256)throw Error('Unproven legacy metro source adjacency');
   return segment;
  }
  if(revision){
   const route=revision.lineRouteIds[family]?.find(r=>String(r.lineId)===lineId&&r.stationIds.some((id,i)=>id===a&&r.stationIds[i+1]===b||id===b&&r.stationIds[i+1]===a));
   if(!route)throw Error('Current metro geometry is not an active adjacent route');
   return {...segment,from:route.stations[route.stationIds.indexOf(a)],to:route.stations[route.stationIds.indexOf(b)]};
  }
  return segment;
 });
}

// Draft rail is map-only: current source spans, no operating route or platform claim.
export function draftMetroSegments(proof,geo=null){
 if(!proof)return [];
 if(!proof.source?.geoSha256||!proof.source?.timetableSha256||!Array.isArray(proof.segments))throw Error('Draft metro source provenance missing');
 if(geo&&proof.source.geoSha256!==geo.source.sha256)throw Error('Draft metro source mismatch');
 for(const s of proof.segments){
  if(s.active!==false||!Array.isArray(s.points)||s.points.length<2||!s.points.every(p=>p.length===2&&p.every(Number.isFinite))||!Array.isArray(s.sourcePathIds)||!s.sourcePathIds.length||!s.sourcePathIds.every(id=>Number.isInteger(id)&&id>=0))throw Error('Invalid inactive metro geometry');
  validateCurrentMetroSpans(s,geo,true);
 }
 return proof.segments;
}

// Both maps consume the same physical layers. Display repairs never become routing edges.
export function railLayers(geometry,mainline,currentMetro=null,draftMetro=null) {
  const paths=rows=>(rows||[]).map(r=>r.geometry).filter(p=>Array.isArray(p)&&p.length>1);
  const topologyGeometry=paths(mainline?.topologyLinks);
  const recoveredDisplayGeometry=paths(mainline?.recoveredDisplayTracks);
  const routingGeometry=topologyGeometry.length ? geometry.concat(topologyGeometry) : geometry;
  const renderGeometry=recoveredDisplayGeometry.length ? routingGeometry.concat(recoveredDisplayGeometry) : routingGeometry;
  const metroSegments=currentMetroSegments(currentMetro);
  const metroGeometry=metroSegments.map(segment=>segment.points);
  // Keep full, shared source tracks available to station and metro maps. The
  // intercity-only overview need not add a second dense trace for older local
  // metro corridors already represented in the raw map.
  const localMetroDisplayGeometry=metroSegments.filter(segment=>segment.legacySource===true).map(segment=>segment.points);
  const draftMetroGeometry=draftMetroSegments(draftMetro).map(segment=>segment.points);
  return {geometry,topologyGeometry,recoveredDisplayGeometry,routingGeometry,metroGeometry,localMetroDisplayGeometry,draftMetroGeometry,renderGeometry:renderGeometry.concat(metroGeometry,draftMetroGeometry)};
}

// Use source coordinates, not indices in the save. These are physical tracks, independent of services.
export function junctionTracks(geometry) {
  const keys={
    cheonanMetroNorth:[127.155274,36.848141,127.157397,36.820619],
    cheonanWest:[127.145547,36.809864,127.157307,36.820531],
    cheonanEast:[127.146385,36.806714,127.148749,36.817687],
    cheonanSouth:[127.145547,36.809864,127.142233,36.804048],
    yeongdeungpo:[126.888584,37.466472,126.95606,37.521843],
    noryangjinNorth:[126.920866,37.514218,126.904741,37.513982],

    hangangBridge:[126.935464,37.514385,126.948626,37.515646],
    mokdongWest:[126.869044,37.530439,126.898746,37.527312],
    mokdong:[126.880669,37.531844,126.91667,37.514664],
    northBridge:[126.951706,37.512628,126.923473,37.514272],
    seoul:[126.921473,37.514984,126.971357,37.558158],
    seoulWest:[126.883305,37.447686,126.969993,37.5332],
    yongsanCurve:[126.971969,37.541513,126.979608,37.535061],
    noksapyeong:[126.886461,37.47135,127.031249,37.559535],
    jamsil:[127.022376,37.549332,127.098487,37.515249]
  };
  const paths=new Map(geometry.map(g=>[[...g[0],...g.at(-1)].join(),g]));
  return Object.fromEntries(Object.entries(keys).map(([name,key])=>{
    const path=paths.get(key.join());
    if(!path)throw Error('Missing physical rail '+name);
    return [name,path];
  }));
}

// Separate parts retain the provenance of a gap between two source tracks.
export function railCorridors(geometry) {
  const r=junctionTracks(geometry);
  const dist=(a,b)=>Math.hypot((a[0]-b[0])*88000,(a[1]-b[1])*111000);
  const raw=(a,b)=>geometry.find(g=>dist(g[0],a)<1 && dist(g.at(-1),b)<1);
  const link=raw([127.428299,36.342023],[127.400250,36.334501]);
  const fork=raw([127.420752,36.369497],[127.424627,36.379336]);
  const trunk=geometry.find(g=>fork && dist(g[0],fork[0])<1 && g.some(p=>dist(p,[127.419033,36.364308])<1));
  if (!link || !fork || !trunk) throw Error("충청선 분기 선로 원본 재확인 필요");
  const hoedeok={link,fork,trunk};
  const locate=(x,y)=>geometry.find(g=>g.some(p=>dist(p,[x,y])<.15));
  const south=locate(128.287814,35.929904), north=locate(128.287777,35.929937);
  const turnout=locate(128.357024,35.970979);
  const inner=locate(128.35164,35.967637), outer=locate(128.358732,35.974197);
  const east=locate(128.404349,35.907027), west=locate(128.392409,35.949193);
  if (![south,north,turnout,inner,outer,east,west].every(Boolean))
    throw Error("성주 하빈 분기 원본 확인 필요");
  const approach=geometry.find(g=>g.some(p=>dist(p,south[0])<.15) && g.some(p=>dist(p,[128.254263,35.913961])<.15));
  const eastAt=east.findIndex(p=>dist(p,[128.392464,35.949202])<.15);
  const westAt=west.findIndex(p=>dist(p,[128.392409,35.949193])<.15);
  if (!approach || eastAt<0 || westAt<1) throw Error("성주 분기 접근선 확인 필요");
  const seongju={south,north,turnout,inner,outer,east,west,approach,eastAt,westAt};
  const gyeongbu=r.yeongdeungpo;


  const hangangLink=[[r.northBridge[3],...r.hangangBridge.slice(1)],r.seoul.slice(15,40)];
  const seoulSouth=[r.seoulWest.slice(-13,-5),r.yongsanCurve.slice(1,5)];
  return {
    cheonanEast:r.cheonanEast,
    hoedeok, seongju,
    sinbuNorth:r.cheonanMetroNorth.slice(3).filter((point,i,all)=>!i||point.join()!==all[i-1].join()),
    sinbu:r.cheonanWest.slice(0,8).reverse(),
    ssangyong:r.cheonanSouth.slice(1,4).reverse(),
    yeongdeungpo:gyeongbu.slice(22,32),
    noryangjinNorth:r.noryangjinNorth.slice(0,5).reverse(),
    guro:gyeongbu.slice(10,22),
    mokdong:[r.mokdongWest.slice(3,6).concat(r.mokdong.slice(1,12)),gyeongbu.slice(25,44).concat(r.seoul.slice(15,40))],
    hangangLink,
    seoulSouth,
    eastOfNoksapyeong:[r.noksapyeong.slice(56,60),r.jamsil.slice(2)]
  };
}

// The save joins the approach endpoints with chords. The intermediate points
// follow the marked Suncheon–Byeollyang alignment, tied to the save endpoints.
const suncheonSave='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530';
const suncheonApproaches=[
 [[127.48622,34.935203],[127.500299,34.947348]],
 [[127.486269,34.935183],[127.503903,34.945655]]
];
const suncheonTrace=[
 [98,900],[115,850],[133,785],[149,728],[184,661],[228,605],
 [258,549],[282,512],[308,485],[337,475],[369,477],[410,489],[445,513]
];
function suncheonCurve(start,end){
 const [west,east]=suncheonApproaches[0];
 return suncheonTrace.map(([x,y])=>{
  const along=(x-92)/378,height=(934-y)/400;
  const merge=along**4;
  return [start[0]+(east[0]-west[0])*along+(end[0]-start[0]-east[0]+west[0])*merge,
   start[1]+(east[1]-west[1])*height+(end[1]-start[1]-east[1]+west[1])*merge];
 });
}

export function suncheonDisplayTracks(paths,sourceVersion){
 if(sourceVersion!==suncheonSave)return paths;
 const curves=new Map();
 for(const [start,end] of suncheonApproaches){
  const curve=suncheonCurve(start,end);
  curves.set(`${start}|${end}`,curve);
  curves.set(`${end}|${start}`,[...curve].reverse());
 }
 return paths.map(path=>{
  let repaired;
  for(let i=1;i<path.length;i++){
   const curve=curves.get(`${path[i-1]}|${path[i]}`);
   if(curve){repaired??=path.slice(0,i);repaired.push(...curve);}
   repaired?.push(path[i]);
  }
  return repaired||path;
 });
}

function suncheonStationApproach(latest){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const east=latest.tracks[752],west=latest.tracks[751],first=east?.[0],next=west?.[2];
 const terminal=east?.findIndex(point=>point.join()==='127.699278,34.92906');
 if(first?.join()!=='127.504047,34.945867'||next?.join()!=='127.499459,34.947969'||
    west[0]?.join()!==first.join()||!(terminal>0))return null;
 const lon=127.50224;
 return {anchor:[lon,first[1]+(next[1]-first[1])*(lon-first[0])/(next[0]-first[0])],east:east.slice(0,terminal+1)};
}

export function suncheonNamgwangyangPath(latest){
 const station=suncheonStationApproach(latest);
 return station?[station.anchor,...station.east]:null;
}

export function suncheonByeollyangPath(latest){
 const station=suncheonStationApproach(latest);
 if(!station)return null;
 const [start,end]=suncheonApproaches[0],track=latest.tracks[744];
 if(track?.[7]?.join()!==start.join()||track[8]?.join()!==end.join())return null;
 return [...track.slice(1,8),...suncheonCurve(start,end),end,station.anchor];
}

// The saved Jeolla running tracks bend through Gui before the depot spur.
// Use the right-hand track in each direction and keep the sampled shape
// through the gaps between the exported polylines north of Gui.
// The exported Jeonju–Unam running pair ends one lane apart at the
// northern junction. Reattach that already-selected approach to the
// overview main line with a short display-only taper.
export function jeollaGuiOverviewJoin(latest){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const entry=[127.114471,35.747629],south=[127.118238,35.719988];
 const a=[127.113723,35.742748],b=[127.115695,35.756576];
 const has=(path,p,q)=>path.some((v,i)=>i&&v.join()===q.join()&&path[i-1].join()===p.join());
 if(!has(latest.tracks[881]||[],entry,south)&&!has(latest.tracks[881]||[],south,entry))return null;
 if(!latest.tracks.some(path=>has(path,a,b)||has(path,b,a)))return null;
 const end=a.map((v,i)=>v+(b[i]-v)*.38);
 const before=entry.map((v,i)=>v+(entry[i]-south[i])*.003);
 const after=end.map((v,i)=>v-(b[i]-a[i])*.008);
 return [entry,...[.25,.5,.75].map(t=>{
  const u=1-t;
  return entry.map((v,i)=>u**3*v+3*u*u*t*before[i]+3*u*t*t*after[i]+t**3*end[i]);
 }),end];
}

export function jeollaGuiApproach(latest,southbound,betweenJeonjuAndUnam){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const tracks=latest.tracks;
 const north=tracks[southbound?269:266],middle=tracks[southbound?299:332];
 const south=tracks[southbound?764:881];
 const running=southbound?south?.slice(46,59).reverse():south?.slice(1,14);
 if(!running?.length||running[0].join()!==(southbound?'127.114417,35.747635':'127.114471,35.747629')||
    !north||!middle)return null;
 const connector=middle.filter(([,lat])=>lat>35.747635&&lat<35.781291)
  .sort((a,b)=>b[1]-a[1]);
 if(connector.length!==2)return null;
 const stopOnEdge=(lon,[x1,y1],[x2,y2])=>{
  const mercatorY=lat=>Math.asinh(Math.tan(lat*Math.PI/180));
  const a=mercatorY(y1),b=mercatorY(y2);
  return [lon,Math.atan(Math.sinh(a+(b-a)*(lon-x1)/(x2-x1)))*180/Math.PI];
 };
 const unam=stopOnEdge(127.163372,running[7],running[8]);
 if(betweenJeonjuAndUnam){
  const approach=southbound?north.slice(0,7):north.slice(2,8);
  return [[127.112484,35.823549],...approach,...connector,...running.slice(0,8),unam];
 }
 const imsil=stopOnEdge(127.27532,running[11],running[12]);
 return [unam,...running.slice(8,12),imsil];
}

// Maximum local displacement in metres for the large complexes investigated
// against the save. These limits never identify a rail by platform number.
const stationTrackLimits=Object.freeze({
 서울:420,수원:320,한강로:420,광주:420,목포:460,대전:410,부산:450,천안:390,구미:330,서대전:370
});

export const stationTrackLimit=(name,platformCount=0)=>stationTrackLimits[name]||(platformCount>=8?280:0);

export function stationTrackProjection(origin,a,b,limit){
 const y=lat=>Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI;
 const ay=y(a[1]),dy=y(b[1])-ay,dx=b[0]-a[0];
 const length=dx**2+dy**2;
 if(!length)return null;
 const t=((origin[0]-a[0])*dx+(y(origin[1])-ay)*dy)/length;
 if(t<0||t>1)return null;
 const lon=a[0]+t*dx,lat=Math.atan(Math.sinh((ay+t*dy)*Math.PI/180))*180/Math.PI;
 const distance=111195*Math.hypot((origin[0]-lon)*Math.cos(origin[1]*Math.PI/180),origin[1]-lat);
 return distance<=limit?{point:[lon,lat],distance}:null;
}

export function seoulCityHighSpeedPath(latest,variant,southbound){
 if(latest?.source?.sha256!==suncheonSave||variant.id!=='seoul-byeongmokan-city-hsr-via-hangangro-pass')return null;
 const track=latest.tracks[southbound?3540:3541],railEnd=southbound?32:24;
 const join=variant.geometry.findIndex(point=>point.join()==='126.885062,37.470298');
 if(join<0||track?.[2]?.join()!==(southbound?'126.885062,37.470298':'126.885114,37.470279')||
    track[railEnd]?.join()!==(southbound?'126.970574,37.554012':'126.970831,37.556999'))return null;
 const raw=track.slice(2,railEnd+1).reverse();
 if(!southbound){
  const anchor=stationTrackProjection(variant.geometry[0],raw[0],raw[1],stationTrackLimits.서울);
  if(anchor)raw[0]=anchor.point;
 }
 return [...raw,...variant.geometry.slice(join+1)];
}

// The two through tracks at Suwon are present in the save. Match direction
// using the recorded 2/3 pair while keeping the local tie-ins estimated.
export function suwonThroughTrack(latest,platform,southbound){
 if(latest?.source?.sha256!==suncheonSave||String(platform)!==(southbound?'2':'3'))return null;
 const raw=latest.tracks[southbound?1531:12];
 if(raw?.[southbound?58:23]?.join()!==(southbound?'127.000019,37.265632':'127.000313,37.265744'))return null;
 const lane=southbound?raw.slice(54,62).reverse():raw.slice(19,26);
 const points=lane.filter((p,i)=>!i||p.join()!==lane[i-1].join());
 const i=points.findIndex((p,i)=>i&&Math.max(p[1],points[i-1][1])>=37.266938&&
  Math.min(p[1],points[i-1][1])<=37.266938);
 if(i<1)return null;
 const anchor=stationTrackProjection([127.000173,37.266938],points[i-1],points[i],stationTrackLimit('수원'));
 if(!anchor)return null;
 return {points:[...points.slice(0,i),anchor.point,...points.slice(i)],stop:i};
}

// Complete the missing joins with a cubic whose end tangents follow
// the two saved running tracks. Joins are display geometry only.
function jiksanJoin(south,north){
 const a=south.at(-1),b=north[0],before=south.at(-2),after=north[1];
 const control=(point,neighbor,sign)=>{
  const scale=(b[1]-a[1])/3/(neighbor[1]-point[1]);
  return point.map((value,i)=>value+sign*(neighbor[i]-value)*scale);
 };
 const c=control(a,before,1),d=control(b,after,-1);
 return Array.from({length:13},(_,i)=>{
  const t=i/12,u=1-t;
  return a.map((value,j)=>u**3*value+3*u*u*t*c[j]+3*u*t*t*d[j]+t**3*b[j]);
 });
}

function jiksanTracks(latest,southbound,highSpeed){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const tracks=latest.tracks;
 const cheonan=tracks[southbound?4445:4449];
 const south=cheonan.slice(0,highSpeed?(southbound?13:12):14);
 const north=highSpeed?tracks[southbound?1616:1615].slice(0,southbound?9:10).reverse():
  southbound?tracks[10144].slice(1,15).reverse():tracks[6387].slice(1,-1);
 const junctions=[jiksanJoin(south,north)];
 let geometry=[...south,...junctions[0].slice(1,-1),...north];
 if(!highSpeed){
  // Join the common north corridor before Seonghwan, past the metro diversion.
  const continuation=(southbound?tracks[4817].slice(2,8):tracks[70].filter(([,lat])=>lat>36.9167&&lat<36.945).reverse());
  junctions.push(jiksanJoin(north,continuation));
  geometry=[...geometry,...junctions[1].slice(1,-1),...continuation];
 }
 return {geometry:geometry.reverse(),junctions};
}

export function jiksanDisplayTracks(latest){
 return [true,false].flatMap(southbound=>[true,false].flatMap(highSpeed=>
  jiksanTracks(latest,southbound,highSpeed)?.junctions||[]));
}

// Cheonan has three separate north approaches. The saved polylines are
// split at the station throat, so the display route uses a common stop
// anchor on its own approach and keeps the small joins estimated.
export function cheonanServiceApproach(latest,other,highSpeed,southbound,base,sharedApproach=false){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const dedicated=highSpeed&&!sharedApproach;
 const north=latest.tracks[dedicated?(southbound?1616:1615):(southbound?4445:4449)];
 const south=latest.tracks[highSpeed?(southbound?1611:1607):(southbound?153:158)];
 const throat=dedicated?(southbound?latest.tracks[106].slice(71,74).reverse():north.slice(19)):north.slice(0,3).reverse();
 const station=[127.14651,36.810076];
 const edge=throat.filter((p,i)=>!i||p.join()!==throat[i-1].join());
 const anchor=stationTrackProjection(station,edge[0],edge[1],370)?.point;
 if(!anchor)return null;
 if(highSpeed&&other==='정안'){
  const i=south.findIndex((point,j)=>j>0&&point[1]>36.603817&&south[j-1][1]<36.603817);
  if(i<0)return null;
  const jeongan=stationTrackProjection([127.111089,36.603817],south[i-1],south[i],100)?.point;
  if(!jeongan)return null;
  return [anchor,...south.slice(i).filter(p=>p[1]<anchor[1]).reverse(),jeongan];
 }
 if(other==='목천'&&base){
  const tail=base.filter(p=>p[1]<36.78||p[0]>127.224);
  const branch=latest.tracks[southbound?153:158];
  return tail.length?[anchor,...branch.filter(p=>p[1]<anchor[1]&&p[0]<127.224).slice().reverse()
   .filter((p,i,all)=>!i||p[1]<=all[i-1][1]),...tail]:null;
 }
 if(base&&(sharedApproach&&['수영','동탄','원평'].includes(other)||!highSpeed&&other==='평택')){
  const corridor=jiksanTracks(latest,southbound,sharedApproach)?.geometry;
  if(!corridor)return null;
  const entry=corridor[0];
  const index=base.findIndex(point=>point.join()===entry.join());
  const prefix=index>=0?base.slice(0,index):base.filter(point=>point[1]>entry[1]);
  return [...prefix,...corridor.filter(point=>point[1]>anchor[1]),anchor];
 }
 if(highSpeed&&['수영','동탄','원평'].includes(other)&&base){
  const first=north[0],i=base.findLastIndex(([x,y])=>Math.abs(x-first[0])<.00015&&Math.abs(y-first[1])<.00015);
  const prefix=i>=0?base.slice(0,i):base.filter(p=>p[1]>first[1]);
  if(!prefix.length)return null;
  return [...prefix,...north.filter(p=>p[1]>anchor[1]),anchor];
 }
 if(['아산','조치원'].includes(other)&&base){
  const exit=base.filter(p=>p[1]<anchor[1]-.001);
  return exit.length?[anchor,...exit]:null;
 }
 return null;
}

export function gumiStationLead(latest,eastbound){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const track=latest.tracks[eastbound?226:225];
 if(track?.[29]?.join()!==(eastbound?'128.26615,36.154281':'128.266163,36.154325'))return null;
 const anchor=stationTrackProjection([128.346237,36.127331],track[10],track[11],180)?.point;
 return anchor?{track:track.slice(7,30).reverse(),anchor,stop:19}:null;
}

export function busanTerminalLead(latest){
 if(latest?.source?.sha256!==suncheonSave)return null;
 const track=latest.tracks[334],start=track?.findIndex(point=>point.join()==='129.047981,35.126323');
 if(!(start>=0))return null;
 const end=track.findIndex((point,i)=>i>start&&point[1]<35.120745);
 const anchor=end>start&&stationTrackProjection([129.044823,35.120745],track[end-1],track[end],220)?.point;
 return anchor?[...track.slice(start,end),anchor]:null;
}

// A display corridor never invents an endpoint. Different station anchors
// and exact junction vertices remain separate, even when the paths are close.
export function createRailDisplayLayer({mergeParallel=true}={}){
 const groups=new Map(),paths=[];
 const pointId=point=>point.join(',');
 const distance=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*Math.PI/360),a[1]-b[1]);
 const interpolate=(a,b,t)=>a.map((value,i)=>value+(b[i]-value)*t);
 function measure(points){
  const lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
  return {points,lengths,total:lengths.at(-1)};
 }
 function at(path,offset){
  if(offset<=0)return path.points[0];
  if(offset>=path.total)return path.points.at(-1);
  let low=0,high=path.points.length-1;
  while(high-low>1){
   const mid=(low+high)>>1;
   if(path.lengths[mid]<=offset)low=mid;else high=mid;
  }
  return interpolate(path.points[low],path.points[high],(offset-path.lengths[low])/(path.lengths[high]-path.lengths[low]||1));
 }
 function close(a,b){
  if(Math.abs(a.total-b.total)>.0003)return false;
  const limit=.00026;
  return [a,b].every((path,i)=>{
   const other=i?a:b;
   return path.points.every((point,j)=>distance(point,at(other,path.lengths[j]/path.total*other.total))<=limit);
  });
 }
 function add(points,{family='',estimated=false}={}){
  if(points.length<2)return null;
  const a=pointId(points[0]),b=pointId(points.at(-1)),reverse=a>b;
  const oriented=reverse?[...points].reverse():points;
  const raw=measure(oriented);
  if(!raw.total)return null;
  const exact=oriented.map(pointId).join(';');
  const key=JSON.stringify([family,estimated,reverse?b:a,reverse?a:b]);
  let group=groups.get(key);
  if(!group){group=[];groups.set(key,group);}
  let common=group.find(path=>path.exact===exact||(mergeParallel&&!estimated&&a!==b&&close(raw,path)));
  if(!common){
   common={...raw,id:JSON.stringify([key,exact]),exact};
   group.push(common);
   paths.push(common.points);
  }
  return {id:common.id,points:reverse?[...common.points].reverse():common.points,
   edges:()=>{
    // When both paths are already identical, motion can use its existing
    // interpolation without a second distance calculation.
    if(common.exact===exact)return null;
    const sections=raw.lengths.slice(1).map((end,i)=>{
     const start=raw.lengths[i]/raw.total*common.total,finish=end/raw.total*common.total;
     return [at(common,start),...common.points.filter((_,j)=>common.lengths[j]>start&&common.lengths[j]<finish),at(common,finish)];
    });
    return reverse?sections.reverse().map(section=>section.reverse()):sections;
   }};
 }
 return {add,paths};
}

export function railDisplayStroke(paths){
 const edges=new Set(),result=[];
 for(const path of paths){
  let section=[];
  for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],ka=a.join(','),kb=b.join(',');
   if(ka===kb)continue;
   const key=ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;
   if(edges.has(key)){
    if(section.length)result.push(section);
    section=[];
    continue;
   }
   edges.add(key);
   if(!section.length)section.push(a);
   section.push(b);
  }
  if(section.length)result.push(section);
 }
 return result;
}

// The Jochiwon approach and Osong-side turnout are through connections
// in the save even when a timetable version does not enumerate both branches.
export function passengerConnectorTracks(geometry){
 const endpoints=new Set([
  '127.261872,36.506932|127.296213,36.603682',
  '127.294524,36.601006|127.363858,36.624828',
  '127.325964,36.610363|127.340995,36.607387',
 ]);
 return geometry.filter(path=>endpoints.has([path[0].join(','),path.at(-1).join(',')].sort().join('|')));
}

// Display-only overview derived from whole existing saved paths. Service
// geometry / authored line shapes are selection hints, never drawing input.
// Only explicitly suppressed parallel track may be tapered onto its visible
// representative; all underlying route and source geometry stays unchanged.
// The saved east–west corridor through Pyeongtaek is not used by
// Railrink's passenger services. Match the reviewed export rows by endpoints.
const pyeongtaekLocalRail=new Set([
 '127.083168,36.989409|127.085954,36.990993',
 '127.085954,36.990993|127.1141,36.990407',
 '127.085954,36.990993|127.087012,36.9916',
 '127.044958,36.960131|127.083226,36.989386',
 '127.062548,36.966278|127.087051,36.99162',
 '127.087081,36.991583|127.098461,36.992626',
]);

export function sourceRailOverview(source,{preferred=[],guides=[],required=[],families=new Map(),hubs=[],hideLocalRail=false}={}){
 const id=point=>point.join(',');
 const edgeId=(a,b)=>[id(a),id(b)].sort().join('|');
 const metric=([lon,lat])=>[lon*89000,lat*111000];
 const delta=(a,b)=>[b[0]-a[0],b[1]-a[1]];
 const norm=p=>Math.hypot(...p);
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
 const length=(a,b)=>norm(delta(a,b));
 const pref=new Set(railDisplayStroke(preferred).flatMap(p=>p.slice(1).map((b,i)=>edgeId(p[i],b))));
 const mandatory=new Set(railDisplayStroke(required).flatMap(p=>p.slice(1).map((b,i)=>edgeId(p[i],b))));
 const rows=source.map((points,index)=>{
  const edges=[];
  let score=0,total=0,force=false;
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
   if(d<1e-6)continue;
   const k=edgeId(a,b);
   if(pref.has(k))score+=d;
   if(mandatory.has(k))force=true;
   edges.push({a,b,ma,mb,vec,d,unit:vec.map(x=>x/d),k,index,families:families.get(index)});total+=d;
  }
  return {index,points,edges,score,total,force};
 }).filter(row=>row.total>0&&(!hideLocalRail||row.force||row.score>0||families.has(row.index)||
  !pyeongtaekLocalRail.has(edgeId(row.points[0],row.points.at(-1)))));
 const byIndex=new Map(rows.map(row=>[row.index,row]));
 const selected=new Set(rows.filter(row=>row.score>0||row.force||families.has(row.index)).map(row=>row.index));
 // Index existing coordinates in metres. Samples are for selection/coverage
 // tests only: no sample or projection is ever written into the track layer.
 function indexEdges(cell){
  const grid=new Map(),loc=p=>p.map(v=>Math.floor(v/cell));
  return {add(edge){
   const n=Math.max(1,Math.ceil(edge.d/(cell*.6)));
   const seen=new Set();
   for(let i=0;i<=n;i++){
    const k=loc(edge.ma.map((v,j)=>v+edge.vec[j]*i/n)).join(',');
    if(seen.has(k))continue;seen.add(k);
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(edge);
   }
  },near(p,radius){
   const [x,y]=loc(p),n=Math.ceil(radius/cell),found=new Set();
   for(let i=x-n;i<=x+n;i++)for(let j=y-n;j<=y+n;j++)
    for(const edge of grid.get(i+','+j)||[])found.add(edge);
   return found;
  }};
 }
 function projection(p,e){
  const t=Math.max(0,Math.min(1,dot(delta(e.ma,p),e.vec)/(e.d*e.d)));
  const q=e.ma.map((a,i)=>a+e.vec[i]*t);
  return {q,t,d:distance(p,q),e};
 }
 const distance=(a,b)=>norm(delta(a,b));
 const all=indexEdges(250);
 for(const row of rows)for(const e of row.edges)all.add(e);
 // A surveyed/authored segment identifies a corridor, but its coordinates
 // are not used as a new stroke. Pick complete, existing source tracks.
 for(const shape of guides)for(let i=1;i<shape.length;i++){
  const a=metric(shape[i-1]),b=metric(shape[i]),vec=delta(a,b),d=norm(vec);
  if(d<1e-6)continue;
  const u=vec.map(v=>v/d),n=Math.max(1,Math.ceil(d/100));
  for(let j=0;j<=n;j++){
   const p=a.map((v,k)=>v+vec[k]*j/n);
   let best=null,bestCost=Infinity;
   for(const e of all.near(p,250)){
    const alignment=Math.abs(dot(u,e.unit));
    if(alignment<.75)continue;
    const q=projection(p,e);
    if(q.d>250)continue;
    const cost=q.d+(1-alignment)*60-(selected.has(e.index)?30:0);
    if(cost<bestCost){best=e;bestCost=cost;}
   }
   if(best)selected.add(best.index);
  }
 }
 if(!selected.size&&rows.length)for(const row of rows)selected.add(row.index);
 // Restore entire significant connected approaches from the original map,
 // rather than clipping them at train stops. Only exact shared source
 // vertices are used here; geometric proximity is not a connection.
 const connected=new Map();
 for(const row of rows)if(row.total>=450)for(const k of new Set(row.points.map(id))){
  if(!connected.has(k))connected.set(k,new Set());
  connected.get(k).add(row.index);
 }
 for(let hop=0;hop<3;hop++){
  const more=new Set();
  for(const i of selected)for(const p of byIndex.get(i).points)
   for(const j of connected.get(id(p))||[])more.add(j);
  for(const i of more)selected.add(i);
 }
 // Retain significant saved branches that end directly beside an existing
 // saved path. This is a display selection only, not a topology connection.
 // It covers separate export fragments without creating a join or chord.
 for(let hop=0;hop<2;hop++){
  const nearby=indexEdges(120);
  for(const i of selected)for(const e of byIndex.get(i).edges)nearby.add(e);
  const more=[];
  for(const row of rows)if(row.total>=1000&&!selected.has(row.index)){
   const endpoints=[row.points[0],row.points.at(-1)].map(metric);
   if(endpoints.some(p=>[...nearby.near(p,25)].some(e=>projection(p,e).d<=25)))more.push(row.index);
  }
  for(const i of more)selected.add(i);
 }
 // Keep short source turnouts if both ends touch retained source lines.
 const retainedVertices=new Set([...selected].flatMap(i=>byIndex.get(i).points.map(id)));
 for(const row of rows)if(row.total<450&&retainedVertices.has(id(row.points[0]))&&retainedVertices.has(id(row.points.at(-1))))selected.add(row.index);
 const chosen=rows.filter(row=>selected.has(row.index));
 // Actual junction vertices cannot be silently deleted by parallel merging.
 const directions=new Map();
 for(const row of chosen)for(const e of row.edges)for(const p of [e.a,e.b]){
  const k=id(p);if(!directions.has(k))directions.set(k,[]);
  directions.get(k).push(e.unit);
 }
 const junction=new Set([...directions].filter(([,u])=>u.some(a=>u.some(b=>Math.abs(dot(a,b))<.94))).map(([k])=>k));
 chosen.sort((a,b)=>Number(b.force)-Number(a.force)||Number(b.score>0)-Number(a.score>0)||b.score/b.total-a.score/a.total||b.total-a.total||a.index-b.index);
 const drawn=indexEdges(120),edges=new Set(),paths=[],suppressed=new Set();
 const tolerance=35;
 function covered(e){
  // Require complete directional coverage. A crossing, an isolated
  // endpoint, or a partially parallel branch cannot remove an edge.
  const n=Math.max(2,Math.ceil(e.d/30));
  for(let i=0;i<=n;i++){
   const p=e.ma.map((a,j)=>a+e.vec[j]*i/n);
   let found=false;
   for(const other of drawn.near(p,tolerance)){
    if(Math.abs(dot(e.unit,other.unit))<.98)continue;
    if(e.families?.size&&other.families?.size&&![...e.families].some(line=>other.families.has(line)))continue;
    if(projection(p,other).d<=tolerance){found=true;break;}
   }
   if(!found)return false;
  }
  return true;
 }
 for(const row of chosen){
  let part=[];
  const flush=()=>{if(part.length>1)paths.push(part);part=[];};
  for(const e of row.edges){
   if(edges.has(e.k)){flush();continue;}
   if(!row.force&&!junction.has(id(e.a))&&!junction.has(id(e.b))&&covered(e)){suppressed.add(e.k);flush();continue;}
   edges.add(e.k);drawn.add(e);
   if(part.length&&id(part.at(-1))!==id(e.a))flush();
   if(!part.length)part.push(e.a);
   part.push(e.b);
  }
  flush();
 }
 // A large station is an ordinary stop on an overview map. Choose an
 // existing full running corridor (not an inferred platform connection)
 // through each locally distinct axis. Only replace covered platform lanes
 // within that station's envelope; all interstation geometry is unchanged.
 const hubAreas=[],stationAnchors=new Map();
 const median=values=>{const v=[...values].sort((a,b)=>a-b),i=Math.floor(v.length/2);return v.length%2?v[i]:(v[i-1]+v[i])/2;};
 const baselineEdges=new Set(paths.flatMap(path=>path.slice(1).map((b,i)=>edgeId(path[i],b))));
 const sourceRowsByEdge=new Map();
 for(const row of rows)for(const e of row.edges){
  if(!sourceRowsByEdge.has(e.k))sourceRowsByEdge.set(e.k,new Set());
  sourceRowsByEdge.get(e.k).add(row);
 }
 const retained=new Map(),spineKeys=new Set(),protectedKeys=new Set(),hidden=new Set();
 for(const hub of hubs){
  const center=metric([hub.coord.lon,hub.coord.lat]),radius=hub.radius;
  const spine=[],primary=[];
  let stationAnchor=null;
  for(const corridor of hub.corridors||[]){
   if(corridor.lanes.length<(hub.minLanes??3))continue;
   const lane=corridor.lanes.filter(lane=>lane.source?.length===2).sort((a,b)=>
    distance(metric(a.center),center)-distance(metric(b.center),center))[0];
   if(!lane)continue;
   const axisRaw=delta(metric(lane.source[0]),metric(lane.source[1])),axisLength=norm(axisRaw);
   if(!axisLength)continue;
   const axis=axisRaw.map(x=>x/axisLength);
   const candidates=new Set();
   for(const lane of corridor.lanes)if(lane.source?.length===2)
    for(const row of sourceRowsByEdge.get(edgeId(...lane.source))||[])candidates.add(row);
   const preferredKeys=new Set((hub.preferredSpine||[]).map(([a,b])=>edgeId(a,b)));
   for(const k of preferredKeys)for(const row of sourceRowsByEdge.get(k)||[])candidates.add(row);
   let best=null;
   for(const row of candidates){
    const local=row.edges.filter(e=>Math.abs(dot(axis,e.unit))>.82&&projection(center,e).d<=radius&&
     (distance(center,e.ma)<=radius+250||distance(center,e.mb)<=radius+250||baselineEdges.has(e.k)));
    if(!local.length)continue;
    const offsets=local.flatMap(e=>[dot(delta(center,e.ma),axis),dot(delta(center,e.mb),axis)]).map(v=>Math.max(-radius,Math.min(radius,v)));
    const lo=Math.min(...offsets),hi=Math.max(...offsets),near=Math.min(...local.map(e=>projection(center,e).d));
    if(near>hub.tolerance)continue;
    const through=lo<-radius*.35&&hi>radius*.35;
    const score=hi-lo+(through?radius*.8:0)-near*1.8+Math.min(150,row.score/30)+
     local.filter(e=>baselineEdges.has(e.k)).length*7+(local.some(e=>preferredKeys.has(e.k))?radius*3:0);
    if(!best||score>best.score)best={local,score,near,lo,hi,row};
   }
   if(!best)continue;
   // Keep the selected source path continuous, including its own curved
   // boundary approaches. Protect the rest of that path if already shown.
   // Never splice a gap or invent a station chord.
   for(const e of best.row.edges)protectedKeys.add(e.k);
   const first=best.row.edges.indexOf(best.local[0]),last=best.row.edges.indexOf(best.local.at(-1));
   const section=best.row.edges.slice(Math.max(0,first-1),Math.min(best.row.edges.length,last+2)).filter(e=>baselineEdges.has(e.k)||Math.max(distance(center,e.ma),distance(center,e.mb))<=radius+400);
   for(const k of preferredKeys){
    const row=[...sourceRowsByEdge.get(k)||[]][0],edge=row?.edges.find(e=>e.k===k);
    if(edge&&!section.some(e=>e.k===k))section.push(edge);
   }
   for(const e of section){
    if(!spineKeys.has(e.k)){spineKeys.add(e.k);retained.set(e.k,e);}
    spine.push(e);
   }
   primary.push(...section);
   // Stable station point: estimate the common passenger-platform midpoint
   // along this corridor's axis, not the nearest end of a train's approach.
   // Use the bounded platform geometry (not the possibly kilometres-long
   // source track) and exclude bypass/through lanes from the median.
   const platforms=corridor.lanes.filter(l=>l.role!=='through'&&l.geometry?.length>=2);
   if(platforms.length>=2){
    const endpoints=platforms.map(l=>[metric(l.geometry[0]),metric(l.geometry.at(-1))]);
    const ranges=endpoints.map(([a,b])=>[dot(delta(center,a),axis),dot(delta(center,b),axis)].sort((a,b)=>a-b));
    const lo=median(ranges.map(r=>r[0])),hi=median(ranges.map(r=>r[1]));
    // The median overlap midpoint is more robust than any single platform
    // or a station's first/last stop anchor. Keep it local to the station.
    const along=Math.max(-250,Math.min(250,(lo+hi)/2));
    const normal=[-axis[1],axis[0]];
    const across=median(endpoints.map(([a,b])=>dot(delta(center,a.map((v,i)=>(v+b[i])/2)),normal)));
    let anchor=null;
    for(const e of section){
     const alongA=dot(delta(center,e.ma),axis),alongB=dot(delta(center,e.mb),axis);
     if(Math.abs(alongB-alongA)<e.d*.75)continue;
     const t=Math.max(0,Math.min(1,(along-alongA)/(alongB-alongA)));
     const q=e.ma.map((v,i)=>v+e.vec[i]*t);
     if(distance(center,q)>Math.min(radius,hub.tolerance+170))continue;
     const deltaAlong=Math.abs(dot(delta(center,q),axis)-along);
     const deltaAcross=Math.abs(dot(delta(center,q),normal)-across);
     const cost=deltaAlong*5+deltaAcross;
     if(!anchor||cost<anchor.cost)anchor={e,t,cost,deltaAlong};
    }
    if(anchor){
     const {e,t}=anchor;
     // Prefer a populous passenger corridor whose representative actually
     // spans the midpoint. Do not pick a nearby crossing with fewer lanes.
     const score=platforms.length*25-anchor.cost-anchor.deltaAlong*2;
     if(!stationAnchor||score>stationAnchor.score)stationAnchor={score,point:[e.a[0]+(e.b[0]-e.a[0])*t,e.a[1]+(e.b[1]-e.a[1])*t]};
    }
   }
  }
  if(!spine.length)continue;
  if(stationAnchor){
   const key=id([hub.coord.lon,hub.coord.lat]);
   stationAnchors.set(key,stationAnchor.point);
   if(hub.name)stationAnchors.set(hub.name,stationAnchor.point);
  }
  hubAreas.push({center,radius,tolerance:hub.tolerance,spine:primary});
  const localIndex=indexEdges(120);
  for(const e of spine)localIndex.add(e);
  for(const path of paths)for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],k=edgeId(a,b);
   if(spineKeys.has(k)||protectedKeys.has(k)||hidden.has(k))continue;
   const ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
   if(d<1e-6||distance(center,ma)>radius||distance(center,mb)>radius)continue;
   const unit=vec.map(x=>x/d),n=Math.max(2,Math.ceil(d/24));
   let covered=true;
   for(let j=0;j<=n;j++){
    const p=ma.map((x,k)=>x+vec[k]*j/n);
    if(![...localIndex.near(p,hub.tolerance)].some(e=>Math.abs(dot(unit,e.unit))>.94&&projection(p,e).d<=hub.tolerance)){
     covered=false;break;
    }
   }
   if(covered)hidden.add(k);
  }
 }
 for(const hub of hubs)for(const [a,b] of hub.duplicatePlatformEdges||[]){
  const k=edgeId(a,b);
  if(mandatory.has(k))continue;
  hidden.add(k);
  protectedKeys.delete(k);
  spineKeys.delete(k);
 }
 let displayPaths=paths,displayIndex=drawn;
 if(hubAreas.length){
  const kept=[];
  for(const path of paths){
   let part=[];
   const flush=()=>{if(part.length>1)kept.push(part);part=[];};
   for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],k=edgeId(a,b);
    if(hidden.has(k)&&!spineKeys.has(k)&&!protectedKeys.has(k)){flush();continue;}
    if(!part.length)part.push(a);
    part.push(b);retained.delete(k);
   }
   flush();
  }
  displayPaths=railDisplayStroke([...kept,...[...retained.values()].map(e=>[e.a,e.b])]);
  // Remove small, already detached station-yard fragments that are entirely
  // within a proven running corridor. Do not remove a through connection,
  // reviewed repair, or any fragment reaching out of the station area.
  const incident=new Map();
  for(let i=0;i<displayPaths.length;i++)for(const v of new Set(displayPaths[i].map(id))){
   if(!incident.has(v))incident.set(v,new Set());incident.get(v).add(i);
  }
  const seen=new Set(),discard=new Set();
  for(let i=0;i<displayPaths.length;i++){
   if(seen.has(i))continue;
   const group=[i];seen.add(i);
   for(let j=0;j<group.length;j++)for(const p of displayPaths[group[j]])
    for(const k of incident.get(id(p))||[])if(!seen.has(k)){seen.add(k);group.push(k);}
   const fragments=group.map(k=>displayPaths[k]),points=fragments.flat();
   if(fragments.some(path=>path.slice(1).some((b,j)=>spineKeys.has(edgeId(path[j],b))||mandatory.has(edgeId(path[j],b)))))continue;
   const total=fragments.reduce((sum,path)=>sum+path.slice(1).reduce((n,b,j)=>n+distance(metric(path[j]),metric(b)),0),0);
   if(total>350)continue;
   const hubs=hubAreas.filter(h=>points.every(p=>distance(h.center,metric(p))<=h.radius*.9));
   if(hubs.some(h=>points.every(p=>h.spine.some(e=>projection(metric(p),e).d<=Math.min(100,h.tolerance)))))
    for(const k of group)discard.add(k);
  }
  displayPaths=displayPaths.filter((_,i)=>!discard.has(i));
  displayIndex=indexEdges(120);
  for(const path of displayPaths)for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
   if(d>1e-6)displayIndex.add({a,b,ma,mb,vec,d,unit:vec.map(x=>x/d),k:edgeId(a,b)});
  }
 }
 // A dead-end platform or siding that is already represented by the
 // station spine does not need its own short stub. Prune only source
 // terminals (not cut-through lines) and only covered unprotected edges.
 if(hubAreas.length){
  const sourceDegree=new Map(),visibleDegree=new Map(),yardEdges=new Map(),pruned=new Set(),queue=[];
  const count=(map,point)=>map.set(id(point),(map.get(id(point))||0)+1);
  for(const row of rows)for(const e of row.edges)if(!yardEdges.has(e.k)){
   yardEdges.set(e.k,e);count(sourceDegree,e.a);count(sourceDegree,e.b);
  }
  yardEdges.clear();
  for(const path of displayPaths)for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],k=edgeId(a,b);
   if(yardEdges.has(k))continue;
   const ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
   if(d<1e-6)continue;
   const e={a,b,ma,mb,vec,d,k,unit:vec.map(v=>v/d)};
   yardEdges.set(k,e);count(visibleDegree,a);count(visibleDegree,b);
  }
  for(const e of yardEdges.values())for(const p of [e.a,e.b])
   if(sourceDegree.get(id(p))===1&&visibleDegree.get(id(p))===1)queue.push({e,p});
  const atVertex=new Map();
  for(const e of yardEdges.values())for(const p of [e.a,e.b]){
   const k=id(p);if(!atVertex.has(k))atVertex.set(k,[]);atVertex.get(k).push(e);
  }
  for(let i=0;i<queue.length;i++){
   const {e,p}=queue[i];
   if(pruned.has(e.k)||visibleDegree.get(id(p))!==1||protectedKeys.has(e.k)||spineKeys.has(e.k)||mandatory.has(e.k))continue;
   const hub=hubAreas.find(h=>Math.max(distance(h.center,e.ma),distance(h.center,e.mb))<=h.radius+100&&
    [0,.25,.5,.75,1].every(t=>{
     const q=e.ma.map((v,j)=>v+e.vec[j]*t);
     return h.spine.some(other=>other.k!==e.k&&Math.abs(dot(e.unit,other.unit))>.95&&projection(q,other).d<=Math.min(140,h.tolerance));
    }));
   if(!hub)continue;
   pruned.add(e.k);hidden.add(e.k);
   const next=id(e.a)===id(p)?e.b:e.a,k=id(next);
   visibleDegree.set(id(p),0);visibleDegree.set(k,visibleDegree.get(k)-1);
   if(visibleDegree.get(k)===1&&sourceDegree.get(k)<=2)
    for(const n of atVertex.get(k)||[])if(!pruned.has(n.k))queue.push({e:n,p:next});
  }
  if(pruned.size){
   const result=[];
   for(const path of displayPaths){
    let part=[];
    for(let i=1;i<path.length;i++){
     const a=path[i-1],b=path[i];
     if(pruned.has(edgeId(a,b))){if(part.length>1)result.push(part);part=[];continue;}
     if(!part.length)part.push(a);part.push(b);
    }
    if(part.length>1)result.push(part);
   }
   displayPaths=result;
  }
 }
 // Reconnect the visible side of a deliberately collapsed parallel lane.
 // Only a dangling endpoint with an exact source continuation that was
 // suppressed by directional coverage can qualify. An unrelated crossing,
 // missing route, or ordinary terminal never becomes a guessed connection.
 // Tapers are display-only, at most a few hundred metres, and end exactly
 // on the retained representative with a shared display vertex.
 let sourcePaths=displayPaths;
 const joins=[],approachPrefixes=[],added=new Set(),keptEdges=new Map(),degree=new Map(),hiddenAt=new Map();
 const addAt=(map,k,value)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(value);};
 for(const path of displayPaths)for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],k=edgeId(a,b);
  if(keptEdges.has(k))continue;
  const ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
  if(d<1e-6)continue;
  const e={a,b,ma,mb,vec,d,k,unit:vec.map(x=>x/d),families:new Set([...sourceRowsByEdge.get(k)||[]].flatMap(row=>[...families.get(row.index)||[]]))};
  keptEdges.set(k,e);addAt(degree,id(a),e);addAt(degree,id(b),e);
 }
 for(const row of rows)for(const e of row.edges){
  if(keptEdges.has(e.k)||added.has(e.k))continue;
  added.add(e.k);addAt(hiddenAt,id(e.a),e);addAt(hiddenAt,id(e.b),e);
 }
 const targets=indexEdges(160);
 for(const e of keptEdges.values())targets.add(e);
 const split=new Map();
 const interpolate=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 const geographic=([x,y])=>[x/89000,y/111000];
 for(const [vertex,incident] of degree){
  if(incident.length!==1||!hiddenAt.has(vertex))continue;
  const incoming=incident[0],start=id(incoming.a)===vertex?incoming.a:incoming.b,p=metric(start);
  const previous=id(incoming.a)===vertex?incoming.mb:incoming.ma;
  const arrive=delta(previous,p).map(v=>v/incoming.d);
  const hub=hubAreas.filter(h=>distance(p,h.center)<=h.radius+100).sort((a,b)=>distance(p,a.center)-distance(p,b.center))[0];
  const cap=hub?hub.tolerance:35;
  let best=null;
  for(const missing of hiddenAt.get(vertex)){
   const collapsed=hidden.has(missing.k)||suppressed.has(missing.k);
   if(!collapsed&&!hub)continue;
   const reversed=id(missing.b)===vertex,dir=missing.unit.map(v=>reversed?-v:v);
   if(dot(arrive,dir)<-.1)continue;
   // Check points on the hidden source in the outgoing direction; this
   // rules out an arbitrary nearest-rail attachment at a grade crossing.
   const sampleLen=Math.min(missing.d,Math.max(70,cap*1.1));
   const sample=p.map((v,i)=>v+dir[i]*sampleLen);
   for(const target of targets.near(p,cap+sampleLen+60)){
    if(target.k===incoming.k||id(target.a)===vertex||id(target.b)===vertex)continue;
    if(Math.abs(dot(dir,target.unit))<.965)continue;
    const targetFamilies=target.families;
    if(missing.families?.size&&targetFamilies.size&&![...missing.families].some(f=>targetFamilies.has(f))&&
      !(hub&&hidden.has(missing.k)&&hub.spine.some(e=>e.k===target.k)))continue;
    const q0=projection(p,target),q1=projection(sample,target);
    if(q0.d>cap||q1.d>cap)continue;
    if(!collapsed){
     // An unselected source continuation is eligible only in the station
     // envelope, with the same corridor covering all local source samples.
     const samples=[.25,.5,.75].map(t=>interpolate(p,sample,t));
     if(q0.d>Math.min(cap,105)||samples.some(point=>projection(point,target).d>Math.min(cap,105)))continue;
    }
    const forward=dot(dir,delta(q0.q,q1.q));
    if(forward<Math.min(7,sampleLen*.2))continue;
    const direction=dot(dir,target.unit)>=0?1:-1;
    const taper=Math.max(45,Math.min(240,q0.d*2.3+40));
    const t=Math.max(0,Math.min(1,q0.t+direction*taper/target.d));
    const q=target.ma.map((v,i)=>v+target.vec[i]*t);
    const advance=dot(dir,delta(p,q)),length=distance(p,q);
    if(advance<Math.min(22,taper*.3)||length>Math.min(330,cap*2+120))continue;
    // Only draw a local taper to a corridor that actually covers the
    // suppressed source. It must not leap beyond that source.
    if(advance>missing.d+Math.max(35,cap*.3))continue;
    const cost=q0.d+q1.d*.5+(1-Math.abs(dot(dir,target.unit)))*75+(hub&&!hub.spine.some(e=>e.k===target.k)?20:0);
    if(!best||cost<best.cost)best={target,t,q,dir,direction,advance,length,cost,missing};
   }
  }
  // A diverging approach may first curve towards the main track rather
  // than running parallel at its cut. In a station envelope, follow the
  // exact omitted source continuation until its own direction lines up.
  // Only then use a short representative taper. This preserves the
  // authentic bend, e.g. the south-west Cheonan approach.
  if(!best&&hub){
   const frontier=[{vertex,points:[start],edges:[],length:0,dir:arrive}];
   const visited=new Map([[vertex,0]]);
   while(frontier.length){
    frontier.sort((a,b)=>a.length-b.length);
    const state=frontier.shift();
    if(state.edges.length>=6||state.length>500)continue;
    for(const missing of hiddenAt.get(state.vertex)||[]){
     const backward=id(missing.b)===state.vertex,dir=missing.unit.map(v=>backward?-v:v);
     if(dot(state.dir,dir)<.15)continue;
     const endpoint=backward?missing.a:missing.b,k=id(endpoint),m=metric(endpoint),travel=state.length+missing.d;
     if(travel>500||travel>=(visited.get(k)??Infinity)||distance(m,hub.center)>hub.radius+200)continue;
     if(degree.has(k))continue; // exact connections are handled without taper
     visited.set(k,travel);
     const path=[...state.points,endpoint],chain=[...state.edges,missing];
     const back=m.map((v,i)=>v-dir[i]*Math.min(45,missing.d));
     for(const target of targets.near(m,165)){
      if(target.k===incoming.k||Math.abs(dot(dir,target.unit))<.96)continue;
      const direction=dot(dir,target.unit)>=0?1:-1,q0=projection(m,target),qBack=projection(back,target);
      const targetFamilies=target.families,sourceFamilies=missing.families;
      if(sourceFamilies?.size&&targetFamilies.size&&![...sourceFamilies].some(f=>targetFamilies.has(f))&&!hub.spine.some(e=>e.k===target.k))continue;
      if(q0.d>Math.min(65,hub.tolerance)||qBack.d>Math.min(100,hub.tolerance))continue;
      const t=Math.max(0,Math.min(1,q0.t+direction*Math.max(25,Math.min(95,q0.d*1.8+25))/target.d));
      const q=target.ma.map((v,i)=>v+target.vec[i]*t),advance=dot(dir,delta(m,q)),length=distance(m,q);
      if(advance<8||length>145)continue;
      const cost=travel+q0.d*2+length+(hub.spine.some(e=>e.k===target.k)?0:40);
      if(!best||cost<best.cost)best={target,t,q,dir,direction,advance,length,cost,missing:chain[0],prefix:path,origin:m};
     }
     if(!best||travel<best.cost)frontier.push({vertex:k,points:path,edges:chain,length:travel,dir});
    }
   }
  }
  if(!best)continue;
  const {target,t,q,dir,direction,length}=best;
  const origin=best.origin||p,anchor=best.prefix?.at(-1)||start;
  const end=t<=1e-9?target.a:t>=1-1e-9?target.b:interpolate(target.a,target.b,t);
  const control=Math.min(length*.33,85);
  const c1=origin.map((v,i)=>v+dir[i]*control),c2=q.map((v,i)=>v-target.unit[i]*direction*control);
  const curve=[anchor];
  const steps=Math.max(2,Math.min(6,Math.ceil(length/25)));
  for(let j=1;j<steps;j++){
   const u=j/steps,v=1-u;
   curve.push(geographic(origin.map((x,i)=>v*v*v*x+3*v*v*u*c1[i]+3*v*u*u*c2[i]+u*u*u*q[i])));
  }
  curve.push(end);
  if(t>1e-9&&t<1-1e-9)addAt(split,target.k,{t,point:end,target});
  if(best.prefix)approachPrefixes.push(best.prefix);
  joins.push({path:curve,from:start,source:best.missing.k,representative:target.k,offset:projection(origin,target).d,scope:hub?'station':'parallel'});
 }
 // Some throat turnouts are not parallel and must keep their actual
 // saved curve. For any still open end, follow exact missing source
 // vertices for a short distance back to the displayed network. This
 // never extends over an unverified gap or creates an inferred crossing.
 const restored=[],restoredKeys=new Set(),joined=new Set(joins.map(j=>id(j.from)));
 for(const [vertex,incident] of [...degree]){
  if(degree.get(vertex)?.length!==1||joined.has(vertex)||!hiddenAt.has(vertex))continue;
  const incoming=incident[0],start=id(incoming.a)===vertex?incoming.a:incoming.b;
  const p=metric(start),hub=hubAreas.find(h=>distance(p,h.center)<=h.radius+100);
  const cap=hub?450:300;
  const frontier=[{vertex,points:[start],length:0,edges:[]}],bestDistance=new Map([[vertex,0]]);
  let found=null;
  while(frontier.length){
   frontier.sort((a,b)=>a.length-b.length);
   const state=frontier.shift();
   if(state.vertex!==vertex&&degree.has(state.vertex)){
    const outlet=degree.get(state.vertex);
    const diverges=outlet.some(edge=>Math.abs(dot(edge.unit,incoming.unit))<.94);
    if(state.vertex!==id(incoming.a)&&state.vertex!==id(incoming.b)&&
       (diverges||state.edges.some(e=>!hidden.has(e.k)&&!suppressed.has(e.k)))){
     found=state;break;
    }
    continue;
   }
   if(state.edges.length>=10)continue;
   for(const e of hiddenAt.get(state.vertex)||[]){
    if(restoredKeys.has(e.k))continue;
    const next=id(e.a)===state.vertex?e.b:e.a,k=id(next),total=state.length+e.d;
    const previous=state.points.at(-2)|| (id(incoming.a)===vertex?incoming.b:incoming.a);
    const inVector=delta(metric(previous),metric(state.points.at(-1)));
    const outVector=delta(metric(state.points.at(-1)),metric(next));
    if(dot(inVector,outVector)<-.2*norm(inVector)*norm(outVector))continue;
    if(total>cap||total>=(bestDistance.get(k)??Infinity))continue;
    if(hub&&distance(metric(next),hub.center)>hub.radius+150)continue;
    bestDistance.set(k,total);
    frontier.push({vertex:k,points:[...state.points,next],length:total,edges:[...state.edges,e]});
   }
  }
  if(found){
   for(const e of found.edges){restoredKeys.add(e.k);addAt(degree,id(e.a),e);addAt(degree,id(e.b),e);}
   restored.push(found.points);
  }
 }
 if(restored.length||approachPrefixes.length){displayPaths=railDisplayStroke([...displayPaths,...restored,...approachPrefixes]);sourcePaths=displayPaths;}
 if(joins.length){
  // Insert the exact merge anchor in the representative before drawing its
  // taper. Both strokes retain their shared anchor through zoom rendering.
  displayPaths=displayPaths.map(path=>{
   const result=[path[0]];
   for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],parts=split.get(edgeId(a,b));
    if(parts){
     const forward=id(a)===id(parts[0].target.a);
     for(const part of [...parts].sort((a,b)=>(a.t-b.t)*(forward?1:-1)))
      if(id(result.at(-1))!==id(part.point))result.push(part.point);
    }
    result.push(b);
   }
   return result;
  });
  displayPaths=railDisplayStroke([...displayPaths,...joins.map(j=>j.path)]);
 }
 // Rebuild the painting index with the final display strokes. The geometry
 // supplied to railway calculations still comes from the original graph.
 displayIndex=indexEdges(120);
 for(const path of displayPaths)for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],ma=metric(a),mb=metric(b),vec=delta(ma,mb),d=norm(vec);
  if(d>1e-6)displayIndex.add({a,b,ma,mb,vec,d,unit:vec.map(v=>v/d)});
 }
 // Only marker/label painting is projected. Coordinates used for train
 // operations, station lookup and the original rail graph never change.
 function snap(coord,heading=coord?.heading){
  if(!Number.isFinite(coord?.lon)||!Number.isFinite(coord?.lat))return coord;
  const p=metric([coord.lon,coord.lat]);
  const u=Number.isFinite(heading)?[Math.cos(heading*Math.PI/180),-Math.sin(heading*Math.PI/180)]:null;
  let best=null;
  const hub=hubAreas.filter(h=>distance(p,h.center)<=h.radius).sort((a,b)=>distance(p,a.center)-distance(p,b.center))[0];
  const limit=hub?.tolerance||tolerance;
  for(const e of (hub?hub.spine:displayIndex.near(p,limit))){
   if(u&&Math.abs(dot(u,e.unit))<.95)continue;
   const q=projection(p,e);
   if(q.d<=limit&&(!best||q.d<best.d))best=q;
  }
  if(!best&&hub)for(const e of displayIndex.near(p,tolerance)){
   if(u&&Math.abs(dot(u,e.unit))<.95)continue;
   const q=projection(p,e);
   if(q.d<=tolerance&&(!best||q.d<best.d))best=q;
  }
  if(!best||best.d<1e-5)return coord;
  return {...coord,lon:best.e.a[0]+(best.e.b[0]-best.e.a[0])*best.t,lat:best.e.a[1]+(best.e.b[1]-best.e.a[1])*best.t};
 }
 const stationPositions=new Map();
 function snapStation(coord,name,trackAnchor){
  if(!Number.isFinite(coord?.lon)||!Number.isFinite(coord?.lat))return null;
  const point=stationAnchors.get(name)||stationAnchors.get(id([coord.lon,coord.lat]));
  const origin=point||(trackAnchor&&[trackAnchor.lon,trackAnchor.lat])||[coord.lon,coord.lat];
  const order=JSON.stringify([name,coord.lon,coord.lat,origin]);
  if(stationPositions.has(order))return stationPositions.get(order);
  const p=metric(origin),station=metric([coord.lon,coord.lat]);
  const candidates=displayIndex.near(p,370);
  let best=null;
  for(const edge of candidates){
   const q=projection(p,edge);
   if(q.d>370||distance(station,q.q)>420||best&&q.d>=best.d)continue;
   best=q;
  }
  let result=null;
  if(best){
   const {e,t}=best;
   const projected=stationTrackProjection(origin,e.a,e.b,400)?.point;
   const located=projected?
    ([e.a,e.b].find(endpoint=>length(metric(endpoint),metric(projected))<.001)||projected):
    (t<.5?e.a:e.b);
   result={...coord,lon:located[0],lat:located[1]};
  }
  stationPositions.set(order,result);
  return result;
 }
 return {paths:displayPaths,snap,snapStation,joins,sourcePaths};
}
