# DuoFrame Studio v1.4.1

Una toma. Dos formatos. Listo para publicar.

App para creadores: el celular entra a la PC como cámara trasera (tipo
VDO.Ninja, por QR), graba en una sola toma video vertical 9:16 y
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
