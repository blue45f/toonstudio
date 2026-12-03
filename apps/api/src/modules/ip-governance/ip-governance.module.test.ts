import "reflect-metadata";

import { NestFactory } from "@nestjs/core";
import { expect, it, vi } from "vitest";

import { dbPool } from "../../platform/database";
import { IpGovernanceModule } from "./ip-governance.module";
import { IP_GOVERNANCE_POOL, IpGovernanceRepository } from "./ip-governance.repository";

it("권리 원장 모듈이 공용 PostgreSQL pool을 주입하고 시작 시 DDL을 실행하지 않는다", async () => {
  const query = vi.spyOn(dbPool, "query").mockImplementation(() => {
    throw new Error("모듈 초기화 중에는 SQL을 실행할 수 없습니다.");
  });
  try {
    const context = await NestFactory.createApplicationContext(IpGovernanceModule, { logger: false, abortOnError: false });
    try {
      expect(context.get(IP_GOVERNANCE_POOL)).toBe(dbPool);
      expect(context.get(IpGovernanceRepository)).toBeInstanceOf(IpGovernanceRepository);
      expect(query).not.toHaveBeenCalled();
    } finally {
      await context.close();
    }
  } finally {
    query.mockRestore();
  }
});
