// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @notice Immutable certificate commitments with irreversible revocation, extended for
/// college-internal documents: each issuer wallet belongs to a department, documents carry a
/// type and an optional validity period, and a document may require co-signatures from other
/// departments (e.g. a No Dues certificate approved by Library, Hostel and Accounts).
/// @dev IDs must be random/non-personal. documentHash is the exact 32-byte SHA-256
/// digest of the final PDF, ABI encoded directly as bytes32 (not hashed hex text).
/// This contract cannot determine whether a supplied digest came from a PDF.
contract CertificateRegistry is AccessControlDefaultAdminRules {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// @notice Candidate cap, validated for local development by the gas suite.
    /// @dev Reassess against the target network before any public deployment.
    uint256 public constant MAX_BATCH_SIZE = 50;

    struct Certificate {
        bytes32 documentHash;
        address issuer;
        uint64 issuedAt;
        uint64 issuedBlock;
        uint64 revokedAt;
        bool revoked;
    }

    /// @dev These are mined-state results, not confirmation or RPC availability results.
    enum VerificationStatus {
        Unknown,
        Valid,
        Modified,
        Revoked
    }

    mapping(bytes32 certificateId => Certificate) private _certificates;

    /// @notice Upper bound on departments that must co-sign one document.
    uint256 public constant MAX_CO_SIGNERS = 8;

    struct DocumentTerms {
        bytes32 documentType;
        bytes32 department;
        uint64 validUntil;
        uint8 requiredApprovals;
        uint8 approvalCount;
    }

    struct Approval {
        bytes32 department;
        address approver;
        uint64 approvedAt;
    }

    /// @dev Documents add Expired and PendingApproval to the certificate verdicts.
    enum DocumentStatus {
        Unknown,
        Valid,
        Modified,
        Revoked,
        Expired,
        PendingApproval
    }

    mapping(address account => bytes32 department) private _departments;
    mapping(bytes32 certificateId => DocumentTerms) private _terms;
    mapping(bytes32 certificateId => bytes32[]) private _coSigners;
    mapping(bytes32 certificateId => mapping(bytes32 department => Approval)) private _approvals;

    error ZeroCertificateId();
    error ZeroDocumentHash();
    error ZeroIssuerAddress();
    error CertificateAlreadyExists(bytes32 certificateId);
    error CertificateNotFound(bytes32 certificateId);
    error CertificateAlreadyRevoked(bytes32 certificateId);
    error NotCertificateAuthority(bytes32 certificateId, address caller);
    error InvalidBatchLength();
    error BatchTooLarge(uint256 supplied, uint256 maximum);
    error ZeroAccount();
    error DepartmentNotAssigned(address account);
    error ZeroDocumentType();
    error InvalidValidity(uint64 validUntil);
    error TooManyCoSigners(uint256 supplied, uint256 maximum);
    error InvalidCoSigner(bytes32 department);
    error NotADocument(bytes32 certificateId);
    error ApprovalNotRequired(bytes32 certificateId, bytes32 department);
    error AlreadyApproved(bytes32 certificateId, bytes32 department);

    event CertificateIssued(
        bytes32 indexed certificateId, address indexed issuer, bytes32 documentHash, uint64 issuedAt
    );
    event CertificateRevoked(
        bytes32 indexed certificateId, address indexed issuer, address indexed revokedBy, uint64 revokedAt
    );

    event IssuerDepartmentSet(address indexed account, bytes32 indexed department, address indexed admin);
    event DocumentIssued(
        bytes32 indexed certificateId,
        bytes32 indexed documentType,
        bytes32 indexed department,
        uint64 validUntil,
        bytes32[] coSigners
    );
    event DocumentApproved(
        bytes32 indexed certificateId, bytes32 indexed department, address indexed approver, uint64 approvedAt
    );

    /// @dev The inherited constructor rejects address(0). No issuer is granted implicitly.
    constructor(address initialAdmin, uint48 adminTransferDelay)
        AccessControlDefaultAdminRules(adminTransferDelay, initialAdmin)
    {}

    /// @notice Use the inherited admin rules, adding only a zero-issuer guard.
    function grantRole(bytes32 role, address account) public override onlyRole(getRoleAdmin(role)) {
        if (role == ISSUER_ROLE && account == address(0)) revert ZeroIssuerAddress();
        super.grantRole(role, account);
    }

    function issueCertificate(bytes32 id, bytes32 documentHash) external onlyRole(ISSUER_ROLE) {
        _issue(id, documentHash);
    }

    /// @notice All records and events revert if any member is invalid or already exists.
    function issueBatch(bytes32[] calldata ids, bytes32[] calldata documentHashes)
        external
        onlyRole(ISSUER_ROLE)
    {
        uint256 count = ids.length;
        if (count == 0 || count != documentHashes.length) revert InvalidBatchLength();
        if (count > MAX_BATCH_SIZE) revert BatchTooLarge(count, MAX_BATCH_SIZE);
        for (uint256 i; i < count; ++i) {
            _issue(ids[i], documentHashes[i]);
        }
    }

    /// @notice Only the active original issuer may revoke; the default admin has no revocation power
    /// by virtue of that role. Nobody can restore a record.
    function revokeCertificate(bytes32 id) external {
        Certificate storage certificate = _certificates[id];
        if (certificate.issuer == address(0)) revert CertificateNotFound(id);
        if (!hasRole(ISSUER_ROLE, msg.sender) || certificate.issuer != msg.sender) {
            revert NotCertificateAuthority(id, msg.sender);
        }
        if (certificate.revoked) revert CertificateAlreadyRevoked(id);

        certificate.revoked = true;
        certificate.revokedAt = SafeCast.toUint64(block.timestamp);
        emit CertificateRevoked(id, certificate.issuer, msg.sender, certificate.revokedAt);
    }

    /// @notice Public ID lookup. A zero/unused ID is absent, not a call failure.
    /// @dev Revoking an issuer role does not change any historical certificate.
    function getCertificate(bytes32 id) external view returns (bool exists, Certificate memory record) {
        record = _certificates[id];
        exists = record.issuer != address(0);
    }

    /// @notice Compare a supplied digest with mined state; revocation takes precedence over mismatch.
    /// @dev No PDF or student data is supplied. Even a zero candidate digest is simply a mismatch
    /// for an existing unrevoked record. RPC errors/confirmation policy belong to the caller.
    function verifyCertificate(bytes32 id, bytes32 candidateDigest)
        external
        view
        returns (VerificationStatus)
    {
        Certificate storage certificate = _certificates[id];
        if (certificate.issuer == address(0)) return VerificationStatus.Unknown;
        if (certificate.revoked) return VerificationStatus.Revoked;
        if (certificate.documentHash != candidateDigest) return VerificationStatus.Modified;
        return VerificationStatus.Valid;
    }

    // ------------------------------------------------------------------------------------
    // College documents
    // ------------------------------------------------------------------------------------

    /// @notice Assign (or clear, with zero) the department an issuer wallet signs for.
    function setIssuerDepartment(address account, bytes32 department) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (account == address(0)) revert ZeroAccount();
        _departments[account] = department;
        emit IssuerDepartmentSet(account, department, msg.sender);
    }

    function departmentOf(address account) external view returns (bytes32) {
        return _departments[account];
    }

    /// @notice Issue a typed document on behalf of the caller's department.
    /// @param validUntil Unix time after which the document is Expired; 0 means it never expires.
    /// @param coSigners Other departments whose approval is required before it is Valid.
    function issueDocument(
        bytes32 id,
        bytes32 documentHash,
        bytes32 documentType,
        uint64 validUntil,
        bytes32[] calldata coSigners
    ) external onlyRole(ISSUER_ROLE) {
        bytes32 department = _requireDepartment(msg.sender);
        _issue(id, documentHash);
        _recordTerms(id, documentType, department, validUntil, coSigners);
    }

    /// @notice Issue many documents of one type (e.g. a semester's results) without co-signers.
    function issueDocumentBatch(
        bytes32[] calldata ids,
        bytes32[] calldata documentHashes,
        bytes32 documentType,
        uint64 validUntil
    ) external onlyRole(ISSUER_ROLE) {
        uint256 count = ids.length;
        if (count == 0 || count != documentHashes.length) revert InvalidBatchLength();
        if (count > MAX_BATCH_SIZE) revert BatchTooLarge(count, MAX_BATCH_SIZE);
        bytes32 department = _requireDepartment(msg.sender);
        bytes32[] memory none = new bytes32[](0);
        for (uint256 i; i < count; ++i) {
            _issue(ids[i], documentHashes[i]);
            _recordTerms(ids[i], documentType, department, validUntil, none);
        }
    }

    /// @notice A required co-signing department records its approval. Approvals are permanent.
    function approveDocument(bytes32 id) external onlyRole(ISSUER_ROLE) {
        Certificate storage certificate = _certificates[id];
        if (certificate.issuer == address(0)) revert CertificateNotFound(id);
        DocumentTerms storage terms = _terms[id];
        if (terms.documentType == bytes32(0)) revert NotADocument(id);
        if (certificate.revoked) revert CertificateAlreadyRevoked(id);
        bytes32 department = _requireDepartment(msg.sender);
        if (!_isCoSigner(id, department)) revert ApprovalNotRequired(id, department);
        if (_approvals[id][department].approver != address(0)) revert AlreadyApproved(id, department);

        uint64 approvedAt = SafeCast.toUint64(block.timestamp);
        _approvals[id][department] = Approval({department: department, approver: msg.sender, approvedAt: approvedAt});
        terms.approvalCount += 1;
        emit DocumentApproved(id, department, msg.sender, approvedAt);
    }

    /// @notice Document terms and per-department approvals. Plain certificates return isDocument=false.
    function getDocument(bytes32 id)
        external
        view
        returns (bool isDocument, DocumentTerms memory terms, Approval[] memory approvals)
    {
        terms = _terms[id];
        isDocument = terms.documentType != bytes32(0);
        bytes32[] storage required = _coSigners[id];
        approvals = new Approval[](required.length);
        for (uint256 i; i < required.length; ++i) {
            Approval memory a = _approvals[id][required[i]];
            a.department = required[i];
            approvals[i] = a;
        }
    }

    /// @notice Precedence: Unknown, Revoked, Modified, Expired, PendingApproval, Valid.
    function verifyDocument(bytes32 id, bytes32 candidateDigest) external view returns (DocumentStatus) {
        Certificate storage certificate = _certificates[id];
        if (certificate.issuer == address(0)) return DocumentStatus.Unknown;
        if (certificate.revoked) return DocumentStatus.Revoked;
        if (certificate.documentHash != candidateDigest) return DocumentStatus.Modified;
        DocumentTerms storage terms = _terms[id];
        if (terms.validUntil != 0 && block.timestamp > terms.validUntil) return DocumentStatus.Expired;
        if (terms.approvalCount < terms.requiredApprovals) return DocumentStatus.PendingApproval;
        return DocumentStatus.Valid;
    }

    function _requireDepartment(address account) private view returns (bytes32 department) {
        department = _departments[account];
        if (department == bytes32(0)) revert DepartmentNotAssigned(account);
    }

    function _isCoSigner(bytes32 id, bytes32 department) private view returns (bool) {
        bytes32[] storage required = _coSigners[id];
        for (uint256 i; i < required.length; ++i) {
            if (required[i] == department) return true;
        }
        return false;
    }

    function _recordTerms(
        bytes32 id,
        bytes32 documentType,
        bytes32 department,
        uint64 validUntil,
        bytes32[] memory coSigners
    ) private {
        if (documentType == bytes32(0)) revert ZeroDocumentType();
        if (validUntil != 0 && validUntil <= block.timestamp) revert InvalidValidity(validUntil);
        uint256 count = coSigners.length;
        if (count > MAX_CO_SIGNERS) revert TooManyCoSigners(count, MAX_CO_SIGNERS);
        for (uint256 i; i < count; ++i) {
            bytes32 d = coSigners[i];
            if (d == bytes32(0) || d == department) revert InvalidCoSigner(d);
            for (uint256 j; j < i; ++j) {
                if (coSigners[j] == d) revert InvalidCoSigner(d);
            }
            _coSigners[id].push(d);
        }
        _terms[id] = DocumentTerms({
            documentType: documentType,
            department: department,
            validUntil: validUntil,
            // casting to 'uint8' is safe because count <= MAX_CO_SIGNERS (8), checked above
            // forge-lint: disable-next-line(unsafe-typecast)
            requiredApprovals: uint8(count),
            approvalCount: 0
        });
        emit DocumentIssued(id, documentType, department, validUntil, coSigners);
    }

    function _issue(bytes32 id, bytes32 documentHash) private {
        if (id == bytes32(0)) revert ZeroCertificateId();
        if (documentHash == bytes32(0)) revert ZeroDocumentHash();
        if (_certificates[id].issuer != address(0)) revert CertificateAlreadyExists(id);

        uint64 issuedAt = SafeCast.toUint64(block.timestamp);
        _certificates[id] = Certificate({
            documentHash: documentHash,
            issuer: msg.sender,
            issuedAt: issuedAt,
            issuedBlock: SafeCast.toUint64(block.number),
            revokedAt: 0,
            revoked: false
        });
        emit CertificateIssued(id, msg.sender, documentHash, issuedAt);
    }
}
