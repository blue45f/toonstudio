// cargo build --locked --manifest-path crates/toonstudio-core-api/Cargo.toml --bin toonstudio-core-api-server
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const binary = process.argv[2] ?? fileURLToPath(new URL(
  "../crates/target/debug/toonstudio-core-api-server", import.meta.url,
));
const upstream = createServer((request, response) => {
  response.end(request.url === "/api/health/capabilities" ? '{"capabilities":{}}' : "ok");
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const sha = "a".repeat(40);
const child = spawn(binary, [], {
  env: {
    CORE_API_HOST: "127.0.0.1", PORT: "0", NODE_ENV: "test",
    CORE_API_SHUTDOWN_ON_STDIN_EOF: "1", RELEASE_SHA: sha,
    LEGACY_API_UPSTREAM_URL: "http://127.0.0.1:" + upstream.address().port,
  },
  stdio: ["pipe", "pipe", "inherit"],
});
const done = once(child, "close");
const rows = [];
const timeout = setTimeout(() => child.kill(), 30000);

async function request(port, head, status) {
  const client = createConnection({ host: "127.0.0.1", port });
  client.setTimeout(5000, () => client.destroy(new Error("응답 시간 초과")));
  client.write(head + "\r\nHost: localhost\r\nConnection: close\r\n\r\n");
  let wire = "";
  for await (const part of client) wire += part.toString();
  assert.equal(wire.split(" ")[1], String(status));
}

try {
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.startsWith("{")) continue;
    const row = JSON.parse(line);
    if (row.event === "toonstudio_core_api_listening") {
      const port = Number(row.addr.split(":").at(-1));
      await request(port, "GET /api/health/live HTTP/1.1", 200);
      await request(port, "GET /api/health/ready HTTP/1.1", 200);
      await request(port, "GET /api/health/capabilities HTTP/1.1", 200);
      await request(port, "GET /api/fortune/capabilities?q=private-sentinel HTTP/1.1", 200);
      await request(port, "GET /private-sentinel HTTP/1.1", 404);
      await request(port, "bad-request", 400);
      await request(port, "POST /api/config HTTP/1.1\r\nContent-Length: 999999999", 413);
      child.stdin.end();
    }
    if (row.event === "core_api_latency") {
      assert.equal(row.release, sha);
      assert.ok(!line.includes("private-sentinel"));
      assert.equal(Object.values(row.bucketsUs).reduce((a, b) => a + b, 0), row.count);
      rows.push(row);
    }
  }
  assert.equal((await done)[0], 0);
  const completed = rows.filter(r => ["rust", "nest", "parse"].includes(r.lane));
  assert.deepEqual(completed.map(r => [r.lane, r.route, r.status, r.count]).sort(), [
    ["nest", "/api/fortune/capabilities", 200, 1],
    ["nest", "/api/health/capabilities", 200, 1],
    ["parse", "-", 400, 1],
    ["parse", "-", 413, 1],
    ["rust", "/api/health/live", 200, 1],
    ["rust", "/api/health/ready", 200, 1],
    ["rust", "/unmatched", 404, 1],
  ]);
  assert.deepEqual(rows.filter(r => r.lane === "upstream").map(r => [r.route, r.count]).sort(), [
    ["/api/fortune/capabilities", 1],
    ["/api/health/capabilities", 1],
    ["/api/health/ready", 1],
  ]);
  console.log("요청 7건의 단일 집계, NestJS 호출 3건의 구간 기록과 경로 익명화 확인");
} finally {
  clearTimeout(timeout);
  child.stdin.end();
  upstream.close();
  upstream.closeAllConnections();
}
