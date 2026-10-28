import { Component, OnInit, OnDestroy, HostListener, DestroyRef, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { InputTextModule } from 'primeng/inputtext';
import { RadioButtonModule } from 'primeng/radiobutton';
import { AttendanceService, UserAttendance } from '../../../core/services/attendance.service';
import { MeetingsService, Meeting } from '../../../core/services/meetings.service';
import { ConfirmService } from '../../../shared/components/confirm-dialog/confirm.service';
import { forkJoin, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AttendancePendingService, PendingAttendance } from '../../../core/services/attendance-pending.service';

@Component({
  selector: 'app-tomar-asistencia',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    ButtonModule,
    ToastModule,
    CardModule,
    TagModule,
    TooltipModule,
    InputTextModule,
    RadioButtonModule
  ],
  providers: [MessageService],
  templateUrl: './tomar-asistencia.html',
  styleUrl: './tomar-asistencia.css'
})
export class TomarAsistencia implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private attendanceService = inject(AttendanceService);
  private meetingsService = inject(MeetingsService);
  private cdr = inject(ChangeDetectorRef);
  private confirm = inject(ConfirmService);
  private store = inject(AttendancePendingService);
  private destroyRef = inject(DestroyRef);
  private serverRows = new Map<number, UserAttendance>();
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private destroyed = false;
  private connectionStopped = false;
  pending = new Map<number, PendingAttendance>();
  rowErrors = new Map<number, string>();
  meetingId!: number;
  meeting: Meeting | null = null;
  attendanceList: UserAttendance[] = [];
  loading = false;
  savingId: number | null = null;
  loadError = '';
  storageError = '';
  storageBlocked = false;
  get saving() { return this.savingId !== null; }
  get pendingCount() { return this.pending.size; }
  stats = { total: 0, present: 0, absent: 0, late: 0, justified: 0, unrecorded: 0 };

  private fingerprint(item: Pick<UserAttendance, 'attended' | 'observations'>): string {
    return JSON.stringify([item.attended, (item.observations || '').trim()]);
  }
  ngOnInit() {
    this.meetingId = Number(this.route.snapshot.paramMap.get('id'));
    if (!Number.isInteger(this.meetingId) || this.meetingId <= 0) {
      this.router.navigate(['/layout/reuniones']); return;
    }
    try { this.pending = new Map(this.store.load(this.meetingId).map(entry => [entry.record.user_id, entry])); }
    catch (error: any) { this.storageError = error.message; this.storageBlocked = true; }
    this.loadAttendanceList();
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.timers.forEach(timer => clearTimeout(timer));
  }
  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) {
    if (this.pendingCount) { event.preventDefault(); event.returnValue = ''; }
  }
  @HostListener('window:online')
  onOnline() { if (this.pendingCount && !this.saving) this.loadAttendanceList(); }

  canLeave(): boolean {
    return !this.pendingCount || window.confirm('Todavía hay cambios sin confirmar en el servidor. ' +
      (this.storageError ? 'El navegador no pudo conservar todos los pendientes. Si sale, puede perderlos.' :
        'Los pendientes se recuperarán al volver a esta reunión con la misma cuenta y navegador.') + ' ¿Desea salir?');
  }
  loadAttendanceList() {
    if (this.saving || this.loading) return;
    this.loading = true; this.loadError = '';
    this.timers.forEach(timer => clearTimeout(timer)); this.timers.clear();
    forkJoin({ meeting: this.meetingsService.getMeeting(this.meetingId), rows: this.attendanceService.getAttendanceByMeeting(this.meetingId) })
      .pipe(timeout(30000), takeUntilDestroyed(this.destroyRef)).subscribe({
        next: ({ meeting, rows }) => {
          this.meeting = meeting;
          this.serverRows = new Map(rows.map(row => [row.user_id, { ...row }]));
          this.attendanceList = rows.map(row => ({ ...row }));
          this.rowErrors.clear(); this.connectionStopped = false;
          for (const [id, entry] of this.pending) {
            const saved = this.serverRows.get(id);
            const current = saved?.attendance_id ? this.fingerprint(saved) : null;
            // A lost HTTP response is reconciled before attempting the request again.
            if (current === this.fingerprint(entry.record)) { this.clearPending(entry); continue; }
            // A later observation may be queued while the earlier text was already committed.
            if (entry.sent && current === this.fingerprint(entry.sent)) {
              entry.record.expected = current; entry.sent = undefined;
            }
            let row = this.attendanceList.find(item => item.user_id === id);
            if (!row) {
              row = { ...entry.record, user_name: entry.user_name, locked: true };
              this.attendanceList.push(row);
            }
            Object.assign(row, { attended: entry.record.attended, observations: entry.record.observations });
            if (!saved || saved.locked) this.rowErrors.set(id, saved?.lock_reason || 'Este socio ya no está habilitado en la reunión.');
            else if (entry.application_month !== meeting.application_month || entry.fine_amount !== Number(meeting.fine_amount) || entry.late_fine_amount !== Number(meeting.late_fine_amount)) {
              this.rowErrors.set(id, 'El mes o las tarifas cambiaron. Descarte este pendiente y revise los nuevos valores.');
            } else if (entry.record.expected !== current) {
              this.rowErrors.set(id, 'La asistencia fue modificada en otra sesión. Revise el estado del servidor antes de volver a marcar.');
            }
          }
          this.loading = false; this.calculateStats(); this.cdr.markForCheck(); this.flushNext();
        },
        error: () => { this.loading = false; this.loadError = 'No se pudo actualizar la reunión. Los cambios pendientes se conservan. Reintente cuando tenga conexión.'; this.cdr.markForCheck(); }
      });
  }
  isRecorded(user: UserAttendance) { return !!user.attendance_id || this.pending.has(user.user_id); }
  isRowDisabled(user: UserAttendance, allowTyping = false) {
    return this.loading || !this.meeting || this.storageBlocked || !!this.loadError || user.locked || (!allowTyping && this.savingId === user.user_id) || this.rowErrors.has(user.user_id);
  }
  calculateStats() {
    const recorded = this.attendanceList.filter(user => this.isRecorded(user));
    this.stats = { total: this.attendanceList.length, present: recorded.filter(u => u.attended === 'yes').length,
      absent: recorded.filter(u => u.attended === 'no').length, late: recorded.filter(u => u.attended === 'late').length,
      justified: recorded.filter(u => u.attended === 'justified').length, unrecorded: this.attendanceList.length - recorded.length };
  }
  onAttendedChange(user: UserAttendance, attended: UserAttendance['attended']) {
    if (this.isRowDisabled(user)) return;
    user.attended = attended; this.queueChange(user, false);
  }
  onObservationChange(user: UserAttendance, observations: string) {
    if (this.isRowDisabled(user, true) || !this.isRecorded(user)) return;
    user.observations = observations; this.queueChange(user, true);
  }
  private queueChange(user: UserAttendance, debounce: boolean) {
    if (!this.meeting) return;
    const id = user.user_id;
    clearTimeout(this.timers.get(id)); this.timers.delete(id);
    const saved = this.serverRows.get(id);
    const expected = saved?.attendance_id ? this.fingerprint(saved) : null;
    if (expected === this.fingerprint(user) && this.savingId !== id) {
      const entry = this.pending.get(id); if (entry) this.clearPending(entry);
      this.calculateStats(); return;
    }
    const entry: PendingAttendance = { change_id: this.pending.get(id)?.change_id || Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join(''), sent: this.pending.get(id)?.sent, user_name: user.user_name,
      application_month: this.meeting.application_month, fine_amount: Number(this.meeting.fine_amount), late_fine_amount: Number(this.meeting.late_fine_amount),
      record: { user_id: id, attended: user.attended, observations: user.observations || '', expected } };
    this.pending.set(id, entry); this.calculateStats();
    try { this.store.write(this.meetingId, entry); this.storageError = ''; }
    catch (error: any) { this.storageError = error.message || 'No se pudo conservar el pendiente en este navegador.'; this.rowErrors.set(id, this.storageError); return; }
    if (debounce) this.timers.set(id, setTimeout(() => { this.timers.delete(id); this.flushNext(); }, 600));
    else this.flushNext();
  }
  private flushNext() {
    if (this.destroyed || this.loading || this.saving || this.connectionStopped || this.storageBlocked || this.loadError) return;
    const entry = [...this.pending.values()].find(item => !this.rowErrors.has(item.record.user_id) && !this.timers.has(item.record.user_id));
    if (!entry) return;
    const id = entry.record.user_id;
    entry.sent = { attended: entry.record.attended, observations: entry.record.observations };
    try { this.store.write(this.meetingId, entry); }
    catch (error: any) { this.storageError = error.message; this.rowErrors.set(id, this.storageError); this.cdr.markForCheck(); return; }
    this.savingId = id; this.cdr.markForCheck();
    this.attendanceService.saveRecord(this.meetingId, entry).pipe(timeout(30000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (!result.record?.attendance_id || result.record.user_id !== id || this.fingerprint(result.record) !== this.fingerprint(entry.record)) {
          this.savingId = null; this.connectionStopped = true;
          this.rowErrors.set(id, 'Respuesta inesperada. Actualice para verificar si quedó guardado.'); this.cdr.markForCheck(); return;
        }
        const row = this.attendanceList.find(user => user.user_id === id)!;
        this.serverRows.set(id, { ...row, ...result.record });
        const latest = this.pending.get(id)!;
        if (this.fingerprint(latest.record) === this.fingerprint(result.record)) {
          Object.assign(row, result.record); this.clearPending(entry);
        } else {
          row.attendance_id = result.record.attendance_id;
          latest.record.expected = this.fingerprint(result.record); latest.sent = undefined;
          try { this.store.write(this.meetingId, latest); }
          catch (error: any) { this.storageError = error.message; this.rowErrors.set(id, this.storageError); }
        }
        this.savingId = null; this.calculateStats(); this.cdr.markForCheck(); this.flushNext();
      },
      error: error => {
        this.savingId = null;
        const uncertain = !error.status || error.status >= 500;
        if (uncertain) this.connectionStopped = true;
        this.rowErrors.set(id, uncertain ? 'No se pudo confirmar el guardado. Reintente para verificarlo sin duplicar la multa.' :
          error.error?.message || error.error?.error || 'No se guardó este cambio. Actualice para revisar.');
        this.cdr.markForCheck(); if (!uncertain) this.flushNext();
      }
    });
  }
  private clearPending(entry: PendingAttendance) {
    try { this.store.remove(this.meetingId, entry); }
    catch (error: any) { this.storageError = error.message; this.rowErrors.set(entry.record.user_id, this.storageError); return; }
    this.pending.delete(entry.record.user_id); this.rowErrors.delete(entry.record.user_id);
  }
  discardPending(user: UserAttendance) {
    const entry = this.pending.get(user.user_id);
    if (!entry || this.saving) return;
    this.confirm.confirm({ header: 'Descartar cambio pendiente',
      message: 'Se descartará solo el cambio pendiente de ' + user.user_name + '. Se consultará la asistencia del servidor; una multa ya registrada no se anula con esta acción.',
      acceptLabel: 'Descartar pendiente', accept: () => {
        if (this.saving) return;
        this.clearPending(entry); this.loadAttendanceList();
      }
    });
  }
  serverStatus(user: UserAttendance) {
    const saved = this.serverRows.get(user.user_id);
    if (!saved?.attendance_id) return 'Sin registrar';
    return { yes: 'Asistió', no: 'Faltó', late: 'Atrasó', justified: 'Justificado' }[saved.attended];
  }
  formatDate(dateStr?: string): string {
    if (!dateStr) return '';
    const [year, month, day] = dateStr.substring(0, 10).split('-'); return day + '/' + month + '/' + year;
  }
  goBack() { this.router.navigate(['/layout/reuniones']); }
}
