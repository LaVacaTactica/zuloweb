/** Utilidades puras: DOM, formato, escapado seguro, avatares y contraseñas. */
(function (ZW) {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  /** Escapa texto para insertarlo con seguridad en HTML (contenido y atributos). */
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));

  /** Normaliza un nombre para compararlo sin distinguir mayúsculas ni espacios. */
  const norm = (value) => String(value ?? '').trim().toLowerCase();
  const same = (a, b) => norm(a) === norm(b);
  const uniq = (list) => Array.from(new Set(list));

  const show = (el, visible = true) => { if (el) el.hidden = !visible; };
  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

  /* ---------- Formato ---------- */

  function formatBytes(bytes) {
    if (!bytes) return 'Drive';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${parseFloat((bytes / 1024 ** i).toFixed(1)).toLocaleString("es-ES")} ${units[i]}`;
  }

  function formatDateTime(ts) {
    if (!ts) return '';
    const num = Number(ts);
    if (Number.isNaN(num) || num < 1e12) return String(ts);
    const date = new Date(num);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const time = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === now.toDateString()) return `Hoy a las ${time}`;
    if (date.toDateString() === yesterday.toDateString()) return `Ayer a las ${time}`;
    const day = date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    return `${day}, ${time}`;
  }

  function detectFileType(filename, mimeType = '') {
    const ext = String(filename || '').toLowerCase().split('.').pop();
    if (mimeType.includes('image') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) return 'image';
    if (mimeType.includes('video') || ['mp4', 'webm', 'mkv', 'mov'].includes(ext)) return 'video';
    if (mimeType.includes('audio') || ['mp3', 'wav', 'ogg', 'flac'].includes(ext)) return 'audio';
    if (mimeType.includes('pdf') || mimeType.includes('document') || ['pdf', 'doc', 'docx', 'pptx', 'txt'].includes(ext)) return 'doc';
    if (['exe', 'apk', 'pck', 'x86_64'].includes(ext)) return 'game';
    return 'zip';
  }

  function isValidPhotoFile(file) {
    if (!file) return false;
    const exts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'svg', 'heic', 'heif'];
    const parts = (file.name || '').toLowerCase().split('.');
    const ext = parts.length > 1 ? parts.pop() : '';
    const hasMime = Boolean(file.type && file.type.toLowerCase().startsWith('image/'));
    return hasMime || (file.type === '' && exts.includes(ext));
  }

  /** "General" no es una categoría: es la vista con todo. Se guarda como «sin categoría». */
  const GENERAL = 'General';
  const cleanCategory = (c) => {
    const v = String(c || '').trim().replace(/^#+/, '').trim();
    return v.toLowerCase() === GENERAL.toLowerCase() ? '' : v;
  };

  /* ---------- Fecha del recuerdo: "2019", "2019-03" o "2019-03-14" ---------- */

  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function cleanEventDate(v) {
    const s = String(v || '').trim();
    return /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(s) ? s : '';
  }

  function formatEventDate(v) {
    const s = cleanEventDate(v);
    if (!s) return '';
    const [y, m, d] = s.split('-');
    if (d) return `${Number(d)} de ${MONTHS[Number(m) - 1]} de ${y}`;
    if (m) return `${MONTHS[Number(m) - 1].replace(/^./, (c) => c.toUpperCase())} de ${y}`;
    return `Año ${y}`;
  }

  function isValidVideoFile(file) {
    if (!file) return false;
    const exts = ['mp4', 'mov', 'webm', 'm4v', 'mkv', '3gp'];
    const ext = (file.name || '').toLowerCase().split('.').pop();
    return Boolean(file.type && file.type.toLowerCase().startsWith('video/')) || exts.includes(ext);
  }

  /** 75 → "1:15" */
  function formatDuration(seconds) {
    const s = Math.round(Number(seconds) || 0);
    if (!s) return '';
    const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
  }

  /* ---------- Avatares generados en local (sin depender de servicios externos) ---------- */

  function initialsAvatar(name) {
    const text = String(name || '?').trim().slice(0, 2).toUpperCase();
    const svg =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#1d222d'/><stop offset='1' stop-color='#11141b'/></linearGradient></defs>" +
      "<rect width='100' height='100' fill='url(#g)'/>" +
      "<text x='50' y='52' dy='.35em' text-anchor='middle' font-family='Georgia,serif' font-size='40' fill='#c9a96a'>" +
      esc(text) + '</text></svg>';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  /** Las cuentas antiguas guardaron avatares de placehold.co; se sustituyen por el equivalente local. */
  function resolveAvatar(url, name) {
    if (!url) return initialsAvatar(name);
    if (String(url).includes('placehold.co/')) {
      try {
        const text = new URL(url).searchParams.get('text');
        return initialsAvatar(text || name);
      } catch (e) { return initialsAvatar(name); }
    }
    return url;
  }

  /* ---------- Contraseñas ----------
   * La base de datos vive en Drive y la leen todos los miembros, así que las contraseñas
   * ya no se guardan en claro: se almacena "sha256:<hash>". Las cuentas antiguas (en claro)
   * siguen funcionando y se migran solas en su siguiente inicio de sesión.
   */
  const HASH_PREFIX = 'sha256:';

  async function hashPassword(plain) {
    if (!(window.crypto && crypto.subtle)) return plain;
    const bytes = new TextEncoder().encode(`zulo:${plain}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    return HASH_PREFIX + hex;
  }

  const isHashed = (stored) => typeof stored === 'string' && stored.startsWith(HASH_PREFIX);

  async function verifyPassword(input, stored) {
    if (!stored) return false;
    if (isHashed(stored)) return (await hashPassword(input)) === stored;
    return input === stored;
  }

  /* ---------- Eventos internos ---------- */
  const listeners = {};
  const bus = {
    on(event, fn) { (listeners[event] ||= []).push(fn); },
    emit(event, payload) { (listeners[event] || []).forEach((fn) => fn(payload)); },
  };

  ZW.util = {
    $, $$, esc, norm, same, uniq, show, setText,
    formatBytes, formatDateTime, detectFileType, isValidPhotoFile, isValidVideoFile, formatDuration, GENERAL, cleanCategory, cleanEventDate, formatEventDate,
    initialsAvatar, resolveAvatar,
    hashPassword, verifyPassword, isHashed,
  };
  ZW.bus = bus;
})(window.ZW = window.ZW || {});
