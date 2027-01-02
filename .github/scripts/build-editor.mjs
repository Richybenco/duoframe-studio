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
import os from "node:os";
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
  removePath(resolved);
}

/* --- Copia robusta Windows/Bun -------------------------------------------
 * En Windows, Bun deja node_modules/<pkg> como junction hacia
 * node_modules/.bun/<pkg>@<ver>/node_modules/<pkg>. fs.cpSync con
 * dereference:true sobre esas junctions lanza en CI (run 53):
 *   EPERM: operation not permitted, stat '...\standalone\node_modules\react'
 * Por eso NO se usa cpSync: se copia a mano con lstat/realpath, cada
 * junction/symlink se resuelve a su destino real y se copian archivos
 * reales. Al borrar nunca se sigue un enlace (rmSync recursive sobre una
 * junction puede tocar el destino). El prefijo \\?\ solo va en rutas
 * >=240 y nunca a realpathSync: con prefijo Node hace lstat 'D:' y da
 * EISDIR (run 55). Reintentos ante EPERM/EBUSY transitorios (antivirus/índice de Windows).
 * Los archivos copiados quedan escribibles: el caché de Bun puede traer
 * solo-lectura y eso rompe sobrescrituras y limpiezas posteriores. */
function stripWinLong(p) {
  if (p.startsWith("\\\\?\\UNC\\")) return "\\\\" + p.slice(8);
  if (p.startsWith("\\\\?\\")) return p.slice(4);
  return p;
}
/* Prefijo \\?\ SOLO para rutas que de verdad pasan el límite clásico de
 * Windows (~260). Node/libuv ya maneja rutas normales y largas moderadas
 * sin prefijo, y hay APIs de Node que se rompen con él: realpathSync
 * parte la ruta por separadores y termina en lstat 'D:' con EISDIR
 * (run 55). Por eso el prefijo nunca va a realpath/lstat si se puede
 * evitar, y toda ruta que entra se normaliza quitándoselo. */
function winLong(p, platform = process.platform) {
  if (platform !== "win32") return p;
  const abs = path.win32.resolve(stripWinLong(p));
  if (abs.length < 240) return abs;
  if (abs.startsWith("\\\\")) return "\\\\?\\UNC\\" + abs.slice(2);
  return "\\\\?\\" + abs;
}
/* realpath sin prefijo \\?\ jamás: con prefijo, Node hace lstat 'D:' y
 * lanza EISDIR (run 55). Si la ruta es tan larga que realpath plano
 * falla, se resuelve el enlace a mano con readlink y, para carpetas
 * reales, la ruta absoluta normalizada basta como identidad. */
function realpathSafe(p) {
  const plain = stripWinLong(p);
  try { return stripWinLong(fs.realpathSync(plain)); }
  catch (e) {
    const st = lstatOrNull(plain);
    if (st && st.isSymbolicLink()) {
      const target = stripWinLong(fs.readlinkSync(winLong(plain)));
      return realpathSafe(path.resolve(path.dirname(plain), target));
    }
    if (e.code === "ENAMETOOLONG" && st) return path.resolve(plain);
    throw e;
  }
}
function readdirSafe(p) {
  const plain = stripWinLong(p);
  try { return fs.readdirSync(plain); }
  catch (e) {
    if (e.code === "ENAMETOOLONG") return fs.readdirSync(winLong(plain));
    throw e;
  }
}
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function withRetry(label, fn) {
  let last;
  for (let i = 0; i < 6; i++) {
    try { return fn(); } catch (e) {
      last = e;
      if (!["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(e.code)) throw e;
      sleepSync(150 * (i + 1));
    }
  }
  throw new Error(`${label}: ${last.code || ""} ${last.message}`);
}
function lstatOrNull(p) {
  const plain = stripWinLong(p);
  try { return fs.lstatSync(plain); }
  catch (e) {
    if (e.code === "ENOENT") return null;
    if (e.code === "ENAMETOOLONG") {
      try { return fs.lstatSync(winLong(plain)); }
      catch (e2) { if (e2.code === "ENOENT") return null; throw e2; }
    }
    throw e;
  }
}
function removePath(p) {
  const st = lstatOrNull(p);
  if (!st) return;
  if (st.isSymbolicLink() || !st.isDirectory()) {
    // Enlace (junction/symlink) o archivo: se quita SOLO el enlace/archivo.
    withRetry(`quitar ${p}`, () => {
      try { fs.unlinkSync(winLong(p)); }
      catch (e) {
        if (e.code === "ENOENT") return;
        // Junction de carpeta: en algunos Windows unlink da EPERM y rmdir sí.
        fs.rmdirSync(winLong(p));
      }
    });
    return;
  }
  for (const name of readdirSafe(p))
    removePath(path.join(p, name));
  withRetry(`quitar carpeta ${p}`, () => {
    try { fs.rmdirSync(winLong(p)); }
    catch (e) { if (e.code !== "ENOENT") throw e; }
  });
}
/* Copia src->dest dereferenciando junctions/symlinks a archivos reales.
 * opts.filter(srcAbs) puede excluir rutas (el almacén .bun). Detecta
 * ciclos de enlaces por ancestros reales y no se cuelga. */
function robustCopy(src, dest, opts = {}) {
  const filter = opts.filter || null;
  let files = 0;
  const copy = (srcPath, destPath, ancestors) => {
    if (filter && !filter(path.resolve(srcPath))) return;
    const st = lstatOrNull(srcPath);
    if (!st) throw new Error(`No existe para copiar: ${srcPath}`);
    if (st.isSymbolicLink()) {
      let target;
      try { target = realpathSafe(srcPath); }
      catch (e) {
        throw new Error(`Enlace roto sin destino real: ${srcPath} (${e.code || e.message})`);
      }
      copy(target, destPath, ancestors);
      return;
    }
    if (st.isDirectory()) {
      const real = realpathSafe(srcPath);
      withRetry(`crear ${destPath}`,
        () => fs.mkdirSync(winLong(destPath), { recursive: true }));
      if (ancestors.has(real)) return; // ciclo de junctions: carpeta vacía
      const next = new Set(ancestors); next.add(real);
      for (const name of readdirSafe(srcPath))
        copy(path.join(srcPath, name), path.join(destPath, name), next);
      return;
    }
    if (!st.isFile()) return; // sockets/FIFOs no viajan al instalador
    withRetry(`crear ${path.dirname(destPath)}`,
      () => fs.mkdirSync(winLong(path.dirname(destPath)), { recursive: true }));
    if (lstatOrNull(destPath)) removePath(destPath); // evita EPERM solo-lectura
    withRetry(`copiar ${srcPath} -> ${destPath}`,
      () => fs.copyFileSync(winLong(srcPath), winLong(destPath)));
    try { fs.chmodSync(winLong(destPath), 0o644); } catch (_) {}
    files++;
  };
  copy(src, dest, new Set());
  return files;
}
/* Red de seguridad: si algo dejó un enlace en la salida, se reemplaza por
 * copia real de su destino. Un enlace roto se reporta con su ruta, no con
 * un EPERM de stat sin contexto. */
function materializeSymlinks(dir) {
  let found = 0;
  for (const name of readdirSafe(dir)) {
    const p = path.join(dir, name);
    const st = lstatOrNull(p);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      found++;
      let target;
      try { target = realpathSafe(p); }
      catch (e) {
        throw new Error(`Enlace roto en el editor armado: ${p} (${e.code || e.message})`);
      }
      removePath(p); // solo el enlace, jamás su destino
      robustCopy(target, p);
    } else if (st.isDirectory()) {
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
  if (!lstatOrNull(bunStore)) return 0;
  let hoisted = 0;
  const copyPkg = (src, dest) => {
    const existing = lstatOrNull(dest);
    if (existing && !existing.isSymbolicLink()) return; // ya real: no pisar
    if (existing) removePath(dest); // junction rota/restante: fuera
    robustCopy(src, dest);
    hoisted++;
  };
  for (const entryName of readdirSafe(bunStore)) {
    const inner = path.join(bunStore, entryName, "node_modules");
    const innerSt = lstatOrNull(inner);
    if (!innerSt || (!innerSt.isDirectory() && !innerSt.isSymbolicLink())) continue;
    for (const pkgName of readdirSafe(inner)) {
      const src = path.join(inner, pkgName);
      if (pkgName.startsWith("@")) {
        const scopeSt = lstatOrNull(src);
        if (!scopeSt || (!scopeSt.isDirectory() && !scopeSt.isSymbolicLink())) continue;
        for (const subName of readdirSafe(src))
          copyPkg(path.join(src, subName), path.join(outNodeModules, pkgName, subName));
      } else {
        copyPkg(src, path.join(outNodeModules, pkgName));
      }
    }
  }
  return hoisted;
}
function countSymlinks(dir) {
  let n = 0;
  for (const name of readdirSafe(dir)) {
    const p = path.join(dir, name);
    const st = lstatOrNull(p);
    if (!st) continue;
    if (st.isSymbolicLink()) n++;
    else if (st.isDirectory()) n += countSymlinks(p);
  }
  return n;
}
function countFiles(dir) {
  let n = 0, bytes = 0;
  for (const name of readdirSafe(dir)) {
    const p = path.join(dir, name);
    const st = lstatOrNull(p); // lstat: nunca stat sobre junction
    if (!st || st.isSymbolicLink()) continue;
    if (st.isDirectory()) { const c = countFiles(p); n += c.n; bytes += c.bytes; }
    else if (st.isFile()) { n++; bytes += st.size; }
  }
  return { n, bytes };
}

/* Simulación local del fallo de CI: standalone con junctions tipo Bun
 * (react/next -> .bun/...), .bun excluido, hoist y materialización.
 * Uso: node .github/scripts/build-editor.mjs --self-test */
function selfTest() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "duoframe-editor-test-"));
  try {
    const standalone = path.join(base, "standalone");
    const store = path.join(standalone, "node_modules", ".bun");
    const mkPkg = (storeEntry, name, files) => {
      const dir = path.join(store, storeEntry, "node_modules", name);
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, c] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), c);
      }
      return dir;
    };
    const reactDir = mkPkg("react@19.0.0", "react", { "index.js": "module.exports='react';" });
    const styledDir = mkPkg("styled-jsx@5.1.0", "styled-jsx", { "index.js": "module.exports='styled';" });
    const nextDir = mkPkg("next@15.0.0", "next", { "dist/server.js": "//next" });
    fs.mkdirSync(path.join(standalone, "apps", "web"), { recursive: true });
    fs.writeFileSync(path.join(standalone, "apps", "web", "server.js"), "//server");
    const linkType = process.platform === "win32" ? "junction" : "dir";
    fs.symlinkSync(reactDir, path.join(standalone, "node_modules", "react"), linkType);
    fs.symlinkSync(nextDir, path.join(standalone, "node_modules", "next"), linkType);
    // styled-jsx solo existe como hermana en .bun: debe subir por hoist.
    const out = path.join(base, "out");
    fs.mkdirSync(out, { recursive: true });
    robustCopy(standalone, out, { filter: (src) => path.resolve(src) !== store });
    const hoisted = hoistBunStore(store, path.join(out, "node_modules"));
    const links = materializeSymlinks(out);
    const left = countSymlinks(out);
    const read = (p) => fs.readFileSync(path.join(out, p), "utf8");
    // Rutas Windows (run 55): el prefijo \\?\ en realpathSync hacía que
    // Node partiera la ruta y lanzara EISDIR lstat 'D:'. Estas pruebas
    // corren en cualquier plataforma: winLong acepta plataforma simulada
    // y realpathSafe/lstatOrNull deben quitar el prefijo antes de Node.
    const longWin = "D:\\a\\duoframe-studio\\duoframe-studio\\editor-opencut\\.ci-build\\apps\\web\\.next\\standalone\\node_modules\\.bun\\next@16.1.3+21ccd8898788a04d\\node_modules\\react\\dist\\compiled\\next-server\\app-page-turbo.runtime.prod.js" + "\\" + "x".repeat(60);
    const longUnc = "\\\\servidor\\compartido\\" + "carpeta\\".repeat(30) + "archivo.js";
    const winChecks = [
      ["winLong ruta corta sin prefijo", winLong("D:\\a\\b", "win32") === "D:\\a\\b"],
      ["winLong quita prefijo en ruta corta", winLong("\\\\?\\D:\\a\\b", "win32") === "D:\\a\\b"],
      ["winLong ruta larga con prefijo", winLong(longWin, "win32") === "\\\\?\\" + longWin],
      ["winLong UNC larga con prefijo UNC", winLong(longUnc, "win32") === "\\\\?\\UNC\\servidor\\compartido\\" + "carpeta\\".repeat(30) + "archivo.js"],
      ["stripWinLong disco", stripWinLong("\\\\?\\D:\\a\\b") === "D:\\a\\b"],
      ["stripWinLong UNC", stripWinLong("\\\\?\\UNC\\servidor\\share\\x") === "\\\\servidor\\share\\x"],
      ["realpathSafe quita prefijo (sin EISDIR D:)", realpathSafe("\\\\?\\" + reactDir) === stripWinLong(fs.realpathSync(reactDir))],
      ["lstatOrNull quita prefijo", !!lstatOrNull("\\\\?\\" + standalone)],
      ["readdirSafe quita prefijo", readdirSafe("\\\\?\\" + standalone).includes("node_modules")],
    ];
    const checks = [...winChecks,
      ["react materializado real", read("node_modules/react/index.js").includes("react")],
      ["next materializado real", read("node_modules/next/dist/server.js").includes("next")],
      ["styled-jsx subido por hoist", read("node_modules/styled-jsx/index.js").includes("styled")],
      ["server.js presente", read("apps/web/server.js").includes("server")],
      [".bun no copiado", !lstatOrNull(path.join(out, "node_modules", ".bun"))],
      ["cero enlaces restantes", left === 0],
      ["origen intacto tras copiar", fs.existsSync(path.join(reactDir, "index.js"))],
    ];
    for (const [name, ok] of checks) {
      console.log(`${ok ? "OK " : "MAL"} ${name}`);
      if (!ok) throw new Error(`self-test: ${name}`);
    }
    console.log(`self-test OK (hoist=${hoisted}, enlaces=${links}, ${countFiles(out).n} archivos)`);
  } finally {
    removePath(base);
  }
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
  run("git", ["-c", "core.autocrlf=false", "checkout", "--quiet", "FETCH_HEAD"], BUILD_DIR);

  // 2) Parche DuoFrame (80 archivos: quita auth/DB/blog/nube, suma dúo).
  run("git", ["apply", "--ignore-whitespace", PATCH], BUILD_DIR);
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
  // robustCopy dereferencia junctions de Bun a archivos reales sin cpSync
  // (cpSync+dereference da EPERM stat sobre junctions en Windows, run 53).
  // El almacén .bun de Bun no se copia: los enlaces que apuntan ahí se
  // convierten abajo en copias reales desde la carpeta de build.
  const bunStore = path.join(standalone, "node_modules", ".bun");
  robustCopy(standalone, OUT, {
    filter: (src) => path.resolve(src) !== bunStore,
  });
  robustCopy(path.join(BUILD_DIR, "apps", "web", ".next", "static"),
    path.join(OUT, "apps", "web", ".next", "static"));
  robustCopy(path.join(BUILD_DIR, "apps", "web", "public"),
    path.join(OUT, "apps", "web", "public"));
  robustCopy(path.join(BUILD_DIR, "LICENSE-OPENCUT-MIT"),
    path.join(OUT, "LICENSE-OPENCUT-MIT"));
  robustCopy(path.join(BUILD_DIR, "DUOFRAME.md"), path.join(OUT, "DUOFRAME.md"));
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

if (process.argv.includes("--self-test")) {
  try { selfTest(); } catch (e) { console.error(`ERROR self-test: ${e.message}`); process.exit(1); }
} else main().catch((e) => {
  console.error(`\nERROR construyendo el editor: ${e.message}`);
  process.exit(1);
});
