export interface CollectionRequest {
  user_id: number;
  invoice_ids: number[];
  debt_payments: {agreement_id:number;amount:number}[];
  amount_tendered: number;
  expected_total: number;
  payment_method: string;
  account_id: number | null;
  reference_number: string | null;
  idempotency_key: string;
}
export interface CollectionQuote {
  user_id:number;
  customer:string;
  total:number;
  invoice_ids:number[];
  debt_payments:{agreement_id:number;amount:number}[];
  invoices:{invoice_id:number;billing_month:string;total_amount:number}[];
  debts:{agreement_id:number;description:string;amount:number}[];
}
export interface PendingCollection {
  customer:string;
  request:CollectionRequest;
}
