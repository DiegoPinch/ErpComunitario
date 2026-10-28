import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators, FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { Observable, map } from 'rxjs';
import { MeetingsService, Meeting, MonthCorrectionSummary } from '../../../core/services/meetings.service';
import { FineConfigurationsService, FineConfiguration } from '../../../core/services/fine-configurations.service';
import { CustomTable } from '../../../shared/components/tables/custom-table/custom-table';
import { TableAction } from '../../../shared/components/tables/custom-table/table-action.model';

@Component({
  selector: 'app-lista-reuniones',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    CustomTable,
    TableModule,
    ButtonModule,
    DialogModule,
    SelectModule,
    InputTextModule,
    InputNumberModule,
    ToastModule,
    CardModule,
    TagModule,
    TooltipModule
  ],
  providers: [MessageService],
  templateUrl: './lista-reuniones.html',
  styleUrl: './lista-reuniones.css'
})
export class ListaReuniones implements OnInit {
  private meetingsService = inject(MeetingsService);
  private configsService = inject(FineConfigurationsService);
  private messageService = inject(MessageService);
  private confirmationService = inject(ConfirmService);
  private fb = inject(FormBuilder);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  meetings$!: Observable<any[]>;
  cols: any[] = [];
  actions: TableAction[] = [];

  meetingDialog: boolean = false;
  billingMonths: {value:string;label:string;disabled:boolean;reason:string|null}[] = [];
  financialLocked = false;
  monthsLoading = false;
  correctionMeeting:Meeting|null=null;
  correctionDialog=false;
  correctionYear=new Date().getFullYear();
  correctionMonth='';
  correctionReason='';
  correctionError='';
  correctionBusy=false;
  correctionMonthsLoading=false;
  correctionMonths:{value:string;label:string;disabled:boolean;reason:string|null}[]=[];
  correctionSummary:MonthCorrectionSummary|null=null;
  private correctionVersion=0;
  saving=false;
  editingMeeting:Meeting|null=null;
  get hasBlockedMonths(): boolean {
    return this.billingMonths.some(month => Boolean(month.reason));
  }
  loadBillingMonths(savedMonth?: string) {
    this.monthsLoading = true;
    this.billingMonths = [];
    this.meetingsService.getBillingMonths().subscribe({
      next: months => {
        this.billingMonths = months;
        if (savedMonth && !months.some(m=>m.value===savedMonth)) {
          this.billingMonths.push({value:savedMonth,label:`${this.formatMonth(savedMonth)} (registrado)`,disabled:true,reason:null});
        }
        this.monthsLoading = false;
        this.cdr.markForCheck();
      },
      error: () => { this.monthsLoading=false; this.showError('No se pudieron verificar los meses disponibles. Cierre y abra el formulario.'); this.cdr.markForCheck(); }
    });
  }
  meetingForm: FormGroup = this.fb.group({
    meeting_id: [null],
    reason: ['', Validators.required],
    meeting_date: ['', Validators.required],
    application_month: ['', Validators.required],
    meeting_type: ['session', Validators.required],
    fine_config_id: [null, Validators.required],
    fine_amount: [0.00],
    late_fine_amount: [1, [Validators.required, Validators.min(0), Validators.max(99999999.99)]],
    minutes: [''],
    notes: ['']
  });

  meetingTypes = [
    { label: 'Sesión Ordinaria/Extraordinaria', value: 'session' },
    { label: 'Minga Comunitaria', value: 'minga' }
  ];

  allFineConfigs: FineConfiguration[] = [];
  fineConfigs: { label: string, value: number, default_amount: number }[] = [];

  ngOnInit(): void {
    this.setupColumns();
    this.setupActions();
    this.loadMeetings();
    this.loadFineConfigs();

    // Subscribe to meeting type changes to filter configurations
    this.meetingForm.get('meeting_type')?.valueChanges.subscribe(type => {
      this.filterConfigs(type);
    });
  }

  loadMeetings() {
    this.meetings$ = this.meetingsService.getMeetings().pipe(
      map(meetings => meetings.map(m => ({
        ...m,
        late_display: '$' + Number(m.late_fine_amount ?? 1).toFixed(2),
        date_display: this.formatDate(m.meeting_date),
        month_display: this.formatMonth(m.application_month),
        type_display: m.meeting_type === 'minga' ? 'MINGA' : 'SESIÓN',
        amount_display: `$${parseFloat(m.fine_amount.toString()).toFixed(2)}`
      })))
    );
  }

  loadFineConfigs() {
    this.configsService.getConfigs().subscribe({
      next: (configs) => {
        this.allFineConfigs = configs;
        this.filterConfigs(this.meetingForm.get('meeting_type')?.value || 'session');
      }
    });
  }

  filterConfigs(type: 'session' | 'minga') {
    this.fineConfigs = this.allFineConfigs
      .filter(c => c.fine_type === type)
      .map(c => ({
        label: `${c.name} ($${parseFloat(c.default_amount.toString()).toFixed(2)})`,
        value: c.config_id!,
        default_amount: c.default_amount
      }));

    // If current selection is not in the newly filtered list, clear it
    const currentConfigId = this.meetingForm.get('fine_config_id')?.value;
    if (currentConfigId && !this.fineConfigs.some(c => c.value === currentConfigId)) {
      this.meetingForm.get('fine_config_id')?.setValue(null);
      this.meetingForm.get('fine_amount')?.setValue(0.00);
    }
  }

  setupColumns() {
    this.cols = [
      { field: 'reason', header: 'Motivo / Asunto' },
      { field: 'date_display', header: 'Fecha' },
      { field: 'month_display', header: 'Mes de la multa' },
      {
        field: 'type_display',
        header: 'Tipo',
        type: 'tag',
        tagSeverity: (val: string) => val === 'MINGA' ? 'warning' : 'success'
      },
      { field: 'amount_display', header: 'Inasistencia' },
      { field: 'late_display', header: 'Atraso' }
    ];
  }

  setupActions() {
    this.actions = [
      {
        label: 'Control de Asistencia',
        icon: 'pi pi-check-square',
        styleClass: 'p-button-text p-button-success',
        tooltip: 'Registrar Asistencia',
        command: (row: Meeting) => this.router.navigate([`/layout/reuniones/asistencia/${row.meeting_id}`])
      },
      {
        label: 'Editar',
        icon: 'pi pi-pencil',
        styleClass: 'p-button-text p-button-info',
        tooltip: 'Editar Reunión',
        command: (row: Meeting) => this.editMeeting(row)
      },
      {
        label: 'Corregir mes',
        icon: 'pi pi-calendar',
        styleClass: 'p-button-text p-button-info',
        tooltip: 'Revisar y corregir el mes de las multas',
        command: (row: Meeting) => this.openMonthCorrection(row)
      },
      {
        label: 'Eliminar',
        icon: 'pi pi-trash',
        styleClass: 'p-button-text p-button-danger',
        tooltip: 'Eliminar Reunión',
        command: (row: Meeting) => this.deleteMeeting(row)
      }
    ];
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '';
    const [year, month, day] = dateStr.substring(0, 10).split('-');
    return `${day}/${month}/${year}`;
  }

  formatMonth(value:string):string {
    if(!value) return 'Sin mes';
    const [year,month]=value.split('-');
    const names=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    return `${names[Number(month)-1] || month} ${year}`;
  }

  openMonthCorrection(meeting:Meeting) {
    this.correctionMeeting=meeting;
    this.correctionYear=Number(meeting.application_month?.slice(0,4)) || new Date().getFullYear();
    this.correctionMonth='';this.correctionReason='';this.correctionError='';this.correctionSummary=null;
    this.correctionDialog=true;
    this.loadCorrectionMonths();
  }

  loadCorrectionMonths() {
    const version=++this.correctionVersion;
    this.correctionMonth='';this.correctionSummary=null;this.correctionError='';this.correctionMonths=[];
    this.correctionMonthsLoading=true;
    this.meetingsService.getCorrectionMonths(this.correctionYear).subscribe({
      next:months=>{
        if(version!==this.correctionVersion) return;
        this.correctionMonths=months.map(m=>({...m,disabled:m.disabled || m.value===this.correctionMeeting?.application_month}));
        this.correctionMonthsLoading=false;this.cdr.markForCheck();
      },
      error:err=>{
        if(version!==this.correctionVersion) return;
        this.correctionMonthsLoading=false;this.correctionError=err.error?.message || err.error?.error || 'No se pudieron cargar los meses.';
        this.cdr.markForCheck();
      }
    });
  }

  resetCorrectionReview() {this.correctionSummary=null;this.correctionError='';}

  reviewMonthCorrection() {this.submitMonthCorrection(true);}
  applyMonthCorrection() {if(this.correctionSummary) this.submitMonthCorrection(false);}
  private submitMonthCorrection(preview:boolean) {
    if(this.correctionBusy || this.correctionMonthsLoading || !this.correctionMeeting?.meeting_id) return;
    if(this.correctionReason.trim().length<5 || !this.correctionMonths.some(m=>m.value===this.correctionMonth && !m.disabled)) {
      this.correctionError='Seleccione un mes disponible y explique el motivo (mínimo 5 caracteres).';return;
    }
    this.correctionBusy=true;this.correctionError='';
    this.meetingsService.correctMonth(this.correctionMeeting.meeting_id,{
      from_month:this.correctionMeeting.application_month,to_month:this.correctionMonth,
      reason:this.correctionReason.trim(),token:this.correctionSummary?.token
    },preview).subscribe({
      next:summary=>{
        this.correctionBusy=false;
        if(preview) this.correctionSummary=summary;
        else {
          this.correctionDialog=false;this.meetingDialog=false;this.loadMeetings();
          this.showSuccess(`Mes corregido a ${this.formatMonth(summary.to_month)}. ${summary.fines} multas trasladadas.`);
        }
        this.cdr.markForCheck();
      },
      error:err=>{
        this.correctionBusy=false;this.correctionSummary=null;
        this.correctionError=err.error?.message || err.error?.error || 'No se confirmó la respuesta. Recargue el listado para comprobar el mes antes de reintentar.';
        this.cdr.markForCheck();
      }
    });
  }

  private lockFinancialFields(locked:boolean) {
    for(const name of ['application_month','meeting_date','meeting_type','fine_config_id','late_fine_amount']) {
      const control=this.meetingForm.get(name);
      if(locked) control?.disable({emitEvent:false});else control?.enable({emitEvent:false});
    }
  }

  onFineConfigChange(configId: number) {
    const selected = this.allFineConfigs.find(c => c.config_id === configId);
    if (selected) {
      this.meetingForm.get('fine_amount')?.setValue(selected.default_amount);
      this.meetingForm.get('late_fine_amount')?.setValue(selected.late_amount ?? 1);
    }
  }

  openNew() {
    this.editingMeeting=null;
    this.financialLocked = false;
    this.lockFinancialFields(false);
    this.loadBillingMonths();
    this.meetingForm.reset({
      meeting_id: null,
      application_month: '',
      reason: '',
      meeting_date: new Date().toISOString().substring(0, 10),
      meeting_type: 'session',
      fine_config_id: null,
      fine_amount: 0.00,
      late_fine_amount: 1,
      minutes: '',
      notes: ''
    });
    this.meetingDialog = true;
    this.filterConfigs('session');
  }

  editMeeting(meeting: Meeting) {
    this.editingMeeting=meeting;
    this.financialLocked = Boolean(meeting.financial_locked);
    this.lockFinancialFields(this.financialLocked);
    this.loadBillingMonths(meeting.application_month);
    const formattedMeeting = {
      ...meeting,
      meeting_date: meeting.meeting_date ? meeting.meeting_date.substring(0, 10) : ''
    };
    this.meetingForm.patchValue(formattedMeeting);
    this.filterConfigs(meeting.meeting_type);
    this.meetingDialog = true;
  }

  saveMeeting() {
    if(this.saving) return;
    const selectedMonth=this.meetingForm.getRawValue().application_month;
    if (!this.financialLocked && selectedMonth!==this.editingMeeting?.application_month && (this.monthsLoading || !this.billingMonths.some(m=>m.value===selectedMonth && !m.disabled))) {
      this.showError('Seleccione un mes habilitado para las multas'); return;
    }
    if (this.meetingForm.invalid) {
      this.meetingForm.markAllAsTouched();
      return;
    }

    const meetingData = this.meetingForm.getRawValue();
    const id = meetingData.meeting_id;
    this.saving=true;

    if (id) {
      this.meetingsService.updateMeeting(id, meetingData).subscribe({
        next: () => {
          this.saving=false;
          this.showSuccess('Reunión actualizada y multas recalculadas');
          this.loadMeetings();
          this.meetingDialog = false;
        },
        error: (err) => {this.saving=false;this.showError(err.error?.message || err.error?.error || 'Error al actualizar reunión');this.cdr.markForCheck();}
      });
    } else {
      this.meetingsService.createMeeting(meetingData).subscribe({
        next: () => {
          this.saving=false;
          this.showSuccess('Reunión creada con éxito y multas configuradas');
          this.loadMeetings();
          this.meetingDialog = false;
        },
        error: (err) => {this.saving=false;this.showError(err.error?.message || err.error?.error || 'Error al crear reunión');this.cdr.markForCheck();}
      });
    }
  }

  deleteMeeting(meeting: Meeting) {
    this.confirmationService.confirm({
      message: `¿Eliminar la reunión "${meeting.reason}"? Solo se permite si todavía no tiene asistencia ni multas registradas.`,
      header: 'Confirmar eliminación',
      accept: () => {
        if (meeting.meeting_id) {
          this.meetingsService.deleteMeeting(meeting.meeting_id).subscribe({
            next: () => {
              this.showSuccess('Reunión y multas asociadas eliminadas con éxito');
              this.loadMeetings();
            },
            error: (err) => this.showError(err.error?.message || err.error?.error || 'Error al eliminar reunión')
          });
        }
      }
    });
  }

  private showSuccess(msg: string) {
    this.messageService.add({ severity: 'success', summary: 'Éxito', detail: msg });
  }

  private showError(msg: string) {
    this.messageService.add({ severity: 'error', summary: 'Atención', detail: msg, life: 6000 });
  }
}
