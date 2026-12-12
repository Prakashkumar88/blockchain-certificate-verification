# Blockchain-Based Smart Contract System for Secure Certificate Verification

**Status: local demo.** The contracts, backend, frontend, the college document workflow and AI-assisted drafting are implemented and tested on a local Anvil chain. The project has not been deployed to a public network or audited. The 10 October 2026 sections below are kept as history.

This college project will let authorized universities register certificate digests on Ethereum, let anyone check a certificate ID or compare a PDF with its registered digest, and let authorized wallets revoke certificates. The blockchain is authoritative for issuance and revocation; MongoDB supplies optional metadata and searchable history.

A successful check establishes that a registered issuer committed to these bytes and that the certificate is not revoked at the reported block. It does not independently prove academic achievement, ownership of the document or the real-world legitimacy of the university.

## College document workflow (project theme)

DigiLocker stores documents that were already issued. This project covers the step before that: how a college issues them. Today a student hands in a paper copy, a department signs it, and the student comes back days later to collect it. Here a student asks for the document online, the responsible department prepares it and signs it with its wallet, and anyone can check the PDF or its QR code against the blockchain.

| Document | Signed by | Validity | Notes |
| --- | --- | --- | --- |
| Bonafide certificate | Examination Cell | 180 days | |
| Fee receipt | Accounts (Fee Section) | no expiry | |
| Semester result | Examination Cell | no expiry | can be issued in batches from a CSV upload |
| No Dues certificate | Academic Section | 90 days | Library, Hostel and Accounts must each co-sign on-chain |

- **Department roles on-chain:** each issuer wallet is assigned a department (`setIssuerDepartment`). The contract refuses to issue a document from the wrong department.
- **Student portal (`/student`):** students sign in with an emailed code sent to their `@iiitl.ac.in` address, so they need no wallet. They fill in their profile, make requests, follow the request timeline and get notifications, then download the signed PDF.
- **Department desk (`/department`):** request queue with preview, prepare and reject; issuing one request or a batch; co-sign approvals; CSV import of results (Examination Cell); department assignment (admin).
- **PDFs:** fixed templates, so the same content always gives the same SHA-256. Each PDF has a reference number and a QR code that opens `/?id=<certificateId>` on the Verify page.
- **Verification:** the result is one of Valid, Modified, Revoked, Expired, or Pending approval (co-signatures still missing).
- **Insights (`/insights`):** request counts and turnaround time for each department. No personal data is shown.
- **Notifications:** shown in the app, and sent by email when `SMTP_URL` is set. Without SMTP, the code is printed to the backend console and also shown on screen in development.

### Running the local demo

```bash
docker compose -f compose.test.yaml up -d --wait   # MongoDB
anvil                                               # terminal 1: keep running
./scripts/demo-setup.sh                             # deploys, sets up departments, writes the manifest and frontend/.env
(cd backend && npm run dev)                         # terminal 2
(cd frontend && npm run dev)                        # terminal 3, then open http://localhost:5173
```

In MetaMask, import Anvil dev accounts 0–5 (Anvil prints their private keys when it starts). They are: 0 Admin, 1 Examination Cell, 2 Accounts, 3 Academic Section, 4 Library, 5 Hostel. They are local test keys only. Restarting Anvil clears the chain, so run `./scripts/demo-setup.sh` again after each restart.

Tests (last run): Foundry 65, backend unit 118, backend integration 34 (needs `TEST_MONGODB_URI`), frontend 127.

## Planning documents

- [ARCHITECTURE.md](ARCHITECTURE.md): repository layout, contract interface, records, authentication, API and verification rules.
- [SECURITY.md](SECURITY.md): trust boundaries, threats, controls, residual risks and incident response.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md): review gates, acceptance criteria, test commands, environment configuration and deployment prerequisites.

## Planned scope and stack

| Area           | Choice                                                                                 |
| -------------- | -------------------------------------------------------------------------------------- |
| Repository     | npm workspaces; `contracts/`, `backend/`, `frontend/`, `packages/shared/`              |
| Blockchain     | Solidity, pinned OpenZeppelin Contracts 5.x, Foundry/Forge, Anvil first; Sepolia later |
| Frontend       | React, TypeScript, Vite, Tailwind CSS, Ethers.js v6                                    |
| Backend        | Node.js 24 baseline, Express, TypeScript, Ethers.js read-only provider                 |
| Storage        | MongoDB, Mongoose; no PDF retention by default                                         |
| Hashing        | Node.js `crypto` SHA-256 over exact PDF bytes                                          |
| Authentication | Sign-In with Ethereum (SIWE), server-side sessions, live on-chain role checks          |
| Testing        | Foundry, Vitest, Supertest, React Testing Library, Playwright                          |

Contract dependencies and compiler versions are pinned in [the contract setup](contracts/README.md); full-stack dependencies remain uninstalled. Planned full-project scope includes issuer administration, single and atomic batch issuance, ID/PDF verification, revocation, transaction history and admin/issuer dashboards. There is no token, NFT, proxy upgrade, paid transaction relayer, PDF storage service or backend signing wallet.

## Key decisions for review

1. Wallets sign every issuance, revocation and role-management transaction. Logging into the API never gives the backend signing power.
2. Certificates have random, non-personal `bytes32` IDs; a deployment and ID identify a certificate. The document digest is a separate `bytes32` containing the exact 32 SHA-256 bytes, transported as `0x` plus 64 hex digits. Records are immutable except for one-way revocation.
3. Verification by ID checks registration and status only. Verification by PDF requires the ID as well, and checks byte equality. The UI explains the difference.
4. Results distinguish `valid`, `unknown`, `modified`, `revoked` and `unavailable`; invalid input is a separate API error. RPC outages and failed contract reads mean `unavailable`, never `unknown`. Pending transactions are tracked separately and do not establish issuance or revocation.
5. An active issuer issues certificates and can revoke only its own. The platform admin manages issuers but cannot revoke certificates by virtue of the admin role. Revocation is irreversible. Removing an issuer blocks subsequent issuer actions but does not invalidate past certificates automatically.
6. PDF uploads are transient and accept one file of at most 10 MiB per request. No PDF contents or private student information go into on-chain storage, calldata or events. Student metadata is private by default and unnecessary for public verification.
7. The compiled local batch cap is 50, supported by Phase 1 measurements. It remains provisional for public deployment until target-network gas validation and review; future clients must use the contract's cap getter.

## Workspace inspection — 10 October 2026

The workspace was empty, with no Git repository, application files or applicable `AGENTS.md` found in the workspace or inspected ancestor paths. Only these four Markdown planning files were created.

| Tool                             | Observed                                                      |
| -------------------------------- | ------------------------------------------------------------- |
| Git                              | `2.54.0 (Apple Git-157)`                                      |
| Node.js                          | `v24.18.0`                                                    |
| npm                              | `11.16.0`                                                     |
| pnpm                             | `11.25.0`; available, but npm is the proposed package manager |
| Docker CLI                       | `29.7.2`; daemon and image availability not checked           |
| `forge`, `cast`, `anvil`, `solc` | Not found on PATH                                             |
| `mongod`, `yarn`                 | Not found on PATH                                             |

Read-only shell inspection, file editing and official web documentation lookup were available. No credentials were requested. No package installation, Git initialization, service startup, deployment or application test was performed. Absence from PATH does not establish absence everywhere on the machine.

## Next phase

Review [the Phase 1 report](contracts/PHASE1_REPORT.md) before approving further work. The earlier [implementation plan](IMPLEMENTATION_PLAN.md) remains the historical full-project roadmap; its original Phase 1 scaffolding scope is superseded by the user's contract-only Phase 1 instruction. No Phase 2 implementation is authorized yet.

Every subsequent phase ends with a review of changes, commands actually executed, test results and remaining limitations. Work then stops until the next phase is explicitly approved.

## AI-assisted certificate generation (local Ollama)

Issuers can draft a certificate with a local AI model instead of uploading a ready-made PDF
(Issuer Dashboard → **Generate with AI**, route `/issue/ai`).

1. The issuer enters the facts (recipient, course/event, date, grade, signatory) and picks an approved template.
2. The backend asks Ollama for the title and citation only, using a JSON schema and a prompt that forbids invented facts. Simple checks warn when the wording leaves out the name or the course, or contains numbers the issuer did not enter.
3. The issuer edits the wording, renders a PDF preview (pdf-lib, fixed templates, so the same content gives the same SHA-256) and must tick an approval box.
4. The PDF goes to the normal Issue page with its pre-assigned certificate ID. From there it is hashed, saved as a draft and signed in MetaMask exactly like an uploaded PDF. The AI cannot issue, sign or anchor anything.

Setup (local only):

```bash
brew install ollama          # or download from https://ollama.com
ollama serve                 # skip if the Ollama app is already running
ollama pull llama3.2         # ~2 GB; any chat model works via OLLAMA_MODEL
```

Optional backend `.env` settings (defaults shown): `OLLAMA_URL=http://127.0.0.1:11434`, `OLLAMA_MODEL=llama3.2`,
`OLLAMA_TIMEOUT_MS=25000`. Endpoints: `GET /api/v1/ai/status`, `POST /api/v1/ai/certificate-text`,
`POST /api/v1/ai/certificate-pdf` (all for signed-in issuers only; the POST routes also need the CSRF token).
