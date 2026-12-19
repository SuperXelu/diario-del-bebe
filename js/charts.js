'use strict';

const Svg = {
  // Ancho lógico de la gráfica: más estrecho en móvil para que los textos se lean
  get W() {
    const main = (document.querySelector('main') || document.body).clientWidth;
    const col = window.innerWidth >= 900 ? (main - 12) / 2 : main; // en PC las gráficas van en 2 columnas
    return Math.max(340, Math.min(720, Math.round(col - 30)));
  },
  /** Número de eje: con decimales solo si hacen falta */
  tick(v) { return Number(v.toFixed(2)).toLocaleString('es-ES'); },
  /** Barras apiladas por día. series: [{key,label,color}] ; rows: [{label, ...values}] */
  bars(rows, series, { h = 200, unit = '', lineKey, lineColor, lineLabel } = {}) {
    if (!rows.length) return '<div class="empty">Sin datos</div>';
    const W = this.W, padL = 40, padR = lineKey ? 40 : 10, padT = 12, padB = 26;
    const iw = W - padL - padR, ih = h - padT - padB;
    const max = Math.max(1, ...rows.map(r => series.reduce((a, s) => a + (r[s.key] || 0), 0)));
    const nice = this.nice(max);
    const bw = iw / rows.length;
    let out = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">`;
    for (let i = 0; i <= 4; i++) {
      const v = nice * i / 4, y = padT + ih - ih * i / 4;
      out += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke-dasharray="${i ? '3 4' : ''}"/>`;
      out += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end">${this.tick(v)}${unit}</text>`;
    }
    const every = Math.ceil(rows.length / Math.max(5, Math.floor(W / 48)));
    rows.forEach((r, i) => {
      let y = padT + ih;
      const x = padL + i * bw + bw * 0.15, w = Math.max(2, bw * 0.7);
      series.forEach(s => {
        const v = r[s.key] || 0;
        if (!v) return;
        const hh = ih * v / nice;
        y -= hh;
        out += `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="2" fill="${s.color}"><title>${esc(r.label)} · ${esc(s.label)}: ${v}${unit}</title></rect>`;
      });
      if (i % every === 0) out += `<text x="${x + w / 2}" y="${h - 8}" text-anchor="middle">${esc(r.label)}</text>`;
    });
    if (lineKey) {
      const lmax = this.nice(Math.max(1, ...rows.map(r => r[lineKey] || 0)));
      const pts = rows.map((r, i) => r[lineKey] != null ? [padL + i * bw + bw / 2, padT + ih - ih * (r[lineKey] || 0) / lmax, r, i] : null).filter(Boolean);
      if (pts.length) {
        // La línea se corta en los días sin datos: no inventa lo que falta
        const runs = [];
        pts.forEach((p, k) => { if (k && pts[k - 1][3] === p[3] - 1) runs[runs.length - 1].push(p); else runs.push([p]); });
        runs.filter(r => r.length > 1).forEach(r => { out += `<polyline fill="none" stroke="${lineColor}" stroke-width="2.5" points="${r.map(p => p[0] + ',' + p[1]).join(' ')}"/>`; });
        pts.forEach(p => { out += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${lineColor}"><title>${esc(p[2].label)} · ${esc(lineLabel)}: ${p[2][lineKey]}</title></circle>`; });
        for (let i = 0; i <= 4; i++) out += `<text x="${W - padR + 6}" y="${padT + ih - ih * i / 4 + 4}" style="fill:${lineColor}">${this.tick(lmax * i / 4)}</text>`;
      }
    }
    return out + '</svg>';
  },

  /** Líneas con eje X temporal. series: [{label,color,points:[{ts,v,title}]}] */
  lines(series, { h = 220, unit = '', dec = 2, minTs, maxTs } = {}) {
    const all = series.flatMap(s => s.points);
    if (!all.length) return '<div class="empty">Sin datos en el periodo</div>';
    const W = this.W, padL = 48, padR = 12, padT = 12, padB = 26;
    const iw = W - padL - padR, ih = h - padT - padB;
    let lo = Math.min(...all.map(p => p.v)), hi = Math.max(...all.map(p => p.v));
    if (hi - lo < 1e-9) { const m = Math.abs(hi) * 0.04 || 1; lo -= m; hi += m; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const t0 = minTs != null ? minTs : Math.min(...all.map(p => p.ts));
    let t1 = maxTs != null ? maxTs : Math.max(...all.map(p => p.ts));
    if (t1 === t0) t1 = t0 + 86400000;
    const X = ts => padL + iw * (ts - t0) / (t1 - t0);
    const Y = v => padT + ih - ih * (v - lo) / (hi - lo);
    let out = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">`;
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4, y = Y(v);
      out += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke-dasharray="${i ? '3 4' : ''}"/>`;
      out += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end">${v.toFixed(dec).replace('.', ',')}</text>`;
    }
    const days = Math.max(1, Math.round((t1 - t0) / 86400000));
    const step = Math.max(1, Math.ceil(days / Math.max(4, Math.floor(W / 80))));
    for (let d = 0; d <= days; d += step) {
      const ts = t0 + d * 86400000;
      if (ts > t1) break;
      const dt = new Date(ts);
      out += `<text x="${X(ts)}" y="${h - 8}" text-anchor="middle">${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}</text>`;
    }
    series.forEach(s => {
      if (!s.points.length) return;
      const pts = s.points.slice().sort((a, b) => a.ts - b.ts);
      out += `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" points="${pts.map(p => X(p.ts) + ',' + Y(p.v)).join(' ')}"/>`;
      pts.forEach(p => { out += `<circle cx="${X(p.ts)}" cy="${Y(p.v)}" r="4" fill="${s.color}"><title>${esc(p.title || '')}</title></circle>`; });
    });
    return out + '</svg>';
  },

  /** Curvas de percentiles OMS + mediciones del niño. points: [{day, v, hollow, title}] */
  growth(ind, sex, points, maxDay, { h = 240, dec = 1 } = {}) {
    const W = this.W, padL = 44, padR = 34, padT = 10, padB = 28;
    const iw = W - padL - padR, ih = h - padT - padB;
    const P = [[-1.881, 'P3'], [-1.036, 'P15'], [0, 'P50'], [1.036, 'P85'], [1.881, 'P97']];
    const steps = 40;
    const curves = P.map(([z, lbl]) => ({ lbl, z, pts: Array.from({ length: steps + 1 }, (_, i) => { const d = maxDay * i / steps; return [d, Growth.valueAt(ind, sex, d, z)]; }) }));
    let lo = Math.min(curves[0].pts[0][1], ...points.map(p => p.v));
    let hi = Math.max(curves[4].pts[steps][1], ...points.map(p => p.v));
    const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
    const X = d => padL + iw * d / maxDay, Y = v => padT + ih - ih * (v - lo) / (hi - lo);
    let out = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">`;
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4;
      out += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke-dasharray="${i ? '3 4' : ''}"/><text x="${padL - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(dec).replace('.', ',')}</text>`;
    }
    const byWeek = maxDay <= 150;
    const unitDays = byWeek ? 7 : 30.4375;
    const total = maxDay / unitDays, every = Math.max(1, Math.ceil(total / Math.max(4, Math.floor(W / 70))));
    for (let k = 0; k <= total; k += every) out += `<text x="${X(k * unitDays)}" y="${h - 9}" text-anchor="middle">${k}${byWeek ? ' sem' : ' m'}</text>`;
    // Banda P3-P97 y P15-P85
    const band = (a, b, op) => `<polygon fill="var(--c-weight)" opacity="${op}" points="${a.pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')} ${b.pts.slice().reverse().map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}"/>`;
    out += band(curves[0], curves[4], 0.07) + band(curves[1], curves[3], 0.09);
    curves.forEach(c => {
      out += `<polyline fill="none" stroke="var(--muted)" stroke-width="${c.z === 0 ? 1.8 : 1}" stroke-dasharray="${c.z === 0 ? '' : '4 3'}" points="${c.pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}"/>`;
      out += `<text x="${W - padR + 3}" y="${Y(c.pts[steps][1]) + 4}">${c.lbl}</text>`;
    });
    if (points.length > 1) out += `<polyline fill="none" stroke="var(--c-height)" stroke-width="2" points="${points.map(p => X(p.day) + ',' + Y(p.v)).join(' ')}"/>`;
    points.forEach(p => {
      out += `<circle cx="${X(p.day)}" cy="${Y(p.v)}" r="4.5" fill="${p.hollow ? 'var(--card)' : 'var(--c-height)'}" stroke="var(--c-height)" stroke-width="2"><title>${esc(p.title)}</title></circle>`;
    });
    return out + '</svg>';
  },

  nice(max) {
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    for (const m of [1, 2, 4, 6, 8, 10]) if (m * p >= max) return m * p;
    return 10 * p;
  }
};

const ChartsView = {
  from: null, to: null, preset: 7,

  setPreset(p) {
    this.preset = p;
    const today = isoDate();
    this.to = today;
    this.from = p === 'birth' ? App.child.birthDate : addDays(today, -(p - 1));
    if (this.from < App.child.birthDate) this.from = App.child.birthDate;
  },

  render() {
    const el = $('#view-graficas');
    if (!this.from) this.setPreset(7);
    const entries = Ctl.all();
    const feeds = computeFeeds(entries);
    const days = [];
    for (let d = this.from; d <= this.to; d = addDays(d, 1)) days.push(d);
    const stats = days.map(d => dayStats(d, entries, feeds));
    const sum = k => stats.reduce((a, s) => a + (s[k] || 0), 0);
    const sleepDays = stats.filter(s => s.sleepMin > 0);
    // Las medias «al día» no cuentan hoy, que está a medias (salvo que sea el único día)
    const whole = stats.length > 1 ? stats.filter(s => s.date !== isoDate()) : stats;
    const active = whole.filter(s => s.feeds || s.pipi || s.caca || s.pumpN).length || 1;
    const per = k => whole.reduce((a, s) => a + (s[k] || 0), 0) / active;
    const goodSleep = whole.filter(s => s.sleepMin >= Sueno.goodMin());
    const inRange = e => e.date >= this.from && e.date <= this.to;
    const weights = entries.filter(e => e.category === 'weight').sort((a, b) => toTs(a.date, a.time) - toTs(b.date, b.time));
    const heights = entries.filter(e => e.category === 'height').sort((a, b) => toTs(a.date, a.time) - toTs(b.date, b.time));
    const pWeights = weights.filter(inRange);
    const lastW = pWeights[pWeights.length - 1], firstW = pWeights[0];
    const lastH = heights[heights.length - 1];
    const pFeeds = feeds.filter(g => g.date >= this.from && g.date <= this.to);
    const gaps = pFeeds.map(g => g.gapPrev).filter(x => x != null && x < 1440);
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
    const mlFeeds = pFeeds.filter(g => g.ml > 0);
    const avgMl = mlFeeds.length ? mlFeeds.reduce((a, g) => a + g.ml, 0) / mlFeeds.length : null;
    const presetBtn = (p, l) => `<button class="chip ${this.preset === p ? 'on' : ''}" data-p="${p}">${l}</button>`;
    const rowsLabel = s => fmtDateShort(s.date);

    el.innerHTML = `
      <div class="print-only">
        <h2 style="margin:0">Informe de seguimiento — ${esc(App.child.name)}</h2>
        <p style="margin:2px 0 10px">Nacimiento: ${fmtDateES(App.child.birthDate)} · Periodo: ${fmtDateES(this.from)} – ${fmtDateES(this.to)} · Generado: ${fmtDateES(isoDate())}</p>
      </div>
      <div class="card no-print">
        <div class="row-wrap">${presetBtn(7, '7 días')}${presetBtn(15, '15 días')}${presetBtn(30, '30 días')}${presetBtn('birth', 'Desde nacimiento')}</div>
        <div class="grid2 mt">
          <div><label class="lbl">Desde</label><input class="input" type="date" id="g-from" value="${this.from}"></div>
          <div><label class="lbl">Hasta</label><input class="input" type="date" id="g-to" value="${this.to}"></div>
        </div>
        <button class="btn btn-primary btn-block mt" id="g-pdf">🖨️ Exportar informe a PDF</button>
      </div>

      <div class="kpis">
        <div class="stat"><div class="k">🍼 Tomas / día</div><div class="v">${fmtNum(per('feeds'), 1)}</div><div class="s">${pFeeds.length} tomas en el periodo</div></div>
        <div class="stat"><div class="k">⏱ Intervalo medio</div><div class="v">${fmtDur(avgGap)}</div><div class="s">entre inicio de tomas</div></div>
        <div class="stat"><div class="k">🍼 ml por toma</div><div class="v">${avgMl ? Math.round(avgMl) : '—'}</div><div class="s">${Math.round(per('ml'))} ml/día (LM ${sum('mlLM')} · LA ${sum('mlLA')})</div></div>
        <div class="stat"><div class="k">💧💩 Pañales / día</div><div class="v">${fmtNum(per('pipi') + per('caca'), 1)}</div><div class="s">Pipí ${sum('pipi')} · Caca ${sum('caca')}</div></div>
        <div class="stat"><div class="k">🧴 Extracción</div><div class="v">${Math.round(per('pumpMl'))} ml/día</div><div class="s">${sum('pumpMl')} ml · ${sum('pumpN')} sesiones</div></div>
        <div class="stat"><div class="k">⚖️ Último peso</div><div class="v">${lastW ? fmtKg(lastW.weightKg) : '—'}</div><div class="s">${lastW && firstW && lastW !== firstW ? `${lastW.weightKg - firstW.weightKg >= 0 ? '+' : ''}${Math.round((lastW.weightKg - firstW.weightKg) * 1000)} g en el periodo` : 'sin variación'}</div></div>
        <div class="stat"><div class="k">😴 Sueño / día</div><div class="v">${goodSleep.length ? fmtDur(goodSleep.reduce((a, s) => a + s.sleepMin, 0) / goodSleep.length) : '—'}</div><div class="s">${goodSleep.length ? `en ${goodSleep.length} día${goodSleep.length === 1 ? '' : 's'} bien apuntado${goodSleep.length === 1 ? '' : 's'}` : sleepDays.length ? 'faltan sueños por apuntar' : 'sin sueños registrados'}</div></div>
        <div class="stat"><div class="k">🛁 Baños</div><div class="v">${sum('baths')}</div><div class="s">en el periodo</div></div>
      </div>

      <div class="cols">
        <div class="card"><h3 class="card-title">Alimentación por día (ml) y extracción</h3>
          ${Svg.bars(stats.map(s => ({ label: rowsLabel(s), lm: s.mlLM, la: s.mlLA, pump: s.pumpN ? s.pumpMl : null })),
            [{ key: 'lm', label: 'Biberón LM', color: 'var(--c-bottle)' }, { key: 'la', label: 'Biberón LA', color: 'var(--c-la)' }],
            { lineKey: 'pump', lineColor: 'var(--c-pump)', lineLabel: 'Extracción ml' })}
          <div class="legend"><span><i style="background:var(--c-bottle)"></i>LM</span><span><i style="background:var(--c-la)"></i>LA</span><span><i style="background:var(--c-pump)"></i>Extracción (eje dcho.)</span></div>
        </div>
        <div class="card"><h3 class="card-title">Tomas: ml por toma e intervalo medio (h)</h3>
          ${Svg.bars(stats.map(s => ({ label: rowsLabel(s), ml: s.avgMl ? Math.round(s.avgMl) : 0, gap: s.avgGap ? Math.round(s.avgGap / 6) / 10 : null })),
            [{ key: 'ml', label: 'ml por toma', color: 'var(--c-bottle)' }],
            { lineKey: 'gap', lineColor: 'var(--c-breast)', lineLabel: 'Intervalo medio (h)' })}
          <div class="legend"><span><i style="background:var(--c-bottle)"></i>ml medios por toma</span><span><i style="background:var(--c-breast)"></i>Horas entre tomas (eje dcho.)</span></div>
        </div>
        <div class="card"><h3 class="card-title">Pañales por día</h3>
          ${Svg.bars(stats.map(s => ({ label: rowsLabel(s), pipi: s.pipi, caca: s.caca })),
            [{ key: 'pipi', label: 'Pipí', color: 'var(--c-pipi)' }, { key: 'caca', label: 'Caca', color: 'var(--c-caca)' }], { h: 170 })}
          <div class="legend"><span><i style="background:var(--c-pipi)"></i>Pipí</span><span><i style="background:var(--c-caca)"></i>Caca</span></div>
        </div>
        <div class="card"><h3 class="card-title">Peso (kg)</h3>
          ${Svg.lines([
            { label: 'Farmacia', color: 'var(--c-weight)', points: pWeights.filter(w => w.weightLocation !== 'centro_salud').map(w => ({ ts: toTs(w.date, w.time), v: w.weightKg, title: `${fmtDateES(w.date)} ${w.time} · ${fmtKg(w.weightKg)} · ${LOC_LABELS[w.weightLocation] || ''} · ${CLOTH_LABELS[w.weightClothing] || ''}` })) },
            { label: 'Centro de salud', color: 'var(--c-height)', points: pWeights.filter(w => w.weightLocation === 'centro_salud').map(w => ({ ts: toTs(w.date, w.time), v: w.weightKg, title: `${fmtDateES(w.date)} ${w.time} · ${fmtKg(w.weightKg)} · Centro de salud · ${CLOTH_LABELS[w.weightClothing] || ''}` })) }
          ], { dec: 2, minTs: toTs(this.from, '00:00'), maxTs: toTs(this.to, '23:59') })}
          <div class="legend"><span><i style="background:var(--c-weight)"></i>Farmacia / casa</span><span><i style="background:var(--c-height)"></i>Centro de salud</span></div>
        </div>
        <div class="card"><h3 class="card-title">Sueño por día (horas)</h3>
          ${sleepDays.length ? Svg.bars(stats.map(s => { const d = Sueno.day(s.date, entries); return { label: rowsLabel(s), n: Math.round(d.night / 6) / 10, d: Math.round(d.nap / 6) / 10, l: d.longest ? Math.round(d.longest / 6) / 10 : null }; }),
            [{ key: 'n', label: 'Noche', color: 'var(--c-sleep)' }, { key: 'd', label: 'Siestas', color: 'var(--c-nap)' }], { h: 200, unit: 'h', lineKey: 'l', lineColor: 'var(--c-height)', lineLabel: 'Tramo más largo (h)' }) + '<div class="legend"><span><i style="background:var(--c-sleep)"></i>Noche</span><span><i style="background:var(--c-nap)"></i>Siestas</span><span><i style="background:var(--c-height)"></i>Tramo más largo (eje dcho.)</span></div>' : '<div class="empty">Aún no hay sueños registrados.<br>Usa 😴 «Empieza a dormir» en Apuntar.</div>'}
        </div>
        ${Sueno.trendsHtml(entries)}
      </div>

      <h2 class="section-h">📈 Crecimiento: percentiles OMS</h2>
      ${this.growthHtml()}

      <div class="card"><h3 class="card-title">Tabla diaria</h3>
        <div class="table-wrap"><table class="t">
          <thead><tr><th>Fecha</th><th>Edad (d)</th><th>Tomas</th><th>ml total</th><th>LM / LA</th><th>ml/toma</th><th>Interv. medio</th><th>Interv. máx</th><th>Pecho</th><th>Extracción</th><th>💧</th><th>💩</th><th>Sueño</th></tr></thead>
          <tbody>${stats.slice().reverse().map(s => `<tr>
            <td>${fmtDateShort(s.date)}</td><td>${daysBetween(App.child.birthDate, s.date)}</td><td>${s.feeds || ''}</td><td>${s.ml || ''}</td>
            <td>${s.ml ? s.mlLM + ' / ' + s.mlLA : ''}</td><td>${s.avgMl ? Math.round(s.avgMl) : ''}</td><td>${s.avgGap ? fmtDur(s.avgGap) : ''}</td><td>${s.maxGap ? fmtDur(s.maxGap) : ''}</td>
            <td>${s.breastN ? s.breastN + ' (' + s.breastMin + 'm)' : ''}</td><td>${s.pumpMl || ''}</td><td>${s.pipi || ''}</td><td>${s.caca || ''}</td><td>${s.sleepMin ? fmtDur(s.sleepMin) : ''}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td><td></td><td>${pFeeds.length}</td><td>${sum('ml')}</td><td>${sum('mlLM')} / ${sum('mlLA')}</td><td>${avgMl ? Math.round(avgMl) : ''}</td><td>${fmtDur(avgGap)}</td><td></td><td>${sum('breastN')}</td><td>${sum('pumpMl')}</td><td>${sum('pipi')}</td><td>${sum('caca')}</td><td>${sum('sleepMin') ? fmtDur(sum('sleepMin')) : ''}</td></tr></tfoot>
        </table></div>
      </div>

      <div class="cols">
        <div class="card"><h3 class="card-title">Pesajes del periodo</h3>
          <div class="table-wrap"><table class="t">
            <thead><tr><th>Fecha</th><th>Lugar</th><th>Condición</th><th>Peso</th><th>Dif.</th></tr></thead>
            <tbody>${pWeights.map((w, i) => {
              const prev = pWeights.slice(0, i).reverse().find(p => p.weightLocation === w.weightLocation && p.weightClothing === w.weightClothing);
              const diff = prev ? Math.round((w.weightKg - prev.weightKg) * 1000) : null;
              return `<tr><td>${fmtDateShort(w.date)} ${esc(w.time)}</td><td>${esc(LOC_LABELS[w.weightLocation] || '')}</td><td>${esc(CLOTH_LABELS[w.weightClothing] || '')}</td><td>${Number(w.weightKg).toFixed(3)}</td><td>${diff == null ? '' : (diff >= 0 ? '+' : '') + diff + ' g'}</td></tr>`;
            }).reverse().join('') || '<tr><td colspan="5" class="muted">Sin pesajes</td></tr>'}</tbody>
          </table></div>
          <p class="tiny muted">La diferencia se calcula con el pesaje anterior en el mismo lugar y condición.</p>
        </div>
        <div class="card"><h3 class="card-title">Medidas (longitud y cabeza)</h3>
          <div class="table-wrap"><table class="t">
            <thead><tr><th>Fecha</th><th>Edad</th><th>Lugar</th><th>Longitud</th><th>Cabeza</th></tr></thead>
            <tbody>${heights.slice().reverse().map(x => `<tr><td>${fmtDateES(x.date)}</td><td>${esc(babyAge(App.child.birthDate, x.date))}</td><td>${esc(LOC_LABELS[x.heightLocation] || '')}</td><td>${x.heightCm ? fmtNum(x.heightCm, 1) : ''}</td><td>${x.headCm ? fmtNum(x.headCm, 1) : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin medidas</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>`;

    const ss = $('#g-sex', el); if (ss) ss.onclick = () => Children.form(App.child);
    $$('[data-p]', el).forEach(b => b.onclick = () => { this.setPreset(b.dataset.p === 'birth' ? 'birth' : Number(b.dataset.p)); this.render(); });
    $('#g-from', el).onchange = ev => { if (saneDate(ev.target.value, App.child.birthDate, isoDate())) { this.from = ev.target.value; if (this.to < this.from) this.to = isoDate(); this.preset = null; this.render(); } };
    $('#g-to', el).onchange = ev => { if (saneDate(ev.target.value, App.child.birthDate, isoDate())) { this.to = ev.target.value; if (this.from > this.to) this.from = App.child.birthDate; this.preset = null; this.render(); } };
    $('#g-pdf', el).onclick = () => window.print();
  },

  /** Gráficas de crecimiento con las curvas OMS (siempre desde el nacimiento) */
  growthHtml() {
    const sex = Growth.sex();
    if (!sex) return `<div class="card"><p class="small">Para ver los percentiles OMS indica si es niño o niña en la ficha.</p><button class="btn btn-primary no-print" id="g-sex">Completar ficha</button></div>`;
    const ageToday = daysBetween(App.child.birthDate, isoDate());
    const block = ind => {
      const info = Growth.IND[ind];
      const pts = Growth.points(ind);
      const maxDay = Math.min(1856, Math.max(56, ageToday + 14, ...pts.map(p => p.day + 14)));
      const l = Growth.latest(ind);
      const data = pts.map(p => ({
        day: p.day, v: p.v, hollow: ind === 'weight' && p.e.weightClothing === 'vestido_panal',
        title: `${fmtDateES(p.e.date)} · ${fmtNum(p.v, info.dec)} ${info.unit}${sex ? ' · ' + Growth.fmtPct(Growth.pct(Growth.z(ind, sex, p.day, p.v))) : ''}${ind === 'weight' ? ' · ' + (CLOTH_LABELS[p.e.weightClothing] || '') : ''}`
      }));
      return `<div class="card"><div class="row-between"><h3 class="card-title">${info.label} (${info.unit})</h3>
          <span class="bold">${l && l.p != null ? `${Growth.fmtPct(l.p)} · ${fmtNum(l.v, info.dec)} ${info.unit}` : '—'}</span></div>
        ${pts.length ? Svg.growth(ind, sex, data, maxDay, { dec: ind === 'weight' ? 1 : 0 }) : `<div class="empty">Sin medidas de ${info.label.toLowerCase()}.<br>Apúntalas con 📏 Medidas${ind === 'weight' ? ' / ⚖️ Peso' : ''}.</div>`}
        ${ind === 'weight' ? '<p class="tiny muted">● sin ropa / en pañal · ○ vestido (pesa algo más). El percentil usa el último pesaje sin ropa.</p>' : ''}
      </div>`;
    };
    return `<div class="cols">${block('weight')}${block('length')}${block('head')}
      <div class="card small muted">Curvas de los <b>Estándares de crecimiento de la OMS</b> (${sex === 'M' ? 'niños' : 'niñas'}): P3, P15, P50 (media), P85 y P97.
      Lo importante no es el número sino que siga una curva estable; ante dudas, consultad al pediatra.</div></div>`;
  }
};
