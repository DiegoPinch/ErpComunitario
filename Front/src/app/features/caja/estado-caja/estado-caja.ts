import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, timeout } from 'rxjs';
import { FinancialService } from '../../../core/services/financial.service';
import { Expense } from '../../../core/models/financial.model';
import { parseLocalDate } from '../../../shared/utils/date-utils';

type CashExpense = Expense & { account_id?: number | null; dateLabel: string; methodLabel: string; transfer: boolean };

@Component({
  selector: 'app-estado-caja', standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './estado-caja.html', styleUrl: './estado-caja.css',
})
export class EstadoCaja implements OnInit, OnDestroy {
  private financialService = inject(FinancialService);
  private cdr = inject(ChangeDetectorRef);
  private requests = new Subscription();
  balanceGlobal = 0;
  balanceCash = 0;
  balanceBanks = 0;
  bankAccounts: any[] = [];
  globalDebt = 0;
  expenses: CashExpense[] = [];
  loadingBalance = true;
  loadingDebt = true;
  loadingExpenses = true;
  balanceError = false;
  debtError = false;
  expensesError = false;
  updatedAt: Date | null = null;
  search = '';
  method = '';
  page = 0;
  readonly pageSize = 8;
  filteredExpenses: CashExpense[] = [];
  get loading() { return this.loadingBalance || this.loadingDebt || this.loadingExpenses; }
  get visibleExpenses() { return this.filteredExpenses.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize); }
  get pageCount() { return Math.max(1, Math.ceil(this.filteredExpenses.length / this.pageSize)); }
  get firstRow() { return this.filteredExpenses.length ? this.page * this.pageSize + 1 : 0; }
  get lastRow() { return Math.min((this.page + 1) * this.pageSize, this.filteredExpenses.length); }

  ngOnInit() { this.loadDashboardData(); }
  ngOnDestroy() { this.requests.unsubscribe(); }

  loadDashboardData() {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.loadingBalance = this.loadingDebt = this.loadingExpenses = true;
    this.balanceError = this.debtError = this.expensesError = false;
    this.requests.add(this.financialService.getBalance().pipe(timeout(15000)).subscribe({
      next: response => {
        this.balanceGlobal = Number(response.balance.global);
        this.balanceCash = Number(response.balance.cash);
        this.bankAccounts = response.balance.accounts || [];
        this.balanceBanks = this.bankAccounts.reduce((sum, a) => sum + Math.round(Number(a.current_balance) * 100), 0) / 100;
        this.updatedAt = new Date();
        this.loadingBalance = false;
        this.cdr.markForCheck();
      },
      error: () => { this.balanceError = true; this.loadingBalance = false; this.cdr.markForCheck(); }
    }));
    this.requests.add(this.financialService.getGlobalDebt().pipe(timeout(15000)).subscribe({
      next: response => { this.globalDebt = Number(response.globalDebt); this.loadingDebt = false; this.cdr.markForCheck(); },
      error: () => { this.debtError = true; this.loadingDebt = false; this.cdr.markForCheck(); }
    }));
    // Una sola consulta; buscar y paginar no vuelve a descargar los registros.
    this.requests.add(this.financialService.getExpenses().pipe(timeout(15000)).subscribe({
      next: rows => {
        this.expenses = rows.map(row => {
          const paymentMethod = (row.payment_method || '').toLowerCase();
          return { ...row, dateLabel: parseLocalDate(row.expense_date).toLocaleDateString('es-EC'),
            methodLabel: ({cash:'Efectivo', transfer:'Transferencia', deposit:'Depósito', card:'Tarjeta'} as Record<string,string>)[paymentMethod] || 'Sin especificar',
            transfer: paymentMethod === 'cash' && !!(row as Expense & {account_id?:number}).account_id };
        }).sort((a, b) => b.expense_date.localeCompare(a.expense_date) || Number(b.expense_id) - Number(a.expense_id));
        this.filterExpenses();
        this.loadingExpenses = false;
        this.cdr.markForCheck();
      },
      error: () => { this.expensesError = true; this.loadingExpenses = false; this.cdr.markForCheck(); }
    }));
  }

  filterExpenses() {
    const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const query = normalize(this.search.trim());
    this.filteredExpenses = this.expenses.filter(e => (!this.method || (e.payment_method || '').toLowerCase() === this.method)
      && normalize([e.description, e.category_name, e.dateLabel, e.methodLabel, e.transfer ? 'Traspaso a banco' : '', e.amount].join(' ')).includes(query));
    this.page = 0;
  }
  changePage(delta: number) { this.page = Math.max(0, Math.min(this.pageCount - 1, this.page + delta)); }
}
