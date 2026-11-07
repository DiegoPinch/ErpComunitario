import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';
import { IngresoLecturas } from './ingreso-lecturas';
import { ReadingsService } from '../../../core/services/readings.service';

describe('Período de lecturas', () => {
  let component: IngresoLecturas;
  let service: any;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 10, 6, 12));
    service = {
      getAssignmentStatus: vi.fn(() => of([])),
      getReadingsByMonth: vi.fn(() => of([])),
      getLatestReading: vi.fn(() => of(null)),
      getCurrentReading: vi.fn(() => of(null))
    };
    await TestBed.configureTestingModule({
      imports: [IngresoLecturas],
      providers: [{ provide: ReadingsService, useValue: service }]
    }).overrideComponent(IngresoLecturas, {set: {template: '', imports: []}}).compileComponents();
    component = TestBed.createComponent(IngresoLecturas).componentInstance;
    component.generateAvailableMonths();
  });

  afterEach(() => vi.useRealTimers());

  it('inicia en el mes terminado y ofrece años desde 2026', () => {
    expect(component.selectedMonth).toBe('2027-10');
    expect(component.selectedYear).toBe(2027);
    expect(component.availableYears).toEqual([2027, 2026]);
    expect(component.availableMonths).toHaveLength(11);
    expect(component.availableMonths.at(-1)?.value).toBe('2027-11');
  });

  it('en 2026 ofrece solo ese año y en enero evita diciembre de 2025', () => {
    vi.setSystemTime(new Date(2026, 0, 4, 12));
    component.generateAvailableMonths();
    expect(component.availableYears).toEqual([2026]);
    expect(component.selectedYear).toBe(2026);
    expect(component.selectedMonth).toBe('2026-01');
    expect(component.availableMonths.map(month => month.value)).toEqual(['2026-01']);
  });

  it('en enero selecciona diciembre del año anterior', () => {
    vi.setSystemTime(new Date(2028, 0, 4, 12));
    component.generateAvailableMonths();
    expect(component.selectedYear).toBe(2027);
    expect(component.selectedMonth).toBe('2027-12');
    expect(component.availableMonths).toHaveLength(12);
    expect(component.availableYears).toEqual([2028, 2027, 2026]);
    expect(component.isCurrentMonthSelected).toBe(false);
  });

  it('año anterior ofrece doce meses y conserva el mes elegido', () => {
    component.selectedYear = 2026;
    component.onYearChange();
    expect(component.availableMonths).toHaveLength(12);
    expect(component.selectedMonth).toBe('2026-10');
    expect(service.getReadingsByMonth).toHaveBeenLastCalledWith('2026-10');
  });

  it('al volver al año actual ajusta un mes futuro al último disponible', () => {
    component.selectedMonth = '2026-12';
    component.selectedYear = 2027;
    component.onYearChange();
    expect(component.selectedMonth).toBe('2027-11');
    expect(component.isCurrentMonthSelected).toBe(true);
  });

  it('limpia lectura y selección al cambiar de año', () => {
    component.currentReading = 123;
    component.selectedUser = { user_id: 1, user_name: 'Socio', national_id: '1', meters: [] };
    component.meterReadingsCache.set(1, { previous_reading: 100, month_year: '2027-09', source: 'reading' });
    component.selectedYear = 2026;
    component.onYearChange();
    expect(component.selectedUser).toBeNull();
    expect(component.currentReading).toBeNull();
    expect(component.meterReadingsCache.size).toBe(0);
  });

  it('ignora un listado tardío de otro período', () => {
    const old = new Subject<any[]>();
    service.getAssignmentStatus.mockReturnValueOnce(old);
    component.loadUsersAndStatus();
    component.selectedYear = 2026;
    component.onYearChange();
    old.next([{ user_id: 1, meters: [] }]);
    old.complete();
    expect(component.users).toEqual([]);
  });

  it('ignora una lectura tardía después de cambiar de año', () => {
    const old = new Subject<any>();
    service.getCurrentReading.mockReturnValueOnce(old);
    component.onSelectMeter({meter_id: 1, meter_code: 'M1', meter_type: 'consumo', status: 'completed'});
    component.selectedYear = 2026;
    component.onYearChange();
    old.next({current_reading: 250, amount: 7, invoice_status: 'pending'});
    expect(component.currentReadingData).toBeNull();
    expect(component.currentReading).toBeNull();
  });
});
