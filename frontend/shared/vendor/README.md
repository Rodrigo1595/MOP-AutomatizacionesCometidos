# Librerías de terceros servidas desde el propio sitio

| Archivo | Versión | Origen | SHA-256 | Licencia |
|---|---|---|---|---|
| `xlsx.full.min.js` (SheetJS) | 0.20.3 | https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js | `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41` | Apache-2.0 |
| `qrcode-generator.js` (Kazuhiko Arase) | 1.4.4 | https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js | `18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780` | MIT |

SheetJS se sirve desde aquí y no desde cdnjs/npm porque esas fuentes se quedaron en la 0.18.5,
que tiene CVE-2023-30533 (prototype pollution al leer un archivo manipulado) y CVE-2024-22363 (ReDoS).
Las versiones corregidas (≥ 0.20.2) solo se publican en cdn.sheetjs.com.

Para actualizar: bajar la nueva versión desde cdn.sheetjs.com, reemplazar el archivo y actualizar
esta tabla (`sha256sum xlsx.full.min.js`).

`qrcode-generator` dibuja el QR del MFA (la URI `otpauth://` con el secreto TOTP) **en el navegador**: el secreto
nunca se manda a un servicio externo de QR. Se usa `createDataURL()` (imagen GIF en un `<img>`), no HTML/SVG
insertado. Sin dependencias, sin llamadas de red ni `eval` (revisado al agregarlo, 2026-11-16).
