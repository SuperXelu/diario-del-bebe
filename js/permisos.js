'use strict';

const Perm = {
  parent: 'padre',
  type: 'nacimiento',
  path() { return `ninos/${App.childId}/permisos.json`; },
  plan() { return Store.get(this.path()); },

  /** Rellena nombres y fechas desde la ficha del niño si el plan está vacío */
  ensureMeta() {
    const p = this.plan();
    const c = App.child;
    if (!p.birthDate || !p.babyName) {
      Store.update(this.path(), d => {
        d.babyName = d.babyName || c.name;
        d.birthDate = d.birthDate || c.birthDate;
        d.endDate = d.endDate || `${parseISO(c.birthDate).getFullYear() + 1}-12-31`;
        d.padreName = c.padreName || d.padreName;
        d.madreName = c.madreName || d.madreName;
        d.metaUpdatedAt = Date.now();
      });
    }
  },

  /** Aplica cambios a varios días (cada día guarda su hora de modificación) */
  mutate(fn) {
    Store.update(this.path(), d => {
      const touched = new Set();
      const cell = iso => {
        if (!d.cells[iso]) d.cells[iso] = { festivo: false, padre: null, madre: null, u: 0 };
        touched.add(iso);
        return d.cells[iso];
      };
      fn(d, cell);
      const now = Date.now();
      touched.forEach(iso => { d.cells[iso].u = now; });
    });
    this.render();
  },
  setMeta(fn) {
    Store.update(this.path(), d => { fn(d); d.metaUpdatedAt = Date.now(); });
    this.render();
  },

  wd(iso) { return (parseISO(iso).getDay() + 6) % 7; }, // 0 = lunes
  lastDay() {
    const e = parseISO(this.plan().endDate);
    return isoDate(new Date(e.getFullYear(), e.getMonth() + 1, 0));
  },
  name(p) { return p === 'padre' ? this.plan().padreName : this.plan().madreName; },

  async click(iso) {
    const plan = this.plan();
    const P = this.parent, T = this.type;
    if (T === 'festivo') { this.mutate((d, cell) => { const c = cell(iso); c.festivo = !c.festivo; }); return; }
    if (iso < plan.birthDate) { toast('No se pueden poner permisos antes del nacimiento (solo festivos)', { tone: 'warn' }); return; }
    const cur = plan.cells[iso] && plan.cells[iso][P];
    if (cur && cur.type === T) { // quitar
      if (T === 'vacaciones' || !cur.groupId) this.mutate((d, cell) => { cell(iso)[P] = null; });
      else this.mutate((d, cell) => {
        Object.keys(d.cells).forEach(k => { if (d.cells[k][P] && d.cells[k][P].groupId === cur.groupId) cell(k)[P] = null; });
      });
      return;
    }
    let targets = [];
    if (T === 'nacimiento') {
      if (this.wd(iso) !== 0) { toast('El permiso de nacimiento se pinta por semanas: toca un lunes', { tone: 'warn' }); return; }
      for (let i = 0; i < 7; i++) { const d = addDays(iso, i); if (d <= this.lastDay()) targets.push(d); }
    } else if (T === 'lactancia') {
      const cfg = plan.config[P];
      const total = Math.max(1, parseInt(cfg.lactanciaDays, 10) || 30);
      let c = iso, guard = 0;
      while (targets.length < total && c <= this.lastDay() && guard++ < 1000) {
        if (cfg.lactanciaMode === 'naturales') targets.push(c);
        else if (this.wd(c) < 5 && !(plan.cells[c] && plan.cells[c].festivo)) targets.push(c);
        c = addDays(c, 1);
      }
    } else {
      targets = [iso];
    }
    if (!targets.length) return;
    const overlap = targets.filter(d => plan.cells[d] && plan.cells[d][P] && plan.cells[d][P].type !== T);
    if (overlap.length && !(await confirmSheet('Sobrescribir', `${this.name(P)} ya tiene otro permiso en ${overlap.length} día(s). ¿Sobrescribir?`, 'Sobrescribir'))) return;
    const groupId = T === 'vacaciones' ? null : `${T.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.mutate((d, cell) => targets.forEach(t => { cell(t)[P] = { type: T, groupId }; }));
  },

  counters() {
    const plan = this.plan();
    const st = { festivos: 0, padre: { nac: 0, g: new Set(), lac: 0, vac: 0 }, madre: { nac: 0, g: new Set(), lac: 0, vac: 0 } };
    for (const c of Object.values(plan.cells)) {
      if (c.festivo) st.festivos++;
      for (const p of ['padre', 'madre']) {
        const m = c[p];
        if (!m) continue;
        if (m.type === 'nacimiento') { st[p].nac++; if (m.groupId) st[p].g.add(m.groupId); }
        else if (m.type === 'lactancia') st[p].lac++;
        else if (m.type === 'vacaciones') st[p].vac++;
      }
    }
    return st;
  },

  render() {
    const el = $('#view-permisos');
    const plan = this.plan();
    if (!plan) return;
    const st = this.counters();
    const P = this.parent;
    const cfg = plan.config[P];
    const counter = p => {
      const s = st[p], c = plan.config[p];
      const tot = (parseInt(c.vacacionesPrev, 10) || 0) + (parseInt(c.vacacionesCurr, 10) || 0);
      return `<div class="perm-counter ${p[0]}"><b>${esc(this.name(p))}</b><br>
        Nacimiento: <b>${s.g.size || Math.round(s.nac / 7)} sem</b> (${s.nac} d)<br>
        Lactancia: <b>${s.lac} d</b><br>
        Vacaciones: <b>${s.vac} / ${tot}</b> (quedan ${tot - s.vac})</div>`;
    };
    let cfgHtml = '';
    if (this.type === 'nacimiento') cfgHtml = `<p class="small muted">Toca un <b>lunes</b> para pintar una semana completa. Toca una semana ya pintada para quitarla.</p>`;
    if (this.type === 'lactancia') cfgHtml = `<div class="grid2">
        <div><label class="lbl">Nº de días</label><input class="input" type="number" id="pm-lacd" value="${cfg.lactanciaDays}"></div>
        <div><label class="lbl">Cómputo</label><select class="input" id="pm-lacm"><option value="naturales" ${cfg.lactanciaMode === 'naturales' ? 'selected' : ''}>Naturales</option><option value="laborables" ${cfg.lactanciaMode === 'laborables' ? 'selected' : ''}>Laborables</option></select></div>
      </div><p class="small muted">Toca el primer día. En laborables se saltan fines de semana y festivos.</p>`;
    if (this.type === 'vacaciones') cfgHtml = `<div class="grid2">
        <div><label class="lbl">Días año anterior</label><input class="input" type="number" id="pm-vp" value="${cfg.vacacionesPrev}"></div>
        <div><label class="lbl">Días año en curso</label><input class="input" type="number" id="pm-vc" value="${cfg.vacacionesCurr}"></div>
      </div><p class="small muted">Toca días sueltos para marcar o desmarcar.</p>`;
    if (this.type === 'festivo') cfgHtml = `<p class="small muted">Marca o desmarca festivos (F). No cambia los permisos.</p>`;

    el.innerHTML = `
      <div class="perm-layout"><aside class="perm-side">
        <div class="card perm-controls">
          <h3 class="card-title">Pintar en el calendario</h3>
          ${EntryForm.seg('pparent', [['padre', '👨 ' + esc(plan.padreName)], ['madre', '👩 ' + esc(plan.madreName)]], P)}
          ${EntryForm.seg('ptype', [['nacimiento', 'Nacim.'], ['lactancia', 'Lactancia'], ['vacaciones', 'Vacac.'], ['festivo', 'Festivo']], this.type)}
          ${cfgHtml}
        </div>
        <div class="card">
          <h3 class="card-title">Contadores</h3>
          <div class="perm-counters">${counter('padre')}${counter('madre')}</div>
          <p class="small muted" style="margin-bottom:0">Festivos marcados: ${st.festivos} · Planificado hasta ${fmtDateES(plan.endDate)}</p>
          <div class="row-wrap mt no-print">
            <button class="btn btn-sm" id="pm-cfg">⚙️ Nombres y fechas</button>
            <button class="btn btn-sm" id="pm-pdf">🖨️ PDF</button>
            <button class="btn btn-sm" id="pm-csv">CSV</button>
          </div>
        </div>
      <div class="row-wrap tiny mb" style="font-weight:700">
        <span><i class="bar padre-nacimiento" style="display:inline-block;width:12px"></i> P·Nac</span>
        <span><i class="bar padre-lactancia" style="display:inline-block;width:12px"></i> P·Lac</span>
        <span><i class="bar padre-vacaciones" style="display:inline-block;width:12px"></i> P·Vac</span>
        <span><i class="bar madre-nacimiento" style="display:inline-block;width:12px"></i> M·Nac</span>
        <span><i class="bar madre-lactancia" style="display:inline-block;width:12px"></i> M·Lac</span>
        <span><i class="bar madre-vacaciones" style="display:inline-block;width:12px"></i> M·Vac</span>
        <span style="color:#e11d48">F festivo</span><span class="muted">borde azul: 6 primeras semanas</span>
      </div>
      </aside>
      <div class="months">${this.monthsHtml()}</div></div>`;

    $$('[data-seg="pparent"] button', el).forEach(b => b.onclick = () => { this.parent = b.dataset.val; this.render(); });
    $$('[data-seg="ptype"] button', el).forEach(b => b.onclick = () => { this.type = b.dataset.val; this.render(); });
    $$('[data-iso]', el).forEach(b => b.onclick = () => this.click(b.dataset.iso));
    const bindNum = (id, key) => { const i = $('#' + id, el); if (i) i.onchange = () => this.setMeta(d => { d.config[P][key] = i.type === 'number' ? Math.max(0, parseInt(i.value, 10) || 0) : i.value; }); };
    bindNum('pm-lacd', 'lactanciaDays'); bindNum('pm-lacm', 'lactanciaMode'); bindNum('pm-vp', 'vacacionesPrev'); bindNum('pm-vc', 'vacacionesCurr');
    $('#pm-cfg', el).onclick = () => this.configSheet();
    $('#pm-pdf', el).onclick = () => window.print();
    $('#pm-csv', el).onclick = () => this.csv();
  },

  monthsHtml() {
    const plan = this.plan();
    const birth = plan.birthDate, end = plan.endDate;
    const common = addDays(birth, 41);
    const b = parseISO(birth), e = parseISO(end);
    const total = (e.getFullYear() - b.getFullYear()) * 12 + (e.getMonth() - b.getMonth()) + 1;
    let html = '';
    for (let k = 0; k < total; k++) {
      const first = new Date(b.getFullYear(), b.getMonth() + k, 1);
      const y = first.getFullYear(), m = first.getMonth();
      const daysIn = new Date(y, m + 1, 0).getDate();
      const off = (first.getDay() + 6) % 7;
      let cells = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(h => `<div class="h">${h}</div>`).join('');
      for (let i = 0; i < off; i++) cells += '<div></div>';
      for (let d = 1; d <= daysIn; d++) {
        const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const c = plan.cells[iso];
        const wd = (off + d - 1) % 7;
        const cls = ['pday'];
        if (iso < birth) cls.push('pre');
        if (wd >= 5) cls.push('we');
        if (iso >= birth && iso <= common) cls.push('common');
        if (c && c.festivo) cls.push('fest');
        if (iso === birth) cls.push('birth');
        const bar = p => c && c[p] ? `<div class="bar ${p}-${c[p].type}">${p[0].toUpperCase()}·${c[p].type.slice(0, 3).toUpperCase()}</div>` : '<div class="bar e"></div>';
        cells += `<button class="${cls.join(' ')}" data-iso="${iso}"><div class="top"><span>${d}</span>${iso === birth ? '★' : ''}${c && c.festivo ? '<i>F</i>' : ''}</div>${bar('padre')}${bar('madre')}</button>`;
      }
      html += `<div class="month"><h4>${MONTHS_CAP[m]} ${y}</h4><div class="pgrid">${cells}</div></div>`;
    }
    return html;
  },

  configSheet() {
    const p = this.plan();
    Sheet.open(`
      <h3 class="sheet-title">⚙️ Plan de permisos</h3>
      <div class="grid2">
        <div><label class="lbl">Nombre papá</label><input class="input" id="pc-p" value="${esc(p.padreName)}"></div>
        <div><label class="lbl">Nombre mamá</label><input class="input" id="pc-m" value="${esc(p.madreName)}"></div>
      </div>
      <label class="lbl">Planificar hasta</label>
      <input class="input" type="date" id="pc-end" value="${esc(p.endDate)}">
      <div class="row-end"><button class="btn" id="pc-x">Cancelar</button><button class="btn btn-primary" id="pc-ok">Guardar</button></div>`, {
      onOpen: body => {
        $('#pc-x', body).onclick = () => Sheet.close();
        $('#pc-ok', body).onclick = () => {
          const end = $('#pc-end', body).value;
          if (!saneDate(end, p.birthDate, addDays(p.birthDate, 366 * 6))) { toast('Fecha final no válida', { tone: 'warn' }); return; }
          this.setMeta(d => { d.padreName = $('#pc-p', body).value.trim() || 'Papá'; d.madreName = $('#pc-m', body).value.trim() || 'Mamá'; d.endDate = end; });
          Sheet.close();
        };
      }
    });
  },

  csv() {
    const p = this.plan();
    const lines = ['fecha,tipo,progenitor,festivo'];
    Object.keys(p.cells).sort().forEach(iso => {
      const c = p.cells[iso];
      const f = c.festivo ? 'SI' : 'NO';
      let any = false;
      if (c.padre) { lines.push(`${iso},${c.padre.type},"${p.padreName}",${f}`); any = true; }
      if (c.madre) { lines.push(`${iso},${c.madre.type},"${p.madreName}",${f}`); any = true; }
      if (!any && c.festivo) lines.push(`${iso},festivo,ambos,SI`);
    });
    download(`permisos_${slug(p.babyName)}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }
};
