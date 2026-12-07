// Runs the README test cases against the deployed contract on Ganache,
// using the same canonical SHA-256 hashing as frontend/app.js.
const crypto = require("crypto");
const { ethers } = require("ethers");
const { address, abi } = require("../build/CertificateVerification.json");

const provider = new ethers.providers.JsonRpcProvider(process.env.RPC_URL || "http://127.0.0.1:7545");
const issuer = new ethers.Contract(address, abi, provider.getSigner(0));
const stranger = new ethers.Contract(address, abi, provider.getSigner(1));

function computeHash(data) {
  const canonical = [data.id, data.patient, data.type, data.issueDate, data.expiryDate]
    .map(value => String(value || "").trim().toUpperCase()).join("|");
  return "0x" + crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

async function status(data) {
  const { isValid, isRevoked, issuer: who } = await issuer.verifyCertificate(data.id, computeHash(data));
  if (who === ethers.constants.AddressZero) return "NOT FOUND";
  if (isRevoked) return "REVOKED";
  if (!isValid) return "INVALID";
  if (data.expiryDate && new Date(`${data.expiryDate}T23:59:59`) < new Date()) return "EXPIRED";
  return "VALID";
}

async function reverts(promise) {
  try { await (await promise).wait(); return false; } catch { return true; }
}

async function main() {
  const run = Date.now().toString(36).toUpperCase();
  const cert = { id: `TEST-${run}`, patient: "Jane Doe", type: "Fitness Certificate", issueDate: "2026-01-01", expiryDate: "2030-01-01" };
  const expired = { id: `EXP-${run}`, patient: "John Roe", type: "Sick Leave", issueDate: "2025-01-01", expiryDate: "2025-02-01" };
  const results = [];
  const check = (name, actual, expected) => results.push({ name, expected, actual, pass: actual === expected });

  await (await issuer.issueCertificate(cert.id, computeHash(cert))).wait();
  check("Valid", await status(cert), "VALID");
  check("Modified name", await status({ ...cert, patient: "Jane Doe2" }), "INVALID");
  check("Duplicate ID rejected", await reverts(issuer.issueCertificate(cert.id, computeHash(cert))), true);
  check("Non-issuer revoke rejected", await reverts(stranger.revokeCertificate(cert.id)), true);
  await (await issuer.revokeCertificate(cert.id)).wait();
  check("Revoked", await status(cert), "REVOKED");
  check("Unknown ID", await status({ ...cert, id: `NOPE-${run}` }), "NOT FOUND");
  await (await issuer.issueCertificate(expired.id, computeHash(expired))).wait();
  check("Expired", await status(expired), "EXPIRED");

  console.table(results);
  if (results.some(r => !r.pass)) process.exit(1);
  console.log("All end-to-end tests passed.");
}

main().catch(error => { console.error(error); process.exit(1); });
