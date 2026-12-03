import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { AdministrationsService } from './administrations';

describe('AdministrationsService', () => {
  let service: AdministrationsService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AdministrationsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
