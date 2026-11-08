import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { Convenios } from './convenios';
import { PaymentAgreementsService } from '../../../core/services/payment-agreements';
import { BankAccountsService } from '../../../core/services/bank-accounts.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

describe('Deudores históricos', () => {
  let component: Convenios;
  let service: any;
  beforeEach(async () => {
    service = {getDebtors: vi.fn(() => of([])),getAll: vi.fn(() => of([])),create: vi.fn(() => of({})),createHistoricalDebt: vi.fn()};
    await TestBed.configureTestingModule({imports:[Convenios],providers:[provideRouter([]),
      {provide:PaymentAgreementsService,useValue:service},
      {provide:BankAccountsService,useValue:{getActiveAccounts:()=>of([])}},
      {provide:ConfirmService,useValue:{confirm:vi.fn()}}
    ]}).overrideComponent(Convenios,{set:{template:'',imports:[]}}).compileComponents();
    component=TestBed.createComponent(Convenios).componentInstance;
    component.openCreateModal();
  });
  function fillHistorical() {
    component.setHistoricalMode(true);
    component.form.patchValue({first_name:'MARIA',last_name:'PRUEBA',national_id:'',description:'Junio 2023',start_month:'2023-06',total_amount:7});
  }
  it('permite cédula vacía y exige nombres y saldo positivo', () => {
    fillHistorical();expect(component.form.valid).toBe(true);
    component.form.patchValue({first_name:''});expect(component.form.invalid).toBe(true);
    component.form.patchValue({first_name:'MARIA',total_amount:-1});expect(component.form.invalid).toBe(true);
  });
  it('conserva la selección de personas existentes como requisito del modo habitual', () => {
    fillHistorical();component.setHistoricalMode(false);expect(component.form.invalid).toBe(true);
    component.form.patchValue({user_id:12});component.onSubmit();
    expect(service.create).toHaveBeenCalled();expect(service.createHistoricalDebt).not.toHaveBeenCalled();
  });
  it('evita doble envío y reusa la clave después de una respuesta perdida', () => {
    fillHistorical();const response=new Subject();service.createHistoricalDebt.mockReturnValue(response);
    component.onSubmit();component.onSubmit();expect(service.createHistoricalDebt).toHaveBeenCalledTimes(1);
    const key=service.createHistoricalDebt.mock.calls[0][0].idempotency_key;
    response.error({status:0});service.createHistoricalDebt.mockReturnValue(throwError(()=>({status:0})));
    component.onSubmit();expect(service.createHistoricalDebt.mock.calls[1][0].idempotency_key).toBe(key);
  });
  it('incluye retirados e históricos al elegir a quién agregar otra deuda', () => {
    service.getDebtors.mockReturnValue(of([{user_id:12,last_name:'PRUEBA',first_name:'MARIA',status:0,is_historical_debtor:1,national_id:null,debtor_code:'DH-12'}]));
    component.loadUsers();expect(component.users[0].display_name).toContain('DH-12');expect(component.users[0].display_name).toContain('Histórico sin servicio');
  });
});
