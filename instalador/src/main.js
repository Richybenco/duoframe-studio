/* DuoFrame Studio EXE 0.5.0: app empaquetada local (offline). Solo el celular usa duoframeapp.com para QR/WebRTC. Auto-update electron-updater GitHub Releases. */
const { app, BrowserWindow, shell, session, dialog, Menu } = require("electron");
const path = require("path");
const fs = require("fs");

const APP_FILE = path.join(__dirname, "..", "app", "app.html"); // bundled local, offline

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
    title: "DuoFrame Studio",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  win.loadFile(APP_FILE);
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return;
    dialog.showMessageBox(win, {
      type: "warning", title: "DuoFrame Studio",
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
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on("update-downloaded", (info) => {
      dialog.showMessageBox(win, {
        type: "info", title: "Actualización lista",
        message: "DuoFrame Studio " + info.version + " ya se descargó. ¿Reiniciar ahora para aplicarla?",
        buttons: ["Reiniciar ahora", "Al cerrar la app"],
      }).then((r) => { if (r.response === 0) autoUpdater.quitAndInstall(); });
    });
    autoUpdater.on("error", () => {});
    autoUpdater.checkForUpdates();
    setInterval(() => autoUpdater.checkForUpdates(), 4 * 60 * 60 * 1000);
  } catch (e) {}
}

app.whenReady().then(() => {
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
