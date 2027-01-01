/* Проверка синтаксиса и зависимостей модулей перед публикацией в Layero.
   Запуск: node build.mjs */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const files = [
  "src/catalog.js",
  "src/cloud.js",
  "src/roads.js",
  "src/app.js",
  "src/atlas.js",
  "src/globe-camera.js",
  "src/atlas-seams.js",
  "src/route-network.js",
  "src/text.js",
  "src/world.js",
  "src/screen.js",
  "src/when.js",
  "src/diary.js",
  "src/workspace.js",
  "src/visit.js",
  "src/model.js",
  "src/store.js",
  "src/main.js",
  "src/gate.js",
  "src/accounts.js",
  "src/places.worker.js"
];
let bad = 0;
for (const file of files) {
  const run = spawnSync(process.execPath, ["--check", join(root, file)], { encoding: "utf8" });
  if (run.status) {
    bad++;
    process.stderr.write(file + "\n" + (run.stderr || run.stdout || ""));
  } else {
    console.log("ok", file);
  }
}
if (bad) process.exit(1);

const srcRoot = join(root, "src");
const modules = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith(".js")) modules.push(path);
  }
}
walk(srcRoot);
const graph = new Map();
const importRe = /(?:from\s+|import\s+)["']([^"']+)["']/g;
for (const file of modules) {
  const text = readFileSync(file, "utf8");
  const deps = [];
  let match;
  while ((match = importRe.exec(text))) {
    const spec = match[1].split("?")[0];
    if (!spec.startsWith(".")) continue;
    const target = normalize(join(dirname(file), spec));
    if (!existsSync(target)) {
      console.error("нет файла", spec, "из", file.slice(root.length + 1));
      bad++;
    }
    deps.push(target);
  }
  graph.set(file, deps);
}
const rel = (file) => file.slice(srcRoot.length + 1);
for (const [file, deps] of graph) {
  const from = rel(file);
  for (const dep of deps) {
    const to = rel(dep);
    const denied = (from === "catalog.js" && (to === "cloud.js" || to === "app.js"))
      || ((from === "cloud.js" || from === "roads.js") && to === "app.js");
    if (denied) {
      console.error("нельзя", from, "->", to);
      bad++;
    }
  }
}
const seen = new Set();
const stack = new Set();
function cycle(file) {
  if (stack.has(file)) return [file];
  if (seen.has(file)) return null;
  seen.add(file);
  stack.add(file);
  for (const dep of graph.get(file) || []) {
    const hit = cycle(dep);
    if (hit) return [file].concat(hit);
  }
  stack.delete(file);
  return null;
}
for (const file of graph.keys()) {
  const hit = cycle(file);
  if (hit) {
    console.error("круг", hit.map(rel).join(" -> "));
    bad++;
    break;
  }
}
if (bad) process.exit(1);
console.log("связи ok", modules.length);
