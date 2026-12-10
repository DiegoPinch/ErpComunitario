import { TestBed } from '@angular/core/testing';
import { DbEnvironmentService } from './db-environment.service';

describe('DbEnvironmentService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('usa pruebas por defecto si no hay entorno guardado', () => {
    const service = TestBed.inject(DbEnvironmentService);
    expect(service.getEnvironment()).toBe('pruebas');
    expect(service.isProductionDb()).toBe(false);
    expect(service.getLabel()).toBe('BDD Pruebas');
  });

  it('persiste produccion en localStorage y actualiza el estado', () => {
    const service = TestBed.inject(DbEnvironmentService);
    service.setEnvironment('produccion');

    expect(service.getEnvironment()).toBe('produccion');
    expect(service.isProductionDb()).toBe(true);
    expect(service.getLabel()).toBe('BDD Producción');
    expect(localStorage.getItem('db_environment')).toBe('produccion');
  });

  it('recupera el entorno guardado al inicializar', () => {
    localStorage.setItem('db_environment', 'produccion');
    const service = TestBed.inject(DbEnvironmentService);
    expect(service.getEnvironment()).toBe('produccion');
  });
});
