/* DuoFrame Studio EXE 0.10.1: app empaquetada local (offline). Solo el celular usa duoframeapp.com para QR/WebRTC. Auto-update electron-updater GitHub Releases. */
const { app, BrowserWindow, shell, session, dialog, Menu, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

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
    // 0.10.1: freno anti-ciclo. La app se abria y se cerraba sola porque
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

app.whenReady().then(() => {
  if (!gotLock) return;
  Menu.setApplicationMenu(null); // menus DuoFrame en espanol dentro de la app, sin File/Edit duplicado
  appDataDir();
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(["media", "mediaKeySystem", "fullscreen", "clipboard-sanitized-write"].includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ["media", "fullscreen"].includes(permission));
  const win = createWindow();
  setupAutoUpdate(win);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
