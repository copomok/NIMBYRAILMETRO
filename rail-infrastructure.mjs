// Both maps consume the same physical layers. Display repairs never become routing edges.
export function railLayers(geometry,mainline) {
  const paths=rows=>(rows||[]).map(r=>r.geometry).filter(p=>Array.isArray(p)&&p.length>1);
  const topologyGeometry=paths(mainline?.topologyLinks);
  const recoveredDisplayGeometry=paths(mainline?.recoveredDisplayTracks);
  const routingGeometry=topologyGeometry.length ? geometry.concat(topologyGeometry) : geometry;
  const renderGeometry=recoveredDisplayGeometry.length ? routingGeometry.concat(recoveredDisplayGeometry) : routingGeometry;
  return {geometry,topologyGeometry,recoveredDisplayGeometry,routingGeometry,renderGeometry};
}

// Use source coordinates, not indices in the save. These are physical tracks, independent of services.
export function junctionTracks(geometry) {
  const keys={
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
