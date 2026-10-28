import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { AttendancePendingService, PendingAttendance } from './attendance-pending.service';

describe('Copia local de asistencia pendiente', () => {
  let actor:number;
  const entry:PendingAttendance = {change_id:'qa-1',user_name:'QA',application_month:'2026-10',fine_amount:15,late_fine_amount:1,
    record:{user_id:9,attended:'late',observations:'Prueba',expected:null}};
  beforeEach(()=>{
    localStorage.clear();actor=1;
    TestBed.configureTestingModule({providers:[{provide:AuthService,useValue:{getUserId:()=>actor,getUsername:()=> 'qa-'+actor}}]});
  });
  afterEach(()=>localStorage.clear());
  it('recupera y separa reuniones y cuentas',()=>{
    const store=TestBed.inject(AttendancePendingService);store.write(3,entry);
    expect(store.load(3)).toEqual([entry]);expect(store.load(4)).toEqual([]);
    actor=2;expect(store.load(3)).toEqual([]);actor=1;expect(store.load(3)).toEqual([entry]);
  });
  it('no reemplaza ni borra el pendiente de otra pestaña',()=>{
    const store=TestBed.inject(AttendancePendingService);store.write(3,entry);
    const other={...entry,change_id:'otra-pestaña'};
    expect(()=>store.write(3,other)).toThrow('Otra pestaña');expect(()=>store.remove(3,other)).toThrow('Otra pestaña');
    expect(store.load(3)).toEqual([entry]);store.remove(3,entry);expect(store.load(3)).toEqual([]);
  });
  it('conserva el contenido ilegible e informa del error',()=>{
    const store=TestBed.inject(AttendancePendingService);store.write(3,entry);
    const key=Object.keys(localStorage)[0];localStorage.setItem(key,'{"incomplete":true}');
    expect(()=>store.load(3)).toThrow('ilegible');expect(localStorage.getItem(key)).toBe('{"incomplete":true}');
  });
});
