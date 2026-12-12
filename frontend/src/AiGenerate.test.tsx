// AI-assisted generation: Ollama drafts wording, the issuer edits/approves, and the rendered PDF
// is handed to the normal Issue flow with the same certificate ID printed on it.
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import AiGenerate from './pages/AiGenerate';
import Issue from './pages/Issue';
import * as WalletModule from './contexts/WalletContext';
import * as AuthModule from './contexts/AuthContext';
import { api, ApiError } from './services/api';

vi.mock('./services/api', async (original) => ({
  ...(await original<typeof import('./services/api')>()),
  api: {
    ai: { status: vi.fn(), generateText: vi.fn(), renderPdf: vi.fn() },
    issuance: { getDraft: vi.fn(), uploadDraft: vi.fn(), prepareIssue: vi.fn(), submitIssueTx: vi.fn() },
    certificates: {},
  },
}));

const user = '0x1111111111111111111111111111111111111111';

const open = () =>
  render(
    <MemoryRouter initialEntries={['/issue/ai']}>
      <Routes>
        <Route path="/issue/ai" element={<AiGenerate />} />
        <Route path="/issue" element={<Issue />} />
      </Routes>
    </MemoryRouter>,
  );

function fillRequired() {
  fireEvent.change(screen.getByLabelText('Recipient name'), { target: { value: 'Asha Verma' } });
  fireEvent.change(screen.getByLabelText('Course or event'), { target: { value: 'Blockchain Fundamentals' } });
  fireEvent.change(screen.getByLabelText('Signatory name'), { target: { value: 'Dr. R. Sharma' } });
  fireEvent.change(screen.getByLabelText('Signatory title'), { target: { value: 'Head of Department' } });
}

describe('AI-assisted certificate generation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:preview');
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(WalletModule, 'useWallet').mockReturnValue({
      provider: {} as never, signer: {} as never, address: user, chainId: 31337, revision: 1,
      getSnapshot: () => ({ address: user, chainId: 31337, revision: 1 }),
      isCorrectNetwork: true, connect: vi.fn(), switchNetwork: vi.fn(), error: null,
    });
    vi.spyOn(AuthModule, 'useAuth').mockReturnValue({
      wallet: user, isAuthenticated: true, isLoading: false, login: vi.fn(), logout: vi.fn(), error: null,
    });
    vi.mocked(api.ai.status).mockResolvedValue({ available: true, model: 'llama3.2', modelInstalled: true });
  });

  it('generates wording, lets the issuer edit it, and requires approval before continuing to Issue', async () => {
    vi.mocked(api.ai.generateText).mockResolvedValue({
      title: 'Certificate of Completion',
      citation: 'Asha Verma completed Blockchain Fundamentals.',
      model: 'llama3.2',
      warnings: ['The text contains numbers you did not provide (300).'],
    });
    vi.mocked(api.ai.renderPdf).mockResolvedValue(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
    open();
    expect(await screen.findByText('Ollama · llama3.2')).toBeInTheDocument();

    fillRequired();
    fireEvent.click(screen.getByText('Generate Wording with AI'));
    const citation = await screen.findByLabelText('Citation');
    expect(citation).toHaveValue('Asha Verma completed Blockchain Fundamentals.');
    expect(screen.getByText(/numbers you did not provide/)).toBeInTheDocument();
    // Empty optional fields are not sent.
    expect(vi.mocked(api.ai.generateText).mock.calls[0]![0]).not.toHaveProperty('grade', '');

    fireEvent.change(citation, { target: { value: 'Asha Verma completed Blockchain Fundamentals with distinction.' } });
    fireEvent.click(screen.getByText('Render PDF Preview'));
    await screen.findByTitle('Certificate preview');
    const rendered = vi.mocked(api.ai.renderPdf).mock.calls[0]![0];
    expect(rendered.citation).toBe('Asha Verma completed Blockchain Fundamentals with distinction.');
    expect(rendered.certificateId).toMatch(/^0x[0-9a-f]{64}$/);

    const proceed = screen.getByText('Continue to Hash & Sign').closest('button')!;
    expect(proceed).toBeDisabled();
    fireEvent.click(screen.getByLabelText('I approve this certificate'));
    expect(proceed).toBeEnabled();
    fireEvent.click(proceed);

    // The Issue page receives the PDF and the same certificate ID printed on it.
    expect(await screen.findByText(/AI-assisted certificate loaded/)).toBeInTheDocument();
    expect(screen.getByText('asha-verma-certificate.pdf')).toBeInTheDocument();
    expect(screen.getByLabelText(/Certificate Identifier/)).toHaveValue(rendered.certificateId);
    expect(api.issuance.uploadDraft).not.toHaveBeenCalled();
  });

  it('editing after preview clears the preview and approval', async () => {
    vi.mocked(api.ai.generateText).mockResolvedValue({ title: 'T', citation: 'C', model: 'llama3.2', warnings: [] });
    vi.mocked(api.ai.renderPdf).mockResolvedValue(new Blob(['%PDF-1.7']));
    open();
    fillRequired();
    fireEvent.click(screen.getByText('Generate Wording with AI'));
    fireEvent.click(await screen.findByText('Render PDF Preview'));
    await screen.findByTitle('Certificate preview');
    fireEvent.change(screen.getByLabelText('Certificate title'), { target: { value: 'New title' } });
    expect(screen.queryByTitle('Certificate preview')).not.toBeInTheDocument();
  });

  it('explains when Ollama is not running', async () => {
    vi.mocked(api.ai.generateText).mockRejectedValue(new ApiError(503, 'AI_UNAVAILABLE', 'AI_UNAVAILABLE'));
    open();
    fillRequired();
    fireEvent.click(screen.getByText('Generate Wording with AI'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Ollama\) is not reachable/));
  });
});
