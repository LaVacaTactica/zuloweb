/**
 * Zulo Awards · puente entre la web y Google Drive.
 * Pega este archivo entero en el editor de Apps Script (sustituye al anterior)
 * y publica una nueva versión de la implementación existente.
 */
const ROOT_FOLDER_ID = '1O76sINroVFYDOorAWeHrXdHlUtsNcdxI';
const APP_KEY = 'prueba';

// Copias de seguridad de la base de datos (carpeta "copias" dentro de la carpeta de la web)
const BACKUP_FOLDER = 'copias';
const BACKUP_EVERY_MINUTES = 60;   // como mucho una copia por hora
const BACKUP_KEEP_DAYS = 60;       // se borran las de más de 60 días…
const BACKUP_KEEP_MIN = 20;        // …pero siempre quedan al menos las 20 últimas

// Webs desde las que se permite la subida directa de archivos grandes.
const ALLOWED_ORIGINS = ['https://lavacatactica.github.io'];

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getSubfolder(parent, targetName) {
  const folders = parent.getFolders();
  while (folders.hasNext()) {
    const folder = folders.next();
    if (folder.getName().trim().toLowerCase() === targetName.toLowerCase()) return folder;
  }
  return parent.createFolder(targetName);
}

function readFolderFiles(folder, label) {
  const list = [];
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getName() === 'zuloweb_db.json') continue;
    list.push({
      id: f.getId(),
      name: f.getName(),
      mimeType: f.getMimeType(),
      size: f.getSize(),
      subfolder: label,
      updated: f.getLastUpdated().getTime()
    });
  }
  return list;
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.key !== APP_KEY) return json({ error: 'No autorizado' });

  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const fotosList = readFolderFiles(getSubfolder(root, 'fotos'), 'fotos');
  const archivosList = readFolderFiles(getSubfolder(root, 'archivos'), 'archivos');
  let db = null;
  const dbFiles = root.getFilesByName('zuloweb_db.json');
  if (dbFiles.hasNext()) {
    try { db = JSON.parse(dbFiles.next().getBlob().getDataAsString()); } catch (err) {}
  }
  return json({ fotos: fotosList, archivos: archivosList, files: [].concat(fotosList, archivosList), db: db });
}

function doPost(e) {
  let data = {};
  try { data = JSON.parse(e.postData.contents); } catch (err) {}
  if (data.key !== APP_KEY) return json({ error: 'No autorizado' });

  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);

  if (data.action === 'save_db') {
    const existing = root.getFilesByName('zuloweb_db.json');
    if (existing.hasNext()) {
      const dbFile = existing.next();
      const current = dbFile.getBlob().getDataAsString();
      const problem = looksDestructive(current, data.db);
      if (problem) {
        guardarCopia(root, current, 'bloqueado');
        return json({ error: 'Cambio bloqueado: ' + problem });
      }
      copiaSiToca(root, current);
      dbFile.setContent(JSON.stringify(data.db));
    } else {
      root.createFile('zuloweb_db.json', JSON.stringify(data.db), MimeType.PLAIN_TEXT);
    }
    return json({ ok: true });
  }

  if (data.action === 'start_upload') {
    try { return json(startUpload(root, data)); }
    catch (err) { return json({ error: 'el script falló: ' + err.message }); }
  }
  if (data.action === 'finalize_upload') return json(finalizeUpload(root, data));

  // Subida clásica (archivos pequeños): el archivo llega en base64.
  const targetFolderName = (data.subfolder === 'archivos' || data.folder === 'archivos') ? 'archivos' : 'fotos';
  const targetFolder = getSubfolder(root, targetFolderName);
  const blob = Utilities.newBlob(Utilities.base64Decode(data.base64), data.mimeType, data.filename);
  const file = targetFolder.createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
  return json({ id: file.getId(), name: file.getName(), subfolder: targetFolderName });
}

/**
 * Abre una sesión de subida en Drive para UN archivo, dentro de fotos/ o archivos/,
 * y devuelve solo su URL. El token de la cuenta nunca sale del script.
 */
function startUpload(root, data) {
  const folderName = data.subfolder === 'fotos' ? 'fotos' : 'archivos';
  const folder = getSubfolder(root, folderName);
  const size = Number(data.size);
  if (!size || size < 0) return { error: 'Tamaño no válido' };

  const mime = String(data.mimeType || 'application/octet-stream');
  const headers = {
    Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
    'X-Upload-Content-Type': mime,
    'X-Upload-Content-Length': String(size)
  };
  if (ALLOWED_ORIGINS.indexOf(data.origin) !== -1) headers.Origin = data.origin;

  const res = UrlFetchApp.fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id&supportsAllDrives=true',
    {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      headers: headers,
      payload: JSON.stringify({
        name: String(data.filename || 'archivo').slice(0, 200),
        mimeType: mime,
        parents: [folder.getId()]
      }),
      muteHttpExceptions: true
    }
  );
  if (res.getResponseCode() !== 200) {
    return { error: 'Drive rechazó la subida (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 200) };
  }
  const h = res.getAllHeaders();
  const url = h.Location || h.location;
  return url ? { uploadUrl: url } : { error: 'Drive no devolvió la URL de subida' };
}

/** Tras una subida directa: deja el archivo visible con enlace (para las miniaturas). */
function finalizeUpload(root, data) {
  try {
    const file = DriveApp.getFileById(String(data.id));
    const allowed = [getSubfolder(root, 'fotos').getId(), getSubfolder(root, 'archivos').getId()];
    const parents = file.getParents();
    let inside = false;
    while (parents.hasNext()) if (allowed.indexOf(parents.next().getId()) !== -1) inside = true;
    if (!inside) return { error: 'Archivo fuera de la carpeta de la web' };
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return { ok: true };
  } catch (err) {
    return { error: 'No encontrado' };
  }
}

/**
 * Ejecuta esta función UNA VEZ desde el editor (elígela arriba y pulsa ▶ Ejecutar)
 * para que Google te pida los permisos nuevos. Sin esto, la subida directa falla.
 */
function autorizar() {
  DriveApp.getFolderById(ROOT_FOLDER_ID).getName();
  UrlFetchApp.fetch('https://www.googleapis.com/discovery/v1/apis/drive/v3/rest', { muteHttpExceptions: true });
  Logger.log('Permisos concedidos. Ya puedes publicar una nueva versión.');
}


/* =====================================================================
   COPIAS DE SEGURIDAD
   Antes de guardar cambios, si la última copia tiene más de una hora,
   se guarda el estado anterior en la carpeta "copias".
   ===================================================================== */

function getBackupFolder(root) {
  return getSubfolder(root, BACKUP_FOLDER);
}

function guardarCopia(root, content, etiqueta) {
  const stamp = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd_HH-mm-ss');
  const name = 'zuloweb_db_' + stamp + (etiqueta ? '_' + etiqueta : '') + '.json';
  getBackupFolder(root).createFile(name, content, MimeType.PLAIN_TEXT);
  limpiarCopias(root);
  return name;
}

function copiaSiToca(root, content) {
  const files = listarCopias(root);
  const last = files.length ? files[0].getDateCreated().getTime() : 0;
  if (Date.now() - last >= BACKUP_EVERY_MINUTES * 60 * 1000) guardarCopia(root, content);
}

/** Copias ordenadas de la más nueva a la más antigua. */
function listarCopias(root) {
  const out = [];
  const it = getBackupFolder(root).getFiles();
  while (it.hasNext()) out.push(it.next());
  out.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  return out;
}

function limpiarCopias(root) {
  const limit = Date.now() - BACKUP_KEEP_DAYS * 24 * 60 * 60 * 1000;
  listarCopias(root).forEach(function (f, i) {
    if (i >= BACKUP_KEEP_MIN && f.getDateCreated().getTime() < limit) f.setTrashed(true);
  });
}

/**
 * Freno de emergencia: la web nunca borra metadatos (solo los marca como borrados),
 * así que un guardado que vacía usuarios o pierde gran parte de los datos es un error
 * o alguien con malas intenciones. Se rechaza y se guarda una copia por si acaso.
 */
function looksDestructive(currentText, next) {
  let cur;
  try { cur = JSON.parse(currentText); } catch (e) { return null; }
  if (!cur) return null;
  if (!next || typeof next !== 'object') return 'base de datos vacía';
  const curUsers = (cur.users || []).length, nextUsers = (next.users || []).length;
  if (curUsers >= 2 && nextUsers === 0) return 'se borrarían todos los usuarios';
  const curKeys = Object.keys(cur.pinMetadataMap || {}).length;
  const nextKeys = Object.keys(next.pinMetadataMap || {}).length;
  if (curKeys >= 10 && nextKeys < curKeys * 0.5) return 'se perderían ' + (curKeys - nextKeys) + ' de ' + curKeys + ' datos de fotos';
  return null;
}

/** Ejecuta esto una vez desde el editor para crear la primera copia y comprobar que funciona. */
function hacerCopiaAhora() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const it = root.getFilesByName('zuloweb_db.json');
  if (!it.hasNext()) { Logger.log('No hay base de datos todavía.'); return; }
  const name = guardarCopia(root, it.next().getBlob().getDataAsString(), 'manual');
  Logger.log('Copia creada: ' + name + ' (carpeta "' + BACKUP_FOLDER + '")');
}

/**
 * RESTAURAR: escribe entre las comillas el nombre del archivo de copia que quieres recuperar
 * (está en la carpeta "copias" de Drive), elige esta función arriba y pulsa ▶ Ejecutar.
 * Si lo dejas vacío, se restaura la copia más reciente. Antes se guarda una copia del estado actual.
 */
const COPIA_A_RESTAURAR = '';

function restaurarCopia() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const copias = listarCopias(root);
  const elegida = COPIA_A_RESTAURAR
    ? copias.filter(function (f) { return f.getName() === COPIA_A_RESTAURAR; })[0]
    : copias.filter(function (f) { return f.getName().indexOf('_antes-de-restaurar') === -1; })[0];
  if (!elegida) { Logger.log('No encuentro esa copia.'); return; }

  const contenido = elegida.getBlob().getDataAsString();
  JSON.parse(contenido); // comprueba que es válida antes de tocar nada

  const it = root.getFilesByName('zuloweb_db.json');
  if (it.hasNext()) {
    const dbFile = it.next();
    guardarCopia(root, dbFile.getBlob().getDataAsString(), 'antes-de-restaurar');
    dbFile.setContent(contenido);
  } else {
    root.createFile('zuloweb_db.json', contenido, MimeType.PLAIN_TEXT);
  }
  Logger.log('Restaurada: ' + elegida.getName() + '. Pide a todos que recarguen la web.');
}
