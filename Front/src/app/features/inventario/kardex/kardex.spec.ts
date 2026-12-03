import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Kardex } from './kardex';

describe('Kardex', () => {
  let component: Kardex;
  let fixture: ComponentFixture<Kardex>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Kardex],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(Kardex);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

