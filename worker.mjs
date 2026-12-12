import { index } from "./core.mjs";
import { routes } from "./route.mjs";
import { affected } from "./geometry.mjs";
let trips;
onmessage = async ({ data: q }) => {
  try {
    if (!trips) {
      const raw = await (await fetch("services.json")).json();
      if (raw.version !== q.version) throw Error();
      trips = index(raw.schedule, q.changes).trips;
    }
    let available = trips;
    if (q.closed?.length) {
      const { lines } = await (await fetch("network.json")).json();
      const byName = new Map(lines.map((l) => [l.name, l]));
      available = trips.filter(
        (t) => !affected(byName.get(t.line), t, q.closed),
      );
    }
    const boundary = q.reverse ? q.time <= 240 : q.time >= 1200;
    q.adjacent = boundary && q.mode !== "첫차" && q.mode !== "막차";
    const a = routes(available, q);
    if (a.length && a.length < 3) {
      const alt = routes(available, { ...q, exclude: a[0][0].id })[0];
      if (
        alt &&
        (q.mode !== "막차" || alt[0].d === a[0][0].d) &&
        !a.some((p) => JSON.stringify(p) === JSON.stringify(alt))
      )
        a.push(alt);
    }
    if (!a.length && !q.reverse && q.mode !== "첫차")
      a.push(...routes(available, { ...q, day: 1, time: 1440 }));
    postMessage(a.slice(0, 4));
  } catch {
    postMessage(null);
  }
};
