# Retiro y reingreso de socios

El retiro cierra el servicio y las asignaciones de medidores. Conserva el socio, sus facturas, multas, convenios, lecturas y recibos. Una deuda pendiente no impide retirarse ni reingresar; sigue disponible en Cobros.

## Regla de cierre acordada

- Fecha efectiva: hoy, según la zona horaria de Ecuador. No se registran retiros o reingresos retroactivos desde esta pantalla.
- Si faltan **más de 3 días** para terminar el mes, se permite cerrar con la lectura del **mes anterior**. Cuando faltan **3 días o menos**, se exige la lectura final del **mes actual**. Por ejemplo, en noviembre se usa octubre hasta el día 26; desde el 27 se exige noviembre. El cálculo contempla febrero, años bisiestos y enero.
- Si un medidor ya tiene lectura del mes actual, se conserva para el cierre. Un medidor asignado este mes requiere su lectura de este mes; no se usa una lectura de una asignación anterior. No se aceptan lecturas ligadas a facturas anuladas.
- La pantalla muestra el mes utilizado por cada medidor y lo guarda en la auditoría. El retiro tiene efecto hoy y conserva todos los cargos existentes. No crea, elimina ni vuelve a cobrar facturas por cambiar el mes de cierre.
- La lectura genera el **básico mensual completo, sin prorrateo**, más el exceso según la tarifa del mes. Incluso una lectura sin consumo conserva el básico.
- El retiro no cobra automáticamente: muestra la deuda para revisarla y permite cobrarla después.
- Si la lectura del mes ya existe, revise que corresponda a la lectura final física. Una factura pagada no se altera; una corrección económica requiere el procedimiento autorizado de anulación y recobro existente.
- Una factura de agua pendiente de un mes futuro bloquea el retiro hasta revisar ese cargo.

## Activación técnica

Aplicar primero la migración contable existente y después la de socios, con el backend detenido para evitar operaciones durante el cambio de rutinas. Conservar un respaldo de la base antes de desplegar en otro ambiente.

Desde `Back`:

```powershell
node scripts/run-membership-migration.js --database=NOMBRE_EXACTO_DE_LA_BASE --apply
npm start
```

La migración comprueba el nombre de la base, agrega `user_service_periods` y `meter_history.opening_reading`, registra el alta inicial de los socios activos y protege los procedimientos de lecturas y rubros globales. No cambia facturas, saldos ni pagos. Puede repetirse: no duplica las altas. Guarda las rutinas originales en `Back/tmp/membership-routines-NOMBRE.json`.

El backend comprueba tanto las columnas como las protecciones de las rutinas al arrancar. Si se vuelve a ejecutar una migración contable que reemplaza los procedimientos, ejecutar otra vez la migración de socios.

En este equipo se aplicó a `erp_agua_restaurada`. Se compararon huellas SHA-256 antes y después de 11 tablas (usuarios, medidores, asignaciones, facturas, lecturas, pagos, pagos de deuda, convenios, conceptos facturados, asistencias y auditoría): los datos anteriores se conservaron exactamente. La nueva columna de lectura de entrega queda nula para asignaciones anteriores y mantiene su cálculo previo.

## Prueba manual completa

Usar una copia de pruebas y una cuenta administradora; los cobros de esta prueba son operaciones reales en la base donde se ejecuten.

1. Crear un socio de prueba desde **Usuarios → Lista de Usuarios** y vincularle uno o dos medidores (consumo y riego). Registrar una deuda/convenio de prueba y una factura pendiente. Anotar el saldo y los números de documentos.
2. En Usuarios, pulsar **Registrar retiro**. Verificar el mes de cierre y la fecha desde la que se exige el mes actual. Escribir un motivo y pulsar **Continuar**. Si falta la lectura del mes indicado para algún medidor, debe impedir confirmar y explicar cuál falta. Al inicio de noviembre, con octubre completo, debe permitir continuar sin generar noviembre.
3. Ir a **Lecturas**, registrar la lectura final de cada medidor y comprobar el básico completo. Volver a Registrar retiro. Revisar el saldo y las lecturas. Una cuota incluida en una factura no debe sumarse otra vez como deuda libre del convenio.
4. Pulsar **Continuar**, marcar la aceptación y **Confirmar**. Si otra persona cambia un saldo o lectura entre revisión y confirmación, debe exigir revisar otra vez. El doble clic no debe registrar dos retiros.
5. Abrir **Usuarios → Retirados / Reingreso**. Debe aparecer el socio con el mismo saldo. En Historial deben constar la fecha y el motivo. Sus asignaciones deben estar cerradas.
6. Verificar que no aparezca para nuevas lecturas, nuevas asignaciones ni nuevas multas. Una asistencia histórica ya registrada debe seguir visible, bloqueada, con su explicación. El historial financiero permanece consultable.
7. Pulsar **Cobros / recibos** desde Retirados. Cobrar la deuda normalmente y abrir **Recibos / Imprimir**. Debe generar el comprobante consolidado. También probar un retirado que tenga solamente un convenio pendiente y ninguna factura: debe aparecer en Cobros y permitir seleccionar esa deuda.
8. Después de pagar todo, el socio debe seguir en Retirados con saldo cero. El enlace **Cobros / recibos** debe permitir consultar sus facturas y reimprimir los comprobantes aunque ya no esté en la lista habitual de deudores.
9. Pulsar **Reingreso**, escribir un motivo, revisar y confirmar. Debe volver a Usuarios activos, con la misma cédula, historial y cualquier deuda que aún conserve. Los medidores anteriores deben continuar retirados.
10. En **Medidores → Asignar medidor**, vincular el medidor que realmente utilizará e indicar su **lectura de entrega**. Para un medidor nuevo se admite lectura inicial cero. Registrar una lectura posterior: el consumo comienza en la lectura de entrega, no en el consumo del dueño anterior.
11. Consultar una reunión ocurrida durante un período completo de retiro: el socio reingresado no debe resultar elegible para una multa de ese período. Intentar crear cargos para un mes completo sin servicio debe ser rechazado.
12. Intentar crear otro usuario con la misma cédula de un retirado: debe indicar que se use Reingreso. Eliminar el socio o cambiar su estado directamente debe ser rechazado.

## Casos especiales

- **Retirados antiguos con medidores abiertos:** aparecen con **Completar retiro**. Cierra las asignaciones pendientes y registra auditoría sin inventar lecturas o consumos. Después habilita Reingreso. Si no existe fecha histórica de retiro, se muestra explícitamente; no se supone una fecha pasada.
- **El mismo medidor físico ya fue leído este mes:** no se reasigna hasta el siguiente mes. Se evita atribuir al nuevo socio una lectura mensual del propietario anterior. Un medidor diferente puede asignarse con su propia lectura de entrega.
- **Reingreso en un mes cuya factura ya está pagada:** no se añade una lectura a esa factura pagada. La aplicación conserva la restricción de facturación mensual existente; se debe revisar el caso antes de reanudar lecturas ese mes. No anular un pago correcto solo para eludir esta protección.
- **Cambio de medidor sin retiro del socio:** exige lectura final del medidor y motivo de retirada. El socio sigue activo y puede ser convocado a reuniones. Para salir de la junta se usa Registrar retiro del socio.
- **Historia importada:** las altas iniciales parten de `registration_date` y quedan identificadas como importadas, no verificadas. Los períodos históricos que el sistema anterior no guardó no se pueden reconstruir automáticamente.
- **Cierres contables:** un cierre que incluya hoy impide el retiro, reingreso o cambio de asignación. No se elude el cierre ni se modifica un saldo cerrado.
- **Permisos:** retiro y reingreso requieren administrador, directiva (`board`) o tesorero (`treasurer`). La lectura final mantiene los permisos existentes de Lecturas.

## Pruebas automatizadas

Desde `Back`:

```powershell
node --test
node scripts/check-user-lifecycle.js
```

La segunda prueba crea una base `erpagua_lifecycle_qa_*`, copia únicamente el esquema y las rutinas, inserta datos ficticios y elimina exclusivamente esa base temporal al terminar. Comprueba migración repetible, básicos completos, cuotas sin doble conteo, revisión desactualizada, fallo final con reversión total, bloqueos de cargos, cobro y recibo de retirados, deuda sin factura, reingreso, lectura de entrega, períodos sin servicio y regularización de retiros antiguos.

Desde `Front`:

```powershell
npx ng test --watch=false --ts-config tsconfig.membership.spec.json --include src/app/features/usuarios/user-lifecycle/user-lifecycle.spec.ts
npx ng test --watch=false --ts-config tsconfig.collections.spec.json --include src/app/features/facturas/facturas-general/facturas-general.spec.ts --include src/app/core/services/collection-attempt.service.spec.ts
npx ng build --configuration development
```

Las pruebas de interfaz comprueban aceptación explícita, token de revisión, doble clic, respuesta perdida, cambio de socio y recuperación de cobros. Las operaciones de retiro y reingreso usan una sola transacción con bloqueo del libro y registro de auditoría: si falla una escritura, se revierte todo. Estas pruebas no equivalen a una certificación contable ni sustituyen la prueba manual del equipo con sus reglas operativas.

### Resultado de la verificación local

- 26 pruebas del backend aprobadas.
- 5 pruebas de la interfaz de retiro/reingreso aprobadas.
- 12 pruebas de cobros y recuperación aprobadas, incluyendo deuda sin factura y acceso al historial de retirados sin deuda.
- Flujo de integración en MySQL temporal aprobado, con cierre contable, dos solicitudes simultáneas de retiro y fallo provocado antes de confirmar la transacción.
- Compilación de desarrollo de Angular aprobada y carga de las rutas del backend verificada.
- No se retiró, reingresó ni cobró a ningún socio real como parte de estas pruebas.

