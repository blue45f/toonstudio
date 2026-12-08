import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { ConflictException, NotFoundException } from "@nestjs/common";
import { parseScenarioToNodeGraph } from "@toonstudio/contracts/scenario-node-pipeline";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { StudioScenarioNodeService } from "./studio-scenario-node.service";
import { PostgresScenarioProjectRepository, scenarioHash, type ScenarioSqlPool } from "./studio-scenario-project.repository";
import { StudioScenarioRuntimeGateway } from "./studio-scenario-runtime-gateway";

const url = process.env.TEST_DATABASE_URL;
if (process.env.CI && !url) throw new Error("시나리오 저장소 검증에는 격리 TEST_DATABASE_URL이 필요합니다.");
const schema = `scenario_${randomUUID().replaceAll("-", "")}`;
const sql = (source: string) => source.replaceAll("public.", `"${schema}".`);
const migration = readFileSync(new URL("../../platform/database/migrations/0156_studio_scenario_project.sql", import.meta.url), "utf8");
const make = () => parseScenarioToNodeGraph({ title: "같은 제목", rawScenarioText: "S#1. 역 (낮)\n주은: 원고를 보존해.\n\nS#2. 광장 (밤)\n도윤: 다음 장면으로." });
const env = { NODE_ENV: "production", STUDIO_COMFYUI_API_URL: "https://comfy.example.com" };

/** 격리된 실제 Postgres만 사용하며 외부 생성은 네트워크 대신 함수 경계에서 모의한다. */
describe.skipIf(!url)("시나리오 원고·실행 영수증 실제 Postgres", () => {
  let pool: Pool; let scoped: ScenarioSqlPool; let repository: PostgresScenarioProjectRepository;
  let service: StudioScenarioNodeService; let gateway: StudioScenarioRuntimeGateway; let created = false;
  beforeAll(async () => {
    validatePostgresIntegrationUrl(url); pool = new Pool({ connectionString: url, max: 6 });
    await pool.query(`CREATE SCHEMA "${schema}"`); created = true;
    await pool.query(`CREATE TABLE "${schema}"."user" (id TEXT PRIMARY KEY)`);
    await pool.query(`INSERT INTO "${schema}"."user" (id) VALUES ('owner'), ('other')`);
    scoped = { query: (text, values) => pool.query(sql(text), values), connect: async () => { const client = await pool.connect(); return { query: (text, values) => client.query(sql(text), values), release: () => client.release() }; } };
    repository = new PostgresScenarioProjectRepository(scoped);
    await expect(repository.ready()).rejects.toThrow("scenario-schema-unavailable");
    await pool.query(sql(migration)); await repository.ready();
  });
  beforeEach(async () => {
    vi.restoreAllMocks(); await pool.query(`TRUNCATE "${schema}".studio_scenario_project CASCADE`);
    gateway = new StudioScenarioRuntimeGateway(); vi.spyOn(gateway, "submitComfyWorkflow").mockResolvedValue({ promptId: "provider-job-1", origin: "https://comfy.example.com" });
    service = new StudioScenarioNodeService(repository, gateway);
  });
  afterAll(async () => { if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`); await pool?.end(); });

  it("migration 재실행은 원고·리비전을 보존하고 PUBLIC 접근을 허용하지 않는다", async () => {
    const graph = make(); await repository.save("owner", graph, 0); await pool.query(sql(migration));
    expect((await repository.get("owner", graph.projectId))?.graph).toEqual(graph);
    const acl = await pool.query<{ grants: number }>(`SELECT count(*)::int AS grants FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE n.nspname = $1 AND c.relname IN ('studio_scenario_project', 'studio_scenario_dispatch') AND a.grantee = 0`, [schema]);
    expect(acl.rows[0]?.grants).toBe(0);
  });
  it("같은 제목의 두 계정과 같은 프로젝트 ID까지 각각 보존하고 재시작 뒤에도 조회한다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    await repository.save("other", { ...graph, title: "다른 계정의 원고" }, 0);
    const restarted = new PostgresScenarioProjectRepository(scoped);
    expect((await restarted.get("owner", graph.projectId))?.graph.title).toBe("같은 제목");
    expect((await restarted.get("other", graph.projectId))?.graph.title).toBe("다른 계정의 원고");
    const unique = make(); await restarted.save("owner", unique, 0);
    expect((await restarted.list("owner")).projects).toHaveLength(2);
    expect((await restarted.list("other")).projects).toHaveLength(1);
  });
  it("다른 계정의 원고 조회·수정은 내용을 노출하지 않고 404로 거절한다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    await expect(service.getProject("other", graph.projectId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.chatEditScene("other", { projectId: graph.projectId, expectedRevision: 1, chatInstruction: "1씬 밤으로" })).rejects.toBeInstanceOf(NotFoundException);
    expect((await repository.get("owner", graph.projectId))?.revision).toBe(1);
  });
  it("서로 다른 동시 저장 중 한 건만 CAS 성공하며 응답 유실의 동일 PUT은 재생한다", async () => {
    const graph = make(); const initial = await repository.save("owner", graph, 0);
    expect(await repository.save("owner", graph, 0)).toEqual(initial);
    const results = await Promise.allSettled([repository.save("owner", { ...graph, title: "창 A" }, 1), repository.save("owner", { ...graph, title: "창 B" }, 1)]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((item) => item.status === "rejected")).toHaveLength(1);
    const latest = await repository.get("owner", graph.projectId); expect(latest?.revision).toBe(2);
    await expect(service.saveProject("owner", graph.projectId, { graph, expectedRevision: 1 })).rejects.toBeInstanceOf(ConflictException);
    expect(await repository.get("owner", graph.projectId)).toEqual(latest);
  });
  it("서비스 재생성 뒤 원문·수정·리테이크를 불러오고 잘못된 숫자는 저장하지 않는다", async () => {
    const parsed = await service.parseScenario("owner", { title: "새 시나리오", rawScenarioText: make().sourceText });
    const id = parsed.graph.projectId;
    const appended = await service.manageDirectorShotRetake("owner", { projectId: id, expectedRevision: 1, action: "append", shotId: "scene-1-shot-1" });
    expect(appended.graph.scenes[0]?.shots[0]?.retakes).toHaveLength(2);
    const edited = await service.chatEditScene("owner", { projectId: id, expectedRevision: 2, chatInstruction: "1씬 밤으로" });
    expect(edited.graph.scenes[0]?.shots[0]?.retakes).toHaveLength(3);
    await expect(service.manageDirectorShotRetake("owner", { projectId: id, expectedRevision: 3, action: "select", shotId: "scene-1-shot-1", versionIndex: "invalid" })).rejects.toMatchObject({ status: 400 });
    const restarted = new StudioScenarioNodeService(new PostgresScenarioProjectRepository(scoped), gateway);
    expect(await restarted.getProject("owner", id)).toEqual({ graph: edited.graph, revision: 3, updatedAtIso: edited.updatedAtIso });
  });
  it("같은 멱등키를 동시에 보내도 외부 생성은 한 번이며 새 인스턴스에서 영수증을 재생한다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    const input = { projectId: graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" };
    let release: (result: { promptId: string; origin: string }) => void = () => { throw new Error("not waiting"); };
    vi.mocked(gateway.submitComfyWorkflow).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const first = service.dispatchComfyContiWorkflow("owner", input, "concurrent-key", undefined, env);
    await vi.waitFor(() => expect(gateway.submitComfyWorkflow).toHaveBeenCalledTimes(1));
    const replay = await service.dispatchComfyContiWorkflow("owner", input, "concurrent-key", undefined, env);
    expect(replay).toMatchObject({ state: "submitting", replayed: true });
    release({ promptId: "complete-job", origin: "https://comfy.example.com" });
    expect((await first).state).toBe("accepted");
    const restarted = new StudioScenarioNodeService(new PostgresScenarioProjectRepository(scoped), gateway);
    expect(await restarted.dispatchComfyContiWorkflow("owner", input, "concurrent-key", undefined, env)).toMatchObject({ state: "accepted", promptId: "complete-job", replayed: true });
    expect(gateway.submitComfyWorkflow).toHaveBeenCalledTimes(1);
    await expect(restarted.getDispatch("other", replay.requestId)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("같은 키의 다른 입력·동시 다른 키·저장 revision 변경은 제출 전에 막는다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    const input = { userId: "owner", projectId: graph.projectId, revision: 1, keyHash: scenarioHash("first-key"), requestHash: scenarioHash("request") };
    await repository.claimDispatch(input);
    await expect(repository.claimDispatch({ ...input, requestHash: scenarioHash("different") })).rejects.toMatchObject({ code: "key-reused" });
    await expect(repository.claimDispatch({ ...input, keyHash: scenarioHash("second-key") })).rejects.toMatchObject({ code: "dispatch-busy" });
    await repository.save("owner", { ...graph, title: "새 저장본" }, 1);
    await expect(repository.claimDispatch({ ...input, keyHash: scenarioHash("third-key") })).rejects.toMatchObject({ code: "revision-conflict" });
    expect(gateway.submitComfyWorkflow).not.toHaveBeenCalled();
  });
  it("timeout과 중단 후 모호한 제출 기록은 만료·재시작 후에도 다시 보내지 않는다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    const input = { projectId: graph.projectId, expectedRevision: 1, cutId: "scene-1-cut-1" };
    vi.mocked(gateway.submitComfyWorkflow).mockRejectedValue(new Error("timeout"));
    const first = await service.dispatchComfyContiWorkflow("owner", input, "timeout-key", undefined, env);
    expect(first.state).toBe("unknown");
    const second = await new StudioScenarioNodeService(new PostgresScenarioProjectRepository(scoped), gateway).dispatchComfyContiWorkflow("owner", input, "timeout-key", undefined, env);
    expect(second.state).toBe("unknown"); expect(gateway.submitComfyWorkflow).toHaveBeenCalledTimes(1);
    const abandoned = await repository.claimDispatch({ userId: "owner", projectId: graph.projectId, revision: 1, keyHash: scenarioHash("abandoned"), requestHash: scenarioHash("abandoned-request") });
    await pool.query(`UPDATE "${schema}".studio_scenario_dispatch SET created_at = clock_timestamp() - interval '61 seconds' WHERE id = $1`, [abandoned.requestId]);
    expect((await repository.getDispatch("owner", abandoned.requestId))?.state).toBe("unknown");
  });
  it("계정당 프로젝트 개수와 서버 실행 상한을 트랜잭션에서 제한한다", async () => {
    const graph = make(); await repository.save("owner", graph, 0);
    await pool.query(`INSERT INTO "${schema}".studio_scenario_project (user_id, project_id, revision, graph, graph_hash) SELECT 'owner', 'limit-' || x, 1, $1::jsonb, 'test' FROM generate_series(1, 99) x`, [JSON.stringify(graph)]);
    await expect(repository.save("owner", make(), 0)).rejects.toMatchObject({ code: "project-limit" });
    for (let index = 0; index < 10; index += 1) {
      const job = await repository.claimDispatch({ userId: "owner", projectId: graph.projectId, revision: 1, keyHash: scenarioHash(`rate-${index}`), requestHash: scenarioHash(`request-${index}`) });
      await repository.completeDispatch("owner", job.requestId, { promptId: `prompt-${index}`, origin: "https://comfy.example.com" });
    }
    await expect(repository.claimDispatch({ userId: "owner", projectId: graph.projectId, revision: 1, keyHash: scenarioHash("eleventh"), requestHash: scenarioHash("eleventh") })).rejects.toMatchObject({ code: "dispatch-limit" });
  });
});
