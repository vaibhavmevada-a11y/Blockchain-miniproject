// Prints blockchain evidence for the project report/screenshots:
//   node scripts/inspect-chain.js            -> network info + recent transactions
//   node scripts/inspect-chain.js MED-101    -> also the on-chain record for that certificate ID
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const provider = new ethers.providers.JsonRpcProvider(process.env.RPC_URL || "http://127.0.0.1:7545");
const { address, abi } = JSON.parse(fs.readFileSync(path.join(__dirname, "../build/CertificateVerification.json"), "utf8"));

async function main() {
  const network = await provider.getNetwork();
  const latest = await provider.getBlockNumber();
  console.log("\n=== Ganache Network ===");
  console.log("RPC URL         : http://127.0.0.1:7545");
  console.log("Chain ID        :", network.chainId);
  console.log("Latest block    :", latest);
  console.log("Contract address:", address);

  const iface = new ethers.utils.Interface(abi);
  const rows = [];
  for (let n = latest; n >= 0 && rows.length < 10; n--) {
    const block = await provider.getBlockWithTransactions(n);
    for (const tx of block.transactions) {
      let fn = tx.to ? "(transfer)" : "Contract deployment";
      try { if (tx.to && tx.data !== "0x") { const p = iface.parseTransaction({ data: tx.data }); fn = `${p.name}(${p.args[0]})`; } } catch { fn = "(other)"; }
      rows.push({ block: n, time: new Date(block.timestamp * 1000).toLocaleString(), from: tx.from.slice(0, 10) + "…", function: fn, txHash: tx.hash.slice(0, 18) + "…" });
    }
  }
  console.log("\n=== Recent Transactions (newest first) ===");
  console.table(rows);

  const id = process.argv[2];
  if (id) {
    const contract = new ethers.Contract(address, abi, provider);
    const [certId, hash, issuer, ts, active, revoked] = await contract.getCertificate(id.trim().toUpperCase());
    console.log(`\n=== On-chain record for ${id.toUpperCase()} ===`);
    if (ts.isZero()) return console.log("NOT FOUND on blockchain");
    console.table([{ certificateId: certId, issuer, timestamp: new Date(ts.toNumber() * 1000).toLocaleString(), isActive: active, isRevoked: revoked }]);
    console.log("SHA-256 hash    :", hash);
    console.log("(Note: no patient name, type or dates are stored on-chain.)");
  }
}

main().catch(e => { console.error(e.message); process.exit(1); });

