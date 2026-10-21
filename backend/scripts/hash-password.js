// Genera el hash bcrypt de una clave para ADMIN_PASSWORD_HASH (ver backend/src/services/auth.service.js).
// Uso: docker compose exec backend node scripts/hash-password.js
//   o: node backend/scripts/hash-password.js   (requiere `npm install` en backend/)
// Pide la clave sin mostrarla, para que no quede en el historial de la terminal
// (funciona igual en PowerShell y bash).
const bcrypt = require('bcryptjs');
const { MIN, MAX, normalizar, validarClave } = require('../src/services/password-policy');

// Entrada por pipe (sin terminal interactiva): se lee completa una sola vez y
// cada pregunta toma la linea siguiente (si falta, repite la primera).
let lineasPipe = null;
function leerPipe() {
  if (!lineasPipe) {
    lineasPipe = new Promise((resolve) => {
      let datos = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (c) => { datos += c; });
      process.stdin.on('end', () => resolve(datos.split(/\r?\n/)));
    });
  }
  return lineasPipe;
}
let preguntaPipe = 0;

function pedirClave(pregunta) {
  return new Promise((resolve) => {
    const { stdin, stderr } = process;
    stderr.write(pregunta);
    if (!stdin.isTTY) {
      const n = preguntaPipe++;
      leerPipe().then((lineas) => { stderr.write('\n'); resolve(lineas[n] || lineas[0]); });
      return;
    }
    let clave = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', function onData(teclas) {
      for (const c of teclas) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          stderr.write('\n');
          return resolve(clave);
        }
        if (c === '\u0003') { stderr.write('\n'); process.exit(130); } // Ctrl+C
        if (c === '\u007f' || c === '\b') clave = clave.slice(0, -1);
        else clave += c;
      }
    });
  });
}

async function main() {
  // Misma politica que el mantenedor (password-policy.js), salvo el chequeo
  // contra nombre/correo/RUT, que aqui no se conocen.
  const clave = await pedirClave(`Clave (entre ${MIN} y ${MAX} caracteres; una frase de varias palabras sirve): `);
  const error = validarClave(clave);
  if (error) {
    console.error(error);
    process.exit(1);
  }
  if ((await pedirClave('Repite la clave: ')) !== clave) {
    console.error('Las claves no coinciden.');
    process.exit(1);
  }

  console.log(await bcrypt.hash(normalizar(clave), 10));
  console.error("En el .env va entre comillas simples (el hash tiene '$'): ADMIN_PASSWORD_HASH='<hash>'");
}

main();
