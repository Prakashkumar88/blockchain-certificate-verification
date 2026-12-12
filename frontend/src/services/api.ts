export const API_URL = import.meta.env.VITE_API_URL || "/api/v1";

export interface SessionData {
  wallet: string | null;
  studentEmail?: string | null;
  expiresAt: string;
  csrfToken: string;
}

export interface PreparedTransaction {
  to: string;
  from: string;
  chainId: number;
  data: string;
  value: string;
}

export interface ReconciliationResult {
  transactionHash: string;
  status: 'PENDING' | 'UNRESOLVED' | 'REVERTED' | 'CONFIRMATION_PENDING' | 'CONFIRMED';
  metadataStatus: 'NOT_UPDATED' | 'SYNCED' | 'RECONCILIATION_REQUIRED';
  reason?: string;
  retry?: { transactionHash: string };
  blockNumber?: number;
  blockHash?: string;
  confirmations?: number;
}

export class ApiError extends Error {
  status: number;
  code: string;
  payload: unknown;
  constructor(status: number, code: string, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

let currentCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  currentCsrfToken = token;
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  
  if (options.method && options.method !== 'GET') {
    if (currentCsrfToken) {
      headers.set('X-CSRF-Token', currentCsrfToken);
    }
    if (!options.body || !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return {} as T;
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // If backend returns HTTP 503 for verification query, it still carries authoritative status='UNAVAILABLE'
    if (response.status === 503 && data && data.status === 'UNAVAILABLE') {
      return data as T;
    }
    throw new ApiError(
      response.status, 
      data?.error?.code || data?.code || data?.reason || 'UNKNOWN_ERROR', 
      data?.error?.message || data?.error?.code || data?.reason || 'Request failed',
      data
    );
  }

  return data as T;
}

export type CertificateType = 'completion' | 'achievement' | 'participation' | 'merit' | 'degree';
export type CertificateTemplate = 'classic' | 'modern';

export interface CertificateDetails {
  institutionName: string;
  recipientName: string;
  certificateType: CertificateType;
  courseOrEvent: string;
  issueDate: string; // YYYY-MM-DD
  grade?: string;
  signatoryName: string;
  signatoryTitle: string;
  notes?: string;
  template: CertificateTemplate;
}

export interface AiWording {
  title: string;
  citation: string;
  model: string;
  warnings: string[];
}

export interface AiStatus {
  available: boolean;
  model: string;
  modelInstalled: boolean;
}

// ---------------- College documents ----------------
export type RequestStatus = 'SUBMITTED' | 'READY_TO_SIGN' | 'AWAITING_APPROVALS' | 'ISSUED' | 'REJECTED';

export interface FieldSpec {
  name: string;
  label: string;
  by: 'student' | 'department';
  required: boolean;
  max: number;
  placeholder?: string;
}
export interface DocumentTypeSpec {
  code: string;
  name: string;
  description: string;
  department: string;
  validityDays: number;
  coSigners: string[];
  batch: boolean;
  fields: FieldSpec[];
}
export interface Catalog {
  departments: { code: string; name: string }[];
  documentTypes: DocumentTypeSpec[];
  studentEmailDomain: string;
}
export interface RequestEvent {
  at: string;
  status: string;
  by: string;
  note?: string;
}
export interface DocumentRequestView {
  key: string;
  documentType: string;
  documentTypeName: string;
  department: string;
  departmentName: string;
  coSigners: { code: string; name: string }[];
  studentEmail: string;
  studentName: string;
  rollNumber: string;
  programme: string;
  batch: string;
  purpose: string;
  fields: Record<string, string>;
  source: 'student' | 'department';
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
  issueDate: string | null;
  validUntil: number | null;
  certificateId: string | null;
  documentHash: string | null;
  transactionHash: string | null;
  issuedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  history: RequestEvent[];
  approvedByMe?: boolean;
}
export interface StudentProfile {
  name: string;
  rollNumber: string;
  programme: string;
  batch: string;
}
export interface NotificationView {
  key: string;
  subject: string;
  body: string;
  requestKey: string | null;
  read: boolean;
  createdAt: string;
}
export interface DepartmentMe {
  wallet: string;
  issuer: boolean;
  admin: boolean;
  department: string | null;
  departmentName: string | null;
}
export interface TurnaroundSummary {
  total: number;
  issued: number;
  rejected: number;
  open: number;
  awaitingApprovals: number;
  averageHours: number | null;
  medianHours: number | null;
  oldestOpenHours: number | null;
}
export interface Stats {
  overall: TurnaroundSummary;
  byDepartment: (TurnaroundSummary & { department: string; name: string })[];
  byType: (TurnaroundSummary & { documentType: string; name: string })[];
  generatedAt: string;
}
export interface ResultRow {
  email: string;
  name: string;
  rollNumber: string;
  programme: string;
  batch: string;
  semester: string;
  sgpa: string;
  cgpa: string;
  result: string;
}
type Prepared = { status: string; transaction: PreparedTransaction };

async function fetchBlob(endpoint: string): Promise<Blob> {
  const response = await fetch(`${API_URL}${endpoint}`);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const code = data?.error?.code || 'UNKNOWN_ERROR';
    throw new ApiError(response.status, code, code, data);
  }
  return response.blob();
}

const post = <T,>(endpoint: string, body: unknown = {}) =>
  fetchApi<T>(endpoint, { method: 'POST', body: JSON.stringify(body) });

// The PDF endpoint returns bytes, not JSON, so it cannot go through fetchApi.
async function fetchPdf(endpoint: string, body: unknown): Promise<Blob> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (currentCsrfToken) headers.set('X-CSRF-Token', currentCsrfToken);
  const response = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const code = data?.error?.code || 'UNKNOWN_ERROR';
    throw new ApiError(response.status, code, code, data);
  }
  return response.blob();
}

export const api = {
  auth: {
    getSession: () => fetchApi<SessionData>('/auth/session'),
    challenge: (wallet: string) => fetchApi<{ message: string; expiresAt: string }>('/auth/challenge', {
      method: 'POST',
      body: JSON.stringify({ wallet })
    }),
    verify: (message: string, signature: string) => fetchApi<SessionData>('/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ message, signature })
    }),
    logout: () => fetchApi('/auth/session', { method: 'DELETE' })
  },
  certificates: {
    verify: (id: string) => fetchApi<any>(`/certificates/${id}/verification`),
    verifyPdf: (id: string, file: File) => {
      const formData = new FormData();
      formData.append('pdf', file);
      return fetchApi<any>(`/certificates/${id}/verify-pdf`, {
        method: 'POST',
        body: formData,
      });
    },
    revokePrepare: (id: string) => fetchApi<{ status: string; transaction: PreparedTransaction }>(`/certificates/${id}/revocation/prepare`, {
      method: 'POST',
      body: JSON.stringify({})
    }),
    revokeTransaction: (id: string, transactionHash: string) => fetchApi<ReconciliationResult>(`/certificates/${id}/revocation/transaction`, {
      method: 'POST',
      body: JSON.stringify({ transactionHash })
    })
  },
  issuance: {
    uploadDraft: (file: File, certificateId?: string) => {
      const formData = new FormData();
      formData.append('pdf', file);
      if (certificateId) formData.append('certificateId', certificateId);
      return fetchApi<{ draftId: string; certificateId: string; documentHash: string; expiresAt: string }>('/issuance-drafts', {
        method: 'POST',
        body: formData,
      });
    },
    // Owner-scoped on the backend: only the issuer's own unexpired drafts are returned.
    getDraft: (draftId: string) => fetchApi<{ draftId: string; certificateId: string; documentHash: string; expiresAt: string; issued?: boolean }>(`/issuance-drafts/${draftId}`),
    getDrafts: (cursor: number = 0, limit: number = 25) => fetchApi<any>(`/issuer/drafts?cursor=${cursor}&limit=${limit}`),
    prepareIssue: (draftId: string) => fetchApi<{ status: string; transaction: PreparedTransaction }>(`/issuance-drafts/${draftId}/prepare`, {
      method: 'POST',
      body: JSON.stringify({})
    }),
    submitIssueTx: (draftId: string, transactionHash: string) => fetchApi<ReconciliationResult>(`/issuance-drafts/${draftId}/transaction`, {
      method: 'POST',
      body: JSON.stringify({ transactionHash })
    }),
    prepareBatch: (draftIds: string[]) => fetchApi<{ status: string; transaction: PreparedTransaction; maxBatchSize: number }>('/issuance-batches/prepare', {
      method: 'POST',
      body: JSON.stringify({ draftIds })
    }),
    submitBatchTx: (draftIds: string[], transactionHash: string) => fetchApi<ReconciliationResult>('/issuance-batches/transaction', {
      method: 'POST',
      body: JSON.stringify({ draftIds, transactionHash })
    })
  },
  admin: {
    getIssuers: (cursor: number = 0, limit: number = 25) => fetchApi<any>(`/admin/issuers?cursor=${cursor}&limit=${limit}`),
    getProfile: (wallet: string) => fetchApi<any>(`/admin/issuers/${wallet}/profile`),
    updateProfile: (wallet: string, institutionName: string) => fetchApi<any>(`/admin/issuers/${wallet}/profile`, {
      method: 'PUT',
      body: JSON.stringify({ institutionName })
    })
  },
  transactions: {
    get: (hash: string) => fetchApi<any>(`/transactions/${hash}`)
  },
  ai: {
    status: () => fetchApi<AiStatus>('/ai/status'),
    generateText: (details: CertificateDetails) => fetchApi<AiWording>('/ai/certificate-text', {
      method: 'POST',
      body: JSON.stringify(details)
    }),
    renderPdf: (details: CertificateDetails & { title: string; citation: string; certificateId?: string }) =>
      fetchPdf('/ai/certificate-pdf', details)
  },
  catalog: () => fetchApi<Catalog>('/catalog'),
  stats: () => fetchApi<Stats>('/stats'),
  student: {
    requestCode: (email: string) => post<{ expiresAt: string; devCode?: string }>('/student/auth/code', { email }),
    verifyCode: (email: string, code: string) => post<SessionData>('/student/auth/verify', { email, code }),
    logout: () => post<SessionData>('/student/auth/logout'),
    profile: () => fetchApi<{ email: string; profile: StudentProfile | null }>('/student/profile'),
    saveProfile: (profile: StudentProfile) => fetchApi<{ email: string; profile: StudentProfile }>('/student/profile', {
      method: 'PUT',
      body: JSON.stringify(profile)
    }),
    requests: () => fetchApi<{ requests: DocumentRequestView[] }>('/student/requests'),
    createRequest: (documentType: string, purpose: string, fields: Record<string, string>) =>
      post<DocumentRequestView>('/student/requests', { documentType, purpose, fields }),
    pdf: (key: string) => fetchBlob(`/student/requests/${key}/pdf`),
    notifications: () => fetchApi<{ notifications: NotificationView[]; unread: number }>('/student/notifications'),
    markRead: () => post('/student/notifications/read'),
  },
  department: {
    me: () => fetchApi<DepartmentMe>('/department/me'),
    requests: (status?: RequestStatus) =>
      fetchApi<{ requests: DocumentRequestView[] }>(`/department/requests${status ? `?status=${status}` : ''}`),
    approvals: () => fetchApi<{ requests: DocumentRequestView[] }>('/department/approvals'),
    pdf: (key: string) => fetchBlob(`/department/requests/${key}/pdf`),
    prepareDocument: (key: string, issueDate: string, fields: Record<string, string>) =>
      post<DocumentRequestView>(`/department/requests/${key}/document`, { issueDate, fields }),
    reject: (key: string, reason: string) => post<DocumentRequestView>(`/department/requests/${key}/reject`, { reason }),
    issuePrepare: (key: string) => post<Prepared>(`/department/requests/${key}/issue/prepare`),
    issueTransaction: (key: string, transactionHash: string) =>
      post<ReconciliationResult>(`/department/requests/${key}/issue/transaction`, { transactionHash }),
    batchPrepare: (requestKeys: string[]) => post<Prepared>('/department/batch/prepare', { requestKeys }),
    batchTransaction: (requestKeys: string[], transactionHash: string) =>
      post<ReconciliationResult>('/department/batch/transaction', { requestKeys, transactionHash }),
    approvalPrepare: (key: string) => post<Prepared>(`/department/requests/${key}/approval/prepare`),
    approvalTransaction: (key: string, transactionHash: string) =>
      post<ReconciliationResult>(`/department/requests/${key}/approval/transaction`, { transactionHash }),
    importResults: (rows: ResultRow[], issueDate?: string) =>
      post<{ requests: DocumentRequestView[] }>('/department/results/import', { rows, ...(issueDate ? { issueDate } : {}) }),
  },
  departmentsAdmin: {
    prepare: (account: string, department: string) => post<Prepared>('/admin/departments/prepare', { account, department }),
    transaction: (account: string, department: string, transactionHash: string) =>
      post<ReconciliationResult>('/admin/departments/transaction', { account, department, transactionHash }),
  }
};
