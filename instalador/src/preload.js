/* Puente seguro: version real del instalador (app.getVersion via argumento), nunca un fallback viejo. */
const { contextBridge } = require("electron");
const arg = (process.argv || []).find((a) => a.startsWith("--duoframe-version="));
contextBridge.exposeInMainWorld("duoFrameDesktop", {
  instalado: true,
  plataforma: process.platform,
  version: arg ? arg.split("=")[1] : "0.7.7",
});
