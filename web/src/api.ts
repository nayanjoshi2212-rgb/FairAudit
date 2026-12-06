// Typed API client. All authorization is enforced by the server; this file only transports requests.

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const BASE = import.meta.env.VITE_API_URL ?? '';
const KEY = 'fa_token';

// sessionStorage: cleared when the tab closes. The token also expires server-side (60 min).
let token: string | null = null;
try { token = sessionStorage.getItem(KEY); } catch { /* storage unavailable */ }

export function setToken(t: string | null) {
  token = t;
  try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
export const hasToken = () => token !== null;

async function request<T>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  if (res.status === 401 && token) {
    setToken(null);
    window.dispatchEvent(new Event('fa-unauthorized'));
  }
  if (res.status === 204) return null as T; // null (not undefined): callers use undefined to mean "failed"
  const text = await res.text();
  let data: unknown = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    const msg = d?.error ?? (res.status === 429 ? 'Too many requests. Please wait a minute and try again.'
      : res.status === 403 ? 'You do not have permission to do that.' : `Request failed (${res.status}).`);
    throw new ApiError(msg, res.status, d?.code);
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown) => request<T>('PUT', p, b),
  delete: <T>(p: string) => request<T>('DELETE', p),
  upload: <T>(p: string, f: FormData) => request<T>('POST', p, undefined, f),
  async download(path: string, filename: string) {
    const res = await fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new ApiError('Download failed.', res.status);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  },
};

// ------------------------------------------------------------------ types
export type Role = 'SuperAdmin' | 'Analyst' | 'Customer';
export interface User { id: string; email: string; displayName: string; role: Role; isActive: boolean; customerId?: string | null; customerName?: string | null; mustChangePassword?: boolean; lastLoginUtc?: string | null; emailVerified?: boolean; mfaEnabled?: boolean }
export interface NotificationItem { id: string; type: string; subject: string; body: string; createdUtc: string; read: boolean }
export interface PiiColumn { column: string; type: string; confidence: 'High' | 'Medium' | 'Low'; matches: number; matchRatio: number; headerHint: boolean }
export interface PiiScan { rowsScanned: number; sampled: boolean; columns: PiiColumn[]; notice: string }
export interface Plan {
  id: string; name: string; description: string; monthlyPrice: number; yearlyPrice: number; currency: string; isPriceConfirmed: boolean;
  maxSubmissions: number; maxUploadMb: number; storageMb: number; reportAccess: string; supportLevel: string; features: string[]; isActive: boolean; sortOrder: number;
}
export interface Customer { id: string; name: string; isActive: boolean; analystId?: string | null; analystName?: string | null; subscription?: { id: string; plan: string; status: string; expiryUtc: string } | null }
export interface Subscription {
  id: string; customerId: string; customerName: string; planId: string; planName: string; status: string; storedStatus: string; startUtc: string; expiryUtc: string;
  usedSubmissions: number; maxSubmissions: number; remainingSubmissions: number;
}
export interface InvoiceRow { id: string; number: string; issuedUtc: string; planName: string; interval: string; total: number; currency: string }
export interface PaymentRow { id: string; createdUtc: string; amount: number; currency: string; status: string; failureReason?: string | null }
export interface BillingInfo {
  enabled: boolean; simulated: boolean; gstPercent: number;
  subscription: { id: string; autoRenew: boolean; interval: string | null; paid: boolean } | null; invoices: InvoiceRow[]; payments: PaymentRow[];
}
export interface AdminPayment { id: string; createdUtc: string; customerName: string; planName: string; amount: number; currency: string; status: string; provider: string; failureReason?: string | null; invoiceId?: string | null; invoiceNumber?: string | null }
export interface Dataset { id: string; customerId: string; customerName: string; originalName: string; rowCount: number; sizeBytes: number; createdUtc: string; columns: string[]; auditCount: number; isMasked?: boolean; parentDatasetId?: string | null; expiresUtc?: string | null; fileDeletedUtc?: string | null; pii?: PiiScan }
export interface AuditRow { id: string; datasetId: string; datasetName: string; customerId: string; customerName: string; status: string; risk: string | null; createdUtc: string; publishedUtc: string | null }
export interface ReportRow { id: string; datasetName: string; customerName: string; risk: string | null; publishedUtc: string | null; createdUtc: string }
export interface MetricRow { attribute: string; key: string; label: string; value: number | null; status: string; note?: string | null }
export interface GroupRow { attribute: string; group: string; count: number; selectionRate: number; truePositiveRate: number | null; falsePositiveRate: number | null; smallSample: boolean }
export interface Report {
  id: string; datasetName: string; customerName: string; status: string; risk: string | null; createdUtc: string; publishedUtc: string | null;
  policyVersion: string; engineVersion: string; totalRows: number; usedRows: number; caveats: string[];
  metrics: MetricRow[]; groups: GroupRow[]; recommendations: { priority: string; trigger: string; title: string; body: string }[];
  config: { yTrue?: string | null; yPred: string; positiveLabel: string; sensitiveAttributes: string[] };
  analystNotes?: string | null; failureReason?: string | null;
}
