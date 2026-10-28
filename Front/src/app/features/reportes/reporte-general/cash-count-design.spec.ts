
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute} from '@angular/router';
import {of,Subject} from 'rxjs';
import {ReporteGeneral} from './reporte-general';
import {ReportsService} from '../../../core/services/reports.service';
import {AccountingPeriodsService} from '../../../core/services/accounting-periods';
describe('Cuadre: diferencia visible y navegación de jornadas',()=>{
 let page:ReporteGeneral;
 let responses:Subject<any[]>[];
 beforeEach(async()=>{
  responses=[];
  await TestBed.configureTestingModule({imports:[ReporteGeneral],providers:[
   {provide:ActivatedRoute,useValue:{snapshot:{data:{type:'financiero'}}}},
   {provide:ReportsService,useValue:{getCollectionDays:()=>{const response=new Subject<any[]>();responses.push(response);return response;}}},
   {provide:AccountingPeriodsService,useValue:{getAll:()=>of([])}}
  ]}).overrideComponent(ReporteGeneral,{set:{template:'',imports:[]}}).compileComponents();
  page=TestBed.createComponent(ReporteGeneral).componentInstance;
 });
 it('no indica cuadre antes de contar o sin conocer el efectivo esperado',()=>{
  page.selectedCollectionDay={expected_cash:250};expect(page.cashCountDifference).toBeNull();
  page.countedCash=250;page.selectedCollectionDay=null;expect(page.cashCountDifference).toBeNull();
 });
 it('compara con efectivo esperado, excluye bancos y distingue faltante/sobrante',()=>{
  page.selectedCollectionDay={expected_cash:250,total_income:386,bank_income:96};
  page.countedCash=250;expect(page.cashCountDifference).toBe(0);expect(page.cashDifferenceLabel).toBe('El efectivo cuadra');
  page.countedCash=249.9;expect(page.cashCountDifference).toBe(-0.1);expect(page.cashDifferenceLabel).toBe('Falta efectivo');
  page.countedCash=250.1;expect(page.cashCountDifference).toBe(0.1);expect(page.cashDifferenceLabel).toBe('Sobra efectivo');
 });
 it('al elegir otro año limpia la jornada anterior y no vuelve al año viejo',()=>{
  page.selectedDate='2026-10-25';page.countedCash=250;page.collectionYear=2025;page.onCollectionYearChange();
  responses[0].next([]);expect(page.selectedDate).toBe('');expect(page.countedCash).toBeNull();expect(page.collectionYear).toBe(2025);
 });
 it('ignora respuestas de un año anterior cuando se cambia rápidamente',()=>{
  page.collectionYear=2025;page.onCollectionYearChange();page.collectionYear=2026;page.onCollectionYearChange();
  responses[1].next([{collection_date:'2026-10-25'}]);responses[0].next([{collection_date:'2025-01-01'}]);
  expect(page.collectionDays[0].collection_date).toBe('2026-10-25');
 });
});
