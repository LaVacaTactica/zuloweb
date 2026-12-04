/**
 * Zulo Awards · puente entre la web y Google Drive.
 * Pega este archivo entero en el editor de Apps Script (sustituye al anterior)
 * y publica una nueva versión de la implementación existente.
 */
const ROOT_FOLDER_ID = '1O76sINroVFYDOorAWeHrXdHlUtsNcdxI';
const APP_KEY = 'prueba';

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
    if (existing.hasNext()) existing.next().setContent(JSON.stringify(data.db));
    else root.createFile('zuloweb_db.json', JSON.stringify(data.db), MimeType.PLAIN_TEXT);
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
