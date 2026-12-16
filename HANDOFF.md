# Toca y Paga: resumen para continuar el proyecto

Estado al 15 de diciembre de 2026, 19:50 hora de Ciudad de México. Entrega del hackatón: **15 de diciembre, 23:59 CDMX**.

## 1. Qué pidió la persona
- Hackatón de **CoDi** (Cobro Digital de Banxico, sin comisión por transacción). Todo el proyecto va **en español de México**.
- Prototipo de pago con **huella o palma**: registro, cobro y pago, "tan fácil como pagar con la palma de la mano".
- Luego pidió que la palma sea real (cámara o **subir foto**), que se use la API de **Pey** (https://docs.pey.mx) y, para la entrega, una **demo que abra el jurado** y un **video de hasta 3 minutos** con el flujo completo.
- Prefiere explicaciones sencillas. No dijo si ya tiene cuenta de Pey ni API key. No contestó si quería un video de presentadora con IA (Canva).

## 2. Qué hay hecho
- App de una sola página (`index.html`, JavaScript sin dependencias): registro de huella y palma, cobro, pago, PIN con límite, movimientos, registro técnico.
- Palma real por cámara o foto con MediaPipe (en el navegador).
- Servidor Node (`server/server.mjs`) que crea cobros CoDi con Pey, consulta el estado y recibe webhooks.
- Video de 2 min 8 s con voz sintética y subtítulos (`entrega/toca-y-paga-demo.mp4`).
- Repositorio público: https://github.com/2706-fran/toca-y-paga, rama `main`, último commit `30bf395`.
- Vista previa privada en Claude (solo el dueño): https://claude.ai/artifact/65FBEgRbFcoeczyL1eY4d3.

## 3. Qué falta (bloquea la entrega)
1. **Activar GitHub Pages** (lo debe hacer la persona): Settings → Pages → Deploy from a branch → `main` → `/ (root)`. La URL sería https://2706-fran.github.io/toca-y-paga/. **No está verificada**: desde el entorno no se pudo abrir `github.io` ni usar la API de GitHub (el `GH_TOKEN` es inválido y no hay herramienta de GitHub).
2. Revisar el video completo con audio (no se pudo escuchar) y subirlo donde pida el hackatón.
3. Probar con $0.01 y su propio celular el cobro real con Pey, si ya tiene cuenta y API key.

## 4. Archivos del repositorio
| Ruta | Qué es |
|---|---|
| `index.html` | App completa. Secciones: utilidades, almacenamiento (`Store`), criptografía y biometría, motor de palma (`Palma`, `Cam`), `CoDi` (cobro simulado), `Remoto` (cobro vía servidor), vistas, acciones, arranque |
| `server/server.mjs` | Servidor sin dependencias (Node 18+). Exporta `configurar`, `verificarWebhook`, `crearServidor` |
| `vendor/mediapipe/` | Detector de manos (Apache-2.0): `vision_bundle.js`, `wasm/`, `hand_landmarker.task` |
| `test/servidor.mjs` | 50 pruebas del servidor (`npm install && npm test`) |
| `entrega/` | Video y su guion |
| `README.md` | Sección "Para el jurado", modos de uso, palma, Pey, avisos |
| `.nojekyll`, `package.json` | Para Pages y para `npm start` |

## 5. Cómo funciona
**Huella.** WebAuthn real (`userVerification: required`). El desafío es `SHA-256(folio, monto, concepto, cuenta destino, nonce, vigencia)`. El navegador verifica origen, indicadores, contador y firma. Sin lector, usa un sensor simulado con llaves ECDSA de software (mantener presionado).

**Palma.** HandLandmarker (CPU, modo imagen) saca 21 puntos. Se calculan 26 proporciones 2D de huesos, normalizadas por el tamaño de la palma. Con cámara se toman 10 cuadros seguidos con la mano abierta y quieta, y se guarda la mediana. Con foto, un cuadro. La comparación usa distancia relativa: `UMBRAL_PALMA = 0.035`, `MARGEN_PALMA = 0.008`. Resultados: reconoce, es ambigua (pide tocar el nombre) o no reconoce. Nunca se guarda la imagen.

**Pey** (versión 2026-10-20, `https://api.pey.mx`, **solo producción, sin sandbox**). El cobro usa `POST /codi/pn` con `amount`, `phoneNumber`, `concept`, `expiration` (mínimo 360), `numRef` (hasta 7 dígitos), `bankAccountId` y `metadata`. Se consulta con `GET /transaction/{id}` (`PENDING` o `PAID`). Los webhooks usan Standard Webhooks (cabeceras `webhook-id`, `webhook-timestamp`, `webhook-signature`, secreto `whsec_…`). La persona **aprueba en la app de su banco**: la biometría de la terminal no lo sustituye.

**Servidor.** Variables: `PEY_API_KEY` (activa el modo real y exige `TERMINAL_TOKEN`), `PEY_BANK_ACCOUNT_ID`, `PEY_WEBHOOK_SECRET`, `MONTO_MAXIMO` (100 en real, 10,000 en simulado), `ALLOWED_ORIGIN`, `PORT` (8787), `MOCK_PAGO_MS`, `SERVIR_ESTATICO`, `PEY_API_URL`. Sin clave de Pey corre en modo simulado (un celular que termina en `0000` nunca se aprueba). Solo sirve `index.html` y `vendor/`. En modo real bloquea a la persona de ejemplo. La API key nunca sale del servidor.

**Front con servidor.** El módulo `Remoto` detecta el servidor solo si la página trae `<meta name="tocaypaga-servidor" content="1">` (el servidor lo enciende al servir `index.html`) o si hay una dirección guardada. Con servidor, `procesar()` pasa a `procesarRemoto()`: crea el cobro, espera la aprobación del banco con consultas cada 2 s, y registra el movimiento. La clave de terminal solo vive en `sessionStorage`.

## 6. Qué se verificó y qué no
**Verificado (pruebas automáticas, pasaron):** servidor (validaciones, tope, clave, límites de uso, errores de Pey, webhooks firmados con la librería oficial `standardwebhooks`, idempotencia); WebAuthn real con autenticador virtual; modo simulado; iframe aislado (`localStorage` bloqueado); palma por foto y por cámara (video falso), rechazo de puño y de foto sin mano, ambigüedad; flujos con servidor (aprobación, vencimiento, "dejar de esperar", servidor caído, 401, tope de $100).

**No verificado:**
- Cobro real contra `api.pey.mx` (solo contra una imitación local hecha desde el OpenAPI). Hay que confirmar el nombre del evento de webhook para `/codi/pn` (el servidor acepta `codi.*.payment_received`), la unidad de `datePaid` y la semántica de `expiration`.
- Cuántas veces la palma confunde a **dos personas distintas**. Los datos de prueba eran de la misma mano. Las medidas 3D no discriminaban; las 2D tienen ruido de 0.015 a 0.047 en la misma mano.
- GitHub Pages en vivo (ver sección 3).
- La palma dentro del visor de Claude: el emulador tenía WebGL apagado. El detector necesita WebGL aunque use CPU.
- El audio del video.

## 7. Qué mejoraría otro Claude (por prioridad)
1. **Medir la palma de verdad.** Recoger manos de varias personas (con permiso), calcular tasas de falsa aceptación y falso rechazo y ajustar umbrales. Probar con mejores rasgos. Añadir detección de vida o al menos verificación en varios cuadros.
2. **Probar Pey de punta a punta** con $0.01 y confirmar webhook, `datePaid` y vencimiento. Agregar un `render.yaml` o `Dockerfile` para alojar el servidor.
3. **Alojar el servidor en modo simulado en línea**, para que el jurado vea también el paso "esperando al banco" sin instalar nada.
4. **Guardar en el repositorio lo que hoy está solo en el entorno temporal:** las pruebas de extremo a extremo (Playwright) y el pipeline del video.
5. **Video:** voz humana o una voz mejor; música; mostrar la cámara con la mano; considerar un clip de presentadora con IA (Canva permite 30 s como máximo y pide aprobación explícita de la persona).
6. Verificación FIDO2 en servidor, persistencia de cobros en base de datos y límites diarios.
7. Accesibilidad (lector de pantalla, contraste), modo sin conexión.

## 8. Trampas del entorno
- **Red:** solo hosts permitidos. `docs.pey.mx` se habilitó con un entorno personal (`toca-y-paga`). `github.io` no se alcanzó. Para empujar: `git -c push.negotiate=true push origin main`. Los commits llevan los avisos de coautoría y sesión que indique el sistema.
- **Visor de artefactos:** no sirve `.task`, por eso la vista previa usa `modelo.mjs` (modelo en base64) y el código lo busca si falla el `.task`. No se puede cambiar quién ve un artefacto.
- **Archivos temporales** en `/tmp/claude-0/s/870536969606/scratchpad/` (se pierden): `test_sim.js`, `test_real.js`, `test_frame.js`, `test_palma.js`, `test_remoto.js`, `srvtest/`, `video/` (`grabar.js`, `componer.py`, `voces.py`, `escenas.json`), `tts/`, `palm/` (imágenes y video de mano de muestras de MediaPipe).
- **Pipeline del video:** Playwright graba la demo real a 1280x720 (cámara falsa con `.y4m`, cursor y tarjetas superpuestas); la voz sale de `sherpa-onnx==1.12.40` (las 2.x no traen espeak) con el modelo `vits-piper-es_MX-claude-high` de los lanzamientos `tts-models` de k2-fsa; `ffmpeg` compone 1920x1080 con subtítulos (`drawtext`, `text_align=center`) y mezcla el audio por escena. Para grabar, el servidor simulado usó `MOCK_PAGO_MS=16000` para que el recibo llegue al terminar la narración.
- Las pruebas usan `NODE_PATH=$(npm root -g)` para el Playwright global y los puertos 8124 (archivos estáticos), 8791 (servidor simulado), 8792 (servidor real) y 8793 (Pey de imitación).

## 9. Reglas que se respetaron
- No poner correos ni datos personales de la persona en servicios externos, commits ni archivos.
- Ninguna API key en el repositorio, la página ni el chat. Si hace falta una en sesión, pedirla con el formulario seguro.
- Antes de cualquier cobro real o acción hacia afuera, pedir permiso.
- Decir siempre los límites de la palma y que la aprobación final de CoDi ocurre en el banco. No prometer "$0.00 de comisión" en modo real: el proveedor puede cobrar.
