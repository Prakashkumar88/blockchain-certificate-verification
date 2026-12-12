// College documents: wallet calldata guard for the new contract functions, the Student Portal
// sign-in/request flow, the Department Desk, results CSV parsing and the Verify page document panel.
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { encodeBytes32String } from 'ethers';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import StudentPortal from './pages/StudentPortal';
import DepartmentDesk from './pages/DepartmentDesk';
import { parseResultsCsv } from './lib/college';
import Verify from './pages/Verify';
import * as WalletModule from './contexts/WalletContext';
import * as AuthModule from './contexts/AuthContext';
import { api, type Catalog, type DocumentRequestView } from './services/api';
import { registryInterface, submitPreparedTransaction, type CertificateIntent } from './services/preparedTransaction';

vi.mock('./services/api', async (original) => ({
  ...(await original<typeof import('./services/api')>()),
  api: {
    auth: { getSession: vi.fn() },
    catalog: vi.fn(),
    certificates: { verify: vi.fn(), verifyPdf: vi.fn() },
    student: {
      requestCode: vi.fn(), verifyCode: vi.fn(), logout: vi.fn(), profile: vi.fn(), saveProfile: vi.fn(),
      requests: vi.fn(), createRequest: vi.fn(), pdf: vi.fn(), notifications: vi.fn(), markRead: vi.fn(),
    },
    department: {
      me: vi.fn(), requests: vi.fn(), approvals: vi.fn(), pdf: vi.fn(), prepareDocument: vi.fn(), reject: vi.fn(),
      issuePrepare: vi.fn(), issueTransaction: vi.fn(), batchPrepare: vi.fn(), batchTransaction: vi.fn(),
      approvalPrepare: vi.fn(), approvalTransaction: vi.fn(), importResults: vi.fn(),
    },
    admin: { getIssuers: vi.fn() },
    departmentsAdmin: { prepare: vi.fn(), transaction: vi.fn() },
  },
}));

const user = '0x1111111111111111111111111111111111111111';
const contract = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const csrf = 'a'.repeat(64);
const catalog: Catalog = {
  studentEmailDomain: 'iiitl.ac.in',
  departments: [
    { code: 'EXAM_CELL', name: 'Examination Cell' }, { code: 'ACCOUNTS', name: 'Accounts (Fee Section)' },
    { code: 'ACADEMIC', name: 'Academic Section' }, { code: 'LIBRARY', name: 'Central Library' }, { code: 'HOSTEL', name: 'Hostel Office' },
  ],
  documentTypes: [
    { code: 'BONAFIDE', name: 'Bonafide Certificate', description: 'Proof of enrolment', department: 'EXAM_CELL', validityDays: 180, coSigners: [], batch: false,
      fields: [{ name: 'academicYear', label: 'Academic year', by: 'department' as const, required: true, max: 20 }] },
    { code: 'FEE_RECEIPT', name: 'Fee Receipt (Attested)', description: 'Fees', department: 'ACCOUNTS', validityDays: 0, coSigners: [], batch: false,
      fields: [{ name: 'semester', label: 'Semester', by: 'student' as const, required: true, max: 10 }] },
  ],
};
const request = (over: Partial<DocumentRequestView> = {}): DocumentRequestView => ({
  key: '0x' + '0a'.repeat(32), documentType: 'BONAFIDE', documentTypeName: 'Bonafide Certificate', department: 'EXAM_CELL',
  departmentName: 'Examination Cell', coSigners: [], studentEmail: 'lcs2023056@iiitl.ac.in', studentName: 'Asha Verma',
  rollNumber: 'LCS2023056', programme: 'B.Tech CSE', batch: '2023-27', purpose: 'Education loan', fields: {}, source: 'student',
  status: 'SUBMITTED', createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z', issueDate: null, validUntil: null,
  certificateId: null, documentHash: null, transactionHash: null, issuedAt: null, completedAt: null, rejectionReason: null,
  history: [{ at: '2026-12-10T10:00:00Z', status: 'SUBMITTED', by: 'lcs2023056@iiitl.ac.in' }], ...over,
});

function wallet(authenticated = true) {
  vi.spyOn(WalletModule, 'useWallet').mockReturnValue({
    provider: { send: vi.fn((m: string) => Promise.resolve(m === 'eth_accounts' ? [user] : '0x7a69')) } as never,
    signer: { getAddress: vi.fn().mockResolvedValue(user), sendTransaction: vi.fn() } as never,
    address: user, chainId: 31337, revision: 1,
    getSnapshot: () => ({ address: user, chainId: 31337, revision: 1 }),
    isCorrectNetwork: true, connect: vi.fn(), switchNetwork: vi.fn(), error: null,
  });
  vi.spyOn(AuthModule, 'useAuth').mockReturnValue({
    wallet: authenticated ? user : null, isAuthenticated: authenticated, isLoading: false, login: vi.fn(), logout: vi.fn(), error: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  import.meta.env.VITE_CONTRACT_ADDRESS = contract;
  import.meta.env.VITE_NETWORK_CHAIN_ID = '31337';
  vi.mocked(api.catalog).mockResolvedValue(catalog);
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe('wallet guard for college document transactions', () => {
  const id = '0x' + 'aa'.repeat(32), digest = '0x' + 'cc'.repeat(32);
  const send = (intent: Parameters<typeof submitPreparedTransaction>[0]['intent'], data: string) => {
    const signer = { getAddress: vi.fn().mockResolvedValue(user), sendTransaction: vi.fn().mockResolvedValue({ hash: '0x1' }) };
    const provider = { send: vi.fn((m: string) => Promise.resolve(m === 'eth_accounts' ? [user] : '0x7a69')) };
    return {
      signer,
      result: submitPreparedTransaction({
        intent, provider: provider as never, signer: signer as never,
        getSnapshot: () => ({ address: user, chainId: 31337, revision: 1 }),
        prepare: async () => ({ transaction: { to: contract, from: user, chainId: 31337, data, value: '0x0' } }),
      }),
    };
  };

  it('encodes issueDocument with bytes32 codes and co-signers, and signs only matching calldata', async () => {
    const expected = registryInterface.encodeFunctionData('issueDocument', [
      id, digest, encodeBytes32String('NO_DUES'), 1790000000, ['LIBRARY', 'HOSTEL'].map(encodeBytes32String),
    ]);
    const intent = { kind: 'issueDocument' as const, ids: [id], digests: [digest], documentType: 'NO_DUES', validUntil: 1790000000, coSigners: ['LIBRARY', 'HOSTEL'] };
    const ok = send(intent, expected);
    await ok.result;
    expect(ok.signer.sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ data: expected }));

    // A backend that drops a co-signer (or changes validity) is refused.
    const tampered = registryInterface.encodeFunctionData('issueDocument', [
      id, digest, encodeBytes32String('NO_DUES'), 1790000000, [encodeBytes32String('LIBRARY')],
    ]);
    const bad = send(intent, tampered);
    await expect(bad.result).rejects.toThrow('does not match');
    expect(bad.signer.sendTransaction).not.toHaveBeenCalled();
  });

  it('encodes approvals, batches and department assignment', async () => {
    const cases: [CertificateIntent, string][] = [
      [{ kind: 'approve' as const, ids: [id] }, registryInterface.encodeFunctionData('approveDocument', [id])],
      [{ kind: 'batchDocument' as const, ids: [id, '0x' + 'bb'.repeat(32)], digests: [digest, digest], documentType: 'SEMESTER_RESULT', validUntil: 0 },
        registryInterface.encodeFunctionData('issueDocumentBatch', [[id, '0x' + 'bb'.repeat(32)], [digest, digest], encodeBytes32String('SEMESTER_RESULT'), 0])],
      [{ kind: 'setDepartment' as const, account: user, department: 'LIBRARY' },
        registryInterface.encodeFunctionData('setIssuerDepartment', [user, encodeBytes32String('LIBRARY')])],
    ];
    for (const [intent, data] of cases) {
      const r = send(intent, data);
      await r.result;
      expect(r.signer.sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ data }));
    }
    await expect(send({ kind: 'setDepartment', account: user, department: 'lower case' }, '0x').result).rejects.toThrow('Invalid department');
  });
});

describe('Student Portal', () => {
  it('signs in with an emailed code, saves the profile and submits a request', async () => {
    vi.mocked(api.auth.getSession).mockResolvedValue({ wallet: null, studentEmail: null, expiresAt: '2099-01-01T00:00:00Z', csrfToken: csrf });
    vi.mocked(api.student.requestCode).mockResolvedValue({ expiresAt: '2099-01-01T00:00:00Z', devCode: '123456' });
    vi.mocked(api.student.verifyCode).mockResolvedValue({ wallet: null, studentEmail: 'lcs2023056@iiitl.ac.in', expiresAt: '2099-01-01T00:00:00Z', csrfToken: csrf });
    vi.mocked(api.student.profile)
      .mockResolvedValueOnce({ email: 'lcs2023056@iiitl.ac.in', profile: null })
      .mockResolvedValue({ email: 'lcs2023056@iiitl.ac.in', profile: { name: 'Asha Verma', rollNumber: 'LCS2023056', programme: 'B.Tech', batch: '2023-27' } });
    vi.mocked(api.student.saveProfile).mockImplementation(async (p) => ({ email: 'x', profile: p }));
    vi.mocked(api.student.requests).mockResolvedValue({ requests: [] });
    vi.mocked(api.student.notifications).mockResolvedValue({ notifications: [], unread: 0 });
    vi.mocked(api.student.createRequest).mockResolvedValue(request({ documentType: 'FEE_RECEIPT', departmentName: 'Accounts (Fee Section)' }));
    const sessionChanged = vi.fn();
    window.addEventListener('certiverify:session-changed', sessionChanged);

    render(<MemoryRouter><StudentPortal /></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText('College email'), { target: { value: 'lcs2023056@iiitl.ac.in' } });
    fireEvent.click(screen.getByText('Send code'));
    expect(await screen.findByText('123456')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByText('Verify & sign in'));
    await waitFor(() => expect(api.student.verifyCode).toHaveBeenCalledWith('lcs2023056@iiitl.ac.in', '123456'));
    expect(sessionChanged).toHaveBeenCalled();

    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Asha Verma' } });
    fireEvent.change(screen.getByLabelText('Roll number'), { target: { value: 'LCS2023056' } });
    fireEvent.change(screen.getByLabelText('Batch'), { target: { value: '2023-27' } });
    fireEvent.click(screen.getByText('Save profile'));

    fireEvent.click(await screen.findByText('Fee Receipt (Attested)'));
    fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: 'Scholarship' } });
    fireEvent.click(screen.getByText('Submit request'));
    await waitFor(() => expect(api.student.createRequest).toHaveBeenCalledWith('FEE_RECEIPT', 'Scholarship', { semester: '7' }));
    expect(await screen.findByText(/Request sent to the Accounts/)).toBeInTheDocument();
  });

  it('shows download and verify for issued documents and co-sign progress', async () => {
    vi.mocked(api.auth.getSession).mockResolvedValue({ wallet: null, studentEmail: 'a@iiitl.ac.in', expiresAt: '2099-01-01T00:00:00Z', csrfToken: csrf });
    vi.mocked(api.student.profile).mockResolvedValue({ email: 'a@iiitl.ac.in', profile: { name: 'Asha Verma', rollNumber: 'LCS1', programme: 'B.Tech', batch: '2023-27' } });
    vi.mocked(api.student.notifications).mockResolvedValue({ notifications: [], unread: 0 });
    vi.mocked(api.student.requests).mockResolvedValue({ requests: [
      request({ status: 'ISSUED', certificateId: '0x' + 'ab'.repeat(32), documentHash: '0x' + 'cd'.repeat(32) }),
      request({ key: '0x' + '0b'.repeat(32), documentType: 'NO_DUES', documentTypeName: 'No Dues Certificate', status: 'AWAITING_APPROVALS',
        coSigners: [{ code: 'LIBRARY', name: 'Central Library' }, { code: 'HOSTEL', name: 'Hostel Office' }],
        certificateId: '0x' + 'ef'.repeat(32), documentHash: '0x' + 'cd'.repeat(32),
        history: [{ at: '2026-12-10T10:00:00Z', status: 'APPROVED', by: 'LIBRARY' }] }),
    ] });
    render(<MemoryRouter><StudentPortal /></MemoryRouter>);
    expect(await screen.findAllByText('Download PDF')).toHaveLength(2);
    expect(screen.getAllByText('Verify')[0]!.closest('a')).toHaveAttribute('href', `/verify?id=0x${'ab'.repeat(32)}`);
    expect(screen.getByText('Hostel Office')).toBeInTheDocument();
    expect(screen.getByText('· pending')).toBeInTheDocument();
  });
});

describe('Department Desk', () => {
  it('asks for a wallet sign-in first', () => {
    wallet(false);
    render(<MemoryRouter><DepartmentDesk /></MemoryRouter>);
    expect(screen.getByText('Department sign-in required')).toBeInTheDocument();
  });

  it('prepares a request with department fields, then offers signing', async () => {
    wallet();
    vi.mocked(api.department.me).mockResolvedValue({ wallet: user, issuer: true, admin: false, department: 'EXAM_CELL', departmentName: 'Examination Cell' });
    vi.mocked(api.department.requests).mockResolvedValue({ requests: [request()] });
    vi.mocked(api.department.pdf).mockResolvedValue(new Blob(['%PDF']));
    vi.mocked(api.department.prepareDocument).mockImplementation(async (_k, issueDate, fields) =>
      request({ status: 'READY_TO_SIGN', issueDate, fields, certificateId: '0x' + 'ab'.repeat(32), documentHash: '0x' + 'cd'.repeat(32), validUntil: 1800000000 }));
    render(<MemoryRouter><DepartmentDesk /></MemoryRouter>);
    expect(await screen.findByText('Examination Cell')).toBeInTheDocument();
    fireEvent.click(await screen.findByText(/Asha Verma/));
    fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: '2026-27' } });
    fireEvent.click(screen.getByText('Generate document'));
    await waitFor(() => expect(api.department.prepareDocument).toHaveBeenCalledWith(request().key, expect.any(String), { academicYear: '2026-27' }));
    expect(await screen.findByText('Sign & issue on blockchain')).toBeInTheDocument();
    expect(await screen.findByTitle('Document preview')).toBeInTheDocument();
    // Editing after generation requires regenerating before signing.
    fireEvent.change(screen.getByLabelText('Academic year'), { target: { value: '2027-28' } });
    expect(screen.queryByText('Sign & issue on blockchain')).not.toBeInTheDocument();
    expect(screen.getByText(/Regenerate the document before signing/)).toBeInTheDocument();
  });

  it('explains a wallet without a department', async () => {
    wallet();
    vi.mocked(api.department.me).mockResolvedValue({ wallet: user, issuer: true, admin: false, department: null, departmentName: null });
    render(<MemoryRouter><DepartmentDesk /></MemoryRouter>);
    expect(await screen.findByText(/has no department assigned/)).toBeInTheDocument();
  });

  it('parses the results CSV strictly', () => {
    const rows = parseResultsCsv('email,name,rollNumber,programme,batch,semester,sgpa,cgpa,result\na@iiitl.ac.in,A,R1,BT,2023-27,6,8,8,PASS');
    expect(rows).toEqual([{ email: 'a@iiitl.ac.in', name: 'A', rollNumber: 'R1', programme: 'BT', batch: '2023-27', semester: '6', sgpa: '8', cgpa: '8', result: 'PASS' }]);
    expect(() => parseResultsCsv('name,email\nx,y')).toThrow('first line');
    expect(() => parseResultsCsv('email,name,rollNumber,programme,batch,semester,sgpa,cgpa,result\na,b')).toThrow('Line 2');
  });
});

describe('Verify page with college documents', () => {
  it('auto-verifies a scanned QR link and shows department approvals', async () => {
    const certId = '0x' + 'ab'.repeat(32);
    window.history.pushState({}, '', `/?id=${certId}`);
    vi.mocked(api.certificates.verify).mockResolvedValue({
      certificateId: certId, status: 'PENDING_APPROVAL', mode: 'id', documentMatch: null, confirmations: 3,
      record: { issuer: user, documentHash: '0x' + 'cd'.repeat(32), issuedBlock: 5, issuedAt: 1000, revoked: false, revokedAt: 0 },
      document: {
        documentType: 'NO_DUES', documentTypeName: 'No Dues Certificate', department: 'ACADEMIC', departmentName: 'Academic Section',
        validUntil: 1800000000, expired: false, requiredApprovals: 2, approvalCount: 1,
        approvals: [
          { department: 'LIBRARY', departmentName: 'Central Library', approved: true, approver: user, approvedAt: 1700000000 },
          { department: 'HOSTEL', departmentName: 'Hostel Office', approved: false, approver: null, approvedAt: null },
        ],
      },
    });
    render(<Verify />);
    await waitFor(() => expect(api.certificates.verify).toHaveBeenCalledWith(certId));
    expect(await screen.findByText('Awaiting Department Approvals')).toBeInTheDocument();
    expect(screen.getByText('No Dues Certificate')).toBeInTheDocument();
    expect(screen.getByText('Academic Section')).toBeInTheDocument();
    expect(screen.getByText(/Department approvals \(1\/2\)/)).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
    window.history.pushState({}, '', '/');
  });
});
