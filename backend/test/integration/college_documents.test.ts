import { beforeAll, afterAll, it, expect, describe } from "vitest";
import type { JsonRpcSigner } from "ethers";
import { mined, startAnvil } from "../helpers/anvil.js";
import { toBytes32 } from "../../src/services/catalog.js";
import type { Intent } from "../../src/services/chain.js";
import { VerificationService } from "../../src/services/verification.js";
import { id } from "../helpers/fixtures.js";

// Real contract + real RegistryChain: department assignment, typed issuance with co-signers,
// approvals, batches and expiry, each reconciled through the strict receipt checks.
describe("college documents on a real local chain", () => {
  let env: Awaited<ReturnType<typeof startAnvil>>;
  let admin: string, academic: string, library: string;

  async function send(signer: JsonRpcSigner, intent: Intent) {
    const tx = await env.chain.prepare(intent);
    const sent = await signer.sendTransaction({ to: tx.to, data: tx.data });
    await mined(env.provider, sent);
    return env.chain.transaction(sent.hash.toLowerCase(), intent);
  }

  beforeAll(async () => {
    env = await startAnvil();
    admin = (await env.admin.getAddress()).toLowerCase();
    academic = (await env.issuer.getAddress()).toLowerCase();
    library = (await env.other.getAddress()).toLowerCase();
    await mined(
      env.provider,
      await env.contract.getFunction("grantRole")(
        await env.contract.getFunction("ISSUER_ROLE")(),
        library,
      ),
    );
  }, 60000);
  afterAll(async () => {
    await env?.close();
  });

  it("admin assigns departments through a reconciled transaction", async () => {
    for (const [account, department] of [
      [academic, "ACADEMIC"],
      [library, "LIBRARY"],
    ] as const) {
      const r = await send(env.admin, {
        kind: "setDepartment",
        wallet: admin,
        ids: [],
        digests: [],
        account,
        department: toBytes32(department),
      });
      expect(r.status).toBe("CONFIRMED");
      expect((await env.chain.roles(account)).department).toBe(toBytes32(department));
    }
  });

  it("issues a No Dues document that is valid only after its co-signer approves", async () => {
    const cid = id(501),
      digest = id(502);
    const now = (await env.chain.head()).timestamp;
    const intent: Intent = {
      kind: "issueDocument",
      wallet: academic,
      ids: [cid],
      digests: [digest],
      documentType: toBytes32("NO_DUES"),
      validUntil: now + 90 * 86400,
      coSigners: [toBytes32("LIBRARY")],
    };
    expect((await send(env.issuer, intent)).status).toBe("CONFIRMED");

    const verification = new VerificationService(env.config, env.chain);
    const pending = await verification.verify(cid, digest);
    expect(pending.status).toBe("PENDING_APPROVAL");
    expect((pending as { document: unknown }).document).toMatchObject({
      documentType: "NO_DUES",
      department: "ACADEMIC",
      requiredApprovals: 1,
      approvalCount: 0,
      approvals: [{ department: "LIBRARY", approved: false }],
    });

    // The issuing department cannot co-sign its own document.
    await expect(
      env.chain.prepare({ kind: "approve", wallet: academic, ids: [cid], digests: [] }),
    ).rejects.toMatchObject({ code: "TRANSACTION_WOULD_REVERT", contractError: "ApprovalNotRequired" });

    const approved = await send(env.other, { kind: "approve", wallet: library, ids: [cid], digests: [] });
    expect(approved.status).toBe("CONFIRMED");
    const valid = await verification.verify(cid, digest);
    expect(valid.status).toBe("VALID");
    expect((valid as { document: { approvals: { approver: string }[] } }).document.approvals[0]!.approver).toBe(library);

    // A tampered file is still MODIFIED.
    expect((await verification.verify(cid, id(999))).status).toBe("MODIFIED");
  });

  it("a reconciled transaction must match the intent exactly", async () => {
    const intent: Intent = {
      kind: "issueDocument",
      wallet: academic,
      ids: [id(601)],
      digests: [id(602)],
      documentType: toBytes32("BONAFIDE"),
      validUntil: 0,
      coSigners: [],
    };
    const tx = await env.chain.prepare(intent);
    const sent = await env.issuer.sendTransaction({ to: tx.to, data: tx.data });
    await mined(env.provider, sent);
    await expect(
      env.chain.transaction(sent.hash.toLowerCase(), { ...intent, validUntil: 123 }),
    ).rejects.toMatchObject({ code: "TRANSACTION_MISMATCH" });
    expect((await env.chain.transaction(sent.hash.toLowerCase(), intent)).status).toBe("CONFIRMED");
  });

  it("batch-issues results and reports expiry once the validity period passes", async () => {
    const now = (await env.chain.head()).timestamp;
    const batch: Intent = {
      kind: "batchDocument",
      wallet: library,
      ids: [id(701), id(702)],
      digests: [id(711), id(712)],
      documentType: toBytes32("SEMESTER_RESULT"),
      validUntil: now + 100,
    };
    expect((await send(env.other, batch)).status).toBe("CONFIRMED");
    const verification = new VerificationService(env.config, env.chain);
    expect((await verification.verify(id(701), id(711))).status).toBe("VALID");

    await env.provider.send("evm_increaseTime", [200]);
    await env.provider.send("evm_mine", []);
    const expired = await verification.verify(id(702), id(712));
    expect(expired.status).toBe("EXPIRED");
    expect((expired as { document: { expired: boolean } }).document.expired).toBe(true);
  });
});
