# Toca y Paga

**Tu palma te encuentra, tu banco autoriza.** Prototipo de cobro **CoDi** para clientela frecuente: la persona se registra una vez y después solo muestra la palma. El cobro le llega al celular y lo aprueba en la app de su banco, sin escanear ni dictar su número. Quien no está registrado paga con un **QR CoDi** en la misma terminal.

Todo está en español de México. La app es una sola página (`index.html`) y funciona sola, sin servidor. Si quieres cobros CoDi de verdad, se le suma un servidor pequeño (`server/server.mjs`) que habla con la API de [pey.mx](https://docs.pey.mx).

## Para el jurado

- **Demo en línea:** <https://toca-y-paga.onrender.com>. Sin clave de terminal todo se simula; con la clave cobra de verdad por Pey. El servidor gratuito puede tardar hasta un minuto en despertar.
- **Video (2 min 8 s):** [`entrega/toca-y-paga-demo.mp4`](entrega/toca-y-paga-demo.mp4), con el guion en [`entrega/guion-video.md`](entrega/guion-video.md). Muestra el flujo completo: registro de huella y palma, cobro, reconocimiento de la palma por cámara, solicitud CoDi, aprobación del banco y recibo.
- **Recorrido de 1 minuto:** en **Cobrar**, escribe un monto y toca Cobrar. Mantén presionado el sensor para pagar con María, que ya viene registrada. Luego, en **Registro**, crea tu perfil, registra tu palma con la cámara y paga con ella. El ícono de arriba a la derecha abre el **Registro técnico**, que muestra cada paso.
- **Qué es real sin la clave:** el detector de manos, la prueba de vida por gesto, la firma del cobro y el PIN. **Simulados sin la clave:** CoDi, SPEI, los bancos y los saldos.
- **Límites honestos:** la palma por cámara es geometría de la mano, no un lector de venas, y no se ha medido con qué frecuencia confunde a dos personas. Más detalle en [Límites que debes conocer](#límites-que-debes-conocer).

## Tres formas de usarlo

| Modo | Qué necesitas | Qué pasa con el dinero |
|---|---|---|
| **1. Solo la página** | Cualquier servidor de archivos, o GitHub Pages | Nada es real: cuentas, saldos y liquidación son simulados |
| **2. Con servidor de prueba** | Node 18 o más | Cada cobro pasa por el servidor, que "aprueba" tras unos segundos. No mueve dinero |
| **3. Con pey.mx** | Cuenta de pey, API key y un servidor con HTTPS | **Dinero real.** La persona aprueba el cobro CoDi en la app de su banco |

## Cómo probarlo

Modo 1, solo la página:

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

Modos 2 y 3, con servidor (sirve también la página):

```bash
npm start
# abre http://localhost:8787
```

La página detecta sola al servidor que la sirve. Si el servidor está en otro sitio, en **Inicio → Conexión con CoDi** escribes su dirección y la clave de terminal.

- **Huella real:** WebAuthn solo funciona en `https://` o en `localhost`, y fuera de un iframe aislado. Abre la página desde un celular o laptop con lector de huella.
- **Sin lector:** la app usa el **sensor simulado** (mantén presionado el círculo).
- **Persona de ejemplo:** María Hernández ya viene registrada (huella y palma simuladas, PIN `1234`).
- **Palma con cámara:** pide permiso de cámara y necesita `https://` o `localhost`.

## Cómo funciona la palma

1. Un detector de manos (MediaPipe HandLandmarker, en `vendor/mediapipe/`) corre **en tu navegador**. La imagen no sale del equipo ni se guarda.
2. Del detector salen 21 puntos de la mano. Con ellos se calculan **26 medidas de proporción** (largo de cada hueso entre la base de la palma y la punta de cada dedo, normalizado por el tamaño de la palma). Esa lista de números es la plantilla.
3. Al registrar con cámara se toman 10 cuadros seguidos con la mano abierta y quieta, y se guarda la mediana. Con foto se usa un solo cuadro.
4. Al pagar con la cámara se pide además un **gesto al azar** (levantar el índice o hacer la V). Si la mano sale del cuadro o no hace el gesto en 10 segundos, se empieza de nuevo.
5. Se compara contra las plantillas registradas. En cobros reales la pantalla pregunta "¿Eres tú?" antes de enviar nada. Si coincide con una persona, se autoriza. Si coincide con varias, la pantalla pide confirmar quién es. Si no coincide con nadie, se rechaza.

### Límites que debes conocer

Esto es **geometría de la mano vista con una cámara común**, no un lector de venas de palma.

- **No está validado entre personas distintas.** Se probó que distingue una mano abierta de un puño y que reconoce la misma mano, pero no hay datos suficientes para medir con qué frecuencia confunde a dos personas. Antes de usarlo con gente real, mide con manos reales de varias personas.
- **El gesto al azar frena una foto fija, no todo.** Un video preparado o alguien que cambie la foto por su propia mano podría pasar. En cobros reales no se aceptan fotos subidas. Un sistema de producción necesita un lector de venas.
- **Los umbrales son ajustables.** Están en `index.html`: `UMBRAL_PALMA` (0.035) y `MARGEN_PALMA` (0.008). El **Registro técnico** muestra la distancia de cada intento contra cada persona, útil para calibrar: baja el umbral si dos personas se confunden, súbelo si a una misma persona no la reconoce.
- **Con pey, el banco es la segunda llave.** Aunque la palma se confunda, el cobro solo se hace si la persona lo aprueba en su banco. Lo peor que pasa es una notificación que no esperaba.

## Cobros reales con pey.mx

### Cómo viaja un cobro

```
Terminal (la página)        Tu servidor               pey.mx            Banco de la persona
  huella o palma  ──►  POST /api/cobros  ──►  POST /codi/pn  ──►  notificación CoDi
                                                                   la persona aprueba
  espera y consulta ◄─  GET /api/cobros/:id ◄─ GET /transaction/:id ◄─ pagado

  sin registro    ──►  POST /api/qr      ──►  POST /codi/qr   ──►  QR CoDi en pantalla
  espera y consulta ◄─  GET /api/qr/:id  ◄─ GET /transaction/codi/qr/:id ◄─ pagado
```

El servidor solo da por pagado un cobro si el monto que reporta Pey es el que pidió la terminal.

1. La huella o la palma identifica a la persona. Ya tenemos su celular de cuando se registró.
2. El servidor pide a pey un cobro CoDi por número de celular (`POST /codi/pn`).
3. **La persona aprueba el cobro en la app de su banco.** La biometría de la terminal no sustituye esa aprobación: así lo exige CoDi.
4. El servidor se entera del pago por consulta (cada 2 s desde la página) o por webhook, y la página muestra el recibo.

### Preparar pey

1. Entra a [portal.pey.mx](https://portal.pey.mx) y crea tu cuenta.
2. En tu perfil, en **Finanzas**, crea una cuenta de pago. Una cuenta CoDi puede tardar unos 5 días hábiles en habilitarse con Banxico.
3. Ve a **Desarrollador → Crear API Key** y guárdala.
4. Opcional: crea un webhook con la URL pública `https://TU-SERVIDOR/api/webhooks/pey` y copia su secreto `whsec_…`. Sin webhook todo funciona igual, solo con consultas.

Documentación: <https://docs.pey.mx/docs/tutorials/getting-started/create-an-api-key/>

### Arrancar el servidor

```bash
export PEY_API_KEY="..."            # nunca en el repositorio ni en la página
export TERMINAL_TOKEN="una-clave-larga-y-aleatoria"
export PEY_BANK_ACCOUNT_ID="..."    # opcional: la cuenta que recibe el pago
export PEY_WEBHOOK_SECRET="whsec_..."  # opcional
npm start
```

| Variable | Para qué |
|---|---|
| `PEY_API_KEY` | Activa el modo real. Solo vive en el servidor |
| `TERMINAL_TOKEN` | Clave que la terminal manda en cada llamada. **Obligatoria** en modo real |
| `PEY_BANK_ACCOUNT_ID` | Cuenta de pey que recibe el cobro |
| `PEY_WEBHOOK_SECRET` | Verifica la firma de los webhooks (Standard Webhooks) |
| `MONTO_MAXIMO` | Tope por cobro en pesos. Por defecto 100 en modo real y 10,000 en simulado |
| `ALLOWED_ORIGIN` | Si la página está en otro sitio (por ejemplo GitHub Pages), su origen exacto para CORS |
| `PORT` | Puerto, 8787 por defecto |
| `MOCK_PAGO_MS` | En modo simulado, cuánto tarda en "aprobarse" el pago (4000) |
| `SERVIR_ESTATICO` | Pon `0` para que el servidor no sirva la página |

Sin `PEY_API_KEY` el servidor arranca en **modo simulado**. Un celular que termina en `0000` nunca se aprueba, para probar el vencimiento.

### Avisos importantes

- **Es dinero real.** Pey documenta solo un entorno de producción, sin sandbox. Prueba con montos de centavos (por ejemplo $0.01) y con tu propio celular.
- **La persona de ejemplo está bloqueada** en modo real: su celular no es de nadie.
- **La API key jamás debe llegar a la página ni al repositorio.** Por eso existe el servidor. Si se filtra, revócala en el portal de pey.
- **Usa HTTPS** para el servidor. Una página en HTTPS no puede llamar a un servidor en HTTP.
- **Comisiones:** la red CoDi no cobra comisión por transacción, pero tu proveedor puede cobrar por su servicio. Revisa tu plan con pey. Por eso, en modo real la página no promete "$0.00 de comisión".
- **No hay forma de cancelar** una solicitud CoDi ya enviada. Si el comercio deja de esperar, la solicitud sigue viva hasta que venza (6 minutos) y la persona aún podría aprobarla. La página lo avisa y marca el movimiento como "Sin confirmar".
- **Esta integración se escribió contra la documentación y el OpenAPI de pey y se probó contra una imitación local**, no contra el servicio real. Haz la primera prueba tú, con un centavo, y revisa el Registro técnico.
- La clave de terminal se guarda solo en `sessionStorage` (se borra al cerrar la pestaña). Para varias terminales reales, usa una clave por terminal y rótala.

### Dónde ponerlo

- **El servidor** necesita un lugar con Node 18+ y HTTPS: Render, Railway, Fly.io, un VPS con Caddy o nginx, etc. Configura las variables de entorno en su panel, no en archivos.
- **La página** la sirve el mismo servidor, o puede ir en GitHub Pages (Settings → Pages → Deploy from branch `main`). En ese caso define `ALLOWED_ORIGIN=https://TU-USUARIO.github.io` en el servidor y escribe su dirección en Inicio → Conexión con CoDi.

## Qué es real y qué es simulado

| Real | Simulado |
|---|---|
| Huella del dispositivo con WebAuthn/FIDO2 (`userVerification: required`) | Sensor de huella, si eliges el simulado (llave de software) |
| El desafío es `SHA-256(folio, monto, concepto, destino, nonce, vigencia)`: la firma cubre el monto | Sensor de palma "simulado" |
| Verificación de la firma, el origen, los indicadores de usuario verificado y el contador | CoDi, SPEI, bancos y saldos en los modos 1 y 2 |
| Detector de manos y medidas de la palma, en el navegador | Los tiempos de espera de la liquidación |
| PIN con PBKDF2 (120 000 iteraciones), límite sin PIN, bloqueo a los 3 errores | |
| Cobro CoDi y aprobación en el banco, en el modo 3 | |

## Cómo está organizado

```
index.html          la app completa (vistas, biometría, palma, módulo Remoto)
vendor/mediapipe/   detector de manos (Apache-2.0), servido localmente
server/server.mjs   servidor sin dependencias: puente a pey, webhooks, sirve la página
test/servidor.mjs   pruebas del servidor (npm install && npm test)
```

Dentro de `index.html`: utilidades · almacenamiento · criptografía y biometría · motor de palma · **`CoDi`** (cobro simulado en el navegador) · **`Remoto`** (cobro por el servidor) · vistas · acciones · arranque.

## Créditos

- Detector de manos: [MediaPipe](https://ai.google.dev/edge/mediapipe) de Google (Apache-2.0), incluido en `vendor/mediapipe/` con su licencia.
- Video: pantalla grabada de esta demo, voz sintética en español de México (modelo Piper `es_MX-claude-high`) y una imagen de mano de las muestras públicas de MediaPipe para simular la cámara.

## Del prototipo a producción

- **Terminal con sensor:** una terminal certificada con lector de huella. Para "solo la palma" se necesita un lector dedicado (venas o infrarrojo) y su SDK.
- **Servidor FIDO2:** hoy la firma se verifica en el navegador para que la demo funcione sin backend. En producción debe verificarse en un servidor que guarde llaves públicas y contadores.
- **Identificación 1:N:** pagar sin decir quién eres obliga a comparar contra una base de plantillas. Es mucho más delicado que WebAuthn y requiere cifrado, auditoría y revisión regulatoria.
- **Datos personales:** la biometría es dato personal sensible. Hacen falta aviso de privacidad, consentimiento expreso y derechos ARCO (el prototipo ya incluye el borrado). Valida los detalles con asesoría legal.
- **Antifraude:** límites diarios, detección de patrones, revocación de llaves y alertas a la persona.
- **Persistencia:** el servidor guarda los cobros en memoria. Para producción, usa una base de datos.

## Ideas para seguir

- Modo comercio con varios cajeros y corte de caja.
- Pagos entre personas ("toca para enviarme $50").
- Recibo por WhatsApp o correo.
