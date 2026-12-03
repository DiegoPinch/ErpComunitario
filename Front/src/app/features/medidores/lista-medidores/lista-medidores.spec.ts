import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ListaMedidores } from './lista-medidores';

describe('ListaMedidores', () => {
  let component: ListaMedidores;
  let fixture: ComponentFixture<ListaMedidores>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ListaMedidores],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, ConfirmationService]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ListaMedidores);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

