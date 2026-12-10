import { describe, expect, it } from "vitest";
import { compileStudioBg3dSkpOnClick, resolveStudioBg3dSkpActionValue, sampleStudioBg3dSkpActionProgress } from "./studio-bg3d-skp-onclick";
import { parseStudioBg3dSkpInteractionState, stepStudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";

describe("외부 코드를 실행하지 않는 OnClick 상태 해석", () => {
  it.each([["ANIMATE", 0.5], ["ANIMATESLOW", 1], ["ANIMATEFAST", 0.25], ["SET", 0]] as const)("%s의 공개된 지속 시간과 상태 순환", (name, duration) => {
    const program = compileStudioBg3dSkpOnClick(`${name}("RotZ",0,90,180)`);
    if (!program.ok || !program.actions[0]) throw new Error("동작을 읽지 못했어요.");
    const action = program.actions[0];
    expect(action.durationSeconds).toBe(duration);
    expect([0, 1, 2, 3, 4].map((clicks) => resolveStudioBg3dSkpActionValue(action, 90, clicks))).toEqual([90, 180, 0, 90, 180]);
    expect(resolveStudioBg3dSkpActionValue(action, 45, 1)).toBe(0);
  });
  it("단일 SET 값과 여러 축·사용자 지정 시간을 읽는다", () => {
    const fixed = compileStudioBg3dSkpOnClick('SET("X",10)');
    expect(fixed.ok).toBe(true);
    const custom = compileStudioBg3dSkpOnClick("= ANIMATECUSTOM('RotZ',2,100,100,0,90); SET(Y,-1e2,2.5)");
    if (!custom.ok) throw new Error(custom.messageKo);
    expect(custom.actions).toHaveLength(2);
    expect(custom.actions[0]).toMatchObject({ durationSeconds: 2, easeIn: 100, easeOut: 100 });
    expect(custom.actions[1]?.states).toEqual([-100, 2.5]);
  });
  it.each([
    'ANIMATE("RotZ",0,parent!angle)', 'ANIMATE("X",0,1+2)', 'ANIMATE("X",0,alert(1))',
    'RUN("X",0,1)', 'SET("URL",0,1)', 'SET("X",1);SET("X",2)', 'SET("X",NaN)',
    'SET("X",1e99)', 'ANIMATECUSTOM("RotZ",61,0,100,0,90)',
  ])("미지원 수식·속성·중복을 일부 실행하지 않는다: %s", (formula) => {
    expect(compileStudioBg3dSkpOnClick(formula).ok).toBe(false);
  });
  it("독립적인 가감속 곡선은 끝점과 단조 증가를 유지한다", () => {
    for (const incoming of [0, 50, 100]) for (const outgoing of [0, 50, 100]) {
      const samples = Array.from({ length: 101 }, (_, index) => sampleStudioBg3dSkpActionProgress(index / 100, incoming, outgoing));
      expect(samples[0]).toBe(0); expect(samples[100]).toBe(1);
      expect(samples.every((value, index) => index === 0 || value >= samples[index - 1])).toBe(true);
    }
  });
});

describe("구성요소 배치별 클릭 상태", () => {
  it("증가·개별 초기화를 원본 상태 변경 없이 수행한다", () => {
    const first = stepStudioBg3dSkpInteractionState(undefined, "0.1");
    const second = stepStudioBg3dSkpInteractionState(first, "0.2");
    expect(first).toEqual({ version: 1, components: [{ path: "0.1", clicks: 1 }] });
    const reset = stepStudioBg3dSkpInteractionState(second, "0.1", true);
    expect(reset?.components).toEqual([{ path: "0.2", clicks: 1 }]);
    expect(stepStudioBg3dSkpInteractionState(reset, "0.2", true)).toBeUndefined();
  });
  it("중복 경로·오염 키·범위 밖 클릭·초과 상태를 저장하지 않는다", () => {
    const item = { path: "0.1", clicks: 1 };
    for (const components of [[item, item], [{ ...item, path: "../x" }], [{ ...item, clicks: -1 }],
      [{ ...item, clicks: 1_000_001 }], [{ ...item, clicks: 0.5 }], [{ ...item, extra: 1 }],
      Array.from({ length: 257 }, (_, index) => ({ path: `0.${index}`, clicks: 1 }))]) {
      expect(parseStudioBg3dSkpInteractionState({ version: 1, components })).toBeNull();
    }
    expect(parseStudioBg3dSkpInteractionState({ version: 2, components: [] })).toBeNull();
    expect(parseStudioBg3dSkpInteractionState(undefined)).toBeUndefined();
  });
});
