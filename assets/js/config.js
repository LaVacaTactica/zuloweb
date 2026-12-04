/**
 * Configuración global de ZuloWeb.
 * Es lo único que hay que tocar para apuntar la web a otra carpeta o a otro script de Drive.
 */
window.ZW = window.ZW || {};

ZW.config = Object.freeze({
  /** URL del Google Apps Script desplegado como aplicación web (el "puente" con Drive). */
  bridgeUrl: 'https://script.google.com/macros/s/AKfycbzrEiqEhKhcWJjKp7rk850SQYSIjlmiLtgMyjxIncHtK4gXo9IngnEpzzb_tHluh-bO/exec',

  /*
   * La clave del grupo NO está aquí: cada persona la escribe una vez al entrar y se guarda
   * solo en su dispositivo. El script la comprueba contra sus propiedades privadas.
   * La carpeta de Drive tampoco: la conoce solo el script.
   */
  groupKeyStorage: 'zuloweb_group_key',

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
  /** Duración máxima de un vídeo en la galería (los largos van al repositorio). */
  galleryVideoMaxSeconds: 180,
});
