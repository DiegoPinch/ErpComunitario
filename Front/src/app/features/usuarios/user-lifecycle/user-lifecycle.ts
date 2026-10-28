import {Component,Input,Output,EventEmitter,OnChanges,inject,ChangeDetectorRef} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {DialogModule} from 'primeng/dialog';
import {ButtonModule} from 'primeng/button';
import {CheckboxModule} from 'primeng/checkbox';
import {UserService} from '../../../core/services/user.service';

@Component({selector:'app-user-lifecycle',standalone:true,imports:[CommonModule,FormsModule,RouterLink,DialogModule,ButtonModule,CheckboxModule],templateUrl:'./user-lifecycle.html'})
export class UserLifecycle implements OnChanges {
  @Input() userId:number|null=null;
  @Input() visible=false;
  @Input() action:'withdraw'|'rejoin'|'history'='history';
  @Output() visibleChange=new EventEmitter<boolean>();
  @Output() saved=new EventEmitter<void>();
  private users=inject(UserService);
  private cdr=inject(ChangeDetectorRef);
  state:any=null;reason='';acknowledged=false;busy=false;loading=false;error='';token='';private version=0;
  get title(){return this.action==='withdraw'?'Registrar retiro':this.action==='rejoin'?'Registrar reingreso':'Historial del socio';}
  get blocked(){return !!this.state && (this.action==='rejoin' ? this.state.meters?.length>0 : this.action==='withdraw' && !!this.state.user.status && this.state.blockers?.length>0);}
  ngOnChanges(){if(this.visible && this.userId) this.reload();}
  reload(){
    const version=++this.version;
    this.state=null;this.token='';this.reason='';this.acknowledged=false;this.error='';this.loading=true;
    this.users.getLifecycle(this.userId!).subscribe({next:state=>{if(version!==this.version)return;this.state=state;this.loading=false;this.cdr.markForCheck();},
      error:e=>{if(version!==this.version)return;this.loading=false;this.error=this.message(e);this.cdr.markForCheck();}});
  }
  invalidate(){this.token='';this.acknowledged=false;}
  close(){if(this.busy)return;this.visible=false;++this.version;this.visibleChange.emit(false);}
  review(){this.submit('preview');}
  confirm(){if(this.token && this.acknowledged)this.submit('apply');}
  private message(e:any){return e.error?.error || e.error?.message || 'No se confirmó la respuesta. Actualice el historial antes de reintentar.';}
  private submit(phase:'preview'|'apply'){
    if(this.busy || this.loading || !this.userId || this.action==='history' || this.reason.trim().length<5) return;
    this.busy=true;this.error='';
    this.users.transition(this.userId,this.action,phase,{reason:this.reason.trim(),token:this.token,acknowledged:this.acknowledged}).subscribe({
      next:result=>{this.busy=false;if(phase==='preview'){this.state=result;this.token=result.token;}else{this.close();this.saved.emit();}this.cdr.markForCheck();},
      error:e=>{this.busy=false;this.token='';this.error=this.message(e);this.cdr.markForCheck();}
    });
  }
}
