// @vitest-environment jsdom
import { useMemo, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterPlatformWorkbenchState } from "../ui/use-character-platform-workbench";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const observed = vi.hoisted(() => ({ binding: null as CharacterShaperBinding | null, workbench: null as CharacterPlatformWorkbenchState | null,
  rows: new Map<string, string>(), documentLoads: 0, locks: [] as string[][] }));
// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
  get: async (key: string) => { if (key === "character-shaper:mounted-authority") observed.documentLoads++; return observed.rows.get(`${namespace}/${key}`) ?? null; },
  set: async (key: string, value: string) => { observed.rows.set(`${namespace}/${key}`, value); },
  delete: async (key: string) => { observed.rows.delete(`${namespace}/${key}`); },
}) }) }));
vi.mock("../../vrm/useStudioVrmPoserController", () => ({ useStudioVrmPoserController: () => {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const dialogRef = useRef<HTMLDivElement>(null);
  const documentLockedBonesRef = useRef<readonly string[]>([]);
  const vrm = useMemo(() => ({ scene: new Group() }), []);
  return { activeModelId: "mounted-authority", status: "ready", vrm, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange, dialogRef, documentLockedBonesRef };
} }));
vi.mock("./StudioCharacterSculptDialog", () => ({ StudioCharacterShaperDialog: ({ binding, onOpenAdvanced }: { binding: CharacterShaperBinding; onOpenAdvanced: () => void }) => {
  observed.binding = binding;
  return <button type="button" onClick={onOpenAdvanced}>고급 편집 열기</button>;
} }));
vi.mock("../../vrm/StudioVrmPoserDialog", () => ({ StudioVrmPoserDialog: ({ h }: { h: StudioVrmPoserHost }) => {
  observed.locks.push([...h.documentLockedBonesRef.current]);
  return <div ref={h.dialogRef}>고급 편집기<div data-studio-vrm-return-slot="true" /></div>;
} }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: ({ controller, binding }: { controller: CharacterPlatformWorkbenchState; binding: CharacterShaperBinding }) => {
  observed.workbench = controller;
  expect(binding).toBe(controller.binding);
  return <span>공유 편집 도구</span>;
} }));

afterEach(() => { cleanup(); observed.binding = null; observed.workbench = null; observed.rows.clear(); observed.documentLoads = 0; observed.locks.length = 0; });

describe("실제 StudioCharacterShaper의 authority 소유", () => {
  it("고급 편집을 연 채 고정 관절이 바뀌면 첫 화면부터 현재 원고의 회전 잠금만 반영한다", async () => {
    render(<StudioCharacterShaper open onClose={() => undefined} onInsert={() => undefined} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const authority = observed.workbench?.authoring.authority;
    if (!authority) throw new Error("캐릭터 편집 문서가 없습니다.");
    const before = authority.getSnapshot().document;
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    await screen.findByRole("button", { name: "기본 편집으로 돌아가기" });
    const fixedControllers = [
      { id: "pin:index", bone: "leftIndexProximal", lockPosition: false, lockRotation: true },
      { id: "pin:foot", bone: "rightFoot", lockPosition: true, lockRotation: false },
    ];
    observed.locks.length = 0;
    act(() => authority.replaceDocument({ ...before, pose: { ...before.pose, fixedControllers } }));
    expect(observed.locks[0]).toEqual(["leftIndexProximal"]);
    observed.locks.length = 0;
    act(() => authority.replaceDocument(before));
    expect(observed.locks[0]).toEqual([]);
  });

  it("Dialog와 Workbench가 같은 binding을 받고 고급 편집·닫기 전환에도 하나의 이력을 유지한다", async () => {
    const props = { open: true, onClose: () => undefined, onInsert: () => undefined };
    const view = render(<StudioCharacterShaper {...props} />);
    await waitFor(() => expect(observed.workbench?.authoring.hydrated).toBe(true));
    const authority = observed.workbench?.authoring.authority;
    act(() => observed.binding?.commitColor("skin", "#123456"));
    await waitFor(() => expect(observed.binding?.history.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "고급 편집 열기" }));
    fireEvent.click(await screen.findByRole("button", { name: "기본 편집으로 돌아가기" }));
    expect(observed.workbench?.authoring.authority).toBe(authority);
    expect(observed.binding?.history.length).toBe(1);
    view.rerender(<StudioCharacterShaper {...props} open={false} />);
    view.rerender(<StudioCharacterShaper {...props} />);
    expect(observed.workbench?.authoring.authority).toBe(authority);
    act(() => observed.binding?.undo());
    await waitFor(() => expect(observed.binding?.history.length).toBe(0));
    expect(observed.workbench?.authoring.snapshot.document.look.colors.skin).toBeNull();
  });
});
