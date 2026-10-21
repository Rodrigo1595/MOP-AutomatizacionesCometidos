// Autorizacion por rol: envuelve un handler y responde 403 si el rol de la
// sesion (ctx.sesion, ya verificada contra la BD) no esta en `permitidos`.
const auth = require('../services/auth.service');
const { json } = require('../http/respuesta');

function soloRoles(permitidos, mensaje, handler) {
  return (req, res, ctx) => {
    if (!auth.tieneRol(ctx.sesion, ...permitidos)) {
      req.resume();
      return json(res, 403, { error: mensaje });
    }
    return handler(req, res, ctx);
  };
}

module.exports = { soloRoles };
