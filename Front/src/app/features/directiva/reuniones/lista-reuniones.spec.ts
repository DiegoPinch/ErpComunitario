import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {MessageService} from 'primeng/api';
import {of,Subject} from 'rxjs';
import {vi} from 'vitest';
import {ListaReuniones} from './lista-reuniones';
import {MeetingsService,Meeting} from '../../../core/services/meetings.service';
import {FineConfigurationsService} from '../../../core/services/fine-configurations.service';
import {ConfirmService} from '../../../shared/components/confirm-dialog/confirm.service';

describe('Corrección del mes de sesiones',()=>{
  let component:ListaReuniones;
  let service:any;
  const meeting:Meeting={meeting_id:1,reason:'Sesión',meeting_date:'2026-08-12',application_month:'2026-08',
    meeting_type:'session',fine_config_id:1,fine_amount:5,financial_locked:true};
  const summary={from_month:'2026-08',to_month:'2026-09',fines:2,amount:12,new_invoices:1,token:'reviewed'};
  beforeEach(async()=>{
    service={getCorrectionMonths:vi.fn(()=>of([{value:'2026-09',label:'Septiembre 2026',disabled:false,reason:null}])),
      correctMonth:vi.fn(()=>of(summary)),getMeetings:vi.fn(()=>of([])),getBillingMonths:vi.fn(()=>of([])),updateMeeting:vi.fn(()=>of({updated:1}))};
    await TestBed.configureTestingModule({imports:[ListaReuniones],providers:[
      {provide:MeetingsService,useValue:service},{provide:FineConfigurationsService,useValue:{}},
      {provide:Router,useValue:{}},{provide:ConfirmService,useValue:{}}
    ]}).overrideComponent(ListaReuniones,{set:{template:'',imports:[],providers:[{provide:MessageService,useValue:{add:vi.fn()}}]}}).compileComponents();
    component=TestBed.createComponent(ListaReuniones).componentInstance;
  });
  it('permite revisar la corrección con asistencia, pero exige revisión antes de confirmar',()=>{
    component.openMonthCorrection(meeting);
    component.correctionMonth='2026-09';component.correctionReason='Mes incorrecto';
    component.applyMonthCorrection();
    expect(service.correctMonth).not.toHaveBeenCalled();
    component.reviewMonthCorrection();
    expect(service.correctMonth.mock.calls[0][2]).toBe(true);
    component.applyMonthCorrection();
    expect(service.correctMonth.mock.calls[1]).toEqual([1,{from_month:'2026-08',to_month:'2026-09',reason:'Mes incorrecto',token:'reviewed'},false]);
  });
  it('cambiar el destino invalida la revisión y doble clic no envía dos confirmaciones',()=>{
    component.openMonthCorrection(meeting);
    component.correctionMonth='2026-09';component.correctionReason='Mes incorrecto';
    component.reviewMonthCorrection();
    component.resetCorrectionReview();component.applyMonthCorrection();
    expect(service.correctMonth).toHaveBeenCalledTimes(1);
    component.reviewMonthCorrection();
    service.correctMonth.mockReturnValue(new Subject());
    component.applyMonthCorrection();component.applyMonthCorrection();
    expect(service.correctMonth).toHaveBeenCalledTimes(3);
  });
  it('editar el acta de una sesión antigua no exige cambiar su mes registrado',()=>{
    component.allFineConfigs=[{config_id:1,name:'Multa',fine_type:'session',default_amount:5}];
    component.editMeeting({...meeting,financial_locked:false});
    component.meetingForm.patchValue({minutes:'Acta corregida'});
    component.saveMeeting();
    expect(service.updateMeeting).toHaveBeenCalledWith(1,expect.objectContaining({application_month:'2026-08',minutes:'Acta corregida'}));
  });
  it('copia el atraso configurado a nuevas sesiones y conserva la tarifa de una sesión existente',()=>{
    component.allFineConfigs=[{config_id:1,name:'Multa',fine_type:'session',default_amount:5,late_amount:2}];
    component.openNew();component.onFineConfigChange(1);
    expect(component.meetingForm.get('late_fine_amount')?.value).toBe(2);
    component.editMeeting({...meeting,late_fine_amount:1});
    expect(component.meetingForm.getRawValue().late_fine_amount).toBe(1);
    expect(component.meetingForm.get('late_fine_amount')?.disabled).toBe(true);
  });
});
