import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { MessageService } from 'primeng/api';
import { FacturasGeneral } from './facturas-general';
import { InvoicesService } from '../../../core/services/invoices.service';
import { PaymentAgreementsService } from '../../../core/services/payment-agreements';
import { BankAccountsService } from '../../../core/services/bank-accounts.service';
import { CollectionAttemptService } from '../../../core/services/collection-attempt.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

describe('Cobros completos y recuperación', () => {
  let component: FacturasGeneral;
  let invoices: any;
  let attempts: any;
  const quote = {user_id:7,customer:'Socio prueba',total:100,invoice_ids:[1],
    debt_payments:[{agreement_id:2,amount:85}],
    invoices:[{invoice_id:1,billing_month:'2026-09',total_amount:15}],
    debts:[{agreement_id:2,description:'Convenio',amount:85}]};
  beforeEach(async () => {
    invoices={getPendingUsers:vi.fn(()=>of([])),getUserInvoices:vi.fn(()=>of([])),
      getUserCollections:vi.fn(()=>of([])),getInvoiceDetails:vi.fn(()=>of({})),
      getCollectionQuote:vi.fn(()=>of(quote)),collectCombinedPayment:vi.fn(),getCollectionReceipt:vi.fn()};
    attempts={read:vi.fn(()=>null),save:vi.fn(),clear:vi.fn(),newKey:vi.fn(()=> 'same-key')};
    await TestBed.configureTestingModule({imports:[FacturasGeneral],providers:[
      {provide:InvoicesService,useValue:invoices},
      {provide:PaymentAgreementsService,useValue:{getByUser:()=>of([])}},
      {provide:BankAccountsService,useValue:{getActiveAccounts:()=>of([])}},
      {provide:CollectionAttemptService,useValue:attempts},
      {provide:ConfirmService,useValue:{confirm:vi.fn()}}
    ]}).overrideComponent(FacturasGeneral,{set:{template:'',imports:[],providers:[{provide:MessageService,useValue:{add:vi.fn()}}]}}).compileComponents();
    component=TestBed.createComponent(FacturasGeneral).componentInstance;
    component.selectedUser={user_id:7,invoices:[]};
  });

  it('cobrar todo usa la selección y total del servidor, no el saldo sumado por la pantalla',()=>{
    component.totalToPay=999;
    component.onCollectAllPayments();
    expect(invoices.getCollectionQuote).toHaveBeenCalledWith({user_id:7,all:true,invoice_ids:[],debt_payments:[]});
    expect(component.totalToPay).toBe(100);
    expect(component.quote?.debts[0].amount).toBe(85);
  });

  it('conserva la misma solicitud ante respuesta perdida, bloquea otro cobro y la reutiliza',()=>{
    component.onCollectAllPayments();component.amountReceived=110;
    invoices.collectCombinedPayment.mockReturnValue(throwError(()=>({status:0})));
    component.onConfirmPayment();
    const first=invoices.collectCombinedPayment.mock.calls[0][0];
    expect(attempts.save).toHaveBeenCalled();
    expect(component.pendingCollection?.request).toBe(first);
    expect(component.collectionBlocked).toBe(true);
    component.onCollectAllPayments();
    expect(invoices.getCollectionQuote).toHaveBeenCalledTimes(1);
    component.retryPendingCollection();
    expect(invoices.collectCombinedPayment.mock.calls[1][0]).toBe(first);
    expect(attempts.newKey).toHaveBeenCalledTimes(1);
  });

  it('doble clic solo envía un cobro y el fallo de PDF conserva el número para reimprimir',()=>{
    const response=new Subject<any>();
    invoices.collectCombinedPayment.mockReturnValue(response);
    invoices.getCollectionReceipt.mockReturnValue(throwError(()=>({status:500})));
    component.onCollectAllPayments();component.amountReceived=100;
    component.onConfirmPayment();component.onConfirmPayment();
    expect(invoices.collectCombinedPayment).toHaveBeenCalledTimes(1);
    response.next({collection_id:99,totalDue:100});response.complete();
    expect(component.pendingCollection).toBeNull();
    expect(component.lastCollectionId).toBe(99);
    expect(component.receiptError).toContain('está registrado');
    component.onOpenCollectionReceipt(99);
    expect(invoices.collectCombinedPayment).toHaveBeenCalledTimes(1);
    expect(invoices.getCollectionReceipt).toHaveBeenCalledTimes(2);
  });

  it('el diálogo usa la selección congelada aunque cambien las casillas de la pantalla',()=>{
    invoices.collectCombinedPayment.mockReturnValue(new Subject());
    component.onCollectAllPayments();component.amountReceived=100;
    component.selectedDebts=[];component.invoicesToCollect=[999];
    component.onConfirmPayment();
    expect(invoices.collectCombinedPayment.mock.calls[0][0].invoice_ids).toEqual([1]);
    expect(invoices.collectCombinedPayment.mock.calls[0][0].debt_payments).toEqual([{agreement_id:2,amount:85}]);
  });

  it('no envía el pago si no pudo guardar la recuperación local',()=>{
    attempts.save.mockImplementation(()=>{throw new Error('Almacenamiento no disponible');});
    component.onCollectAllPayments();component.amountReceived=100;
    component.onConfirmPayment();
    expect(invoices.collectCombinedPayment).not.toHaveBeenCalled();
  });

  it('deuda total cuenta las cuotas facturadas una sola vez',()=>{
    component.userDebts=[{user_id:7,description:'Convenio',total_amount:100,remaining_amount:100,
      available_direct_amount:85,number_of_installments:1,start_month:'2026-09'}];
    expect(component.getTotalDebt({invoices:[{status:'pending',total_amount:15}]})).toBe(100);
  });
});
