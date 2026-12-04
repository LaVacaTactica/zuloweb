# Zulo Awards · Archivo de contexto

> Pega este archivo al inicio de una conversación nueva para retomar el proyecto sin perder nada.

## 1. Qué es y por qué existe

Cada final de año, un grupo de amigos celebra los **Zulo Awards**: una gala en la que todos van de traje y cada uno aporta un evento a su elección (cerveza casera, una película, el año pasado un videojuego sobre el grupo…). La aportación de este año es **esta web**: un archivo privado de recuerdos del grupo.

- **Red social privada** tipo Instagram: subir fotos, likes, comentarios, categorías (#Gala 2025…), etiquetar personas, perfiles, modo presentación ("Modo gala").
- **Repositorio de archivos** sobre Google Drive: vídeos caseros, presentaciones, logos, audios, comprimidos… todo lo que no cabe en una foto.
- Uso: solo invitados (clave de invitación), unas pocas personas, uso puntual y muy emotivo. No es un producto comercial: prima la sencillez y el buen aspecto.

Repo original: https://github.com/LaVacaTactica/zuloweb (solo tenía `index.html`, generado con Gemini). Esta versión es la modernización **sin cambiar funcionalidades**.

## 2. Arquitectura

- Sitio **estático**, JavaScript vanilla con scripts clásicos (namespace `window.ZW`). Sin build, sin dependencias, funciona abriendo `index.html` (file://) y en GitHub Pages.
- **Backend = Google Apps Script** (el "bridge", URL en `ZW.config.bridgeUrl`) sobre una carpeta de Drive con subcarpetas `fotos` y `archivos`.
- Diseño: sistema de tokens propio en CSS (tinta + dorado, serif Cormorant para titulares, Inter para texto), sin Tailwind CDN. Diálogos nativos `<dialog>`, toasts con popover, delegación de eventos con `data-action`, masonry en JS, rutas por hash con pushState/popstate. Responsive: ≤900px barra inferior y visor a pantalla completa; respeta `prefers-reduced-motion`.

### Mapa de archivos

| Archivo | Contenido |
|---|---|
| `index.html` | Marcado semántico, sprite SVG, login, topbar, vistas (galería, repositorio, miembros/perfil) y todos los `<dialog>` |
| `assets/css/styles.css` | Sistema de diseño completo |
| `assets/js/config.js` | `ZW.config`: ids, URL del bridge, claves de storage, intervalos |
| `assets/js/util.js` | Helpers DOM, formato, detección de tipo de archivo, avatares, hash SHA-256, `ZW.bus` pub/sub |
| `assets/js/state.js` | `ZW.state` y `ZW.store` (caché local, sesión, selectores, permisos) |
| `assets/js/drive.js` | `ZW.drive`: sync, merge, pushDb, subida (bridge o directa), descarga, miniaturas |
| `assets/js/render.js` | `ZW.ui`: todo el pintado y los diálogos |
| `assets/js/app.js` | Controlador: auth, rutas, acciones, subidas, slideshow, admin |
| `assets/img/favicon.svg` | Monograma Z |

Orden de carga: config → util → state → drive → render → app.

## 3. Protocolo del bridge (Apps Script)

- `GET` → `{ db: { users, categories, pinMetadataMap }, fotos: [...], archivos: [...] }`
- `POST { action: 'save_db', db }` → guarda la base de datos.
- `POST { key, folderId, subfolder, folder, filename, mimeType, base64 }` → sube un archivo, devuelve `{ id }`.
- `POST { action: 'start_upload', subfolder, filename, mimeType, size, origin }` → `{ uploadUrl }` (subida directa, ver §6).
- `POST { action: 'finalize_upload', id }` → comparte el archivo con enlace.
- Todas las peticiones llevan `key`.
- Clave compartida de invitación: `ZW.config.inviteKey` (actualmente `prueba`).
- Carpeta de Drive: `1O76sINroVFYDOorAWeHrXdHlUtsNcdxI`.

### Modelo de datos (se mantiene intacto)

- `db.users`: miembros (nombre, hash de contraseña, avatar…).
- `db.categories`: lista de categorías.
- `db.pinMetadataMap`: metadatos por foto/archivo, indexados por `driveId` / nombre de archivo / título (descripción, categoría, personas, likes, comentarios, subido por…).
- Estado de admin dentro de `pinMetadataMap['__zulo_admin_state__']`: `adminPassword`, `deletedUsers`, `deletedCategories`, `updatedAt`.
- localStorage: `zuloweb_clean_prod_v3` (caché) y `zuloweb_active_session_v2` (sesión).
- Sincronización cada 25 s; `pushDb` fusiona lo remoto antes de guardar para no pisar cambios de otros.

## 4. Roles

- **Miembro**: se registra con la clave de invitación; edita/borra lo suyo, da likes, comenta.
- **Admin** (usuario `admin`, invisible para el resto, "modo fantasma"): edita o borra cualquier foto, archivo o comentario, cambia quién subió algo, borra usuarios (con o sin sus contenidos) y categorías.

## 5. Qué cambió respecto al original

- Rediseño completo (elegante, oscuro con dorado, tipografía serif en titulares), accesible y responsive.
- Código modular en lugar de un `index.html` monolítico.
- Contraseñas con hash SHA-256 (`sha256:`) con migración automática de las antiguas en texto plano.
- Modo gala (presentación a pantalla completa), esqueletos de carga, drag & drop de archivos, buscador, filtros por año/categoría/persona, toasts, atajos de teclado en el visor.
- Único cambio de comportamiento deliberado: si falla la red al subir, se muestra error en vez de crear una entrada solo local.

### Vídeos cortos en la galería (dic. 2026)

- Se suben desde el mismo diálogo que las fotos (máx. `galleryVideoMaxSeconds` = 3 min; los largos van al Repositorio). Se guardan en `fotos/` como `video_<timestamp>.<ext>`.
- Al elegirlo se lee la duración y se saca un fotograma de portada (JPEG ~720 px) que se guarda en `previewDataUrl`; los metadatos llevan `mediaType: 'video'` y `duration`.
- Tarjeta con pastilla ▶ + duración; filtro Todo / Fotos / Vídeos (solo aparece si hay vídeos).
- Reproducción: primero `<video>` con el archivo original (`uc?export=download`, va al instante y avisa al terminar); si el navegador no puede (formato no soportado o archivo >100 MB), se usa el reproductor de Drive en un iframe, que puede tardar minutos en estar listo tras subirlo.
- Modo gala: los vídeos se reproducen enteros y al acabar pasa al siguiente; con el iframe de Drive hay que pasar a mano (→).
- Subida por `drive.upload` (directa por trozos si >20 MB) con la misma barra de progreso que el Repositorio.

### Categoría «General» y fecha del recuerdo (dic. 2026)

- «General» no es una categoría guardada: es la vista con todo (el antiguo «Todo»). Lo subido sin categoría solo aparece ahí; lo que tiene categoría aparece en General y en la suya. `U.cleanCategory` convierte «General»/«#general» en vacío al subir, editar y sincronizar, y nunca se ofrece como categoría.
- Fecha del recuerdo opcional en fotos y vídeos (subir y editar): No lo sé / Año / Mes / Día exacto. Se guarda en `eventDate` como `"2019"`, `"2019-03"` o `"2019-03-14"`. El filtro por año usa esa fecha si existe (si no, la de subida); orden «Fecha del recuerdo» (sin fecha al final). Se muestra en el visor y en el modo gala.

## 6. Seguridad y limitaciones conocidas

1. **Cambia la contraseña del admin ya**: por defecto es igual a la clave de invitación (`prueba`). Entra como `admin`/`prueba` → editar perfil → nueva contraseña.
2. La clave de invitación y la URL del bridge viven en el código del cliente: sirven para mantener fuera a curiosos, no son seguridad real. El hash en cliente es solo una mitigación parcial.
3. Clientes antiguos abiertos durante la transición podrían reescribir contraseñas en texto plano.
4. Subidas grandes: el puente en base64 admite ~35 MB reales (límite de ~50 MB de Apps Script). Por encima de 20 MB la web usa **subida directa por trozos**: llama a `start_upload` y el script abre una sesión de subida en Drive para ese único archivo y devuelve solo su URL. Al terminar, `finalize_upload` lo comparte con enlace. El token de la cuenta **nunca** sale del script. (Una versión anterior devolvía el token OAuth con `get_upload_token` sin pedir clave: daba acceso a todo el Drive del dueño. Eliminado en dic. 2026.) La subida directa solo funciona desde los orígenes de `ALLOWED_ORIGINS` (GitHub Pages); abriendo el archivo en local se usa el puente.
5. **Copias de seguridad** (dic. 2026): antes de cada `save_db`, si la última copia tiene más de 1 h, el script guarda el estado anterior en la carpeta `copias/` de Drive (`zuloweb_db_<fecha>.json`). Se borran las de más de 60 días, pero siempre quedan las 20 últimas. Además, un freno rechaza guardados que vaciarían los usuarios o perderían más de la mitad de los metadatos (la web nunca borra claves, solo marca `deleted`), y la web muestra el aviso. Para recuperar: en el editor, poner el nombre en `COPIA_A_RESTAURAR` (vacío = la más reciente) y ejecutar `restaurarCopia()`; antes guarda una copia `_antes-de-restaurar`. `hacerCopiaAhora()` crea una copia manual.
6. El código del script vive en `apps-script/Codigo.gs`. Tras cambiarlo: Implementar → Gestionar implementaciones → editar → Nueva versión (la URL no cambia).

## 7. Cómo probar

Abrir `index.html` (o servir la carpeta: `python3 -m http.server`). Para publicar: GitHub Pages sobre la rama principal.

## 8. Ideas para siguientes pasos

- "Premios" reales: votaciones por categoría durante la gala con resultados en pantalla grande.
- Álbumes por edición (2024, 2025…) con portada y línea de tiempo.
- Descarga de un álbum completo en ZIP.
- Código QR a la web para proyectarlo en la gala.
- Notificaciones por correo de nuevos comentarios.
- Mover el login a Apps Script (validación en servidor) si el grupo crece.
