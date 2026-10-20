from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output' / 'documentacion_venta'
OUT.mkdir(parents=True, exist_ok=True)

def document(title, subtitle, code):
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Inches(8.27), Inches(11.69)
    s.top_margin = s.bottom_margin = Inches(.72)
    s.left_margin = s.right_margin = Inches(.8)
    s.footer_distance = Inches(.32)
    for name in ['Normal','Title','Subtitle','Heading 1','Heading 2','List Bullet','List Number']:
        st=d.styles[name]; st.font.name='Calibri'; st.font.color.rgb=RGBColor(0,0,0)
        st.paragraph_format.space_after=Pt(7)
    for st in d.styles:
        for border in list(st.element.iter(qn('w:pBdr'))):
            border.getparent().remove(border)
    st=d.styles['Normal']; st.font.size=Pt(11); st.paragraph_format.line_spacing=1.08
    for name,size in [('Title',27),('Subtitle',13),('Heading 1',17),('Heading 2',12)]:
        d.styles[name].font.size=Pt(size)
    d.styles['Title'].paragraph_format.space_after=Pt(10)
    for name in ['Heading 1','Heading 2']:
        d.styles[name].paragraph_format.space_before=Pt(12)
        d.styles[name].paragraph_format.keep_with_next=True
    d.core_properties.title=title+' YakuGest'
    d.core_properties.subject=subtitle
    d.core_properties.author=''
    d.core_properties.keywords='YakuGest, ERPAGUA, documentación de entrega'
    p=d.add_paragraph(title,'Title')
    d.add_paragraph(subtitle,'Subtitle')
    p=d.add_paragraph(code+'  |  Edición documental 1.0  |  30 de septiembre de 2026')
    p.runs[0].font.size=Pt(9)
    f=s.footer.paragraphs[0]; f.alignment=WD_ALIGN_PARAGRAPH.RIGHT
    r=f.add_run('YakuGest  |  '+code+'  |  ');r.font.size=Pt(9)
    fld=OxmlElement('w:fldSimple');fld.set(qn('w:instr'),'PAGE');f._p.append(fld)
    return d

def p(d,text): return d.add_paragraph(text)
def h(d,text): return d.add_heading(text,2)
def page(d,title): d.add_page_break(); d.add_heading(title,1)
def steps(d,items):
    for i,t in enumerate(items,1):
        par=d.add_paragraph();par.paragraph_format.left_indent=Inches(.18);par.paragraph_format.first_line_indent=Inches(-.18)
        par.add_run(str(i)+'. ').bold=True;par.add_run(t)
def bullets(d,items):
    for t in items:d.add_paragraph(t,'List Bullet')
def table(d,headers,rows,widths):
    t=d.add_table(rows=1,cols=len(headers));t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False
    for c,w in zip(t.columns,widths):c.width=Inches(w)
    for cell,w in zip(t.rows[0].cells,widths):cell.width=Inches(w)
    for i,x in enumerate(headers):t.rows[0].cells[i].text=x
    repeat=OxmlElement('w:tblHeader');t.rows[0]._tr.get_or_add_trPr().append(repeat)
    for row in rows:
        cells=t.add_row().cells
        for c,x,w in zip(cells,row,widths):c.text=str(x);c.width=Inches(w)
    pr=t._tbl.tblPr
    borders=OxmlElement('w:tblBorders')
    for edge in ['top','left','bottom','right','insideH','insideV']:
        e=OxmlElement('w:'+edge);e.set(qn('w:val'),'single');e.set(qn('w:sz'),'4');e.set(qn('w:color'),'D9D9D9');borders.append(e)
    pr.append(borders)
    for ri,row in enumerate(t.rows):
        cant=OxmlElement('w:cantSplit');row._tr.get_or_add_trPr().append(cant)
        for ci,c in enumerate(row.cells):
            c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
            tcpr=c._tc.get_or_add_tcPr();m=OxmlElement('w:tcMar')
            for edge in ['top','left','bottom','right']:
                e=OxmlElement('w:'+edge);e.set(qn('w:w'),'85');e.set(qn('w:type'),'dxa');m.append(e)
            tcpr.append(m)
            sh=OxmlElement('w:shd');sh.set(qn('w:fill'),'E7EDF2' if ri==0 else 'FFFFFF');tcpr.append(sh)
            for para in c.paragraphs:
                para.paragraph_format.space_after=Pt(2);para.paragraph_format.space_before=Pt(2)
                for run in para.runs:run.font.size=Pt(10);run.bold=ri==0
    d.add_paragraph().paragraph_format.space_after=Pt(0)
    return t
def fields(d,items):
    for x in items:p(d,x+': [COMPLETAR]')
def signatures(d):
    h(d,'Por el proveedor')
    p(d,'Firma: __________________________________________')
    p(d,'Nombre y cargo: [COMPLETAR]     Identificación: [COMPLETAR]')
    p(d,'Fecha: [COMPLETAR]')
    h(d,'Por el cliente')
    p(d,'Firma: __________________________________________')
    p(d,'Nombre y cargo: [COMPLETAR]     Identificación: [COMPLETAR]')
    p(d,'Fecha: [COMPLETAR]')

# MANUAL
d=document('Manual de usuario','YakuGest sistema de gestión de agua','MU 01')
p(d,'Este manual guía al personal de la organización en el registro de socios, medidores y lecturas, el cobro de valores y el control de caja. También describe las tareas de directiva, inventario, reportes y respaldos. Utilice únicamente las funciones habilitadas en su cuenta y en la entrega contratada.')
fields(d,['Organización usuaria','Versión del software entregada','Dirección de acceso al sistema','Responsable del sistema','Canal de soporte'])
h(d,'Cómo utilizar este manual')
p(d,'Los nombres de menús y botones aparecen tal como se usan en YakuGest. Una ruta como «Caja > Registrar Egreso» indica primero el menú y luego la opción. Antes de guardar, revise persona, período, monto y cuenta. Espere la confirmación y compruebe el resultado en la consulta correspondiente.')
table(d,['Contenido','Página'],[
('Acceso y perfiles','2'),('Socios y medidores','3'),('Tarifas y lecturas','4'),('Facturación y cobros','5'),('Caja y cuentas bancarias','6'),('Reuniones e inventario','7'),('Reportes y control contable','8'),('Respaldos y consulta del socio','9'),('Rutinas y solución de problemas','10')],[5.55,.95])
p(d,'Distinga los socios o clientes del servicio de agua de los usuarios del sistema: registrar a un socio no equivale a crearle una cuenta administrativa.')

page(d,'Acceso y perfiles')
h(d,'Ingresar y cerrar la sesión')
steps(d,['Abra en el navegador la dirección entregada por el proveedor. Compruebe que corresponde a su organización.','Escriba su Usuario y Contraseña e ingrese. El sistema mostrará las opciones correspondientes a su perfil.','Si no puede ingresar, verifique mayúsculas, datos de acceso y conexión. Solicite al administrador que revise el estado de la cuenta; no comparta contraseñas.','Al terminar, seleccione Cerrar Sesión y confirme con Salir. Cierre también la ventana del navegador en equipos compartidos.'])
h(d,'Menús según el perfil')
p(d,'La navegación distingue administradores y miembros de directiva. La siguiente referencia describe los menús visibles; una acción también puede estar limitada por el estado del registro o por controles del servidor.')
table(d,['Perfil','Menús principales'],[
('Administrador','Acceso a todos los grupos de menús y a Usuarios del Sistema.'),
('Presidencia','Dashboard, usuarios, medidores, reuniones, configuración, inventario, reportes y respaldos.'),
('Tesorería','Dashboard, caja, facturación, rubros adicionales, lecturas y reportes.'),
('Secretaría','Usuarios, medidores, lecturas y reuniones.'),
('Otros miembros de directiva','Dashboard, usuarios, medidores, reuniones y reportes.')],[1.6,4.9])
h(d,'Crear o actualizar un acceso administrativo')
steps(d,['Como administrador, entre a Configuración > Usuarios del Sistema y seleccione Nuevo Acceso.','Vincule la persona correspondiente. Complete el nombre de usuario, la contraseña y el rol técnico; revise Cuenta Activa.','Pulse Guardar Acceso y valide los menús con la persona autorizada. Entregue la contraseña por un canal privado.'])
p(d,'El Dashboard resume información de la operación. Para confirmar una diferencia, consulte el detalle y el período del módulo correspondiente.')

page(d,'Socios y medidores')
h(d,'Registrar un socio')
steps(d,['Entre a Usuarios > Lista de Usuarios y pulse Nuevo Usuario.','Complete Cédula, Nombres y Apellidos. Añada dirección, teléfono y correo cuando disponga de ellos.','Revise la casilla Exento de Trabajos / Mingas y Multas de Asistencia. Actívela solo cuando exista una decisión válida de la organización.','Pulse Guardar. Busque nuevamente a la persona y verifique que sus datos estén correctos. Antes de crear otro registro, descarte que ya exista.'])
h(d,'Crear un medidor')
steps(d,['Entre a Medidores > Lista de Medidores y seleccione Nuevo Medidor.','Revise el código automático. Seleccione el tipo de servicio y registre la lectura inicial y la fecha de instalación.','Pulse Guardar y verifique el medidor en la lista. La lectura inicial debe corresponder al equipo instalado.'])
h(d,'Vincular el medidor al socio')
steps(d,['Abra Medidores > Asignar Medidor y seleccione al socio correcto.','Utilice Asignar Existente para elegir un medidor disponible, o Crear y Vincular para registrar y asociar uno nuevo.','Revise código, tipo, lectura inicial y fecha de vinculación. En el flujo de medidor existente, confirme con Confirmar Vínculo.','Compruebe que el equipo aparezca vinculado al socio. Si tiene varios medidores, identifique cada uno antes de registrar lecturas.'])
h(d,'Verificación antes del primer período')
bullets(d,['Cada socio debe tener sus datos de identificación revisados.','El código del medidor debe coincidir con el equipo físico y con su titular.','La tarifa debe corresponder al tipo de medidor.','Los cambios de titular, retiro o reemplazo deben revisarse con el responsable para conservar el historial. No reutilice una lectura anterior para disimular un cambio de equipo.'])
p(d,'Resultado esperado: el socio y sus medidores quedan disponibles en el módulo de lecturas, con el vínculo y la lectura inicial correctos.')

page(d,'Tarifas y lecturas')
h(d,'Definir la tarifa de consumo')
steps(d,['Abra Configuración > Tarifas y seleccione Nueva Tarifa.','Complete Tipo de Medidor, Límite Base en m³, Precio Base y Precio Exceso. Utilice los valores aprobados por la organización.','Guarde y revise los valores antes de registrar el siguiente período. Consulte al responsable antes de modificar una tarifa usada en facturación.'])
h(d,'Registrar la lectura del período')
steps(d,['Entre a Lecturas > Registrar Lectura. Revise el mes presentado en Confirmación de Periodo. Si no corresponde, cierre el aviso con NO, CAMBIAR MES y seleccione el mes correcto en la pantalla.','Seleccione el socio y el medidor. Compare su código con la hoja o evidencia de lectura.','Revise la lectura anterior e ingrese la lectura actual acumulada del medidor, no únicamente el consumo del mes.','Compruebe la diferencia entre ambas lecturas y el importe mostrado. La lectura actual no puede ser menor que la anterior.','Guarde la lectura y espere el mensaje de confirmación. Compruebe el estado del medidor y revise la factura del período en Facturas Emitidas.','Continúe con los medidores pendientes del mismo mes. Revise el resumen antes de dar por terminada la jornada.'])
h(d,'Ejemplo de lectura')
p(d,'Ejemplo ilustrativo: una lectura anterior de 125 m³ y una lectura actual de 139 m³ representan un consumo de 14 m³. El valor a cobrar depende de la tarifa y los conceptos configurados; este ejemplo no establece un precio comercial.')
h(d,'Corregir una lectura')
p(d,'Consulte primero el socio, medidor y mes registrados. Si la pantalla permite editar, rectifique el dato y verifique el resultado en la factura. Si la operación está bloqueada, solicite la revisión del responsable; no cree otro socio, medidor o cobro para compensar el error.')
h(d,'Rubros adicionales')
p(d,'En Rubros Adicionales > Definir Rubros revise los conceptos aplicables y su período. Confirme su efecto en el detalle de facturación. Coordine los rubros ligados a reuniones con el registro de asistencia para evitar duplicar cargos.')

page(d,'Facturación y cobros')
h(d,'Revisar la deuda antes de cobrar')
steps(d,['Abra Facturación > Facturas Emitidas y seleccione al socio.','Seleccione el mes, los meses o las deudas que corresponda cobrar. Revise el Resumen de Facturación y sus conceptos.','Compare el total de la selección con lo acordado con el socio. Cobrar Deuda Total incluye los valores pendientes presentados por esa acción; úselo solo después de revisarlos.'])
h(d,'Procesar el pago')
steps(d,['Abra la confirmación de cobro y elija el Método de Pago.','Para efectivo, ingrese Efectivo Recibido y compruebe Su Vuelto. El efectivo debe cubrir el total seleccionado.','Para un medio distinto de efectivo, seleccione Cuenta Bancaria Destino y registre la referencia del comprobante. Verifique la recepción del dinero por el procedimiento de la organización.','Pulse Procesar Cobro una sola vez y espere la respuesta. Si la conexión falla, consulte el historial antes de repetir.','Verifique el pago, el saldo pendiente y el comprobante. Imprima o entregue el comprobante disponible al socio.'])
h(d,'Cuentas por cobrar y abonos')
p(d,'Entre a Facturación > Cuentas por cobrar para registrar obligaciones como deudas históricas o instalaciones. Seleccione al socio, describa el concepto y registre el monto total. Compruebe que esa obligación no esté ya incluida en una factura.')
p(d,'Para un abono, seleccione la obligación y use Registrar Abono. Indique monto, medio de pago y, cuando corresponda, cuenta y referencia. Revise el nuevo saldo y el historial; desde allí puede imprimir el ticket disponible.')
h(d,'Revisar o anular un pago')
p(d,'Consulte el historial e identifique el pago por socio, fecha, monto y comprobante. La acción Anular Pago o Anular debe utilizarse por una persona autorizada, con el motivo requerido y dentro de un período que permita la operación. Verifique después el saldo y el registro de la anulación.')
p(d,'Anular registra una reversión en el sistema; no devuelve por sí mismo efectivo ni ejecuta una transferencia bancaria. Documente por separado cualquier devolución real. Una factura pendiente tampoco equivale a un recibo pagado.')

page(d,'Caja y cuentas bancarias')
h(d,'Preparar cuentas y saldos iniciales')
p(d,'En Caja > Cuentas Bancarias, pulse Nueva Cuenta y registre institución financiera, número, tipo, saldo inicial y estado. Revise el dato con el soporte bancario antes de guardarlo. No registre nuevamente el mismo saldo como ingreso extraordinario.')
h(d,'Registrar un egreso')
steps(d,['Abra Caja > Registrar Egreso y pulse Nuevo Egreso.','Seleccione categoría, fecha, monto y método de pago. Si corresponde, elija la cuenta bancaria.','Complete referencia y descripción para identificar el soporte. Compruebe importe y origen de fondos.','Pulse Guardar Egreso y verifique el movimiento. Para consultar otros días, ajuste el rango de fechas.'])
p(d,'Las categorías se administran en Configuración > Categorías Egresos. Use categorías consistentes para que los reportes permitan comparar gastos.')
h(d,'Registrar otros ingresos')
p(d,'Abra Caja > Ingresos Extraordinarios. Registre concepto, monto, fecha y dónde se encuentra el dinero. Si es bancario, seleccione la cuenta y agregue la referencia disponible. Use esta función para ingresos distintos de los cobros ya registrados en facturación o cuentas por cobrar.')
h(d,'Revisar el estado de caja')
steps(d,['Abra Caja > Dashboard Caja para consultar saldo global, efectivo, cuentas bancarias y deuda.','Compare el efectivo con el dinero contado y las cuentas con los soportes bancarios del período.','Investigue diferencias mediante los movimientos y reportes. No registre un ingreso o egreso ficticio para hacer coincidir los saldos.'])
h(d,'Generar un informe de período')
p(d,'En Caja > Cortes Contables complete el título, las fechas Desde y Hasta, el dinero físico en caja y las observaciones. Seleccione Calcular y Guardar y revise el informe resultante. Este informe y el cierre contable del módulo de reportes son operaciones distintas; verifique cuál necesita realizar.')
p(d,'Los traspasos entre caja y bancos cambian la ubicación del dinero. Al revisar informes, no los interprete como nuevos ingresos o gastos globales.')

page(d,'Reuniones e inventario')
h(d,'Crear una reunión y registrar asistencia')
steps(d,['En Reuniones y Asistencia > Lista de Reuniones, registre el evento y revise fecha, tarifa y mes de facturación de las multas. La fecha del evento y el mes de factura son datos independientes.','Seleccione un mes habilitado por el sistema. Los cierres y pagos existentes pueden impedir elegir o modificar un período.','Abra la asistencia del evento y registre el estado de cada socio. Revise las exenciones y los bloqueos.','Pulse Guardar Asistencia, revise el resumen y confirme con el motivo solicitado. Verifique los cargos resultantes antes de cobrar.'])
p(d,'Un evento con asistencia registrada tiene restricciones para eliminarse o cambiar mes, fecha o tarifa. Las facturas pagadas, con abonos vigentes, anuladas o de período cerrado pueden bloquear cambios de asistencia.')
p(d,'Si necesita corregir un período abierto ya cobrado, coordine con tesorería la anulación autorizada de los pagos afectados. Después pulse Actualizar bloqueos, corrija con motivo y verifique el importe antes de volver a cobrar. La anulación por sí sola no implica una devolución física.')
h(d,'Directiva y multas')
p(d,'En Configuración > Directivas registre y revise las administraciones y sus integrantes. Mantenga los cargos actualizados para la operación. En Reuniones y Asistencia > Configurar Multas revise nombre, tipo de multa, monto y descripción conforme a lo aprobado por la organización.')
h(d,'Registrar bienes y suministros')
steps(d,['Abra Inventario y Bienes > Administrar Inventario y pulse Nuevo Ítem.','Complete código, nombre, categoría, unidad de medida, stock inicial, stock mínimo y descripción. Guarde y compruebe el registro.','Abra los movimientos del artículo en Kardex. Registre el tipo de movimiento, cantidad, costo unitario, referencia y motivo según corresponda.','Verifique el saldo y conserve el soporte. Compare periódicamente las existencias del sistema con el conteo físico.'])
p(d,'Registrar una entrada de inventario y pagar una compra son hechos relacionados pero distintos. Revise ambos registros cuando corresponda; no suponga que uno acredita automáticamente el otro.')

page(d,'Reportes y control contable')
h(d,'Consultar y exportar')
steps(d,['Entre a Reportes > General o Reportes > Financieros.','Seleccione el reporte y complete sus filtros de mes, fechas, socio o cuenta, según la opción.','Genere la consulta y revise encabezado, período y totales. Utilice PDF o Excel cuando estén disponibles para ese reporte. Compruebe el archivo descargado antes de compartirlo.'])
table(d,['Reporte','Cómo interpretar el resultado'],[
('General','Directorios de usuarios y medidores, usuarios activos e historial de lecturas por usuario.'),
('Cobranza por mes facturado','Agrupa por mes de factura e incluye pagos vigentes posteriores a ese mes. No representa necesariamente el saldo histórico a fin de mes.'),
('Cuentas por cobrar por usuario','Presenta cartera según el corte seleccionado. Para reproducir un cierre guardado, consulte su instantánea.'),
('Cuadre de Caja y Arqueo de Recaudación','Compara efectivo contado con el esperado de la jornada. El saldo acumulado se muestra como referencia.'),
('Auxiliar de Cuentas Bancarias','Permite revisar movimientos y saldos por cuenta y período.'),
('Estado Integral Contable y Cierre','Resume movimientos y anexos; permite revisar la información asociada al cierre.')],[2.3,4.2])
h(d,'Arqueo de una jornada')
p(d,'Seleccione la fecha de recaudación y cuente el efectivo físico. Registre el valor y la observación solicitada. Revise la diferencia y guarde el conteo con el responsable. El arqueo deja una constancia; no ajusta por sí mismo el saldo. Si los movimientos cambian después, revise el aviso y actualice el conteo conforme al procedimiento interno.')
h(d,'Antes de cerrar un período')
p(d,'Verifique lecturas, facturas, pagos, anulaciones, egresos, ingresos, efectivo y bancos. Resuelva diferencias y genere un respaldo. La persona autorizada debe revisar las fechas y el resultado antes de confirmar el cierre contable. Un período cerrado puede impedir modificaciones posteriores.')
p(d,'Conserve el informe y la instantánea del cierre aprobado. Un reporte recalculado más adelante puede reflejar cambios posteriores y no sustituye esa evidencia.')

page(d,'Respaldos y consulta del socio')
h(d,'Descargar un respaldo')
steps(d,['Abra Seguridad y Respaldos y pulse Descargar Respaldo Seguro.','Espere la confirmación y localice el archivo respaldo_erp_FECHA.enc en las descargas del navegador.','Compruebe que el archivo exista y tenga contenido. Guarde una copia en el medio autorizado, con acceso restringido y fecha identificable.','Registre fecha, responsable y ubicación. Coordine con soporte una prueba de recuperación en un entorno separado.'])
p(d,'Aunque la pantalla diga Respaldo Local, el navegador debe poder comunicarse con el servidor. Una instalación local puede usar la red interna; una instalación remota necesita conectividad hasta su servidor.')
h(d,'Enviar un respaldo por correo')
p(d,'La opción Enviar por Correo utiliza el destinatario configurado en la instalación. Requiere servicio de correo configurado y conexión disponible. Espere la confirmación y compruebe la recepción con el responsable. Si falla, conserve el respaldo descargado y reporte el mensaje.')
p(d,'La recuperación del archivo cifrado corresponde al personal técnico y requiere los medios de descifrado de la instalación. No cambie la extensión ni publique el archivo. El responsable debe custodiar por separado los elementos necesarios para restaurarlo.')
h(d,'Consultar información como socio')
steps(d,['Abra la dirección de consulta facilitada por la organización, correspondiente a la ruta /consulta.','Ingrese la cédula para consultar las facturas, pagos, asistencias y deudas asociadas que presente el portal.','Revise los estados: un documento pendiente o anulado no demuestra un pago vigente.','Use Imprimir si requiere una copia; se abrirá el diálogo del navegador. Al terminar, cierre la consulta y el navegador si el equipo es compartido.'])
p(d,'La consulta por cédula es de solo lectura y no utiliza una cuenta administrativa. La cédula por sí sola no acredita identidad: quien conozca ese número puede consultar la información asociada. La organización debe definir expresamente si habilita esta modalidad y quién atiende consultas sobre los datos publicados.')
h(d,'Contactos operativos')
fields(d,['Responsable de respaldos','Ubicación autorizada de copias','Responsable de recuperación','Canal para consultas de socios'])

page(d,'Rutinas y solución de problemas')
h(d,'Lista de verificación de operación')
bullets(d,['Al iniciar: confirme acceso, fecha, período y disponibilidad de la información.','Durante el cobro: revise socio, deuda seleccionada, medio de pago y comprobante.','Al finalizar la jornada: contraste cobros, egresos, efectivo y bancos; registre el arqueo correspondiente.','Al terminar el período: revise lecturas pendientes, cartera, cargos y reportes antes del cierre autorizado.','Según la frecuencia acordada: genere y custodie respaldos, y revise accesos del personal que cambió de funciones.'])
table(d,['Situación','Qué hacer'],[
('No aparece un menú','Confirme el perfil y el cargo con el administrador. No use la cuenta de otra persona.'),
('No permite guardar','Revise campos obligatorios, selección de cuenta, fechas y mensaje de validación. Conserve el texto del aviso.'),
('Lectura menor que la anterior','Verifique medidor, período y dato físico. Si hubo reemplazo, solicite revisión del historial.'),
('No sabe si un cobro se guardó','Consulte el historial y el saldo antes de intentar otra vez.'),
('Operación bloqueada','Revise pagos vigentes y cierre del período. Solicite al responsable el procedimiento de corrección.'),
('Reporte no coincide','Compare filtros y criterios de fecha: mes facturado, día del movimiento o corte histórico.'),
('Falla el respaldo o correo','Registre el mensaje y contacte a soporte. Compruebe conexión, descargas y destinatario configurado.')],[2.25,4.25])
h(d,'Cómo reportar un incidente')
p(d,'Indique fecha y hora, módulo, acción realizada, resultado esperado y mensaje recibido. Adjunte el identificador del registro o comprobante y una captura con los datos personales innecesarios ocultos. No envíe contraseñas ni archivos de respaldo por canales no autorizados.')
fields(d,['Horario de soporte','Correo o teléfono de soporte'])
d.save(OUT/'01_Manual_de_usuario_YakuGest.docx')

# PROPUESTA COMERCIAL
d=document('Propuesta comercial de software','YakuGest alcance de suministro y aceptación comercial','PC 01')
p(d,'El proveedor presenta al cliente las condiciones para suministrar e implementar YakuGest en la organización indicada. La aprobación corresponde únicamente a los módulos, servicios y valores completados en este documento y sus anexos identificados.')
p(d,'Complete todos los campos entre corchetes, elija una sola modalidad comercial y marque cada módulo como incluido o excluido antes de firmar. Escriba «No aplica» donde corresponda.')
h(d,'Identificación de las partes')
fields(d,['Número de propuesta','Lugar y fecha de emisión','Proveedor o razón social','Identificación del proveedor','Representante y cargo del proveedor','Correo y teléfono del proveedor','Cliente u organización','Identificación del cliente','Representante y cargo del cliente','Correo y teléfono del cliente','Vigencia de la oferta hasta'])
h(d,'Objeto de la propuesta')
p(d,'Suministro de YakuGest para apoyar la gestión de socios, medición del consumo, facturación interna, recaudación y administración de la organización, de acuerdo con el alcance seleccionado en la página siguiente. La entrega se verificará mediante pruebas y un acta firmada por ambas partes.')
p(d,'Nombre comercial del producto: YakuGest. Proyecto de referencia: ERPAGUA. Versión y configuración que se suministran: [COMPLETAR].')

page(d,'Alcance y modalidad comercial')
table(d,['Módulo o componente','Incluido o excluido'],[
('Acceso administrativo y perfiles','[COMPLETAR]'),('Socios y medidores','[COMPLETAR]'),('Tarifas y lecturas','[COMPLETAR]'),('Facturación y cobros','[COMPLETAR]'),('Cuentas por cobrar y abonos','[COMPLETAR]'),('Caja, egresos, ingresos y bancos','[COMPLETAR]'),('Reuniones, asistencia, multas y directivas','[COMPLETAR]'),('Inventario y Kardex','[COMPLETAR]'),('Reportes y control contable','[COMPLETAR]'),('Respaldos y envío por correo','[COMPLETAR]'),('Consulta del socio por cédula','[COMPLETAR]')],[4.6,1.9])
h(d,'Modalidad y límites de uso')
p(d,'Modalidad elegida: [licencia de uso por plazo / licencia de uso permanente / suscripción / cesión de código y derechos mediante acuerdo específico].')
fields(d,['Vigencia del uso o de la suscripción','Organizaciones y sedes autorizadas','Usuarios o límites de capacidad acordados','Entrega del código fuente y alcance de derechos','Documentación técnica y acceso al alojamiento incluidos'])
p(d,'La entrega de una licencia, de una copia del programa o de credenciales no describe por sí sola una cesión de derechos. Si se acuerda cesión, identifique el código, los derechos y las condiciones en el anexo correspondiente: [COMPLETAR / NO APLICA].')
h(d,'Servicios y exclusiones')
p(d,'Instalación y configuración: [COMPLETAR]. Migración de datos y validación: [COMPLETAR]. Capacitación, horas, modalidad y asistentes: [COMPLETAR]. Personalizaciones incluidas: [COMPLETAR].')
p(d,'Precisar si se incluyen alojamiento, dominio, correo, equipos, conectividad, viajes e integraciones externas: [COMPLETAR]. La emisión de comprobantes internos no debe presentarse como una integración de facturación electrónica tributaria sin definir y verificar ese alcance específico.')

page(d,'Precio y ejecución')
table(d,['Concepto','Importe','Periodicidad'],[
('Licencia o suscripción','[COMPLETAR]','[COMPLETAR]'),('Instalación y configuración','[COMPLETAR]','[COMPLETAR]'),('Migración de datos','[COMPLETAR]','[COMPLETAR]'),('Capacitación','[COMPLETAR]','[COMPLETAR]'),('Alojamiento y servicios externos','[COMPLETAR]','[COMPLETAR]'),('Soporte y mantenimiento','[COMPLETAR]','[COMPLETAR]'),('Subtotal e impuestos aplicables','[COMPLETAR]','[COMPLETAR]'),('Total inicial y total recurrente','[COMPLETAR]','[COMPLETAR]')],[3.25,1.55,1.7])
p(d,'Moneda: [COMPLETAR]. Impuestos incluidos o adicionales: [COMPLETAR]. Los valores recurrentes deben distinguirse de los pagos únicos; escriba cero o «No aplica» cuando corresponda.')
table(d,['Hito de pago','Valor o porcentaje','Fecha o condición'],[
('Inicio o anticipo','[COMPLETAR]','[COMPLETAR]'),('Instalación y capacitación','[COMPLETAR]','[COMPLETAR]'),('Entrega y aceptación','[COMPLETAR]','[COMPLETAR]'),('Renovaciones o mensualidades','[COMPLETAR]','[COMPLETAR]')],[2.05,1.85,2.6])
p(d,'Forma y medio de pago: [COMPLETAR]. Los importes del plan de pagos deben coincidir con el total acordado.')
h(d,'Plan de implementación')
table(d,['Etapa','Responsable','Fecha acordada'],[
('Validación de datos y requisitos','[COMPLETAR]','[COMPLETAR]'),('Instalación y configuración','[COMPLETAR]','[COMPLETAR]'),('Carga o migración y revisión','[COMPLETAR]','[COMPLETAR]'),('Capacitación y pruebas','[COMPLETAR]','[COMPLETAR]'),('Entrega y firma del acta','[COMPLETAR]','[COMPLETAR]')],[3.25,1.65,1.6])
p(d,'El cliente designará un responsable, entregará datos revisados y facilitará los equipos y accesos acordados. El proveedor configurará el alcance aceptado y documentará las pruebas. Si falta un requisito, las partes registrarán su impacto y la nueva fecha acordada.')

page(d,'Soporte y aceptación comercial')
h(d,'Soporte y corrección de incidencias')
p(d,'Canal y horario de atención: [COMPLETAR]. Inicio y duración del soporte incluido: [COMPLETAR]. Tiempo de primera respuesta acordado: [COMPLETAR]. Procedimiento de diagnóstico y corrección de fallos reproducibles del alcance entregado: [COMPLETAR].')
p(d,'Mantenimiento y actualizaciones incluidos: [COMPLETAR]. Renovación y costo posterior: [COMPLETAR]. Las nuevas funciones o cambios de alcance se describirán y cotizarán por escrito antes de ejecutarse. El tiempo de respuesta no equivale a un plazo automático de solución.')
h(d,'Datos y continuidad del servicio')
p(d,'Responsable de la información y de autorizar accesos: [COMPLETAR]. Alojamiento y su responsable: [COMPLETAR]. Frecuencia, retención y ubicación de respaldos: [COMPLETAR]. Custodia de medios de recuperación y pruebas de restauración: [COMPLETAR].')
p(d,'Acceso del proveedor a datos durante soporte y condiciones de confidencialidad: [COMPLETAR]. Exportación o devolución de datos al finalizar el servicio, formato, plazo y costo: [COMPLETAR]. Habilitación de consulta por cédula y responsable de información al socio: [COMPLETAR].')
h(d,'Verificación de la entrega')
p(d,'Ambas partes revisarán los módulos contratados con datos de prueba o registros autorizados. El acta identificará versión, pruebas, documentación, capacitación y pendientes. Plazo acordado para revisión: [COMPLETAR]. Los pendientes tendrán responsable, fecha y evidencia de solución; la aceptación se dejará expresamente registrada.')
h(d,'Documentos y condiciones adicionales')
p(d,'Anexos aplicables, con nombre, fecha y versión: [COMPLETAR]. Condiciones adicionales acordadas: [COMPLETAR]. País y lugar de ejecución: [COMPLETAR]. Contrato complementario, si corresponde: [COMPLETAR].')
p(d,'Con sus firmas, las partes expresan su aceptación de los valores y condiciones completados en esta propuesta. Esta firma aprueba la oferta comercial; la conformidad con la entrega del software se documentará en el acta respectiva.')
signatures(d)
for t in d.tables[1:]:
    for row in t.rows:
        for c in row.cells:
            for edge in ['top','bottom']:
                for node in c._tc.findall('.//'+qn('w:tcMar')+'/'+qn('w:'+edge)):
                    node.set(qn('w:w'),'45')
            for para in c.paragraphs:
                para.paragraph_format.space_before=Pt(1)
                para.paragraph_format.space_after=Pt(1)
d.save(OUT/'02_Propuesta_comercial_YakuGest.docx')

# ACTA
d=document('Acta de entrega y aceptación','YakuGest verificación de entrega y constancia de conformidad','AE 01')
p(d,'Mediante esta acta, proveedor y cliente registran lo entregado, las verificaciones realizadas y el estado de aceptación de YakuGest. Se debe completar con los resultados reales de la entrega y conservar junto con la propuesta o contrato identificado.')
fields(d,['Número de acta y lugar','Fecha y hora de entrega','Propuesta o contrato de referencia','Proveedor y número de identificación','Representante del proveedor y cargo','Cliente y número de identificación','Representante del cliente y cargo','Versión o identificador de la entrega','Dirección de acceso y entorno entregado','Responsable operativo del cliente'])
h(d,'Inventario de entregables')
table(d,['Entregable','Referencia o cantidad','Recibido'],[
('Software y módulos contratados','[COMPLETAR]','[SÍ / NO / N A]'),('Manual de usuario','Versión [COMPLETAR]','[SÍ / NO / N A]'),('Accesos administrativos','Cantidad [COMPLETAR]','[SÍ / NO / N A]'),('Datos iniciales o migración','Alcance [COMPLETAR]','[SÍ / NO / N A]'),('Respaldo inicial y custodia','Referencia [COMPLETAR]','[SÍ / NO / N A]'),('Código y documentos adicionales','Según acuerdo [COMPLETAR]','[SÍ / NO / N A]')],[2.6,2.5,1.4])
p(d,'Las credenciales se entregaron a [COMPLETAR] por [CANAL PRIVADO], el [FECHA]. No escribir contraseñas, claves de cifrado ni secretos en esta acta.')

page(d,'Verificaciones de funcionamiento')
p(d,'Registrar A si aprueba, F si falla y N A si no fue contratado. Toda prueba fallida debe asociarse con un pendiente; las funciones no probadas se marcarán «Pendiente», sin presumir conformidad. Identifique la evidencia con un archivo, comprobante o registro de prueba.')
table(d,['Prueba','Resultado esperado','Estado y evidencia'],[
('Acceso y perfiles','Ingreso válido y opciones de los perfiles acordados.','[COMPLETAR]'),
('Socios y medidores','Registro y vínculo correcto entre socio y equipo.','[COMPLETAR]'),
('Tarifas y lectura','Período, consumo e importe revisados.','[COMPLETAR]'),
('Factura y cobro','Deuda correcta, pago registrado y comprobante consultable.','[COMPLETAR]'),
('Abono y anulación','Saldo y reversión coherentes en caso de prueba autorizado.','[COMPLETAR]'),
('Caja y bancos','Ingresos, egresos y saldos corresponden a los movimientos.','[COMPLETAR]'),
('Asistencia y multas','Evento, mes y cargos correctos; bloqueos respetados.','[COMPLETAR]'),
('Inventario','Entrada o salida y saldo del Kardex correctos.','[COMPLETAR]'),
('Reportes y cierre','Filtros, totales y exportación revisados; cierre probado solo donde se autorizó.','[COMPLETAR]'),
('Respaldo','Archivo generado y descargado; custodia definida.','[COMPLETAR]'),
('Recuperación','Prueba de restauración en entorno separado, si fue contratada.','[COMPLETAR]'),
('Consulta del socio','Información y estados coinciden; impresión revisada.','[COMPLETAR]')],[1.35,3.15,2.0])
p(d,'Entorno y datos utilizados para las pruebas: [COMPLETAR]. Responsable de la validación: [COMPLETAR]. Ubicación de las evidencias: [COMPLETAR]. No ejecutar cobros, anulaciones ni cierres de prueba sobre información real sin autorización.')
h(d,'Validación de información inicial')
p(d,'Registros cargados y fecha de corte: [COMPLETAR]. Totales de control de socios, medidores, deuda, efectivo y bancos según el alcance: [COMPLETAR]. Diferencias detectadas y referencia al pendiente: [COMPLETAR / NINGUNA].')

page(d,'Capacitación y pendientes')
fields(d,['Fecha y modalidad de capacitación','Instructor y duración','Temas impartidos','Asistentes y cargos','Registro de asistencia o evidencia'])
h(d,'Soporte y responsables de continuidad')
p(d,'Canal y horario de soporte: [COMPLETAR]. Inicio y fin del soporte incluido: [COMPLETAR]. Referencia de las condiciones comerciales aplicables: [COMPLETAR].')
p(d,'Responsable de accesos y datos del cliente: [COMPLETAR]. Responsable y frecuencia de respaldos: [COMPLETAR]. Custodio de medios de recuperación: [COMPLETAR]. Fecha de siguiente verificación de respaldo: [COMPLETAR].')
h(d,'Registro de pendientes')
p(d,'Si no existen pendientes, escriba «Ninguno» en la primera fila. Si existen, describa su impacto y la forma de comprobar su resolución.')
table(d,['Código y descripción','Responsable y fecha','Criterio de resolución'],[
('[COMPLETAR]','[COMPLETAR]','[COMPLETAR]'),('[COMPLETAR]','[COMPLETAR]','[COMPLETAR]'),('[COMPLETAR]','[COMPLETAR]','[COMPLETAR]')],[2.7,1.85,1.95])
p(d,'Pendientes que impiden el uso o la aceptación: [COMPLETAR / NINGUNO]. Fecha de nueva revisión: [COMPLETAR / NO APLICA]. Cambios adicionales solicitados fuera del alcance original: [COMPLETAR / NINGUNO].')
h(d,'Anexos del acta')
p(d,'Identificar nombre, versión o fecha de los anexos: resultados de pruebas, capturas, comprobantes, asistencia a capacitación y alcance comercial. Anexos incorporados: [COMPLETAR].')

page(d,'Conformidad y firmas')
h(d,'Resultado de la entrega')
p(d,'Marcar una sola opción con una X.')
p(d,'[  ] Aceptación sin pendientes. Se reciben los entregables contratados y las verificaciones documentadas resultan conformes.')
p(d,'[  ] Aceptación con pendientes. Se recibe el alcance descrito, sujeto a la solución de los pendientes identificados en esta acta y a las fechas acordadas.')
p(d,'[  ] Entrega no aceptada. Los resultados o faltantes indicados impiden la aceptación. Se realizará una nueva verificación en la fecha acordada.')
p(d,'Fundamento de la opción seleccionada y condiciones particulares: [COMPLETAR].')
h(d,'Constancia de las partes')
p(d,'El proveedor declara haber puesto a disposición los entregables identificados. El cliente declara haber recibido y revisado únicamente los elementos y pruebas consignados como tales. La decisión sobre aceptación corresponde a la opción marcada y a los pendientes registrados.')
p(d,'La firma no acredita pruebas no realizadas ni cambia por sí sola el precio, la modalidad de licencia o las condiciones de soporte de la propuesta o contrato de referencia. Cualquier modificación comercial se dejará identificada en un acuerdo adicional.')
p(d,'Ambas partes conservan una copia del acta y sus anexos. Número de páginas y anexos que conforman la versión firmada: [COMPLETAR].')
signatures(d)
h(d,'Responsable operativo que recibe la capacitación')
p(d,'Nombre y cargo: [COMPLETAR]')
p(d,'Firma: __________________________________________')
p(d,'Fecha: [COMPLETAR]')
d.save(OUT/'03_Acta_de_entrega_y_aceptacion_YakuGest.docx')
for f in OUT.glob('*.docx'):print(f)
