// @vitest-environment jsdom
import { type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryCutImageAnalysisPanel } from "./StoryCutImageAnalysisPanel";
import type { StoryImageAnalysisControl } from "./StoryImageAnalysisControl";
import { storyImageAnalysisFingerprint, type StoryImageAnalysisReceipt } from "./story-image-analysis";
import { createEmptyPlotrDocument } from "./story-beat-device-store";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import type { PlotrDocumentState } from "./story-beat-types";

type AnalysisProps = ComponentProps<typeof StoryImageAnalysisControl>;
const mocks = vi.hoisted((): { latest: AnalysisProps | null; revision: number } => ({ latest: null, revision: 7 }));
// 분석 요청·검토 컨트롤은 별도 회귀에서 검사하고 여기서는 실제 원고 commit 연결을 검사한다.
vi.mock("./StoryImageAnalysisControl", () => ({ StoryImageAnalysisControl: (props: AnalysisProps) => { mocks.latest = props; return null; } }));
vi.mock("../../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { readonly children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (select: (state: { lang: string }) => unknown) => select({ lang: "ko" }), useT: () => (key: string) => key }));
vi.mock("@/shared/ai/user-ai-store", () => ({ useUserAi: () => ({ configuration: {}, revision: mocks.revision }) }));
vi.mock("./use-story-style-auth", () => ({ useStoryStyleAuth: () => ({ actorId: "owner", authRevision: 3 }) }));
vi.mock("./story-style-analysis", () => ({ prepareStoryStyleAnalysisImage: vi.fn(), storyStyleAnalysisRoutes: () => [{ routeId: "selected-route", label: "Chosen provider", textModel: "vision-model", costPolicy: "user-funded-byok" }] }));
vi.mock("./story-vision-request", () => ({ requestStoryVisionJson: vi.fn(), isStoryVisionSelectionCurrent: () => true }));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jHfoAAAAASUVORK5CYII=";
function document(): PlotrDocumentState {
  const value = createEmptyPlotrDocument("project");
  const cut = parseScriptToPlotrCuts({ script: "[컷 1] 원래 행동\n민지: 보존할 대사", format: "webtoon", inputMode: "script" })[0];
  if (!cut) throw Error("cut fixture");
  return { ...value, cuts: [{ ...cut, generatedImage: { dataUrl: PNG, width: 1, height: 1, model: "fixture", prompt: "original", createdAtIso: "2026-12-10T00:00:00.000Z", inputFingerprint: "original" } }] };
}
function selected(): AnalysisProps {
  const value = mocks.latest; if (!value?.selection) throw Error("selected analysis props missing"); return value;
}
function receipt(props: AnalysisProps): StoryImageAnalysisReceipt {
  if (!props.selection) throw Error("selection missing");
  return { fingerprint: storyImageAnalysisFingerprint(props.input), selection: { ...props.selection, consentConfirmed: true }, result: {
    summary: "승인할 요약", characters: [], assignments: props.input.cut.dialogues.map((line) => ({ dialogueId: line.id, characterId: null, confidence: 0 })), limitations: [],
  } };
}
beforeEach(() => { mocks.latest = null; mocks.revision = 7; });
afterEach(cleanup);

describe("이미지 분석의 실제 컷 편집기 연결", () => {
  it("연결을 명시적으로 선택하고 부모의 최신 원고 updater 안에서 승인한 요약만 반영한다", () => {
    const source = document(); const cut = source.cuts[0]; if (!cut) throw Error("cut fixture"); let current = source;
    const update = vi.fn((updater: (previous: typeof source) => typeof source) => { current = updater(current); return true; });
    render(<StoryCutImageAnalysisPanel document={source} cutId={cut.id} onUpdateDocument={update} />);
    expect(mocks.latest?.selection).toBeNull();
    fireEvent.change(screen.getByLabelText("creatorMedia.imageAnalysis.route"), { target: { value: "selected-route" } });
    const props = selected(); expect(props.selection).toMatchObject({ routeId: "selected-route", authRevision: 3, revision: 7 });
    expect(props.onApply(receipt(props), { summary: true, dialogueIds: [] }, () => true)).toBe(true);
    expect(current.cuts[0]?.actionSummary).toBe("승인할 요약");
    expect(current.cuts[0]?.dialogues).toEqual(cut.dialogues); expect(current.cuts[0]?.generatedImage).toBe(cut.generatedImage);
  });
  it("React props보다 최신인 원고 변경과 반영 거부를 성공으로 처리하지 않는다", () => {
    const source = document(); const cut = source.cuts[0]; if (!cut) throw Error("cut fixture");
    const changed = { ...source, cuts: [{ ...cut, actionSummary: "다른 탭의 최신 수정" }] };
    const update = (updater: (previous: typeof source) => typeof source) => { updater(changed); return true; };
    render(<StoryCutImageAnalysisPanel document={source} cutId={cut.id} onUpdateDocument={update} />);
    fireEvent.change(screen.getByLabelText("creatorMedia.imageAnalysis.route"), { target: { value: "selected-route" } });
    const props = selected(); const proposal = receipt(props);
    expect(() => props.onApply(proposal, { summary: true, dialogueIds: [] }, () => true)).toThrow("changed");
    expect(() => props.onApply(proposal, { summary: true, dialogueIds: [] }, () => false)).toThrow("changed");
    expect(changed.cuts[0]?.actionSummary).toBe("다른 탭의 최신 수정");
  });
  it("프로젝트 A→B→A가 돌아와도 이전 분석 scope를 재사용하지 않는다", () => {
    const source = document(); const cut = source.cuts[0]; if (!cut) throw Error("cut fixture"); const update = vi.fn(() => false);
    const view = render(<StoryCutImageAnalysisPanel document={source} cutId={cut.id} onUpdateDocument={update} />);
    fireEvent.change(screen.getByLabelText("creatorMedia.imageAnalysis.route"), { target: { value: "selected-route" } });
    const first = selected().input.scopeKey;
    view.rerender(<StoryCutImageAnalysisPanel document={{ ...source, projectId: "other" }} cutId={cut.id} onUpdateDocument={update} />);
    view.rerender(<StoryCutImageAnalysisPanel document={source} cutId={cut.id} onUpdateDocument={update} />);
    expect(mocks.latest?.input.scopeKey).not.toBe(first); expect(mocks.latest?.selection).toBeNull();
  });
});
