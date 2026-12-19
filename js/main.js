'use strict';

const LS = {
  cfg: APP.id + '_cfg',           // { mode, user }
  child: APP.id + '_child',
  theme: APP.id + '_theme',
  copy: APP.id + '_ultima_copia'
};

const App = {
  view: 'registro',
  selDate: isoDate(),
  today: isoDate(),
  childId: null,
  child: null,
  cfg: null,

  /* ---------------- Arranque ---------------- */
  async boot() {
    // Algunos lectores de archivos abren la página pero no dejan guardar: mejor avisar que perder datos
    try { localStorage.setItem('db_prueba', '1'); localStorage.removeItem('db_prueba'); }
    catch (_) {
      $('#gate').innerHTML = '<div class="gate"><div class="gate-card card"><div class="gate-logo">⚠️</div><h1>Aquí no se puede guardar</h1><p>Este programa no deja guardar datos. Ábrelo con <b>Chrome, Edge, Firefox o Safari</b>, y no en una ventana privada.</p></div></div>';
      return;
    }
    Theme.init();
    try {
      if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
    } catch (_) { /* sin modo sin conexión */ }
    $('#sheet .sheet-backdrop').onclick = () => { if (!Sheet.modal) Sheet.close(); };
    $$('.bottomnav button[data-view], .topnav button').forEach(b => b.onclick = () => this.show(b.dataset.view));
    $('#nav-more').onclick = () => Sheet.open(`
      <h3 class="sheet-title">Más secciones</h3>
      <div class="more-grid">
        <button class="more-btn" data-v="leche"><span>🥛</span>Banco de leche</button>
        <button class="more-btn" data-v="permisos"><span>🗓️</span>Permisos</button>
        <button class="more-btn" data-v="regalos"><span>🎁</span>Regalos</button>
      </div>`, { onOpen: body => $$('[data-v]', body).forEach(b => b.onclick = () => { Sheet.close(); this.show(b.dataset.v); }) });
    // Al cruzar el tamaño PC/móvil se repinta con la distribución adecuada
    let wasDesk = this.isDesktop();
    window.addEventListener('resize', () => {
      clearTimeout(this._rz);
      this._rz = setTimeout(() => { const d = this.isDesktop(); if (d !== wasDesk) { wasDesk = d; this.show(this.view); } else if (this.view === 'graficas') this.render(); }, 250);
    });
    $('#child-btn').onclick = () => Children.picker();
    $('#settings-btn').onclick = () => Settings.open();
    $('#sync-pill').onclick = () => { Store.syncAll(); Settings.open(); };
    setInterval(() => RegistroView.tick(), 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') RegistroView.tick(); });

    this.cfg = JSON.parse(localStorage.getItem(LS.cfg) || 'null');
    if (!this.cfg) return Gate.welcome();
    return this.start({ user: this.cfg.user });
  },

  async start(params) {
    Store.init(params);
    if (!this._listening) {
      this._listening = true;
      Store.on('change', () => { this.refreshChild(); this.softRender(); });
      Store.on('status', () => this.renderSync());
    }
    $('#gate').classList.add('hidden');
    $('#app').classList.remove('hidden');
    this.renderSync();
    await Store.ensureLoaded('ninos.json', 'ninos');
    const kids = Children.list();
    if (!kids.length) { this.render(); return Children.form(null, true); }
    const saved = localStorage.getItem(LS.child);
    await this.openChild(kids.some(k => k.id === saved) ? saved : kids[0].id);
    Store.syncAll();
  },

  async openChild(id) {
    this.childId = id;
    localStorage.setItem(LS.child, id);
    this.refreshChild();
    const docs = [[Ctl.path(), 'control'], [Perm.path(), 'permisos'], [Gifts.path(), 'regalos'], [Health.path(), 'salud']];
    for (const [p, t] of docs) Store.open(p, t);
    RegistroView.entryDate = null; RegistroView.qMl = null;
    this.show(this.view);
    await Promise.all(docs.map(([p, t]) => Store.ensureLoaded(p, t)));
    Perm.ensureMeta();
    // Mantiene el "project" del histórico al día (compatibilidad con el formato antiguo)
    const pr = Ctl.data().project;
    if (pr.babyName !== this.child.name || pr.birthDate !== this.child.birthDate) {
      Store.update(Ctl.path(), d => { d.project = { ...d.project, babyName: this.child.name, birthDate: this.child.birthDate, updatedAt: new Date().toISOString() }; });
    }
    ChartsView.from = null;
    this.render();
  },

  refreshChild() {
    this.child = Children.list().find(c => c.id === this.childId) || this.child;
  },

  /* ---------------- Navegación ---------------- */
  isDesktop() { return window.matchMedia('(min-width: 1024px)').matches; },
  show(view) {
    if (view === 'registro' && this.isDesktop()) view = 'dia'; // en PC, «Apuntar» va al lado de «El día»
    if (!this.isDesktop()) { const s = $('#apuntar-slot'); if (s) s.remove(); } else $('#view-registro').innerHTML = '';
    this.view = view;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.bottomnav button, .topnav button').forEach(b => b.classList.toggle('on', b.dataset.view === view));
    // En móvil, Banco de leche / Permisos / Regalos van dentro de "Más"
    const more = $('#nav-more');
    const MORE = { leche: ['🥛', 'Leche'], permisos: ['🗓️', 'Permisos'], regalos: ['🎁', 'Regalos'] };
    more.classList.toggle('on', !!MORE[view]);
    more.innerHTML = MORE[view] ? `<span>${MORE[view][0]}</span>${MORE[view][1]}` : '<span>☰</span>Más';
    window.scrollTo(0, 0);
    this.render();
  },
  setDate(iso) {
    this.selDate = iso;
    CalendarView.month = iso.slice(0, 7);
    this.render();
  },

  /** Repinta sin molestar: si se está escribiendo en la pantalla, espera a que se termine */
  softRender() {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('main')) {
      if (!this._wait) { this._wait = true; a.addEventListener('blur', () => { this._wait = false; setTimeout(() => this.softRender(), 250); }, { once: true }); }
      return;
    }
    this.render();
  },

  render() {
    this.renderHeader();
    if (!this.child || !Store.get(Ctl.path())) return;
    const views = { registro: RegistroView, dia: DiaView, graficas: ChartsView, salud: SaludView, leche: LecheView, permisos: Perm, regalos: Gifts };
    try { views[this.view].render(); } catch (e) { console.error(e); toast('Error al pintar: ' + e.message, { tone: 'err' }); }
  },

  renderHeader() {
    const c = this.child;
    $('#child-name').textContent = c ? c.name : APP.short;
    $('#child-age').textContent = c ? `${babyAge(c.birthDate)} · nac. ${fmtDateES(c.birthDate)}` : 'Añade un niño para empezar';
    $('#child-avatar').textContent = c && c.emoji ? c.emoji : '👶';
  },

  renderSync() {
    const dot = $('#sync-dot'), txt = $('#sync-text');
    const s = Store.status;
    dot.className = 'dot ' + (s === 'idle' ? '' : s);
    txt.textContent = s === 'error' ? '⚠️ Ver aviso' : 'Guardado aquí';
  }
};

/* ==========================================================================
   Pantallas de acceso
   ========================================================================== */
const Gate = {
  show(html, bind) {
    $('#app').classList.add('hidden');
    const g = $('#gate');
    g.classList.remove('hidden');
    g.innerHTML = `<div class="gate"><div class="gate-card card">${html}</div></div>`;
    if (bind) bind(g);
  },

  welcome() {
    const opt = (id, icon, title, text) => `<button class="gate-opt" id="${id}"><span>${icon}</span><div><b>${title}</b><small>${text}</small></div></button>`;
    const phone = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
    this.show(`
      <div class="gate-logo">👶</div>
      <h1>${esc(APP.name)}</h1>
      <p class="center muted small">Apunta tomas, pañales, sueño, peso y más.</p>
      ${APP.file && phone ? '<div class="gate-note"><b>⚠️ Este archivo es para ordenador.</b> En un móvil podrías perder lo que apuntes. Pide el enlace de la versión para móvil.</div>' : ''}
      ${opt('o-local', '📝', 'Empezar', 'Sin cuentas y gratis. Todo se queda en este dispositivo.')}
      ${opt('o-copy', '♻️', 'Recuperar una copia', 'Tienes un archivo .json descargado de la app.')}
      ${APP.file ? '' : '<a class="btn btn-block mt" href="guia.html" style="text-align:center;text-decoration:none;color:inherit">📖 Guía rápida</a>'}
      <div class="gate-note"><b>🩺 No es un producto médico.</b> Sirve para apuntar y orientarse. No detecta problemas de salud ni sustituye al pediatra.</div>
      <p class="tiny muted center" style="margin:14px 0 0">🔒 Esta app no envía a ningún sitio lo que apuntas.</p>`,
    g => {
      $('#o-local', g).onclick = () => this.local();
      $('#o-copy', g).onclick = () => this.local(true);
    });
  },
  back: '<button class="btn btn-ghost btn-sm" id="g-back">◀ Volver</button>',

  local(copy) {
    this.show(`${this.back}
      <div class="gate-logo">${copy ? '♻️' : '📝'}</div>
      <h1>${copy ? 'Recuperar una copia' : 'Antes de empezar'}</h1>
      <label class="lbl">Tu nombre</label>
      <input class="input" id="w-user" placeholder="Ej. Papá">
      ${copy ? '<label class="lbl">Archivo de la copia (.json)</label><input class="input" type="file" accept=".json,application/json" id="w-file">' : ''}
      <div class="gate-note"><b>Importante para no perder nada:</b>
        <ul>${APP.file ? '<li><b>Guarda este archivo en una carpeta fija</b> y ábrelo siempre con el mismo navegador. Lo que apuntas se queda en ese navegador, no dentro del archivo.</li><li>No uses una ventana privada o de incógnito: se borraría al cerrarla.</li>' : '<li><b>En el móvil, añádela primero a la pantalla de inicio y ábrela desde el icono.</b> En iPhone, lo que apuntes en el navegador no pasa al icono y puede borrarse tras unos días sin abrirla.</li>'}
        <li><b>Descarga una copia cada semana</b> en ⚙️ Ajustes. La app te lo recordará.</li>
        <li>Si pierdes el dispositivo o borras los datos del navegador, sin copia no se pueden recuperar.</li></ul></div>
      <button class="btn btn-primary btn-block mt" id="w-local">Empezar</button>
      <p class="tiny muted center">Puedes pasar tus datos a otro dispositivo con una copia.</p>`,
    g => {
      $('#g-back', g).onclick = () => this.welcome();
      $('#w-local', g).onclick = async () => {
        const user = $('#w-user', g).value.trim() || 'Yo';
        if (copy) {
          const f = $('#w-file', g).files[0];
          if (!f) return toast('Elige el archivo de la copia', { tone: 'warn' });
          let raw;
          try { raw = JSON.parse(await f.text()); } catch (_) { raw = null; }
          if (!raw || !raw.nino || !raw.control) return toast('Ese archivo no es una copia completa de la app', { tone: 'err', ms: 5000 });
          try { Backup.seedLocal(raw); } catch (_) { return toast('No cabe la copia en este navegador', { tone: 'err', ms: 6000 }); }
        }
        const cfg = { mode: 'local', user };
        localStorage.setItem(LS.cfg, JSON.stringify(cfg));
        App.cfg = cfg;
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { /* opcional */ }
        App.start({ user });
      };
    });
  }
};

/* ==========================================================================
   Niños
   ========================================================================== */
const Children = {
  list() { const d = Store.get('ninos.json'); return d ? d.children.filter(c => !c.deleted) : []; },

  picker() {
    const kids = this.list();
    Sheet.open(`
      <h3 class="sheet-title">👶 Niños</h3>
      <div class="timeline">${kids.map(k => `
        <button class="tl-item" data-kid="${esc(k.id)}">
          <div class="avatar" style="width:36px;height:36px;font-size:19px">${esc(k.emoji || '👶')}</div>
          <div class="tl-main"><div class="tl-title">${esc(k.name)} ${k.id === App.childId ? '✓' : ''}</div><div class="tl-sub">${esc(babyAge(k.birthDate))} · ${fmtDateES(k.birthDate)}</div></div>
        </button>`).join('')}</div>
      <div class="row-end">
        ${App.child ? '<button class="btn" id="k-edit">✏️ Editar actual</button>' : ''}
        <button class="btn btn-primary" id="k-add">＋ Añadir niño</button>
      </div>`, {
      onOpen: body => {
        $$('[data-kid]', body).forEach(b => b.onclick = () => { Sheet.close(); App.openChild(b.dataset.kid); });
        $('#k-add', body).onclick = () => this.form(null);
        const e = $('#k-edit', body); if (e) e.onclick = () => this.form(App.child);
      }
    });
  },

  form(child, first = false) {
    const prev = App.child || {};
    const c = child || { name: '', birthDate: isoDate(), padreName: prev.padreName || App.cfg && App.cfg.user || '', madreName: prev.madreName || '', emoji: '👶' };
    Sheet.open(`
      <h3 class="sheet-title">${child ? 'Editar niño' : first ? '¡Bienvenidos! Datos del bebé' : 'Añadir niño'}</h3>
      ${first ? '<p class="small muted">Si aún no ha nacido, pon la fecha prevista: podrás cambiarla después.</p>' : ''}
      <label class="lbl">Nombre</label><input class="input" id="k-name" value="${esc(c.name)}" placeholder="Nombre del bebé">
      <label class="lbl">Fecha de nacimiento</label><input class="input" type="date" id="k-birth" value="${esc(c.birthDate)}">
      <label class="lbl">Semanas de gestación (solo si nació antes de la 37)</label><input class="input" type="number" inputmode="numeric" min="22" max="42" id="k-gest" value="${esc(c.gestWeeks || '')}" placeholder="Vacío si nació a término">
      <label class="lbl">Sexo (para los percentiles OMS)</label>
      ${EntryForm.seg('ksex', [['M', '👦 Niño'], ['F', '👧 Niña']], c.sex || '')}
      <div class="grid2">
        <div><label class="lbl">Papá</label><input class="input" id="k-p" value="${esc(c.padreName || '')}"></div>
        <div><label class="lbl">Mamá</label><input class="input" id="k-m" value="${esc(c.madreName || '')}"></div>
      </div>
      <label class="lbl">Icono</label>
      <div class="row-wrap" id="k-emoji">${['👶', '🧒', '👦', '👧', '🐣', '🦁', '🐻', '🌟'].map(e => `<button class="chip ${e === (c.emoji || '👶') ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      <div class="row-end">
        ${first ? '' : '<button class="btn" id="k-x">Cancelar</button>'}
        <button class="btn btn-primary" id="k-ok">Guardar</button>
      </div>`, {
      modal: first,
      onOpen: body => {
        let emoji = c.emoji || '👶';
        let sex = c.sex || '';
        $$('[data-seg="ksex"] button', body).forEach(b => b.onclick = () => { sex = b.dataset.val; $$('[data-seg="ksex"] button', body).forEach(x => x.classList.toggle('on', x === b)); });
        $$('[data-e]', body).forEach(b => b.onclick = () => { emoji = b.dataset.e; $$('[data-e]', body).forEach(x => x.classList.toggle('on', x === b)); });
        const x = $('#k-x', body); if (x) x.onclick = () => Sheet.close();
        $('#k-ok', body).onclick = async () => {
          const name = $('#k-name', body).value.trim(), birthDate = $('#k-birth', body).value;
          if (!name || !birthDate) return toast('Nombre y fecha son obligatorios', { tone: 'warn' });
          const gw = Number($('#k-gest', body).value) || 0;
          if (gw && (gw < 22 || gw > 42)) return toast('Semanas de gestación: entre 22 y 42', { tone: 'warn' });
          const fields = { name, birthDate, sex, gestWeeks: gw || '', padreName: $('#k-p', body).value.trim() || 'Papá', madreName: $('#k-m', body).value.trim() || 'Mamá', emoji };
          let id = child && child.id;
          Store.update('ninos.json', d => {
            if (id) Object.assign(d.children.find(k => k.id === id), fields, { updatedAt: Date.now() });
            else {
              id = slug(name) + '-' + birthDate.slice(0, 4) + '-' + Math.random().toString(36).slice(2, 6);
              d.children.push({ id, ...fields, createdAt: new Date().toISOString(), updatedAt: Date.now() });
            }
          });
          Sheet.close();
          if (child && Store.get(Perm.path())) {
            Store.update(Perm.path(), d => { d.babyName = name; d.birthDate = birthDate; d.padreName = fields.padreName; d.madreName = fields.madreName; d.metaUpdatedAt = Date.now(); });
          }
          await App.openChild(id);
          toast(child ? 'Datos guardados' : `👶 ${name} añadido`);
        };
      }
    });
  }
};

/* ==========================================================================
   Ajustes
   ========================================================================== */
const Settings = {
  open() {
    const cfg = App.cfg || {};
    Sheet.open(`
      <h3 class="sheet-title">⚙️ Ajustes</h3>
      <div class="card">
        <h3 class="card-title">Dónde están tus datos</h3>
        <p class="small" style="margin-top:0">🔒 <b>Solo en este navegador y en este dispositivo.</b> Última copia: <b>${Backup.lastText()}</b>.</p>
        <label class="lbl">Tu nombre</label>
        <div class="row"><input class="input" id="s-user" value="${esc(Store.user)}"><button class="btn btn-sm" id="s-user-ok">Guardar</button></div>
      </div>
      <div class="card">
        <h3 class="card-title">Datos de ${esc(App.child ? App.child.name : '')}</h3>
        <div class="row-wrap">
          <button class="btn btn-sm btn-primary" id="s-export">⬇️ Descargar copia (.json)</button>
          <label class="btn btn-sm">♻️ Restaurar copia<input type="file" accept=".json,application/json" id="s-imp" class="hidden"></label>
        </div>
        <p class="tiny muted">Restaurar junta la copia con lo que ya hay: añade lo que falte y no borra nada.</p>
      </div>
      <div class="card">
        <h3 class="card-title">Apariencia</h3>
        ${EntryForm.seg('theme', [['auto', 'Automático'], ['light', '☀️ Claro'], ['dark', '🌙 Oscuro']], localStorage.getItem(LS.theme) || 'auto')}
        <div class="row-wrap mt">
          <button class="btn btn-sm" id="s-reload">↻ Recargar app</button>
          <button class="btn btn-sm btn-danger" id="s-logout">🗑️ Borrar todo</button>
        </div>
      </div>
      <div class="row-end"><button class="btn btn-primary" id="s-close">Cerrar</button></div>`, {
      onOpen: body => {
        $('#s-close', body).onclick = () => Sheet.close();
        const on = (id, fn) => { const el = $('#' + id, body); if (el) el.onclick = fn; };
        on('s-user-ok', () => {
          const u = $('#s-user', body).value.trim(); if (!u) return;
          Store.user = u; App.cfg.user = u; localStorage.setItem(LS.cfg, JSON.stringify(App.cfg)); toast('Nombre guardado');
        });
        on('s-export', () => this.exportAll());
        on('s-reload', () => location.reload());
        on('s-logout', async () => {
          if (!(await confirmSheet('Borrar todo', 'SE BORRARÁN TODOS LOS DATOS de este dispositivo y no se podrán recuperar. Descarga antes una copia.', 'Borrar todo', true))) return;
          Object.keys(localStorage).filter(k => k.startsWith(APP.id + '_')).forEach(k => localStorage.removeItem(k));
          try { await caches.delete(APP.id + '-fotos'); } catch (_) { /* sin caché */ }
          location.reload();
        });
        $$('[data-seg="theme"] button', body).forEach(b => b.onclick = () => {
          $$('[data-seg="theme"] button', body).forEach(x => x.classList.toggle('on', x === b));
          Theme.set(b.dataset.val);
        });
        $('#s-imp', body).onchange = ev => this.importFile(ev);
      }
    });
  },

  async importFile(ev) {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f || !App.child) return;
    let raw;
    try { raw = JSON.parse(await f.text()); } catch (_) { return toast('El archivo no es un JSON válido', { tone: 'err' }); }
    const now = Date.now();
    if (raw && raw.nino && raw.control) return Backup.restore(raw);
    if (!raw || (!Array.isArray(raw.entries) && !raw.cells)) return toast('Ese archivo no es una copia de la app', { tone: 'err' });
    if (Array.isArray(raw.entries)) {
      const inc = DOC_TYPES.control.normalize(raw).entries;
      let added = 0;
      Store.update(Ctl.path(), d => {
        const have = new Set(d.entries.map(e => e.id));
        for (const e of inc) {
          if (!e.id || have.has(e.id)) continue;
          d.entries.push({ ...e, updatedAt: now, by: e.by || 'importado' });
          added++;
        }
      });
      const bd = raw.project && raw.project.birthDate;
      toast(`✅ ${added} registros importados${inc.length - added ? ` (${inc.length - added} ya estaban)` : ''}`, { ms: 5000 });
      if (bd && bd !== App.child.birthDate) toast(`Ojo: el archivo indica nacimiento ${fmtDateES(bd)}`, { tone: 'warn', ms: 6000 });
    } else {
      const plan = DOC_TYPES.permisos.normalize(raw);
      Object.values(plan.cells).forEach(c => { c.u = now; });
      plan.metaUpdatedAt = now;
      Store.update(Perm.path(), d => {
        Object.assign(d, plan, { cells: { ...d.cells, ...plan.cells } });
        Object.values(d.cells).forEach(c => { c.u = now; });
      });
      toast(`✅ Plan de permisos importado (${Object.keys(plan.cells).length} días)`, { ms: 5000 });
    }
    Sheet.close();
    App.render();
  },

  async exportAll() {
    const c = App.child;
    const out = {
      exportado: new Date().toISOString(),
      nino: c,
      control: Store.get(Ctl.path()),
      permisos: Store.get(Perm.path()),
      regalos: Store.get(Gifts.path()),
      salud: Store.get(Health.path()),
      fotos: await Backup.photos()
    };
    localStorage.setItem(LS.copy, String(Date.now()));
    download(`${slug(APP.short)}_${slug(c.name)}_${isoDate()}.json`, JSON.stringify(out, null, 1));
  }
};

/* ==========================================================================
   Copias: descargar, restaurar y pasar de «solo este móvil» a compartida
   ========================================================================== */
const Backup = {
  KINDS: ['control', 'permisos', 'regalos', 'salud'],
  last() { return Number(localStorage.getItem(LS.copy)) || 0; },
  lastText() {
    if (!this.last()) return 'ninguna todavía';
    const d = daysBetween(isoDate(new Date(this.last())), isoDate());
    return d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
  },
  /** En «solo este móvil»: avisa si hay datos y lleva 7 días o más sin copia */
  due() {
    if (Store.scope !== 'local' || Ctl.all().length < 15) return false;
    return Date.now() - this.last() > 7 * 86400000;
  },

  /** Fotos de los regalos, para que la copia esté completa */
  async photos() {
    const out = {};
    for (const g of Gifts.all()) for (const p of [g.photo, g.ticket]) {
      if (!p) continue;
      try {
        const pend = localStorage.getItem(Store.blobKey(p));
        if (pend) { out[p] = pend; continue; }
        const r = await Store.backend.get(p);
        if (r) out[p] = 'data:image/jpeg;base64,' + bytesToB64(r.bytes);
      } catch (_) { toast('⚠️ Alguna foto no se ha podido incluir en la copia', { tone: 'warn' }); return out; }
    }
    return out;
  },

  /** Deja una copia lista para arrancar en un móvil vacío */
  seedLocal(raw) {
    const put = (p, data) => localStorage.setItem(`${APP.id}_doc:local:${p}`, JSON.stringify({ data, dirty: true }));
    put('ninos.json', { version: 1, children: [raw.nino] });
    for (const k of this.KINDS) put(`ninos/${raw.nino.id}/${k}.json`, DOC_TYPES[k].normalize(raw[k]));
    for (const [p, url] of Object.entries(raw.fotos || {})) if (/^data:image\//.test(url)) localStorage.setItem(`${APP.id}_localrepo:${p}`, url.split(',')[1]);
    localStorage.setItem(LS.child, raw.nino.id);
  },

  /** Junta una copia con lo que ya hay: gana lo más reciente y no se borra nada */
  async restore(raw) {
    const kid = raw.nino, known = Children.list().find(k => k.id === kid.id);
    const n = (raw.control.entries || []).filter(e => !e.deleted).length;
    if (!(await confirmSheet('Restaurar copia', `Copia de ${kid.name} con ${n} registros. ${known ? 'Se junta con lo que ya hay' : 'Se añade como otro niño'}; no se borra nada.`, 'Restaurar'))) return;
    if (!known) Store.update('ninos.json', d => {
      const old = d.children.find(k => k.id === kid.id);
      if (old) Object.assign(old, kid, { deleted: false, updatedAt: Date.now() }); else d.children.push(kid);
    });
    let before = 0;
    for (const k of this.KINDS) {
      const path = `ninos/${kid.id}/${k}.json`;
      await Store.ensureLoaded(path, k);
      if (k === 'control') before = Store.get(path).entries.filter(e => !e.deleted).length;
      const merged = DOC_TYPES[k].merge(Store.get(path), DOC_TYPES[k].normalize(raw[k]));
      Store.update(path, d => { Object.keys(d).forEach(x => delete d[x]); Object.assign(d, merged); });
    }
    const gifts = JSON.stringify(Store.get(`ninos/${kid.id}/regalos.json`));
    for (const [p, url] of Object.entries(raw.fotos || {})) if (/^data:image\//.test(url) && gifts.includes(p)) Store.putBlob(p, url);
    await App.openChild(kid.id);
    toast(`✅ Copia restaurada: ${Ctl.all().length - before} registros añadidos, ${Ctl.all().length} en total`, { ms: 6000 });
  }
};

/* ==========================================================================
   Tema claro / oscuro
   ========================================================================== */
const Theme = {
  init() {
    this.apply();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.apply());
  },
  set(v) { localStorage.setItem(LS.theme, v); this.apply(); },
  apply() {
    const v = localStorage.getItem(LS.theme) || 'auto';
    const dark = v === 'dark' || (v === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#0e141d' : '#f7f5f1';
  }
};

window.addEventListener('DOMContentLoaded', () => App.boot());
