import "./build.mjs";
import { mkdirSync, copyFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
for (const file of [
  "index.html",
  "manifest.json",
  "192.png",
  "512.png",
  "ktx.png",
  "srt.png",
  "style.css",
  "app.js",
  "core.mjs",
  "geometry.mjs",
  "route.mjs",
  "worker.mjs",
  "sw.js",
  "network.json",
  "tracks.json",
  "basemap.json",
  "services.json",
])
  copyFileSync(file, "dist/" + file);
