import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {AuthService} from './auth.service';
import {AdvancesService} from './advances.service';
describe('Persistencia de anticipos',()=>{
  const storageKey='erpagua:pending-advance:qa-anticipos';
  beforeEach(()=>{localStorage.removeItem(storageKey);TestBed.configureTestingModule({providers:[provideHttpClient(),{provide:AuthService,useValue:{getUsername:()=> 'qa-anticipos'}}]});});
  afterEach(()=>localStorage.removeItem(storageKey));
  it('conserva la petición al recrear el servicio y bloquea reemplazos',()=>{
    const service=TestBed.inject(AdvancesService),data={user_id:7,token:'review',idempotency_key:service.newKey(),amount:120};
    service.save(data);expect(service.pending()).toEqual(data);
    expect(()=>service.save({...data,idempotency_key:service.newKey()})).toThrow();
    expect(()=>service.clear('wrong-key')).toThrow();expect(service.pending()).toEqual(data);
    service.clear(data.idempotency_key);expect(service.pending()).toBeNull();
  });
  it('no ignora almacenamiento corrupto',()=>{localStorage.setItem(storageKey,'{}');expect(()=>TestBed.inject(AdvancesService).pending()).toThrow();});
});
