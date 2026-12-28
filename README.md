# DuoFrame Studio v2.1

Una toma. Dos formatos. Listo para publicar.

App para creadores: el celular entra a la PC como cámara trasera (tipo
por QR), graba en una sola toma video vertical 9:16 y
horizontal 16:9, guarda directo en la PC, con teleprompter para guiones
y editor rápido (corte, título, filtros, ajustes, superposición).

## Cómo se usa
1. Abre DuoFrame en la PC (Chrome).
2. Escanea el QR con el celular y toca «Prender cámara trasera».
3. Celular acostado, cámara trasera apuntándote.
4. Elige carpeta de guardado en la PC (opcional).
5. Pega tu guion, prende el teleprompter y graba.
6. Edita corte/título/filtro y exporta en duo.

El video viaja directo del celular a la PC (WebRTC). La conexión se
presenta con PeerJS; ningún video se sube a un servidor.

## Pendiente para vender
- Señalización y TURN propios, cuentas y licencia Pro.
- Subtítulos automáticos y quitar silencios.
- Plantillas, marca de agua en plan gratis, pago en línea.

## v1.1
- Selector de lente 0.5× / 1× / Tele en el celular y desde la PC; arranca en 1×.
- Modo «Fondo borroso»: imagen completa sin recorte ni zoom.

## v1.2
- Aviso «Acuesta el celular en horizontal» en PC y celular si la cámara viene vertical.

## v1.3
- Botón Espejo y pantalla completa junto a GRABAR.
- Filtros como botones bajo la vista previa; se ven en vivo y quedan grabados.
- Selector de audio: micrófono del celular (default), micrófono de la PC o sin audio, con medidor de nivel.

## v1.4
- Todo en una pantalla sin scroll ni desplegables; QR centrado.
- Filtros superpuestos sobre la imagen; botón «Cero» regresa los ajustes.
- Pausar/reanudar la grabación en el mismo archivo para ajustar o cambiar de toma.

## v1.5
- Calidad máxima: cámara pedida en 4K ideal, envío hasta 16 Mbps, guardado 2560×1440 / 1440×2560 en Máxima, badge con resolución y Mbps reales.
- 19 filtros/LUTs (Noir, Vintage, Neón, Atardecer, Bosque, Océano, Rosa, Dorado, Suave, HDR, Retro, Cyber, Película…) con tinte y viñeta.
- Ajustes: brillo, contraste, color, temperatura, tinte, viñeta, sombras, luces, nitidez.
- Título movible con flechas, fondo negro / sin fondo / contorno, 5 tipografías, texto extra y marca.
- Editor post-grabación con pestañas Color/Texto/Editor: subtítulos por líneas o SRT (o desde el guion) con tamaño/posición/estilo, corte, corrección de color, exportar duo o sin cambios.

## v1.6
- Solo cámara del celular (fuera Cámara PC y Demo), instrucciones numeradas en PC y celular, sin mención a terceros.
- Botón ✍ Textos en la barra; los textos ya no se borran al terminar de grabar.
- Al terminar: botón directo a «Poner subtítulos, cortar y exportar»; pestaña renombrada Subtítulos.
- Confirmado en el iPhone 17 Pro Max de Richy: 3840×2160 a 15.6 Mbps llegando a la PC.

## v2.0
- Interfaz blanca minimalista pro; vistas horizontal y vertical separadas lado a lado.
- Botón Rotar (0/90/180/270) para Android que queda rotado en horizontal.
- Modo Podcast switch: invitados por link con nombre, Preview/Program, escenas Solo/Lado a lado/Grande+chico, transiciones Corte/Fundido/Deslizar/Zoom con duración, CUT/AUTO, nombres en pantalla, audio mezclado y grabación duo vertical+horizontal sin OBS.

## v2.1
- Página oficial landing.html minimalista con imágenes, precio US$1.50/mes cobrado anual US$15 y entrada a podcast con código.
- Link monitor (?monitor=CODIGO) para otra PC/iPad: ve el Program y controla switch/escenas; la grabación se guarda en la PC principal.
- Invitados entran desde cualquier lugar con link o código (?guest=CODIGO).
