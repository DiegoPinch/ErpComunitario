import { Injectable, signal } from '@angular/core';

export type DbEnvironment = 'pruebas' | 'produccion';

const STORAGE_KEY = 'db_environment';

@Injectable({
  providedIn: 'root'
})
export class DbEnvironmentService {
  readonly currentEnv = signal<DbEnvironment>(this.readStoredEnvironment());

  private readStoredEnvironment(): DbEnvironment {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'produccion' || saved === 'pruebas') {
        return saved;
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return 'pruebas';
  }

  getEnvironment(): DbEnvironment {
    return this.currentEnv();
  }

  setEnvironment(env: DbEnvironment): void {
    this.currentEnv.set(env);
    try {
      localStorage.setItem(STORAGE_KEY, env);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  isProductionDb(): boolean {
    return this.currentEnv() === 'produccion';
  }

  getLabel(env: DbEnvironment = this.currentEnv()): string {
    return env === 'produccion' ? 'BDD Producción' : 'BDD Pruebas';
  }
}
