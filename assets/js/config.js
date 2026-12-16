/**
 * Configuración global de ZuloWeb.
 * Es lo único que hay que tocar para apuntar la web a otra carpeta o a otro script de Drive.
 */
window.ZW = window.ZW || {};

ZW.config = Object.freeze({
  /** URL del Google Apps Script desplegado como aplicación web (el "puente" con Drive). */
  bridgeUrl: 'https://script.google.com/macros/s/AKfycbzrEiqEhKhcWJjKp7rk850SQYSIjlmiLtgMyjxIncHtK4gXo9IngnEpzzb_tHluh-bO/exec',

  /*
   * No hay ninguna clave aquí: cada persona entra con su usuario y contraseña, el script
   * los comprueba y le da a su dispositivo un pase personal, que se guarda en esta clave.
   */
  tokenStorage: 'zuloweb_session_token',

  /** Claves de localStorage (se mantienen las de la versión anterior para no perder sesiones). */
  storageKey: 'zuloweb_clean_prod_v3',
  sessionKey: 'zuloweb_active_session_v2',

  /** Entrada reservada dentro de la base de datos donde se guarda el estado del administrador. */
  adminMetaKey: '__zulo_admin_state__',
  adminUsername: 'admin',

  /** Cada cuánto se refresca el contenido desde Drive (ms). */
  syncIntervalMs: 25000,

  /** Intervalo del pase de diapositivas "Modo gala" (ms). */
  slideshowIntervalMs: 6000,

  /** Por encima de este tamaño se intenta la subida directa a Drive (si el script la soporta). */
  directUploadThreshold: 20 * 1024 * 1024,
  // Lo máximo que aguanta la subida clásica por el script (base64, límite ~50 MB de Apps Script).
  bridgeMaxBytes: 35 * 1024 * 1024,
  /*
   * Clave de la API de Google Drive (opcional, pero necesaria para que los vídeos se vean
   * con el reproductor del propio móvil en iPhone/Safari). Solo sirve para leer archivos
   * compartidos con enlace, y en Google Cloud se limita a esta web (lavacatactica.github.io).
   * Sin ella, en iPhone se usa el reproductor de Drive incrustado.
   */
  driveApiKey: 'AIzaSyDJhjz7fnIts6E0fAbTlsH8gDv8vIKZzpc',
  /** Duración máxima de un vídeo en la galería (los largos van al repositorio). */
  galleryVideoMaxSeconds: 180,
});
