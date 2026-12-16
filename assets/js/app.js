/** Controlador: eventos, sesión, acciones del usuario, subidas y modo gala. */
(function (ZW) {
  'use strict';

  const { config: C, util: U, state: S, store, drive, ui, bus } = ZW;
  const { $, $$, show } = U;
  const byId = (id) => document.getElementById(id);
  const ADMIN = C.adminMetaKey;
  const toast = ui.toast;

  /* =====================================================================
     Navegación
     ===================================================================== */

  const ROUTES = { wall: 'galeria', repo: 'repositorio', profile: 'miembros' };
  const viewFromHash = () => {
    const slug = location.hash.replace('#', '');
    return Object.keys(ROUTES).find((k) => ROUTES[k] === slug) || null;
  };

  function switchView(view, { push = true } = {}) {
    S.view = view;
    ui.setActiveTab(view);
    if (view === 'wall') ui.renderWall();
    else if (view === 'repo') { ui.renderRepoTabs(); ui.renderRepoFiles(); }
    else { if (!S.inspected && S.user) S.inspected = S.user.name; ui.renderProfile(); }
    if (push && viewFromHash() !== view) history.pushState(null, '', `#${ROUTES[view]}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openProfile(name) {
    if (!name) return;
    $$('dialog[open]').forEach((d) => d.close());
    S.inspected = name.trim();
    switchView('profile');
  }

  /* =====================================================================
     Sesión
     ===================================================================== */

  function showLogin() {
    show(byId('loginScreen'), true);
    document.body.classList.add('is-locked');
    byId('loginForm').reset(); // en un equipo compartido no deben quedar datos del usuario anterior
    show(byId('loginErrorMsg'), false);
  }

  function enterApp() {
    show(byId('loginScreen'), false);
    document.body.classList.remove('is-locked');
    ui.renderAll();
  }

  function authError(message) {
    byId('loginErrorText').textContent = message;
    show(byId('loginErrorMsg'), true);
  }

  /**
   * Iniciar sesión: el usuario y la contraseña los comprueba el script, que devuelve
   * un pase personal para este dispositivo. Aquí no se guarda ninguna contraseña.
   */
  async function submitAuth(e) {
    e.preventDefault();
    const username = byId('loginUsername').value.trim();
    const pass = byId('loginPassword').value;
    if (!username || !pass) { authError('Escribe tu usuario y tu contraseña.'); return; }

    const btn = byId('loginSubmitBtn');
    btn.disabled = true;
    const btnText = byId('loginSubmitBtnText');
    const label = btnText.textContent;
    btnText.textContent = 'Comprobando…';
    show(byId('loginErrorMsg'), false);
    try {
      const res = await drive.api('login', { username, password: pass });
      if (!res || res.error || !res.token) { authError((res && res.error) || 'No se pudo iniciar sesión.'); return; }

      ZW.token.set(res.token);
      if (res.admin) {
        S.user = { id: 'superadmin-invisible', name: C.adminUsername, isAdmin: true, invisible: true, avatar: U.initialsAvatar('AD') };
      } else {
        S.user = store.sessionSnapshot({ ...res.user, avatar: res.user.avatar || U.initialsAvatar(res.user.name) });
      }
      // Se entra ya: la galería se carga dentro (con lo guardado en este dispositivo
      // mientras tanto) en lugar de esperar a la segunda llamada al script
      S.loading = true;
      S.inspected = res.admin ? (store.allKnownNames()[0] || 'Grupo') : S.user.name;
      store.saveCache();
      enterApp();
      if (res.admin) toast('Sesión iniciada en modo administrador', 'fa-user-secret', 'danger');
      else toast(`Te damos la bienvenida, ${S.user.name}`);
      S.initialSync = drive.sync(true).then(() => {
        if (!S.user) return;
        if (!res.admin) {
          const me = S.members.find((m) => (m.id && m.id === S.user.id) || U.same(m.name, S.user.name));
          if (me && me.avatar) { S.user.avatar = me.avatar; ui.updateHeader(); }
        } else if (!S.inspected || S.inspected === 'Grupo') {
          S.inspected = store.allKnownNames()[0] || 'Grupo';
        }
        store.saveCache();
      });
    } finally {
      btn.disabled = false;
      btnText.textContent = label;
    }
  }

  function endSession(message) {
    ZW.token.clear();
    store.clearSession();
    S.user = null;
    showLogin();
    if (message) authError(message);
  }

  function logout() {
    closeUserMenu();
    drive.api('logout'); // anula el pase en el servidor (sin esperar)
    endSession();
  }

  /* =====================================================================
     Menú de usuario
     ===================================================================== */

  function closeUserMenu() {
    show(byId('userDropdown'), false);
    byId('userMenuBtn').setAttribute('aria-expanded', 'false');
  }

  function toggleUserMenu() {
    const open = byId('userDropdown').hidden;
    show(byId('userDropdown'), open);
    byId('userMenuBtn').setAttribute('aria-expanded', String(open));
  }

  /* =====================================================================
     Me gusta, comentarios y descargas
     ===================================================================== */

  async function toggleLike(pinId) {
    if (!S.user) return;
    const pin = store.pinById(pinId);
    if (!pin) return;
    const idx = pin.likes.findIndex((u) => U.same(u, S.user.name));
    if (idx === -1) pin.likes.push(S.user.name); else pin.likes.splice(idx, 1);

    ui.renderWall();
    ui.renderProfile();
    if (S.openPinId === pinId) ui.updateLikesUI(pin);
    await drive.savePinMeta(pin);
  }

  async function addComment(text) {
    const clean = text.trim();
    if (!S.user || !clean || !S.openPinId) return;
    const pin = store.pinById(S.openPinId);
    if (!pin) return;
    const now = Date.now();
    pin.comments.push({
      id: `c-${now}-${Math.random().toString(36).slice(2, 6)}`,
      author: S.user.name, avatar: S.user.avatar, text: clean, createdAt: now, time: U.formatDateTime(now),
    });
    ui.renderComments(pin);
    ui.renderWall();
    ui.renderProfile();
    const list = byId('modalCommentsList');
    list.scrollTop = list.scrollHeight;
    await drive.savePinMeta(pin);
  }

  async function deleteComment(index) {
    if (!S.user || !S.openPinId) return;
    const pin = store.pinById(S.openPinId);
    const target = pin && pin.comments[index];
    if (!target) return;
    if (!store.isSuperAdmin() && !U.same(target.author, S.user.name)) return;

    const id = target.id || `${target.author}_${target.createdAt || target.time}_${target.text}`;
    if (!Array.isArray(pin.deletedCommentIds)) pin.deletedCommentIds = [];
    if (!pin.deletedCommentIds.includes(id)) pin.deletedCommentIds.push(id);
    pin.comments.splice(index, 1);

    ui.renderComments(pin);
    ui.renderWall();
    ui.renderProfile();
    toast('Comentario eliminado', 'fa-trash-can', 'danger');
    await drive.savePinMeta(pin);
  }

  function downloadPin(pinId) {
    const pin = store.pinById(pinId);
    if (!pin) return;
    const clean = (pin.title || 'foto_zuloweb').replace(/[^a-zA-Z0-9_-]/g, '_');
    if (store.isVideo(pin)) {
      const ext = (pin.rawFileName || '').split('.').pop() || 'mp4';
      drive.download({ driveId: pin.driveId, localUrl: pin.localVideoUrl, filename: `${clean}.${ext}`, isImage: false });
      return;
    }
    drive.download({
      driveId: pin.driveId, localUrl: pin.fullLocalUrl, fallbackUrl: pin.mediaUrl,
      filename: `${clean}.jpg`, isImage: true,
    });
  }

  function downloadFile(fileId) {
    const file = store.fileById(fileId);
    if (!file) return;
    drive.download({
      driveId: file.driveId, localUrl: file.localUrl, fallbackUrl: file.url,
      filename: file.title, isImage: file.type === 'image',
    });
  }

  function navigateViewer(direction) {
    const list = store.filteredPins();
    if (!list.length || !S.openPinId) return;
    const idx = list.findIndex((p) => p.id === S.openPinId);
    ui.openPin(list[(idx + direction + list.length) % list.length].id);
  }

  /* =====================================================================
     Borrado
     ===================================================================== */

  const markDeleted = (keys) => keys.forEach((k) => {
    S.meta[k] = { ...(S.meta[k] || {}), deleted: true, updatedAt: Date.now() };
  });

  async function executeDelete() {
    const target = S.pendingDelete;
    if (!target) return;
    ui.closeDialog('confirmDeleteModal');
    const { type, id } = target;
    S.pendingDelete = null;

    if (type === 'pin') await deletePin(id);
    else if (type === 'file') await deleteFile(id);
    else if (type === 'user') await deleteUser(id);
    else if (type === 'category') await deleteCategory(id);
  }

  async function deletePin(id) {
    const idx = S.pins.findIndex((p) => p.id === id);
    if (idx === -1) return;
    const pin = S.pins[idx];
    const keys = drive.metaKeys(pin.driveId, pin.rawFileName, pin.title);
    markDeleted(keys);
    S.pins.splice(idx, 1);
    if (S.openPinId === id) ui.closeDialog('pinDetailModal');
    ui.renderAll();
    toast('Foto eliminada', 'fa-trash-can', 'danger');
    await drive.pushDb(keys);
  }

  async function deleteFile(id) {
    const idx = S.files.findIndex((f) => f.id === id);
    if (idx === -1) return;
    const file = S.files[idx];
    const keys = drive.metaKeys(file.driveId, file.rawFileName, file.title);
    markDeleted(keys);
    S.files.splice(idx, 1);
    ui.renderAll();
    toast('Archivo eliminado', 'fa-trash-can', 'danger');
    await drive.pushDb(keys);
  }

  async function deleteUser(name) {
    const lower = U.norm(name);
    const withContent = Boolean(byId('adminDeleteUserContentCheckbox').checked);
    const st = store.adminState();
    if (!st.deletedUsers.some((u) => U.same(u, name))) st.deletedUsers.push(String(name).trim());
    st.updatedAt = Date.now();
    S.members = S.members.filter((m) => !U.same(m.name, name));

    const touched = [ADMIN];
    if (withContent) {
      S.pins.filter((p) => U.same(p.author?.name, name)).forEach((pin) => {
        const keys = drive.metaKeys(pin.driveId, pin.rawFileName, pin.title);
        markDeleted(keys); touched.push(...keys);
      });
      S.pins = S.pins.filter((p) => !U.same(p.author?.name, name));
      S.files.filter((f) => U.same(f.author, name)).forEach((file) => {
        const keys = drive.metaKeys(file.driveId, file.rawFileName, file.title);
        markDeleted(keys); touched.push(...keys);
      });
      S.files = S.files.filter((f) => !U.same(f.author, name));
    }

    Object.keys(S.meta).forEach((key) => {
      if (key === ADMIN) return;
      const meta = S.meta[key];
      if (!meta || typeof meta !== 'object') return;
      let changed = false;
      if (U.same(meta.authorName, name)) {
        if (withContent) meta.deleted = true; else { meta.authorName = 'Grupo'; meta.authorAvatar = ''; }
        changed = true;
      }
      if (Array.isArray(meta.peopleInPhoto) && meta.peopleInPhoto.some((p) => U.norm(p) === lower)) {
        meta.peopleInPhoto = meta.peopleInPhoto.filter((p) => U.norm(p) !== lower); changed = true;
      }
      if (Array.isArray(meta.likes) && meta.likes.some((u) => U.norm(u) === lower)) {
        meta.likes = meta.likes.filter((u) => U.norm(u) !== lower); changed = true;
      }
      if (Array.isArray(meta.comments) && meta.comments.some((c) => U.same(c.author, name))) {
        meta.comments = meta.comments.filter((c) => !U.same(c.author, name)); changed = true;
      }
      if (changed) { meta.updatedAt = Date.now(); touched.push(key); }
    });

    store.applyAdminSanitization();
    if (U.same(S.person, name)) S.person = '';
    if (S.inspected && U.same(S.inspected, name)) S.inspected = store.allKnownNames()[0] || 'Grupo';
    ui.renderAll();
    toast(`Usuario @${name} eliminado`, 'fa-user-xmark', 'danger');
    await drive.pushDb(U.uniq(touched));
  }

  async function deleteCategory(name) {
    const st = store.adminState();
    if (!st.deletedCategories.some((c) => U.same(c, name))) st.deletedCategories.push(String(name).trim());
    st.updatedAt = Date.now();
    S.categories = S.categories.filter((c) => !U.same(c, name));
    if (U.same(S.category, name)) S.category = 'all';

    const touched = [ADMIN];
    S.pins.forEach((p) => { if (U.same(p.category, name)) p.category = ''; });
    Object.keys(S.meta).forEach((key) => {
      if (key === ADMIN) return;
      const meta = S.meta[key];
      if (meta && U.same(meta.category, name)) { meta.category = ''; meta.updatedAt = Date.now(); touched.push(key); }
    });
    ui.renderAll();
    toast(`Categoría #${name} eliminada`, 'fa-trash-can', 'danger');
    await drive.pushDb(U.uniq(touched));
  }

  /* =====================================================================
     Edición de fotos, archivos y perfil
     ===================================================================== */

  const splitPeople = (raw) => (raw.trim() ? raw.split(',').map((s) => s.trim()).filter(Boolean) : []);

  function registerCategory(name) {
    name = U.cleanCategory(name);
    if (!name) return;
    const st = store.adminState();
    st.deletedCategories = st.deletedCategories.filter((c) => !U.same(c, name));
    if (!S.categories.some((c) => U.same(c, name))) S.categories.push(name);
  }

  async function submitEditPin(e) {
    e.preventDefault();
    const pin = store.pinById(byId('editPinIdInput').value);
    if (!pin) return;
    const id = pin.id;

    pin.title = byId('editPinTitleInput').value.trim();
    pin.category = U.cleanCategory(byId('editPinCategoryInput').value);
    registerCategory(pin.category);
    pin.description = byId('editPinDescInput').value.trim();
    pin.peopleInPhoto = splitPeople(byId('editPinPeopleInput').value);
    pin.eventDate = datePicker.read('editPin');

    if (store.isSuperAdmin()) {
      const author = byId('editPinAuthorInput').value.trim() || 'Grupo';
      const safe = store.isHiddenName(author) ? 'Grupo' : author;
      pin.author = { name: safe, avatar: store.avatarFor(safe) };
    }

    ui.closeDialog('editPinModal');
    ui.renderAll();
    if (S.openPinId === id) ui.openPin(id);
    toast('Foto actualizada', 'fa-check', 'ok');
    await drive.savePinMeta(pin);
  }

  async function submitEditFile(e) {
    e.preventDefault();
    const file = store.fileById(byId('editFileIdInput').value);
    if (!file) return;

    file.title = byId('editFileTitleInput').value.trim();
    file.type = byId('editFileTypeInput').value;
    file.description = byId('editFileDescInput').value.trim();
    if (store.isSuperAdmin()) {
      const author = byId('editFileAuthorInput').value.trim() || 'Grupo';
      file.author = store.isHiddenName(author) ? 'Grupo' : author;
    }

    const keys = drive.metaKeys(file.driveId, file.rawFileName, file.title);
    keys.forEach((k) => {
      S.meta[k] = {
        ...(S.meta[k] || {}),
        subfolder: 'archivos', title: file.title, fileType: file.type,
        description: file.description, authorName: file.author, updatedAt: Date.now(),
      };
    });
    ui.closeDialog('editFileModal');
    ui.renderAll();
    toast('Archivo actualizado', 'fa-check', 'ok');
    await drive.pushDb(keys);
  }

  function openEditProfile() {
    if (!S.user) return;
    closeUserMenu();
    const nameInput = byId('editProfileNameInput');
    nameInput.value = S.user.name || '';
    nameInput.disabled = store.isSuperAdmin();
    byId('editProfileNewPassInput').value = '';
    byId('editProfileConfirmPassInput').value = '';
    byId('editProfileCurrentPassInput').value = '';
    show(byId('editProfileCurrentPassField'), false);
    show(byId('editProfileErrorMsg'), false);
    ui.openDialog('editProfileModal');
  }

  async function submitEditProfile(e) {
    e.preventDefault();
    if (!S.user) return;
    const newName = byId('editProfileNameInput').value.trim();
    const newPass = byId('editProfileNewPassInput').value;
    const confirm = byId('editProfileConfirmPassInput').value;
    const fail = (msg) => { U.setText('editProfileErrorText', msg); show(byId('editProfileErrorMsg'), true); };
    show(byId('editProfileErrorMsg'), false);

    if (!newName) return fail('El nombre de usuario no puede estar vacío.');
    const oldName = S.user.name;
    const oldLower = U.norm(oldName);
    const newLower = U.norm(newName);

    if (S.members.some((m) => U.norm(m.name) === newLower && U.norm(m.name) !== oldLower && (!S.user.id || m.id !== S.user.id))) {
      return fail('Ese nombre de usuario ya está en uso por otro miembro.');
    }
    const currentPass = byId('editProfileCurrentPassInput').value;
    if (newPass) {
      if (newPass.length < 4) return fail('La nueva contraseña debe tener al menos 4 caracteres.');
      if (newPass !== confirm) return fail('Las contraseñas nuevas no coinciden.');
      if (!currentPass) return fail('Escribe tu contraseña actual para confirmar el cambio.');
    }

    const saveBtn = byId('saveEditProfileBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando…';
    try {
      // La contraseña la cambia el script (comprueba la actual); nunca se guarda aquí
      if (newPass) {
        const res = await drive.api('change_password', { current: currentPass, password: newPass });
        if (!res || res.error) return fail((res && res.error) || 'No se pudo cambiar la contraseña.');
      }

      if (store.isSuperAdmin()) {
        if (newPass) toast('Contraseña de administrador actualizada', 'fa-key', 'ok');
        ui.closeDialog('editProfileModal');
        return;
      }

      if (!S.user.id) S.user.id = `user-${Date.now()}`;
      S.user.name = newName;
      const generated = !S.user.avatar || String(S.user.avatar).startsWith('data:image/svg+xml') || String(S.user.avatar).includes('placehold.co/');
      if (generated && oldLower !== newLower) S.user.avatar = U.initialsAvatar(newName); // avatar generado: se actualizan las iniciales

      let found = false;
      S.members.forEach((m) => {
        if ((m.id && m.id === S.user.id) || U.norm(m.name) === oldLower) {
          m.id = S.user.id; m.name = S.user.name; m.avatar = S.user.avatar;
          found = true;
        }
      });
      if (!found) S.members.push({ id: S.user.id, name: S.user.name, avatar: S.user.avatar });

      const touched = [];
      if (oldLower !== newLower) {
        if (S.inspected && U.norm(S.inspected) === oldLower) S.inspected = newName;
        if (S.person && U.norm(S.person) === oldLower) S.person = newName;
        const rename = (list) => list.map((p) => (U.norm(p) === oldLower ? newName : p));

        S.pins.forEach((pin) => {
          if (U.same(pin.author?.name, oldName)) { pin.author.name = newName; pin.author.avatar = S.user.avatar; }
          if (Array.isArray(pin.peopleInPhoto)) pin.peopleInPhoto = rename(pin.peopleInPhoto);
          if (Array.isArray(pin.likes)) pin.likes = rename(pin.likes);
          (pin.comments || []).forEach((c) => { if (U.same(c.author, oldName)) { c.author = newName; c.avatar = S.user.avatar; } });
        });
        S.files.forEach((f) => { if (U.same(f.author, oldName)) f.author = newName; });

        Object.keys(S.meta).forEach((key) => {
          const meta = S.meta[key];
          if (!meta) return;
          let changed = false;
          if (U.same(meta.authorName, oldName)) { meta.authorName = newName; meta.authorAvatar = S.user.avatar; changed = true; }
          if (Array.isArray(meta.peopleInPhoto) && meta.peopleInPhoto.some((p) => U.norm(p) === oldLower)) { meta.peopleInPhoto = rename(meta.peopleInPhoto); changed = true; }
          if (Array.isArray(meta.likes) && meta.likes.some((u) => U.norm(u) === oldLower)) { meta.likes = rename(meta.likes); changed = true; }
          if (Array.isArray(meta.comments)) {
            meta.comments.forEach((c) => { if (U.same(c.author, oldName)) { c.author = newName; c.avatar = S.user.avatar; changed = true; } });
          }
          if (changed) { meta.updatedAt = Date.now(); touched.push(key); }
        });
      }

      ui.closeDialog('editProfileModal');
      ui.renderAll();
      await drive.pushDb(touched, { renamedFrom: oldLower !== newLower ? oldName : null });
      toast(newPass ? 'Perfil y contraseña actualizados' : 'Perfil actualizado', 'fa-user-check', 'ok');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar cambios';
    }
  }

  /* =====================================================================
     Admin: cuentas
     ===================================================================== */

  async function submitAdminAccount(e) {
    e.preventDefault();
    const mode = (e.submitter && e.submitter.dataset.mode) || 'create';
    const username = byId('adminAccountName').value.trim();
    const password = byId('adminAccountPass').value;
    const msg = byId('adminAccountMsg');
    const say = (text, error) => { msg.textContent = text; msg.classList.toggle('is-error', Boolean(error)); show(msg, true); };
    if (!username) return say('Escribe el nombre de la cuenta.', true);
    if (password.length < 4) return say('La contraseña debe tener al menos 4 caracteres.', true);

    const buttons = $$('button', byId('adminAccountForm'));
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const res = await drive.api(mode === 'reset' ? 'set_password' : 'create_user', { username, password });
      if (!res || res.error) return say((res && res.error) || 'No se pudo completar.', true);
      if (mode === 'create') {
        const st = store.adminState();
        st.deletedUsers = st.deletedUsers.filter((u) => !U.same(u, username));
        await drive.sync(true);
        ui.renderAll();
        say(`Cuenta «${username}» creada. Pásale su usuario y la contraseña «${password}».`);
      } else {
        say(`Contraseña de «${username}» restablecida a «${password}». Sus sesiones abiertas se han cerrado.`);
      }
      byId('adminAccountForm').reset();
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  /* =====================================================================
     Imágenes: miniaturas y avatares
     ===================================================================== */

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  const canvasToDataUrl = (canvas, quality) => {
    const webp = canvas.toDataURL('image/webp', quality);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
  };

  async function compressedPreview(src, maxDimension = 1200, quality = 0.85) {
    try {
      const img = await loadImage(src);
      let w = img.naturalWidth || 1200;
      let h = img.naturalHeight || 900;
      if (w > maxDimension || h > maxDimension) {
        if (w > h) { h = Math.round((h * maxDimension) / w); w = maxDimension; }
        else { w = Math.round((w * maxDimension) / h); h = maxDimension; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      return canvasToDataUrl(canvas, quality);
    } catch (err) { return null; }
  }

  async function avatarThumbnail(file, size = 220, quality = 0.8) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      return canvasToDataUrl(canvas, quality);
    } catch (err) { return null; } finally { URL.revokeObjectURL(url); }
  }

  async function updateAvatar(file) {
    if (!S.user || !file) return;
    const avatar = await avatarThumbnail(file);
    if (!avatar) { toast('No se pudo leer la imagen', 'fa-circle-exclamation', 'danger'); return; }

    S.user.avatar = avatar;
    const me = U.norm(S.user.name);
    S.members.forEach((m) => { if (U.norm(m.name) === me) m.avatar = avatar; });
    S.pins.forEach((pin) => {
      if (U.norm(pin.author?.name) === me) pin.author.avatar = avatar;
      (pin.comments || []).forEach((c) => { if (U.norm(c.author) === me) c.avatar = avatar; });
    });

    const touched = [];
    Object.keys(S.meta).forEach((key) => {
      if (key === ADMIN) return;
      const meta = S.meta[key];
      if (!meta) return;
      if (U.norm(meta.authorName) === me) { meta.authorAvatar = avatar; touched.push(key); }
      (meta.comments || []).forEach((c) => { if (U.norm(c.author) === me) { c.avatar = avatar; touched.push(key); } });
    });

    ui.renderAll();
    await drive.pushDb(U.uniq(touched));
    toast('Foto de perfil actualizada', 'fa-camera', 'ok');
  }

  /* =====================================================================
     Selector de fecha del recuerdo (No lo sé / Año / Mes / Día exacto)
     ===================================================================== */

  const datePicker = {
    setPrecision(pre, precision) {
      const box = byId(`${pre}DatePick`);
      box.dataset.precision = precision;
      $$('[data-action="date-precision"]', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === precision)));
      show(byId(`${pre}DateYear`), precision === 'year');
      show(byId(`${pre}DateMonth`), precision === 'month');
      show(byId(`${pre}DateDay`), precision === 'day');
    },
    /** Al cambiar de precisión se conserva lo que ya se sabía (p. ej. el año). */
    switchPrecision(pre, precision) {
      const current = datePicker.read(pre);
      datePicker.setPrecision(pre, precision);
      if (!current) return;
      const [y, m] = current.split('-');
      if (precision === 'year') byId(`${pre}DateYear`).value = y;
      if (precision === 'month' && !byId(`${pre}DateMonth`).value) byId(`${pre}DateMonth`).value = `${y}-${m || '01'}`;
      if (precision === 'day' && !byId(`${pre}DateDay`).value && m) byId(`${pre}DateDay`).value = `${y}-${m}-01`;
      const input = byId({ year: `${pre}DateYear`, month: `${pre}DateMonth`, day: `${pre}DateDay` }[precision] || '');
      if (input) input.focus();
    },
    set(pre, value) {
      const v = U.cleanEventDate(value);
      ['Year', 'Month', 'Day'].forEach((k) => { byId(`${pre}Date${k}`).value = ''; });
      const parts = v ? v.split('-').length : 0;
      const precision = ['none', 'year', 'month', 'day'][parts];
      if (parts === 1) byId(`${pre}DateYear`).value = v;
      if (parts === 2) byId(`${pre}DateMonth`).value = v;
      if (parts === 3) byId(`${pre}DateDay`).value = v;
      datePicker.setPrecision(pre, precision);
    },
    read(pre) {
      const precision = byId(`${pre}DatePick`).dataset.precision;
      if (precision === 'year') {
        const y = parseInt(byId(`${pre}DateYear`).value, 10);
        return y >= 1950 && y <= 2100 ? String(y) : '';
      }
      if (precision === 'month') return U.cleanEventDate(byId(`${pre}DateMonth`).value);
      if (precision === 'day') return U.cleanEventDate(byId(`${pre}DateDay`).value);
      return '';
    },
  };
  ZW.datePicker = datePicker;

  /* =====================================================================
     Subida de fotos
     ===================================================================== */

  const upload = { file: null, previewUrl: null };

  function resetUploadPin() {
    byId('uploadPinForm').reset();
    if (upload.previewUrl && !upload.keep) URL.revokeObjectURL(upload.previewUrl);
    upload.file = null; upload.previewUrl = null; upload.keep = false;
    byId('localFileInput').value = '';
    show(byId('uploadPreviewPlaceholder'), true);
    show(byId('uploadPreviewContainer'), false);
    byId('uploadImagePreview').removeAttribute('src');
    const vp = byId('uploadVideoPreview');
    vp.pause(); vp.removeAttribute('src'); vp.load();
    show(vp, false); show(byId('uploadImagePreview'), true);
    upload.video = null;
    datePicker.set('pin', '');
    U.setText('uploadFileNameText', '');
    show(byId('categoryDropdownList'), false);
    const btn = byId('submitWallPinBtn');
    btn.disabled = false;
    btn.textContent = 'Subir';
  }

  /**
   * Lee duración y saca un fotograma de portada de un vídeo local.
   * Si el navegador no sabe decodificarlo (p. ej. algunos .mov de iPhone), devuelve lo que pueda.
   */
  function readVideoInfo(url) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      let duration = 0; let done = false;
      const finish = (poster) => {
        if (done) return; done = true;
        v.removeAttribute('src'); v.load();
        resolve({ duration, poster: poster || null });
      };
      const timer = setTimeout(() => finish(null), 8000);
      v.addEventListener('loadedmetadata', () => {
        duration = isFinite(v.duration) ? v.duration : 0;
        v.currentTime = Math.min(1, duration / 4 || 0);
      });
      v.addEventListener('seeked', () => {
        clearTimeout(timer);
        try {
          const w = Math.min(720, v.videoWidth || 720);
          const h = Math.round(w * ((v.videoHeight || 9) / (v.videoWidth || 16)));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          finish(c.toDataURL('image/jpeg', 0.72));
        } catch (e) { finish(null); }
      });
      v.addEventListener('error', () => { clearTimeout(timer); finish(null); });
      v.src = url;
    });
  }

  async function pickVideo(file) {
    if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
    upload.file = file;
    upload.previewUrl = URL.createObjectURL(file);
    upload.video = { duration: 0, poster: null, pending: true };
    const vp = byId('uploadVideoPreview');
    show(byId('uploadPreviewPlaceholder'), false);
    show(byId('uploadPreviewContainer'), true);
    show(byId('uploadImagePreview'), false);
    show(vp, true);
    vp.src = upload.previewUrl;
    U.setText('uploadFileNameText', `${file.name} · ${U.formatBytes(file.size)}`);

    const info = await readVideoInfo(upload.previewUrl);
    if (upload.file !== file) return; // se eligió otro archivo mientras tanto
    upload.video = { ...info, pending: false };
    const max = C.galleryVideoMaxSeconds;
    if (info.duration && info.duration > max + 1) {
      toast(`El vídeo dura ${U.formatDuration(info.duration)}. En la galería caben hasta ${U.formatDuration(max)}; los largos, mejor en el Repositorio.`, 'fa-circle-exclamation', 'danger');
      resetUploadPin();
      return;
    }
    if (info.duration) U.setText('uploadFileNameText', `${file.name} · ${U.formatDuration(info.duration)} · ${U.formatBytes(file.size)}`);
  }

  function pickPhoto(file) {
    if (!file) return;
    if (U.isValidVideoFile(file) && !U.isValidPhotoFile(file)) { pickVideo(file); return; }
    if (!U.isValidPhotoFile(file)) {
      toast('En la galería solo caben fotos y vídeos', 'fa-circle-exclamation', 'danger');
      byId('localFileInput').value = '';
      return;
    }
    if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
    upload.file = file;
    upload.previewUrl = URL.createObjectURL(file);
    show(byId('uploadPreviewPlaceholder'), false);
    show(byId('uploadPreviewContainer'), true);
    show(byId('uploadVideoPreview'), false);
    show(byId('uploadImagePreview'), true);
    byId('uploadImagePreview').src = upload.previewUrl;
    U.setText('uploadFileNameText', file.name);
  }

  function openUploadPin() {
    ui.renderUploadPeople();
    ui.openDialog('uploadPinModal');
  }

  async function submitUploadPin(e) {
    e.preventDefault();
    if (!upload.file) { toast('Elige una foto o un vídeo primero', 'fa-circle-exclamation', 'danger'); return; }
    if (upload.video && upload.video.pending) { toast('Un momento, preparando el vídeo…', 'fa-hourglass-half'); return; }
    if (upload.video) { submitUploadVideo(); return; }

    const btn = byId('submitWallPinBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Subiendo…';

    try {
      const file = upload.file;
      const localUrl = upload.previewUrl;
      const title = byId('pinTitleInput').value.trim();
      const category = U.cleanCategory(byId('pinCategoryInput').value);
      const description = byId('pinDescInput').value.trim();
      const people = splitPeople(byId('pinPeopleInput').value);
      const eventDate = datePicker.read('pin');
      registerCategory(category);

      const mime = file.type || 'image/jpeg';
      const ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const filename = `photo_${Date.now()}.${ext}`;
      const preview = await compressedPreview(localUrl, 1200, 0.85);
      const base64 = await drive.blobToBase64(file);

      toast('Subiendo la foto en alta calidad…', 'fa-cloud-arrow-up');
      const driveId = await drive.uploadViaBridge(filename, mime, base64, 'fotos');
      if (driveId) S.fullImages[driveId] = localUrl;

      const now = Date.now();
      const admin = store.isSuperAdmin();
      const authorName = admin ? 'Grupo' : S.user.name;
      const pin = {
        id: `pin-${driveId || now}`,
        driveId: driveId || null,
        rawFileName: filename,
        title, description, category,
        mediaType: 'image',
        eventDate,
        ratioLabel: 'Original',
        mediaUrl: driveId ? drive.thumbnailUrl(driveId) : localUrl,
        fullLocalUrl: localUrl,
        localPreviewUrl: preview || localUrl,
        author: { name: authorName, avatar: admin ? store.avatarFor('Grupo') : S.user.avatar },
        peopleInPhoto: people,
        timestamp: U.formatDateTime(now),
        createdAt: now,
        likes: [], comments: [], deletedCommentIds: [],
      };
      if (driveId) S.meta[driveId] = { previewDataUrl: preview };

      // Se limpian los filtros para que la foto recién subida se vea enseguida
      S.category = 'all'; S.person = ''; S.query = ''; S.year = 'all';
      byId('searchInput').value = '';
      show(byId('clearSearchBtn'), false);

      S.pins.unshift(pin);
      upload.keep = true; // la URL local se sigue usando como imagen completa
      ui.closeDialog('uploadPinModal');
      ui.renderAll();
      if (S.view !== 'wall') switchView('wall');

      await drive.savePinMeta(pin);
      await drive.sync(true);
      toast('Foto subida y sincronizada', 'fa-check', 'ok');
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Subir';
      toast((err && err.userMessage) || 'Error al subir la foto', 'fa-triangle-exclamation', 'danger');
    }
  }

  async function submitUploadVideo() {
    const btn = byId('submitWallPinBtn');
    const cancel = byId('uploadPinCancelBtn');
    btn.disabled = true; cancel.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Subiendo…';
    const progress = progressTracker('uploadPin');

    try {
      const file = upload.file;
      const localUrl = upload.previewUrl;
      const { duration, poster } = upload.video;
      const title = byId('pinTitleInput').value.trim();
      const category = U.cleanCategory(byId('pinCategoryInput').value);
      const description = byId('pinDescInput').value.trim();
      const people = splitPeople(byId('pinPeopleInput').value);
      const eventDate = datePicker.read('pin');
      registerCategory(category);

      const ext = ((file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '')) || 'mp4';
      const mime = file.type || (ext === 'mov' ? 'video/quicktime' : `video/${ext}`);
      const filename = `video_${Date.now()}.${ext}`;
      const named = new File([file], filename, { type: mime });

      progress.start(`Subiendo ${file.name}…`);
      const { driveId } = await drive.upload(named, filename, 'fotos', progress.update);
      progress.label('Guardando…');

      const now = Date.now();
      const admin = store.isSuperAdmin();
      const authorName = admin ? 'Grupo' : S.user.name;
      const pin = {
        id: `pin-${driveId || now}`,
        driveId: driveId || null,
        rawFileName: filename,
        title, description, category,
        mediaType: 'video',
        eventDate,
        duration: Math.round(duration || 0),
        ratioLabel: U.formatBytes(file.size),
        mediaUrl: driveId ? drive.thumbnailUrl(driveId) : '',
        fullLocalUrl: null,
        localVideoUrl: localUrl,
        localPreviewUrl: poster,
        author: { name: authorName, avatar: admin ? store.avatarFor('Grupo') : S.user.avatar },
        peopleInPhoto: people,
        timestamp: U.formatDateTime(now),
        createdAt: now,
        likes: [], comments: [], deletedCommentIds: [],
      };
      if (driveId) S.meta[driveId] = { previewDataUrl: poster };

      S.category = 'all'; S.person = ''; S.query = ''; S.year = 'all'; S.media = 'all';
      byId('searchInput').value = '';
      show(byId('clearSearchBtn'), false);

      S.pins.unshift(pin);
      upload.keep = true; // el vídeo local se sigue usando para reproducir al instante
      progress.end(); cancel.disabled = false;
      ui.closeDialog('uploadPinModal');
      ui.renderAll();
      if (S.view !== 'wall') switchView('wall');

      await drive.savePinMeta(pin);
      await drive.sync(true);
      toast('Vídeo subido y sincronizado', 'fa-check', 'ok');
    } catch (err) {
      progress.end(); cancel.disabled = false;
      btn.disabled = false;
      btn.textContent = 'Subir';
      toast((err && err.userMessage) || 'Error al subir el vídeo', 'fa-triangle-exclamation', 'danger');
    }
  }

  /* =====================================================================
     Subida de archivos al repositorio
     ===================================================================== */

  let pendingRepoFile = null;

  function resetAddFile() {
    byId('addFileForm').reset();
    byId('modalRepoFileInput').value = '';
    pendingRepoFile = null;
    U.setText('modalRepoFileLabel', 'Pulsa para elegir el archivo *');
    const btn = byId('submitAddFileBtn');
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Subir al repositorio';
  }

  function pickRepoFile(file) {
    if (!file) return;
    pendingRepoFile = file;
    U.setText('modalRepoFileLabel', file.name);
    byId('fileTitleInput').value = file.name;
    byId('fileTypeInput').value = U.detectFileType(file.name, file.type);
  }


  /* ---------- Progreso de subida ---------- */

  let uploadsInFlight = 0;
  const baseTitle = document.title;

  /** Pinta una barra de progreso (ids con prefijo) con MB, velocidad y tiempo restante. */
  function progressTracker(prefix) {
    const box = byId(`${prefix}ProgressBox`);
    const bar = byId(`${prefix}ProgressBar`);
    const t0 = Date.now();
    let speed = 0; let lastT = t0; let lastSent = 0;

    const fmtTime = (s) => {
      if (!isFinite(s) || s <= 0) return '';
      if (s < 60) return `Quedan ${Math.max(1, Math.round(s))} s`;
      if (s < 3600) return `Quedan ~${Math.round(s / 60)} min`;
      const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60);
      return `Quedan ~${h} h ${m} min`;
    };

    const api = {
      start(label) {
        uploadsInFlight += 1;
        show(box, true);
        box.classList.add('is-indeterminate');
        bar.style.width = '0%';
        U.setText(`${prefix}StatusText`, label || 'Preparando…');
        U.setText(`${prefix}PercentText`, '');
        U.setText(`${prefix}Bytes`, ''); U.setText(`${prefix}Eta`, '');
      },
      label(text) { U.setText(`${prefix}StatusText`, text); },
      update(pct, sent, total) {
        box.classList.remove('is-indeterminate');
        bar.style.width = `${pct}%`;
        U.setText(`${prefix}PercentText`, `${pct}%`);
        document.title = `${pct}% · Subiendo · ${baseTitle}`;
        if (!sent || !total) return;
        const now = Date.now();
        if (now - lastT >= 1000 || sent === total) {
          const inst = (sent - lastSent) / ((now - lastT) / 1000);
          speed = speed ? speed * 0.7 + inst * 0.3 : inst; // media suavizada
          lastT = now; lastSent = sent;
        }
        U.setText(`${prefix}Bytes`, `${U.formatBytes(sent)} de ${U.formatBytes(total)}${speed > 0 ? ` · ${U.formatBytes(speed)}/s` : ''}`);
        U.setText(`${prefix}Eta`, sent >= total ? 'Guardando…' : (speed > 0 && now - t0 > 2000 ? fmtTime((total - sent) / speed) : ''));
      },
      end() {
        uploadsInFlight = Math.max(0, uploadsInFlight - 1);
        show(box, false);
        box.classList.remove('is-indeterminate');
        if (!uploadsInFlight) document.title = baseTitle;
      },
    };
    return api;
  }

  // Avisa antes de cerrar la pestaña con una subida en marcha
  window.addEventListener('beforeunload', (e) => {
    if (uploadsInFlight) { e.preventDefault(); e.returnValue = ''; }
  });

  async function submitAddFile(e) {
    e.preventDefault();
    if (!pendingRepoFile) { toast('Selecciona un archivo', 'fa-circle-exclamation', 'danger'); return; }

    const btn = byId('submitAddFileBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Subiendo…';
    const progress = progressTracker('addFile');

    try {
      const file = pendingRepoFile;
      const title = byId('fileTitleInput').value.trim();
      const type = byId('fileTypeInput').value;
      const description = byId('fileDescInput').value.trim();

      progress.start(`Subiendo ${file.name}…`);
      byId('addFileCancelBtn').disabled = true;
      const outcome = await drive.upload(file, title, 'archivos', progress.update);
      progress.label('Sincronizando…');
      const driveId = outcome.driveId;
      const localUrl = URL.createObjectURL(file);
      const now = Date.now();
      const author = store.isSuperAdmin() ? 'Grupo' : S.user.name;

      const record = { subfolder: 'archivos', title, fileType: type, description, authorName: author, createdAt: now, updatedAt: now };
      if (driveId) S.meta[driveId] = record;
      S.meta[title] = record;

      S.repoType = 'all'; S.repoQuery = '';
      byId('repoSearchInput').value = '';

      S.files.unshift({
        id: `file-${driveId || now}`, rawFileName: file.name, title, folder: 'archivos', type,
        size: U.formatBytes(file.size), author, description,
        url: driveId ? drive.embedUrl(driveId) : localUrl, localUrl, driveId, date: U.formatDateTime(now),
      });

      progress.end();
      byId('addFileCancelBtn').disabled = false;
      ui.closeDialog('addFileModal');
      ui.renderAll();
      await drive.pushDb([driveId, title].filter(Boolean));
      await drive.sync(true);
      toast('Archivo subido y sincronizado', 'fa-check', 'ok');
    } catch (err) {
      progress.end();
      byId('addFileCancelBtn').disabled = false;
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Subir al repositorio';
      toast((err && err.userMessage) || 'Error al subir el archivo', 'fa-triangle-exclamation', 'danger');
    }
  }

  async function uploadDirect(fileList) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
    const input = byId('directRepoFileInput');
    const progress = progressTracker('directUpload');
    progress.start('Preparando…');
    const author = (S.user && !store.isSuperAdmin()) ? S.user.name : 'Grupo';
    const changed = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        progress.label(`Subiendo ${file.name}${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}…`);
        const outcome = await drive.upload(file, file.name, 'archivos', progress.update);
        const driveId = outcome.driveId;
        const localUrl = URL.createObjectURL(file);
        const description = `Subido por ${author}.`;
        if (driveId) {
          S.meta[driveId] = { subfolder: 'archivos', title: file.name, description, authorName: author, createdAt: Date.now(), updatedAt: Date.now() };
          changed.push(driveId);
        }
        S.files.unshift({
          id: `file-${driveId || `${Date.now()}-${i}`}`, rawFileName: file.name, title: file.name, folder: 'archivos',
          type: U.detectFileType(file.name, file.type), size: U.formatBytes(file.size), author, description,
          url: driveId ? drive.embedUrl(driveId) : localUrl, localUrl, driveId, date: U.formatDateTime(Date.now()),
        });
      }
      await drive.pushDb(changed);
      await drive.sync(true);
      ui.renderAll();
      toast('Archivos subidos y sincronizados', 'fa-check', 'ok');
    } catch (err) {
      toast((err && err.userMessage) || 'Error en la subida', 'fa-triangle-exclamation', 'danger');
    } finally {
      progress.end();
      input.value = '';
    }
  }

  /* =====================================================================
     Modo gala (pase de diapositivas)
     ===================================================================== */

  const slides = { list: [], index: 0, timer: null, playing: true, front: 'A' };

  function slideDelay() { return C.slideshowIntervalMs; }

  function renderSlide() {
    const pin = slides.list[slides.index];
    if (!pin) return;
    const stage = byId('slideVideo');
    stage.innerHTML = '';
    show(stage, false);
    byId('slideshowModal').querySelector('.slides').classList.remove('is-video');
    slides.video = false;

    if (store.isVideo(pin)) {
      // Los vídeos se reproducen enteros y al terminar se pasa al siguiente recuerdo
      slides.video = true;
      byId('slideshowModal').querySelector('.slides').classList.add('is-video');
      byId('slideImgA').classList.remove('is-active');
      byId('slideImgB').classList.remove('is-active');
      show(stage, true);
      ui.mountVideo(stage, pin, {
        className: 'slides__media',
        onEnded: () => { if (slides.playing) stepSlide(1); },
        onFallback: () => U.setText('slideAuthor', `Subido por @${pin.author?.name || 'Grupo'} · pulsa → para continuar`),
      });
      U.setText('slideTitle', pin.title);
      U.setText('slideAuthor', [U.formatEventDate(pin.eventDate), `Subido por @${pin.author?.name || 'Grupo'}`].filter(Boolean).join(' · '));
      U.setText('slideCategory', pin.category ? `#${pin.category}` : '');
      U.setText('slideCounter', `${slides.index + 1} / ${slides.list.length}`);
      return;
    }

    const incoming = byId(slides.front === 'A' ? 'slideImgB' : 'slideImgA');
    const outgoing = byId(slides.front === 'A' ? 'slideImgA' : 'slideImgB');
    const reveal = () => {
      incoming.classList.add('is-active');
      outgoing.classList.remove('is-active');
      slides.front = slides.front === 'A' ? 'B' : 'A';
    };
    incoming.dataset.fallbackStep = '0';
    incoming.dataset.driveId = pin.driveId || '';
    incoming.alt = pin.title;
    incoming.onload = reveal;
    incoming.src = store.pinImageUrl(pin);
    if (incoming.complete && incoming.naturalWidth) reveal();

    U.setText('slideTitle', pin.title);
    U.setText('slideAuthor', [U.formatEventDate(pin.eventDate), `Subido por @${pin.author?.name || 'Grupo'}`].filter(Boolean).join(' · '));
    U.setText('slideCategory', pin.category ? `#${pin.category}` : '');
    U.setText('slideCounter', `${slides.index + 1} / ${slides.list.length}`);

    const bar = byId('slideProgress');
    bar.style.animation = 'none';
    void bar.offsetWidth; // reinicia la animación
    bar.style.animation = `slideProgress ${slideDelay()}ms linear forwards`;
    bar.style.animationPlayState = slides.playing ? 'running' : 'paused';
  }

  function scheduleNext() {
    clearTimeout(slides.timer);
    if (!slides.playing || slides.video) return; // un vídeo avanza solo al terminar
    slides.timer = setTimeout(() => stepSlide(1), slideDelay());
  }

  function stepSlide(direction) {
    if (!slides.list.length) return;
    slides.index = (slides.index + direction + slides.list.length) % slides.list.length;
    renderSlide();
    scheduleNext();
  }

  function setPlaying(playing) {
    slides.playing = playing;
    const btn = byId('slidePlayBtn');
    btn.innerHTML = `<i class="fa-solid ${playing ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i>`;
    btn.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
    byId('slideProgress').style.animationPlayState = playing ? 'running' : 'paused';
    const vid = byId('slideVideo').querySelector('video');
    if (slides.video && vid) { if (playing) vid.play().catch(() => {}); else vid.pause(); scheduleNext(); return; }
    if (playing) renderSlide(); // reinicia el temporizador y la barra
    scheduleNext();
  }

  function startSlideshow() {
    const list = store.filteredPins();
    if (!list.length) return;
    slides.list = list;
    slides.index = 0;
    slides.playing = true;
    slides.front = 'A';
    byId('slideImgA').classList.remove('is-active');
    byId('slideImgB').classList.remove('is-active');
    ui.openDialog('slideshowModal');
    setPlaying(true);
  }

  function stopSlideshow() {
    clearTimeout(slides.timer);
    byId('slideVideo').innerHTML = '';
    slides.video = false;
    slides.timer = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  function toggleFullscreen() {
    const dialog = byId('slideshowModal');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (dialog.requestFullscreen) dialog.requestFullscreen().catch(() => {});
  }

  /* =====================================================================
     Acciones delegadas (data-action)
     ===================================================================== */

  const actions = {
    'open-pin': (el) => ui.openPin(el.dataset.id),
    'like-pin': (el) => toggleLike(el.dataset.id),
    'download-pin': (el) => downloadPin(el.dataset.id),
    'open-profile': (el) => openProfile(el.dataset.name),
    'inspect-member': (el) => { S.inspected = el.dataset.name; ui.renderProfile(); },
    'pick-member': (el) => {
      S.inspected = el.dataset.name;
      ui.closeDialog('memberPickerModal');
      ui.renderProfile();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    'date-precision': (el) => datePicker.switchPrecision(el.dataset.target, el.dataset.value),
    'filter-media': (el) => { S.media = el.dataset.value; ui.renderFilters(); ui.renderWall(); },
    'filter-category': (el) => { S.category = el.dataset.value; ui.renderFilters(); ui.renderWall(); },
    'filter-person': (el) => {
      const v = el.dataset.value;
      S.person = v && U.same(S.person, v) ? '' : v;
      ui.renderFilters(); ui.renderWall();
    },
    'filter-year': (el) => { S.year = el.dataset.value; ui.renderFilters(); ui.renderWall(); },
    'clear-filter': (el) => {
      const k = el.dataset.key;
      if (k === 'media' || k === 'all') S.media = 'all';
      if (k === 'category' || k === 'all') S.category = 'all';
      if (k === 'person' || k === 'all') S.person = '';
      if (k === 'year' || k === 'all') S.year = 'all';
      ui.renderFilters(); ui.renderWall();
    },
    'toggle-likers': () => {
      S.likesExpanded = !S.likesExpanded;
      const pin = store.pinById(S.openPinId);
      if (pin) ui.updateLikesUI(pin);
    },
    'toggle-viewer-people': () => {
      S.peopleExpanded = !S.peopleExpanded;
      const pin = store.pinById(S.openPinId);
      if (pin) ui.renderPeopleTags(pin);
    },
    'filter-person-from-viewer': (el) => {
      S.person = el.dataset.value;
      ui.closeDialog('pinDetailModal');
      ui.renderFilters(); ui.renderWall();
      toast(`Mostrando fotos donde sale @${S.person}`, 'fa-user-tag');
    },
    'filter-repo-type': (el) => { S.repoType = el.dataset.value; ui.renderRepoTabs(); ui.renderRepoFiles(); },

    'play-file': (el) => ui.openRepoPlayer(el.dataset.id),
    'download-file': (el) => downloadFile(el.dataset.id),
    'edit-file': (el) => ui.openEditFile(el.dataset.id),
    'edit-pin': (el) => ui.openEditPin(el.dataset.id),
    'request-delete': (el) => ui.requestDelete(el.dataset.type, el.dataset.id),
    'delete-comment': (el) => deleteComment(Number(el.dataset.index)),

    'add-person': (el) => {
      const input = byId('pinPeopleInput');
      const names = splitPeople(input.value);
      if (!names.some((n) => U.same(n, el.dataset.name))) { names.push(el.dataset.name); input.value = names.join(', '); }
    },
    'toggle-person': (el) => {
      const input = byId('editPinPeopleInput');
      const names = splitPeople(input.value);
      const idx = names.findIndex((n) => U.same(n, el.dataset.value));
      if (idx === -1) names.push(el.dataset.value); else names.splice(idx, 1);
      input.value = names.join(', ');
    },
    'set-author': (el) => { byId('editPinAuthorInput').value = el.dataset.value; },
    'set-file-author': (el) => { byId('editFileAuthorInput').value = el.dataset.value; },
    'set-edit-category': (el) => { byId('editPinCategoryInput').value = el.dataset.value; },

    'select-category': (el) => { byId('pinCategoryInput').value = el.dataset.value; show(byId('categoryDropdownList'), false); },
    'create-category': (el) => {
      const name = el.dataset.value.trim();
      if (name) { registerCategory(name); drive.pushDb([ADMIN]); }
      byId('pinCategoryInput').value = name;
      ui.renderCategoryPills();
      show(byId('categoryDropdownList'), false);
      toast(`Categoría «#${name}» creada`, 'fa-hashtag');
    },
  };

  /* =====================================================================
     Eventos
     ===================================================================== */

  function bindEvents() {
    // Delegación general
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el && actions[el.dataset.action]) actions[el.dataset.action](el, e);

      const closer = e.target.closest('[data-close-dialog]');
      if (closer) closer.closest('dialog')?.close();

      if (!e.target.closest('.menu')) closeUserMenu();
      if (!e.target.closest('#categoryComboboxWrapper')) show(byId('categoryDropdownList'), false);
    });

    // Teclado: Enter/Espacio sobre tarjetas, y navegación del visor y del modo gala
    document.addEventListener('keydown', (e) => {
      const el = e.target;
      if ((e.key === 'Enter' || e.key === ' ') && el.matches?.('[role="button"][data-action], .dropzone') && el === e.target) {
        e.preventDefault();
        el.click();
        return;
      }
      if (/INPUT|TEXTAREA|SELECT/.test(el.tagName)) return;

      if (byId('slideshowModal').open) {
        if (e.key === 'ArrowRight') stepSlide(1);
        else if (e.key === 'ArrowLeft') stepSlide(-1);
        else if (e.key === ' ') { e.preventDefault(); setPlaying(!slides.playing); }
        else if (e.key.toLowerCase() === 'f') toggleFullscreen();
      } else if (byId('pinDetailModal').open) {
        if (e.key === 'ArrowRight') navigateViewer(1);
        else if (e.key === 'ArrowLeft') navigateViewer(-1);
      }
      if (e.key === 'Escape') closeUserMenu();
    });

    // Imágenes: fundido de entrada y alternativas si una miniatura de Drive falla
    document.addEventListener('load', (e) => {
      if (e.target.tagName === 'IMG' && e.target.classList.contains('tile__img')) e.target.classList.add('is-loaded');
    }, true);
    document.addEventListener('error', (e) => {
      const t = e.target;
      if (t.tagName === 'IMG' && t.dataset.driveId) drive.handleImgError(t);
    }, true);

    // Diálogos: cierre por fondo en los visores y limpieza al cerrar
    $$('dialog.modal').forEach((dialog) => {
      if (dialog.matches('.modal--viewer, .modal--stage, .modal--small, .modal--wide')) {
        dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
      }
    });
    byId('pinDetailModal').addEventListener('close', () => {
      byId('modalMediaContainer').innerHTML = '';
      S.openPinId = null;
    });
    byId('repoMediaPlayerModal').addEventListener('close', () => { byId('playerModalBody').innerHTML = ''; });
    byId('uploadPinModal').addEventListener('close', resetUploadPin);
    byId('addFileModal').addEventListener('close', resetAddFile);
    // Con una subida en marcha, Esc no cierra el diálogo (la barra quedaría oculta)
    byId('addFileModal').addEventListener('cancel', (e) => { if (byId('addFileCancelBtn').disabled) e.preventDefault(); });
    byId('uploadPinModal').addEventListener('cancel', (e) => { if (byId('uploadPinCancelBtn').disabled) e.preventDefault(); });
    byId('slideshowModal').addEventListener('close', stopSlideshow);

    // Acceso
    byId('loginForm').addEventListener('submit', submitAuth);
    const toggleType = (btnId, inputId) => byId(btnId).addEventListener('click', () => {
      const input = byId(inputId);
      input.type = input.type === 'password' ? 'text' : 'password';
    });
    toggleType('togglePassBtn', 'loginPassword');
    toggleType('toggleEditProfilePassBtn', 'editProfileNewPassInput');
    byId('editProfileNewPassInput').addEventListener('input', (e) => show(byId('editProfileCurrentPassField'), Boolean(e.target.value)));

    // Panel admin: crear cuentas y restablecer contraseñas
    byId('adminAccountForm').addEventListener('submit', submitAdminAccount);

    // Navegación
    byId('navTabWall').addEventListener('click', () => switchView('wall'));
    byId('navTabRepo').addEventListener('click', () => switchView('repo'));
    byId('navTabProfile').addEventListener('click', () => { if (S.user) S.inspected = S.user.name; switchView('profile'); });
    byId('brandHomeBtn').addEventListener('click', () => switchView('wall'));
    window.addEventListener('popstate', () => switchView(viewFromHash() || 'wall', { push: false }));

    // Menú de usuario
    byId('userMenuBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleUserMenu(); });
    byId('openProfileFromMenuBtn').addEventListener('click', () => { closeUserMenu(); if (S.user) S.inspected = S.user.name; switchView('profile'); });
    byId('openEditProfileFromMenuBtn').addEventListener('click', openEditProfile);
    byId('openEditProfileBtn').addEventListener('click', openEditProfile);
    byId('switchUserBtn').addEventListener('click', logout);
    const openAdmin = () => { if (!store.isSuperAdmin()) return; closeUserMenu(); ui.renderAdmin(); ui.openDialog('adminControlModal'); };
    byId('openAdminPanelBtn').addEventListener('click', openAdmin);
    byId('openAdminFromMenuBtn').addEventListener('click', openAdmin);
    byId('editProfileForm').addEventListener('submit', submitEditProfile);
    byId('adminDeleteUserFromProfileBtn').addEventListener('click', (e) => ui.requestDelete('user', e.currentTarget.dataset.id));
    byId('backToMyOwnProfileBtn').addEventListener('click', () => { if (S.user) { S.inspected = S.user.name; ui.renderProfile(); } });

    // Perfil
    ['Photos', 'Tagged', 'Files', 'Likes', 'Comments'].forEach((name) => {
      byId(`profileSubTab${name}`).addEventListener('click', () => ui.switchProfileTab(name.toLowerCase()));
    });
    byId('changeAvatarBtn').addEventListener('click', () => byId('avatarFileInput').click());
    byId('avatarFileInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file && U.isValidPhotoFile(file)) updateAvatar(file);
      else if (file) toast('Selecciona una imagen válida', 'fa-circle-exclamation', 'danger');
      e.target.value = '';
    });

    // Sincronización
    byId('headerSyncNowBtn').addEventListener('click', () => drive.sync(false));
    byId('syncDriveNowBtn').addEventListener('click', () => drive.sync(false));
    byId('closePermissionBannerBtn').addEventListener('click', () => show(byId('drivePermissionBanner'), false));

    // Galería: búsqueda y filtros
    let searchTimer;
    const search = byId('searchInput');
    search.addEventListener('input', () => {
      S.query = search.value;
      show(byId('clearSearchBtn'), Boolean(S.query));
      clearTimeout(searchTimer);
      searchTimer = setTimeout(ui.renderWall, 120);
    });
    byId('clearSearchBtn').addEventListener('click', () => {
      search.value = ''; S.query = ''; show(byId('clearSearchBtn'), false); ui.renderWall(); search.focus();
    });
    byId('sortSelect').addEventListener('change', (e) => { S.sort = e.target.value; ui.renderWall(); });
    byId('resetFiltersBtn').addEventListener('click', () => {
      S.category = 'all'; S.person = ''; S.query = ''; S.year = 'all'; S.media = 'all';
      search.value = ''; show(byId('clearSearchBtn'), false);
      ui.renderFilters(); ui.renderWall();
    });

    // Panel de filtros
    byId('openFiltersBtn').addEventListener('click', () => {
      byId('personFilterSearch').value = '';
      ui.renderFilters();
      ui.openDialog('filtersModal');
    });
    byId('personFilterSearch').addEventListener('input', () => ui.renderPersonChips());
    byId('memberPickerBtn').addEventListener('click', () => {
      byId('memberPickerSearch').value = '';
      ui.renderMemberPicker();
      ui.openDialog('memberPickerModal');
    });
    byId('memberPickerSearch').addEventListener('input', () => ui.renderMemberPicker());
    byId('modalDescToggle').addEventListener('click', (e) => {
      const desc = byId('modalPinDescription');
      const clamped = desc.classList.toggle('is-clamped');
      e.currentTarget.textContent = clamped ? 'Ver más' : 'Ver menos';
    });
    byId('clearFiltersBtn').addEventListener('click', () => {
      S.category = 'all'; S.person = ''; S.year = 'all'; S.media = 'all';
      ui.renderFilters(); ui.renderWall();
    });
    byId('startSlideshowBtn').addEventListener('click', startSlideshow);

    let lastCols = ui.columnCount();
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const cols = ui.columnCount();
        if (cols !== lastCols) { lastCols = cols; ui.renderWall(); }
      }, 150);
    });

    // Repositorio
    byId('repoSearchInput').addEventListener('input', (e) => { S.repoQuery = e.target.value; ui.renderRepoFiles(); });
    byId('viewGridRepoBtn').addEventListener('click', () => { S.repoLayout = 'grid'; ui.renderRepoFiles(); });
    byId('viewListRepoBtn').addEventListener('click', () => { S.repoLayout = 'list'; ui.renderRepoFiles(); });

    const dropzone = byId('directRepoDropzone');
    const directInput = byId('directRepoFileInput');
    dropzone.addEventListener('click', () => { directInput.value = ''; directInput.click(); });
    directInput.addEventListener('change', (e) => uploadDirect(e.target.files));
    bindDrop(dropzone, uploadDirect);

    byId('openAddFileModalBtn').addEventListener('click', () => { resetAddFile(); ui.openDialog('addFileModal'); });
    const repoDrop = byId('modalRepoFileDrop');
    const repoInput = byId('modalRepoFileInput');
    repoDrop.addEventListener('click', () => { repoInput.value = ''; repoInput.click(); });
    repoInput.addEventListener('change', (e) => pickRepoFile(e.target.files && e.target.files[0]));
    bindDrop(repoDrop, (files) => pickRepoFile(files[0]));
    byId('addFileForm').addEventListener('submit', submitAddFile);

    // Subida de fotos
    byId('openUploadModalBtn').addEventListener('click', openUploadPin);
    byId('emptyUploadFirstPinBtn').addEventListener('click', openUploadPin);
    const photoDrop = byId('localFileUploadArea');
    const photoInput = byId('localFileInput');
    photoDrop.addEventListener('click', () => { photoInput.value = ''; photoInput.click(); });
    photoInput.addEventListener('change', (e) => pickPhoto(e.target.files && e.target.files[0]));
    bindDrop(photoDrop, (files) => pickPhoto(files[0]));
    byId('uploadPinForm').addEventListener('submit', submitUploadPin);

    const catInput = byId('pinCategoryInput');
    const openCombo = () => { ui.renderComboboxOptions(catInput.value); show(byId('categoryDropdownList'), true); };
    catInput.addEventListener('focus', openCombo);
    catInput.addEventListener('input', openCombo);
    byId('toggleCategoryDropdownBtn').addEventListener('click', () => {
      const list = byId('categoryDropdownList');
      if (list.hidden) openCombo(); else show(list, false);
    });

    // Visor de foto
    byId('prevPinBtn').addEventListener('click', () => navigateViewer(-1));
    byId('nextPinBtn').addEventListener('click', () => navigateViewer(1));
    byId('modalLikeBtn').addEventListener('click', () => { if (S.openPinId) toggleLike(S.openPinId); });
    byId('modalDownloadPinBtn').addEventListener('click', () => { if (S.openPinId) downloadPin(S.openPinId); });
    byId('modalAuthorProfileBtn').addEventListener('click', (e) => openProfile(e.currentTarget.dataset.name));
    byId('modalEditOwnPinBtn').addEventListener('click', () => { if (S.openPinId) ui.openEditPin(S.openPinId); });
    byId('modalDeleteOwnPinBtn').addEventListener('click', () => { if (S.openPinId) ui.requestDelete('pin', S.openPinId); });
    byId('commentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = byId('commentInput');
      addComment(input.value);
      input.value = '';
    });
    byId('playerModalDownloadBtn').addEventListener('click', (e) => {
      e.preventDefault();
      downloadFile(e.currentTarget.dataset.id);
    });

    // Deslizar con el dedo en el visor (móvil)
    const stage = byId('modalMediaContainer');
    let startX = 0; let startY = 0;
    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) { startX = e.touches[0].clientX; startY = e.touches[0].clientY; }
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) navigateViewer(dx > 0 ? -1 : 1);
    }, { passive: true });

    // Edición y borrado
    byId('editPinForm').addEventListener('submit', submitEditPin);
    byId('editFileForm').addEventListener('submit', submitEditFile);
    byId('executeDeleteBtn').addEventListener('click', executeDelete);

    // Modo gala
    byId('slidePrevBtn').addEventListener('click', () => stepSlide(-1));
    byId('slideNextBtn').addEventListener('click', () => stepSlide(1));
    byId('slidePlayBtn').addEventListener('click', () => setPlaying(!slides.playing));
    byId('slideFullscreenBtn').addEventListener('click', toggleFullscreen);
  }

  /** Arrastrar y soltar sobre una zona. */
  function bindDrop(zone, onFiles) {
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('is-over'); }));
    zone.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) onFiles(e.dataTransfer.files); });
  }

  /* =====================================================================
     Sincronización: reacciones de la interfaz
     ===================================================================== */

  function bindBus() {
    bus.on('sync:start', ({ silent }) => {
      byId('headerSyncIcon').classList.add('fa-spin');
      if (!silent) toast('Sincronizando con Google Drive…', 'fa-arrows-rotate');
    });
    bus.on('sync:end', () => byId('headerSyncIcon').classList.remove('fa-spin'));
    bus.on('sync:done', ({ silent }) => {
      ui.renderAll();
      if (S.openPinId) {
        const pin = store.pinById(S.openPinId);
        if (pin) { ui.updateLikesUI(pin); ui.renderComments(pin); ui.renderPeopleTags(pin); ui.setViewerTools(pin); }
      }
      if (!silent) toast(`Sincronizado: ${S.pins.length} fotos y ${S.files.length} archivos`, 'fa-check', 'ok');
    });
    bus.on('sync:error', ({ silent }) => {
      ui.renderAll();
      if (!silent) toast('No se pudo sincronizar con Google Drive', 'fa-triangle-exclamation', 'danger');
    });
    bus.on('session:ended', () => endSession('Tu cuenta ya no existe.'));
    bus.on('auth:rejected', () => {
      if (S.user) endSession('Tu sesión se ha cerrado. Vuelve a iniciar sesión.');
      else ZW.token.clear();
    });
    bus.on('profile:changed', () => ui.updateHeader());
    bus.on('drive:permission-hint', () => show(byId('drivePermissionBanner'), true));
  }

  /* =====================================================================
     Arranque
     ===================================================================== */

  function init() {
    store.loadCache();
    bindEvents();
    bindBus();

    let saved = store.loadSession();
    if (saved && !ZW.token.get()) {
      // Sesiones de antes del nuevo sistema de acceso: hay que entrar una vez más
      saved = null;
      endSession('Hemos mejorado la seguridad: inicia sesión una vez más con tu usuario y contraseña.');
    } else if (saved) {
      S.user = saved;
      S.inspected = saved.name;
      show(byId('loginScreen'), false);
    } else {
      showLogin();
    }

    const startView = viewFromHash() || 'wall';
    S.view = startView;
    ui.setActiveTab(startView);
    ui.renderAll();

    S.initialSync = drive.sync(true);
    setInterval(() => {
      if (!document.hidden && S.user && !S.syncing) drive.sync(true);
    }, C.syncIntervalMs);
  }

  document.addEventListener('DOMContentLoaded', init);
  if (document.readyState !== 'loading') init();
})(window.ZW = window.ZW || {});
