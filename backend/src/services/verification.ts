import type { Config } from "../config/index.js";
import { chainError } from "../errors.js";
import type { Chain, DocumentRead } from "./chain.js";
import {
  departmentName,
  documentTypeName,
  fromBytes32,
} from "./catalog.js";

/** Human-readable document terms; every value here comes from the contract. */
export function describeDocument(d: DocumentRead, checkedAt: number) {
  const type = fromBytes32(d.documentType),
    department = fromBytes32(d.department);
  return {
    documentType: type,
    documentTypeName: documentTypeName(type),
    department,
    departmentName: departmentName(department),
    validUntil: d.validUntil || null,
    expired: d.validUntil !== 0 && checkedAt > d.validUntil,
    requiredApprovals: d.requiredApprovals,
    approvalCount: d.approvalCount,
    approvals: d.approvals.map((a) => {
      const code = fromBytes32(a.department);
      return {
        department: code,
        departmentName: departmentName(code),
        approved: !!a.approver,
        approver: a.approver,
        approvedAt: a.approvedAt || null,
      };
    }),
  };
}
export class VerificationService {
  constructor(
    private config: Config,
    private chain: Chain,
  ) {}
  async verify(id: string, digest?: string) {
    const base = {
      certificateId: id,
      mode: digest ? "pdf" : "id",
      chainId: this.config.CHAIN_ID,
      contractAddress: this.config.manifest.contractAddress,
      deploymentId: this.config.manifest.deploymentId,
    };
    try {
      const s = await this.chain.inspect(id, digest);
      const context = {
        ...base,
        checkedBlock: {
          number: s.block.number,
          hash: s.block.hash,
          timestamp: s.block.timestamp,
        },
      };
      if (!s.exists)
        return {
          ...context,
          status: "UNKNOWN",
          documentMatch: null,
          confirmations: 0,
        };
      const confirmations = s.block.number - s.record.issuedBlock + 1;
      if (confirmations < 1)
        return {
          ...context,
          status: "UNAVAILABLE",
          reason: "CONTRACT_CALL_FAILED",
          documentMatch: null,
        };
      const documentMatch = digest ? s.record.documentHash === digest : null;
      const document = s.document?.isDocument
        ? describeDocument(s.document, s.block.timestamp)
        : null;
      const result = {
        ...context,
        record: s.record,
        documentMatch,
        confirmations,
        document,
      };
      if (s.record.revoked) return { ...result, status: "REVOKED" };
      if (confirmations < this.config.MIN_ISSUANCE_CONFIRMATIONS)
        return {
          ...result,
          status: "UNAVAILABLE",
          reason: "CONFIRMATION_PENDING",
          transactionStatus: "CONFIRMATION_PENDING",
        };
      if (documentMatch === false) return { ...result, status: "MODIFIED" };
      // Documents add expiry and co-signing, as evaluated by the contract at the checked block.
      if (document && s.documentStatus === "EXPIRED")
        return { ...result, status: "EXPIRED" };
      if (document && s.documentStatus === "PENDING_APPROVAL")
        return { ...result, status: "PENDING_APPROVAL" };
      return { ...result, status: "VALID" };
    } catch (error) {
      return {
        ...base,
        status: "UNAVAILABLE",
        reason: chainError(error).code,
        documentMatch: null,
      };
    }
  }
}
