/* Puente seguro: la app web detecta que está instalada sin acceso a Node. */
const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("duoFrameDesktop", {
  instalado: true,
  plataforma: process.platform,
  version: process.env.npm_package_version || "0.5.0",
});
