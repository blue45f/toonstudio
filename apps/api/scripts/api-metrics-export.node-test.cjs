// 실행 중인 API와 분리한 프로세스에서 SDK가 실제로 보낸 압축 메시지를 검사한다.
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const test = require("node:test");
const { gunzipSync } = require("node:zlib");
const { require: loadTs } = require("tsx/cjs/api");

test("정상·검증 실패·서버 오류의 지표만 전송하고 원문은 전송하지 않는다", async (t) => {
  const { Controller, Get, Module, BadRequestException } = require("@nestjs/common");
  const { NestFactory } = require("@nestjs/core");
  const { useApitally } = require("apitally/nestjs");
  const { apiMetricsOptions } = loadTs("../src/config/api-metrics.ts", __filename);
  const packets = [];
  const receiver = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    packets.push([request.url, gunzipSync(Buffer.concat(chunks))]);
    response.writeHead(200).end();
  });
  await new Promise(resolve => receiver.listen(0, "127.0.0.1", resolve));
  t.after(() => receiver.close());
  const options = apiMetricsOptions({ NODE_ENV: "development", APITALLY_WRITE_TOKEN: "apt_" + "x".repeat(24) }, "full");
  process.env.NODE_ENV = "development";
  process.env.APITALLY_OTLP_ENDPOINT = "http://127.0.0.1:" + receiver.address().port;
  for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "APITALLY_DISABLED", "OTEL_SDK_DISABLED"]) {
    delete process.env[name];
  }

  class SampleController {
    read() { return { text: "private-sentinel-body" }; }
    invalid() { throw new BadRequestException(["private-sentinel-validation"]); }
    failure() { throw new Error("private-sentinel-exception"); }
  }
  Controller("api/measure")(SampleController);
  for (const name of ["read", "invalid", "failure"]) {
    const proto = SampleController.prototype;
    Get(name + "/:id")(proto, name, Object.getOwnPropertyDescriptor(proto, name));
  }
  class SampleModule {}
  Module({ controllers: [SampleController] })(SampleModule);
  const app = await NestFactory.create(SampleModule, { logger: false });
  useApitally(app, options);
  try {
    await app.listen(0, "127.0.0.1");
    for (const [name, code] of [["read", 200], ["invalid", 400], ["failure", 500]]) {
      const res = await fetch((await app.getUrl()) + "/api/measure/" + name + "/private-sentinel-id?q=private-sentinel-query", {
        headers: { "X-Example": "private-sentinel-header", Cookie: "session=private-sentinel-cookie" },
      });
      assert.equal(res.status, code);
      await res.text();
    }
  } finally {
    await app.close();
  }
  const metrics = Buffer.concat(packets.filter(([path]) => path === "/v1/metrics").map(([, bytes]) => bytes));
  for (const name of ["read", "invalid", "failure"]) assert.ok(metrics.includes("/api/measure/" + name + "/:id"));
  assert.ok(metrics.includes("http.server.request.duration"));
  for (const [path, bytes] of packets) {
    assert.notEqual(path, "/v1/traces");
    assert.ok(!bytes.includes("private-sentinel"));
    assert.ok(!bytes.includes("apitally.request.server_error"));
    assert.ok(!bytes.includes("apitally.request.validation_error"));
  }
});
