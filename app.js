const $ = (s) => document.querySelector(s),
  main = $("main");
const tabs = ["홈", "노선도", "경로 검색", "열차 위치", "더보기"];
const paths = [
  "M3 10L12 3 21 10V21H15V14H9V21H3Z",
  "M3 5L9 3 15 6 21 3V19L15 22 9 19 3 21ZM9 3V19M15 6V22",
  "M6 7a2 2 0 1 0 0-4 2 2 0 1 0 0 4M6 7H17Q23 12 17 13H6Q1 14 5 19H16M18 21a2 2 0 1 0 0-4 2 2 0 1 0 0 4",
  "M5 16V6Q5 3 9 3H15Q19 3 19 6V16Q19 18 16 18H8Q5 18 5 16ZM5 11H19M8 14H9M15 14H16M8 18L5 21M16 18L19 21",
  "M4 6H20M4 12H20M4 18H20",
  "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15L21 21",
];
const icon = (i) =>
  `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[i]}"/></svg>`;
const desktop=matchMedia("(min-width: 960px)");
function nav(i) {
  $("nav").innerHTML = `<div class="pcOnly pcLogo"><img src="192.png" width="40" height="40" alt=""><strong>님비메트로</strong></div>
    <button class="pcOnly pcFind" data-find aria-keyshortcuts="Control+k Meta+k">${icon(5)}통합 검색<kbd>${/Mac/.test(navigator.platform)?"⌘ K":"Ctrl K"}</kbd></button>` + tabs
    .map(
      (x, k) =>
        `<button data-tab="${k}" ${i===k?'aria-current="page"':""} class="${i === k ? "on" : ""}">${icon(k)}${x}</button>`,
    )
    .join("")+`<div class="pcOnly pcFoot"><span>NIMBIRAIL <b>METRO</b></span>가상 철도 · 시간표 기준</div>`;
}
nav(0);
const navBar = $("nav");
function fitPanel() {
  document.body.style.setProperty(
    "--navHeight",
    desktop.matches ? "0px" : navBar.getBoundingClientRect().height + "px",
  );
}
fitPanel();
new ResizeObserver(fitPanel).observe(navBar);
import {
  indexSharedRails, displayRails, railOffsets, travelProgress, stationApproaches, platformLane, platformOffset, boardColumns,
  stationBoards,
  stationNeighbors,
  exitLanes,
  jongnoLanes, mercator, alongPath, mappedStops, mapTrainPoint, indexGeographicTrace, geographicTrackForTrip,
  stationPath,
  laneSpacing,
  diagramSegments,
  diagramDirections,
  segmentKey,
  restrictions,
  eventWindows,
  blockedDuring,
  sections,
} from "./geometry.mjs";
import {
  service,
  lineStats,
  lineMarkers,
  clock,
  initials,
  index,
  position,
  platform,
} from "./core.mjs";
const saveKey = "nimbirail.metro.v1";
let prefs = {
  fav: [],
  recent: [],
  history: [],
  walk: 5,
  theme: "시스템",
  size: "기본",
  mode: "최소시간",
  map: "노선도",
};
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(saveKey)));
} catch {}
const save = () => {
  try {
    localStorage.setItem(saveKey, JSON.stringify(prefs));
  } catch {
    alert("기기에 저장할 수 없습니다.");
  }
};
const system = matchMedia("(prefers-color-scheme:dark)");
function theme() {
  document.documentElement.dataset.theme =
    prefs.theme === "시스템"
      ? system.matches
        ? "다크"
        : "라이트"
      : prefs.theme;
  document.documentElement.style.fontSize = prefs.size === "크게" ? "120%" : "";
}
theme();
system.onchange = theme;
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const row = (x) => `<div class="row">${x}</div>`,
  box = (x) => `<section class="box">${x}</section>`;
let actions = [];
function bind(f) {
  return actions.push(f) - 1;
}
const btn = (x, f, c = "") =>
  `<button data-act="${bind(f)}" class="${c}">${x}</button>`;
const select = (label, list, v, f) =>
  `<label>${label} <select aria-label="${label}" data-change="${bind(f)}">${list.map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>`;
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-find") && data) search();
  else if (b.dataset.tab) go(+b.dataset.tab);
  else actions[b.dataset.act]?.();
  persistRide();
};
document.onchange = ({target}) => {
  if (target.matches(".platformFilter")) {
    const guide = target.closest(".platformGuide");
    for (const section of guide.querySelectorAll(".platformLine")) {
      for (const row of section.querySelectorAll(".platformDirection"))
        row.hidden = !!target.value && !row.dataset.numbers.split(",").includes(target.value);
      section.hidden = !section.querySelector(".platformDirection:not([hidden])");
    }
    return;
  }
  actions[target.dataset.change]?.(target.value);
};
const minutes = (precise = false) => {
  let d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + (precise ? d.getMilliseconds() / 60000 : 0);
};
const now = () => service(minutes()),
  left = (t) => (t < now() ? "출발함" : Math.ceil(t - now()) + "분 후");
let data,
  db,
  lines,
  stations,
  names,
  keys,
  page = 0,
  tab = 0,
  station,
  line,
  query = "",
  target = "",
  from = "",
  to = "",
  via = "",
  mode = prefs.mode,
  when = "",
  arrive = "출발",
  results = [],
  chosen,
  train,
  group = "",
  guide,
  tracking,
  region = "전체",
  focus = "",
  mapMode = prefs.map,
  showLive = false,
  highlight = false;
const tag = (n) =>
  `<span class="tag" style="--c:${lines[n]?.color}">${esc(n)}</span>`;
const tags = (n) => stations[n].lines.map(tag).join(" ");
function go(p) {
  if (typeof p === "number") tab = p;
  page = p;
  scrollTo(0, 0);
  render();
}
function recent(n) {
  prefs.recent = [n, ...prefs.recent.filter((x) => x !== n)].slice(0, 16);
  save();
}
let preferredLine = "";
function openStation(n, preferred = "") {
  tableBack = "역";
  preferredLine = preferred;
  station = n;
  group = "";
  expressOnly = false;
  recent(n);
  go("역");
}
function search(t = "") {
  target = t;
  query = "";
  go("검색");
  $("#q").focus();
}
const pick = (n) => {
  if (!target) return openStation(n);
  recent(n);
  if (target === "기준역") {
    prefs.near = n;
    save();
    go("근처");
    return;
  }
  setStop(target, n);
};
function clearJourney() {
  from = to = via = "";
  lastQuery = chosen = null;
  results = [];
  message = "";
}
function setStop(t, n) {
  // 지도·역 상세에서 새로 고른 역에 이전 경로의 반대편 역을 붙이지 않는다.
  // 검색 조건 편집은 기존 경로를 유지한다.
  if (from && to && (page === 1 || page === "역" ||
      (page === "검색" && tab === 0 && lastQuery))) clearJourney();
  requestId++;
  pending = false;
  message = "";
  if (t === "출발") from = n;
  else if (t === "도착") to = n;
  else via = n;
  results = [];
  if (page === 1) {
    highlight = false;
    chosen = null;
    clearMapStation();
    if (from && from === to) {
      if (t === "출발") to = "";
      else from = "";
    }
    if (from && to) return run({}, true);
    render();
    return;
  }
  go(2);
}
function star(key, compact = false) {
  const on = prefs.fav.includes(key);
  return btn(
    compact
      ? (on ? "★" : "☆") +
          "<span class=sr>" +
          esc(key.split("|").at(-1)) +
          (key.split("|").length > 2 ? " 방면 " : " ") +
          (on ? "저장 해제" : "저장") +
          "</span>"
      : on
        ? "★ 저장됨"
        : "☆ 저장",
    () => {
      prefs.fav = on ? prefs.fav.filter((x) => x !== key) : [...prefs.fav, key];
      save();
      render();
    },
    "on",
  );
}
function stationRow(n) {
  return btn(
    `<b>${esc(n)}</b> <small>${[...new Set(stations[n].lines.map((l) => lines[l].region))].join(" · ")}</small><br>${tags(n)}`,
    () => pick(n),
    "item wide",
  );
}
function matches() {
  const q = query.trim().toLowerCase();
  const found = keys
    .filter((k) => k.text.includes(q) || k.init.includes(q))
    .sort((a, b) => score(b) - score(a));
  function score(k) {
    return (
      +(k.text === q) * 10 +
      Number(prefs.fav.includes(k.key)) * 5 +
      Number(k.init === q) * 3 +
      Number(k.text.startsWith(q)) * 2 +
      Number(prefs.recent.includes(k.n))
    );
  }
  return (
    found
      .slice(0, 60)
      .map((k) =>
        k.line
          ? btn(tag(k.n) + " 노선 보기", () => viewLine(k.n), "wide item")
          : stationRow(k.n),
      )
      .join("") || "<p>검색 결과가 없습니다. 역명이나 초성을 확인해 주세요.</p>"
  );
}
function viewLine(n) {
  liveList = false;
  line = n;
  go(3);
}
function mast(title, body = "") {
  return "<section class=mast><h1>" + title + "</h1>" + body + "</section>";
}
function find() {
  return `<section class=mast><h1>${target || "통합"} 검색</h1><div class=lookup>${icon(5)}<input type=search id=q placeholder="역명, 초성 또는 노선명" aria-label="검색어" value="${esc(query)}"></div></section><div id=list>${matches()}</div>`;
}
function nearby() {
  const n = prefs.near,
    s = stations[n];
  if (!s)
    return (
      mast("가까운 역") +
      box(
        "가상 철도에서 가까운 역을 찾을 기준역을 선택하세요." +
          btn("기준역 설정", () => search("기준역"), "primary wide"),
      )
    );
  const [x, y] = s.xy;
  return (
    mast(
      esc(n) + " 주변",
      btn(glyph("pin") + "기준역 변경", () => search("기준역"), "nearBtn"),
    ) +
    "<h2>가까운 역 <small>직선거리 기준</small></h2><section class=group>" +
    names
      .filter((k) => k !== n && stations[k].xy)
      .map((k) => {
        const [a, b] = stations[k].xy;
        return [
          k,
          111.2 * Math.hypot((a - x) * Math.cos((y * Math.PI) / 180), b - y),
        ];
      })
      .sort((a, b) => a[1] - b[1])
      .slice(0, 10)
      .map(([k, d]) =>
        btn(
          "<strong class=distance>" +
            d.toFixed(1) +
            " km</strong><b>" +
            esc(k) +
            "</b><br>" +
            tags(k),
          () => openStation(k),
          "item wide",
        ),
      )
      .join("") +
    "</section>"
  );
}
function favorites(edit = false) {
  return (
    prefs.fav
      .map((key, i) => {
        const [type, n, l, next] = key.split("|");
        let label = esc(n),
          f = () => openStation(n);
        if (type === "경로") {
          label += " → " + esc(l) + (next ? " · " + esc(next) + " 경유" : "");
          f = () => {
            from = n;
            to = l;
            via = next || "";
            when = "";
            arrive = "출발";
            run();
          };
        } else if (type === "노선") {
          label = tag(n);
          f = () => viewLine(n);
        } else if (!stations[n]) return "";
        else if (l) {
          const sides = boardsAt(n).get(l);
          const a = (
            sides?.get(next) ??
            db?.byStation
              .get(n)
              ?.filter((x) => x.trip.line === l && x.next === next)
          )?.find((x) => x.d >= now());
          label +=
            tag(l) +
            esc(next) +
            " 방면<br><strong>" +
            (a
              ? esc(a.trip.dest) + "행 " + left(a.d)
              : db
                ? "운행 종료"
                : "조회 중") +
            "</strong>";
        }
        return row(
          btn(label, f, "grow item") +
            (edit
              ? (i
                  ? btn("위로", () => {
                      prefs.fav.splice(i, 1);
                      prefs.fav.splice(i - 1, 0, key);
                      save();
                      render();
                    })
                  : "") + star(key)
              : ""),
        );
      })
      .join("") || "<p>역과 방면, 노선 또는 경로에서 ☆ 저장을 누르세요.</p>"
  );
}
function history() {
  return prefs.recent
    .filter((n) => stations[n])
    .map((n) =>
      row(
        btn(esc(n) + tags(n), () => openStation(n), "grow item") +
          btn("삭제", () => {
            prefs.recent = prefs.recent.filter((x) => x !== n);
            save();
            render();
          }),
      ),
    )
    .join("");
}
const art = {
  reload: "M20 8a9 9 0 1 0 .5 7M20 3v5h-5",
  time: "M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M12 7V12L16 14",
  check: "M4 12L10 18L20 6",
  pin: "M19 10C19 15 12 22 12 22S5 15 5 10A7 7 0 1 1 19 10ZM15 10A3 3 0 1 1 9 10A3 3 0 1 1 15 10",
  bell: "M4 17H20L18 14V10A6 6 0 0 0 6 10V14ZM10 20Q12 23 14 20M12 2V4",
  star: "M12 3L15 9L22 10L17 15L18 22L12 18L6 22L7 15L2 10L9 9Z",
  next: "M9 6L15 12L9 18",
  download: "M12 3V15M7 10L12 15L17 10M4 15V21H20V15",
  swap: "M3 8H20L16 4M21 16H4L8 20",
  plus: "M12 5V19M5 12H19",
};
function glyph(id) {
  return `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="${art[id]}"/></svg>`;
}
function snapshot() {
  if (!db) return "<p>운행 정보 조회 중…</p>";
  const time = now();
  const list = data.lines
    .map((l) => [
      l.name,
      db.byLine.get(l.name)?.filter((t) => position(t, time)).length || 0,
    ])
    .sort((a, b) => b[1] - a[1]);
  const total = list.reduce((sum, l) => sum + l[1], 0);
  return (
    "<section class=pulse>" +
    row(
      "<h2>지금 운행 중</h2><strong>" +
        total +
        "편</strong>" +
        btn("전체 노선 ›", () => go(3), "end on"),
    ) +
    "<div class=busiest>" +
    list
      .filter(([, n]) => n)
      .slice(0, 3)
      .map(([n, c]) =>
        btn(
          `<span class=miniTrack style="--stripe:${lines[n].color}"><i></i><i></i><i></i></span><b>${esc(n)}</b><small>${c}편</small>`,
          () => viewLine(n),
        ),
      )
      .join("") +
    "</div></section>"
  );
}
let activeEvents = [],
  schedule;
let windows = [],
  currentDay;
function updateRestrictions() {
  const start = new Date();
  if (start.getHours() < 4) start.setDate(start.getDate() - 1);
  start.setHours(4, 0, 0, 0);
  const current = restrictions(data.events || [], data.lines);
  if (
    start.getTime() === currentDay &&
    current.map((e) => e.id).join() === activeEvents.map((e) => e.id).join() &&
    db
  )
    return;
  const changed = currentDay !== start.getTime();
  currentDay = start.getTime();
  windows = eventWindows(current, currentDay);
  activeEvents = current;
  const closed = current.map((e) => e.between);
  const next = index(schedule);
  if (closed.length) {
    const excluded = new Set(
      next.trips.filter((t) => blockedDuring(lines[t.line], t, windows)),
    );
    next.trips = next.trips.filter((t) => !excluded.has(t));
    for (const [n, list] of next.byLine)
      next.byLine.set(
        n,
        list.filter((t) => !excluded.has(t)),
      );
    for (const [n, list] of next.byStation)
      next.byStation.set(
        n,
        list.filter((a) => !excluded.has(a.trip)),
      );
  }
  if (db) {
    results = [];
    chosen = null;
    highlight = false;
    requestId++;
    pending = false;
    notify(
      changed
        ? "새 영업일이 시작되었습니다. 시간표를 갱신했습니다."
        : closed.length
          ? "운행 제한이 변경됐습니다. 경로를 다시 확인하세요."
          : "차단 종료 · 경로를 다시 확인하세요.",
    );
  }
  const refresh = !!db;
  db = next;
  if (refresh && page !== "검색") render();
}
function disruption() {
  if (!activeEvents.length) return "";
  return (
    "<div class=disruption>" +
    activeEvents
      .map(
        (e) =>
          esc(e.between.join("–")) + " 구간 차단 · 해당 구간 통과편 추천 제외",
      )
      .join("<br>") +
    btn("대체 경로 검색", () => {
      if (guide) {
        from = guide.path[guide.i].stops[0].n;
        to = guide.path.at(-1).stops.at(-1).n;
        via = when = "";
      }
      results = [];
      go(2);
    }) +
    "</div>"
  );
}
function metroSkyline() {
  return `<svg aria-hidden="true" class="pcOnly metroSky" viewBox="0 0 490 250" preserveAspectRatio="xMaxYMax meet">
    <circle cx="351" cy="98" r="64" fill="#879bff" opacity=".48"/>
    <path fill="#fff" opacity=".5" d="M348 41h92a10 10 0 0 0-13-8 18 18 0 0 0-33-2 12 12 0 0 0-20 4h-20zM87 89h72a9 9 0 0 0-11-6 14 14 0 0 0-26-2 10 10 0 0 0-18 5z"/>
    <path fill="#536ae5" d="M0 250V202L138 97q11-8 24 0l69 53 95-56q17-10 32 0l48 24 84-63v195Z"/>
    <path fill="#344cc6" d="M32 250v-74h46v-44h29v43h58V92h18V80h13v12h8v64h17l10-74h-6V67h7l3-40 3 40h7v15h-6l10 74h16v-38h23v29h20V94h29v49h28v-26h56V66h36v50h33v134Z"/>
    <path d="M83 141h20m-20 8h20m69-45h26m-26 8h26m114-8h23m91-26h25m-25 10h25" stroke="#a8caff" stroke-width="4" stroke-dasharray="4 4"/>
    <path fill="#20349d" d="M0 226q130-73 257-34t233-7v65H0Z"/>
    <g transform="rotate(-7 260 181)">
      <path fill="#15287c" d="M110 190h410v12H110zm46 9h16v72h-16zm138 0h16v72h-16zm138 0h16v90h-16z"/>
      <path stroke="#a0c9ff" stroke-width="5" d="M100 188h410"/>
      ${[0,1,2].map(i=>`<g transform="translate(${131+i*132} 0)">
        <rect x="16" y="173" width="96" height="12" rx="6" fill="#15225c"/>
        <path fill="#ecf6ff" d="M${i?6:42} 135H122q7 0 7 7v36H${i?0:8}${i?"v-37q0-6 6-6":"q-16 0-5-15l19-21q6-7 20-7"}Z"/>
        <path fill="#7debda" d="M${i?0:2} 165H129v9H0Z"/>
        ${i?"":'<path fill="#182e79" d="M6 161l18-20h15l-8 20Z"/>'}
        ${(i?[6,33,68,95]:[43,70,97]).map(x=>`<rect x="${x}" y="142" width="21" height="16" rx="3" fill="#233474"/>`).join("")}
      </g>`).join("")}
    </g>
  </svg>`;
}
function home() {
  const shortcuts = [
    [icon(1), "노선도", () => go(1)],
    [
      glyph("pin"),
      prefs.near ? esc(prefs.near) + " 주변" : "가까운 역",
      () => go("근처"),
    ],
    [icon(3), "열차 위치", () => go(3)],
    [glyph("bell"), "운행 공지", () => go("공지")],
  ];
  return (
    '<div class=hero><h1 class="pcOnly">어디로 가시나요?</h1>' +
    btn(
      icon(5) + "<span>역명 · 노선명 검색</span>" + glyph("next"),
      () => search(),
      "search wide",
    ) +
    "<div class=quickTrip>" +
    btn(esc(from) || "출발역", () => search("출발"), "place") +
    btn(
      glyph("swap") + "<span class=sr>출발역과 도착역 교환</span>",
      () => {
        [from, to] = [to, from];
        results = [];
        render();
      },
      "swap",
    ) +
    btn(esc(to) || "도착역", () => search("도착"), "place") +
    btn("길찾기", () => (from && to ? run() : go(2)), "routeBtn") +
    "</div>" + metroSkyline() + "</div>" +
    (guide
      ? btn("탑승 안내로 돌아가기", () => go("안내"), "primary wide")
      : "") +
    "<div class=shortcuts>" +
    shortcuts
      .map(([symbol, name, f]) =>
        btn("<span>" + symbol + "</span><b>" + name + "</b>", f),
      )
      .join("") +
    "</div>" +
    "<section class=saved>" +
    row("<h2>즐겨찾기</h2>" + btn("관리", () => go("관리"), "end on")) +
    (prefs.fav.length
      ? favorites()
      : btn(
          "<span>" +
            glyph("star") +
            "</span><div><b>자주 가는 역을 저장해 보세요</b><small>방면별 다음 열차를 바로 확인해요</small></div>" +
            glyph("plus"),
          () => search(),
          "addFav wide",
        )) +
    "</section>" +
    snapshot() +
    (prefs.recent.length
      ? "<h2>최근 검색</h2><div class=box>" + history() + "</div>"
      : "<h2>지역별 노선도</h2><div class=regions>" +
        regions
          .slice(1)
          .map((r) =>
            btn(esc(r) + glyph("next"), () => {
              region = r;
              focus = "";
              resetMap();
              go(1);
            }),
          )
          .join("") +
        "</div>") +
    "<p class=disclaimer>NIMBY Rail 가상 철도 · 시간표 기준</p>"
  );
}
let regions;
let trainFrame;
function render() {
  if (!data) return;
  cancelAnimationFrame(trainFrame);
  actions = [];
  nav(tab);
  $("#installSlot").innerHTML =
    page === 0 && !installed()
      ? btn(glyph("download") + "<span class=sr>앱 설치</span>", installApp)
      : "";
  const pages = [
    home,
    () => mapPage(),
    () => planner(),
    () => live(),
    () => more(),
  ];
  const fn =
    pages[page] ||
    {
      역: () => detail(),
      검색: find,
      근처: nearby,
      관리: () =>
        mast("즐겨찾기 관리") +
        "<h2>" +
        glyph("star") +
        "즐겨찾기</h2>" +
        box(favorites(true)) +
        "<h2>" +
        glyph("time") +
        "최근 검색</h2>" +
        box(history() || "<p>아직 검색 기록이 없어요.</p>") +
        btn("최근 검색 전체 삭제", () => {
          prefs.recent = [];
          save();
          render();
        }),
      시간표: () => table(),
      열차: () => trainPage(),
      공지: () => notices(),
      안내: () => assist(),
    }[page];
  document.body.dataset.view =
    page === 2 && results.length ? "결과" : String(page);
  main.innerHTML =
    (page === 2 ? "" : disruption()) +
    (typeof page === "string" && !["열차", "시간표"].includes(page)
      ? btn(glyph("next") + tabs[tab], () => go(tab), "back")
      : "") +
    fn();
  $("header .back")?.remove();
  if ($("main .back")) $("header").prepend($("main .back"));
  if ($("#q")) {
    $("#q").onkeydown=e=>{
      if(e.isComposing || !query.trim()) return;
      if(e.key==="Enter") $("#list button")?.click();
      if(e.key==="ArrowDown") {e.preventDefault();$("#list button")?.focus();}
    };
    const base = actions.length;
    $("#q").oninput = (e) => {
      query = e.target.value;
      actions.length = base;
      $("#list").innerHTML = matches();
    };
  }
  refreshPanelArrivals();
  if ($("canvas")) setupMap();
  setupSheet();
  const activeSign = $(".lineChoices [aria-pressed=true]");
  if (activeSign) {
    const rail = activeSign.parentElement;
    rail.scrollLeft =
      activeSign.offsetLeft + (activeSign.offsetWidth - rail.clientWidth) / 2;
  }
  $("#soon")?.scrollIntoView({ block: "center" });
}
async function load(f) {
  const r = await fetch(f + ".json");
  if (!r.ok) throw Error();
  return r.json();
}
async function start() {
  try {
    data = await load("network");
    restoreRide();
    stations = data.stations;
    names = Object.keys(stations);
    lines = Object.fromEntries(data.lines.map((l) => [l.name, l]));
    line = data.lines[0].name;
    if (mapMode === "노선도") {
      initialHub = names.reduce((a, b) =>
        stations[b].lines.length > stations[a].lines.length ? b : a,
      );
      zoom = 39;
      cityScale = 9;
    }
    regions = ["전체", ...new Set(data.lines.map((l) => l.region))];
    keys = [...names, ...Object.keys(lines)].map((n, i) => ({
      n,
      text: n.toLowerCase(),
      init: initials(n),
      line: i >= names.length,
      key: (i >= names.length ? "노선" : "역") + "|" + n,
    }));
    render();
    const payload = await load("services");
    if (payload.version !== data.version) throw Error();
    schedule = payload.schedule;
    updateRestrictions();
    if (page !== "검색" && !main.contains(document.activeElement)) render();
  } catch (e) {
    console.error(e);
    $("aside").textContent =
      "데이터를 읽지 못했습니다. 연결과 데이터 버전을 확인한 후 새로고침하세요.";
    if (!data) main.textContent = "전철 정보 미제공";
    else if (!db)
      main.innerHTML = btn(
        "시간표 다시 불러오기",
        () => location.reload(),
        "primary",
      );
  }
}
function tick() {
  $("#clock").textContent =
    (navigator.onLine ? "" : "오프라인 ") + clock(now());
}
tick();
setInterval(tick, 10000);
start();
const jump = new URLSearchParams(location.search).get("tab");
if (["1", "2", "3"].includes(jump)) page = tab = Number(jump);
function ring(t) {
  const route = lines[t.line].routes.find(
    (r) => r.stations[0] === r.stations.at(-1) && r.stations.includes(t.s[0].n),
  );
  if (!route) return "";
  const seq = route.stations;
  const a = seq.findIndex((n, i) => n === t.s[0].n && seq[i + 1] === t.s[1].n);
  const b = seq.findIndex((n, i) => n === t.s[1].n && seq[i + 1] === t.s[0].n);
  if (a < 0 && b < 0) return "";
  const area = seq.slice(1).reduce((sum, n, i) => {
    const [x, y] = stations[seq[i]].xy,
      [u, v] = stations[n].xy;
    return sum + x * v - u * y;
  }, 0);
  return area < 0 === a >= 0 ? "시계 방향 · " : "반시계 방향 · ";
}
const grade = (t) => ["일반", "급행", "특급"][t.cls] || "등급 미제공";
function plat(t, i) {
  const n = t.s[i].n,
    p = platform(data.platforms, t.line, n, t.s[i + 1]?.n);
  return p ? p + "번 승강장" : "승강장 미제공";
}
const boardKey = (name, dir) => name + " · " + dir + " 방면";
function boardsAt(n) {
  const boards = stationBoards(lines, n, db?.byStation.get(n) || []);
  const order = [preferredLine, ...stations[n].lines];
  for (const [name, sides] of boards) {
    const dirs = stationNeighbors(lines[name], n).flat();
    const rank = (k) => (dirs.includes(k) ? dirs.indexOf(k) : dirs.length);
    boards.set(name, new Map([...sides].sort(([a], [b]) => rank(a) - rank(b))));
  }
  return new Map(
    [...boards].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)),
  );
}
let tableBack = "역";
function showTable(name, dir) {
  tableBack = page;
  group = boardKey(name, dir);
  expressOnly = false;
  go("시간표");
}
function arrivalButton({ trip: t, i, d }, time, compact) {
  const remaining = t.s[i].a - time;
  const wait = remaining <= 0 ? "정차 중" : Math.ceil(remaining) + "분 후";
  const dest =
    ring(t) + esc(t.dest) + "행" + (t.cls ? " <em>" + grade(t) + "</em>" : "");
  const status = trainStatus(t, time);
  return btn(
    compact
      ? `<span>${dest}</span><time>${clock(d)} 출발</time>`
      : `<strong>${wait}</strong><span>${dest}</span><small>${clock(t.s[i].a)} 도착 · ${plat(t, i)}</small><small>${status}</small>`,
    () => openTrain(t, i),
    compact ? "following" : "imminent",
  );
}
function arrivals(n) {
  const boards = boardsAt(n),
    time = now();
  return (
    [...boards]
      .map(([name, sides]) => {
        const directions = stationNeighbors(lines[name], n)
          .map(
            (names, i) =>
              "<div class=sideColumn>" +
              names
                .filter((k) => sides.has(k))
                .map((dir) => {
                  const list = sides.get(dir);
                  const next = list.filter((a) => a.d >= time).slice(0, 2);
                  return `<section class=side>
 <div class=direction>${btn(esc(dir) + " 방면", () => showTable(name, dir))}${star(["역", n, name, dir].join("|"), true)}</div>
 ${next.map((a, i) => arrivalButton(a, time, i)).join("") || "<p>오늘 운행 종료</p>"}
 </section>`;
                })
                .join("") +
              "</div>",
          )
          .join("");
        return `<section class=lineBoard><div class=boardTitle>${tag(name)}${btn("시간표 ›", () => showTable(name, sides.keys().next().value), "on")}</div><div class=directions>${directions}</div></section>`;
      })
      .join("") || "시간표 미제공"
  );
}
function stationLocation(n, s) {
  const point = s.game?.xy ?? s.xy;
  if (!point) return "<small>위치 정보 미제공</small>";
  const [lon, lat] = point;
  const url = `https://map.kakao.com/link/map/${encodeURIComponent(n + "역")},${lat},${lon}`;
  return `<div class="stationLocation">${glyph("pin")}<div>${esc(s.address || "주소 정보 미제공")}</div><a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="카카오맵에서 역 위치 보기 (새 창)">카카오맵 ↗</a></div>`;
}
// 새 창을 열면 모바일에서 메트로 탭의 타이머가 중단될 수 있다.
// 같은 출처의 RailLink 상세 화면에서 역을 지정하고 실제 제목까지 확인한다.
function openRailLink(name) {
  const dialog = document.createElement("dialog");
  dialog.className = "railDetail";
  dialog.setAttribute("aria-label", name + " 레일링크 역 정보");
  dialog.innerHTML = `<div><strong>레일링크 · ${esc(name)}</strong><button type="button">닫기</button></div>
    <p role="status">역 정보를 불러오는 중…</p>
    <iframe title="레일링크 역 상세" hidden></iframe>`;
  const frame = dialog.querySelector("iframe");
  const status = dialog.querySelector("p");
  let observer, timer;
  function stop() {
    clearTimeout(timer);
    observer?.disconnect();
    frame.onload = null;
  }
  function fail() {
    stop();
    status.textContent = "역 정보를 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.";
  }
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.onclose = () => {
    stop();
    dialog.remove();
  };
  frame.onload = () => {
    const doc = frame.contentDocument;
    if (!doc) return fail();
    let submitted = false;
    function check() {
      if (doc.querySelector(".station-profile-title h2")?.textContent.trim() === name) {
        stop();
        status.remove();
        frame.hidden = false;
        return;
      }
      const form = doc.querySelector("form.station-inline-search");
      if (!submitted && form?.onsubmit && form.elements.station) {
        submitted = true;
        form.elements.station.value = name;
        form.requestSubmit();
      }
    }
    observer = new MutationObserver(check);
    observer.observe(doc, { childList: true, subtree: true });
    check();
  };
  timer = setTimeout(fail, 30000);
  frame.src = "/Railrink/#station-info";
  document.body.append(dialog);
  dialog.showModal();
}
function detail() {
  const n = station,
    s = stations[n];
  if (!s) return "역을 찾을 수 없습니다.";
  const head =
    mast(
      esc(n),
      "<div class=saveStation>" + star("역|" + n) + "</div>" + tags(n),
    ) +
    box(
      stationLocation(n, s) +
        row(
          ["출발", "경유", "도착"]
            .map((x) => btn(x, () => setStop(x, n), "grow chip"))
            .join("") + btn("지도", () => locate(n)),
        ),
    ) +
    btn("전체 시간표 · 첫차 및 막차", () => go("시간표"), "on stationSchedule") +
    (s.railStop
      ? btn(icon(3) + " 레일링크 기차역 정보 ›", () => openRailLink(n), "railLink")
      : "");
  const info = `<details id=info><summary><span>역 정보</span> <small>승강장 · 출입구 · 편의시설</small></summary>${Number.isFinite(s.pax) ? `<p>역 혼잡 점수 ${s.pax}/100 · 인게임 누적 승차 통계 기준</p>` : ""}<p>출입구, 화장실, 이동 편의시설 및 빠른 환승 위치 정보 미제공</p>${btn(
    "주변 역",
    () => {
      prefs.near = n;
      save();
      go("근처");
    },
  )}<p class="addrSource">주소는 가상 역의 ${s.game ? "인게임" : "역 DB"} 좌표를 실제 행정동 경계에 대조한 결과입니다. <a href="https://sgis.kostat.go.kr" target="_blank" rel="noopener">통계청 SGIS</a> 행정동 경계(공공누리 제1유형) · <a href="https://github.com/vuski/admdongkor" target="_blank" rel="noopener">vuski/admdongkor</a> 가공, 2026.10.01 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></p></details>`;
  return (
    '<div class="stationOverview">' + head +
    platformGuide(n) +
    info + '</div><div class="stationBoards">' +
    "<div class=arrivalTitle><h2>다음 열차</h2><small>시간표 기준 · 지연 및 혼잡도 미제공</small></div>" +
    (!db ? "조회 중…" : arrivals(n)) + "</div>"
  );
}
let expressOnly = false,
  trainBack,
  compact = false;
function contrast(hex) {
  const [r, g, b] =
    hex.match(/[0-9a-f]{2}/gi)?.map((v) => parseInt(v, 16)) || [];
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#12203a" : "white";
}
function table() {
  const boards = boardsAt(station);
  const all = new Map();
  for (const [name, sides] of boards)
    for (const dir of sides.keys()) all.set(boardKey(name, dir), [name, dir]);
  const opts = [...all.keys()];
  if (!opts.length) return "시간표 미제공";
  if (!all.has(group)) group = opts[0];
  const [name, dir] = all.get(group),
    l = lines[name],
    sides = boards.get(name);
  const adjacent = boardColumns(l, station, sides, dir);
  const heading = (i) => (adjacent[i] ? esc(adjacent[i]) + " 방면" : "");
  const columns = adjacent.map((k) => sides.get(k) || []);
  const filtered = columns.map((col) =>
    col.filter((a) => !expressOnly || a.trip.cls),
  );
  const time = now(),
    next = filtered.map((col) => col.find((a) => a.d >= time));
  const soon = next.filter(Boolean).sort((a, b) => a.d - b.d)[0];
  const hours = [
    ...new Set(filtered.flat().map((a) => Math.floor(a.d / 60))),
  ].sort((a, b) => a - b);
  function cell(a) {
    return (
      "<div " +
      (a === soon ? "id=soon" : "") +
      ">" +
      btn(
        "<span>" +
          clock(a.d) +
          " " +
          gradeMark(a.trip) +
          (compact ? esc(a.trip.dest) : "") +
          "</span>" +
          (compact
            ? ""
            : "<small>" +
              esc(a.trip.s[0].n) +
              " › " +
              esc(a.trip.dest) +
              "</small>"),
        () => openTrain(a.trip, a.i),
        (a.i === 0 ? "origin " : "") + (next.includes(a) ? "upcoming" : ""),
      ) +
      "</div>"
    );
  }
  return `<div class="schedule" style="--rail:${l.color};--railText:${contrast(l.color)};--cols:${columns.length}"><div class=sheetTitle>${btn("‹", () => go(tableBack))}<b>${esc(station)} · ${esc(name)}</b>${btn(
    compact ? "상세" : "간략",
    () => {
      compact = !compact;
      render();
    },
  )}</div>


 <div class=filters>${select("방면", opts, group, (v) => {
   group = v;
   render();
 })}<label><input type=checkbox ${expressOnly ? "checked" : ""} data-change="${bind(
   () => {
     expressOnly = !expressOnly;
     render();
   },
 )}"> 급행 이상</label></div>
 <div class="duo headings">${adjacent.map((n, i) => "<div>" + heading(i) + (filtered[i].length ? "<small>첫 " + clock(filtered[i][0].d) + " · 막 " + clock(filtered[i].at(-1).d) + "</small>" : "") + "</div>").join("")}</div>
 ${
   hours.length
     ? hours
         .map(
           (h) =>
             '<div class="duo hour">' +
             filtered
               .map(
                 (col) =>
                   "<div>" +
                   col
                     .filter((a) => Math.floor(a.d / 60) === h)
                     .map(cell)
                     .join("") +
                   "</div>",
               )
               .join("") +
             "</div>",
         )
         .join("")
     : "<p>해당 등급의 운행편이 없습니다.</p>"
 }
 <div class=jumps>${btn("↑<br>첫차", () => $(".hour")?.scrollIntoView()) + btn("↓<br>막차", () => window.scrollTo(0, document.body.scrollHeight))}</div>
 <div class=legend>● 당역 출발 · 04시 영업일 기준</div>${filtered.map((col, i) => (col.at(-1)?.d > time ? btn(esc(adjacent[i]) + " 방면 막차 알림", () => alarm(col.at(-1).d, station + " 막차"), "on") : "")).join("")}</div>`;
}
function gradeMark(t) {
  return t.cls ? "<span class=express>(" + grade(t) + ")</span> " : "";
}
let previousMap;
function untrack() {
  pickedTrip = "";
  tracking = null;
  if (previousMap) {
    ({ region, focus, selected, zoom, dx, dy, mapMode, showLive, highlight } =
      previousMap);
    previousMap = null;
  }
  render();
}
let geoLimit=5000;
let zoom = 1,
  dx = 0,
  dy = 0,
  selected = "",
  initialHub = "",
  draw = () => {};
let beforeRoute;
function closeRouteMap() {
  if (previousMap) previousMap.highlight = false;
  if (highlight && beforeRoute) {
    ({ region, focus, selected, initialHub, bandLine, zoom, dx, dy, mapMode, showLive } = beforeRoute);
  }
  beforeRoute = null;
  highlight = false;
}
function resetMap() {
  cityScale = 0;
  sheetOpen = false;
  pickedTrip = "";
  bandLine = "";
  initialHub = "";
  zoom = 1;
  dx = dy = 0;
  selected = "";
  highlight = false;
}
function locate(n) {
  resetMap();
  selected = n;
  region = "전체";
  focus = "";
  zoom = mapMode === "지리" ? 8 : 37;
  if (mapMode === "노선도") cityScale = 10;
  go(1);
}
// 노선 표지에서만 접미사를 줄이고, 접근성 이름과 내부 키는 원문을 유지한다.
const lineAbbreviation=k=>k.match(/^(?:광주)?(\d+)호선$/)?.[1] ?? k.replace(/선$/, "");
function lineSign(k, active) {
  const color = lines[k].color;
  const label = lineAbbreviation(k);
  return `<button data-act="${bind(() => {
    bandLine = k;
    if (focus) focus = k;
    render();
  })}" aria-label="${esc(k)}" aria-pressed="${active}" style="--rail:${color};--railText:${contrast(color)}"><span>${esc(label)}</span></button>`;
}
function trainStatus(t, time) {
  const pos = position(t, time);
  return pos
    ? esc(pos.state === "접근" ? pos.next : pos.n) + " " + pos.state
    : "운행 전";
}
let bandLine = "", selectedPlatform="";
let panelPosition = false;
function togglePanelMode() {
  panelPosition = !panelPosition;
  const button = $(".panelMode");
  button.setAttribute("aria-pressed", String(panelPosition));
  button.firstElementChild.textContent = panelPosition ? "현위치" : "시간표";
  refreshPanelArrivals();
}
// 지도 전체를 다시 그리지 않고 선택한 노선의 도착 정보만 갱신한다.
function refreshPanelArrivals() {
  const board = $(".panel .arrivals");
  if (!board) return;
  queueMicrotask(() => {
    const head = board.closest(".sheetSummary");
    if (head?.isConnected) head.parentElement.style.setProperty("--summary", head.offsetHeight + 1 + "px");
  });
  if (!db) {
    board.textContent = "시간표 조회 중…";
    return;
  }
  const name = board.dataset.line;
  const sides = boardsAt(selected).get(name);
  if (!sides) {
    board.textContent = "시간표 미제공";
    return;
  }
  const time = now();
  const entries = [];
  board.innerHTML = stationNeighbors(lines[name], selected)
    .map((names) => {
      const dirs = names.filter((n) => sides.has(n));
      if (!dirs.length) return "<div></div>";
      const list = dirs
        .flatMap((n) => sides.get(n))
        .filter((x) => x.d >= time)
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      const rows = list
        .map((a) => {
          const wait = a.trip.s[a.i].a - time;
          const label = panelPosition
            ? trainStatus(a.trip, time)
            : wait <= 0
              ? "정차 중"
              : Math.ceil(wait) + "분 후";
          entries.push(a);
          return `<button>${gradeMark(a.trip)}${esc(a.trip.dest)} <em>${label}</em></button>`;
        })
        .join("");
      return `<div><small>${dirs.map(esc).join(" / ")} 방면</small>${rows || "<p>운행 종료</p>"}</div>`;
    })
    .join("");
  board.querySelectorAll("button").forEach((button, i) => {
    const a = entries[i];
    button.onclick = () => {
      station = selected;
      preferredLine = name;
      const dir = sections(lines[name], [station, a.next])[1] || a.next;
      showTable(name, dir);
    };
  });
}
function clearMapStation() {
  sheetOpen = false;
  if (!selected) return;
  initialHub = selected;
  selected = bandLine = "";
  $(".panelActions")?.remove();
  $(".panel")?.remove();
  draw();
}
let sheetOpen = false;
function platformGuide(n) {
  const entries = Object.entries(stations[n].metroGuide || {});
  if (!entries.length) return "<h2>전철 승강장 안내</h2><p>노선별 승강장 정보 미제공</p>";
  // 같은 노선에서도 경유지가 다르면 별도 방면으로 유지한다.
  const groups = new Map();
  for (const [number, rows] of entries) for (const {line, via} of rows) {
    if (!groups.has(line)) groups.set(line, new Map());
    const directions = groups.get(line), key = JSON.stringify(via);
    if (!directions.has(key)) directions.set(key, {via, numbers:new Set()});
    directions.get(key).numbers.add(number);
  }
  const filter = entries.length > 1 ? `<select class="platformFilter" aria-label="승강장 번호로 찾기">
    <option value="">전체 승강장</option>
    ${entries.map(([n]) => `<option value="${esc(n)}">${esc(n)}번 승강장</option>`).join("")}
  </select>` : "";
  const list = [...groups].map(([name, directions]) =>
    `<section class="platformLine">
      <h3 style="--rail:${lines[name].color}">${esc(name)}</h3>
      ${[...directions.values()].map(({via,numbers}) => {
        const stops = via?.length ? esc(via.join(" · ")) + " 방면" :
          via === null ? "방면 미제공" : "당역종착";
        return `<div class="platformDirection" data-numbers="${esc([...numbers].join(","))}">
          <span>${stops}</span><b>${esc([...numbers].join("·"))}번</b></div>`;
      }).join("")}
    </section>`).join("");
  return `<section class="platformGuide">
    <div class="platformTitle"><h2>전철 승강장 안내</h2>${filter}</div>
    <div aria-live="polite">${list}</div></section>`;
}

function sheetContent(n, name) {
  const s = stations[n];
  return `<div class="sheetTools">
    ${btn("출발", () => setStop("출발", n))}
    ${btn("도착", () => setStop("도착", n))}
    ${btn("시간표", () => {
      station = n;
      preferredLine = name;
      showTable(name, boardsAt(n).get(name)?.keys().next().value || "");
    })}
    ${star("역|" + n, true)}
  </div>
  <div class="sheetLinks">
    ${btn("<span class=sheetTags>" + tags(n) + "</span><strong>모든 노선 도착 정보 ›</strong>", () => openStation(n, name))}
    ${s.railStop ? btn(icon(3) + "<strong>레일링크 기차역 정보 ›</strong>", () => openRailLink(n)) : ""}
  </div>
  <section class="sheetInfo"><h2>역 위치</h2>
    <div class="stationPreview" data-line="${esc(name)}" data-color="${lines[name].color}">
      <div class="previewControls">
        <button aria-label="주변 지도 확대" data-zoom="1">+</button>
        <button aria-label="주변 지도 축소" data-zoom="-1">−</button>
        <button aria-label="선택한 역으로 복귀" data-zoom="0">${glyph("pin")}</button>
      </div>
      <div class="mapCredit"><span></span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · 통계청 2013</div>
    </div>
    <small class="trackNote">흰 점선은 보완 구간 · 승강장 위치는 선로 기준 추정</small>
    ${stationLocation(n, s)}
    ${platformGuide(n)}
    <p>출입구 및 빠른 하차 위치 정보 미제공</p>
    ${btn("주변 역 보기 ›", () => { prefs.near = n; save(); go("근처"); }, "chip")}
  </section>`;
}
// 노선도와 역 상세는 동일한 전철 구간을 사용하고, 화면과 겹치는 경로만 그린다.
function drawPlatforms(ctx,platforms) {
  ctx.lineCap="butt";
  for (const group of platforms.values()) for (const {x,y,u,v,displayHalf:half,width,color,bx,by} of group.values()) {
    ctx.beginPath();
    ctx.moveTo(x-u*half+bx,y-v*half+by);
    ctx.quadraticCurveTo(x-bx,y-by,x+u*half+bx,y+v*half+by);
    ctx.strokeStyle=color;
    ctx.lineWidth=width;
    ctx.stroke();
  }
}
function paintNetwork(ctx, project, w, h, z, accepts = () => true) {
  const width=Math.max(1.4,Math.min(5,Math.log2(z*360/256)-9));
  const platforms=new Map(), lanes=new Map();
  const margin=z>=22000 ? 200+z*.0018 : 10;
  const visible = new Set(), stops = new Set();
  const strokes = [];
  for (const edge of traces.values()) {
    const [left,top] = project([edge.left,edge.top]);
    const [right,bottom] = project([edge.right,edge.bottom]);
    if (right < -margin || left > w+margin || bottom < -margin || top > h+margin) continue;
    const names = edge.names.filter(accepts);
    if (!names.length) continue;
    if (z>=22000 && names.length>1 && edge.ends?.[1]) {
      const end=edge.ends[0].group.names.size >= edge.ends[1].group.names.size ? 0 : 1;
      const {group,side}=edge.ends[end];
      const order=[...group.names];
      const sign=end ? -side : side;
      names.sort((a,b)=>sign*(order.indexOf(a)-order.indexOf(b)));
    }
    const useRails=z>=4000 && edge.ends?.[0] && edge.ends[1];
    const path = (useRails ? edge.rawPoints : edge.points).map(project);
    stops.add(edge.a);
    stops.add(edge.b);
    const offsetAt=railOffsets(edge,names,width,accepts);
    for (const [i,name] of names.entries()) {
      visible.add(name);
      const offset = (i-(names.length-1)/2)*(width+1);
      const lane = path.map(([x,y],j) => {
        const shift=offsetAt(j,name,offset);
        if (!shift) return [x,y];
        // 짧은 승강장 진입 곡선에서 법선이 급변하지 않도록 화면 거리로 접선을 구한다.
        const distance = i => Math.hypot(path[i][0]-x,path[i][1]-y);
        let left=j, right=j;
        while (left>0 && distance(left)<width*2) left--;
        while (right<path.length-1 && distance(right)<width*2) right++;
        const dx=path[right][0]-path[left][0], dy=path[right][1]-path[left][1];
        const taper=path.length===2 ? 1 : Math.min(1,distance(0)/width,distance(path.length-1)/width);
        const k = shift*taper/(Math.hypot(dx,dy)||1);
        return [x-dy*k,y+dx*k];
      });
      const stroke=useRails
        ? platformLane(edge,name,path,lane,z,accepts) : {lane,gaps:edge.strictSource?[]:edge.gaps};
      stroke.color=lines[name].color;
      if (!edge.displayTwin) strokes.push(stroke);
      if (!lanes.has(edge)) lanes.set(edge,new Map());
      lanes.get(edge).set(name,stroke.lane);
      if (z>=22000 && stroke.bars) {
        stroke.bars.forEach((bar,i)=>{
          const station=i ? edge.b : edge.a;
          if (!platforms.has(station)) platforms.set(station,new Map());
          const via=i && edge.via;
          platforms.get(station).set(via ? name+"|"+via : name,{...bar,line:name,color:stroke.color});
        });
      }
    }
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const halo of [true,false]) {
    for (const {lane,color,gaps} of strokes) {
      ctx.lineWidth = width + (halo ? 2 : 0);
      ctx.strokeStyle = halo ? "rgba(255,255,255,.9)" : color;
      ctx.beginPath();
      for (const p of lane) ctx.lineTo(...p);
      ctx.stroke();
      if (!halo && width>=2) {
        ctx.save();
        ctx.setLineDash([2,5]);
        ctx.strokeStyle = "white";
        ctx.lineWidth = width*.55;
        for (const [a,b] of gaps) {
          ctx.beginPath();
          for (let k=a;k<=b;k++) ctx.lineTo(...lane[k]);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  drawPlatforms(ctx,platforms);
  ctx.restore();
  return {visible,stops,platforms,lanes};
}

// 확대 지도는 선택한 노선의 승강장 중심에 안내 표지를 둔다.
function platformLabel(ctx,station,bars,preferred) {
  const line=bars.has(preferred) ? preferred : bars.keys().next().value;
  if (station==="천안") {
    ctx.save();
    ctx.font="bold 12px system-ui";
    ctx.strokeStyle="white";
    ctx.lineWidth=4;
    ctx.fillStyle="#17283a";
    for (const [key,bar] of bars) if (bar.line==="경부선") {
      const east=key==="경부선|남천안";
      const text=east ? "조치원 방면" : "쌍용 방면";
      ctx.textAlign=east ? "left" : "right";
      const x=bar.x+(east ? 8 : -8);
      ctx.strokeText(text,x,bar.y-24);
      ctx.fillText(text,x,bar.y-24);
    }
    ctx.restore();
  }
  if (station==="회덕") {
    ctx.save();
    ctx.font="bold 12px system-ui";
    ctx.textAlign="center";
    ctx.lineWidth=4;
    ctx.strokeStyle="white";
    ctx.fillStyle="#17283a";
    for (const [key,bar] of bars) if (bar.line==="충청선") {
      const text=key.includes("|") ? "계룡 방면" : "옥천 방면";
      ctx.strokeText(text,bar.x,bar.y-23);
      ctx.fillText(text,bar.x,bar.y-23);
    }
    ctx.restore();
  }
  // 긴 공용 승강장의 각 색상에 노선 심볼을 붙인다. 역명은 한 번만 쓴다.
  const occupied=[];
  for (const [id,bar] of new Map([[line,bars.get(line)],...bars])) {
    if (id!==line && bar.parts<2) continue;
    const {x,y,color}=bar;
    const sign=lineAbbreviation(bar.line);
    ctx.save();
    ctx.font="bold 12px system-ui";
    const w=Math.max(22,Math.ceil(ctx.measureText(sign).width)+12);
    const box=[x-w/2,x+w/2,y];
    if (occupied.some(([a,b,c])=>box[0]<b+3 && box[1]>a-3 && Math.abs(y-c)<36)) {
      ctx.restore();
      continue;
    }
    occupied.push(box);
    ctx.translate(x,y);
    ctx.textAlign="center";
    ctx.textBaseline="middle";
    ctx.beginPath();
    ctx.roundRect(-w/2,-11,w,22,11);
    ctx.fillStyle="#fff";
    ctx.fill();
    ctx.strokeStyle=color;
    ctx.lineWidth=2;
    ctx.stroke();
    ctx.fillStyle=contrast(color)==="white" ? color : "#182131";
    ctx.fillText(sign,0,0);
    ctx.restore();
  }
  const {x,y}=bars.get(line);
  const title=station.endsWith("역") ? station : station+"역";
  ctx.save();
  ctx.translate(x,y);
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.font="bold 13px system-ui";
  ctx.lineJoin="round";
  ctx.strokeStyle="#fff";
  ctx.lineWidth=4;
  ctx.strokeText(title,0,22);
  ctx.fillStyle="#152236";
  ctx.fillText(title,0,22);
  const width=ctx.measureText(title).width;
  ctx.restore();
  return [x-width/2,y+28,width,station];
}

function stationPreview() {
  const host = $(".stationPreview");
  if (!sheetOpen || !host || !selected) return;
  let canvas = host.querySelector("canvas");
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  const point = n => mercator(stations[n].game?.xy ?? stations[n].xy);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label",selected+"역 주변 전체 전철 노선도");
    host.prepend(canvas);
    host.view = {center:point(selected),level:15};
    let drag;
    canvas.onpointerdown = e => {
      canvas.setPointerCapture(e.pointerId);
      drag = [e.clientX,e.clientY,...host.view.center];
    };
    canvas.onpointermove = e => {
      if (!drag) return;
      const z = 256*2**host.view.level/360;
      host.view.center = [drag[2]-(e.clientX-drag[0])/z,drag[3]-(e.clientY-drag[1])/z];
      stationPreview();
    };
    canvas.onpointercancel = canvas.onpointerup = () => { drag = null; };
    for (const b of host.querySelectorAll("button[data-zoom]")) b.onclick = () => {
      const delta = Number(b.dataset.zoom);
      if (!delta) host.view = {center:point(selected),level:15};
      else host.view.level = Math.max(6,Math.min(19,host.view.level+delta));
      stationPreview();
    };
  }
  const ctx = canvas.getContext("2d");
  canvas.width = w * devicePixelRatio;
  canvas.height = h * devicePixelRatio;
  ctx.scale(devicePixelRatio,devicePixelRatio);
  const {center:[x,y],level} = host.view;
  const z = 256*2**level/360;
  const shift=stationShift(selected,host.dataset.line,z);
  const project = ([u,v]) => [w/2+(u-x)*z-shift.dx,h/2+(v-y)*z-shift.dy];
  drawBasemap(ctx,project,z,w,h,document.documentElement.dataset.theme==="다크");
  const {visible,stops,platforms} = paintNetwork(ctx,project,w,h,z);
  host.dataset.lines = [...visible].join("|");
  const labels = [];
  for (const n of new Set([selected,...stops])) {
    const bar=platforms.get(n)?.get(host.dataset.line);
    const [a,b] = bar ? [bar.x,bar.y] : project(point(n));
    if (a<0 || a>w || b<0 || b>h || (level<10 && n!==selected)) continue;
    const active = n===selected;
    if (platforms.has(n)) {
      platformLabel(ctx,n,platforms.get(n),active && host.dataset.line);
      continue;
    }
    const radius=geoStop(ctx,n,a,b,visible,active && host.dataset.color);
    ctx.font=geoFont(n);
    const width = ctx.measureText(n).width;
    const left = a+radius+5+width<w-46 ? a+radius+5 : a-radius-width-5;
    const top = b<26 ? b+20 : b-8;
    if (!active && (left<2 || left+width>w-45 || top>h-20 ||
      labels.some(([x,y,r])=>Math.abs(y-top)<18 && left<r+4 && left+width>x-4))) continue;
    labels.push([left,top,left+width]);
    geoName(ctx,n,left,top);
  }
}

function expandStation(open) {
  const sheet = $(".stationSheet");
  if (!sheet) return;
  const body = sheet.querySelector(".sheetBody");
  if (open && !body.childElementCount) {
    recent(selected);
    body.innerHTML = sheetContent(selected, $(".arrivals").dataset.line);
  }
  sheetOpen = open;
  sheet.scrollTop = 0;
  sheet.classList.toggle("expanded", open);
  if (!open) sheet.style.setProperty("--summary", sheet.querySelector(".sheetSummary").offsetHeight + 1 + "px");
  body.inert = !open;
  const handle = sheet.querySelector(".sheetGrip");
  handle.setAttribute("aria-expanded", String(open));
  handle.setAttribute("aria-label", open ? "역 상세 접기" : "역 상세 펼치기");
  sheet.style.height = "";
  if (open) {
    loadTracks();
    stationPreview();
  }
}
function setupSheet() {
  const sheet = $(".stationSheet");
  if (!sheet) return;
  const head = sheet.querySelector(".sheetSummary");
  const handle = sheet.querySelector(".sheetGrip");
  sheet.style.setProperty("--summary", head.offsetHeight + 1 + "px");
  if (sheetOpen || desktop.matches) expandStation(true);
  handle.onclick = () => expandStation(!sheetOpen);
  let drag, moved = false;
  head.onpointerdown = e => {
    if (!e.isPrimary || sheet.scrollTop > 0) return;
    if (e.pointerType === "mouse" && e.target.closest("button") && e.target !== handle) return;
    moved = false;
    e.target.setPointerCapture(e.pointerId);
    drag = { y:e.clientY, x:e.clientX, height:sheet.offsetHeight, open:sheetOpen };
  };
  head.onpointermove = e => {
    if (!drag) return;
    const delta = drag.y - e.clientY;
    if (!moved && Math.abs(delta) < 6) return;
    if (!moved && Math.abs(e.clientX - drag.x) > Math.abs(delta)) {
      drag = null;
      return;
    }
    if (!moved) {
      head.setPointerCapture(e.pointerId);
      sheet.classList.add("dragging");
      if (!sheetOpen) expandStation(true);
      moved = true;
    }
    sheet.style.height = Math.max(head.offsetHeight, drag.height + delta) + "px";
  };
  head.onpointerup = head.onpointercancel = e => {
    if (drag && moved) {
      sheet.classList.remove("dragging");
      const delta = drag.y - e.clientY;
      expandStation(e.type === "pointercancel" || Math.abs(delta) < 30 ? drag.open : delta > 0);
    }
    drag = null;
  };
  head.addEventListener("click", e => {
    if (moved && e.detail) { e.stopPropagation(); e.preventDefault(); }
    moved = false;
  }, true);
}
function stationPanel(n) {
  const choices = stations[n].lines.filter(
    (k) => region === "전체" || lines[k].region === region,
  );
  const name = [bandLine, focus, ...choices].find((l) => choices.includes(l));
  const l = lines[name];
  const nav = stationNeighbors(l, n).map((neighbors, i) => {
    const links = neighbors
      .map((k, j) =>
        btn(
          (!i && !j ? "‹ " : "") +
            esc(k) +
            (i && j === neighbors.length - 1 ? " ›" : ""),
          () => {
            selected = k;
            bandLine = name;
            dx = dy = 0;
            render();
          },
        ),
      )
      .join('<span aria-hidden="true"> / </span>');
    return '<div class="neighbors">' + links + "</div>";
  });
  const tabs = choices.map((k) => lineSign(k, k === name)).join("");
  // 역·노선 변경 직후의 첫 레이아웃부터 펼친 높이를 유지한다.
  return `<section class="panel stationSheet${sheetOpen ? " expanded" : ""}" aria-label="선택한 역">
 <div class="sheetSummary">
 <button class="sheetGrip" aria-label="역 상세 펼치기" aria-expanded="false"></button>
 <div class=panelHead><div class=lineChoices role=group aria-label="노선 선택">${tabs}</div><button class="panelMode" aria-pressed="${panelPosition}" aria-label="시간표 기반 현위치 표시" data-act="${bind(togglePanelMode)}"><span class="sourceLabel">${panelPosition ? "현위치" : "시간표"}</span></button>
 <button aria-label="도착 정보 새로고침" data-act="${bind(refreshPanelArrivals)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10a10 10 0 0 1 19-2l-1-5m1 5-5-1M22 14a10 10 0 0 1-19 2l1 5m-1-5 5 1"/></svg></button>
 <button aria-label="닫기" data-act="${bind(clearMapStation)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16M20 4 4 20"/></svg></button></div>
 <div class=stationBand style="--rail:${l.color};--railText:${contrast(l.color)}">${nav[0]}<b>${esc(n)}</b>${nav[1]}</div>
 <div class="duo arrivals" data-line="${esc(name)}" aria-label="방면별 다음 열차"></div>
 </div><div class="sheetBody" inert></div>
 </section>`;
}
function stationMenu(n) {
  const item = (label, path, action) =>
    btn(
      `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}`,
      action,
    );
  return `<div class="panelActions" role="group" aria-label="${esc(n)} 역 메뉴">${item("출발", "M5 19 19 5M7 5h12v12", () => setStop("출발", n))}${item("경유", "M3 12h18M12 3v18", () => setStop("경유", n))}${item("도착", "M19 5 5 19M17 19H5V7", () => setStop("도착", n))}${item("상세", "M4 12h.5M12 12h.5M20 12h.5", () => expandStation(true))}</div>`;
}
let pickedTrip = "", followTrip = "", lockedTrip = "";
function followText() {
  return lockedTrip ? "고정 해제" : followTrip ? "따라가기 해제" : "열차 따라가기";
}
let lockedView;
function syncLockControls() {
  for (const control of document.querySelectorAll(
    ".trainClose,.mapTools select,.mapTools button:last-child,.cityBar button,.stopTracking,.mapTop .search,.mapStage + .row button:last-child"
  )) control.disabled=Boolean(lockedTrip);
}
function followSelected(on,lock=false) {
  lockedView=lock ? {region,focus,mapMode,initialHub,zoom} : null;
  lockedTrip=lock ? pickedTrip : "";
  followTrip=on ? pickedTrip : "";
  syncLockControls();
  const button=$(".trainFollow");
  if (button) {
    button.textContent=followText();
    button.dataset.locked=String(lock);
    button.setAttribute("aria-pressed",String(on));
  }
  if (on) $(".mapStage canvas")?.centerTrain?.();
}
function bindFollowButton(button) {
  if (!button) return;
  let timer, held=false, start;
  const cancel=()=>{ clearTimeout(timer); start=null; };
  button.oncontextmenu=e=>e.preventDefault();
  button.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0) return;
    held=false;
    start=[e.clientX,e.clientY];
    button.setPointerCapture(e.pointerId);
    timer=setTimeout(()=>{
      if (!button.isConnected || !pickedTrip) return;
      held=true;
      followSelected(true,true);
    },550);
  };
  button.onpointermove=e=>{
    if (start && Math.hypot(e.clientX-start[0],e.clientY-start[1])>10) {
      held=true;
      cancel();
    }
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=cancel;
  button.onclick=e=>{
    if (held && e.detail) { held=false; return; }
    followSelected(e.shiftKey || followTrip!==pickedTrip,e.shiftKey);
  };
}
function mapTrainPanel(t) {
  const color=lines[t.line].color;
  return `<div role="region" class="trainCard" aria-label="선택한 열차" style="--rail:${color};--railInk:${contrast(color)}">
    <div class="trainControls">
      <button class="trainFollow" title="길게 누르거나 Shift와 함께 선택하면 고정" data-locked="${lockedTrip===t.id}" aria-pressed="${followTrip===t.id}">${followText()}</button>
      <button aria-label="열차 위치로 이동" data-act="${bind(()=>$(".mapStage canvas")?.centerTrain?.())}">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/></svg>
      </button>
    </div>
    <section class="trainBody">
      <div class="trainHeading">
        <button class="trainDetails" aria-label="전체 정차역과 시간표" data-act="${bind(()=>openTrain(t,position(t,now())?.i??0))}">
          <span>${esc(t.line)}</span><b>${esc(t.dest)} 방면</b> <small>(${grade(t)})</small>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m5 2 6 6-6 6"/></svg>
        </button>
        <button class="trainClose" aria-label="닫기" data-act="${bind(()=>{pickedTrip="";render()})}">
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24"><path d="M5 5l14 14M5 19 19 5"/></svg>
        </button>
      </div>
      <div class="trainProgress" aria-live="polite"></div>
      <div class="trainWindow"><div class="trainSegment">
        <div class="trainPin"><small>${t.svc+1}편성</small>
          ${trainDrawing()}
        </div>
        <div class="trainEnds"><span></span><span></span></div>
      </div></div>
    </section>
  </div>`;
}
function updateTrainPanel(t,p,stop,next,time,geographicMissing=false) {
  const card=$(".trainCard");
  if (!card) return;
  const eta=Math.ceil(next.a-time);
  const state=p.state==="정차" ? "정차 중" : p.state==="접근" ? "접근 중" : "운행 중";
  const key=[p.i,state,eta,t.delay,geographicMissing].join("/");
  if (card.dataset.status!==key) {
    card.dataset.status=key;
    card.querySelector(".trainProgress").innerHTML=`<strong>${esc(next.n)}까지 <em>${eta}분</em></strong>
      <div><b>${state}</b> • ${clock(next.a)} 도착${geographicMissing ? " · 지리 선형 확인 중" : ""}${t.delay ? " · "+t.delay+"분 지연" : ""}</div>`;
    const ends=card.querySelector(".trainEnds");
    const segment=card.querySelector(".trainSegment");
    if (Number(segment.dataset.index)+1===p.i &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // 새 구간의 첫 역과 이전 구간의 도착역은 같은 위치에서 출발한다.
      segment.dataset.previous=ends.firstChild.textContent;
      segment.animate([{transform:"translateX(60%)"},{transform:"translateX(0)"}],
        {duration:1000,easing:"linear"});
    }
    segment.dataset.index=p.i;
    ends.firstChild.textContent=stop.n;
    ends.lastChild.textContent=next.n;
    ends.setAttribute("aria-label",stop.n+" → "+next.n);
  }
  const progress=travelProgress(stop.d,next.a,time);
  const percent=(20+60*progress).toFixed(2)+"%";
  if (card.style.getPropertyValue("--progress")!==percent)
    card.style.setProperty("--progress",percent);
}
const stopPaths = new WeakMap();
function stopPath(t, i) {
  const line = lines[t.line];
  if (!stopPaths.has(line)) stopPaths.set(line, new Map());
  const cache = stopPaths.get(line);
  const pair = [t.s[i].n, t.s[i + 1].n];
  const key = JSON.stringify(pair);
  if (!cache.has(key)) cache.set(key, mappedStops(line, ...pair));
  return cache.get(key);
}
// 지역별로 대표 역에 초점을 두되, 노선 필터나 지리 지도에는 적용하지 않는다.
const cityViews = {
  수도권: [["서울", "서울", 9], ["강남", "삼성", 9], ["인천", "부평", 8],
    ["수원", "수원", 8], ["고양", "일산", 7]],
  영남: [["부산", "부전", 6], ["대구", "두류", 6], ["울산", "태화강", 8],
    ["창원", "창원", 5], ["포항", "포항", 5]],
};
let cityScale = 0;
function cityBar() {
  if (mapMode !== "노선도" || focus || highlight || !cityViews[region]) return "";
  const views = cityViews[region].filter(([, n]) => data.layout[n]);
  return '<div class="cityBar" role="group" aria-label="도시별 노선도">' +
    [["권역 전체", "", 0], ...views].map(([label, n, scale]) =>
      btn(label, () => {
        resetMap();
        initialHub = n;
        cityScale = scale;
        render();
      }, !selected && initialHub === n && !dx && !dy ? "cityActive" : "")).join("") + "</div>";
}
function mapPage() {
  if (lockedTrip && lockedView && (pickedTrip!==lockedTrip || !showLive)) {
    ({region,focus,mapMode,initialHub,zoom}=lockedView);
    selected=bandLine="";
    pickedTrip=followTrip=lockedTrip;
    showLive=true;
  }
  const trip = pickedTrip && db?.trips.find(t => t.id === pickedTrip);
  if (!trip || !showLive || !position(trip, now())) pickedTrip = "";
  if (!pickedTrip) { followTrip=lockedTrip=""; lockedView=null; }
  const hint = pending ? "경로 검색 중…" :
    from && !to ? esc(from) + " 출발 · 도착역 선택" :
    to && !from ? esc(to) + " 도착 · 출발역 선택" :
    via && !from && !to ? esc(via) + " 경유 · 출발역 선택" :
    "역명 검색 · 즐겨찾기";
  const list = data.lines
    .filter((l) => region === "전체" || l.region === region)
    .map((l) => l.name);
  for(const d of data.draftLines||[])if(region==="전체"||d.region===region)list.push(d.name+" (미운행)");
  const visibleDraft=(data.draftLines||[]).filter(d=>(region==="전체"||d.region===region)&&(!focus||focus===d.name+" (미운행)"));
  return (
    (highlight
      ? "<p>검색 경로 · 분기를 확정할 수 없는 구간은 강조 생략</p>"
      : "") +
    "<div class=mapTop>" +
    (tracking
      ? btn("추적 해제", untrack, "stopTracking")
      : btn(icon(4) + "<span class=sr>더보기 메뉴</span>", () => go(4))) +
    btn(icon(5) + hint, () => search(), "search wide") +
    "</div>" +
    "<div class=mapTools>" +
    select("지역", regions, region, (r) => {
      region = r;
      focus = "";
      resetMap();
      const first = cityViews[r]?.[0];
      if (first && mapMode === "노선도" && data.layout[first[1]]) {
        initialHub = first[1];
        cityScale = first[2];
      }
      render();
    }) +
    select("노선", ["전체", ...list], focus || "전체", (v) => {
      focus = v === "전체" ? "" : v;
      resetMap();
      render();
    }) +
    btn(mapMode === "노선도" ? "지리 지도 보기" : "노선도 보기", () => {
      mapMode = mapMode === "노선도" ? "지리" : "노선도";
      dx = dy = 0;
      render();
    }) +
    btn(showLive ? "열차 숨김" : "열차 표시", () => {
      showLive = !showLive;
      render();
    }) +
    "</div>" +
    cityBar() +
    '<div class=mapStage><canvas tabindex="0" aria-label="노선도. 방향키로 이동, 더하기 빼기로 확대 축소"></canvas>' +
    (visibleDraft.length ? `<div role="status" class="mapPending">${visibleDraft.map(d=>esc(d.name)).join(", ")} · 미운행 (운행 준비 중)${mapMode==="지리"&&visibleDraft.some(d=>d.geoPending.length)?" · 일부 실제 선형 확인 중":""}</div>` : "") +
    (mapMode==="지리"&&data.geographicPending?.length ? `<div role="status" class="mapPending">${focus ? esc(focus)+" · " : ""}일부 선형 확인 중: 노선도·시간표는 이용 가능하며 확인되지 않은 구간의 지리 경로와 열차 위치는 표시하지 않습니다.</div>`:"") +
    (mapMode === "지리" ? '<div class="mapCredit"><span></span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · <a href="https://github.com/southkorea/southkorea-maps" target="_blank" rel="noopener">통계청 2013</a></div>' : "") +
    (selected ? stationMenu(selected) : "") +
    "</div>" +
    row(
      btn("− 축소", () => scale(0.65)) +
        btn("+ 확대", () => scale(1.6)) +
        btn(
          "전체 보기",
          () => {
            region = "전체";
            focus = "";
            resetMap();
            render();
          },
          "on",
        ),
    ) +
    "<small>" +
    (mapMode === "지리"
      ? "승강장 위치와 복선 운행 방향은 추정 · 회색은 전체 선로 · 흰 점선은 보완 구간 · 열차 위치는 시간표 기반 추정"
      : "일반 노선도 · 색 점이 있는 표지는 환승역 · 나란한 선은 공유 구간") +
    " · 노선 선택 시 사각형은 급행 정차 · 열차를 눌러 시간표 기반 운행 구간 확인</small>" +
    (pickedTrip ? mapTrainPanel(trip) : selected ? stationPanel(selected) : "")
  );
}
// 캔버스 중심 기준 좌표로 확대 전 기준점을 새 손가락 중심에 맞춘다.
function scale(k, anchor = { x: 0, y: 0 }, target = anchor) {
  $(".cityActive")?.classList.remove("cityActive");
  const base = anchor.view ?? { zoom, dx, dy };
  zoom = Math.min(mapMode === "지리" ? geoLimit : 160, Math.max(1, base.zoom * k));
  const ratio = zoom / base.zoom;
  dx = target.x + (base.dx - anchor.x) * ratio;
  dy = target.y + (base.dy - anchor.y) * ratio;
  draw();
}
// 역 위치 미리보기와 전체 지리 지도에서 같은 축척과 역 기호를 사용한다.
function geoStop(ctx,n,x,y,visible,selectedColor) {
  const routes=stations[n].lines.filter(line=>visible.has(line));
  const radius=selectedColor ? 9 : 4;
  ctx.beginPath();
  ctx.arc(x,y,radius,0,Math.PI*2);
  ctx.fillStyle="#fff";
  ctx.fill();
  ctx.lineWidth=selectedColor ? 3 : 2;
  ctx.strokeStyle=routes.length===1 ? lines[routes[0]].color : "#203047";
  ctx.stroke();
  if (selectedColor) {
    ctx.beginPath();
    ctx.arc(x,y,5,0,Math.PI*2);
    ctx.fillStyle=selectedColor;
    ctx.fill();
  }
  return radius;
}
const geoFont=n=>(n===selected ? "bold 14px" : "600 12px")+" system-ui";
function geoName(ctx,n,x,y) {
  ctx.font=geoFont(n);
  ctx.strokeStyle="#fff";
  ctx.lineWidth=4;
  ctx.strokeText(n,x,y);
  ctx.fillStyle="#182037";
  ctx.fillText(n,x,y);
}
let areas, loadingAreas;
const tiles = new Map();
// 현재 화면에 필요한 타일만 재시도한다. 요청이 멈추거나 늦게 끝나도
// 이전 요청의 결과가 새 이미지를 덮어쓰지 않도록 한다.
function mapTile(key) {
  let item=tiles.get(key);
  if (item) {
    tiles.delete(key);
    tiles.set(key,item);
    if (item.state!=="retry" || Date.now()<item.next) return item;
  }
  if (!navigator.onLine) return item;
  const img=new Image();
  const attempt=item ? item.attempt+1 : 1;
  item={img,attempt,state:"loading"};
  tiles.set(key,item);
  const finish=ok=>{
    if (tiles.get(key)!==item || item.state!=="loading") return;
    clearTimeout(item.timer);
    img.onload=img.onerror=null;
    if (ok) item.state="ready";
    else if (attempt<3) {
      item.state="retry";
      const delay=attempt===1?1800:6500;
      item.next=Date.now()+delay;
      item.timer=setTimeout(refreshTiles,delay+20);
    } else item.state="failed";
    refreshTiles();
  };
  img.onload=()=>finish(true);
  img.onerror=()=>finish(false);
  item.timer=setTimeout(()=>{finish(false);img.removeAttribute("src");},15000);
  img.referrerPolicy="strict-origin-when-cross-origin";
  img.src="https://tile.openstreetmap.org/"+key+".png";
  return item;
}
function retryMap() {
  for(const [key,item] of tiles) if(item.state==="failed" || item.state==="retry"){
    clearTimeout(item.timer);
    tiles.delete(key);
  }
  refreshTiles();
}
function drawBasemap(ctx, project, z, w, h, dark) {
  if (!loadingAreas) loadingAreas = load("basemap").then(data => {
    areas = data.areas.map(([name, ring]) => [name, ring.map(mercator)]);
    refreshTiles();
  }).catch(() => { loadingAreas = null; });
  ctx.save();
  ctx.fillStyle = dark ? "#152e44" : "#c7e6f5";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = dark ? "#47576a" : "#bdc9c1";
  ctx.lineWidth = 0.8;
  ctx.font = "12px system-ui";
  ctx.textAlign = "center";
  for (const [name, ring] of areas || []) {
    const points = ring.map(project);
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const a = Math.min(...xs), b = Math.max(...xs), u = Math.min(...ys), v = Math.max(...ys);
    if (a > w || b < 0 || u > h || v < 0) continue;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    ctx.closePath();
    ctx.fillStyle = dark ? "#202f37" : "#f1f4eb";
    ctx.fill();
    ctx.stroke();
    if (b - a > 85 && v - u > 42) {
      ctx.fillStyle = dark ? "#90a7ad" : "#718587";
      ctx.fillText(name, (a + b) / 2, (u + v) / 2);
    }
  }
  const level = Math.max(1, Math.min(18, Math.round(Math.log2(z * 360 / 256))));
  const count = 2 ** level, size = 360 * z / count;
  const [left, top] = project([-180, -180]);
  if (dark) ctx.filter = "invert(1) hue-rotate(180deg) brightness(0.8)";
  let drawn = 0, total = 0, failed = 0;
  for (let x = Math.max(0, Math.floor(-left / size)); x < count && left + x * size < w; x++)
    for (let y = Math.max(0, Math.floor(-top / size)); y < count && top + y * size < h; y++) {
      const key = level + "/" + x + "/" + y;
      total++;
      const item=mapTile(key);
      const px=left+x*size, py=top+y*size;
      if(item?.state==="ready"){
        ctx.drawImage(item.img,px,py,size+.5,size+.5);
        drawn++;
        continue;
      }
      if(item?.state==="failed") failed++;
      // 확대 직후에는 이전 축척에서 이미 받은 같은 위치의 지도를 사용한다.
      for(let step=2;step<=8;step*=2){
        const parent=tiles.get([level-Math.log2(step),Math.floor(x/step),Math.floor(y/step)].join("/"));
        if(parent?.state!=="ready")continue;
        const side=parent.img.naturalWidth/step;
        ctx.drawImage(parent.img,(x%step)*side,(y%step)*side,side,side,px,py,size+.5,size+.5);
        break;
      }
    }
  ctx.restore();
  // 대형 PC 지도와 역 미리보기가 동시에 열린 경우에도 화면 안의 타일은 유지한다.
  const source = (ctx.canvas.parentElement || $(".mapStage")).querySelector(".mapCredit");
  source.dataset.total=total;
  const visible=Array.from(document.querySelectorAll(".mapCredit")).reduce((n,el)=>n+Number(el.dataset.total||0),0);
  while(tiles.size>Math.max(100,visible+32)){
    const [old,item]=tiles.entries().next().value;
    clearTimeout(item.timer);
    item.img.onload=item.img.onerror=null;
    tiles.delete(old);
  }
  source.dataset.tiles=drawn;
  const label=source.querySelector("span");
  const status=drawn===total?"":!navigator.onLine?"오프라인 · ":failed?"지도 다시 불러오기":"지도 로딩 중 · ";
  if(label.textContent!==status){
    label.textContent="";
    if(failed && navigator.onLine){
      const retry=document.createElement("button");
      retry.textContent=status;
      retry.onclick=retryMap;
      label.append(retry);
    } else label.textContent=status;
  }
}
let tileFrame;
function refreshTiles() {
  if (tileFrame) return;
  tileFrame = requestAnimationFrame(() => {
    tileFrame = null;
    stationPreview();
    if (page === 1 && mapMode === "지리" && $("canvas")) draw();
  });
}
window.addEventListener("online",retryMap);
window.addEventListener("offline",refreshTiles);
let tracks, loadingTracks, platformGroups=new Map();
function stationShift(station,line,z,accepts=()=>true) {
  const [route,via]=selectedPlatform.split("|");
  const key=via && route===line && platformGroups.has(station+"|"+via) ? station+"|"+via : station;
  const group=platformGroups.get(key)?.find(g=>g.names.has(line));
  return z>=22000 && group && accepts(line) ? platformOffset(group,line,z,accepts) : {dx:0,dy:0};
}
const traces = [], lineTraces = new Map();

function loadTracks() {
  if (tracks || loadingTracks) return;
  loadingTracks = load("tracks")
    .then((payload) => {
      if (payload.mapSource !== data.mapSource) throw Error();
      payload.traces=displayRails(payload.traces,stations);
      platformGroups=stationApproaches(payload.traces,stations);
      indexSharedRails(payload.traces);
      for (const edge of payload.traces) {
        const points = edge.points;
        const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
        const trace = {
          ...edge, points, left: Math.min(...xs), right: Math.max(...xs),
          top: Math.min(...ys), bottom: Math.max(...ys),
        };
        traces.push(trace);
        for (const line of edge.names) {
          if (!lineTraces.has(line)) lineTraces.set(line,new Map());
          indexGeographicTrace(lineTraces.get(line),trace);
        }
      }
      tracks = (payload.displayGeometry || payload.geometry).map((path) => {
        const points = path.map(mercator);
        const xs = points.map((p) => p[0]),
          ys = points.map((p) => p[1]);
        return {
          points,
          left: Math.min(...xs),
          right: Math.max(...xs),
          top: Math.min(...ys),
          bottom: Math.max(...ys),
        };
      });
      stationPreview();
      if (page === 1 && mapMode === "지리") draw();
    })
    .catch(() =>
      notify("정밀 선로를 불러오지 못했습니다. 역 위치만 표시합니다."),
    )
    .finally(() => {
      loadingTracks = null;
    });
}
const railLogos = new Map();
// 원본 흰 바탕을 알파로 변환하고 가장자리의 흰색 혼합분도 제거한다.
function logoLayer(img, dark) {
  const layer = document.createElement("canvas");
  layer.width = img.naturalWidth;
  layer.height = img.naturalHeight;
  const ctx = layer.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, layer.width, layer.height);
  const rgba = pixels.data;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = Math.min(1, (255 - Math.min(rgba[i], rgba[i+1], rgba[i+2])) / 180);
    if (!a) {
      rgba[i+3] = 0;
      continue;
    }
    for (let j = i; j < i + 3; j++) {
      const color = 255 - (255 - rgba[j]) / a;
      rgba[j] = dark ? color * 0.58 + 107 : color;
    }
    rgba[i+3] *= a;
  }
  ctx.putImageData(pixels, 0, 0);
  return layer;
}
// 이 레이어는 일반 안내도 전용이며 역과 선로의 클릭 영역을 만들지 않는다.
function paintLandscape(ctx, project, css, z) {
  const { coast, islands, parks } = data.scenery;
  const color = (key) => css.getPropertyValue(key).trim();
  const water = color("--river");
  ctx.save();
  const sea = new Path2D();
  for (const ring of [coast, ...islands]) {
    sea.moveTo(...project(ring[0]));
    for (const p of ring.slice(1)) sea.lineTo(...project(p));
    sea.closePath();
  }
  ctx.fillStyle = water;
  ctx.fill(sea, "evenodd");
  for (const { x, y, w, h, lake } of parks) {
    if (w * z < 3) continue;
    ctx.beginPath();
    const corners = [
      [-1, -0.15],
      [-0.55, -1],
      [0.42, -1],
      [1, -0.32],
      [1, 0.34],
      [0.48, 1],
      [-0.46, 1],
      [-1, 0.36],
    ];
    for (const [u, v] of corners)
      ctx.lineTo(...project([x + w * u, y + h * v]));
    ctx.closePath();
    ctx.fillStyle = lake ? water : color("--park");
    ctx.fill();
  }
  ctx.restore();
  return sea;
}

function placeAreaNames(ctx, project, css, z, w, h, free) {
  const { parks, places } = data.scenery;
  const used = [];
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  function place(name, at, size, tint, range) {
    const [cx, cy] = project(at);
    if (cx < -range || cx > w + range || cy < -range || cy > h + range) return;
    ctx.font = "600 " + size + "px system-ui,sans-serif";
    const rx = ctx.measureText(name).width / 2 + 4,
      ry = size / 2 + 4;
    for (const [u, v] of [
      [0, 0],
      [0, -0.55],
      [0, 0.55],
      [0.7, 0],
      [-0.7, 0],
      [0.7, 0.7],
      [-0.7, -0.7],
      [-0.7, 0.7],
      [0.7, -0.7],
      [0, 1],
      [0, -1],
    ]) {
      const x = cx + range * u,
        y = cy + range * v;
      if (
        used.some(
          ([a, b, r]) =>
            Math.abs(x - a) < rx + r + 38 && Math.abs(y - b) < size + 55,
        )
      )
        continue;
      if (!free(x, y, rx, ry, cx, cy)) continue;
      ctx.fillStyle = tint;
      ctx.fillText(name, x, y);
      used.push([x, y, rx]);
      return;
    }
  }
  const color = (key) => css.getPropertyValue(key).trim();
  for (const p of parks) {
    if (p.w * z > 26)
      place(
        p.name,
        [p.x, p.y],
        11,
        color(p.lake ? "--river-ink" : "--landmark"),
        Math.min(32, p.h * z * 0.65),
      );
  }
  const local = z >= 11;
  for (const p of places) {
    if (region !== "전체" && !p.regions.includes(region)) continue;
    if ((p.level && !local) || (!p.level && local && p.count > 14)) continue;
    if (p.count < (z < 1 ? 12 : z < 2 ? 6 : z < 4 ? 3 : 1)) continue;
    place(
      p.name,
      p.at,
      p.level ? 16 : z < 2 ? 13 : 18,
      color("--area"),
      Math.min(105, 30 + z * 6),
    );
  }
  ctx.restore();
}
function setupMap() {
  bindFollowButton($(".trainFollow"));
  if (pickedTrip) syncLockControls();
  for (const brand of ["KTX", "SRT"]) {
    if (railLogos.has(brand)) continue;
    const img = new Image();
    img.onload = () => {
      railLogos.set(brand, { 라이트: logoLayer(img, false), 다크: logoLayer(img, true) });
      if (page === 1 && $("canvas")) draw();
    };
    img.src = brand.toLowerCase() + ".png";
    railLogos.set(brand, null);
  }
  const c = $("canvas"),
    screenCtx = c.getContext("2d"),
    geo = mapMode === "지리";
  if (geo) loadTracks();
  const ls = data.lines.filter((l) => region === "전체" || region === l.region),
    pts = {},
    edges = geo ? new Map() : diagramSegments(ls);
  for (const l of ls)
    for (const r of l.routes) {
      r.stations.forEach((n, i) => {
        const [x, y] = geo
          ? (stations[n].game?.xy ?? stations[n].xy)
          : data.layout[n];
        pts[n] ??= geo ? mercator([x, y]) : [x, y];
      });
    }
  const guides = geo ? new Map() : diagramDirections(ls, edges, db);
  const exits = exitLanes(edges, data.paths);
  // 노선 필터와 무관하게, 도식에 실제로 그려지는 노선만 환승 표지에 넣는다.
  const services = new Map(),
    axes = new Map(),
    terminals = new Map();
  for (const [key, { a, b, names }] of edges) {
    const path = data.paths[key];
    for (const [n, [x, y]] of [
      [a, path[1]],
      [b, path.at(-2)],
    ]) {
      if (!services.has(n)) services.set(n, new Set());
      names.forEach((k) => services.get(n).add(k));
      if (!axes.has(n) || axes.get(n).weight < names.length)
        axes.set(n, {
          weight: names.length,
          vertical: Math.abs(x - pts[n][0]) < Math.abs(y - pts[n][1]),
        });
    }
  }
  for (const line of ls) {
    const degree = new Map();
    for (const { a, b, names } of edges.values())
      if (names.includes(line.name))
        for (const n of [a, b]) degree.set(n, (degree.get(n) || 0) + 1);
    for (const [n, count] of degree)
      if (count === 1 && (!focus || focus === line.name)) {
        if (!terminals.has(n)) terminals.set(n, []);
        terminals.get(n).push(line);
      }
  }
  const drafts=(data.draftLines||[]).filter(d=>(region==="전체"||d.region===region)&&(!focus||focus===d.name+" (미운행)"));
  const draftFocused=drafts.some(d=>focus===d.name+" (미운행)");
  const active = Object.keys(pts).filter(
    (n) => !focus || stations[n].lines.includes(focus),
  );
  const framing =
    highlight && chosen
      ? chosen.flatMap((l) => l.stops.map((p) => p.n)).filter((n) => pts[n])
      : active;
  const framePoints=framing.map(n=>pts[n]);
  if(!highlight)for(const d of drafts)for(const s of d.stations)framePoints.push(geo?mercator(s.geo):s.layout);
  const bounds = [0, 1].map((i) => {
    const a = framePoints.map(p=>p[i]);
    return [Math.min(...a), Math.max(...a)];
  });
  const center = bounds.map(
    ([a, b], i) => pts[selected || initialHub]?.[i] ?? (a + b) / 2,
  );
  const express = new Set();
  for (const l of ls)
    if (!focus || focus === l.name)
      for (const t of db?.byLine.get(l.name) || [])
        if (t.cls) for (const p of t.s) express.add(p.n);
  let hit = [],
    labels = [],
    trainHits = [],
    paintLive = () => {};
  draw = () => {
    // 열차를 따라갈 때 여유 영역까지 미리 그려 프레임마다 지도를 재배치하지 않는다.
    const viewW=c.clientWidth, viewH=c.clientHeight;
    if(!viewW || !viewH) return;
    // 대형·고해상도 화면의 캔버스 두 장에 쓰이는 픽셀 수를 제한한다.
    const d=Math.min(devicePixelRatio,Math.sqrt(8500000/(viewW*viewH)));
    const pad=pickedTrip ? 48 : 0;
    const w=viewW+2*pad, h=viewH+2*pad;
    const baseX=dx, baseY=dy;
    c.width=viewW*d;
    c.height=viewH*d;
    screenCtx.scale(d,d);
    const background=document.createElement("canvas");
    background.width=Math.ceil(w*d);
    background.height=Math.ceil(h*d);
    const ctx=background.getContext("2d");
    ctx.scale(d,d);
    const fit = Math.min(
        ...bounds.map(
          ([a, b], i) => ((i ? viewH : viewW) - 44) / Math.max(0.001, b - a),
        ),
      );
    if (cityScale && !geo && fit > 0) {
      zoom = Math.max(1, cityScale / fit);
      cityScale = 0;
    }
    if (geo) geoLimit=Math.max(1,370000/fit);
    const z = fit * zoom;
    const projectPoint = ([x, y]) => [
      (x - center[0]) * z + w / 2 + baseX,
      (y - center[1]) * z + h / 2 + baseY,
    ];
    const xy = (n) => projectPoint(pts[n]);
    const menu = $(".panelActions");
    let menuBounds;
    if (menu && pts[selected]) {
      const [sx,sy]=xy(selected);
      const shift=stationShift(selected,bandLine || focus || stations[selected].lines[0],geo ? z : 0,
        line=>(!focus || focus===line) && (region==="전체" || lines[line].region===region));
      const x=sx+shift.dx,y=sy+shift.dy;
      const left = Math.max(
        4,
        Math.min(w - menu.offsetWidth - 4, x - menu.offsetWidth / 2),
      );
      menu.style.left = left + "px";
      const clearance=geo && z>=22000 ? 14+7*(stations[selected].lines.length-1) : 0;
      const below=y<menu.offsetHeight+20+clearance;
      menu.style.top = (y+(below && clearance ? clearance+18 : -clearance)) + "px";
      menu.style.setProperty("--tip", x - left + "px");
      menu.classList.toggle("below", below);
      menu.hidden = x < 0 || x > w || y < 0 || y > h;
      if (!menu.hidden) {
        const box = menu.getBoundingClientRect();
        const canvas = c.getBoundingClientRect();
        menuBounds = [box.left - canvas.left, box.top - canvas.top,
          box.right - canvas.left, box.bottom - canvas.top];
      }
    }
    const css = getComputedStyle(c),
      ink = css.color,
      paper = css.backgroundColor;
    hit = [];
    ctx.lineJoin = geo ? "round" : "miter";
    ctx.lineCap = "round";
    const platformLines = new Set(ls.map(l=>l.name).filter(n=>!focus || n===focus));
    if (geo) drawBasemap(ctx, projectPoint, z, w, h, document.documentElement.dataset.theme === "다크");
    let network;
    if (geo && tracks) {
      let visible = 0;
      const tx = w / 2 + dx - center[0] * z,
        ty = h / 2 + dy - center[1] * z;
      ctx.beginPath();
      for (const part of tracks) {
        if (
          part.right * z + tx < 0 ||
          part.left * z + tx > w ||
          part.bottom * z + ty < 0 ||
          part.top * z + ty > h
        )
          continue;
        visible++;
        const path = part.points;
        ctx.moveTo(path[0][0] * z + tx, path[0][1] * z + ty);
        for (let i = 1; i < path.length; i++)
          ctx.lineTo(path[i][0] * z + tx, path[i][1] * z + ty);
      }
      ctx.lineWidth = Math.min(2.4, Math.max(0.8, z / 700));
      c.dataset.trackCount = String(visible);
      ctx.strokeStyle = css.getPropertyValue("--track").trim();
      if (z>=22000) {
        ctx.globalAlpha=.35;
        ctx.stroke();
        ctx.globalAlpha=1;
      }
      network=paintNetwork(ctx,projectPoint,w,h,z,n=>platformLines.has(n));
    }
    const detail = geo ? zoom > 3 || focus : z >= 4;
    const close = !geo && z >= 5;
    const muted = css.getPropertyValue("--muted").trim();
    const showLogos=!geo || z>=4000;
    const badges = [];
    const fontFor = (n) =>
      geo
        ? geoFont(n)
        : (services.get(n)?.size > 1 || n === selected || terminals.has(n)
            ? "700 " + (close ? 14 : 12)
            : "500 " + (close ? 13 : 11)) + "px system-ui,sans-serif";
    const laneWidth = close
      ? 4.8
      : detail
        ? 3.6
        : Math.max(1.35, Math.min(2.4, z));
    const pitch = laneWidth + (detail ? 1.3 : 0.45);
    const radii = new Map(),
      avoid = new Set();
    const cellKey = (x, y) => Math.floor(x / 3) + Math.floor(y / 3) * 10000;
    const picked = pickedTrip && db?.trips.find(t => t.id === pickedTrip);
    const chosenEdges = new Set();
    if (picked) {
      for (let i = 0; i < picked.s.length - 1; i++) {
        const names = stopPath(picked, i);
        for (let j = 1; j < names.length; j++)
          chosenEdges.add(picked.line + segmentKey(names[j - 1], names[j]));
      }
    }
    if (!picked && highlight && chosen && !geo)
      for (const leg of chosen) {
        const path = sections(
          lines[leg.line],
          leg.stops.map((p) => p.n),
        );
        for (let i = 1; i < path.length; i++)
          chosenEdges.add(leg.line + segmentKey(path[i - 1], path[i]));
      }
    const project = (key) => data.paths[key].map(projectPoint);
    function trace(path) {
      ctx.beginPath();
      ctx.moveTo(...path[0]);
      for (const point of path.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    }
    // 배경 수계도 선로와 같은 투영을 사용하되 역 선택과 경로 탐색에서는 제외한다.
    const sea = geo ? null : paintLandscape(ctx, projectPoint, css, z);
    const waterways = [];
    if (!geo) {
      ctx.save();
      ctx.lineJoin = "round";
      const water = css.getPropertyValue("--river").trim();
      for (const river of data.rivers) {
        if (region !== "전체" && river.region !== region) continue;
        const path = river.points.map(projectPoint);
        const main = river.name === "한강" || river.name === "낙동강";
        const width = Math.min(34, Math.max(1.4, z * (main ? 2.15 : 1.65)));
        // 하천이 지도 안에서 시작·종료되는 곳은 흐리게 하고 합류부는 이어 둔다.
        const gradient = ctx.createLinearGradient(...path[0], ...path.at(-1));
        if (!["서낙동강", "북한강", "남한강"].includes(river.name))
          gradient.addColorStop(0, water + "00");
        gradient.addColorStop(0.06, water);
        gradient.addColorStop(0.94, water);
        if (river.name !== "한강") gradient.addColorStop(1, water + "00");
        ctx.strokeStyle = gradient;
        ctx.lineWidth = width;
        trace(path);
        if (width >= 14) waterways.push({ ...river, path, width });
      }
      ctx.restore();
    }
    const strokes = [];
    const corridor = jongnoLanes(edges, project, pitch);
    const curves = new Map();
    function edgeCurve(name, key, path, spacing) {
      const id = name + key;
      if (!curves.has(id)) {
        const names = edges.get(key).names;
        const i = names.indexOf(name);
        const shift = exits.get(key) || 0;
        const half = (names.length - 1) / 2;
        path ??= project(key);
        spacing ??= laneSpacing(path, Math.abs(shift) + half, pitch);
        curves.set(id, corridor.get(key)?.[i] ??
          stationPath(path, (shift + i - half) * spacing));
      }
      return curves.get(id);
    }
    const journeys = new Map();
    function runPath(t, index) {
      const id = t.id + ":" + index;
      if (journeys.has(id)) return journeys.get(id);
      const stops = stopPath(t, index);
      const path = [];
      let previousStrict=false;
      for (let j = 1; j < stops.length; j++) {
        const a = stops[j - 1], b = stops[j];
        if (!pts[a] || !pts[b]) return [];
        const key = segmentKey(a, b);
        if (geo) {
          const trace=geographicTrackForTrip(lineTraces.get(t.line),t,a,b);
          if (!trace?.names.includes(t.line)) return [];
          const lane=network?.lanes.get(trace)?.get(t.line) ?? trace.points.map(projectPoint);
          const part=a===trace.a ? lane : [...lane].reverse();
          // A multi-stop geographic journey may not join independent track anchors.
          if((trace.strictSource||previousStrict)&&path.length&&Math.hypot(path.at(-1)[0]-part[0][0],path.at(-1)[1]-part[0][1])>1e-6)return [];
          previousStrict=Boolean(trace.strictSource);
          path.push(...part);
        } else {
          const edge = edges.get(key);
          if (!edge?.names.includes(t.line)) return [];
          const part = edgeCurve(t.line, key);
          path.push(...(edge.a === a ? part : [...part].reverse()));
        }
      }
      journeys.set(id, path);
      return path;
    }
    for (const [key, edge] of edges) {
      const { a, b, names } = edge;
      const [x, y] = xy(a),
        [u, v] = xy(b);
      const pad = 18 + Math.hypot(x - u, y - v) * 0.4;
      if (
        Math.max(x, u) < -pad ||
        Math.max(y, v) < -pad ||
        Math.min(x, u) > w + pad ||
        Math.min(y, v) > h + pad
      )
        continue;
      const shift = exits.get(key) || 0;
      const shared = names.length > 1 || exits.has(key);
      const span = Math.abs(shift) + (names.length - 1) / 2;
      const path = project(key);
      const spacing = laneSpacing(path, span, pitch);
      if (shared)
        for (const n of [a, b])
          radii.set(
            n,
            Math.max(radii.get(n) || 0, span * spacing + laneWidth * 0.5),
          );
      names.forEach((name, i) => {
        const bright = picked || highlight
          ? chosenEdges.has(name + key)
          : !focus || focus === name;
        const width = laneWidth;
        const curve = edgeCurve(name, key, path, spacing);
        strokes.push({ name, curve, width, bright, signs:guides.get(name+key) });
      });
    }
    for (const { name, curve, width, bright } of strokes.sort(
      (a, b) => Number(a.bright) - Number(b.bright),
    )) {
      ctx.globalAlpha = bright ? 1 : 0.15;
      ctx.strokeStyle = lines[name].color;
      ctx.lineWidth = width;
      trace(curve);
      for (let i = 1; i < curve.length; i++) {
        const [x, y] = curve[i - 1],
          [u, v] = curve[i],
          steps = Math.ceil(Math.hypot(u - x, v - y) / 2) || 1;
        for (let j = 0; j <= steps; j++)
          avoid.add(
            cellKey(x + ((u - x) * j) / steps, y + ((v - y) * j) / steps),
          );
      }
    }
    ctx.globalAlpha = 1;
    // Planned routes are a separate map overlay, never part of active runPath/route index.
    c.dataset.draftPathCount=String(drafts.reduce((n,d)=>n+(geo?d.geoPaths.length:Object.keys(d.schematicPaths).length),0));
    c.dataset.draftStationCount=String(drafts.reduce((n,d)=>n+d.stations.length,0));
    for(const draft of drafts){
      ctx.save();ctx.globalAlpha=draftFocused?1:.72;
      const bars=new Map();
      let paths=geo?draft.geoPaths.map(r=>r.points.map(mercator)):Object.values(draft.schematicPaths);
      if(geo && z>=22000) {
        const edges=draft.geoPaths.map((r,i)=>({...r,names:[draft.name],points:paths[i],gaps:[],matched:true}));
        stationApproaches(edges);
        paths=edges.map(edge=>{
          const path=edge.rawPoints.map(projectPoint);
          const stroke=platformLane(edge,draft.name,path,path,z,()=>true);
          stroke.bars.forEach((bar,i)=>bars.set(i?edge.b:edge.a,new Map([[draft.name,{...bar,line:draft.name,color:draft.color}]])));
          return stroke.lane;
        });
      }
      for(const [width,color] of [[laneWidth+2,"#676b58"],[laneWidth,draft.color]]){
       ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash([7,5]);for(const path of paths)trace(bars.size?path:path.map(projectPoint));
      }
      ctx.setLineDash([]);
      if(bars.size) drawPlatforms(ctx,bars);
      for(const s of draft.stations){
       const [x,y]=projectPoint(geo?mercator(s.geo):s.layout);
       if(x<0||x>w||y<0||y>h)continue;
       if(s.sharedActive&&!draftFocused)continue;
       if(bars.has(s.name)){platformLabel(ctx,s.stationName,bars.get(s.name),draft.name);continue;}
       ctx.beginPath();ctx.arc(x,y,draftFocused?3.8:2.6,0,Math.PI*2);ctx.fillStyle=paper;ctx.fill();ctx.lineWidth=1.8;ctx.strokeStyle="#676b58";ctx.stroke();
       if(draftFocused||detail){ctx.font="600 11px system-ui";ctx.fillStyle=ink;ctx.strokeStyle=paper;ctx.lineWidth=3;ctx.strokeText(s.stationName,x+6,y-5);ctx.fillText(s.stationName,x+6,y-5);}
      }
      ctx.restore();
    }
    const directions = [];
    if (!geo && detail)
      for (const { name, curve, bright, signs } of strokes) {
        if (!bright || !signs) continue;
        for (const { reverse, dest } of signs) {
          const path = reverse ? [...curve].reverse() : curve;
          const j = path.findIndex(
            ([u, v], i) =>
              i > 0 &&
              Math.hypot(u - path[i - 1][0], v - path[i - 1][1]) > 42,
          );
          if (j < 1) continue;
          const [a, b] = path[j - 1],
            [u, v] = path[j];
          const angle = Math.atan2(v - b, u - a);
          const fraction = Math.min(0.5, 86 / Math.hypot(u - a, v - b));
          const x = a + (u - a) * fraction,
            y = b + (v - b) * fraction;
          if (x < 6 || x > w - 6 || y < 6 || y > h - 6) continue;
          directions.push({ x, y, dest, name, angle });
        }
      }
    for (const e of activeEvents) {
      const [a, b] = e.between;
      if (!pts[a] || !pts[b]) continue;
      ctx.strokeStyle = "#e53e4c";
      ctx.lineWidth = 6;
      ctx.setLineDash([5, 5]);
      if (edges.has(segmentKey(a, b))) {
        trace(project(segmentKey(a, b)));
      }
      ctx.setLineDash([]);
      for (const n of [a, b]) {
        ctx.beginPath();
        ctx.arc(...xy(n), 11, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (!geo) ctx.letterSpacing = "0.45px";
    ctx.font = "600 12px system-ui,sans-serif";
    const important = new Set(
      highlight && chosen
        ? chosen.flatMap((l) => [l.stops[0].n, l.stops.at(-1).n])
        : [],
    );
    if ((geo ? z<250 : !detail) && !focus && !highlight) {
      // 전체 보기에서도 지역별로 가장 많은 노선이 만나는 역을 먼저 배치한다.
      const hubs = new Map();
      for (const l of ls)
        for (const route of l.routes)
          for (const n of route.stations) {
            const old = hubs.get(l.region);
            if (!old || services.get(n)?.size > services.get(old)?.size)
              hubs.set(l.region, n);
          }
      for (const n of hubs.values()) important.add(n);
    }
    const hiddenStop = n => geo && z<256*2**9/360 && !focus &&
      n!==selected && !important.has(n) && stations[n].lines.length<(z<250 ? 4 : 2);
    for (const n of active) {
      if (hiddenStop(n)) continue;
      const [x, y] = xy(n);
      if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue;
      const half =
        detail && services.get(n)?.size > 1
          ? (services.get(n).size - 1) * (close ? 3 : 2)
          : 0;
      const horizontal = axes.get(n)?.vertical;
      const rx = 4 + (horizontal ? half : 0),
        ry = 4 + (horizontal ? 0 : half);
      for (let i = -rx; i <= rx; i += 2)
        for (let j = -ry; j <= ry; j += 2) avoid.add(cellKey(x + i, y + j));
    }
    labels = [];
    const occupied = new Set();
    for (const n of [
      selected,
      ...important,
      ...active.sort(
        (a, b) => stations[b].lines.length - stations[a].lines.length,
      ),
    ]) {
      if (!pts[n]) continue;
      const [x, y] = xy(n);
      const bars=network?.platforms.get(n);
      if ((x < 0 || x > w || y < 0 || y > h) && !bars) continue;
      if (hiddenStop(n)) continue;
      const cell = Math.floor(x / 11) + "," + Math.floor(y / 11);
      if (occupied.has(cell)) continue;
      occupied.add(cell);

      let r = Math.max(
        radii.get(n) || 0,
        n === selected
          ? 7
          : active.length > 140 && zoom < 3
            ? 1.6
            : stations[n].lines.length > 1
              ? 4.7
              : 2.5,
      );
      const routes = [...(services.get(n) || [])];
      const transfer = routes.length > 1;
      const horizontal = axes.get(n)?.vertical;
      const step = close ? 6 : 4;
      const half = transfer && detail ? ((routes.length - 1) * step) / 2 : 0;
      const size = close ? 5.8 : 4;
      const bar=network?.platforms.get(n);
      hit.push([n, x, y, horizontal ? half : 0, horizontal ? 0 : half,bar]);
      if (bar) {
        const preferred=[n===selected && selectedPlatform,n===selected && bandLine,focus,...stations[n].lines].find(k=>bar.has(k));
        const visible=[...bar.keys()].filter(line=>{
          const {x,y}=bar.get(line);
          return x>=0 && y>=0 && x<=w && y<=h;
        });
        if (visible.length) labels.push(platformLabel(ctx,n,bar,visible.includes(preferred)?preferred:visible[0]));
        continue;
      }
      if (geo) {
        const line=bandLine || focus || stations[n].lines[0];
        r=geoStop(ctx,n,x,y,network?.visible ?? platformLines,n===selected && lines[line]?.color);
      } else if (transfer && detail) {
        ctx.save();
        ctx.translate(x, y);
        if (!horizontal) ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.roundRect(-half - size, -size, 2 * (half + size), 2 * size, size);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.lineWidth = close ? 1.9 : 1.35;
        ctx.strokeStyle = "#242836";
        ctx.stroke();
        routes.forEach((k, i) => {
          ctx.fillStyle = lines[k].color;
          ctx.beginPath();
          ctx.arc(i * step - half, 0, close ? 2.25 : 1.55, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      } else if (detail || transfer || n===selected || important.has(n)) {
        const radius=n===selected ? 6 : detail ? (close ? 3 : 2) : Math.min(2.4,z+.5);
        ctx.fillStyle="#fff";
        ctx.strokeStyle=transfer ? "#242836" : lines[routes[0] || stations[n].lines[0]].color;
        ctx.lineWidth=detail ? 1.65 : 1;
        ctx.beginPath();
        ctx.arc(x,y,radius,0,7);
        ctx.fill();
        ctx.stroke();
      }
      if (!bar && express.has(n) && focus && r >= 2) {
        const extent = Math.max(4, half + size + 1);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(x - extent, y - extent, 2 * extent, 2 * extent);
      }
      ctx.font = fontFor(n);
      if (
        active.length > 140 &&
        (geo ? zoom < 3 : !detail) &&
        stations[n].lines.length < 3 &&
        n !== selected &&
        !important.has(n)
      )
        continue;
      const width = Math.ceil(ctx.measureText(n).width) + 4 +
        (showLogos ? stations[n].highSpeed?.length ?? 0 : 0) * 29;
      const gap = !geo && detail ? (transfer ? size + 5 : 9) : r + 5;
      const gx = gap + (horizontal ? half : 0),
        gy = gap + (horizontal ? 0 : half);
      const side = [
        [x + gx, y + 4],
        [x - width - gx, y + 4],
      ];
      const stack = [
        [x - width / 2, y + gy + 13],
        [x - width / 2, y - gy - 2],
      ];
      const options = [
        ...(geo ? [[x+gx,y-8],[x-width-gx,y-8]] : []),
        ...(horizontal ? [...side, ...stack] : [...stack, ...side]),
        ...[0, 6].flatMap((d) => [
          [x + gx + d, y - 6 - d],
          [x - width - gx - d, y - 6 - d],
          [x + gx + d, y + 15 + d],
          [x - width - gx - d, y + 15 + d],
        ]),
      ];
      const free = ([a, b]) => {
        if (
          a < 0 ||
          a + width > w ||
          (menuBounds && a < menuBounds[2] && a + width > menuBounds[0] &&
            b + 4 > menuBounds[1] && b - 14 < menuBounds[3]) ||
          b < 14 ||
          b > h - 4 ||
          labels.some(
            ([l, t, v]) =>
              Math.abs(b - t) < 21 && a < l + v + 6 && l < a + width + 6,
          )
        )
          return false;
        for (let i = a - 1; i < a + width + 2; i += 3)
          for (let j = b - 13; j <= b + 5; j += 3)
            if (avoid.has(cellKey(i, j))) return false;
        return true;
      };
      // 환승역은 밀집 지역에서도 빈 공간을 우선 배정하고 안내선으로 역을 가리킨다.
      if (
        !geo &&
        ((detail && (stations[n].lines.length > 1 || stations[n].highSpeed)) ||
          stations[n].lines.length >= 5 ||
          n === selected ||
          important.has(n))
      ) {
        for (
          let d = 16;
          d <=
          (n === selected || important.has(n) || routes.length >= 5 ? 85 : 32);
          d += 5
        )
          for (let j = 0; j < 16; j++) {
            const theta = (j * Math.PI) / 8;
            options.push([
              x + (d + width / 2) * Math.cos(theta) - width / 2,
              y + (d + 7) * Math.sin(theta) + 4,
            ]);
          }
      }
      const best = options.find(free);
      if (best) {
        labels.push([...best, width, n]);
        const [a, b] = best;
        const u = Math.max(a, Math.min(a + width, x)),
          v = Math.max(b - 12, Math.min(b + 1, y));
        const distance = Math.hypot(u - x, v - y);
        if (!geo && distance > r + 10) {
          const k = (r + 2) / distance;
          ctx.beginPath();
          ctx.moveTo(x + (u - x) * k, y + (v - y) * k);
          ctx.lineTo(u, v);
          ctx.lineWidth = 0.9;
          ctx.strokeStyle = css.getPropertyValue("--muted").trim();
          ctx.stroke();
        }
      }
    }
    for (const [x, y, width, n] of labels) {
      // 승강장 역명은 이미 그렸으므로 터치 판정에만 사용한다.
      if (network?.platforms.has(n)) continue;
      if (geo) geoName(ctx,n,x+2,y);
      else {
        ctx.font=fontFor(n);
        ctx.strokeStyle=paper;
        ctx.lineWidth=1.5;
        ctx.strokeText(n,x+2,y);
        ctx.fillStyle=services.get(n)?.size>1 || terminals.has(n) || n===selected ? ink : muted;
        ctx.fillText(n,x+2,y);
      }
      const brands = showLogos && stations[n].highSpeed;
      if (!brands) continue;
      let left = Math.round(x + width - brands.length * 29);
      for (const brand of brands) {
        const img = railLogos.get(brand)?.[document.documentElement.dataset.theme];
        if (img) {
          const height = 24 * img.height / img.width;
          ctx.drawImage(img, left + 1.5, y - 5 - height / 2, 24, height);
        }
        left += 29;
      }
    }
    // 역명과 선로를 먼저 배치한다. 종점 표지는 채우고 구간 안내는 외곽선만 쓴다.
    if (!geo && detail) {
      ctx.font = "700 11px system-ui,sans-serif";
      function badge(line, n, positions, label) {
        const text = label || line.name.replace(/^광주([12])호선$/, "$1"),
          bw = Math.ceil(ctx.measureText(text).width) + 14;
        for (const [bx, by] of positions(bw)) {
          if (
            menuBounds &&
            bx + bw > menuBounds[0] &&
            bx < menuBounds[2] &&
            by + 18 > menuBounds[1] &&
            by < menuBounds[3]
          )
            continue;
          if (bx < 2 || bx + bw > w - 2 || by < 2 || by + 20 > h) continue;
          if (
            [...labels, ...badges].some(
              ([l, t, v]) =>
                t + 7 > by && t - 17 < by + 20 && l + v + 3 > bx && l < bx + bw + 3,
            )
          )
            continue;
          let blocked = false;
          for (let u = bx - 4; u <= bx + bw + 4; u += 2)
            for (let v = by - 4; v <= by + 22; v += 2)
              if (avoid.has(cellKey(u, v))) blocked = true;
          if (blocked) continue;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 18, 9);
          ctx.fillStyle = n ? line.color : paper;
          ctx.fill();
          if (!n) {
            ctx.strokeStyle = line.color;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
          ctx.fillStyle = n ? contrast(line.color) : ink;
          ctx.fillText(text, bx + 7, by + 13);
          badges.push([bx, by + 14, bw, n]);
          return true;
        }
      }
      for (const [x, y, width, n] of labels) {
        for (const line of terminals.get(n) || [])
          badge(line, n, (bw) => [
            [x + (width - bw) / 2, y - 37],
            [x + (width - bw) / 2, y + 9],
            [x + width + 5, y - 14],
            [x - bw - 5, y - 14],
          ]);
      }
      for (const { name, dest, x, y, angle } of directions)
        badge(
          lines[name],
          null,
          (bw) => {
            const offset = Math.sign(Math.cos(angle) * Math.sin(angle)) * 20;
            return [
              [x + 12, y - 9 - offset],
              [x - bw - 12, y - 9 + offset],
              [x - bw / 2, y + 12],
              [x - bw / 2, y - 30],
            ];
          },
          dest + " 방면",
        );
      const repeated = [];
      for (const { name, curve, bright } of strokes) {
        if (!bright || badges.length >= Math.max(5, Math.floor((w * h) / 37000)))
          continue;
        for (let i = 1; i < curve.length; i++) {
          const [a, b] = curve[i - 1],
            [u, v] = curve[i],
            length = Math.hypot(u - a, v - b);
          if (length < 62) continue;
          const count = Math.ceil(length / 340);
          for (let j = 0; j < count; j++) {
            const x = a + ((u - a) * (j + 0.5)) / count,
              y = b + ((v - b) * (j + 0.5)) / count;
            if (x < 0 || x > w || y < 0 || y > h) continue;
            if (
              repeated.some(
                ([m, p, q]) => Math.hypot(x - p, y - q) < (m === name ? 245 : 80),
              )
            )
              continue;
            const positions = (bw) => [
              [x + 10, y - 9],
              [x - bw - 10, y - 9],
              [x - bw / 2, y + 10],
              [x - bw / 2, y - 28],
            ];
            if (
              badge(lines[name], null, (bw) => {
                const options = positions(bw);
                return Math.abs(u - a) > Math.abs(v - b)
                  ? options.slice(2)
                  : options.slice(0, 2);
              })
            )
              repeated.push([name, x, y]);
          }
        }
      }
    }
    // 역명·노선 표지를 먼저 배치한 뒤 수면에 빈 공간이 있을 때만 하천명을 쓴다.
    const waterLabels = [];
    for (const { name, path, width } of waterways) {
      ctx.save();
      const size = Math.min(13, Math.floor(width * 0.63));
      ctx.font = "600 " + size + "px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = css.getPropertyValue("--river-ink").trim();
      const length = ctx.measureText(name).width + 10;
      const candidates = [];
      for (let i = 1; i < path.length; i++) {
        const [a, b] = path[i - 1],
          [u, v] = path[i];
        const span = Math.hypot(u - a, v - b);
        const angle = Math.atan2(v - b, u - a);
        for (let t = length / 2; t <= span - length / 2; t += 16) {
          const x = a + ((u - a) * t) / span,
            y = b + ((v - b) * t) / span;
          if (x < 0 || y < 0 || x > w || y > h) continue;
          candidates.push({ x, y, angle, score: Math.hypot(x - w / 2, y - h / 2) });
        }
      }
      for (const { x, y, angle } of candidates.sort((a, b) => a.score - b.score)) {
        const rx =
          (length * Math.abs(Math.cos(angle)) + size * Math.abs(Math.sin(angle))) /
            2 +
          3;
        const ry =
          (length * Math.abs(Math.sin(angle)) + size * Math.abs(Math.cos(angle))) /
            2 +
          3;
        if (x < rx || x + rx > w || y < ry || y + ry > h) continue;
        if (
          menuBounds &&
          x + rx > menuBounds[0] &&
          x - rx < menuBounds[2] &&
          y + ry > menuBounds[1] &&
          y - ry < menuBounds[3]
        )
          continue;
        if (
          [...labels, ...badges].some(
            ([l, t, bw]) =>
              x + rx > l && x - rx < l + bw && y + ry > t - 16 && y - ry < t + 6,
          )
        )
          continue;
        if (waterLabels.some(([u, v]) => Math.hypot(x - u, y - v) < 100)) continue;
        let blocked = false;
        for (let a = x - rx; a <= x + rx && !blocked; a += 2)
          for (let b = y - ry; b <= y + ry; b += 2)
            if (avoid.has(cellKey(a, b))) {
              blocked = true;
              break;
            }
        if (blocked) continue;
        ctx.translate(x, y);
        ctx.rotate(Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle);
        ctx.fillText(name, 0, 0);
        waterLabels.push([x, y]);
        break;
      }
      ctx.restore();
    }
    if (!geo)
      placeAreaNames(ctx, projectPoint, css, z, w, h, (x, y, rx, ry, cx, cy) => {
        if (ctx.isPointInPath(sea, (cx+x)*d/2, (cy+y)*d/2, "evenodd")) return false;
        if (ctx.isPointInPath(sea, x * d, y * d, "evenodd")) return false;
        for (const t of [0.5, 1]) {
          if (ctx.isPointInPath(sea, (x+t*rx)*d, y*d, "evenodd") ||
              ctx.isPointInPath(sea, (x-t*rx)*d, y*d, "evenodd")) return false;
        }
        if (x < rx || x + rx > w || y < ry || y + ry > h) return false;
        if (
          menuBounds &&
          x + rx > menuBounds[0] &&
          x - rx < menuBounds[2] &&
          y + ry > menuBounds[1] &&
          y - ry < menuBounds[3]
        )
          return false;
        if (
          [...labels, ...badges].some(
            ([l, t, bw]) =>
              x + rx > l && x - rx < l + bw && y + ry > t - 16 && y - ry < t + 6,
          )
        )
          return false;
        if (waterLabels.some(([a, b]) => Math.hypot(a - x, b - y) < rx + 42))
          return false;
        for (let a = x - rx; a <= x + rx; a += 2)
          for (let b = y - ry; b <= y + ry; b += 2)
            if (avoid.has(cellKey(a, b))) return false;
        return true;
      });
    labels.push(...badges.filter((badge) => badge[3]));
    if (!showLive) { screenCtx.drawImage(background,0,0,w,h); return; }
    // 지도와 역 라벨 위에 선택한 방향의 운행만 다시 그린다.
    const showNeighbors = picked && (geo ? z>=4000 : z>=3);
    if (picked) {
      const color = lines[picked.line].color;
      ctx.save();
      ctx.globalAlpha = geo ? .48 : .65;
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.lineJoin = "round";
      // The schematic shows confirmed timetable adjacency, independently of geographic proof.
      const paths = picked.s.slice(1).map((_,i)=>runPath(picked,i)).filter(path=>path.length);
      for (const [width, stroke] of [[12, paper], [8, color]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = stroke;
        for (const path of paths) trace(path);
      }
      if (geo) {
        ctx.setLineDash([5, 7]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "white";
        for(const path of paths)trace(path);
        ctx.setLineDash([]);
      }
      let last;
      for (const [i, stop] of picked.s.entries()) {
        const path = i ? runPath(picked, i - 1) : runPath(picked, 0);
        const [x,y] = path.at(i ? -1 : 0) || xy(stop.n);
        if (network?.platforms.get(stop.n)?.has(picked.line)) continue;
        const terminal = !i || i === picked.s.length - 1;
        if (!terminal && last && Math.hypot(last[0]-x,last[1]-y) < 15) continue;
        last = [x,y];
        ctx.beginPath();
        ctx.arc(x,y,terminal ? 7 : 3.5,0,Math.PI*2);
        ctx.lineWidth = terminal ? 3 : 2;
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.stroke();
        if (terminal) {
          ctx.font = "bold 13px system-ui";
          ctx.textAlign = "center";
          const label = (i ? "종착 " : "출발 ") + stop.n;
          const half = ctx.measureText(label).width/2 + 6;
          const cx = Math.min(w-half,Math.max(half,x));
          const cy = y < 36 ? y+27 : y-15;
          ctx.lineWidth = 5;
          ctx.strokeStyle = paper;
          ctx.strokeText(label,cx,cy);
          ctx.fillStyle = ink;
          ctx.fillText(label,cx,cy);
        }
      }
      if (network?.platforms.size) {
        drawPlatforms(ctx,network.platforms);
        for (const [n,bars] of network.platforms)
          if (bars.has(picked.line)) platformLabel(ctx,n,bars,picked.line);
      }
      ctx.restore();
    }
    const paintBackground=()=> {
      screenCtx.clearRect(0,0,viewW,viewH);
      screenCtx.drawImage(background,dx-baseX-pad,dy-baseY-pad,background.width/d,background.height/d);
    };

    let activeUntil = 0, activeTrips = [];
    // 확대 중 화면 밖의 열차는 다음 정차 구간에 들어설 때까지 좌표 계산을 건너뛴다.
    const outside=new WeakSet(), checked=new WeakSet();
    paintLive = () => {
      if (!showLive || !c.isConnected) return;
      const time = service(minutes(true));
      if (time >= activeUntil || time < activeUntil - 1 / 12) {
        activeUntil = time + 1 / 12;
        activeTrips = [];
        for (const l of ls) {
          if (focus && l.name !== focus) continue;
          for (const t of db?.byLine.get(l.name) || []) {
            if (!showNeighbors && (picked ? picked.id !== t.id : tracking && tracking !== t.id)) continue;
            if (time >= t.s.at(-1).a || activeUntil < t.s[0].a) continue;
            if (windows.length && blockedDuring(l, t, windows)) continue;
            if (picked===t) activeTrips.unshift(t);
            else activeTrips.push(t);
          }
        }

      }
      if (!picked) paintBackground();
      const ctx=screenCtx;
      trainHits = [];
      for (const t of activeTrips) {
        const p = position(t, time);
        if (!p || !pts[p.n]) continue;
        const stop = t.s[p.i], next = t.s[p.i + 1];
        const path = runPath(t, p.i);
        if (showNeighbors && t!==picked && path.length) {
          if (outside.has(path)) continue;
          if (!checked.has(path)) {
            checked.add(path);
            if (path.every(([x])=>x < -20) || path.every(([x])=>x > w+20) ||
                path.every(([,y])=>y < -20) || path.every(([,y])=>y > h+20)) {
              outside.add(path);
              continue;
            }
          }
        }
        const point=mapTrainPoint(path,stop.d,next.a,time,xy(p.n));
        if (pickedTrip === t.id) {
          updateTrainPanel(t,p,stop,next,time,geo&&!path.length&&time>stop.d);
          if (point) {
            const centerTrain=()=>{
              const panel=$(".trainCard");
              if (!panel || !c.isConnected) return;
              const room=panel.getBoundingClientRect().top-c.getBoundingClientRect().top;
              dx=baseX+w/2-point[0];
              dy=baseY+pad+Math.max(28,Math.min(room,viewH)/2)-point[1];
              if (Math.max(Math.abs(dx-baseX),Math.abs(dy-baseY))>pad-2 && !c.centering) {
                c.centering=true;
                try { draw(); } finally { c.centering=false; }
                return true;
              }
            };
            c.centerTrain=centerTrain;
            if (followTrip===t.id && centerTrain()) return;
          } else c.centerTrain=null;
        }
        if (picked===t) paintBackground();
        if (!point) continue;
        const x=point[0]+dx-baseX-pad, y=point[1]+dy-baseY-pad;
        if (x < -16 || y < -16 || x > viewW+16 || y > viewH+16) continue;
        if (showNeighbors && picked!==t && trainHits.some(([other,a,b]) =>
          Math.hypot(x-a,y-b)<(other===picked ? 29 : 23))) continue;
        trainHits.push([t, x, y]);
        const color = lines[t.line].color;
        ctx.save();
        ctx.translate(x, y);

        if (pickedTrip === t.id) ctx.scale(1.45, 1.45);
        else if (picked) ctx.globalAlpha=.78;
        ctx.fillStyle = color;
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = contrast(color);
        ctx.beginPath();
        ctx.roundRect(-4, -5, 8, 9, 2);
        ctx.moveTo(-4, 0);
        ctx.lineTo(4, 0);
        ctx.moveTo(-2, 4);
        ctx.lineTo(-4, 6);
        ctx.moveTo(2, 4);
        ctx.lineTo(4, 6);
        ctx.stroke();
        ctx.restore();
      }
    };
    if (picked) paintBackground();
    paintLive();
  };
  let drag, pinch, dragFrame;
  const contacts = new Map();
  function anchor(x, y) {
    return { x: x - c.clientWidth / 2, y: y - c.clientHeight / 2 };
  }
  function fingers() {
    const [[a, b], [x, y]] = contacts.values();
    return {
      ...anchor((a + x) / 2, (b + y) / 2),
      span: Math.max(1, Math.hypot(a - x, b - y)),
    };
  }
  function startPinch() {
    // 처음 두 손가락을 댄 시점을 기준으로 계산해 최대 배율에서도 흔들림을 막는다.
    pinch = { ...fingers(), view: { zoom, dx, dy } };
    drag = null;
  }
  c.ondblclick = (e) => scale(2, anchor(e.offsetX, e.offsetY));
  c.onpointerdown = (e) => {
    if (e.pointerType==="mouse" && e.button!==0) return;
    c.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (contacts.size > 1) {
      startPinch();
      return;
    }
    drag = [e.offsetX, e.offsetY, dx, dy];
  };
  c.onpointermove = (e) => {
    if (!contacts.has(e.pointerId)) return;
    if (lockedTrip && contacts.size===1) return;
    if (!lockedTrip && followTrip && drag && Math.hypot(e.offsetX-drag[0],e.offsetY-drag[1])>5) followSelected(false);
    contacts.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (contacts.size === 2) {
      const next = fingers();
      scale(next.span / pinch.span, pinch, next);
      return;
    }
    if (!drag) return;
    if (Math.hypot(e.offsetX - drag[0], e.offsetY - drag[1]) > 5)
      $(".cityActive")?.classList.remove("cityActive");
    dx = drag[2] + e.offsetX - drag[0];
    dy = drag[3] + e.offsetY - drag[1];
    if(!dragFrame) dragFrame=requestAnimationFrame(()=>{
      dragFrame=0;
      if(c.isConnected) draw();
    });
  };
  c.onpointerup = (e) => {
    contacts.delete(e.pointerId);
    if (contacts.size === 2) startPinch();
    if (!drag) return;
    if(dragFrame) { cancelAnimationFrame(dragFrame); dragFrame=0; draw(); }
    const dist = Math.hypot(dx - drag[2], dy - drag[3]);
    drag = null;
    if (lockedTrip || dist > 5) return;
    const distance = ([, x, y]) => Math.hypot(x - e.offsetX, y - e.offsetY);
    const marker = trainHits.filter(m => distance(m) <= 15).sort((a, b) => distance(a) - distance(b))[0];
    if (marker) {
      sheetOpen = false;
      if (selected) initialHub = selected;
      selected = bandLine = "";
      followTrip = lockedTrip = "";
      pickedTrip = marker[0].id;
      render();
      const panel = $(".trainCard");
      if (panel) {
        const bottom = panel.getBoundingClientRect().top - $("canvas").getBoundingClientRect().top;
        if (marker[2] > bottom - 28) {
          dy += bottom - 28 - marker[2];
          draw();
        }
      }
      return;
    }
    if (pickedTrip) {
      pickedTrip = "";
      return render();
    }
    const barDistance=({x,y,u,v,displayHalf:half,width,bx,by})=>{
      const dx=e.offsetX-x,dy=e.offsetY-y;
      const t=Math.max(-half,Math.min(half,dx*u+dy*v));
      return Math.max(0,Math.hypot(dx-t*u-bx*(t/half)**2,dy-t*v-by*(t/half)**2)-width/2);
    };
    const near = ([name, x, y, rx, ry,bar]) => {
        if (bar) return Math.min(...Array.from(bar.values(),barDistance));
        return Math.hypot(
          Math.max(0, Math.abs(x - e.offsetX) - rx),
          Math.max(0, Math.abs(y - e.offsetY) - ry),
        );
      },
      n = hit.sort((a, b) => near(a) - near(b))[0];
    const label = labels.find(
      ([x, y, width]) =>
        e.offsetX >= x &&
        e.offsetX <= x + width &&
        e.offsetY >= y - 13 &&
        e.offsetY <= y + 3,
    );
    const station =
      n && near(n) < 8 ? n[0] : (label?.[3] ?? (n && near(n) < 18 ? n[0] : ""));
    if (!station) return clearMapStation();
    const picked=n?.[0]===station && n[5] && near(n)<8
      ? [...n[5]].sort((a,b)=>barDistance(a[1])-barDistance(b[1]))[0] : null;
    if (station !== selected || (picked && selectedPlatform!==picked[0])) {
      selectedPlatform=picked?.[0] || "";
      bandLine = picked?.[1].line || "";
      sheetOpen = false;
      selected = station;
      dx = picked ? n[1]-picked[1].x : 0;
      dy = picked ? n[2]-picked[1].y : 0;
      render();
    }
  };
  c.onpointercancel = () => {
    contacts.clear();
    drag = null;
  };
  c.onwheel = (e) => {
    e.preventDefault();
    if(!e.deltaY) return;
    const delta=e.deltaMode===0 ? e.deltaY : e.deltaY*40;
    const factor=Math.pow(1.2,Math.max(-1,Math.min(1,-delta*(e.ctrlKey?8:1)/100)));
    scale(factor,anchor(e.offsetX,e.offsetY));
  };
  c.onkeydown = (e) => {
    if (e.ctrlKey||e.metaKey) return;
    if (["+", "=", "-"].includes(e.key)) scale(e.key==="-" ? 1/1.4 : 1.4);
    if (e.key.startsWith("Arrow")) {
      if (lockedTrip) return;
      if (followTrip) followSelected(false);
      e.preventDefault();
      dx += e.key === "ArrowLeft" ? 32 : e.key === "ArrowRight" ? -32 : 0;
      dy += e.key === "ArrowUp" ? 32 : e.key === "ArrowDown" ? -32 : 0;
      draw();
    }
  };
  draw();
  // 화면을 벗어나면 render에서 취소하고, 복귀 시 현재 영업일 시각부터 다시 그린다.
  function animateTrains() {
    if (!showLive || page!==1 || !c.isConnected) return;
    trainFrame=requestAnimationFrame(animateTrains);
    if (!document.hidden) paintLive();
  }
  if (showLive && page===1) trainFrame=requestAnimationFrame(animateTrains);
}
const modes = ["최소시간", "최소환승", "최소도보", "급행 우선", "첫차", "막차"];
let requestId = 0,
  worker,
  pending = false,
  message = "",
  lastQuery;
function run(override, onMap = false) {
  closeRouteMap();
  results = [];
  chosen = null;
  message = "";
  if (!from || !to || from === to) {
    message = "서로 다른 출발역과 도착역을 선택하세요.";
    go(2);
    return;
  }
  const reverse = mode === "막차" || (mode !== "첫차" && arrive === "도착");
  const [h, m] = when.split(":").map(Number);
  const time =
    mode === "첫차"
      ? 0
      : mode === "막차"
        ? Infinity
        : when
          ? service(h * 60 + m)
          : now();
  lastQuery = {
    from,
    to,
    via,
    mode,
    reverse,
    time,
    walk: prefs.walk,
    windows,
    version: data.version,
    ...override,
  };
  pending = true;
  if (onMap) render();
  else go(2);
  if (pending && worker?.busy) {
    worker.terminate();
    worker = null;
  }
  worker ??= new Worker("worker.mjs", { type: "module" });
  const id = ++requestId;
  worker.busy = true;
  function done(a) {
    if (id !== requestId) return;
    worker.busy = false;
    pending = false;
    results = a || [];
    chosen = results[0];
    message = !a
      ? "시간표를 읽지 못했습니다. 다시 시도하세요."
      : !a.length
        ? "연결 가능한 열차가 없습니다. 경유역이나 시각을 변경하세요."
        : "";
    if (onMap && page === 1) {
      // 결과만 열고 하단 탭과 뒤로 갈 지도 위치를 유지한다.
      page = 2;
      scrollTo(0, 0);
    }
    if (page === 2) render();
  }
  worker.onmessage = (e) => done(e.data);
  worker.onerror = () => {
    done(null);
    worker.terminate();
    worker = null;
  };
  worker.postMessage(lastQuery);
}
const duration = (p) => p.at(-1).a - p[0].d;
const dayClock = (t) =>
  (t >= 1440 ? "다음 영업일 " : t < 0 ? "전 영업일 " : "") + clock(t);
function planner() {
  if (results.length) return summary();

  return (
    mast("경로 검색") +
    disruption() +
    box(
      "<div class=journey>" +
        btn(
          "<small>출발</small><b>" + (esc(from) || "출발역") + "</b>",
          () => search("출발"),
          "place",
        ) +
        btn(
          glyph("swap") + "<span class=sr>교환</span>",
          () => {
            [from, to] = [to, from];
            results = [];
            render();
          },
          "reverse",
        ) +
        btn(
          "<small>도착</small><b>" + (esc(to) || "도착역") + "</b>",
          () => search("도착"),
          "place finish",
        ) +
        "</div>" +
        row(
          btn(esc(via) || "+ 경유역", () => search("경유"), "chip") +
            (via
              ? btn("경유 삭제", () => {
                  via = "";
                  results = [];
                  render();
                })
              : "") +
            select("기준", ["출발", "도착"], arrive, (x) => {
              arrive = x;
              results = [];
              render();
            }),
        ) +
        row(
          `<input class="grow" aria-label="희망 시각" type=time value="${when}" data-change="${bind(
            (v) => {
              when = v;
              results = [];
              render();
            },
          )}">` +
            btn("현재", () => {
              when = "";
              render();
            }) +
            select("옵션", modes, mode, (x) => {
              mode = x;
              results = [];
              render();
            }),
        ) +
        `<p>현재 영업일 04시 기준 · 환승 도보 각 ${prefs.walk}분 추정</p>` +
        btn(pending ? "검색 중…" : "경로 찾기", () => run(), "primary wide"),
    ) +
    esc(message) +
    (prefs.recent.some((n) => stations[n])
      ? "<h2>" +
        glyph("time") +
        "최근 찾은 역 <small>" +
        (!from ? "출발역" : "도착역") +
        " 선택</small></h2><div class=recentStops>" +
        prefs.recent
          .filter((n) => stations[n])
          .slice(0, 6)
          .map((n) => btn(esc(n), () => setStop(!from ? "출발" : "도착", n)))
          .join("") +
        "</div>"
      : "")
  );
}
function summary() {
  const p = chosen;
  const switchMode = (x) => {
    mode = x;
    run();
  };
  return (
    "<div class=resultTabs>" +
    ["최소시간", "최소환승"]
      .map((x) =>
        btn(x, () => switchMode(x), lastQuery.mode === x ? "active" : ""),
      )
      .join("") +
    btn("경유", () => search("경유"), "end") +
    btn("<span class=sr>출발역과 도착역 바꾸기</span>⇄", () => {
      [from, to] = [to, from];
      run();
    }) +
    btn("닫기", () => {
      closeRouteMap();
      clearJourney();
      go(tab);
    }) +
    "</div>" +
    "<section class=summary><div class=od>" +
    esc(from) +
    glyph("next") +
    esc(to) +
    "</div>" +
    row(
      "<small>소요시간 · " +
        lastQuery.mode +
        "</small><div class=end>" +
        star(["경로", from, to, via].join("|")) +
        "</div>",
    ) +
    "<div><b>" +
    duration(p) +
    "분</b>　환승 " +
    (p.length - 1) +
    "회 · " +
    p.reduce((sum, l) => sum + l.stops.length - 1, 0) +
    "정거장 · 도보 약 " +
    (p.length - 1) * lastQuery.walk +
    "분</div>" +
    "<div class=times>" +
    btn("출발 " + dayClock(p[0].d) + " ▾", () => editTime("출발", p[0].d)) +
    btn("도착 " + dayClock(p.at(-1).a) + " ▾", () =>
      editTime("도착", p.at(-1).a),
    ) +
    "</div>" +
    "<div class=bar>" +
    p
      .map(
        (l) =>
          '<i style="flex:' +
          Math.max(1, l.a - l.d) +
          ";background:" +
          lines[l.line].color +
          '"></i>',
      )
      .join("") +
    "</div>" +
    row(
      btn(
        "검색 조건 변경",
        () => {
          closeRouteMap();
          results = [];
          go(2);
        },
        "on",
      ) + btn("출발 알림", () => alarm(p[0].d, from + " 출발"), "end"),
    ) +
    "</section>" +
    timeline() +
    "<h2>경로 비교</h2>" +
    results
      .map((a, i) =>
        btn(
          (i ? "대안 " + i : "추천") +
            " · " +
            duration(a) +
            "분 · 환승 " +
            (a.length - 1) +
            "회 · " +
            dayClock(a[0].d) +
            " → " +
            dayClock(a.at(-1).a) +
            "<br>" +
            a.map((l) => tag(l.line)).join(""),
          () => {
            chosen = a;
            go(2);
          },
          "wide item " + (p === a ? "on" : ""),
        ),
      )
      .join("")
  );
}
function editTime(type, t) {
  closeRouteMap();
  arrive = type;
  when = clock(t);
  mode = "최소시간";
  results = [];
  go(2);
  $("input[type=time]").focus();
}
function timeline() {
  const p = chosen;
  const wait =
    lastQuery.reverse ||
    !Number.isFinite(lastQuery.time) ||
    lastQuery.mode === "첫차"
      ? 0
      : Math.max(0, Math.ceil(p[0].d - lastQuery.time));
  return (
    "<section id=timeline><h2>상세 경로</h2>" +
    (wait
      ? "<p>출발 전 대기 " +
        wait +
        "분 · 대기 포함 " +
        (wait + duration(p)) +
        "분</p>"
      : "") +
    p
      .map((l, i) => {
        const s = l.stops,
          prev = p[i - 1],
          wait = i ? l.d - prev.a : 0;
        return (
          (i
            ? `<div class=walk>환승 · 도보 약 ${lastQuery.walk}분 · 여유 ${wait - lastQuery.walk}분</div>`
            : "") +
          `<div class=leg style="--rail:${lines[l.line].color};--railText:${contrast(lines[l.line].color)}"><div><time>${clock(l.d)}</time><i>승차</i>${btn(esc(s[0].n) + "  ›", () => openStation(s[0].n))}</div>
 <section>${tag(l.line)}${esc(l.dest)}행 ${grade(l)}<br>${plat({ line: l.line, s }, 0)}
 <details><summary>${s.length - 1}개 역 (${l.a - l.d}분)</summary>${
   s
     .slice(1, -1)
     .map((x) => clock(x.a) + " " + esc(x.n))
     .join("<br>") || "다음 역 하차"
 }</details></section>
 <div><time>${clock(l.a)}</time><i>하차</i>${btn(esc(s.at(-1).n) + "  ›", () => openStation(s.at(-1).n))}</div></div>`
        );
      })
      .join("") +
    row(
      btn("이전 열차", () =>
        run({
          mode: "최소시간",
          reverse: true,
          time: Infinity,
          before: p[0].d,
        }),
      ) +
        btn("다음 열차", () =>
          run({ mode: "최소시간", reverse: false, time: p[0].d + 1 }),
        ) +
        btn("지도 보기", () => {
          if (!highlight) beforeRoute = {
            region, focus, selected, initialHub, bandLine, zoom, dx, dy, mapMode, showLive,
          };
          resetMap();
          region = "전체";
          focus = "";
          mapMode = "노선도";
          highlight = true;
          go(1);
        }),
    ) +
    btn(
      "탑승 안내 시작",
      () => {
        guide = {
          path: p,
          i: 0,
          boarded: false,
          start: Date.now() - now() * 60000,
        };
        prefs.history.unshift(from + " → " + to + " · " + clock(p[0].d));
        prefs.history = prefs.history.slice(0, 20);
        save();
        go("안내");
      },
      "primary wide",
    ) +
    "</section>"
  );
}
let boarding = 0;
function openTrain(t, i = 0) {
  trainBack = page;
  boarding = i;
  train = t;
  go("열차");
}
let liveList = false,
  liveRegion = "전체";
function liveTimeline(l, route, markers) {
  const stops = route.stations;
  const large = prefs.size === "크게";
  const step = large ? 38 : 30;
  const centers = [22];
  // 긴 역명과 큰 글씨 설정에서도 역명 행과 열차 표지가 겹치지 않게 한다.
  const chars = Math.max(
    3,
    Math.floor((Math.min(innerWidth - 24, 430) * 0.19) / (large ? 14 : 12)),
  );
  const heights = stops.map((n, i) =>
    Math.max(
      step,
      Math.ceil(n.length / chars) * (large ? 16 : 13) +
        (i === 0 || i === stops.length - 1 ? 10 : 0) +
        3,
    ),
  );
  for (let i = 1; i < stops.length; i++)
    centers.push(centers[i - 1] + (heights[i - 1] + heights[i]) / 2);
  const y = (i) => {
    const k = Math.floor(i);
    return centers[k] + ((centers[k + 1] ?? centers[k]) - centers[k]) * (i - k);
  };
  const end = y(stops.length - 1);
  const rails = [200, 216];
  let height = end + 36;
  let svg = rails
    .map(
      (x) => `<path d="M${x} 22V${end}" stroke="var(--mc)" stroke-width="3"/>`,
    )
    .join("");
  const names = stops
    .map((n, i) => {
      const tip = i === 0 ? "기점" : i === stops.length - 1 ? "종점" : "";
      const top = y(i);
      for (const x of rails)
        svg += `<circle cx="${x}" cy="${top}" r="${tip ? 3.4 : 2.6}" stroke="var(--mc)" fill="${tip ? "white" : "var(--paper)"}" stroke-width="2"/>`;
      return `<button class="liveStop ${tip ? "tip" : ""}" style="top:${top}px" data-act="${bind(() => openStation(n, l.name))}">${esc(n)}${tip ? "<b>" + tip + "</b>" : ""}</button>`;
    })
    .join("");
  let chips = "";
  for (const down of [true, false]) {
    const x = down ? rails[0] : rails[1],
      dir = down ? -1 : 1;
    const color = down ? l.color : "#e8863d";
    let prev = -100;
    for (const { trip, pos, row } of markers
      .filter((m) => m.down === down)
      .sort((a, b) => a.row - b.row)) {
      const at = y(row),
        cy = Math.max(at, prev + (prefs.size === "크게" ? 28 : 22));
      prev = cy;
      height = Math.max(height, cy + 18);
      svg += `<path d="M${x} ${at}L${x + dir * 10} ${cy}" stroke="${color}" stroke-width="1.4"/><path d="M${x} ${at - dir * 4}l-4 ${dir * 8}h8Z" fill="${color}" stroke="none"/>`;
      const label = trip.dest + (trip.cls ? " " + grade(trip) : "행");
      const side = down ? "right:47.5%" : "left:63.06%";
      chips += `<button class="liveTrain ${down ? "down" : "up"} ${pos.state === "정차" ? "at" : ""}" style="top:${cy}px;${side};--tc:${trip.cls ? "#e5484d" : color};color:${trip.cls || !down ? "white" : contrast(color)}" data-act="${bind(() => openTrain(trip))}" aria-label="${esc(label)} ${esc(pos.n)}에서 ${esc(pos.next)} 방면 열차 상세">${esc(label)}</button>`;
    }
  }
  return `<div class="liveTracks" style="height:${height}px"><svg aria-hidden="true" viewBox="0 0 360 ${height}" preserveAspectRatio="none">${svg}</svg>${names}${chips}</div>`;
}
function lineEndpoints(l) {
  return esc(l.from) + (l.loop ? " 기점 순환" : " ↔ " + esc(l.to));
}
function liveCatalog() {
  return (
    mast(
      "노선 목록",
      row(
        btn("‹ 열차 위치", () => viewLine(line)) +
          select("지역", regions, liveRegion, (v) => {
            liveRegion = v;
            render();
          }),
      ),
    ) +
    regions
      .slice(1)
      .filter((r) => liveRegion === "전체" || liveRegion === r)
      .map((r) => {
        const group = data.lines.filter((l) => l.region === r);
        return (
          `<h2>${esc(r)} <small>${group.length}개 노선</small></h2>` +
          box(
            group
              .map((l) =>
                row(
                  btn(
                    tag(l.name) + "<small>" + lineEndpoints(l) + "</small>",
                    () => viewLine(l.name),
                    "grow item catalogLine",
                  ) + star("노선|" + l.name, true),
                ),
              )
              .join(""),
          )
        );
      })
      .join("")
  );
}
function live() {
  if (liveList) return liveCatalog();
  const l = lines[line],
    list = data.lines;
  const step = (d) =>
    viewLine(list[(list.indexOf(l) + d + list.length) % list.length].name);
  const stat = lineStats(schedule?.[line]);
  const tracks = lineMarkers(l, db?.byLine.get(line) || [], now());
  const count = tracks.reduce((a, t) => a + t.length, 0);
  const metric = (name, value, suffix = "") =>
    `<span>${name}<b>${value ?? "—"}${value ? suffix : ""}</b></span>`;
  return (
    mast(
      "열차 위치",
      btn(
        "노선 목록" + glyph("next"),
        () => {
          liveList = true;
          go(3);
        },
        "liveCatalogBtn",
      ),
    ) +
    `<section class="liveView" style="--mc:${l.color}">
    <div class="box liveCard">
    <div class="liveNav">
    ${btn(glyph("next") + '<span class="sr">이전 노선</span>', () => step(-1))}
    <div><h2>${tag(line)}</h2><small>${lineEndpoints(l)} · ${l.n}개 역${l.night ? " · 심야" : ""}</small></div>
    ${btn(glyph("next") + '<span class="sr">다음 노선</span>', () => step(1))}
    </div>
    <div class="liveStats">${stat ? metric("첫차", stat.first) + metric("막차", stat.last) + metric("러시 배차", stat.peak, "분") + metric("평시 배차", stat.off, "분") : schedule ? "시간표 미제공" : "시간표 조회 중…"}</div>
    <div class="liveStatus">${icon(3)}<span>${!db ? "조회 중" : stat ? `<b>${count}</b>대 운행 중` : "위치 미제공"}</span>
    ${btn(glyph("reload") + '<span class="sr">위치 새로고침</span>', render)}
    ${btn(icon(1) + "지리 지도", () => showTrainMap(line), "chip")}</div></div>
    <div class="liveRail"><div class="liveLegend"><span>▼ 하행 <small>기점→종점</small></span><span>▲ 상행 <small>종점→기점</small></span></div>
  ${l.routes.map((r, i) => (l.routes.length > 1 ? "<h3>" + esc(r.stations[0]) + " ↔ " + esc(r.stations.at(-1)) + "</h3>" : "") + liveTimeline(l, r, tracks[i])).join("")}
  <small>님비레일 가상 철도 · 시간표 기반 위치</small></div></section>`
  );
}
function showTrainMap(n) {
  region = "전체";
  focus = n;
  resetMap();
  mapMode = "지리";
  showLive = true;
  go(1);
}
function trainPage() {
  if (windows.length && blockedDuring(lines[train.line], train, windows))
    return (
      "<p>운행 제한 구간을 지나는 열차입니다. 다른 열차를 확인하세요.</p>" +
      btn("노선 보기", () => viewLine(train.line), "chip")
    );
  const t = train,
    p = position(t, now()),
    end = now() >= t.s.at(-1).a;
  return (
    `<div class="sheetTitle night">${btn("‹", () => go(trainBack ?? 3))}<b>역별 출발 시간표</b><span></span></div>
<div class=tripHead>${tag(t.line)}<b>${esc(t.s[0].n)} <small>▸ ▸ ▸</small> ${esc(t.dest)}</b></div>
<div class=tripMeta>${ring(t)}${grade(t)} · 편성 ${t.svc + 1} · ${p ? esc(p.n) + " → " + esc(p.next) + " " + p.state : end ? "운행 종료" : "운행 전"}</div>` +
    row(
      btn("위치 보기", () => showTrainMap(t.line), "chip") +
        (!end
          ? btn(
              tracking === t.id ? "추적 해제" : "이 운행만 추적",
              () => {
                if (tracking === t.id) return untrack();
                previousMap ??= {
                  region,
                  focus,
                  selected,
                  zoom,
                  dx,
                  dy,
                  mapMode,
                  showLive,
                  highlight,
                };
                tracking = t.id;
                render();
              },
              "on",
            )
          : "") +
        (t.s[boarding]?.d > now()
          ? btn(
              esc(t.s[boarding].n) + " 출발 알림",
              () =>
                alarm(
                  t.s[boarding].d,
                  t.s[boarding].n + " · " + t.dest + "행 출발",
                ),
              "chip",
            )
          : ""),
    ) +
    `<div class=tripStops style="--rail:${lines[t.line].color}">${t.s.map((s, i) => btn("<span>" + esc(s.n) + "</span><i></i><time>" + clock(i === t.s.length - 1 ? s.a : s.d) + (i === t.s.length - 1 ? " 도착" : "") + "</time>", () => openStation(s.n), i === boarding ? "upcoming" : i === p?.i ? "on" : "")).join("")}</div>`
  );
}
function trainDrawing() {
  return `<svg viewBox="0 0 54 24" width="49" height="22" aria-hidden="true">
            <path fill="var(--rail)" d="M8 2h25q6 0 10 5l9 10q2 5-5 5H7q-4 0-4-4V7q0-5 5-5Z"/>
            <path fill="#f5f8ff" d="M7 4h26q5 0 8 4l7 8H5V7q0-3 2-3Z"/>
            <path fill="#1c2b43" d="M31 6h4q3 0 6 4l3 4H31zM8 7h8v6H8zm11 0h8v6h-8z"/>
          </svg>`;
}
function ridePosition(leg,time) {
  const stops=leg.stops, offset=leg.day*1440;
  const i=stops.findIndex((s,j)=>j>0 && s.a+offset>time);
  if(i<0) return {i:stops.length,progress:1};
  const f=travelProgress(stops[i-1].d+offset,stops[i].a+offset,time);
  return {i,progress:(i-1+f)/(stops.length-1)};
}
function rideScene(stops) {
  const steps=stops.length-1;
  return `<div class="rideScene" aria-hidden="true">
    <svg viewBox="0 0 360 70" preserveAspectRatio="none" class="rideCity">
      <path fill="currentColor" opacity=".24" d="M0 42Q25 16 51 36T108 39Q135 22 176 41T254 35T320 31T360 34V70H0Z"/>
      <path fill="currentColor" opacity=".45" d="M0 70V34H13V21H29V46H43V39H62V53H92V38H105V30H119V46H131V22H135V17H146V22H150V50H162V43H184V54H224V40H244V28H260V45H288V51H303V32H321V45H332V19H352V37H360V70Z"/>
      <path fill="currentColor" d="M0 70V50H17V39H34V56H54V47H73V35H88V57H111V49H124V59H171V51H197V37H213V54H251V46H269L273 25H270V19H274L276 3L278 19H282V25H279L283 46H295V57H311V49H323V32H337V55H360V70Z"/>
      <path stroke="var(--paper)" fill="none" stroke-width="2" stroke-dasharray="4 4" d="M16 27h11m-11 5h11m119-4h-11m11 5h-11m201-7h14m-14 5h14M76 41h10m-10 5h10m113-3h12m-12 5h12"/>
    </svg>
    <div class="rideLine">
      ${stops.map((_,j)=>j%Math.ceil(steps/11) && j!==steps ? "" : `<i style="left:${100*j/steps}%"></i>`).join("")}
      <div class="rideTrain">${trainDrawing()}</div>
    </div>
  </div>`;
}
function assist() {
  if (!guide) return "진행 중인 안내가 없습니다.";
  const g=guide,l=g.path[g.i],next=g.path[g.i+1],last=g.path.at(-1);
  const t=(Date.now()-g.start)/60000,s=l.stops,end=s.at(-1);
  const {i,progress}=ridePosition(l,t);
  const done=g.boarded && t>=l.a, waiting=!g.boarded, before=t<l.d;
  const leftStops=s.length-i, current=s[i-1];
  const minutesTo=m=>Math.max(0,Math.ceil(m-t));
  const state=waiting ? t>l.d ? "탑승 확인 필요" : l.d-t<=3 ? "열차 접근 중" : g.i ? "환승 대기" : "탑승 전"
    : done ? next ? "환승 안내" : "도착 예정 시각이 지났습니다"
    : before ? "탑승 확인" : leftStops===1 && l.a-t<=3 ? next ? "환승역 접근" : "목적지역 접근" : "이동 중";
  const title=waiting ? t>l.d ? "출발 시각이 지났어요" : `<strong>${minutesTo(l.d)}분 후</strong> 출발`
    : done ? `${esc(end.n)}에서 <strong>${next?"환승":"하차"}</strong>`
    : `${esc(end.n)}까지 <strong>${minutesTo(l.a)}분</strong>`;
  const action=waiting ? btn(g.i?"다음 열차 탑승 확인":"탑승 확인",()=>{
    g.boarded=true;render();
  },"primary wide") : done && next ? btn("하차 후 환승 대기",()=>{
    g.i++;g.boarded=false;g.expanded=false;render();
  },"primary wide") : "";
  const stopRow=(stop,j)=>`<li class="${j<i-1?"past":j===i-1?"here":""}"><span>${esc(stop.n)}</span><time>${clock(stop.a+l.day*1440)}</time></li>`;
  const transfers=g.path.slice(g.i+1).map((leg,index)=>{
    const prev=g.path[g.i+index], final=leg===last;
    return `<div class="rideChange"><div>${tag(leg.line)} ${esc(leg.dest)}행</div>
      <small>${plat({line:leg.line,s:leg.stops},0)} · ${clock(leg.d)} 출발 · 환승 ${leg.d-prev.a}분</small></div>
      <div class="rideStep" style="--rail:${lines[leg.line].color}"><b>${esc(leg.stops.at(-1).n)}</b><span>${final?"도착":"환승"}</span><time>${clock(leg.a)}</time></div>`;
  }).join("");
  const search=btn("다시 검색",()=>{
    from=g.boarded?current.n:s[0].n;
    to=last.stops.at(-1).n;
    via=when="";
    mode="최소시간";arrive="출발";guide=null;run();
  });
  const exit=btn(done&&!next?"도착 완료":"안내 종료",()=>{guide=null;go(0);},done&&!next?"primary":"");
  const color=lines[l.line].color;
  return `<div class="ride" style="--rail:${color};--pos:${progress*100}%">
    <section class="mast rideHead">
      <div class="rideState"><span>${state}</span><small>${g.i+1} / ${g.path.length} 구간</small></div>
      <h1>${title}</h1>
      <div class="rideService"><b style="background:${color};color:${contrast(color)}">${esc(l.line)}</b><span>${esc(l.dest)}행</span><small>${grade(l)}</small></div>
    </section>
    <section class="rideProgress" aria-label="이번 구간">
      <div class="rideLead" aria-live="polite">${icon(3)}<b>${waiting ? esc(s[0].n) : done ? esc(end.n) : before ? "출발 대기" : "다음 역 "+esc(s[i].n)}</b>
        <span>${waiting?plat({line:l.line,s},0):done?next?"환승역":"목적지":leftStops+"정거장 남음"}</span>
      </div>
      ${rideScene(s)}
      <progress aria-label="예상 운행 진행률" max="1" value="${progress}"></progress>
      <div class="rideEnds"><div>${esc(s[0].n)}<small>${clock(l.d)} 출발</small></div><div>${esc(end.n)}<small>${clock(l.a)} ${next?"환승":"도착"}</small></div></div>
      ${!done?action:""}
    </section>
    ${done && next && t>next.d ? '<p class="disruption">연결 열차가 출발했습니다. 환승역에서 다시 검색하세요.</p>':""}
    <section class="ridePlan" aria-label="남은 경로">
      <div class="rideSummary"><b>이동 경로</b><span>${next?"환승 "+(g.path.length-g.i-1)+"회 남음":"직통"} · ${clock(last.a)} 도착 예정</span></div>
      <div class="rideStep"><b>${esc(s[0].n)}</b><time>${clock(l.d)}</time></div>
      ${s.length>2?`<details class="rideStops" ${g.expanded?"open":""}><summary>중간 정차역 ${s.length-2}개</summary><ol>${s.slice(1,-1).map((stop,j)=>stopRow(stop,j+1)).join("")}</ol></details>`:""}
      <div class="rideStep"><b>${esc(end.n)}</b><span>${next?"환승":"하차"}</span><time>${clock(l.a)}</time></div>
      ${transfers}
      ${done?action:""}
    </section>
    <div class="rideActions">${search}${exit}</div>
    <p class="rideNote">시간표 기준 예상 위치입니다. 승하차 전 역 안내를 확인하세요.</p>
  </div>`;
}
main.addEventListener("toggle",e=>{
  if (guide && e.target.matches(".rideStops") && e.target.isConnected) guide.expanded=e.target.open;
},true);
let install,
  alarms = [];
const rideKey = saveKey + ".ride";
function persistRide() {
  if (!data) return;
  try {
    localStorage.setItem(
      rideKey,
      JSON.stringify({ version: data.version, guide, alarms }),
    );
  } catch {}
}
function restoreRide() {
  try {
    const saved = JSON.parse(localStorage.getItem(rideKey));
    if (!saved) return;
    if (saved.version !== data.version) {
      notify("시간표가 갱신되었습니다. 경로를 다시 확인하세요.");
      return;
    }
    const t = Date.now();
    if (
      saved.guide &&
      saved.guide.start + (saved.guide.path.at(-1).a + 30) * 60000 > t
    )
      guide = saved.guide;
    alarms = saved.alarms.filter((a) => a.at > t - 180000);
  } catch {}
}
window.addEventListener("pagehide", persistRide);

function installed() {
  return (
    matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone === true
  );
}
async function installApp() {
  if (install) {
    const prompt = install;
    install = null;
    await prompt.prompt();
    await prompt.userChoice;
    render();
    return;
  }
  const dialog = $("#installHelp");
  dialog.showModal();
}
window.addEventListener("appinstalled", () => {
  install = null;
  render();
  notify("메트로가 설치되었습니다.");
});
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  install = e;
  if (page === 4 || page === 0) render();
});
function notify(msg) {
  $("aside").textContent = msg;
  if (prefs.alert && window.Notification?.permission === "granted")
    navigator.serviceWorker
      ?.getRegistration()
      .then((r) => r?.showNotification(msg));
}
async function alarm(t, label) {
  if (t <= now()) return notify("이미 출발한 열차입니다.");
  alarms = alarms.filter((a) => a.label !== label);
  alarms.push({ at: Date.now() + (t - now() - 3) * 60000, label });
  notify("앱 실행 중 출발 3분 전 화면 알림을 설정했습니다.");
}
function notices() {
  return (
    mast("운행 공지") +
    "<p>가상 철도 사고 기록 · 간선 운휴 번호는 전철에 적용하지 않습니다.</p>" +
    (data.events || [])
      .filter((e) => Date.parse(e.to) <= Date.now())
      .map(
        (e) =>
          "<details><summary>종료 · " +
          esc(e.line) +
          " " +
          esc(e.between.join("–")) +
          "</summary>" +
          esc(e.type) +
          "<p>" +
          esc(e.from.slice(0, 16).replace("T", " ")) +
          " ~ " +
          esc(e.to.slice(0, 16).replace("T", " ")) +
          " (한국 시각)</p></details>",
      )
      .join("") +
    data.notices
      .map(
        (n) =>
          "<details><summary><time>" +
          esc(n.date) +
          "</time>" +
          esc(n.title) +
          "</summary>" +
          esc(n.body?.replace(/<[^>]*>/g, "")) +
          "</details>",
      )
      .join("")
  );
}
function more() {
  const setting = (label, k, opts) =>
    row(
      select(label, opts, prefs[k], (v) => {
        prefs[k] = k === "walk" ? Number(v) : v;
        if (k === "mode") mode = v;
        if (k === "map") mapMode = v;
        save();
        theme();
        render();
      }),
    );
  return (
    mast("더보기") +
    '<section class="group settings">' +
    btn(
      glyph("star") + "즐겨찾기 · 최근 검색 관리",
      () => go("관리"),
      "wide item",
    ) +
    btn(glyph("bell") + "운행 공지", () => go("공지"), "wide item") +
    "<details><summary>" +
    glyph("time") +
    "이용 기록</summary>" +
    prefs.history.map(esc).join("<br>") +
    btn("기록 삭제", () => {
      prefs.history = [];
      save();
      render();
    }) +
    "</details></section><h2>이용 설정</h2>" +
    box(
      setting("경로 기본값", "mode", modes) +
        setting(
          "환승 도보 추정(분)",
          "walk",
          [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15],
        ) +
        setting("지도", "map", ["노선도", "지리"]) +
        setting("테마", "theme", ["시스템", "라이트", "다크"]) +
        setting("글자 크기", "size", ["기본", "크게"]),
    ) +
    "<h2>알림</h2><section class=group>" +
    btn(
      prefs.alert ? "시스템 알림 끄기" : "시스템 알림 켜기",
      async () => {
        try {
          prefs.alert =
            !prefs.alert &&
            !!window.Notification &&
            (await Notification.requestPermission()) === "granted";
        } catch {
          prefs.alert = false;
        }
        save();
        render();
        if (!prefs.alert) notify("앱 안에서만 알립니다.");
      },
      "chip",
    ) +
    "<p>앱 실행 중에만 출발과 하차 접근을 알립니다. 백그라운드에서는 지연될 수 있습니다.</p></section><h2>서비스 소개</h2><section class=group>가상 철도 NIMBY Rail 기반으로 한국 철도의 공식 실시간 서비스가 아닙니다.<p>원본 " +
    esc(data.version) +
    " · 생성 " +
    new Date(data.updated).toLocaleString("ko-KR") +
    " · " +
    (navigator.onLine ? "온라인" : "오프라인") +
    "</p>" +
    (installed()
      ? "설치형 앱으로 실행 중"
      : btn("앱 설치", installApp, "primary wide")) +
    '<p><a href="https://github.com/copomok/NIMBYRAILMETRO/issues/new">오류 제보</a></p></section>'
  );
}
document.addEventListener("keydown",e=>{
  if(!data || e.isComposing || e.defaultPrevented || $("dialog[open]")) return;
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="k") {
    e.preventDefault();
    if(page==="검색") $("#q").select();
    else search();
  } else if(e.key==="Escape") {
    if(page==="검색") go(tab);
    else if(page===1 && !lockedTrip) {
      if(pickedTrip) $(".trainClose")?.click();
      else if(sheetOpen) expandStation(false);
      else clearMapStation();
    }
  } else if(page==="검색" && e.target.matches("#list button") && ["ArrowDown","ArrowUp"].includes(e.key)) {
    e.preventDefault();
    (e.key==="ArrowUp" ? e.target.previousElementSibling || $("#q") : e.target.nextElementSibling)?.focus();
  }
});
desktop.addEventListener("change",fitPanel);
let resizeFrame;
window.addEventListener("resize", () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame=requestAnimationFrame(()=>{
    if(page!==1 || !$(".mapStage canvas")) return;
    const head=$(".sheetSummary");
    if(head) head.parentElement.style.setProperty("--summary",head.offsetHeight+1+"px");
    draw();
    if(sheetOpen) stationPreview();
  });
});
let lastMinute = Math.floor(now());
setInterval(() => {
  const t = Date.now();
  if (page==="안내" && guide) {
    const ride=$(".ride");
    if (ride) {
      const {progress}=ridePosition(guide.path[guide.i],(t-guide.start)/60000);
      ride.style.setProperty("--pos",progress*100+"%");
      ride.querySelector("progress").value=progress;
    }
  }
  alarms = alarms.filter((a) => {
    if (a.at > t) return true;
    notify(a.label + " 임박");
    queueMicrotask(persistRide);
    return false;
  });
  if (guide?.boarded && !guide.warned?.includes(guide.i)) {
    const l = guide.path[guide.i],
      remain = l.a - (t - guide.start) / 60000;
    if (remain <= 3 && remain >= 0) {
      (guide.warned ??= []).push(guide.i);
      notify(
        l.stops.at(-1).n +
          (guide.path[guide.i + 1] ? " 환승 준비" : " 하차 준비"),
      );
      persistRide();
    }
  }
  if (lastMinute === Math.floor(now())) return;
  if (schedule) updateRestrictions();
  if (lastMinute > Math.floor(now()) && lastMinute > 1400) {
    if (tracking) tracking += "@previous";
    if (train && db)
      train = db.trips.find((t) => t.id === train.id + "@previous") || train;
  }
  lastMinute = Math.floor(now());
  if (tracking && db) {
    const trip = db.trips.find((t) => t.id === tracking);
    if (!trip || now() >= trip.s.at(-1).a) {
      untrack();
      notify("선택한 방향의 운행이 끝났습니다.");
    }
  }
  if (page === "시간표" && !main.contains(document.activeElement)) {
    const y = scrollY;
    render();
    scrollTo(0, y);
  }
  if (page === 1 && selected) refreshPanelArrivals();

  if (
    page === "안내" ||
    (page === 3 && !liveList && !main.contains(document.activeElement)) ||
    ([0, "역", "열차"].includes(page) && !main.contains(document.activeElement))
  )
    render();
}, 5000);
setInterval(() => {
  if (page !== 1 || !showLive || document.hidden) return;
  if (pickedTrip) {
    const t = db?.trips.find(t => t.id === pickedTrip);
    if (!t || !position(t, now())) {
      pickedTrip = "";
      render();
      notify("선택한 열차의 운행이 끝났습니다.");
      return;
    }
  }
}, 500);
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js", { scope: "./", updateViaCache: "none" })
    .catch(() => notify("오프라인 저장을 사용할 수 없습니다."));
window.addEventListener("offline", tick);
window.addEventListener("online", tick);
