import {Component,OnInit,inject,ChangeDetectorRef} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {ButtonModule} from 'primeng/button';
import {TableModule} from 'primeng/table';
import {InputTextModule} from 'primeng/inputtext';
import {IconFieldModule} from 'primeng/iconfield';
import {InputIconModule} from 'primeng/inputicon';
import {TooltipModule} from 'primeng/tooltip';
import {UserService} from '../../../core/services/user.service';
import {UserLifecycle} from '../user-lifecycle/user-lifecycle';
@Component({selector:'app-retired-users',standalone:true,imports:[CommonModule,FormsModule,RouterLink,ButtonModule,UserLifecycle,TableModule,InputTextModule,IconFieldModule,InputIconModule,TooltipModule],templateUrl:'./retired-users.html'})
export class RetiredUsers implements OnInit {
  private users=inject(UserService);private cdr=inject(ChangeDetectorRef);
  rows:any[]=[];search='';error='';loading=false;visible=false;userId:number|null=null;action:'withdraw'|'rejoin'|'history'='history';
  first=0;
  completed: {id:number;name:string;action:'withdraw'|'rejoin'} | null=null;
  selectedName='';
  get filtered(){const term=this.search.trim().toLowerCase();return this.rows.filter(r=>(r.last_name+' '+r.first_name+' '+r.national_id).toLowerCase().includes(term));}
  ngOnInit(){this.reload();}
  reload(){if(this.loading)return;this.loading=true;this.error='';this.users.getRetired().subscribe({next:r=>{this.rows=r;this.first=0;this.loading=false;this.cdr.markForCheck();},error:e=>{this.loading=false;this.error=e.error?.error || 'No se pudo cargar el listado';this.cdr.markForCheck();}});}
  open(row:any,action:'withdraw'|'rejoin'|'history'){this.completed=null;this.selectedName=row.last_name+' '+row.first_name;this.userId=row.user_id;this.action=action;this.visible=true;}
  onSaved(){
    if(this.action!=='history')this.completed={id:this.userId!,name:this.selectedName,action:this.action};
    this.reload();
  }
}
