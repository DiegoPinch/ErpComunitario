import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CategoriasEgresos } from './categorias-egresos';

describe('CategoriasEgresos', () => {
  let component: CategoriasEgresos;
  let fixture: ComponentFixture<CategoriasEgresos>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CategoriasEgresos],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CategoriasEgresos);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

