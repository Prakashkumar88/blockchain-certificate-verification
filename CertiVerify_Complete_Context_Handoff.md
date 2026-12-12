# CertiVerify — Complete Project Context and Chat Handoff

> **Purpose of this file:** This is a detailed handoff document that can be uploaded into a new ChatGPT conversation so the assistant can continue helping with the CertiVerify Semester 7 mini-project without asking for the same background again.
>
> **Accuracy note:** This document combines details previously provided in the conversation and project-status reports. It is not a fresh inspection of the source repository. Where the exact implementation was not verified, that is stated explicitly. In particular, the exact physical storage location/strategy for the uploaded PDF bytes must be checked in the code before claiming that the PDF is stored in MongoDB, on local disk, object storage, or nowhere after hashing.

---

## 1. Project identity and academic context

- **Project name:** CertiVerify
- **Project title:** Blockchain-Based Smart Contract System for Secure Certificate Verification
- **Purpose:** A system for issuing and verifying digital certificates, such as academic certificates, while making unauthorized modification detectable and recording revocation status on a blockchain.
- **Academic context:** Semester 7 Mini Project at the Indian Institute of Information Technology, Lucknow (IIIT Lucknow).
- **Faculty evaluator mentioned:** Dr. Niharika Anand.
- **Team size:** Five members.
- **Presentation/evaluation context:** The team prepared a project presentation and a short speaking script for an evaluation. The evaluation was mentioned as being around 12:00 PM in earlier discussion; confirm the actual schedule if it becomes relevant.

### Team members and IDs

1. **Aman Choudhary** — LCI2023029
2. **Pratush Shaym Gupt** — LCI2023039
3. **Prakash Kumar** — LCS2023056
4. **Parth** — LIT2023013
5. **Atul Gond** — LCB2023033

Use the spellings and IDs above as they were supplied in the conversation. In particular, retain “Pratush Shaym Gupt” unless the team confirms a correction.

---

## 2. Problem the project addresses

Traditional digital certificates can be copied, edited, or presented in altered form. A verifier may have to contact the issuing institution manually to confirm whether a document is genuine. It can also be difficult to know whether a certificate was later revoked.

CertiVerify aims to provide:

- A way for an authorized issuer to register a certificate.
- A tamper-evident fingerprint of the exact PDF document.
- A public or independently checkable record of the certificate's registration and revocation status.
- A verification workflow that compares a submitted PDF with the registered document fingerprint.
- A clear distinction between a valid, modified, revoked, unknown, or temporarily unavailable certificate.

**Important limitation:** Matching a blockchain hash establishes that a submitted file matches the file fingerprint registered earlier. It does not independently prove that the certificate's claims (for example, a degree or grade) were true when the issuer created it. Trust in the issuer and the issuer's authorization process still matter.

---

## 3. High-level system architecture

The project has four main layers:

1. **Frontend:** React, TypeScript, and Vite. It provides the interface for issuers and verifiers.
2. **Wallet / transaction approval:** MetaMask is used by the issuer to approve and sign blockchain transactions. The wallet, not the backend, controls the issuer's private key.
3. **Backend:** Node.js, Express, and TypeScript. It provides APIs, coordinates metadata and blockchain reads, prepares unsigned transactions, and supports authentication and indexing.
4. **Blockchain and database:** A Solidity smart contract runs on the local Anvil development chain. MongoDB stores supplementary application data, such as metadata, drafts, sessions, and event/indexing information.

### Main technology stack

| Area | Technology / responsibility |
|---|---|
| Smart contracts | Solidity 0.8.30 |
| Contract development and tests | Foundry / Forge |
| Local blockchain | Anvil, chain ID 31337 |
| Contract libraries/access control | OpenZeppelin, including role-based authorization |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Wallet interaction | MetaMask and ethers.js |
| Backend | Node.js, Express, TypeScript |
| Database | MongoDB / Mongoose |
| Wallet login | SIWE (Sign-In with Ethereum) |
| File integrity | SHA-256 hash of exact PDF bytes |

### Important trust boundary

The backend acts as middleware. It does **not** hold issuer private keys and does **not** sign or broadcast issuer issuance/revocation transactions. It prepares data/transactions and reads chain state. The issuer reviews the transaction in the wallet and signs it through MetaMask.

This is important to explain during the evaluation: the backend cannot silently issue a certificate as the issuer because the issuer's wallet signature is required.

---

## 4. Smart contract and blockchain design

The smart contract is the authoritative source for certificate existence, registered digest, issuer, and revocation status.

### On-chain certificate information

The contract's certificate registry records information such as:

- A unique certificate identifier.
- The SHA-256 digest of the PDF.
- The address of the issuer that registered the certificate.
- A revocation status/flag.

The system does **not** put the PDF itself or student personal information on-chain. This avoids publishing the complete document or personal data to a permanent public ledger and avoids the cost of storing large files on-chain.

### Issuer authorization

- Issuer permissions are controlled through OpenZeppelin role-based access control.
- Only an authorized issuer can issue certificates.
- Issuer role removal prevents that address from issuing new certificates.
- Removing an issuer does not automatically invalidate certificates already issued by that issuer.

### Revocation behavior and design trade-off

- Revocation is permanent/irreversible in the current design.
- The original issuer can revoke its own certificate while it still has the required issuer role.
- The emergency administrator cannot revoke another issuer's certificate in the current design.
- If an issuer loses or compromises its wallet, the admin cannot use an override to revoke that issuer's already-issued certificates. Removing the issuer role only prevents new issuance; it does not change existing certificate records.
- This is a deliberate security/authorization trade-off in the reported implementation, but it is also a limitation that should be acknowledged during evaluation.
- A previous design review noted that admin renunciation could permanently remove the administrative recovery path. Do not claim that a recovery path exists unless the contract is changed and tested.

### Batch and document limits

- Maximum batch issuance size: **50 certificates**.
- Maximum PDF upload size: **10 MiB**.

---

## 5. PDF upload, hashing, and storage — detailed explanation

This is an important topic from the latest discussion. Be precise about what is confirmed and what still needs a source-code check.

### Conceptual upload/issuance flow

1. **Issuer selects a PDF in the React frontend.** The UI accepts the certificate file and enforces the 10 MiB size limit.
2. **The file is sent to the backend for processing.** The backend is responsible for computing the SHA-256 digest from the exact PDF bytes. This is not a hash of the filename or a text representation; it is a fingerprint of the file bytes.
3. **A draft/metadata record is created or updated.** MongoDB is used for supplementary metadata and draft information. Draft information is not itself proof that a certificate has been issued.
4. **The issuer reviews the certificate information.** The interface presents the certificate details and identifier/hash information before the transaction is approved.
5. **The backend prepares an unsigned blockchain transaction.** It does not use the issuer's private key.
6. **MetaMask asks the issuer to approve/sign.** The wallet signs and broadcasts the transaction to the connected chain.
7. **The smart contract records the certificate information.** The chain stores the certificate ID, digest, issuer, and revocation status. The application reconciles the result and tracks the transaction/contract event.

### What is stored where?

| Data | Location / purpose |
|---|---|
| Actual PDF document | **Not stored on the blockchain.** The exact off-chain persistence mechanism was not verified from source code in this conversation. |
| SHA-256 digest | Stored on-chain when issuance succeeds; also used by backend verification logic. |
| Certificate ID | Registered on-chain and used to look up the certificate. |
| Issuer address | Stored on-chain as part of the certificate record. |
| Revocation status | Stored on-chain; this is authoritative. |
| Supplementary metadata and drafts | MongoDB. These are application-side records, not the blockchain source of truth. |
| Session/authentication and indexing data | Backend/MongoDB, according to the described architecture. |

**Do not state that the PDF binary is saved in MongoDB unless you verify the implementation.** The known project description confirms MongoDB for metadata/drafts and confirms that the PDF is not on-chain, but it does not conclusively establish whether the PDF bytes are persisted in MongoDB GridFS, local storage, an object store, or only processed temporarily to calculate the hash. To settle this, inspect the upload route/controller and storage service in the current repository. Look for code using Multer memory/disk storage, `GridFSBucket`, a filesystem write, S3/object storage, or a file buffer that is hashed and then discarded.

### What happens during verification?

1. A verifier uploads/selects a PDF and provides the certificate ID (or follows the application's lookup flow).
2. The backend calculates SHA-256 from the submitted file bytes again.
3. The system fetches the registered certificate information from the smart contract.
4. It compares the newly calculated digest to the digest stored on-chain.
5. It checks whether the certificate exists and whether it has been revoked.
6. The UI displays the relevant result.

### Verification outcomes

- **Valid:** The certificate exists, submitted file digest matches the registered digest, and it is not revoked.
- **Modified / mismatch:** The document hash differs from the registered digest. The submitted PDF does not match the exact registered file.
- **Revoked:** The registered certificate has been revoked. A matching original PDF can still be reported as revoked.
- **Unknown:** No corresponding certificate is registered for the identifier.
- **Unavailable:** The application cannot reliably reach the chain/backend or obtain a required result.
- **Confirmation pending:** A transaction has not yet reached the required confirmation/reconciliation state.

### Why keep the PDF off-chain?

- Blockchain storage is expensive compared with ordinary file storage.
- A PDF can be much larger than a digest.
- Certificate documents can contain personal information.
- Hashing allows the chain to act as a tamper-evident reference without publishing the document itself.

### Interview-ready PDF explanation

> In our project, the PDF is uploaded through the React frontend and processed by the backend, which calculates its SHA-256 hash. MongoDB stores supplementary metadata and draft information, while the blockchain stores the certificate hash, unique ID, issuer information, and revocation status. We do not store the actual PDF on the blockchain because storing files there would be expensive. During verification, we hash the uploaded PDF again and compare it with the on-chain hash to detect modifications.

If asked specifically **where the actual PDF file is stored**, do not guess. First inspect the upload implementation and then give the exact answer. The preceding paragraph intentionally describes only what is established.

---

## 6. Authentication and security-related behavior

- **SIWE:** Sign-In with Ethereum is used for wallet-bound authentication. A user proves control of a wallet by signing a login message.
- **Non-custodial transaction flow:** The backend never stores the issuer's private key and does not sign issuer transactions.
- **Role-based access control:** The smart contract restricts issuance to authorized issuers.
- **CSRF/rate limits and transaction checks:** Security hardening has included request protections, rate limiting, transaction validation, and lifecycle checks.
- **Indexer resilience:** The backend includes a resumable event indexer and has received fixes related to persistence/reorganization handling.
- **PDF size validation:** The frontend/backend workflow uses a 10 MiB maximum PDF limit.
- **No certificate PDF/PII on-chain:** Only the digest and necessary registry fields are put on-chain.

Do not overstate this as a formally audited or production-hardened system. The project was reported as a local development/evaluation build and no independent security audit was completed.

---

## 7. Frontend pages and user journeys

The frontend has been developed as a polished, SaaS-style application. The reported design system uses Inter and JetBrains Mono, a navy/white/teal/emerald/slate palette, reusable components, and Lucide icons.

### Main components/pages

- **Verify page (`Verify.tsx`):** Public verification entry point. It accepts a certificate ID and a PDF through a drag-and-drop/upload interaction.
- **Dashboard (`Dashboard.tsx`):** Issuer dashboard with wallet/SIWE sign-in and a list of certificate drafts/statuses.
- **Issue page (`Issue.tsx`):** A multi-step issuance wizard. It guides the issuer through upload, review, and wallet signing.
- **Batch Issue page (`BatchIssue.tsx`):** Supports selecting multiple eligible drafts and issuing them in batches, with a maximum of 50.
- **Shared UI:** Badge, Button, Card, Skeleton, Navbar, Footer, and other reusable components.

### Individual issuance sequence

1. Connect/sign in with an issuer wallet.
2. Upload a PDF.
3. Backend calculates the digest and creates/updates draft information.
4. Review certificate ID and hash/details.
5. Click the signing/anchoring action.
6. MetaMask opens for wallet approval.
7. Wait for the chain transaction/event/reconciliation.
8. Dashboard reflects the issued status.

### Draft versus issued certificate

A draft in MongoDB is not yet an on-chain certificate. A certificate is issued only after the blockchain transaction succeeds and the on-chain record exists. The dashboard must not treat a draft as ready to issue if it has already been issued.

---

## 8. Important debugging history and recent fixes

The following issues were discussed in project work. This is useful context if the user asks about a similar bug again.

### A. Draft “Complete” opened a blank Issue page

- Clicking **Complete** on a dashboard draft opened an Issue page, but the form did not populate with the selected draft.
- The URL included a `?draft=<draftId>` query parameter.
- The frontend was not correctly loading/applying the draft from that ID.
- A reported fix touched `frontend/src/services/api.ts`, `Issue.tsx`, and tests.
- React StrictMode exposed a race in the loading effect; the fix was to mark the draft as loaded only after its data had been applied.

### B. Duplicate issuance returned 409

- Clicking **Sign & Anchor** on three drafts returned `409 TRANSACTION_WOULD_REVERT CertificateAlreadyExists`.
- This was expected because those drafts had already been issued on-chain; repeating issuance would attempt to register the same certificate IDs again.
- Two of the certificates were valid and one had been revoked.
- The correct behavior is not to keep retrying the same transaction. The system should identify the draft as already issued.

### C. Issued-draft status fix

The latest reported fix:

- Backend draft list/single-draft lookup reads chain state at a consistent block and includes an `issued` flag.
- Dashboard displays an **Already Issued** / **On-chain** state.
- Issue page refuses to sign a draft that is already issued and explains the reason.
- Batch Issue prevents selecting already-issued drafts.
- Tests were added for these behaviors.
- A read-only live check reportedly showed all three previous drafts as `issued: true` and readiness as `READY`.

These are reported outcomes from the previous coding session, not independently re-run in this handoff. If debugging continues, verify the current working tree and run tests before relying on the results.

### D. Practical demo note

To demonstrate a new issuance, upload a new dummy PDF or create/use a genuinely unissued draft. Do not try to reissue one of the existing certificates. The local Anvil chain may reset when Anvil is stopped; after a reset, contract deployment and demo certificates may need to be recreated.

### E. Other operational cautions

- Do not run `docker compose down -v` casually; it removes named volumes and can delete persistent local test database data.
- If SIWE login hits the reported rate limit (10 requests/minute/address), wait for the rate-limit window to reset instead of repeatedly retrying.

---

## 9. Local development and demo environment

Previously reported environment details:

- macOS on Apple Silicon.
- Node.js v24.18.0.
- npm 11.16.0.
- Foundry/Forge/Anvil 1.8.5.
- Solidity compiler 0.8.30.
- Local Anvil RPC: `http://127.0.0.1:8545`.
- Local chain ID: `31337`.
- Frontend: `http://localhost:5173`.
- Backend: `http://127.0.0.1:3001`.
- Readiness endpoint: `http://127.0.0.1:3001/api/v1/health/ready`.
- Test MongoDB endpoint: `127.0.0.1:27017`.
- Reported test Mongo image: `mongo:7.0`.
- Reported application database: `certificates_local`.
- Test compose file: `compose.test.yaml`.
- Deployment manifest path mentioned: `deployments/31337.local.json`.
- Example local contract address mentioned: `0x5FbDB2315678afecb367f032d93F642f64180aa3`.

The contract address, test accounts, and chain state are local-demo details. They may change after a redeployment or Anvil reset. Confirm the current deployment manifest rather than assuming the address is still active.

### Local test accounts

The prior session referred to standard Anvil development accounts, including an issuer test account. These are local-only development credentials. Never use their private keys on mainnet or with real funds. Never share real wallet private keys or seed phrases.

---

## 10. Testing status

Latest reported test counts from the prior implementation session:

| Test group | Reported passing tests |
|---|---:|
| Foundry smart contract | 51 |
| Backend unit tests | 99 |
| Backend integration tests | 29 |
| Frontend tests | 115 |
| **Total** | **294** |

Other reported checks:

- Backend TypeScript checks passed.
- Frontend TypeScript checks passed.
- Linting passed, with 6 pre-existing frontend lint warnings noted in one report.
- Frontend production build (`vite build`) passed.
- Integration tests used real local Anvil and MongoDB services; 29 integration tests were reported passing with no skipped tests.

**Caveat:** These counts are the latest reported values in the conversation, not a fresh test run performed while creating this handoff. If the evaluator asks for current results, run the test suites again and present the fresh output. Do not claim that the application passed an external audit or production deployment review.

---

## 11. Known limitations and honest project scope

- Current demonstration environment is local Anvil (chain ID 31337), not a public production deployment.
- The project has not been described as independently security-audited.
- A local Anvil reset can erase the local chain's state.
- The actual PDF is not stored on-chain; exact off-chain PDF persistence must be confirmed in code before making a more specific claim.
- Hash equality proves byte-for-byte file integrity relative to the registered digest; it does not prove the real-world truth of the certificate's claims.
- Current revocation permissions mean the administrator cannot override-revoke another issuer's certificate.
- Removing an issuer role does not invalidate that issuer's existing certificates.
- The AI-assisted certificate-generation feature is a **future-work proposal**, not an implemented feature.

---

## 12. Future work: AI-assisted certificate generation

The presentation includes a planned feature for AI-assisted certificate generation. It must always be described as future work or a proposed enhancement, not as an existing capability.

Proposed workflow:

1. An institution/authorized issuer supplies the required student and certificate details.
2. The system uses an institution-approved certificate template.
3. AI assists in generating a draft PDF using the supplied information and template.
4. The authorized issuer reviews the generated document and approves/corrects it.
5. Only after explicit issuer approval does the existing CertiVerify issuance workflow begin: hash the final PDF, prepare the blockchain transaction, and obtain the issuer's MetaMask signature.

Potential future extensions also mentioned:

- Deployment to a public Ethereum test network or a suitable production chain.
- Production hosting and infrastructure.
- Institution onboarding and issuer management.
- Stronger monitoring and operational observability.
- Independent security audit.

The AI must not automatically certify or issue a document without authorized human review. The issuer remains responsible for the document and transaction.

---

## 13. Team contribution allocation — suggested, not verified

A draft allocation was created for explaining each team member's contribution. These allocations were **suggestions only**; the team did not confirm that they precisely match the work each person performed. Before presenting, replace or adjust them to reflect actual work.

### 13.1 Aman Choudhary — Smart contract development (suggested)

Draft paragraph:

> My main contribution to this project was the development of the smart contract using Solidity. I worked on the certificate registry, which stores certificate hashes and essential verification information on the blockchain. I also contributed to issuer authorization so that only authorized institutions can issue certificates. Additionally, I worked on the certificate revocation mechanism to mark invalid certificates permanently. This helps make certificate verification secure, transparent, and tamper-resistant.

### 13.2 Pratush Shaym Gupt — Backend development (suggested)

Draft paragraph:

> My main responsibility was backend development using Node.js, Express.js, and TypeScript. I worked on APIs that connect the frontend with the smart contract and the MongoDB database. I also contributed to storing certificate metadata and managing certificate drafts. The backend helps prepare transactions and track their status without storing users’ private keys. This connects the blockchain and database components into a single working system.

### 13.3 Prakash Kumar — Frontend development (suggested)

Draft paragraph:

> My main contribution was developing the frontend using React, TypeScript, and Tailwind CSS. I worked on the user interface for certificate issuance, verification, and the issuer dashboard. I also contributed to MetaMask wallet integration so that issuers can approve blockchain transactions securely. The interface allows users to upload certificates and check whether they are valid, modified, revoked, or unknown. My focus was to make the system user-friendly and easy to demonstrate.

### 13.4 Parth — Testing and integration (suggested)

Draft paragraph:

> My main responsibility was testing the different components of the CertiVerify system. I contributed to validating the certificate issuance and verification workflows and checking how the system handles modified and revoked certificates. I also helped test the integration between the frontend, backend, database, and smart contract. Error handling and edge cases were important parts of this work. These tests helped us identify issues and improve the overall reliability of the application.

### 13.5 Atul Gond — Architecture and documentation (suggested)

Draft paragraph:

> My main contribution was supporting the overall system architecture and project documentation. I worked on understanding how the frontend, backend, MongoDB, and blockchain interact with one another. I also contributed to documenting the project's features, workflow, limitations, and future improvements. One planned improvement is AI-assisted certificate generation using institution-approved templates, which would require issuer review before issuance. This work helps communicate the project's design clearly and provides a direction for future development.

---

## 14. Presentation and speaking materials already created

A 10-slide presentation was previously created in editable PowerPoint and PDF formats. It uses screenshots from the running application and includes the five team members.

### Slide outline

1. **Title and team:** Project name, institution/team details, and all five team members.
2. **Problem statement:** Forged or modified PDFs, manual verification effort, and difficulty tracking revocation.
3. **Our solution:** SHA-256 fingerprint, on-chain registry, issuer identity, and revocation status; no PDF/PII stored on-chain.
4. **System architecture:** React frontend, MetaMask, Express backend, MongoDB, and Solidity smart contract on local Anvil; backend prepares unsigned transactions.
5. **Technology stack and features:** Solidity/Foundry/OpenZeppelin, Node/Express/TypeScript, React, ethers, MongoDB, SIWE, security controls, and file/batch limits.
6. **Certificate issuance:** Sign in, upload, hash/create draft, review, MetaMask sign, and confirmation/event reconciliation.
7. **Certificate verification:** Valid, modified/mismatch, revoked, unknown, and unavailable states.
8. **Testing and limitations:** Latest reported test suite counts, local demonstration, and limitations such as no public deployment or independent audit.
9. **Future work:** AI-assisted certificate PDF generation with institution-approved templates and issuer review; public testnet/production hosting and audit as future possibilities.
10. **Conclusion / Q&A.**

### Screenshots previously used

Six screenshots supplied in the earlier conversation were used to illustrate the application, including:

- Verify page.
- Issuer dashboard.
- PDF upload form.
- Review/sign page.
- Successful issuance state.
- Valid verification result.

### Generated files available in the conversation workspace

- `CertiVerify_Project_Presentation_Team_AI_Future.pptx` — editable 10-slide PowerPoint.
- `CertiVerify_Project_Presentation_Team_AI_Future.pdf` — PDF version of the 10-slide deck.
- `CertiVerify_5_Minute_Speaking_Script.pdf` — a 10-page script, one page per slide, intended for roughly 5–6 minutes total.
- `CertiVerify_Project_Overview.pdf` — an earlier overview PDF; it may be an older version than the final team/AI deck.
- `CertiVerify_Project_Presentation.pptx` and `CertiVerify_Project_Presentation_With_Screenshots.pptx` — earlier/alternate PowerPoint versions; prefer the `Team_AI_Future` deck unless a different version is specifically needed.

### Speaking script structure

The speaking script was designed to be short: approximately 5–6 lines or a short paragraph for each slide, with around 25–35 seconds of speaking time per slide. The content includes the AI feature as future work, not as implemented functionality.

---

## 15. Ready-to-use explanations for common evaluation questions

### “What does your project do?”

> CertiVerify is a blockchain-based certificate verification system. An authorized issuer uploads a certificate PDF, and our backend generates its SHA-256 hash. After the issuer approves the transaction through MetaMask, the smart contract stores the certificate ID, hash, issuer address, and revocation status. During verification, the system hashes the submitted PDF again and compares it with the on-chain record. This helps detect modified documents and check whether a certificate has been revoked.

### “Why did you use blockchain?”

> We use blockchain because it provides a tamper-evident shared record. Once a certificate hash and its issuer information are registered, they cannot be silently changed like an ordinary database record. The contract also maintains the certificate's revocation status and issuer authorization.

### “Why do you use SHA-256?”

> SHA-256 converts the exact PDF bytes into a fixed-length digest. If the file changes, its digest will normally change as well. We store that digest on the blockchain and compare it with the digest of the uploaded file during verification. This lets us detect whether the submitted file matches the registered document.

### “Why not store the PDF on blockchain?”

> A PDF is much larger than its hash, and blockchain storage is expensive. Certificates may also contain personal information. So we keep the actual file off-chain and store only its hash and essential registry information on-chain. This gives us a tamper-evident reference without placing the full document on the blockchain.

### “What is the role of MongoDB?”

> MongoDB stores supplementary application data such as certificate metadata and drafts, along with application-side session and indexing information. The smart contract remains the source of truth for whether a certificate exists, who issued it, its registered hash, and whether it has been revoked.

### “Can the backend issue a certificate by itself?”

> No. The backend prepares the transaction, but it does not hold the issuer's private key and does not sign or broadcast the issuer's transaction. The issuer must approve and sign it through MetaMask. This keeps the issuance flow non-custodial.

### “What if someone changes the PDF?”

> The backend calculates the SHA-256 hash of the uploaded file during verification. If even a small change affects the file bytes, the calculated hash will not match the registered on-chain digest, and the system reports a mismatch.

### “What if a certificate is revoked?”

> The contract records the revoked status. Even if the original PDF is uploaded and its hash matches, the application checks the on-chain status and reports that the certificate has been revoked.

### “Is AI certificate generation implemented?”

> No. It is part of our proposed future work. The idea is to let an authorized institution provide details and an approved template, then use AI to prepare a draft PDF. The issuer would review and approve the document before the existing hash-and-wallet-signing workflow is used.

---

## 16. Important phrasing: what to say and what not to claim

| Safer / accurate wording | Avoid saying unless verified |
|---|---|
| “The PDF is not stored on the blockchain.” | “The PDF is stored in MongoDB/GridFS/S3/local disk” without checking the code. |
| “MongoDB stores supplementary metadata and drafts.” | “MongoDB is the source of truth for certificate validity.” |
| “The blockchain is authoritative for registration and revocation status.” | “Blockchain proves the certificate's real-world claims are true.” |
| “The backend prepares an unsigned transaction; MetaMask signs it.” | “The backend signs on behalf of the issuer.” |
| “AI-assisted PDF generation is planned future work.” | “Our system currently generates certificates using AI.” |
| “The local demo runs on Anvil.” | “The application is deployed to Ethereum mainnet/production.” |
| “The tests were reported passing in the last development session.” | “The system has been independently audited.” |
| “The current revocation design permits the original issuer to revoke its own certificate.” | “The admin can revoke any certificate.” |

---

## 17. Repository and code locations mentioned

The project repository was previously described at:

`/Users/prakashkumar/Downloads/BlockChain_Sem-7/`

The following paths were specifically mentioned during recent fixes:

- `frontend/src/services/api.ts`
- `frontend/src/Issue.tsx` (the actual path may be nested differently; verify the repository tree)
- `backend/src/services/chain.ts`
- `backend/src/app.ts`
- `compose.test.yaml`
- `deployments/31337.local.json`

These are remembered references from the coding discussion. Check the current repository tree before editing or relying on exact paths.

---

## 18. What a new assistant should do next

When continuing work using this handoff:

1. Treat this document as project context, but do not treat uncertain implementation details as verified source-code facts.
2. If the user asks where the uploaded PDF is physically stored, inspect the actual upload endpoint/controller and storage service before answering. Distinguish memory-buffer processing from persistent storage.
3. If the user asks for code changes, inspect the current repository/source files first and preserve existing behavior. Do not assume the previous reported fixes are still present in the working tree.
4. If asked about test counts or build status, recommend re-running the current test suites and quote fresh outputs.
5. Keep the AI certificate-generation feature labeled as future work unless the user confirms it has since been implemented.
6. Keep the five contribution paragraphs labeled as suggested drafts until each team member confirms their actual work.
7. Use simple, clear language suitable for a college project evaluation. The user often prefers ready-to-say explanations rather than overly formal technical prose.

---

**End of handoff document.**

---

## Update — 10 December 2026: college document workflow + Ollama AI

**New theme:** college-specific issuance of Bonafide certificates, Fee receipts, Semester results and No Dues certificates. Students request them, departments sign them with their wallets, and anyone verifies them through a QR code. This addresses the "DigiLocker already does this" objection: DigiLocker only stores documents after they are issued, while this project replaces the paper process of issuing and signing them.

- **Contract:** `CertificateRegistry.sol` was extended without changing the existing functions:
  - on-chain department for each issuer: `setIssuerDepartment` / `departmentOf`
  - `issueDocument` / `issueDocumentBatch`, both with a `validUntil` expiry
  - co-signer departments: `approveDocument`
  - `getDocument` and `verifyDocument`, which return Valid / Modified / Revoked / Expired / PendingApproval
  - tests: `contracts/test/CollegeDocuments.t.sol`
- **Backend:**
  - `services/catalog.ts`: departments and document types
  - `services/workflow.ts`: requests, prepare, issue, approve, CSV results import, stats
  - `services/college-pdf.ts`: fixed-template PDF with QR code
  - `services/notifier.ts`: in-app notifications plus nodemailer, or console output when SMTP is not set
  - `routes/college.ts`
  - student login by email OTP in `services/auth.ts`
  - `services/ai.ts` for Ollama
- **Frontend:** pages `StudentPortal` (/student), `DepartmentDesk` (/department), `Insights` (/insights) and `AiGenerate` (/issue/ai). Verify auto-checks `?id=` from the QR code.
- **Demo:** `./scripts/demo-setup.sh` needs Anvil running. It deploys the contract, gives accounts 1–5 the departments EXAM_CELL, ACCOUNTS, ACADEMIC, LIBRARY and HOSTEL, and writes the manifest and `frontend/.env`. See the README section "Running the local demo".
- **Tests (all passing):** forge 65, backend unit 118, backend integration 34 (with `TEST_MONGODB_URI=mongodb://127.0.0.1:27017/certificates_test`), frontend 127.
- **Known limitations:**
  - The QR code points to `APP_ORIGIN` (localhost), so phones can't open it unless `APP_ORIGIN` is set to the laptop's LAN IP.
  - AI drafting has not been tried with a real Ollama model.
  - Changing the wallet in the same browser resets the session.
  - No commits have been made yet.
- **Still open:** fill in the LaTeX report, deploy to Sepolia, security review.
