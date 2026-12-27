import { sharedPreviewApproximations, sharedPreviewSource } from "./shared-preview-approximations.mjs";

// 표시 전용. 역간 승객 경로와 무관하며 원본 선로에는 연결을 쓰지 않는다.
// 저장 좌표의 근사 미터 단위로 각도와 거리 제한을 계산한다.
const vector = (a,b) => [(b[0]-a[0])*88000, (b[1]-a[1])*111000];
const length = v => Math.hypot(...v);
const dist = (a,b) => length(vector(a,b));
const dot = (a,b) => a[0]*b[0] + a[1]*b[1];
function unit(a,b) {
  const v = vector(a,b);
  return v.map(x => x / (length(v) || 1));
}
function blend(a,b,t) {
  return a.map((v,i) => v + (b[i]-v)*t);
}

// 접선이 끊긴 쪽으로 향할 때만 사용하고, 제어점은 간격의 1/3 이내로 제한한다.
export function bridge(a,b,prev,next) {
  const dir = unit(a,b), span = dist(a,b)/3;
  function control(p, tangent, sign) {
    const v = tangent && dot(tangent,dir)>0 ? tangent : dir;
    return p.map((x,k) => x + sign*v[k]*span/[88000,111000][k]);
  }
  const c = control(a,prev && unit(prev,a),1);
  const d = control(b,next && unit(b,next),-1);
  return Array.from({length:8},(_,i) => {
    const t = (i+1)/8, mid = blend(c,d,t);
    return blend(blend(blend(a,c,t),mid,t),blend(mid,blend(d,b,t),t),t);
  });
}

function trackGraph(geometry, stations, junctions=false) {
  const nodes = new Map(), grid = new Map();
  const cell = ([x,y]) => [Math.floor(x*220),Math.floor(y*280)];
  function node(p) {
    const key = String(p);
    if (!nodes.has(key)) {
      const n = {p, edges:new Set(), repairs:[]};
      nodes.set(key,n);
      const id = String(cell(p));
      if (!grid.has(id)) grid.set(id,[]);
      grid.get(id).push(n);
    }
    return nodes.get(key);
  }
  function nearby(p) {
    const [x,y] = cell(p), found = [];
    for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++)
      found.push(...(grid.get(i+","+j) || []));
    return found;
  }
  // 긴 선분 중간에 있는 승강장의 수선 발을 추가한다. 교차한 다른 선로에는 연결하지 않는다.
  const stationCells = new Map();
  for (const s of Object.values(stations)) {
    const p = s.game?.xy ?? s.xy, key = String(cell(p));
    if (!stationCells.has(key)) stationCells.set(key, []);
    stationCells.get(key).push(p);
  }
  function join(a,b) {
    a.edges.add(b);
    b.edges.add(a);
  }
  // 분기선 끝이 본선의 긴 선분 중간에 정확히 닿는 경우만 원본 접속으로 처리한다.
  const ends=new Map();
  if (junctions) for (const path of geometry) for (const p of [path[0],path.at(-1)]) {
    if (!p) continue;
    const id=String(cell(p));
    if (!ends.has(id)) ends.set(id,new Set());
    ends.get(id).add(node(p));
  }
  const seen = new Set();
  for (const path of geometry) {
    for (let i=1;i<path.length;i++) {
      const a=node(path[i-1]), b=node(path[i]);
      if (a===b) continue;
      const key=[String(a.p),String(b.p)].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const v=vector(a.p,b.p), size=length(v), splits=[];
      if (size>90 || (junctions && size>2)) {
        const [x,y]=cell(a.p), [u,w]=cell(b.p);
        for (let j=Math.min(x,u)-1;j<=Math.max(x,u)+1;j++)
          for (let k=Math.min(y,w)-1;k<=Math.max(y,w)+1;k++) {
            for (const n of ends.get(j+","+k) || []) {
              const t=dot(vector(a.p,n.p),v)/(size*size);
              if (t>0 && t<1 && dist(n.p,blend(a.p,b.p,t))<.09)
                splits.push({t,source:n,p:n.p});
            }
            if (size<=90) continue;
            for (const p of stationCells.get(j+","+k) || []) {
              const t=dot(vector(a.p,p),v)/(size*size);
              if (Math.min(t,1-t)*size<10) continue;
              const q=blend(a.p,b.p,t);
              if (dist(p,q)<100) splits.push({t,p:q,edges:new Set(),repairs:[]});
            }
        }
      }
      let last=a;
      for (const split of splits.sort((a,b)=>a.t-b.t)) {
        if (split.source) {
          if (last!==split.source) join(last,split.source);
          last=split.source;
          continue;
        }
        if (dist(split.p,last.p)<1) continue;
        const id=String(cell(split.p));
        if (!grid.has(id)) grid.set(id,[]);
        grid.get(id).push(split);
        join(last,split);
        last=split;
      }
      join(last,b);
    }
  }
  // 가까운 교차 선로가 아닌 서로 마주 보는 단절 끝점만 후보로 둔다.
  for (const a of nodes.values()) {
    if (a.edges.size !== 1) continue;
    const [back] = a.edges;
    const tangent = unit(back.p,a.p);
    for (const b of nearby(a.p)) {
      if (a===b || b.edges.size!==1 || back===b || dist(a.p,b.p)>180) continue;
      const [front] = b.edges;
      const step = unit(a.p,b.p), out = unit(b.p,front.p);
      if (dot(tangent,step)>.8 && dot(step,out)>.8 && dot(tangent,out)>.72)
        a.repairs.push(b);
    }
  }
  return nearby;
}

// 인접한 두 역 전용 회랑에서만 탐색한다. 지나친 우회, 역행, 다른 역 경유는 제외한다.
function search(a,b,nearby,excluded,retry=false,anchor=null,exits=null) {
  const direct = dist(a,b);
  if (direct < 10) return;
  const axis = unit(a,b), radius = retry ? Math.min(450,direct*.27) : Math.min(310,direct*.22);
  const width = retry ? Math.min(2500,180+direct*.32) : Math.min(1600, 120 + direct*.24);
  const best = new Map(), queue = [];
  let winner, limit = direct*(retry ? 1.85 : 1.65);
  function offer(node, cost, prev, gap = false) {
    const remaining = dist(node.p,b);
    const score = cost + remaining;
    if (score>=limit || cost >= (best.get(node)?.cost ?? Infinity)) return;
    const item = {node, cost, score, prev, gap};
    best.set(node,item);
    let lo=0, hi=queue.length;
    while (lo<hi) {
      const k=(lo+hi)>>1;
      if (queue[k].score>score) lo=k+1;
      else hi=k;
    }
    queue.splice(lo,0,item);
  }
  for (const n of nearby(a)) {
    const d = dist(a,n.p);
    if (d<=radius && (!anchor || dist(n.p,anchor)<.01)) offer(n,d*1.6,null);
  }
  while (queue.length) {
    const item = queue.pop();
    if (item.score>=limit) break;
    if (best.get(item.node)!==item) continue;
    const {node,prev,cost} = item;
    const remaining = dist(node.p,b);
    if ((!exits || exits.includes(node)) && remaining<=radius && prev && !item.gap && cost+1.6*remaining<limit) {
      winner=item;
      limit=cost+1.6*remaining;
    }
    // 재탐색에서는 분기점과 단절점 사이의 짧은 틈도 양쪽 접선이 일치할 때만 허용한다.
    const candidates = new Set([...node.edges,...node.repairs]);
    if (retry && prev && !item.gap) {
      const incoming=unit(prev.node.p,node.p);
      for (const n of nearby(node.p)) {
        if (n===node || candidates.has(n)) continue;
        const d=dist(node.p,n.p);
        if (d>Math.min(360,direct*.15) || d<1) continue;
        const axisGap=unit(node.p,n.p);
        if (dot(axisGap,incoming)<.87 || dot(axisGap,axis)<.4) continue;
        if ([...n.edges].some(m=>dot(axisGap,unit(n.p,m.p))>.87)) candidates.add(n);
      }
    }
    for (const n of candidates) {
      if (n===prev?.node || excluded.has(n)) continue;
      const gap = !node.edges.has(n);
      if (gap && (anchor || !prev || item.gap)) continue;
      const v = vector(a,n.p);
      if (Math.abs(v[0]*axis[1]-v[1]*axis[0])>width) continue;
      const dir = unit(node.p,n.p);
      if (dot(dir,axis)<(retry ? -.5 : -.28)) continue;
      const turn = prev ? dot(unit(prev.node.p,node.p),dir) : dot(axis,dir);
      if (turn<-.1 || (item.gap && turn<.8)) continue;
      const d = dist(node.p,n.p);
      offer(n,cost+d+(1-turn)*60+(gap ? 80+d*1.8 : 0),item,gap);
    }
  }
  if (!winner) return;
  const chain = [];
  for (let i=winner;i;i=i.prev) chain.push(i);
  return chain.reverse();
}

function partialConnection(start,end,nearby,excluded) {
  const span=dist(start,end);
  if (span<150) return;
  function fronts(a,b) {
    const axis=unit(a,b), best=new Map(), queue=[];
    for (const n of nearby(a)) {
      const d=dist(a,n.p);
      if (d<Math.min(230,span*.18) && !excluded.has(n))
        queue.push({node:n,cost:d*2,length:0});
    }
    for (let i=0;i<queue.length && i<3000;i++) {
      const item=queue[i], n=item.node;
      if (best.get(n)?.cost<=item.cost) continue;
      best.set(n,item);
      for (const next of n.edges) {
        if (excluded.has(next) || next===item.prev?.node) continue;
        const dir=unit(n.p,next.p), d=dist(n.p,next.p);
        const turn=dot(dir,item.prev ? unit(item.prev.node.p,n.p) : axis);
        if (turn<.5 || dot(dir,axis)<.1 || item.length+d+dist(next.p,b)>span*1.32) continue;
        queue.push({node:next,prev:item,cost:item.cost+d+80*(1-turn),length:item.length+d});
      }
    }
    return [...best.values()].filter(p=>p.prev && p.length>span*.04)
      .sort((x,y)=>x.cost+dist(x.node.p,b)-y.cost-dist(y.node.p,b)).slice(0,220);
  }
  const left=fronts(start,end),right=fronts(end,start);
  let result,limit=span*1.65;
  for (const l of left) for (const r of right) {
    const a=l.node.p,b=r.node.p,d=dist(a,b);
    if (d<1 || d>Math.min(1300,span*.42) || l.length+r.length<span*.5) continue;
    const dir=unit(a,b), enter=dot(unit(l.prev.node.p,a),dir), exit=dot(dir,unit(b,r.prev.node.p));
    if (Math.min(enter,exit)<.78 || dot(dir,unit(start,end))<.45) continue;
    const cost=l.cost+r.cost+d*(2.1-enter*.25-exit*.25);
    if (cost>=limit) continue;
    limit=cost;
    result=[];
    for (let p=l;p;p=p.prev) result.unshift({node:p.node});
    for (let p=r;p;p=p.prev) result.push({node:p.node,gap:p===r});
  }
  return result;
}

// 개봉서정선 서정—진목은 실제 저장본의 남쪽 우회 선로를 이용한다.
// 공유 지도는 독립 검증 자료이며, 아래 경로는 최신 저장본의 정확한 연속 좌표만 사용한다.
// 기준 접속점 또는 운행 계통이 달라지면 보정을 적용하지 않는다.
function verifiedSeojeongJinmok(geometry, keys, verified, start, end) {
  const key=JSON.stringify(["개봉서정선","서정","진목"]);
  if(keys.length!==1 || keys[0]!==key || !verified.has(key))return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const origin=[127.055854,37.066393], junction=[127.056365,37.066302],
    destination=[127.130596,37.099667];
  const source=geometry.find(p=>same(p[0],[126.788589,37.448926]) &&
    same(p.at(-1),[127.129163,37.102969]));
  const connector=geometry.some(p=>p.some((x,i)=>i>0 &&
    ((same(p[i-1],origin)&&same(x,junction))||(same(p[i-1],junction)&&same(x,origin)))));
  if(!source || !connector || dist(start,origin)>200 || dist(end,destination)>200)return;
  const first=source.findIndex(p=>same(p,junction)),
    last=source.findIndex((p,i)=>i>first&&same(p,destination));
  if(first<0||last<=first)return;
  const points=[origin,...source.slice(first,last+1)].filter((p,i,list)=>!i||!same(p,list[i-1]));
  const routeLength=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
  if(!points.some(p=>same(p,[127.142163,37.07218])) ||
    routeLength<dist(start,end)*1.3 || routeLength>dist(start,end)*1.7)return;
  return points.map(p=>({node:{p}}));
}

// 남북선 면목—중랑은 두 역의 수선 발이 하나의 연속 원본 선형 위에 있다.
// 역 중심 자체를 선로 접속점으로 사용하거나 교차 선형을 연결하지 않는다.
function verifiedMyeonmokJungnang(geometry,keys,verified,start,end) {
  const key=JSON.stringify(["남북선","면목","중랑"]);
  if(keys.length!==1 || keys[0]!==key || !verified.has(key))return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const path=geometry.find(p=>same(p[0],[127.002967,37.559345])&&
    same(p.at(-1),[127.101312,37.546042]));
  if(!path)return;
  function projection(point,a,b) {
    const v=vector(a,b), to=vector(a,point), n=dot(v,v);
    if(!n)return;
    const t=dot(v,to)/n;
    if(t<=0||t>=1)return;
    const p=blend(a,b,t);
    return dist(point,p)<=20?p:undefined;
  }
  const beg=path.findIndex((p,i)=>i+1<path.length&&
    same(p,[127.095109,37.586337])&&same(path[i+1],[127.093253,37.583273]));
  const fin=path.findIndex((p,i)=>i+1<path.length&&
    same(p,[127.081387,37.596748])&&same(path[i+1],[127.08789,37.596529]));
  if(beg<0||fin<0||beg<=fin)return;
  const a=projection(start,path[beg],path[beg+1]), b=projection(end,path[fin],path[fin+1]);
  if(!a||!b)return;
  const points=[a,...path.slice(fin+1,beg+1).reverse(),b]
    .filter((p,i,list)=>!i||!same(p,list[i-1]));
  const routeLength=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
  if(!points.some(p=>same(p,[127.098319,37.592927])) ||
    routeLength<dist(start,end)*1.3 || routeLength>dist(start,end)*1.6)return;
  return points.map(p=>({node:{p}}));
}

// 고남-합덕 통근 서산—승산: 공유본에서 확인한 북쪽 우회와 일치하는
// 최신 저장본의 단일 연속 선형. 역 중심과 원본의 연결은 표시용 끝단만 허용한다.
function verifiedSeosanSeungsan(geometry,keys,verified,start,end) {
  const key=JSON.stringify(["고남-합덕 통근","서산","승산"]);
  if(keys.length!==1 || keys[0]!==key || !verified.has(key))return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const path=geometry.find(p=>same(p[0],[126.546294,36.880587])&&
    same(p.at(-1),[126.454567,36.78566]));
  if(!path)return;
  const junction=[126.454987,36.785928];
  const approach=geometry.find(p=>same(p[0],junction)&&same(p.at(-1),[126.306401,36.746817]));
  if(!approach)return;
  const begin=path.findIndex(p=>same(p,junction));
  const tail=approach.findIndex((p,i)=>i+1<approach.length&&same(p,junction)&&
    same(approach[i+1],[126.410402,36.770561]));
  if(tail<0)return;
  const vectorToTaean=vector(approach[tail],approach[tail+1]);
  const entryT=dot(vector(approach[tail],start),vectorToTaean)/dot(vectorToTaean,vectorToTaean);
  if(entryT<=0||entryT>=1)return;
  const entry=blend(approach[tail],approach[tail+1],entryT);
  if(dist(start,entry)>60)return;
  const last=path.findIndex((p,i)=>i+1<path.length&&same(p,[126.546294,36.880587])&&
    same(path[i+1],[126.506542,36.882049]));
  if(last<0||begin<=last)return;
  const a=path[last],b=path[last+1],v=vector(a,b);
  const t=dot(vector(a,end),v)/dot(v,v);
  if(t<=0||t>=1)return;
  const projection=blend(a,b,t);
  if(dist(end,projection)>35)return;
  const points=[entry,...path.slice(last+1,begin+1).reverse(),projection]
    .filter((p,i,list)=>!i||!same(p,list[i-1]));
  const routeLength=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
  if(!points.some(p=>same(p,[126.488909,36.861052]))||
    routeLength<dist(start,end)*1.15||routeLength>dist(start,end)*1.25)return;
  return points.map(p=>({node:{p}}));
}

// 두 역을 지나는 동일 원본의 연속 선형만 사용한다. 분기 연결은 정확히
// 같은 좌표에서 맞닿아 있는 현 저장본의 두 선형에 한정한다.
function verifiedCurrentPair(geometry,keys,verified,start,end) {
  if(!keys.every(k=>verified.has(k)))return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const has=(p,coords)=>{
    const unique=p.filter((v,i)=>!i||!same(v,p[i-1]));
    const includes=run=>unique.some((_,i)=>run.every((v,j)=>unique[i+j]&&same(v,unique[i+j])));
    return includes(coords)||includes([...coords].reverse());
  };
  const run=(path,limits,ratios)=>{
    const project=(point,a,b,limit)=>{
      const v=vector(a,b),t=dot(vector(a,point),v)/dot(v,v);
      if(t<=0||t>=1)return;
      const p=blend(a,b,t);
      return dist(p,point)<=limit?p:undefined;
    };
    const a=project(start,path[0],path[1],limits[0]),
      b=project(end,path.at(-2),path.at(-1),limits[1]);
    if(!a||!b)return;
    const points=[a,...path.slice(1,-1),b];
    const len=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
    if(len<dist(start,end)*ratios[0]||len>dist(start,end)*ratios[1])return;
    return points.map(p=>({node:{p}}));
  };
  if(keys.length===1&&keys[0]===JSON.stringify(["강서선","장기노오지","풍무"])) {
    // 현 raw 975와 2367의 동일 분기 좌표. 선로 사이 근접 연결은 사용하지 않는다.
    const junction=[126.736241,37.576604];
    const a=[[126.755425,37.573815],junction], b=[junction,[126.721264,37.578353],[126.722107,37.604242]];
    if(!geometry.some(p=>has(p,a))||!geometry.some(p=>has(p,b)))return;
    return run([a[0],...b],[65,20],[1.25,1.35]);
  }
  if(keys.length===1&&keys[0]===JSON.stringify(["수원외곽순환선","고색","호매실"])) {
    // 현 raw 2937의 긴 선분 내부에 raw 10058 끝점이 반올림 오차(0.09m)
    // 이내로 닿는다. 공유본에서도 동일 접속점이 확인되었다. 역행 없이 잘라 쓴다.
    const a=[126.98131,37.250805], b=[126.966992,37.247332], junction=[126.970111,37.248088];
    const main=geometry.find(p=>has(p,[a,b,[126.954942,37.237924]]));
    const branch=geometry.find(p=>same(p[0],[126.940425,37.289769])&&same(p.at(-1),junction)&&
      has(p,[[126.949557,37.270412],[126.949257,37.268056],[126.949117,37.267009]]));
    if(!main||!branch)return;
    const v=vector(a,b),t=dot(vector(a,start),v)/dot(v,v),j=dot(vector(a,junction),v)/dot(v,v);
    if(t<=0||j<=t||j>=1)return;
    const entry=blend(a,b,t);
    if(dist(start,entry)>5||dist(junction,blend(a,b,j))>.09)return;
    const k=branch.findIndex((p,i)=>i+1<branch.length&&same(p,[126.949557,37.270412])&&same(branch[i+1],[126.949257,37.268056]));
    if(k<0)return;
    const x=branch[k+1],y=branch[k],w=vector(x,y),u=dot(vector(x,end),w)/dot(w,w);
    if(u<=0||u>=1)return;
    const exit=blend(x,y,u);
    if(dist(exit,end)>5)return;
    const points=[entry,...branch.slice(k+1).reverse(),exit]
      .filter((p,i,list)=>!i||!same(p,list[i-1]));
    const len=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
    if(len<dist(start,end)*1.35||len>dist(start,end)*1.5)return;
    return points.map(p=>({node:{p}}));
  }
  if(keys.length===2&&["경부선","고남-합덕 통근"].every(l=>keys.includes(JSON.stringify([l,"당진","합덕"])))) {
    // 현 raw 698/699의 공통 본선, 동일 좌표 접속. 승강장/방면을 판정하지 않는다.
    const junction=[126.759283,36.802914];
    const a=[[126.635984,36.883722],[126.704008,36.88161],[126.735217,36.862822],
      [126.740944,36.834534],junction];
    const b=[junction,[126.76303,36.79776]];
    if(!geometry.some(p=>has(p,a))||!geometry.some(p=>has(p,b)))return;
    return run([...a,b[1]],[15,15],[1.15,1.2]);
  }
}

// 동일 저장 파일(9ef9...1530)의 2026-11-02 초기 추출(75be4c2, 5m 단순화)에서
// 후속 추출 시 누락된 연속 경로를 복원한다. 구버전 공유 지도는 독립 형태 확인에만 사용했다.
// 저장본 SHA, 운행 계통, 현재 원본에 남은 정확한 좌표 지문을 모두 확인한다.
function recoveredSameSaveTrace(geometry,keys,verified,start,end,mapSource) {
  if(mapSource!=="9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530"||
    keys.length!==1||!verified.has(keys[0]))return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  const contains=(p,coords)=>coords.every(c=>p.some(q=>same(c,q)));
  let path,limits,ratios;
  if(keys[0]===JSON.stringify(["광주남원선","고달","수지"])) {
    // 이전 raw path 1131. 현재 raw 1597에서 굽이 좌표 하나가 누락된 동일 선형.
    if(!geometry.some(p=>same(p[0],[127.30252,35.281125])&&
      same(p.at(-1),[127.373141,35.370493])&&
      contains(p,[[127.324503,35.299098],[127.338766,35.310253],[127.355571,35.322782]])))return;
    path=[[127.324503,35.299098],[127.338766,35.310253],
      [127.355571,35.322782],[127.373737,35.344904]];
    limits=[5,75]; ratios=[.98,1.05];
  } else if(keys[0]===JSON.stringify(["안산안양선","새솔","원시"])) {
    // 이전 raw path 5721. 현재 raw 9091/8643/8646에 남은 교차하지 않는 동일 지문.
    if(!geometry.some(p=>contains(p,[[126.816292,37.286627],[126.814902,37.287587]]))||
      !geometry.some(p=>contains(p,[[126.806808,37.287882],[126.803921,37.288011],
        [126.795956,37.289658],[126.788057,37.291775],[126.783879,37.295907]]))||
      !geometry.some(p=>contains(p,[[126.78826,37.305887],[126.790916,37.311441]])))return;
    path=[[126.81809,37.285276],[126.815315,37.287361],[126.814902,37.287587],
      [126.814386,37.287757],[126.813711,37.287863],[126.806808,37.287882],
      [126.803921,37.288011],[126.795956,37.289658],[126.788057,37.291775],
      [126.783879,37.295907],[126.78826,37.305887]];
    limits=[2,20]; ratios=[1.2,1.3];
  } else if(keys[0]===JSON.stringify(["안산안양선","서울대","서울대남부"])) {
    // 이전 raw path 5012, 현 raw 10229/10231/11282의 동일 지문.
    if(!geometry.some(p=>contains(p,[[126.946989,37.471973]]))||
      !geometry.some(p=>contains(p,[[126.948252,37.465055]]))||
      !geometry.some(p=>contains(p,[[126.949736,37.452092],[126.949477,37.449641]])))return;
    path=[[126.946989,37.471973],[126.948252,37.465055],[126.94896,37.461765],
      [126.949238,37.459342],[126.949225,37.457347],[126.949876,37.454703],
      [126.949736,37.452092],[126.949477,37.449641],[126.94925,37.442883]];
    limits=[5,5]; ratios=[.99,1.05];
  } else if(keys[0]===JSON.stringify(["전남선","계림","나산"])) {
    // 동일 저장본 이전 raw 1814의 긴 선분과 7253의 진입부. 현 raw 731/11098
    // 좌표 지문과 두 접속점의 반올림 오차(0.09m 이내)를 확인했다.
    const entry=[[126.713249,35.101295],[126.68057,35.100886],[126.667745,35.102612]];
    const exit=[[126.602989,35.111766],[126.607355,35.111736]];
    if(!geometry.some(p=>contains(p,entry))||!geometry.some(p=>contains(p,exit)))return;
    const junctionA=[126.67331,35.101863], junctionB=[126.609602,35.111654];
    const middle=[126.632437,35.111637], far=[126.587497,35.11167];
    function contact(p,a,b) {
      const v=vector(a,b),t=dot(vector(a,p),v)/dot(v,v);
      return t>0&&t<1&&dist(p,blend(a,b,t))<=.09;
    }
    if(!contact(junctionA,entry[1],entry[2])||!contact(junctionB,middle,far))return;
    // 같은 이전 원본 1814가 나산을 지나 함평까지 이어지는 것도 확인했다.
    // 양쪽 역간 표시가 나산의 동일 원본 투영점을 사용하도록 한다.
    path=[entry[0],entry[1],junctionA,middle,far];
    limits=[7,2]; ratios=[1.005,1.025];
  } else if(keys[0]===JSON.stringify(["전남선","나산","함평"])) {
    // 이전 raw 1814와 1823은 동일 좌표에서 접속한다. 나산 원본의
    // 승강장 주변 단편, 함평 쪽 현재 raw 2487 좌표 지문과 공유본을 확인했다.
    if(!geometry.some(p=>contains(p,[[126.602989,35.111766],[126.607355,35.111736]]))||
       !geometry.some(p=>contains(p,[[126.555546,35.103062],[126.514012,35.063206]])))return;
    path=[[126.632437,35.111637],[126.587497,35.11167],[126.572398,35.108548],
      [126.555546,35.103062],[126.516626,35.067672],[126.514012,35.063206]];
    limits=[2,5]; ratios=[1.05,1.08];
  } else return;
  function project(point,a,b,limit) {
    const v=vector(a,b),t=dot(vector(a,point),v)/dot(v,v);
    if(t<=0||t>=1)return;
    const p=blend(a,b,t);
    if(dist(p,point)<=limit)return p;
  }
  const a=project(start,path[0],path[1],limits[0]);
  const b=project(end,path.at(-2),path.at(-1),limits[1]);
  if(!a||!b)return;
  const points=[a,...path.slice(1,-1),b];
  const len=points.slice(1).reduce((sum,p,i)=>sum+dist(points[i],p),0);
  if(len<dist(start,end)*ratios[0]||len>dist(start,end)*ratios[1])return;
  return points.map(p=>({node:{p}}));
}

// Older shared tracks and endpoint-guided interpolation are DISPLAY ONLY.
// Keep matched=false and the entire path in gaps; never feed these into the track graph.
function displayApproximation(geometry,a,b,keys,start,end,mapSource) {
  if (mapSource!=="9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530") return;
  const same=(u,v)=>u[0]===v[0]&&u[1]===v[1];
  let source, meta;
  const data=sharedPreviewApproximations[a+"–"+b];
  if (data && keys.length===data.lines.length &&
      data.lines.every(name=>keys.includes(JSON.stringify([name,a,b]))) &&
      dist(start,data.stationXY[0])<10 && dist(end,data.stationXY[1])<10) {
    source=data.points;
    if(dist(start,source[0])>50||dist(end,source.at(-1))>50)return;
    meta={kind:"shared-preview",date:sharedPreviewSource.date,sourceSha256:sharedPreviewSource.sha256};
  } else if(a==="국사봉"&&b==="봉천"&&keys.length===1&&keys[0]===JSON.stringify(["안산안양선",a,b])) {
    // Current source endpoint fragments are present, but continuity is unknown.
    // A short tangent continuation and a single smooth display curve between
    // the actual fragments avoid inventing a physical connection or platform.
    const x=[126.938076,37.497392],y=[126.948733,37.494232];
    const z=[126.945761,37.489797],t=[126.946178,37.488809],u=[126.946609,37.487787],v=[126.946752,37.485813];
    const contains=(p,cs)=>cs.every(c=>p.some(q=>same(c,q)));
    if(!geometry.some(p=>contains(p,[x,y]))||!geometry.some(p=>contains(p,[z,t,u,v])))return;
    const project=(p,x,y)=>{
      const d=vector(x,y),f=dot(vector(x,p),d)/dot(d,d);
      return f>0&&f<1?blend(x,y,f):undefined;
    };
    const entry=project(start,x,y),exit=project(end,u,v);
    if(!entry||!exit||dist(start,entry)>15||dist(end,exit)>10)return;
    const forward=blend(entry,y,Math.min(.2,40/dist(entry,y)));
    source=[entry,forward,...bridge(forward,z,entry,t),t,u,exit];
    meta={kind:"endpoint-interpolation",sourceSha256:mapSource};
  } else return;
  // Taper station-centre alignment over 120 m; no abrupt perpendicular jump at the stop.
  const lengths=[0];
  for(let i=1;i<source.length;i++)lengths.push(lengths[i-1]+dist(source[i-1],source[i]));
  const total=lengths.at(-1),direct=dist(start,end);
  if(total<.9*direct||total>1.9*direct||source.length<3)return;
  const span=Math.min(120,total/3),sa=vector(source[0],start),sb=vector(source.at(-1),end);
  const points=source.map((p,i)=>{
    const w=Math.max(0,1-lengths[i]/span),r=Math.max(0,1-(total-lengths[i])/span);
    return [p[0]+(w*sa[0]+r*sb[0])/88000,p[1]+(w*sa[1]+r*sb[1])/111000];
  });
  points[0]=start;points[points.length-1]=end;
  return {points,meta};
}

export function metroTraces(geometry, stations, lines, verified, shapes, rails, mapSource) {
  const nearby = trackGraph(geometry, stations), result = [];
  const xy = n => stations[n].game?.xy ?? stations[n].xy;
  let expanded;
  const pairs = new Map();
  for (const line of lines) for (const {stations:s} of line.routes)
    for (let i=1;i<s.length;i++) {
      const [a,b] = [s[i-1],s[i]].sort();
      if (a===b) continue;
      const key = JSON.stringify([a,b]);
      if (!pairs.has(key)) pairs.set(key,{a,b,names:new Set(),reverse:s[i-1]!==a,prev:s[i-1]===a?s[i-2]:s[i+1],next:s[i]===b?s[i+1]:s[i-2]});
      pairs.get(key).names.add(line.name);
    }
  for (const {a,b,names,prev,next,reverse} of pairs.values()) {
    const start=xy(a), end=xy(b), points=[start], gaps=[];
    const keys=[...names].map(l=>JSON.stringify([l,a,b]));
    const excluded=new Set();
    for (const n of [prev,next]) if (n && n!==a && n!==b)
      for (const v of nearby(xy(n))) if (dist(v.p,xy(n))<90) excluded.add(v);
    let chain=search(start,end,nearby,excluded);
    const shape=keys.map(k=>shapes[k]).find(Boolean);
    if (!chain && shape) {
      const [id,i,j]=shape;
      const path=geometry[id].slice(Math.min(i,j),Math.max(i,j)+1);
      if (i>j) path.reverse();
      chain=path.map(p=>({node:{p}}));
    }
    if (!chain) {
      chain=search(start,end,nearby,excluded,true);
      // 반대 방향에서 진입하면 분기점에 도달하는 후보 순서가 달라진다.
      if (!chain) {
        const back=search(end,start,nearby,excluded,true);
        if (back) chain=back.map(({node},i)=>({node,gap:back[i+1]?.gap})).reverse();
      }
    }
    if (!chain) {
      // 역 양쪽에서 각각 이어지는 원본을 우선 사용하고 단절부 한 곳만 곡선으로 잇는다.
      expanded ??= trackGraph(geometry,stations,true);
      const blocked=new Set();
      for (const n of [prev,next]) if (n && n!==a && n!==b)
        for (const v of expanded(xy(n))) if (dist(v.p,xy(n))<90) blocked.add(v);
      chain=search(start,end,expanded,blocked) || search(start,end,expanded,blocked,true)
        || partialConnection(start,end,expanded,blocked);
    }
    if (!chain) chain=verifiedSeojeongJinmok(geometry,keys,verified,start,end)
      || verifiedMyeonmokJungnang(geometry,keys,verified,start,end)
      || verifiedSeosanSeungsan(geometry,keys,verified,start,end)
      || recoveredSameSaveTrace(geometry,keys,verified,start,end,mapSource)
      || verifiedCurrentPair(geometry,keys,verified,start,end);
    // 종착역 등 전후 역이 없는 쪽은 주변 선로의 방향만 참고한다.
    function tangent(p,q) {
      const axis=unit(p,q);
      let best=Infinity, direction;
      for (const n of nearby(p)) {
        const d=dist(p,n.p);
        if (d>200) continue;
        for (const m of n.edges) {
          const v=unit(n.p,m.p), alignment=dot(axis,v);
          const score=d+100*(1-Math.abs(alignment));
          if (Math.abs(alignment)>.35 && score<best) {
            best=score;
            direction=p.map((x,k)=>x-Math.sign(alignment)*(m.p[k]-n.p[k]));
          }
        }
      }
      return direction;
    }
    function fill(to,after) {
      if (dist(points.at(-1),to)<.01) return;
      const i=points.length-1;
      let before=points[i-1] ?? (prev && xy(prev));
      if (!chain) {
        const axis=unit(points[i],to);
        if (!before || dot(unit(before,points[i]),axis)<=0) before=tangent(points[i],to);
        if (!after || dot(unit(to,after),axis)<=0) after=tangent(to,points[i]);
      }
      points.push(...bridge(points[i],to,before,after));
      gaps.push([i,points.length-1]);
    }
    const approx=!chain&&displayApproximation(geometry,a,b,keys,start,end,mapSource);
    if (approx) {
      points.splice(0,points.length,...approx.points);
      gaps.push([0,points.length-1]);
    } else if (chain) {
      chain.forEach(({node,gap},i)=>{
        if (!i || gap) fill(node.p,chain[i+1]?.node.p);
        else points.push(node.p);
      });
    }
    fill(end,next && xy(next));
    // 역명 정렬로 구간 방향이 뒤집혀도 병행 노선의 좌우 순서는 유지한다.
    result.push({a,b,names:reverse ? [...names].reverse() : [...names],points,gaps,matched:!!chain,verified:keys.filter(k=>verified.has(k)).length,...(approx ? {approximation:approx.meta} : {})});
  }
  const aligned=alignTracks(result,lines,xy,nearby,verified);
  if (rails) applyCorridors(aligned,rails);

  directionalRails(aligned,nearby);
  return aligned;
}

// 같은 역쌍이라도 인접 운행 구간과 실제로 연결되는 선로가 노선마다 다를 수 있다.
function alignTracks(edges,lines,xy,nearby,verified) {
  const pair=(a,b)=>JSON.stringify([a,b].sort());
  const records=new Map(edges.map(e=>[pair(e.a,e.b),e]));
  const output=new Map();
  for (const line of lines) {
    const links=new Map();
    for (const {stations:s} of line.routes) for (let i=1;i<s.length;i++) {
      const a=s[i-1],b=s[i];
      if (a===b) continue;
      const key=pair(a,b);
      if (!links.has(key)) links.set(key,{edge:records.get(key),adj:new Map()});
      const {adj}=links.get(key);
      for (const [n,m] of [[a,s[i-2]],[b,s[i+1]]]) {
        if (!m || m===a || m===b) continue;
        if (!adj.has(n)) adj.set(n,new Set());
        adj.get(n).add(pair(n,m));
      }
    }
    function entry(edge,n) {
      if (!edge?.matched) return;
      const first=edge.a===n, last=edge.points.length-1;
      const gap=edge.gaps.find(([a,b])=>first ? !a : b===last);
      return edge.points[gap ? gap[first?1:0] : first?0:last];
    }
    for (const item of links.values()) {
      const {a,b}=item.edge;
      const neighbor=n=>{
        const keys=item.adj.get(n);
        if (keys?.size===1) return links.get([...keys][0])?.edge;
      };
      const mismatch=(e,n)=>{
        const p=entry(neighbor(n),n);
        return p ? dist(p,entry(e,n)??xy(n)) : dist(xy(n),entry(e,n)??xy(n));
      };
      for (const [from,to] of [[a,b],[b,a]]) {
        const anchor=entry(neighbor(from),from);
        if (!anchor || dist(anchor,xy(from))>145 || mismatch(item.edge,from)<32) continue;
        const excluded=new Set();
        for (const n of [from,to]) {
          const e=neighbor(n);
          if (!e) continue;
          const other=e.a===n ? e.b : e.a;
          for (const v of nearby(xy(other))) if (dist(v.p,xy(other))<90) excluded.add(v);
        }
        const chain=search(xy(from),xy(to),nearby,excluded,false,anchor);
        if (!chain) continue;
        const raw=chain.map(c=>c.node.p);
        if (from!==a) raw.reverse();
        const points=[xy(a)],gaps=[];
        if (dist(xy(a),raw[0])>.01) {
          points.push(...bridge(xy(a),raw[0],null,raw[1]));
          gaps.push([0,points.length-1]);
        }
        points.push(...raw.slice(1));
        if (dist(points.at(-1),xy(b))>.01) {
          const i=points.length-1;
          points.push(...bridge(points[i],xy(b),points[i-1],null));
          gaps.push([i,points.length-1]);
        }
        const candidate={a,b,points,gaps,matched:true};
        if (mismatch(candidate,to)>mismatch(item.edge,to)+12 ||
            dist(entry(candidate,to),xy(to))>145) continue;
        item.edge=candidate;
      }
    }
    for (const {edge} of links.values()) {
      const {a,b,points}=edge;
      const id=JSON.stringify([a,b,points]);
      if (!output.has(id)) output.set(id,{...edge,names:[],verified:0});
      const e=output.get(id);
      e.names.push(line.name);
      if (verified.has(JSON.stringify([line.name,a,b]))) e.verified++;
    }
  }
  for (const e of output.values()) {
    const order=records.get(pair(e.a,e.b)).names;
    e.names.sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  }
  return [...output.values()];

}

// 선로와 접속부는 Railrink에서 공급한다. 여기서는 정차 계통별로 통과선을 선택한다.
function applyCorridors(edges,r) {
  chungcheongJunction(edges,r.hoedeok);
  seongjuJunction(edges,r.seongju);
  const find=(a,b,line)=> {
    const e=edges.find(e=>e.a===a && e.b===b && e.names.includes(line));
    if (!e) throw Error("운행 계통 확인 필요 "+[a,b,line]);
    return e;
  };
  const project=(p,a,b)=>{
    const v=vector(a,b);
    return blend(a,b,Math.max(0,Math.min(1,dot(vector(a,p),v)/dot(v,v))));
  };
  const east=find("남천안","천안","경부선");
  const i=east.points.findIndex(p=>dist(p,[127.14599,36.805467])<1);
  if (i<0) throw Error("천안 동쪽 끝선 접속점 재확인 필요");
  const [a,b]=r.cheonanEast;
  const station=east.points.at(-1),foot=project(station,a,b);
  east.points=[...east.points.slice(0,i+1),a,foot,...bridge(foot,station,a,null)];
  east.gaps=east.gaps.filter(([,end])=>end<=i);
  east.gaps.push([i+2,east.points.length-1]);
  east.via="남천안";
  const sinbu=find("신부","천안","경부선");
  const west=find("쌍용","천안","경부선");
  const stop=project(sinbu.points.at(-1),...r.sinbu.slice(-2));
  const metroNorth=project(sinbu.points[0],...r.sinbuNorth.slice(0,2));
  Object.assign(sinbu,assemble(sinbu,[
    [metroNorth,...r.sinbuNorth.slice(1)],
    [...r.sinbu.slice(0,-1),stop]
  ]));
  Object.assign(west,assemble(west,[[...west.points.slice(8,16),...r.ssangyong.slice(0,-1),stop]]));

  const line=find("노량진","영등포중앙","경부선");
  const main=line.names.filter(n=>n!=="신강서선");
  line.names=["신강서선"];
  edges.push({...assemble(line,[[...r.yeongdeungpo].reverse()]),names:main});
  const north=[...r.noryangjinNorth,line.points[8]];
  const gtxB=find("구로","서울","GTX-B");
  Object.assign(gtxB,assemble(gtxB,[[gtxB.points[8],...r.guro,...north],...r.hangangLink]));
  const gtxC=find("남목동","서울","GTX-C");
  Object.assign(gtxC,assemble(gtxC,r.mokdong));
  const gyeongui=find("녹사평","서울","경의중앙선");
  const nok=project(gyeongui.points[0],r.seoulSouth[1].at(-1),r.eastOfNoksapyeong[0][0]);
  const approach=[r.seoulSouth[0],[...r.seoulSouth[1],nok]];
  Object.assign(gyeongui,assemble(gyeongui,approach.map(p=>[...p].reverse()).reverse()));
  const gtxA=find("서울","잠실","GTX-A");
  Object.assign(gtxA,assemble(gtxA,[approach[0],[...approach[1],...r.eastOfNoksapyeong.flat()]]));
}

// 충청선 삼각선과 회덕 분기. 배열 번호 대신 원본 선로의 양 끝 좌표를 검증한다.
function chungcheongJunction(edges,rails) {
  const find=(a,b)=>edges.find(e=>e.a===a && e.b===b && e.names.includes("충청선"));
  const east=find("대전","회덕"),west=find("서대전","회덕");
  const cross=find("대전","서대전"),north=find("신탄진","회덕");
  if (!east || !west || !north || !cross) return;
  const {link,fork,trunk}=rails;
  function section(edge,point) {
    const i=edge.points.findIndex(p=>dist(p,point)<1);
    if (i<0) throw Error("충청선 접속점 재확인 필요 "+edge.a);
    return edge.points.slice(0,i+1);
  }
  // 끊어진 접점에만 짧은 접선 곡선을 넣고 원본을 그대로 이어 붙인다.
  function join(points,tail,gaps) {
    const i=points.length-1;
    if (dist(points[i],tail[0])>.1) {
      points.push(...bridge(points[i],tail[0],points[i-1],tail[1]));
      gaps.push([i,points.length-1]);
    }
    points.push(...tail.slice(1));
  }
  function project(p,a,b) {
    const v=vector(a,b);
    return blend(a,b,Math.min(1,Math.max(0,dot(vector(a,p),v)/dot(v,v))));
  }
  const station=north.points.at(-1);
  const foot=project(station,fork[0],trunk[2]);
  const approach=[west.points[0]],westGaps=[];
  const approachStart=project(west.points[0],trunk[20],trunk[21]);
  join(approach,[approachStart,...trunk.slice(2,20).reverse(),foot],westGaps);
  join(approach,[station],westGaps);
  Object.assign(west,{points:approach,gaps:westGaps,via:"서대전"});
  const points=section(east,[127.428911,36.341710]),gaps=[east.gaps[0]];
  join(points,link.slice(1),gaps);
  const south=section(west,[127.399952,36.331005]).reverse();
  // 삼각선의 남서단에서 본선에 접하도록 마지막 직선의 일부만 보완한다.
  join(points,[blend(trunk[14],trunk[15],.24),...south],gaps);
  gaps.push([points.length-1-west.gaps[0][1],points.length-1]);
  Object.assign(cross,{points,gaps,matched:true});
  // 계룡 방면은 서측 홈을 거쳐 신탄진 방향 본선에 합류한다.

  const branch=section(north,[127.425045,36.380530]), repairs=[north.gaps[0]];
  join(branch,[fork.at(-1),fork[0]],repairs);
  branch.push(foot);
  join(branch,[station],repairs);
  edges.push({...north,via:"서대전",points:branch,gaps:repairs});
}

// 선로별 방향 정보가 없는 저장본에서 양 끝 접선과 평행 진입선으로 복선 후보를 제한한다.
function directionalRails(edges,nearby) {
  const extra=[];
  for (const edge of edges) {
    if (!edge.matched || edge.via || edge.from || edge.a==="회덕" || edge.b==="회덕") continue;
    const {points:p,gaps}=edge, last=p.length-1;
    const start=gaps.find(([a])=>!a)?.[1]??0;
    const end=gaps.find(([,b])=>b===last)?.[0]??last;
    if (end<=start || gaps.some(([a,b])=>a && b!==last)) continue;
    const main=p.slice(start,end+1);
    const parallel=(a,b)=>nearby(a).filter(n=>{
      const d=dist(n.p,a);
      return d>=2 && d<=24 && [...n.edges].some(m=>dot(unit(n.p,m.p),unit(a,b))>.96);
    });
    const fronts=parallel(main.at(-1),main.at(-2));
    const exits=parallel(main[0],main[1]);
    if (!fronts.length || !exits.length) continue;
    const blocked=new Set();
    for (const point of main) for (const n of nearby(point))
      if (dist(n.p,point)<1) blocked.add(n);
    const span=dist(main[0],main.at(-1));
    const lengthOf=path=>path.slice(1).reduce((s,q,i)=>s+dist(q,path[i]),0);
    const total=lengthOf(main);
    let best,score=Infinity;
    for (const front of fronts) {
      const chain=search(front.p,main[0],nearby,blocked,false,front.p,exits);
      if (!chain) continue;
      const alt=chain.map(c=>c.node.p).reverse();
      if (dot(unit(alt[0],alt[1]),unit(main[0],main[1]))<.94 ||
          dot(unit(alt.at(-2),alt.at(-1)),unit(main.at(-2),main.at(-1)))<.94) continue;
      const delta=Math.abs(lengthOf(alt)-total);
      if (delta>total*.15) continue;
      const side=(a,b,q)=>{
        const [x,y]=unit(a,b),[u,v]=vector(a,q);
        return x*v-y*u;
      };
      const first=side(main[0],main[1],alt[0]);
      const final=side(main.at(-1),main.at(-2),alt.at(-1));
      if (first*final>=0 || Math.min(Math.abs(first),Math.abs(final))<2) continue;
      // 양 끝에서는 나란하고 중간에서만 벌어지는 경우. 인접한 별개 노선 우회는 제외한다.
      const separation=(a,b)=>Math.max(...a.map(q=>Math.min(...b.slice(1).map((r,i)=>{
        const v=vector(b[i],r),t=dot(vector(b[i],q),v)/(dot(v,v)||1);
        return dist(q,blend(b[i],r,Math.min(1,Math.max(0,t))));
      }))));
      const width=Math.max(separation(main,alt),separation(alt,main));
      if (width<36 || width>Math.min(1500,span*.23)) continue;
      const cost=delta+dist(main[0],alt[0])+dist(main.at(-1),alt.at(-1));
      if (cost<score) { score=cost; best={alt,first}; }
    }
    if (!best) continue;
    const {alt,first}=best;
    const reverse=assemble(edge,[alt]);
    edge.from=first>0 ? edge.a : edge.b;
    reverse.from=first>0 ? edge.b : edge.a;
    extra.push(reverse);
  }
  edges.push(...extra);
}

// 실제 선로 사이에 비어 있는 부분만 접선에 맞춰 보완한다.
function assemble(edge,parts) {
  const points=[edge.points[0]],gaps=[];
  for (const part of [...parts,[edge.points.at(-1)]]) {
    const i=points.length-1;
    if (dist(points[i],part[0])>.01) {
      points.push(...bridge(points[i],part[0],points[i-1],part[1]));
      gaps.push([i,points.length-1]);
    }
    points.push(...part.slice(1));
  }
  return {...edge,points,gaps,matched:true};
}

function seongjuJunction(edges,rails) {
  const i=edges.findIndex(e=>e.a==="성주" && e.b==="하빈" && e.names.includes("고령하양선"));
  if (i<0) return;
  const edge=edges[i];
  const {south,north,turnout,inner,outer,east,west,approach,eastAt,westAt}=rails;
  function foot(q,a,b) {
    const v=vector(a,b);
    return blend(a,b,Math.max(0,Math.min(1,dot(vector(a,q),v)/dot(v,v))));
  }
  // 동쪽 본선은 접속점의 수선 발에서 이어 붙여 수 km의 원본이 보완선으로 바뀌지 않게 한다.
  const start=edge.points[0];
  const toHabin=assemble(edge,[
    [foot(start,approach[2],south[0]),...south.slice(0,6),foot(inner.at(-1),turnout[1],turnout[2])],
    inner.slice(1,-1).reverse(),[foot(inner[0],west[westAt],west[westAt-1]),west[westAt-1]]
  ]);
  const toSeongju=assemble(edge,[
    [foot(start,north[1],north[2]),...north.slice(2)],
    outer.slice(1,-1).reverse(),[foot(outer[0],east[eastAt],east[eastAt+1]),...east.slice(eastAt+1,eastAt+3)]
  ]);
  edges.splice(i,1,{...toHabin,from:edge.a},{...toSeongju,from:edge.b});
}
