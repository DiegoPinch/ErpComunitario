import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { PendingCollection } from '../models/collection.model';

@Injectable({providedIn:'root'})
export class CollectionAttemptService {
  private auth = inject(AuthService);
  private get key() {return `erpagua:pending-collection:${this.auth.getUsername() || this.auth.getUserId()}`;}

  read(): PendingCollection | null {
    const raw = localStorage.getItem(this.key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value?.request?.idempotency_key || !Number.isInteger(value.request.user_id)) {
      throw new Error('No se pudo leer el cobro pendiente. Revise el historial antes de iniciar otro cobro.');
    }
    return value;
  }
  save(value:PendingCollection) {
    const current = this.read();
    if(current && current.request.idempotency_key !== value.request.idempotency_key) {
      throw new Error('Hay un cobro pendiente de verificar. Resuélvalo antes de iniciar otro.');
    }
    localStorage.setItem(this.key,JSON.stringify(value));
  }
  clear(idempotencyKey:string) {
    const current=this.read();
    if(current && current.request.idempotency_key !== idempotencyKey) {
      throw new Error('Otra pestaña tiene un cobro pendiente. No se borró su recuperación.');
    }
    localStorage.removeItem(this.key);
  }
  newKey() {
    // También funciona si randomUUID no está disponible en la red local HTTP.
    return Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
  }
}
