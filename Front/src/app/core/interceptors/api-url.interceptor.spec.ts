import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { apiUrlInterceptor } from './api-url.interceptor';
import { DbEnvironmentService } from '../services/db-environment.service';
import { environment } from '../../../environments/environment';

describe('apiUrlInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let dbEnv: DbEnvironmentService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiUrlInterceptor])),
        provideHttpClientTesting()
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    dbEnv = TestBed.inject(DbEnvironmentService);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('envia cabecera X-Db-Env=pruebas cuando el entorno activo es pruebas', () => {
    dbEnv.setEnvironment('pruebas');
    http.get(`${environment.apiUrl}/users`).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.headers.get('X-Db-Env')).toBe('pruebas');
    req.flush([]);
  });

  it('envia cabecera X-Db-Env=produccion cuando se selecciona produccion', () => {
    dbEnv.setEnvironment('produccion');
    http.post(`${environment.apiUrl}/auth/login`, { username: 'admin' }).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/auth/login`);
    expect(req.request.headers.get('X-Db-Env')).toBe('produccion');
    req.flush({});
  });

  it('no agrega X-Db-Env a URLs externas', () => {
    dbEnv.setEnvironment('produccion');
    http.get('https://ejemplo.local/ping').subscribe();

    const req = httpMock.expectOne('https://ejemplo.local/ping');
    expect(req.request.headers.has('X-Db-Env')).toBe(false);
    req.flush({});
  });
});
