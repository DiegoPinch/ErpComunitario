import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { UserAttendance } from './attendance.service';
import { environment } from '../../../environments/environment';

export interface PendingAttendance {
  change_id: string;
  user_name: string;
  application_month: string;
  fine_amount: number;
  late_fine_amount: number;
  record: Pick<UserAttendance, 'user_id' | 'attended' | 'observations'> & { expected: string | null };
  sent?: Pick<UserAttendance, 'attended' | 'observations'>;
}

@Injectable({ providedIn: 'root' })
export class AttendancePendingService {
  private auth = inject(AuthService);
  private prefix(meeting: number) {
    const user = this.auth.getUserId();
    if (!user) throw new Error('Inicie sesión para conservar los cambios pendientes.');
    return `erpagua:attendance:v1:${encodeURIComponent(environment.apiUrl)}:${user}:${encodeURIComponent(this.auth.getUsername() || '')}:${meeting}:`;
  }
  load(meeting: number): PendingAttendance[] {
    const prefix = this.prefix(meeting);
    const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix));
    return keys.map(key => {
      const entry = JSON.parse(localStorage.getItem(key)!);
      if (typeof entry?.change_id !== 'string' || !entry.change_id || !Number.isInteger(entry.record?.user_id) || entry.record.user_id <= 0 ||
          !['yes','no','late','justified'].includes(entry.record.attended) ||
          (entry.record.observations != null && typeof entry.record.observations !== 'string') ||
          (entry.sent && (!['yes','no','late','justified'].includes(entry.sent.attended) ||
            (entry.sent.observations != null && typeof entry.sent.observations !== 'string'))) ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(entry.application_month) ||
          !Number.isFinite(entry.fine_amount) || !Number.isFinite(entry.late_fine_amount) ||
          !(entry.record.expected === null || typeof entry.record.expected === 'string') ||
          key !== prefix + entry.record.user_id) throw new Error('Hay un pendiente ilegible. No se ha eliminado; revise el almacenamiento antes de continuar.');
      return entry;
    });
  }
  write(meeting: number, entry: PendingAttendance) {
    const key = this.prefix(meeting) + entry.record.user_id;
    const existing = localStorage.getItem(key);
    if (existing && JSON.parse(existing).change_id !== entry.change_id) throw new Error('Otra pestaña tiene un cambio pendiente para este socio. Actualice la lista.');
    localStorage.setItem(key, JSON.stringify(entry));
  }
  remove(meeting: number, entry: PendingAttendance) {
    const key = this.prefix(meeting) + entry.record.user_id;
    const existing = localStorage.getItem(key);
    if (existing && JSON.parse(existing).change_id !== entry.change_id) throw new Error('Otra pestaña tiene un pendiente distinto; no se eliminó.');
    localStorage.removeItem(key);
  }
}
