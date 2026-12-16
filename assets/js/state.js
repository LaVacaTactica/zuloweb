/** Estado de la aplicación, caché local y reglas del administrador invisible. */
(function (ZW) {
  'use strict';

  const { config: C, util: U } = ZW;

  const S = {
    /* Datos (se sincronizan con Drive) */
    members: [],
    categories: [],
    pins: [],
    files: [],
    meta: {},
    fullImages: {}, // driveId -> dataURL (imágenes completas en memoria de sesión)

    /* Sesión y navegación */
    user: null,
    inspected: null,
    loading: true,
    syncing: false,
    initialSync: null,
    authMode: 'login',
    view: 'wall',

    /* Filtros de la galería */
    category: 'all',
    person: '',
    year: 'all',
    query: '',
    sort: 'newest',
    media: 'all', // all | image | video
    expanded: {}, // filas de chips desplegadas con «Ver todos»

    /* Repositorio y perfiles */
    repoType: 'all',
    repoQuery: '',
    repoLayout: 'grid',
    profileTab: 'photos',

    /* Diálogos */
    openPinId: null,
    pendingDelete: null,
  };

  /* ---------- Estado del administrador invisible ---------- */

  function adminState() {
    const key = C.adminMetaKey;
    if (!S.meta[key] || typeof S.meta[key] !== 'object') {
      S.meta[key] = { deletedUsers: [], deletedCategories: [], updatedAt: 0 };
    }
    const st = S.meta[key];
    if (!Array.isArray(st.deletedUsers)) st.deletedUsers = [];
    if (!Array.isArray(st.deletedCategories)) st.deletedCategories = [];
    return st;
  }

  const isSuperAdmin = (user = S.user) =>
    Boolean(user && (user.isAdmin === true || U.same(user.name, C.adminUsername)));

  const isHiddenName = (name) => {
    if (!name) return false;
    const n = U.norm(name);
    return n === C.adminUsername || n === C.adminMetaKey.toLowerCase();
  };

  const isUserDeleted = (name) => !!name && adminState().deletedUsers.some((u) => U.same(u, name));
  const isCategoryDeleted = (cat) => !!cat && adminState().deletedCategories.some((c) => U.same(c, cat));

  /** Quita de los datos cargados todo lo que pertenezca a usuarios o categorías eliminados. */
  function applyAdminSanitization() {
    S.members = S.members.filter((m) => m && m.name && !isHiddenName(m.name) && !isUserDeleted(m.name));
    S.categories = S.categories.filter((c) => c && !isCategoryDeleted(c));

    S.pins.forEach((pin) => {
      if (pin.category && isCategoryDeleted(pin.category)) pin.category = '';
      if (pin.author && (isHiddenName(pin.author.name) || isUserDeleted(pin.author.name))) {
        pin.author.name = 'Grupo';
        pin.author.avatar = avatarFor('Grupo');
      }
      const clean = (name) => name && !isHiddenName(name) && !isUserDeleted(name);
      if (Array.isArray(pin.peopleInPhoto)) pin.peopleInPhoto = pin.peopleInPhoto.filter(clean);
      if (Array.isArray(pin.likes)) pin.likes = pin.likes.filter(clean);
      if (Array.isArray(pin.comments)) pin.comments = pin.comments.filter((c) => clean(c.author));
    });

    S.files.forEach((file) => {
      if (file.author && (isHiddenName(file.author) || isUserDeleted(file.author))) file.author = 'Grupo';
    });
  }

  /* ---------- Caché local ---------- */

  function loadCache() {
    try {
      const raw = localStorage.getItem(C.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      // Las contraseñas ya no viajan a los navegadores: se borran de cachés antiguas
      if (Array.isArray(parsed.users)) S.members = parsed.users.map(({ password, ...rest }) => rest);
      if (Array.isArray(parsed.categories)) S.categories = parsed.categories;
      if (parsed.pinMetadataMap && typeof parsed.pinMetadataMap === 'object') S.meta = parsed.pinMetadataMap;
      if (S.meta[C.adminMetaKey]) delete S.meta[C.adminMetaKey].adminPassword;
    } catch (e) { /* caché corrupta: se ignora */ }
  }

  /** Datos mínimos de sesión: nunca se guarda la contraseña en el navegador. */
  const sessionSnapshot = (user) => ({
    id: user.id, name: user.name, avatar: user.avatar,
    ...(user.isAdmin ? { isAdmin: true, invisible: true } : {}),
  });

  function saveCache() {
    try {
      localStorage.setItem(C.storageKey, JSON.stringify({
        users: S.members, categories: S.categories, pinMetadataMap: S.meta,
      }));
      if (S.user) localStorage.setItem(C.sessionKey, JSON.stringify(sessionSnapshot(S.user)));
    } catch (e) { /* almacenamiento lleno o bloqueado */ }
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(C.sessionKey);
      const parsed = raw && JSON.parse(raw);
      if (parsed && parsed.name) return parsed;
    } catch (e) { /* sesión corrupta */ }
    return null;
  }

  const clearSession = () => localStorage.removeItem(C.sessionKey);

  /** Pase personal que da el script al iniciar sesión (solo en este dispositivo). */
  const token = {
    get: () => { try { return localStorage.getItem(C.tokenStorage) || ''; } catch (e) { return ''; } },
    set: (k) => { try { localStorage.setItem(C.tokenStorage, k); } catch (e) { /* modo privado */ } },
    clear: () => { try { localStorage.removeItem(C.tokenStorage); localStorage.removeItem('zuloweb_group_key'); } catch (e) { /* nada */ } },
  };
  ZW.token = token;

  /* ---------- Consultas derivadas ---------- */

  function avatarFor(name) {
    const clean = (name || 'Usuario').trim();
    const member = S.members.find((m) => U.same(m.name, clean));
    if (member && member.avatar) return U.resolveAvatar(member.avatar, clean);
    for (const pin of S.pins) {
      if (U.same(pin.author?.name, clean) && pin.author?.avatar) return U.resolveAvatar(pin.author.avatar, clean);
      for (const c of pin.comments || []) {
        if (U.same(c.author, clean) && c.avatar) return U.resolveAvatar(c.avatar, clean);
      }
    }
    return U.initialsAvatar(clean);
  }

  function allKnownNames() {
    const map = new Map();
    const add = (raw) => {
      const clean = String(raw ?? '').trim();
      if (!clean || U.norm(clean) === 'grupo' || isHiddenName(clean) || isUserDeleted(clean)) return;
      map.set(clean.toLowerCase(), clean);
    };
    S.members.forEach((m) => add(m.name));
    S.pins.forEach((pin) => {
      add(pin.author?.name);
      (pin.peopleInPhoto || []).forEach(add);
      (pin.likes || []).forEach(add);
      (pin.comments || []).forEach((c) => add(c.author));
    });
    S.files.forEach((f) => add(f.author));
    return Array.from(map.values());
  }

  function allCategories() {
    const set = new Set(S.categories.map(U.cleanCategory).filter((c) => c && !isCategoryDeleted(c)));
    S.pins.forEach((pin) => {
      const cat = U.cleanCategory(pin.category);
      if (cat && !isCategoryDeleted(cat)) set.add(cat);
    });
    return Array.from(set);
  }

  // El año del recuerdo si se conoce; si no, el de la subida
  const pinYear = (pin) => (pin.eventDate ? Number(pin.eventDate.slice(0, 4)) : new Date(pin.createdAt || 0).getFullYear());

  function availableYears() {
    return U.uniq(S.pins.map(pinYear).filter((y) => y > 2000)).sort((a, b) => b - a);
  }

  function filteredPins() {
    let list = [...S.pins];
    const me = S.user ? S.user.name : '';

    if (S.category === 'liked') list = list.filter((p) => p.likes.some((u) => U.same(u, me)));
    else if (S.category !== 'all') list = list.filter((p) => U.same(p.category, S.category));

    if (S.media !== 'all') list = list.filter((p) => (p.mediaType || 'image') === S.media);
    if (S.year !== 'all') list = list.filter((p) => String(pinYear(p)) === String(S.year));

    if (S.person.trim()) {
      const target = U.norm(S.person);
      list = list.filter((p) => (p.peopleInPhoto || []).some((x) => U.norm(x).includes(target)));
    }

    if (S.query.trim()) {
      const q = U.norm(S.query);
      list = list.filter((p) =>
        U.norm(p.title).includes(q) ||
        U.norm(p.description).includes(q) ||
        U.norm(p.author?.name).includes(q) ||
        U.norm(p.category).includes(q) ||
        (p.peopleInPhoto || []).some((x) => U.norm(x).includes(q)));
    }

    if (S.sort === 'popular') list.sort((a, b) => b.likes.length - a.likes.length);
    else if (S.sort === 'commented') list.sort((a, b) => b.comments.length - a.comments.length);
    else if (S.sort === 'event') {
      // Del recuerdo más reciente al más antiguo; los que no tienen fecha, al final
      const key = (p) => (p.eventDate ? `${p.eventDate}-99-99`.slice(0, 10) : '');
      list.sort((a, b) => key(b).localeCompare(key(a)) || (b.createdAt - a.createdAt));
    }
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }

  const pinById = (id) => S.pins.find((p) => p.id === id);
  const fileById = (id) => S.files.find((f) => f.id === id);
  const likedByMe = (pin) => !!S.user && pin.likes.some((u) => U.same(u, S.user.name));
  const isVideo = (pin) => pin && pin.mediaType === 'video';
  // En los vídeos la imagen es el fotograma de portada; si aún no hay, la miniatura de Drive.
  const pinImageUrl = (pin) => isVideo(pin)
    ? (pin.localPreviewUrl || (pin.driveId ? ZW.drive.thumbnailUrl(pin.driveId) : ''))
    : pin.fullLocalUrl || (pin.driveId ? ZW.drive.thumbnailUrl(pin.driveId) : (pin.mediaUrl || pin.localPreviewUrl));

  /** Puede el usuario actual editar/borrar algo creado por `authorName`? */
  const canManage = (authorName) => !!S.user && (U.same(authorName, S.user.name) || isSuperAdmin());

  ZW.state = S;
  ZW.store = {
    adminState, isSuperAdmin, isHiddenName, isUserDeleted, isCategoryDeleted, applyAdminSanitization,
    loadCache, saveCache, loadSession, clearSession, sessionSnapshot,
    avatarFor, allKnownNames, allCategories, availableYears, filteredPins,
    pinById, fileById, likedByMe, pinImageUrl, isVideo, canManage,
  };
})(window.ZW = window.ZW || {});
