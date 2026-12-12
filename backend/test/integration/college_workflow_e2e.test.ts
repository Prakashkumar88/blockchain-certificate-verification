import { beforeAll, afterAll, it, expect, describe } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";
import type { JsonRpcSigner } from "ethers";
import { mined, startAnvil } from "../helpers/anvil.js";
import { connectStore, type MongoStore } from "../../src/storage/mongo.js";
import { createApp } from "../../src/app.js";
import { AiCertificateService } from "../../src/services/ai.js";
import { Notifier, type Mail } from "../../src/services/notifier.js";
import { toBytes32 } from "../../src/services/catalog.js";
import { dropTestDatabase, testDatabaseUri } from "../helpers/mongo.js";

// Full stack on real MongoDB + Anvil: student OTP sign-in → request → department SIWE →
// generate PDF → MetaMask-equivalent signature → co-sign → download → public verification.
describe("college workflow end to end (real Mongo + Anvil)", () => {
  let env: Awaited<ReturnType<typeof startAnvil>>;
  let store: MongoStore;
  let app: ReturnType<typeof createApp>;
  const mails: Mail[] = [];
  const origin = "http://localhost:5173";

  const cookieOf = (res: request.Response) =>
    String((res.headers["set-cookie"] as unknown as string[])[0]).split(";")[0]!;

  async function signIn(signer: JsonRpcSigner) {
    const boot = await request(app).get("/api/v1/auth/session");
    const h = { Cookie: cookieOf(boot), Origin: origin, "X-CSRF-Token": boot.body.csrfToken };
    const address = (await signer.getAddress()).toLowerCase();
    const ch = await request(app).post("/api/v1/auth/challenge").set(h).send({ wallet: address });
    const v = await request(app)
      .post("/api/v1/auth/verify")
      .set(h)
      .send({ message: ch.body.message, signature: await signer.signMessage(ch.body.message) });
    expect(v.status).toBe(200);
    return { Cookie: cookieOf(v), Origin: origin, "X-CSRF-Token": v.body.csrfToken };
  }

  /** What the browser does: sign the prepared calldata, then ask the backend to reconcile. */
  async function signAndConfirm(
    signer: JsonRpcSigner,
    h: Record<string, string>,
    prepare: string,
    confirm: string,
    extra: object = {},
  ) {
    const p = await request(app).post(prepare).set(h).send(extra);
    expect(p.status).toBe(200);
    const sent = await signer.sendTransaction({ to: p.body.transaction.to, data: p.body.transaction.data });
    await mined(env.provider, sent);
    const c = await request(app).post(confirm).set(h).send({ ...extra, transactionHash: sent.hash.toLowerCase() });
    expect(c.status).toBe(200);
    expect(c.body.status).toBe("CONFIRMED");
    return p.body;
  }

  beforeAll(async () => {
    env = await startAnvil();
    store = await connectStore(testDatabaseUri(process.env.TEST_MONGODB_URI));
    const notifier = new Notifier(env.config, store, async (m) => {
      mails.push(m);
    });
    app = createApp(env.config, store, env.chain, () => {}, new AiCertificateService(env.config), notifier);
    // Admin: the issuer wallet becomes the Academic Section, a second wallet the Library.
    const role = await env.contract.getFunction("ISSUER_ROLE")();
    await mined(env.provider, await env.contract.getFunction("grantRole")(role, await env.other.getAddress()));
    await mined(env.provider, await env.contract.getFunction("setIssuerDepartment")(await env.issuer.getAddress(), toBytes32("ACADEMIC")));
    await mined(env.provider, await env.contract.getFunction("setIssuerDepartment")(await env.other.getAddress(), toBytes32("LIBRARY")));
  }, 60000);

  afterAll(async () => {
    try {
      await dropTestDatabase(store);
    } finally {
      await env?.close();
    }
  }, 60000);

  it("issues a co-signed No Dues certificate the student can download and anyone can verify", async () => {
    // Student signs in with the emailed code.
    const boot = await request(app).get("/api/v1/auth/session");
    let student = { Cookie: cookieOf(boot), Origin: origin, "X-CSRF-Token": boot.body.csrfToken };
    const email = "lcs2023056@iiitl.ac.in";
    const code = (await request(app).post("/api/v1/student/auth/code").set(student).send({ email })).body.devCode;
    const v = await request(app).post("/api/v1/student/auth/verify").set(student).send({ email, code });
    expect(v.status).toBe(200);
    student = { Cookie: cookieOf(v), Origin: origin, "X-CSRF-Token": v.body.csrfToken };
    await request(app).put("/api/v1/student/profile").set(student)
      .send({ name: "Prakash Kumar", rollNumber: "LCS2023056", programme: "B.Tech CSE", batch: "2023-27" }).expect(200);
    const created = await request(app).post("/api/v1/student/requests").set(student)
      .send({ documentType: "NO_DUES", purpose: "Final semester clearance" });
    expect(created.status).toBe(201);
    const key = created.body.key;

    // Academic Section prepares and signs.
    const academic = await signIn(env.issuer);
    expect((await request(app).get("/api/v1/department/me").set(academic)).body.department).toBe("ACADEMIC");
    const today = new Date().toISOString().slice(0, 10);
    const prepared = await request(app).post(`/api/v1/department/requests/${key}/document`).set(academic).send({ issueDate: today, fields: {} });
    expect(prepared.status).toBe(200);
    await signAndConfirm(env.issuer, academic, `/api/v1/department/requests/${key}/issue/prepare`, `/api/v1/department/requests/${key}/issue/transaction`);

    const verifyId = prepared.body.certificateId;
    let pub = await request(app).get(`/api/v1/certificates/${verifyId}/verification`);
    expect(pub.body.status).toBe("PENDING_APPROVAL");

    // Library sees it in its approval queue and co-signs.
    const libraryDesk = await signIn(env.other);
    const queue = await request(app).get("/api/v1/department/approvals").set(libraryDesk);
    expect(queue.body.requests).toHaveLength(1);
    await signAndConfirm(env.other, libraryDesk, `/api/v1/department/requests/${key}/approval/prepare`, `/api/v1/department/requests/${key}/approval/transaction`);

    // NO_DUES lists three co-signers (Library, Hostel, Accounts); only one has approved so far.
    const mine = await request(app).get("/api/v1/student/requests").set(student);
    expect(mine.body.requests[0].status).toBe("AWAITING_APPROVALS");
    pub = await request(app).get(`/api/v1/certificates/${verifyId}/verification`);
    expect(pub.body.document.approvals.map((a: { department: string; approved: boolean }) => [a.department, a.approved]))
      .toEqual([["LIBRARY", true], ["HOSTEL", false], ["ACCOUNTS", false]]);

    // The student's download is byte-identical to what was anchored, and verifies by PDF upload.
    const pdf = await request(app).get(`/api/v1/student/requests/${key}/pdf`).set(student).buffer(true)
      .parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d: Buffer) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    expect("0x" + createHash("sha256").update(pdf.body as Buffer).digest("hex")).toBe(prepared.body.documentHash);
    const byPdf = await request(app).post(`/api/v1/certificates/${verifyId}/verify-pdf`)
      .attach("pdf", pdf.body as Buffer, { filename: "no-dues.pdf", contentType: "application/pdf" });
    expect(byPdf.body).toMatchObject({ status: "PENDING_APPROVAL", documentMatch: true });

    const notes = await request(app).get("/api/v1/student/notifications").set(student);
    expect(notes.body.notifications.map((n: { subject: string }) => n.subject)).toEqual([
      "Central Library approved your No Dues Certificate",
      "Your No Dues Certificate is signed and awaiting approvals",
    ]);
    const stats = await request(app).get("/api/v1/stats");
    expect(stats.body.overall).toMatchObject({ total: 1, awaitingApprovals: 1 });
  });
});
