import { it, expect, vi, describe } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";
import { ZeroHash } from "ethers";
import { createApp } from "../../src/app.js";
import { AuthService } from "../../src/services/auth.js";
import { AiCertificateService } from "../../src/services/ai.js";
import { Notifier, type Mail } from "../../src/services/notifier.js";
import { toBytes32 } from "../../src/services/catalog.js";
import type { DocumentRead, Intent } from "../../src/services/chain.js";
import { validUntilFor } from "../../src/services/workflow.js";
import { DOCUMENT_TYPES } from "../../src/services/catalog.js";
import { VerificationService } from "../../src/services/verification.js";
import { config, MemoryStore, mockChain, record, id } from "../helpers/fixtures.js";

const W = {
  exam: "0x" + "11".repeat(20),
  academic: "0x" + "22".repeat(20),
  library: "0x" + "33".repeat(20),
  hostel: "0x" + "44".repeat(20),
  accounts: "0x" + "55".repeat(20),
  admin: "0x" + "66".repeat(20),
  none: "0x" + "77".repeat(20),
};
const DEPT: Record<string, string> = {
  [W.exam]: "EXAM_CELL",
  [W.academic]: "ACADEMIC",
  [W.library]: "LIBRARY",
  [W.hostel]: "HOSTEL",
  [W.accounts]: "ACCOUNTS",
};
const futureDate = () => {
  const d = new Date(Date.now() + 86400000);
  return d.toISOString().slice(0, 10);
};

/** A small stateful stand-in for the contract, enough to drive the whole workflow. */
function setup() {
  const c = config(),
    store = new MemoryStore(),
    chain = mockChain(),
    mails: Mail[] = [];
  const docs = new Map<string, { hash: string; issuer: string; doc: DocumentRead }>();
  let pending: Intent | null = null;
  chain.roles.mockImplementation(async (w: string) => ({
    issuer: w !== W.admin,
    admin: w === W.admin,
    department: DEPT[w] ? toBytes32(DEPT[w]!) : ZeroHash,
  }));
  chain.prepare.mockImplementation(async (intent: Intent) => {
    pending = intent;
    return { to: c.manifest.contractAddress, from: intent.wallet, data: "0x1234", chainId: 31337, value: "0x0" };
  });
  chain.transaction.mockImplementation(async (hash: string, intent: Intent) => {
    expect(intent).toEqual(pending); // the backend re-derives exactly what was prepared
    if (intent.kind === "issueDocument" || intent.kind === "batchDocument")
      intent.ids.forEach((cid, i) =>
        docs.set(cid, {
          hash: intent.digests[i]!,
          issuer: intent.wallet,
          doc: {
            isDocument: true,
            documentType: intent.documentType!,
            department: toBytes32(DEPT[intent.wallet]!),
            validUntil: intent.validUntil ?? 0,
            requiredApprovals: intent.coSigners?.length ?? 0,
            approvalCount: 0,
            approvals: (intent.coSigners ?? []).map((d) => ({ department: d, approver: null, approvedAt: 0 })),
          },
        }),
      );
    if (intent.kind === "approve") {
      const d = docs.get(intent.ids[0]!)!;
      const a = d.doc.approvals.find((x) => x.department === toBytes32(DEPT[intent.wallet]!))!;
      a.approver = intent.wallet;
      a.approvedAt = 1100;
      d.doc.approvalCount++;
    }
    return { transactionHash: hash, status: "CONFIRMED", blockNumber: 5, blockHash: id(5), confirmations: 1 };
  });
  chain.inspect.mockImplementation(async (cid: string) => {
    const d = docs.get(cid);
    return {
      exists: !!d,
      record: record({ documentHash: d?.hash ?? id(2), issuer: d?.issuer ?? W.exam }),
      block: { number: 10, hash: id(10), timestamp: Math.floor(Date.now() / 1000) },
      document: d?.doc,
    };
  });
  const notifier = new Notifier(c, store, async (m) => {
    mails.push(m);
  });
  const app = createApp(c, store, chain, () => {}, new AiCertificateService(c, vi.fn()), notifier);
  const auth = new AuthService(c, store, chain);
  const as = async (wallet: string) => {
    const s = await auth.create(wallet);
    return { Cookie: "cert_session=" + s.raw, Origin: c.APP_ORIGIN, "X-CSRF-Token": s.csrfToken };
  };
  return { c, store, chain, app, mails, docs, as };
}

/** Signs a student in through the real OTP endpoints. */
async function studentLogin(s: ReturnType<typeof setup>, email = "lcs2023056@iiitl.ac.in") {
  const boot = await request(s.app).get("/api/v1/auth/session");
  const cookie = String(boot.headers["set-cookie"]![0]).split(";")[0]!;
  let h = { Cookie: cookie, Origin: s.c.APP_ORIGIN, "X-CSRF-Token": boot.body.csrfToken };
  const code = await request(s.app).post("/api/v1/student/auth/code").set(h).send({ email });
  expect(code.status).toBe(200);
  expect(code.body.devCode).toMatch(/^\d{6}$/);
  expect(s.mails.at(-1)!.text).toContain(code.body.devCode);
  const v = await request(s.app)
    .post("/api/v1/student/auth/verify")
    .set(h)
    .send({ email, code: code.body.devCode });
  expect(v.status).toBe(200);
  h = { Cookie: String(v.headers["set-cookie"]![0]).split(";")[0]!, Origin: s.c.APP_ORIGIN, "X-CSRF-Token": v.body.csrfToken };
  await request(s.app)
    .put("/api/v1/student/profile")
    .set(h)
    .send({ name: "Asha Verma", rollNumber: "LCS2023056", programme: "B.Tech CSE", batch: "2023-27" })
    .expect(200);
  return h;
}

const binary = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

describe("student sign-in", () => {
  it("accepts only college emails and limits wrong codes", async () => {
    const s = setup();
    const boot = await request(s.app).get("/api/v1/auth/session");
    const h = { Cookie: String(boot.headers["set-cookie"]![0]).split(";")[0]!, Origin: s.c.APP_ORIGIN, "X-CSRF-Token": boot.body.csrfToken };
    const bad = await request(s.app).post("/api/v1/student/auth/code").set(h).send({ email: "someone@gmail.com" });
    expect(bad.body.error.code).toBe("EMAIL_DOMAIN_NOT_ALLOWED");
    await request(s.app).post("/api/v1/student/auth/code").set(h).send({ email: "a@iiitl.ac.in" }).expect(200);
    for (let i = 0; i < 5; i++)
      expect(
        (await request(s.app).post("/api/v1/student/auth/verify").set(h).send({ email: "a@iiitl.ac.in", code: "000000" })).status,
      ).toBe(401);
    const locked = await request(s.app).post("/api/v1/student/auth/verify").set(h).send({ email: "a@iiitl.ac.in", code: "000000" });
    expect(locked.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("student pages require a student session; wallet sign-out keeps the student signed in", async () => {
    const s = setup();
    expect((await request(s.app).get("/api/v1/student/requests").set(await s.as(W.exam))).body.error.code).toBe("STUDENT_LOGIN_REQUIRED");
    const h = await studentLogin(s);
    const out = await request(s.app).delete("/api/v1/auth/session").set(h);
    expect(out.status).toBe(204);
    const cookie = String(out.headers["set-cookie"]![0]).split(";")[0]!;
    const after = await request(s.app).get("/api/v1/auth/session").set({ Cookie: cookie });
    expect(after.body.studentEmail).toBe("lcs2023056@iiitl.ac.in");
  });
});

describe("request → prepare → sign → download", () => {
  it("issues a bonafide certificate end to end", async () => {
    const s = setup();
    const student = await studentLogin(s);
    const created = await request(s.app)
      .post("/api/v1/student/requests")
      .set(student)
      .send({ documentType: "BONAFIDE", purpose: "Education loan at SBI" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: "SUBMITTED", department: "EXAM_CELL", studentName: "Asha Verma" });
    const key = created.body.key;

    // Only the Exam Cell sees it.
    const exam = await s.as(W.exam);
    expect((await request(s.app).get("/api/v1/department/requests").set(exam)).body.requests).toHaveLength(1);
    expect((await request(s.app).get("/api/v1/department/requests").set(await s.as(W.accounts))).body.requests).toHaveLength(0);
    expect((await request(s.app).post(`/api/v1/department/requests/${key}/document`).set(await s.as(W.accounts)).send({ issueDate: futureDate(), fields: { academicYear: "2026-27", currentSemester: "7" } })).body.error.code).toBe("DEPARTMENT_MISMATCH");
    expect((await request(s.app).get("/api/v1/department/requests").set(await s.as(W.none))).body.error.code).toBe("DEPARTMENT_REQUIRED");

    const missing = await request(s.app).post(`/api/v1/department/requests/${key}/document`).set(exam).send({ issueDate: futureDate(), fields: {} });
    expect(missing.body.error.code).toBe("FIELD_REQUIRED");
    const issueDate = futureDate();
    const prepared = await request(s.app)
      .post(`/api/v1/department/requests/${key}/document`)
      .set(exam)
      .send({ issueDate, fields: { academicYear: "2026-27", currentSemester: "7" } });
    expect(prepared.status).toBe(200);
    expect(prepared.body.status).toBe("READY_TO_SIGN");
    expect(prepared.body.validUntil).toBe(validUntilFor(DOCUMENT_TYPES.BONAFIDE as never, issueDate));

    const preview = await request(s.app).get(`/api/v1/department/requests/${key}/pdf`).set(exam).buffer(true).parse(binary);
    expect("0x" + createHash("sha256").update(preview.body as Buffer).digest("hex")).toBe(prepared.body.documentHash);
    // The student cannot download before it is on-chain.
    expect((await request(s.app).get(`/api/v1/student/requests/${key}/pdf`).set(student)).body.error.code).toBe("DOCUMENT_NOT_ISSUED");

    const prep = await request(s.app).post(`/api/v1/department/requests/${key}/issue/prepare`).set(exam).send({});
    expect(prep.body.intent).toMatchObject({
      kind: "issueDocument",
      ids: [prepared.body.certificateId],
      digests: [prepared.body.documentHash],
      documentType: toBytes32("BONAFIDE"),
      validUntil: prepared.body.validUntil,
      coSigners: [],
    });
    const done = await request(s.app).post(`/api/v1/department/requests/${key}/issue/transaction`).set(exam).send({ transactionHash: id(77) });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("CONFIRMED");
    // Repeating the confirmation is harmless.
    expect((await request(s.app).post(`/api/v1/department/requests/${key}/issue/transaction`).set(exam).send({ transactionHash: id(77) })).status).toBe(200);

    const mine = await request(s.app).get("/api/v1/student/requests").set(student);
    expect(mine.body.requests[0]).toMatchObject({ status: "ISSUED", transactionHash: id(77) });
    const pdf = await request(s.app).get(`/api/v1/student/requests/${key}/pdf`).set(student).buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect("0x" + createHash("sha256").update(pdf.body as Buffer).digest("hex")).toBe(prepared.body.documentHash);

    const notes = await request(s.app).get("/api/v1/student/notifications").set(student);
    expect(notes.body.unread).toBe(1);
    expect(notes.body.notifications[0].subject).toBe("Your Bonafide Certificate is ready");
    await request(s.app).post("/api/v1/student/notifications/read").set(student).send({}).expect(204);
    expect((await request(s.app).get("/api/v1/student/notifications").set(student)).body.unread).toBe(0);
  });

  it("validates student fields and document types", async () => {
    const s = setup();
    const student = await studentLogin(s);
    const send = (body: object) => request(s.app).post("/api/v1/student/requests").set(student).send(body);
    expect((await send({ documentType: "PASSPORT", purpose: "x" })).body.error.code).toBe("DOCUMENT_TYPE_UNKNOWN");
    expect((await send({ documentType: "FEE_RECEIPT", purpose: "Loan" })).body.error.code).toBe("FIELD_REQUIRED");
    expect((await send({ documentType: "FEE_RECEIPT", purpose: "Loan", fields: { semester: "7", paymentReference: "UTR1", paymentDate: "2026-07-01", amount: "1" } })).body.error.code).toBe("UNEXPECTED_FIELD");
    expect((await send({ documentType: "FEE_RECEIPT", purpose: "Loan", fields: { semester: "7", paymentReference: "UTR1", paymentDate: "2026-07-01" } })).status).toBe(201);
  });

  it("rejection notifies the student with the reason", async () => {
    const s = setup();
    const student = await studentLogin(s);
    const key = (await request(s.app).post("/api/v1/student/requests").set(student).send({ documentType: "BONAFIDE", purpose: "Visa" })).body.key;
    const r = await request(s.app).post(`/api/v1/department/requests/${key}/reject`).set(await s.as(W.exam)).send({ reason: "Fees pending for semester 7" });
    expect(r.body).toMatchObject({ status: "REJECTED", rejectionReason: "Fees pending for semester 7" });
    expect(s.mails.at(-1)!.text).toContain("Fees pending for semester 7");
    expect((await request(s.app).post(`/api/v1/department/requests/${key}/issue/prepare`).set(await s.as(W.exam)).send({})).body.error.code).toBe("REQUEST_NOT_READY");
  });
});

describe("multi-department No Dues", () => {
  it("needs every co-signer before it is issued", async () => {
    const s = setup();
    const student = await studentLogin(s);
    const key = (await request(s.app).post("/api/v1/student/requests").set(student).send({ documentType: "NO_DUES", purpose: "Final clearance" })).body.key;
    const academic = await s.as(W.academic);
    await request(s.app).post(`/api/v1/department/requests/${key}/document`).set(academic).send({ issueDate: futureDate(), fields: {} }).expect(200);
    const prep = await request(s.app).post(`/api/v1/department/requests/${key}/issue/prepare`).set(academic).send({});
    expect(prep.body.intent.coSigners).toEqual(["LIBRARY", "HOSTEL", "ACCOUNTS"].map(toBytes32));
    await request(s.app).post(`/api/v1/department/requests/${key}/issue/transaction`).set(academic).send({ transactionHash: id(80) }).expect(200);
    expect((await request(s.app).get("/api/v1/student/requests").set(student)).body.requests[0].status).toBe("AWAITING_APPROVALS");

    // Exam Cell is not a co-signer.
    expect((await request(s.app).post(`/api/v1/department/requests/${key}/approval/prepare`).set(await s.as(W.exam)).send({})).body.error.code).toBe("APPROVAL_NOT_REQUIRED");

    for (const [i, w] of [W.library, W.hostel, W.accounts].entries()) {
      const h = await s.as(w);
      const queue = await request(s.app).get("/api/v1/department/approvals").set(h);
      expect(queue.body.requests).toHaveLength(1);
      expect(queue.body.requests[0].approvedByMe).toBe(false);
      const p = await request(s.app).post(`/api/v1/department/requests/${key}/approval/prepare`).set(h).send({});
      expect(p.body.intent).toMatchObject({ kind: "approve", ids: [prep.body.intent.ids[0]] });
      await request(s.app).post(`/api/v1/department/requests/${key}/approval/transaction`).set(h).send({ transactionHash: id(81 + i) }).expect(200);
      const status = (await request(s.app).get("/api/v1/student/requests").set(student)).body.requests[0].status;
      expect(status).toBe(i < 2 ? "AWAITING_APPROVALS" : "ISSUED");
    }
    expect(s.mails.at(-1)!.subject).toBe("Your No Dues Certificate is fully approved");
  });
});

describe("Exam Cell bulk results", () => {
  it("imports rows, prepares PDFs and issues them in one batch", async () => {
    const s = setup();
    const exam = await s.as(W.exam);
    const row = (n: number) => ({
      email: `lcs20230${n}@iiitl.ac.in`, name: `Student ${n}`, rollNumber: `LCS20230${n}`,
      programme: "B.Tech CSE", batch: "2023-27", semester: "6", sgpa: "8.5", cgpa: "8.2", result: "PASS",
    });
    expect((await request(s.app).post("/api/v1/department/results/import").set(await s.as(W.accounts)).send({ rows: [row(1)] })).body.error.code).toBe("DEPARTMENT_MISMATCH");
    expect((await request(s.app).post("/api/v1/department/results/import").set(exam).send({ rows: [{ ...row(1), email: "x@gmail.com" }] })).body.error.code).toBe("EMAIL_DOMAIN_NOT_ALLOWED");
    const imported = await request(s.app).post("/api/v1/department/results/import").set(exam).send({ rows: [row(1), row(2)] });
    expect(imported.status).toBe(201);
    const keys = imported.body.requests.map((r: { key: string; status: string }) => {
      expect(r.status).toBe("READY_TO_SIGN");
      return r.key;
    });
    const prep = await request(s.app).post("/api/v1/department/batch/prepare").set(exam).send({ requestKeys: keys });
    expect(prep.body.intent).toMatchObject({ kind: "batchDocument", documentType: toBytes32("SEMESTER_RESULT"), validUntil: 0 });
    expect(prep.body.intent.ids).toHaveLength(2);
    await request(s.app).post("/api/v1/department/batch/transaction").set(exam).send({ requestKeys: keys, transactionHash: id(90) }).expect(200);
    const issued = await request(s.app).get("/api/v1/department/requests?status=ISSUED").set(exam);
    expect(issued.body.requests).toHaveLength(2);
    expect(s.mails.filter((m) => m.subject === "Your Semester Result is ready")).toHaveLength(2);

    const stats = await request(s.app).get("/api/v1/stats");
    expect(stats.body.overall).toMatchObject({ total: 2, issued: 2, open: 0 });
    const examStats = stats.body.byDepartment.find((d: { department: string }) => d.department === "EXAM_CELL");
    expect(examStats.issued).toBe(2);
    expect(JSON.stringify(stats.body)).not.toContain("iiitl.ac.in");
  });
});

describe("admin department assignment", () => {
  it("only the admin can prepare it, with the bytes32 department code", async () => {
    const s = setup();
    const body = { account: W.none, department: "LIBRARY" };
    expect((await request(s.app).post("/api/v1/admin/departments/prepare").set(await s.as(W.exam)).send(body)).body.error.code).toBe("ADMIN_REQUIRED");
    const p = await request(s.app).post("/api/v1/admin/departments/prepare").set(await s.as(W.admin)).send(body);
    expect(p.body.intent).toMatchObject({ kind: "setDepartment", account: W.none, department: toBytes32("LIBRARY") });
    expect((await request(s.app).post("/api/v1/admin/departments/prepare").set(await s.as(W.admin)).send({ ...body, department: "CANTEEN" })).status).toBe(400);
  });
});

describe("verification of documents", () => {
  const doc = (over: Partial<DocumentRead> = {}): DocumentRead => ({
    isDocument: true, documentType: toBytes32("NO_DUES"), department: toBytes32("ACADEMIC"),
    validUntil: 0, requiredApprovals: 1, approvalCount: 0,
    approvals: [{ department: toBytes32("LIBRARY"), approver: null, approvedAt: 0 }], ...over,
  });
  it.each([
    ["PENDING_APPROVAL", doc(), "PENDING_APPROVAL"],
    ["VALID", doc({ approvalCount: 1 }), "VALID"],
    ["EXPIRED", doc({ approvalCount: 1, validUntil: 500 }), "EXPIRED"],
  ] as const)("reports %s with readable terms", async (documentStatus, document, expected) => {
    const chain = mockChain();
    chain.inspect.mockResolvedValue({
      exists: true, record: record(), block: { number: 10, hash: id(10), timestamp: 1000 }, document, documentStatus,
    });
    const r = await new VerificationService(config(), chain).verify(id(1));
    expect(r.status).toBe(expected);
    expect(r).toMatchObject({
      document: {
        documentTypeName: "No Dues Certificate",
        departmentName: "Academic Section",
        approvals: [{ department: "LIBRARY", departmentName: "Central Library" }],
      },
    });
  });
});
