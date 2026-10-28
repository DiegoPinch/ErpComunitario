import {TestBed} from '@angular/core/testing';
import {of,Subject,throwError} from 'rxjs';
import {vi} from 'vitest';
import {UserLifecycle} from './user-lifecycle';
import {UserService} from '../../../core/services/user.service';

describe('Retiro y reingreso con revisión',()=>{
  let component:UserLifecycle,users:any;
  beforeEach(async()=>{
    users={getLifecycle:vi.fn(()=>of({user:{status:1},debt:{total:119},meters:[]})),transition:vi.fn()};
    await TestBed.configureTestingModule({imports:[UserLifecycle],providers:[{provide:UserService,useValue:users}]})
      .overrideComponent(UserLifecycle,{set:{template:'',imports:[]}}).compileComponents();
    component=TestBed.createComponent(UserLifecycle).componentInstance;
    component.userId=7;component.visible=true;component.action='withdraw';component.reason='Retiro voluntario';
  });
  it('no confirma sin vista previa y aceptación explícita',()=>{
    component.confirm();expect(users.transition).not.toHaveBeenCalled();
    component.token='preview';component.confirm();expect(users.transition).not.toHaveBeenCalled();
  });
  it('solo envía una operación ante doble clic y conserva el token revisado',()=>{
    users.transition.mockReturnValue(of({token:'reviewed',debt:{total:119}}));component.review();
    const response=new Subject();users.transition.mockReturnValue(response);component.acknowledged=true;
    component.confirm();component.confirm();component.close();
    expect(users.transition).toHaveBeenCalledTimes(2);expect(component.visible).toBe(true);
    expect(users.transition.mock.calls[1]).toEqual([7,'withdraw','apply',{reason:'Retiro voluntario',token:'reviewed',acknowledged:true}]);
    response.next({});expect(component.visible).toBe(false);
  });
  it('cambiar el motivo exige otra revisión',()=>{
    component.token='old';component.acknowledged=true;component.reason='Otro motivo';component.invalidate();component.confirm();
    expect(component.token).toBe('');expect(component.acknowledged).toBe(false);expect(users.transition).not.toHaveBeenCalled();
  });
  it('ante respuesta perdida pide actualizar y no repite la confirmación',()=>{
    users.transition.mockReturnValue(throwError(()=>({status:0})));component.token='review';component.acknowledged=true;
    component.confirm();component.confirm();expect(users.transition).toHaveBeenCalledTimes(1);
    expect(component.error).toContain('Actualice el historial');expect(component.visible).toBe(true);expect(component.token).toBe('');
  });
  it('ignora una respuesta vieja al cambiar de socio',()=>{
    const old=new Subject();users.getLifecycle.mockReturnValueOnce(old);component.reload();
    component.userId=8;users.getLifecycle.mockReturnValue(of({user:{user_id:8}}));component.reload();
    old.next({user:{user_id:7}});expect(component.state.user.user_id).toBe(8);
  });
});
