# MedCert Verify: Code Walkthrough and Three-Person Viva Guide

This guide explains the implementation in this repository, not just the intended design. It is written for a project demonstration and viva; this is a local academic prototype, not a production medical-record system.

For a beginner-friendly, file-by-file explanation of the code ordered from most important to least important, see the [Code Walkthrough for Beginners](./CODE_WALKTHROUGH_FOR_BEGINNERS.pdf) or its [editable HTML source](./CODE_WALKTHROUGH_FOR_BEGINNERS.html). For engineering trade-offs and interview questions, use the [Engineering Viva Supplement](./ENGINEERING_VIVA_SUPPLEMENT.pdf).

## 1. What the application does

The application issues a proof for a medical certificate and later checks whether the submitted details still match that proof:

1. An issuer enters a certificate ID, patient name, certificate type, issue date, and expiry date.
2. The browser normalizes these values and calculates a SHA-256 hash.
3. MetaMask signs a transaction that stores the ID and hash in a Solidity contract on Ganache.
4. The full certificate details are saved in that browser's `localStorage`, with JSON export/import for moving a copy to another browser.
5. A verifier loads or imports the details, recalculates the hash, and asks the contract to compare it with the stored hash.
6. The verifier sees `VALID`, `INVALID`, `REVOKED`, `EXPIRED`, or `NOT FOUND`.

The blockchain stores a proof and issuer metadata; it does not store the patient name, type, or dates. The proof can detect edits to the data, but it does not establish that the original medical information was true or that the issuer is a real-world hospital.

## 2. Project map

| File/folder | Role |
|---|---|
| [`contracts/CertificateVerification.sol`](../contracts/CertificateVerification.sol) | Solidity contract: authorized issuers, certificate proof storage, verification, and revocation. |
| [`frontend/index.html`](../frontend/index.html) | Landing page and navigation. |
| [`frontend/issue.html`](../frontend/issue.html) | Issuance form, hash/transaction display, QR code, and data import/export controls. |
| [`frontend/verify.html`](../frontend/verify.html) | Verification form and editable fields used to demonstrate tampering. |
| [`frontend/revoke.html`](../frontend/revoke.html) | Revocation form. |
| [`frontend/app.js`](../frontend/app.js) | Shared browser logic for wallet/network connection, hashing, storage, and the three workflows. |
| [`frontend/style.css`](../frontend/style.css) | Shared layout, form, responsive, and result-message styling. |
| [`scripts/deploy.js`](../scripts/deploy.js) | Compiles and deploys the contract, writes its ABI/address, and updates the frontend address. |
| [`scripts/e2e-test.js`](../scripts/e2e-test.js) | Ganache contract-flow test covering the principal outcomes and access restrictions. |
| [`scripts/inspect-chain.js`](../scripts/inspect-chain.js) | Prints network, recent transaction, and optional certificate evidence. |
| [`scripts/forward-8545.js`](../scripts/forward-8545.js) | Optional TCP forwarder from port 8545 to Ganache's port 7545. |
| [`build/CertificateVerification.json`](../build/CertificateVerification.json) | Generated deployment address and ABI used by the Node scripts. |
| [`docs/diagrams/`](./diagrams/) | Architecture, use-case, data-flow, activity, sequence, and state diagrams for documentation. |

The repository workspace contains the diagrams under `docs/diagrams/`; it does not contain a `dogs/` directory. If report screenshots or other images are elsewhere, they are not part of this workspace copy.

## 3. Data and hash: the core idea

`computeHash()` in `frontend/app.js` builds one canonical string from:

```text
ID|PATIENT|TYPE|ISSUE_DATE|EXPIRY_DATE
```

Each value is converted to a string, trimmed, and uppercased before joining with a literal `|`. For example:

```text
MED-001|ASHA PATEL|MEDICAL FITNESS|2026-08-20|2026-09-20
```

CryptoJS SHA-256 produces 64 hexadecimal characters. The code prefixes those characters with `0x`, giving the 32-byte value expected by Solidity's `bytes32`.

The issuer and verifier must use exactly the same normalization and field order. A changed value changes the hash, so the contract comparison fails. This only proves that the presented fields match the recorded fingerprint; it does not encrypt data or prove that the medical claim was accurate.

**Report detail to reconcile before the viva:** the report's example was described with spaces around the separators, while the implementation joins values with `|` and no surrounding spaces. The implementation is the source of truth for the demo.

## 4. Where information is stored

### On Ganache (on-chain)

The `Certificate` struct contains:

- `certificateId`: the ID used to look up the record.
- `certificateHash`: the SHA-256 fingerprint.
- `issuerAddress`: the Ethereum account that issued it.
- `timestamp`: the block timestamp at issuance.
- `isActive` and `isRevoked`: status flags.

The ID and hash are still public and permanent on the chain. Do not use a patient name or other sensitive information as the ID.

### In the browser

`localStorage` key `medicalCertificateRecords` stores a JSON object indexed by normalized certificate ID. A record includes the form details, hash, transaction hash, issuer, local issue time, and local status. This storage is browser- and origin-specific; a verifier on another browser needs an exported JSON record imported there.

Export/import makes data portable for a classroom demonstration, but localStorage is not encrypted, can be cleared, and is not a shared record service.

## 5. Smart contract walkthrough

Contract: [`CertificateVerification.sol`](../contracts/CertificateVerification.sol), Solidity `^0.8.19`.

### State and events

- `Certificate` is the record shape described above.
- `certificates` maps a string ID to its record.
- `owner` is set to the deploying account.
- `authorizedIssuers` records which addresses may issue.
- `CertificateIssued` and `CertificateRevoked` events provide transaction-log evidence of lifecycle actions.

### Functions

- `constructor()` — makes the deployer the owner and authorizes that account as the first issuer.
- `addIssuer(address)` — owner-only permission to authorize another issuing address. It rejects the zero address. The current web pages do not provide an interface for this; it must be done through a contract tool or other added UI.
- `issueCertificate(string, bytes32)` — requires an authorized issuer, a nonempty ID, and an unused ID. It stores the hash, caller address, timestamp, and initial active/not-revoked status, then emits `CertificateIssued`.
- `verifyCertificate(string, bytes32)` — a `view` function, so it only reads chain state. It returns not-found for an ID with no issuance timestamp; returns revoked for a revoked record; otherwise it returns whether the supplied hash matches and the record is active, along with the issuer address.
- `revokeCertificate(string)` — requires an existing certificate and the original issuer's account; prevents a second revocation; marks the record inactive and revoked, then emits `CertificateRevoked`.
- `getCertificate(string)` — returns every stored field. It is used by `inspect-chain.js` for evidence, but the browser verifier calls `verifyCertificate()` instead.

The contract does not receive or validate the patient name, certificate type, or dates. It also does not itself decide whether a certificate has expired; expiry is checked by the browser after the chain proof matches.

## 6. Browser code walkthrough: `frontend/app.js`

### Configuration and common helpers

- `CONTRACT_ADDRESS` and `CONTRACT_ABI` tell ethers.js which deployed contract to call and how to encode/decode its functions.
- `GANACHE_CHAIN_ID` is `1337`; `STORAGE_KEY` names the localStorage object.
- `shortAddress(address)` abbreviates an address for display.
- `switchToGanache()` asks MetaMask to switch to chain 1337. If MetaMask reports that the chain is unknown, it asks MetaMask to add the local Ganache network at `127.0.0.1:7545`.
- `connectWallet()` shares an in-progress connection request among concurrent callers, avoiding multiple MetaMask popups.
- `doConnectWallet()` checks for MetaMask, requests accounts, switches to Ganache if needed, verifies the final chain ID, and updates account/network labels.
- `getContract()` checks that an address has been configured, connects the wallet, creates an ethers Web3Provider, and returns a signer-connected contract. Writes use the signer; reads can be made through the same contract object.
- `computeHash(data)` implements the canonicalization and SHA-256 process described above.
- `saveCertificate(record)` reads the localStorage object, inserts/replaces the entry by ID, and writes it back.
- `loadCertificate(id)` reads one entry using a trimmed, uppercase ID.
- `setStatus(target, type, title, message)` displays a styled result card (success, error, warning, or pending).
- `friendlyError(error)` turns common wallet rejection and Solidity revert errors into more understandable messages; otherwise it returns the available error text.
- `normalizedForm(form)` reads named form fields, trims/normalizes the certificate ID, and returns the data object used by hashing and storage. The comment calls out an HTML naming edge case: `form.id` is the form's own `id` attribute, so the helper uses `form.elements`.

### Shared page setup

`initCommon()` connects each Connect MetaMask button to the wallet helper and wires Export JSON and Import JSON:

- Export creates a JSON download of the localStorage data.
- Import reads a selected file, checks that it parses as JSON, and replaces the localStorage value.

This import check verifies JSON syntax, not the shape or trustworthiness of individual records.

### Issuance: `initIssue()`

1. Registers a submit handler and prevents normal form navigation.
2. Calls `normalizedForm()`.
3. Rejects an expiry date earlier than the issue date in the browser.
4. Computes the hash and shows a waiting status.
5. Connects to the contract and calls `issueCertificate(id, hash)`.
6. Waits for the transaction receipt before saving the private form data in localStorage.
7. Shows the hash and transaction hash, builds a QR code containing a URL to `verify.html?id=...`, and enables QR download.
8. Reports a friendly failure if the wallet or contract call fails.

The QR contains the verification URL and ID, not the full certificate data. A different browser still needs the JSON record to recompute the hash.

### Verification: `initVerify()`

- If the page URL has an `id` query parameter (as a QR URL does), it fills the ID and tries to load the local record.
- Changing the ID triggers `populateAndVerify()`. If a local record exists, its values fill the form and verification starts; otherwise the page explains that the JSON backup is needed.
- Submitting the form calls the nested `verify()` function.
- `verify()` first requires an ID and local details, hashes the currently displayed details, and calls the contract's read-only `verifyCertificate()`.
- The response is interpreted in this order: no issuer address → `NOT FOUND`; revoked → `REVOKED`; hash mismatch/inactive → `INVALID`; matching proof with an expiry date in the past → `EXPIRED`; otherwise → `VALID`.
- The date comparison is performed in the browser. The blockchain does not store the expiry date.

### Revocation: `initRevoke()`

Registers the revoke-form handler, normalizes the ID, asks MetaMask to call `revokeCertificate(id)`, waits for confirmation, updates a matching local record if present, and reports success or a friendly failure. The contract, not the page, enforces that the caller is the original issuer.

### Page entry point

The `DOMContentLoaded` handler always sets up shared controls, then initializes issue, verify, and/or revoke behavior only when that page contains the corresponding form. This lets the same `app.js` serve all four HTML pages.

## 7. HTML, CSS, and external libraries

- The four HTML pages provide semantic page structure and named form controls. Their script tags load ethers.js v5, CryptoJS, and (on the issue page) qrcodejs2 from public CDNs.
- `style.css` provides shared colors, navigation, cards, form controls, status styles, and a small-screen layout.
- The front end is plain HTML/CSS/JavaScript rather than a frontend framework.
- Because the libraries are loaded from CDNs, the demonstration browser needs network access unless those scripts are served locally.

## 8. Node scripts

- `scripts/deploy.js` reads the Solidity source, compiles it with `solc`, fails if the compiler reports errors, deploys using Ganache account 0, writes `build/CertificateVerification.json`, and replaces the contract address in `frontend/app.js`.
- `scripts/e2e-test.js` connects to the deployed contract and uses Node's crypto module to mirror the browser's canonical SHA-256. It tests valid verification, changed patient name, duplicate-ID rejection, non-issuer revoke rejection, successful revocation, unknown ID, and expiry status.
- `scripts/inspect-chain.js` prints network/contract details and recent transactions. An optional ID prints its contract record and hash, deliberately omitting patient fields because they are not on-chain.
- `scripts/forward-8545.js` creates a basic TCP forwarder from local port 8545 to Ganache at 7545. It is optional and is not part of issuance or verification.

## 9. What is working, limited, or not connected to the web UI

### Working in the current repository

- Contract issuance, duplicate-ID protection, issuer-only revocation, and hash comparison.
- Frontend canonical hashing and on-chain status interpretation.
- Browser-local private record storage and JSON import/export.
- The primary pages load and the principal contract scenarios pass the repository's E2E test.

### Limitations to explain honestly

- This is a local Ganache demo, not a deployed public network or production-grade health system.
- Private data in localStorage is not encrypted and is only available to that browser/origin unless exported/imported.
- The QR only carries an ID and URL. If the site is served from `127.0.0.1`, scanning that QR on a phone points to the phone's own loopback address, not the development computer.
- The contract ID and hash are public and permanent. A hash protects against undetected edits; it is not confidentiality.
- Expiry validation and the issue-date/expiry-date ordering check are browser-side behavior, not contract rules.
- Issuer authorization exists in the contract, but there is no `addIssuer` control in the frontend.
- The web flow depends on MetaMask, the correct local chain, a deployed contract address, and CDN access.

### Contract functionality not exposed by the pages

- `addIssuer()` has no UI control.
- `getCertificate()` is used by the chain-inspection script rather than the verifier page.
- `isActive` is stored and checked, but the demonstrated lifecycle changes it only at issuance and revocation.
- The diagram PNG/SVG files are documentation assets; the web pages do not display them. No `dogs/` folder was present in this project workspace.

## 10. Testing and UAT status

Commands/results checked while preparing this guide:

- `npm test` — passed all seven end-to-end scenarios against the running Ganache contract.
- JavaScript syntax checks for the frontend app and deploy/test scripts — passed.
- Solidity compilation of the checked-in contract source — passed.
- Local server availability for `/`, `/issue.html`, `/verify.html`, and `/revoke.html` — all returned HTTP 200; the landing, verify, and revoke pages rendered in the browser.
- The existing issue page rendered, but displayed `ISSUE FAILED: MetaMask is not installed`. Therefore the real browser-to-MetaMask issue/revoke transaction flow could not be completed as UAT in this browser session.

`npm test` is an end-to-end contract test, not a set of isolated unit tests. It checks the current deployed contract through Ganache and uses `reverts()` to check that restricted transactions fail; that helper does not assert a particular revert message. There is no separate automated browser test suite in the project.

### Suggested live UAT checklist

Perform this with Ganache running, MetaMask connected to chain 1337, the contract deployed, and the app served over HTTP:

1. Issue a sample certificate with a future expiry date. Confirm MetaMask shows an issue transaction, then the app shows a hash, transaction hash, and QR.
2. Verify it from the issuer browser and confirm `VALID`.
3. Edit one detail (for example patient name) and verify again; confirm `INVALID`.
4. Verify a nonexistent ID; confirm `NOT FOUND`.
5. Export the JSON, open a separate browser profile, import the file, and verify. Confirm the flow does not work there before the record is imported.
6. Revoke using the issuing account and verify again; confirm `REVOKED`.
7. Try revoking with a different account; confirm the transaction fails with an original-issuer message.
8. Use a past expiry date for a test record and confirm the matching proof is classified `EXPIRED`.
9. In Ganache or with `node scripts/inspect-chain.js <ID>`, show the ID/hash/issuer/status evidence and confirm patient details are absent from the chain record.

Do not use real patient information in the demonstration.

## 11. Three-person presentation plan

Adapt the durations to the allotted time. A balanced 8–10 minute version is about 3 minutes per speaker, plus hand-offs.

### Presenter 1 — Problem, architecture, and data flow

**Owns:** the motivation, project boundaries, architecture diagram, and privacy/data-storage explanation.

**Suggested explanation:**

> “Our demo addresses the problem of checking whether a digital medical certificate has been changed. The issuer enters the certificate details. The browser creates a SHA-256 fingerprint and stores the private details locally. Ganache stores the certificate ID and fingerprint through a Solidity contract. During verification, we hash the same details again and compare the result with the blockchain proof. We keep the patient fields off-chain, but localStorage is a demo convenience, not encrypted or shared storage.”

**Demonstrate:** landing page and architecture diagram; point out the separate browser-storage and blockchain boxes.

**Likely question:** “Why not store everything on the blockchain?”

**Answer:** “The chain is public and permanent, and storing personal medical details there would be inappropriate. This demo stores only the ID and hash on-chain. The verifier needs a local or imported copy of the details to recompute the hash.”

### Presenter 2 — Solidity contract and blockchain workflow

**Owns:** `CertificateVerification.sol`, issuer permission, contract state, transaction/read-call difference, and revocation.

**Suggested explanation:**

> “The contract has a mapping from certificate ID to a record containing the hash, issuer, timestamp, and status flags. The deployer is the owner and first authorized issuer. Issuance and revocation change chain state and therefore require signed transactions. Verification is a `view` call: it reads state and compares the supplied hash without writing a transaction. The original issuer address is recorded so only that issuer can revoke.”

**Demonstrate:** contract functions or Ganache transaction evidence; explain `addIssuer()` is implemented but not currently exposed in the web pages.

**Likely question:** “Does the blockchain decide if the certificate is expired?”

**Answer:** “No. The contract checks existence, revocation, activity, and hash equality. The frontend compares the expiry date in the local certificate details with the current browser date.”

### Presenter 3 — Frontend, testing, and live demonstration

**Owns:** HTML pages, `app.js`, hashing, MetaMask, QR, test results, and limitations.

**Suggested explanation:**

> “The frontend is plain HTML, CSS, and JavaScript. One shared app.js chooses which workflow to initialize based on the form present on the page. It connects through MetaMask and ethers.js, computes the same normalized SHA-256 hash for issue and verify, stores the details in localStorage, and displays the result. Our E2E test covers valid, tampered, duplicate, unauthorized revoke, revoked, unknown, and expired cases.”

**Demonstrate:** issue → verify unchanged → edit a field → verify mismatch → revoke → verify revoked. If the wallet flow is unavailable, show the successful E2E test output and be transparent that the live MetaMask step is not running.

**Likely question:** “What happens if the verifier uses a different browser?”

**Answer:** “The blockchain proof remains accessible, but the private details are not automatically shared. The issuer must export the JSON record and the verifier must import it before recalculating the hash.”

### Suggested hand-offs

- Presenter 1 → 2: “Now that we have followed the data to Ganache, [Presenter 2] will explain the contract rules that protect that proof.”
- Presenter 2 → 3: “The contract provides the proof and access rules; [Presenter 3] will show how the web pages call it and how we tested the outcomes.”
- Close: “This demonstrates tamper detection and issuer-controlled revocation in a local prototype. It is not a production medical record platform.”

## 12. Quick viva answers

- **Why SHA-256?** It produces a fixed-size digest; even a small input change should produce a different digest. This project uses it consistently off-chain for both issue and verify.
- **Why use MetaMask?** It provides the account and asks the user to approve/sign state-changing transactions.
- **Why Ganache?** It provides a local Ethereum-compatible chain for development and demonstrations.
- **Does checking a hash make the certificate private?** No. Hashing provides a comparison fingerprint, not encryption. The raw details are kept separately in localStorage.
- **Why does verification not need a transaction?** `verifyCertificate()` is marked `view`; it reads contract state and does not change it.
- **Can an unrelated account revoke a certificate?** No. The contract checks that `msg.sender` equals the original issuer address.
- **What is the main deployment limitation?** The frontend must use the address of the contract deployed to the same Ganache instance/network that MetaMask is connected to.
- **What would be needed beyond a demo?** A secure, access-controlled record-sharing service, production identity/issuer governance, privacy and compliance review, robust operational monitoring, and a non-local deployment strategy.
