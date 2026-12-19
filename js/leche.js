'use strict';

const BANK_RULES = { fridgeDays: 4, freezerDays: 180, thawHours: 24, warnHours: 24 };

const Bank = {
  /** Botes del banco con lo que queda y su caducidad. excludeBottleId: ignora lo usado por ese biberón */
  items(excludeBottleId) {
    const all = Ctl.all();
    const used = {};
    for (const e of all) {
      if (e.category !== 'bottle' || !Array.isArray(e.bank) || e.id === excludeBottleId) continue;
      for (const t of e.bank) used[t.id] = (used[t.id] || 0) + (Number(t.ml) || 0);
    }
    const now = Date.now();
    return all
      .filter(e => e.category === 'pump' && (e.storage === 'nevera' || e.storage === 'congelador') && !e.discarded)
      .map(e => {
        const ts = toTs(e.date, e.time);
        let expires;
        if (e.storage === 'congelador') expires = ts + BANK_RULES.freezerDays * 86400000;
        else if (e.thawedAt) expires = e.thawedAt + BANK_RULES.thawHours * 3600000;
        else expires = ts + BANK_RULES.fridgeDays * 86400000;
        const remaining = Math.max(0, (Number(e.ml) || 0) - (used[e.id] || 0) - (Number(e.bankAdjust) || 0));
        return { e, ts, expires, remaining, used: used[e.id] || 0, expired: now > expires, soon: !(now > expires) && expires - now < BANK_RULES.warnHours * 3600000 };
      })
      .filter(x => x.remaining > 0)
      .sort((a, b) => a.expires - b.expires);
  },

  stock(excludeBottleId) {
    const items = this.items(excludeBottleId);
    const ok = items.filter(x => !x.expired);
    return {
      fridge: ok.filter(x => x.e.storage === 'nevera').reduce((a, x) => a + x.remaining, 0),
      freezer: ok.filter(x => x.e.storage === 'congelador').reduce((a, x) => a + x.remaining, 0),
      expiring: ok.filter(x => x.soon && x.e.storage === 'nevera').length,
      expired: items.filter(x => x.expired).length
    };
  },

  /** Reparte ml entre los botes de la nevera, primero los que antes caducan */
  allocate(ml, excludeBottleId) {
    const out = [];
    let left = ml;
    for (const x of this.items(excludeBottleId)) {
      if (left <= 0) break;
      if (x.expired || x.e.storage !== 'nevera') continue;
      const take = Math.min(left, x.remaining);
      out.push({ id: x.e.id, ml: take });
      left -= take;
    }
    return out;
  }
};

const LecheView = {
  render() {
    const el = $('#view-leche');
    const items = Bank.items();
    const st = Bank.stock();
    const fridge = items.filter(x => x.e.storage === 'nevera');
    const freezer = items.filter(x => x.e.storage === 'congelador');
    const first = fridge.find(x => !x.expired);
    const left = ts => {
      const min = (ts - Date.now()) / 60000;
      return min < 0 ? `caducó hace ${fmtDur(-min)}` : `caduca en ${fmtDur(min)}`;
    };
    const card = x => `
      <div class="bank-item ${x.expired ? 'expired' : x.soon ? 'soon' : ''} ${first && x === first ? 'first' : ''}">
        <div class="row-between">
          <div><b class="big">${x.remaining} ml</b> <span class="small muted">de ${x.e.ml} ml</span></div>
          ${first && x === first ? '<span class="tag ok">👉 Usar primero</span>' : ''}${x.expired ? '<span class="tag bad">Caducada</span>' : x.soon ? '<span class="tag warn">Caduca pronto</span>' : ''}
        </div>
        <div class="small muted">Extraída ${fmtDateES(x.e.date)} ${esc(x.e.time)}${x.e.thawedAt ? ' · descongelada' : ''} · <b>${left(x.expires)}</b> (${new Date(x.expires).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})</div>
        <div class="row-wrap mt">
          ${x.e.storage === 'nevera' && !x.e.thawedAt && !x.expired ? `<button class="btn btn-sm" data-b="freeze" data-id="${esc(x.e.id)}">❄️ Congelar</button>` : ''}
          ${x.e.storage === 'congelador' && !x.expired ? `<button class="btn btn-sm" data-b="thaw" data-id="${esc(x.e.id)}">🧊 Descongelar (pasa a nevera 24 h)</button>` : ''}
          <button class="btn btn-sm" data-b="adjust" data-id="${esc(x.e.id)}">✏️ Ajustar ml</button>
          <button class="btn btn-sm ${x.expired ? 'btn-danger' : ''}" data-b="discard" data-id="${esc(x.e.id)}">🗑️ Desechar</button>
        </div>
      </div>`;
    el.innerHTML = `
      <div class="kpis">
        <div class="stat"><div class="k">🧊 Nevera</div><div class="v">${st.fridge} ml</div><div class="s">${fridge.filter(x => !x.expired).length} botes</div></div>
        <div class="stat"><div class="k">❄️ Congelador</div><div class="v">${st.freezer} ml</div><div class="s">${freezer.filter(x => !x.expired).length} botes</div></div>
        <div class="stat"><div class="k">⚠️ Caducan en 24 h</div><div class="v ${st.expiring ? 'alert' : ''}">${st.expiring}</div><div class="s">en la nevera</div></div>
        <div class="stat"><div class="k">🗑️ Caducadas</div><div class="v ${st.expired ? 'alert' : ''}">${st.expired}</div><div class="s">pendientes de desechar</div></div>
      </div>
      <div class="cols">
        <div class="card"><h3 class="card-title">🧊 Nevera</h3>
          ${fridge.map(card).join('') || '<div class="empty">Nada en la nevera.<br>Al registrar una extracción elige «Nevera».</div>'}
        </div>
        <div class="card"><h3 class="card-title">❄️ Congelador</h3>
          ${freezer.map(card).join('') || '<div class="empty">Nada en el congelador.</div>'}
        </div>
      </div>
      <div class="card small muted">
        <b>Cómo funciona.</b> Al registrar una <b>extracción</b> eliges si va a la nevera, al congelador o se usa directamente.
        Al registrar un <b>biberón de LM</b> se descuenta solo de la nevera, empezando por la leche que antes caduca.
        Caducidad orientativa: nevera ${BANK_RULES.fridgeDays} días · congelador ${BANK_RULES.freezerDays / 30} meses · descongelada ${BANK_RULES.thawHours} h en nevera, sin volver a congelar.
        Ante la duda, sigue lo que os indique vuestra matrona o pediatra.
      </div>
      <button class="btn btn-primary btn-block" id="bank-add">🧴 Registrar extracción</button>`;

    $('#bank-add', el).onclick = () => EntryForm.open(null, 'pump');
    $$('[data-b]', el).forEach(b => b.onclick = () => this.action(b.dataset.b, b.dataset.id));
  },

  async action(kind, id) {
    const e = Ctl.all().find(x => x.id === id);
    if (!e) return;
    if (kind === 'freeze') { Ctl.edit(id, { storage: 'congelador', frozenAt: Date.now() }); toast('❄️ Pasada al congelador'); }
    else if (kind === 'thaw') { Ctl.edit(id, { storage: 'nevera', thawedAt: Date.now() }); toast('🧊 Descongelando: úsala en 24 h'); }
    else if (kind === 'discard') {
      if (await confirmSheet('Desechar leche', `${e.ml} ml extraídos el ${fmtDateES(e.date)} ${e.time}. Sale del banco (el registro de la extracción se mantiene).`, 'Desechar', true)) {
        Ctl.edit(id, { discarded: true, discardedAt: Date.now() });
      }
    } else if (kind === 'adjust') {
      const item = Bank.items().find(x => x.e.id === id);
      Sheet.open(`
        <h3 class="sheet-title">✏️ Ajustar bote</h3>
        <p class="small muted">Extraída ${fmtDateES(e.date)} ${esc(e.time)} · ${e.ml} ml · usados en biberones: ${item ? item.used : 0} ml</p>
        <label class="lbl">¿Cuántos ml quedan de verdad?</label>
        <div class="input-unit"><input class="input big-num" type="number" inputmode="numeric" id="adj-ml" value="${item ? item.remaining : 0}"><span>ml</span></div>
        <div class="row-end"><button class="btn" id="adj-x">Cancelar</button><button class="btn btn-primary" id="adj-ok">Guardar</button></div>`, {
        onOpen: body => {
          $('#adj-x', body).onclick = () => Sheet.close();
          $('#adj-ok', body).onclick = () => {
            const real = Math.max(0, Number($('#adj-ml', body).value) || 0);
            const usedBottles = item ? item.used : 0;
            Ctl.edit(id, { bankAdjust: Math.max(0, (Number(e.ml) || 0) - usedBottles - real) });
            Sheet.close();
            toast('Bote ajustado');
          };
        }
      });
    }
  }
};
