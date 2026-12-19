'use strict';

/* Tiempo que suelen aguantar despiertos: [desde mes, min, max] en minutos.
   Fuente: Cleveland Clinic (2024), hasta 12 meses. No existe una tabla validada por estudios:
   es una orientación. Para mayores de 12 meses se mantiene el último tramo y mandan sus datos. */
const WAKE_TABLE = [[0, 30, 60], [1, 60, 120], [3, 75, 150], [5, 120, 240], [7, 150, 270], [10, 180, 360]];
const MONTH_DAYS = 30.4375;

const Sueno = {
  _c: {},
  all(entries = Ctl.all()) {
    const min = Math.floor(Date.now() / 20000); // un sueño en marcha crece: se refresca cada 20 s
    if (this._c.entries !== entries || this._c.min !== min) {
      this._c = { entries, min, list: entries.filter(e => e.category === 'sleep')
        .map(e => ({ e, a: toTs(e.date, e.time), b: sleepEnd(e) }))
        .sort((x, y) => x.a - y.a) };
    }
    return this._c.list;
  },
  /** Otro sueño que coincida en el tiempo con el que se acaba de guardar */
  overlap(id, common, f) {
    const a = toTs(common.date, common.time), b = f.running ? Date.now() : toTs(f.endDate, f.endTime);
    const hit = this.all().find(s => s.e.id !== id && s.a < b && s.b > a && !(s.a === a && s.b === b && !id));
    return hit ? hit.e : null;
  },
  /** Noche si se marcó así; si no, por la hora a la que empezó (19:30 a 7:00) */
  isNight(e) {
    if (e.sleepKind) return e.sleepKind === 'noche';
    return e.time >= '19:30' || e.time < '07:00';
  },
  lastWake(entries = Ctl.all()) {
    const now = Date.now();
    let best = null;
    for (const s of this.all(entries)) if (!s.e.running && s.e.endTime && s.b <= now && (!best || s.b > best.b)) best = s;
    return best;
  },

  /** Día de sueño de 7:00 a 7:00, para que la noche no se parta a medianoche */
  day(iso, entries = Ctl.all()) {
    const d0 = toTs(iso, '07:00'), d1 = toTs(addDays(iso, 1), '07:00');
    const segs = this.all(entries).filter(s => s.b > d0 && s.a < d1);
    const r = { d0, d1, segs, total: 0, night: 0, naps: 0, nap: 0, longest: 0, wakes: 0 };
    let prevNight = null, cursor = d0; // si dos sueños se solapan, el tiempo común cuenta una vez
    for (const s of segs) {
      const min = Math.max(0, Math.min(s.b, d1) - Math.max(s.a, cursor)) / 60000, n = this.isNight(s.e);
      cursor = Math.max(cursor, s.b);
      r.total += min;
      if (n) {
        r.night += min;
        if (prevNight && s.a >= d0 && (s.a - prevNight.b) / 60000 <= 150) r.wakes++;
        prevNight = s;
      } else { r.nap += min; if (s.a >= d0) r.naps++; }
      if (s.a >= d0) r.longest = Math.max(r.longest, (s.b - s.a) / 60000);
    }
    return r;
  },

  /** Edad en días en un momento dado. Si fue prematuro (<37 semanas) se usa la edad corregida */
  ageDays(ts = Date.now()) {
    let d = (ts - toTs(App.child.birthDate, '00:00')) / 86400000;
    const g = Number(App.child.gestWeeks) || 0;
    if (g >= 22 && g < 37) d -= (40 - g) * 7;
    return Math.max(0, d);
  },

  /** Rango de la tabla para esa edad, con un paso gradual de 14 días entre tramos */
  ageRange(days) {
    let i = 0;
    while (i + 1 < WAKE_TABLE.length && days >= WAKE_TABLE[i + 1][0] * MONTH_DAYS) i++;
    for (const j of [i, i + 1]) {
      if (j < 1 || j >= WAKE_TABLE.length) continue;
      const x = days - WAKE_TABLE[j][0] * MONTH_DAYS;
      if (x > -7 && x < 7) {
        const f = (x + 7) / 14, a = WAKE_TABLE[j - 1], b = WAKE_TABLE[j];
        return { min: a[1] + f * (b[1] - a[1]), max: a[2] + f * (b[2] - a[2]) };
      }
    }
    return { min: WAKE_TABLE[i][1], max: WAKE_TABLE[i][2] };
  },

  /** Sueños terminados, uniendo los que se interrumpen menos de 20 min (es el mismo sueño) */
  blocks(entries = Ctl.all(), until = Date.now()) {
    const out = [];
    for (const s of this.all(entries)) {
      if (s.e.running || !s.e.endTime || s.b > until || s.b <= s.a) continue;
      const p = out[out.length - 1];
      if (p && s.a - p.b < 20 * 60000) p.b = Math.max(p.b, s.b);
      else out.push({ a: s.a, b: s.b, e: s.e });
    }
    return out;
  },
  isDayWake(ts) { const h = new Date(ts).getHours(); return h >= 6 && h < 20; },

  /** Cuánto aguantará despierto, calculado SOLO con lo que se sabía en «until».
      Se parte del rango por edad (pesa como 8 siestas) y se ajusta con sus ratos despierto de día
      de los últimos 14 días, en escala logarítmica. lo–hi es la franja donde deberían caer unas
      8 de cada 10 siestas. La misma fórmula está en herramientas/sueno_formula.py para comprobarla. */
  learn(entries = Ctl.all(), until = Date.now()) {
    const age = this.ageRange(this.ageDays(until)), list = this.blocks(entries, until), from = until - 14 * 86400000;
    const x = [], naps = [];
    list.forEach((s, i) => {
      if (s.a >= from && !this.isNight(s.e)) naps.push((s.b - s.a) / 60000);
      const next = list[i + 1];
      if (!next || s.b < from || !this.isDayWake(s.b)) return;
      const g = (next.a - s.b) / 60000;
      if (g >= 20 && g <= 1.5 * age.max) x.push(Math.log(g)); // más largo: seguramente falta un sueño por apuntar
    });
    const K = 8, NU = 8, Z = 1.2816, n = x.length;
    const mu0 = (Math.log(age.min) + Math.log(age.max)) / 2, sd0 = (Math.log(age.max) - Math.log(age.min)) / 2;
    const raw = (K * mu0 + x.reduce((a, b) => a + b, 0)) / (K + n);
    const sd = Math.sqrt((NU * sd0 * sd0 + x.reduce((a, b) => a + (b - raw) * (b - raw), 0)) / (NU + n));
    // Límites de cordura: aunque los datos digan otra cosa, nunca muy lejos de lo habitual a su edad
    const m = Math.min(Math.max(raw, Math.log(0.6 * age.min)), Math.log(1.4 * age.max));
    const z = (Z + (Z ** 3 + Z) / (4 * (NU + n))) * Math.sqrt(1 + 1 / (K + n)); // con pocos datos, más margen
    naps.sort((a, b) => a - b);
    return {
      n, level: n < 8 ? 0 : n < 25 ? 1 : 2, age,
      odd: n >= 8 && Math.exp(raw) < 0.6 * age.min, // sale demasiado corto para su edad
      lo: Math.max(0.5 * age.min, Math.exp(m - z * sd)), mid: Math.exp(m), hi: Math.min(1.5 * age.max, Math.exp(m + z * sd)),
      napMin: naps.length >= 5 ? Math.min(150, Math.max(30, naps[naps.length >> 1])) : 60
    };
  },

  predict(entries = Ctl.all()) {
    const run = entries.find(e => e.category === 'sleep' && e.running);
    if (run) return { state: 'sleeping', run };
    const now = Date.now(), list = this.blocks(entries, now), last = list[list.length - 1];
    if (!last) return { state: 'unknown' };
    const L = this.learn(entries, last.b), awake = (now - last.b) / 60000;
    if (!this.isDayWake(last.b) && awake < 1.5 * L.age.max) return { state: 'night', L, last, awake };
    if (awake > 1.5 * L.age.max) return { state: 'unknown', L, last };
    return { state: 'ok', L, last, awake, from: last.b + L.lo * 60000, mid: last.b + L.mid * 60000, to: last.b + L.hi * 60000 };
  },

  /** Siestas de hoy: para cada una, lo que se esperaba ANTES de que ocurriera y lo que pasó */
  plan(entries = Ctl.all()) {
    const iso = isoDate(), now = Date.now(), d = this.day(iso, entries), list = this.blocks(entries, now), rows = [];
    list.forEach((s, i) => {
      if (s.a < d.d0 || this.isNight(s.e)) return;
      const prev = list[i - 1];
      let est = null;
      if (prev && this.isDayWake(prev.b)) {
        const L = this.learn(entries, prev.b), g = (s.a - prev.b) / 60000;
        if (g <= 1.5 * L.age.max) est = { from: prev.b + L.lo * 60000, mid: prev.b + L.mid * 60000, to: prev.b + L.hi * 60000, nap: L.napMin };
      }
      rows.push({ est, real: s, hit: est ? s.a >= est.from && s.a <= est.to : null });
    });
    const p = this.predict(entries), end = toTs(iso, '20:00');
    let t = null, L = p.L;
    if (p.state === 'sleeping') {
      const a = toTs(p.run.date, p.run.time);
      L = this.learn(entries, now);
      if (!this.isNight(p.run)) { rows.push({ est: null, real: { a, b: now, running: true }, hit: null }); t = Math.max(now, a + L.napMin * 60000); }
    } else if (p.state === 'ok') {
      rows.push({ est: { from: p.from, mid: p.mid, to: p.to, nap: L.napMin }, real: null, next: true });
      t = Math.max(now, p.mid) + L.napMin * 60000;
    }
    // Las siguientes son cada vez menos seguras: solo una hora aproximada, redondeada a 15 min
    for (let k = 0; t && k < 6; k++) {
      const mid = Math.round((t + L.mid * 60000) / 900000) * 900000;
      if (mid >= end) break;
      rows.push({ est: { mid, nap: L.napMin, rough: true }, real: null });
      t = mid + L.napMin * 60000;
    }
    return { rows, d, L, bed: this.bedtime(entries) };
  },

  /** Hora habitual de empezar la noche. Antes de los 4 meses no hay ritmo estable: no se estima */
  bedtime(entries = Ctl.all()) {
    if (this.ageDays() < 4 * MONTH_DAYS) return null;
    const v = [];
    for (let i = 1; i <= 14; i++) {
      const d0 = toTs(addDays(isoDate(), -i), '18:00'), s = this.blocks(entries).find(x => x.a >= d0 && x.a < d0 + 6 * 3600000 && this.isNight(x.e));
      if (s) v.push((s.a - d0) / 60000);
    }
    if (v.length < 5) return null;
    v.sort((a, b) => a - b);
    return Math.round((toTs(isoDate(), '18:00') + v[v.length >> 1] * 60000) / 900000) * 900000;
  },

  /** Aciertos reales: siestas de los últimos 14 días que cayeron en la franja que se habría dado */
  accuracy(entries = Ctl.all()) {
    const now = Date.now(), list = this.blocks(entries, now), from = now - 14 * 86400000;
    let hit = 0, n = 0;
    for (let i = 1; i < list.length; i++) {
      const s = list[i], prev = list[i - 1], g = (s.a - prev.b) / 60000;
      if (s.a < from || !this.isDayWake(prev.b)) continue;
      const L = this.learn(entries, prev.b);
      if (g > 1.5 * L.age.max) continue;
      n++;
      if (g >= L.lo && g <= L.hi) hit++;
    }
    return n >= 5 ? { hit, n } : null;
  },

  /** Horas de sueño en 24 h. <4 meses: National Sleep Foundation (la AASM no da cifra); después, AASM */
  ageTotal() {
    const m = this.ageDays() / MONTH_DAYS;
    return m < 4 ? [14, 17] : m < 12 ? [12, 16] : [11, 14];
  },
  /** Minutos a partir de los que un día se considera bien apuntado */
  goodMin() { return this.ageTotal()[0] * 60 * 0.8; },

  /** Media de 7 días. Solo cuentan los días bien apuntados, para no dar cifras falsas */
  average(endIso, entries = Ctl.all()) {
    const days = Array.from({ length: 7 }, (_, i) => this.day(addDays(endIso, -i), entries)).filter(d => d.total >= this.goodMin());
    if (days.length < 3) return { n: days.length };
    const m = k => days.reduce((a, d) => a + d[k], 0) / days.length;
    return { n: days.length, total: m('total'), night: m('night'), nap: m('nap'), naps: m('naps'), longest: m('longest'), wakes: m('wakes') };
  },

  /** Duración media de las siestas según cómo se durmió (con 4 o más de cada) */
  byHow(entries = Ctl.all()) {
    const from = Date.now() - 30 * 86400000, g = {};
    for (const s of this.all(entries)) if (s.a >= from && !s.e.running && s.e.how && !this.isNight(s.e)) (g[s.e.how] = g[s.e.how] || []).push((s.b - s.a) / 60000);
    return Object.entries(g).filter(([, v]) => v.length >= 4).map(([k, v]) => ({ label: (SLEEP_HOW.find(x => x[0] === k) || [k, k])[1], n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length })).sort((a, b) => b.avg - a.avg);
  },

  trendsHtml(entries = Ctl.all()) {
    const y = addDays(isoDate(), -1), now = this.average(y, entries), prev = this.average(addDays(y, -7), entries), [lo, hi] = this.ageTotal();
    const how = this.byHow(entries);
    let body;
    if (!now.total) {
      body = `<p class="small" style="margin:0">Para comparar hacen falta al menos 3 días con el sueño bien apuntado (${fmtDur(Math.round(this.goodMin() / 30) * 30)} o más). Esta semana hay <b>${now.n}</b>. Apuntad también el sueño de la noche y aparecerá aquí.</p>`;
    } else {
      const row = (icon, label, k, f, eps) => {
        const d = prev.total ? now[k] - prev[k] : null;
        const t = d == null ? '—' : Math.abs(d) < eps ? 'igual' : `${d > 0 ? '▲' : '▼'} ${f(Math.abs(d))}`;
        return `<tr><td>${icon} ${label}</td><td><b>${f(now[k])}</b></td><td>${prev.total ? f(prev[k]) : '—'}</td><td>${t}</td></tr>`;
      };
      const h = now.total / 60;
      body = `<div class="table-wrap"><table class="t"><thead><tr><th>Media al día</th><th>Últimos 7 días</th><th>7 anteriores</th><th>Cambio</th></tr></thead><tbody>
        ${row('😴', 'Total', 'total', fmtDur, 10)}${row('🌙', 'De noche', 'night', fmtDur, 10)}${row('☀️', 'Siestas', 'nap', fmtDur, 10)}${row('🏆', 'Tramo más largo', 'longest', fmtDur, 5)}${row('👀', 'Despertares de noche', 'wakes', v => fmtNum(v, 1), 0.2)}</tbody></table></div>
        <p class="tiny muted" style="margin-bottom:0">Orientación para su edad: ${lo} a ${hi} h en total${h >= lo && h <= hi ? ', y está dentro' : ''}. ${lo === 14 ? 'En los primeros meses varía muchísimo de un bebé a otro (de 9 a 20 h en los estudios).' : 'Cada niño es distinto.'} Se usan ${now.n} días bien apuntados${prev.total ? ` y ${prev.n} de la semana anterior` : ''}.</p>`;
    }
    const best = how.length > 1 ? `<p class="small" style="margin:10px 0 0">⏱ <b>Siestas según cómo se duerme:</b> ${how.map(x => `${esc(x.label)} ${fmtDur(x.avg)} (${x.n})`).join(' · ')}</p>` : '';
    return `<div class="card"><h3 class="card-title">Sueño: esta semana y la anterior</h3>${body}${best}</div>`;
  }
};

const hhmmTs = ts => new Date(ts).toTimeString().slice(0, 5);

/* ---------------- Vista «El día»: solo para consultar ---------------- */
const DiaView = {
  sub: 'dia',      // dia | semana | mes
  calOpen: null,   // null = abierto en PC y cerrado en móvil
  details: false,  // «Ver siesta a siesta» abierto

  render() {
    const el = $('#view-dia');
    const iso = App.selDate, today = iso === isoDate();
    const entries = Ctl.all(), feeds = computeFeeds(entries), s = dayStats(iso, entries, feeds);
    const open = this.calOpen == null ? App.isDesktop() : this.calOpen;
    const side = $('#apuntar-slot'), keep = side ? side.scrollTop : 0;
    const head = `
      <div class="datebar">
        <button class="icon-btn" data-nav="-1" aria-label="Día anterior">◀</button>
        <div class="date-label">${esc(relDayLabel(iso))}<small>${esc(today ? fmtDateLong(iso) : babyAge(App.child.birthDate, iso))}</small>
          <input type="date" id="dia-date" value="${iso}" aria-label="Elegir fecha"></div>
        <button class="icon-btn" data-nav="1" aria-label="Día siguiente">▶</button>
        ${today ? '' : '<button class="btn btn-sm" data-today="1">Hoy</button>'}
      </div>
      <div class="dia-tools"><div class="seg">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, l]) => `<button data-sub="${k}" class="${this.sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${this.sub === 'mes' ? '' : `<button class="btn ${open ? 'btn-primary' : ''}" id="dia-cal" aria-expanded="${open}">📅 Calendario ${open ? '▴' : '▾'}</button>`}</div>`;
    const month = CalendarView.month || iso.slice(0, 7);
    const cal = this.sub === 'mes' || open ? CalendarView.cardHtml(month, entries, feeds, true) : '';
    let body;
    if (this.sub === 'mes') body = this.monthHtml();
    else if (this.sub === 'semana') body = this.weekHtml(iso, entries);
    else body = `${today ? this.planHtml(entries) : this.pastSleepHtml(iso, entries)}
        ${today ? `<div class="card" id="now-card">${RegistroView.nowHtml(entries, feeds)}</div>` : ''}
        <div class="card"><h3 class="card-title">Resumen del día</h3>${RegistroView.statsHtml(s)}</div>
        <div class="card"><div class="row-between"><h3 class="card-title">Registros del día (${Ctl.byDate(iso).length})</h3><span class="tiny muted">toca uno para editarlo</span></div>
          ${RegistroView.timelineHtml(iso, entries, feeds)}
          ${today ? '' : `<button class="btn btn-block mt" id="dia-add">＋ Apuntar algo en este día</button>`}</div>`;
    el.innerHTML = App.isDesktop()
      ? `<div class="desk-reg"><div>${head}${cal}${body}</div><div class="desk-side" id="apuntar-slot"></div></div>`
      : head + cal + body;
    if (App.isDesktop()) { RegistroView.render(); $('#apuntar-slot').scrollTop = keep; }

    $$('[data-nav]', el).forEach(b => b.onclick = () => App.setDate(addDays(iso, Number(b.dataset.nav) * (this.sub === 'semana' ? 7 : 1))));
    const t = $('[data-today]', el); if (t) t.onclick = () => App.setDate(isoDate());
    $('#dia-date', el).onchange = ev => saneDate(ev.target.value) && App.setDate(ev.target.value);
    $$('[data-sub]', el).forEach(b => b.onclick = () => { this.sub = b.dataset.sub; this.render(); });
    const c = $('#dia-cal', el); if (c) c.onclick = () => { this.calOpen = !open; this.render(); };
    if (cal) CalendarView.bind(el, () => { if (this.sub === 'mes') this.sub = 'dia'; });
    $$('[data-wk]', el).forEach(b => b.onclick = () => { this.sub = 'dia'; App.setDate(b.dataset.wk); });
    $$('.desk-reg > div:first-child [data-entry], #view-dia > .card [data-entry]').forEach(b => b.onclick = () => EntryForm.open(b.dataset.entry));
    const nc = $('#now-card', el); if (nc) RegistroView.bindNow(nc);
    const det = $('#plan-det', el); if (det) det.ontoggle = () => { this.details = det.open; };
    const add = $('#dia-add', el); if (add) add.onclick = () => {
      RegistroView.entryDate = iso; RegistroView.manual = null;
      if (App.isDesktop()) { RegistroView.refreshTime(); $('#apuntar-slot').scrollTop = 0; } else App.show('registro');
    };
  },

  /** Carril de 24 h, de 7:00 a 7:00 */
  lane(d, segs, cls) {
    const W = d.d1 - d.d0;
    return `<div class="lane ${cls || ''}">${segs.map(s => {
      const a = Math.max(s.a, d.d0), b = Math.min(s.b, d.d1);
      return b > a ? `<i class="${s.night ? 'n' : ''}" style="left:${(a - d.d0) / W * 100}%;width:${Math.max(0.6, (b - a) / W * 100)}%"></i>` : '';
    }).join('')}${Date.now() > d.d0 && Date.now() < d.d1 ? `<b style="left:${(Date.now() - d.d0) / W * 100}%"></b>` : ''}</div>`;
  },
  real(d) { return d.segs.map(s => ({ a: s.a, b: s.b, night: Sueno.isNight(s.e) })); },
  ticks: '<div class="lane-ticks"><span>7 h</span><span>13 h</span><span>19 h</span><span>1 h</span><span>7 h</span></div>',
  feedDots(d) {
    const W = d.d1 - d.d0;
    return `<div class="lane-dots">${computeFeeds(Ctl.all()).filter(g => g.start >= d.d0 && g.start < d.d1).map(g => `<i style="left:${(g.start - d.d0) / W * 100}%" title="${esc(g.time)}"></i>`).join('')}</div>`;
  },

  planHtml(entries) {
    const now = Date.now(), p = Sueno.predict(entries), plan = Sueno.plan(entries), acc = Sueno.accuracy(entries), d = plan.d, L = plan.L || Sueno.learn(entries);
    const age = Sueno.ageDays(), feeds = computeFeeds(entries).filter(g => g.start <= now), lf = feeds[feeds.length - 1];
    const lastFeed = lf ? (now - lf.start) / 60000 : null;
    const gaps = feeds.slice(-9).map(g => g.gapPrev).filter(x => x && x < 720), avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 180;
    const hungry = lastFeed != null && lastFeed > (age < 122 ? Math.min(avg * 0.85, 180) : avg * 0.85);
    const feedTip = hungry ? `<div class="small plan-feed">🍼 <b>Primero mira si tiene hambre:</b> la última toma fue hace ${fmtDur(lastFeed)}.</div>` : '';
    let head;
    if (p.state === 'sleeping') {
      head = `<div class="plan-k">😴 Está durmiendo</div><div class="plan-v">${fmtDur((now - toTs(p.run.date, p.run.time)) / 60000)}</div><div class="small">Desde las ${esc(p.run.time)}. La siguiente se calcula cuando despierte.</div>
        ${age < 21 && lastFeed > 210 ? `<div class="small plan-feed">🍼 Última toma hace ${fmtDur(lastFeed)}. En las primeras semanas, hasta que ganan bien peso, se les suele despertar para comer cada 3-4 h. Seguid lo que os haya dicho vuestro pediatra.</div>` : ''}`;
    } else if (p.state === 'unknown') {
      head = `<div class="plan-k">😴 Próxima siesta</div><div class="plan-v small-v">Falta el último sueño</div><div class="small">Apunta cuándo se ha despertado y te doy una orientación.</div>${feedTip}`;
    } else if (p.state === 'night') {
      head = `<div class="plan-k">🌙 Es de noche</div><div class="plan-v small-v">Despierto desde hace ${fmtDur(p.awake)}</div><div class="small">De noche no se calculan siestas: lo habitual es que vuelva a dormirse después de comer.</div>${feedTip}`;
    } else {
      const k = now < p.from ? ['Próxima siesta, hacia las', `Lo más probable es que se duerma entre las <b>${hhmmTs(p.from)}</b> y las <b>${hhmmTs(p.to)}</b>. Si ves señales de sueño antes, hazles caso.`]
        : now <= p.to ? ['Puede tener sueño ya. Calculado hacia las', `Franja más probable: de <b>${hhmmTs(p.from)}</b> a <b>${hhmmTs(p.to)}</b>. Si bosteza, se frota los ojos o se queda con la mirada perdida, es buen momento.`]
          : ['Lleva despierto más de lo que suele. Calculado hacia las', 'Mira si tiene sueño, hambre o está incómodo. No pasa nada si hoy va distinto.'];
      head = `<div class="plan-k">😴 ${k[0]}</div><div class="plan-v">${hhmmTs(p.mid)}</div><div class="small">Lleva ${fmtDur(p.awake)} despierto. ${k[1]}</div>${feedTip}`;
    }
    const lv = L.level;
    const rel = `<div class="plan-rel"><span class="dots">${[0, 1, 2].map(i => `<i class="${i <= lv ? 'y' : ''}"></i>`).join('')}</span> ${['Pocos datos: casi todo sale de la tabla por edad', 'Datos suficientes para empezar a ajustarse a él', 'Ajustado a sus datos'][lv]}${acc ? ` · acertó ${acc.hit} de ${acc.n} en 14 días` : ''}</div>`;
    const odd = L.odd ? '<div class="small" style="margin-top:6px">ℹ️ Los ratos despierto apuntados son mucho más cortos de lo habitual a su edad. Puede que falte algo por apuntar. Si lo notas muy adormilado, consultadlo con el pediatra.</div>' : '';
    const est = plan.rows.filter(r => r.est).map(r => ({ a: r.est.mid, b: r.est.mid + r.est.nap * 60000 }));
    const table = `<table class="t plan-t"><thead><tr><th></th><th>Se esperaba</th><th>Se durmió</th></tr></thead><tbody>
      ${plan.rows.map((r, i) => `<tr><td>Siesta ${i + 1}</td><td>${!r.est ? '—' : r.est.rough ? `sobre las ${hhmmTs(r.est.mid)}` : `${hhmmTs(r.est.from)} – ${hhmmTs(r.est.to)}`}</td><td>${r.real ? `${hhmmTs(r.real.a)}${r.real.running ? ' …' : ''}${r.hit === true ? ' ✅' : r.hit === false ? ' ↔️' : ''}` : '<span class="muted">pendiente</span>'}</td></tr>`).join('')}
      <tr><td>Noche</td><td>${plan.bed ? `sobre las ${hhmmTs(plan.bed)}` : age < 4 * MONTH_DAYS ? 'sin hora fija a esta edad' : 'faltan noches por apuntar'}</td><td></td></tr></tbody></table>`;
    return `<div class="card plan-card">${head}${rel}${odd}
      <div class="lane-l">Estimado</div>${this.lane(d, est, 'est')}<div class="lane-l">Real</div>${this.lane(d, this.real(d))}<div class="lane-l">🍼 Tomas</div>${this.feedDots(d)}${this.ticks}
      <details class="mt" id="plan-det" ${this.details ? 'open' : ''}><summary class="bold small">Ver siesta a siesta</summary>${table}</details>
      <details class="mt"><summary class="bold small">Cómo se calcula y sus límites</summary><div class="small plan-info">
        <p>Se parte del tiempo que suelen aguantar despiertos a su edad (${fmtDur(L.age.min)} a ${fmtDur(L.age.max)}, Cleveland Clinic) y se ajusta con lo que hace él: ${L.n} rato${L.n === 1 ? '' : 's'} de los últimos 14 días. En las pruebas, la franja acierta unas 7 u 8 de cada 10 veces; el resto, no.</p>
        <p><b>Es una orientación, no un método médico.</b> No hay estudios que validen las «ventanas de sueño». Mandan sus señales y el hambre.</p>
        <p>No le mantengas despierto para cumplir una hora, ni retrases una toma. Para dormir: siempre boca arriba, en superficie firme y plana, sin almohadas, mantas ni peluches.</p>
        <p>La app no detecta problemas de salud. Si está muy adormilado o cuesta despertarlo, come mal, tiene fiebre o algo os preocupa, consultad al pediatra o a urgencias sin esperar.</p></div></details></div>`;
  },

  pastSleepHtml(iso, entries) {
    const d = Sueno.day(iso, entries);
    if (!d.segs.length) return '<div class="card plan-card"><div class="plan-k">😴 Sueño</div><div class="small">Este día no hay sueños apuntados.</div></div>';
    return `<div class="card plan-card"><div class="plan-k">😴 Sueño apuntado</div><div class="plan-v">${fmtDur(d.total)}</div>
      <div class="small">🌙 ${fmtDur(d.night)} de noche · ☀️ ${fmtDur(d.nap)} en ${d.naps} siesta${d.naps === 1 ? '' : 's'} · tramo más largo ${fmtDur(d.longest)}${d.wakes ? ` · ${d.wakes} despertar${d.wakes === 1 ? '' : 'es'} de noche` : ''}</div>
      <div class="lane-l">De 7 de la mañana a 7 de la mañana</div>${this.lane(d, this.real(d))}<div class="lane-l">🍼 Tomas</div>${this.feedDots(d)}${this.ticks}</div>`;
  },

  weekHtml(iso, entries) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(iso, i - 6)).filter(d => d >= App.child.birthDate);
    return `<div class="card"><h3 class="card-title">😴 Sueño de la semana</h3>
      <p class="tiny muted" style="margin-top:0">Cada fila va de 7 a 7 de la mañana, así la noche no se parte. Toca un día para abrirlo.</p>
      ${days.map(x => { const d = Sueno.day(x, entries); return `<button class="wk-row" data-wk="${x}"><b>${WEEKDAYS_SHORT[parseISO(x).getDay()]} ${parseISO(x).getDate()}</b>${this.lane(d, this.real(d))}<span>${d.total ? fmtDur(d.total) : '—'}</span></button>`; }).join('')}
      <div class="legend"><span><i style="background:var(--c-sleep)"></i>Noche</span><span><i style="background:var(--c-nap)"></i>Siestas</span></div></div>`;
  },

  monthHtml() {
    const t = CalendarView._tot;
    return `<div class="card"><h3 class="card-title">Este mes</h3><div class="stats">
      <div class="stat"><div class="k">Días con registros</div><div class="v">${t.days}</div></div>
      <div class="stat"><div class="k">Tomas / día</div><div class="v">${t.days ? fmtNum(t.feeds / t.days, 1) : '—'}</div></div>
      <div class="stat"><div class="k">ml biberón / día</div><div class="v">${t.days ? Math.round(t.ml / t.days) : '—'}</div></div>
      <div class="stat"><div class="k">Pañales / día</div><div class="v">${t.days ? fmtNum((t.pipi + t.caca) / t.days, 1) : '—'}</div></div></div></div>`;
  }
};
