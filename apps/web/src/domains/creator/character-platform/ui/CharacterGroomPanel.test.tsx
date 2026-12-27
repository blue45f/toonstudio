// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { createCharacterDocumentV2 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { buildCharacterGroomRibbon } from "../groom/character-groom-document";
import { CharacterGroomPanel } from "./CharacterGroomPanel";

import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";
import type { CharacterGroomRuntimeState } from "../groom/use-character-groom-runtime";

// 패널이 불러오는 문구 사전(character-platform-i18n)이 모듈 평가 때 등록을 호출하므로 등록 함수도 함께 둔다.
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (_key: string, fallback: string) => fallback, registerI18nLocaleEntries: vi.fn() }));
afterEach(cleanup);

function fixture(options: { readonly supported?: boolean; readonly hydrated?: boolean; readonly anchored?: boolean; readonly anchorAttached?: boolean; readonly notices?: readonly string[]; readonly measureHead?: boolean; readonly compact?: boolean } = {}) {
  const document = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:groom-ui",
    model: { assetId: "model:hero", assetVersion: "1", contentSha256: null, mode: "canonical", topologyFamily: "family:test", topologyRevision: "topology:test", rigRevision: "rig:1", morphRevision: "morph:1", rendererRevision: "renderer:1" },
    compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "manifest:1" },
    recipe: { version: 2, slots: {}, accessories: [], handPose: {} },
    colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
  }));
  const initial = options.anchored ? addCharacterGroomGroup(document.groom, "불러온 두피 헤어") : document.groom;
  const authority = new CharacterAuthoringAuthority({ ...document, groom: options.anchored ? {
    ...initial, groups: initial.groups.map((group) => ({ ...group, scalpRegionId: "scalp:front", guides: group.guides.map((guide) => ({ ...guide,
      points: guide.points.map((point, index) => index === 0 ? { ...point, surfaceAnchor: {
        meshAssetId: "model/scalp", topologyRevision: "topology:scalp", primitiveIndex: 0, triangleIndex: 0,
        barycentric: [1, 0, 0], localNormal: [0, 0, 1],
      } } : point),
    })) })),
  } : initial });
  const runtime: CharacterGroomRuntimeState = {
    supported: options.supported !== false, reason: null, status: "ready", error: null,
    guideCount: 0, triangleCount: 0, skippedGuideCount: 0, retry: vi.fn(),
    readGuideHeadFit: options.measureHead ? () => ({
      source: "mesh", center: [0, 0.1, 0], eyeCenter: [0, 0.02, 0.09], frontSign: 1,
      radiusX: 0.10, radiusY: 0.13, radiusZ: 0.11, faceFront: 0.11,
    }) : undefined,
    attachedGuideIds: options.anchorAttached ? ["groom:guide:1"] : [], notices: options.notices,
  };
  function Harness() {
    const snapshot = useSyncExternalStore(authority.subscribe, authority.getSnapshot, authority.getSnapshot);
    const hook: CharacterAuthoringAuthorityHookResult = {
      authority, snapshot, hydrated: options.hydrated !== false, persistenceStatus: "ready", persistenceError: null,
      dispatch: (command) => authority.dispatch(command), beginPreview: (command) => authority.beginPreview(command),
      cancelPreview: () => authority.cancelPreview(), commitPreview: () => authority.commitPreview(),
      undo: () => authority.undo(), redo: () => authority.redo(), exportJson: () => "", importJson: async () => false,
      saveNow: async () => true, retryRestore: () => undefined, setRuntimeSyncPending: () => undefined,
    };
    return <CharacterGroomPanel authoring={hook} runtime={runtime} previewPrefix="groom-preview/test/"
      compactPreview={options.compact === true && snapshot.previewCommandId?.startsWith("groom-preview/test/") === true} />;
  }
  render(<Harness />);
  return authority;
}

function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }

function input(name: string) { return screen.getByRole<HTMLInputElement>("spinbutton", { name }); }

function enter(name: string, value: string) {
  const field = input(name);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
  return field;
}

function ribbon(authority: CharacterAuthoringAuthority) {
  const snapshot = authority.getSnapshot();
  const group = (snapshot.previewDocument ?? snapshot.document).groom.groups[0];
  const guide = group?.guides[0];
  if (!group || !guide) throw new Error("편집한 헤어 가이드가 없습니다.");
  return buildCharacterGroomRibbon(guide, group.profile);
}

describe("CharacterGroomPanel", () => {
  it("가닥 끝의 음수 입력 중 미완성 값은 미리보기를 보존하고 표시 반올림은 원본을 바꾸지 않는다", () => {
    const authority = fixture();
    click("그룹 추가"); click("헤어 미리보기");
    fireEvent.click(screen.getByText("제어점 좌표"));
    fireEvent.change(screen.getByRole("combobox", { name: "제어점" }), { target: { value: "3" } });
    const x = screen.getByRole<HTMLInputElement>("spinbutton", { name: "X (cm)" });
    fireEvent.change(x, { target: { value: "1.87654321" } });
    fireEvent.blur(x);
    expect(x.value).toBe("1.877");
    fireEvent.change(x, { target: { value: "" } });
    expect(x.value).toBe("");
    const before = authority.getSnapshot().previewDocument?.groom.groups[0].guides[0];
    expect(before?.points[3].position[0]).toBe(0.0187654321);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(x, { target: { value: "-3.5" } });
    fireEvent.blur(x);
    click("헤어 적용");
    const after = authority.getSnapshot().document.groom.groups[0].guides[0];
    expect(after.points.slice(0, 3)).toEqual(before?.points.slice(0, 3));
    expect(after.points[3].position[0]).toBe(-0.035);
  });

  it("cm·각도·퍼센트를 입력해도 저장 단위는 유지하며 다른 값을 조절할 때 표시 반올림이 원본을 바꾸지 않는다", () => {
    const authority = fixture();
    click("그룹 추가");
    expect(input("가닥 폭 (cm)").value).toBe("4.5");
    expect(input("끝 가늘기 (%)").value).toBe("85");
    expect(enter("가닥 폭 (cm)", "6.5").getAttribute("aria-valuetext")).toBe("6.5 cm");
    expect(enter("뿌리 회전 (°)", "-45.123456").value).toBe("-45.123");
    enter("물결 (%)", "27.5");
    enter("끝 가늘기 (%)", "60");
    click("헤어 미리보기");
    const profile = authority.getSnapshot().previewDocument?.groom.groups[0].profile;
    expect(profile).toMatchObject({ baseWidth: 0.065, wave: 0.275, taper: 0.6, rootRotation: -45.123456 / (180 / Math.PI) });
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    click("헤어 적용");
    click("폭 -1cm");
    click("헤어 미리보기");
    expect(authority.getSnapshot().previewDocument?.groom.groups[0].profile.baseWidth).toBe(0.055);
    click("헤어 취소");
    expect(authority.getSnapshot().document.groom.groups[0].profile).toEqual(profile);
    enter("뿌리 회전 (°)", "90");
    click("헤어 미리보기"); click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups[0].profile.rootRotation).toBe(Math.PI / 2);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups[0].profile).toEqual(profile);
    click("다시 실행");
    expect(input("뿌리 회전 (°)").value).toBe("90");
  });

  it("수치가 조절 한계에 가까우면 마지막 단계에서 멈추고 방향을 바꿔 다시 조절할 수 있다", () => {
    const authority = fixture();
    click("그룹 추가");
    enter("가닥 폭 (cm)", "24.5");
    enter("뿌리 회전 (°)", "-179");
    enter("물결 (%)", "98");
    click("폭 +1cm"); click("뿌리 회전 -5°"); click("물결 +5%");
    for (const name of ["폭 +1cm", "뿌리 회전 -5°", "물결 +5%"]) {
      expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
    }
    click("헤어 미리보기");
    const current = () => authority.getSnapshot().previewDocument?.groom.groups[0].profile;
    expect(current()).toMatchObject({ baseWidth: 0.25, rootRotation: -Math.PI, wave: 1 });
    click("폭 -1cm"); click("뿌리 회전 +5°"); click("물결 -5%");
    expect(current()).toMatchObject({ baseWidth: 0.24, wave: 0.95 });
    expect(current()?.rootRotation).toBeCloseTo(-175 * Math.PI / 180, 12);
  });

  it("헤어 영역의 휠과 폭 단축키만 처리하고 입력란·확대·일반 스크롤과 취소 이력을 보존한다", () => {
    const authority = fixture();
    click("그룹 추가"); click("헤어 미리보기");
    const panel = screen.getByRole("region", { name: "헤어 가이드 편집" });
    const width = screen.getByRole("spinbutton", { name: "가닥 폭 (cm)" });
    const profile = () => authority.getSnapshot().previewDocument?.groom.groups[0].profile;
    const saved = profile();
    const wheel = { deltaY: -80, cancelable: true };
    expect(fireEvent.wheel(panel, wheel)).toBe(true);
    expect(fireEvent.wheel(panel, { ...wheel, shiftKey: true, ctrlKey: true })).toBe(true);
    expect(fireEvent.wheel(document.body, { ...wheel, altKey: true })).toBe(true);
    expect(fireEvent.wheel(width, { ...wheel, altKey: true })).toBe(true);
    width.focus();
    expect(fireEvent.wheel(panel, { ...wheel, shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(width, { key: "-" })).toBe(true);
    width.blur();
    expect(profile()).toEqual(saved);
    expect(fireEvent.wheel(panel, { ...wheel, shiftKey: true })).toBe(false);
    expect(fireEvent.wheel(panel, { ...wheel, altKey: true })).toBe(false);
    expect(fireEvent.keyDown(panel, { key: "=" })).toBe(false);
    expect(profile()).toMatchObject({ lengthScale: 1.2, curl: 0.05, baseWidth: 0.055 });
    expect(width.getAttribute("aria-valuetext")).toBe("5.5 cm");
    fireEvent.keyDown(panel, { key: "-" });
    click("길이 -0.2"); click("말림 -5%");
    expect(profile()).toEqual(saved);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "말림 -5%" }).disabled).toBe(true);
    click("헤어 취소");
    expect(authority.getSnapshot().canUndo).toBe(false);
  });

  it("작은 화면에서 가닥을 보며 여섯 항목을 조절하고 적용 한 번만 기록한다", () => {
    const authority = fixture({ compact: true, measureHead: true });
    click("그룹 추가"); click("정수리");
    const before = authority.getSnapshot().document;
    const previous = authority.getSnapshot().previewDocument?.groom.groups[0];
    if (!previous) throw new Error("가닥 미리보기가 필요해요.");
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "미리보기에서 조절할 값" });
    expect(Array.from(select.options, item => item.value)).toEqual(["lengthScale", "baseWidth", "curl", "wave", "taper", "rootRotation"]);
    const initial = ribbon(authority);
    const adjust = (value: string, step: string) => {
      fireEvent.change(select, { target: { value } });
      click(step);
      expect(authority.getSnapshot().document).toBe(before);
      expect(authority.getSnapshot().canUndo).toBe(false);
      expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.guides).toEqual(previous.guides);
      expect(screen.queryByRole("spinbutton")).toBeNull();
    };
    adjust("lengthScale", "길이 +0.2");
    adjust("baseWidth", "폭 +1cm");
    adjust("curl", "말림 +5%");
    adjust("wave", "물결 +5%");
    adjust("taper", "끝 가늘기 -5%");
    adjust("rootRotation", "뿌리 회전 -5°");
    const next = authority.getSnapshot().previewDocument?.groom;
    const profile = next?.groups[0]?.profile;
    for (const key of ["lengthScale", "baseWidth", "curl", "wave", "taper", "rootRotation"] as const) {
      expect(profile?.[key]).not.toBe(previous.profile[key]);
    }
    expect(ribbon(authority)).not.toEqual(initial);
    click("헤어 적용");
    expect(authority.getSnapshot().document.groom).toEqual(next);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom).toEqual(before.groom);
    expect(authority.getSnapshot().canUndo).toBe(false);
    click("다시 실행");
    expect(authority.getSnapshot().document.groom).toEqual(next);
    click("왼쪽"); click("뿌리 회전 +5°"); click("헤어 취소");
    expect(authority.getSnapshot().document.groom).toEqual(next);
  });

  it("작은 화면에서 미리보기를 편집하면 초안을 이어가고 적용·취소는 원본과 이력을 구분한다", () => {
    const authority = fixture({ compact: true });
    click("그룹 추가"); click("가이드 추가"); click("헤어 미리보기");
    expect(screen.queryByRole("button", { name: "그룹 추가" })).toBeNull();
    click("헤어 가이드 편집");
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(screen.getByRole("combobox", { name: "헤어 가이드" }).querySelectorAll("option")).toHaveLength(2);
    expect(authority.getSnapshot().canUndo).toBe(false);
    click("헤어 미리보기"); click("헤어 적용");
    const savedGroom = authority.getSnapshot().document.groom;
    expect(savedGroom.groups[0]?.guides).toHaveLength(2);
    click("가이드 추가"); click("헤어 미리보기"); click("헤어 취소");
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document.groom).toEqual(savedGroom);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
  });

  it("부착된 임포트 가이드의 profile·표시를 V3 preview/apply/undo로 편집하며 앵커 원본을 보존한다", () => {
    const authority = fixture({ anchored: true, anchorAttached: true });
    const anchor = authority.getSnapshot().document.groom.groups[0]?.guides[0]?.points[0]?.surfaceAnchor;
    expect(screen.getByText(/머리카락이 머리에 붙었어요/).textContent).toContain("자동 재투영은 지원하지 않아요");
    expect(screen.getByRole("spinbutton", { name: "길이 배율" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByText("제어점 좌표"));
    expect(screen.getByRole("group", { name: "선택 가이드 곡선" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("spinbutton", { name: "길이 배율" }), { target: { value: "1.6" } });
    click("헤어 미리보기"); click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups[0]?.profile.lengthScale).toBe(1.6);
    expect(authority.getSnapshot().document.groom.groups[0]?.guides[0]?.points[0]?.surfaceAnchor).toEqual(anchor);
    fireEvent.click(screen.getByRole("switch", { name: "그룹 표시" }));
    click("헤어 미리보기"); click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups[0]?.visible).toBe(false);
    click("저작 실행 취소"); click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups[0]?.visible).toBe(true);
    expect(authority.getSnapshot().document.groom.groups[0]?.profile.lengthScale).toBe(1);
  });

  it("확인되지 않은 두피 토폴로지는 부착 완료로 표시하지 않고 구체적인 복구 제한을 알린다", () => {
    fixture({ anchored: true, notices: ["두피 토폴로지가 원본과 다릅니다. 원래 모델을 복원해 주세요."] });
    expect(screen.queryByText(/머리카락이 머리에 붙었어요/)).toBeNull();
    expect(screen.getByText(/두피 토폴로지가 원본과 다릅니다/)).toBeTruthy();
    expect(screen.getByText(/토폴로지가 다르거나 앵커가 여러 점이거나/)).toBeTruthy();
  });

  it("그룹·가이드를 추가하고 실제 미리보기 좌표를 수정한 뒤 취소하면 원본을 유지한다", () => {
    const authority = fixture();
    click("그룹 추가"); click("가이드 추가"); click("헤어 미리보기");
    const first = ribbon(authority);
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.guides).toHaveLength(2);
    fireEvent.change(screen.getByRole("spinbutton", { name: "길이 배율" }), { target: { value: "1.6" } });
    expect([...ribbon(authority).positions]).not.toEqual([...first.positions]);
    fireEvent.change(screen.getByRole("spinbutton", { name: "말림 (%)" }), { target: { value: "60" } });
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.profile.curl).toBe(0.6);
    click("헤어 취소");
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    expect(authority.getSnapshot().canUndo).toBe(false);
  });

  it("그룹·가이드 복제·삭제와 제어점 수정을 실제 원본에 적용하고 실행 취소한다", () => {
    const authority = fixture();
    click("그룹 추가"); click("가이드 복제");
    fireEvent.click(screen.getByText("제어점 좌표"));
    fireEvent.change(screen.getByRole("spinbutton", { name: "X (cm)" }), { target: { value: "8" } });
    click("헤어 미리보기");
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.guides[1]?.points[0]?.position[0]).toBe(0.08);
    click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups[0]?.guides).toHaveLength(2);
    click("가이드 삭제"); click("그룹 복제"); click("헤어 미리보기"); click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(2);
    click("그룹 삭제"); click("헤어 미리보기"); click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(1);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(2);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(1);
    expect(authority.getSnapshot().document.groom.groups[0]?.guides[1]?.points[0]?.position[0]).toBe(0.08);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
  });

  it.each([{ supported: false }, { hydrated: false }])("모델 지원과 복원 완료를 확인하기 전에는 편집하지 않는다: %j", (options) => {
    const authority = fixture(options);
    const button = screen.getByRole("button", { name: "그룹 추가" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
  });

  it("편집 패널을 닫으면 미확정 메시 미리보기를 취소한다", () => {
    const authority = fixture();
    click("그룹 추가"); click("헤어 미리보기");
    expect(authority.getSnapshot().previewDocument).not.toBeNull();
    cleanup();
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
  });

  it("유효하지 않은 길이를 오류로 알리고 마지막 유효 가이드와 미리보기를 지킨다", () => {
    const authority = fixture();
    click("그룹 추가"); click("헤어 미리보기");
    const control = screen.getByRole<HTMLInputElement>("spinbutton", { name: "길이 배율" });
    fireEvent.change(control, { target: { value: "" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(control.value).toBe("");
    fireEvent.blur(control);
    expect(control.value).toBe("1");
    fireEvent.change(control, { target: { value: "0" } });
    expect(screen.getByRole("alert").textContent).toContain("범위");
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.profile.lengthScale).toBe(1);
    expect(ribbon(authority).indices.length).toBeGreaterThan(0);
  });

  it("정수리의 잔머리는 실제 가닥과 메시를 바꾸고 하나의 이력으로 적용한다", () => {
    const authority = fixture({ measureHead: true });
    click("그룹 추가");
    click("헤어 미리보기");
    const flat = ribbon(authority);
    const preview = authority.getSnapshot().previewDocument?.groom;
    click("정수리");
    expect(screen.getByRole("button", { name: "정수리" }).getAttribute("aria-pressed")).toBe("true");
    const crown = ribbon(authority);
    expect(crown.positions).not.toEqual(flat.positions);
    expect(crown.uvs).not.toEqual(flat.uvs);
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.guides[0].guideId)
      .toBe(preview?.groups[0]?.guides[0].guideId);
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    click("길이 +0.2"); click("말림 +5%"); click("폭 +1cm");
    expect(screen.getByRole("button", { name: "정수리" }).getAttribute("aria-pressed")).toBe("true");
    click("헤어 적용");
    const applied = authority.getSnapshot().document.groom;
    expect(applied.groups[0]?.profile.lengthScale).toBe(1.2);
    expect(applied.groups[0]?.profile.curl).toBe(0.05);
    expect(applied.groups[0]?.profile.baseWidth).toBeCloseTo(0.055, 6);
    expect(applied.groups[0]?.guides[0].points).toHaveLength(5);
    click("저작 실행 취소");
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    click("다시 실행");
    expect(authority.getSnapshot().document.groom).toEqual(applied);
  });

  it("앞·옆·뒤 가닥을 골라 실제 두상에 맞추고 휴대폰에서 취소하면 확정한 가닥만 남긴다", () => {
    const authority = fixture({ compact: true, measureHead: true });
    click("그룹 추가"); click("오른쪽");
    expect(screen.queryByRole("button", { name: "그룹 추가" })).toBeNull();
    const side = authority.getSnapshot().previewDocument?.groom.groups[0]?.guides[0];
    expect(side?.points.at(-1)?.position[0]).toBeGreaterThan(0.04);
    click("헤어 적용");
    const before = authority.getSnapshot().document.groom;
    for (const name of ["왼쪽", "앞머리", "뒷머리"]) {
      click(name);
      const next = authority.getSnapshot().previewDocument?.groom.groups[0]?.guides[0];
      expect(next?.points).not.toEqual(side?.points);
      if (name === "왼쪽") expect(next?.points.at(-1)?.position[0]).toBeLessThan(-0.04);
      if (name === "뒷머리") expect(next?.points.at(-1)?.position[2]).toBeLessThan(-0.10);
      click("헤어 취소");
      expect(authority.getSnapshot().document.groom).toEqual(before);
    }
  });

  it("두상을 잴 수 없거나 이미 두피에 붙은 가닥에는 위치 변경을 제안하지 않는다", () => {
    fixture();
    click("그룹 추가");
    expect(screen.queryByRole("group", { name: "가닥 모양" })).toBeNull();
    cleanup();
    fixture({ measureHead: true, anchored: true, anchorAttached: true });
    expect(screen.queryByRole("group", { name: "가닥 모양" })).toBeNull();
    expect(screen.queryByText(/DynamicBone|실시간.*보정/)).toBeNull();
  });
});
