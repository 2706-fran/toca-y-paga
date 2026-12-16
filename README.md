# Toca y Paga

**Tu familia compra con la palma. Tú pagas con CoDi.** Imagina a Doña Rosa: no usa celular ni tarjeta. En la tienda muestra la palma. A su hijo Luis, que vive en otra ciudad, le llega el cobro CoDi y lo aprueba en su banco.

Es un **pago delegado**: una persona compra y otra paga, cada quien confirmando a su manera.

1. **El sí de 1 centavo.** Luis recibe un cobro CoDi de $0.01. Al aprobarlo demuestra que controla ese celular y esa cuenta, y acepta recibir los cobros. No es un contrato: cada cobro lo sigue aprobando.
2. **La compra.** Doña Rosa muestra la palma, hace un gesto al azar y confirma. Sin celular, tarjeta ni efectivo.
3. **El pago.** El cobro le llega a Luis al momento. Si no contesta, la compra se apunta a una cuenta con límite y luego se cobra todo junto con un solo CoDi.

**Por qué importa**

- En 2025, solo el 30.3% de las personas de 75 años y más usó internet ([INEGI, ENDUTIH 2025](https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/endutih/ENDUTIH_25_RR.pdf)). Para pagar con CoDi hace falta celular y app del banco.
- India ya lo tiene en su sistema nacional de pagos: [UPI Circle](https://www.npci.org.in/what-we-do/upi-circle/product-overview) (2024) deja que una persona pague con la cuenta de otra, con aprobación de cada compra o con un límite. No encontramos algo así sobre CoDi.
- En la tiendita, el 51.3% de los pequeños comerciantes observa más solicitudes de fiado ([ANPEC, Encuesta 28](https://www.anpec.com.mx/encuestas-anpec.php)). La cuenta con límite sirve también para eso.

**Por qué la palma:** deja constancia de quién confirmó cada compra sin pedirle celular, tarjeta ni contraseña. Es una opción, no un requisito: sin cámara, la tienda elige a la persona en una lista y el cobro depende por completo de que quien paga lo apruebe. Todavía no lo hemos probado con familias ni con tiendas reales.

## Para el jurado

- **Demo en línea:** <https://toca-y-paga.onrender.com>. Sin clave de terminal todo se simula; con la clave cobra de verdad por Pey. El servidor gratuito puede tardar hasta un minuto en despertar.
- **Video:** el enlace va en la entrega. El archivo de `entrega/` es de una versión anterior, todo simulado.
- **Recorrido de 1 minuto:** en **Vender**, escribe un monto, toca **Cobrar** y mantén presionado el sensor: es la palma de Doña Rosa. A su hijo Luis le llega el cobro y lo aprueba (simulado). En **Cuentas** puedes cobrar varias compras con un solo CoDi y ver lo que ve Luis. Luego, en **Registro**, crea tu perfil, registra tu palma con la cámara y paga con ella. El ícono de arriba a la derecha abre el **Registro técnico**, que muestra cada paso.
- **Qué es real sin la clave:** el detector de manos, la prueba de vida por gesto, las cuentas y sus límites. **Simulados sin la clave:** CoDi, SPEI, los bancos y los saldos.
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

- **Sin lector:** la app usa el **sensor simulado** (mantén presionado el círculo).
- **Personas de ejemplo:** María Hernández y Doña Rosa Martínez ya vienen registradas con palma simulada.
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
  palma + gesto   ──►  POST /api/cobros  ──►  POST /codi/pn  ──►  notificación CoDi
                                                                   la persona aprueba
  espera y consulta ◄─  GET /api/cobros/:id ◄─ GET /transaction/:id ◄─ pagado

  sin registro    ──►  POST /api/qr      ──►  POST /codi/qr   ──►  QR CoDi en pantalla
  espera y consulta ◄─  GET /api/qr/:id  ◄─ GET /transaction/codi/qr/:id ◄─ pagado
```

El servidor solo da por pagado un cobro si el monto que reporta Pey es el que pidió la terminal.

1. La palma identifica a la persona. Del registro sale el celular de quien paga.
2. El servidor pide a pey un cobro CoDi por número de celular (`POST /codi/pn`).
3. **La persona aprueba el cobro en la app de su banco.** La biometría de la terminal no sustituye esa aprobación: así lo exige CoDi.
4. El servidor se entera del pago por consulta (cada 2 s desde la página) o por webhook, y la página muestra el recibo.

### Preparar pey

1. Entra a [portal.pey.mx](https://portal.pey.mx) y crea tu cuenta.
2. En tu perfil, en **Finanzas**, crea una cuenta de pago. Una cuenta CoDi puede tardar unos 5 días hábiles en habilitarse con Banxico.
3. Ve a **Desarrollador → Crear API Key** y guárdala.
4. Opcional: crea un webhook con la URL pública `https://TU-SERVIDOR/api/webhooks/pey` y copia su secreto `whsec_…`. Sin webhook todo funciona igual, solo con consultas.

Documentación: <https://docs.pey.mx/docs/tutorials/getting-started/create-an-api-key/>

### Reglas de las cuentas

- Nadie puede comprar a cargo de otra persona hasta que esa persona aprueba el cobro de 1 centavo. Un sí dado en la demo no sirve para cobros reales.
- Del banco de quien paga se guardan solo el nombre, los últimos 4 dígitos y la clave de rastreo. La CLABE completa no sale del servidor.

- La deuda baja **solo** cuando Pey reporta el pago con el monto exacto. Mandar el cobro no la baja.
- Un cliente no puede tener dos cobros en camino. El cobro se guarda **antes** de llamar al servidor. Si se pierde la respuesta, se busca por folio en las transacciones de Pey (`GET /transaction/api-key`); si no aparece, la tienda decide, nunca se borra solo.
- Un link cancelado se sigue vigilando: si alguien lo paga después, se descuenta.
- Para quien no puede aprobar en 6 minutos hay un **link de pago** (`POST /payment-link/create`).
- Una compra mal apuntada se anula, pero la línea queda a la vista. El efectivo se anota aparte.
- Si se cierra la página, al volver se revisan los cobros pendientes contra Pey.
- Las cuentas de la demo y las de cobros reales están separadas.
- Cada cliente tiene un límite de fiado. No hay intereses.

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
- **Las pruebas automáticas usan una imitación local de Pey.** El cobro real se muestra en el video de la entrega.
- La clave de terminal se guarda solo en `sessionStorage` (se borra al cerrar la pestaña). Para varias terminales reales, usa una clave por terminal y rótala.

### Dónde ponerlo

- **El servidor** necesita un lugar con Node 18+ y HTTPS: Render, Railway, Fly.io, un VPS con Caddy o nginx, etc. Configura las variables de entorno en su panel, no en archivos.
- **La página** la sirve el mismo servidor, o puede ir en GitHub Pages (Settings → Pages → Deploy from branch `main`). En ese caso define `ALLOWED_ORIGIN=https://TU-USUARIO.github.io` en el servidor y escribe su dirección en Inicio → Conexión con CoDi.

## Qué es real y qué es simulado

| Real | Simulado |
|---|---|
| Prueba de vida por gesto al azar, en el navegador | Palma "simulada" de la demo |
| El desafío es `SHA-256(folio, monto, concepto, destino, nonce, vigencia)`: la firma cubre el monto | Sensor de palma "simulado" |
| Verificación de la firma, el origen, los indicadores de usuario verificado y el contador | CoDi, SPEI, bancos y saldos en los modos 1 y 2 |
| Detector de manos y medidas de la palma, en el navegador | Los tiempos de espera de la liquidación |
| Cuentas con límite, anulaciones y respaldo | |
| Cobro CoDi y aprobación en el banco, en el modo 3 | |

## Cómo está organizado

```
index.html          la app completa (vistas, biometría, palma, módulo Remoto)
vendor/mediapipe/   detector de manos (Apache-2.0), servido localmente
server/server.mjs   servidor sin dependencias: puente a pey, webhooks, sirve la página
test/servidor.mjs   pruebas del servidor
test/pantallas.cjs  pruebas de las pantallas y la libreta (npm install && npm test corre las dos)
```

Dentro de `index.html`: utilidades · almacenamiento · criptografía y biometría · motor de palma · **`CoDi`** (cobro simulado en el navegador) · **`Remoto`** (cobro por el servidor) · vistas · acciones · arranque.

## Créditos

- Detector de manos: [MediaPipe](https://ai.google.dev/edge/mediapipe) de Google (Apache-2.0), incluido en `vendor/mediapipe/` con su licencia.
- Video: pantalla grabada de esta demo, voz sintética en español de México (modelo Piper `es_MX-claude-high`) y una imagen de mano de las muestras públicas de MediaPipe para simular la cámara.

## Del prototipo a producción

- **Terminal con sensor:** un lector de palma dedicado (venas o infrarrojo) y su SDK.
- **Servidor FIDO2:** hoy la firma se verifica en el navegador para que la demo funcione sin backend. En producción debe verificarse en un servidor que guarde llaves públicas y contadores.
- **Identificación 1:N:** pagar sin decir quién eres obliga a comparar contra una base de plantillas. Es delicado y requiere cifrado, auditoría y revisión regulatoria.
- **Datos personales:** la biometría es dato personal sensible. Hacen falta aviso de privacidad, consentimiento expreso y derechos ARCO (el prototipo ya incluye el borrado). Valida los detalles con asesoría legal.
- **Antifraude:** límites diarios, detección de patrones, revocación de llaves y alertas a la persona.
- **Persistencia:** el servidor guarda los cobros en memoria. Para producción, usa una base de datos.

## Ideas para seguir

- Modo comercio con varios cajeros y corte de caja.
- Pagos entre personas ("toca para enviarme $50").
- Recibo por WhatsApp o correo.
