import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputNumberModule } from 'primeng/inputnumber';
import { RouterLink } from '@angular/router';

import { AccountingPeriodsService, AccountingPeriod } from '../../../core/services/accounting-periods';
import { AdministrationsService, Administration } from '../../../core/services/administrations';
import { FinancialService } from '../../../core/services/financial.service';

@Component({
  selector: 'app-cortes-caja',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, DialogModule, ButtonModule, InputNumberModule, RouterLink],
  providers: [],
  templateUrl: './cortes-caja.html',
  styleUrls: ['./cortes-caja.css']
})
export class CortesCaja implements OnInit {
  periods: AccountingPeriod[] = [];
  activeAdmin: Administration | null = null;
  currentSystemBalance: number = 0;
  balanceAvailable = false;
  adminLoading = false;
  periodsLoading = false;
  saving = false;
  adminError = '';
  periodsError = '';
  balanceError = '';
  submitError = '';
  successMessage = '';
  
  showForm = false;
  form: FormGroup;

  constructor(
    private periodsService: AccountingPeriodsService,
    private adminService: AdministrationsService,
    private financialService: FinancialService,
    private fb: FormBuilder,
    private confirmationService: ConfirmService,
    private cdr: ChangeDetectorRef
  ) {
    this.form = this.fb.group({
      title: ['', [Validators.required, Validators.maxLength(255)]],
      start_date: ['', Validators.required],
      end_date: ['', Validators.required],
      physical_balance: [null, [Validators.required, Validators.min(0)]],
      observations: ['']
    });
  }

  ngOnInit(): void {
    this.loadPeriods();
    this.loadActiveAdmin();
    this.financialService.getBalance().subscribe({next: data => {
      this.currentSystemBalance = Number(data.balance.global);
      this.balanceAvailable = true;
      this.cdr.markForCheck();
    }, error: () => {
      this.balanceError = 'No se pudo consultar el saldo actual. Es una referencia, no el saldo calculado del período elegido.';
      this.cdr.markForCheck();
    }});
  }

  loadActiveAdmin() {
    if(this.adminLoading) return;
    this.adminLoading=true;this.adminError='';this.activeAdmin=null;
    this.adminService.getActive().subscribe({next: admin => {
      this.activeAdmin=admin;this.adminLoading=false;
      if(!admin?.administration_id) this.adminError='No hay una directiva activa. Cree o active la directiva responsable del informe y pulse Verificar directiva.';
      this.cdr.markForCheck();
    }, error: error => {
      this.adminLoading=false;
      this.adminError=error.status===404
        ? 'No hay una directiva activa. Cree o active la directiva responsable del informe y pulse Verificar directiva.'
        : this.errorMessage(error,'No se pudo consultar la directiva activa. Verifique su conexión y vuelva a intentar.');
      this.cdr.markForCheck();
    }});
  }

  loadPeriods() {
    this.periodsLoading=true;this.periodsError='';
    this.periodsService.getAll().subscribe({next: data => {
      this.periods = data;this.periodsLoading=false;
      this.cdr.markForCheck();
    }, error: error => {
      this.periodsLoading=false;
      this.periodsError=this.errorMessage(error,'No se pudieron consultar los cierres anteriores. Actualice la lista antes de generar otro informe.');
      this.cdr.markForCheck();
    }});
  }

  openForm() {
    if(this.saving || this.periodsLoading) return;
    this.submitError='';this.successMessage='';
    this.form.reset({ physical_balance: null });
    this.form.get('start_date')?.enable();

    if (this.periods && this.periods.length > 0) {
      const latestPeriod = this.periods[0];
      if (latestPeriod && latestPeriod.end_date) {
        const nextDate = new Date(String(latestPeriod.end_date).slice(0,10)+'T00:00:00Z');
        nextDate.setUTCDate(nextDate.getUTCDate() + 1);
        const formattedDate = nextDate.toISOString().split('T')[0];
        
        this.form.patchValue({ start_date: formattedDate });
        this.form.get('start_date')?.disable();
      }
    }

    this.showForm = true;
  }

  onSubmit(event: Event) {
    event.preventDefault();
    if(this.saving) return;
    this.submitError='';
    this.form.markAllAsTouched();
    if(this.adminLoading || this.periodsLoading) {this.submitError='Espere a que termine la consulta de directiva y cierres.';return;}
    if(!this.activeAdmin?.administration_id) {this.submitError=this.adminError || 'Debe configurar una directiva activa antes de guardar el informe.';return;}
    if(this.periodsError) {this.submitError='Actualice la lista de cierres anteriores antes de continuar.';return;}
    if(this.form.invalid) {this.submitError='Complete el título, las fechas y el saldo real (caja más bancos), que no puede ser negativo.';return;}
    const values=this.form.getRawValue();
    if(!String(values.title||'').trim()) {this.submitError='Escriba un título para el informe.';return;}
    if(values.start_date>values.end_date) {this.submitError='La fecha desde no puede ser posterior a la fecha hasta.';return;}
    const data={...values,title:values.title.trim(),administration_id:this.activeAdmin.administration_id};
      this.confirmationService.confirm({
        message: `Se cerrará el período ${data.start_date} al ${data.end_date}, con saldo real total (caja y bancos) de $${Number(data.physical_balance).toFixed(2)}. No podrá editar después los movimientos del período. ¿Confirma los datos?`,
        acceptLabel: 'Generar corte',
        header: 'Confirmación de Corte',
        accept: () => {
          if(this.saving || !this.showForm) return;
          this.saving=true;this.submitError='';
          this.periodsService.generate(data).subscribe({next: result => {
            this.saving=false;
            this.showForm=false;
            this.successMessage=`Informe #${result.id} guardado correctamente.`;
            this.form.reset();this.loadPeriods();this.cdr.markForCheck();
          }, error: error => {
            this.saving=false;
            this.submitError=error.status===0
              ? 'Se perdió la conexión y no se pudo confirmar el guardado. Consulte la lista de informes antes de volver a intentar; el servidor pudo haberlo registrado.'
              : this.errorMessage(error,'No se pudo guardar el informe. Sus datos se conservaron; revise e intente nuevamente.');
            this.cdr.markForCheck();
          }});
        }
      });
  }

  private errorMessage(error:any,fallback:string) {
    return error?.error?.error || error?.error?.message || fallback;
  }
}
