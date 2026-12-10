import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { Auth } from './auth';
import { apiUrlInterceptor } from '../../core/interceptors/api-url.interceptor';
import { DbEnvironmentService } from '../../core/services/db-environment.service';
import { environment } from '../../../environments/environment';

describe('Auth', () => {
  let component: Auth;
  let fixture: ComponentFixture<Auth>;
  let httpMock: HttpTestingController;
  let dbEnv: DbEnvironmentService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Auth],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiUrlInterceptor])),
        provideHttpClientTesting()
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(Auth);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    dbEnv = TestBed.inject(DbEnvironmentService);
    await fixture.whenStable();
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('envia el login con dbEnv pruebas por defecto', () => {
    component.username = 'admin';
    component.password = 'Admin1234*';
    component.onLogin();

    const req = httpMock.expectOne(`${environment.apiUrl}/auth/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Db-Env')).toBe('pruebas');
    expect(req.request.body.dbEnv).toBe('pruebas');
    req.flush({
      token: 'tok-test',
      role: 'admin',
      board_role: null,
      db_env: 'pruebas',
      username: 'admin',
      user_id: 1
    });

    expect(dbEnv.getEnvironment()).toBe('pruebas');
    expect(localStorage.getItem('token')).toBe('tok-test');
  });

  it('permite seleccionar produccion en el login y envia dbEnv produccion', () => {
    localStorage.setItem('token', 'old-test-token');
    const prodBtn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="env-produccion-btn"]');
    prodBtn.click();
    fixture.detectChanges();

    expect(component.selectedEnv).toBe('produccion');
    expect(localStorage.getItem('token')).toBeNull();

    component.username = 'tesorero';
    component.password = 'ClaveReal123';
    component.onLogin();

    const req = httpMock.expectOne(`${environment.apiUrl}/auth/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Db-Env')).toBe('produccion');
    expect(req.request.body.dbEnv).toBe('produccion');
    req.flush({
      token: 'tok-prod',
      role: 'treasurer',
      board_role: null,
      db_env: 'produccion',
      username: 'tesorero',
      user_id: 2
    });

    expect(dbEnv.getEnvironment()).toBe('produccion');
    expect(localStorage.getItem('token')).toBe('tok-prod');
  });
});
