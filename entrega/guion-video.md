# Guion del video (2 min 8 s)

Voz sintética en español de México (modelo Piper `es_MX-claude-high`, ejecutado con sherpa-onnx). Pantalla grabada de la demo real, con subtítulos.

1. Toca y Paga. Pagar con CoDi usando tu palma o tu huella.

2. CoDi no cobra comisión por transacción, pero pagar con él todavía pide abrir una app o escanear un código. Toca y Paga lo hace tan fácil como saludar.

3. Te registras una sola vez, con tu nombre, tu celular y una CLABE que se valida con su dígito verificador.

4. Después registras tu huella. En un celular con lector es la huella real, con WebAuthn. En esta demo usamos el sensor simulado.

5. Y también tu palma. Un detector de manos corre dentro de tu navegador y mide las proporciones de tus dedos. Solo se guardan veintiséis números. Tu imagen nunca se guarda.

6. Eliges un PIN y un límite. Si un pago pasa de ese monto, también se pide el PIN.

7. Ahora el comercio escribe el monto: cuarenta y cinco con cincuenta pesos, un café. Se crea un cobro CoDi con folio, número de un solo uso y vigencia de dos minutos.

8. La persona muestra la palma. La cámara la reconoce, y la biometría firma ese cobro exacto: el monto, el concepto, el folio y la cuenta destino.

9. Con el servidor conectado, la solicitud viaja por CoDi al banco de la persona, que la aprueba en su app. En esta demo el banco está simulado. Con Pey, es real.

10. Pago recibido. El recibo trae el folio, el identificador de CoDi y, en detalles técnicos, la verificación de la firma.

11. Y el comercio ve el movimiento en su historial del día.

12. Así viaja un cobro real. La palma identifica a la persona, tu servidor pide el cobro a Pey, el banco lo aprueba, y un webhook confirma el pago. La API key vive solo en el servidor.

13. Lo que debes saber. La palma por cámara es geometría de la mano, no un lector de venas, y no se ha medido con qué frecuencia confunde a dos personas. Por eso el banco funciona como segunda llave.

14. Toca y Paga. Prueba la demo y revisa el código en GitHub. Gracias.

