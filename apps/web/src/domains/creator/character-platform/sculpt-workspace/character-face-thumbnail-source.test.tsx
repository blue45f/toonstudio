// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";

import { ExpressionActor, hasOriginalExpressionLook } from "./character-expression-actor";
import { CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL } from "./character-face-render-plan";
import {
  CharacterFaceRenderSourceBridge, bumpCharacterFaceRenderStyleRevision, publishCharacterFaceRenderSource, readCharacterFaceRenderSource,
} from "./character-face-render-source";
import { useCharacterFaceThumbnail } from "./character-face-thumbnail-source";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";

import type { CharacterFaceRenderRequest } from "./character-face-render-plan";
import type { CharacterCapabilityProfile, CharacterHostSnapshot, CharacterSlotEntry } from "./character-sculpt-contract";
import type { VRM } from "@pixiv/three-vrm";

type RenderResult = { readonly status: "rendered"; readonly url: string } | { readonly status: "cancelled" };

const renderer = vi.hoisted(() => ({
  calls: [] as { request: CharacterFaceRenderRequest; signal: AbortSignal; settle: (result: RenderResult) => void }[],
}));
vi.mock("./character-sculpt-face-thumbnail", () => ({
  renderCharacterFaceThumbnail: (request: CharacterFaceRenderRequest, signal: AbortSignal) => new Promise<RenderResult>((settle) => {
    renderer.calls.push({ request, signal, settle });
  }),
}));

const observers: { callback: IntersectionObserverCallback; target: Element | null }[] = [];
class FakeIntersectionObserver {
  private readonly record: { callback: IntersectionObserverCallback; target: Element | null };
  constructor(callback: IntersectionObserverCallback) {
    this.record = { callback, target: null };
    observers.push(this.record);
  }
  observe(target: Element) {
    this.record.target = target;
  }
  disconnect() {
    this.record.target = null;
  }
}

function setVisible(visible: boolean) {
  for (const observer of observers) {
    if (!observer.target) continue;
    observer.callback([{ isIntersecting: visible, target: observer.target } as IntersectionObserverEntry], {} as IntersectionObserver);
  }
}

const PROFILE: CharacterCapabilityProfile = {
  ...EMPTY_CHARACTER_CAPABILITY_PROFILE,
  status: "ready",
  modelId: "sample",
  semanticMorphs: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE.semanticMorphs, eyeSize: "adaptive-mesh", eyeSpacing: "adaptive-mesh", eyeTilt: "adaptive-mesh" },
};
const SNAPSHOT = {
  forgeFace: { ...DEFAULT_AVATAR_FORGE_STATE.face }, semanticMorphs: {}, hairStyle: "none", hairBangStyle: "full",
  hairReplaceOriginal: false, hairBaseColor: "#2b2320", hairTipColor: "#4a3b33", proportionPresetId: null, bodyPresetId: "balanced",
  wardrobe: {}, propIds: [], activePoseId: null, activeExpressionId: null, expressionWeights: {}, customColors: {}, irisColor: null,
  handSide: "both", lastHandPoseType: null,
} satisfies CharacterHostSnapshot;

function publish(profile: CharacterCapabilityProfile = PROFILE) {
  publishCharacterFaceRenderSource({
    vrm: {} as VRM, modelKey: "sample#1#0", faceController: null, profile, snapshot: SNAPSHOT, recipe: createEmptyCharacterRecipe(),
  });
}

function Probe({ entry }: { readonly entry: CharacterSlotEntry }) {
  const ref = useRef<HTMLDivElement>(null);
  const face = useCharacterFaceThumbnail(entry, ref);
  return <div ref={ref} data-testid="probe" data-url={face.url ?? ""} data-reason={face.fallbackReason ?? ""} />;
}

const EYES = findCharacterSlotEntry("eyes:cat")!;

function workspace(vrm: VRM, {
  hydrated = true, pending = false, compareActive = false, error = null, modelId = "sample", rig = 0, irisColor = null,
}: {
  hydrated?: boolean; pending?: boolean; compareActive?: boolean; error?: string | null;
  modelId?: string; rig?: number; irisColor?: string | null;
} = {}) {
  const h = vrmPoserHostFixture({ vrm, status: "ready", activeModelId: modelId, proportionRigRevision: rig });
  const binding = { profile: PROFILE, snapshot: { ...SNAPSHOT, irisColor }, recipe: createEmptyCharacterRecipe(), compareActive };
  return <>
    <Probe entry={EYES} />
    <CharacterFaceRenderSourceBridge h={h} binding={binding} hydrated={hydrated} hostRuntime={{ pending, error }} />
  </>;
}

beforeEach(() => {
  renderer.calls.length = 0;
  observers.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubGlobal("WebGL2RenderingContext", class {});
});

afterEach(() => {
  cleanup();
  act(() => publishCharacterFaceRenderSource(null));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("얼굴 카드 썸네일 훅(G11)", () => {
  it("표정 시트를 원래 얼굴과 헤어에만 쓰고 의상이나 포즈 변경은 허용한다", () => {
    expect(hasOriginalExpressionLook(SNAPSHOT)).toBe(true);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, customColors: { tops: "#112233" }, activePoseId: "wave" })).toBe(true);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, hairStyle: "bun" })).toBe(false);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, hairReplaceOriginal: true })).toBe(false);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, customColors: { body: "#f5d4bc" } })).toBe(false);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, irisColor: "#112233" })).toBe(false);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, semanticMorphs: { eyeTilt: 0.4 } })).toBe(false);
    expect(hasOriginalExpressionLook({ ...SNAPSHOT, forgeFace: { ...SNAPSHOT.forgeFace, headWidth: 0.99 } })).toBe(false);
  });

  it("같은 ID의 다른 모델과 화면 밖 표정은 그리지 않고 늦게 끝난 이전 얼굴을 버린다", async () => {
    const joy = findCharacterSlotEntry("expression:xf_joy");
    if (!joy) throw new Error("표정 프리셋 누락");
    const vrm = createAuthoringPoseVrm();
    const replacement = createAuthoringPoseVrm();
    const probe = (actor: VRM, modelId = "sample") => (
      <ExpressionActor.Provider value={{ vrm: actor, modelId, original: false, expressions: ["happy"] }}>
        <Probe entry={joy} />
      </ExpressionActor.Provider>
    );
    act(() => publishCharacterFaceRenderSource({
      vrm, modelKey: "sample#1#0", faceController: null, profile: { ...PROFILE, expressions: ["happy"] },
      snapshot: { ...SNAPSHOT, hairStyle: "bun", irisColor: "#6a4a34" }, recipe: createEmptyCharacterRecipe(),
    }));
    const view = render(probe(replacement));
    act(() => setVisible(true));
    view.rerender(probe(vrm, "other"));
    act(() => setVisible(true));
    expect(observers.filter(observer => observer.target)).toHaveLength(0);
    view.rerender(probe(vrm));
    expect(renderer.calls).toHaveLength(0);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    expect(renderer.calls[0].request.state).toMatchObject({ irisColor: "#6a4a34", expressionWeights: { happy: 1 } });
    view.rerender(probe(replacement));
    expect(renderer.calls[0].signal.aborted).toBe(true);
    await act(async () => renderer.calls[0].settle({ status: "rendered", url: "blob:wrong-face" }));
    expect(screen.getByTestId("probe").dataset.url).toBe("");
  });

  it("원고 복원과 배역 적용이 끝난 뒤 마지막 얼굴과 리그로만 촬영한다", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = render(workspace(vrm, { hydrated: false }));
    expect(readCharacterFaceRenderSource()).toBeNull();
    view.rerender(workspace(vrm, { pending: true, irisColor: "#123456" }));
    view.rerender(workspace(vrm, { pending: true, irisColor: "#456789", rig: 1 }));
    expect(readCharacterFaceRenderSource()).toBeNull();
    expect(renderer.calls).toHaveLength(0);

    const final = workspace(vrm, { irisColor: "#6a4a34", rig: 2 });
    view.rerender(final);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    expect(renderer.calls[0].request.modelKey).toMatch(/^sample#\d+#2$/u);
    expect(renderer.calls[0].request.state.irisColor).toBe("#6a4a34");
    view.rerender(workspace(vrm, { irisColor: "#6a4a34", rig: 2 }));
    expect(renderer.calls[0].signal.aborted).toBe(false);
    view.unmount();
    expect(renderer.calls[0].signal.aborted).toBe(true);
    expect(readCharacterFaceRenderSource()).toBeNull();
  });

  it("비교 중에는 직전 사진을 유지하고 적용 중인 얼굴과 늦게 도착한 사진을 건너뛴다", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = render(workspace(vrm));
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    await act(async () => renderer.calls[0].settle({ status: "rendered", url: "blob:confirmed" }));
    view.rerender(workspace(vrm, { compareActive: true, irisColor: "#123456" }));
    expect(renderer.calls[0].signal.aborted).toBe(true);
    expect(screen.getByTestId("probe").dataset.url).toBe("blob:confirmed");
    expect(readCharacterFaceRenderSource()?.snapshot.irisColor).toBeNull();
    view.rerender(workspace(vrm, { pending: true, irisColor: "#456789" }));
    expect(readCharacterFaceRenderSource()?.suspended).toBe(true);
    view.rerender(workspace(vrm, { irisColor: "#6a4a34" }));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(2));
    expect(renderer.calls[1].request.state.irisColor).toBe("#6a4a34");
    view.rerender(workspace(vrm, { pending: true }));
    expect(renderer.calls[1].signal.aborted).toBe(true);
    await act(async () => renderer.calls[1].settle({ status: "rendered", url: "blob:stale" }));
    expect(screen.getByTestId("probe").dataset.url).toBe("");
    view.rerender(workspace(vrm, { error: "복원 실패" }));
    expect(readCharacterFaceRenderSource()).toBeNull();
    view.rerender(workspace(vrm));
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(3));
  });

  it("같은 VRM에서도 모델이나 리그를 바꾸면 이전 사진을 제거하고, 같은 ID를 다시 읽어도 구분한다", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = render(workspace(vrm));
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    await act(async () => renderer.calls[0].settle({ status: "rendered", url: "blob:first" }));
    view.rerender(workspace(vrm, { pending: true, rig: 1 }));
    expect(screen.getByTestId("probe").dataset.url).toBe("");
    expect(readCharacterFaceRenderSource()).toBeNull();
    view.rerender(workspace(vrm, { rig: 1 }));
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(2));
    view.rerender(workspace(vrm, { modelId: "other", rig: 1 }));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(3));
    view.rerender(workspace(createAuthoringPoseVrm(), { modelId: "other", rig: 1 }));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(4));
    expect(new Set(renderer.calls.map(call => call.request.modelKey)).size).toBe(4);
  });

  it("재질이 바뀌면 같은 얼굴의 예전 사진을 즉시 비우고 마지막 요청만 반영한다", async () => {
    act(() => publish());
    render(<Probe entry={EYES} />);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    await act(async () => renderer.calls[0].settle({ status: "rendered", url: "data:image/webp,first" }));
    expect(screen.getByTestId("probe").dataset.url).toBe("data:image/webp,first");
    act(() => bumpCharacterFaceRenderStyleRevision());
    expect(screen.getByTestId("probe").dataset.url).toBe("");
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(2));
    act(() => bumpCharacterFaceRenderStyleRevision());
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(3));
    expect(renderer.calls[1].signal.aborted).toBe(true);
    await act(async () => renderer.calls[2].settle({ status: "rendered", url: "data:image/webp,third" }));
    await act(async () => renderer.calls[1].settle({ status: "rendered", url: "data:image/webp,second" }));
    expect(screen.getByTestId("probe").dataset.url).toBe("data:image/webp,third");
  });

  it("브라우저 탭이 숨으면 취소하고 보이는 카드만 다시 요청한다", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => publish());
    const mounted = render(<Probe entry={EYES} />);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    visibility.mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(renderer.calls[0].signal.aborted).toBe(true);
    await act(async () => {
      renderer.calls[0].settle({ status: "rendered", url: "data:image/webp,late" });
      bumpCharacterFaceRenderStyleRevision();
    });
    expect(screen.getByTestId("probe").dataset.url).toBe("");
    expect(renderer.calls).toHaveLength(1);
    visibility.mockReturnValue("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(2));
    mounted.unmount();
    expect(renderer.calls[1].signal.aborted).toBe(true);
    await act(async () => renderer.calls[1].settle({ status: "rendered", url: "data:image/webp,unmounted" }));
    render(<Probe entry={EYES} />);
    expect(screen.getByTestId("probe").dataset.url).toBe("");
  });

  it("화면에 보일 때만 렌더러를 지연 로드해 요청하고, 결과가 오면 이미지를 쓴다", async () => {
    act(() => publish());
    render(<Probe entry={EYES} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(renderer.calls).toHaveLength(0);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    expect(renderer.calls[0].request.entryId).toBe("eyes:cat");
    await act(async () => {
      renderer.calls[0].settle({ status: "rendered", url: "blob:face-eyes-cat" });
    });
    await vi.waitFor(() => expect(screen.getByTestId("probe").dataset.url).toBe("blob:face-eyes-cat"));
  });

  it("보이지 않게 되면 아직 시작하지 않은 요청을 취소한다", async () => {
    act(() => publish());
    render(<Probe entry={EYES} />);
    act(() => setVisible(true));
    await vi.waitFor(() => expect(renderer.calls).toHaveLength(1));
    expect(renderer.calls[0].signal.aborted).toBe(false);
    act(() => setVisible(false));
    expect(renderer.calls[0].signal.aborted).toBe(true);
    await act(async () => {
      renderer.calls[0].settle({ status: "cancelled" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByTestId("probe").dataset.url).toBe("");
  });

  it("지원하지 않는 모델은 요청하지 않고 도해 사유를 돌려준다", async () => {
    act(() => publish({ ...PROFILE, semanticMorphs: EMPTY_CHARACTER_CAPABILITY_PROFILE.semanticMorphs }));
    render(<Probe entry={EYES} />);
    await act(async () => {
      setVisible(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(renderer.calls).toHaveLength(0);
    expect(screen.getByTestId("probe").dataset.reason).toBe(CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL);
  });
});
