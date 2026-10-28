import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TomarAsistencia } from './tomar-asistencia';
import { AttendanceService } from '../../../core/services/attendance.service';
import { AttendancePendingService } from '../../../core/services/attendance-pending.service';
import { MeetingsService } from '../../../core/services/meetings.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

describe('Asistencia individual con recuperación', () => {
  const meeting = { application_month:'2026-10', fine_amount:15, late_fine_amount:1 };
  let api:any, store:any, meetings:any, rows:any[], disk:Map<number,any>, responses:Subject<any>[], confirm:any;
  const fp = (state:string,obs='') => JSON.stringify([state,obs]);
  const pending = (state='no',expected:string|null=null) => ({change_id:'qa-change',user_name:'Socio QA',...meeting,
    record:{user_id:1,attended:state,observations:'',expected}});
  beforeEach(() => {
    rows=[{user_id:1,user_name:'Socio QA',attended:'yes',attendance_id:null,locked:false},
      {user_id:2,user_name:'Otro socio',attended:'yes',attendance_id:null,locked:false}];
    disk=new Map(); responses=[];
    api={getAttendanceByMeeting:vi.fn(()=>of(structuredClone(rows))),saveRecord:vi.fn(()=>{const response=new Subject<any>(); responses.push(response); return response;})};
    store={load:vi.fn(()=>structuredClone([...disk.values()])),write:vi.fn((_id:number,entry:any)=>disk.set(entry.record.user_id,structuredClone(entry))),
      remove:vi.fn((_id:number,entry:any)=>disk.delete(entry.record.user_id))};
    meetings={getMeeting:vi.fn(()=>of({...meeting}))}; confirm={confirm:vi.fn()};
    TestBed.configureTestingModule({imports:[TomarAsistencia],providers:[
      {provide:ActivatedRoute,useValue:{snapshot:{paramMap:{get:()=> '1'}}}}, {provide:Router,useValue:{navigate:vi.fn()}},
      {provide:AttendanceService,useValue:api},{provide:AttendancePendingService,useValue:store},
      {provide:MeetingsService,useValue:meetings},{provide:ConfirmService,useValue:confirm}
    ]}).overrideComponent(TomarAsistencia,{set:{template:'',imports:[]}});
  });
  afterEach(()=>vi.useRealTimers());
  function create(){const fixture=TestBed.createComponent(TomarAsistencia);fixture.detectChanges();return {fixture,c:fixture.componentInstance};}
  function ack(index=0){const request=api.saveRecord.mock.calls[index][1];responses[index].next({record:{...request.record,attendance_id:10+index}});responses[index].complete();}

  it('no confunde el sí predeterminado con asistencia registrada',()=>{
    const {c}=create();expect(c.stats.unrecorded).toBe(2);expect(c.stats.present).toBe(0);expect(api.saveRecord).not.toHaveBeenCalled();
    c.onAttendedChange(c.attendanceList[0],'yes');expect(api.saveRecord).toHaveBeenCalledTimes(1);expect(c.pendingCount).toBe(1);
    ack();expect(c.pendingCount).toBe(0);expect(c.stats.present).toBe(1);expect(c.stats.unrecorded).toBe(1);
  });
  it('persiste antes de enviar y guarda una sola fila por petición',()=>{
    const {c}=create();c.onAttendedChange(c.attendanceList[0],'no');
    expect(disk.get(1).record.attended).toBe('no');expect(api.saveRecord.mock.calls[0][1].record.expected).toBeNull();
    expect(store.write.mock.invocationCallOrder[0]).toBeLessThan(api.saveRecord.mock.invocationCallOrder[0]);
    expect(confirm.confirm).not.toHaveBeenCalled();expect(c.savingId).toBe(1);
    c.onAttendedChange(c.attendanceList[0],'late');expect(api.saveRecord).toHaveBeenCalledTimes(1);
    ack();expect(c.attendanceList[0].attended).toBe('no');expect(disk.size).toBe(0);
  });
  it('permite marcar otros socios y procesa los pendientes en orden',()=>{
    const {c}=create();c.onAttendedChange(c.attendanceList[0],'late');c.onAttendedChange(c.attendanceList[1],'no');
    expect(disk.size).toBe(2);expect(api.saveRecord).toHaveBeenCalledTimes(1);ack();
    expect(api.saveRecord).toHaveBeenCalledTimes(2);expect(c.savingId).toBe(2);ack(1);expect(c.pendingCount).toBe(0);
  });
  it('conserva el pendiente al fallar y reconoce una respuesta perdida sin duplicar',()=>{
    const {c}=create();c.onAttendedChange(c.attendanceList[0],'no');responses[0].error({status:0});
    expect(disk.size).toBe(1);expect(c.rowErrors.get(1)).toContain('No se pudo confirmar');
    rows[0]={...rows[0],attended:'no',attendance_id:50};c.loadAttendanceList();
    expect(c.pendingCount).toBe(0);expect(api.saveRecord).toHaveBeenCalledTimes(1);expect(disk.size).toBe(0);
  });
  it('recupera al volver a abrir y reintenta usando la base original',()=>{
    disk.set(1,pending());const {c}=create();expect(api.saveRecord).toHaveBeenCalledTimes(1);
    expect(c.attendanceList[0].attended).toBe('no');expect(api.saveRecord.mock.calls[0][1].record.expected).toBeNull();
  });
  it('no sobrescribe una corrección realizada desde otra sesión',()=>{
    disk.set(1,pending('no',fp('yes')));rows[0]={...rows[0],attendance_id:5,attended:'late'};
    const {c}=create();expect(api.saveRecord).not.toHaveBeenCalled();expect(c.rowErrors.get(1)).toContain('otra sesión');expect(disk.size).toBe(1);
  });
  it('retiene el pendiente si cambiaron tarifas, mes o bloqueos',()=>{
    disk.set(1,pending());meetings.getMeeting.mockReturnValue(of({...meeting,late_fine_amount:2}));
    const {c}=create();expect(api.saveRecord).not.toHaveBeenCalled();expect(c.rowErrors.get(1)).toContain('tarifas');
    rows[0].locked=true;rows[0].lock_reason='Factura pagada';c.loadAttendanceList();
    expect(c.rowErrors.get(1)).toBe('Factura pagada');expect(api.saveRecord).not.toHaveBeenCalled();expect(disk.size).toBe(1);
  });
  it('guarda cada tecla localmente y agrupa la observación al terminar de escribir',()=>{
    vi.useFakeTimers();rows[0].attendance_id=5;const {c}=create();
    c.onObservationChange(c.attendanceList[0],'Llegó');c.onObservationChange(c.attendanceList[0],'Llegó tarde');
    expect(disk.get(1).record.observations).toBe('Llegó tarde');expect(api.saveRecord).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);expect(api.saveRecord).toHaveBeenCalledTimes(1);ack();expect(disk.size).toBe(0);
  });
  it('actualizar la lista no borra observaciones que todavía están esperando envío',()=>{
    rows[0].attendance_id=5;const {c}=create();c.onObservationChange(c.attendanceList[0],'Observación pendiente');c.loadAttendanceList();
    expect(api.saveRecord.mock.calls[0][1].record.observations).toBe('Observación pendiente');
  });
  it('conserva lo que se sigue escribiendo durante una petición y envía la última versión',()=>{
    vi.useFakeTimers();rows[0].attendance_id=5;const {c}=create();
    c.onObservationChange(c.attendanceList[0],'Primero');vi.advanceTimersByTime(600);
    expect(c.isRowDisabled(c.attendanceList[0],true)).toBe(false);
    c.onObservationChange(c.attendanceList[0],'Texto completo');ack();
    expect(c.attendanceList[0].observations).toBe('Texto completo');expect(disk.get(1).record.expected).toBe(fp('yes','Primero'));
    vi.advanceTimersByTime(600);expect(api.saveRecord.mock.calls[1][1].record.observations).toBe('Texto completo');ack(1);
    expect(c.pendingCount).toBe(0);
  });
  it('recupera una observación posterior a una respuesta perdida sin confundirla con otro operador',()=>{
    const entry=pending('yes',fp('yes'));entry.record.observations='Texto completo';
    disk.set(1,{...entry,sent:{attended:'yes',observations:'Primero'}});
    rows[0]={...rows[0],attendance_id:5,observations:'Primero'};create();
    expect(api.saveRecord.mock.calls[0][1].record.expected).toBe(fp('yes','Primero'));
    expect(api.saveRecord.mock.calls[0][1].record.observations).toBe('Texto completo');
  });
  it('advierte si falla el almacenamiento y no aparenta que se guardó',()=>{
    store.write.mockImplementation(()=>{throw new Error('Sin espacio');});const {c}=create();c.onAttendedChange(c.attendanceList[0],'no');
    expect(c.storageError).toBe('Sin espacio');expect(c.pendingCount).toBe(1);expect(api.saveRecord).not.toHaveBeenCalled();
    const event=new Event('beforeunload',{cancelable:true});c.beforeUnload(event as BeforeUnloadEvent);expect(event.defaultPrevented).toBe(true);
  });
  it('mantiene pendientes ante errores de carga y al destruir la pantalla',()=>{
    disk.set(1,pending());api.getAttendanceByMeeting.mockReturnValue(throwError(()=>({status:0})));
    const {fixture,c}=create();expect(c.loadError).toContain('No se pudo');fixture.destroy();expect(disk.size).toBe(1);
  });
  it('permite descartar con confirmación sin anular una multa ya guardada',()=>{
    disk.set(1,pending());rows[0]={...rows[0],attendance_id:5,attended:'late'};const {c}=create();
    c.discardPending(c.attendanceList[0]);expect(disk.size).toBe(1);confirm.confirm.mock.calls[0][0].accept();
    expect(disk.size).toBe(0);expect(c.attendanceList[0].attended).toBe('late');expect(api.saveRecord).not.toHaveBeenCalled();
  });
});
