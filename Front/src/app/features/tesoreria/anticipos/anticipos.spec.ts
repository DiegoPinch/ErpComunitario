import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ActivatedRoute } from '@angular/router';
import { Anticipos } from './anticipos';
import { AdvancesService } from '../../../core/services/advances.service';
import { BankAccountsService } from '../../../core/services/bank-accounts.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

describe('Anticipos: revisión, recuperación y comprobantes',()=>{
  let component:Anticipos,api:any;
  const account={user:{user_id:7,status:1,name:'SOCIO QA'},balance:120,invoices:[{invoice_id:4,total_amount:7}],entries:[]};
  beforeEach(async()=>{
    api={pending:vi.fn(()=>null),users:vi.fn(()=>of([])),account:vi.fn(()=>of(account)),quote:vi.fn(()=>of({token:'snapshot',total:7,balance_before:120,balance_after:113,user:account.user,items:[]})),
      post:vi.fn(),save:vi.fn(),clear:vi.fn(),newKey:()=> 'stable-key',print:vi.fn(()=>of(undefined))};
    await TestBed.configureTestingModule({imports:[Anticipos],providers:[{provide:AdvancesService,useValue:api},
      {provide:BankAccountsService,useValue:{getActiveAccounts:()=>of([])}},{provide:ConfirmService,useValue:{confirm:vi.fn()}},
      {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:{get:()=>null}}}}
    ]}).overrideComponent(Anticipos,{set:{template:'',imports:[]}}).compileComponents();
    component=TestBed.createComponent(Anticipos).componentInstance;
    component.account=account;component.userId=7;component.kind='application';component.selected=[4];component.description='Pago de enero';
  });
  it('revisa antes de registrar y conserva la selección revisada',()=>{
    component.reviewOperation();expect(api.post).not.toHaveBeenCalled();expect(component.reviewOpen).toBe(true);
    component.selected.push(99);expect(component.reviewRequest.invoice_ids).toEqual([4]);
  });
  it('evita doble envío mientras procesa y abre impresión al completar',()=>{
    const result=new Subject<any>();api.post.mockReturnValue(result);
    component.reviewOperation();component.commit();component.commit();expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.save).toHaveBeenCalled();result.next({entry_id:8,status:'posted'});
    expect(api.print).toHaveBeenCalledWith(8);expect(api.clear).toHaveBeenCalledWith('stable-key');expect(component.pending).toBeNull();
  });
  it('no envía si no puede guardar la clave de recuperación',()=>{
    api.save.mockImplementation(()=>{throw new Error('Almacenamiento bloqueado');});component.reviewOperation();component.commit();
    expect(api.post).not.toHaveBeenCalled();expect(component.error).toContain('Almacenamiento');
  });
  it('conserva la operación ante desconexión y reintenta con exactamente la misma clave',()=>{
    api.post.mockReturnValue(throwError(()=>({status:0})));component.reviewOperation();component.commit();
    const pending=component.pending;expect(pending.idempotency_key).toBe('stable-key');expect(api.clear).not.toHaveBeenCalled();
    api.post.mockReturnValue(of({entry_id:8,status:'posted'}));component.retry();
    expect(api.post.mock.calls[1][0]).toEqual(pending);
  });
  it('no olvida una operación incierta si la sesión expiró',()=>{
    api.post.mockReturnValue(throwError(()=>({status:401})));component.reviewOperation();component.commit();expect(component.pending).not.toBeNull();expect(api.clear).not.toHaveBeenCalled();
  });
  it('la validación fallida permite volver a revisar sin registrar dinero',()=>{
    api.post.mockReturnValue(throwError(()=>({status:409,error:{error:'Faltan lecturas'}})));component.reviewOperation();component.commit();
    expect(component.pending).toBeNull();expect(component.error).toContain('lecturas');expect(api.print).not.toHaveBeenCalled();
  });
  it('fallo de impresión conserva la operación guardada y permite reimprimir',()=>{
    api.post.mockReturnValue(of({entry_id:8,status:'posted'}));api.print.mockReturnValue(throwError(()=>new Error('impresora')));
    component.reviewOperation();component.commit();expect(component.pending).toBeNull();expect(component.error).toContain('guardado');expect(component.success).toContain('#8');
    api.print.mockReturnValue(of(undefined));component.print(8);expect(api.post).toHaveBeenCalledTimes(1);expect(api.print).toHaveBeenCalledTimes(2);
  });
  it('recupera la operación guardada al volver al módulo',()=>{
    const p={user_id:7,idempotency_key:'recover-key',token:'snapshot',kind:'deposit',amount:120};api.pending.mockReturnValue(p);
    component.ngOnInit();expect(component.pending).toBe(p);expect(component.userId).toBe(7);expect(component.blocked).toBe(true);expect(api.post).not.toHaveBeenCalled();
  });
  it('paga solo la multa seleccionada y envía su identificador, no el total de agua',()=>{
    component.account={...account,invoices:[{invoice_id:4,total_amount:22,remaining_amount:22,concepts:[{invoice_concept_id:31,description:'Multa sesión',remaining_amount:15}]}]};
    component.changeApplicationMode('concept');component.toggleConcept(31);
    expect(component.selectedTotal).toBe(15);component.reviewOperation();
    expect(api.quote).toHaveBeenCalledWith(expect.objectContaining({invoice_ids:[4],concept_ids:[31],application_scope:'concepts'}));
    component.toggleConcept(31);expect(component.reviewRequest.concept_ids).toEqual([31]);
  });
  it('al cambiar al saldo completo borra conceptos y cobra solo lo pendiente',()=>{
    component.account={...account,invoices:[{invoice_id:4,total_amount:22,remaining_amount:7,concepts:[]}]};
    component.selectedConcepts=[31];component.changeApplicationMode('invoice');component.toggle(4);
    expect(component.selectedConcepts).toEqual([]);expect(component.selectedTotal).toBe(7);
    component.reviewOperation();expect(component.reviewRequest.concept_ids).toBeUndefined();
  });
  it('no permite revisar conceptos vacíos ni cargos que ya no tienen saldo',()=>{
    component.account={...account,invoices:[{invoice_id:4,total_amount:22,remaining_amount:7,concepts:[{invoice_concept_id:31,remaining_amount:0}]}]};
    component.changeApplicationMode('concept');component.reviewOperation();expect(api.quote).not.toHaveBeenCalled();
    component.toggleConcept(31);expect(component.canReview).toBe(false);
  });

});
