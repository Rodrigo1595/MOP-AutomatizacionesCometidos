/**
 * Sesión del frontend. El backend valida correo/clave en POST /api/login y
 * entrega un token que se manda en `Authorization: Bearer` a todo /api/*.
 * La protección real está en el backend: sin token válido no hay datos.
 *
 * Se carga SIN defer en el <head> de cada página, para redirigir al login
 * antes de pintar nada si no hay sesión. La página de login lo carga con el
 * atributo data-login-page (no redirige, solo usa apiBase()). Las páginas públicas
 * (el enlace del correo para definir la clave) usan data-public-page: nunca redirigen,
 * aunque haya una sesión abierta.
 *
 * El token vive en sessionStorage: se borra al cerrar el navegador.
 *
 * Ambiente (solo Administrador): "produccion" (sistemas reales) o "qa" (sistemas
 * simulados de legacy-mocks). Lo elige el switch de abajo a la izquierda, vale solo
 * para esta sesión y se manda en el header X-Ambiente. El backend lo ignora para
 * cualquier otro rol.
 */
const AUTH_TOKEN_KEY = "mop_token";
const AUTH_USER_KEY = "mop_user";
const AUTH_ROLE_KEY = "mop_rol";
const AUTH_AMBIENTE_KEY = "mop_ambiente";
const AUTH_IS_LOGIN_PAGE = document.currentScript.hasAttribute("data-login-page");
const AUTH_IS_PUBLIC_PAGE = document.currentScript.hasAttribute("data-public-page");
// Las features viven todas en features/<feature>/, el login en la raíz.
const AUTH_LOGIN_URL = AUTH_IS_LOGIN_PAGE ? "index.html" : "../../index.html";
const AUTH_HOME_URL = "features/home/home.html";
// El rol Consulta solo tiene "Mis cometidos" (y "Mi cuenta"): entra ahí y cualquier
// otra página lo devuelve ahí. Es comodidad de navegación; el backend igual le niega los datos.
const AUTH_CONSULTA_URL = "features/cometidos/index.html";

// Local: backend en :3000. Producción: api.<dominio> (app.<dominio> -> api.<dominio>).
function apiBase() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return "http://localhost:3000";
  }
  return `${location.protocol}//${location.hostname.replace(/^app\./, "api.")}`;
}

function storageGet(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

// Token presente y no expirado. La firma solo la puede verificar el backend;
// esto es para no mostrar páginas con una sesión ya vencida.
function sessionToken() {
  const token = storageGet(AUTH_TOKEN_KEY);
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.exp * 1000 > Date.now() ? token : null;
  } catch {
    return null;
  }
}

function sessionUser() {
  return storageGet(AUTH_USER_KEY) || "Usuario";
}

// Solo para mostrar u ocultar opciones del menú: el backend valida el rol en cada request.
function sessionRole() {
  return storageGet(AUTH_ROLE_KEY) || "";
}

// "qa" solo si es Administrador y lo eligió en esta sesión; si no, "produccion".
function sessionAmbiente() {
  return sessionRole() === "Administrador" && storageGet(AUTH_AMBIENTE_KEY) === "qa" ? "qa" : "produccion";
}

function setSessionAmbiente(ambiente) {
  try {
    if (ambiente === "qa") sessionStorage.setItem(AUTH_AMBIENTE_KEY, "qa");
    else sessionStorage.removeItem(AUTH_AMBIENTE_KEY);
  } catch { /* storage bloqueado: se queda en produccion */ }
}

// Página de inicio según el rol, relativa a la raíz (la usa el login).
function sessionHomeUrl() {
  return sessionRole() === "Consulta" ? AUTH_CONSULTA_URL : AUTH_HOME_URL;
}

function startSession({ token, usuario, nombre, rol }) {
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);
  sessionStorage.setItem(AUTH_USER_KEY, nombre || usuario);
  sessionStorage.setItem(AUTH_ROLE_KEY, rol || "");
  sessionStorage.removeItem(AUTH_AMBIENTE_KEY); // cada sesión parte en producción
}

function endSession() {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(AUTH_USER_KEY);
    sessionStorage.removeItem(AUTH_ROLE_KEY);
    sessionStorage.removeItem(AUTH_AMBIENTE_KEY);
  } catch { /* storage bloqueado: igual se vuelve al login */ }
  location.replace(AUTH_LOGIN_URL);
}

// fetch() al backend con el token. Un 401 (token vencido o revocado) cierra la sesión.
async function authFetch(path, options = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${sessionToken()}`);
  if (sessionAmbiente() === "qa") headers.set("X-Ambiente", "qa");
  const res = await fetch(`${apiBase()}${path}`, { ...options, headers });
  if (res.status === 401) endSession();
  return res;
}

if (AUTH_IS_PUBLIC_PAGE) {
  // Sin redirecciones.
} else if (AUTH_IS_LOGIN_PAGE) {
  if (sessionToken()) location.replace(sessionHomeUrl());
} else if (!sessionToken()) {
  endSession();
} else if (sessionRole() === "Consulta" && !/\/features\/(cometidos|cuenta)\//.test(location.pathname)) {
  location.replace("../cometidos/index.html");
}
