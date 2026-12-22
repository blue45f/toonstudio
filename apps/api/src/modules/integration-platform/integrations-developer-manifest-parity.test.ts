import { readFileSync } from "node:fs";
import { request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from "node:http";

import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { describe, expect, it, vi } from "vitest";

import { IntegrationPlatformController } from "./integration-platform.controller";
import { IntegrationPlatformService } from "./integration-platform.service";

// The actual public HTTP handler needs no database/admin lookup.
vi.mock("../admin/admin-types", () => ({ requireAdminUser: vi.fn() }));

@Module({
  controllers: [IntegrationPlatformController],
  providers: [IntegrationPlatformService],
})
class IntegrationManifestParityModule {}

const fixtureBase = new URL(
  "../../../../../crates/toonstudio-core-api/src/routes/fixtures/integrations-developer-manifest",
  import.meta.url,
);

function probe(url: string, method: string, headers?: OutgoingHttpHeaders) {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.setTimeout(2_000, () => req.destroy(new Error("Manifest probe timed out")));
    req.on("error", reject);
    req.end();
  });
}

describe("Rust developer manifest fixture parity", () => {
  it("matches the exact live Nest HTTP bytes, HEAD and cache revalidation", async () => {
    const body = readFileSync(new URL(fixtureBase.href + ".json"));
    const etag = readFileSync(new URL(fixtureBase.href + ".etag"), "utf8");
    const app = await NestFactory.create(IntegrationManifestParityModule, { logger: false });
    app.setGlobalPrefix("api");
    try {
      await app.listen(0, "127.0.0.1");
      const origin = await app.getUrl();
      const url = origin + "/api/integrations/developer-manifest";
      const scenarios = [
        { method: "GET", status: 200, body, headers: {} },
        { method: "GET", status: 200, body, headers: {}, pathname: "/api/Integrations/Developer-Manifest/" },
        { method: "HEAD", status: 200, body: Buffer.alloc(0), headers: {} },
        { method: "GET", status: 304, body: Buffer.alloc(0), headers: { "if-none-match": etag } },
        { method: "GET", status: 304, body: Buffer.alloc(0), headers: { "if-none-match": etag.slice(2) } },
        { method: "GET", status: 304, body: Buffer.alloc(0), headers: { "if-none-match": "*" } },
        {
          method: "GET", status: 304, body: Buffer.alloc(0),
          headers: { "if-none-match": etag, "if-modified-since": "Wed, 21 Oct 2015 07:28:00 GMT" },
        },
        {
          method: "GET", status: 200, body,
          headers: { "if-none-match": etag, "cache-control": "max-age=0, no-cache" },
        },
      ];
      for (const scenario of scenarios) {
        const endpoint = scenario.pathname ? origin + scenario.pathname : url;
        const response = await probe(endpoint, scenario.method, scenario.headers);
        expect(response.status).toBe(scenario.status);
        expect(response.headers["cache-control"]).toBe("public, max-age=300, s-maxage=300");
        expect(response.headers.etag).toBe(etag);
        expect(response.body.equals(scenario.body)).toBe(true);
        if (response.status === 304) {
          expect(response.headers["content-type"]).toBeUndefined();
          expect(response.headers["content-length"]).toBeUndefined();
        } else {
          expect(response.headers["content-type"]).toBe("application/json; charset=utf-8");
          expect(response.headers["content-length"]).toBe(String(body.length));
        }
      }
    } finally {
      await app.close();
    }
  });
});
