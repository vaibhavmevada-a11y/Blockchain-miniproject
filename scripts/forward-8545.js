// Forwards localhost:8545 to Ganache on 7545, so MetaMask's built-in "Localhost 8545"
// network (also chain ID 1337) reaches the same blockchain.
const net = require("net");
net.createServer(client => {
  const upstream = net.connect(7545, "127.0.0.1");
  client.pipe(upstream).pipe(client);
  client.on("error", () => upstream.destroy());
  upstream.on("error", () => client.destroy());
}).listen(8545, "127.0.0.1", () => console.log("Forwarding 127.0.0.1:8545 -> 127.0.0.1:7545"));
