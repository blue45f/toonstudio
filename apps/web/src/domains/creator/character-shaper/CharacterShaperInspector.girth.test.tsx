// @vitest-environment jsdom
/**
 * 2D 체형 패드의 둘레 슬라이더가 저장된 관절 비율을 지우지 않는지 — 셰이퍼처럼(documentAuthority) 실제 바인딩과
 * V3 작업대를 붙여, 관절 비율을 실제 컨트롤(비율 정밀 조절 · 실루엣 칩)과 VRoid 등신대 페이로드로 맞춘 뒤 허벅지
 * 굵기만 움직인다.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useMemo, useState } from "react";
import { Group, Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { serializeCharacterDocumentV3 } from "../character-platform/document/character-document-v3";
import { useCharacterPlatformWorkbench } from "../character-platform/ui/use-character-platform-workbench";
import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { STUDIO_VRM_PROPORTION_KEYS, type StudioVrmProportions } from "../vrm/studio-vrm-proportion-core";
import { buildVroidBodyProportionPlan } from "../vrm/studio-vroid-atelier-engine";

import { CharacterShaperInspector } from "./CharacterShaperInspector";
import { useCharacterShaperBinding } from "./useCharacterShaperBinding";

import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    asAsyncKeyValueStore: (namespace: string) => ({
      get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
      set: async (key: string, value: string) => {
        database.rows.set(`${namespace}/${key}`, value);
      },
      delete: async (key: string) => {
        database.rows.delete(`${namespace}/${key}`);
      },
    }),
  }),
}));
vi.mock("./character-shaper-preview", () => ({
  CharacterSlotPreview: ({ title }: { title?: string }) => <svg data-testid="preview" aria-label={title} role="img" />,
}));

type Probe = { readonly h: StudioVrmPoserHost; readonly workbench: ReturnType<typeof useCharacterPlatformWorkbench> };
let latest: Probe | null = null;
const capture = (probe: Probe) => {
  latest = probe;
};

function Harness({ initialForge, onRender = capture }: { readonly initialForge: unknown; readonly onRender?: (probe: Probe) => void }) {
  const modelId = "girth-joint";
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [avatarForgeState, setForge] = useState(() => sanitizeAvatarForgeState(initialForge));
  const [wardrobeState, setWardrobeState] = useState({});
  const [activeExpressionId, setActiveExpressionId] = useState("");
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const vrm = useMemo(() => {
    const scene = new Group();
    scene.name = modelId;
    return { scene, humanoid: { humanBones: { hips: { node: new Object3D() } } } };
  }, []);
  const h = {
    activeModelId: modelId, status: "ready", vrm, customColors, setCustomColors,
    transparentBackground, setTransparentBackground, avatarForgeState,
    handleAvatarForgeChange: (raw: unknown) => setForge(sanitizeAvatarForgeState(raw)),
    wardrobeMetrics: {}, wardrobeState, setWardrobeState,
    setActiveExpressionId, activeExpressionId, setExpressionWeights, expressionWeights,
    libraryEntries: [{ id: modelId, name: "샘플" }],
    proportionRigStatus: "ready", proportionRigMessage: "",
    proportionRigReceipt: { stages: ["write-raw-proportion-targets", "apply-body-shape"] },
    costumeMeshes: [], costumeState: { hidden: [], recolor: {} }, vrmPropItems: [],
    availableExpressionActions: [], fingerEdits: {}, bodyRotation: 0,
  } as unknown as StudioVrmPoserHost;
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  useEffect(() => onRender({ h, workbench }));
  return <CharacterShaperInspector h={h} binding={workbench.binding} slot="body" hoveredEntryId={null} />;
}

const forge = () => latest!.h.avatarForgeState as AvatarForgeState;
const joints = (proportions: StudioVrmProportions) => Object.fromEntries(STUDIO_VRM_PROPORTION_KEYS.map((key) => [key, proportions[key]]));

async function settle() {
  await waitFor(() => expect(latest!.workbench.authoring.hydrated).toBe(true));
  for (let index = 0; index < 8; index += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
  }
}

const pad = () => within(screen.getByTestId("studio-body-ratio-matrix-pad"));

async function movePadSlider(tab: string, name: string, value: string) {
  fireEvent.click(pad().getByRole("tab", { name: tab }));
  const slider = pad().getByRole("slider", { name }) as HTMLInputElement;
  expect(slider.disabled).toBe(false);
  fireEvent.change(slider, { target: { value } });
  await settle();
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("CharacterShaperInspector 2D 체형 패드: 둘레만 움직이면 관절 비율과 프리셋을 그대로 둔다", () => {
  it("keeps a fine-tuned leg length when only 허벅지 굵기 moves", async () => {
    render(<Harness initialForge={createAvatarForgeState()} />);
    await settle();
    const box = document.querySelector('[data-character-range="다리 길이"]') as HTMLElement;
    const text = within(box).getByLabelText("다리 길이 값 입력") as HTMLInputElement;
    fireEvent.change(text, { target: { value: "1.2" } });
    fireEvent.keyDown(text, { key: "Enter" });
    await settle();
    expect(forge().proportions.legLength).toBe(1.2);

    await movePadSlider("하체", "허벅지 굵기", "0.3");
    expect(forge().proportions.bodyShape).toEqual({ thighThickness: 0.3 });
    expect(joints(forge().proportions)).toEqual({ ...joints(createAvatarForgeState().proportions), legLength: 1.2 });
  }, 30_000);

  it("실루엣 칩과 저장된 체형이 적용·되돌리기·재개방에서 함께 바뀐다", async () => {
    render(<Harness initialForge={createAvatarForgeState()} />);
    await settle();
    const group = within(screen.getByRole("group", { name: "실루엣 프리셋" }));
    const chip = (name: string) => group.getByRole("button", { name, exact: true });
    const workbench = () => {
      if (!latest) throw new Error("캐릭터 작업실이 준비되지 않았습니다.");
      return latest.workbench;
    };
    async function assertSelection(name: string, id: string, legLength: number) {
      await waitFor(() => expect(forge().bodyPresetId).toBe(id));
      expect(forge().proportions.legLength).toBe(legLength);
      expect(chip(name).getAttribute("aria-pressed")).toBe("true");
      expect(group.getAllByRole("button", { pressed: true })).toEqual([chip(name)]);
    }
    fireEvent.click(chip("롱라인"));
    await assertSelection("롱라인", "long-line", 1.1);
    const saved = serializeCharacterDocumentV3(workbench().authoring.snapshot.document);
    fireEvent.click(chip("컴팩트"));
    await assertSelection("컴팩트", "compact", 0.94);
    act(() => workbench().binding.undo());
    await assertSelection("롱라인", "long-line", 1.1);
    act(() => workbench().binding.redo());
    await assertSelection("컴팩트", "compact", 0.94);
    fireEvent.click(chip("소프트"));
    await assertSelection("소프트", "soft", 0.99);
    await act(async () => { expect(await workbench().authoring.importJson(saved)).toBe(true); });
    await assertSelection("롱라인", "long-line", 1.1);
  });

  it("keeps the 히어로 silhouette's joints and preset when only 허벅지 굵기 moves", async () => {
    render(<Harness initialForge={createAvatarForgeState()} />);
    await settle();
    const group = screen.getByRole("group", { name: "실루엣 프리셋" });
    fireEvent.click(within(group).getAllByRole("button").find((button) => (button.textContent ?? "").includes("히어로"))!);
    await settle();
    const hero = joints(forge().proportions);
    expect(hero.shoulderWidth).not.toBe(1);

    await movePadSlider("하체", "허벅지 굵기", "0.3");
    expect(joints(forge().proportions)).toEqual(hero);
    expect(forge().bodyPresetId).toBe("hero");
    expect(forge().proportions.bodyShape).toEqual({ thighThickness: 0.3 });
  }, 30_000);

  it("keeps a VRoid 등신대 preset's joints and preset id when only 허벅지 굵기 moves", async () => {
    const base = createAvatarForgeState();
    const plan = buildVroidBodyProportionPlan("academy-6.5");
    render(<Harness initialForge={{ ...base, presetId: "academy-6.5", proportions: plan.proportions }} />);
    await settle();
    const before = forge();
    expect(before.proportions.headBodyRatio).not.toBe(1);

    await movePadSlider("하체", "허벅지 굵기", "0.3");
    expect(joints(forge().proportions)).toEqual(joints(before.proportions));
    expect(forge().presetId).toBe("academy-6.5");
    expect(forge().proportions.presetId).toBe(before.proportions.presetId);
    expect(forge().proportions.bodyShape).toEqual({ thighThickness: 0.3 });
  }, 30_000);

  it("still rewrites the joints from the pad when a pad joint slider moves", async () => {
    render(<Harness initialForge={createAvatarForgeState()} />);
    await settle();
    await movePadSlider("팔·손발", "팔 길이", "0.2");
    expect(forge().proportions.armLength).toBeCloseTo(1.036, 9);
    expect(forge().presetId).toBeUndefined();
  }, 30_000);
});
