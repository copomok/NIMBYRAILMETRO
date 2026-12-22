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

function trackGraph(geometry, stations) {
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
  const seen = new Set();
  for (const path of geometry) {
    for (let i=1;i<path.length;i++) {
      const a=node(path[i-1]), b=node(path[i]);
      if (a===b) continue;
      const key=[String(a.p),String(b.p)].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const v=vector(a.p,b.p), size=length(v), splits=[];
      if (size>90) {
        const [x,y]=cell(a.p), [u,w]=cell(b.p);
        for (let j=Math.min(x,u)-1;j<=Math.max(x,u)+1;j++)
          for (let k=Math.min(y,w)-1;k<=Math.max(y,w)+1;k++)
            for (const p of stationCells.get(j+","+k) || []) {
              const t=dot(vector(a.p,p),v)/(size*size);
              if (Math.min(t,1-t)*size<10) continue;
              const q=blend(a.p,b.p,t);
              if (dist(p,q)<100) splits.push({t,p:q,edges:new Set(),repairs:[]});
            }
      }
      let last=a;
      for (const split of splits.sort((a,b)=>a.t-b.t)) {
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
function search(a,b,nearby,excluded,retry=false,anchor=null) {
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
    if (remaining<=radius && prev && !item.gap && cost+1.6*remaining<limit) {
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

export function metroTraces(geometry, stations, lines, verified, shapes) {
  const nearby = trackGraph(geometry, stations), result = [];
  const xy = n => stations[n].game?.xy ?? stations[n].xy;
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
  return alignTracks(result,lines,xy,nearby,verified);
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
