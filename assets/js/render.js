/** Interfaz: pintado de vistas, diálogos y avisos. No contiene lógica de negocio. */
(function (ZW) {
  'use strict';

  const { config: C, util: U, state: S, store } = ZW;
  const { $, $$, esc, show } = U;

  /* ---------- Diálogos y avisos ---------- */

  const openDialog = (id) => {
    const dialog = document.getElementById(id);
    if (dialog && !dialog.open) dialog.showModal();
    return dialog;
  };
  const closeDialog = (id) => {
    const dialog = document.getElementById(id);
    if (dialog && dialog.open) dialog.close();
  };

  const supportsPopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
  let toastTimer = null;

  function toast(message, icon = 'fa-circle-check', tone = 'gold') {
    const el = document.getElementById('toastNotification');
    if (!el) return;
    document.getElementById('toastIcon').className = `fa-solid ${icon}`;
    document.getElementById('toastMessage').textContent = message;
    el.dataset.tone = tone;

    if (supportsPopover) {
      try {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover(); // capa superior: se ve incluso por encima de un diálogo abierto
      } catch (e) { /* sin soporte */ }
    }
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
      setTimeout(() => {
        if (supportsPopover) { try { if (el.matches(':popover-open')) el.hidePopover(); } catch (e) { /* nada */ } }
      }, 300);
    }, 3200);
  }

  /* ---------- Cabecera y contadores ---------- */

  function updateCounters() {
    U.setText('badgeCountPins', S.pins.length);
    U.setText('badgeCountFiles', S.files.length);
    U.setText('repoTotalFilesStat', `${S.files.length} ${S.files.length === 1 ? 'archivo' : 'archivos'}`);
  }

  function updateHeader() {
    if (!S.user) return;
    const admin = store.isSuperAdmin();
    const avatar = U.resolveAvatar(S.user.avatar, S.user.name);
    document.getElementById('navUserAvatar').src = avatar;
    document.getElementById('dropUserAvatar').src = avatar;
    U.setText('navUserName', admin ? 'Administrador' : S.user.name);
    U.setText('dropUserName', admin ? 'Administrador' : S.user.name);
    U.setText('dropUserStatusSub', admin ? 'Perfil invisible' : 'Sesión activa');
    const status = document.getElementById('navUserStatusLabel');
    status.textContent = admin ? 'Modo fantasma' : 'Conectado';
    status.classList.toggle('is-admin', admin);
    show(document.getElementById('openAdminPanelBtn'), admin);
    show(document.getElementById('openAdminFromMenuBtn'), admin);
  }

  function setActiveTab(view) {
    const map = { wall: 'navTabWall', repo: 'navTabRepo', profile: 'navTabProfile' };
    Object.entries(map).forEach(([name, id]) => {
      const tab = document.getElementById(id);
      const active = name === view;
      tab.classList.toggle('is-active', active);
      if (active) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
    });
    show(document.getElementById('wallView'), view === 'wall');
    show(document.getElementById('repoView'), view === 'repo');
    show(document.getElementById('profileView'), view === 'profile');
  }

  /* ---------- Filtros de la galería ---------- */

  const chip = (label, { pressed, attrs = '', extra = '' }) =>
    `<button type="button" class="chip${extra ? ` ${extra}` : ''}" aria-pressed="${pressed}" ${attrs}>${label}</button>`;

  /* ---------- Filtros (panel «Filtros» y filtros activos) ---------- */

  function renderCategoryPills() {
    const container = document.getElementById('categoryPills');
    let html = chip(`<i class="fa-solid fa-border-all" aria-hidden="true"></i> ${U.GENERAL}`, {
      pressed: S.category === 'all', attrs: 'data-action="filter-category" data-value="all"',
    });
    store.allCategories().forEach((cat) => {
      html += chip(`<span class="chip__hash">#</span><span class="chip__text">${esc(cat)}</span>`, {
        pressed: U.same(S.category, cat), attrs: `data-action="filter-category" data-value="${esc(cat)}"`,
      });
    });
    html += chip('<i class="fa-solid fa-heart" aria-hidden="true"></i> Mis favoritos', {
      pressed: S.category === 'liked', attrs: 'data-action="filter-category" data-value="liked"',
    });
    container.innerHTML = html;
  }

  /** Lista de personas con buscador, avatar y cuántas fotos tiene cada una. */
  function renderPersonChips() {
    const container = document.getElementById('personFilterChips');
    const q = U.norm(document.getElementById('personFilterSearch').value || '');
    const counts = {};
    S.pins.forEach((p) => (p.peopleInPhoto || []).forEach((n) => { const k = U.norm(n); counts[k] = (counts[k] || 0) + 1; }));
    const names = store.allKnownNames()
      .filter((n) => !q || U.norm(n).includes(q))
      .sort((x, y) => (counts[U.norm(y)] || 0) - (counts[U.norm(x)] || 0) || x.localeCompare(y, 'es'));
    const row = (name, label, count, selected, avatar) => `
      <button type="button" class="person-row" role="option" aria-selected="${selected}" data-action="filter-person" data-value="${esc(name)}">
        ${avatar ? `<img class="avatar avatar--sm" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : '<span class="person-row__any"><i class="fa-solid fa-users" aria-hidden="true"></i></span>'}
        <span class="person-row__name">${label}</span>
        ${count !== null ? `<span class="person-row__count">${count} ${count === 1 ? 'foto' : 'fotos'}</span>` : ''}
        <i class="fa-solid fa-check person-row__check" aria-hidden="true"></i>
      </button>`;
    let html = q ? '' : row('', 'Cualquiera', null, S.person === '', null);
    html += names.map((n) => row(n, `@${esc(n)}`, counts[U.norm(n)] || 0, U.same(S.person, n), store.avatarFor(n))).join('');
    if (!html) html = '<p class="person-list__empty">Nadie con ese nombre.</p>';
    container.innerHTML = html;
  }

  function renderYearSelect() {
    const years = store.availableYears();
    if (S.year !== 'all' && !years.includes(Number(S.year))) S.year = 'all';
    show(document.getElementById('filterYearSection'), years.length > 1 || S.year !== 'all');
    document.getElementById('yearFilterChips').innerHTML =
      chip('Todos', { pressed: S.year === 'all', attrs: 'data-action="filter-year" data-value="all"' }) +
      years.map((y) => chip(String(y), { pressed: String(S.year) === String(y), attrs: `data-action="filter-year" data-value="${y}"` })).join('');
  }

  /** Cuántos filtros hay puestos (sin contar la búsqueda ni el orden). */
  function activeFilterCount() {
    return [S.category !== 'all', Boolean(S.person), S.year !== 'all', S.media !== 'all'].filter(Boolean).length;
  }

  /** Bajo el buscador: solo los filtros puestos, cada uno con su ×. */
  function renderActiveFilters() {
    const box = document.getElementById('activeFilters');
    const items = [];
    const tag = (icon, label, key) => `
      <button type="button" class="filter-tag" data-action="clear-filter" data-key="${key}" aria-label="Quitar filtro ${esc(label.replace(/<[^>]+>/g, ''))}">
        <i class="${icon}" aria-hidden="true"></i><span class="filter-tag__text">${label}</span><i class="fa-solid fa-xmark filter-tag__x" aria-hidden="true"></i>
      </button>`;
    if (S.media !== 'all') items.push(tag(S.media === 'video' ? 'fa-solid fa-play' : 'fa-regular fa-image', S.media === 'video' ? 'Vídeos' : 'Fotos', 'media'));
    if (S.category === 'liked') items.push(tag('fa-solid fa-heart', 'Mis favoritos', 'category'));
    else if (S.category !== 'all') items.push(tag('fa-solid fa-hashtag', esc(S.category), 'category'));
    if (S.person) items.push(tag('fa-solid fa-user', `@${esc(S.person)}`, 'person'));
    if (S.year !== 'all') items.push(tag('fa-regular fa-calendar', esc(String(S.year)), 'year'));
    if (items.length > 1) items.push('<button type="button" class="filter-tag filter-tag--clear" data-action="clear-filter" data-key="all">Quitar todos</button>');
    box.innerHTML = items.join('');
    show(box, items.length > 0);

    const n = activeFilterCount();
    const badge = document.getElementById('filtersCountBadge');
    badge.textContent = String(n);
    show(badge, n > 0);
    document.getElementById('openFiltersBtn').classList.toggle('is-active', n > 0);
    document.getElementById('clearFiltersBtn').disabled = n === 0;
    const results = store.filteredPins().length;
    document.getElementById('applyFiltersBtn').textContent = results ? `Ver ${results} ${results === 1 ? 'recuerdo' : 'recuerdos'}` : 'Sin resultados';
  }

  /** Repinta el panel de filtros (si está abierto) y los filtros activos. */
  function renderFilters() {
    renderCategoryPills();
    renderPersonChips();
    renderYearSelect();
    renderActiveFilters();
  }

  /* ---------- Galería (muro de fotos) ---------- */

  const columnCount = () => {
    const w = window.innerWidth;
    if (w < 640) return 2;
    if (w < 1024) return 3;
    if (w < 1440) return 4;
    return 5;
  };

  function tileHTML(pin) {
    const liked = store.likedByMe(pin);
    const authorName = pin.author?.name || 'Grupo';
    const src = store.pinImageUrl(pin) || ZW.drive.VIDEO_PLACEHOLDER;
    const video = store.isVideo(pin);
    const dur = video ? U.formatDuration(pin.duration) : '';
    return `
      <article class="tile${video ? ' tile--video' : ''}" data-action="open-pin" data-id="${esc(pin.id)}" tabindex="0" role="button" aria-label="${video ? 'Ver vídeo' : 'Abrir'} «${esc(pin.title)}»">
        <img class="tile__img" src="${esc(src)}" alt="${esc(pin.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-drive-id="${esc(pin.driveId || '')}"${video ? ' data-media="video"' : ''}>
        ${video ? `<span class="tile__play${dur ? ' tile__play--dur' : ''}" aria-hidden="true"><i class="fa-solid fa-play"></i>${dur ? `<span>${esc(dur)}</span>` : ''}</span>` : ''}
        <div class="tile__top">
          <button type="button" class="pill pill--author" data-action="open-profile" data-name="${esc(authorName)}" title="Ver perfil de @${esc(authorName)}">
            <img class="avatar avatar--xs" src="${esc(store.avatarFor(authorName))}" alt="" referrerpolicy="no-referrer">
            <span>@${esc(authorName)}</span>
          </button>
          ${pin.category ? `<span class="pill pill--tag" title="#${esc(pin.category)}"><span class="pill__text">#${esc(pin.category)}</span></span>` : ''}
        </div>
        <div class="tile__bottom">
          <h3 class="tile__title">${esc(pin.title)}</h3>
          <div class="tile__row">
            <div class="tile__stats">
              <button type="button" class="pill pill--like${liked ? ' is-liked' : ''}" data-action="like-pin" data-id="${esc(pin.id)}" aria-pressed="${liked}" aria-label="Me gusta">
                <i class="fa-solid fa-heart" aria-hidden="true"></i><span>${pin.likes.length}</span>
              </button>
              <span class="pill"><i class="fa-regular fa-comment" aria-hidden="true"></i><span>${pin.comments.length}</span></span>
            </div>
            <button type="button" class="pill pill--icon" data-action="download-pin" data-id="${esc(pin.id)}" title="Descargar" aria-label="Descargar ${video ? 'vídeo' : 'foto'}"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
          </div>
        </div>
      </article>`;
  }

  const skeletonColumns = (n) => {
    const heights = [220, 300, 180, 260, 340, 200, 280, 240];
    return Array.from({ length: n }, (_, c) => `
      <div class="masonry__col">
        ${[0, 1, 2].map((r) => `<div class="tile tile--skeleton" style="height:${heights[(c * 3 + r) % heights.length]}px"></div>`).join('')}
      </div>`).join('');
  }

  function renderWall() {
    const container = document.getElementById('masonryContainer');
    const empty = document.getElementById('emptyWallState');
    const status = document.getElementById('searchStatusText');
    const resetBtn = document.getElementById('resetFiltersBtn');

    if (S.loading && !S.pins.length) {
      container.innerHTML = skeletonColumns(columnCount());
      container.setAttribute('aria-busy', 'true');
      show(empty, false);
      status.textContent = 'Cargando fotografías…';
      return;
    }
    container.removeAttribute('aria-busy');

    const list = store.filteredPins();
    const filtering = Boolean(S.query || S.person || S.year !== 'all' || S.category !== 'all' || S.media !== 'all');
    const total = S.pins.length;
    const videos = S.pins.filter(store.isVideo).length;
    const photos = total - videos;
    const summary = [
      photos || !videos ? `${photos} ${photos === 1 ? 'foto' : 'fotos'}` : '',
      videos ? `${videos} ${videos === 1 ? 'vídeo' : 'vídeos'}` : '',
    ].filter(Boolean).join(' y ');
    status.textContent = filtering ? `Mostrando ${list.length} de ${total} recuerdos` : `${summary} guardados`;
    renderMediaFilter(videos > 0);
    renderActiveFilters();
    document.getElementById('startSlideshowBtn').disabled = list.length === 0;

    if (!list.length) {
      container.innerHTML = '';
      show(empty, true);
      document.querySelector('#emptyWallState .empty__title').textContent =
        filtering ? 'Ninguna foto coincide' : 'Aún no hay fotos aquí';
      document.querySelector('#emptyWallState .empty__text').textContent = filtering
        ? 'Prueba a quitar algún filtro o a buscar otra cosa.'
        : 'Sube la primera fotografía o sincroniza con la carpeta de Google Drive.';
      show(resetBtn, filtering);
      show(document.getElementById('emptyUploadFirstPinBtn'), !filtering);
      return;
    }

    show(empty, false);
    const cols = Math.min(columnCount(), Math.max(2, list.length));
    const buckets = Array.from({ length: cols }, () => []);
    list.forEach((pin, i) => buckets[i % cols].push(tileHTML(pin)));
    container.innerHTML = buckets.map((cards) => `<div class="masonry__col">${cards.join('')}</div>`).join('');
    markLoadedImages(container);
  }

  /** Selector Todo / Fotos / Vídeos: solo aparece cuando hay algún vídeo. */
  function renderMediaFilter(hasVideos) {
    const box = document.getElementById('mediaFilter');
    if (!box) return;
    if (!hasVideos && S.media !== 'all') S.media = 'all';
    show(document.getElementById('filterMediaSection'), hasVideos);
    $$('button', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === S.media)));
  }

  /**
   * Reproductor de vídeo. Primero intenta el archivo original en <video> (va al instante
   * y permite saber cuándo termina); si el navegador no puede, usa el reproductor de Drive.
   */
  // Vídeo descargado por la propia web (para Safari en iPhone); se libera al abrir otro
  let lastBlobUrl = null;
  const BLOB_MAX_BYTES = 150 * 1024 * 1024;

  function mountVideo(container, pin, opts = {}) {
    const { autoplay = true, onEnded, onFallback, loop = false, className = 'viewer__video' } = opts;
    if (lastBlobUrl) { URL.revokeObjectURL(lastBlobUrl); lastBlobUrl = null; }
    const poster = store.pinImageUrl(pin);
    const sources = [pin.localVideoUrl, ...(pin.driveId ? ZW.drive.mediaSources(pin.driveId) : [])].filter(Boolean);
    const reasons = [];
    let idx = 0;
    let triedBlob = false;

    const useDriveFrame = async () => {
      if (!pin.driveId) { container.innerHTML = '<p class="viewer__note">No se puede reproducir este vídeo.</p>'; return; }
      const recent = Date.now() - (Number(pin.createdAt) || 0) < 60 * 60 * 1000;
      if (!C.driveApiKey) reasons.push('falta la clave de la API de Drive');
      container.innerHTML = `
        <div class="video-frame ${className}"><iframe src="${esc(ZW.drive.embedUrl(pin.driveId))}" title="${esc(pin.title)}" allow="autoplay; fullscreen" allowfullscreen></iframe></div>
        ${recent ? '<p class="viewer__note">¿No se reproduce? Drive tarda unos minutos en preparar los vídeos recién subidos.</p>' : ''}
        <p class="viewer__note viewer__note--why" hidden></p>`;
      if (onFallback) onFallback();
      if (reasons.length) {
        console.warn('[ZuloWeb] Reproductor de Drive porque:', reasons.join(' · '));
        const why = container.querySelector('.viewer__note--why');
        why.textContent = `Reproductor de Drive · ${reasons.join(' · ')}`;
        show(why, true);
      }
    };

    const video = document.createElement('video');
    video.className = className;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.loop = loop && !onEnded;
    if (poster && !poster.startsWith('https://drive.google.com/thumbnail')) video.poster = poster;

    const loading = document.createElement('div');
    loading.className = 'video-loading';
    loading.hidden = true;

    // Botón para activar el sonido si el móvil obliga a empezar en silencio
    const unmute = document.createElement('button');
    unmute.type = 'button';
    unmute.className = 'video-unmute';
    unmute.hidden = true;
    unmute.innerHTML = '<i class="fa-solid fa-volume-high" aria-hidden="true"></i> Activar sonido';
    unmute.addEventListener('click', (e) => { e.stopPropagation(); video.muted = false; unmute.hidden = true; video.play().catch(() => {}); });
    video.addEventListener('volumechange', () => { if (!video.muted) unmute.hidden = true; });

    /** Reproduce con sonido; solo si el navegador no lo permite, en silencio y con el botón. */
    const tryPlay = () => video.play().catch((err) => {
      if (!err || err.name !== 'NotAllowedError') return; // p. ej. la fuente falló: no es cosa del sonido
      video.muted = true;
      video.play().then(() => { unmute.hidden = false; }).catch(() => {});
    });

    /**
     * Safari en iPhone pide el vídeo sin decir desde qué web viene, y la clave (limitada a
     * esta web) lo rechaza. La propia web sí puede descargarlo: lo baja con su progreso y
     * se lo da ya cargado al reproductor.
     */
    async function playFromBlob(url) {
      triedBlob = true;
      loading.hidden = false;
      loading.textContent = 'Cargando vídeo…';
      try {
        const res = await fetch(url);
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          reasons.push(`Google: ${(data && data.error && data.error.message) || `error ${res.status}`}`);
          return false;
        }
        const total = Number(res.headers.get('content-length')) || 0;
        if (total > BLOB_MAX_BYTES) { reasons.push('vídeo demasiado grande para cargarlo entero'); return false; }
        const reader = res.body && res.body.getReader ? res.body.getReader() : null;
        let blob;
        if (reader) {
          const chunks = []; let got = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value); got += value.length;
            if (got > BLOB_MAX_BYTES) { reader.cancel(); reasons.push('vídeo demasiado grande para cargarlo entero'); return false; }
            loading.textContent = total ? `Cargando vídeo… ${Math.round((got / total) * 100)}%` : `Cargando vídeo… ${U.formatBytes(got)}`;
          }
          blob = new Blob(chunks, { type: res.headers.get('content-type') || 'video/mp4' });
        } else {
          blob = await res.blob();
        }
        if (!container.contains(video)) return true; // se cerró o se cambió de vídeo mientras tanto
        lastBlobUrl = URL.createObjectURL(blob);
        loading.hidden = true;
        video.src = lastBlobUrl;
        if (autoplay) tryPlay();
        return true;
      } catch (e) {
        reasons.push('no se pudo descargar el vídeo');
        return false;
      }
    }

    video.addEventListener('error', async () => {
      const failed = sources[idx];
      if (failed && failed.includes('googleapis.com') && !triedBlob) {
        if (await playFromBlob(failed)) return;
        loading.hidden = true;
      } else if (failed && failed.startsWith('blob:') && lastBlobUrl && failed === lastBlobUrl) {
        reasons.push('el navegador no sabe reproducir este formato');
        useDriveFrame();
        return;
      }
      idx += 1;
      // Si ya se probó la API, el enlace de descarga normal tampoco servirá en Safari
      if (triedBlob) { useDriveFrame(); return; }
      if (idx < sources.length) { video.src = sources[idx]; if (autoplay) tryPlay(); }
      else useDriveFrame();
    });
    if (onEnded) video.addEventListener('ended', onEnded);
    // Sin bucle: al acabar vuelve al principio (con su portada) en vez de quedarse en negro
    else if (!video.loop) video.addEventListener('ended', () => { video.pause(); video.currentTime = 0; });
    container.innerHTML = '';
    if (!sources.length) { useDriveFrame(); return null; }
    container.appendChild(video);
    container.appendChild(loading);
    container.appendChild(unmute);
    video.src = sources[0];
    // Se llama justo al tocar: así el móvil «recuerda» el toque y deja sonar el vídeo
    // aunque luego haya que descargarlo antes de que empiece
    if (autoplay) tryPlay();
    return video;
  }

  /** Marca como cargadas las imágenes que ya estaban en caché (para el fundido de entrada). */
  function markLoadedImages(root) {
    $$('img.tile__img', root).forEach((img) => { if (img.complete && img.naturalWidth) img.classList.add('is-loaded'); });
  }

  /* ---------- Visor de foto ---------- */

  function setViewerTools(pin) {
    const mine = store.canManage(pin.author?.name || 'Grupo');
    show(document.getElementById('modalEditOwnPinBtn'), mine);
    show(document.getElementById('modalDeleteOwnPinBtn'), mine);
  }

  function renderPeopleTags(pin) {
    const section = document.getElementById('modalPeopleSection');
    const box = document.getElementById('modalPeopleTags');
    const people = (pin.peopleInPhoto || []).filter(Boolean);
    show(section, people.length > 0);
    // Como mucho 6 a la vista; el resto con «Ver todos»
    const MAX = 6;
    if (S.peopleExpandedFor !== pin.id) S.peopleExpanded = false;
    S.peopleExpandedFor = pin.id;
    const visible = S.peopleExpanded ? people : people.slice(0, MAX);
    const toggle = people.length > MAX
      ? `<button type="button" class="chip chip--more" data-action="toggle-viewer-people" aria-expanded="${S.peopleExpanded}">${
        S.peopleExpanded ? 'Ver menos' : `Ver todos (${people.length})`}</button>`
      : '';
    box.innerHTML = visible.map((p) => `
      <span class="chip-group chip-group--static">
        <button type="button" class="chip chip--bare" data-action="open-profile" data-name="${esc(p)}" title="Ver perfil de @${esc(p)}">
          <i class="fa-regular fa-user" aria-hidden="true"></i> @${esc(p)}
        </button>
        <button type="button" class="chip-group__del" data-action="filter-person-from-viewer" data-value="${esc(p)}" title="Ver fotos donde sale @${esc(p)}" aria-label="Filtrar por ${esc(p)}">
          <i class="fa-solid fa-filter" aria-hidden="true"></i>
        </button>
      </span>`).join('') + toggle;
  }

  function updateLikesUI(pin) {
    const liked = store.likedByMe(pin);
    const btn = document.getElementById('modalLikeBtn');
    btn.classList.toggle('is-liked', liked);
    btn.setAttribute('aria-pressed', String(liked));
    U.setText('modalLikeCount', pin.likes.length);

    const box = document.getElementById('modalLikedByText');
    // Como en Instagram: «Le gusta a @Ana, @Luis y 18 más» (pulsando se ven todos)
    const SHOWN = 3;
    if (S.likesExpandedFor !== pin.id) S.likesExpanded = false;
    S.likesExpandedFor = pin.id;
    const names = S.likesExpanded ? pin.likes : pin.likes.slice(0, SHOWN);
    const rest = pin.likes.length - names.length;
    box.innerHTML = pin.likes.length === 0
      ? '<span class="muted">Sé la primera persona en dar Me gusta</span>'
      : `<span class="muted">Le gusta a</span> ${names.map((user) =>
        `<button type="button" class="chip chip--rose chip--small" data-action="open-profile" data-name="${esc(user)}">@${esc(user)}</button>`).join('')}${
        rest > 0 ? `<button type="button" class="link-btn link-btn--inline" data-action="toggle-likers">y ${rest} más</button>` : ''}${
        S.likesExpanded && pin.likes.length > SHOWN ? '<button type="button" class="link-btn link-btn--inline" data-action="toggle-likers">ver menos</button>' : ''}`;
  }

  function renderComments(pin) {
    const list = document.getElementById('modalCommentsList');
    U.setText('modalCommentsCount', pin.comments.length);
    if (!pin.comments.length) {
      list.innerHTML = '<p class="comments__empty">Todavía no hay comentarios. Deja el primero.</p>';
      return;
    }
    const me = S.user ? S.user.name : '';
    list.innerHTML = pin.comments.map((c, idx) => {
      const when = c.createdAt ? U.formatDateTime(c.createdAt) : (c.time || '');
      const canDelete = (me && U.same(c.author, me)) || store.isSuperAdmin();
      return `
        <article class="comment">
          <button type="button" class="comment__avatar" data-action="open-profile" data-name="${esc(c.author)}" aria-label="Perfil de ${esc(c.author)}">
            <img class="avatar avatar--sm" src="${esc(store.avatarFor(c.author))}" alt="" referrerpolicy="no-referrer">
          </button>
          <div class="comment__body">
            <div class="comment__head">
              <button type="button" class="comment__author" data-action="open-profile" data-name="${esc(c.author)}">@${esc(c.author)}</button>
              <span class="comment__time">${esc(when)}</span>
              ${canDelete ? `<button type="button" class="comment__del" data-action="delete-comment" data-index="${idx}" title="Eliminar comentario" aria-label="Eliminar comentario"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>` : ''}
            </div>
            <p class="comment__text">${esc(c.text)}</p>
          </div>
        </article>`;
    }).join('');
  }

  function openPin(pinId) {
    const pin = store.pinById(pinId);
    if (!pin) return;
    S.openPinId = pinId;

    const authorName = pin.author?.name || 'Grupo';
    const media = document.getElementById('modalMediaContainer');
    // En el móvil, el hueco de la foto se adapta a su forma (vertical u horizontal)
    const stage = media.closest('.viewer__stage');
    const setRatio = (w, h) => { if (w && h) stage.style.setProperty('--media-ratio', Math.min(2, h / w).toFixed(4)); };
    stage.style.setProperty('--media-ratio', store.isVideo(pin) ? '0.5625' : '1');
    stage.classList.toggle('has-video', store.isVideo(pin));
    if (store.isVideo(pin)) {
      const v = mountVideo(media, pin, { loop: true, onFallback: () => setRatio(16, 9) });
      if (v) v.addEventListener('loadedmetadata', () => setRatio(v.videoWidth, v.videoHeight));
    } else {
      media.innerHTML = `<img class="viewer__img" src="${esc(store.pinImageUrl(pin))}" alt="${esc(pin.title)}" referrerpolicy="no-referrer" data-drive-id="${esc(pin.driveId || '')}">`;
      const img = media.querySelector('img');
      const apply = () => setRatio(img.naturalWidth, img.naturalHeight);
      if (img.complete && img.naturalWidth) apply(); else img.addEventListener('load', apply);
    }

    document.getElementById('modalAuthorAvatar').src = store.avatarFor(authorName);
    U.setText('modalAuthorName', authorName);
    document.getElementById('modalAuthorProfileBtn').dataset.name = authorName;

    const badge = document.getElementById('modalCategoryBadge');
    badge.textContent = pin.category ? `#${pin.category}` : '';
    show(badge, Boolean(pin.category));

    setViewerTools(pin);
    const uploaded = U.formatDateTime(pin.createdAt) || pin.timestamp || '';
    const ev = U.formatEventDate(pin.eventDate);
    const evEl = document.getElementById('modalEventDate');
    evEl.innerHTML = ev ? `<i class="fa-regular fa-calendar" aria-hidden="true"></i> ${esc(ev)}` : '';
    show(evEl, Boolean(ev));
    U.setText('modalPinTime', ev && uploaded ? `Subido ${/^\d/.test(uploaded) ? 'el ' : ''}${uploaded.charAt(0).toLowerCase()}${uploaded.slice(1)}` : uploaded);
    U.setText('modalPinTitle', pin.title);
    U.setText('modalPinDescription', pin.description);
    // Descripciones largas: recortadas a unas líneas con «Ver más»
    const desc = document.getElementById('modalPinDescription');
    const descToggle = document.getElementById('modalDescToggle');
    desc.classList.add('is-clamped');
    descToggle.textContent = 'Ver más';
    requestAnimationFrame(() => show(descToggle, desc.scrollHeight > desc.clientHeight + 2));
    renderPeopleTags(pin);
    updateLikesUI(pin);
    renderComments(pin);
    openDialog('pinDetailModal');
    document.querySelector('#pinDetailModal .viewer__scroll').scrollTop = 0;
    document.querySelector('#pinDetailModal .viewer').scrollTop = 0;
  }

  /* ---------- Repositorio ---------- */

  const REPO_TYPES = [
    { id: 'all', label: 'Todo', icon: 'fa-folder-open' },
    { id: 'image', label: 'Imágenes', icon: 'fa-image' },
    { id: 'doc', label: 'Documentos', icon: 'fa-file-lines' },
    { id: 'video', label: 'Vídeos', icon: 'fa-film' },
    { id: 'audio', label: 'Audio', icon: 'fa-music' },
    { id: 'zip', label: 'Comprimidos', icon: 'fa-file-zipper' },
    { id: 'game', label: 'Juegos y apps', icon: 'fa-gamepad' },
  ];
  const FILE_ICONS = {
    image: 'fa-image', video: 'fa-film', zip: 'fa-file-zipper',
    game: 'fa-gamepad', audio: 'fa-music', doc: 'fa-file-lines',
  };

  function renderRepoTabs() {
    document.getElementById('repoFolderTabs').innerHTML = REPO_TYPES.map((t) => {
      const count = t.id === 'all' ? S.files.length : S.files.filter((f) => f.type === t.id).length;
      return chip(`<i class="fa-solid ${t.icon}" aria-hidden="true"></i> ${t.label} <span class="chip__count">${count}</span>`, {
        pressed: S.repoType === t.id, attrs: `data-action="filter-repo-type" data-value="${t.id}"`,
      });
    }).join('');
  }

  function fileCardHTML(file, { manage, compact = false }) {
    const type = FILE_ICONS[file.type] ? file.type : 'doc';
    return `
      <article class="file">
        <div class="file__icon file__icon--${type}"><i class="fa-solid ${FILE_ICONS[type]}" aria-hidden="true"></i></div>
        <div class="file__body">
          <h3 class="file__title">${esc(file.title)}</h3>
          <p class="file__desc">${esc(file.description)}</p>
          <div class="file__meta">
            <span>${esc(file.size)}</span>
            ${compact ? '' : `<span aria-hidden="true">·</span>
            <button type="button" class="link" data-action="open-profile" data-name="${esc(file.author)}">
              <img class="avatar avatar--xxs" src="${esc(store.avatarFor(file.author))}" alt="" referrerpolicy="no-referrer"> @${esc(file.author)}
            </button>`}
          </div>
        </div>
        <div class="file__actions">
          ${manage ? `
            <button type="button" class="btn btn--ghost btn--icon btn--sm" data-action="edit-file" data-id="${esc(file.id)}" title="Editar" aria-label="Editar archivo"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
            <button type="button" class="btn btn--ghost btn--icon btn--sm btn--danger-text" data-action="request-delete" data-type="file" data-id="${esc(file.id)}" title="Borrar" aria-label="Borrar archivo"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>` : ''}
          <button type="button" class="btn btn--outline btn--sm" data-action="play-file" data-id="${esc(file.id)}"><i class="fa-regular fa-eye" aria-hidden="true"></i> Ver</button>
          <button type="button" class="btn btn--gold btn--sm btn--icon" data-action="download-file" data-id="${esc(file.id)}" title="Descargar" aria-label="Descargar archivo"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
        </div>
      </article>`;
  }

  const emptyBlock = (icon, text) => `
    <div class="empty empty--inline"><div class="empty__icon"><i class="${icon}" aria-hidden="true"></i></div><h3 class="empty__title">${text}</h3></div>`;

  function renderRepoFiles() {
    const grid = document.getElementById('repoFilesGrid');
    const q = U.norm(S.repoQuery);
    const list = S.files.filter((f) => {
      if (S.repoType !== 'all' && f.type !== S.repoType) return false;
      if (!q) return true;
      return U.norm(f.title).includes(q) || U.norm(f.description).includes(q) || U.norm(f.author).includes(q);
    });

    const isList = S.repoLayout === 'list';
    document.getElementById('viewGridRepoBtn').setAttribute('aria-pressed', String(!isList));
    document.getElementById('viewListRepoBtn').setAttribute('aria-pressed', String(isList));

    if (!list.length) {
      grid.className = 'file-grid file-grid--empty';
      grid.innerHTML = emptyBlock('fa-regular fa-folder-open',
        S.files.length ? 'Ningún archivo coincide con el filtro' : 'El repositorio está vacío');
      return;
    }
    grid.className = `file-grid${isList ? ' file-grid--list' : ''}`;
    grid.innerHTML = list.map((f) => fileCardHTML(f, { manage: store.canManage(f.author) })).join('');
  }

  function openRepoPlayer(fileId) {
    const file = store.fileById(fileId);
    if (!file) return;
    U.setText('playerModalTitle', file.title);
    U.setText('playerModalMeta', `Subido por ${file.author} · ${file.size}`);

    const dl = document.getElementById('playerModalDownloadBtn');
    dl.href = file.driveId ? ZW.drive.downloadUrl(file.driveId) : file.url;
    dl.dataset.id = file.id;

    const body = document.getElementById('playerModalBody');
    const title = esc(file.title);
    body.className = `player player--${file.type || 'other'}`;
    if (file.driveId && file.type === 'video') {
      // Reproductor del navegador con el archivo original (bien en el móvil); si no puede
      // (archivo muy grande o formato raro), el de Drive en formato 16:9
      mountVideo(body, { driveId: file.driveId, title: file.title, createdAt: file.createdAt, mediaType: 'video' }, { className: 'player__video' });
    } else if (file.driveId && file.type === 'audio') {
      body.innerHTML = `<div class="player__audio"><i class="fa-solid fa-compact-disc fa-spin" aria-hidden="true"></i><h3>${title}</h3><audio src="${esc(ZW.drive.mediaSources(file.driveId)[0])}" controls autoplay></audio></div>`;
      body.querySelector('audio').addEventListener('error', () => {
        body.className = 'player player--doc';
        body.innerHTML = `<iframe src="${esc(ZW.drive.embedUrl(file.driveId))}" allow="autoplay" title="${title}"></iframe>`;
      });
    } else if (file.driveId && file.type === 'image') {
      body.innerHTML = `<img src="${esc(ZW.drive.thumbnailUrl(file.driveId))}" alt="${title}" referrerpolicy="no-referrer" data-drive-id="${esc(file.driveId)}">`;
    } else if (file.driveId) {
      body.className = 'player player--doc';
      body.innerHTML = `<iframe src="${esc(ZW.drive.embedUrl(file.driveId))}" allow="autoplay; fullscreen" title="${title}"></iframe>`;
    } else if (file.type === 'image') {
      body.innerHTML = `<img src="${esc(file.url)}" alt="${title}" referrerpolicy="no-referrer">`;
    } else if (file.type === 'video') {
      body.innerHTML = `<video src="${esc(file.url)}" controls autoplay playsinline></video>`;
    } else if (file.type === 'audio') {
      body.innerHTML = `<div class="player__audio"><i class="fa-solid fa-compact-disc fa-spin" aria-hidden="true"></i><h3>${title}</h3><audio src="${esc(file.url)}" controls autoplay></audio></div>`;
    } else {
      body.innerHTML = `<div class="player__audio"><i class="fa-solid fa-file-shield" aria-hidden="true"></i><h3>${title}</h3><p>${esc(file.description)}</p></div>`;
    }
    openDialog('repoMediaPlayerModal');
  }

  /* ---------- Perfiles ---------- */

  function renderMembersBar(activeName) {
    const bar = document.getElementById('membersDirectoryBar');
    const names = store.allKnownNames();
    if (S.user && !store.isSuperAdmin() && !names.some((n) => U.same(n, S.user.name))) names.unshift(S.user.name);
    if (!names.length) { bar.innerHTML = '<p class="muted">Todavía no hay miembros registrados.</p>'; return; }

    bar.innerHTML = names.map((name) => {
      const selected = U.same(activeName, name);
      const isMe = S.user && U.same(S.user.name, name);
      const photos = S.pins.filter((p) => U.same(p.author?.name, name)).length;
      return `
        <button type="button" class="member${selected ? ' is-active' : ''}" data-action="inspect-member" data-name="${esc(name)}" aria-pressed="${selected}">
          <img class="avatar avatar--md" src="${esc(store.avatarFor(name))}" alt="" referrerpolicy="no-referrer">
          <span class="member__text">
            <strong>@${esc(name)}${isMe ? ' <em>tú</em>' : ''}</strong>
            <small>${photos} ${photos === 1 ? 'foto' : 'fotos'}</small>
          </span>
        </button>`;
    }).join('');

    // Móvil: botón con el miembro elegido que abre la lista completa
    const current = names.find((n) => U.same(n, activeName)) || names[0];
    const cPhotos = S.pins.filter((p) => U.same(p.author?.name, current)).length;
    document.getElementById('memberPickerBtn').innerHTML = `
      <img class="avatar avatar--md" src="${esc(store.avatarFor(current))}" alt="" referrerpolicy="no-referrer">
      <span class="member__text"><small>Viendo a</small><strong>@${esc(current)}</strong></span>
      <span class="member-picker__count">${names.length} miembros <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>`;
    renderMemberPicker();
  }

  function renderMemberPicker() {
    const list = document.getElementById('memberPickerList');
    const q = U.norm(document.getElementById('memberPickerSearch').value || '');
    const names = store.allKnownNames();
    if (S.user && !store.isSuperAdmin() && !names.some((n) => U.same(n, S.user.name))) names.unshift(S.user.name);
    const rows = names.filter((n) => !q || U.norm(n).includes(q)).map((name) => {
      const photos = S.pins.filter((p) => U.same(p.author?.name, name)).length;
      const isMe = S.user && U.same(S.user.name, name);
      return `
        <button type="button" class="person-row" role="option" aria-selected="${U.same(S.inspected, name)}" data-action="pick-member" data-name="${esc(name)}">
          <img class="avatar avatar--sm" src="${esc(store.avatarFor(name))}" alt="" referrerpolicy="no-referrer">
          <span class="person-row__name">@${esc(name)}${isMe ? ' · tú' : ''}</span>
          <span class="person-row__count">${photos} ${photos === 1 ? 'foto' : 'fotos'}</span>
          <i class="fa-solid fa-check person-row__check" aria-hidden="true"></i>
        </button>`;
    }).join('');
    list.innerHTML = rows || '<p class="person-list__empty">Nadie con ese nombre.</p>';
  }

  const PROFILE_TABS = ['photos', 'tagged', 'files', 'likes', 'comments'];
  const PROFILE_TAB_IDS = { photos: 'Photos', tagged: 'Tagged', files: 'Files', likes: 'Likes', comments: 'Comments' };

  function switchProfileTab(tab) {
    S.profileTab = PROFILE_TABS.includes(tab) ? tab : 'photos';
    PROFILE_TABS.forEach((t) => {
      const name = PROFILE_TAB_IDS[t];
      show(document.getElementById(`profile${name}Section`), t === S.profileTab);
      const btn = document.getElementById(`profileSubTab${name}`);
      btn.classList.toggle('is-active', t === S.profileTab);
      btn.setAttribute('aria-selected', String(t === S.profileTab));
    });
  }

  function photoCardHTML(pin, { manage, likedBy, byline }) {
    return `
      <article class="photo-card">
        <button type="button" class="photo-card__media" data-action="open-pin" data-id="${esc(pin.id)}" aria-label="Abrir «${esc(pin.title)}»">
          <img src="${esc(store.pinImageUrl(pin) || ZW.drive.VIDEO_PLACEHOLDER)}" alt="${esc(pin.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-drive-id="${esc(pin.driveId || '')}"${store.isVideo(pin) ? ' data-media="video"' : ''}>
          ${store.isVideo(pin) ? '<span class="tile__play tile__play--sm" aria-hidden="true"><i class="fa-solid fa-play"></i></span>' : ''}
          ${likedBy ? `<span class="pill pill--like is-liked photo-card__flag"><i class="fa-solid fa-heart" aria-hidden="true"></i> Le gusta a @${esc(likedBy)}</span>` : ''}
        </button>
        <div class="photo-card__body">
          <h3 class="photo-card__title">${esc(pin.title)}</h3>
          ${likedBy || byline
            ? `<p class="photo-card__desc">Subida por @${esc(pin.author?.name || 'Grupo')}</p>`
            : `<p class="photo-card__desc">${esc(pin.description || '')}</p>`}
        </div>
        <div class="photo-card__foot">
          <span class="photo-card__stats">
            <span><i class="fa-solid fa-heart" aria-hidden="true"></i> ${pin.likes.length}</span>
            <span><i class="fa-regular fa-comment" aria-hidden="true"></i> ${pin.comments.length}</span>
          </span>
          <span class="photo-card__actions">
            ${manage ? `
              <button type="button" class="btn btn--ghost btn--icon btn--sm" data-action="edit-pin" data-id="${esc(pin.id)}" title="Editar" aria-label="Editar foto"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
              <button type="button" class="btn btn--ghost btn--icon btn--sm btn--danger-text" data-action="request-delete" data-type="pin" data-id="${esc(pin.id)}" title="Eliminar" aria-label="Eliminar foto"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>` : ''}
          </span>
        </div>
      </article>`;
  }

  function renderProfile() {
    if (!S.user && !S.inspected) return;
    updateHeader();

    const known = store.allKnownNames();
    if (store.isSuperAdmin() && (!S.inspected || store.isHiddenName(S.inspected))) S.inspected = known[0] || 'Grupo';

    const target = (S.inspected || (S.user && !store.isSuperAdmin() ? S.user.name : (known[0] || 'Grupo'))).trim();
    const own = Boolean(S.user && !store.isSuperAdmin() && U.same(S.user.name, target));
    const manage = own || store.isSuperAdmin();

    renderMembersBar(target);

    document.getElementById('profileBigAvatar').src = store.avatarFor(target);
    U.setText('profileUserName', `@${target}`);
    show(document.getElementById('changeAvatarBtn'), own);
    show(document.getElementById('openEditProfileBtn'), own);
    show(document.getElementById('backToMyOwnProfileBtn'), !own && !store.isSuperAdmin());
    show(document.getElementById('adminDeleteUserFromProfileBtn'),
      store.isSuperAdmin() && !U.same(target, 'grupo') && !store.isHiddenName(target));
    document.getElementById('adminDeleteUserFromProfileBtn').dataset.id = target;

    document.getElementById('profileRoleBadge').innerHTML = own
      ? '<i class="fa-solid fa-user-check" aria-hidden="true"></i> Tu perfil'
      : (store.isSuperAdmin()
        ? '<i class="fa-solid fa-user-secret" aria-hidden="true"></i> Moderando'
        : '<i class="fa-regular fa-eye" aria-hidden="true"></i> Perfil público');
    U.setText('profileSubtitleText', own
      ? 'Gestiona tu foto de perfil y revisa lo que has subido, las fotos en las que sales, tus Me gusta y comentarios.'
      : `Fotos que ha subido, fotos en las que sale, archivos, Me gusta y comentarios de @${target}.`);

    const pins = S.pins.filter((p) => U.same(p.author?.name, target));
    const files = S.files.filter((f) => U.same(f.author, target));
    const liked = S.pins.filter((p) => (p.likes || []).some((u) => U.same(u, target)));
    // Fotos y vídeos en los que está etiquetada esta persona (los suba quien los suba)
    const tagged = S.pins.filter((p) => (p.peopleInPhoto || []).some((u) => U.same(u, target)));
    const comments = [];
    S.pins.forEach((pin) => (pin.comments || []).forEach((comment) => {
      if (U.same(comment.author, target)) comments.push({ pin, comment });
    }));
    comments.sort((a, b) => (Number(b.comment.createdAt) || 0) - (Number(a.comment.createdAt) || 0));

    U.setText('profileStatPhotos', pins.length);
    U.setText('profileStatTagged', tagged.length);
    U.setText('profileStatFiles', files.length);
    U.setText('profileStatLikes', liked.length);
    U.setText('profileStatComments', comments.length);
    U.setText('profileSubTabPhotos', `Subidas (${pins.length})`);
    U.setText('profileSubTabTagged', `Sale en (${tagged.length})`);
    U.setText('profileSubTabFiles', `Archivos (${files.length})`);
    U.setText('profileSubTabLikes', `Me gusta (${liked.length})`);
    U.setText('profileSubTabComments', `Comentarios (${comments.length})`);
    switchProfileTab(S.profileTab);

    const photosGrid = document.getElementById('profilePhotosGrid');
    photosGrid.className = pins.length ? 'photo-grid' : '';
    photosGrid.innerHTML = pins.length
      ? pins.map((p) => photoCardHTML(p, { manage })).join('')
      : emptyBlock('fa-regular fa-image', `@${esc(target)} aún no ha subido fotos`);

    const taggedGrid = document.getElementById('profileTaggedGrid');
    taggedGrid.className = tagged.length ? 'photo-grid' : '';
    taggedGrid.innerHTML = tagged.length
      ? tagged.map((p) => photoCardHTML(p, {
        manage: store.isSuperAdmin() || Boolean(own && U.same(p.author?.name, target)), byline: true,
      })).join('')
      : emptyBlock('fa-solid fa-user-tag', own
        ? 'Aún no te han etiquetado en ninguna foto'
        : `Aún no han etiquetado a @${esc(target)} en ninguna foto`);

    const filesGrid = document.getElementById('profileFilesGrid');
    filesGrid.className = files.length ? 'file-grid' : '';
    filesGrid.innerHTML = files.length
      ? files.map((f) => fileCardHTML(f, { manage, compact: true })).join('')
      : emptyBlock('fa-regular fa-folder-open', `@${esc(target)} aún no ha subido archivos`);

    const likesGrid = document.getElementById('profileLikesGrid');
    likesGrid.className = liked.length ? 'photo-grid' : '';
    likesGrid.innerHTML = liked.length
      ? liked.map((p) => photoCardHTML(p, { manage: false, likedBy: target })).join('')
      : emptyBlock('fa-regular fa-heart', `@${esc(target)} aún no ha dado Me gusta a ninguna foto`);

    const commentList = document.getElementById('profileCommentsList');
    commentList.className = comments.length ? 'comment-grid' : '';
    commentList.innerHTML = comments.length
      ? comments.map(({ pin, comment }) => `
        <article class="comment-card" data-action="open-pin" data-id="${esc(pin.id)}" tabindex="0" role="button">
          <img class="comment-card__thumb" src="${esc(store.pinImageUrl(pin) || ZW.drive.VIDEO_PLACEHOLDER)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-drive-id="${esc(pin.driveId || '')}"${store.isVideo(pin) ? ' data-media="video"' : ''}>
          <div class="comment-card__body">
            <div class="comment-card__head">
              <span>En <strong>${esc(pin.title)}</strong></span>
              <time>${esc(comment.createdAt ? U.formatDateTime(comment.createdAt) : (comment.time || ''))}</time>
            </div>
            <p class="comment-card__text">«${esc(comment.text)}»</p>
          </div>
        </article>`).join('')
      : emptyBlock('fa-regular fa-comments', `@${esc(target)} aún no ha escrito comentarios`);
  }

  /* ---------- Formularios de subida y edición ---------- */

  function renderUploadPeople() {
    document.getElementById('uploadPeopleSelector').innerHTML = store.allKnownNames().map((name) =>
      `<button type="button" class="chip chip--small" data-action="add-person" data-name="${esc(name)}"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${esc(name)}</button>`).join('');
  }

  function renderComboboxOptions(filterText = '') {
    const list = document.getElementById('categoryDropdownList');
    const input = document.getElementById('pinCategoryInput');
    const query = U.norm(filterText);
    const cats = store.allCategories();
    const matches = cats.filter((c) => c.toLowerCase().includes(query));
    const exact = cats.some((c) => c.toLowerCase() === query);

    let html = matches.map((cat) => {
      const count = S.pins.filter((p) => U.same(p.category, cat)).length;
      const selected = U.same(input.value, cat);
      return `<button type="button" class="combobox__option${selected ? ' is-selected' : ''}" data-action="select-category" data-value="${esc(cat)}">
        <span><i class="fa-solid fa-hashtag" aria-hidden="true"></i> ${esc(cat)}</span><small>${count} ${count === 1 ? 'foto' : 'fotos'}</small></button>`;
    }).join('');

    if (query && !U.cleanCategory(filterText)) {
      html += `<div class="combobox__empty">Todo aparece ya en «${U.GENERAL}». Deja la categoría vacía.</div>`;
    } else if (query && !exact) {
      html += `<button type="button" class="combobox__option combobox__option--create" data-action="create-category" data-value="${esc(filterText.trim())}">
        <span><i class="fa-solid fa-plus" aria-hidden="true"></i> Crear categoría «${esc(filterText.trim())}»</span><small>Nueva</small></button>`;
    }
    list.innerHTML = html || '<div class="combobox__empty">Escribe un nombre para crear una categoría</div>';
  }

  const suggestionChips = (items, action, prefix = '', extra = '') =>
    items.map((v) => `<button type="button" class="chip chip--small${extra}" data-action="${action}" data-value="${esc(v)}">${prefix}${esc(v)}</button>`).join('');

  function openEditPin(pinId) {
    const pin = store.pinById(pinId);
    if (!pin) return;
    document.getElementById('editPinIdInput').value = pin.id;
    document.getElementById('editPinTitleInput').value = pin.title || '';
    document.getElementById('editPinCategoryInput').value = pin.category || '';
    document.getElementById('editPinPeopleInput').value = (pin.peopleInPhoto || []).join(', ');
    document.getElementById('editPinDescInput').value = pin.description || '';
    ZW.datePicker.set('editPin', pin.eventDate);

    const admin = store.isSuperAdmin();
    show(document.getElementById('editPinAuthorWrapper'), admin);
    document.getElementById('editPinAuthorInput').value = pin.author?.name || 'Grupo';
    document.getElementById('editPinAuthorSuggestions').innerHTML = admin
      ? suggestionChips(['Grupo', ...store.allKnownNames()], 'set-author', '@') : '';
    document.getElementById('editPinCategorySuggestions').innerHTML =
      suggestionChips(store.allCategories(), 'set-edit-category', '#');
    document.getElementById('editPinPeopleSuggestions').innerHTML =
      suggestionChips(store.allKnownNames(), 'toggle-person', '+ ');
    openDialog('editPinModal');
  }

  function openEditFile(fileId) {
    const file = store.fileById(fileId);
    if (!file) return;
    document.getElementById('editFileIdInput').value = file.id;
    document.getElementById('editFileTitleInput').value = file.title || '';
    document.getElementById('editFileTypeInput').value = file.type || 'doc';
    document.getElementById('editFileDescInput').value = file.description || '';

    const admin = store.isSuperAdmin();
    show(document.getElementById('editFileAuthorWrapper'), admin);
    document.getElementById('editFileAuthorInput').value = file.author || 'Grupo';
    document.getElementById('editFileAuthorSuggestions').innerHTML = admin
      ? suggestionChips(['Grupo', ...store.allKnownNames()], 'set-file-author', '@') : '';
    openDialog('editFileModal');
  }

  /* ---------- Administración y borrado ---------- */

  function renderAdmin() {
    if (!store.isSuperAdmin()) return;
    const users = document.getElementById('adminUsersListContainer');
    const names = store.allKnownNames();
    users.innerHTML = names.length ? names.map((name) => {
      const photos = S.pins.filter((p) => U.same(p.author?.name, name)).length;
      const files = S.files.filter((f) => U.same(f.author, name)).length;
      const hasAccount = S.members.some((m) => U.same(m.name, name));
      return `
        <div class="admin-user">
          <img class="avatar avatar--sm" src="${esc(store.avatarFor(name))}" alt="" referrerpolicy="no-referrer">
          <div class="admin-user__text"><strong>@${esc(name)}${hasAccount ? '' : '<span class="admin-user__badge">sin cuenta</span>'}</strong><small>${photos} fotos · ${files} archivos</small></div>
          <button type="button" class="btn btn--danger-soft btn--sm" data-action="request-delete" data-type="user" data-id="${esc(name)}"><i class="fa-solid fa-user-xmark" aria-hidden="true"></i> Borrar</button>
        </div>`;
    }).join('') : '<p class="muted">No hay usuarios activos.</p>';

    document.getElementById('adminAccountNames').innerHTML = S.members
      .filter((m) => m && m.name && !store.isUserDeleted(m.name))
      .map((m) => `<option value="${esc(m.name)}"></option>`).join('');

    const cats = store.allCategories();
    document.getElementById('adminCategoriesListContainer').innerHTML = cats.length ? cats.map((cat) => {
      const count = S.pins.filter((p) => U.same(p.category, cat)).length;
      return `<span class="chip-group chip-group--static"><span class="chip chip--bare">#${esc(cat)} <span class="chip__count">${count}</span></span>
        <button type="button" class="chip-group__del" data-action="request-delete" data-type="category" data-id="${esc(cat)}" aria-label="Eliminar categoría ${esc(cat)}"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button></span>`;
    }).join('') : '<p class="muted">No hay categorías creadas.</p>';
  }

  function requestDelete(type, id) {
    S.pendingDelete = { type, id };
    const title = document.getElementById('confirmDeleteTitle');
    const desc = document.getElementById('confirmDeleteDesc');

    if (type === 'pin') {
      title.textContent = `¿Eliminar la foto «${store.pinById(id)?.title || ''}»?`;
      desc.textContent = 'Desaparecerá de la galería para todo el grupo.';
    } else if (type === 'file') {
      title.textContent = `¿Eliminar el archivo «${store.fileById(id)?.title || ''}»?`;
      desc.textContent = 'Desaparecerá del repositorio para todo el grupo.';
    } else if (type === 'user') {
      const withContent = Boolean(document.getElementById('adminDeleteUserContentCheckbox').checked);
      title.textContent = `¿Eliminar al usuario @${id}?`;
      desc.textContent = withContent
        ? `Se eliminarán su cuenta, sus Me gusta, sus comentarios y también todas sus fotos y archivos.`
        : `Se eliminarán su cuenta, sus Me gusta, etiquetas y comentarios. Sus fotos y archivos se conservarán bajo el nombre «Grupo».`;
    } else if (type === 'category') {
      title.textContent = `¿Eliminar la categoría «#${id}»?`;
      desc.textContent = 'Se quitará de la web y de todas las fotos que la tuvieran.';
    }
    openDialog('confirmDeleteModal');
  }

  /* ---------- Todo a la vez ---------- */

  function renderAll() {
    renderCategoryPills();
    renderPersonChips();
    renderYearSelect();
    renderActiveFilters();
    renderUploadPeople();
    renderWall();
    renderRepoTabs();
    renderRepoFiles();
    renderProfile();
    renderAdmin();
    updateCounters();
    updateHeader();
  }

  ZW.ui = {
    openDialog, closeDialog, toast,
    updateCounters, updateHeader, setActiveTab,
    renderCategoryPills, renderPersonChips, renderYearSelect, renderFilters, renderActiveFilters, renderWall, markLoadedImages,
    renderMemberPicker, openPin, mountVideo, updateLikesUI, renderComments, renderPeopleTags, setViewerTools,
    renderRepoTabs, renderRepoFiles, openRepoPlayer,
    renderProfile, switchProfileTab, renderUploadPeople, renderComboboxOptions,
    openEditPin, openEditFile, renderAdmin, requestDelete, renderAll, columnCount,
  };
})(window.ZW = window.ZW || {});
