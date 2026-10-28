# Guardado automático de asistencia

En **Junta y reuniones → Sesiones y asistencia**, cada selección guarda un socio y aplica o retira su multa inmediatamente. Se eliminó la dependencia del botón de guardado final. Las observaciones se copian localmente con cada edición y se envían tras 600 ms sin escribir; seguir escribiendo durante la petición conserva la última versión.

## Qué ve el operador

- **Sin registrar**: todavía no existe asistencia confirmada para ese socio. El antiguo valor predeterminado «sí» ya no se muestra como asistencia registrada. Seleccione una opción; no se marca automáticamente al resto.
- **Guardando / Pendiente**: el cambio aún no está confirmado por el servidor.
- **Guardado**: el servidor confirmó asistencia y multa en una misma transacción.
- **Verificar pendientes**: vuelve a consultar el servidor y reintenta únicamente cambios compatibles con el estado y las tarifas originales. También se verifica al recuperar la conexión o volver a entrar.
- **Descartar pendiente**: elimina únicamente el intento local, con confirmación. No revierte una asistencia ni una multa ya guardadas.

Los pendientes se conservan por reunión, cuenta y servidor en el mismo navegador. No son una copia remota: borrar los datos del navegador, utilizar modo privado o cambiar de equipo puede perder los cambios que aún no llegaron al servidor. Se advierte al salir con pendientes y cuando el almacenamiento local falla. No se muestra «Guardado» solo por escribir en el navegador.

## Integridad

`POST /api/attendance/record/:meetingId` recibe un solo `record` con `expected` (estado y observación anteriores), `application_month`, `fine_amount` y `late_fine_amount`. Reutiliza la transacción y el bloqueo contable del guardado de asistencia, conserva la auditoría e impide modificar socios no habilitados, facturas protegidas y períodos cerrados. Un reintento de un estado ya aplicado no crea otra multa ni otra auditoría. Cambiar falta por atraso reemplaza el importe.

Una respuesta perdida se verifica antes de reenviar. Si otro operador corrigió el registro, o cambiaron el mes o las tarifas, el pendiente permanece visible para revisión; no se impone sobre el dato nuevo. El guardado anterior por lote continúa disponible para clientes anteriores, con su revisión y confirmación originales.

## Activación

Actualizar y reiniciar el backend, y servir el frontend compilado. Esta mejora no añade tablas ni requiere una migración adicional; presupone las migraciones previas de asistencia, atrasos y períodos de servicio.

## Prueba manual (con socios y sesión de prueba)

1. Abra una sesión con multa por falta $15 y atraso $1. Seleccione **Faltó** en un socio habilitado: debe pasar de Guardando a Guardado y aparecer una multa de $15.
2. Recargue: debe conservar la selección. Cambie a **Atrasó**: el concepto queda en $1, sin sumar ambas multas. Cambie a **Asistió** o **Justificado**: se retira esa multa.
3. Escriba una observación, espere un momento y recargue. Debe conservar el texto completo, incluso si siguió escribiendo durante el guardado.
4. Corte la conexión después de cargar la lista y cambie otro socio. Debe mostrar Pendiente y ofrecer verificación, nunca simular Guardado. Restablezca la conexión o pulse **Verificar pendientes**.
5. Si cierra con un pendiente, vuelva con la misma cuenta, navegador y reunión: se recupera y contrasta con el servidor. Si el primer intento sí llegó, no se duplica la multa.
6. Abra la reunión en dos sesiones y cambie el mismo socio a estados distintos: una edición desactualizada debe quedar pendiente para revisión. No debe sobreescribir la primera silenciosamente.
7. Compruebe que los socios con facturas pagadas o períodos cerrados continúan bloqueados.

## Verificación automatizada

Desde `Back`: `node scripts/check-attendance-late.js`. Usa únicamente un esquema temporal con datos ficticios y lo elimina al terminar.

Desde `Front`: `node node_modules/@angular/cli/bin/ng.js test --watch=false --ts-config tsconfig.meetings.spec.json --include src/app/features/directiva/reuniones/tomar-asistencia.spec.ts --include src/app/features/directiva/reuniones/lista-reuniones.spec.ts --include src/app/core/services/attendance-pending.service.spec.ts`.
