// The bb provider expects newline-delimited stdio. Keep its process lifecycle,
// working directory, arguments and environment, with one private socket per start.
import { spawn } from "node:child_process";
import { existsSync, renameSync, symlinkSync, unlinkSync, readlinkSync } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import WebSocket from "ws";

const [link, ...args] = process.argv.slice(2);
const socket = link + "." + process.pid;
const temp = socket + ".link";
const env = { ...process.env };
delete env.BB_CODEX_BRIDGE_APP_SERVER_COMMAND;
delete env.BB_CODEX_BRIDGE_APP_SERVER_ARGS;
const child = spawn("codex", ["app-server", "--listen", "unix://" + socket, ...args], {
  env,
  stdio: ["ignore", "ignore", "inherit"],
});
let ws,
  stopping = false;
function shutdown(message) {
  if (stopping) return;
  stopping = true;
  if (message) {
    console.error("[codex-predictions]", message);
    process.exitCode = 1;
  }
  process.stdin.destroy();
  ws?.terminate();
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 2000).unref();
  }
}
child.on("error", (err) => shutdown(err.message));
child.on("close", (code) => {
  if (!stopping) shutdown("Codex exited: " + code);
  try {
    if (readlinkSync(link) === socket) unlinkSync(link);
  } catch {}
  for (const file of [socket, temp]) {
    try {
      unlinkSync(file);
    } catch {}
  }
});
process.on("SIGTERM", () => shutdown());
process.on("SIGINT", () => shutdown());
process.stdout.on("error", () => shutdown());
process.stdin.on("end", () => shutdown());

async function run() {
  const end = Date.now() + 12000;
  while (!stopping && !existsSync(socket)) {
    if (Date.now() > end) throw Error("Codex socket startup timed out");
    await delay(20);
  }
  if (stopping) return;
  ws = new WebSocket("ws+unix://" + socket + ":/", {
    perMessageDeflate: false,
    maxPayload: 256 * 1024 * 1024,
  });
  ws.on("error", (err) => shutdown(err.message));
  ws.on("close", () => shutdown("Codex connection closed"));
  ws.on("message", (data) => {
    if (!process.stdout.write(data.toString() + "\n")) ws.pause();
  });
  process.stdout.on("drain", () => ws.resume());
  await once(ws, "open");
  symlinkSync(socket, temp);
  renameSync(temp, link);
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (stopping) break;
    await new Promise((resolve, reject) => ws.send(line, (err) => (err ? reject(err) : resolve())));
  }
  shutdown();
}
run().catch((err) => shutdown(err.message));
