// Genera una entrada para AUTH_USERS (ver backend/auth.js).
// Uso: node backend/scripts/hash-password.js <usuario>
//   o: docker compose exec backend node scripts/hash-password.js <usuario>
// Pide la clave sin mostrarla, para que no quede en el historial de la terminal
// (funciona igual en PowerShell y bash).
const { hashClave } = require('../auth');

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
  const usuario = process.argv[2];
  if (!usuario || /[:,]/.test(usuario)) {
    console.error('Uso: node backend/scripts/hash-password.js <usuario>   (el usuario no puede tener ":" ni ",")');
    process.exit(1);
  }

  const clave = await pedirClave('Clave (mínimo 10 caracteres): ');
  if (clave.length < 10) {
    console.error('La clave debe tener al menos 10 caracteres.');
    process.exit(1);
  }
  if ((await pedirClave('Repite la clave: ')) !== clave) {
    console.error('Las claves no coinciden.');
    process.exit(1);
  }

  const { salt, hash } = await hashClave(clave);
  console.log(`${usuario.toLowerCase()}:${salt.toString('hex')}:${hash.toString('hex')}`);
}

main();
