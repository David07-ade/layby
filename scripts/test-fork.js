// Runs the fork tests: starts the local Aevum proxy, runs Hardhat with FORK=1, stops the proxy.
const { spawn } = require("child_process");
const { start, stop } = require("./fork-proxy");

(async () => {
  const port = Number(process.env.FORK_PROXY_PORT || 8547);
  const server = await start(port);
  const files = process.argv.slice(2);
  const args = ["hardhat", "test", ...(files.length ? files : ["test/account.test.js", "test/fork.tusd8.test.js"])];
  const env = { ...process.env, FORK: "1", FORK_URL: process.env.FORK_URL || `http://127.0.0.1:${port}` };
  // One command string (args are repo test paths) so Node doesn't warn about shell arg passing.
  const child = spawn(["npx", ...args].join(" "), { stdio: "inherit", env, shell: true });
  child.on("exit", async (code, signal) => {
    await stop(server);
    process.exit(code ?? (signal ? 1 : 0));
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
