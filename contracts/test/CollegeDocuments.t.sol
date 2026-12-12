// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {CertificateRegistry} from "../src/CertificateRegistry.sol";

/// @notice Departments, typed documents with validity, and multi-department co-signing.
contract CollegeDocumentsTest is Test {
    CertificateRegistry internal registry;
    address internal admin = makeAddr("admin");
    address internal examCell = makeAddr("examCell");
    address internal academic = makeAddr("academic");
    address internal librarian = makeAddr("library");
    address internal hostel = makeAddr("hostel");
    address internal outsider = makeAddr("outsider");
    address internal noDepartment = makeAddr("noDepartment");

    bytes32 internal constant ROLE = keccak256("ISSUER_ROLE");
    bytes32 internal constant EXAM_CELL = "EXAM_CELL";
    bytes32 internal constant ACADEMIC = "ACADEMIC";
    bytes32 internal constant LIBRARY = "LIBRARY";
    bytes32 internal constant HOSTEL = "HOSTEL";
    bytes32 internal constant BONAFIDE = "BONAFIDE";
    bytes32 internal constant NO_DUES = "NO_DUES";
    bytes32 internal constant RESULT = "SEMESTER_RESULT";
    bytes32 internal constant ID = bytes32(uint256(1));
    bytes32 internal constant HASH = 0xc383f79d7a70a4239162abd9aae19195f792f4b2ca6704a4788cb95d1fb136cd;
    bytes32 internal constant OTHER_HASH = bytes32(uint256(0xbeef));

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

    function setUp() public {
        vm.warp(1000);
        vm.roll(10);
        registry = new CertificateRegistry(admin, 60);
        vm.startPrank(admin);
        address[5] memory issuers = [examCell, academic, librarian, hostel, noDepartment];
        for (uint256 i; i < issuers.length; ++i) {
            registry.grantRole(ROLE, issuers[i]);
        }
        registry.setIssuerDepartment(examCell, EXAM_CELL);
        registry.setIssuerDepartment(academic, ACADEMIC);
        registry.setIssuerDepartment(librarian, LIBRARY);
        registry.setIssuerDepartment(hostel, HOSTEL);
        vm.stopPrank();
    }

    function _none() internal pure returns (bytes32[] memory) {
        return new bytes32[](0);
    }

    function _noDuesSigners() internal pure returns (bytes32[] memory s) {
        s = new bytes32[](2);
        s[0] = LIBRARY;
        s[1] = HOSTEL;
    }

    function _issueNoDues() internal {
        vm.prank(academic);
        registry.issueDocument(ID, HASH, NO_DUES, 0, _noDuesSigners());
    }

    function test_AdminAssignsDepartmentAndEmits() public {
        vm.expectEmit(true, true, true, true);
        emit IssuerDepartmentSet(outsider, LIBRARY, admin);
        vm.prank(admin);
        registry.setIssuerDepartment(outsider, LIBRARY);
        assertEq(registry.departmentOf(outsider), LIBRARY);
    }

    function test_OnlyAdminAssignsDepartments() public {
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, examCell, bytes32(0))
        );
        vm.prank(examCell);
        registry.setIssuerDepartment(examCell, ACADEMIC);
        vm.expectRevert(CertificateRegistry.ZeroAccount.selector);
        vm.prank(admin);
        registry.setIssuerDepartment(address(0), ACADEMIC);
    }

    function test_IssueDocumentRecordsTermsAndEvents() public {
        uint64 validUntil = 1000 + 180 days;
        vm.expectEmit(true, true, true, true);
        emit DocumentIssued(ID, BONAFIDE, EXAM_CELL, validUntil, _none());
        vm.prank(examCell);
        registry.issueDocument(ID, HASH, BONAFIDE, validUntil, _none());

        (bool isDocument, CertificateRegistry.DocumentTerms memory terms, CertificateRegistry.Approval[] memory a) =
            registry.getDocument(ID);
        assertTrue(isDocument);
        assertEq(terms.documentType, BONAFIDE);
        assertEq(terms.department, EXAM_CELL);
        assertEq(terms.validUntil, validUntil);
        assertEq(terms.requiredApprovals, 0);
        assertEq(a.length, 0);
        (bool exists, CertificateRegistry.Certificate memory record) = registry.getCertificate(ID);
        assertTrue(exists);
        assertEq(record.issuer, examCell);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Valid));
        // The original certificate view still works for documents.
        assertEq(uint8(registry.verifyCertificate(ID, HASH)), uint8(CertificateRegistry.VerificationStatus.Valid));
    }

    function test_IssueDocumentRequiresRoleAndDepartment() public {
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, outsider, ROLE)
        );
        vm.prank(outsider);
        registry.issueDocument(ID, HASH, BONAFIDE, 0, _none());

        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.DepartmentNotAssigned.selector, noDepartment));
        vm.prank(noDepartment);
        registry.issueDocument(ID, HASH, BONAFIDE, 0, _none());
    }

    function test_IssueDocumentValidatesInputs() public {
        vm.startPrank(examCell);
        vm.expectRevert(CertificateRegistry.ZeroDocumentType.selector);
        registry.issueDocument(ID, HASH, bytes32(0), 0, _none());
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.InvalidValidity.selector, uint64(1000)));
        registry.issueDocument(ID, HASH, BONAFIDE, 1000, _none());

        bytes32[] memory self = new bytes32[](1);
        self[0] = EXAM_CELL;
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.InvalidCoSigner.selector, EXAM_CELL));
        registry.issueDocument(ID, HASH, NO_DUES, 0, self);

        bytes32[] memory dup = new bytes32[](2);
        dup[0] = LIBRARY;
        dup[1] = LIBRARY;
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.InvalidCoSigner.selector, LIBRARY));
        registry.issueDocument(ID, HASH, NO_DUES, 0, dup);

        bytes32[] memory zero = new bytes32[](1);
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.InvalidCoSigner.selector, bytes32(0)));
        registry.issueDocument(ID, HASH, NO_DUES, 0, zero);

        bytes32[] memory many = new bytes32[](9);
        for (uint256 i; i < 9; ++i) {
            many[i] = bytes32(i + 1);
        }
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.TooManyCoSigners.selector, 9, 8));
        registry.issueDocument(ID, HASH, NO_DUES, 0, many);
        vm.stopPrank();
        (bool exists,) = registry.getCertificate(ID);
        assertFalse(exists, "failed issuance must leave no record");
    }

    function test_DocumentExpires() public {
        vm.prank(examCell);
        registry.issueDocument(ID, HASH, BONAFIDE, 2000, _none());
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Valid));
        vm.warp(2000);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Valid));
        vm.warp(2001);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Expired));
        // A tampered file is reported as Modified even after expiry.
        assertEq(uint8(registry.verifyDocument(ID, OTHER_HASH)), uint8(CertificateRegistry.DocumentStatus.Modified));
    }

    function test_NoDuesNeedsEveryCoSigner() public {
        _issueNoDues();
        assertEq(
            uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.PendingApproval)
        );

        vm.warp(1100);
        vm.expectEmit(true, true, true, true);
        emit DocumentApproved(ID, LIBRARY, librarian, 1100);
        vm.prank(librarian);
        registry.approveDocument(ID);
        assertEq(
            uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.PendingApproval)
        );

        vm.prank(hostel);
        registry.approveDocument(ID);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Valid));

        (, CertificateRegistry.DocumentTerms memory terms, CertificateRegistry.Approval[] memory a) =
            registry.getDocument(ID);
        assertEq(terms.requiredApprovals, 2);
        assertEq(terms.approvalCount, 2);
        assertEq(a.length, 2);
        assertEq(a[0].department, LIBRARY);
        assertEq(a[0].approver, librarian);
        assertEq(a[0].approvedAt, 1100);
        assertEq(a[1].department, HOSTEL);
        assertEq(a[1].approver, hostel);
    }

    function test_ApprovalRules() public {
        _issueNoDues();
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.ApprovalNotRequired.selector, ID, EXAM_CELL));
        vm.prank(examCell);
        registry.approveDocument(ID);

        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.ApprovalNotRequired.selector, ID, ACADEMIC));
        vm.prank(academic);
        registry.approveDocument(ID);

        vm.prank(librarian);
        registry.approveDocument(ID);
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.AlreadyApproved.selector, ID, LIBRARY));
        vm.prank(librarian);
        registry.approveDocument(ID);

        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.DepartmentNotAssigned.selector, noDepartment));
        vm.prank(noDepartment);
        registry.approveDocument(ID);

        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, outsider, ROLE)
        );
        vm.prank(outsider);
        registry.approveDocument(ID);

        bytes32 missing = bytes32(uint256(99));
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.CertificateNotFound.selector, missing));
        vm.prank(librarian);
        registry.approveDocument(missing);
    }

    function test_PlainCertificatesCannotBeApprovedAndReportNoTerms() public {
        vm.prank(examCell);
        registry.issueCertificate(ID, HASH);
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.NotADocument.selector, ID));
        vm.prank(librarian);
        registry.approveDocument(ID);
        (bool isDocument,,) = registry.getDocument(ID);
        assertFalse(isDocument);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Valid));
    }

    function test_RevokedDocumentCannotBeApprovedAndRevocationWins() public {
        _issueNoDues();
        vm.prank(academic);
        registry.revokeCertificate(ID);
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.CertificateAlreadyRevoked.selector, ID));
        vm.prank(librarian);
        registry.approveDocument(ID);
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(CertificateRegistry.DocumentStatus.Revoked));
    }

    function test_DepartmentChangeDoesNotRewriteIssuedDocuments() public {
        vm.prank(examCell);
        registry.issueDocument(ID, HASH, BONAFIDE, 0, _none());
        vm.prank(admin);
        registry.setIssuerDepartment(examCell, ACADEMIC);
        (, CertificateRegistry.DocumentTerms memory terms,) = registry.getDocument(ID);
        assertEq(terms.department, EXAM_CELL);
    }

    function test_BatchIssuesTypedDocumentsAtomically() public {
        bytes32[] memory ids = new bytes32[](3);
        bytes32[] memory hashes = new bytes32[](3);
        for (uint256 i; i < 3; ++i) {
            ids[i] = bytes32(i + 10);
            hashes[i] = bytes32(i + 100);
        }
        vm.prank(examCell);
        registry.issueDocumentBatch(ids, hashes, RESULT, 0);
        for (uint256 i; i < 3; ++i) {
            (bool isDocument, CertificateRegistry.DocumentTerms memory terms,) = registry.getDocument(ids[i]);
            assertTrue(isDocument);
            assertEq(terms.documentType, RESULT);
            assertEq(terms.department, EXAM_CELL);
            assertEq(uint8(registry.verifyDocument(ids[i], hashes[i])), uint8(CertificateRegistry.DocumentStatus.Valid));
        }

        // One duplicate reverts the whole batch.
        bytes32[] memory again = new bytes32[](2);
        bytes32[] memory againHashes = new bytes32[](2);
        again[0] = bytes32(uint256(50));
        again[1] = ids[0];
        againHashes[0] = HASH;
        againHashes[1] = HASH;
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.CertificateAlreadyExists.selector, ids[0]));
        vm.prank(examCell);
        registry.issueDocumentBatch(again, againHashes, RESULT, 0);
        (bool exists,) = registry.getCertificate(again[0]);
        assertFalse(exists);
    }

    function test_BatchValidatesLengthAndDepartment() public {
        bytes32[] memory ids = new bytes32[](0);
        vm.expectRevert(CertificateRegistry.InvalidBatchLength.selector);
        vm.prank(examCell);
        registry.issueDocumentBatch(ids, ids, RESULT, 0);

        bytes32[] memory big = new bytes32[](51);
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.BatchTooLarge.selector, 51, 50));
        vm.prank(examCell);
        registry.issueDocumentBatch(big, big, RESULT, 0);

        bytes32[] memory one = new bytes32[](1);
        one[0] = ID;
        bytes32[] memory h = new bytes32[](1);
        h[0] = HASH;
        vm.expectRevert(abi.encodeWithSelector(CertificateRegistry.DepartmentNotAssigned.selector, noDepartment));
        vm.prank(noDepartment);
        registry.issueDocumentBatch(one, h, RESULT, 0);
    }

    function testFuzz_ExpiryBoundary(uint64 validUntil, uint64 checkAt) public {
        validUntil = uint64(bound(validUntil, 1001, type(uint32).max));
        checkAt = uint64(bound(checkAt, 1001, type(uint32).max));
        vm.prank(examCell);
        registry.issueDocument(ID, HASH, BONAFIDE, validUntil, _none());
        vm.warp(checkAt);
        CertificateRegistry.DocumentStatus expected =
            checkAt > validUntil ? CertificateRegistry.DocumentStatus.Expired : CertificateRegistry.DocumentStatus.Valid;
        assertEq(uint8(registry.verifyDocument(ID, HASH)), uint8(expected));
    }
}
