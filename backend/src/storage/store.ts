import type { Intent, ChainEvent, TxResult } from "../services/chain.js";
export interface Session {
  key: string;
  deploymentId: string;
  wallet?: string;
  /** Set after a student signs in with a college email one-time code. */
  studentEmail?: string;
  expiresAt: Date;
}
export interface Challenge {
  key: string;
  deploymentId: string;
  sessionKey: string;
  wallet: string;
  message: string;
  expiresAt: Date;
}
export interface Draft {
  key: string;
  deploymentId: string;
  owner: string;
  certificateId: string;
  documentHash: string;
  createdAt: Date;
  expiresAt: Date;
}
export interface Metadata {
  key: string;
  deploymentId: string;
  certificateId: string;
  issuer: string;
  documentHash: string;
  issuanceTransactionHash?: string;
  revocationTransactionHash?: string;
  displayLabel?: string;
  updatedAt: Date;
}
export interface Transaction {
  key: string;
  deploymentId: string;
  owner: string;
  intent: Intent;
  transactionHash: string;
  result: TxResult;
  updatedAt: Date;
}
export interface IndexedEvent extends ChainEvent {
  key: string;
  deploymentId: string;
}
export interface Checkpoint {
  key: string;
  deploymentId: string;
  blockNumber: number;
  blockHash: string;
}
export interface IssuerProfile {
  key: string;
  deploymentId: string;
  wallet: string;
  institutionName: string;
  updatedAt: Date;
}
export interface Otp {
  key: string;
  deploymentId: string;
  email: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
}
export interface StudentProfile {
  key: string;
  deploymentId: string;
  email: string;
  name: string;
  rollNumber: string;
  programme: string;
  batch: string;
  updatedAt: Date;
}
export type RequestStatus =
  | "SUBMITTED"
  | "READY_TO_SIGN"
  | "AWAITING_APPROVALS"
  | "ISSUED"
  | "REJECTED";
export interface RequestEvent {
  at: Date;
  status: RequestStatus | "APPROVED" | "REVOKED";
  by: string;
  note?: string;
}
/** A student's request for a college document, and the document once prepared and issued. */
export interface DocumentRequest {
  key: string;
  deploymentId: string;
  studentEmail: string;
  studentName: string;
  rollNumber: string;
  programme: string;
  batch: string;
  documentType: string;
  department: string;
  coSigners: string[];
  purpose: string;
  /** Values entered by the student and, later, by the department. */
  fields: Record<string, string>;
  source: "student" | "department";
  status: RequestStatus;
  createdAt: Date;
  updatedAt: Date;
  issueDate?: string;
  validUntil?: number;
  certificateId?: string;
  documentHash?: string;
  preparedBy?: string;
  issuedBy?: string;
  transactionHash?: string;
  issuedAt?: Date;
  completedAt?: Date;
  rejectionReason?: string;
  history: RequestEvent[];
}
/** The issued PDF, kept so the student can download the exact bytes that were anchored. */
export interface StoredFile {
  key: string;
  deploymentId: string;
  documentHash: string;
  pdf: Buffer;
  createdAt: Date;
}
export interface Notification {
  key: string;
  deploymentId: string;
  recipient: string;
  subject: string;
  body: string;
  requestKey?: string;
  read: boolean;
  createdAt: Date;
}
export interface Documents {
  sessions: Session;
  challenges: Challenge;
  drafts: Draft;
  metadata: Metadata;
  transactions: Transaction;
  events: IndexedEvent;
  checkpoints: Checkpoint;
  profiles: IssuerProfile;
  otps: Otp;
  students: StudentProfile;
  requests: DocumentRequest;
  files: StoredFile;
  notifications: Notification;
}
export type Table = keyof Documents;
// Filters are constructed exclusively by services, never passed through from request bodies.
export type Filter = Record<string, unknown>;
export interface Store {
  ready(): Promise<boolean>;
  insert<K extends Table>(table: K, doc: Documents[K]): Promise<void>;
  one<K extends Table>(table: K, filter: Filter): Promise<Documents[K] | null>;
  take<K extends Table>(table: K, filter: Filter): Promise<Documents[K] | null>;
  list<K extends Table>(
    table: K,
    filter: Filter,
    sort: Record<string, 1 | -1>,
    limit: number,
    skip?: number,
  ): Promise<Documents[K][]>;
  upsert<K extends Table>(
    table: K,
    filter: Filter,
    patch: Partial<Documents[K]>,
  ): Promise<void>;
  /** Updates one existing document matching the filter (never inserts). Returns whether one matched. */
  update<K extends Table>(
    table: K,
    filter: Filter,
    patch: Partial<Documents[K]>,
  ): Promise<boolean>;
  remove(table: Table, filter: Filter): Promise<void>;
}
