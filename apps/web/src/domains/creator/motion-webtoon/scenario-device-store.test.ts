// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceRead, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { commitScenarioDeviceRecord, readScenarioDeviceRecord, scenarioDeviceKey, ScenarioDeviceScopeChangedError } from "./scenario-device-store";

const auth = useApp.getState();
afterEach(() => useApp.setState({ userId: auth.userId, authGeneration: auth.authGeneration, sessionToken: auth.sessionToken }));

describe("Scenario 기기 저장 권한과 원문 경계", () => {
  it("계정·작품 키의 문자 치환, guest 별칭, 길이 잘림 충돌을 만들지 않는다", () => {
    expect(scenarioDeviceKey("actor:a", "project:a")).not.toBe(scenarioDeviceKey("actor_a", "project_a"));
    expect(scenarioDeviceKey(null, "project")).not.toBe(scenarioDeviceKey("guest", "project"));
    expect(() => scenarioDeviceKey("a".repeat(241))).toThrow();
    expect(() => scenarioDeviceKey("actor\u0000other")).toThrow();
  });

  it("A→B→A 인증 세대 전환 뒤 늦은 CAS가 이전 계정 요청을 다시 살리지 않는다", async () => {
    useApp.setState({ userId: "actor-a", authGeneration: 101 });
    const record = await readScenarioDeviceRecord({ namespace: "scope-test", key: scenarioDeviceKey("actor-a"), maxBytes: 100 });
    useApp.setState({ userId: "actor-b", authGeneration: 102 });
    useApp.setState({ userId: "actor-a", authGeneration: 103 });
    await expect(commitScenarioDeviceRecord(record, "late-content")).rejects.toBeInstanceOf(ScenarioDeviceScopeChangedError);
    expect(await scenarioTestDatabase().kvGet("scope-test", scenarioDeviceKey("actor-a"))).toBeNull();
  });

  it("호출 화면이 사라진 뒤의 쓰기와 UTF-8 바이트 한도 초과를 거절한다", async () => {
    let mounted = true;
    const record = await readScenarioDeviceRecord({ namespace: "scope-test", key: "document", maxBytes: 2, current: () => mounted });
    await expect(commitScenarioDeviceRecord(record, "가")).rejects.toThrow(/크기/u);
    mounted = false;
    await expect(commitScenarioDeviceRecord(record, "ok")).rejects.toBeInstanceOf(ScenarioDeviceScopeChangedError);
    expect(await scenarioTestDatabase().kvGet("scope-test", "document")).toBeNull();
  });

  it("읽기 실패를 빈 정본으로 바꾸지 않고 실제 CAS 불일치는 덮어쓰지 않는다", async () => {
    deviceRead.mockRejectedValueOnce(new Error("read blocked"));
    await expect(readScenarioDeviceRecord({ namespace: "scope-test", key: "document", maxBytes: 100 })).rejects.toThrow("read blocked");
    const first = await readScenarioDeviceRecord({ namespace: "scope-test", key: "document", maxBytes: 100 });
    const second = await readScenarioDeviceRecord({ namespace: "scope-test", key: "document", maxBytes: 100 });
    expect(await commitScenarioDeviceRecord(first, "first")).toBe(true);
    expect(await commitScenarioDeviceRecord(second, "stale")).toBe(false);
    expect(await scenarioTestDatabase().kvGet("scope-test", "document")).toBe("first");
  });
});
