/* Puente seguro: version real del instalador (app.getVersion via argumento), nunca un fallback viejo. */
const { contextBridge, ipcRenderer } = require("electron");
const arg = (process.argv || []).find((a) => a.startsWith("--duoframe-version="));
contextBridge.exposeInMainWorld("duoFrameDesktop", {
  instalado: true,
  plataforma: process.platform,
  version: arg ? arg.split("=")[1] : "0.10.17",
  // 0.10.17: el main avisa antes de instalar; el renderer guarda todo y
  // responde ok (o busy si graba/exporta y la actualizacion espera).
  onBeforeUpdate: (handler) => {
    ipcRenderer.on("duoframe:before-update", async (_e, version) => {
      let res = { ok: true };
      try { res = (await handler(version)) || { ok: true }; }
      catch (err) { res = { ok: true }; } // autosave continuo ya guardo
      ipcRenderer.send("duoframe:update-ack", res);
    });
  },
  onUpdateStatus: (handler) => {
    ipcRenderer.on("duoframe:update-status", (_e, s) => handler(s));
  },
  // 0.10.17 IA Pro: sin agregar llave desde el programa; solo se pide
  // la generacion (guion/publicacion y miniatura) al proceso principal.
  aiRequest: (req) => ipcRenderer.invoke("duoframe:ai-request", req),
  // 0.10.17: abre el editor nuevo incluido en el programa (servidor local).
  openEditor: () => ipcRenderer.invoke("duoframe:open-editor"),
});
