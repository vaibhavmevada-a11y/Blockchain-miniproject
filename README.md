# MedCert Verify — Blockchain-Based Medical Certificate Verification System

[![DeepSweep](https://api.deepsweep.ai/v1/badge/grade/a0183c4406c3a592)](https://platform.deepsweep.ai/badge/a0183c4406c3a592)

A full-stack, privacy-preserving medical certificate issuance and verification platform built with **Solidity**, **Ganache**, **MetaMask**, **Node.js (Express + SQLite)**, and **bcrypt**.

Patient details never touch the blockchain — only a tamper-evident **SHA-256 fingerprint (`bytes32`)**, certificate ID, issuer wallet address, timestamp, and revocation status are stored on-chain, while role-based access control (**Super Admin → Issuer → User**) ensures only verified issuers can publish or revoke certificates.

![High-Level System Architecture](docs/diagrams/system-architecture.png)

---

## Key Features

- **Tamper-Evident Blockchain Proofs:** Every certificate is canonicalized (`ID|PATIENT|TYPE|ISSUE_DATE|EXPIRY_DATE`), hashed with **SHA-256** in the browser (`CryptoJS`), and anchored on a local **Ganache** Ethereum blockchain via `CertificateVerification.sol`.
- **Privacy by Design:** Personal medical data stays off-chain (SQLite + browser `localStorage` + portable JSON export/import); the smart contract stores only cryptographic proofs.
- **3-Tier Role-Based Access Control (RBAC):**
  - **Super Admin** — reviews and approves/revokes pending Issuer accounts before they can log in, plus full access to Verify and User History.
  - **Issuer (Doctor / Hospital)** — approved by Super Admin; can **Issue** certificates (signed via MetaMask), **Verify**, **Revoke**, generate/download **QR codes**, and view **User History**.
  - **User (Patient / Holder)** — can **Verify** certificates and view **My Certificates** (all certificates issued to their account).
- **Secure Authentication:** Passwords are encrypted with **`bcryptjs`** (10 salt rounds) and stored in **SQLite** (`node:sqlite`), with `HttpOnly; SameSite=Lax` session cookies and server-side route & API guards.
- **Instant Verification & Tamper Testing:** Verifiers can scan a QR code or enter a Certificate ID, edit any field to demonstrate the SHA-256 avalanche effect, and get an instant gas-free verdict: `VALID`, `INVALID`, `REVOKED`, `EXPIRED`, or `NOT FOUND`.
- **Automated Testing & Chain Inspector:** Includes an end-to-end test suite (`npm test`) and a CLI blockchain inspector (`npm run inspect`).

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Smart Contract & Blockchain** | Solidity `^0.8.19`, Ganache CLI (Chain ID `1337`), `ethers.js v5`, `solc` |
| **Backend & Database** | Node.js, Express, built-in SQLite (`node:sqlite`), `bcryptjs` |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript, `CryptoJS` (SHA-256), `QRCode.js` |
| **Wallet** | MetaMask (`Web3Provider`) + local TCP port forwarder (`8545 → 7545`) |

---

## Project Structure

```text
Blockchain-miniproject/
├── contracts/
│   └── CertificateVerification.sol   # Solidity smart contract (issue, verify, revoke, addIssuer)
├── frontend/
│   ├── index.html                    # Landing page (role-aware actions)
│   ├── login.html                    # Secure login page
│   ├── signup.html                   # User / Issuer registration
│   ├── admin.html                    # Super Admin issuer approval dashboard
│   ├── issue.html                    # Issuer portal: hash, sign, issue & generate QR
│   ├── verify.html                   # Verifier portal: tamper test & blockchain check
│   ├── revoke.html                   # Issuer portal: permanent on-chain revocation
│   ├── history.html                  # Issuer "User History" / User "My Certificates"
│   ├── app.js                        # MetaMask, ethers.js, SHA-256, QR & contract logic
│   ├── auth.js                       # Session auth, role navigation, admin & history UI
│   └── style.css                     # Responsive UI styling
├── scripts/
│   ├── deploy.js                     # Compiles & deploys contract, updates frontend/app.js
│   ├── forward-8545.js               # Bridges MetaMask's Localhost 8545 -> Ganache 7545
│   ├── e2e-test.js                   # 7 automated smart-contract verification tests
│   └── inspect-chain.js              # CLI viewer for recent blocks, txs & on-chain records
├── docs/
│   ├── diagrams/                     # Architecture, Use-Case, DFD, Activity, Sequence, State PNG/SVG
│   ├── PROJECT_VIVA_GUIDE.md         # Viva preparation guide
│   └── CODE_WALKTHROUGH_FOR_BEGINNERS.pdf
├── server.js                         # Express server, SQLite schema, bcrypt auth & RBAC API
├── package.json
└── README.md
```

---

## Quick Start

### Prerequisites
- **Node.js v22+** (uses built-in `node:sqlite`)
- **MetaMask** browser extension

### 1. Install Dependencies
```bash
git clone https://github.com/vaibhavmevada-a11y/Blockchain-miniproject.git
cd Blockchain-miniproject
npm install
```

### 2. Start the Local Blockchain & Deploy the Contract
Open **Terminal 1** and start Ganache (persisted in `.ganache-db`):
```bash
npm run chain
```

In a new terminal, compile and deploy the smart contract (**only needed once**, or whenever you reset `.ganache-db`):
```bash
npm run deploy
```

### 3. Start the Port Forwarder & Web Server
Open **Terminal 2** (bridges MetaMask's built-in `Localhost 8545` to Ganache's `7545`):
```bash
npm run forward
```

Open **Terminal 3** (starts the Express + SQLite server on port `3000`):
```bash
npm start
```

Open **http://localhost:3000** in your browser.

---

## MetaMask Configuration

1. Select MetaMask's built-in **Localhost 8545** network (Chain ID `1337`), **or** add a custom network pointing directly to `http://127.0.0.1:7545` (Chain ID `1337`).
2. Import the deployer test account (Account #0 from Ganache's deterministic mnemonic):
   - **Address:** `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`
   - **Private Key:** `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`
   > **Warning:** This is a publicly known local test key. Never send real funds to it.

---

## Accounts & Role Workflow

| Role | Access | How to Get It |
|---|---|---|
| **Super Admin** | Approve/Revoke Issuers, Verify, User History | Auto-seeded on startup: `admin@medcert.com` / `admin123` |
| **Issuer** | Issue, Verify, Revoke, User History | Sign up as **Issuer** → approved by Super Admin on `/admin.html` |
| **User** | Verify, My Certificates | Sign up as **User** (active immediately) |

### Demo Walkthrough
1. Sign up an **Issuer** account on `/signup.html` (starts as **Pending Approval**).
2. Log in as **Super Admin** (`admin@medcert.com` / `admin123`) → approve the Issuer on `/admin.html`.
3. Log in as the **Issuer**, connect MetaMask, and issue certificate `MED-101` on `/issue.html`.
4. Open `/verify.html` (or scan the generated QR) → shows **`VALID`**.
5. Change one letter of the patient's name and click Verify → shows **`INVALID`** (SHA-256 mismatch).
6. Sign up / log in as a **User** matching the recipient → view the certificate under **My Certificates**.
7. Log back in as the **Issuer**, revoke `MED-101` on `/revoke.html`, and verify again → shows **`REVOKED`**.

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run chain` | Starts local Ganache blockchain on `127.0.0.1:7545` (Chain ID `1337`) |
| `npm run deploy` | Compiles `CertificateVerification.sol`, deploys to Ganache, updates `frontend/app.js` |
| `npm run forward` | Forwards `127.0.0.1:8545 → 127.0.0.1:7545` for MetaMask |
| `npm start` | Starts the Express + SQLite server at `http://localhost:3000` |
| `npm test` | Runs all 7 automated end-to-end smart contract tests |
| `npm run inspect` | Displays Ganache network status and recent transactions |
| `npm run inspect -- MED-101` | Inspects the on-chain record for a specific certificate ID |

---

## On-Chain vs Off-Chain Data

| Storage Layer | Stored Fields | Purpose |
|---|---|---|
| **Blockchain (Ganache)** | `certificateId`, `certificateHash (bytes32)`, `issuerAddress`, `timestamp`, `isActive`, `isRevoked` | Immutable, public tamper-evident proof |
| **SQLite (`data/medcert.db`)** | Users (bcrypt-hashed passwords, roles, approval status), sessions, off-chain certificate metadata | Secure auth, RBAC, User History & My Certificates |
| **Browser `localStorage` / JSON** | Patient name, type, issue & expiry dates, tx hash | Fast client-side lookup & portable JSON backup |

---

## REST API Overview

| Method & Endpoint | Access | Description |
|---|---|---|
| `POST /api/auth/signup` | Public | Register a `user` (active) or `issuer` (pending admin approval) |
| `POST /api/auth/login` | Public | Verify bcrypt password and issue `HttpOnly` session cookie |
| `POST /api/auth/logout` | Authenticated | Invalidate session and clear cookie |
| `GET /api/auth/me` | Public | Return currently logged-in user or `null` |
| `GET /api/admin/issuers` | Super Admin | List all pending and approved Issuer accounts |
| `PATCH /api/admin/issuers/:id` | Super Admin | Approve or revoke an Issuer account |
| `GET /api/users` | Issuer | List registered Users for certificate assignment |
| `POST /api/certificates` | Issuer | Save off-chain metadata after on-chain issuance |
| `PATCH /api/certificates/:id/revoke` | Issuer | Mark certificate as revoked after on-chain revocation |
| `GET /api/certificates` | Authenticated | Returns all records (Issuer/Admin) or only own records (User) |
| `GET /api/certificates/:id` | Authenticated | Fetch single off-chain certificate record for verification |

---

## Automated Test Cases (`npm test`)

| # | Test Case | Expected Result |
|---|---|---|
| 1 | Unmodified certificate verification | `VALID` |
| 2 | Modified patient name (tamper test) | `INVALID` |
| 3 | Duplicate certificate ID submission | Rejected (reverts on-chain) |
| 4 | Non-issuer revocation attempt | Rejected (reverts on-chain) |
| 5 | Revoked certificate verification | `REVOKED` |
| 6 | Unknown certificate ID | `NOT FOUND` |
| 7 | Certificate past expiry date | `EXPIRED` |

---

## License

MIT
