import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReporteGeneral } from './reporte-general';

describe('ReporteGeneral', () => {
  let component: ReporteGeneral;
  let fixture: ComponentFixture<ReporteGeneral>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReporteGeneral],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ReporteGeneral);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

