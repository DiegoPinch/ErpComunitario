import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { User } from '../models/user.model';

@Injectable({
    providedIn: 'root'
})
export class UserService {
    private http = inject(HttpClient);
    private apiUrl = `${environment.apiUrl}/users`;

    getUsers(): Observable<User[]> {
        return this.http.get<User[]>(this.apiUrl);
    }
    getUser(id:number):Observable<User> {return this.http.get<User>(`${this.apiUrl}/${id}`);}
    getRetired():Observable<any[]> {return this.http.get<any[]>(`${this.apiUrl}/retired`);}
    getLifecycle(id:number):Observable<any> {return this.http.get<any>(`${this.apiUrl}/${id}/lifecycle`);}
    transition(id:number,action:'withdraw'|'rejoin',phase:'preview'|'apply',data:any):Observable<any> {
        return this.http.post<any>(`${this.apiUrl}/${id}/${action}/${phase}`,data);
    }

    createUser(user: User): Observable<User> {
        return this.http.post<User>(this.apiUrl, user);
    }

    updateUser(id: number, user: User): Observable<User> {
        return this.http.put<User>(`${this.apiUrl}/${id}`, user);
    }

    deleteUser(id: number): Observable<any> {
        return this.http.delete<any>(`${this.apiUrl}/${id}`);
    }
}
