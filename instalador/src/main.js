/* DuoFrame Studio EXE 0.10.22: app empaquetada local (offline). Solo el celular usa duoframeapp.com para QR/WebRTC. Auto-update electron-updater GitHub Releases. */
const { app, BrowserWindow, shell, session, dialog, Menu, ipcMain, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const net = require("net");
const { spawn } = require("child_process");

const APP_FILE = path.join(__dirname, "..", "app", "app.html"); // bundled local, offline
const VERSION = app.getVersion();
// Una sola instancia: abrir el acceso directo nunca deja viva una ventana vieja (0.6.8) junto a la nueva.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

function appDataDir() {
  const dir = path.join(app.getPath("userData"), "DuoFrameStudio");
  for (const sub of ["modelos-ia", "cache", "proyectos", "exportaciones"]) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  return dir;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: "#0b0f14",
    title: "DuoFrame Studio " + VERSION,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
      additionalArguments: ["--duoframe-version=" + VERSION],
    },
  });
  session.defaultSession.clearCache().catch(()=>{}).finally(()=>win.loadFile(APP_FILE,{query:{v:VERSION}}));
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return;
    dialog.showMessageBox(win, {
      type: "warning", title: "DuoFrame Studio " + VERSION,
    autoHideMenuBar: true,
      message: "No pude cargar DuoFrame local.",
      detail: desc || "", buttons: ["Reintentar", "Cerrar"],
    }).then((r) => (r.response === 0 ? win.loadFile(APP_FILE) : app.quit()));
  });
  let reloads = 0;
  win.webContents.on("render-process-gone", (_e, details) => {
    if (details && details.reason === "clean-exit") return;
    if (reloads < 2 && !win.isDestroyed()) { reloads++; win.loadFile(APP_FILE, { query: { v: VERSION } }); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/duoframeapp\.com\//.test(url)) return { action: "allow" };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  return win;
}

function cmpVer(a, b) {
  const x = String(a).split("."), y = String(b).split(".");
  for (let i = 0; i < 3; i++) { const d = (+x[i] || 0) - (+y[i] || 0); if (d) return d; }
  return 0;
}
function setupAutoUpdate(win) {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require("electron-updater");
    // 0.10.22: freno anti-ciclo. La app se abria y se cerraba sola porque
    // quitAndInstall podia repetirse en cada arranque. Ahora: solo se
    // instala una version MAYOR que la actual, una sola vez por arranque,
    // y si ya se intento esa version y seguimos en la vieja, no se
    // reintenta sola (queda para instalar a mano desde descargar).
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false; // nada de doble instalacion al salir
    const attemptFile = path.join(app.getPath("userData"), "update-attempt.json");
    let lastAttempt = null;
    try { lastAttempt = JSON.parse(fs.readFileSync(attemptFile, "utf8")).version; } catch (e) {}
    let pendingVersion = null, ackTimer = null, retryTimer = null, installing = false;
    const send = (ch, data) => { if (!win.isDestroyed()) win.webContents.send(ch, data); };
    function install() {
      if (installing || !pendingVersion) return;
      if (cmpVer(pendingVersion, VERSION) <= 0) return;
      if (lastAttempt && cmpVer(lastAttempt, pendingVersion) >= 0) return;
      installing = true;
      clearTimeout(ackTimer); clearTimeout(retryTimer);
      try { fs.writeFileSync(attemptFile, JSON.stringify({ version: pendingVersion, at: Date.now() })); } catch (e) {}
      autoUpdater.quitAndInstall(true, true); // silencioso + reabrir sola, una vez
    }
    function askRendererToSave() {
      if (!pendingVersion || installing) return;
      send("duoframe:before-update", pendingVersion);
      clearTimeout(ackTimer);
      ackTimer = setTimeout(install, 4000); // el autosave continuo ya guardo
    }
    ipcMain.on("duoframe:update-ack", (_e, res) => {
      if (!pendingVersion || installing) return;
      if (res && res.ok) install();
      else { // grabando/exportando: esperar y reintentar, nunca cortar
        clearTimeout(ackTimer); clearTimeout(retryTimer);
        retryTimer = setTimeout(askRendererToSave, 30000);
      }
    });
    autoUpdater.on("update-available", () => send("duoframe:update-status", "downloading"));
    autoUpdater.on("update-downloaded", (info) => {
      if (!info || cmpVer(info.version, VERSION) <= 0) return; // misma version: no cerrar
      if (lastAttempt && cmpVer(lastAttempt, info.version) >= 0) return; // ya se intento
      pendingVersion = info.version;
      send("duoframe:update-status", "downloaded");
      askRendererToSave();
    });
    autoUpdater.on("error", (e) => console.error("update", e && e.message));
    // Revisar recien cuando la ventana ya cargo y esta estable, no al abrir.
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 20000);
    });
    setInterval(() => { if (!installing) autoUpdater.checkForUpdates().catch(() => {}); }, 60 * 60 * 1000);
  } catch (e) {}
}


/* 0.10.22 IA Pro sin pantalla de llave: no hay forma de agregar una
   desde el programa. Las llamadas salen desde aqui con la llave ya
   guardada cifrada en la PC del dueno; para clientes vivira en el
   servidor. Sin voz IA de pago: solo texto e imagen. */
function aiKeyFile() { return path.join(app.getPath("userData"), "ai-provider-key.bin"); }
function aiReadKey() {
  try {
    const buf = fs.readFileSync(aiKeyFile());
    if (!safeStorage.isEncryptionAvailable()) return "";
    return safeStorage.decryptString(buf);
  } catch (e) { return ""; }
}
/* 0.10.22: gpt-image-1 fue retirado por OpenAI (23-oct-2026) y
   gpt-image-1.5 / gpt-image-1-mini el 1-dic-2026: pedirlos da
   "The model ... does not exist". Modelo vigente de detalle para
   editar la foto: gpt-image-2.6-sunburst. Respaldos en orden, solo
   si el proveedor dice que el modelo no existe; cualquier otro
   error (saldo, moderación, red) no reintenta ni gasta de más. */
const IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare",
  "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"];
const RETIRED_IMAGE_MODELS = ["gpt-image-1", "gpt-image-1.5",
  "gpt-image-1-mini", "chatgpt-image-latest", "dall-e-2", "dall-e-3"];
function imageModelsFor(cfg, base) {
  const saved = String((cfg && cfg.imageModel) || "").trim();
  const isOpenAI = /api\.openai\.com/i.test(String(base || ""));
  if (saved && !RETIRED_IMAGE_MODELS.includes(saved) &&
      (!isOpenAI || IMAGE_MODELS.includes(saved)))
    return [saved, ...IMAGE_MODELS.filter((m) => m !== saved)];
  return IMAGE_MODELS.slice();
}
function isModelMissing(status, j) {
  const err = (j && j.error) || {};
  const msg = String(err.message || "");
  return (status === 400 || status === 404) &&
    (err.code === "model_not_found" || err.type === "model_not_found" ||
     /model[^.]*?(does not exist|not found|unknown|unsupported|unavailable)/i.test(msg) ||
     /does not exist/i.test(msg));
}
function friendlyAiError(e, kind) {
  const msg = String((e && e.message) || e || "").trim();
  if (/model[^.]*?(does not exist|not found)|model_not_found/i.test(msg))
    return "La IA de imagen cambió de modelo y no respondió en este momento. " +
      "No se descontaron créditos. Actualiza DuoFrame y prueba de nuevo; " +
      "mientras, puedes usar Miniatura local gratis.";
  if (/insufficient_quota|quota|billing|balance|saldo|payment/i.test(msg))
    return "La IA Pro no tiene saldo o llegó a su límite de gasto. " +
      "No se descontaron créditos. La IA local sigue gratis en tu PC.";
  if (/rate limit|too many requests|429/i.test(msg))
    return "La IA Pro está recibiendo muchas peticiones. Espera un minuto y " +
      "prueba de nuevo. No se descontaron créditos.";
  if (/moderation|safety|content policy|blocked|rejected/i.test(msg))
    return "La IA no aceptó esa descripción o foto. Prueba con otras palabras " +
      "o otra imagen. No se descontaron créditos.";
  if (/invalid api key|unauthorized|authentication|401/i.test(msg))
    return "La IA Pro todavía no está activada en este equipo. " +
      "No se descontaron créditos. La IA local sigue gratis en tu PC.";
  if (/fetch|network|ECONN|ENOTFOUND|timed out|timeout/i.test(msg))
    return "No pude conectar con la IA Pro. Revisa tu internet y prueba de " +
      "nuevo. No se descontaron créditos.";
  if (kind === "image")
    return "No pude crear la miniatura con IA Pro en este momento. " +
      "No se descontaron créditos. Prueba de nuevo o usa Miniatura local gratis.";
  return msg || "La IA Pro no respondió. No se descontaron créditos.";
}
function setupAiBridge() {
  ipcMain.handle("duoframe:ai-request", async (_e, req) => {
    const key = aiReadKey();
    if (!key) throw new Error("La IA Pro todavia no esta activada en este equipo. La IA local sigue gratis en tu PC.");
    const cfg = (req && req.config) || {};
    const base = String(cfg.base || "https://api.openai.com/v1").replace(/\/+$/, "");
    if (!/^https:\/\//i.test(base)) throw new Error("La direccion del proveedor debe ser https.");
    const headers = { "Content-Type": "application/json", Authorization: "Bearer " + key };
    const kind = req.kind, payload = req.payload || {};
    if (kind === "text") {
      const r = await fetch(base + "/chat/completions", { method: "POST", headers,
        body: JSON.stringify({ model: cfg.textModel || "gpt-4.1-mini",
          messages: payload.messages, temperature: 0.8,
          max_tokens: Math.max(800, Math.min(8000, payload.maxTokens || 3000)),
          response_format: { type: "json_object" } }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(friendlyAiError(
        new Error((j.error && j.error.message) || ("Proveedor respondio " + r.status)), kind));
      return { text: (j.choices && j.choices[0] && j.choices[0].message.content) || "" };
    }
    if (kind === "image") {
      const models = imageModelsFor(cfg, base);
      let lastErr = null;
      for (let mi = 0; mi < models.length; mi++) {
        const model = models[mi];
        let r;
        try {
          if (payload.image && payload.image.base64) {
            // Trabajar sobre la foto adjunta (edición, no desde cero)
            const mime = /^image\/(png|jpeg|webp)$/.test(payload.image.mime || "")
              ? payload.image.mime : "image/png";
            const b64 = String(payload.image.base64);
            if (b64.length > 16000000)
              throw new Error("La foto adjunta es demasiado grande. Adjunta una mas ligera. No se descontaron créditos.");
            const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
            const fd = new FormData();
            fd.append("model", model);
            fd.append("prompt", String(payload.prompt || "").slice(0, 2000));
            fd.append("size", payload.size || "1536x1024");
            fd.append("quality", "medium"); fd.append("n", "1");
            fd.append("image", new Blob([Buffer.from(b64, "base64")], { type: mime }), "foto." + ext);
            r = await fetch(base + "/images/edits", { method: "POST",
              headers: { Authorization: headers.Authorization }, body: fd });
          } else {
            r = await fetch(base + "/images/generations", { method: "POST", headers,
              body: JSON.stringify({ model,
                prompt: String(payload.prompt || "").slice(0, 2000),
                size: payload.size || "1536x1024", quality: "medium", n: 1 }) });
          }
        } catch (e) {
          if (/demasiado grande/.test(e.message)) throw e;
          throw new Error(friendlyAiError(e, kind));
        }
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          lastErr = new Error((j.error && j.error.message) ||
            ("Proveedor respondio " + r.status));
          if (isModelMissing(r.status, j) && mi < models.length - 1) continue;
          throw new Error(friendlyAiError(lastErr, kind));
        }
        const item = (j.data && j.data[0]) || {};
        if (item.b64_json) return { base64: item.b64_json, mime: "image/png", model };
        if (item.url) return { url: item.url, model };
        throw new Error("La IA no entregó imagen. No se descontaron créditos.");
      }
      throw new Error(friendlyAiError(lastErr, kind));
    }
    throw new Error("Tipo de IA no valido.");
  });
}


/* 0.10.22 Editor nuevo (fork OpenCut MIT) dentro del EXE: va como
   extraResources en resources/editor, fuera del asar. Al tocar Editor
   se levanta su servidor local solo en 127.0.0.1 (nada sale a internet)
   y se abre en su ventana. Primero exportar el crudo en Grabar. */
let editorProc = null, editorPort = 0, editorWin = null, editorStarting = null, mainWin = null;
function editorDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "editor")
    : path.join(__dirname, "..", "editor");
}
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}
function waitEditorReady(port, timeoutMs) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (!editorProc || editorProc.exitCode !== null)
        return reject(new Error("El editor se cerro al arrancar."));
      const req = http.get({ host: "127.0.0.1", port, path: "/projects", timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) return resolve();
        retry();
      });
      req.on("error", retry);
      req.on("timeout", () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() - t0 > timeoutMs)
        return reject(new Error("El editor tardo demasiado en abrir. Cierra DuoFrame, abrelo de nuevo y toca Editor otra vez."));
      setTimeout(tick, 350);
    };
    tick();
  });
}
async function startEditorServer() {
  if (editorProc && editorProc.exitCode === null && editorPort) return editorPort;
  if (editorStarting) return editorStarting;
  editorStarting = (async () => {
    const webDir = path.join(editorDir(), "apps", "web");
    const serverJs = path.join(webDir, "server.js");
    if (!fs.existsSync(serverJs))
      throw new Error("Esta instalacion no trae el editor nuevo. Descarga de nuevo DuoFrame desde duoframeapp.com/descargar.html.");
    editorPort = await freePort();
    let errTail = "";
    editorProc = spawn(process.execPath, [serverJs], {
      cwd: webDir,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1",
             PORT: String(editorPort), HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    editorProc.stdout.on("data", () => {});
    editorProc.stderr.on("data", (d) => { errTail = (errTail + d).slice(-800); });
    editorProc.on("exit", () => { editorProc = null; editorPort = 0; });
    try { await waitEditorReady(editorPort, 45000); }
    catch (e) {
      try { if (editorProc) editorProc.kill(); } catch (_) {}
      editorProc = null; editorPort = 0;
      throw new Error(e.message + (errTail ? " (" + errTail.trim().split("\n").pop() + ")" : ""));
    }
    return editorPort;
  })();
  try { return await editorStarting; }
  finally { editorStarting = null; }
}
function setupEditorBridge() {
  ipcMain.handle("duoframe:open-editor", async (_event, payload) => {
    const port = await startEditorServer();
    const url = "http://127.0.0.1:" + port + "/projects";
    const sendImport = () => {
      if (payload && payload.sourceId && editorWin && !editorWin.isDestroyed()) {
        editorWin.webContents.send("duoframe:import-project", payload);
      }
    };
    if (editorWin && !editorWin.isDestroyed()) {
      if (editorWin.isMinimized()) editorWin.restore();
      editorWin.show();
      editorWin.focus();
      sendImport();
      return { ok: true, url, project: payload ? payload.sourceId : null };
    }
    editorWin = new BrowserWindow({
      width: 1440, height: 900, minWidth: 1024, minHeight: 640,
      backgroundColor: "#101015",
      title: "DuoFrame Studio — Editor " + VERSION,
      autoHideMenuBar: true,
      icon: path.join(__dirname, "..", "build", "icon.png"),
      webPreferences: {
        contextIsolation: true, nodeIntegration: false,
        preload: path.join(__dirname, "preload.js"),
        additionalArguments: ["--duoframe-version=" + VERSION],
      },
    });
    editorWin.on("closed", () => { editorWin = null; });
    editorWin.webContents.setWindowOpenHandler(({ url: u }) => {
      if (u.startsWith("http://127.0.0.1:" + port)) return { action: "allow" };
      if (/^https?:/.test(u)) shell.openExternal(u);
      return { action: "deny" };
    });
    await editorWin.loadURL(url);
    // La ventana ya cargó y el puente del editor está escuchando:
    // se le manda el proyecto de Inicio con su clip para abrirlo ahí.
    sendImport();
    return { ok: true, url, project: payload ? payload.sourceId : null };
  });
  ipcMain.handle("duoframe:back-to-home", async () => {
    if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.show(); mainWin.focus();
    }
    if (editorWin && !editorWin.isDestroyed()) editorWin.close();
    return { ok: true };
  });
  app.on("before-quit", () => {
    try { if (editorProc) editorProc.kill(); } catch (e) {}
    editorProc = null;
  });
}

app.whenReady().then(() => {
  if (!gotLock) return;
  Menu.setApplicationMenu(null); // menus DuoFrame en espanol dentro de la app, sin File/Edit duplicado
  appDataDir();
  setupAiBridge();
  setupEditorBridge();
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(["media", "mediaKeySystem", "fullscreen", "clipboard-sanitized-write"].includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ["media", "fullscreen"].includes(permission));
  const win = createWindow();
  mainWin = win;
  setupAutoUpdate(win);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
