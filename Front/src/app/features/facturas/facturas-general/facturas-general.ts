import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';
import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { forkJoin, Subscription, timeout } from 'rxjs';
import { CollectionQuote, PendingCollection } from '../../../core/models/collection.model';
import { CollectionAttemptService } from '../../../core/services/collection-attempt.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ListboxModule } from 'primeng/listbox';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { DialogModule } from 'primeng/dialog';
import { CheckboxModule } from 'primeng/checkbox';
import { SelectModule } from 'primeng/select';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { InvoicesService } from '../../../core/services/invoices.service';
import { PaymentAgreementsService, PaymentAgreement } from '../../../core/services/payment-agreements';
import { BankAccountsService, BankAccount } from '../../../core/services/bank-accounts.service';
import { UserPendingSummary, Invoice } from '../../../core/models/invoice.model';
import { CustomTable } from '../../../shared/components/tables/custom-table/custom-table';
import { TableAction } from '../../../shared/components/tables/custom-table/table-action.model';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { UserService } from '../../../core/services/user.service';

@Component({
  selector: 'app-facturas-general',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    FormsModule,
    ListboxModule,
    ButtonModule,
    CardModule,
    TagModule,
    InputTextModule,
    DialogModule,
    CheckboxModule,
    ToastModule,
    CustomTable,
    SelectModule
  ],
  providers: [MessageService],
  templateUrl: './facturas-general.html',
  styleUrl: './facturas-general.css'
})
export class FacturasGeneral implements OnInit, OnDestroy {
  private cdr = inject(ChangeDetectorRef);
  private invoicesService = inject(InvoicesService);
  private agreementsService = inject(PaymentAgreementsService);
  private bankAccountService = inject(BankAccountsService);
  private messageService = inject(MessageService);
  private confirmationService = inject(ConfirmService);
  private route = inject(ActivatedRoute, { optional: true });
  private userService = inject(UserService);
  private requestedUserLoaded = false;

  private attempts = inject(CollectionAttemptService);
  pendingCollection: PendingCollection | null = null;
  quote: CollectionQuote | null = null;
  quoteLoading = false;
  loadingUser = false;
  userLoadError = '';
  loadingCollections = false;
  collectionsError = '';
  loadingDetails = false;
  detailsError = '';
  private userRequest?: Subscription;
  private collectionsRequest?: Subscription;
  private detailsRequest?: Subscription;
  recoveryError = '';
  receiptError = '';
  receiptLoading = false;
  lastCollectionId: number | null = null;
  collectionHistory: any[] = [];
  showCollections = false;
  private userLoadVersion = 0;
  get collectionBlocked() {return this.paymentProcessing || this.quoteLoading || this.loadingUser || !!this.userLoadError || !!this.pendingCollection || !!this.recoveryError;}

  users: any[] = [];
  selectedUser: any | null = null;
  
  // Invoices
  selectedInvoices: Invoice[] = [];
  showInvoicesTable: boolean = false;
  showInvoiceDetailModal: boolean = false;
  formattedInvoices: any[] = [];

  // Debts (Cuentas por Cobrar)
  userDebts: PaymentAgreement[] = [];
  selectedDebts: { agreement: PaymentAgreement, amountToPay: number }[] = [];
  rawInputValues: { [id: number]: string } = {};

  // Propiedades para el diálogo de cobro
  showPaymentDialog: boolean = false;
  amountReceived: number | null = null;
  cashInputError = '';
  paymentProcessing = false;
  changeAmount: number = 0;
  totalToPay: number = 0;
  invoicesToCollect: number[] = [];
  
  paymentMethod: string = 'cash';
  accountId: number | null = null;
  referenceNumber: string = '';
  activeAccounts: any[] = [];
  paymentMethods = [
    { label: 'Efectivo', value: 'cash' },
    { label: 'Transferencia', value: 'transfer' },
    { label: 'Depósito', value: 'deposit' }
  ];

  stats = {
    total_pending: 0,
    total_amount: 0,
    users_with_debt: 0
  };

  historyColumns = [
    { field: 'invoice_id_display', header: 'ID' },
    { field: 'billing_month_display', header: 'Periodo' },
    { field: 'issue_date_display', header: 'Emisión' },
    { field: 'total_amount_display', header: 'Monto' },
    {
      field: 'status_display',
      header: 'Estado',
      type: 'tag',
      tagSeverity: (val: string) => val === 'PAGADA' ? 'success' : 'warn'
    }
  ];

  historyActions: TableAction[] = [
    {
      icon: 'pi pi-print',
      tooltip: 'Re-imprimir Ticket',
      styleClass: 'p-button-danger',
      command: (row: any) => this.downloadPDF(row.original)
    },
    {
      icon: 'pi pi-trash',
      tooltip: 'Anular Pago',
      styleClass: 'p-button-secondary',
      command: (row: any) => {
        if (row.original.status === 'paid') {
          this.onVoidPayment(row.original);
        }
      }
    }
  ];

  ngOnInit(): void {
    try { this.pendingCollection = this.attempts.read(); }
    catch(error) {this.recoveryError = (error as Error).message;}
    this.loadPendingUsers();
    this.loadAccounts();
  }

  loadAccounts() {
    this.bankAccountService.getActiveAccounts().subscribe(accs => {
      this.activeAccounts = accs.map(a => ({ 
        label: `${a.bank_name} - ${a.account_number}`, 
        value: a.account_id 
      }));
    });
  }

  loadPendingUsers() {
    this.invoicesService.getPendingUsers().subscribe(users => {
      this.users = users;
      this.calculateStats();
      const requestedId = Number(this.route?.snapshot.queryParamMap.get('user_id'));
      if (requestedId > 0 && !this.requestedUserLoaded) {
        this.requestedUserLoaded = true;
        const found = users.find((u: any) => u.user_id === requestedId);
        if (found) this.onSelectUser({ value: found });
        else this.userService.getUser(requestedId).subscribe({
          next: user => this.onSelectUser({ value: { ...user, user_name: `${user.last_name} ${user.first_name}`, user_active: user.status } }),
          error: err => this.messageService.add({ severity: 'error', summary: 'Usuario no disponible', detail: this.errorMessage(err) })
        });
      }
      this.cdr.detectChanges();
    });
  }

  calculateStats() {
    this.stats.total_pending = this.users.reduce((acc, u) => acc + (u.pending_count || 0), 0);
    this.stats.total_amount = this.users.reduce((acc, u) => acc + (parseFloat(u.total_debt) || 0), 0);
    this.stats.users_with_debt = this.users.filter(u => Number(u.total_debt) > 0).length;
  }


  onSelectUser(event: any) {
    const user = event.value;
    const version = ++this.userLoadVersion;
    this.userRequest?.unsubscribe();
    this.collectionsRequest?.unsubscribe();
    this.detailsRequest?.unsubscribe();
    this.userLoadError = this.collectionsError = this.detailsError = '';
    this.loadingCollections = this.loadingDetails = false;
    this.showCollections = this.showInvoiceDetailModal = this.showInvoicesTable = false;
    this.formattedInvoices = [];
    this.selectedInvoices = [];
    this.selectedDebts = [];
    this.userDebts = [];
    this.rawInputValues = {};
    this.collectionHistory = [];
    this.selectedUser = user ? {...user,invoices:[]} : null;
    if (!user) {this.loadingUser=false;return;}
    this.loadingUser = true;
    this.userRequest = forkJoin({invoices:this.invoicesService.getUserInvoices(user.user_id),
      debts:this.agreementsService.getByUser(user.user_id)}).pipe(timeout(15000)).subscribe({
      next:({invoices,debts})=>{
        if(version !== this.userLoadVersion) return;
        this.selectedUser = {...user,invoices,pending_count:invoices.filter(i=>i.status==='pending' && Number(i.total_amount)>0).length};
        this.prepareFormattedInvoices(invoices);
        this.userDebts = debts.filter(d=>d.status==='active' && Number(d.remaining_amount)>0);
        const firstPending = invoices.find(i=>i.status==='pending' && Number(i.total_amount)>0);
        this.selectedInvoices = firstPending ? [firstPending] : [];
        this.loadingUser=false;
        this.cdr.detectChanges();
      },
      error:err=>{
        if(version !== this.userLoadVersion) return;
        this.loadingUser=false;
        this.userLoadError=this.errorMessage(err);
        this.cdr.detectChanges();
      }
    });
  }

  ngOnDestroy() {
    ++this.userLoadVersion;
    this.userRequest?.unsubscribe();
    this.collectionsRequest?.unsubscribe();
    this.detailsRequest?.unsubscribe();
  }

  onOpenCollections() {
    if (!this.selectedUser || this.loadingUser || this.userLoadError || this.loadingCollections) return;
    this.showCollections = true;
    this.loadingCollections = true;
    this.collectionsError = '';
    this.collectionHistory = [];
    const version = this.userLoadVersion;
    this.collectionsRequest?.unsubscribe();
    this.collectionsRequest = this.invoicesService.getUserCollections(this.selectedUser.user_id).pipe(timeout(15000)).subscribe({
      next: rows => {
        if (version !== this.userLoadVersion) return;
        this.collectionHistory = rows;
        this.loadingCollections = false;
        this.cdr.markForCheck();
      },
      error: err => {
        if (version !== this.userLoadVersion) return;
        this.collectionsError = this.errorMessage(err);
        this.loadingCollections = false;
        this.cdr.markForCheck();
      }
    });
  }

  debtAvailable(debt:PaymentAgreement):number {
    return Math.max(0,Number(debt.available_direct_amount ?? debt.remaining_amount ?? 0));
  }

  prepareFormattedInvoices(invoices: Invoice[]) {
    this.formattedInvoices = invoices.map(inv => ({
      invoice_id_display: `#${inv.invoice_id}`,
      billing_month_display: this.formatMonth(inv.billing_month),
      issue_date_display: new Date(inv.issue_date).toLocaleDateString('es-ES'),
      total_amount_display: `$${Number(inv.total_amount).toFixed(2)}`,
      status_display: inv.status === 'paid' ? 'PAGADA' : 'PENDIENTE',
      original: inv
    }));
  }

  isSelected(invoice: Invoice): boolean {
    return this.selectedInvoices.some(i => i.invoice_id === invoice.invoice_id);
  }

  isDebtSelected(debt: PaymentAgreement): boolean {
    return this.selectedDebts.some(d => d.agreement.agreement_id === debt.agreement_id);
  }

  getDebtPaymentAmount(debt: PaymentAgreement): number {
    const found = this.selectedDebts.find(d => d.agreement.agreement_id === debt.agreement_id);
    return found ? found.amountToPay : this.debtAvailable(debt);
  }

  onCardClick(invoice: Invoice) {
    this.selectedInvoices = [invoice];
    this.cdr.detectChanges();
  }

  toggleInvoiceSelection(invoice: Invoice) {
    if (this.isSelected(invoice)) {
      this.selectedInvoices = this.selectedInvoices.filter(i => i.invoice_id !== invoice.invoice_id);
    } else {
      this.selectedInvoices.push(invoice);
    }
    this.cdr.detectChanges();
  }

  toggleDebtSelection(debt: PaymentAgreement) {
    if(this.collectionBlocked || this.debtAvailable(debt)<=0) return;
    if (this.isDebtSelected(debt)) {
      this.selectedDebts = this.selectedDebts.filter(d => d.agreement.agreement_id !== debt.agreement_id);
      if (debt.agreement_id !== undefined) {
        delete this.rawInputValues[debt.agreement_id];
      }
    } else {
      this.selectedDebts.push({ agreement: debt, amountToPay: this.debtAvailable(debt) });
    }
    this.cdr.detectChanges();
  }

  updateDebtAmount(debt: PaymentAgreement, amount: string) {
    const numAmount = parseFloat(amount);
    const found = this.selectedDebts.find(d => d.agreement.agreement_id === debt.agreement_id);
    if (found) {
      found.amountToPay = isNaN(numAmount) ? 0 : numAmount;
      this.cdr.detectChanges();
    }
  }

  getDebtPaymentAmountFormatted(debt: PaymentAgreement): string {
    if (debt.agreement_id !== undefined && this.rawInputValues[debt.agreement_id] !== undefined) {
      return this.rawInputValues[debt.agreement_id];
    }
    const amount = this.getDebtPaymentAmount(debt);
    return amount.toFixed(2);
  }

  onDebtInput(event: Event, debt: PaymentAgreement) {
    const inputElement = event.target as HTMLInputElement;
    let value = inputElement.value;
    
    let cleanValue = value.replace(/,/g, '.');
    cleanValue = cleanValue.replace(/[^0-9.]/g, '');
    const parts = cleanValue.split('.');
    if (parts.length > 2) {
      cleanValue = parts[0] + '.' + parts.slice(1).join('');
    }
    if (parts.length === 2 && parts[1].length > 2) {
      cleanValue = parts[0] + '.' + parts[1].substring(0, 2);
    }
    
    let amount = parseFloat(cleanValue);
    if (isNaN(amount) || amount < 0) {
      amount = 0;
    }
    
    const maxVal = this.debtAvailable(debt);
    if (amount > maxVal) {
      amount = maxVal;
      cleanValue = maxVal.toString();
    }
    
    if (debt.agreement_id !== undefined) {
      this.rawInputValues[debt.agreement_id] = cleanValue;
    }
    
    const found = this.selectedDebts.find(d => d.agreement.agreement_id === debt.agreement_id);
    if (found) {
      found.amountToPay = amount;
    } else {
      this.selectedDebts.push({ agreement: debt, amountToPay: amount });
    }
    
    inputElement.value = cleanValue;
  }

  onDebtBlur(event: Event, debt: PaymentAgreement) {
    if (debt.agreement_id !== undefined) {
      delete this.rawInputValues[debt.agreement_id];
    }
    const amount = this.getDebtPaymentAmount(debt);
    const inputElement = event.target as HTMLInputElement;
    inputElement.value = amount.toFixed(2);
    this.cdr.detectChanges();
  }

  get selectedAlreadyPaid(){return this.roundMoney(this.selectedInvoices.reduce((sum,i)=>sum+Number(i.total_amount)-Number(i.remaining_amount??i.total_amount),0));}

  get totalSelectedInvoicesAmount(): number {
    return this.roundMoney(this.selectedInvoices.reduce((acc, inv) => acc + Number(inv.remaining_amount??inv.total_amount), 0));
  }

  get totalSelectedDebtsAmount(): number {
    return this.roundMoney(this.selectedDebts.reduce((acc, debt) => acc + Number(debt.amountToPay), 0));
  }

  get totalSelectedAmount(): number {
    return this.roundMoney(this.totalSelectedInvoicesAmount + this.totalSelectedDebtsAmount);
  }

  get totalConsumptionAmount(): number {
    return this.selectedInvoices.reduce((acc, inv) => {
      const consumption = inv.details?.readings?.reduce((sum: number, r: any) => sum + r.amount, 0) || 0;
      return acc + consumption;
    }, 0);
  }

  get totalConceptsAmount(): number {
    return this.selectedInvoices.reduce((acc, inv) => {
      const concepts = inv.details?.concepts?.reduce((sum: number, c: any) => sum + c.amount, 0) || 0;
      return acc + concepts;
    }, 0);
  }

  get selectedInvoiceForDetail(): Invoice | null {
    return this.selectedInvoices.length > 0 ? this.selectedInvoices[this.selectedInvoices.length - 1] : null;
  }

  get allSelectedPaid(): boolean {
    if (this.selectedInvoices.length === 0) return false;
    return this.selectedInvoices.every(inv => inv.status === 'paid');
  }

  get allSelectedPending(): boolean {
    if (this.selectedInvoices.length === 0 && this.selectedDebts.length === 0) return false;
    
    // Si hay facturas, todas deben ser pendientes.
    if (this.selectedInvoices.length > 0) {
      return this.selectedInvoices.every(inv => inv.status === 'pending');
    }
    
    // Si no hay facturas pero hay deudas seleccionadas
    return this.selectedDebts.length > 0;
  }

  onOpenInvoiceDetail() {
    if (!this.selectedInvoices.length || this.loadingDetails || this.loadingUser || this.userLoadError) return;
    this.showInvoiceDetailModal = true;
    this.detailsError = '';
    const missing = this.selectedInvoices.filter(invoice => !invoice.details);
    if (missing.length) {
      const version = this.userLoadVersion;
      this.loadingDetails = true;
      this.detailsRequest?.unsubscribe();
      this.detailsRequest = forkJoin(missing.map(invoice => this.invoicesService.getInvoiceDetails(invoice.invoice_id)))
        .pipe(timeout(15000)).subscribe({
          next: details => {
            if (version !== this.userLoadVersion) return;
            missing.forEach((invoice, index) => invoice.details = details[index]);
            this.loadingDetails = false;
            this.cdr.markForCheck();
          },
          error: err => {
            if (version !== this.userLoadVersion) return;
            this.loadingDetails = false;
            this.detailsError = this.errorMessage(err);
            this.cdr.markForCheck();
          }
        });
    }
    this.cdr.detectChanges();
  }

  getPendingCount(user: any): number {
    return user.pending_count || 0;
  }

  getTotalDebt(user: any): number {
    const invoicesDebt = (user?.invoices || []).filter((i:Invoice)=>i.status==='pending')
      .reduce((sum:number,i:Invoice)=>sum+Number(i.remaining_amount??i.total_amount),0);
    return this.roundMoney(invoicesDebt + this.userDebts.reduce((sum,d)=>sum+this.debtAvailable(d),0));
  }

  onCollectPayment() {if(this.allSelectedPending) this.prepareCollection(false);}
  onCollectAllPayments() {this.prepareCollection(true);}

  private prepareCollection(all:boolean) {
    if(this.collectionBlocked || !this.selectedUser) return;
    this.quoteLoading=true;
    const userId=this.selectedUser.user_id;
    this.invoicesService.getCollectionQuote({user_id:userId,all,
      invoice_ids:all ? [] : this.selectedInvoices.map(i=>i.invoice_id),
      debt_payments:all ? [] : this.selectedDebts.map(d=>({agreement_id:d.agreement.agreement_id!,amount:d.amountToPay}))
    }).subscribe({
      next:quote=>{
        this.quoteLoading=false;
        if(this.selectedUser?.user_id!==userId) return;
        this.quote=quote;
        this.invoicesToCollect=quote.invoice_ids;
        this.totalToPay=quote.total;
        this.openPaymentDialog();
      },
      error:err=>{
        this.quoteLoading=false;
        this.messageService.add({severity:'error',summary:'Revise la selección',detail:this.errorMessage(err)});
        this.cdr.markForCheck();
      }
    });
  }

  openPaymentDialog() {
    if (this.paymentProcessing) return;
    this.amountReceived = null;
    this.cashInputError = '';
    this.changeAmount = 0;
    this.paymentMethod = 'cash';
    this.accountId = null;
    this.referenceNumber = '';
    this.showPaymentDialog = true;
    this.cdr.detectChanges();
  }

  onCashInput(event: Event) {
    const input = event.target as HTMLInputElement;
    const value = input.valueAsNumber;
    const invalid = input.validity.badInput || (input.value !== '' && (!Number.isFinite(value) || value < 0));
    this.cashInputError = invalid ? 'Ingrese un importe de cero o mayor.' : '';
    this.amountReceived = invalid || input.value === '' ? null : value;
    if (invalid) input.value = '';
    this.calculateChange();
  }

  onCashKeydown(event: KeyboardEvent) {
    if (!event.ctrlKey && !event.metaKey && ['-', '+', 'e', 'E'].includes(event.key)) event.preventDefault();
  }

  get cashAmountValid(): boolean {
    return this.amountReceived !== null && Number.isFinite(this.amountReceived) && this.amountReceived >= 0 && this.amountReceived >= this.totalToPay;
  }

  calculateChange() {
    if (this.amountReceived !== null && Number.isFinite(this.amountReceived) && this.amountReceived >= 0) {
      this.changeAmount = this.roundMoney(Math.max(0, this.amountReceived - this.totalToPay));
    } else {
      this.changeAmount = 0;
    }
    this.cdr.detectChanges();
  }

  onCashEnter(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    if ((event as KeyboardEvent).repeat || (event as KeyboardEvent).isComposing) return;
    if (this.paymentMethod === 'cash') this.onConfirmPayment();
  }

  onConfirmPayment() {
    if (this.paymentProcessing || !this.showPaymentDialog || !this.quote || this.pendingCollection) return;
    if (!Number.isFinite(this.totalToPay) || this.totalToPay <= 0) return;
    if (this.paymentMethod === 'cash') {
      if (!this.cashAmountValid) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Atención',
          detail: 'El monto recibido en efectivo debe ser mayor o igual al total a pagar.'
        });
        return;
      }
    } else {
      this.amountReceived = this.totalToPay;
      this.changeAmount = 0;
    }
    
    if (this.paymentMethod !== 'cash' && !this.accountId) {
      this.messageService.add({severity:'warn', summary:'Atención', detail:'Debe seleccionar una cuenta bancaria'});
      return;
    }

    const attempt:PendingCollection = {
      customer:this.quote.customer,
      request:{user_id:this.quote.user_id, invoice_ids:[...this.quote.invoice_ids],
        debt_payments:this.quote.debt_payments.map(d=>({...d})),
        expected_total:this.quote.total,amount_tendered:this.amountReceived || this.totalToPay,
        payment_method:this.paymentMethod,account_id:this.paymentMethod==='cash'?null:this.accountId,
        reference_number:this.referenceNumber || null,idempotency_key:this.attempts.newKey()}
    };
    try {this.attempts.save(attempt);this.pendingCollection=attempt;}
    catch(error) {
      this.messageService.add({severity:'error',summary:'No se inició el cobro',detail:(error as Error).message});
      return;
    }
    this.submitPendingCollection();
  }

  retryPendingCollection() {if(this.pendingCollection && !this.paymentProcessing) this.submitPendingCollection();}

  private submitPendingCollection() {
    const attempt=this.pendingCollection;
    if(!attempt || this.paymentProcessing) return;
    this.paymentProcessing=true;
    this.invoicesService.collectCombinedPayment(attempt.request).subscribe({
      next:result=>{
        this.paymentProcessing=false;
        if(!Number.isSafeInteger(Number(result.collection_id)) || Number(result.collection_id)<=0) {
          this.showPaymentDialog=false;
          this.messageService.add({severity:'error',summary:'Respuesta incompleta',detail:'Verifique el mismo cobro con el botón de recuperación.'});
          this.cdr.markForCheck();return;
        }
        this.lastCollectionId=Number(result.collection_id);
        this.clearPendingCollection();
        this.showPaymentDialog=false;
        this.quote=null;
        this.selectedInvoices=[];
        this.selectedDebts=[];
        this.messageService.add({severity:'success',summary:`Cobro #${result.collection_id} registrado`,
          detail:`Total $${Number(result.totalDue).toFixed(2)}. El comprobante completo está disponible para imprimir o descargar.`});
        this.onOpenCollectionReceipt(this.lastCollectionId);
        this.refreshData();
      },
      error:err=>{
        this.paymentProcessing=false;
        this.showPaymentDialog=false;
        // Una respuesta perdida no prueba que el pago falló: conservar la misma solicitud.
        const definiteRejection=[400,404,409,422].includes(err.status) && typeof (err.error?.error || err.error?.message)==='string';
        if(definiteRejection) {this.clearPendingCollection();this.quote=null;this.refreshData();}
        this.messageService.add({severity:'error',summary:definiteRejection?'Cobro no aceptado':'Cobro pendiente de verificar',
          detail:definiteRejection?this.errorMessage(err):'No se confirmó la respuesta. Use Verificar / reintentar; se enviará el mismo cobro sin duplicarlo.'});
        this.cdr.markForCheck();
      }
    });
  }

  private clearPendingCollection() {
    try {this.attempts.clear(this.pendingCollection!.request.idempotency_key);this.pendingCollection=null;this.recoveryError='';}
    catch {this.recoveryError='El cobro se resolvió, pero no se pudo limpiar la recuperación local. Revise el historial.';}
  }

  onOpenCollectionReceipt(collectionId:number) {
    if(this.receiptLoading) return;
    this.lastCollectionId=collectionId;
    this.receiptLoading=true;
    this.receiptError='';
    this.invoicesService.printCollectionReceipt(collectionId).subscribe({
      next:()=>{
        this.receiptLoading=false;
        this.cdr.markForCheck();
      },
      error:()=>{
        this.receiptLoading=false;
        this.receiptError=`El cobro #${collectionId} está registrado. No se pudo abrir la impresión; abra Recibos / Imprimir para reintentarlo sin volver a cobrar.`;
        this.cdr.markForCheck();
      }
    });
  }

  private roundMoney(value:number) {return Math.round((value+Number.EPSILON)*100)/100;}
  private errorMessage(error:any):string {
    if(error?.name === 'TimeoutError') return 'La consulta está tardando demasiado. Revise la conexión e intente nuevamente.';
    return error?.error?.error || error?.error?.message || 'No se pudo completar la consulta. Inténtelo nuevamente.';
  }

  refreshData() {
    this.loadPendingUsers();
    if (this.selectedUser) {
      // Re-trigger selection logic to refresh all parts
      this.onSelectUser({ value: this.selectedUser });
    }
  }

  onViewAllInvoices() {
    if(this.loadingUser || this.userLoadError) return;
    this.showInvoicesTable = true;
    this.cdr.detectChanges();
  }

  onVoidPayment(invoice: Invoice) {
    if(invoice.advance_entry_id&&!invoice.cash_payment_id) {
      this.messageService.add({severity:'info',summary:'Pagada con anticipo',detail:'Anule la aplicación #'+invoice.advance_entry_id+' desde Anticipos. Se restaurará el saldo a favor y las facturas de esa operación.'});
      return;
    }
    this.confirmationService.confirm({
      message: `¿Estás seguro de que deseas ANULAR el pago de la factura de ${this.formatMonth(invoice.billing_month)}? La factura volverá a estar pendiente de cobro.`,
      header: 'Confirmar Anulación',
      inputLabel: 'Motivo de la anulación',
      inputMinLength: 5,
      acceptLabel: 'Sí, Anular',
      rejectLabel: 'Cerrar',
      accept: (reason) => {
        if (!reason || reason.trim().length < 5) return;
        this.invoicesService.voidPayment(invoice.invoice_id, reason.trim()).subscribe({
          next: () => {
            this.messageService.add({
              severity: 'success',
              summary: 'Anulado',
              detail: 'El pago ha sido anulado y la factura está pendiente.'
            });
            this.refreshData();
          },
          error: () => {
            this.messageService.add({
              severity: 'error',
              summary: 'Error',
              detail: 'No se pudo anular el pago.'
            });
          }
        });
      }
    });
  }

  downloadPDF(invoice: Invoice) {
    const print=invoice.advance_entry_id&&!invoice.cash_payment_id?this.invoicesService.printAdvanceReceipt(invoice.advance_entry_id):this.invoicesService.printReceipt([invoice.invoice_id]);
    print.subscribe({error:()=>this.messageService.add({severity:'error',summary:'No se pudo imprimir',detail:'El pago está guardado. Intente nuevamente desde el historial.'})});
  }

  formatMonth(billingMonth: string): string {
    const months: { [key: string]: string } = {
      '01': 'ENERO', '02': 'FEBRERO', '03': 'MARZO', '04': 'ABRIL',
      '05': 'MAYO', '06': 'JUNIO', '07': 'JULIO', '08': 'AGOSTO',
      '09': 'SEPTIEMBRE', '10': 'OCTUBRE', '11': 'NOVIEMBRE', '12': 'DICIEMBRE'
    };
    const [year, month] = billingMonth.split('-');
    return `${year}-${months[month] || month}`;
  }
}
