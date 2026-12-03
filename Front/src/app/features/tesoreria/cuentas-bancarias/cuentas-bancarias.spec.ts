import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ConfirmationService, MessageService } from 'primeng/api';

import CuentasBancariasComponent from './cuentas-bancarias';

describe('CuentasBancariasComponent', () => {
  let component: CuentasBancariasComponent;
  let fixture: ComponentFixture<CuentasBancariasComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CuentasBancariasComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CuentasBancariasComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
