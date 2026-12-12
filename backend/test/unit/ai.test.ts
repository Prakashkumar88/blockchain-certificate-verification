import { it, expect, vi } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";
import { createApp } from "../../src/app.js";
import { AuthService } from "../../src/services/auth.js";
import {
  AiCertificateService,
  certificateDetails,
  review,
} from "../../src/services/ai.js";
import { config, MemoryStore, mockChain, id, wallet } from "../helpers/fixtures.js";

const details = {
  institutionName: "Indian Institute of Information Technology, Lucknow",
  recipientName: "Asha Verma",
  certificateType: "completion" as const,
  courseOrEvent: "Blockchain Fundamentals",
  issueDate: "2026-12-10",
  grade: "A",
  signatoryName: "Dr. R. Sharma",
  signatoryTitle: "Head of Department",
  template: "classic" as const,
};

function ollama(content: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function setup(fetchImpl: typeof fetch) {
  const c = config(),
    store = new MemoryStore(),
    chain = mockChain(),
    ai = new AiCertificateService(c, fetchImpl),
    app = createApp(c, store, chain, () => {}, ai);
  return { c, store, chain, app };
}
async function logged(s: ReturnType<typeof setup>) {
  const session = await new AuthService(s.c, s.store, s.chain).create(wallet);
  return {
    Cookie: "cert_session=" + session.raw,
    Origin: s.c.APP_ORIGIN,
    "X-CSRF-Token": session.csrfToken,
  };
}

it("sends only the supplied facts to Ollama with a JSON schema and returns cleaned wording", async () => {
  const fetchImpl = ollama({
    title: "Certificate of Completion",
    citation:
      "This certifies that Asha Verma has successfully completed Blockchain Fundamentals — with distinction.",
  });
  const s = setup(fetchImpl);
  const r = await request(s.app)
    .post("/api/v1/ai/certificate-text")
    .set(await logged(s))
    .send(details);
  expect(r.status).toBe(200);
  expect(r.body.title).toBe("Certificate of Completion");
  expect(r.body.citation).toContain("Blockchain Fundamentals - with");
  expect(r.body.warnings).toEqual([]);
  expect(r.body.model).toBe("llama3.2");
  const [url, init] = fetchImpl.mock.calls[0]!;
  expect(String(url)).toBe("http://127.0.0.1:11434/api/chat");
  const body = JSON.parse(String(init!.body));
  expect(body.stream).toBe(false);
  expect(body.format.required).toEqual(["title", "citation"]);
  // Date, signatory and template are not part of the prompt.
  expect(body.messages[1].content).not.toContain("Dr. R. Sharma");
  expect(body.messages[1].content).not.toContain("2026-12-10");
});

it("flags wording that drops the name or invents numbers", () => {
  const parsed = certificateDetails.parse(details);
  const warnings = review(parsed, {
    title: "Certificate",
    citation: "Awarded for ranking 1st among 300 students.",
  });
  expect(warnings.join(" ")).toMatch(/recipient's name/);
  expect(warnings.join(" ")).toMatch(/course or event/);
  expect(warnings.join(" ")).toMatch(/1, 300/);
});

it("maps Ollama failures to clear errors", async () => {
  const down = setup(
    vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    }),
  );
  const r1 = await request(down.app)
    .post("/api/v1/ai/certificate-text")
    .set(await logged(down))
    .send(details);
  expect(r1.status).toBe(503);
  expect(r1.body.error.code).toBe("AI_UNAVAILABLE");

  const missing = setup(ollama({}, 404));
  const r2 = await request(missing.app)
    .post("/api/v1/ai/certificate-text")
    .set(await logged(missing))
    .send(details);
  expect(r2.body.error.code).toBe("AI_MODEL_MISSING");

  const garbage = setup(ollama({ title: "" }));
  const r3 = await request(garbage.app)
    .post("/api/v1/ai/certificate-text")
    .set(await logged(garbage))
    .send(details);
  expect(r3.status).toBe(502);
  expect(r3.body.error.code).toBe("AI_OUTPUT_INVALID");
});

it("AI endpoints require an authenticated issuer and CSRF token", async () => {
  const fetchImpl = ollama({ title: "x", citation: "y" });
  const s = setup(fetchImpl);
  expect(
    (await request(s.app).post("/api/v1/ai/certificate-text").send(details)).status,
  ).toBe(403);
  const headers = await logged(s);
  s.chain.roles.mockResolvedValue({ issuer: false, admin: false });
  const r = await request(s.app)
    .post("/api/v1/ai/certificate-text")
    .set(headers)
    .send(details);
  expect(r.body.error.code).toBe("ISSUER_REQUIRED");
  expect(fetchImpl).not.toHaveBeenCalled();
  const bad = await request(s.app)
    .post("/api/v1/ai/certificate-text")
    .set({ ...headers, "X-CSRF-Token": "wrong" })
    .send(details);
  expect(bad.status).toBe(403);
});

it("rejects unknown fields and control characters", async () => {
  const s = setup(ollama({ title: "x", citation: "y" }));
  const headers = await logged(s);
  for (const body of [
    { ...details, extra: 1 },
    { ...details, recipientName: "Asha\u0000" },
    { ...details, issueDate: "10-12-2026" },
  ])
    expect(
      (await request(s.app).post("/api/v1/ai/certificate-text").set(headers).send(body))
        .status,
    ).toBe(400);
});

it("renders a reproducible PDF from both templates without calling the model", async () => {
  const fetchImpl = ollama({});
  const s = setup(fetchImpl);
  const headers = await logged(s);
  const hashes: string[] = [];
  for (const template of ["classic", "modern", "classic"]) {
    const r = await request(s.app)
      .post("/api/v1/ai/certificate-pdf")
      .set(headers)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .send({
        ...details,
        template,
        title: "Certificate of Completion",
        citation: "Asha Verma completed Blockchain Fundamentals. नमस्ते",
        certificateId: id(7),
      });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/application\/pdf/);
    const bytes = r.body as Buffer;
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    hashes.push(createHash("sha256").update(bytes).digest("hex"));
  }
  expect(hashes[0]).toBe(hashes[2]); // same reviewed content → same SHA-256
  expect(hashes[0]).not.toBe(hashes[1]);
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("status reports whether Ollama and the model are available", async () => {
  const c = config();
  const up = new AiCertificateService(
    c,
    vi.fn<typeof fetch>(async () => Response.json({ models: [{ name: "llama3.2:latest" }] })),
  );
  expect(await up.status()).toEqual({ available: true, model: "llama3.2", modelInstalled: true });
  const down = new AiCertificateService(
    c,
    vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    }),
  );
  expect((await down.status()).available).toBe(false);
});
