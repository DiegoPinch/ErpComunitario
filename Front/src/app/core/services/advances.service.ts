import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { printPdfBlob } from './pdf-print';
import { AuthService } from './auth.service';

@Injectable({providedIn:'root'})
export class AdvancesService {
  private http=inject(HttpClient);
  private auth=inject(AuthService);
  private url=environment.apiUrl+'/advances';
  private get key(){return 'erpagua:pending-advance:'+(this.auth.getUsername()||this.auth.getUserId());}
  users(){return this.http.get<any[]>(this.url+'/users');}
  account(id:number){return this.http.get<any>(this.url+'/user/'+id);}
  quote(data:any){return this.http.post<any>(this.url+'/quote',data);}
  post(data:any){return this.http.post<any>(this.url,data);}
  void(id:number,reason:string){return this.http.post(this.url+'/'+id+'/void',{reason});}
  print(id:number){return this.http.get(this.url+'/'+id+'/receipt',{responseType:'blob'}).pipe(switchMap(printPdfBlob));}
  pending(){
    const raw=localStorage.getItem(this.key);
    if(!raw)return null;
    const p=JSON.parse(raw);
    if(!p?.idempotency_key||!p?.token||!Number.isInteger(p.user_id))throw new Error('No se pudo leer la operación pendiente. Revise el historial antes de registrar otro anticipo.');
    return p;
  }
  save(data:any){
    const p=this.pending();
    if(p && p.idempotency_key!==data.idempotency_key)throw new Error('Otra operación está pendiente de verificar.');
    localStorage.setItem(this.key,JSON.stringify(data));
  }
  clear(key:string){
    const p=this.pending();
    if(p && p.idempotency_key!==key)throw new Error('Otra pestaña tiene una operación pendiente.');
    localStorage.removeItem(this.key);
  }
  newKey(){return Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');}
}
