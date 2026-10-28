# Atrasos en sesiones y mingas

## Uso

1. En **Reuniones y Asistencia → Configurar Multas**, edite la tarifa: ahora separa **Inasistencia** y **Atraso**. El atraso empieza en $1.00; admite $0.00 para registrar atrasos sin sanción económica.
2. Al crear una sesión, seleccione la tarifa y revise **Multa por atraso de esta sesión**. Se copia el valor configurado; puede ajustarse antes de registrar asistencia. La sesión conserva ese valor aunque posteriormente cambie la configuración general.
3. En **Control de Asistencia**, marque **Atrasó** y espere el indicador **Guardado**. La selección se guarda automáticamente y aplica la multa a la factura del mes elegido; sus recibos la identifican como multa por atraso. Vea [guardado automático y recuperación](asistencia-guardado-automatico.md).
4. Para corregir una falta por atraso, cambie **Faltó → Atrasó**: se sustituye la multa y se registra la corrección en la auditoría; no se suman ambas. **Asistió** o **Justificado** retiran la multa de esa sesión.
5. Si hay asistencia o multas registradas, la tarifa de esa sesión queda bloqueada. Un aumento para nuevas sesiones se hace en **Configurar Multas**. Los atrasos no se infieren automáticamente: un responsable debe marcarlos.

Se conservan los bloqueos de socios retirados/exentos, facturas pagadas o con abonos, facturas anuladas y períodos cerrados. Cada guardado individual confirma asistencia y multa juntas o revierte ambas. Se verifican el estado anterior, el mes y las tarifas. El endpoint anterior por lote mantiene su revisión y confirmación para clientes anteriores.

## Despliegue

Con el backend detenido, desde `Back`, usando la configuración del entorno correspondiente:

```powershell
node scripts/run-attendance-late-migration.js --database=NOMBRE_BASE --apply
```

La migración es repetible: añade `fine_configurations.late_amount`, `meetings.late_fine_amount` y el estado `late` a `attendance.attended`. Los valores nuevos parten de $1.00; no crea multas ni altera facturas, pagos o estados históricos de asistencia. Verifica las huellas de esas tablas antes y después. Reinicie el backend y despliegue el frontend compilado en conjunto. El backend detecta y avisa si falta esta migración.

## Prueba manual en un entorno de pruebas

1. Cree una sesión con falta $5.00 y atraso $1.00; marque un socio habilitado como **Atrasó** y confirme: la factura debe sumar $1.00 una sola vez.
2. Guarde nuevamente sin cambios: no debe agregar otra multa.
3. Corrija a **Faltó**: queda $5.00 por esa sesión. Vuelva a **Atrasó**: queda $1.00, no $6.00. Corrija a **Justificado**: queda $0.00 por esa sesión. Los demás conceptos de la factura se conservan.
4. Cambie la configuración de atraso a $2.00 y cree otra sesión: la nueva usa $2.00; la primera conserva $1.00.
5. Revise el detalle de la factura, el recibo y el portal del socio: deben identificar el atraso y su importe.
6. Con una factura cobrada o un período cerrado, confirme que no se puede modificar la asistencia vinculada.

## Verificación automatizada

```powershell
# Desde Back: esquema desechable con datos ficticios, sin modificar registros originales
node scripts/check-attendance-late.js
node --test test/attendanceFines.test.js test/fine-month-policy.test.js test/databaseSchema.test.js test/collectionReceipt.test.js
# Desde Front
node node_modules/@angular/cli/bin/ng.js test --watch=false --ts-config tsconfig.meetings.spec.json --include src/app/features/directiva/reuniones/lista-reuniones.spec.ts --include src/app/features/directiva/reuniones/tomar-asistencia.spec.ts
```
