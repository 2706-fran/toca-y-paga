# Toca y Paga

Prototipo de pago con **huella o palma** sobre **CoDi**. El cliente se registra una vez, el comercio captura el monto y el cliente toca el sensor. La biometría firma ese cobro exacto y se liquida por SPEI, con 0% de comisión.

Es un solo archivo (`index.html`), sin dependencias ni servidor. Todo está en español de México.

## Cómo probarlo

```bash
cd toca-y-paga
python3 -m http.server 8000
# abre http://localhost:8000
```

- **Huella real:** WebAuthn solo funciona en `https://` o en `localhost`, y fuera de un iframe aislado. Abre la página desde un celular o una laptop con lector de huella (Touch ID, Windows Hello, huella de Android).
- **Sin lector o dentro de un marco:** la app usa el **sensor simulado** (mantén presionado el círculo). El flujo de firma y de pago es el mismo.
- **Cliente de ejemplo:** María Hernández ya viene registrada (huella y palma simuladas, PIN `1234`).

## Flujo

1. **Registro** (pestaña Registro): datos, CLABE con dígito verificador, huella, palma opcional, PIN y límite sin PIN.
2. **Cobro** (pestaña Cobrar): teclado de monto, concepto, y se crea un cobro CoDi con folio, `nonce` y vigencia de 2 minutos.
3. **Pago:** el cliente toca el sensor. Si el monto pasa de su límite, se pide también el PIN (3 intentos).
4. **Liquidación:** orden por CoDi y liquidación por SPEI, con folio y clave de rastreo. Panel de movimientos y "Registro técnico" con cada paso.

## Qué es real y qué es simulado

| Real | Simulado |
|---|---|
| Biometría del dispositivo con WebAuthn/FIDO2 (`userVerification: required`) | CoDi, SPEI, bancos, saldos |
| El desafío es `SHA-256(folio, monto, concepto, destino, nonce, vigencia)`, así que la firma cubre el monto | Sensor de palma |
| Verificación de la firma ECDSA/RSA, del origen, de los indicadores de usuario verificado y del contador | Huella, si eliges el sensor simulado (usa una llave de software) |
| PIN con PBKDF2 (120 000 iteraciones), límite sin PIN, bloqueo a los 3 errores | Los tiempos de espera de la liquidación |
| Vigencia del cobro y protección contra cobro repetido | |

## Cómo está organizado `index.html`

1. Utilidades (formato, CLABE, íconos)
2. Almacenamiento (`localStorage`, con respaldo en memoria)
3. Criptografía y biometría: `registrarReal`, `autorizarReal`, `crearLlaveSim`, `autorizarSim`
4. **`CoDi`**: la frontera de integración. `crearCobro`, `desafio` y `liquidar` son lo único que habría que reemplazar por la integración real.
5. Vistas (cada pantalla es una función que devuelve HTML)
6. Acciones (registro, cobro, PIN, procesamiento)
7. Arranque

## Del prototipo a producción

- **CoDi/SPEI:** la integración real pasa por una institución participante (banco o IFPE) o un agregador. Hay que sustituir el objeto `CoDi`.
- **Servidor FIDO2:** hoy la verificación corre en el navegador para que la demo funcione sin backend. En producción debe correr en un servidor (por ejemplo con SimpleWebAuthn) que guarde las llaves públicas y los contadores.
- **Terminal con sensor:** una terminal certificada con lector de huella. Para "solo la palma" se necesita un lector dedicado (venas o infrarrojo) y su SDK.
- **Identificación 1:N:** pagar sin decir quién eres obliga a comparar contra una base de plantillas biométricas. Es mucho más delicado que WebAuthn (1:1) y requiere cifrado, auditoría y revisión regulatoria. Esta demo identifica por credencial.
- **Datos personales:** la biometría es dato personal sensible. Hacen falta aviso de privacidad, consentimiento expreso y un flujo de derechos ARCO (el prototipo ya incluye el borrado). Valida los detalles con asesoría legal.
- **Antifraude:** límites diarios, detección de patrones, revocación remota de llaves y alertas al cliente.

## Ideas para seguir

- Código QR de respaldo con el cobro CoDi para quien no esté registrado.
- Modo comercio con varios cajeros y corte de caja.
- Pagos entre personas ("toca para enviarme $50").
- Recibo por WhatsApp o correo.
