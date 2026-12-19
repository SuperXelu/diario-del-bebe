'use strict';

const FEED_GROUP_MIN = 40; // biberones/pecho a menos de 40 min del anterior se cuentan como la misma toma

const CATS = {
  diaper: { icon: '🧷', label: 'Pañal', color: 'var(--c-pipi)' },
  bottle: { icon: '🍼', label: 'Biberón', color: 'var(--c-bottle)' },
  breast: { icon: '🤱', label: 'Pecho', color: 'var(--c-breast)' },
  pump: { icon: '🧴', label: 'Extracción', color: 'var(--c-pump)' },
  weight: { icon: '⚖️', label: 'Peso', color: 'var(--c-weight)' },
  height: { icon: '📏', label: 'Medidas', color: 'var(--c-height)' },
  bath: { icon: '🛁', label: 'Baño', color: 'var(--c-bath)' },
  sleep: { icon: '😴', label: 'Sueño', color: 'var(--c-sleep)' },
  med: { icon: '💊', label: 'Medicina / vitamina', color: 'var(--c-med)' }
};
const SLEEP_HOW = [['solo', 'Solo'], ['brazos', 'En brazos'], ['porteo', 'Porteo'], ['pecho', 'Al pecho'], ['biberon', 'Con biberón'], ['paseo', 'Paseando']];
const SLEEP_WHERE = [['cuna', 'Cuna'], ['cama', 'Cama'], ['carrito', 'Carrito'], ['coche', 'Coche']];
const STORAGE_LABELS = { uso: '🍼 Uso directo', nevera: '🧊 Nevera', congelador: '❄️ Congelador' };
const LOC_LABELS = { farmacia: 'Farmacia', centro_salud: 'Centro de salud', casa: 'Casa', hospital: 'Hospital' };
const CLOTH_LABELS = { desnudo: 'Desnudo', panal: 'En pañal', vestido_panal: 'Vestido + pañal' };
const BATH_LABELS = { completo: 'Baño completo', esponja: 'Con esponja / toallitas' };
const SIDE_LABELS = { I: 'Izquierdo', D: 'Derecho', 'I+D': 'Ambos' };

/* ---------------- Datos ---------------- */
const Ctl = {
  path() { return `ninos/${App.childId}/control.json`; },
  data() { return Store.get(this.path()); },
  _c: {},
  /** Registros vigentes. Se recalcula solo cuando los datos cambian */
  all() {
    const doc = Store.docs[this.path()];
    if (!doc) return [];
    const c = this._c;
    if (c.data !== doc.data || c.rev !== doc.rev) {
      const all = doc.data.entries.filter(e => !e.deleted), days = new Map();
      for (const e of all) { if (!days.has(e.date)) days.set(e.date, []); days.get(e.date).push(e); }
      this._c = { data: doc.data, rev: doc.rev, all, days };
    }
    return this._c.all;
  },
  byDate(iso) { this.all(); return (this._c.days && this._c.days.get(iso)) || []; },
  /** Marca de cambio: nunca anterior a la que ya tenía, aunque un móvil lleve mal la hora */
  stamp(e) { return Math.max(Date.now(), (e.updatedAt || 0) + 1); },

  add(fields, { silent } = {}) {
    const e = { id: uid(fields.category.slice(0, 3)), note: '', ...fields, updatedAt: Date.now(), by: Store.user };
    Store.update(this.path(), d => d.entries.push(e));
    if (!silent) {
      toast(`${describe(e).icon} ${describe(e).title} · ${e.time}`, {
        ms: 5000,
        actions: [
          { label: 'Cambiar hora', fn: () => EntryForm.open(e.id) },
          { label: 'Deshacer', fn: () => this.remove(e.id, true) }
        ]
      });
    }
    App.render();
    return e;
  },
  addMany(list, msg) {
    const now = Date.now();
    const created = list.map((f, i) => ({ id: uid(f.category.slice(0, 3) + i), note: '', ...f, updatedAt: now, by: Store.user }));
    Store.update(this.path(), d => d.entries.push(...created));
    toast(msg, { ms: 5000, action: { label: 'Deshacer', fn: () => created.forEach(e => this.remove(e.id, true)) } });
    App.render();
  },
  edit(id, patch) {
    Store.update(this.path(), d => {
      const e = d.entries.find(x => x.id === id);
      if (e) Object.assign(e, patch, { updatedAt: this.stamp(e), by: Store.user });
    });
    App.render();
  },
  remove(id, quiet) {
    Store.update(this.path(), d => {
      const e = d.entries.find(x => x.id === id);
      if (e) Object.assign(e, { deleted: true, updatedAt: this.stamp(e), by: Store.user });
    });
    if (!quiet) toast('Registro borrado');
    App.render();
  }
};

function describe(e) {
  switch (e.category) {
    case 'diaper': return e.diaperType === 'caca'
      ? { icon: '💩', title: 'Caca', color: 'var(--c-caca)' }
      : { icon: '💧', title: 'Pipí', color: 'var(--c-pipi)' };
    case 'bottle': {
      const t = e.bottleType === 'MIX' ? `LM ${e.mlLM} + LA ${e.mlLA}` : e.bottleType;
      return { icon: '🍼', title: `Biberón ${e.ml} ml`, sub: t === 'LM' ? 'Leche materna' : t === 'LA' ? 'Leche artificial' : t, color: e.bottleType === 'LA' ? 'var(--c-la)' : 'var(--c-bottle)' };
    }
    case 'breast': return e.running
      ? { icon: '🤱', title: `Pecho ${SIDE_LABELS[e.side] || e.side} · en curso`, sub: `⏱ ${fmtDur((Date.now() - toTs(e.date, e.time)) / 60000)}`, color: 'var(--c-breast)' }
      : { icon: '🤱', title: `Pecho ${SIDE_LABELS[e.side] || e.side}`, sub: e.minutes ? `${e.minutes} min` : 'sin minutos', color: 'var(--c-breast)' };
    case 'pump': return { icon: '🧴', title: `Extracción ${e.ml} ml`, sub: e.storage && e.storage !== 'uso' ? STORAGE_LABELS[e.storage] : '', color: 'var(--c-pump)' };
    case 'weight': return { icon: '⚖️', title: fmtKg(e.weightKg), sub: [LOC_LABELS[e.weightLocation], CLOTH_LABELS[e.weightClothing]].filter(Boolean).join(' · '), color: 'var(--c-weight)' };
    case 'height': return {
      icon: '📏',
      title: [e.heightCm ? `Longitud ${fmtNum(e.heightCm, 1)} cm` : '', e.headCm ? `Cabeza ${fmtNum(e.headCm, 1)} cm` : ''].filter(Boolean).join(' · '),
      sub: LOC_LABELS[e.heightLocation] || '', color: 'var(--c-height)'
    };
    case 'bath': return { icon: '🛁', title: BATH_LABELS[e.bathType] || 'Baño', color: 'var(--c-bath)' };
    case 'sleep': {
      const end = sleepEnd(e);
      const min = (end - toTs(e.date, e.time)) / 60000;
      return e.running
        ? { icon: '😴', title: 'Durmiendo…', sub: `desde ${e.time} · ${fmtDur(min)}`, color: 'var(--c-sleep)' }
        : { icon: Sueno.isNight(e) ? '🌙' : '😴', title: `${Sueno.isNight(e) ? 'Noche' : 'Siesta'} ${fmtDur(min)}`, sub: [`${e.time} → ${e.endTime}${e.endDate && e.endDate !== e.date ? ' (' + fmtDateShort(e.endDate) + ')' : ''}`, (SLEEP_HOW.find(x => x[0] === e.how) || [])[1], (SLEEP_WHERE.find(x => x[0] === e.where) || [])[1]].filter(Boolean).join(' · '), color: 'var(--c-sleep)' };
    }
    case 'med': return { icon: '💊', title: e.medName || 'Medicina', sub: e.dose || '', color: 'var(--c-med)' };
    default: return { icon: '•', title: e.category, color: 'var(--muted)' };
  }
}

/** Fin de un sueño (ahora mismo si sigue durmiendo) */
function sleepEnd(e) {
  if (e.running || !e.endTime) return Math.max(Date.now(), toTs(e.date, e.time));
  return toTs(e.endDate || e.date, e.endTime);
}
/* ---------------- Análisis de tomas ---------------- */
/** Agrupa biberones y tomas de pecho cercanas en "tomas" y calcula el intervalo con la anterior */
function computeFeeds(entries) {
  const feeds = entries
    .filter(e => e.category === 'bottle' || e.category === 'breast')
    .map(e => ({ e, ts: toTs(e.date, e.time) }))
    .sort((a, b) => a.ts - b.ts);
  const groups = [];
  for (const f of feeds) {
    const g = groups[groups.length - 1];
    if (g && f.ts - g.end <= FEED_GROUP_MIN * 60000) { g.items.push(f.e); g.end = f.ts; }
    else groups.push({ start: f.ts, end: f.ts, items: [f.e] });
  }
  groups.forEach((g, i) => {
    const first = g.items[0];
    g.date = first.date; g.time = first.time;
    g.mlLM = 0; g.mlLA = 0; g.breastMin = 0; g.breast = 0;
    for (const e of g.items) {
      if (e.category === 'bottle') { g.mlLM += Number(e.mlLM) || 0; g.mlLA += Number(e.mlLA) || 0; }
      else { g.breast++; g.breastMin += Number(e.minutes) || 0; }
    }
    g.ml = g.mlLM + g.mlLA;
    g.gapPrev = i > 0 ? (g.start - groups[i - 1].start) / 60000 : null;
  });
  return groups;
}

function dayStats(iso, entries = Ctl.all(), feeds = computeFeeds(entries)) {
  const day = entries === Ctl.all() ? Ctl.byDate(iso) : entries.filter(e => e.date === iso);
  const s = {
    date: iso, pipi: 0, caca: 0, pumpMl: 0, pumpN: 0, mlLM: 0, mlLA: 0, bottleN: 0,
    breastN: 0, breastMin: 0, weights: [], heights: [], baths: 0, meds: 0
  };
  for (const e of day) {
    if (e.category === 'diaper') e.diaperType === 'caca' ? s.caca += (e.value || 1) : s.pipi += (e.value || 1);
    else if (e.category === 'pump') { s.pumpMl += Number(e.ml) || 0; s.pumpN++; }
    else if (e.category === 'bottle') { s.mlLM += Number(e.mlLM) || 0; s.mlLA += Number(e.mlLA) || 0; s.bottleN++; }
    else if (e.category === 'breast') { s.breastN++; s.breastMin += Number(e.minutes) || 0; }
    else if (e.category === 'weight') s.weights.push(e);
    else if (e.category === 'height') s.heights.push(e);
    else if (e.category === 'bath') s.baths++;
    else if (e.category === 'med') s.meds++;
  }
  const sl = Sueno.day(iso, entries); // de 7:00 a 7:00, igual que en «El día» y en la gráfica
  s.sleepMin = sl.total; s.sleepN = sl.naps;
  s.ml = s.mlLM + s.mlLA;
  const df = feeds.filter(g => g.date === iso);
  s.feeds = df.length;
  const withMl = df.filter(g => g.ml > 0);
  s.avgMl = withMl.length ? withMl.reduce((a, g) => a + g.ml, 0) / withMl.length : null;
  const gaps = df.map(g => g.gapPrev).filter(x => x != null && x < 24 * 60);
  s.avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
  s.maxGap = gaps.length ? Math.max(...gaps) : null;
  s.minGap = gaps.length ? Math.min(...gaps) : null;
  s.weights.sort((a, b) => (a.time > b.time ? 1 : -1));
  return s;
}

/* ---------------- Vista Apuntar: solo para introducir datos ---------------- */
const RegistroView = {
  entryDate: null, // día en el que se apunta (null = siempre hoy)
  qMl: null,       // cantidad del biberón rápido (null = media por toma de ayer)
  qType: null,

  date() { return this.entryDate || isoDate(); },
  /** En PC va fijo a la derecha de «El día»; en móvil es su propia pestaña */
  slot() { return App.isDesktop() ? $('#apuntar-slot') : $('#view-registro'); },

  /** Media por toma de ayer (o del último día con biberones), redondeada a 5 ml */
  defaultMl() {
    const entries = Ctl.all(), feeds = computeFeeds(entries);
    for (let i = 1; i <= 7; i++) {
      const avg = dayStats(addDays(isoDate(), -i), entries, feeds).avgMl;
      if (avg) return { ml: Math.max(5, Math.round(avg / 5) * 5), raw: Math.round(avg), label: i === 1 ? 'ayer' : `hace ${i} días` };
    }
    const last = Ctl.all().filter(e => e.category === 'bottle').pop();
    return { ml: last ? last.ml : 60, raw: null, label: '' };
  },
  bottleType() {
    if (this.qType) return this.qType;
    const last = Ctl.all().filter(e => e.category === 'bottle').pop();
    return last && last.bottleType === 'LA' ? 'LA' : 'LM';
  },
  ago(pred) {
    let best = -1;
    const now = Date.now();
    for (const e of Ctl.all()) if (pred(e)) { const t = toTs(e.date, e.time); if (t <= now && t > best) best = t; }
    return best < 0 ? 'sin datos' : 'hace ' + fmtDur((now - best) / 60000);
  },

  render() {
    const el = this.slot();
    if (!el) return;
    const keep = el.scrollTop;
    const sl = Timers.running('sleep'), br = Timers.running('breast');
    const def = this.defaultMl(), ml = this.qMl == null ? def.ml : this.qMl, type = this.bottleType();
    const wake = Sueno.lastWake();
    const qa = (k, icon, label, sub) => `<button class="qa qa-${k}" data-qa="${k}"><span>${icon}</span>${label}${sub ? `<small>${sub}</small>` : ''}</button>`;
    const pending = Health.pendingToday();
    const recent = Ctl.all().filter(e => e.by !== 'importado').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 4);

    el.innerHTML = `
      ${Backup.due() ? `<div class="card copy-due"><div><b>💾 Toca hacer una copia</b><div class="tiny">Última: ${Backup.lastText()}. Los datos solo están en este dispositivo.</div></div><button class="btn btn-sm btn-primary" id="copy-now">Descargar</button></div>` : ''}
      <div class="card register-card">
        ${this.timeHtml()}
        <h3 class="card-title">⚡ Rápido</h3>
        <button class="qa-wide ${sl ? 'awake' : ''}" data-t="${sl ? 'wake' : 'sleep'}">
          <span>${sl ? '☀️' : '😴'}</span>
          <div><b>${sl ? 'Se ha despertado' : 'Empieza a dormir'}</b><small>${sl ? `Duerme desde las ${esc(sl.time)} · ${fmtDur((Date.now() - toTs(sl.date, sl.time)) / 60000)}` : wake ? `Despierto desde las ${esc(wake.e.endTime)}` : 'Inicia el cronómetro'}</small></div>
        </button>
        ${sl ? `<div class="quick-box sleep-how"><div class="tiny muted bold">¿Cómo se ha dormido? (opcional)</div><div class="row-wrap">${SLEEP_HOW.map(([k, l]) => `<button class="chip ${sl.how === k ? 'on' : ''}" data-how="${k}">${l}</button>`).join('')}</div></div>` : ''}
        <div class="quick-box bottle-box">
          <div class="row-between"><div class="row"><span class="qi">🍼</span><div><b>Biberón</b><div class="tiny muted">${this.ago(e => e.category === 'bottle')}</div></div></div>
            <div class="seg" style="width:170px"><button data-qtype="LM" class="${type === 'LM' ? 'on' : ''}">Materna</button><button data-qtype="LA" class="${type === 'LA' ? 'on' : ''}">Fórmula</button></div></div>
          <div class="row" style="margin-top:8px">
            <div class="stepper"><button data-step="-5" aria-label="5 ml menos">−</button><label><input id="q-ml" inputmode="numeric" maxlength="3" value="${ml}" aria-label="Mililitros"><span>ml</span></label><button data-step="5" aria-label="5 ml más">+</button></div>
            <button class="btn btn-bottle" id="q-bottle">Apuntar</button>
          </div>
          <div class="tiny muted" style="margin-top:6px">${def.raw ? `Media por toma de ${def.label}: ${def.raw} ml. ` : ''}Toca el número para escribirlo.</div>
        </div>
        <div class="qa-grid">
          ${qa('pipi', '💧', 'Pipí', this.ago(e => e.category === 'diaper' && e.diaperType !== 'caca'))}
          ${qa('caca', '💩', 'Caca', this.ago(e => e.category === 'diaper' && e.diaperType === 'caca'))}
          ${qa('ambos', '💧💩', 'Ambos', 'pipí y caca')}
        </div>
        ${br ? `<div style="margin-top:8px">${Timers.breastHtml(br)}</div>` : `<div class="grid2" style="margin-top:8px">
          <button class="qa qa-breast" data-t="brI"><span>🤱</span>Pecho izquierdo<small>▶ ${this.ago(e => e.category === 'breast' && e.side !== 'D')}</small></button>
          <button class="qa qa-breast" data-t="brD"><span>🤱</span>Pecho derecho<small>▶ ${this.ago(e => e.category === 'breast' && e.side !== 'I')}</small></button></div>`}
        ${pending.length ? `<div class="med-pending" style="margin:8px 0 0">${pending.map(m => `<div class="row-between"><span>💊 <b>${esc(m.name)}</b>${m.dose ? ' · ' + esc(m.dose) : ''} <span class="tiny muted">(${m.done}/${m.perDay} hoy)</span></span><button class="btn btn-sm btn-primary" data-give="${esc(m.id)}">Dar ahora</button></div>`).join('')}</div>` : ''}
      </div>
      <div class="card">
        <h3 class="card-title">📝 Con más detalle</h3>
        <div class="qa-grid qa-small">
          ${qa('sleep', '😴', 'Sueño pasado')}${qa('bottle', '🍼', 'Biberón')}${qa('breast', '🤱', 'Pecho')}
          ${qa('pump', '🧴', 'Extracción')}${qa('bath', '🛁', 'Baño')}${qa('med', '💊', 'Medicina')}
          ${qa('weight', '⚖️', 'Peso')}${qa('height', '📏', 'Medidas')}
        </div>
      </div>
      <div class="card">
        <div class="row-between"><h3 class="card-title">🕘 Lo último apuntado</h3><span class="tiny muted">toca para corregir</span></div>
        <div class="timeline">${recent.map(e => this.itemHtml(e, true)).join('') || '<div class="empty">Aún no hay nada.</div>'}</div>
      </div>`;

    const cp = $('#copy-now', el); if (cp) cp.onclick = async () => { await Settings.exportAll(); this.render(); };
    $$('[data-qa]', el).forEach(b => b.onclick = () => this.quick(b.dataset.qa));
    $$('[data-entry]', el).forEach(b => b.onclick = () => EntryForm.open(b.dataset.entry));
    $$('[data-give]', el).forEach(b => b.onclick = () => Health.give(b.dataset.give));
    $$('[data-how]', el).forEach(b => b.onclick = () => Ctl.edit(sl.id, { how: sl.how === b.dataset.how ? '' : b.dataset.how }));
    $$('[data-qtype]', el).forEach(b => b.onclick = () => { this.qType = b.dataset.qtype; this.render(); });
    const q = $('#q-ml', el);
    q.onfocus = () => q.select();
    q.oninput = () => { q.value = q.value.replace(/\D/g, ''); this.qMl = Number(q.value) || 0; };
    $$('[data-step]', el).forEach(b => b.onclick = () => { this.qMl = Math.min(400, Math.max(5, (Number(q.value) || 0) + Number(b.dataset.step))); q.value = this.qMl; });
    $('#q-bottle', el).onclick = () => this.quickBottle(Number(q.value), type);
    Timers.bind(el);
    this.bindTime(el);
    el.scrollTop = keep;
  },

  quickBottle(ml, type) {
    if (!(ml > 0 && ml <= 400)) { toast('Escribe los ml, entre 1 y 400', { tone: 'warn' }); return; }
    const lm = type === 'LM' ? ml : 0;
    const bank = lm && Bank.stock().fridge ? Bank.allocate(lm) : [];
    this.qMl = null;
    Ctl.add({ date: this.date(), time: this.effectiveTime(), category: 'bottle', bottleType: type, mlLM: lm, mlLA: lm ? 0 : ml, ml, bank });
  },

  /** Una fila de registro, igual en «Lo último» y en la lista del día */
  itemHtml(e, withDay) {
    const d = describe(e);
    const day = withDay && e.date !== isoDate() ? relDayLabel(e.date) + ' ·' : '';
    const sub = [day, d.sub, e.note, e.by && e.by !== 'importado' ? '· ' + e.by : ''].filter(Boolean).join(' ');
    return `<button class="tl-item" data-entry="${esc(e.id)}">
      <div class="tl-time">${esc(e.time)}</div>
      <div class="tl-icon" style="background:color-mix(in srgb, ${d.color} 16%, transparent)">${d.icon}</div>
      <div class="tl-main"><div class="tl-title">${esc(d.title)}</div>${sub ? `<div class="tl-sub">${esc(sub)}</div>` : ''}</div>
    </button>`;
  },

  /* ----- Cuándo: "ahora" automático, o un día y una hora elegidos a mano ----- */
  manual: null, // { time, date, setAt }

  effectiveTime() {
    if (this.manual && this.manual.date === this.date() && Date.now() - this.manual.setAt < 20 * 60000) return this.manual.time;
    this.manual = null;
    return this.date() === isoDate() ? nowHHMM() : '12:00';
  },
  defaultTime() { return this.effectiveTime(); },

  timeHtml() {
    const t = this.effectiveTime(), today = this.date() === isoDate();
    const isManual = !!this.manual || !today;
    return `<div class="timebox ${isManual ? 'manual' : ''}">
      <div class="row-between"><span class="bold">⏰ ¿Cuándo?</span>
        <label class="day-pick">${esc(relDayLabel(this.date()))} ▾<input type="date" id="reg-day" max="${isoDate()}" value="${this.date()}" aria-label="Día en el que se apunta"></label></div>
      <div class="row" style="margin-top:6px">
        <input class="input time-input" type="time" id="reg-time" value="${t}" aria-label="Hora">
        <button class="btn btn-sm" id="reg-now">Ahora</button>
      </div>
      <div class="ago-row"><span class="tiny muted">Hace</span>
        ${[5, 10, 15, 30, 60].map(m => `<button class="chip chip-sm" data-ago="${m}">${m < 60 ? m + "'" : '1 h'}</button>`).join('')}</div>
      <div class="tiny ${isManual ? 'warn-text' : 'muted'}">${!today ? `Ojo: se apunta en ${esc(relDayLabel(this.date()))}. «Ahora» vuelve a hoy` : isManual ? 'Hora elegida a mano: vale para todo lo que apuntes ahora' : 'Hora actual (se actualiza sola)'}</div>
    </div>`;
  },

  bindTime(el) {
    const input = $('#reg-time', el);
    if (!input) return;
    input.onchange = () => {
      if (!input.value) return;
      this.manual = { time: input.value, date: this.date(), setAt: Date.now() };
      this.refreshTime();
    };
    $('#reg-day', el).onchange = ev => {
      if (!saneDate(ev.target.value, App.child.birthDate, isoDate())) return;
      this.setDay(ev.target.value);
    };
    $('#reg-now', el).onclick = () => { this.manual = null; this.entryDate = null; this.refreshTime(); };
    $$('[data-ago]', el).forEach(b => b.onclick = () => {
      const d = new Date(Date.now() - Number(b.dataset.ago) * 60000), date = isoDate(d);
      this.entryDate = date === isoDate() ? null : date;
      this.manual = { time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, date, setAt: Date.now() };
      this.refreshTime();
    });
  },
  setDay(iso) { this.entryDate = iso === isoDate() ? null : iso; this.manual = null; this.refreshTime(); },

  refreshTime() {
    const el = this.slot(), box = el && $('.timebox', el);
    if (!box) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = this.timeHtml();
    box.replaceWith(tmp.firstElementChild);
    this.bindTime(el);
  },

  quick(kind) {
    const date = this.date(), time = this.effectiveTime();
    if (kind === 'pipi' || kind === 'caca') {
      Ctl.add({ date, time, category: 'diaper', diaperType: kind, value: 1 });
    } else if (kind === 'ambos') {
      Ctl.addMany([
        { date, time, category: 'diaper', diaperType: 'pipi', value: 1 },
        { date, time, category: 'diaper', diaperType: 'caca', value: 1 }
      ], `💧💩 Pipí + caca · ${time}`);
    } else {
      EntryForm.open(null, kind);
    }
  },

  nowHtml(entries, feeds) {
    const now = Date.now();
    const last = (pred) => {
      let best = null, bestTs = -1;
      for (const e of entries) if (pred(e)) { const t = toTs(e.date, e.time); if (t <= now && t > bestTs) { best = e; bestTs = t; } }
      return best ? { e: best, ago: (now - bestTs) / 60000 } : null;
    };
    const pastFeeds = feeds.filter(g => g.start <= now);
    const lf = pastFeeds[pastFeeds.length - 1];
    const recent = pastFeeds.filter(g => g.start >= now - 24 * 3600000 && g.gapPrev != null && g.gapPrev < 12 * 60);
    const avgGap = recent.length ? recent.reduce((a, g) => a + g.gapPrev, 0) / recent.length : null;
    const recentMl = pastFeeds.filter(g => g.start >= now - 24 * 3600000 && g.ml > 0);
    const avgMl = recentMl.length ? recentMl.reduce((a, g) => a + g.ml, 0) / recentMl.length : null;
    let feedHtml;
    if (lf) {
      const ago = (now - lf.start) / 60000;
      const next = avgGap ? new Date(lf.start + avgGap * 60000) : null;
      const late = avgGap && ago > avgGap + 20;
      const parts = [];
      if (lf.ml) parts.push(`${lf.ml} ml${lf.mlLA && lf.mlLM ? ` (LM ${lf.mlLM} + LA ${lf.mlLA})` : lf.mlLA ? ' LA' : ' LM'}`);
      if (lf.breast) parts.push(`pecho${lf.breastMin ? ' ' + lf.breastMin + ' min' : ''}`);
      feedHtml = `
        <div class="k">🍼 Última toma · ${esc(lf.time)}${lf.date !== isoDate() ? ' (ayer)' : ''}</div>
        <div class="v ${late ? 'alert' : ''}">hace ${fmtDur(ago)}</div>
        <div class="s">${esc(parts.join(' + ') || '—')}${avgGap ? ` · cada ${fmtDur(avgGap)} de media (24 h)` : ''}${avgMl ? ` · ${Math.round(avgMl)} ml/toma` : ''}</div>
        ${next ? `<div class="s"><b>Próxima aprox.: ${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}</b></div>` : ''}`;
    } else {
      feedHtml = `<div class="k">🍼 Última toma</div><div class="v">—</div><div class="s">Sin tomas registradas</div>`;
    }
    const card = (k, r, fmt) => `<div class="now-card"><div class="k">${k}</div><div class="v">${r ? 'hace ' + fmtDur(r.ago) : '—'}</div><div class="s">${r ? esc(fmt(r.e)) : 'sin registros'}</div></div>`;
    // Sueño: durmiendo ahora o despierto desde...
    const sleeping = entries.find(e => e.category === 'sleep' && e.running);
    let sleepCard;
    if (sleeping) {
      sleepCard = `<div class="now-card"><div class="k">😴 Durmiendo</div><div class="v">${fmtDur((now - toTs(sleeping.date, sleeping.time)) / 60000)}</div><div class="s">desde ${esc(sleeping.time)}</div></div>`;
    } else {
      let lastWake = null;
      for (const e of entries) if (e.category === 'sleep' && !e.running && e.endTime) { const t = sleepEnd(e); if (t <= now && (!lastWake || t > lastWake.t)) lastWake = { t, e }; }
      sleepCard = `<div class="now-card"><div class="k">😴 Despierto</div><div class="v">${lastWake ? fmtDur((now - lastWake.t) / 60000) : '—'}</div><div class="s">${lastWake ? 'desde ' + esc(lastWake.e.endTime) : 'sin sueños registrados'}</div></div>`;
    }
    // Banco de leche
    const st = Bank.stock();
    const bankCard = `<button class="now-card now-link" data-go="leche"><div class="k">🥛 Banco de leche</div><div class="v">${st.fridge} ml</div><div class="s">🧊 nevera · ❄️ ${st.freezer} ml congelador${st.expiring ? ` · <b class="alert">${st.expiring} caduca${st.expiring > 1 ? 'n' : ''} pronto</b>` : ''}</div></button>`;
    // Medicación pendiente hoy
    const pending = Health.pendingToday();
    const medsHtml = pending.length ? `<div class="med-pending">${pending.map(m => `
      <div class="row-between"><span>💊 <b>${esc(m.name)}</b>${m.dose ? ' · ' + esc(m.dose) : ''} <span class="tiny muted">(${m.done}/${m.perDay} hoy)</span></span>
      <button class="btn btn-sm btn-primary" data-give="${esc(m.id)}">Dar ahora</button></div>`).join('')}</div>` : '';
    return `
      <h3 class="card-title">Ahora mismo</h3>
      <div class="now-grid">
        <div class="now-card feed">${feedHtml}</div>
        ${sleepCard}
        ${bankCard}
        ${card('💧 Último pipí', last(e => e.category === 'diaper' && e.diaperType !== 'caca'), e => e.time)}
        ${card('💩 Última caca', last(e => e.category === 'diaper' && e.diaperType === 'caca'), e => e.time)}
        ${card('🧴 Última extracción', last(e => e.category === 'pump'), e => `${e.time} · ${e.ml} ml`)}
        ${card('🛁 Último baño', last(e => e.category === 'bath'), e => fmtDateES(e.date))}
      </div>`;
  },

  bindNow(el) {
    $$('[data-give]', el).forEach(b => b.onclick = () => Health.give(b.dataset.give));
    $$('[data-go]', el).forEach(b => b.onclick = () => App.show(b.dataset.go));
  },

  statsHtml(s) {
    const w = s.weights[s.weights.length - 1];
    const h = s.heights[s.heights.length - 1];
    return `<div class="stats">
      <div class="stat"><div class="k">🍼 Tomas</div><div class="v">${s.feeds}</div><div class="s">${s.avgGap ? 'cada ' + fmtDur(s.avgGap) : 'intervalo —'}${s.maxGap ? ' · máx ' + fmtDur(s.maxGap) : ''}</div></div>
      <div class="stat"><div class="k">🍼 Biberón total</div><div class="v">${s.ml} ml</div><div class="s">LM ${s.mlLM} · LA ${s.mlLA}${s.avgMl ? ' · ' + Math.round(s.avgMl) + ' ml/toma' : ''}</div></div>
      <div class="stat"><div class="k">💧 Pipí / 💩 Caca</div><div class="v">${s.pipi} / ${s.caca}</div><div class="s">${s.pipi + s.caca} pañales</div></div>
      <div class="stat"><div class="k">🧴 Extracción</div><div class="v">${s.pumpMl} ml</div><div class="s">${s.pumpN} sesiones</div></div>
      <div class="stat"><div class="k">🤱 Pecho</div><div class="v">${s.breastN}</div><div class="s">${s.breastMin} min</div></div>
      <div class="stat"><div class="k">⚖️ Peso</div><div class="v">${w ? fmtKg(w.weightKg) : '—'}</div><div class="s">${w ? esc(LOC_LABELS[w.weightLocation] || '') : 'sin pesaje'}</div></div>
      <div class="stat"><div class="k">😴 Sueño</div><div class="v">${s.sleepMin ? fmtDur(s.sleepMin) : '—'}</div><div class="s">${s.sleepMin ? `${s.sleepN} siesta${s.sleepN === 1 ? '' : 's'}` : 'sin registros'}</div></div>
      <div class="stat"><div class="k">📏 Medidas</div><div class="v">${h && h.heightCm ? fmtNum(h.heightCm, 1) + ' cm' : '—'}</div><div class="s">${h && h.headCm ? 'Cabeza ' + fmtNum(h.headCm, 1) + ' cm' : h ? esc(LOC_LABELS[h.heightLocation] || '') : 'sin medida'}</div></div>
      <div class="stat"><div class="k">🛁 Baño</div><div class="v">${s.baths ? 'Sí' : '—'}</div><div class="s">${s.baths > 1 ? s.baths + ' baños' : ''}</div></div>
      <div class="stat"><div class="k">💊 Medicinas</div><div class="v">${s.meds || '—'}</div><div class="s">${s.meds ? 'tomas registradas' : ''}</div></div>
    </div>`;
  },

  timelineHtml(iso, entries, feeds) {
    const day = entries.filter(e => e.date === iso);
    if (!day.length) return `<div class="empty">Sin registros este día.<br>Usa los botones para anotar.</div>`;
    // Se agrupan las tomas; el resto de registros van sueltos. Orden: más reciente arriba.
    const dayFeeds = feeds.filter(g => g.date === iso);
    const inFeed = new Set(dayFeeds.flatMap(g => g.items.map(e => e.id)));
    const blocks = [];
    dayFeeds.forEach(g => blocks.push({ ts: g.start, feed: g }));
    day.filter(e => !inFeed.has(e.id)).forEach(e => blocks.push({ ts: toTs(e.date, e.time), e }));
    // Tomas que empiezan el día anterior pero tienen elementos hoy
    feeds.filter(g => g.date !== iso && g.items.some(e => e.date === iso)).forEach(g => {
      g.items.filter(e => e.date === iso).forEach(e => blocks.push({ ts: toTs(e.date, e.time), e }));
    });
    blocks.sort((a, b) => b.ts - a.ts);
    const item = e => this.itemHtml(e);
    return `<div class="timeline">${blocks.map(b => {
      if (b.e) return item(b.e);
      const g = b.feed;
      const label = [g.ml ? `${g.ml} ml` : '', g.breast ? `pecho${g.breastMin ? ' ' + g.breastMin + 'm' : ''}` : ''].filter(Boolean).join(' + ');
      return `<div class="feed-group">
        <div class="feed-head"><span>Toma ${esc(g.time)} · ${esc(label)}</span>${g.gapPrev != null ? `<span class="gap-chip">⏱ ${fmtDur(g.gapPrev)} desde la anterior</span>` : ''}</div>
        ${g.items.slice().sort((a, b) => (toTs(a.date, a.time) < toTs(b.date, b.time) ? 1 : -1)).map(item).join('')}
      </div>`;
    }).join('')}</div>`;
  },

  /** Cada 30 s: contadores al día, sin molestar si se está escribiendo */
  tick() {
    if (!App.child || $('#sheet').classList.contains('open')) return;
    if (App.today !== isoDate()) { // ha pasado la medianoche con la app abierta
      if (App.selDate === App.today) App.selDate = isoDate();
      App.today = isoDate();
    }
    if (App.view === 'registro' || App.view === 'dia') App.softRender();
  }
};

/* ---------------- Formulario de registro (alta y edición) ---------------- */
const EntryForm = {
  open(id, category) {
    const e = id ? Ctl.all().find(x => x.id === id) : null;
    const cat = e ? e.category : category;
    const v = e || { date: RegistroView.date(), time: RegistroView.defaultTime(), note: '', ...this.defaults(cat) };
    this.cat = cat;
    this.state = {
      bottleType: v.bottleType || 'LM', side: v.side || 'I',
      loc: v.weightLocation || v.heightLocation || (cat === 'height' ? 'centro_salud' : 'farmacia'),
      cloth: v.weightClothing || 'desnudo', bathType: v.bathType || 'completo', diaperType: v.diaperType || 'pipi',
      storage: v.storage || (e ? 'uso' : this.lastStorage()), editing: e,
      how: v.how || '', where: v.where || '', kind: v.sleepKind || ''
    };
    const c = CATS[cat];
    Sheet.open(`
      <h3 class="sheet-title">${c.icon} ${e ? 'Editar' : 'Nuevo'}: ${c.label}</h3>
      <div class="grid2">
        <div><label class="lbl">Fecha</label><input class="input" type="date" id="f-date" value="${esc(v.date)}"></div>
        <div><label class="lbl">Hora</label><div class="row"><input class="input" type="time" id="f-time" value="${esc(v.time)}"><button class="btn btn-sm" id="f-now">Ahora</button></div></div>
      </div>
      <div id="f-fields">${this.fields(cat, v)}</div>
      <label class="lbl">Nota (opcional)</label>
      <input class="input" id="f-note" value="${esc(v.note || '')}" placeholder="Ej. regurgitó un poco">
      ${e && e.by ? `<p class="tiny muted">Último cambio: ${esc(e.by)}</p>` : ''}
      <div class="row-end">
        ${e ? '<button class="btn btn-danger" id="f-del">Borrar</button><span class="grow"></span>' : ''}
        <button class="btn" id="f-cancel">Cancelar</button>
        <button class="btn btn-primary" id="f-save">Guardar</button>
      </div>`, {
      onOpen: body => {
        $('#f-now', body).onclick = () => { $('#f-time', body).value = nowHHMM(); $('#f-date', body).value = isoDate(); };
        $('#f-cancel', body).onclick = () => Sheet.close();
        $('#f-save', body).onclick = () => this.save(e);
        if (e) $('#f-del', body).onclick = async () => {
          if (await confirmSheet('¿Borrar registro?', `${describe(e).title} · ${fmtDateES(e.date)} ${e.time}`, 'Borrar', true)) Ctl.remove(e.id);
        };
        this.bind(body);
      }
    });
  },

  defaults(cat) {
    if (cat === 'bottle') {
      const last = Ctl.all().filter(e => e.category === 'bottle').pop();
      const type = last ? last.bottleType : 'LM';
      return { bottleType: type, ml: type === 'MIX' ? '' : RegistroView.defaultMl().ml };
    }
    if (cat === 'breast') return { minutes: 15 };
    if (cat === 'sleep') return { endDate: RegistroView.date(), endTime: '' };
    return {};
  },
  lastStorage() {
    const last = Ctl.all().filter(e => e.category === 'pump' && e.storage).pop();
    return last ? last.storage : 'nevera';
  },

  seg(name, options, current) {
    return `<div class="seg" data-seg="${name}">${options.map(([val, label, small]) =>
      `<button type="button" data-val="${esc(val)}" class="${val === current ? 'on' : ''}">${label}${small ? `<small>${small}</small>` : ''}</button>`).join('')}</div>`;
  },
  /** Botones de los que se puede elegir uno o ninguno */
  toggles(name, options) {
    return `<div class="row-wrap" data-tog="${name}">${options.map(([k, l]) => `<button type="button" class="chip ${this.state[name] === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>`;
  },
  mlChips(target, values) {
    return `<div class="row-wrap" style="margin-top:6px">${values.map(v => `<button type="button" class="chip" data-add="${target}" data-v="${v}">+${v}</button>`).join('')}<button type="button" class="chip" data-clear="${target}">C</button></div>`;
  },

  fields(cat, v) {
    const st = this.state;
    switch (cat) {
      case 'diaper':
        return `<label class="lbl">Tipo</label>${this.seg('diaperType', [['pipi', '💧 Pipí'], ['caca', '💩 Caca']], st.diaperType)}`;
      case 'bottle':
        return `<label class="lbl">Leche</label>
          ${this.seg('bottleType', [['LM', 'LM', 'Materna'], ['LA', 'LA', 'Artificial'], ['MIX', 'LM + LA', 'Mezcla']], st.bottleType)}
          <div id="b-single" class="${st.bottleType === 'MIX' ? 'hidden' : ''}">
            <label class="lbl">Cantidad tomada</label>
            <div class="input-unit"><input class="input big-num" type="number" inputmode="numeric" id="f-ml" value="${v.ml || ''}" placeholder="0"><span>ml</span></div>
            ${this.mlChips('f-ml', [10, 30, 60, 90])}
          </div>
          <div id="b-mix" class="grid2 ${st.bottleType === 'MIX' ? '' : 'hidden'}">
            <div><label class="lbl">LM (ml)</label><input class="input big-num" type="number" inputmode="numeric" id="f-mllm" value="${v.mlLM || ''}"></div>
            <div><label class="lbl">LA (ml)</label><input class="input big-num" type="number" inputmode="numeric" id="f-mlla" value="${v.mlLA || ''}"></div>
          </div>
          ${this.bankHtml(v)}`;
      case 'breast':
        return `<label class="lbl">Pecho</label>
          ${this.seg('side', [['I', 'I', 'Izquierdo'], ['D', 'D', 'Derecho'], ['I+D', 'I + D', 'Ambos']], st.side)}
          <label class="lbl">Minutos</label>
          <div class="input-unit"><input class="input big-num" type="number" inputmode="numeric" id="f-min" value="${v.minutes != null ? v.minutes : ''}"><span>min</span></div>
          ${this.mlChips('f-min', [5, 10, 15])}
          ${v.running ? '<label class="check"><input type="checkbox" id="f-running" checked> ⏱ Cronómetro en marcha (desmárcalo para terminar la toma)</label>' : ''}`;
      case 'pump':
        return `<label class="lbl">Cantidad extraída</label>
          <div class="input-unit"><input class="input big-num" type="number" inputmode="numeric" id="f-ml" value="${v.ml || ''}" placeholder="0"><span>ml</span></div>
          ${this.mlChips('f-ml', [10, 30, 50])}
          <label class="lbl">¿Dónde va la leche?</label>
          ${this.seg('storage', [['nevera', '🧊', 'Nevera'], ['congelador', '❄️', 'Congelador'], ['uso', '🍼', 'Uso directo']], st.storage)}
          <p class="tiny muted">Nevera y congelador pasan al 🥛 Banco de leche, con su fecha de caducidad.</p>`;
      case 'sleep':
        return `<p class="tiny muted" style="margin:6px 0 0">La fecha y hora de arriba son el <b>inicio</b> del sueño.</p>
          <label class="check"><input type="checkbox" id="f-running" ${v.running ? 'checked' : ''}> 😴 Sigue durmiendo (cronómetro en marcha)</label>
          <div id="sleep-end" class="grid2 ${v.running ? 'hidden' : ''}">
            <div><label class="lbl">Se despertó (fecha)</label><input class="input" type="date" id="f-enddate" value="${esc(v.endDate || v.date)}"></div>
            <div><label class="lbl">Hora</label><input class="input" type="time" id="f-endtime" value="${esc(v.endTime || '')}"></div>
          </div>
          <label class="lbl">Tipo</label>${this.seg('kind', [['', 'Automático'], ['siesta', '😴 Siesta'], ['noche', '🌙 Noche']], st.kind)}
          <label class="lbl">Cómo se durmió (opcional)</label>${this.toggles('how', SLEEP_HOW)}
          <label class="lbl">Dónde (opcional)</label>${this.toggles('where', SLEEP_WHERE)}`;
      case 'med': {
        const meds = Health.meds().filter(m => m.active !== false);
        const cur = v.medId || (meds[0] && meds[0].id) || '_otro';
        return `<label class="lbl">Medicina</label>
          <select class="input" id="f-med">${meds.map(m => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.name)}${m.dose ? ' · ' + esc(m.dose) : ''}</option>`).join('')}
            <option value="_otro" ${cur === '_otro' ? 'selected' : ''}>Otra…</option></select>
          <div id="med-other" class="${cur === '_otro' ? '' : 'hidden'}">
            <label class="lbl">Nombre</label><input class="input" id="f-medname" value="${esc(v.medId ? '' : v.medName || '')}" placeholder="Ej. Paracetamol">
          </div>
          <label class="lbl">Dosis (opcional)</label><input class="input" id="f-dose" value="${esc(v.dose || '')}" placeholder="Ej. 1 gota, 2,5 ml">
          <p class="tiny muted">Las medicinas diarias (vitamina D...) se configuran en 🩺 Salud y salen como recordatorio en «Apuntar».</p>`;
      }
      case 'weight':
        return `<label class="lbl">Lugar</label>
          ${this.seg('loc', [['farmacia', '🏥 Farmacia'], ['centro_salud', '🩺 C. Salud'], ['casa', '🏠 Casa']], st.loc)}
          <label class="lbl">Condición</label>
          ${this.seg('cloth', [['desnudo', '👶', 'Desnudo'], ['panal', '🩲', 'En pañal'], ['vestido_panal', '👕', 'Vestido']], st.cloth)}
          <label class="lbl">Peso</label>
          <div class="input-unit"><input class="input big-num" type="text" inputmode="decimal" id="f-kg" value="${v.weightKg || ''}" placeholder="3,450"><span>kg</span></div>`;
      case 'height':
        return `<label class="lbl">Lugar</label>
          ${this.seg('loc', [['centro_salud', '🩺 C. Salud'], ['farmacia', '🏥 Farmacia'], ['casa', '🏠 Casa']], st.loc)}
          <div class="grid2">
            <div><label class="lbl">Longitud / altura</label>
              <div class="input-unit"><input class="input big-num" type="text" inputmode="decimal" id="f-cm" value="${v.heightCm || ''}" placeholder="50,5"><span>cm</span></div></div>
            <div><label class="lbl">Perímetro cabeza</label>
              <div class="input-unit"><input class="input big-num" type="text" inputmode="decimal" id="f-head" value="${v.headCm || ''}" placeholder="35,0"><span>cm</span></div></div>
          </div>
          <p class="tiny muted">Rellena lo que te hayan medido (uno o los dos). Se comparan con las tablas de la OMS en 📊 Gráficas.</p>`;
      case 'bath':
        return `<label class="lbl">Tipo de baño</label>
          ${this.seg('bathType', [['completo', '🛁 Completo'], ['esponja', '🧽 Esponja']], st.bathType)}`;
    }
    return '';
  },

  /** Casilla "sacar del banco de leche" en biberones de leche materna */
  bankHtml(v) {
    const e = this.state.editing;
    const avail = Bank.stock(e && e.id).fridge;
    const used = e && Array.isArray(e.bank) && e.bank.length;
    if (!avail && !used) return `<p class="tiny muted" id="bank-box">🥛 No hay leche en la nevera del banco.</p>`;
    const checked = e ? used : true;
    return `<label class="check ${this.state.bottleType === 'LA' ? 'hidden' : ''}" id="bank-box">
      <input type="checkbox" id="f-bank" ${checked ? 'checked' : ''}> 🥛 Descontar la LM del banco (nevera: ${avail} ml disponibles; se usa primero la que antes caduca)</label>`;
  },

  bind(body) {
    $$('[data-seg]', body).forEach(seg => {
      $$('button', seg).forEach(b => b.onclick = () => {
        $$('button', seg).forEach(x => x.classList.toggle('on', x === b));
        this.state[seg.dataset.seg] = b.dataset.val;
        if (seg.dataset.seg === 'bottleType') {
          $('#b-single', body).classList.toggle('hidden', b.dataset.val === 'MIX');
          $('#b-mix', body).classList.toggle('hidden', b.dataset.val !== 'MIX');
          const bb = $('#bank-box', body); if (bb) bb.classList.toggle('hidden', b.dataset.val === 'LA');
        }
      });
    });
    $$('[data-tog]', body).forEach(g => $$('button', g).forEach(b => b.onclick = () => {
      const n = g.dataset.tog;
      this.state[n] = this.state[n] === b.dataset.k ? '' : b.dataset.k;
      $$('button', g).forEach(x => x.classList.toggle('on', x.dataset.k === this.state[n]));
    }));
    const run = $('#f-running', body), end = $('#sleep-end', body);
    if (run && end) run.onchange = () => {
      end.classList.toggle('hidden', run.checked);
      if (!run.checked && !$('#f-endtime', body).value) { $('#f-endtime', body).value = nowHHMM(); $('#f-enddate', body).value = isoDate(); }
    };
    const med = $('#f-med', body);
    if (med) med.onchange = () => {
      $('#med-other', body).classList.toggle('hidden', med.value !== '_otro');
      const m = Health.meds().find(x => x.id === med.value);
      if (m) $('#f-dose', body).value = m.dose || '';
    };
    $$('[data-add]', body).forEach(b => b.onclick = () => {
      const inp = $('#' + b.dataset.add, body);
      inp.value = (Number(inp.value) || 0) + Number(b.dataset.v);
    });
    $$('[data-clear]', body).forEach(b => b.onclick = () => { $('#' + b.dataset.clear, body).value = ''; });
  },

  read(body) {
    const num = id => { const el = $('#' + id, body); return el ? Number(String(el.value).replace(',', '.')) : NaN; };
    const st = this.state;
    switch (this.cat) {
      case 'diaper': return { diaperType: st.diaperType, value: 1 };
      case 'bottle': {
        if (st.bottleType === 'MIX') {
          const lm = num('f-mllm') || 0, la = num('f-mlla') || 0;
          if (lm + la <= 0) throw new Error('Indica los ml de LM y/o LA');
          return { bottleType: 'MIX', mlLM: lm, mlLA: la, ml: lm + la };
        }
        const ml = num('f-ml');
        if (!(ml > 0)) throw new Error('Indica los ml tomados');
        return { bottleType: st.bottleType, mlLM: st.bottleType === 'LM' ? ml : 0, mlLA: st.bottleType === 'LA' ? ml : 0, ml };
      }
      case 'breast': {
        const run = $('#f-running', body);
        return { side: st.side, minutes: num('f-min') || 0, running: !!(run && run.checked) };
      }
      case 'pump': {
        const ml = num('f-ml');
        if (!(ml > 0)) throw new Error('Indica los ml extraídos');
        return { ml, storage: st.storage };
      }
      case 'sleep': {
        const extra = { how: st.how, where: st.where, sleepKind: st.kind };
        if ($('#f-running', body).checked) return { running: true, endDate: '', endTime: '', minutes: 0, ...extra };
        const endDate = $('#f-enddate', body).value, endTime = $('#f-endtime', body).value;
        if (!endDate || !endTime) throw new Error('Indica cuándo se despertó (o marca «sigue durmiendo»)');
        const start = toTs($('#f-date', body).value, $('#f-time', body).value), end = toTs(endDate, endTime);
        if (end <= start) throw new Error('La hora de despertar debe ser posterior al inicio');
        if (end - start > 16 * 3600000) throw new Error('¿Más de 16 horas seguidas? Revisa las fechas');
        return { running: false, endDate, endTime, minutes: Math.round((end - start) / 60000), ...extra };
      }
      case 'med': {
        const id = $('#f-med', body).value;
        const m = Health.meds().find(x => x.id === id);
        const name = m ? m.name : $('#f-medname', body).value.trim();
        if (!name) throw new Error('Escribe el nombre de la medicina');
        return { medId: m ? m.id : '', medName: name, dose: $('#f-dose', body).value.trim() };
      }
      case 'weight': {
        const kg = num('f-kg');
        if (!(kg > 0.5 && kg < 40)) throw new Error('Peso no válido (en kg, ej. 3,450)');
        return { weightKg: kg, weightLocation: st.loc, weightClothing: st.cloth };
      }
      case 'height': {
        const cm = num('f-cm'), head = num('f-head');
        const hasCm = String($('#f-cm', body).value).trim() !== '', hasHead = String($('#f-head', body).value).trim() !== '';
        if (!hasCm && !hasHead) throw new Error('Indica la longitud, el perímetro de la cabeza o ambos');
        if (hasCm && !(cm > 30 && cm < 200)) throw new Error('Longitud no válida (en cm)');
        if (hasHead && !(head > 20 && head < 70)) throw new Error('Perímetro de cabeza no válido (en cm)');
        return { heightCm: hasCm ? cm : null, headCm: hasHead ? head : null, heightLocation: st.loc };
      }
      case 'bath': return { bathType: st.bathType };
    }
    return {};
  },

  save(existing) {
    const body = Sheet.body();
    let fields;
    try { fields = this.read(body); } catch (err) { toast(err.message, { tone: 'warn' }); return; }
    const date = $('#f-date', body).value, time = $('#f-time', body).value;
    if (!date || !time) { toast('Falta fecha u hora', { tone: 'warn' }); return; }
    const common = { date, time, note: $('#f-note', body).value.trim() };
    // Biberón con leche materna: se descuenta del banco (se recalcula si se edita)
    if (this.cat === 'bottle') {
      const bank = $('#f-bank', body);
      fields.bank = bank && bank.checked && fields.mlLM > 0 ? Bank.allocate(fields.mlLM, existing && existing.id) : [];
      const taken = fields.bank.reduce((a, b) => a + b.ml, 0);
      if (bank && bank.checked && taken < fields.mlLM) toast(`🥛 Solo había ${taken} ml en la nevera del banco`, { tone: 'warn' });
    }
    Sheet.close();
    if (existing) {
      Ctl.edit(existing.id, { ...common, ...fields });
      toast('Cambios guardados');
    } else {
      Ctl.add({ ...common, category: this.cat, ...fields });
    }
    if (this.cat === 'sleep') {
      const clash = Sueno.overlap(existing && existing.id, common, fields);
      if (clash) toast(`Ojo: se solapa con otro sueño (${clash.time} → ${clash.endTime || '…'})`, { tone: 'warn', ms: 6000 });
    }
  }
};


/* ---------------- Vista Calendario (también se usa dentro de Registro en PC) ---------------- */
const CalendarView = {
  month: null, // 'YYYY-MM'

  cardHtml(month, entries, feeds, compact) {
    if (!month) month = App.selDate.slice(0, 7);
    this.month = month;
    const [y, m] = month.split('-').map(Number);
    const startWd = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const daysIn = new Date(y, m, 0).getDate();
    const today = isoDate();
    const birth = App.child.birthDate;
    let cells = '';
    for (let i = 0; i < startWd; i++) cells += '<div></div>';
    const tot = { feeds: 0, ml: 0, pipi: 0, caca: 0, days: 0 };
    for (let d = 1; d <= daysIn; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const s = dayStats(iso, entries, feeds);
      const has = s.feeds || s.pipi || s.caca || s.pumpN || s.weights.length || s.heights.length || s.baths;
      if (has) { tot.days++; tot.feeds += s.feeds; tot.ml += s.ml; tot.pipi += s.pipi; tot.caca += s.caca; }
      const w = s.weights[s.weights.length - 1];
      cells += `<button class="cal-day ${iso < birth ? 'out' : ''} ${iso === today ? 'today' : ''} ${iso === App.selDate ? 'sel' : ''}" data-day="${iso}">
        <span class="n">${d}</span>
        ${has ? `<span class="m">${s.feeds ? `<span class="fb">🍼<b>${s.feeds}</b></span>` : ''}${s.ml ? `<span class="fb">${s.ml}</span>` : ''}</span>
        <span class="m">${s.pipi ? `<span class="pb">💧<b>${s.pipi}</b></span>` : ''}${s.caca ? `<span class="cb">💩<b>${s.caca}</b></span>` : ''}</span>
        <span class="m">${w ? `<span class="wb">⚖️${Number(w.weightKg).toFixed(2)}</span>` : ''}${s.heights.length ? '📏' : ''}${s.baths ? '🛁' : ''}</span>${s.sleepMin >= 30 ? `<span class="m"><span class="sb">😴<b>${Math.round(s.sleepMin / 60)}h</b></span></span>` : ''}` : ''}
      </button>`;
    }
    this._tot = tot;
    return `
      <div class="card">
        <div class="row-between mb">
          <button class="icon-btn" data-m="-1" aria-label="Mes anterior">◀</button>
          <div class="center"><div class="bold" style="font-size:17px">${MONTHS_CAP[m - 1]} ${y}</div>
            <div class="tiny muted">${esc(babyAge(birth, `${y}-${String(m).padStart(2, '0')}-${String(Math.min(daysIn, 28)).padStart(2, '0')}`))}</div></div>
          <button class="icon-btn" data-m="1" aria-label="Mes siguiente">▶</button>
        </div>
        <div class="cal-head"><div>L</div><div>M</div><div>X</div><div>J</div><div>V</div><div>S</div><div>D</div></div>
        <div class="cal-grid">${cells}</div>
        <div class="row-wrap mt tiny muted">
          <span class="fb">🍼 tomas · ml</span><span class="pb">💧 pipí</span><span class="cb">💩 caca</span><span class="wb">⚖️ peso</span><span>📏 altura</span><span>🛁 baño</span><span class="sb">😴 sueño</span>
          ${compact ? '<span>Toca un día para verlo</span>' : ''}
        </div>
      </div>`;
  },

  /** Tocar un día cambia la fecha; el calendario sigue abierto */
  bind(el, onPick) {
    $$('[data-m]', el).forEach(b => b.onclick = () => {
      const [y, m] = this.month.split('-').map(Number);
      const d = new Date(y, m - 1 + Number(b.dataset.m), 1);
      this.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      App.render();
    });
    $$('[data-day]', el).forEach(b => b.onclick = () => { if (onPick) onPick(); App.setDate(b.dataset.day); });
  }
};

/* ---------------- Cronómetros: sueño y toma de pecho ----------------
   Un cronómetro es un registro con running:true. Como se guarda y sincroniza
   igual que el resto, si uno lo inicia en su móvil el otro puede pararlo. */
const Timers = {
  running(cat) { return Ctl.all().find(e => e.category === cat && e.running); },

  breastHtml(br) {
    const used = br.sidesUsed || [br.side];
    return `<div class="timer on breast"><div><b>🤱 Pecho ${br.side === 'I' ? 'izquierdo' : 'derecho'}</b> desde ${esc(br.time)} · <b>${fmtDur((Date.now() - toTs(br.date, br.time)) / 60000)}</b>${used.length > 1 ? ' · usados los dos' : ''}</div>
      <div class="row"><button class="btn btn-sm" data-t="switch">↔ Cambiar a ${br.side === 'I' ? 'derecho' : 'izquierdo'}</button><button class="btn btn-sm btn-primary" data-t="stopbr">⏹ Terminar</button></div></div>`;
  },

  bind(el) {
    $$('[data-t]', el).forEach(b => b.onclick = () => this.action(b.dataset.t));
  },

  action(t) {
    const date = RegistroView.date(), time = RegistroView.effectiveTime(), at = toTs(date, time);
    if (t === 'sleep') {
      const clash = Ctl.all().find(x => x.category === 'sleep' && !x.running && toTs(x.date, x.time) <= at && sleepEnd(x) > at);
      if (clash) { toast(`A esa hora ya hay un sueño apuntado (${clash.time} → ${clash.endTime})`, { tone: 'warn' }); return; }
      const e = Ctl.add({ date, time, category: 'sleep', running: true, endDate: '', endTime: '' }, { silent: true });
      toast(`😴 Durmiendo desde ${time}`, { actions: [{ label: 'Cambiar hora', fn: () => EntryForm.open(e.id) }] });
    } else if (t === 'wake') {
      // Si los dos iniciaron el cronómetro, vale el primero y se quitan los repetidos
      const runs = Ctl.all().filter(x => x.category === 'sleep' && x.running).sort((a, b) => toTs(a.date, a.time) - toTs(b.date, b.time));
      const e = runs[0];
      const end = at, start = toTs(e.date, e.time);
      if (end <= start) { toast(`Se durmió a las ${e.time}: elige una hora posterior`, { tone: 'warn' }); return; }
      runs.slice(1).forEach(x => Ctl.remove(x.id, true));
      Ctl.edit(e.id, { running: false, endDate: date, endTime: time, minutes: Math.round((end - start) / 60000) });
      toast(`${runs.length > 1 ? 'Había dos cronómetros y los he juntado. ' : ''}😴 Ha dormido ${fmtDur((end - start) / 60000)}`, { actions: [{ label: 'Corregir', fn: () => EntryForm.open(e.id) }] });
    } else if (t === 'brI' || t === 'brD') {
      const side = t === 'brI' ? 'I' : 'D';
      const e = Ctl.add({ date, time, category: 'breast', running: true, side, sidesUsed: [side], minutes: 0 }, { silent: true });
      toast(`🤱 Pecho ${side === 'I' ? 'izquierdo' : 'derecho'} desde ${time}`, { actions: [{ label: 'Cambiar hora', fn: () => EntryForm.open(e.id) }] });
    } else if (t === 'switch') {
      const e = this.running('breast');
      const side = e.side === 'I' ? 'D' : 'I';
      const used = Array.from(new Set([...(e.sidesUsed || [e.side]), side]));
      Ctl.edit(e.id, { side, sidesUsed: used });
    } else if (t === 'stopbr') {
      const e = this.running('breast');
      const used = e.sidesUsed || [e.side];
      const min = Math.max(1, Math.round((Math.max(at, toTs(e.date, e.time)) - toTs(e.date, e.time)) / 60000));
      Ctl.edit(e.id, { running: false, minutes: min, side: used.length > 1 ? 'I+D' : e.side });
      toast(`🤱 Toma de pecho: ${min} min`, { actions: [{ label: 'Corregir', fn: () => EntryForm.open(e.id) }] });
    }
  }
};