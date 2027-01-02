import "reflect-metadata";

import { ForbiddenException, Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { configureCors } from "../../config/cors";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

import type { AddressInfo } from "node:net";

vi.mock("./admin-types", async (original) => ({
  ...await original<typeof import("./admin-types")>(),
  requireAdminUser: async (id: string) => {
    if (id !== "synthetic-admin" && id !== "synthetic-operator") throw new ForbiddenException();
    return { id, role: id === "synthetic-admin" ? "admin" : "operator" };
  },
}));

const exportUsersCsv = vi.fn().mockResolvedValue({ csv: '\uFEFF"ID","Name"\n"synthetic-row","Example"', exportedCount: 5000, truncated: true });
const exportRevenueCsv = vi.fn().mockResolvedValue({ csv: '"ID","Amount"\n"synthetic-event","100"', exportedCount: 1, truncated: false });

@Module({
  controllers: [AdminController],
  providers: [{ provide: AdminService, useValue: { exportUsersCsv, exportRevenueCsv } }],
})
class CsvTestModule {}

describe("real Nest admin CSV HTTP contract (synthetic data only)", () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    app = await NestFactory.create(CsvTestModule, { logger: false });
    configureCors(app, { NODE_ENV: "production" });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/admin`;
  });
  afterAll(async () => { await app.close(); });

  it("keeps member exports private and transmits truncation as headers and a filename", async () => {
    for (const id of ["synthetic-operator", ""]) {
      const denied = await fetch(`${base}/users/export/csv`, { headers: id ? { "x-user-id": id } : {} });
      expect(denied.status).toBe(403);
      await denied.text();
    }
    expect(exportUsersCsv).not.toHaveBeenCalled();
    const response = await fetch(`${base}/users/export/csv`, {
      headers: { "x-user-id": "synthetic-admin", Origin: "https://www.toonstudio.cloud" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="members-partial-5000.csv"');
    expect(response.headers.get("x-admin-csv-truncated")).toBe("true");
    expect(response.headers.get("x-admin-csv-exported-count")).toBe("5000");
    expect(response.headers.get("access-control-expose-headers")).toContain("x-admin-csv-truncated");
    expect(await response.text()).toBe('"ID","Name"\n"synthetic-row","Example"');
  });

  it("preserves an operator's existing revenue export contract and complete filename", async () => {
    const response = await fetch(`${base}/revenue/export/csv`, { headers: { "x-user-id": "synthetic-operator" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="revenue_ledger.csv"');
    expect(response.headers.get("x-admin-csv-truncated")).toBe("false");
    expect(response.headers.get("x-admin-csv-exported-count")).toBe("1");
    expect(await response.text()).toBe('"ID","Amount"\n"synthetic-event","100"');
  });
});
