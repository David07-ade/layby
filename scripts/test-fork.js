// Runs the fork tests: starts the local Aevum proxy, runs Hardhat with FORK=1, stops the proxy.
const { spawn } = require("child_process");
const { start, stop } = require("./fork-proxy");

(async () => {
  const port = Number(process.env.FORK_PROXY_PORT || 8547);
  const server = await start(port);
  const files = process.argv.slice(2);
  const testFiles = files.length ? files : ["test/account.test.js", "test/fork.tusd8.test.js", "collector/test/collector.hh.js"];
  const env = { ...process.env, FORK: "1", FORK_URL: process.env.FORK_URL || `http://127.0.0.1:${port}` };
  // Run Hardhat's CLI with this Node binary and an args array: no shell, no npx.cmd on Windows.
  const cli = require.resolve("hardhat/internal/cli/cli");
  const child = spawn(process.execPath, [cli, "test", ...testFiles], { stdio: "inherit", env });
  child.on("exit", async (code, signal) => {
    await stop(server);
    process.exit(code ?? (signal ? 1 : 0));
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
