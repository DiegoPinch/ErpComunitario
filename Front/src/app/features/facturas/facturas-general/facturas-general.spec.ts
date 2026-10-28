import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError, Observable } from 'rxjs';
import { vi } from 'vitest';
import { MessageService } from 'primeng/api';
import { FacturasGeneral } from './facturas-general';
import { InvoicesService } from '../../../core/services/invoices.service';
import { PaymentAgreementsService } from '../../../core/services/payment-agreements';
import { BankAccountsService } from '../../../core/services/bank-accounts.service';
import { CollectionAttemptService } from '../../../core/services/collection-attempt.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';
import { UserService } from '../../../core/services/user.service';
import { ActivatedRoute } from '@angular/router';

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
      getCollectionQuote:vi.fn(()=>of(quote)),collectCombinedPayment:vi.fn(),printCollectionReceipt:vi.fn()};
    attempts={read:vi.fn(()=>null),save:vi.fn(),clear:vi.fn(),newKey:vi.fn(()=> 'same-key')};
    await TestBed.configureTestingModule({imports:[FacturasGeneral],providers:[
      {provide:InvoicesService,useValue:invoices},
      {provide:UserService,useValue:{getUser:()=>of({user_id:7,first_name:'QA',last_name:'RETIRADO',status:0})}},
      {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:{get:()=>null}}}},
      {provide:PaymentAgreementsService,useValue:{getByUser:()=>of([])}},
      {provide:BankAccountsService,useValue:{getActiveAccounts:()=>of([])}},
      {provide:CollectionAttemptService,useValue:attempts},
      {provide:ConfirmService,useValue:{confirm:vi.fn()}}
    ]}).overrideComponent(FacturasGeneral,{set:{template:'',imports:[],providers:[{provide:MessageService,useValue:{add:vi.fn()}}]}}).compileComponents();
    component=TestBed.createComponent(FacturasGeneral).componentInstance;
    component.selectedUser={user_id:7,invoices:[]};
  });

  it('rechaza efectivo negativo pegado y no permite confirmar el cobro',()=>{
    component.onCollectAllPayments();
    const input=document.createElement('input');input.type='number';input.value='-0.11';
    component.onCashInput({target:input} as unknown as Event);
    expect(input.value).toBe('');expect(component.amountReceived).toBeNull();
    expect(component.cashInputError).not.toBe('');expect(component.changeAmount).toBe(0);
    component.onConfirmPayment();expect(invoices.collectCombinedPayment).not.toHaveBeenCalled();
    input.value='120.50';component.onCashInput({target:input} as unknown as Event);
    expect(component.cashInputError).toBe('');expect(component.cashAmountValid).toBe(true);
    expect(component.changeAmount).toBe(20.5);
    input.value='';component.onCashInput({target:input} as unknown as Event);
    expect(component.cashAmountValid).toBe(false);expect(component.changeAmount).toBe(0);
  });

  it('bloquea el signo negativo y rechaza importes inválidos antes de enviar',()=>{
    component.onCollectAllPayments();
    const key=new KeyboardEvent('keydown',{key:'-',cancelable:true});component.onCashKeydown(key);
    expect(key.defaultPrevented).toBe(true);
    for(const amount of [-1,NaN,Infinity,99.99]) {
      component.amountReceived=amount;component.onConfirmPayment();expect(component.cashAmountValid).toBe(false);
    }
    expect(attempts.save).not.toHaveBeenCalled();expect(invoices.collectCombinedPayment).not.toHaveBeenCalled();
  });

  it('incluye deudas sin factura en los indicadores y permite seleccionar al retirado',()=>{
    component.users=[{user_id:7,pending_count:0,total_debt:50,user_active:0}];component.calculateStats();
    expect(component.stats.users_with_debt).toBe(1);expect(component.stats.total_amount).toBe(50);
    TestBed.inject(PaymentAgreementsService).getByUser=vi.fn(()=>of([{agreement_id:2,status:'active',remaining_amount:50,available_direct_amount:50}] as any));
    component.onSelectUser({value:component.users[0]});
    expect(component.selectedUser.user_active).toBe(0);expect(component.selectedInvoices.length).toBe(0);
    expect(component.userDebts.length).toBe(1);expect(component.getTotalDebt(component.selectedUser)).toBe(50);
    component.selectedDebts=[{agreement:component.userDebts[0],amountToPay:50}];expect(component.allSelectedPending).toBe(true);
  });

  it('abre el historial desde Retirados aunque el socio ya no tenga deuda',()=>{
    TestBed.inject(ActivatedRoute).snapshot.queryParamMap.get=()=> '7';
    component.loadPendingUsers();
    expect(component.selectedUser.user_id).toBe(7);expect(component.selectedUser.user_active).toBe(0);
    expect(invoices.getUserCollections).not.toHaveBeenCalled();
    component.onOpenCollections();
    expect(invoices.getUserCollections).toHaveBeenCalledWith(7);
    expect(invoices.getUserInvoices).toHaveBeenCalledWith(7);
  });

  it('cambiar de socio no espera recibos ni descarga detalles no solicitados',()=>{
    const history=new Subject<any[]>();invoices.getUserCollections.mockReturnValue(history);
    invoices.getUserInvoices.mockReturnValue(of([{invoice_id:1,status:'pending',total_amount:8,billing_month:'2026-10',issue_date:'2026-10-01'}]));
    component.onSelectUser({value:{user_id:7}});
    expect(component.loadingUser).toBe(false);expect(component.selectedInvoices.length).toBe(1);
    expect(invoices.getUserCollections).not.toHaveBeenCalled();expect(invoices.getInvoiceDetails).not.toHaveBeenCalled();
    component.onOpenCollections();expect(component.loadingCollections).toBe(true);expect(component.loadingUser).toBe(false);
    history.next([{collection_id:99}]);history.complete();expect(component.collectionHistory[0].collection_id).toBe(99);
  });

  it('cancela consultas anteriores al cambiar rápido de socio',()=>{
    const canceled=vi.fn();
    invoices.getUserInvoices.mockReturnValueOnce(new Observable(()=>canceled)).mockReturnValueOnce(of([]));
    component.onSelectUser({value:{user_id:7}});expect(component.loadingUser).toBe(true);
    component.onSelectUser({value:{user_id:8}});expect(canceled).toHaveBeenCalledTimes(1);
    expect(component.selectedUser.user_id).toBe(8);expect(component.loadingUser).toBe(false);
  });

  it('seleccionar facturas es local y el detalle se carga solo al abrirlo',()=>{
    const a={invoice_id:1,total_amount:8} as any,b={invoice_id:2,total_amount:7} as any;
    component.onCardClick(a);component.toggleInvoiceSelection(b);
    expect(invoices.getInvoiceDetails).not.toHaveBeenCalled();
    const details=new Subject<any>();invoices.getInvoiceDetails.mockReturnValue(details);
    component.onOpenInvoiceDetail();component.onOpenInvoiceDetail();
    expect(invoices.getInvoiceDetails).toHaveBeenCalledTimes(2);expect(component.loadingDetails).toBe(true);
    details.next({readings:[{amount:7}],concepts:[{amount:1}]});details.complete();
    expect(component.loadingDetails).toBe(false);expect(component.totalConsumptionAmount).toBe(14);
    component.onOpenInvoiceDetail();expect(invoices.getInvoiceDetails).toHaveBeenCalledTimes(2);
  });

  it('un fallo de saldos bloquea cobrar y permite reintentar sin mostrar al socio al día',()=>{
    invoices.getUserInvoices.mockReturnValueOnce(throwError(()=>({status:500}))).mockReturnValueOnce(of([]));
    component.onSelectUser({value:{user_id:7}});
    expect(component.userLoadError).not.toBe('');expect(component.collectionBlocked).toBe(true);
    expect(component.selectedUser.user_id).toBe(7);
    component.onSelectUser({value:component.selectedUser});expect(component.userLoadError).toBe('');
    expect(component.collectionBlocked).toBe(false);
  });

  it('los fallos de recibos y detalles se muestran sin bloquear los saldos',()=>{
    invoices.getUserCollections.mockReturnValue(throwError(()=>({status:500})));
    component.onOpenCollections();expect(component.collectionsError).not.toBe('');expect(component.loadingCollections).toBe(false);
    component.selectedInvoices=[{invoice_id:1} as any];invoices.getInvoiceDetails.mockReturnValue(throwError(()=>({status:500})));
    component.onOpenInvoiceDetail();expect(component.detailsError).not.toBe('');expect(component.loadingDetails).toBe(false);
    expect(component.collectionBlocked).toBe(false);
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
    invoices.printCollectionReceipt.mockReturnValue(throwError(()=>({status:500})));
    component.onCollectAllPayments();component.amountReceived=100;
    component.onConfirmPayment();component.onConfirmPayment();
    expect(invoices.collectCombinedPayment).toHaveBeenCalledTimes(1);
    response.next({collection_id:99,totalDue:100});response.complete();
    expect(component.pendingCollection).toBeNull();
    expect(component.lastCollectionId).toBe(99);
    expect(component.receiptError).toContain('está registrado');
    component.onOpenCollectionReceipt(99);
    expect(invoices.collectCombinedPayment).toHaveBeenCalledTimes(1);
    expect(invoices.printCollectionReceipt).toHaveBeenCalledTimes(2);
  });

  it('el diálogo usa la selección congelada aunque cambien las casillas de la pantalla',()=>{
    invoices.collectCombinedPayment.mockReturnValue(new Subject());
    component.onCollectAllPayments();component.amountReceived=100;
    component.selectedDebts=[];component.invoicesToCollect=[999];
    component.onConfirmPayment();
    expect(invoices.collectCombinedPayment.mock.calls[0][0].invoice_ids).toEqual([1]);
    expect(invoices.collectCombinedPayment.mock.calls[0][0].debt_payments).toEqual([{agreement_id:2,amount:85}]);
  });

  it('imprime el recibo completo automáticamente al confirmar, sin abrir el visor',()=>{
    invoices.collectCombinedPayment.mockReturnValue(of({collection_id:99,totalDue:100}));
    invoices.printCollectionReceipt.mockReturnValue(of(undefined));
    component.onCollectAllPayments();component.amountReceived=100;component.onConfirmPayment();
    expect(invoices.printCollectionReceipt).toHaveBeenCalledWith(99);
    expect(component.receiptLoading).toBe(false);
    expect(component.showPaymentDialog).toBe(false);
  });

  it('si faltan lecturas no abre la confirmación ni envía ningún cobro',()=>{
    invoices.getCollectionQuote.mockReturnValue(throwError(()=>({status:409,error:{error:'Faltan lecturas de agua'}})));
    component.onCollectAllPayments();
    expect(component.showPaymentDialog).toBe(false);
    expect(component.quoteLoading).toBe(false);
    expect(invoices.collectCombinedPayment).not.toHaveBeenCalled();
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
  it('cobra únicamente el saldo restante tras aplicar una multa con anticipo',()=>{
    const inv={invoice_id:691,user_id:7,billing_month:'2026-10',total_amount:22,remaining_amount:7,issue_date:'2026-10-24',status:'pending' as const,advance_entry_id:8};
    component.selectedInvoices=[inv];component.selectedUser={user_id:7,invoices:[inv]};component.userDebts=[];
    expect(component.totalSelectedInvoicesAmount).toBe(7);
    expect(component.totalSelectedAmount).toBe(7);
    expect(component.selectedAlreadyPaid).toBe(15);
    expect(component.getTotalDebt(component.selectedUser)).toBe(7);
  });

});
