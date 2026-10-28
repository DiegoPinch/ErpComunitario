import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { EstadoCaja } from './estado-caja';
import { FinancialService } from '../../../core/services/financial.service';

describe('Saldo y movimientos', () => {
  let page: EstadoCaja;
  let service: any;
  beforeEach(async () => {
    service = {
      getBalance: vi.fn(() => of({balance:{global:1884,cash:684,accounts:[{account_id:1,current_balance:1200,bank_name:'Cooperativa'}]}})),
      getGlobalDebt: vi.fn(() => of({globalDebt:1360.74})),
      getExpenses: vi.fn(() => of([])),
      getCollectionByConcept: vi.fn()
    };
    await TestBed.configureTestingModule({imports:[EstadoCaja],providers:[provideRouter([]),{provide:FinancialService,useValue:service}]}).compileComponents();
    page = TestBed.createComponent(EstadoCaja).componentInstance;
  });
  it('separa dinero y deuda, y consulta gastos una sola vez', () => {
    page.loadDashboardData();
    expect(page.balanceGlobal).toBe(1884);expect(page.balanceCash).toBe(684);expect(page.balanceBanks).toBe(1200);
    expect(page.globalDebt).toBe(1360.74);expect(service.getExpenses).toHaveBeenCalledTimes(1);
    expect(service.getCollectionByConcept).not.toHaveBeenCalled();
  });
  it('un historial lento o fallido no oculta los saldos', () => {
    const expenses = new Subject();service.getExpenses.mockReturnValue(expenses);
    page.loadDashboardData();expect(page.loadingBalance).toBe(false);expect(page.loadingExpenses).toBe(true);
    expenses.error({status:500});expect(page.expensesError).toBe(true);expect(page.balanceError).toBe(false);expect(page.balanceGlobal).toBe(1884);
  });
  it('no presenta saldo cero como resultado de una consulta fallida y recupera al actualizar', () => {
    service.getBalance.mockReturnValueOnce(throwError(()=>({status:500})));
    page.loadDashboardData();expect(page.balanceError).toBe(true);expect(page.loadingBalance).toBe(false);
    page.loadDashboardData();expect(page.balanceError).toBe(false);expect(page.balanceGlobal).toBe(1884);
  });
  it('ordena, busca, pagina localmente y distingue traspasos', () => {
    service.getExpenses.mockReturnValue(of(Array.from({length:10},(_,i)=>({expense_id:i+1,category_id:1,expense_date:'2026-10-21',
      description:i===0?'Depósito de caja a cooperativa':'Compra de materiales',category_name:'Operación',amount:10,
      payment_method:i===0?'cash':'transfer',account_id:1}))));
    page.loadDashboardData();expect(page.visibleExpenses.length).toBe(8);expect(page.visibleExpenses[0].expense_id).toBe(10);
    page.changePage(1);expect(page.visibleExpenses.length).toBe(2);expect(page.expenses.find(e=>e.expense_id===1)?.transfer).toBe(true);
    page.search='deposito';page.filterExpenses();expect(page.filteredExpenses.length).toBe(1);expect(page.page).toBe(0);
    page.method='transfer';page.filterExpenses();expect(page.filteredExpenses.length).toBe(0);
    expect(service.getExpenses).toHaveBeenCalledTimes(1);
  });
});
