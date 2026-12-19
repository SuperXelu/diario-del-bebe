'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function uid(suffix = '') {
  return 'id_' + Date.now() + Math.random().toString(36).slice(2, 7) + (suffix ? '_' + suffix : '');
}

/* ---------- Fechas ---------- */
function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** Al teclear el año, el navegador avisa con fechas a medias (0002, 0020, 0202...): se ignoran */
function saneDate(iso, min = '2000-01-01', max = '2100-12-31') {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') && iso >= min && iso <= max;
}
function parseISO(iso) {
  if (!iso) return new Date();
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
function daysBetween(isoA, isoB) {
  return Math.round((parseISO(isoB) - parseISO(isoA)) / 86400000);
}
/** Fecha+hora local a timestamp (ms) */
function toTs(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0).getTime();
}
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_CAP = MONTHS.map(m => m[0].toUpperCase() + m.slice(1));
const WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function fmtDateLong(iso) {
  const d = parseISO(iso);
  return `${WEEKDAYS_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function fmtDateShort(iso) {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}
function fmtDateES(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function relDayLabel(iso) {
  const today = isoDate();
  if (iso === today) return 'Hoy';
  if (iso === addDays(today, -1)) return 'Ayer';
  if (iso === addDays(today, 1)) return 'Mañana';
  return fmtDateLong(iso);
}
/** Duración en minutos -> "2h 15m" */
function fmtDur(min) {
  if (min == null || isNaN(min)) return '—';
  min = Math.round(min);
  const neg = min < 0;
  min = Math.abs(min);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  let s;
  if (d > 0) s = `${d}d ${h}h`;
  else if (h > 0) s = `${h}h ${String(m).padStart(2, '0')}m`;
  else s = `${m} min`;
  return neg ? '-' + s : s;
}
function babyAge(birthISO, targetISO = isoDate()) {
  const days = daysBetween(birthISO, targetISO);
  if (days < 0) return `Faltan ${-days} días`;
  if (days === 0) return 'Día de nacimiento';
  const w = Math.floor(days / 7), r = days % 7;
  if (days < 31) return `${days} ${days === 1 ? 'día' : 'días'} · ${w} sem${r ? ' + ' + r + 'd' : ''}`;
  const b = parseISO(birthISO), t = parseISO(targetISO);
  let months = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
  if (t.getDate() < b.getDate()) months--;
  if (months < 24) return `${months} ${months === 1 ? 'mes' : 'meses'} · ${w} sem`;
  const y = Math.floor(months / 12), mm = months % 12;
  return `${y} años${mm ? ' y ' + mm + ' m' : ''}`;
}
function fmtNum(n, dec = 0) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toLocaleString('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtKg(n) { return n == null ? '—' : Number(n).toFixed(3).replace('.', ',') + ' kg'; }

/* ---------- Base64 / bytes ---------- */
function bytesToB64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64url(b64) { return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return s;
}
function textToBytes(str) { return new TextEncoder().encode(str); }
function bytesToText(bytes) { return new TextDecoder().decode(bytes); }

/* ---------- Toasts ---------- */
function toast(msg, opts = {}) {
  const wrap = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (opts.tone ? ' toast-' + opts.tone : '');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  const actions = opts.actions || (opts.action ? [opts.action] : []);
  for (const a of actions) {
    const b = document.createElement('button');
    b.textContent = a.label;
    b.onclick = () => { a.fn(); el.remove(); };
    el.appendChild(b);
  }
  wrap.appendChild(el);
  while (wrap.children.length > 2) wrap.firstElementChild.remove();
  setTimeout(() => el.classList.add('out'), opts.ms || 3200);
  setTimeout(() => el.remove(), (opts.ms || 3200) + 400);
}

/* ---------- Bottom sheet / modal ---------- */
const Sheet = {
  modal: false, // true = no se cierra tocando fuera
  open(html, { onOpen, wide, modal } = {}) {
    this.modal = !!modal;
    const root = $('#sheet');
    root.querySelector('.sheet-body').innerHTML = html;
    root.querySelector('.sheet-panel').classList.toggle('wide', !!wide);
    root.classList.add('open');
    document.body.classList.add('no-scroll');
    if (onOpen) onOpen(root.querySelector('.sheet-body'));
  },
  close() {
    this.modal = false;
    $('#sheet').classList.remove('open');
    document.body.classList.remove('no-scroll');
  },
  body() { return $('#sheet .sheet-body'); }
};

function confirmSheet(title, text, okLabel = 'Aceptar', danger = false) {
  return new Promise(resolve => {
    Sheet.open(`
      <h3 class="sheet-title">${esc(title)}</h3>
      <p class="muted">${esc(text)}</p>
      <div class="row-end">
        <button class="btn" data-r="0">Cancelar</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-r="1">${esc(okLabel)}</button>
      </div>`, {
      onOpen(body) {
        $$('button[data-r]', body).forEach(b => b.onclick = () => { Sheet.close(); resolve(b.dataset.r === '1'); });
      }
    });
  });
}

function download(filename, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function slug(str) {
  return String(str || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'nino';
}

/* ---------- Imágenes: compresión a baja calidad ---------- */
async function compressImage(file, maxSide = 1000, quality = 0.6) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
