# Anticipos de socios

Un socio puede entregar dinero antes de ausentarse. Se registra como **saldo a favor**, sin emitir ni pagar facturas de meses futuros y sin inventar lecturas. Ejemplo: entrega $120; al completar la factura real de enero por $7, tesorería aplica $7 y quedan $113. El costo del año depende de consumos, tarifas y cargos reales: un anticipo no garantiza cubrir doce meses.

## Uso

1. Abra **Caja → Anticipos de socios**. También existe un acceso desde la cabecera de **Cobros**.
2. Busque al socio. En **Recibir anticipo**, ingrese el importe exacto que permanecerá a su favor, medio de pago, cuenta bancaria si corresponde, referencia y detalle (por ejemplo, “Anticipo para consumos de 2027”). No hay cambio: el importe confirmado se acredita completo.
3. Pulse **Revisar operación**. Confirme socio, importe, saldo anterior y saldo posterior. **Confirmar y emitir recibo** registra la operación y abre la impresión térmica directamente. Puede reimprimir desde el historial sin registrar otro ingreso.
4. Cada mes registre las lecturas y complete todos los cargos de la factura. Desde **Aplicar a facturas**, seleccione las facturas a cancelar y confirme la revisión. **La aplicación es manual por tesorería**, no automática al registrar la primera lectura. Esto evita pagar facturas antes de terminar sus cargos.
5. Elija **Saldo de facturas** para cancelar su pendiente completo, o **Solo multas o cargos** para pagar conceptos específicos y mantener el resto pendiente. Si falta dinero, registre un nuevo anticipo o reduzca la selección. El saldo restante puede cobrarse luego en efectivo u otro medio mediante Cobros. Las cuotas de convenios incluidas en una factura se descuentan también del convenio; las deudas todavía no facturadas siguen en Cuentas por cobrar.
6. **Devolver saldo** permite entregar el remanente, registrando el egreso en efectivo o banco y su comprobante. Se validan tanto el saldo del socio como los fondos de la cuenta de salida.
7. **Anular** corrige errores con motivo obligatorio y deja historial. Anular una aplicación devuelve únicamente su importe al saldo y reabre ese pendiente en las facturas correspondientes. Una devolución real al socio se registra con **Devolver saldo**, no anulando el depósito. No se permite anular un depósito cuyo importe ya no esté disponible, ni modificar períodos cerrados.
8. Si la conexión falla, use **Verificar / reintentar**. Se recupera exactamente la misma operación, incluso después de recargar la página, sin duplicar dinero. Si solo falla la impresión, el registro permanece guardado y se reimprime desde el historial.

## Integración contable

- Depósitos: una entrada en el registro monetario existente (`other_incomes`), identificada con `advance_entry_id`. Es entrada de dinero por anticipo, no facturación ni consumo devengado.
- Aplicaciones: liquidación separada (`advance_invoice_items`) y estado pagado de las facturas. No se crean nuevos ingresos ni pagos monetarios. Las consultas de cartera, cobranza por mes y portal incluyen estas liquidaciones.
- Devoluciones: salida monetaria en `expenses`, categoría **Devolución de anticipos**, identificada con el mismo vínculo.
- Saldo: suma de anticipos vigentes menos aplicaciones y devoluciones vigentes. No se guarda un saldo editable independiente.
- Reporte integral: concepto y subtotal de anticipos recibidos en anexo 1B; anexo 5 con saldos a favor al corte. Las aplicaciones no se repiten como ingresos en el anexo de caja. El reporte de cobranza por mes facturado sí reconoce las facturas canceladas con anticipo.
- Cierres: conservan los saldos a favor en la instantánea. La deuda por cobrar y el saldo a favor se muestran separados hasta que se aplica el anticipo.
- Retiro: conserva el saldo y permite aplicar o devolverlo. No acepta depósitos nuevos para un socio retirado. El reingreso utiliza la misma cuenta del socio.
- Las anulaciones de ingresos/egresos vinculados se realizan exclusivamente desde Anticipos. Todas las operaciones usan la misma exclusión transaccional del libro de caja, auditoría, revisión vigente e idempotencia.

## Activación

En `Back`, con la configuración de la base destino:

```powershell
node scripts/run-advances-migration.js --database=NOMBRE_EXACTO --apply
```

La migración agrega dos tablas y un vínculo nullable en ingresos/egresos; es repetible y no convierte ni altera importes anteriores. Reinicie el backend después de aplicarla y recargue/compile el frontend. El arranque avisa si falta la migración. En otro servidor hay que aplicarla también antes de desplegar este código.

## Prueba manual con datos de prueba

1. **Depósito:** seleccione un socio activo y registre $120 en efectivo. Resultado: saldo $120; un solo ingreso de $120; ticket del anticipo en el historial.
2. **Lectura faltante:** prepare una factura de agua de $7 para un socio con medidor pero sin lectura de ese mes. Intente aplicar saldo. Debe bloquearla indicando la lectura faltante; el saldo sigue en $120 y la factura sigue pendiente. Si tiene dos medidores, pruebe dejando uno sin lectura.
3. **Aplicación:** complete las lecturas reales y cargos; seleccione una factura cuyo total sea $7. La revisión muestra $120 − $7 = $113. Confirme. Factura pagada, saldo $113, caja sin otro ingreso. Cartera y portal ya no muestran esos $7 pendientes.
4. **Varias facturas:** seleccione dos o más facturas completas. Se cancelan todas en una operación y el comprobante contiene todas. Incluya una sin lectura: debe bloquear todo el lote.
5. **Convenio facturado:** aplique saldo a una factura con cuota de convenio. El saldo del convenio debe disminuir exactamente en esa cuota. Anule la aplicación y compruebe que se restaura.
6. **Saldo insuficiente:** seleccione facturas por más de $113. Debe rechazarse sin modificar saldos. Registre otro anticipo y vuelva a revisar.
7. **Anulación:** anule la aplicación de $7 con motivo. Saldo nuevamente $120 y factura pendiente. El comprobante anterior permanece identificable como anulado.
8. **Devolución:** devuelva $20. Saldo $100, un egreso de $20 y comprobante. Intente devolver más de $100: rechazo. Pruebe también salida por un banco sin fondos: rechazo.
9. **Reintento:** en una base de pruebas, interrumpa la conexión durante la confirmación. Recargue y use Verificar/reintentar. Debe existir un solo movimiento para la operación. Nunca registre un segundo anticipo para reemplazar uno que todavía está pendiente de verificar.
10. **Reimpresión:** reimprima desde el historial y desde el historial de facturas pagadas con anticipo. No cambia el saldo ni crea movimientos. La impresión abre el diálogo nativo; compruebe su impresora térmica y ancho de papel.
11. **Retiro:** retire al socio con saldo. Revise el aviso del saldo conservado y encuentre al retirado en Anticipos; puede aplicar a sus facturas pendientes o devolverlo. No aparece habilitado para recibir un anticipo nuevo.
12. **Reportes:** compruebe el depósito una sola vez en caja/banco; en el integral aparecen Anticipos recibidos y saldo a favor al corte. La aplicación no suma dinero recibido de nuevo. Un período cerrado no permite anulaciones de sus movimientos.

## Verificaciones automatizadas

```powershell
# Desde Back: esquema desechable, solo datos sintéticos, eliminado al finalizar.
node scripts/check-advances.js
node --test test/incomeAnnexes.test.js
node --test test/advanceReceipt.test.js

# Desde Front:
node node_modules/@angular/cli/bin/ng.js test --watch=false --ts-config tsconfig.advances.spec.json --include src/app/features/tesoreria/anticipos/anticipos.spec.ts --include src/app/core/services/advances.service.spec.ts
node node_modules/@angular/cli/bin/ng.js build --configuration development
```

Se verifica concurrencia, duplicados, saldos y caja, banco, reversiones, lecturas faltantes, cambios posteriores a la revisión, cuentas ajenas, convenio facturado, rollback tras una escritura, bloqueo por cierre, recuperación del navegador y error de impresión. La impresora física debe verificarse en el equipo del cajero.


## Aplicar solo a multas o cargos
1. En **Cobros y deudas → Anticipos de socios**, elija al socio con saldo disponible.
2. Abra **Aplicar a facturas → Solo multas o cargos**.
3. Marque la multa de sesión, minga, atraso u otro cargo facturado que desea pagar.
4. Escriba el motivo y pulse **Revisar operación**. Revise el importe aplicado, el saldo del anticipo y lo que queda pendiente de cada factura.
5. Confirme y emita el recibo térmico. El agua y los cargos no seleccionados siguen pendientes en Cobros.
6. Para completar una factura después, use Cobros o **Saldo de facturas** en Anticipos. Ambos toman únicamente el saldo restante.

Ejemplo de prueba: anticipo $90, factura $22 ($7 agua y $15 multa). Aplicar solo la multa debe dejar anticipo $75, factura pendiente $7 y recibo por $15. Cobrar luego $7 debe cerrar la factura; caja recibe únicamente esos $7 adicionales. Aplicar anticipos no vuelve a registrar el dinero como ingreso.

Se mantienen las lecturas obligatorias de todos los medidores correspondientes al mes. El recibo de aplicación detalla únicamente los cargos pagados y el pendiente resultante. El recibo del cobro posterior muestra el total original menos el anticipo ya aplicado.

Para corregir cargos o lecturas de una factura con anticipo aplicado, anule primero la aplicación. Si existen cobros o aplicaciones posteriores sobre esa factura, anúlelos primero, del más reciente al anterior. Anular el cobro del agua conserva la multa pagada; anular la aplicación restituye solo su importe al anticipo. Las cuotas de convenio no se descuentan dos veces.

### Actualización y pruebas
Ejecutar desde Back: `node scripts/run-advances-migration.js --database=NOMBRE_EXACTO --apply`, luego reiniciar backend y actualizar frontend. La migración agrega `advance_concept_items`; no reescribe movimientos previos ni importes.

Prueba de integración con base desechable y datos ficticios: `node scripts/check-advances.js`. Incluye pagos por concepto, reintentos, fallos con reversión completa, saldo de convenio, cobro del resto, caja, recibos, reportes y anulaciones. No copia ni cobra datos reales.
