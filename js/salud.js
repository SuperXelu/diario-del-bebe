'use strict';

/* ---------------- Percentiles OMS ---------------- */
const Growth = {
  IND: {
    weight: { label: 'Peso', unit: 'kg', dec: 3 },
    length: { label: 'Longitud', unit: 'cm', dec: 1 },
    head: { label: 'Perímetro cefálico', unit: 'cm', dec: 1 }
  },
  sex() { return App.child && (App.child.sex === 'M' || App.child.sex === 'F') ? App.child.sex : null; },

  lms(ind, sex, day) {
    const t = WHO_LMS[ind][sex];
    day = Math.max(0, Math.min(day, t[t.length - 1][0]));
    let i = 0;
    while (i < t.length - 2 && t[i + 1][0] < day) i++;
    const a = t[i], b = t[i + 1];
    const f = b[0] === a[0] ? 0 : (day - a[0]) / (b[0] - a[0]);
    return { L: a[1] + (b[1] - a[1]) * f, M: a[2] + (b[2] - a[2]) * f, S: a[3] + (b[3] - a[3]) * f };
  },
  valueAt(ind, sex, day, z) {
    const { L, M, S } = this.lms(ind, sex, day);
    return Math.abs(L) < 1e-9 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
  },
  /** Puntuación z con el ajuste de la OMS para valores extremos (|z|>3) */
  z(ind, sex, day, x) {
    const { L, M, S } = this.lms(ind, sex, day);
    let z = Math.abs(L) < 1e-9 ? Math.log(x / M) / S : (Math.pow(x / M, L) - 1) / (L * S);
    if (Math.abs(L - 1) > 1e-9 && Math.abs(z) > 3) {
      const sd = k => this.valueAt(ind, sex, day, k);
      if (z > 3) z = 3 + (x - sd(3)) / (sd(3) - sd(2));
      else z = -3 + (x - sd(-3)) / (sd(-2) - sd(-3));
    }
    return z;
  },
  /** Percentil (0-100) a partir de z */
  pct(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
    return 50 * (1 + (z >= 0 ? erf : -erf));
  },
  fmtPct(p) {
    if (p < 1) return '< P1';
    if (p > 99) return '> P99';
    return 'P' + Math.round(p);
  },
  /** Mediciones de un indicador: [{e, day, v}] */
  points(ind) {
    const birth = App.child.birthDate;
    return Ctl.all().map(e => {
      let v = null;
      if (ind === 'weight' && e.category === 'weight') v = Number(e.weightKg);
      if (ind === 'length' && e.category === 'height' && e.heightCm) v = Number(e.heightCm);
      if (ind === 'head' && e.category === 'height' && e.headCm) v = Number(e.headCm);
      return v ? { e, v, day: (toTs(e.date, e.time) - toTs(birth, '00:00')) / 86400000 } : null;
    }).filter(Boolean).sort((a, b) => a.day - b.day);
  },
  /** Última medición válida para percentil (en peso, preferentemente sin ropa) */
  latest(ind) {
    const sex = this.sex();
    let pts = this.points(ind);
    if (ind === 'weight') {
      const bare = pts.filter(p => p.e.weightClothing !== 'vestido_panal');
      if (bare.length) pts = bare;
    }
    const p = pts[pts.length - 1];
    if (!p || !sex) return p || null;
    const z = this.z(ind, sex, p.day, p.v);
    return { ...p, z, p: this.pct(z) };
  }
};

/* ---------------- Datos de salud ---------------- */
const VACCINE_TEMPLATE = [
  [0, 'Nirsevimab (anticuerpo VRS/bronquiolitis)', 'Al nacer, si nace en temporada (oct-mar)'],
  [2, 'Hexavalente (difteria, tétanos, tosferina, polio, Hib, hepatitis B)', '1ª dosis'],
  [2, 'Neumococo conjugada', '1ª dosis'],
  [2, 'Meningococo B', '1ª dosis'],
  [2, 'Rotavirus (oral)', '1ª dosis'],
  [4, 'Hexavalente', '2ª dosis'],
  [4, 'Neumococo conjugada', '2ª dosis'],
  [4, 'Meningococo B', '2ª dosis'],
  [4, 'Rotavirus (oral)', '2ª dosis'],
  [4, 'Meningococo C / ACWY', 'Según comunidad autónoma'],
  [6, 'Rotavirus (oral)', '3ª dosis si la pauta es de 3'],
  [6, 'Gripe', 'De 6 a 59 meses, en temporada'],
  [11, 'Hexavalente', 'Refuerzo'],
  [11, 'Neumococo conjugada', 'Refuerzo'],
  [12, 'Triple vírica (sarampión, rubeola, paperas)', '1ª dosis'],
  [12, 'Meningococo ACWY', ''],
  [12, 'Meningococo B', 'Refuerzo'],
  [15, 'Varicela', '1ª dosis']
];

const Health = {
  path() { return `ninos/${App.childId}/salud.json`; },
  data() { return Store.get(this.path()); },
  meds() { const d = this.data(); return d ? d.meds.filter(m => !m.deleted) : []; },
  vaccines() { const d = this.data(); return d ? d.vaccines.filter(v => !v.deleted) : []; },
  visits() { const d = this.data(); return d ? d.visits.filter(v => !v.deleted) : []; },

  upsert(list, rec) {
    Store.update(this.path(), d => {
      const cur = d[list].find(x => x.id === rec.id);
      if (cur) Object.assign(cur, rec, { updatedAt: Ctl.stamp(cur), by: Store.user });
      else d[list].push({ createdAt: new Date().toISOString(), ...rec, updatedAt: Date.now(), by: Store.user });
    });
    App.render();
  },

  /** Medicinas diarias que faltan hoy */
  pendingToday() {
    if (!this.data()) return [];
    const today = isoDate();
    const given = Ctl.all().filter(e => e.category === 'med' && e.date === today);
    return this.meds().filter(m => m.active !== false && m.daily !== false).map(m => {
      const done = given.filter(e => e.medId === m.id).length;
      return { ...m, perDay: m.perDay || 1, done };
    }).filter(m => m.done < m.perDay);
  },

  give(medId) {
    const m = this.meds().find(x => x.id === medId);
    if (!m) return;
    const today = isoDate();
    Ctl.add({ date: today, time: RegistroView.date() === today ? RegistroView.effectiveTime() : nowHHMM(), category: 'med', medId: m.id, medName: m.name, dose: m.dose || '' });
  }
};

/* ---------------- Vista Salud ---------------- */
const SaludView = {
  render() {
    const el = $('#view-salud');
    const today = isoDate();
    const birth = App.child.birthDate;
    const medsToday = Ctl.all().filter(e => e.category === 'med' && e.date === today);
    const meds = Health.meds();
    const sex = Growth.sex();

    const medRow = m => {
      const done = medsToday.filter(e => e.medId === m.id);
      const per = m.perDay || 1;
      const ok = done.length >= per;
      return `<div class="med-row ${m.active === false ? 'off' : ''}">
        <div class="grow"><b>${ok ? '✅' : '⬜'} ${esc(m.name)}</b>${m.dose ? ` <span class="muted">· ${esc(m.dose)}</span>` : ''}
          <div class="tiny muted">${m.active === false ? 'Pausada' : `${per} vez/veces al día`}${done.length ? ' · hoy: ' + done.map(e => e.time + (e.by && e.by !== 'importado' ? ' (' + esc(e.by) + ')' : '')).join(', ') : ''}</div></div>
        ${m.active !== false && !ok ? `<button class="btn btn-sm btn-primary" data-give="${esc(m.id)}">Dar ahora</button>` : ''}
        <button class="btn btn-sm" data-med="${esc(m.id)}">✏️</button>
      </div>`;
    };

    const growthRow = ind => {
      const info = Growth.IND[ind];
      const l = Growth.latest(ind);
      if (!l) return `<div class="stat"><div class="k">${info.label}</div><div class="v">—</div><div class="s">sin medidas</div></div>`;
      return `<div class="stat"><div class="k">${info.label}</div><div class="v">${l.p != null ? Growth.fmtPct(l.p) : '—'}</div>
        <div class="s">${fmtNum(l.v, ind === 'weight' ? 3 : 1)} ${info.unit} · ${fmtDateES(l.e.date)}${ind === 'weight' && l.e.weightClothing === 'vestido_panal' ? ' (con ropa)' : ''}</div></div>`;
    };

    const vacs = Health.vaccines().slice().sort((a, b) => (a.doneDate ? 1 : 0) - (b.doneDate ? 1 : 0) || (a.dueDate < b.dueDate ? -1 : 1));
    const vacRow = v => {
      let tag;
      if (v.doneDate) tag = `<span class="tag ok">✅ ${fmtDateES(v.doneDate)}</span>`;
      else {
        const d = daysBetween(today, v.dueDate);
        tag = d < 0 ? `<span class="tag bad">Atrasada ${-d} d</span>` : d <= 14 ? `<span class="tag warn">En ${d} d</span>` : `<span class="tag">${fmtDateES(v.dueDate)}</span>`;
      }
      return `<button class="vac-row" data-vac="${esc(v.id)}"><div class="grow"><b>${esc(v.name)}</b><div class="tiny muted">${esc(v.ageLabel || '')}${v.note ? ' · ' + esc(v.note) : ''}</div></div>${tag}</button>`;
    };

    const visits = Health.visits();
    const upcoming = visits.filter(v => v.date >= today).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
    const past = visits.filter(v => v.date < today).sort((a, b) => (a.date + a.time > b.date + b.time ? -1 : 1));
    const visitRow = v => `<button class="vac-row" data-visit="${esc(v.id)}">
      <div class="grow"><b>${esc(v.type || 'Cita')}</b> · ${fmtDateES(v.date)} ${esc(v.time || '')}${v.place ? ' · ' + esc(v.place) : ''}
        ${v.notes ? `<div class="tiny muted clamp">${esc(v.notes)}</div>` : ''}${v.questions ? `<div class="tiny clamp">❓ ${esc(v.questions)}</div>` : ''}</div>
      ${v.date >= today ? `<span class="tag ${daysBetween(today, v.date) <= 2 ? 'warn' : ''}">${v.date === today ? 'Hoy' : 'En ' + daysBetween(today, v.date) + ' d'}</span>` : ''}
    </button>`;

    el.innerHTML = `
      <div class="cols">
        <div>
          <div class="card">
            <div class="row-between"><h3 class="card-title">💊 Medicación de hoy</h3><button class="btn btn-sm" id="med-add">＋ Medicina</button></div>
            ${meds.length ? meds.map(medRow).join('') : '<div class="empty">Añade aquí la vitamina D u otras medicinas diarias.<br>Saldrán como recordatorio en «Apuntar» hasta que se den.</div>'}
          </div>
          <div class="card">
            <div class="row-between"><h3 class="card-title">📈 Crecimiento (percentiles OMS)</h3><button class="btn btn-sm" id="go-graf">Ver gráficas</button></div>
            ${sex ? `<div class="stats">${growthRow('weight')}${growthRow('length')}${growthRow('head')}</div>
              <p class="tiny muted">P50 es la media. Entre P3 y P97 se considera rango normal; lo importante es que siga su curva. Para el peso se usa el último pesaje sin ropa.</p>`
            : `<p class="small">Para calcular percentiles indica si es niño o niña.</p><button class="btn btn-primary" id="set-sex">Completar ficha</button>`}
          </div>
          <div class="card">
            <div class="row-between"><h3 class="card-title">🩺 Citas médicas</h3><button class="btn btn-sm" id="visit-add">＋ Cita</button></div>
            ${upcoming.length ? `<div class="tiny muted bold mb">PRÓXIMAS</div>${upcoming.map(visitRow).join('')}` : '<p class="small muted">No hay citas próximas.</p>'}
            ${past.length ? `<div class="tiny muted bold mt mb">ANTERIORES</div>${past.slice(0, 8).map(visitRow).join('')}` : ''}
          </div>
        </div>
        <div class="card">
          <div class="row-between"><h3 class="card-title">💉 Vacunas</h3><button class="btn btn-sm" id="vac-add">＋ Vacuna</button></div>
          ${vacs.length ? vacs.map(vacRow).join('') : `<div class="empty">Sin vacunas apuntadas.</div>
            <button class="btn btn-primary btn-block" id="vac-template">Cargar calendario orientativo (España)</button>`}
          <p class="tiny muted mt">El calendario cambia según la comunidad autónoma y el año: confírmalo con vuestro centro de salud y edita o borra lo que no corresponda.</p>
        </div>
      </div>`;

    $$('[data-give]', el).forEach(b => b.onclick = () => Health.give(b.dataset.give));
    $$('[data-med]', el).forEach(b => b.onclick = () => this.medForm(Health.meds().find(m => m.id === b.dataset.med)));
    $$('[data-vac]', el).forEach(b => b.onclick = () => this.vacForm(Health.vaccines().find(v => v.id === b.dataset.vac)));
    $$('[data-visit]', el).forEach(b => b.onclick = () => this.visitForm(Health.visits().find(v => v.id === b.dataset.visit)));
    $('#med-add', el).onclick = () => this.medForm(null);
    $('#vac-add', el).onclick = () => this.vacForm(null);
    $('#visit-add', el).onclick = () => this.visitForm(null);
    $('#go-graf', el).onclick = () => App.show('graficas');
    const ss = $('#set-sex', el); if (ss) ss.onclick = () => Children.form(App.child);
    const vt = $('#vac-template', el);
    if (vt) vt.onclick = () => {
      Store.update(Health.path(), d => {
        VACCINE_TEMPLATE.forEach(([months, name, note], i) => {
          const due = parseISO(birth);
          due.setMonth(due.getMonth() + months);
          d.vaccines.push({ id: uid('vac' + i), name, note, ageLabel: months ? `${months} meses` : 'Al nacer', dueDate: isoDate(due), doneDate: '', createdAt: new Date().toISOString(), updatedAt: Date.now(), by: Store.user });
        });
      });
      App.render();
      toast('💉 Calendario cargado: revisa y marca las que ya tiene puestas');
    };
  },

  medForm(m) {
    const isNew = !m;
    m = m || { id: uid('med'), name: 'Vitamina D', dose: '', perDay: 1, active: true };
    Sheet.open(`
      <h3 class="sheet-title">💊 ${isNew ? 'Nueva medicina' : 'Editar medicina'}</h3>
      <label class="lbl">Nombre</label><input class="input" id="m-name" value="${esc(m.name)}">
      <label class="lbl">Dosis</label><input class="input" id="m-dose" value="${esc(m.dose || '')}" placeholder="Ej. 2 gotas, 0,5 ml">
      <label class="lbl">Veces al día</label><input class="input" type="number" inputmode="numeric" id="m-per" value="${m.perDay || 1}" min="1" max="6">
      <label class="check"><input type="checkbox" id="m-active" ${m.active !== false ? 'checked' : ''}> Activa (recordar cada día)</label>
      <div class="row-end">
        ${isNew ? '' : '<button class="btn btn-danger" id="m-del">Borrar</button><span class="grow"></span>'}
        <button class="btn" id="m-x">Cancelar</button><button class="btn btn-primary" id="m-ok">Guardar</button>
      </div>`, {
      onOpen: body => {
        $('#m-x', body).onclick = () => Sheet.close();
        $('#m-ok', body).onclick = () => {
          const name = $('#m-name', body).value.trim();
          if (!name) return toast('Escribe el nombre', { tone: 'warn' });
          Sheet.close();
          Health.upsert('meds', { id: m.id, name, dose: $('#m-dose', body).value.trim(), perDay: Math.max(1, parseInt($('#m-per', body).value, 10) || 1), active: $('#m-active', body).checked, daily: true });
        };
        const del = $('#m-del', body);
        if (del) del.onclick = async () => { if (await confirmSheet('¿Borrar medicina?', m.name + ' (las tomas ya apuntadas se mantienen)', 'Borrar', true)) Health.upsert('meds', { id: m.id, deleted: true }); };
      }
    });
  },

  vacForm(v) {
    const isNew = !v;
    v = v || { id: uid('vac'), name: '', ageLabel: '', dueDate: isoDate(), doneDate: '', note: '' };
    Sheet.open(`
      <h3 class="sheet-title">💉 ${isNew ? 'Nueva vacuna' : esc(v.name)}</h3>
      <label class="lbl">Vacuna</label><input class="input" id="v-name" value="${esc(v.name)}">
      <div class="grid2">
        <div><label class="lbl">Prevista para</label><input class="input" type="date" id="v-due" value="${esc(v.dueDate || '')}"></div>
        <div><label class="lbl">Puesta el</label><input class="input" type="date" id="v-done" value="${esc(v.doneDate || '')}"></div>
      </div>
      <button class="btn btn-sm mt" id="v-today">✅ Puesta hoy</button>
      <label class="lbl">Notas (dosis, lote, reacciones...)</label><input class="input" id="v-note" value="${esc(v.note || '')}">
      <div class="row-end">
        ${isNew ? '' : '<button class="btn btn-danger" id="v-del">Borrar</button><span class="grow"></span>'}
        <button class="btn" id="v-x">Cancelar</button><button class="btn btn-primary" id="v-ok">Guardar</button>
      </div>`, {
      onOpen: body => {
        $('#v-today', body).onclick = () => { $('#v-done', body).value = isoDate(); };
        $('#v-x', body).onclick = () => Sheet.close();
        $('#v-ok', body).onclick = () => {
          const name = $('#v-name', body).value.trim();
          if (!name) return toast('Escribe el nombre de la vacuna', { tone: 'warn' });
          Sheet.close();
          Health.upsert('vaccines', { id: v.id, name, ageLabel: v.ageLabel || '', dueDate: $('#v-due', body).value, doneDate: $('#v-done', body).value, note: $('#v-note', body).value.trim() });
        };
        const del = $('#v-del', body);
        if (del) del.onclick = async () => { if (await confirmSheet('¿Borrar vacuna?', v.name, 'Borrar', true)) Health.upsert('vaccines', { id: v.id, deleted: true }); };
      }
    });
  },

  visitForm(v) {
    const isNew = !v;
    v = v || { id: uid('cita'), date: isoDate(), time: '', type: 'Pediatra', place: '', notes: '', questions: '' };
    const types = ['Pediatra', 'Enfermería', 'Matrona', 'Urgencias', 'Especialista', 'Otra'];
    Sheet.open(`
      <h3 class="sheet-title">🩺 ${isNew ? 'Nueva cita' : 'Cita'}</h3>
      <div class="grid2">
        <div><label class="lbl">Fecha</label><input class="input" type="date" id="c-date" value="${esc(v.date)}"></div>
        <div><label class="lbl">Hora</label><input class="input" type="time" id="c-time" value="${esc(v.time || '')}"></div>
      </div>
      <div class="grid2">
        <div><label class="lbl">Tipo</label><select class="input" id="c-type">${types.map(t => `<option ${t === v.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label class="lbl">Lugar</label><input class="input" id="c-place" value="${esc(v.place || '')}" placeholder="Centro de salud..."></div>
      </div>
      <label class="lbl">Preguntas para la consulta</label>
      <textarea class="input" id="c-q" rows="3" placeholder="Lo que queremos preguntar">${esc(v.questions || '')}</textarea>
      <label class="lbl">Qué nos dijeron / notas</label>
      <textarea class="input" id="c-notes" rows="4" placeholder="Peso, indicaciones, próxima revisión...">${esc(v.notes || '')}</textarea>
      <div class="row-end">
        ${isNew ? '' : '<button class="btn btn-danger" id="c-del">Borrar</button><span class="grow"></span>'}
        <button class="btn" id="c-x">Cancelar</button><button class="btn btn-primary" id="c-ok">Guardar</button>
      </div>`, {
      onOpen: body => {
        $('#c-x', body).onclick = () => Sheet.close();
        $('#c-ok', body).onclick = () => {
          const date = $('#c-date', body).value;
          if (!date) return toast('Indica la fecha', { tone: 'warn' });
          Sheet.close();
          Health.upsert('visits', { id: v.id, date, time: $('#c-time', body).value, type: $('#c-type', body).value, place: $('#c-place', body).value.trim(), questions: $('#c-q', body).value.trim(), notes: $('#c-notes', body).value.trim() });
        };
        const del = $('#c-del', body);
        if (del) del.onclick = async () => { if (await confirmSheet('¿Borrar cita?', `${v.type} ${fmtDateES(v.date)}`, 'Borrar', true)) Health.upsert('visits', { id: v.id, deleted: true }); };
      }
    });
  }
};
