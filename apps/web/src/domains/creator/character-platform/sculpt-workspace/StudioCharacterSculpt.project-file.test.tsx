// @vitest-environment jsdom
/**
 * 프로젝트 파일 열기·저장이 도는 동안 셰이퍼 표면이 모델·캐릭터 전환을 막는지 — 실제 StudioCharacterShaper가
 * 대화상자·저작 도구에 넘기는 바인딩과 호스트를 본다(프로젝트 파일 상태만 고정한다).
 */
import { useMemo, useRef, useState } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterProjectFileControl } from "./use-character-project-file";
import type { CharacterPlatformWorkbenchState } from "../ui/use-character-platform-workbench";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const observed = vi.hoisted(() => ({
  dialog: null as { readonly h: StudioVrmPoserHost; readonly binding: CharacterShaperBinding } | null,
  workbench: null as { readonly binding: CharacterShaperBinding; readonly controller: CharacterPlatformWorkbenchState } | null,
  lockReason: null as string | null,
  rows: new Map<string, string>(),
  load: { calls: [] as unknown[] },
}));

// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
  get: async (key: string) => observed.rows.get(`${namespace}/${key}`) ?? null,
  set: async (key: string, value: string) => { observed.rows.set(`${namespace}/${key}`, value); },
  delete: async (key: string) => { observed.rows.delete(`${namespace}/${key}`); },
}) }) }));
vi.mock("../../vrm/useStudioVrmPoserController", () => ({ useStudioVrmPoserController: () => {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const dialogRef = useRef<HTMLDivElement>(null);
  const vrm = useMemo(() => ({ scene: new Group() }), []);
  return {
    activeModelId: "project-lock-model", status: "ready", vrm, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange, dialogRef,
    libraryEntries: [{ id: "project-lock-model", name: "잠금 모델", source: "sample" }, { id: "other-model", name: "다른 모델", source: "sample" }],
    loadModelFromLibraryEntry: (entry: unknown) => { observed.load.calls.push(entry); },
  };
} }));
vi.mock("./StudioCharacterSculptDialog", () => ({ StudioCharacterShaperDialog: ({ h, binding }: { h: StudioVrmPoserHost; binding: CharacterShaperBinding }) => {
  observed.dialog = { h, binding };
  return null;
} }));
vi.mock("../../vrm/StudioVrmPoserDialog", () => ({ StudioVrmPoserDialog: () => null }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: ({ controller, binding }: { controller: CharacterPlatformWorkbenchState; binding: CharacterShaperBinding }) => {
  observed.workbench = { controller, binding };
  return null;
} }));
vi.mock("./use-character-project-file", async (importOriginal) => ({
  ...await importOriginal<typeof import("./use-character-project-file")>(),
  useCharacterProjectFile: (): CharacterProjectFileControl => ({
    busy: observed.lockReason !== null, busyReason: observed.lockReason, cancellable: false, status: null, review: null,
    saveDisabledReason: null, openDisabledReason: null,
    save: () => undefined, openFile: () => undefined, confirmOpen: () => undefined, cancelReview: () => undefined, cancelTask: () => undefined, dismiss: () => undefined,
  }),
}));

afterEach(() => {
  cleanup();
  observed.dialog = null;
  observed.workbench = null;
  observed.lockReason = null;
  observed.rows.clear();
  observed.load.calls.length = 0;
});

const props = { open: true, onClose: () => undefined, onInsert: () => undefined };

describe("StudioCharacterShaper — project file lock", () => {
  it("locks the library, model picker and model loads while a project file task runs", async () => {
    observed.lockReason = "프로젝트 파일을 여는 중이에요. 끝날 때까지 캐릭터를 바꿀 수 없어요.";
    render(<StudioCharacterShaper {...props} />);
    await waitFor(() => expect(observed.workbench?.controller.authoring.hydrated).toBe(true));
    expect(observed.dialog?.binding.busyReason).toBe(observed.lockReason);
    expect(observed.dialog?.binding.modelSwitchLockReason).toBe(observed.lockReason);
    // 대화상자와 공유 저작 도구는 같은 바인딩을 본다.
    expect(observed.workbench?.binding).toBe(observed.dialog?.binding);
    expect(observed.workbench?.controller.binding).toBe(observed.workbench?.binding);
    observed.dialog?.h.loadModelFromLibraryEntry({ id: "other-model", name: "다른 모델", source: "sample", createdAt: 0, updatedAt: 0, thumbnail: null });
    expect(observed.load.calls).toEqual([]);
  });

  it("passes the workbench binding and model loads through untouched when no task runs", async () => {
    render(<StudioCharacterShaper {...props} />);
    await waitFor(() => expect(observed.workbench?.controller.authoring.hydrated).toBe(true));
    expect(observed.dialog?.binding.modelSwitchLockReason ?? null).toBeNull();
    expect(observed.workbench?.binding).toBe(observed.workbench?.controller.binding);
    const entry = { id: "other-model", name: "다른 모델", source: "sample", createdAt: 0, updatedAt: 0, thumbnail: null } as const;
    observed.dialog?.h.loadModelFromLibraryEntry(entry);
    expect(observed.load.calls).toHaveLength(1);
    expect(observed.load.calls[0]).toBe(entry);
  });
});
