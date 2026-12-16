import http from 'node:http';
import { createRequire } from 'node:module';
import { crearServidor, configurar, verificarWebhook } from '../server/server.mjs';
const require = createRequire(import.meta.url);
const { Webhook } = require('standardwebhooks');
let fallos = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escuchar = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const pedir = async (puerto, ruta, { metodo = 'GET', cuerpo, cab = {} } = {}) => {
  const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`, { method: metodo, headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...cab }, body: cuerpo && (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = null; } return { s: r.status, j, t, h: r.headers };
};
const bueno = { monto: 45.5, concepto: 'Café', celular: '5512345678', folio: 'CD-481920' };

/* ============ 1) MODO SIMULADO ============ */
{
  const cfg = configurar({ MOCK_PAGO_MS: '300', MONTO_MAXIMO: '1000' });
  const srv = crearServidor(cfg); const p = await escuchar(srv);
  let r = await pedir(p, '/api/estado'); ok(r.s === 200 && r.j.modo === 'simulado' && r.j.montoMaximo === 1000, 'estado simulado ' + JSON.stringify(r.j));
  ok(r.h.get('access-control-allow-origin') === '*', 'CORS abierto solo en modo simulado');
  for (const [mal, texto] of [[{ ...bueno, monto: 0 }, 'monto 0'], [{ ...bueno, monto: 1001 }, 'monto sobre el tope'], [{ ...bueno, monto: 1.234 }, '3 decimales'], [{ ...bueno, celular: '55123' }, 'celular corto'], [{ ...bueno, monto: 'abc' }, 'monto no numérico']]) {
    r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: mal }); ok(r.s === 400 && r.j.error, `rechaza ${texto}: ${r.j && r.j.error}`);
  }
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: '{no es json' }); ok(r.s === 400, 'rechaza JSON inválido');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: bueno }); ok(r.s === 200 && r.j.transactionId && /^\d{6,}$/.test(r.j.codiId), 'crea cobro simulado ' + r.j.transactionId);
  const id = r.j.transactionId;
  r = await pedir(p, '/api/cobros/' + id); ok(r.j.estado === 'PENDING' && r.j.pagado === false, 'al inicio está PENDING');
  await sleep(450); r = await pedir(p, '/api/cobros/' + id); ok(r.j.pagado === true && r.j.estado === 'PAID', 'luego queda PAID');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { ...bueno, celular: '5500000000' } });
  await sleep(450); const nunca = await pedir(p, '/api/cobros/' + r.j.transactionId); ok(nunca.j.pagado === false, 'celular terminado en 0000 nunca se aprueba (prueba de vencimiento)');
  r = await pedir(p, '/api/cobros/NOEXISTE123'); ok(r.s === 404, 'cobro inexistente = 404');
  r = await pedir(p, '/api/cobros/..%2F..%2Fx'); ok([400, 404].includes(r.s), 'id con caracteres raros rechazado');
  r = await pedir(p, '/api/cobros', { metodo: 'OPTIONS' }); ok(r.s === 204, 'preflight CORS responde 204');
  // estático
  r = await pedir(p, '/'); ok(r.s === 200 && /Toca y Paga/.test(r.t) && r.h.get('x-content-type-options') === 'nosniff', 'sirve index.html');
  r = await pedir(p, '/vendor/mediapipe/wasm/vision_wasm_internal.wasm', { cab: { 'Accept-Encoding': 'gzip' } }); ok(r.s === 200 && r.h.get('content-type') === 'application/wasm' && r.h.get('content-encoding') === 'gzip', `wasm con tipo y gzip (${r.h.get('content-length')} bytes comprimidos)`);
  for (const ruta of ['/server/server.mjs', '/.git/config', '/%2e%2e/%2e%2e/etc/passwd', '/package.json', '/vendor/../server/server.mjs', '/README.md']) { r = await pedir(p, ruta); ok(r.s === 404, `no expone ${ruta}`); }
  srv.close();
}

/* ============ 2) Con clave de terminal y límite de cobros ============ */
{
  const srv = crearServidor(configurar({ TERMINAL_TOKEN: 'secreto-terminal', MOCK_PAGO_MS: '50' })); const p = await escuchar(srv);
  let r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: bueno }); ok(r.s === 401, 'sin clave de terminal: 401');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: bueno, cab: { Authorization: 'Bearer otra' } }); ok(r.s === 401, 'clave incorrecta: 401');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: bueno, cab: { Authorization: 'Bearer secreto-terminal' } }); ok(r.s === 200, 'clave correcta: 200');
  r = await pedir(p, '/api/estado'); ok(r.j.requiereClave === true, 'estado avisa que requiere clave');
  let ultimo; for (let i = 0; i < 32; i++) ultimo = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: bueno, cab: { Authorization: 'Bearer secreto-terminal' } });
  ok(ultimo.s === 429, 'límite de cobros por minuto: 429');
  srv.close();
}
try { configurar({ PEY_API_KEY: 'k' }); ok(false, 'modo real sin TERMINAL_TOKEN debe negarse'); } catch (e) { ok(/TERMINAL_TOKEN/.test(e.message), 'modo real sin TERMINAL_TOKEN se niega a arrancar'); }

/* ============ 3) MODO REAL contra un "pey" falso que valida el esquema OpenAPI ============ */
{
  const llamadas = { pn: [], tx: 0 }; let modoFallo = 0;
  const peyFalso = http.createServer(async (req, res) => {
    const cuerpo = await new Promise(r => { let t = ''; req.on('data', c => t += c); req.on('end', () => r(t)); });
    const mandar = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer CLAVE_DE_PRUEBA') return mandar(401, { message: 'Unauthorized' });
    if (modoFallo) return mandar(modoFallo, { message: 'falla simulada ' + modoFallo });
    if (req.method === 'POST' && req.url === '/codi/pn') {
      const b = JSON.parse(cuerpo), errores = [];
      if (typeof b.amount !== 'number' || !(b.amount > 0) || b.amount > 1000000) errores.push('amount');
      if (!/^[0-9]{10}$/.test(b.phoneNumber || '')) errores.push('phoneNumber');
      if (b.concept !== undefined && typeof b.concept !== 'string') errores.push('concept');
      if (b.expiration !== undefined && !(Number.isInteger(b.expiration) && b.expiration >= 360)) errores.push('expiration');
      if (b.numRef !== undefined && !/^[0-9]{1,7}$/.test(b.numRef)) errores.push('numRef');
      if (b.bankAccountId !== undefined && typeof b.bankAccountId !== 'string') errores.push('bankAccountId');
      if (b.metadata) { if (Object.keys(b.metadata).length > 50) errores.push('metadata.size'); for (const [k, v] of Object.entries(b.metadata)) if (k.length > 40 || !['string', 'number', 'boolean'].includes(typeof v) || String(v).length > 500) errores.push('metadata.' + k); }
      const extra = Object.keys(b).filter(k => !['amount', 'phoneNumber', 'concept', 'expiration', 'numRef', 'bankAccountId', 'metadata'].includes(k)); if (extra.length) errores.push('campos extra: ' + extra);
      if (errores.length) return mandar(400, { message: 'esquema inválido: ' + errores.join(', ') });
      llamadas.pn.push(b); return mandar(200, { transactionId: '01HXTESTULID0000000000TX01', codiId: '12345678901234567890' });
    }
    if (req.method === 'GET' && req.url === '/transaction/01HXTESTULID0000000000TX01') { llamadas.tx++; return mandar(200, { id: '01HXTESTULID0000000000TX01', status: llamadas.tx >= 3 ? 'PAID' : 'PENDING', amount: 0.01, datePaid: llamadas.tx >= 3 ? 1790000000 : undefined }); }
    mandar(404, { message: 'no existe' });
  });
  const pp = await escuchar(peyFalso);
  const cfg = configurar({ PEY_API_KEY: 'CLAVE_DE_PRUEBA', PEY_API_URL: `http://127.0.0.1:${pp}`, TERMINAL_TOKEN: 'tk', PEY_BANK_ACCOUNT_ID: '01HXBANKACCOUNT00000000001', PEY_WEBHOOK_SECRET: 'whsec_' + Buffer.from('secreto-de-prueba-largo-32-bytes!!').toString('base64') });
  const srv = crearServidor(cfg); const p = await escuchar(srv); const A = { Authorization: 'Bearer tk' };
  let r = await pedir(p, '/api/estado'); ok(r.j.modo === 'pey' && r.j.montoMaximo === 100, 'modo real: tope por defecto $100 → ' + JSON.stringify(r.j));
  ok(r.h.get('access-control-allow-origin') === null, 'modo real sin ALLOWED_ORIGIN: sin CORS');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { ...bueno, monto: 100.01 }, cab: A }); ok(r.s === 400, 'modo real respeta el tope de $100');
  r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { ...bueno, monto: 0.01 }, cab: A }); ok(r.s === 200 && r.j.modo === 'pey' && r.j.transactionId === '01HXTESTULID0000000000TX01' && r.j.codiId === '12345678901234567890', 'crea push en pey y devuelve ids');
  const enviado = llamadas.pn[0];
  ok(enviado && enviado.amount === 0.01 && enviado.phoneNumber === '5512345678' && enviado.numRef === '481920' && enviado.expiration === 360 && enviado.bankAccountId === '01HXBANKACCOUNT00000000001' && enviado.metadata.folio === 'CD-481920', 'cuerpo enviado a pey cumple el esquema: ' + JSON.stringify(enviado));
  ok(!JSON.stringify(r.j).includes('CLAVE_DE_PRUEBA') && !r.t.includes('CLAVE_DE_PRUEBA'), 'la API key no aparece en la respuesta al navegador');
  const id = r.j.transactionId;
  r = await pedir(p, '/api/cobros/' + id, { cab: A }); ok(r.j.estado === 'PENDING' && !r.j.pagado, 'consulta 1: PENDING');
  r = await pedir(p, '/api/cobros/' + id, { cab: A }); ok(!r.j.pagado, 'consulta 2: PENDING');
  r = await pedir(p, '/api/cobros/' + id, { cab: A }); ok(r.j.pagado === true && r.j.fechaPago === 1790000000, 'consulta 3: PAID con fecha');
  for (const [codigo, esperado] of [[400, 400], [429, 429], [500, 502], [503, 502]]) { modoFallo = codigo; r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { ...bueno, monto: 1 }, cab: A }); ok(r.s === esperado, `pey responde ${codigo} → nosotros ${r.s}`); }
  modoFallo = 0;

  /* webhooks firmados con la librería OFICIAL */
  const secreto = cfg.secretoWebhook, wh = new Webhook(secreto);
  const evento = JSON.stringify({ type: 'codi.pn.payment_received', transactionId: 'WEBHOOKTX0001', amount: 3, datePaid: 1790000123 });
  const firmar = (cuerpo, idMsg = 'msg_1', fecha = new Date()) => ({ 'webhook-id': idMsg, 'webhook-timestamp': String(Math.floor(fecha / 1000)), 'webhook-signature': wh.sign(idMsg, fecha, cuerpo) });
  ok(verificarWebhook(secreto, firmar(evento), evento) === true, 'verificación propia acepta la firma de la librería oficial');
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento, cab: firmar(evento, 'msg_1') }); ok(r.s === 200 && !r.j.repetido, 'webhook válido: 200');
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento, cab: firmar(evento, 'msg_1') }); ok(r.s === 200 && r.j.repetido === true, 'mismo webhook-id: se ignora (idempotente)');
  const antes = llamadas.tx; r = await pedir(p, '/api/cobros/WEBHOOKTX0001', { cab: A }); ok(r.j.pagado === true && llamadas.tx === antes, 'el pago por webhook se refleja sin consultar a pey');
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento.replace('"amount":3', '"amount":9999'), cab: firmar(evento, 'msg_2') }); ok(r.s === 401, 'cuerpo alterado: 401');
  const otro = new Webhook('whsec_' + Buffer.from('otro-secreto-distinto-de-32-byte!').toString('base64'));
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento, cab: { 'webhook-id': 'msg_3', 'webhook-timestamp': String(Math.floor(Date.now() / 1000)), 'webhook-signature': otro.sign('msg_3', new Date(), evento) } }); ok(r.s === 401, 'secreto equivocado: 401');
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento, cab: firmar(evento, 'msg_4', new Date(Date.now() - 3600e3)) }); ok(r.s === 401, 'marca de tiempo de hace 1 hora: 401');
  r = await pedir(p, '/api/webhooks/pey', { metodo: 'POST', cuerpo: evento }); ok(r.s === 401, 'sin firma: 401');
  srv.close(); peyFalso.close();
}
/* ============ 4) QR CoDi ============ */
{
  const srv = crearServidor(configurar({ MOCK_PAGO_MS: '200' })); const p = await escuchar(srv);
  let r = await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 20, concepto: 'Café', folio: 'CD-1' } }); ok(r.s === 200 && r.j.qrId && r.j.imagen === null, 'QR simulado: no inventa una imagen de QR');
  const id = r.j.qrId; r = await pedir(p, '/api/qr/' + id); ok(r.j.pagado === false, 'QR simulado empieza sin pagar');
  await sleep(300); r = await pedir(p, '/api/qr/' + id); ok(r.j.pagado === true, 'QR simulado queda pagado');
  r = await pedir(p, '/api/qr/NOEXISTE99'); ok(r.s === 404, 'QR inexistente = 404');
  r = await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 0 } }); ok(r.s === 400, 'QR con monto 0 = 400');
  srv.close();
}
{
  let items = null, enviado = null, pnMonto = 5, png = 'data:image/png;base64,iVBORw0KGgo=';
  const peyFalso = http.createServer(async (req, res) => {
    const cuerpo = await new Promise(r => { let t = ''; req.on('data', c => t += c); req.on('end', () => r(t)); });
    const mandar = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/codi/qr') { enviado = JSON.parse(cuerpo); return mandar(201, { id: 'QR1234567890', qrString: '{}', qrImage: png }); }
    if (req.url === '/transaction/codi/qr/QR1234567890') return items ? mandar(200, { items, nextToken: null }) : mandar(404, { message: 'no' });
    if (req.method === 'POST' && req.url === '/codi/pn') return mandar(200, { transactionId: 'PNMONTO0001', codiId: '1' });
    if (req.url === '/transaction/PNMONTO0001') return mandar(200, { id: 'PNMONTO0001', status: 'PAID', amount: pnMonto, datePaid: 1 });
    mandar(404, {});
  });
  const pp = await escuchar(peyFalso), A = { Authorization: 'Bearer tk' };
  const srv = crearServidor(configurar({ PEY_API_KEY: 'k', PEY_API_URL: `http://127.0.0.1:${pp}`, TERMINAL_TOKEN: 'tk', RENDER: 'true' })); const p = await escuchar(srv);
  let r = await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 1, folio: 'CD-77' } }); ok(r.s === 401, 'QR real sin clave de terminal: 401');
  r = await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 1, concepto: 'Café', folio: 'CD-77' }, cab: A });
  ok(r.s === 200 && r.j.imagen === 'iVBORw0KGgo=' && enviado.amount === 1 && enviado.expiration === 360 && enviado.generateImage === true && enviado.numRef === '77', 'QR real: pide la imagen a pey con monto, vigencia y referencia');
  r = await pedir(p, '/api/qr/QR1234567890', { cab: A }); ok(r.s === 200 && !r.j.pagado, 'QR real sin transacciones: pendiente');
  items = [{ id: 'T1', status: 'PENDING', amount: 1 }, { id: 'T2', status: 'PAID', amount: 0.5 }]; r = await pedir(p, '/api/qr/QR1234567890', { cab: A }); ok(!r.j.pagado, 'QR real: otro monto no cuenta como pagado');
  items = [{ id: 'T3', status: 'PAID', amount: 1, datePaid: 9 }]; r = await pedir(p, '/api/qr/QR1234567890', { cab: A }); ok(r.j.pagado && r.j.transactionId === 'T3', 'QR real: pagado con la transacción correcta');
  await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 1 }, cab: A }); items = [{ id: 'T4', status: 'PAID', amount: 1.2, amountBreakdown: { base: 1, fee: 0.2 }, datePaid: 9 }];
  r = await pedir(p, '/api/qr/QR1234567890', { cab: A }); ok(r.j.pagado && r.j.transactionId === 'T4', 'una comisión al pagador no rompe la confirmación');
  png = '<script>'; r = await pedir(p, '/api/qr', { metodo: 'POST', cuerpo: { monto: 1 }, cab: A }); ok(r.s === 502, 'QR real: rechaza una imagen que no es base64');
  await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { ...bueno, monto: 1 }, cab: A }); r = await pedir(p, '/api/cobros/PNMONTO0001', { cab: A }); ok(r.s === 409, 'push pagado con otro monto: no se da por bueno');
  let u; for (let i = 0; i < 125; i++) u = await pedir(p, '/api/estado', { cab: { 'x-forwarded-for': '10.0.0.1' } });
  const otro = await pedir(p, '/api/estado', { cab: { 'x-forwarded-for': '10.0.0.2' } }); ok(u.s === 429 && otro.s === 200, 'en Render el límite es por visitante, no compartido');
  srv.close(); peyFalso.close();
}
/* ============ 5) Link de pago, búsqueda por folio y reinicio del servidor ============ */
{
  let enviado = null, estado = 'PENDING', items = [], url = 'https://app.pey.mx/payment-link/LNK0000001';
  const peyFalso = http.createServer(async (req, res) => {
    const cuerpo = await new Promise(r => { let t = ''; req.on('data', c => t += c); req.on('end', () => r(t)); });
    const mandar = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/payment-link/create') { enviado = JSON.parse(cuerpo); return mandar(200, { id: 'LNK0000001', url }); }
    if (req.url === '/payment-link/LNK0000001') return mandar(200, { id: 'LNK0000001', amount: 0.5, status: estado, transactions: [] });
    if (req.url === '/transaction/api-key') return mandar(200, { items, nextToken: null });
    if (req.url === '/transaction/codi/qr/QRVIEJO001') return mandar(200, { items: [{ id: 'T9', status: 'PAID', amount: 0.3, datePaid: 5 }] });
    mandar(404, {});
  });
  const pp = await escuchar(peyFalso), A = { Authorization: 'Bearer tk' };
  const srv = crearServidor(configurar({ PEY_API_KEY: 'k', PEY_API_URL: `http://127.0.0.1:${pp}`, TERMINAL_TOKEN: 'tk', RENDER_EXTERNAL_URL: 'https://tienda.example' })); const p = await escuchar(srv);
  let r = await pedir(p, '/api/links', { metodo: 'POST', cuerpo: { monto: 0.5, folio: 'CD-AB12' } }); ok(r.s === 401, 'link sin clave de terminal: 401');
  r = await pedir(p, '/api/links', { metodo: 'POST', cuerpo: { monto: 0.5, folio: 'CD-AB12' }, cab: A });
  ok(r.s === 200 && r.j.url === url && enviado.amount === 0.5 && enviado.successUrl === 'https://tienda.example/' && enviado.backUrl.startsWith('https://') && enviado.clientReferenceId === 'CD-AB12', 'link real: monto, folio y regreso por HTTPS');
  r = await pedir(p, '/api/links/LNK0000001', { cab: A }); ok(r.j.pagado === false, 'link sin pagar');
  estado = 'PAID'; r = await pedir(p, '/api/links/LNK0000001', { cab: A }); ok(r.j.pagado === true && r.j.monto === 0.5, 'link pagado, con su monto');
  url = 'javascript:alert(1)'; r = await pedir(p, '/api/links', { metodo: 'POST', cuerpo: { monto: 0.5 }, cab: A }); ok(r.s === 502, 'link que no es HTTPS: rechazado');
  r = await pedir(p, '/api/folios/CD-AB12', { cab: A }); ok(r.j.encontrado === false, 'folio que no está en Pey');
  items = [{ id: 'TX77', status: 'PAID', amount: 0.5, metadata: { externalMetadata: { folio: 'CD-AB12' } } }]; r = await pedir(p, '/api/folios/CD-AB12', { cab: A }); ok(r.j.encontrado && r.j.pagado && r.j.transactionId === 'TX77' && r.j.monto === 0.5, 'cobro perdido: se recupera por folio');
  r = await pedir(p, '/api/qr/QRVIEJO001', { cab: A }); ok(r.j.pagado && r.j.monto === 0.3, 'QR de antes de un reinicio: se confirma con Pey y dice el monto');
  srv.close(); peyFalso.close();
}
/* ============ 6) Quién pagó: banco y últimos 4 dígitos, nunca la CLABE completa ============ */
{
  const clabe = '012180001234564821'; let enviado = null, vistas = 0, creados = 0, rechazo = false;
  const peyFalso = http.createServer(async (req, res) => {
    const cuerpo = await new Promise(r => { let t = ''; req.on('data', c => t += c); req.on('end', () => r(t)); });
    const mandar = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/codi/pn') { if (rechazo) return mandar(400, { error: { message: 'Phone not registered in CoDi', type: 'INVALID_PARAMETER', requestId: 'x' } }); creados++; enviado = JSON.parse(cuerpo); return mandar(200, { transactionId: 'SICENTAVO01', codiId: '1' }); }
    if (req.url === '/transaction/SICENTAVO01') return mandar(200, { id: 'SICENTAVO01', status: 'PAID', amount: 0.01, datePaid: 7, metadata: { clabe, bankCode: 40012, trackingKey: 'BNET0100251215', externalMetadata: { folio: 'CD-SI01' } } });
    if (req.url === '/payment-link/LNKPAGADO1') return mandar(200, { id: 'LNKPAGADO1', amount: 1, status: 'PAID', transactions: [{ amount: 0.6, amountBreakdown: { base: 0.5, fee: 0.1 }, metadata: { clabe } }, { amount: 0.5 }] });
    if (req.url.startsWith('/transaction/api-key')) { vistas++; return req.url.includes('nextToken=SIG%3D') ? mandar(200, { items: [{ id: 'TXVIEJA', status: 'PAID', amount: 0.01, metadata: { clabe, externalMetadata: { folio: 'CD-VIEJO' } } }], nextToken: null }) : mandar(200, { items: [{ id: 'TXOTRA', status: 'PENDING', amount: 5, metadata: {} }], nextToken: 'SIG=' }); }
    mandar(404, {});
  });
  const pp = await escuchar(peyFalso), A = { Authorization: 'Bearer tk' };
  const srv = crearServidor(configurar({ PEY_API_KEY: 'k', PEY_API_URL: `http://127.0.0.1:${pp}`, TERMINAL_TOKEN: 'tk' })); const p = await escuchar(srv);
  let r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { monto: 0.01, celular: '5512345678', concepto: 'Acepto pagar compras de José Ñ', folio: 'CD-SI01' }, cab: A });
  ok(r.s === 200 && enviado.concept === 'Acepto pagar compras de Jose N' && enviado.amount === 0.01, 'concepto sin acentos: ' + enviado.concept);
  r = await pedir(p, '/api/cobros/SICENTAVO01', { cab: A }); ok(r.j.pagado && r.j.pagador.banco === '012' && r.j.pagador.cuenta === '4821' && r.j.pagador.rastreo === 'BNET0100251215', 'dice banco, últimos 4 dígitos y clave de rastreo');
  ok(!r.t.includes(clabe), 'la CLABE completa no sale del servidor');
  r = await pedir(p, '/api/cobros/SICENTAVO01', { cab: A }); ok(r.j.pagador && r.j.pagador.cuenta === '4821' && !r.t.includes(clabe), 'segunda consulta: mismos datos');
  const dobles = await Promise.all([1, 2, 3].map(() => pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { monto: 0.01, celular: '5512345678', concepto: 'Doble', folio: 'CD-DOBLE' }, cab: A })));
  ok(creados === 2 && new Set(dobles.map(d => d.j.transactionId)).size === 1, 'tres toques con el mismo folio: un solo cobro en Pey');
  rechazo = true; r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { monto: 0.01, celular: '5500001111', folio: 'CD-MAL' }, cab: A }); ok(r.s === 400 && /Phone not registered/.test(r.j.error) && !/object Object/.test(r.j.error), 'muestra el motivo de Pey: ' + r.j.error);
  rechazo = false; r = await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { monto: 0.01, celular: '5500001111', folio: 'CD-MAL' }, cab: A }); ok(r.s === 200, 'un cobro rechazado sí se puede volver a intentar');
  r = await pedir(p, '/api/links/LNKPAGADO1', { cab: A }); ok(r.j.pagado && r.j.monto === 1 && r.j.pagador.cuenta === '4821' && !r.t.includes(clabe), 'link: suma lo que de verdad se pagó, sin comisiones');
  r = await pedir(p, '/api/folios/CD-VIEJO', { cab: A }); ok(r.j.encontrado && r.j.transactionId === 'TXVIEJA' && vistas === 2 && !r.t.includes(clabe), 'folio en la segunda página de Pey');
  srv.close(); peyFalso.close();
}
/* ============ 7) Tope diario de cobros reales ============ */
{
  const peyFalso = http.createServer((req, res) => { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ transactionId: 'TXTOPE0001', codiId: '1' })); });
  const pp = await escuchar(peyFalso), A = { Authorization: 'Bearer tk' };
  const srv = crearServidor(configurar({ PEY_API_KEY: 'k', PEY_API_URL: `http://127.0.0.1:${pp}`, TERMINAL_TOKEN: 'tk', COBROS_DIA: '2' })); const p = await escuchar(srv);
  const codigos = []; for (let i = 0; i < 3; i++) codigos.push((await pedir(p, '/api/cobros', { metodo: 'POST', cuerpo: { monto: 0.01, celular: '5512345678', folio: 'CD-T' + i }, cab: A })).s);
  ok(codigos.join() === '200,200,429', 'tope diario: ' + codigos.join()); srv.close(); peyFalso.close();
}
console.log(fallos ? `\n${fallos} FALLAS` : '\nTodo en orden'); process.exit(fallos ? 1 : 0);
