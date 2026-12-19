'use strict';

const GIFT_CATS = ['Ropa', 'Juguete', 'Higiene / cuidado', 'Paseo / mobiliario', 'Dinero', 'Libro', 'Otro'];

const Gifts = {
  filter: '',
  path() { return `ninos/${App.childId}/regalos.json`; },
  all() { const d = Store.get(this.path()); return d ? d.gifts.filter(g => !g.deleted) : []; },
  photoPath(id, kind) { return `ninos/${App.childId}/regalos/${id}-${kind}-${Date.now().toString(36)}.jpg`; },

  render() {
    const el = $('#view-regalos');
    const list = this.all().slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const q = this.filter.toLowerCase();
    const shown = q ? list.filter(g => [g.what, g.from, g.category, g.note].join(' ').toLowerCase().includes(q)) : list;
    const people = new Set(list.map(g => (g.from || '').trim().toLowerCase()).filter(Boolean));
    const pendThanks = list.filter(g => !g.thanked).length;
    const today = isoDate();
    const tickets = list.filter(g => g.ticket && (!g.ticketUntil || g.ticketUntil >= today) && !g.ticketUsed).length;

    el.innerHTML = `
      <div class="kpis">
        <div class="stat"><div class="k">🎁 Regalos</div><div class="v">${list.length}</div></div>
        <div class="stat"><div class="k">👪 Personas</div><div class="v">${people.size}</div></div>
        <div class="stat"><div class="k">💌 Sin agradecer</div><div class="v">${pendThanks}</div></div>
        <div class="stat"><div class="k">🎟️ Tickets vigentes</div><div class="v">${tickets}</div></div>
      </div>
      <div class="row mb">
        <input class="input grow" id="gf-q" placeholder="🔎 Buscar por regalo o persona" value="${esc(this.filter)}">
        <button class="btn btn-primary" id="gf-add">＋ Añadir</button>
      </div>
      <div class="gift-list">${shown.map(g => this.cardHtml(g)).join('') || `<div class="empty card">${list.length ? 'Nada coincide con la búsqueda' : 'Aún no hay regalos.<br>Pulsa «Añadir» para apuntar el primero.'}</div>`}</div>`;

    $('#gf-add', el).onclick = () => this.form();
    const qi = $('#gf-q', el);
    qi.oninput = () => { this.filter = qi.value; clearTimeout(this._qt); this._qt = setTimeout(() => { this.render(); const n = $('#gf-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    $$('[data-gift]', el).forEach(b => b.onclick = () => this.detail(b.dataset.gift));
    this.loadThumbs(el);
  },

  ticketTag(g) {
    if (!g.ticket) return '';
    if (g.ticketUsed) return '<span class="tag">🎟️ ticket usado</span>';
    if (!g.ticketUntil) return '<span class="tag ok">🎟️ ticket</span>';
    const left = daysBetween(isoDate(), g.ticketUntil);
    if (left < 0) return '<span class="tag bad">🎟️ caducado</span>';
    return `<span class="tag ${left <= 7 ? 'warn' : 'ok'}">🎟️ hasta ${fmtDateShort(g.ticketUntil)}${left <= 7 ? ` (${left} d)` : ''}</span>`;
  },

  cardHtml(g) {
    return `<button class="gift" data-gift="${esc(g.id)}">
      <div class="thumb" data-thumb="${esc(g.photo || '')}">🎁</div>
      <div class="grow" style="min-width:0">
        <div class="what">${esc(g.what || 'Regalo')}</div>
        <div class="small muted">De <b>${esc(g.from || '¿?')}</b> · ${fmtDateES(g.date)}</div>
        <div>${g.category ? `<span class="tag">${esc(g.category)}</span>` : ''}${this.ticketTag(g)}${g.thanked ? '<span class="tag ok">💌 agradecido</span>' : '<span class="tag warn">💌 pendiente</span>'}</div>
      </div>
    </button>`;
  },

  async loadThumbs(root) {
    for (const t of $$('[data-thumb]', root)) {
      const p = t.dataset.thumb;
      if (!p) continue;
      try {
        const url = await Store.blobUrl(p);
        if (url) t.innerHTML = `<img src="${url}" alt="">`;
      } catch (_) { t.textContent = '🎁'; }
    }
  },

  detail(id) {
    const g = this.all().find(x => x.id === id);
    if (!g) return;
    Sheet.open(`
      <h3 class="sheet-title">🎁 ${esc(g.what || 'Regalo')}</h3>
      <p style="margin:0">De <b>${esc(g.from || '¿?')}</b> · ${fmtDateLong(g.date)}</p>
      <div>${g.category ? `<span class="tag">${esc(g.category)}</span>` : ''}${this.ticketTag(g)}</div>
      ${g.note ? `<p class="muted">${esc(g.note)}</p>` : ''}
      <label class="check"><input type="checkbox" id="gd-thanks" ${g.thanked ? 'checked' : ''}> 💌 Ya le hemos dado las gracias</label>
      ${g.ticket ? `<label class="check"><input type="checkbox" id="gd-used" ${g.ticketUsed ? 'checked' : ''}> 🎟️ Ticket ya usado / cambiado</label>` : ''}
      <div class="grid2">
        <div>${g.photo ? `<label class="lbl">Foto</label><img class="photo-big" data-big="${esc(g.photo)}" alt="Foto del regalo">` : ''}</div>
        <div>${g.ticket ? `<label class="lbl">Ticket regalo</label><img class="photo-big" data-big="${esc(g.ticket)}" alt="Ticket regalo">` : ''}</div>
      </div>
      ${g.by ? `<p class="tiny muted">Último cambio: ${esc(g.by)}</p>` : ''}
      <div class="row-end">
        <button class="btn btn-danger" id="gd-del">Borrar</button><span class="grow"></span>
        <button class="btn" id="gd-edit">✏️ Editar</button>
        <button class="btn btn-primary" id="gd-ok">Cerrar</button>
      </div>`, {
      onOpen: async body => {
        $('#gd-ok', body).onclick = () => Sheet.close();
        $('#gd-edit', body).onclick = () => this.form(g);
        $('#gd-thanks', body).onchange = ev => this.patch(g.id, { thanked: ev.target.checked });
        const used = $('#gd-used', body);
        if (used) used.onchange = ev => this.patch(g.id, { ticketUsed: ev.target.checked });
        $('#gd-del', body).onclick = async () => {
          if (!(await confirmSheet('¿Borrar regalo?', `${g.what} de ${g.from}. También se borran sus fotos.`, 'Borrar', true))) return;
          this.patch(g.id, { deleted: true });
          Store.deleteBlob(g.photo); Store.deleteBlob(g.ticket);
          toast('Regalo borrado');
        };
        for (const img of $$('[data-big]', body)) {
          try { img.src = await Store.blobUrl(img.dataset.big) || ''; } catch (_) { /* nada */ }
          img.onclick = () => this.viewer(img.src);
        }
      }
    });
  },

  viewer(src) {
    if (!src) return;
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = `<img src="${src}" alt="">`;
    v.onclick = () => v.remove();
    document.body.appendChild(v);
  },

  patch(id, fields) {
    Store.update(this.path(), d => {
      const g = d.gifts.find(x => x.id === id);
      if (g) Object.assign(g, fields, { updatedAt: Ctl.stamp(g), by: Store.user });
    });
    this.render();
  },

  form(g) {
    const isNew = !g;
    g = g || { date: isoDate(), what: '', from: '', category: '', note: '', thanked: false };
    const people = Array.from(new Set(this.all().map(x => (x.from || '').trim()).filter(Boolean))).sort();
    this.newPhoto = null; this.newTicket = null; this.removePhoto = false; this.removeTicket = false;
    Sheet.open(`
      <h3 class="sheet-title">🎁 ${isNew ? 'Nuevo regalo' : 'Editar regalo'}</h3>
      <label class="lbl">¿Qué es?</label>
      <input class="input" id="gf-what" value="${esc(g.what)}" placeholder="Ej. Body de algodón, mordedor...">
      <label class="lbl">¿De quién?</label>
      <input class="input" id="gf-from" list="gf-people" value="${esc(g.from)}" placeholder="Ej. Tía Carmen y tío Juan">
      <datalist id="gf-people">${people.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="grid2">
        <div><label class="lbl">Fecha</label><input class="input" type="date" id="gf-date" value="${esc(g.date)}"></div>
        <div><label class="lbl">Tipo</label><select class="input" id="gf-cat"><option value="">—</option>${GIFT_CATS.map(c => `<option ${c === g.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      </div>
      <label class="lbl">Fotos (se guardan en baja calidad)</label>
      <div class="photo-pick">
        <label class="photo-slot" id="slot-photo">📷<br>Foto del regalo<input type="file" accept="image/*" id="gf-photo"></label>
        <label class="photo-slot" id="slot-ticket">🎟️<br>Ticket regalo<input type="file" accept="image/*" id="gf-ticket"></label>
      </div>
      <div class="row-wrap mt" id="gf-rm"></div>
      <div id="gf-until-wrap" class="${g.ticket ? '' : 'hidden'}">
        <label class="lbl">Ticket válido hasta (opcional)</label>
        <input class="input" type="date" id="gf-until" value="${esc(g.ticketUntil || '')}">
      </div>
      <label class="lbl">Notas</label>
      <input class="input" id="gf-note" value="${esc(g.note || '')}" placeholder="Talla, tienda, dónde lo guardamos...">
      <label class="check"><input type="checkbox" id="gf-thanks" ${g.thanked ? 'checked' : ''}> 💌 Ya le hemos dado las gracias</label>
      <div class="row-end">
        <button class="btn" id="gf-x">Cancelar</button>
        <button class="btn btn-primary" id="gf-ok">Guardar</button>
      </div>`, {
      onOpen: async body => {
        const show = async (slot, src) => {
          const old = $('img', slot); if (old) old.remove();
          if (src) { const i = document.createElement('img'); i.src = src; slot.prepend(i); }
        };
        if (g.photo) Store.blobUrl(g.photo).then(u => show($('#slot-photo', body), u)).catch(() => {});
        if (g.ticket) Store.blobUrl(g.ticket).then(u => show($('#slot-ticket', body), u)).catch(() => {});
        const rmButtons = () => {
          const hasP = (g.photo && !this.removePhoto) || this.newPhoto, hasT = (g.ticket && !this.removeTicket) || this.newTicket;
          $('#gf-rm', body).innerHTML = (hasP ? '<button class="btn btn-sm" data-rm="photo">Quitar foto</button>' : '') + (hasT ? '<button class="btn btn-sm" data-rm="ticket">Quitar ticket</button>' : '');
          $('#gf-until-wrap', body).classList.toggle('hidden', !hasT);
          $$('[data-rm]', body).forEach(b => b.onclick = () => {
            if (b.dataset.rm === 'photo') { this.newPhoto = null; this.removePhoto = true; show($('#slot-photo', body), null); }
            else { this.newTicket = null; this.removeTicket = true; show($('#slot-ticket', body), null); }
            rmButtons();
          });
        };
        rmButtons();
        $('#gf-photo', body).onchange = async ev => {
          const f = ev.target.files[0]; if (!f) return;
          this.newPhoto = await compressImage(f, 900, 0.6);
          show($('#slot-photo', body), this.newPhoto); rmButtons();
        };
        $('#gf-ticket', body).onchange = async ev => {
          const f = ev.target.files[0]; if (!f) return;
          this.newTicket = await compressImage(f, 1400, 0.7);
          show($('#slot-ticket', body), this.newTicket); rmButtons();
        };
        $('#gf-x', body).onclick = () => Sheet.close();
        $('#gf-ok', body).onclick = () => this.save(isNew ? null : g, body);
      }
    });
  },

  save(existing, body) {
    const what = $('#gf-what', body).value.trim();
    const from = $('#gf-from', body).value.trim();
    if (!what) { toast('Escribe qué es el regalo', { tone: 'warn' }); return; }
    const id = existing ? existing.id : uid('gift');
    const fields = {
      what, from,
      date: $('#gf-date', body).value || isoDate(),
      category: $('#gf-cat', body).value,
      note: $('#gf-note', body).value.trim(),
      thanked: $('#gf-thanks', body).checked,
      ticketUntil: $('#gf-until', body).value || ''
    };
    let photo = existing ? existing.photo || null : null;
    let ticket = existing ? existing.ticket || null : null;
    if (this.removePhoto || this.newPhoto) { if (photo) Store.deleteBlob(photo); photo = null; }
    if (this.removeTicket || this.newTicket) { if (ticket) Store.deleteBlob(ticket); ticket = null; }
    if (this.newPhoto) { photo = this.photoPath(id, 'foto'); Store.putBlob(photo, this.newPhoto); }
    if (this.newTicket) { ticket = this.photoPath(id, 'ticket'); Store.putBlob(ticket, this.newTicket); }
    fields.photo = photo; fields.ticket = ticket;
    if (!ticket) fields.ticketUntil = '';
    Store.update(this.path(), d => {
      const g = existing && d.gifts.find(x => x.id === id);
      if (g) Object.assign(g, fields, { updatedAt: Ctl.stamp(g), by: Store.user });
      else d.gifts.push({ id, createdAt: new Date().toISOString(), ...fields, updatedAt: Date.now(), by: Store.user });
    });
    Sheet.close();
    toast(existing ? 'Regalo actualizado' : '🎁 Regalo guardado');
    this.render();
  }
};
