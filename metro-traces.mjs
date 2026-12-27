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

export function metroTraces(geometry, stations, lines, verified, shapes, rails) {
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
    if (chain) {
      chain.forEach(({node,gap},i)=>{
        if (!i || gap) fill(node.p,chain[i+1]?.node.p);
        else points.push(node.p);
      });
    }
    fill(end,next && xy(next));
    // 역명 정렬로 구간 방향이 뒤집혀도 병행 노선의 좌우 순서는 유지한다.
    result.push({a,b,names:reverse ? [...names].reverse() : [...names],points,gaps,matched:!!chain,verified:keys.filter(k=>verified.has(k)).length});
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
