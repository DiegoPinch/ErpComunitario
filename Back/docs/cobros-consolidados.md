# Cobros consolidados: implementación y verificación

Los botones de cobro usan la misma operación, tanto para una factura como para una selección o toda la deuda. Antes de confirmar, `/payments/quote` calcula en el servidor el listado y el total. Las cuotas ya incluidas en facturas se restan del saldo disponible para abonos directos, para evitar cobrarlas dos veces.

## Registro del dinero

`collectCombinedPayment` conserva el bloqueo del libro financiero y ejecuta dentro de una sola transacción: cabecera del cobro, pagos de facturas, abonos, estados de facturas, saldos de convenios y auditoría con una copia completa del comprobante. Si cualquiera falla antes de confirmar, se revierte toda la operación. El servidor vuelve a comprobar usuario, documentos, saldo y total al confirmar.

El navegador guarda la solicitud antes de enviarla. Un reintento conserva su clave de idempotencia y sus importes. El servidor devuelve el cobro ya registrado cuando la solicitud coincide; rechaza reutilizar esa clave con otros datos. Una respuesta perdida deja visible la opción **Verificar / reintentar**, también después de recargar la página. La recuperación está separada por cajero; otra pestaña no puede borrar un intento diferente al que resolvió.

## Comprobante e historial

Al confirmar un cobro se abre directamente el diálogo de impresión del navegador con el PDF completo. **Recibos / Imprimir** también imprime directamente, sin visor modal. La carga del PDF tiene un límite de espera y los errores permiten reintentar desde el historial sin registrar otro pago.

`GET /payments/collections/user/:userId` devuelve el historial y `GET /payments/collections/:collectionId/receipt` genera un único PDF con todos los movimientos. Cada factura o abono usa el diseño térmico en blanco y negro de las facturas, con ancho de 204 puntos (72 mm imprimibles para POS-80C) y altura ajustada al contenido. Los detalles extensos continúan en otra página del mismo ancho. El resumen total aparece una sola vez, al final. El archivo se termina en memoria antes de enviarse. No se abren múltiples ventanas ni se programan impresiones por temporizador. Se accede desde **Recibos / Imprimir**, junto a **Ver Historial / Tablas**.

Los nuevos cobros guardan en la auditoría los conceptos, lecturas e identidad usados en el recibo. Las reimpresiones conservan ese contenido y reflejan las anulaciones posteriores. Los cobros anteriores que carecen de esa copia usan los datos disponibles. Antes de generar el PDF se verifica que la suma de movimientos coincida con el total y con recibido menos cambio.

La impresora y la descarga no participan en la transacción de dinero. Si fallan después de confirmar, el cobro permanece registrado y el comprobante se puede recuperar por su número desde el historial, sin repetir el pago. No se promete que el hardware imprima siempre; se conserva la operación y la posibilidad de reimprimir.

## Pruebas reproducibles

### Lecturas obligatorias antes de cobrar

La revisión y el guardado rechazan una factura de agua si falta alguna lectura de los medidores asignados al socio durante el mes facturado. Se utiliza el historial de asignaciones, incluyendo el mes de retiro; un medidor instalado después no bloquea facturas anteriores. Consumo cero con lectura registrada es válido. Usuarios sin medidores en ese mes y abonos directos a convenios no requieren lecturas. Si una selección contiene una factura incompleta, no se cobra parcialmente el resto.

Verificación en una base temporal con datos sintéticos: `node scripts/check-collection-readings.js` desde `Back`. Cubre falta total/parcial de lecturas, cambios después de revisar, cobro total, períodos de asignación, retiro e idempotencia. No escribe registros en la base original.

Desde `Back`:

```powershell
node --test
node scripts/check-collection-atomicity.js
```

La segunda prueba necesita MySQL y permisos para crear un esquema temporal. Solo lee la estructura de la base configurada; crea un esquema `erpagua_collection_qa_<aleatorio>` con datos sintéticos, lo usa y lo elimina en `finally`. No introduce cobros en la base original. Comprueba:

- 120 facturas y 40 deudas: total 1.040, recibido 1.100 y cambio 60.
- Fallo inyectado en la factura 60: cero pagos o cobros persistidos.
- Dos solicitudes simultáneas y reintento: un único cobro.
- Misma clave con otros importes y nueva clave para facturas pagadas: rechazo.
- Cuota facturada 15 más saldo libre 85: total 100 y saldo final cero.
- Total modificado antes de confirmar: rechazo.
- Reimpresión conserva descripciones; anulación aparece en el comprobante.

Desde `Front`:

```powershell
node node_modules/@angular/cli/bin/ng.js build --configuration development
node node_modules/@angular/cli/bin/ng.js test --watch=false --ts-config=tsconfig.collections.spec.json --include=src/app/features/facturas/facturas-general/facturas-general.spec.ts --include=src/app/core/services/collection-attempt.service.spec.ts --include=src/app/core/services/pdf-print.spec.ts
```

La configuración específica permite probar el módulo sin los errores de importación preexistentes en pruebas de otros módulos. Se verifican doble clic, respuesta perdida, solicitud congelada, almacenamiento fallido, recuperación al recrear el servicio, separación de cajeros y reimpresión sin otro cobro.

El PDF sintético se genera en `tmp/pdfs/cobro-masivo-qa.pdf`. Con el formato térmico se verificaron los 160 identificadores únicos en 160 tickets dentro de un mismo archivo, el ancho imprimible y un solo resumen total. También se revisaron visualmente tickets con lecturas, conceptos de varias líneas y abonos. Los cambios no requieren una migración adicional: utilizan `payment_collections` y `financial_audit_log` ya existentes. Para aplicar la versión deben publicarse juntos el backend y el frontend.
