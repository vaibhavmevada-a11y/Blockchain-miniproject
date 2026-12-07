// Compiles contracts/CertificateVerification.sol, deploys it to Ganache, and writes the
// deployed address into frontend/app.js so the frontend is ready to use.
const fs = require("fs");
const path = require("path");
const solc = require("solc");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:7545";

async function main() {
  const source = fs.readFileSync(path.join(ROOT, "contracts/CertificateVerification.sol"), "utf8");
  const input = {
    language: "Solidity",
    sources: { "CertificateVerification.sol": { content: source } },
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter(e => e.severity === "error");
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join("\n"));
  const { abi, evm } = output.contracts["CertificateVerification.sol"].CertificateVerification;

  const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
  const signer = provider.getSigner(0);
  const factory = new ethers.ContractFactory(abi, evm.bytecode.object, signer);
  const contract = await factory.deploy();
  await contract.deployed();
  console.log("Deployed CertificateVerification at", contract.address, "by", await signer.getAddress());

  fs.mkdirSync(path.join(ROOT, "build"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "build/CertificateVerification.json"), JSON.stringify({ address: contract.address, abi }, null, 2));

  const appPath = path.join(ROOT, "frontend/app.js");
  const app = fs.readFileSync(appPath, "utf8").replace(/const CONTRACT_ADDRESS = ".*?";/, `const CONTRACT_ADDRESS = "${contract.address}";`);
  fs.writeFileSync(appPath, app);
  console.log("Updated CONTRACT_ADDRESS in frontend/app.js");
}

main().catch(error => { console.error(error); process.exit(1); });
