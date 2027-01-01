#!/usr/bin/env node
/* DuoFrame Studio — construye el editor nuevo en CI sin subir el build al repo.
 *
 * El editor es un fork de OpenCut Classic (MIT). En el repo solo vive el
 * parche DuoFrame (editor-opencut/patches/duoframe-editor.patch, ~200 KB).
 * Este script, en la máquina de CI:
 *   1. descarga OpenCut Classic en un commit fijo (pin),
 *   2. aplica el parche DuoFrame (marca DuoFrame, sin auth/DB/nube, dúo 16:9+9:16),
 *   3. instala con Bun y compila Next (output standalone),
 *   4. arma instalador/editor/ (extraResources del EXE) con archivos reales,
 *      sin symlinks, para que NSIS lo instale bien en Windows,
 *   5. arranca el servidor armado y comprueba que /projects responde 200.
 *
 * La licencia MIT y su aviso viajan dentro del instalador
 * (instalador/editor/LICENSE-OPENCUT-MIT). OpenCut no es la marca del producto.
 *
 * Variables opcionales (pruebas locales):
 *   DUOFRAME_EDITOR_UPSTREAM   URL o ruta del repo OpenCut Classic
 *   DUOFRAME_EDITOR_BUILD_DIR  carpeta de trabajo (defecto: editor-opencut/.ci-build)
 *   DUOFRAME_EDITOR_OUT        salida (defecto: instalador/editor)
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const UPSTREAM = process.env.DUOFRAME_EDITOR_UPSTREAM ||
  "https://github.com/OpenCut-app/opencut-classic.git";
const UPSTREAM_COMMIT = "cf5e79e919144200294fb9fed22a222592a0aeea";
const PATCH = path.join(ROOT, "editor-opencut", "patches", "duoframe-editor.patch");
const BUILD_DIR = path.resolve(
  process.env.DUOFRAME_EDITOR_BUILD_DIR ||
  path.join(ROOT, "editor-opencut", ".ci-build"));
const OUT = path.resolve(
  process.env.DUOFRAME_EDITOR_OUT || path.join(ROOT, "instalador", "editor"));

function run(cmd, args, cwd, env) {
  console.log(`\n> ${cmd} ${args.join(" ")}  (en ${cwd})`);
  const r = spawnSync(cmd, args, {
    cwd, stdio: "inherit", shell: process.platform === "win32",
    env: { ...process.env, ...(env || {}) },
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} salió con código ${r.status}`);
}
function mustExist(p, what) {
  if (!fs.existsSync(p)) throw new Error(`Falta ${what}: ${p}`);
}
function rmrf(p) {
  const resolved = path.resolve(p);
  if (resolved === ROOT || resolved === path.parse(resolved).root)
    throw new Error(`No borro una carpeta raíz: ${resolved}`);
  fs.rmSync(resolved, { recursive: true, force: true });
}
/* cpSync no dereferencia todos los enlaces del standalone (quedan algunos
 * apuntando a la carpeta de build). Se reemplaza cada symlink/junction por
 * una copia real de su destino y se repite hasta que no quede ninguno:
 * el instalador NSIS no debe llevar enlaces. */
function materializeSymlinks(dir) {
  let found = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) {
      found++;
      const target = fs.realpathSync(p);
      fs.rmSync(p, { recursive: true, force: true });
      fs.cpSync(target, p, { recursive: true, dereference: true });
      if (fs.statSync(p).isDirectory()) found += materializeSymlinks(p);
    } else if (e.isDirectory()) {
      found += materializeSymlinks(p);
    }
  }
  return found;
}
/* Bun guarda las dependencias como hermanas dentro de .bun/<pkg>/node_modules
 * y Node las encuentra por esa vecindad. Al dereferenciar, `next` queda solo
 * y pierde a styled-jsx, react, etc. Se suben (hoist) esos paquetes en plano
 * a node_modules/, como hace npm, sin pisar los que ya existen. */
function hoistBunStore(bunStore, outNodeModules) {
  if (!fs.existsSync(bunStore)) return 0;
  let hoisted = 0;
  const copyPkg = (src, dest) => {
    if (fs.existsSync(dest)) return;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(src, dest, { recursive: true, dereference: true });
    hoisted++;
  };
  for (const entry of fs.readdirSync(bunStore, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const inner = path.join(bunStore, entry.name, "node_modules");
    if (!fs.existsSync(inner)) continue;
    for (const pkg of fs.readdirSync(inner, { withFileTypes: true })) {
      const src = path.join(inner, pkg.name);
      if (pkg.name.startsWith("@")) {
        for (const sub of fs.readdirSync(src, { withFileTypes: true }))
          copyPkg(path.join(src, sub.name), path.join(outNodeModules, pkg.name, sub.name));
      } else {
        copyPkg(src, path.join(outNodeModules, pkg.name));
      }
    }
  }
  return hoisted;
}
function countSymlinks(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) n++;
    else if (e.isDirectory()) n += countSymlinks(p);
  }
  return n;
}
function countFiles(dir) {
  let n = 0, bytes = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const c = countFiles(p); n += c.n; bytes += c.bytes; }
    else if (e.isFile()) { n++; bytes += fs.statSync(p).size; }
  }
  return { n, bytes };
}

async function smokeTest() {
  const webDir = path.join(OUT, "apps", "web");
  const port = 18777;
  console.log(`\n> Prueba de arranque: node apps/web/server.js en 127.0.0.1:${port}`);
  const proc = spawn(process.execPath, [path.join(webDir, "server.js")], {
    cwd: webDir, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    env: { ...process.env, PORT: String(port), HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
  });
  let tail = "";
  proc.stderr.on("data", (d) => { tail = (tail + d).slice(-1200); });
  proc.stdout.on("data", () => {});
  try {
    const t0 = Date.now();
    for (;;) {
      if (proc.exitCode !== null)
        throw new Error(`El editor se cerró al arrancar. ${tail.trim().split("\n").pop() || ""}`);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/projects`);
        if (res.status === 200) {
          const html = await res.text();
          if (!html.includes("DuoFrame"))
            throw new Error("/projects respondió 200 pero sin marca DuoFrame");
          console.log("> /projects 200 con marca DuoFrame: OK");
          return;
        }
      } catch (e) {
        if (e.message && e.message.includes("marca DuoFrame")) throw e;
      }
      if (Date.now() - t0 > 60000) throw new Error("El editor tardó más de 60 s en responder");
      await new Promise((r) => setTimeout(r, 500));
    }
  } finally {
    try { proc.kill(); } catch (_) {}
  }
}

async function main() {
  mustExist(PATCH, "el parche del editor");
  rmrf(BUILD_DIR);
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  // 1) OpenCut Classic en el commit fijo sobre el que se hizo el parche.
  run("git", ["init", "--quiet", BUILD_DIR], ROOT);
  run("git", ["remote", "add", "origin", UPSTREAM], BUILD_DIR);
  run("git", ["fetch", "--quiet", "--depth", "1", "origin", UPSTREAM_COMMIT], BUILD_DIR);
  run("git", ["checkout", "--quiet", "FETCH_HEAD"], BUILD_DIR);

  // 2) Parche DuoFrame (80 archivos: quita auth/DB/blog/nube, suma dúo).
  run("git", ["apply", PATCH], BUILD_DIR);
  mustExist(path.join(BUILD_DIR, "apps", "web", "src", "project", "duo.ts"),
    "el adaptador dúo tras aplicar el parche");
  mustExist(path.join(BUILD_DIR, "LICENSE-OPENCUT-MIT"), "la licencia MIT");

  // 3) Instalar y compilar igual que en local: bun install --ignore-scripts.
  run("bun", ["install", "--ignore-scripts"], BUILD_DIR);
  run("bun", ["run", "build"], path.join(BUILD_DIR, "apps", "web"),
    { NEXT_TELEMETRY_DISABLED: "1" });

  // 4) Armar instalador/editor desde el standalone de Next.
  const standalone = path.join(BUILD_DIR, "apps", "web", ".next", "standalone");
  mustExist(path.join(standalone, "apps", "web", "server.js"), "el standalone de Next");
  rmrf(OUT);
  fs.mkdirSync(OUT, { recursive: true });
  // dereference: archivos reales, sin symlinks/junctions (NSIS no los instala bien).
  // El almacén .bun de Bun no se copia: los enlaces que apuntan ahí se
  // convierten abajo en copias reales desde la carpeta de build.
  const bunStore = path.join(standalone, "node_modules", ".bun");
  fs.cpSync(standalone, OUT, {
    recursive: true, dereference: true,
    filter: (src) => path.resolve(src) !== bunStore,
  });
  fs.cpSync(path.join(BUILD_DIR, "apps", "web", ".next", "static"),
    path.join(OUT, "apps", "web", ".next", "static"),
    { recursive: true, dereference: true });
  fs.cpSync(path.join(BUILD_DIR, "apps", "web", "public"),
    path.join(OUT, "apps", "web", "public"),
    { recursive: true, dereference: true });
  fs.copyFileSync(path.join(BUILD_DIR, "LICENSE-OPENCUT-MIT"),
    path.join(OUT, "LICENSE-OPENCUT-MIT"));
  fs.copyFileSync(path.join(BUILD_DIR, "DUOFRAME.md"), path.join(OUT, "DUOFRAME.md"));
  const hoisted = hoistBunStore(bunStore, path.join(OUT, "node_modules"));
  console.log(`Paquetes subidos a node_modules plano: ${hoisted}`);
  const links = materializeSymlinks(OUT);
  console.log(`Enlaces convertidos a archivos reales: ${links}`);
  const left = countSymlinks(OUT);
  if (left > 0) throw new Error(`Quedan ${left} symlinks en el editor armado; NSIS no los instala bien`);

  mustExist(path.join(OUT, "apps", "web", "server.js"), "instalador/editor/apps/web/server.js");
  mustExist(path.join(OUT, "apps", "web", ".next", "static"), "los estáticos del editor");
  mustExist(path.join(OUT, "LICENSE-OPENCUT-MIT"), "la licencia MIT en el editor armado");
  const { n, bytes } = countFiles(OUT);
  console.log(`\nEditor armado en ${OUT}: ${n} archivos, ${(bytes / 1048576).toFixed(1)} MB`);

  // 5) Que arranque de verdad antes de empaquetar el EXE.
  await smokeTest();
  console.log("\nEditor nuevo listo para entrar al instalador.");
}

main().catch((e) => {
  console.error(`\nERROR construyendo el editor: ${e.message}`);
  process.exit(1);
});
