import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RegistroEgresos } from './registro-egresos';

describe('RegistroEgresos', () => {
  let component: RegistroEgresos;
  let fixture: ComponentFixture<RegistroEgresos>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RegistroEgresos],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(RegistroEgresos);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

