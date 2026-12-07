/* Paste the Remix deployment address and the ABI copied from Remix here. */
const CONTRACT_ADDRESS = "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9";
const CONTRACT_ABI = [
  { "inputs": [{ "internalType": "string", "name": "_id", "type": "string" }, { "internalType": "bytes32", "name": "_hash", "type": "bytes32" }], "name": "issueCertificate", "outputs": [], "stateMutability": "nonpayable", "type": "function" },
  { "inputs": [{ "internalType": "string", "name": "_id", "type": "string" }, { "internalType": "bytes32", "name": "_hash", "type": "bytes32" }], "name": "verifyCertificate", "outputs": [{ "internalType": "bool", "name": "isValid", "type": "bool" }, { "internalType": "bool", "name": "isRevoked", "type": "bool" }, { "internalType": "address", "name": "issuer", "type": "address" }], "stateMutability": "view", "type": "function" },
  { "inputs": [{ "internalType": "string", "name": "_id", "type": "string" }], "name": "revokeCertificate", "outputs": [], "stateMutability": "nonpayable", "type": "function" },
  { "inputs": [{ "internalType": "string", "name": "_id", "type": "string" }], "name": "getCertificate", "outputs": [{ "internalType": "string", "type": "string" }, { "internalType": "bytes32", "type": "bytes32" }, { "internalType": "address", "type": "address" }, { "internalType": "uint256", "type": "uint256" }, { "internalType": "bool", "type": "bool" }, { "internalType": "bool", "type": "bool" }], "stateMutability": "view", "type": "function" }
];
const GANACHE_CHAIN_ID = 1337;
const STORAGE_KEY = "medicalCertificateRecords";

function shortAddress(address) { return `${address.slice(0, 6)}...${address.slice(-4)}`; }

/** Asks MetaMask to switch to Ganache, adding the network first if MetaMask doesn't know it yet. */
async function switchToGanache() {
  const chainIdHex = "0x" + GANACHE_CHAIN_ID.toString(16);
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  } catch (error) {
    if (error.code !== 4902 && error?.data?.originalError?.code !== 4902) throw error;
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: chainIdHex, chainName: "Ganache Local", rpcUrls: ["http://127.0.0.1:7545"], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 } }],
    });
  }
}

/** Connects MetaMask; concurrent callers share one request so MetaMask never gets stacked popups. */
let pendingConnect = null;
function connectWallet() {
  pendingConnect ??= doConnectWallet().finally(() => { pendingConnect = null; });
  return pendingConnect;
}

/** Ensures the user is using Ganache's expected network. */
async function doConnectWallet() {
  if (!window.ethereum) throw new Error("MetaMask is not installed. Install it, then refresh this page.");
  const accounts = await ethereum.request({ method: "eth_requestAccounts" });
  let chainId = parseInt(await ethereum.request({ method: "eth_chainId" }), 16);
  if (chainId !== GANACHE_CHAIN_ID) {
    await switchToGanache();
    chainId = parseInt(await ethereum.request({ method: "eth_chainId" }), 16);
  }
  if (chainId !== GANACHE_CHAIN_ID) throw new Error("Wrong network. Switch MetaMask to Ganache Local (chain ID 1337).");
  const account = accounts[0];
  document.querySelectorAll(".account-value").forEach(el => el.textContent = shortAddress(account));
  document.querySelectorAll(".network-value").forEach(el => el.textContent = `Ganache (Chain ID ${chainId})`);
  return account;
}

/** Creates a signer-connected ethers contract after basic deployment setup checks. */
async function getContract() {
  if (CONTRACT_ADDRESS.includes("PASTE_")) throw new Error("Paste the deployed contract address into app.js first.");
  await connectWallet();
  const provider = new ethers.providers.Web3Provider(window.ethereum);
  return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider.getSigner());
}

/** Produces the one canonical SHA-256 proof used for both issuing and verifying. */
function computeHash(data) {
  const canonical = [data.id, data.patient, data.type, data.issueDate, data.expiryDate]
    .map(value => String(value || "").trim().toUpperCase()).join("|");
  return "0x" + CryptoJS.SHA256(canonical).toString(CryptoJS.enc.Hex);
}

/** Saves private details locally in this browser; they are never sent to the contract. */
function saveCertificate(record) {
  const records = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  records[record.id] = record;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/** Loads a private certificate record by its ID from this browser. */
function loadCertificate(id) {
  return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")[id.trim().toUpperCase()] || null;
}

/** Draws a consistently styled result/status message. */
function setStatus(target, type, title, message) {
  const box = typeof target === "string" ? document.querySelector(target) : target;
  box.className = `status-card ${type}`;
  const strong = document.createElement("strong");
  strong.textContent = title;
  const span = document.createElement("span");
  span.textContent = message;
  box.replaceChildren(strong, span);
  box.hidden = false;
}

function friendlyError(error) {
  const text = error?.data?.message || error?.error?.message || error?.message || "Unknown error";
  if (/user rejected|denied/i.test(text)) return "Transaction was rejected in MetaMask.";
  if (/already exists/i.test(text)) return "This certificate ID already exists and cannot be overwritten.";
  if (/original issuer/i.test(text)) return "Only the original issuer account can revoke this certificate.";
  return text.replace("execution reverted: ", "");
}

function normalizedForm(form) {
  // Use form.elements because form.id is the form's own HTML id attribute, not the ID input.
  const fields = form.elements;
  return { id: fields.id.value.trim().toUpperCase(), patient: fields.patient.value.trim(), type: fields.type.value, issueDate: fields.issueDate.value, expiryDate: fields.expiryDate.value };
}

function initCommon() {
  document.querySelectorAll(".connect-wallet").forEach(button => button.addEventListener("click", async () => {
    try { await connectWallet(); } catch (error) { alert(friendlyError(error)); }
  }));
  document.querySelector("#exportData")?.addEventListener("click", () => {
    const blob = new Blob([localStorage.getItem(STORAGE_KEY) || "{}"], { type: "application/json" });
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "medical-certificates.json" }); link.click(); URL.revokeObjectURL(link.href);
  });
  document.querySelector("#importData")?.addEventListener("change", event => {
    const file = event.target.files[0]; if (!file) return;
    const reader = new FileReader(); reader.onload = () => { try { JSON.parse(reader.result); localStorage.setItem(STORAGE_KEY, reader.result); alert("Certificate data imported successfully."); } catch { alert("That file is not valid JSON."); } }; reader.readAsText(file);
  });
}

function initIssue() {
  const form = document.querySelector("#issueForm"), result = document.querySelector("#issueResult");
  const userSelect = document.querySelector("#recipientUser");
  if (userSelect) {
    fetch("/api/users", { credentials: "same-origin" })
      .then(r => (r.ok ? r.json() : { users: [] }))
      .then(({ users }) => {
        (users || []).forEach(u => {
          const opt = document.createElement("option");
          opt.value = u.id;
          opt.dataset.name = u.name;
          opt.dataset.email = u.email;
          opt.textContent = `${u.name} (${u.email})`;
          userSelect.appendChild(opt);
        });
      }).catch(() => {});
    userSelect.addEventListener("change", () => {
      const opt = userSelect.selectedOptions[0];
      if (opt?.dataset?.name && !form.elements.patient.value.trim()) form.elements.patient.value = opt.dataset.name;
    });
  }
  form.addEventListener("submit", async event => {
    event.preventDefault(); const data = normalizedForm(form);
    if (data.expiryDate && data.expiryDate < data.issueDate) return setStatus(result, "error", "INVALID DATES", "Expiry date cannot be before issue date.");
    const hash = computeHash(data); setStatus(result, "pending", "WAITING FOR METAMASK", "Confirm the issue transaction in MetaMask.");
    try {
      const contract = await getContract(); const tx = await contract.issueCertificate(data.id, hash);
      setStatus(result, "pending", "TRANSACTION SENT", "Waiting for Ganache confirmation..."); const receipt = await tx.wait();
      const record = { ...data, hash, txHash: receipt.transactionHash, issuer: await contract.signer.getAddress(), issuedAt: new Date().toISOString(), status: "active" }; saveCertificate(record);
      const selectedOpt = userSelect?.selectedOptions[0];
      fetch("/api/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ...record, recipientUserId: userSelect?.value || null, recipientEmail: selectedOpt?.dataset?.email || null }),
      }).catch(() => {});
      document.querySelector("#hashOutput").textContent = hash; document.querySelector("#txOutput").textContent = receipt.transactionHash;
      const qrBox = document.querySelector("#qrcode"); qrBox.replaceChildren();
      const verifyUrl = new URL("verify.html", window.location.href); verifyUrl.searchParams.set("id", data.id);
      new QRCode(qrBox, { text: verifyUrl.href, width: 180, height: 180 });
      document.querySelector("#downloadQr").hidden = false;
      setStatus(result, "success", "CERTIFICATE ISSUED", "Saved privately in this browser, synced to history, and proof stored on the blockchain.");
    } catch (error) { setStatus(result, "error", "ISSUE FAILED", friendlyError(error)); }
  });
  document.querySelector("#downloadQr").addEventListener("click", () => { const img = document.querySelector("#qrcode img"); if (!img) return; const a = Object.assign(document.createElement("a"), { href: img.src, download: "certificate-qr.png" }); a.click(); });
}

function initVerify() {
  const form = document.querySelector("#verifyForm"), result = document.querySelector("#verifyResult");
  const params = new URLSearchParams(location.search);
  if (params.get("denied") === "issuer") setStatus(result, "warning", "ISSUER ACCESS REQUIRED", "Your account has User access (Verify & My Certificates). Log in as an Issuer for Issue/Revoke.");
  const urlId = params.get("id"); if (urlId) { form.elements.id.value = urlId.toUpperCase(); populateAndVerify(); }
  form.elements.id.addEventListener("change", populateAndVerify); form.addEventListener("submit", event => { event.preventDefault(); verify(); });
  async function loadRecordWithFallback(id) {
    const local = loadCertificate(id);
    if (local) return local;
    try {
      const res = await fetch(`/api/certificates/${encodeURIComponent(id.trim().toUpperCase())}`, { credentials: "same-origin" });
      if (!res.ok) return null;
      const { certificate } = await res.json();
      if (certificate) saveCertificate(certificate);
      return certificate || null;
    } catch { return null; }
  }
  async function populateAndVerify() { const record = await loadRecordWithFallback(form.elements.id.value); if (record) { ["patient", "type", "issueDate", "expiryDate"].forEach(key => form.elements[key].value = record[key]); verify(); } else setStatus(result, "error", "NOT FOUND", "No private record was found in this browser or database. Import its JSON backup first."); }
  async function verify() {
    const data = normalizedForm(form); if (!data.id) return;
    const record = await loadRecordWithFallback(data.id); if (!record) return setStatus(result, "error", "NOT FOUND", "No local details for this ID. Import data or verify in the issuer's browser.");
    const hash = computeHash(data);
    try {
      const contract = await getContract(); const response = await contract.verifyCertificate(data.id, hash);
      const isValid = response.isValid ?? response[0], isRevoked = response.isRevoked ?? response[1], issuer = response.issuer ?? response[2];
      if (issuer === ethers.constants.AddressZero) return setStatus(result, "error", "NOT FOUND", "This ID does not exist on the blockchain.");
      if (isRevoked) return setStatus(result, "error", "REVOKED", `Revoked by issuer ${shortAddress(issuer)}. Do not accept it.`);
      if (!isValid) return setStatus(result, "error", "INVALID", "Hash mismatch: one or more certificate details were changed.");
      if (data.expiryDate && new Date(`${data.expiryDate}T23:59:59`) < new Date()) return setStatus(result, "warning", "EXPIRED", "Blockchain proof is genuine, but the certificate is past its expiry date.");
      setStatus(result, "success", "VALID", `Hash matches the blockchain. Issuer: ${shortAddress(issuer)}.`);
    } catch (error) { setStatus(result, "error", "VERIFICATION FAILED", friendlyError(error)); }
  }
}

function initRevoke() {
  const form = document.querySelector("#revokeForm");
  const urlId = new URLSearchParams(location.search).get("id");
  if (urlId) form.elements.id.value = urlId.toUpperCase();
  form.addEventListener("submit", async event => {
    event.preventDefault(); const id = event.target.elements.id.value.trim().toUpperCase(), result = document.querySelector("#revokeResult");
    try {
      setStatus(result, "pending", "WAITING FOR METAMASK", "Confirm the revocation transaction.");
      const contract = await getContract(); const tx = await contract.revokeCertificate(id); const receipt = await tx.wait();
      const record = loadCertificate(id); if (record) saveCertificate({ ...record, status: "revoked", revokeTxHash: receipt.transactionHash });
      fetch(`/api/certificates/${encodeURIComponent(id)}/revoke`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ revokeTxHash: receipt.transactionHash }),
      }).catch(() => {});
      setStatus(result, "success", "CERTIFICATE REVOKED", `Transaction: ${receipt.transactionHash}`);
    } catch (error) { setStatus(result, "error", "REVOCATION FAILED", friendlyError(error)); }
  });
}

document.addEventListener("DOMContentLoaded", () => { initCommon(); if (document.querySelector("#issueForm")) initIssue(); if (document.querySelector("#verifyForm")) initVerify(); if (document.querySelector("#revokeForm")) initRevoke(); });
