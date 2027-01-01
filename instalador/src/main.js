/* DuoFrame Studio EXE 0.7.7: app empaquetada local (offline). Solo el celular usa duoframeapp.com para QR/WebRTC. Auto-update electron-updater GitHub Releases. */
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
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/duoframeapp\.com\//.test(url)) return { action: "allow" };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  return win;
}

function setupAutoUpdate(win) {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require("electron-updater");
    // 0.9.6: todo en segundo plano, sin dialogos. Descarga sola y, cuando
    // el renderer confirma que guardo proyecto+estado (y no esta grabando
    // ni exportando), instala en silencio y reabre: solo parpadea la pantalla.
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    let pendingVersion = null, ackTimer = null, retryTimer = null;
    const send = (ch, data) => { if (!win.isDestroyed()) win.webContents.send(ch, data); };
    function install() {
      clearTimeout(ackTimer); clearTimeout(retryTimer);
      autoUpdater.quitAndInstall(true, true); // silencioso + reabrir sola
    }
    function askRendererToSave() {
      if (!pendingVersion) return;
      send("duoframe:before-update", pendingVersion);
      clearTimeout(ackTimer);
      ackTimer = setTimeout(install, 4000); // el autosave continuo ya guardo
    }
    ipcMain.on("duoframe:update-ack", (_e, res) => {
      if (!pendingVersion) return;
      if (res && res.ok) install();
      else { // grabando/exportando: esperar y reintentar, nunca cortar
        clearTimeout(ackTimer); clearTimeout(retryTimer);
        retryTimer = setTimeout(askRendererToSave, 30000);
      }
    });
    autoUpdater.on("update-available", () => send("duoframe:update-status", "downloading"));
    autoUpdater.on("update-downloaded", (info) => {
      pendingVersion = info.version;
      send("duoframe:update-status", "downloaded");
      askRendererToSave();
    });
    autoUpdater.on("error", (e) => console.error("update", e && e.message));
    autoUpdater.checkForUpdates().catch(() => {}); // al iniciar, en silencio
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60 * 1000);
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
