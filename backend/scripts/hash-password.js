// Genera una entrada para AUTH_USERS (ver backend/auth.js).
// Uso: node scripts/hash-password.js <usuario> <clave>
//   o: docker compose exec backend node scripts/hash-password.js <usuario> <clave>
const { hashClave } = require('../auth');

const [usuario, clave] = process.argv.slice(2);
if (!usuario || !clave || /[:,]/.test(usuario)) {
  console.error('Uso: node scripts/hash-password.js <usuario> <clave>   (el usuario no puede tener ":" ni ",")');
  process.exit(1);
}
if (clave.length < 10) {
  console.error('La clave debe tener al menos 10 caracteres.');
  process.exit(1);
}

hashClave(clave).then(({ salt, hash }) => {
  console.log(`${usuario.toLowerCase()}:${salt.toString('hex')}:${hash.toString('hex')}`);
});
