#!/usr/bin/env node
/* Servidor de Toca y Paga
   - Sirve la página (index.html y vendor/) para que la cámara y WebAuthn funcionen con HTTPS.
   - Hace de puente hacia la API CoDi de pey. La API key vive SOLO aquí, nunca en la página.
   - Sin PEY_API_KEY arranca en modo simulado: no toca dinero ni llama a nadie.

   Variables de entorno (todas opcionales en modo simulado):
     PEY_API_KEY          clave de pey (activa el modo real, con dinero real)
     PEY_BANK_ACCOUNT_ID  cuenta de pey que recibe el pago (ULID)
     PEY_WEBHOOK_SECRET   secreto whsec_... del webhook, para verificar la firma
     TERMINAL_TOKEN       clave que debe mandar la terminal (obligatoria en modo real)
     MONTO_MAXIMO         tope por cobro en pesos (100 en modo real, 10000 en simulado)
     COBROS_DIA           tope de cobros reales por día entre todas las terminales (60)
     ALLOWED_ORIGIN       origen de la página si se sirve desde otro sitio (CORS)
     PORT                 puerto (8787)
     MOCK_PAGO_MS         en modo simulado, cuánto tarda en "aprobarse" el pago (4000)
     SERVIR_ESTATICO      pon 0 para no servir la página
     PEY_API_URL          URL base de pey (https://api.pey.mx), útil para pruebas */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPIRACION_S = 360;                       // mínimo que acepta pey para notificaciones push

export function configurar(env = process.env) {
  const real = !!env.PEY_API_KEY;
  const cfg = {
    real, apiKey: env.PEY_API_KEY || '', peyUrl: (env.PEY_API_URL || 'https://api.pey.mx').replace(/\/+$/, ''),
    cuenta: env.PEY_BANK_ACCOUNT_ID || '', secretoWebhook: env.PEY_WEBHOOK_SECRET || '', token: env.TERMINAL_TOKEN || '',
    origen: env.ALLOWED_ORIGIN || (real ? '' : '*'), montoMax: Number(env.MONTO_MAXIMO || (real ? 100 : 10000)),
    mockMs: Number(env.MOCK_PAGO_MS || 4000), puerto: Number(env.PORT || 8787), estatico: env.SERVIR_ESTATICO !== '0', raiz: RAIZ,
    cobrosDia: Number(env.COBROS_DIA || 60),    // tope global de cobros reales por día: si la clave de terminal se filtra, el daño es limitado
    sitio: /^https:\/\//.test(env.RENDER_EXTERNAL_URL || '') ? env.RENDER_EXTERNAL_URL.replace(/\/*$/, '/') : '',
    proxy: !!env.RENDER                        // Render define RENDER=true: la IP del visitante viene en x-forwarded-for
  };
  if (real && !cfg.token) throw new Error('Con PEY_API_KEY debes definir también TERMINAL_TOKEN: sin él cualquiera podría mandar cobros con tu cuenta.');
  return cfg;
}

/* Firma de webhooks: Standard Webhooks (https://www.standardwebhooks.com), como usa pey */
export function verificarWebhook(secreto, cabeceras, cuerpo, ahora = Date.now()) {
  const id = cabeceras['webhook-id'], ts = cabeceras['webhook-timestamp'], firmas = cabeceras['webhook-signature'];
  if (!id || !ts || !firmas) throw new Error('Faltan cabeceras de firma');
  if (!Number.isFinite(Number(ts)) || Math.abs(ahora / 1000 - Number(ts)) > 300) throw new Error('Marca de tiempo fuera de tolerancia');
  const llave = Buffer.from(secreto.startsWith('whsec_') ? secreto.slice(6) : secreto, 'base64');
  const esperada = createHmac('sha256', llave).update(`${id}.${ts}.${cuerpo}`).digest();
  for (const par of String(firmas).split(' ')) {
    const [version, valor] = par.split(',');
    if (version !== 'v1' || !valor) continue;
    const dada = Buffer.from(valor, 'base64');
    if (dada.length === esperada.length && timingSafeEqual(dada, esperada)) return true;
  }
  throw new Error('Firma inválida');
}

const TIPOS = { '.html':'text/html; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json',
                '.wasm':'application/wasm', '.task':'application/octet-stream', '.css':'text/css; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml', '.txt':'text/plain; charset=utf-8' };

const montoIgual = (a, b) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

/* Pey reporta el total; si hubiera propina o comisión al pagador, lo que pidió la terminal viene en amountBreakdown.base */
const montoBase = t => t.amountBreakdown?.base ?? t.amount;
/* Quién pagó, según su banco. La CLABE completa nunca sale del servidor: solo el banco y los últimos 4 dígitos. */
export function pagadorDe(t) {
  const m = (t && t.metadata) || {}, clabe = String(m.clabe || ''), ok = /^\d{18}$/.test(clabe);
  if (!ok && !m.bankCode && !m.trackingKey) return null;
  return { banco: m.bankCode ? String(m.bankCode).slice(-3) : ok ? clabe.slice(0, 3) : null, cuenta: ok ? clabe.slice(-4) : null, rastreo: m.trackingKey ? String(m.trackingKey).replace(/[^\w-]/g, '').slice(0, 40) : null };
}

export function crearServidor(cfg = configurar()) {
  const cobros = new Map();            // id -> { estado, monto, creado, expira, fuente }
  const webhooksVistos = new Set();
  const enCurso = new Map();           // folio + monto + celular -> respuesta: un doble toque o un reintento no crea otro cobro
  const visitas = new Map();           // ip -> marcas de tiempo
  const gz = new Map();

  const dia = { fecha: '', n: 0 };
  const sinCupo = () => { if (!cfg.real) return false; const f = new Date().toISOString().slice(0, 10); if (dia.fecha !== f) { dia.fecha = f; dia.n = 0; } return ++dia.n > cfg.cobrosDia; };
  const limpiar = () => { const corte = Date.now() - 3600e3; for (const [k, v] of cobros) if (v.creado < corte) cobros.delete(k); for (const [k, v] of enCurso) if (v.creado < corte) enCurso.delete(k); };
  const limite = (ip, max) => { const ahora = Date.now(), l = (visitas.get(ip) || []).filter(t => ahora - t < 60000); l.push(ahora); visitas.set(ip, l); return l.length <= max; };

  const cors = (req, res) => {
    const o = req.headers.origin;
    if (cfg.origen === '*') res.setHeader('Access-Control-Allow-Origin', '*');
    else if (cfg.origen && o === cfg.origen) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  };
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const leer = (req, max = 8192) => new Promise((ok, no) => {
    let n = 0; const trozos = [];
    req.on('data', t => { n += t.length; if (n > max) { no(new Error('Cuerpo demasiado grande')); req.destroy(); } else trozos.push(t); });
    req.on('end', () => ok(Buffer.concat(trozos).toString('utf8'))); req.on('error', no);
  });
  const autorizado = req => {
    if (!cfg.token) return true;
    const dado = Buffer.from((req.headers.authorization || '').replace(/^Bearer\s+/i, '')), real = Buffer.from(cfg.token);
    return dado.length === real.length && timingSafeEqual(dado, real);
  };

  async function pey(ruta, opciones = {}) {
    const r = await fetch(cfg.peyUrl + ruta, { ...opciones, headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: 'application/json', ...(opciones.body ? { 'Content-Type': 'application/json' } : {}) }, signal: AbortSignal.timeout(15000) });
    const texto = await r.text(); let datos; try { datos = JSON.parse(texto); } catch { datos = { message: texto.slice(0, 200) }; }
    return { ok: r.ok, status: r.status, datos };
  }

  function validar(b, conCelular = true) {
    const monto = Number(b.monto), centavos = Math.round(monto * 100);
    if (!(monto > 0) || monto > cfg.montoMax) return { error: `El monto debe ser mayor a $0 y de máximo $${cfg.montoMax} MXN.` };
    if (Math.abs(centavos - monto * 100) > 1e-6) return { error: 'El monto admite máximo 2 decimales.' };
    const celular = String(b.celular || '');
    if (conCelular && !/^\d{10}$/.test(celular)) return { error: 'El celular debe tener 10 dígitos.' };
    const concepto = String(b.concepto || 'Compra').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Compra';   // sin acentos: no todos los bancos los muestran igual
    const folio = String(b.folio || '').replace(/[^\w-]/g, '').slice(0, 20);
    const numRef = (folio.match(/\d+/g) || ['0']).join('').slice(-7) || '0';
    return { monto: centavos / 100, celular, concepto, folio, numRef };
  }

  /* Pey responde { error: { message } }; se muestra solo el motivo, recortado */
  const motivo = d => String((d && d.error && d.error.message) || (d && d.message) || (d && typeof d.error === 'string' && d.error) || 'datos inválidos').slice(0, 160);

  async function crearCobro(req, res) {
    let b; try { b = JSON.parse(await leer(req)); } catch { return json(res, 400, { error: 'El cuerpo debe ser JSON válido.' }); }
    const v = validar(b || {}); if (v.error) return json(res, 400, v);
    limpiar();
    const clave = v.folio ? [v.folio, v.monto, v.celular].join('|') : ''; let tarea = clave && enCurso.get(clave);
    if (!tarea) {
      tarea = { creado: Date.now(), promesa: nuevoCobro(v) };
      if (clave) { enCurso.set(clave, tarea); tarea.promesa.then(r => { if (r.codigo !== 200) enCurso.delete(clave); }); }
    }
    const r = await tarea.promesa; return json(res, r.codigo, r.cuerpo);
  }
  async function nuevoCobro(v) {
    const dar = (codigo, cuerpo) => ({ codigo, cuerpo });
    if (!cfg.real) {
      const id = 'SIM' + randomBytes(8).toString('hex').toUpperCase(), codiId = Array.from(randomBytes(10), x => x % 10).join('');
      const c = { estado: 'PENDING', monto: v.monto, creado: Date.now(), expira: Date.now() + EXPIRACION_S * 1000, fuente: 'simulado' };
      cobros.set(id, c);
      if (!v.celular.endsWith('0000')) setTimeout(() => { if (c.estado === 'PENDING') { c.estado = 'PAID'; c.fechaPago = Math.floor(Date.now() / 1000); } }, cfg.mockMs).unref();
      return dar(200, { transactionId: id, codiId, expira: c.expira, modo: 'simulado' });
    }
    try {
      const cuerpo = { amount: v.monto, phoneNumber: v.celular, concept: v.concepto, expiration: EXPIRACION_S, numRef: v.numRef,
                       ...(cfg.cuenta ? { bankAccountId: cfg.cuenta } : {}), metadata: { folio: v.folio, origen: 'toca-y-paga' } };
      const r = await pey('/codi/pn', { method: 'POST', body: JSON.stringify(cuerpo) });
      if (!r.ok) {
        console.error(`[pey] /codi/pn respondió ${r.status}`);
        const code = r.status === 400 ? 400 : r.status === 429 ? 429 : 502;
        return dar(code, { error: code === 400 ? 'pey rechazó el cobro: ' + motivo(r.datos) : code === 429 ? 'pey recibió demasiadas solicitudes. Espera un momento.' : 'pey no pudo procesar el cobro en este momento.' });
      }
      cobros.set(r.datos.transactionId, { estado: 'PENDING', monto: v.monto, creado: Date.now(), expira: Date.now() + EXPIRACION_S * 1000, fuente: 'pey' });
      return dar(200, { transactionId: r.datos.transactionId, codiId: r.datos.codiId, expira: Date.now() + EXPIRACION_S * 1000, modo: 'pey' });
    } catch (e) { console.error('[pey] error de red:', e.name); return dar(502, { error: 'No se pudo contactar a pey.' }); }
  }

  async function estadoCobro(id, res) {
    if (!/^[\w-]{6,64}$/.test(id)) return json(res, 400, { error: 'Identificador inválido.' });
    const local = cobros.get(id);
    const deLocal = () => json(res, 200, { estado: 'PAID', pagado: true, fechaPago: local.fechaPago || null, monto: local.monto, pagador: local.pagador || null });
    if (local && local.estado === 'PAID' && (!cfg.real || local.pagador || local.sinDatos)) return deLocal();   // si lo confirmó un webhook, se pregunta una vez por los datos del pagador
    if (!cfg.real) return local ? json(res, 200, { estado: local.estado, pagado: false }) : json(res, 404, { error: 'No existe ese cobro.' });
    try {
      const r = await pey('/transaction/' + encodeURIComponent(id));
      if (local && local.estado === 'PAID' && !(r.ok && r.datos.status === 'PAID')) { local.sinDatos = true; return deLocal(); }
      if (r.status === 404) return json(res, 404, { error: 'No existe ese cobro.' });
      if (!r.ok) return json(res, 502, { error: 'No se pudo consultar a pey.' });
      const pagado = r.datos.status === 'PAID';
      if (pagado && local && montoBase(r.datos) != null && !montoIgual(montoBase(r.datos), local.monto)) { console.error('[pey] el monto pagado no coincide'); return json(res, 409, { error: 'El monto pagado no coincide con el cobro. Revisa la transacción.' }); }
      if (pagado && local) { local.estado = 'PAID'; local.fechaPago = r.datos.datePaid; local.pagador = pagadorDe(r.datos); }
      return json(res, 200, { estado: r.datos.status, pagado, fechaPago: r.datos.datePaid || null, monto: montoBase(r.datos) ?? null, pagador: pagado ? pagadorDe(r.datos) : null });   // monto: la terminal lo compara aunque el servidor se haya reiniciado
    } catch { return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }

  /* QR CoDi: para quien no está registrado. Lo paga cualquiera desde la app de su banco. */
  async function crearQr(req, res) {
    let b; try { b = JSON.parse(await leer(req)); } catch { return json(res, 400, { error: 'El cuerpo debe ser JSON válido.' }); }
    const v = validar(b || {}, false); if (v.error) return json(res, 400, v);
    limpiar();
    const expira = Date.now() + EXPIRACION_S * 1000;
    if (!cfg.real) {
      const id = 'SIMQR' + randomBytes(8).toString('hex').toUpperCase(), c = { estado: 'PENDING', monto: v.monto, creado: Date.now(), expira, fuente: 'simulado', qr: true };
      cobros.set(id, c);
      setTimeout(() => { c.estado = 'PAID'; c.fechaPago = Math.floor(Date.now() / 1000); }, cfg.mockMs).unref();
      return json(res, 200, { qrId: id, imagen: null, expira, modo: 'simulado' });
    }
    try {
      const cuerpo = { amount: v.monto, concept: v.concepto, expiration: EXPIRACION_S, numRef: v.numRef, generateImage: true,
                       ...(cfg.cuenta ? { bankAccountId: cfg.cuenta } : {}), metadata: { folio: v.folio, origen: 'toca-y-paga' } };
      const r = await pey('/codi/qr', { method: 'POST', body: JSON.stringify(cuerpo) });
      if (!r.ok) {
        console.error(`[pey] /codi/qr respondió ${r.status}`);
        return json(res, r.status === 400 ? 400 : r.status === 429 ? 429 : 502, { error: r.status === 400 ? 'pey rechazó el QR: ' + motivo(r.datos) : r.status === 429 ? 'pey recibió demasiadas solicitudes. Espera un momento.' : 'pey no pudo crear el QR en este momento.' });
      }
      const id = String(r.datos.id || ''), imagen = String(r.datos.qrImage || '').replace(/^data:image\/png;base64,/, '');
      if (!id || !/^[A-Za-z0-9+/=\s]+$/.test(imagen)) return json(res, 502, { error: 'pey no devolvió la imagen del QR.' });
      cobros.set(id, { estado: 'PENDING', monto: v.monto, creado: Date.now(), expira, fuente: 'pey', qr: true });
      return json(res, 200, { qrId: id, imagen: imagen.replace(/\s/g, ''), expira, modo: 'pey' });
    } catch (e) { console.error('[pey] error de red:', e.name); return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }

  async function estadoQr(id, res) {
    if (!/^[\w-]{6,64}$/.test(id)) return json(res, 400, { error: 'Identificador inválido.' });
    let c = cobros.get(id); if (c && !c.qr) c = null;
    if (!c) { if (!cfg.real) return json(res, 404, { error: 'No existe ese QR.' }); c = { estado: 'PENDING', monto: null }; }   // el servidor pudo reiniciarse: se pregunta a pey
    const listo = () => json(res, 200, { estado: 'PAID', pagado: true, fechaPago: c.fechaPago || null, transactionId: c.transactionId || null, monto: c.monto, pagador: c.pagador || null });
    if (c.estado === 'PAID') return listo();
    if (!cfg.real) return json(res, 200, { estado: c.estado, pagado: false });
    try {
      const r = await pey('/transaction/codi/qr/' + encodeURIComponent(id));
      if (r.status === 404) return json(res, 200, { estado: 'PENDING', pagado: false });      // todavía nadie lo ha pagado
      if (!r.ok) return json(res, 502, { error: 'No se pudo consultar a pey.' });
      const t = (Array.isArray(r.datos.items) ? r.datos.items : []).find(x => x.status === 'PAID' && (c.monto == null || montoIgual(montoBase(x), c.monto)));
      if (t) { c.estado = 'PAID'; c.fechaPago = t.datePaid; c.transactionId = t.id; c.monto = Number(montoBase(t)); c.pagador = pagadorDe(t); return listo(); }
      return json(res, 200, { estado: 'PENDING', pagado: false });
    } catch { return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }

  /* Link de pago: no vence a los 6 minutos como la notificación. Sirve para quien paga después o desde otra ciudad. */
  async function crearLink(req, res) {
    let b; try { b = JSON.parse(await leer(req)); } catch { return json(res, 400, { error: 'El cuerpo debe ser JSON válido.' }); }
    const v = validar(b || {}, false); if (v.error) return json(res, 400, v);
    limpiar();
    if (!cfg.real) {
      const id = 'SIMLINK' + randomBytes(8).toString('hex').toUpperCase(), c = { estado: 'PENDING', monto: v.monto, creado: Date.now(), fuente: 'simulado', link: true };
      cobros.set(id, c); setTimeout(() => { c.estado = 'PAID'; }, cfg.mockMs).unref();
      return json(res, 200, { linkId: id, url: null, modo: 'simulado' });
    }
    const volver = cfg.sitio || `https://${String(req.headers.host || '').replace(/[^\w.:-]/g, '')}/`;
    try {
      const r = await pey('/payment-link/create', { method: 'POST', body: JSON.stringify({ amount: v.monto, successUrl: volver, backUrl: volver, clientReferenceId: v.folio || undefined, metadata: { folio: v.folio, origen: 'toca-y-paga' } }) });
      if (!r.ok || !r.datos.id || !/^https:\/\//.test(r.datos.url || '')) {
        console.error(`[pey] /payment-link/create respondió ${r.status}`);
        return json(res, r.status === 400 ? 400 : r.status === 429 ? 429 : 502, { error: 'pey no pudo crear el link de pago en este momento.' });
      }
      return json(res, 200, { linkId: r.datos.id, url: r.datos.url, modo: 'pey' });
    } catch (e) { console.error('[pey] error de red:', e.name); return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }
  async function estadoLink(id, res) {
    if (!/^[\w-]{6,64}$/.test(id)) return json(res, 400, { error: 'Identificador inválido.' });
    if (!cfg.real) { const c = cobros.get(id); return c && c.link ? json(res, 200, { estado: c.estado, pagado: c.estado === 'PAID', monto: c.monto }) : json(res, 404, { error: 'No existe ese link.' }); }
    try {
      const r = await pey('/payment-link/' + encodeURIComponent(id));
      if (r.status === 404) return json(res, 404, { error: 'No existe ese link.' });
      if (!r.ok) return json(res, 502, { error: 'No se pudo consultar a pey.' });
      const pagos = Array.isArray(r.datos.transactions) ? r.datos.transactions : [], suma = Math.round(pagos.reduce((s, t) => s + Number(montoBase(t) || 0), 0) * 100) / 100;
      return json(res, 200, { estado: r.datos.status, pagado: r.datos.status === 'PAID', monto: suma || (r.datos.amount ?? null), fechaPago: (pagos[0] || {}).datePaid || null, pagador: pagadorDe(pagos[0]) });
    } catch { return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }

  /* Si se perdió la respuesta al crear un cobro, se busca por su folio en las transacciones de la API key.
     Así la terminal sabe si el cobro sí salió, en vez de adivinar y cobrar dos veces. */
  async function buscarFolio(folio, res) {
    if (!/^[\w-]{4,20}$/.test(folio)) return json(res, 400, { error: 'Folio inválido.' });
    if (!cfg.real) return json(res, 200, { encontrado: false });
    try {
      let t = null, token = '';
      for (let pagina = 0; pagina < 5 && !t; pagina++) {
        const r = await pey('/transaction/api-key' + (token ? '?nextToken=' + encodeURIComponent(token) : '')); if (!r.ok) return json(res, 502, { error: 'No se pudo consultar a pey.' });
        t = (Array.isArray(r.datos.items) ? r.datos.items : []).find(x => { const m = x.metadata || {}; return m.folio === folio || (m.externalMetadata || {}).folio === folio; });
        token = r.datos.nextToken; if (!token) break;
      }
      return json(res, 200, t ? { encontrado: true, transactionId: t.id, estado: t.status, pagado: t.status === 'PAID', monto: montoBase(t) ?? null, fechaPago: t.datePaid || null, pagador: t.status === 'PAID' ? pagadorDe(t) : null } : { encontrado: false });
    } catch { return json(res, 502, { error: 'No se pudo contactar a pey.' }); }
  }

  async function webhook(req, res) {
    const cuerpo = await leer(req, 65536);
    if (!cfg.secretoWebhook) return json(res, 503, { error: 'Webhook no configurado.' });
    try { verificarWebhook(cfg.secretoWebhook, req.headers, cuerpo); } catch (e) { return json(res, 401, { error: e.message }); }
    const id = req.headers['webhook-id'];
    if (webhooksVistos.has(id)) return json(res, 200, { ok: true, repetido: true });
    webhooksVistos.add(id); if (webhooksVistos.size > 5000) webhooksVistos.clear();
    let ev; try { ev = JSON.parse(cuerpo); } catch { return json(res, 400, { error: 'JSON inválido.' }); }
    if (typeof ev.type === 'string' && /^codi\..*payment_received$/.test(ev.type) && ev.transactionId) {
      const previo = cobros.get(ev.transactionId); if (previo && ev.amount != null && !montoIgual(ev.amount, previo.monto)) return json(res, 200, { ok: true, ignorado: 'monto distinto' });
      const c = previo || { monto: Number(ev.amount) || 0, creado: Date.now(), fuente: 'pey' };
      c.estado = 'PAID'; c.fechaPago = ev.datePaid; cobros.set(ev.transactionId, c);
    }
    return json(res, 200, { ok: true });
  }

  async function estatico(req, res, pathname) {
    let rel = decodeURIComponent(pathname); if (rel.endsWith('/')) rel += 'index.html';
    const ruta = path.normalize(path.join(cfg.raiz, rel)), sub = path.relative(cfg.raiz, ruta).split(path.sep);
    if (!ruta.startsWith(cfg.raiz + path.sep) || sub.some(s => s.startsWith('.')) || !((sub.length === 1 && sub[0] === 'index.html') || sub[0] === 'vendor')) return json(res, 404, { error: 'No encontrado' });   // solo se sirve la página y vendor/
    const tipo = TIPOS[path.extname(ruta).toLowerCase()]; if (!tipo) return json(res, 404, { error: 'No encontrado' });
    try {
      const st = await stat(ruta); if (!st.isFile()) throw 0;
      let datos = await readFile(ruta); const cab = { 'Content-Type': tipo, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': sub[0] === 'vendor' ? 'public, max-age=86400' : 'no-cache' };
      if (sub.length === 1 && sub[0] === 'index.html') datos = Buffer.from(datos.toString('utf8').replace('name="tocaypaga-servidor" content=""', 'name="tocaypaga-servidor" content="1"'));   // avisa a la página que hay servidor de cobros
      if (/gzip/.test(req.headers['accept-encoding'] || '') && /^(text|application\/(json|wasm))/.test(tipo)) {
        const k = ruta + st.mtimeMs; if (!gz.has(k)) gz.set(k, gzipSync(datos)); datos = gz.get(k); cab['Content-Encoding'] = 'gzip'; cab['Vary'] = 'Accept-Encoding';
      }
      cab['Content-Length'] = datos.length; res.writeHead(200, cab); res.end(datos);
    } catch { json(res, 404, { error: 'No encontrado' }); }
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), ip = (cfg.proxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
      if (url.pathname.startsWith('/api/')) {
        cors(req, res);
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
        if (!limite(ip, 120)) return json(res, 429, { error: 'Demasiadas solicitudes.' });
        if (url.pathname === '/api/estado' && req.method === 'GET') return json(res, 200, { modo: cfg.real ? 'pey' : 'simulado', montoMaximo: cfg.montoMax, requiereClave: !!cfg.token });
        if (url.pathname === '/api/webhooks/pey' && req.method === 'POST') return await webhook(req, res);
        if (!autorizado(req)) return json(res, 401, { error: 'Clave de terminal incorrecta.' });
        if (url.pathname === '/api/cobros' && req.method === 'POST') { if (!limite('cobros:' + ip, 30)) return json(res, 429, { error: 'Demasiados cobros por minuto.' }); if (sinCupo()) return json(res, 429, { error: 'La demo llegó a su tope de cobros reales de hoy.' }); return await crearCobro(req, res); }
        if (url.pathname === '/api/qr' && req.method === 'POST') { if (!limite('cobros:' + ip, 30)) return json(res, 429, { error: 'Demasiados cobros por minuto.' }); if (sinCupo()) return json(res, 429, { error: 'La demo llegó a su tope de cobros reales de hoy.' }); return await crearQr(req, res); }
        if (url.pathname === '/api/links' && req.method === 'POST') { if (!limite('cobros:' + ip, 30)) return json(res, 429, { error: 'Demasiados cobros por minuto.' }); if (sinCupo()) return json(res, 429, { error: 'La demo llegó a su tope de cobros reales de hoy.' }); return await crearLink(req, res); }
        const l = url.pathname.match(/^\/api\/links\/([^/]+)$/); if (l && req.method === 'GET') return await estadoLink(l[1], res);
        const f = url.pathname.match(/^\/api\/folios\/([^/]+)$/); if (f && req.method === 'GET') return await buscarFolio(f[1], res);
        const q = url.pathname.match(/^\/api\/qr\/([^/]+)$/);
        if (q && req.method === 'GET') return await estadoQr(q[1], res);
        const m = url.pathname.match(/^\/api\/cobros\/([^/]+)$/);
        if (m && req.method === 'GET') return await estadoCobro(m[1], res);
        return json(res, 404, { error: 'No encontrado' });
      }
      if (cfg.estatico && (req.method === 'GET' || req.method === 'HEAD')) return await estatico(req, res, url.pathname);
      json(res, 404, { error: 'No encontrado' });
    } catch (e) { console.error('Error:', e.message); if (!res.headersSent) json(res, 500, { error: 'Error interno.' }); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = configurar();
  crearServidor(cfg).listen(cfg.puerto, () => {
    console.log(`Toca y Paga en http://localhost:${cfg.puerto}`);
    console.log(cfg.real ? `MODO REAL con pey: los cobros mueven dinero. Tope por cobro: $${cfg.montoMax} MXN.` : 'Modo simulado: no se llama a pey ni se mueve dinero.');
    if (cfg.real && !cfg.secretoWebhook) console.log('Aviso: sin PEY_WEBHOOK_SECRET los pagos se confirman solo consultando a pey.');
  });
}
