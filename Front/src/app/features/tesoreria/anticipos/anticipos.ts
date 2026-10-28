import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DialogModule } from 'primeng/dialog';
import { AdvancesService } from '../../../core/services/advances.service';
import { BankAccountsService } from '../../../core/services/bank-accounts.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';

@Component({selector:'app-anticipos',standalone:true,imports:[CommonModule,FormsModule,RouterLink,DialogModule],
  templateUrl:'./anticipos.html',styleUrl:'./anticipos.css'})
export class Anticipos implements OnInit {
  private api=inject(AdvancesService);
  private bankApi=inject(BankAccountsService);
  private confirm=inject(ConfirmService);
  private route=inject(ActivatedRoute);
  private cdr=inject(ChangeDetectorRef);
  users:any[]=[];banks:any[]=[];account:any=null;userId:number|null=null;search='';onlyBalance=false;
  kind='deposit';amount:number|null=null;description='';method='cash';bankId:number|null=null;reference='';selected:number[]=[];
  applicationMode='invoice';selectedConcepts:number[]=[];
  loading=false;busy=false;printBusy=false;error='';success='';pending:any=null;review:any=null;reviewRequest:any=null;reviewOpen=false;storageError=false;
  private loadVersion=0;
  labels:Record<string,string>={deposit:'Anticipo recibido',application:'Aplicación a facturas',refund:'Devolución de saldo'};
  get filtered(){const q=this.search.trim().toLocaleLowerCase();return this.users.filter(u=>(!this.onlyBalance||u.balance>0)&&(!q||(u.name+' '+u.national_id).toLocaleLowerCase().includes(q)));}
  get selectedTotal(){if(this.applicationMode==='concept')return Math.round((this.account?.invoices||[]).flatMap((i:any)=>i.concepts||[]).filter((c:any)=>this.selectedConcepts.includes(c.invoice_concept_id)).reduce((s:number,c:any)=>s+Number(c.remaining_amount),0)*100)/100;return Math.round((this.account?.invoices||[]).filter((i:any)=>this.selected.includes(i.invoice_id)).reduce((s:number,i:any)=>s+Number(i.remaining_amount??i.total_amount),0)*100)/100;}
  get totalBalance(){return this.users.reduce((s,u)=>s+Number(u.balance),0);}
  get blocked(){return this.busy||this.loading||!!this.pending||this.storageError;}
  get canReview(){return !!this.account&&!this.blocked&&this.description.trim().length>=5 && (this.kind==='application'?this.selectedTotal>0:this.amount!==null&&this.amount>0) && (this.kind!=='deposit'||this.account.user.status);}
  ngOnInit(){
    try{this.pending=this.api.pending();}catch(e:any){this.error=e.message;this.storageError=true;}
    this.refreshUsers();
    this.bankApi.getActiveAccounts().subscribe({next:b=>{this.banks=b;this.cdr.markForCheck();},error:()=>{this.error='No se pudieron cargar las cuentas bancarias.';this.cdr.markForCheck();}});
    const uid=Number(this.pending?.user_id||this.route.snapshot.queryParamMap.get('userId'));
    if(uid>0)this.choose(uid);
  }
  refreshUsers(){this.api.users().subscribe({next:u=>{this.users=u;this.cdr.markForCheck();},error:e=>this.showError(e)});}
  choose(id:number){
    if(this.busy)return;
    const version=++this.loadVersion;this.userId=id;this.account=null;this.selected=[];this.selectedConcepts=[];this.loading=true;
    this.api.account(id).subscribe({next:a=>{if(version!==this.loadVersion)return;this.account=a;this.loading=false;this.cdr.markForCheck();},error:e=>{if(version!==this.loadVersion)return;this.loading=false;this.showError(e);}});
  }
  changeKind(kind:string){if(this.blocked)return;this.kind=kind;this.amount=null;this.description='';this.selected=[];this.selectedConcepts=[];this.error='';this.success='';}
  toggle(id:number){this.selected=this.selected.includes(id)?this.selected.filter(n=>n!==id):[...this.selected,id];}
  changeApplicationMode(mode:string){this.applicationMode=mode;this.selected=[];this.selectedConcepts=[];}
  toggleConcept(id:number){this.selectedConcepts=this.selectedConcepts.includes(id)?this.selectedConcepts.filter(n=>n!==id):[...this.selectedConcepts,id];}
  get applicationInvoices(){return this.applicationMode==='concept'?(this.account?.invoices||[]).filter((i:any)=>(i.concepts||[]).some((c:any)=>this.selectedConcepts.includes(c.invoice_concept_id))).map((i:any)=>i.invoice_id):[...this.selected];}
  reviewOperation(){
    if(!this.canReview)return;
    this.error='';this.success='';this.busy=true;
    const data={user_id:this.userId,kind:this.kind,description:this.description,amount:this.amount,invoice_ids:this.applicationInvoices,
      ...(this.kind==='application'&&this.applicationMode==='concept'?{application_scope:'concepts',concept_ids:[...this.selectedConcepts]}:{}),
      payment_method:this.method,account_id:this.method==='cash'?null:this.bankId,reference_number:this.reference};
    this.api.quote(data).subscribe({next:q=>{this.busy=false;this.review=q;this.reviewRequest={...data,token:q.token,idempotency_key:this.api.newKey()};this.reviewOpen=true;this.cdr.markForCheck();},error:e=>{this.busy=false;this.showError(e);}});
  }
  commit(){
    if(this.busy||!this.reviewRequest)return;
    try{this.api.save(this.reviewRequest);this.pending=this.reviewRequest;}catch(e:any){this.error=e.message;this.cdr.markForCheck();return;}
    this.reviewOpen=false;this.retry();
  }
  retry(){
    if(this.busy||!this.pending)return;
    const request=this.pending;this.busy=true;this.error='';
    this.api.post(request).subscribe({next:r=>{
      this.busy=false;
      try{this.api.clear(request.idempotency_key);this.pending=null;}catch(e:any){this.error=e.message;this.storageError=true;}
      this.success=r.status==='voided'?'La operación ya estaba registrada y fue anulada. Revise el historial.':'Operación #'+r.entry_id+' registrada. El saldo se actualizó correctamente.';
      this.review=null;this.reviewRequest=null;this.amount=null;this.description='';this.reference='';
      this.refreshUsers();this.choose(request.user_id);this.print(r.entry_id);this.cdr.markForCheck();
    },error:e=>{
      this.busy=false;
      if([400,404,409,422].includes(e.status)){
        try{this.api.clear(request.idempotency_key);this.pending=null;}catch(err:any){this.error=err.message;this.storageError=true;}
      }
      this.showError(e);
    }});
  }
  print(id:number){if(this.printBusy)return;this.printBusy=true;this.api.print(id).subscribe({next:()=>{this.printBusy=false;this.cdr.markForCheck();},error:()=>{this.printBusy=false;this.error='El movimiento está guardado. No se pudo abrir la impresión; vuelva a pulsar Imprimir en el historial.';this.cdr.markForCheck();}});}
  cancel(entry:any){
    if(this.blocked)return;
    this.confirm.confirm({header:'Anular movimiento #'+entry.entry_id,message:'Se revertirá el movimiento y se recalculará el saldo. Si es una aplicación, volverá a quedar pendiente solo el importe aplicado. Use Devolución para entregar dinero al socio.',inputLabel:'Motivo de anulación',inputMinLength:5,acceptLabel:'Anular movimiento',accept:reason=>{
      this.busy=true;this.error='';this.api.void(entry.entry_id,reason||'').subscribe({next:()=>{this.busy=false;this.success='Movimiento anulado; historial conservado.';this.refreshUsers();this.choose(entry.user_id);},error:e=>{this.busy=false;this.showError(e);}});
    }});
  }
  private showError(e:any){this.error=e.error?.error||e.error?.message||e.message||'No se pudo completar la operación.';this.cdr.markForCheck();}
}
