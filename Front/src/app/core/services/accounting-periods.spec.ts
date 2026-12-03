import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { AccountingPeriodsService } from './accounting-periods';

describe('AccountingPeriodsService', () => {
  let service: AccountingPeriodsService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AccountingPeriodsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
