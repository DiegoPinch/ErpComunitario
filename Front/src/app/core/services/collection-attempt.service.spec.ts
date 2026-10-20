import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { CollectionAttemptService } from './collection-attempt.service';
import { PendingCollection } from '../models/collection.model';

describe('Recuperación persistente del cobro', () => {
  let service: CollectionAttemptService;
  let username: string;
  const attempt: PendingCollection = {customer:'Socio prueba',request:{
    user_id:7,expected_total:100,invoice_ids:[1],debt_payments:[],
    amount_tendered:100,payment_method:'cash',account_id:null,reference_number:'',idempotency_key:'test-collection'
  }};
  beforeEach(() => {
    username='qa-cajero';
    localStorage.clear();
    TestBed.configureTestingModule({providers:[{provide:AuthService,useValue:{getUsername:()=>username,getUserId:()=>1}}]});
    service=TestBed.inject(CollectionAttemptService);
  });
  afterEach(()=>localStorage.clear());

  it('recupera la solicitud completa después de recrear el servicio',()=>{
    service.save(attempt);
    const reopened=TestBed.runInInjectionContext(()=>new CollectionAttemptService());
    expect(reopened.read()).toEqual(attempt);
    expect(reopened.read()?.request.idempotency_key).toBe('test-collection');
  });

  it('separa cajeros y no reemplaza otro intento pendiente',()=>{
    service.save(attempt);
    username='otro-cajero';
    expect(service.read()).toBeNull();
    username='qa-cajero';
    expect(()=>service.save({...attempt,request:{...attempt.request,idempotency_key:'different'}})).toThrow();
    expect(service.read()).toEqual(attempt);
  });

  it('rechaza una recuperación corrupta en lugar de permitir otro cobro',()=>{
    localStorage.setItem('erpagua:pending-collection:qa-cajero','{}');
    expect(()=>service.read()).toThrow();
    expect(()=>service.save(attempt)).toThrow();
  });

  it('una respuesta de otra pestaña no borra un cobro distinto',()=>{
    service.save(attempt);
    expect(()=>service.clear('old-key')).toThrow();
    expect(service.read()).toEqual(attempt);
    service.clear(attempt.request.idempotency_key);
    expect(service.read()).toBeNull();
  });
});
