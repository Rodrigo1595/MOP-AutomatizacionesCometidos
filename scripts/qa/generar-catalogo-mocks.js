#!/usr/bin/env node
// Genera legacy-mocks/rrhh/catalogo.js desde backend/data/catalogos.json: las
// opciones del RRHH simulado (movilizacion, regiones, atribuciones, TD5) son las
// mismas que acepta la planilla, con el texto exacto que usa el RPA (rrhh*).
//
// Uso: node scripts/qa/generar-catalogo-mocks.js          (escribe el archivo)
//      node scripts/qa/generar-catalogo-mocks.js --check  (falla si esta desactualizado)
const fs = require("fs");
const path = require("path");

const raiz = path.join(__dirname, "..", "..");
const origen = path.join(raiz, "backend", "data", "catalogos.json");
const destino = path.join(raiz, "legacy-mocks", "rrhh", "catalogo.js");

const c = JSON.parse(fs.readFileSync(origen, "utf8"));
const catalogo = {
  movilizacion: c.tiposMovilizacion.map((m) => m.rrhh),
  regionesPrincipal: [...new Set([...c.regiones.map((r) => r.rrhhPrincipal), ...(c.origenesExtra || []).map((o) => o.rrhhPrincipal || o.rrhh || o)])],
  regionesCasilla: c.regiones.map((r) => r.rrhhCasilla),
  atribuciones: c.atribuciones.map((a) => ({ numero: a.numero, descripcion: a.descripcion })),
  td5: c.td5.map((t) => ({ numero: t.numero, descripcion: t.descripcion, anio: t.anio })),
};

const contenido =
  "// GENERADO por scripts/qa/generar-catalogo-mocks.js desde backend/data/catalogos.json. No editar a mano.\n" +
  `window.CATALOGO_RRHH = ${JSON.stringify(catalogo, null, 2)};\n`;

if (process.argv.includes("--check")) {
  // En Windows git puede dejar el archivo con CRLF: se compara sin los \r.
  const actual = fs.existsSync(destino) ? fs.readFileSync(destino, "utf8").replace(/\r\n/g, "\n") : "";
  if (actual !== contenido) {
    console.error("legacy-mocks/rrhh/catalogo.js no corresponde a catalogos.json: corre node scripts/qa/generar-catalogo-mocks.js");
    process.exit(1);
  }
  console.log("catalogo de los mocks al dia");
} else {
  fs.writeFileSync(destino, contenido);
  console.log(`escrito ${path.relative(raiz, destino)}`);
}
