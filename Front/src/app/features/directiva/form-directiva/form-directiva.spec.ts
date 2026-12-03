import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FormDirectiva } from './form-directiva';

describe('FormDirectiva', () => {
  let component: FormDirectiva;
  let fixture: ComponentFixture<FormDirectiva>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FormDirectiva],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(FormDirectiva);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

