import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { printPdfBlob } from './pdf-print';
import { environment } from '../../../environments/environment';
import { UserPendingSummary, Invoice } from '../models/invoice.model';
import { CollectionRequest, CollectionQuote } from '../models/collection.model';

@Injectable({
    providedIn: 'root'
})
export class InvoicesService {
    private http = inject(HttpClient);
    private apiUrl = `${environment.apiUrl}/invoices`;
    private paymentsUrl = `${environment.apiUrl}/payments`;

    /**
     * Obtiene el resumen de usuarios con facturas pendientes 
     */
    getPendingUsers(): Observable<UserPendingSummary[]> {
        return this.http.get<UserPendingSummary[]>(`${this.apiUrl}/users-summary`);
    }

    /**
     * Obtiene todas las facturas de un usuario
     */
    getUserInvoices(userId: number): Observable<Invoice[]> {
        return this.http.get<Invoice[]>(`${this.apiUrl}/user/${userId}`);
    }

    /**
     * Obtiene el detalle de consumos de una factura
     */
    getInvoiceDetails(invoiceId: number): Observable<any> {
        return this.http.get<any>(`${this.apiUrl}/${invoiceId}/details`);
    }

    /**
     * Anula el pago de una factura
     */
    voidPayment(invoiceId: number, reason: string): Observable<any> {
        return this.http.delete(`${this.paymentsUrl}/void/${invoiceId}`, { body: { reason } });
    }

    /**
     * Procesa el cobro de una o varias facturas
     */
    collectPayments(invoiceIds: number[], amountPaid: number, changeAmount: number, paymentMethod: string = 'cash', accountId: number | null = null, referenceNumber: string | null = null): Observable<any> {
        return this.http.post<any>(`${this.paymentsUrl}/collect`, {
            invoice_ids: invoiceIds,
            amount_paid: amountPaid,
            change_amount: changeAmount,
            payment_method: paymentMethod,
            account_id: accountId,
            reference_number: referenceNumber
        });
    }

    collectCombinedPayment(data: CollectionRequest): Observable<any> {
        return this.http.post<any>(`${this.paymentsUrl}/collect-combined`, data);
    }

    getCollectionQuote(data:{user_id:number;all:boolean;invoice_ids:number[];debt_payments:{agreement_id:number;amount:number}[]}):Observable<CollectionQuote> {
        return this.http.post<CollectionQuote>(`${this.paymentsUrl}/quote`,data);
    }

    getUserCollections(userId:number):Observable<any[]> {
        return this.http.get<any[]>(`${this.paymentsUrl}/collections/user/${userId}`);
    }

    getCollectionReceipt(collectionId:number):Observable<Blob> {
        return this.http.get(`${this.paymentsUrl}/collections/${collectionId}/receipt`,{responseType:'blob'});
    }

    printCollectionReceipt(collectionId:number):Observable<void> {
        return this.getCollectionReceipt(collectionId).pipe(switchMap(printPdfBlob));
    }
    printAdvanceReceipt(entryId:number):Observable<void> {
        return this.http.get(`${environment.apiUrl}/advances/${entryId}/receipt`,{responseType:'blob'}).pipe(switchMap(printPdfBlob));
    }

    /**
     * Retorna la URL para descargar el recibo en PDF
     */
    getReceiptUrl(invoiceIds: number[]): string {
        return `${this.paymentsUrl}/receipt?invoiceIds=${invoiceIds.join(',')}`;
    }

    /**
     * Imprime el recibo directamente sin descargarlo.
     * Carga el PDF en un iframe oculto y dispara el diálogo de impresión del navegador.
     */
    printReceipt(invoiceIds: number[]): Observable<void> {
        const url = this.getReceiptUrl(invoiceIds);
        return this.http.get(url, { responseType: 'blob' }).pipe(
            switchMap(printPdfBlob)
        );
    }

}
