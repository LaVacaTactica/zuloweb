/**
 * Capa de acceso a Google Drive a través del "puente" (Google Apps Script).
 * Mantiene exactamente el mismo protocolo que la versión anterior.
 */
(function (ZW) {
  'use strict';

  const { config: C, util: U, state: S, store, bus } = ZW;
  const ADMIN = C.adminMetaKey;

  /* ---------- URLs de Drive ---------- */

  const thumbnailUrl = (id) => `https://drive.google.com/thumbnail?id=${id}&sz=w2400`;
  const embedUrl = (id) => `https://drive.google.com/file/d/${id}/preview`;
  const downloadUrl = (id) => `https://drive.google.com/uc?export=download&id=${id}`;
  /** Archivo original servido por Drive: se reproduce en <video> sin esperar al procesado. */
  const videoStreamUrl = (id) => `https://drive.google.com/uc?export=download&id=${id}`;
  /**
   * Fuentes para <video>/<audio>, de mejor a peor. La API de Drive permite pedir el vídeo
   * por trozos (lo que exige Safari en iPhone); el enlace de descarga normal no.
   */
  const mediaSources = (id) => [
    C.driveApiKey ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(C.driveApiKey)}` : null,
    videoStreamUrl(id),
  ].filter(Boolean);

  /** Portada genérica para vídeos sin fotograma (p. ej., formatos que el navegador no decodifica). */
  const VIDEO_PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 120'><defs><radialGradient id='g' cx='.5' cy='.45' r='.75'>" +
    "<stop offset='0' stop-color='#2a2418'/><stop offset='1' stop-color='#0d0f14'/></radialGradient></defs>" +
    "<rect width='160' height='120' fill='url(#g)'/></svg>");

  const bridgeQuery = (params) => {
    const q = new URLSearchParams({ token: ZW.token.get(), ...params, t: Date.now() });
    return `${C.bridgeUrl}?${q.toString()}`;
  };

  /** Cadena de alternativas cuando una miniatura de Drive no carga. */
  async function handleImgError(img) {
    const driveId = img.dataset.driveId;
    if (!driveId) return;
    const step = Number(img.dataset.fallbackStep || '0');

    // Vídeos: si Drive aún no tiene miniatura, portada guardada o genérica
    if (img.dataset.media === 'video') {
      const preview = S.meta[driveId]?.previewDataUrl;
      if (step === 0 && preview && img.src !== preview) { img.dataset.fallbackStep = '1'; img.src = preview; return; }
      img.dataset.fallbackStep = '2';
      if (img.src !== VIDEO_PLACEHOLDER) img.src = VIDEO_PLACEHOLDER;
      return;
    }
    const alternatives = [
      `https://lh3.googleusercontent.com/d/${driveId}=w2400`,
      `https://drive.google.com/uc?export=view&id=${driveId}`,
      `https://drive.google.com/uc?export=download&id=${driveId}`,
    ];

    if (step < alternatives.length) {
      img.dataset.fallbackStep = String(step + 1);
      img.src = alternatives[step];
      return;
    }
    if (step === alternatives.length) {
      img.dataset.fallbackStep = String(step + 1);
      try {
        const res = await fetch(bridgeQuery({ action: 'get_file', id: driveId }));
        const data = await res.json();
        const b64 = data.base64 || data.dataUrl;
        if (b64) {
          const full = b64.startsWith('data:') ? b64 : `data:${data.mimeType || 'image/jpeg'};base64,${b64}`;
          S.fullImages[driveId] = full;
          img.src = full;
          return;
        }
      } catch (e) { /* se prueba la vista previa local */ }
      const preview = S.meta[driveId]?.previewDataUrl;
      if (preview) { img.src = preview; return; }
      bus.emit('drive:permission-hint');
    }
  }

  /* ---------- Fusión de la base de datos remota con la local ---------- */

  function mergeAdminState(remote, remoteWinsTies) {
    const local = store.adminState();
    const remoteTime = Number(remote.updatedAt) || 0;
    const localTime = Number(local.updatedAt) || 0;
    const useRemote = remoteWinsTies ? remoteTime >= localTime : remoteTime > localTime;
    S.meta[ADMIN] = {
      deletedUsers: U.uniq([...(local.deletedUsers || []), ...(remote.deletedUsers || [])]),
      deletedCategories: U.uniq([...(local.deletedCategories || []), ...(remote.deletedCategories || [])]),
      updatedAt: Math.max(localTime, remoteTime),
    };
  }

  const memberIndex = (remoteUser) => S.members.findIndex((m) =>
    (m.id && remoteUser.id && m.id === remoteUser.id) || U.same(m.name, remoteUser.name));

  function mergeCategories(remoteCategories) {
    remoteCategories.forEach((c) => {
      if (c && !store.isCategoryDeleted(c) && !S.categories.some((x) => U.same(x, c))) S.categories.push(c);
    });
  }

  const commentId = (c) => c.id || `${c.author}_${c.createdAt || c.time}_${c.text}`;

  /** Antes de subir cambios se mezcla lo último de Drive para no pisar lo de otros miembros. */
  function mergeRemoteBeforePush(db, changedKeys, renamedFrom) {
    if (db.pinMetadataMap && db.pinMetadataMap[ADMIN]) mergeAdminState(db.pinMetadataMap[ADMIN], false);

    const renamedLower = renamedFrom ? renamedFrom.toLowerCase() : null;
    if (Array.isArray(db.users)) {
      db.users.forEach((remoteUser) => {
        if (!remoteUser || !remoteUser.name) return;
        if (store.isHiddenName(remoteUser.name) || store.isUserDeleted(remoteUser.name)) return;
        if (renamedLower && remoteUser.name.toLowerCase() === renamedLower) return;
        const idx = memberIndex(remoteUser);
        if (idx === -1) S.members.push(remoteUser);
        else if (!S.user || (!U.same(S.members[idx].name, S.user.name) && S.members[idx].id !== S.user.id)) {
          S.members[idx] = { ...S.members[idx], ...remoteUser };
        }
      });
    }
    if (Array.isArray(db.categories)) mergeCategories(db.categories);

    if (db.pinMetadataMap && typeof db.pinMetadataMap === 'object') {
      Object.keys(db.pinMetadataMap).forEach((key) => {
        if (key === ADMIN) return;
        const remoteMeta = db.pinMetadataMap[key];
        const localMeta = S.meta[key];
        if (!remoteMeta) return;

        if (!changedKeys.includes(key)) {
          S.meta[key] = {
            ...(localMeta || {}),
            ...remoteMeta,
            previewDataUrl: remoteMeta.previewDataUrl || (localMeta && localMeta.previewDataUrl) || null,
          };
        } else if (localMeta) {
          const deleted = U.uniq([
            ...(Array.isArray(localMeta.deletedCommentIds) ? localMeta.deletedCommentIds : []),
            ...(Array.isArray(remoteMeta.deletedCommentIds) ? remoteMeta.deletedCommentIds : []),
          ]);
          const merged = new Map();
          [remoteMeta.comments, localMeta.comments].forEach((list) => {
            (Array.isArray(list) ? list : []).forEach((c) => {
              const id = commentId(c);
              if (!deleted.includes(id)) merged.set(id, c);
            });
          });
          S.meta[key] = {
            ...remoteMeta,
            ...localMeta,
            comments: Array.from(merged.values()).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)),
            deletedCommentIds: deleted,
            previewDataUrl: localMeta.previewDataUrl || remoteMeta.previewDataUrl || null,
          };
        }
      });
    }
  }

  /** Guarda la base de datos en Drive (tras mezclar con la versión remota). */
  async function pushDb(changedKeys = [], options = {}) {
    store.saveCache();
    if (!C.bridgeUrl) return;
    try {
      S.syncing = true;
      try {
        const res = await fetch(bridgeQuery({}), { cache: 'no-store' });
        const data = await res.json();
        if (data && data.db) mergeRemoteBeforePush(data.db, changedKeys, options.renamedFrom);
      } catch (e) { /* sin conexión: se sube lo local */ }

      store.saveCache();
      const saved = await fetch(C.bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: ZW.token.get(),
          action: 'save_db',
          db: { users: S.members, categories: S.categories, pinMetadataMap: S.meta },
        }),
      });
      const answer = await saved.json().catch(() => null);
      if (answer && answer.error) {
        // El script frena guardados que borrarían gran parte de los datos
        ZW.ui.toast(`No se guardó: ${answer.error}. Recarga la página.`, 'fa-shield-halved', 'danger');
      }
    } catch (e) { /* se reintentará en el siguiente cambio */ } finally {
      S.syncing = false;
    }
  }

  /** Recoge los metadatos (likes, comentarios…) de un archivo probando todas sus claves. */
  function getMeta(driveId, rawName, cleanTitle) {
    // Gana siempre la versión más reciente (y, a igualdad, la guardada con el id de Drive).
    // Antes se mezclaban en un orden fijo y la clave del título original pisaba los cambios.
    const found = [driveId, rawName, cleanTitle]
      .filter(Boolean)
      .map((key, i) => ({ m: S.meta[key], i }))
      .filter((c) => c.m && typeof c.m === 'object')
      .sort((a, b) => ((Number(a.m.updatedAt) || 0) - (Number(b.m.updatedAt) || 0)) || (b.i - a.i));

    let combined = {};
    let likes = [];
    let comments = [];
    found.forEach(({ m }) => {
      combined = { ...combined, ...m };
      if (Array.isArray(m.likes)) likes = m.likes;
      if (Array.isArray(m.comments)) comments = m.comments;
    });
    combined.likes = likes;
    combined.comments = comments;
    return combined;
  }

  /** Todas las claves bajo las que puede haber datos de un archivo (también la del título original). */
  function metaKeys(driveId, rawName, title) {
    const original = rawName ? rawName.replace(/\.[^/.]+$/, '') : '';
    return U.uniq([driveId, rawName, original, title].filter(Boolean));
  }

  /** Persiste los metadatos de una foto bajo todas sus claves y sube la base de datos. */
  async function savePinMeta(pin) {
    const keys = metaKeys(pin.driveId, pin.rawFileName, pin.title);
    if (!keys.length) return;
    const primary = pin.driveId || pin.rawFileName || pin.title;
    const record = {
      subfolder: 'fotos',
      title: pin.title,
      description: pin.description,
      category: pin.category,
      ratioLabel: pin.ratioLabel,
      mediaType: pin.mediaType || 'image',
      eventDate: U.cleanEventDate(pin.eventDate),
      duration: pin.duration || 0,
      authorName: pin.author?.name || 'Grupo',
      authorAvatar: pin.author?.avatar || '',
      peopleInPhoto: pin.peopleInPhoto,
      timestamp: pin.timestamp,
      createdAt: pin.createdAt,
      updatedAt: Date.now(),
      likes: Array.isArray(pin.likes) ? [...pin.likes] : [],
      comments: Array.isArray(pin.comments) ? [...pin.comments] : [],
      deletedCommentIds: Array.isArray(pin.deletedCommentIds) ? [...pin.deletedCommentIds] : [],
      previewDataUrl: S.meta[primary]?.previewDataUrl || null,
    };
    keys.forEach((k) => { S.meta[k] = { ...record }; });
    await pushDb(keys);
  }

  /* ---------- Sincronización completa ---------- */

  async function sync(silent = false) {
    if (!C.bridgeUrl) return;
    bus.emit('sync:start', { silent });

    try {
      if (!ZW.token.get()) { S.loading = false; return; }
      const res = await fetch(bridgeQuery({}), { cache: 'no-store' });
      const data = await res.json();
      if (data && data.error) {
        // El pase ya no vale (sesión cerrada, cuenta borrada o contraseña restablecida)
        S.loading = false;
        bus.emit('auth:rejected');
        return { rejected: true };
      }

      if (data.db) {
        if (data.db.pinMetadataMap && data.db.pinMetadataMap[ADMIN]) mergeAdminState(data.db.pinMetadataMap[ADMIN], true);

        if (Array.isArray(data.db.users)) {
          // Las cuentas las decide el script: una cuenta que existe ya no está "borrada",
          // y una que no viene en la lista se quita (la borró el admin)
          const st = store.adminState();
          st.deletedUsers = st.deletedUsers.filter((n) => !data.db.users.some((u) => u && U.same(u.name, n)));
          S.members = S.members.filter((m) => data.db.users.some((u) => u && ((m.id && u.id === m.id) || U.same(u.name, m.name))));
        }
        if (Array.isArray(data.db.users) && data.db.users.length) {
          data.db.users.forEach((remoteUser) => {
            if (!remoteUser || !remoteUser.name) return;
            if (store.isHiddenName(remoteUser.name) || store.isUserDeleted(remoteUser.name)) return;
            const idx = memberIndex(remoteUser);
            if (idx === -1) S.members.push(remoteUser);
            else S.members[idx] = { ...S.members[idx], ...remoteUser };
          });

          if (S.user && !store.isSuperAdmin(S.user)) {
            if (store.isUserDeleted(S.user.name)) {
              store.clearSession();
              S.user = null;
              bus.emit('session:ended');
            } else {
              const mine = S.members.find((m) =>
                (m.id && S.user.id && m.id === S.user.id) || U.same(m.name, S.user.name));
              if (mine) {
                S.user.name = mine.name;
                if (mine.avatar) S.user.avatar = mine.avatar;
                bus.emit('profile:changed');
              }
            }
          }
        }

        if (Array.isArray(data.db.categories)) mergeCategories(data.db.categories);

        if (data.db.pinMetadataMap && typeof data.db.pinMetadataMap === 'object') {
          Object.keys(data.db.pinMetadataMap).forEach((key) => {
            if (key === ADMIN) return;
            const remote = data.db.pinMetadataMap[key] || {};
            const local = S.meta[key] || {};
            S.meta[key] = {
              ...local,
              ...remote,
              likes: Array.isArray(remote.likes) ? remote.likes : (Array.isArray(local.likes) ? local.likes : []),
              comments: Array.isArray(remote.comments) ? remote.comments : (Array.isArray(local.comments) ? local.comments : []),
              previewDataUrl: remote.previewDataUrl || local.previewDataUrl || null,
            };
          });
        }
        store.saveCache();
      }

      let combined = [];
      if (Array.isArray(data.fotos) || Array.isArray(data.archivos)) {
        combined = [
          ...(data.fotos || []).map((f) => ({ ...f, subfolder: 'fotos' })),
          ...(data.archivos || []).map((f) => ({ ...f, subfolder: 'archivos' })),
        ];
      } else if (Array.isArray(data.files)) {
        combined = data.files;
      }

      const localPreviews = {};
      const localVideos = {};
      S.pins.forEach((p) => {
        if (p.driveId && p.localPreviewUrl) localPreviews[p.driveId] = p.localPreviewUrl;
        if (p.driveId && p.localVideoUrl) localVideos[p.driveId] = p.localVideoUrl;
      });

      const pins = [];
      const files = [];

      combined.filter((df) => df.name !== 'zuloweb_db.json').forEach((df) => {
        const type = U.detectFileType(df.name, df.mimeType);
        const defaultTitle = df.name.replace(/\.[^/.]+$/, '');
        const meta = getMeta(df.id, df.name, defaultTitle);
        if (meta.deleted === true) return;

        let subfolder = (df.subfolder || df.folder || meta.subfolder || '').toLowerCase();
        if (subfolder !== 'fotos' && subfolder !== 'archivos') subfolder = type === 'image' ? 'fotos' : 'archivos';

        const authorName = meta.authorName || 'Grupo';
        const member = S.members.find((m) => U.same(m.name, authorName));
        const authorAvatar = U.resolveAvatar((member && member.avatar) || meta.authorAvatar, authorName);

        if (subfolder === 'fotos' && (type === 'image' || type === 'video')) {
          const isVid = type === 'video';
          const category = U.cleanCategory(meta.category);
          if (category && !S.categories.some((c) => U.same(c, category))) S.categories.push(category);

          const createdAt = Number(meta.createdAt) || Number(df.updated) || Date.now();
          const inlineData = df.dataUrl || (df.base64 ? `data:${df.mimeType || 'image/jpeg'};base64,${df.base64}` : null);
          if (inlineData) S.fullImages[df.id] = inlineData;

          const comments = (Array.isArray(meta.comments) ? meta.comments : []).map((c) => {
            const cm = S.members.find((m) => U.same(m.name, c.author));
            return { ...c, avatar: U.resolveAvatar((cm && cm.avatar) || c.avatar, c.author) };
          });

          pins.push({
            id: `pin-${df.id}`,
            driveId: df.id,
            rawFileName: df.name,
            title: meta.title || defaultTitle,
            description: meta.description || '',
            category,
            mediaType: isVid ? 'video' : 'image',
            duration: Number(meta.duration) || 0,
            eventDate: U.cleanEventDate(meta.eventDate),
            ratioLabel: meta.ratioLabel || U.formatBytes(Number(df.size)),
            mediaUrl: thumbnailUrl(df.id),
            fullLocalUrl: isVid ? null : (S.fullImages[df.id] || null),
            localVideoUrl: isVid ? (localVideos[df.id] || null) : null,
            localPreviewUrl: localPreviews[df.id] || meta.previewDataUrl || null,
            author: { name: authorName, avatar: authorAvatar },
            peopleInPhoto: Array.isArray(meta.peopleInPhoto) ? meta.peopleInPhoto : [],
            timestamp: U.formatDateTime(createdAt),
            createdAt,
            likes: Array.isArray(meta.likes) ? meta.likes : [],
            comments,
            deletedCommentIds: Array.isArray(meta.deletedCommentIds) ? meta.deletedCommentIds : [],
          });
        } else if (subfolder === 'archivos') {
          const createdAt = Number(meta.createdAt) || Number(df.updated) || Date.now();
          files.push({
            id: `drive-${df.id}`,
            rawFileName: df.name,
            title: meta.title || df.name,
            folder: 'archivos',
            type: meta.fileType || type,
            size: U.formatBytes(Number(df.size)),
            author: authorName,
            description: meta.description || 'Guardado en el repositorio del grupo.',
            url: embedUrl(df.id),
            driveId: df.id,
            date: U.formatDateTime(createdAt),
          });
        }
      });

      S.pins = pins;
      S.files = files;
      S.loading = false;
      store.applyAdminSanitization();
      bus.emit('sync:done', { silent });
    } catch (e) {
      S.loading = false;
      bus.emit('sync:error', { silent });
    } finally {
      bus.emit('sync:end', { silent });
    }
  }

  /* ---------- Subidas ---------- */

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result || '';
        const comma = res.indexOf(',');
        resolve(comma !== -1 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /** Subida clásica: el archivo viaja en base64 dentro de una petición al script. */
  async function uploadViaBridge(filename, mimeType, base64, subfolder) {
    if (!C.bridgeUrl || !base64) return null;
    const target = subfolder === 'archivos' ? 'archivos' : 'fotos';
    const res = await fetch(C.bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: ZW.token.get(), subfolder: target, folder: target,
        filename, mimeType, base64,
      }),
    });
    const data = await res.json();
    return data.id || null;
  }

  async function postBridge(payload) {
    const res = await fetch(C.bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ token: ZW.token.get() }, payload)),
    });
    return res.json();
  }

  /**
   * Subida directa: el script abre una sesión de subida en Drive y solo nos
   * devuelve su URL (sirve para ese archivo y nada más). Nunca recibimos el
   * token de la cuenta. Desde file:// no hay origen válido, así que se usa el puente.
   */
  /** Llamada genérica al script (iniciar sesión, cuentas, contraseñas…). */
  async function api(action, payload = {}) {
    try { return await postBridge({ action, ...payload }); }
    catch (e) { return { error: 'No se pudo conectar. Revisa tu conexión.' }; }
  }

  async function startDirectUpload(file, name, mime, subfolder) {
    if (!C.bridgeUrl || !location.origin || location.origin === 'null') return { error: 'abre la web desde su dirección de internet, no desde el archivo' };
    try {
      const data = await postBridge({
        action: 'start_upload', subfolder, filename: name, mimeType: mime, size: file.size, origin: location.origin,
      });
      if (data && data.uploadUrl) return { url: data.uploadUrl };
      return { error: (data && data.error) || 'respuesta inesperada del script' };
    } catch (e) { return { error: 'el script no respondió (¿está publicada la última versión y autorizada?)' }; }
  }

  async function finalizeDirectUpload(id) {
    try { await postBridge({ action: 'finalize_upload', id }); } catch (e) { /* la vista previa puede tardar */ }
  }

  function putChunk(url, chunk, start, total, mime, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Range', `bytes ${start}-${start + chunk.size - 1}/${total}`);
      if (mime) xhr.setRequestHeader('Content-Type', mime);
      xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onProgress(start + ev.loaded); };
      xhr.onload = () => {
        if (xhr.status === 200 || xhr.status === 201) {
          try { resolve({ done: true, id: JSON.parse(xhr.responseText).id }); } catch (e) { resolve({ done: true, id: null }); }
        } else if (xhr.status === 308) resolve({ done: false });
        else reject(new Error(`Drive respondió ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('Error de red'));
      xhr.send(chunk);
    });
  }

  async function uploadResumable(file, mime, sessionUrl, onProgress) {

    const CHUNK = 8 * 1024 * 1024; // múltiplo de 256 KiB, exigido por Drive
    for (let start = 0; start < file.size; start += CHUNK) {
      const chunk = file.slice(start, Math.min(start + CHUNK, file.size));
      const result = await putChunk(sessionUrl, chunk, start, file.size, mime, (sent) => {
        onProgress(Math.min(99, Math.round((sent / file.size) * 100)), sent, file.size);
      });
      if (result.done) { onProgress(100, file.size, file.size); return result.id; }
    }
    return null;
  }

  /** Sube un archivo eligiendo el mejor camino. Devuelve { driveId, mode }. */
  async function upload(file, customTitle, subfolder, onProgress) {
    const name = (customTitle || file.name).trim();
    const mime = file.type || 'application/octet-stream';
    const progress = typeof onProgress === 'function' ? onProgress : () => {};

    if (file.size > C.directUploadThreshold) {
      const session = await startDirectUpload(file, name, mime, subfolder === 'archivos' ? 'archivos' : 'fotos');
      let reason = session.error;
      if (session.url) {
        try {
          const driveId = await uploadResumable(file, mime, session.url, progress);
          if (driveId) await finalizeDirectUpload(driveId);
          return { driveId, mode: 'direct' };
        } catch (e) { reason = e.message || 'fallo al enviar a Drive'; }
      }
      // El puente no puede con archivos grandes: mejor avisar que colgar el navegador.
      if (file.size > C.bridgeMaxBytes) {
        const err = new Error(reason);
        err.userMessage = `No se pudo subir (${reason}). Puedes subirlo directamente a la carpeta de Drive.`;
        throw err;
      }
    }

    const base64 = await blobToBase64(file);
    const driveId = await uploadViaBridge(name, mime, base64, subfolder);
    progress(100, file.size, file.size);
    return { driveId, mode: 'bridge' };
  }

  /* ---------- Descargas ---------- */

  function clickDownload(href, filename, newTab = false) {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    if (newTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function download({ driveId, localUrl, fallbackUrl, filename, isImage }) {
    const safeName = (filename || 'zuloweb_archivo').trim();
    ZW.ui.toast(`Descargando «${safeName}»…`, 'fa-download');

    if (localUrl && (localUrl.startsWith('data:') || localUrl.startsWith('blob:'))) {
      clickDownload(localUrl, safeName);
      return;
    }

    if (driveId && isImage) {
      try {
        const response = await fetch(`https://lh3.googleusercontent.com/d/${driveId}=d`, { referrerPolicy: 'no-referrer' });
        if (response.ok) {
          const blob = await response.blob();
          const blobUrl = URL.createObjectURL(blob);
          const ext = blob.type.split('/')[1] || 'jpg';
          clickDownload(blobUrl, /\.[a-zA-Z0-9]{3,4}$/.test(safeName) ? safeName : `${safeName}.${ext}`);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
          return;
        }
      } catch (e) { /* se usa la descarga directa */ }
    }
    clickDownload(driveId ? downloadUrl(driveId) : (fallbackUrl || '#'), safeName, true);
  }

  ZW.drive = {
    metaKeys, thumbnailUrl, embedUrl, downloadUrl, videoStreamUrl, mediaSources, VIDEO_PLACEHOLDER,
    handleImgError, pushDb, savePinMeta, getMeta, sync,
    blobToBase64, uploadViaBridge, upload, download, api,
  };
})(window.ZW = window.ZW || {});
