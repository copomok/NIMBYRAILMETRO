// node address-index.mjs HangJeongDong_ver20261001.geojson
// 통계청 SGIS 행정동 경계(공공누리 제1유형), 가공 vuski/admdongkor (CC BY 4.0).
// 전체 폴리곤 대신 해당 좌표에 대한 행정구역명만 저장한다.
import fs from "node:fs";
const source = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (source.name !== "HangJeongDong_ver20261001")
  throw Error("행정동 경계 버전 확인 필요");
const { stations } = JSON.parse(fs.readFileSync("network.json", "utf8"));
const points = Object.values(stations)
  .map((s) => s.game?.xy ?? s.xy)
  .filter(Boolean);
const index = {};
function inside(ring, x, y) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i],
      [c, d] = ring[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) odd = !odd;
  }
  return odd;
}
for (const { geometry: g, properties: p } of source.features) {
  for (const [outer, ...holes] of g.type === "Polygon"
    ? [g.coordinates]
    : g.coordinates) {
    let west = 180,
      east = -180,
      south = 90,
      north = -90;
    for (const [x, y] of outer) {
      west = Math.min(x, west);
      east = Math.max(x, east);
      south = Math.min(y, south);
      north = Math.max(y, north);
    }
    for (const [x, y] of points) {
      if (x < west || x > east || y < south || y > north) continue;
      if (inside(outer, x, y) && !holes.some((r) => inside(r, x, y))) {
        const key = [x, y].join(",");
        if (index[key] && index[key] !== p.adm_nm)
          throw Error("경계 중복 " + key);
        index[key] = p.adm_nm.replace(/(시)([가-힣]+구) /, "$1 $2 ");
      }
    }
  }
}
fs.writeFileSync(
  "districts.json",
  JSON.stringify(Object.fromEntries(Object.entries(index).sort()), null, 2) +
    "\n",
);
console.log(points.length, Object.keys(index).length);
