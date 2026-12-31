# DuoFrame Studio 0.5.0 — instalador normal para Windows

La gente **no usa PowerShell ni compila nada**. GitHub Actions compila en Windows y publica el instalador; el usuario solo descarga y abre:

**`DuoFrame-Studio-Setup-0.5.0.exe`**

## Para el usuario
1. Descarga `DuoFrame-Studio-Setup-0.5.0.exe` desde GitHub Releases.
2. Ábrelo y sigue el asistente, como cualquier programa.
3. Se instala en su carpeta, crea acceso directo en escritorio y menú Inicio.
4. Al iniciar revisa actualizaciones, las descarga solo y aplica al reiniciar/cerrar. No hay que desinstalar.

> Sin firma digital todavía, Windows puede decir “Windows protegió tu PC”: pulsa **Más información → Ejecutar de todas formas**.

## Cómo se genera (automático)
Workflow: `.github/workflows/build-windows.yml` en la raíz del repo.

- Manual: GitHub → **Actions → Build DuoFrame Studio Windows → Run workflow** (crear release: sí, etiqueta `v0.5.0`).
- O al publicar una etiqueta `v*`.
- Corre en `windows-latest`, instala Node 20, en `instalador/` hace `npm install` y `npm run dist` (electron-builder NSIS x64).
- Sube artifact `DuoFrame-Studio-Windows-0.5.0` y crea la Release con el `.exe`, `latest.yml` y `.blockmap` (estos dos últimos son para la actualización automática).

## App empaquetada
La app va dentro del EXE (`app/app.html` + `app/assets/`), abre local sin cargar la web. Solo el celular usa internet para QR/WebRTC (`duoframeapp.com/app.html?cam=/receive=CÓDIGO`), porque el teléfono no puede abrir el archivo local de la PC.
