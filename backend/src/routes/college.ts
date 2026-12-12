import type { Request, Response, Router } from "express";
import { ZeroHash } from "ethers";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { fail } from "../errors.js";
import { address, hex32 } from "../schemas.js";
import type { Session } from "../storage/store.js";
import type { AuthService } from "../services/auth.js";
import type { CertificateService } from "../services/certificates.js";
import type { Chain, Intent } from "../services/chain.js";
import { catalog, DEPARTMENT_CODES, toBytes32 } from "../services/catalog.js";
import type { Notifier } from "../services/notifier.js";
import {
  prepareInput,
  requestInput,
  resultRow,
  studentProfileInput,
  type WorkflowService,
} from "../services/workflow.js";
import { transactionHttpStatus } from "../services/certificates.js";

type Handler = (req: Request) => Promise<Session & { wallet: string }>;
export interface CollegeRouteContext {
  config: Config;
  auth: AuthService;
  chain: Chain;
  certificates: CertificateService;
  workflow: WorkflowService;
  notifier: Notifier;
  session: (req: Request) => Promise<Session>;
  mutation: (req: Request) => Promise<Session>;
  logged: Handler;
  authenticatedMutation: Handler;
  setSession: (
    res: Response,
    created: { raw: string; session: Session; csrfToken: string },
  ) => void;
  uploadLimit: ReturnType<typeof import("express-rate-limit").rateLimit>;
}

const txBody = z.object({ transactionHash: hex32 }).strict();
const keyList = z
  .object({ requestKeys: z.array(hex32).min(1).max(50) })
  .strict();

function sendPdf(res: Response, file: { pdf: Buffer; filename: string }) {
  res
    .status(200)
    .type("application/pdf")
    .set("Content-Disposition", `inline; filename="${file.filename}"`)
    .send(file.pdf);
}

/**
 * College document workflow:
 *  - students sign in with a college email code, request documents and download them;
 *  - departments (issuer wallets with an on-chain department) prepare, reject, sign, co-sign;
 *  - the admin assigns departments; anyone can read the catalog and turnaround statistics.
 */
export function collegeRoutes(router: Router, ctx: CollegeRouteContext) {
  const { config, auth, workflow, notifier, certificates, chain } = ctx;

  const student = async (req: Request) => {
    const s = await ctx.session(req);
    if (!s.studentEmail) fail(401, "STUDENT_LOGIN_REQUIRED");
    return { ...s, studentEmail: s.studentEmail };
  };
  const studentMutation = async (req: Request) => {
    const s = await ctx.mutation(req);
    if (!s.studentEmail) fail(401, "STUDENT_LOGIN_REQUIRED");
    return { ...s, studentEmail: s.studentEmail };
  };

  // Per-address code throttle (in addition to the per-IP auth limiter).
  const codeRequests = new Map<string, { count: number; reset: number }>();
  function throttleCode(email: string) {
    const now = Date.now();
    for (const [k, v] of codeRequests) if (v.reset <= now) codeRequests.delete(k);
    const item = codeRequests.get(email) ?? { count: 0, reset: now + 600000 };
    if (++item.count > 3) fail(429, "CODE_RATE_LIMITED");
    codeRequests.set(email, item);
  }

  // ---------------- Public ----------------
  router.get("/catalog", (_req, res) => {
    res.json({ ...catalog(), studentEmailDomain: config.STUDENT_EMAIL_DOMAIN });
  });
  router.get("/stats", async (_req, res) => {
    res.json(await workflow.stats());
  });

  // ---------------- Student sign-in ----------------
  router.post("/student/auth/code", async (req, res) => {
    await ctx.mutation(req);
    const body = z.object({ email: z.string().max(254) }).strict().parse(req.body);
    const email = auth.normalizeEmail(body.email);
    throttleCode(email);
    const { code, expiresAt } = await auth.issueCode(email);
    await notifier.sendCode(email, code);
    res.json({
      expiresAt: expiresAt.toISOString(),
      // Local demo without SMTP: show the code in the UI instead of a real inbox.
      ...(!config.SMTP_URL && config.NODE_ENV !== "production"
        ? { devCode: code }
        : {}),
    });
  });
  router.post("/student/auth/verify", async (req, res) => {
    const s = await ctx.mutation(req);
    const body = z
      .object({ email: z.string().max(254), code: z.string().regex(/^\d{6}$/) })
      .strict()
      .parse(req.body);
    const created = await auth.verifyCode(s, auth.normalizeEmail(body.email), body.code);
    ctx.setSession(res, created);
    res.json({
      wallet: created.session.wallet ?? null,
      studentEmail: created.session.studentEmail,
      expiresAt: created.session.expiresAt,
      csrfToken: created.csrfToken,
    });
  });
  router.post("/student/auth/logout", async (req, res) => {
    const s = await studentMutation(req);
    const created = await auth.rotate(s, { wallet: s.wallet });
    ctx.setSession(res, created);
    res.json({
      wallet: created.session.wallet ?? null,
      studentEmail: null,
      expiresAt: created.session.expiresAt,
      csrfToken: created.csrfToken,
    });
  });

  // ---------------- Student portal ----------------
  router.get("/student/profile", async (req, res) => {
    const s = await student(req);
    const profile = await workflow.profile(s.studentEmail);
    res.json({
      email: s.studentEmail,
      profile: profile
        ? {
            name: profile.name,
            rollNumber: profile.rollNumber,
            programme: profile.programme,
            batch: profile.batch,
          }
        : null,
    });
  });
  router.put("/student/profile", async (req, res) => {
    const s = await studentMutation(req);
    const p = await workflow.saveProfile(s.studentEmail, studentProfileInput.parse(req.body));
    res.json({
      email: s.studentEmail,
      profile: { name: p.name, rollNumber: p.rollNumber, programme: p.programme, batch: p.batch },
    });
  });
  router.get("/student/requests", async (req, res) => {
    const s = await student(req);
    res.json({ requests: await workflow.studentRequests(s.studentEmail) });
  });
  router.post("/student/requests", ctx.uploadLimit, async (req, res) => {
    const s = await studentMutation(req);
    const r = await workflow.createRequest(s.studentEmail, requestInput.parse(req.body));
    res.status(201).json(workflow.view(r));
  });
  router.get("/student/requests/:key/pdf", async (req, res) => {
    const s = await student(req);
    sendPdf(res, await workflow.studentPdf(s.studentEmail, hex32.parse(req.params.key)));
  });
  router.get("/student/notifications", async (req, res) => {
    const s = await student(req);
    const list = await notifier.list(s.studentEmail);
    res.json({
      notifications: list.map((n) => ({
        key: n.key,
        subject: n.subject,
        body: n.body,
        requestKey: n.requestKey ?? null,
        read: n.read,
        createdAt: n.createdAt,
      })),
      unread: list.filter((n) => !n.read).length,
    });
  });
  router.post("/student/notifications/read", async (req, res) => {
    const s = await studentMutation(req);
    await notifier.markRead(s.studentEmail);
    res.sendStatus(204);
  });

  // ---------------- Department desk ----------------
  router.get("/department/me", async (req, res) => {
    const s = await ctx.logged(req);
    res.json(await workflow.me(s.wallet));
  });
  router.get("/department/requests", async (req, res) => {
    const s = await ctx.logged(req);
    const { status } = z
      .object({
        status: z
          .enum(["SUBMITTED", "READY_TO_SIGN", "AWAITING_APPROVALS", "ISSUED", "REJECTED"])
          .optional(),
      })
      .parse(req.query);
    res.json({ requests: await workflow.departmentRequests(s.wallet, status) });
  });
  router.get("/department/approvals", async (req, res) => {
    const s = await ctx.logged(req);
    res.json({ requests: await workflow.approvalQueue(s.wallet) });
  });
  router.get("/department/requests/:key/pdf", async (req, res) => {
    const s = await ctx.logged(req);
    sendPdf(res, await workflow.departmentPdf(s.wallet, hex32.parse(req.params.key)));
  });
  router.post("/department/requests/:key/document", ctx.uploadLimit, async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    res.json(
      await workflow.prepare(s.wallet, hex32.parse(req.params.key), prepareInput.parse(req.body)),
    );
  });
  router.post("/department/requests/:key/reject", async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    const body = z
      .object({ reason: z.string().trim().min(3).max(300) })
      .strict()
      .parse(req.body);
    res.json(await workflow.reject(s.wallet, hex32.parse(req.params.key), body.reason));
  });
  const issue = (batch: boolean) => async (req: Request, res: Response) => {
    const s = await ctx.authenticatedMutation(req);
    const keys = batch
      ? keyList.parse(req.body).requestKeys
      : [hex32.parse(req.params.key)];
    if (!batch) z.object({}).strict().parse(req.body ?? {});
    const intent = await workflow.issuanceIntent(s.wallet, keys, batch);
    res.json({ status: "AWAITING_SIGNATURE", intent: publicIntent(intent), transaction: await chain.prepare(intent) });
  };
  const confirmIssue = (batch: boolean) => async (req: Request, res: Response) => {
    const s = await ctx.authenticatedMutation(req);
    const body = batch
      ? keyList.extend({ transactionHash: hex32 }).parse(req.body)
      : { ...txBody.parse(req.body), requestKeys: [hex32.parse(req.params.key)] };
    const result = await workflow.completeIssuance(s.wallet, body.requestKeys, body.transactionHash, batch);
    res.status(transactionHttpStatus(result)).json(result);
  };
  router.post("/department/requests/:key/issue/prepare", issue(false));
  router.post("/department/requests/:key/issue/transaction", confirmIssue(false));
  router.post("/department/batch/prepare", issue(true));
  router.post("/department/batch/transaction", confirmIssue(true));
  router.post("/department/requests/:key/approval/prepare", async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    z.object({}).strict().parse(req.body ?? {});
    const intent = await workflow.approvalIntent(s.wallet, hex32.parse(req.params.key));
    res.json({ status: "AWAITING_SIGNATURE", intent: publicIntent(intent), transaction: await chain.prepare(intent) });
  });
  router.post("/department/requests/:key/approval/transaction", async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    const body = txBody.parse(req.body);
    const result = await workflow.completeApproval(s.wallet, hex32.parse(req.params.key), body.transactionHash);
    res.status(transactionHttpStatus(result)).json(result);
  });
  router.post("/department/results/import", ctx.uploadLimit, async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    const body = z
      .object({
        rows: z.array(resultRow).min(1).max(50),
        issueDate: prepareInput.shape.issueDate.optional(),
      })
      .strict()
      .parse(req.body);
    res.status(201).json({ requests: await workflow.importResults(s.wallet, body.rows, body.issueDate) });
  });

  // ---------------- Admin: department assignment ----------------
  const departmentBody = z
    .object({
      account: address,
      department: z.union([z.enum(DEPARTMENT_CODES), z.literal("")]),
    })
    .strict();
  const departmentIntent = (wallet: string, b: z.infer<typeof departmentBody>): Intent => ({
    kind: "setDepartment",
    wallet,
    ids: [],
    digests: [],
    account: b.account,
    department: b.department ? toBytes32(b.department) : ZeroHash,
  });
  router.post("/admin/departments/prepare", async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    await certificates.requireAdmin(s.wallet);
    const intent = departmentIntent(s.wallet, departmentBody.parse(req.body));
    res.json({ status: "AWAITING_SIGNATURE", intent: publicIntent(intent), transaction: await chain.prepare(intent) });
  });
  router.post("/admin/departments/transaction", async (req, res) => {
    const s = await ctx.authenticatedMutation(req);
    await certificates.requireAdmin(s.wallet);
    const body = departmentBody.extend({ transactionHash: hex32 }).parse(req.body);
    const result = await certificates.reconcile(
      body.transactionHash,
      departmentIntent(s.wallet, body),
    );
    res.status(transactionHttpStatus(result)).json(result);
  });
}

/** The fields the frontend re-encodes locally before asking the wallet to sign. */
function publicIntent(intent: Intent) {
  return {
    kind: intent.kind,
    ids: intent.ids,
    digests: intent.digests,
    documentType: intent.documentType ?? null,
    validUntil: intent.validUntil ?? null,
    coSigners: intent.coSigners ?? null,
    account: intent.account ?? null,
    department: intent.department ?? null,
  };
}
