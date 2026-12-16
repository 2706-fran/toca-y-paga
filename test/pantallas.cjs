// Drives the app's screens in jsdom: keyless fallback, real-mode flow, simulated flow.
const fs = require('fs');
const { webcrypto } = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');

const errors = [], calls = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message); });
const dom = new JSDOM(html, {
  url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    Object.defineProperty(w, 'crypto', { value: webcrypto });
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    w.scrollTo = () => {};
    w.fetch = async (url, o = {}) => {
      calls.push({ url: String(url), method: o.method || 'GET', body: o.body, auth: o.headers && o.headers.Authorization });
      if (/\/api\/cobros\/F\d+$/.test(url)) { const m = w.__f || {}; return { ok:!m.status, status:m.status || 200, json: async () => m.body || { pagado:false } }; }
      if (o.method === 'POST' && /\/api\/cobros$/.test(url) && w.__fn) { if (w.__fn === 'red') throw new Error('net'); return { ok:true, status:200, json: async () => ({ transactionId:'F'+(w.__fn++), codiId:'c', expira:Date.now()+360000 }) }; }
      if (/\/api\/folios\//.test(url)) return { ok:true, status:200, json: async () => w.__folio || { encontrado:false } };
      if (o.method === 'POST' && /\/api\/links$/.test(url)) return { ok:true, status:200, json: async () => ({ linkId:'LNK001', url:'https://app.pey.mx/payment-link/LNK001', modo:'pey' }) };
      if (/\/api\/links\//.test(url)) return { ok:true, status:200, json: async () => w.__link };
      if (/\/api\/qr\/Q1$/.test(url)) return { ok:true, status:200, json: async () => ({ pagado: Date.now() > w.__qr + 1500, transactionId:'T9' }) };
      if (/\/api\/qr$/.test(url)) return (w.__qr = Date.now()) && { ok:true, status:200, json: async () => ({ qrId:'Q1', imagen:'iVBORw0KGgo=', expira:Date.now()+360000, modo:'pey' }) };
      if (/\/api\/estado/.test(url)) { if (!w.__estado) throw new Error('offline'); return { ok: true, status: 200, json: async () => w.__estado }; }
      const j = o.method === 'POST'
        ? { transactionId: 'tx1', codiId: 'c1', expira: Date.now() + 360000 }
        : { pagado: true, fechaPago: null };
      return { ok: true, status: 200, json: async () => j };
    };
  },
});
const w = dom.window;
const run = code => w.eval(code);
const wait = ms => new Promise(r => setTimeout(r, ms));
const main0 = () => w.document.querySelector('#main').textContent;
const screen = () => { const b = w.document.body.cloneNode(true); b.querySelectorAll('script,style').forEach(x => x.remove()); return b.textContent; };
let fail = 0;
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fail++; };

(async () => {
  await wait(800);
  check('default: charge now', run(`ui.modoCobro`) === 'ahora'); run(`ui.modoCobro='ahora'`);
  const vec = JSON.stringify(Array.from({ length: 26 }, (_, i) => 0.5 + i / 100));

  run(`Remoto.url='https://srv.test'; Remoto.token=''; Remoto.info={modo:'pey',requiereClave:true,montoMaximo:1}; ui.tab='cobrar'; ui.pay.stage='monto'; ui.pay.monto=0; render()`);
  check('no key: simulated, not real', run(`!Remoto.activo() && !Remoto.real()`));
  check('no key: says it is a simulated demo', screen().includes('Demo simulada'));
  run(`ui.pay.monto=1500; iniciarCobro()`);
  check('no key: opens on palm, ready for Maria (no dead end)', run(`ui.pay.metodo`) === 'palma' && !!w.document.querySelector('#pad') && !screen().includes('Nadie tiene'));
  check('no key: simulated charge screen opens', run(`ui.pay.stage`) === 'esperando');
  run(`const p=ui.pay; p.metodo='palma'; p.palmaSim=true; elegirQuien(); render(); void escanear()`);
  await wait(3500);
  check('no key: simulated charge succeeds without any server call', run(`ui.pay.stage`) === 'ok' && calls.filter(c => /cobros/.test(c.url)).length === 0);

  run(`Remoto.token='k'; ui.pay.stage='monto'; ui.pay.monto=1;
       db.usuarios.push({ id:'t1', nombre:'Prueba Uno', celular:'5512340000', limite:50000, ejemplo:false,
         palma:{ vec:${vec}, tipo:'camara' } }); persist(); iniciarCobro()`);
  await wait(200);
  check('real: palm with live camera', run(`ui.pay.metodo==='palma' && !ui.pay.palmaSim`));
  check('real: no simulated palm link', !screen().includes('palma simulada'));
  check('real: no "who puts the hand" picker', !screen().includes('¿quién pone'));
  check('real: fingerprint switch hidden', w.document.querySelector('.seg2').hasAttribute('hidden'));
  check('real: photo upload hidden', w.document.querySelector('[data-act="pal-foto"]').hasAttribute('hidden'));
  // give the user a signing key the same way registration does
  await run(`(async()=>{ const u=db.usuarios.find(x=>x.id==='t1'); u.palma={ ...(await crearLlaveSim()), vec:${vec}, tipo:'camara' }; })()`);
  await run(`palmaPago(${vec},'camara')`);
  check('real: asks to confirm before sending', screen().includes('¿Eres tú?') && screen().includes('•••• 0000') && calls.filter(c => /cobros/.test(c.url)).length === 0);
  run(`document.querySelector('[data-act="pal-no"]').click()`);
  check('real: "No soy yo" sends nothing', run(`!ui.pay.opciones`) && calls.filter(c => /cobros/.test(c.url)).length === 0);
  await run(`palmaPago(${vec},'camara')`);
  run(`document.querySelector('[data-act="pal-elige"]').click()`);
  await wait(7000);
  const post = calls.find(c => c.method === 'POST' && /api\/cobros/.test(c.url));
  check('real: request sent with the terminal key', !!post && post.auth === 'Bearer k' && post.body.includes('5512340000'));
  check('real: screen reaches paid', run(`ui.pay.stage`) === 'ok'); console.log('  stage', run(`ui.pay.stage`), run(`JSON.stringify(ui.pay.fallo||null)`), calls.filter(c=>/cobros/.test(c.url)).map(c=>c.method+' '+c.url).join(' | '));
  run(`ui.tab='inicio'; render()`);
  check('real: home hides sample sales', !/Tacos al pastor/.test(w.document.querySelector('main')?.textContent || ''));

  // juror path from the test instructions: home, open the key panel, leave address empty, connect
  run(`__estado={modo:'pey',requiereClave:true,montoMaximo:1}; Remoto.url=''; Remoto.token=''; Remoto.info=__estado; ui.srvAbierto=false; ui.tab='inicio'; render()`);
  check('juror: button says to type the key', screen().includes('Escribir la clave de terminal'));
  run(`document.querySelector('[data-act="srv-panel"]').click()`);
  run(`const i=document.querySelector('#f-tk'); i.value='abc'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-act="srv-conectar"]').click()`);
  await wait(600);
  check('juror: key switches to real mode', run(`Remoto.real()`));
  // registration without bank fields, then finish it
  run(`Remoto.token=''; ui.reg=nuevoReg(); ui.tab='registro'; render()`);
  check('registration: no CLABE or bank field', !w.document.querySelector('#f-clabe') && !w.document.querySelector('#f-banco'));
  run(`Object.assign(ui.reg.data,{familiar:false,nombre:'Ana Prueba',celular:'5511223344',consent:true,pin:'4826',pin2:'4826'}); void regNext()`);
  await wait(300);
  check('registration: two steps in the demo too', run(`ui.reg.step`) === 3 && main0().includes('2. Palma'));

  // real registration: two steps, ends with a usable user
  run(`Remoto.info=__estado; Remoto.token='k'; ui.reg=nuevoReg(); ui.tab='registro'; Object.assign(ui.reg.data,{familiar:false,nombre:'Ana Real',celular:'5599887766',consent:true}); void regNext()`); await wait(100);
  check('real registration: goes straight to the palm', run(`ui.reg.step`) === 3 && !w.document.querySelector('#main').textContent.includes('Omitir') && !w.document.querySelector('#main').textContent.includes('simulada'));
  run(`void regNext()`); await wait(50);
  check('real registration: cannot finish without a palm', run(`ui.reg.step`) === 3);
  await run(`regPalmaVec(${vec},'camara')`); run(`void regNext()`); await wait(100);
  check('real registration: done without PIN, limit or balance', run(`ui.reg.step`) === 5 && !/PIN|Saldo/.test(w.document.querySelector('#main').textContent) && run(`db.usuarios.some(u=>u.celular==='5599887766'&&u.palma.vec)`));
  run(`Remoto.token=''; resetPay(); ui.tab='cobrar'; ui.pay.monto=200000; render()`);
  await run(`(async()=>{ iniciarCobro(); ui.pay.metodo='palma'; await palmaPago(${vec},'camara'); })()`); await wait(100);
  check('user without PIN never gets stuck on a PIN screen', run(`ui.pay.stage`) !== 'pin');
  run(`resetPay()`);
  // QR, real
  run(`Remoto.token='k'; ui.tab='cobrar'; resetPay(); ui.pay.monto=1; render()`);
  check('qr: button enabled with an amount', !w.document.querySelector('#btnQr').disabled);
  run(`document.querySelector('#btnQr').click()`); await wait(100);
  check('qr real: shows the image Pey returned', !!w.document.querySelector('.qr-img') && screen().includes('Escanéalo con la app de tu banco'));
  await wait(3000); console.log('   ', run(`ui.pay.stage`), w.document.querySelector('#main').textContent.replace(/\s+/g,' ').slice(0,420));
  check('qr real: receipt, then offers palm registration', run(`ui.pay.stage`) === 'ok' && screen().includes('QR CoDi') && screen().includes('Registrar mi palma') && !w.document.querySelector('#main').textContent.includes('Fonda Doña Lupe'));
  run(`Remoto.token=''; resetPay(); ui.pay.monto=1500; render(); document.querySelector('#btnQr').click()`); await wait(100);
  check('qr demo: labelled, no fake QR image', !w.document.querySelector('.qr-img') && screen().includes('QR de demostración'));
  const n1 = calls.length; await wait(4800);
  check('qr demo: pays locally, no server call', run(`ui.pay.stage`) === 'ok' && calls.length === n1);
  // liveness with synthetic hands: finger flags -> 21 landmarks
  run(`function mano(d, dx=0){ const L=Array.from({length:21},()=>({x:.5+dx,y:.9})); [[5,.38],[9,.46],[13,.54],[17,.62]].forEach(([b,x],i)=>{ const e=d[i]; L[b]={x:x+dx,y:.6}; L[b+1]={x:x+dx,y:.48}; L[b+2]={x:x+dx,y:e?.36:.56}; L[b+3]={x:x+dx,y:e?.25:.66}; }); return { landmarks:[L] }; }
       function prueba(g, f, n=130){ const q=crearPrueba(g,0); for(let i=0;i<n;i++){ const e=q.paso(f(i),640,640,i*100); if(e!=='espera') return e; } return 'espera'; }`);
  check('liveness: static photo of an open palm never passes', run(`GESTOS.every(g => prueba(g, () => mano([1,1,1,1])) === 'tarde')`));
  check('liveness: the right gesture passes', run(`GESTOS.every(g => prueba(g, i => mano(i < 10 ? [1,1,1,1] : g.dedos)) === 'viva')`));
  check('liveness: a different gesture does not pass', run(`GESTOS.every(g => GESTOS.filter(x => x !== g).every(x => prueba(g, () => mano(x.dedos)) === 'tarde'))`));
  check('liveness: hand leaving the frame restarts', run(`prueba(GESTOS[0], i => i > 3 && i < 20 ? { landmarks:[] } : mano([1,1,1,1]))`) === 'perdida');
  check('liveness: jump to another hand restarts', run(`prueba(GESTOS[0], i => mano(i < 5 ? [1,1,1,1] : [1,0,0,0], i < 5 ? 0 : .35))`) === 'perdida');

  // ---------- fiado ----------
  const main = () => w.document.querySelector('#main').textContent;
  const posts = () => calls.filter(c => c.method === 'POST' && /api\/cobros$/.test(c.url));
  run(`Remoto.token=''; resetPay(); ui.modoCobro='fiado'; ui.tab='fiado'; render()`);
  const maria = run(`db.usuarios.find(u=>u.ejemplo).id`);
  check('fiado demo: Maria owes the sample purchases', run(`saldoDe('${maria}')`) === 13500 && main().includes('$135.00') && main().includes('3 compras'));
  run(`ui.tab='cobrar'; ui.pay.monto=1500; ui.pay.concepto='Pan'; iniciarCobro(); ui.pay.quien='${maria}'`); let n0 = calls.length;
  await run(`escanear()`); await wait(150);
  check('fiado demo: palm puts it on the tab, no server call', run(`ui.pay.stage`) === 'apuntado' && run(`saldoDe('${maria}')`) === 15000 && calls.length === n0 && main().includes('Sin celular, tarjeta ni efectivo'));
  run(`resetPay(); ui.pay.monto=40000; iniciarCobro(); ui.pay.quien='${maria}'`); await run(`escanear()`); await wait(150);
  check('fiado: over the limit is refused', run(`ui.pay.stage`) === 'error' && run(`saldoDe('${maria}')`) === 15000);
  run(`resetPay(); ui.tab='fiado'; render(); void cobrarCuenta('${maria}'); void cobrarCuenta('${maria}')`); await wait(60);
  check('fiado: a double tap sends one collection', run(`db.pend.length`) === 1);
  check('fiado: debt stays until it is paid', run(`saldoDe('${maria}')`) === 15000);
  await wait(7500);
  check('fiado demo: paid, balance is zero, one payment', run(`saldoDe('${maria}')`) === 0 && run(`db.pend.length`) === 0 && run(`db.fiado.filter(x=>x.tipo==='pago'&&!x.directo).length`) === 1);
  // real
  run(`Remoto.info=__estado; Remoto.token='k'; __fn=1; __f=null; render()`);
  const ana = run(`db.usuarios.find(u=>u.nombre==='Ana Real').id`);
  check('fiado real: demo ledger and sample people are not shown', !main().includes('María') && run(`saldoDe('${maria}')`) === 0 && run(`saldoDe('${ana}')`) === 0);
  for (const c of ['Pan', 'Leche']) { run(`resetPay(); ui.modoCobro='fiado'; ui.tab='cobrar'; ui.pay.monto=1; ui.pay.concepto='${c}'; iniciarCobro()`); await run(`palmaPago(db.usuarios.find(u=>u.id==='${ana}').palma.vec,'camara')`); if (run(`(ui.pay.opciones||[]).length`)) run(`[...document.querySelectorAll('[data-act="pal-elige"]')].find(b=>b.dataset.arg==='${ana}').click()`); await wait(200); }
  const p0 = posts().length;
  check('fiado real: two purchases on the tab, nothing sent to the bank', run(`saldoDe('${ana}')`) === 2 && p0 === posts().length);
  run(`ui.tab='fiado'; render()`); await run(`cobrarCuenta('${ana}')`); await wait(50);
  const b = JSON.parse(posts().at(-1).body);
  check('fiado real: one CoDi charge for both purchases', posts().length === p0 + 1 && b.monto === 0.02 && b.concepto === 'Tu cuenta: 2 compras' && b.celular === '5599887766');
  await wait(2800); check('fiado real: still owed while pending', run(`saldoDe('${ana}')`) === 2);
  run(`__f={body:{pagado:true,monto:9}}`); await run(`revisarPend()`);
  check('fiado real: a different amount is not accepted', run(`saldoDe('${ana}')`) === 2 && main().includes('monto distinto'));
  run(`__f={body:{pagado:true,monto:0.02,fechaPago:1}}; document.querySelector('[data-act="fi-sipago"]').click()`); await wait(100);
  check('fiado real: shop resolves a doubtful payment by hand', run(`saldoDe('${ana}')`) === 0 && run(`db.pend.length`) === 0);
  check('fiado real: payment shows in history', run(`ui.tab='movs'; render(); document.querySelector('#main').textContent`).includes('Tu cuenta: 2 compras') && !main().includes('Café y pan'));
  // network dies while sending: must not allow a second charge right away
  const activo = `db.pend.find(q=>q.estado==='enviada')`, folioDe = () => run(`(${activo}||{}).id`);
  const debeA = (id, m = 1) => run(`db.fiado.push({real:true,id:'z'+Math.random(),userId:'${id}',ts:Date.now(),tipo:'cargo',monto:${m},concepto:'x',metodo:'palma'}); persist()`);
  debeA(ana); run(`__fn='red'; ui.tab='fiado'; render()`);
  await run(`cobrarCuenta('${ana}')`); const p1 = posts().length; await run(`cobrarCuenta('${ana}')`);
  check('cut connection: it does not send twice', posts().length === p1 && run(`db.pend.length`) === 1);
  run(`Object.assign(${activo},{ts:Date.now()-30000}); persist(); __folio={encontrado:true,transactionId:'REC1',pagado:true,monto:0.01}`); await run(`revisarPend()`);
  check('cut connection: recovered by folio, not charged again', run(`saldoDe('${ana}')`) === 0 && run(`db.pend.length`) === 0 && posts().length === p1);
  debeA(ana); run(`__fn='red'`); await run(`cobrarCuenta('${ana}')`);
  run(`Object.assign(${activo},{ts:Date.now()-900000,expira:Date.now()-60000}); persist(); __folio={encontrado:false}; ui.tab='fiado'`); await run(`revisarPend()`);
  check('unknown charge: asks the shop, never dropped', run(`db.pend.length`) === 1 && main().includes('Sí pagó') && main().includes('No pagó'));
  run(`__folio={encontrado:true,pagado:true,transactionId:'REC2',monto:0.01}; document.querySelector('[data-act="fi-nopago"]').click()`); await wait(60);
  check('"No pagó" asks Pey first and finds the payment', run(`saldoDe('${ana}')`) === 0 && run(`db.pend.length`) === 0);
  debeA(ana); run(`__fn='red'`); await run(`cobrarCuenta('${ana}')`);
  run(`Object.assign(${activo},{ts:Date.now()-900000,expira:Date.now()-60000}); persist(); __folio={encontrado:false}`); await run(`revisarPend()`); run(`document.querySelector('[data-act="fi-nopago"]').click()`); await wait(60);
  check('"No pagó": the debt stays and can be charged again', run(`saldoDe('${ana}')`) === 1 && run(`!pendDe('${ana}')`));
  run(`db.pend=[]; persist()`);
  // expired push
  run(`__fn=50; __f={body:{pagado:false}}`); await run(`cobrarCuenta('${ana}')`); run(`Object.assign(${activo},{expira:Date.now()-60000}); persist()`); await run(`revisarPend()`);
  check('expired charge: keeps the debt and leaves a trace', run(`saldoDe('${ana}')`) === 1 && run(`db.movs[0].estado`) === 'fallido' && run(`db.pend.length`) === 0);
  // payment link
  run(`__link={pagado:false}; ui.abierta='${ana}'; ui.tab='fiado'; render()`); await run(`cobrarCuenta('${ana}',{tipo:'link'})`); run(`Object.assign(${activo},{expira:Date.now()-9e6}); persist()`); await run(`revisarPend()`); run(`render()`);
  check('link: does not expire and can be sent by WhatsApp', run(`db.pend.length`) === 1 && /wa\.me\/52.*app\.pey\.mx/.test(decodeURIComponent(w.document.querySelector('a[href*="wa.me"]')?.href || '')));
  run(`document.querySelector('[data-act="fi-quitar"]').click(); document.querySelector('[data-act="fi-quitar"]').click()`);
  check('link: cancelling frees the account but keeps watching it', run(`!pendDe('${ana}')`) && run(`db.pend.length`) === 1 && run(`saldoDe('${ana}')`) === 1);
  run(`__link={pagado:true,monto:0.01}; vuelta=11`); await run(`revisarPend()`); check('link: paid after cancelling is still credited', run(`saldoDe('${ana}')`) === 0 && run(`db.pend.length`) === 0);

  // ---------- one person buys, another pays ----------
  run(`ui.reg=nuevoReg(); ui.tab='registro'; Object.assign(ui.reg.data,{nombre:'Rosa Abuela',celular:'5599887766',consent:true}); void regNext()`); await wait(50);
  check('family: the payer name is required', run(`ui.reg.step`) === 1 && main().includes('nombre de quien paga'));
  const vec2 = JSON.stringify(Array.from({ length: 26 }, (_, i) => 1.4 - i / 60));
  run(`ui.reg.data.pagador='Luis, su hijo'; void regNext()`); await wait(50); await run(`regPalmaVec(${vec2},'camara')`); run(`void regNext()`); await wait(80);
  const rosa = run(`db.usuarios.find(u=>u.nombre==='Rosa Abuela')?.id`);
  check('family: registered, and it asks for the yes of who pays', !!rosa && main().includes('Pedir su sí con 1 centavo'));
  const compra = async (modo, concepto) => { run(`resetPay(); ui.modoCobro='${modo}'; ui.tab='cobrar'; ui.pay.monto=1; ui.pay.concepto='${concepto}'; iniciarCobro()`); await run(`palmaPago(${vec2},'camara')`); const t = main(); run(`document.querySelector('[data-act="pal-elige"]').click()`); await wait(250); return t; };
  run(`const g=db.usuarios; const solo=g.filter(u=>u.id==='${rosa}'); db.usuarios=solo; resetPay(); ui.tab='cobrar'; ui.pay.monto=1; render()`); check('selling: says the yes is missing before anyone shows a hand', run(`document.querySelector('#btnCobrar').disabled`) && main().includes('Falta el sí de Luis')); run(`sincronizar(); render()`);
  const p2 = posts().length; await compra('ahora', 'Leche');
  check('family: no purchase before the yes', run(`ui.pay.stage`) === 'error' && main().includes('Falta el sí de Luis') && posts().length === p2 && run(`saldoDe('${rosa}')`) === 0);
  run(`__fn=80; __f={body:{pagado:false}}; document.querySelector('[data-act="fi-si"]').click()`); await wait(120);
  const sb = JSON.parse(posts().at(-1).body); check('the yes: a one-cent CoDi charge to the payer', sb.monto === 0.01 && sb.concepto === 'Acepto pagar compras de Rosa' && sb.celular === '5599887766' && main().includes('Esperando el sí de Luis'));
  await run(`pedirSi('${rosa}')`); check('the yes: not sent twice', posts().length === p2 + 1);
  run(`__f={body:{pagado:true,monto:0.01,pagador:{banco:'012',cuenta:'4821',rastreo:'RASTREO123'}}}`); await run(`revisarPend()`);
  check('the yes: accepted, with bank and last four digits', run(`!faltaSi(db.usuarios.find(u=>u.id==='${rosa}'))`) && main().includes('Luis dijo que sí con 1 centavo, desde BBVA México •••• 4821') && run(`saldoDe('${rosa}')`) === 0);
  // charge now: Rosa's palm, Luis's bank
  run(`__f={body:{pagado:true,monto:0.01,pagador:{banco:'012',cuenta:'4821',rastreo:'RASTREO456'}}}`); const ask = await compra('ahora', 'Leche'); await wait(3500);
  check('charge now: says who will get it', ask.includes('a Luis le llega el cobro'));
  check('charge now: receipt shows who bought, who paid and the tracking key', run(`ui.pay.stage`) === 'ok' && /Compró\s*Rosa Abuela/.test(main()) && /Pagó\s*Luis/.test(main()) && main().includes('RASTREO456') && run(`saldoDe('${rosa}')`) === 0);
  run(`act('tab','movs'); act('tab','cobrar')`); check('back to selling: a clean screen, not the old receipt', run(`ui.pay.stage`) === 'monto');
  // double tap on the confirmation
  run(`__f={body:{pagado:false}}; resetPay(); ui.modoCobro='ahora'; ui.tab='cobrar'; ui.pay.monto=1; ui.pay.concepto='Doble'; iniciarCobro()`); await run(`palmaPago(${vec2},'camara')`); const p5 = posts().length;
  run(`const b=document.querySelector('[data-act="pal-elige"]'); const a=b.dataset.arg; act('pal-elige',a); act('pal-elige',a); b.click()`); await wait(900);
  check('double tap: one charge only', posts().length === p5 + 1);
  // the page closes while waiting: the charge on screen is saved and confirmed once
  const enP = run(`JSON.stringify(Store.load().pend.filter(q=>q.estado==='pantalla'))`); check('waiting on screen: already saved', JSON.parse(enP).length === 1);
  run(`__f={body:{pagado:true,monto:0.01,pagador:{banco:'012',cuenta:'4821',rastreo:'R9'}}}; db.pend.forEach(q=>{if(q.estado==='pantalla')q.estado='enviada'}); persist()`); await run(`revisarPend()`); await wait(3600);
  const tx = JSON.parse(enP)[0].txId; check('closed page: confirmed once, nothing owed', run(`db.fiado.filter(x=>x.txId==='${tx}').length`) === 1 && run(`db.movs.filter(m=>m.transactionId==='${tx}').length`) === 1 && run(`saldoDe('${rosa}')`) === 0 && run(`db.pend.length`) === 0);
  // connection lost while waiting
  run(`__f={status:401,body:{error:'x'}}`); await compra('ahora', 'Sin red'); await wait(2600);
  check('connection lost while waiting: stays in the account and keeps being checked', run(`ui.pay.stage`) === 'apuntado' && run(`saldoDe('${rosa}')`) === 1 && run(`db.pend.length`) === 1);
  run(`__f={body:{pagado:true,monto:0.01}}`); await run(`revisarPend()`); check('connection back: deducted', run(`saldoDe('${rosa}')`) === 0);
  // no answer: the purchase goes to the account and the live charge is still watched
  run(`__f={body:{pagado:false}}`); await compra('ahora', 'Pan'); await wait(900); run(`document.querySelector('[data-act="dejar"]').click()`); await wait(900);
  check('no answer: goes to the account', run(`ui.pay.stage`) === 'apuntado' && run(`saldoDe('${rosa}')`) === 1 && run(`db.pend.length`) === 1 && main().includes('sigue vivo'));
  run(`__f={body:{pagado:true,monto:0.01}}`); await run(`revisarPend()`); check('no answer: if Luis approves later it is deducted once', run(`saldoDe('${rosa}')`) === 0 && run(`db.pend.length`) === 0);
  await run(`revisarPend()`); check('no answer: checking again changes nothing', run(`saldoDe('${rosa}')`) === 0);
  // account
  await compra('fiado', 'Leche'); check('account: her palm puts it there, notice goes to Luis', run(`saldoDe('${rosa}')`) === 1 && main().includes('Avisar a Luis por WhatsApp'));
  run(`__fn=90`); await run(`cobrarCuenta('${rosa}')`); const fb = JSON.parse(posts().at(-1).body); check('account: Luis gets one charge with her name', fb.celular === '5599887766' && fb.concepto === 'Cuenta de Rosa Abuela');
  await run(`revisarPend()`); check('account: paid', run(`saldoDe('${rosa}')`) === 0);
  // what the payer sees
  const enl = run(`enlacePagador(db.usuarios.find(u=>u.id==='${rosa}'))`); run(`location.hash=${JSON.stringify(enl.slice(enl.indexOf('#')))}`);
  const pag = run(`paginaPagador(leerPagador())`); check('payer page: purchases confirmed by palm, no pay button', pag.includes('Rosa Abuela') && pag.includes('confirmó con su palma') && !/data-act|pey\.mx|<a /.test(pag));
  run(`location.hash='#c='+b64u(new TextEncoder().encode(JSON.stringify({n:'<img src=x onerror=1>',t:'x',p:'y',d:'9',f:0,i:[['<b>',1,2,0]]})))`); check('payer page: nothing from the link runs as code', !/<img|<b><b>/.test(run(`paginaPagador(leerPagador())`)));
  run(`location.hash='#c=garbage-not-json'`); check('payer page: a broken link is ignored', run(`leerPagador()`) === null); run(`location.hash=''`);
  // a yes given in the demo is not valid for real money
  run(`db.usuarios.push({id:'dm',nombre:'Demo Uno',celular:'5511110000',paga:'Eva',acepto:{real:false,ts:1},palma:{vec:${vec}}}); persist()`); check('a demo yes does not count for real charges', run(`faltaSi(db.usuarios.find(u=>u.id==='dm'))`)); run(`db.usuarios=db.usuarios.filter(u=>u.id!=='dm'); persist()`);
  // camera broken: the shop picks from the list, the payer still approves in the bank
  run(`ui.reg=nuevoReg(); ui.tab='registro'; Object.assign(ui.reg.data,{nombre:'Tito Sinpalma',celular:'5533445566',pagador:'Eva',consent:true}); void regNext()`); await wait(50);
  run(`document.querySelector('[data-act="reg-sinpalma"]').click()`); await wait(50);
  const tito = run(`db.usuarios.find(u=>u.nombre==='Tito Sinpalma')?.id`); check('no camera: can register without the palm', !!tito && run(`db.usuarios.find(u=>u.id==='${tito}').palma`) === null && main().includes('Pedir su sí con 1 centavo'));
  run(`__fn=120; __f={body:{pagado:true,monto:0.01,pagador:{banco:'638',cuenta:'9911',rastreo:'NU1'}}}; document.querySelector('[data-act="fi-si"]').click()`); await wait(120); await run(`revisarPend()`);
  check('no camera: the yes works the same', run(`!faltaSi(db.usuarios.find(u=>u.id==='${tito}'))`) && main().includes('Nu •••• 9911'));
  const lista = async modo => { run(`resetPay(); ui.modoCobro='${modo}'; ui.tab='cobrar'; ui.pay.monto=1; ui.pay.concepto='Pan'; render(); document.querySelector('#btnCobrar').click()`); await wait(60); run(`document.querySelector('[data-act="lista"]').click()`); run(`document.querySelector('[data-act="lista-elige"][data-arg="${tito}"]').click()`); await wait(120); };
  const p4 = posts().length; await lista('fiado'); check('no camera: an account purchase still needs the palm', posts().length === p4 && run(`saldoDe('${tito}')`) === 0 && run(`ui.pay.stage`) === 'esperando');
  await lista('ahora'); await wait(3600); check('no camera: charge now works and the receipt says so', posts().length === p4 + 1 && run(`ui.pay.stage`) === 'ok' && main().includes('Elegido de la lista') && !main().includes('con su palma') && /Pagó\s*Eva/.test(main()));
  // two tabs: the other one already charged
  debeA(rosa, 2); run(`const o=Store.load(); o.pend.push({id:'OTRA',userId:'${rosa}',monto:2,modo:'pey',txId:'F7',tipo:'push',ts:Date.now(),expira:Date.now()+3e5,estado:'enviada'}); Store.save(o)`);
  const p3 = posts().length; await run(`cobrarCuenta('${rosa}')`); check('two tabs: no second charge for the same account', posts().length === p3); run(`quitarPend('OTRA')`);
  // void and cash
  run(`ui.tab='fiado'; ui.abierta='${rosa}'; render(); document.querySelector('[data-act="fi-anular"]').click(); document.querySelector('[data-act="fi-anular"]').click()`);
  check('void: a mistaken purchase stops counting, the line stays', run(`saldoDe('${rosa}')`) === 0 && run(`db.fiado.some(x=>x.anulada)`));
  debeA(rosa, 2); run(`ui.tab='fiado'; render(); document.querySelector('[data-act="fi-efectivo"]').click()`);
  check('cash: needs a confirmation', run(`saldoDe('${rosa}')`) === 2); run(`document.querySelector('[data-act="fi-efectivo"]').click()`); check('cash: clears the account', run(`saldoDe('${rosa}')`) === 0);
  run(`anular(db.fiado.find(x=>x.efectivo).id)`); check('cash: can be undone', run(`saldoDe('${rosa}')`) === 2); run(`pagoEfectivo('${rosa}')`);
  run(`ui.tab='movs'; ui.confirmReset=true; render(); document.querySelector('[data-act="reset"]').click()`); await wait(50); check('reset never erases real accounts', run(`db.fiado.some(x=>x.real)`) && screen().includes('no se puede reiniciar'));
  debeA(ana); run(`db.pend.push({id:'P9',userId:'${ana}',monto:1,modo:'pey',txId:null,tipo:'push',ts:Date.now(),expira:Date.now()+3e5,estado:'enviada'}); persist()`);
  // reload keeps the tab and pending collections
  check('fiado: survives a reload', run(`(()=>{const d=completarDatos(JSON.parse(JSON.stringify(Store.load()))); return d.fiado.length===db.fiado.length && d.pend.length===1 && d.pend[0].id==='P9'})()`));
  check('old visitors get the tab without losing data', run(`(()=>{const d=JSON.parse(JSON.stringify(db)); delete d.fiado; delete d.pend; const n=d.usuarios.length; completarDatos(d); return d.usuarios.length===n && d.fiado.length===3 && d.pend.length===0})()`));
  run(`ui.tab='registro'; ui.reg=nuevoReg(); render(); document.querySelector('[data-act="borrar"][data-arg="${ana}"]').click(); document.querySelector('[data-act="borrar"][data-arg="${ana}"]').click()`);
  check('cannot delete somebody who still owes', run(`db.usuarios.some(u=>u.id==='${ana}')`));

  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5).join('\n'));
  if (post) console.log('POST body keys:', Object.keys(JSON.parse(post.body)).join(','));
  console.log(fail ? fail + ' failed' : 'all passed');
  w.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', e.message); process.exit(2); });
