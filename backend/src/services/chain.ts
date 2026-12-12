import {
  FetchRequest,
  Interface,
  JsonRpcProvider,
  ZeroHash,
  keccak256,
  id as ethersId,
} from "ethers";
import { z } from "zod";
import abi from "../contracts/CertificateRegistry.json" with { type: "json" };
import type { Config } from "../config/index.js";
import { ApiError, chainError, fail } from "../errors.js";

export const registryInterface = new Interface(abi);
export const ISSUER_ROLE = ethersId("ISSUER_ROLE");
export interface Rpc {
  send(method: string, params: unknown[]): Promise<unknown>;
}
export interface Block {
  number: number;
  hash: string;
  timestamp: number;
}
export interface Certificate {
  documentHash: string;
  issuer: string;
  issuedAt: number;
  issuedBlock: number;
  revokedAt: number;
  revoked: boolean;
}
export interface RecordRead {
  exists: boolean;
  record: Certificate;
}
export interface DocumentApproval {
  department: string; // bytes32 hex
  approver: string | null;
  approvedAt: number;
}
export interface DocumentRead {
  isDocument: boolean;
  documentType: string; // bytes32 hex
  department: string; // bytes32 hex
  validUntil: number;
  requiredApprovals: number;
  approvalCount: number;
  approvals: DocumentApproval[];
}
export type DocumentVerdict =
  | Verdict
  | "EXPIRED"
  | "PENDING_APPROVAL";
export const DOCUMENT_STATUS: Readonly<Record<number, DocumentVerdict>> = {
  0: "UNKNOWN",
  1: "VALID",
  2: "MODIFIED",
  3: "REVOKED",
  4: "EXPIRED",
  5: "PENDING_APPROVAL",
};
/** The contract's verdict precedence, evaluated at a given block time. */
export function documentVerdict(
  read: RecordRead,
  document: DocumentRead,
  digest: string,
  timestamp: number,
): DocumentVerdict {
  if (!read.exists) return "UNKNOWN";
  if (read.record.revoked) return "REVOKED";
  if (read.record.documentHash !== digest) return "MODIFIED";
  if (document.validUntil !== 0 && timestamp > document.validUntil)
    return "EXPIRED";
  if (document.approvalCount < document.requiredApprovals)
    return "PENDING_APPROVAL";
  return "VALID";
}
export type Verdict = "UNKNOWN" | "VALID" | "MODIFIED" | "REVOKED";
export const SOLIDITY_STATUS: Readonly<Record<number, Verdict>> = {
  0: "UNKNOWN",
  1: "VALID",
  2: "MODIFIED",
  3: "REVOKED",
};
export interface ChainSnapshot extends RecordRead {
  block: Block;
  comparison?: Verdict;
  /** Absent only for plain certificates read by older callers/mocks. */
  document?: DocumentRead;
  /** verifyDocument for the supplied digest (or the registered digest for ID-only lookups). */
  documentStatus?: DocumentVerdict;
}
export type IntentKind =
  | "issue"
  | "batch"
  | "revoke"
  | "issueDocument"
  | "batchDocument"
  | "approve"
  | "setDepartment";
export interface Intent {
  kind: IntentKind;
  wallet: string;
  ids: string[];
  digests: string[];
  /** Document issuance: bytes32 type code, validity (unix seconds, 0 = none) and co-signers. */
  documentType?: string;
  validUntil?: number;
  coSigners?: string[];
  /** setDepartment: the issuer account and its bytes32 department code. */
  account?: string;
  department?: string;
}
export interface ChainEvent {
  name: string;
  id?: string;
  issuer?: string;
  digest?: string;
  actor?: string;
  role?: string;
  account?: string;
  documentType?: string;
  department?: string;
  validUntil?: number;
  blockNumber: number;
  blockHash: string;
  transactionHash: string;
  logIndex: number;
}
export interface TxResult {
  transactionHash: string;
  status:
    | "PENDING"
    | "UNRESOLVED"
    | "REVERTED"
    | "CONFIRMATION_PENDING"
    | "CONFIRMED";
  reason?: string;
  blockNumber?: number;
  blockHash?: string;
  confirmations?: number;
  events?: ChainEvent[];
}
export interface Chain {
  inspect(id: string, digest?: string): Promise<ChainSnapshot>;
  /** IDs (from `ids`) already recorded on-chain, read at one consistent block. */
  existing(ids: string[]): Promise<Set<string>>;
  roles(
    wallet: string,
  ): Promise<{ issuer: boolean; admin: boolean; department?: string }>;
  maxBatch(): Promise<number>;
  isEoa(wallet: string): Promise<boolean>;
  prepare(intent: Intent): Promise<{
    to: string;
    data: string;
    chainId: number;
    value: string;
    from: string;
  }>;
  transaction(hash: string, intent: Intent): Promise<TxResult>;
  head(): Promise<Block>;
  block(number: number): Promise<Block>;
  events(from: number, to: number): Promise<ChainEvent[]>;
}
const hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const rawBlock = z.object({ number: hex, hash: hex, timestamp: hex });
const rawTx = z.object({
  hash: hex,
  from: hex,
  to: hex.nullable(),
  input: hex,
  blockNumber: hex.nullable(),
});
const rawLog = z.object({
  address: hex,
  topics: z.array(hex),
  data: hex,
  blockNumber: hex,
  blockHash: hex,
  transactionHash: hex,
  logIndex: hex,
  removed: z.boolean().optional(),
});
const rawReceipt = z.object({
  transactionHash: hex,
  to: hex.nullable(),
  from: hex,
  status: hex,
  blockNumber: hex,
  blockHash: hex,
  logs: z.array(rawLog),
});
function integer(v: unknown): number {
  const n = Number(BigInt(String(v)));
  if (!Number.isSafeInteger(n) || n < 0) fail(503, "CONTRACT_CALL_FAILED");
  return n;
}
const tag = (n: number) => "0x" + n.toString(16);
const same = (a: string | null, b: string) =>
  a?.toLowerCase() === b.toLowerCase();
export function createProvider(config: Config) {
  const req = new FetchRequest(config.RPC_URL);
  req.timeout = config.RPC_TIMEOUT_MS;
  return new JsonRpcProvider(req, undefined, {
    cacheTimeout: -1,
    batchMaxCount: 1,
  });
}
export class RegistryChain implements Chain {
  constructor(
    readonly config: Config,
    readonly rpc: Rpc,
  ) {}
  private async send(method: string, params: unknown[]) {
    try {
      return await this.rpc.send(method, params);
    } catch (e) {
      const normalized = chainError(e);
      const raw = (e as { data?: unknown })?.data;
      let name: string | undefined;
      if (typeof raw === "string") {
        try {
          name = registryInterface.parseError(raw)?.name;
        } catch {
          /* Invalid error data is never exposed. */
        }
      }
      throw new ApiError(normalized.status, normalized.code, name);
    }
  }
  async block(number: number): Promise<Block> {
    return this.readBlock(tag(number));
  }
  private async readBlock(blockTag: string): Promise<Block> {
    const parsed = rawBlock.safeParse(
      await this.send("eth_getBlockByNumber", [blockTag, false]),
    );
    if (!parsed.success) fail(503, "RPC_UNAVAILABLE");
    return {
      number: integer(parsed.data.number),
      hash: parsed.data.hash.toLowerCase(),
      timestamp: integer(parsed.data.timestamp),
    };
  }
  async head(): Promise<Block> {
    if (integer(await this.send("eth_chainId", [])) !== this.config.CHAIN_ID)
      fail(503, "WRONG_CHAIN");
    const block = await this.readBlock("latest");
    if (
      this.config.MAX_HEAD_AGE_SECONDS > 0 &&
      (Date.now() / 1000 - block.timestamp > this.config.MAX_HEAD_AGE_SECONDS ||
        block.timestamp > Date.now() / 1000 + 60)
    )
      fail(503, "STALE_HEAD");
    const deployment = await this.block(this.config.manifest.deploymentBlock);
    if (deployment.hash !== this.config.manifest.deploymentBlockHash)
      fail(503, "DEPLOYMENT_MISMATCH");
    const code = await this.send("eth_getCode", [
      this.config.manifest.contractAddress,
      tag(block.number),
    ]);
    if (
      typeof code !== "string" ||
      code === "0x" ||
      keccak256(code) !== this.config.manifest.runtimeCodeHash
    )
      fail(503, "CONTRACT_CODE_MISMATCH");
    return block;
  }
  private async snapshot<T>(read: (block: Block) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const head = await this.head();
        const result = await read(head);
        if ((await this.block(head.number)).hash === head.hash) return result;
      } catch (error) {
        if (!(
          error instanceof ApiError &&
          error.code === "CHAIN_REORG" &&
          attempt === 0
        ))
          throw error;
      }
    }
    return fail(503, "CHAIN_REORG");
  }
  private async call(
    name: string,
    args: unknown[],
    block: number,
    from?: string,
  ) {
    try {
      const data = registryInterface.encodeFunctionData(name, args);
      const raw = await this.send("eth_call", [
        {
          to: this.config.manifest.contractAddress,
          data,
          ...(from ? { from } : {}),
        },
        tag(block),
      ]);
      if (typeof raw !== "string") fail(503, "CONTRACT_CALL_FAILED");
      return registryInterface.decodeFunctionResult(name, raw);
    } catch (e) {
      throw chainError(e);
    }
  }
  private async readRecord(id: string, block: number): Promise<RecordRead> {
    const result = await this.call("getCertificate", [id], block);
    const r = result[1];
    return {
      exists: Boolean(result[0]),
      record: {
        documentHash: String(r[0]).toLowerCase(),
        issuer: String(r[1]).toLowerCase(),
        issuedAt: integer(r[2]),
        issuedBlock: integer(r[3]),
        revokedAt: integer(r[4]),
        revoked: Boolean(r[5]),
      },
    };
  }
  private async readDocument(id: string, block: number): Promise<DocumentRead> {
    const result = await this.call("getDocument", [id], block);
    const t = result[1];
    const approvals = (result[2] as unknown as unknown[][]).map((a) => {
      const approver = String(a[1]).toLowerCase();
      return {
        department: String(a[0]).toLowerCase(),
        approver: approver === "0x" + "0".repeat(40) ? null : approver,
        approvedAt: integer(a[2]),
      };
    });
    return {
      isDocument: Boolean(result[0]),
      documentType: String(t[0]).toLowerCase(),
      department: String(t[1]).toLowerCase(),
      validUntil: integer(t[2]),
      requiredApprovals: integer(t[3]),
      approvalCount: integer(t[4]),
      approvals,
    };
  }
  async inspect(id: string, digest?: string): Promise<ChainSnapshot> {
    return this.snapshot(async (block) => {
      const record = await this.readRecord(id, block.number);
      const document = await this.readDocument(id, block.number);
      let documentStatus: DocumentVerdict | undefined;
      if (record.exists) {
        const candidate = digest ?? record.record.documentHash;
        documentStatus =
          DOCUMENT_STATUS[
            integer(
              (
                await this.call(
                  "verifyDocument",
                  [id, candidate],
                  block.number,
                )
              )[0],
            )
          ];
        // Cross-check the contract against our own reading of the same block.
        if (
          documentStatus !==
          documentVerdict(record, document, candidate, block.timestamp)
        )
          fail(503, "CONTRACT_CALL_FAILED");
      }
      let comparison: Verdict | undefined;
      if (digest) {
        comparison =
          SOLIDITY_STATUS[
            integer(
              (
                await this.call("verifyCertificate", [id, digest], block.number)
              )[0],
            )
          ];
        const expected = !record.exists
          ? "UNKNOWN"
          : record.record.revoked
            ? "REVOKED"
            : record.record.documentHash === digest
              ? "VALID"
              : "MODIFIED";
        if (!comparison || comparison !== expected)
          fail(503, "CONTRACT_CALL_FAILED");
      }
      return { ...record, block, comparison, document, documentStatus };
    });
  }
  async existing(ids: string[]) {
    return this.snapshot(async (block) => {
      const found = new Set<string>();
      for (const id of ids)
        if ((await this.readRecord(id, block.number)).exists) found.add(id);
      return found;
    });
  }
  async roles(wallet: string) {
    return this.snapshot(async (b) => ({
      issuer: Boolean(
        (await this.call("hasRole", [ISSUER_ROLE, wallet], b.number))[0],
      ),
      admin: Boolean(
        (await this.call("hasRole", [ZeroHash, wallet], b.number))[0],
      ),
      department: String(
        (await this.call("departmentOf", [wallet], b.number))[0],
      ).toLowerCase(),
    }));
  }
  async maxBatch() {
    return this.snapshot(async (b) =>
      integer((await this.call("MAX_BATCH_SIZE", [], b.number))[0]),
    );
  }
  async isEoa(wallet: string) {
    return this.snapshot(
      async (b) =>
        (await this.send("eth_getCode", [wallet, tag(b.number)])) === "0x",
    );
  }
  data(intent: Intent) {
    if (intent.kind === "issueDocument")
      return registryInterface.encodeFunctionData("issueDocument", [
        intent.ids[0],
        intent.digests[0],
        intent.documentType,
        intent.validUntil ?? 0,
        intent.coSigners ?? [],
      ]);
    if (intent.kind === "batchDocument")
      return registryInterface.encodeFunctionData("issueDocumentBatch", [
        intent.ids,
        intent.digests,
        intent.documentType,
        intent.validUntil ?? 0,
      ]);
    if (intent.kind === "approve")
      return registryInterface.encodeFunctionData("approveDocument", [
        intent.ids[0],
      ]);
    if (intent.kind === "setDepartment")
      return registryInterface.encodeFunctionData("setIssuerDepartment", [
        intent.account,
        intent.department,
      ]);
    if (intent.kind === "revoke")
      return registryInterface.encodeFunctionData("revokeCertificate", [
        intent.ids[0],
      ]);
    if (intent.kind === "issue")
      return registryInterface.encodeFunctionData("issueCertificate", [
        intent.ids[0],
        intent.digests[0],
      ]);
    return registryInterface.encodeFunctionData("issueBatch", [
      intent.ids,
      intent.digests,
    ]);
  }
  async prepare(intent: Intent) {
    const data = this.data(intent);
    await this.snapshot(async (b) => {
      try {
        await this.send("eth_call", [
          {
            to: this.config.manifest.contractAddress,
            from: intent.wallet,
            data,
          },
          tag(b.number),
        ]);
      } catch (e) {
        if (e instanceof ApiError && e.code === "CONTRACT_CALL_FAILED")
          throw new ApiError(409, "TRANSACTION_WOULD_REVERT", e.contractError);
        throw e;
      }
    });
    return {
      to: this.config.manifest.contractAddress,
      from: intent.wallet,
      data,
      chainId: this.config.CHAIN_ID,
      value: "0x0",
    };
  }
  private parseLogs(logs: z.infer<typeof rawLog>[]): ChainEvent[] {
    const events: ChainEvent[] = [];
    for (const log of logs) {
      if (!same(log.address, this.config.manifest.contractAddress)) continue;
      if (log.removed) fail(503, "CHAIN_REORG");
      const parsed = registryInterface.parseLog(log);
      if (!parsed) continue;
      const event: ChainEvent = {
        name: parsed.name,
        blockNumber: integer(log.blockNumber),
        blockHash: log.blockHash.toLowerCase(),
        transactionHash: log.transactionHash.toLowerCase(),
        logIndex: integer(log.logIndex),
      };
      if (parsed.name === "CertificateIssued")
        Object.assign(event, {
          id: String(parsed.args[0]).toLowerCase(),
          issuer: String(parsed.args[1]).toLowerCase(),
          digest: String(parsed.args[2]).toLowerCase(),
        });
      if (parsed.name === "CertificateRevoked")
        Object.assign(event, {
          id: String(parsed.args[0]).toLowerCase(),
          issuer: String(parsed.args[1]).toLowerCase(),
          actor: String(parsed.args[2]).toLowerCase(),
        });
      if (parsed.name === "DocumentIssued")
        Object.assign(event, {
          id: String(parsed.args[0]).toLowerCase(),
          documentType: String(parsed.args[1]).toLowerCase(),
          department: String(parsed.args[2]).toLowerCase(),
          validUntil: integer(parsed.args[3]),
        });
      if (parsed.name === "DocumentApproved")
        Object.assign(event, {
          id: String(parsed.args[0]).toLowerCase(),
          department: String(parsed.args[1]).toLowerCase(),
          actor: String(parsed.args[2]).toLowerCase(),
        });
      if (parsed.name === "IssuerDepartmentSet")
        Object.assign(event, {
          account: String(parsed.args[0]).toLowerCase(),
          department: String(parsed.args[1]).toLowerCase(),
          actor: String(parsed.args[2]).toLowerCase(),
        });
      if (["RoleGranted", "RoleRevoked"].includes(parsed.name))
        Object.assign(event, {
          role: String(parsed.args[0]).toLowerCase(),
          account: String(parsed.args[1]).toLowerCase(),
          actor: String(parsed.args[2]).toLowerCase(),
        });
      events.push(event);
    }
    return events;
  }
  async transaction(hash: string, intent: Intent): Promise<TxResult> {
    return this.snapshot(async (head) => {
      const txRaw = await this.send("eth_getTransactionByHash", [hash]);
      const receiptRaw = await this.send("eth_getTransactionReceipt", [hash]);
      if (txRaw === null && receiptRaw === null)
        return {
          transactionHash: hash,
          status: "UNRESOLVED",
          reason: "NOT_FOUND_OR_DROPPED",
        };
      const tx = rawTx.safeParse(txRaw);
      if (!tx.success) fail(503, "RPC_UNAVAILABLE");
      if (
        !same(tx.data.hash, hash) ||
        !same(tx.data.from, intent.wallet) ||
        !same(tx.data.to, this.config.manifest.contractAddress) ||
        !same(tx.data.input, this.data(intent))
      )
        fail(409, "TRANSACTION_MISMATCH");
      if (receiptRaw === null)
        return {
          transactionHash: hash,
          status: tx.data.blockNumber === null ? "PENDING" : "UNRESOLVED",
          reason:
            tx.data.blockNumber === null ? undefined : "RECEIPT_UNAVAILABLE",
        };
      const receipt = rawReceipt.safeParse(receiptRaw);
      if (!receipt.success) fail(503, "RPC_UNAVAILABLE");
      const r = receipt.data;
      if (
        !same(r.transactionHash, hash) ||
        !same(r.from, intent.wallet) ||
        !same(r.to, this.config.manifest.contractAddress)
      )
        fail(409, "TRANSACTION_MISMATCH");
      const blockNumber = integer(r.blockNumber);
      if (
        blockNumber > head.number ||
        (await this.block(blockNumber)).hash !== r.blockHash.toLowerCase()
      )
        fail(503, "CHAIN_REORG");
      const confirmations = head.number - blockNumber + 1;
      const base = {
        transactionHash: hash,
        blockNumber,
        blockHash: r.blockHash.toLowerCase(),
        confirmations,
      };
      if (integer(r.status) === 0) return { ...base, status: "REVERTED" };
      if (integer(r.status) !== 1) fail(503, "RPC_UNAVAILABLE");
      const events = this.parseLogs(r.logs);
      if (intent.kind === "setDepartment" || intent.kind === "approve")
        await this.checkAdministrative(intent, events, head.number, base);
      else
        await this.checkIssuance(intent, events, head.number, base);
      if ((await this.block(blockNumber)).hash !== base.blockHash)
        fail(503, "CHAIN_REORG");
      return {
        ...base,
        status:
          confirmations < this.config.MIN_ISSUANCE_CONFIRMATIONS
            ? "CONFIRMATION_PENDING"
            : "CONFIRMED",
        events,
      };
    });
  }
  /** Department assignment and co-signing approvals: exactly one matching event and state. */
  private async checkAdministrative(
    intent: Intent,
    events: ChainEvent[],
    head: number,
    base: { transactionHash: string; blockNumber: number; blockHash: string },
  ) {
    const name =
      intent.kind === "approve" ? "DocumentApproved" : "IssuerDepartmentSet";
    const relevant = events.filter((e) => e.name === name);
    if (relevant.length !== 1) fail(409, "TRANSACTION_MISMATCH");
    const e = relevant[0]!;
    if (
      e.blockNumber !== base.blockNumber ||
      e.blockHash !== base.blockHash ||
      e.transactionHash !== base.transactionHash ||
      e.actor !== intent.wallet
    )
      fail(409, "TRANSACTION_MISMATCH");
    if (intent.kind === "setDepartment") {
      if (
        e.account !== intent.account?.toLowerCase() ||
        e.department !== intent.department?.toLowerCase()
      )
        fail(409, "TRANSACTION_MISMATCH");
      return;
    }
    const id = intent.ids[0]!;
    const document = await this.readDocument(id, head);
    const approval = document.approvals.find(
      (a) => a.department === e.department,
    );
    if (e.id !== id || !approval || approval.approver !== intent.wallet)
      fail(409, "TRANSACTION_MISMATCH");
  }
  private async checkIssuance(
    intent: Intent,
    events: ChainEvent[],
    head: number,
    base: { transactionHash: string; blockNumber: number; blockHash: string },
  ) {
    const hash = base.transactionHash,
      blockNumber = base.blockNumber;
    const relevant = events.filter(
      (e) =>
        e.name ===
        (intent.kind === "revoke"
          ? "CertificateRevoked"
          : "CertificateIssued"),
    );
    if (relevant.length !== intent.ids.length)
      fail(409, "TRANSACTION_MISMATCH");
    const typed =
      intent.kind === "issueDocument" || intent.kind === "batchDocument";
    const issuedDocs = events.filter((e) => e.name === "DocumentIssued");
    if (issuedDocs.length !== (typed ? intent.ids.length : 0))
      fail(409, "TRANSACTION_MISMATCH");
    for (let i = 0; i < intent.ids.length; i++) {
        const id = intent.ids[i]!;
        const event = relevant[i]!;
        const record = await this.readRecord(id, head);
        if (
          event.id !== id ||
          event.blockNumber !== blockNumber ||
          event.blockHash !== base.blockHash ||
          event.transactionHash !== hash ||
          !record.exists ||
          event.issuer !== record.record.issuer
        )
          fail(409, "TRANSACTION_MISMATCH");
        if (intent.kind === "revoke") {
          if (event.actor !== intent.wallet || !record.record.revoked)
            fail(409, "TRANSACTION_MISMATCH");
        } else if (
          event.issuer !== intent.wallet ||
          event.digest !== intent.digests[i] ||
          record.record.documentHash !== intent.digests[i] ||
          record.record.issuedBlock !== blockNumber
        )
          fail(409, "TRANSACTION_MISMATCH");
        if (typed) {
          const docEvent = issuedDocs[i]!;
          const document = await this.readDocument(id, head);
          const coSigners = (intent.coSigners ?? []).map((c) =>
            c.toLowerCase(),
          );
          if (
            docEvent.id !== id ||
            docEvent.transactionHash !== hash ||
            !document.isDocument ||
            document.documentType !== intent.documentType?.toLowerCase() ||
            docEvent.documentType !== document.documentType ||
            docEvent.department !== document.department ||
            document.validUntil !== (intent.validUntil ?? 0) ||
            document.requiredApprovals !== coSigners.length ||
            document.approvals.map((a) => a.department).join() !==
              coSigners.join()
          )
            fail(409, "TRANSACTION_MISMATCH");
        }
      }
  }
  async events(from: number, to: number) {
    if (to < from || to - from >= 100) fail(400, "INVALID_BLOCK_RANGE");
    try {
      return this.parseLogs(
        z.array(rawLog).parse(
          await this.send("eth_getLogs", [
            {
              address: this.config.manifest.contractAddress,
              fromBlock: tag(from),
              toBlock: tag(to),
            },
          ]),
        ),
      );
    } catch (e) {
      throw chainError(e);
    }
  }
}
