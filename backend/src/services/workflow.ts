import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { fail } from "../errors.js";
import type {
  DocumentRequest,
  RequestEvent,
  RequestStatus,
  Store,
  StudentProfile,
} from "../storage/store.js";
import type { Chain, Intent } from "./chain.js";
import type { CertificateService } from "./certificates.js";
import {
  DEPARTMENTS,
  departmentName,
  documentType,
  documentTypeName,
  fromBytes32,
  toBytes32,
  type DocumentTypeSpec,
} from "./catalog.js";
import { renderCollegeDocument } from "./college-pdf.js";
import type { Notifier } from "./notifier.js";

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "CONTROL_CHARACTER");

export const studentProfileInput = z
  .object({
    name: text(100),
    rollNumber: text(30),
    programme: text(80),
    batch: text(20),
  })
  .strict();

export const requestInput = z
  .object({
    documentType: z.string().max(40),
    purpose: text(300),
    fields: z.record(z.string().max(40), z.string().max(100)).default({}),
  })
  .strict();

export const prepareInput = z
  .object({
    issueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => !Number.isNaN(Date.parse(v + "T00:00:00Z"))),
    fields: z.record(z.string().max(40), z.string().max(100)).default({}),
  })
  .strict();

export const resultRow = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    name: text(100),
    rollNumber: text(30),
    programme: text(80),
    batch: text(20),
    semester: text(10),
    sgpa: text(6),
    cgpa: text(6),
    result: text(20),
  })
  .strict();

const MAX_OPEN_REQUESTS = 5;
const today = () => new Date().toISOString().slice(0, 10);
const newKey = () => "0x" + randomBytes(32).toString("hex");

/** Validity ends at 23:59:59 UTC on the last valid day. 0 means no expiry. */
export function validUntilFor(spec: DocumentTypeSpec, issueDate: string) {
  if (!spec.validityDays) return 0;
  const start = Date.parse(issueDate + "T00:00:00Z") / 1000;
  return start + spec.validityDays * 86400 + 86399;
}

/**
 * Off-chain workflow around on-chain documents. MongoDB holds the request queue, the prepared
 * PDF and notifications; the contract remains the authority on what was issued, by which
 * department, its validity and its co-signatures.
 */
export class WorkflowService {
  readonly deploymentId: string;
  constructor(
    private config: Config,
    private store: Store,
    private chain: Chain,
    private certificates: CertificateService,
    private notifier: Notifier,
  ) {
    this.deploymentId = config.manifest.deploymentId;
  }

  // ---------------------------------------------------------------------------------
  // Students
  // ---------------------------------------------------------------------------------

  async profile(email: string) {
    return this.store.one("students", {
      key: `${this.deploymentId}:${email}`,
    });
  }

  async saveProfile(email: string, input: z.infer<typeof studentProfileInput>) {
    const profile: StudentProfile = {
      key: `${this.deploymentId}:${email}`,
      deploymentId: this.deploymentId,
      email,
      ...input,
      updatedAt: new Date(),
    };
    await this.store.upsert("students", { key: profile.key }, profile);
    return profile;
  }

  async createRequest(email: string, input: z.infer<typeof requestInput>) {
    const spec = documentType(input.documentType);
    if (!spec) fail(400, "DOCUMENT_TYPE_UNKNOWN");
    const profile = await this.profile(email);
    if (!profile) fail(409, "PROFILE_REQUIRED");
    const open = await this.store.list(
      "requests",
      {
        deploymentId: this.deploymentId,
        studentEmail: email,
        status: { $in: ["SUBMITTED", "READY_TO_SIGN"] },
      },
      { createdAt: -1 },
      MAX_OPEN_REQUESTS + 1,
    );
    if (open.length >= MAX_OPEN_REQUESTS) fail(429, "TOO_MANY_OPEN_REQUESTS");
    const fields = this.checkFields(spec, input.fields, "student");
    const now = new Date();
    const request: DocumentRequest = {
      key: newKey(),
      deploymentId: this.deploymentId,
      studentEmail: email,
      studentName: profile.name,
      rollNumber: profile.rollNumber,
      programme: profile.programme,
      batch: profile.batch,
      documentType: spec.code,
      department: spec.department,
      coSigners: [...spec.coSigners],
      purpose: input.purpose,
      fields,
      source: "student",
      status: "SUBMITTED",
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, status: "SUBMITTED", by: email }],
    };
    await this.store.insert("requests", request);
    return request;
  }

  async studentRequests(email: string) {
    const rows = await this.store.list(
      "requests",
      { deploymentId: this.deploymentId, studentEmail: email },
      { createdAt: -1, key: 1 },
      100,
    );
    return rows.map((r) => this.view(r));
  }

  /** The exact anchored bytes, available once the document exists on-chain. */
  async studentPdf(email: string, key: string) {
    const r = await this.store.one("requests", {
      key,
      deploymentId: this.deploymentId,
      studentEmail: email,
    });
    if (!r) fail(404, "REQUEST_NOT_FOUND");
    if (r.status !== "ISSUED" && r.status !== "AWAITING_APPROVALS")
      fail(409, "DOCUMENT_NOT_ISSUED");
    return this.file(r);
  }

  // ---------------------------------------------------------------------------------
  // Departments
  // ---------------------------------------------------------------------------------

  /** The caller's department, read live from the contract. */
  async department(wallet: string) {
    const roles = await this.chain.roles(wallet);
    if (!roles.issuer) fail(403, "ISSUER_REQUIRED");
    const code = roles.department ? fromBytes32(roles.department) : "";
    if (!code || !(code in DEPARTMENTS)) fail(403, "DEPARTMENT_REQUIRED");
    return code;
  }

  async me(wallet: string) {
    const roles = await this.chain.roles(wallet);
    const code = roles.department ? fromBytes32(roles.department) : "";
    const known = code in DEPARTMENTS;
    return {
      wallet,
      issuer: roles.issuer,
      admin: roles.admin,
      department: known ? code : null,
      departmentName: known ? departmentName(code) : null,
    };
  }

  async departmentRequests(wallet: string, status?: RequestStatus) {
    const department = await this.department(wallet);
    const rows = await this.store.list(
      "requests",
      {
        deploymentId: this.deploymentId,
        department,
        ...(status ? { status } : {}),
      },
      { createdAt: -1, key: 1 },
      200,
    );
    return rows.map((r) => this.view(r));
  }

  /** Documents waiting for this department's co-signature, checked against the chain. */
  async approvalQueue(wallet: string) {
    const department = await this.department(wallet);
    const waiting = (
      await this.store.list(
        "requests",
        { deploymentId: this.deploymentId, status: "AWAITING_APPROVALS" },
        { createdAt: 1, key: 1 },
        200,
      )
    ).filter((r) => r.coSigners.includes(department));
    const code = toBytes32(department);
    const result = [];
    for (const r of waiting) {
      const read = await this.chain.inspect(r.certificateId!);
      const mine = read.document?.approvals.find((a) => a.department === code);
      result.push({ ...this.view(r), approvedByMe: !!mine?.approver });
    }
    return result;
  }

  async departmentPdf(wallet: string, key: string) {
    const department = await this.department(wallet);
    const r = await this.request(key);
    if (r.department !== department && !r.coSigners.includes(department))
      fail(403, "DEPARTMENT_MISMATCH");
    return this.file(r);
  }

  /** Fill the department's fields, render the PDF and hash it. Re-preparing replaces the file. */
  async prepare(wallet: string, key: string, input: z.infer<typeof prepareInput>) {
    const department = await this.department(wallet);
    const r = await this.request(key);
    if (r.department !== department) fail(403, "DEPARTMENT_MISMATCH");
    if (r.status !== "SUBMITTED" && r.status !== "READY_TO_SIGN")
      fail(409, "REQUEST_NOT_EDITABLE");
    const spec = documentType(r.documentType)!;
    const fields = {
      ...r.fields,
      ...this.checkFields(spec, { ...r.fields, ...input.fields }, "department"),
    };
    const validUntil = validUntilFor(spec, input.issueDate);
    if (validUntil !== 0 && validUntil <= Date.now() / 1000)
      fail(400, "DOCUMENT_ALREADY_EXPIRED");
    const certificateId = r.certificateId ?? newKey();
    const pdf = await renderCollegeDocument(this.config, {
      spec,
      request: r,
      fields,
      issueDate: input.issueDate,
      validUntil,
      certificateId,
    });
    const documentHash =
      "0x" + createHash("sha256").update(pdf).digest("hex");
    await this.store.upsert(
      "files",
      { key },
      {
        key,
        deploymentId: this.deploymentId,
        documentHash,
        pdf: Buffer.from(pdf),
        createdAt: new Date(),
      },
    );
    const now = new Date();
    const ok = await this.store.update(
      "requests",
      { key, deploymentId: this.deploymentId, status: r.status },
      {
        fields,
        issueDate: input.issueDate,
        validUntil,
        certificateId,
        documentHash,
        preparedBy: wallet,
        status: "READY_TO_SIGN",
        updatedAt: now,
        history: [
          ...r.history,
          { at: now, status: "READY_TO_SIGN", by: department },
        ],
      },
    );
    if (!ok) fail(409, "REQUEST_CHANGED");
    return this.view(await this.request(key));
  }

  async reject(wallet: string, key: string, reason: string) {
    const department = await this.department(wallet);
    const r = await this.request(key);
    if (r.department !== department) fail(403, "DEPARTMENT_MISMATCH");
    if (r.status !== "SUBMITTED" && r.status !== "READY_TO_SIGN")
      fail(409, "REQUEST_NOT_EDITABLE");
    const now = new Date();
    const ok = await this.store.update(
      "requests",
      { key, deploymentId: this.deploymentId, status: r.status },
      {
        status: "REJECTED",
        rejectionReason: reason,
        completedAt: now,
        updatedAt: now,
        history: [
          ...r.history,
          { at: now, status: "REJECTED", by: department, note: reason },
        ],
      },
    );
    if (!ok) fail(409, "REQUEST_CHANGED");
    await this.notifier.notify(
      r.studentEmail,
      `${documentTypeName(r.documentType)} request was not approved`,
      `Your request for a ${documentTypeName(r.documentType)} was declined by the ${departmentName(department)}.\nReason: ${reason}`,
      key,
    );
    return this.view(await this.request(key));
  }

  /** Builds the on-chain intent for prepared requests: one document or a same-type batch. */
  async issuanceIntent(wallet: string, keys: string[], batch: boolean): Promise<Intent> {
    const department = await this.department(wallet);
    if (!keys.length || new Set(keys).size !== keys.length) fail(400, "INVALID_BATCH");
    if (!batch && keys.length !== 1) fail(400, "INVALID_BATCH");
    if (keys.length > (await this.chain.maxBatch())) fail(400, "INVALID_BATCH");
    const requests: DocumentRequest[] = [];
    for (const key of keys) {
      const r = await this.request(key);
      if (r.department !== department) fail(403, "DEPARTMENT_MISMATCH");
      if (r.status !== "READY_TO_SIGN" || !r.certificateId || !r.documentHash)
        fail(409, "REQUEST_NOT_READY");
      requests.push(r);
    }
    const first = requests[0]!;
    if (batch) {
      if (
        requests.some(
          (r) =>
            r.documentType !== first.documentType ||
            r.validUntil !== first.validUntil ||
            r.coSigners.length,
        )
      )
        fail(400, "BATCH_NOT_UNIFORM");
    }
    return {
      kind: batch ? "batchDocument" : "issueDocument",
      wallet,
      ids: requests.map((r) => r.certificateId!),
      digests: requests.map((r) => r.documentHash!),
      documentType: toBytes32(first.documentType),
      validUntil: first.validUntil ?? 0,
      ...(batch ? {} : { coSigners: first.coSigners.map(toBytes32) }),
    };
  }

  async completeIssuance(wallet: string, keys: string[], hash: string, batch: boolean) {
    const intent = await this.issuanceIntent(wallet, keys, batch).catch(
      async (e) => {
        // Already moved past READY_TO_SIGN: rebuild the intent from the stored request so a
        // repeated reconciliation call is idempotent.
        const rebuilt = await this.issuedIntent(wallet, keys, batch);
        if (!rebuilt) throw e;
        return rebuilt;
      },
    );
    const result = await this.certificates.reconcile(hash, intent);
    if (result.status === "CONFIRMED") {
      const department = await this.department(wallet);
      for (const key of keys) {
        const r = await this.request(key);
        if (r.status !== "READY_TO_SIGN") continue;
        const now = new Date();
        const next: RequestStatus = r.coSigners.length
          ? "AWAITING_APPROVALS"
          : "ISSUED";
        const event: RequestEvent = {
          at: now,
          status: next === "ISSUED" ? "ISSUED" : "AWAITING_APPROVALS",
          by: department,
          note: hash,
        };
        const ok = await this.store.update(
          "requests",
          { key, deploymentId: this.deploymentId, status: "READY_TO_SIGN" },
          {
            status: next,
            transactionHash: hash,
            issuedBy: wallet,
            issuedAt: now,
            ...(next === "ISSUED" ? { completedAt: now } : {}),
            updatedAt: now,
            history: [...r.history, event],
          },
        );
        if (!ok) continue;
        const name = documentTypeName(r.documentType);
        await this.notifier.notify(
          r.studentEmail,
          next === "ISSUED"
            ? `Your ${name} is ready`
            : `Your ${name} is signed and awaiting approvals`,
          next === "ISSUED"
            ? `The ${departmentName(department)} has issued your ${name} on the blockchain. Download it from the student portal. Anyone can verify it by scanning its QR code.\nCertificate ID: ${r.certificateId}`
            : `The ${departmentName(department)} has signed your ${name}. It now needs approval from: ${r.coSigners.map(departmentName).join(", ")}. We will notify you as each department approves.`,
          key,
        );
      }
    }
    return result;
  }

  async approvalIntent(wallet: string, key: string): Promise<Intent> {
    const department = await this.department(wallet);
    const r = await this.request(key);
    if (!r.coSigners.includes(department)) fail(403, "APPROVAL_NOT_REQUIRED");
    if (r.status !== "AWAITING_APPROVALS" && r.status !== "ISSUED")
      fail(409, "REQUEST_NOT_AWAITING_APPROVAL");
    return { kind: "approve", wallet, ids: [r.certificateId!], digests: [] };
  }

  async completeApproval(wallet: string, key: string, hash: string) {
    const department = await this.department(wallet);
    const intent = await this.approvalIntent(wallet, key);
    const result = await this.certificates.reconcile(hash, intent);
    if (result.status !== "CONFIRMED") return result;
    const r = await this.request(key);
    if (r.history.some((h) => h.status === "APPROVED" && h.by === department))
      return result;
    const read = await this.chain.inspect(r.certificateId!);
    const doc = read.document;
    const done = !!doc && doc.approvalCount >= doc.requiredApprovals;
    const now = new Date();
    await this.store.update(
      "requests",
      { key, deploymentId: this.deploymentId },
      {
        updatedAt: now,
        ...(done ? { status: "ISSUED" as const, completedAt: now } : {}),
        history: [
          ...r.history,
          { at: now, status: "APPROVED", by: department, note: hash },
          ...(done ? [{ at: now, status: "ISSUED" as const, by: "chain" }] : []),
        ],
      },
    );
    const name = documentTypeName(r.documentType);
    await this.notifier.notify(
      r.studentEmail,
      done ? `Your ${name} is fully approved` : `${departmentName(department)} approved your ${name}`,
      done
        ? `All departments have approved your ${name} on the blockchain. It is now valid. Download it from the student portal.`
        : `${departmentName(department)} recorded its approval on the blockchain (${doc?.approvalCount ?? "?"}/${doc?.requiredApprovals ?? "?"} approvals).`,
      key,
    );
    return result;
  }

  /** Exam Cell bulk import: creates and prepares one result document per row. */
  async importResults(wallet: string, rows: z.infer<typeof resultRow>[], issueDate = today()) {
    const department = await this.department(wallet);
    const spec = documentType("SEMESTER_RESULT")!;
    if (department !== spec.department) fail(403, "DEPARTMENT_MISMATCH");
    if (!rows.length || rows.length > 50) fail(400, "INVALID_BATCH");
    for (const row of rows)
      if (!row.email.endsWith("@" + this.config.STUDENT_EMAIL_DOMAIN))
        fail(400, "EMAIL_DOMAIN_NOT_ALLOWED");
    const created = [];
    for (const row of rows) {
      const now = new Date();
      const request: DocumentRequest = {
        key: newKey(),
        deploymentId: this.deploymentId,
        studentEmail: row.email,
        studentName: row.name,
        rollNumber: row.rollNumber,
        programme: row.programme,
        batch: row.batch,
        documentType: spec.code,
        department: spec.department,
        coSigners: [],
        purpose: `Semester ${row.semester} result`,
        fields: {
          semester: row.semester,
          sgpa: row.sgpa,
          cgpa: row.cgpa,
          result: row.result,
        },
        source: "department",
        status: "SUBMITTED",
        createdAt: now,
        updatedAt: now,
        history: [{ at: now, status: "SUBMITTED", by: department, note: "Imported" }],
      };
      await this.store.insert("requests", request);
      created.push(await this.prepare(wallet, request.key, { issueDate, fields: {} }));
    }
    return created;
  }

  // ---------------------------------------------------------------------------------
  // Turnaround statistics (no personal data)
  // ---------------------------------------------------------------------------------

  async stats() {
    const rows = await this.store.list(
      "requests",
      { deploymentId: this.deploymentId },
      { createdAt: -1, key: 1 },
      5000,
    );
    const hours = (a: Date, b: Date) =>
      (new Date(b).getTime() - new Date(a).getTime()) / 3600000;
    const median = (v: number[]) => {
      if (!v.length) return null;
      const s = [...v].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
    };
    const average = (v: number[]) =>
      v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    const summarize = (list: DocumentRequest[]) => {
      const done = list.filter((r) => r.status === "ISSUED" && r.completedAt);
      const durations = done.map((r) => hours(r.createdAt, r.completedAt!));
      const open = list.filter(
        (r) => r.status !== "ISSUED" && r.status !== "REJECTED",
      );
      return {
        total: list.length,
        issued: done.length,
        rejected: list.filter((r) => r.status === "REJECTED").length,
        open: open.length,
        awaitingApprovals: list.filter((r) => r.status === "AWAITING_APPROVALS").length,
        averageHours: average(durations),
        medianHours: median(durations),
        oldestOpenHours: open.length
          ? Math.max(...open.map((r) => hours(r.createdAt, new Date())))
          : null,
      };
    };
    const byDepartment = Object.keys(DEPARTMENTS).map((code) => ({
      department: code,
      name: departmentName(code),
      ...summarize(rows.filter((r) => r.department === code)),
    }));
    const byType = [...new Set(rows.map((r) => r.documentType))].map((code) => ({
      documentType: code,
      name: documentTypeName(code),
      ...summarize(rows.filter((r) => r.documentType === code)),
    }));
    return { overall: summarize(rows), byDepartment, byType, generatedAt: new Date() };
  }

  // ---------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------

  private async request(key: string) {
    const r = await this.store.one("requests", {
      key,
      deploymentId: this.deploymentId,
    });
    if (!r) fail(404, "REQUEST_NOT_FOUND");
    return r;
  }

  private async file(r: DocumentRequest) {
    if (!r.documentHash) fail(409, "DOCUMENT_NOT_PREPARED");
    const f = await this.store.one("files", {
      key: r.key,
      deploymentId: this.deploymentId,
    });
    if (!f || f.documentHash !== r.documentHash) fail(404, "DOCUMENT_NOT_FOUND");
    // MongoDB returns a BSON Binary from lean reads; the in-memory store may hand back a
    // Buffer or a plain Uint8Array (after cloning).
    const raw = f.pdf as unknown as Uint8Array | { value(): Uint8Array };
    const bytes = raw instanceof Uint8Array ? Buffer.from(raw) : Buffer.from(raw.value());
    // Never serve bytes that differ from the hash we anchor/anchored.
    if ("0x" + createHash("sha256").update(bytes).digest("hex") !== r.documentHash)
      fail(503, "DOCUMENT_INTEGRITY_FAILED");
    const safe = r.studentName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return { pdf: bytes, filename: `${safe || "student"}-${r.documentType.toLowerCase()}.pdf` };
  }

  /** Intent for requests that were already issued (used to re-check a finished transaction). */
  private async issuedIntent(wallet: string, keys: string[], batch: boolean) {
    const requests = [];
    for (const key of keys) requests.push(await this.request(key));
    if (requests.some((r) => !r.certificateId || !r.documentHash || r.status === "SUBMITTED" || r.status === "REJECTED"))
      return null;
    const first = requests[0]!;
    return {
      kind: batch ? "batchDocument" : "issueDocument",
      wallet,
      ids: requests.map((r) => r.certificateId!),
      digests: requests.map((r) => r.documentHash!),
      documentType: toBytes32(first.documentType),
      validUntil: first.validUntil ?? 0,
      ...(batch ? {} : { coSigners: first.coSigners.map(toBytes32) }),
    } satisfies Intent;
  }

  /** Validates and normalises the fields one party may fill. Unknown names are rejected. */
  private checkFields(
    spec: DocumentTypeSpec,
    values: Record<string, string>,
    by: "student" | "department",
  ) {
    const allowed = new Map(spec.fields.map((f) => [f.name, f]));
    const out: Record<string, string> = {};
    for (const [name, raw] of Object.entries(values)) {
      const f = allowed.get(name);
      if (!f) fail(400, "UNEXPECTED_FIELD");
      const v = raw.trim();
      if (/[\u0000-\u001f\u007f]/.test(v) || v.length > f.max) fail(400, "VALIDATION_ERROR");
      if (v) out[name] = v;
    }
    for (const f of spec.fields)
      if (f.required && (f.by === by || by === "department") && !out[f.name])
        fail(400, "FIELD_REQUIRED");
    // Students cannot set department-only values.
    if (by === "student")
      for (const f of spec.fields)
        if (f.by === "department" && out[f.name]) fail(400, "UNEXPECTED_FIELD");
    return out;
  }

  /** Public-facing shape of a request (no stored PDF bytes). */
  view(r: DocumentRequest) {
    return {
      key: r.key,
      documentType: r.documentType,
      documentTypeName: documentTypeName(r.documentType),
      department: r.department,
      departmentName: departmentName(r.department),
      coSigners: r.coSigners.map((code) => ({ code, name: departmentName(code) })),
      studentEmail: r.studentEmail,
      studentName: r.studentName,
      rollNumber: r.rollNumber,
      programme: r.programme,
      batch: r.batch,
      purpose: r.purpose,
      fields: r.fields ?? {},
      source: r.source,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      issueDate: r.issueDate ?? null,
      validUntil: r.validUntil ?? null,
      certificateId: r.certificateId ?? null,
      documentHash: r.documentHash ?? null,
      transactionHash: r.transactionHash ?? null,
      issuedAt: r.issuedAt ?? null,
      completedAt: r.completedAt ?? null,
      rejectionReason: r.rejectionReason ?? null,
      history: r.history,
    };
  }
}
