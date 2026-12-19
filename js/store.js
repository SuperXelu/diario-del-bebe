'use strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- Tipos de documento: vacío, normalizar y fusionar ---------------- */
function sortRecords(list, keyFn) {
  return list.sort((a, b) => {
    const ka = keyFn(a), kb = keyFn(b);
    return ka < kb ? -1 : ka > kb ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}
/** Fusión "el último cambio gana" por id. Los borrados son marcas (deleted:true). */
function mergeRecords(local = [], remote = []) {
  const map = new Map();
  for (const r of remote) map.set(r.id, r);
  for (const l of local) {
    const r = map.get(l.id);
    if (!r || (l.updatedAt || 0) > (r.updatedAt || 0)) map.set(l.id, l);
  }
  return Array.from(map.values());
}

const DOC_TYPES = {
  ninos: {
    empty: () => ({ version: 1, children: [] }),
    normalize(d) {
      return { version: 1, children: Array.isArray(d && d.children) ? d.children : [] };
    },
    merge(l, r) {
      return { version: 1, children: sortRecords(mergeRecords(l.children, r.children), c => c.createdAt || '') };
    }
  },

  control: {
    empty: () => ({ version: 2, project: {}, entries: [] }),
    normalize(d) {
      d = d || {};
      return {
        version: 2,
        project: d.project || {},
        entries: (Array.isArray(d.entries) ? d.entries : []).map(e => ({ ...e, note: e.note || '' }))
      };
    },
    merge(l, r) {
      const project = (l.project.updatedAt || '') >= (r.project.updatedAt || '') ? l.project : r.project;
      return {
        version: 2,
        project,
        entries: sortRecords(mergeRecords(l.entries, r.entries), e => (e.date || '') + ' ' + (e.time || ''))
      };
    }
  },

  permisos: {
    empty: () => ({
      version: 2, babyName: '', birthDate: '', endDate: '', padreName: 'Papá', madreName: 'Mamá',
      metaUpdatedAt: 0,
      config: {
        padre: { lactanciaDays: 30, lactanciaMode: 'naturales', vacacionesPrev: 0, vacacionesCurr: 22 },
        madre: { lactanciaDays: 30, lactanciaMode: 'naturales', vacacionesPrev: 0, vacacionesCurr: 22 }
      },
      cells: {}
    }),
    normalize(d) {
      const base = DOC_TYPES.permisos.empty();
      if (!d) return base;
      for (const k of ['babyName', 'birthDate', 'endDate', 'padreName', 'madreName']) if (d[k]) base[k] = d[k];
      base.metaUpdatedAt = d.metaUpdatedAt || 0;
      if (d.config) for (const p of ['padre', 'madre']) if (d.config[p]) Object.assign(base.config[p], d.config[p]);
      if (d.cells) {
        for (const [iso, c] of Object.entries(d.cells)) {
          if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
          base.cells[iso] = {
            festivo: !!c.festivo,
            padre: c.padre && c.padre.type ? { type: c.padre.type, groupId: c.padre.groupId || null } : null,
            madre: c.madre && c.madre.type ? { type: c.madre.type, groupId: c.madre.groupId || null } : null,
            u: c.u || 0
          };
        }
      }
      return base;
    },
    merge(l, r) {
      const meta = (l.metaUpdatedAt || 0) >= (r.metaUpdatedAt || 0) ? l : r;
      const out = {
        version: 2,
        babyName: meta.babyName, birthDate: meta.birthDate, endDate: meta.endDate,
        padreName: meta.padreName, madreName: meta.madreName,
        metaUpdatedAt: meta.metaUpdatedAt || 0,
        config: JSON.parse(JSON.stringify(meta.config)),
        cells: {}
      };
      const keys = new Set([...Object.keys(l.cells), ...Object.keys(r.cells)]);
      Array.from(keys).sort().forEach(k => {
        const a = l.cells[k], b = r.cells[k];
        out.cells[k] = !b ? a : !a ? b : ((a.u || 0) > (b.u || 0) ? a : b);
      });
      return out;
    }
  },

  salud: {
    empty: () => ({ version: 1, meds: [], vaccines: [], visits: [] }),
    normalize(d) {
      d = d || {};
      return {
        version: 1,
        meds: Array.isArray(d.meds) ? d.meds : [],
        vaccines: Array.isArray(d.vaccines) ? d.vaccines : [],
        visits: Array.isArray(d.visits) ? d.visits : []
      };
    },
    merge(l, r) {
      return {
        version: 1,
        meds: sortRecords(mergeRecords(l.meds, r.meds), m => m.createdAt || ''),
        vaccines: sortRecords(mergeRecords(l.vaccines, r.vaccines), v => (v.dueDate || '') + (v.name || '')),
        visits: sortRecords(mergeRecords(l.visits, r.visits), v => (v.date || '') + ' ' + (v.time || ''))
      };
    }
  },

  regalos: {
    empty: () => ({ version: 1, gifts: [] }),
    normalize(d) { return { version: 1, gifts: Array.isArray(d && d.gifts) ? d.gifts : [] }; },
    merge(l, r) {
      return { version: 1, gifts: sortRecords(mergeRecords(l.gifts, r.gifts), g => (g.date || '') + (g.createdAt || '')) };
    }
  }
};

/* ---------------- Fotos y documentos, en este navegador ---------------- */
class LocalBackend {
  key(path) { return APP.id + '_localrepo:' + path; }
  async get(path) { const v = localStorage.getItem(this.key(path)); return v == null ? null : { bytes: b64ToBytes(v) }; }
  async put(path, bytes) { localStorage.setItem(this.key(path), bytesToB64(bytes)); }
  async del(path) { localStorage.removeItem(this.key(path)); }
}

/* ---------------- Store ---------------- */
const Store = {
  backend: null,
  scope: '',
  user: '',
  docs: {},            // path -> { type, data, rev, dirty }
  status: 'idle',      // idle | syncing | ok | offline | error
  lastSync: null,
  lastError: '',
  listeners: { change: [], status: [] },
  _timer: null,
  _syncing: null,
  blobUrls: {},

  on(evt, fn) { this.listeners[evt].push(fn); },
  emit(evt, arg) { this.listeners[evt].forEach(fn => { try { fn(arg); } catch (e) { console.error(e); } }); },
  setStatus(s, err = '') {
    this.status = s; this.lastError = err;
    if (s === 'ok') this.lastSync = new Date();
    this.emit('status', s);
  },

  init({ user }) {
    this.backend = new LocalBackend();
    this.scope = 'local';
    this.user = user || '';
    this.docs = {};
    if (!this._polling) {
      this._polling = true;
      setInterval(() => { if (document.visibilityState === 'visible') this.syncAll(); }, 45000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.syncAll(); });
      window.addEventListener('pageshow', e => { if (e.persisted) this.syncAll(); });
      window.addEventListener('online', () => this.syncAll());
      // Otra pestaña de este navegador ha apuntado algo: se junta con lo que hay aquí
      window.addEventListener('storage', e => {
        if (this.scope !== 'local' || !e.key) return;
        const path = Object.keys(this.docs).find(p => this.lsKey(p) === e.key);
        if (path && this.pull(path)) this.emit('change', path);
      });
    }
  },

  lsKey(path) { return `${APP.id}_doc:${this.scope}:${path}`; },

  /** Abre (o crea) un documento. Devuelve sus datos locales al instante. */
  open(path, type) {
    if (this.docs[path]) return this.docs[path].data;
    const T = DOC_TYPES[type];
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.lsKey(path)) || 'null'); } catch (_) { saved = null; }
    this.docs[path] = {
      type,
      data: saved ? T.normalize(saved.data) : T.empty(),
      dirty: saved ? !!saved.dirty : false,
      rev: 0,
      loaded: !!saved
    };
    return this.docs[path].data;
  },
  get(path) { return this.docs[path] && this.docs[path].data; },

  /** Modo local: recoge lo que otra pestaña haya guardado, para no pisarlo */
  pull(path) {
    const d = this.docs[path];
    if (this.scope !== 'local' || !d) return false;
    const raw = localStorage.getItem(this.lsKey(path));
    if (!raw || raw === d.last) return false;
    const T = DOC_TYPES[d.type];
    try { d.data = T.merge(d.data, T.normalize(JSON.parse(raw).data)); } catch (_) { return false; }
    d.last = raw; d.loaded = true;
    return true;
  },

  persist(path) {
    const d = this.docs[path];
    try {
      const raw = JSON.stringify({ data: d.data, dirty: d.dirty });
      localStorage.setItem(this.lsKey(path), raw);
      d.last = raw;
    } catch (e) {
      console.error('No se pudo guardar en el móvil', e);
      toast('⚠️ No queda sitio en el navegador: lo último no se ha guardado. Descarga una copia en ⚙️ Ajustes', { tone: 'err', ms: 8000 });
    }
  },

  /** Modifica un documento: fn(data) muta los datos. Se guarda y se programa la subida. */
  update(path, fn) {
    const d = this.docs[path];
    this.pull(path);
    fn(d.data);
    d.rev++;
    d.dirty = true;
    this.persist(path);
    this.scheduleSync();
  },

  scheduleSync(ms = 1200) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.syncAll(), ms);
  },

  async syncAll() {
    if (!this.backend) return;
    if (this._syncing) { this._again = true; return this._syncing; }
    this._syncing = (async () => {
      this.setStatus('syncing');
      try {
        for (const path of Object.keys(this.docs)) await this.syncDoc(path);
        await this.flushBlobs();
        this.setStatus('ok');
      } catch (e) {
        console.warn('Sync', e);
        if (e.network) this.setStatus('offline', `${e.message}: lo apuntado se guarda aquí y se subirá solo`);
        else this.setStatus('error', e.message);
      } finally {
        this._syncing = null;
        if (this._again) { this._again = false; this.scheduleSync(500); }
      }
    })();
    return this._syncing;
  },

  async syncDoc(path) {
    const d = this.docs[path];
    const T = DOC_TYPES[d.type];
    // Modo «solo en este móvil»: el documento ya está guardado; no hace falta una segunda copia
    if (this.scope === 'local' && d.loaded) { const other = this.pull(path); if (other || d.dirty) { d.dirty = false; this.persist(path); } if (other) this.emit('change', path); return; }
    for (let attempt = 0; attempt < 5; attempt++) {
      const rev0 = d.rev;
      const localSnap = d.data;
      const remote = await this.backend.get(path);
      let remoteData = null, merged;
      if (remote) {
        try { remoteData = T.normalize(JSON.parse(bytesToText(remote.bytes))); }
        catch (e) { throw new Error(`El archivo ${path} del repositorio no es JSON válido`); }
        merged = T.merge(localSnap, remoteData);
      } else {
        merged = localSnap;
      }
      const mergedStr = JSON.stringify(merged);
      const needsUpload = !remote || mergedStr !== JSON.stringify(remoteData);
      if (needsUpload) {
        try {
          await this.backend.put(path, textToBytes(JSON.stringify(merged, null, 1)), remote && remote.sha,
            `${this.user || 'app'}: ${path}`);
        } catch (e) {
          if (e.conflict) { await sleep(800 * (attempt + 1)); continue; }
          throw e;
        }
      }
      const localChanged = JSON.stringify(localSnap) !== mergedStr;
      if (d.rev === rev0) {
        d.data = merged;
        d.dirty = false;
      } else {
        // El usuario ha tocado algo mientras sincronizábamos: se fusiona y se vuelve a subir luego
        d.data = T.merge(d.data, merged);
        this._again = true;
      }
      d.loaded = true;
      this.persist(path);
      if (localChanged) this.emit('change', path);
      return;
    }
    throw new Error('Demasiados conflictos seguidos, se reintentará');
  },

  /** Descarga un documento antes de mostrarlo (si nunca se ha cargado en este móvil) */
  async ensureLoaded(path, type) {
    this.open(path, type);
    const d = this.docs[path];
    if (d.loaded) return d.data;
    try { await this.syncDoc(path); } catch (e) { console.warn(e); }
    return d.data;
  },

  /* ---------------- Fotos (binarios) ---------------- */
  pendingKey() { return `${APP.id}_pending_blobs:${this.scope}`; },
  pendingList() { try { return JSON.parse(localStorage.getItem(this.pendingKey()) || '[]'); } catch (_) { return []; } },
  setPending(list) { localStorage.setItem(this.pendingKey(), JSON.stringify(list)); },
  blobKey(path) { return `${APP.id}_blob:${this.scope}:${path}`; },

  /** Las fotos no pueden quitar el sitio a lo apuntado: tope de 1,5 millones de caracteres */
  photoSpace() {
    return Object.keys(localStorage).filter(k => k.startsWith(APP.id + '_') && k.endsWith('.jpg')).reduce((s, k) => s + localStorage.getItem(k).length, 0);
  },
  putBlob(path, dataUrl) {
    if (this.photoSpace() + dataUrl.length > 1.5e6) return toast('⚠️ No queda sitio para más fotos: esta no se ha guardado. Borra alguna foto antigua', { tone: 'err', ms: 8000 });
    try {
      localStorage.setItem(this.blobKey(path), dataUrl);
    } catch (e) {
      toast('⚠️ No cabe la foto: no se ha guardado', { tone: 'err', ms: 8000 });
      this._mem = this._mem || {};
      this._mem[path] = dataUrl;
    }
    const list = this.pendingList();
    if (!list.includes(path)) list.push(path);
    this.setPending(list);
    this.scheduleSync(300);
  },

  async flushBlobs() {
    const list = this.pendingList();
    for (const path of list) {
      const dataUrl = localStorage.getItem(this.blobKey(path)) || (this._mem && this._mem[path]);
      if (!dataUrl) { this.setPending(this.pendingList().filter(p => p !== path)); continue; }
      const bytes = b64ToBytes(dataUrl.split(',')[1]);
      try {
        await this.backend.put(path, bytes, undefined, `${this.user || 'app'}: foto ${path}`);
      } catch (e) {
        if (!e.conflict) throw e; // conflicto = ya existe: se da por subida
      }
      await this.cachePut(path, bytes);
      localStorage.removeItem(this.blobKey(path));
      if (this._mem) delete this._mem[path];
      this.setPending(this.pendingList().filter(p => p !== path));
    }
  },

  async cachePut(path, bytes) {
    try {
      if (!('caches' in window)) return;
      const c = await caches.open(APP.id + '-fotos');
      await c.put(new Request('/__fotos/' + this.scope + '/' + path), new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } }));
    } catch (_) { /* sin caché */ }
  },

  /** URL mostrable de una foto (pendiente local, caché o descarga de GitHub) */
  async blobUrl(path) {
    if (!path) return null;
    const pending = localStorage.getItem(this.blobKey(path)) || (this._mem && this._mem[path]);
    if (pending) return pending;
    if (this.blobUrls[path]) return this.blobUrls[path];
    try {
      if ('caches' in window) {
        const c = await caches.open(APP.id + '-fotos');
        const hit = await c.match('/__fotos/' + this.scope + '/' + path);
        if (hit) return (this.blobUrls[path] = URL.createObjectURL(await hit.blob()));
      }
    } catch (_) { /* nada */ }
    const r = await this.backend.get(path);
    if (!r) return null;
    await this.cachePut(path, r.bytes);
    return (this.blobUrls[path] = URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' })));
  },

  async deleteBlob(path) {
    if (!path) return;
    localStorage.removeItem(this.blobKey(path));
    this.setPending(this.pendingList().filter(p => p !== path));
    try { await this.backend.del(path, `${this.user || 'app'}: borra ${path}`); } catch (e) { console.warn(e); }
  }
};
