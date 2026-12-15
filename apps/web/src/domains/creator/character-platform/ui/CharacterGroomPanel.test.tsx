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

function fixture(options: { readonly supported?: boolean; readonly hydrated?: boolean; readonly anchored?: boolean; readonly anchorAttached?: boolean; readonly notices?: readonly string[]; readonly compact?: boolean } = {}) {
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
    fireEvent.change(screen.getByRole("combobox", { name: "제어점" }), { target: { value: "3" } });
    const x = screen.getByRole<HTMLInputElement>("spinbutton", { name: "X (m)" });
    fireEvent.change(x, { target: { value: "0.0187654321" } });
    fireEvent.blur(x);
    expect(x.value).toBe("0.01877");
    fireEvent.change(x, { target: { value: "" } });
    expect(x.value).toBe("");
    const before = authority.getSnapshot().previewDocument?.groom.groups[0].guides[0];
    expect(before?.points[3].position[0]).toBe(0.0187654321);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(x, { target: { value: "-0.035" } });
    fireEvent.blur(x);
    click("헤어 적용");
    const after = authority.getSnapshot().document.groom.groups[0].guides[0];
    expect(after.points.slice(0, 3)).toEqual(before?.points.slice(0, 3));
    expect(after.points[3].position[0]).toBe(-0.035);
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
    fireEvent.change(screen.getByRole("spinbutton", { name: "말림" }), { target: { value: "0.6" } });
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.profile.curl).toBe(0.6);
    click("헤어 취소");
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document.groom.groups).toHaveLength(0);
    expect(authority.getSnapshot().canUndo).toBe(false);
  });

  it("그룹·가이드 복제·삭제와 제어점 수정을 실제 원본에 적용하고 실행 취소한다", () => {
    const authority = fixture();
    click("그룹 추가"); click("가이드 복제");
    fireEvent.change(screen.getByRole("spinbutton", { name: "X (m)" }), { target: { value: "0.08" } });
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
    fireEvent.change(screen.getByRole("spinbutton", { name: "길이 배율" }), { target: { value: "0" } });
    expect(screen.getByRole("alert").textContent).toContain("범위");
    expect(authority.getSnapshot().previewDocument?.groom.groups[0]?.profile.lengthScale).toBe(1);
    expect(ribbon(authority).indices.length).toBeGreaterThan(0);
  });

  it("SHAPER 50:50 하이브리드 스플라인 다이아몬드 단면 인스펙터와 두피 4구역 UV 보정을 표시한다", () => {
    const authority = fixture();
    click("그룹 추가");
    const inspector = screen.getByTestId("shaper-groom-hybrid-inspector");
    expect(inspector.textContent).toContain("능선 0.8");
    expect(inspector.textContent).toContain("DynamicBone v=0.018");
    const zoneSelect = screen.getByLabelText("두피 UV 구역");
    fireEvent.change(zoneSelect, { target: { value: "2" } });
    expect(inspector.textContent).toContain("UV (0.500, 0.500)");
    fireEvent.click(screen.getByTestId("shaper-groom-shortcut-length"));
    fireEvent.click(screen.getByTestId("shaper-groom-shortcut-curl"));
    fireEvent.click(screen.getByTestId("shaper-groom-shortcut-width"));
    click("헤어 미리보기");
    click("헤어 적용");
    expect(authority.getSnapshot().document.groom.groups[0]?.profile.lengthScale).toBe(1.2);
    expect(authority.getSnapshot().document.groom.groups[0]?.profile.curl).toBe(0.05);
  });
});
