import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { CortesCaja } from './cortes-caja';
import { AccountingPeriodsService } from '../../../core/services/accounting-periods';
import { AdministrationsService } from '../../../core/services/administrations';
import { FinancialService } from '../../../core/services/financial.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

describe('Cortes de caja: guardado y errores visibles',()=>{
  let component:CortesCaja,periods:any,admins:any,confirm:any;
  const active={administration_id:2,name:'Directiva QA',status:'active',start_date:'2025-01-01'};
  const complete=()=>component.form.patchValue({title:'Cierre de prueba',start_date:'2025-11-02',end_date:'2026-10-21',physical_balance:1787,observations:'QA'});
  const submit=()=>component.onSubmit(new Event('submit'));
  beforeEach(async()=>{
    periods={getAll:vi.fn(()=>of([])),generate:vi.fn(()=>of({id:12}))};
    admins={getActive:vi.fn(()=>of(active))};confirm={confirm:vi.fn()};
    await TestBed.configureTestingModule({imports:[CortesCaja],providers:[
      {provide:AccountingPeriodsService,useValue:periods},{provide:AdministrationsService,useValue:admins},
      {provide:FinancialService,useValue:{getBalance:()=>of({balance:{global:1787}})}},{provide:ConfirmService,useValue:confirm}
    ]}).overrideComponent(CortesCaja,{set:{template:'',imports:[]}}).compileComponents();
    component=TestBed.createComponent(CortesCaja).componentInstance;
    component.ngOnInit();component.openForm();complete();
  });
  it('reproduce la falta de directiva y explica por qué no se puede guardar',()=>{
    admins.getActive.mockReturnValue(throwError(()=>({status:404})));component.loadActiveAdmin();submit();
    expect(component.adminError).toContain('No hay una directiva activa');expect(component.submitError).toContain('directiva activa');
    expect(confirm.confirm).not.toHaveBeenCalled();expect(periods.generate).not.toHaveBeenCalled();
  });
  it('permite verificar una directiva nueva sin borrar el formulario',()=>{
    admins.getActive.mockReturnValue(throwError(()=>({status:404})));component.loadActiveAdmin();
    const before=component.form.getRawValue();admins.getActive.mockReturnValue(of(active));component.loadActiveAdmin();submit();
    expect(component.adminError).toBe('');expect(component.form.getRawValue()).toEqual(before);expect(confirm.confirm).toHaveBeenCalledTimes(1);
  });
  it('muestra rechazo del servidor y conserva los datos',()=>{
    periods.generate.mockReturnValue(throwError(()=>({status:409,error:{error:'El rango se cruza con el cierre anterior'}})));
    const before=component.form.getRawValue();submit();confirm.confirm.mock.calls[0][0].accept();
    expect(component.submitError).toContain('se cruza');expect(component.showForm).toBe(true);expect(component.saving).toBe(false);expect(component.form.getRawValue()).toEqual(before);
  });
  it('no guarda antes de confirmar ni repite solicitudes mientras guarda',()=>{
    const response=new Subject<any>();periods.generate.mockReturnValue(response);submit();expect(periods.generate).not.toHaveBeenCalled();
    const confirmation=confirm.confirm.mock.calls[0][0];expect(confirmation.message).toContain('caja y bancos');
    confirmation.accept();confirmation.accept();submit();expect(periods.generate).toHaveBeenCalledTimes(1);
    response.next({id:12});expect(component.showForm).toBe(false);expect(component.saving).toBe(false);expect(component.successMessage).toContain('#12');
  });
  it('informa incertidumbre de conexión sin simular éxito',()=>{
    periods.generate.mockReturnValue(throwError(()=>({status:0})));submit();confirm.confirm.mock.calls[0][0].accept();
    expect(component.submitError).toContain('servidor pudo haberlo registrado');expect(component.showForm).toBe(true);expect(component.successMessage).toBe('');
  });
  it('valida fechas y datos obligatorios con un mensaje',()=>{
    component.form.patchValue({end_date:'2024-01-01'});submit();expect(component.submitError).toContain('posterior');
    component.form.patchValue({physical_balance:null});submit();expect(component.submitError).toContain('Complete');expect(confirm.confirm).not.toHaveBeenCalled();
  });
  it('no guarda cuando se desconoce el listado de cierres previos',()=>{
    periods.getAll.mockReturnValue(throwError(()=>({status:500})));component.loadPeriods();submit();
    expect(component.periodsError).toContain('cierres anteriores');expect(confirm.confirm).not.toHaveBeenCalled();
  });
  it('envía la fecha inicial deshabilitada del período consecutivo',()=>{
    component.periods=[{end_date:'2026-09-30'} as any];component.openForm();
    component.form.patchValue({title:'Octubre',end_date:'2026-10-21',physical_balance:1787});submit();confirm.confirm.mock.calls[0][0].accept();
    expect(periods.generate.mock.calls[0][0].start_date).toBe('2026-10-01');
  });
});
