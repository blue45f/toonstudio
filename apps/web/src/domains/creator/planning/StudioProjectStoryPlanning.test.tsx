// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authSession from "@/domains/auth/public/session/auth-session-state";
import { useApiResource } from "@/platform/use-api-resource";

import { updateStudioProjectStory } from "../project/project-feature-adapters";
import { STUDIO_PROJECT_SECTION_VIEWS } from "../studio-project-views";
import { STUDIO_FORBIDDEN_DEFAULT_UI_TERMS } from "../workspace/product-ia";
import {
  STUDIO_STORY_PLANNING_VIEWS,
  StudioProjectStoryPlanning,
  type StudioProjectStoryPlanningView,
} from "./StudioProjectStoryPlanning";
import {
  EMPTY_STORY_BIBLE_NARRATIVE,
  upsertStoryCharacterRelation,
} from "./studio-character-profile";
import { loadFactConcordanceSideData } from "./studio-fact-concordance";
import { readStudioForeshadowLedger } from "./studio-foreshadow-ledger";
import * as plotrDeviceStore from "./story-beats/story-beat-device-store";
import type { PlotrDocumentState } from "./story-beats/story-beat-types";
import { useStoryPlanningDocument } from "./use-story-planning-document";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
} from "./studio-planning-store";
import { appendStudioEpisodeDraft } from "./studio-episode-continuation";
import { MAIN_PLOTLINE_ID, type PlotlineCard } from "./studio-plotline-timeline";
import {
  DEFAULT_CONCORDANCE_EPISODE_AUTHOR_ID,
  normalizeStudioStoryPlanningView,
  reconcilePlotlineCardsWithPlans,
} from "./studio-story-planning-views";
import {
  createWorldLoreExamples,
  emptyWorldLore,
  upsertLoreEntry,
  withLoreEntryDefaults,
} from "./studio-world-lore";
import {
  readStudioWorldLore,
  saveStudioWorldLoreEntries,
} from "./studio-world-lore-store";

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: vi.fn(() => ({ data: null, loading: false, error: null })),
}));

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function seedRichProject(projectId: string) {
  const initial = ensureStudioProjectPlanning(
    localStorage,
    projectId,
    "2026-11-20T00:00:00.000Z",
  );
  const firstPlan = initial.plans[0]!;
  saveStudioEpisodePlan(localStorage, projectId, {
    ...firstPlan,
    title: "비밀의 시작",
    logline: "서연이 침수 도서관 앞에서 「유리 탑」의 단서를 발견한다.",
    synopsis: "서연은 침수 도서관 문턱에서 오래된 편지를 줍는다.",
    turningPoints: ["편지 발견", "수수께끼 해독"],
    characterRefs: ["char-seoyeon"],
  });
  saveStudioEpisodePlan(localStorage, projectId, {
    ...firstPlan,
    id: `${projectId}:episode-plan-2`,
    episodeId: `${projectId}:episode-2`,
    episodeNumber: 2,
    revision: 1,
    title: "어둠의 추적",
    logline: "추격전이 시작된다.",
    synopsis: "서연이 골목으로 달아난다.",
    turningPoints: ["추격 시작"],
    characterRefs: ["char-seoyeon"],
  });

  const narrative = upsertStoryCharacterRelation(EMPTY_STORY_BIBLE_NARRATIVE, {
    id: "rel-1",
    fromCharacterId: "char-seoyeon",
    toCharacterId: "char-dohyun",
    kind: "friend",
    label: "소꿉친구",
    note: "어린 시절 약속을 공유한다",
  });
  updateStudioProjectStory(localStorage, projectId, {
    bible: {
      projectId,
      characters: [
        {
          id: "char-seoyeon",
          name: "서연",
          aliases: ["연이"],
          defaultCostumeId: null,
          defaultAppearanceId: null,
        },
        {
          id: "char-dohyun",
          name: "도현",
          aliases: [],
          defaultCostumeId: null,
          defaultAppearanceId: null,
        },
      ],
      locations: [{ id: "loc-library", name: "침수 도서관" }],
      facts: [
        {
          id: "fact-seal",
          label: "은인장 반지",
          characterIds: ["char-seoyeon"],
          locationId: "loc-library",
        },
      ],
    },
    states: [],
    transitions: [],
    narrative,
  });

  let lore = emptyWorldLore(projectId);
  lore = upsertLoreEntry(
    lore,
    withLoreEntryDefaults({
      id: "lore-place-1",
      kind: "place",
      name: "침수 도서관",
      aliases: ["물밑 서고"],
      summary: "도심 지하에 잠긴 옛 서고",
      details: "자정마다 수위가 낮아진다",
      eraLabel: "",
      timelineOrder: null,
      relatedEntryIds: ["lore-faction-1"],
      characterIds: ["char-seoyeon"],
      origin: "authored",
      status: "confirmed",
    }),
  );
  lore = upsertLoreEntry(
    lore,
    withLoreEntryDefaults({
      id: "lore-faction-1",
      kind: "faction",
      name: "등불지기 길드",
      aliases: [],
      summary: "도서관의 기록을 지키는 수호자들",
      details: "",
      eraLabel: "",
      timelineOrder: null,
      relatedEntryIds: ["lore-place-1"],
      characterIds: ["char-seoyeon"],
      origin: "authored",
      status: "confirmed",
    }),
  );
  lore = upsertLoreEntry(
    lore,
    withLoreEntryDefaults({
      id: "lore-event-1",
      kind: "event",
      name: "대침수",
      aliases: [],
      summary: "구도심이 물에 잠긴 날",
      details: "",
      eraLabel: "12년 전",
      timelineOrder: 1,
      relatedEntryIds: ["lore-place-1"],
      characterIds: [],
      origin: "authored",
      status: "confirmed",
    }),
  );
  saveStudioWorldLoreEntries(localStorage, projectId, lore.entries);
}

function renderPlanning(
  projectId: string,
  view: StudioProjectStoryPlanningView,
  options?: {
    readonly onViewChange?: (next: StudioProjectStoryPlanningView) => void;
    readonly currentUserId?: string;
  },
) {
  return render(
    <MemoryRouter initialEntries={[`/studio/p/${projectId}/story?view=${view}`]}>
      <StudioProjectStoryPlanning
        projectId={projectId}
        view={view}
        onViewChange={options?.onViewChange}
        currentUserId={options?.currentUserId}
      />
    </MemoryRouter>,
  );
}

describe("StudioProjectStoryPlanning 9대 뷰 라우팅 및 상단 스위처", () => {
  it("회차 성과는 로그인한 작가별로 읽고, 작품 소유자만 아는 비회원에게는 요청하지 않는다", () => {
    const planning = (currentUserId?: string) => (
      <MemoryRouter>
        <StudioProjectStoryPlanning projectId="reader-metrics" view="episodes" projectOwnerId="owner" currentUserId={currentUserId} />
      </MemoryRouter>
    );
    const { rerender } = render(planning());
    expect(useApiResource).toHaveBeenLastCalledWith(null, expect.any(String), "");
    for (const actorId of ["first-author", "second-author"]) {
      rerender(planning(actorId));
      expect(useApiResource).toHaveBeenLastCalledWith("/api/creator/analytics?period=30d", expect.any(String), actorId);
    }
    rerender(planning());
    expect(useApiResource).toHaveBeenLastCalledWith(null, expect.any(String), "");
  });

  it("studio-project-views.ts 정본의 9개 기획 뷰 ID와 정확히 일치하고 알 수 없는 값은 episodes로 복귀한다", () => {
    expect(STUDIO_STORY_PLANNING_VIEWS).toEqual([
      "episodes",
      "structure",
      "planning-detail",
      "characters",
      "world",
      "timeline",
      "relations",
      "foreshadow",
      "concordance",
    ]);
    for (const viewId of STUDIO_STORY_PLANNING_VIEWS) {
      expect(STUDIO_PROJECT_SECTION_VIEWS.story).toContain(viewId);
    }
    expect(normalizeStudioStoryPlanningView("unknown-view")).toBe("episodes");
    expect(normalizeStudioStoryPlanningView(null)).toBe("episodes");
  });

  it("S-02 결함 복구: world와 timeline 진입 시 캐릭터 시트로 떨어지지 않고 각 전용 보드를 마운트한다", async () => {
    const projectId = "proj-s02";
    seedRichProject(projectId);

    const worldRender = renderPlanning(projectId, "world");
    expect(await screen.findByRole("region", { name: "세계관 설정" }, { timeout: 15_000 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "캐릭터 시트" })).toBeNull();
    worldRender.unmount();

    renderPlanning(projectId, "timeline");
    expect(await screen.findByRole("region", { name: "플롯라인 타임라인" }, { timeout: 15_000 })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "연표" }, { timeout: 15_000 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "캐릭터 시트" })).toBeNull();
  });

  it("상단 Starlight OKLCH 스위처로 9개 뷰를 모두 전환·마운트하고 44px 터치 타깃·2px 인셋 라벤더 기준선·금지 용어 0건을 지킨다", async () => {
    const projectId = "proj-all-7";
    seedRichProject(projectId);
    const onViewChange = vi.fn();

    const { container } = renderPlanning(projectId, "episodes", { onViewChange });

    const switcher = container.querySelector<HTMLElement>("[data-story-planning-switcher='true']");
    expect(switcher).not.toBeNull();
    expect(switcher?.className).toContain("bg-panel");
    expect(switcher?.className).toContain("border-line");
    expect(switcher?.className).not.toMatch(/bg-white|bg-slate-|text-white|#/);

    const tablist = screen.getByRole("tablist", { name: "스토리 기획 보드 전환" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(9);

    // 모든 탭이 44px 터치 타깃(min-h-11), keep-all, 금지 용어 0건을 준수한다.
    for (const tab of tabs) {
      expect(tab.className).toContain("min-h-11");
      expect(tab.className).toContain("[word-break:keep-all]");
      const lower = (tab.textContent ?? "").toLocaleLowerCase();
      for (const forbidden of STUDIO_FORBIDDEN_DEFAULT_UI_TERMS) {
        expect(lower).not.toContain(forbidden.toLocaleLowerCase());
      }
    }

    // 1. episodes (초기 활성)
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(
      tabs[0]?.querySelector("[data-story-planning-active-rail='true']")?.className,
    ).toContain("bg-accent");
    expect(
      tabs[0]?.querySelector("[data-story-planning-active-rail='true']")?.className,
    ).toContain("h-[2px]");
    expect(screen.getByRole("combobox", { name: "콘티·작화 대상 원고" })).toBeTruthy();

    // 구조 지도·기획 상세 (기획·콘티 탭)
    fireEvent.click(screen.getByRole("tab", { name: /기획·콘티 구조 지도/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("structure");
    expect(await screen.findByRole("button", { name: /자동 배치/ }, { timeout: 15_000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /기획·콘티 상세/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("planning-detail");
    expect(await screen.findByRole("button", { name: /키워드/ }, { timeout: 15_000 })).toBeTruthy();

    // 2. characters
    fireEvent.click(screen.getByRole("tab", { name: /캐릭터/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("characters");
    expect(await screen.findByRole("region", { name: "캐릭터 시트" }, { timeout: 15_000 })).toBeTruthy();

    // 3. world
    fireEvent.click(screen.getByRole("tab", { name: /세계관/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("world");
    expect(await screen.findByRole("region", { name: "세계관 설정" }, { timeout: 15_000 })).toBeTruthy();

    // 4. timeline (StudioPlotlineTimeline + StudioLoreTimeline)
    fireEvent.click(screen.getByRole("tab", { name: /연표/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("timeline");
    expect(await screen.findByRole("region", { name: "플롯라인 타임라인" }, { timeout: 15_000 })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "연표" }, { timeout: 15_000 })).toBeTruthy();

    // 5. relations (StudioLoreGraph + 캐릭터 관계 요약)
    fireEvent.click(screen.getByRole("tab", { name: /관계도/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("relations");
    expect(await screen.findByRole("region", { name: "설정 관계도" }, { timeout: 15_000 })).toBeTruthy();
    expect(screen.getByRole("region", { name: "캐릭터 관계 요약" })).toBeTruthy();

    // 6. foreshadow (StudioForeshadowLedgerPanel)
    fireEvent.click(screen.getByRole("tab", { name: /복선 장부/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("foreshadow");
    expect(await screen.findByRole("region", { name: "복선 장부" }, { timeout: 15_000 })).toBeTruthy();

    // 7. concordance (StudioFactConcordancePanel)
    fireEvent.click(screen.getByRole("tab", { name: /사실 색인/ }));
    expect(onViewChange).toHaveBeenLastCalledWith("concordance");
    expect(await screen.findByRole("heading", { name: "사실 색인" }, { timeout: 15_000 })).toBeTruthy();

    // 키보드 ArrowRight → 순환하여 episodes로 복귀
    const concordanceTab = screen.getByRole("tab", { name: /사실 색인/ });
    fireEvent.keyDown(concordanceTab, { key: "ArrowRight" });
    expect(onViewChange).toHaveBeenLastCalledWith("episodes");
    expect(screen.getByRole("tab", { name: /에피소드/ }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("4대 신규 마운트 보드의 프로젝트 스토리 상태 양방향 연결", () => {
  it("다른 탭에서 추가한 세 화를 보존하고 최신 기획에서만 카드 이동을 다시 적용한다", async () => {
    const projectId = "timeline-shared-plans";
    seedRichProject(projectId);
    renderPlanning(projectId, "timeline");
    const move = { name: "편지 발견 다음 화로 이동" };
    const button = await screen.findByRole("button", move, { timeout: 15_000 });
    const current = ensureStudioProjectPlanning(localStorage, projectId);
    const source = current.plans[1];
    if (!source) throw new Error("두 번째 기획이 필요합니다.");
    const added = appendStudioEpisodeDraft(localStorage, current, source, [3, 4, 5].map(episodeNumber => ({
      episodeNumber, title: `${episodeNumber}화`, body: `서연이 ${episodeNumber}번째 편지를 읽는다.`, targetCutCount: 3,
    })));
    if (!added) throw new Error("다른 탭의 세 화를 저장하지 못했습니다.");
    fireEvent.click(button);
    expect(screen.getByText(/다른 곳에서 회차 기획이 바뀌었어요/u)).toBeTruthy();
    expect(readStudioProjectPlanning(localStorage, projectId)).toEqual(added.planning);
    fireEvent.click(screen.getByRole("button", move));
    const saved = readStudioProjectPlanning(localStorage, projectId);
    expect(saved?.plans[1]?.turningPoints).toEqual(["추격 시작", "편지 발견"]);
    expect(saved?.plans.slice(2)).toEqual(added.planning.plans.slice(2));
    expect(saved?.season).toEqual(added.planning.season);
  });

  it("플롯라인 타임라인에서 카드 이동·템플릿 적용이 studio-planning-store turningPoints에 반영되고 회차 선택으로 이동한다", async () => {
    const projectId = "proj-timeline";
    seedRichProject(projectId);
    renderPlanning(projectId, "timeline");

    await screen.findByRole("region", { name: "플롯라인 타임라인" });

    // "편지 발견" 카드를 1화에서 2화로 이동
    fireEvent.click(screen.getByRole("button", { name: "편지 발견 다음 화로 이동" }));

    await waitFor(() => {
      const saved = readStudioProjectPlanning(localStorage, projectId);
      expect(saved?.plans[0]?.turningPoints).toEqual(["수수께끼 해독"]);
      expect(saved?.plans[1]?.turningPoints).toEqual(["추격 시작", "편지 발견"]);
    });

    // 구조 템플릿(3막 구조 8비트) 채우기도 turningPoints에 반영된다.
    fireEvent.click(screen.getByRole("button", { name: "템플릿으로 비트 채우기" }));
    await waitFor(() => {
      const saved = readStudioProjectPlanning(localStorage, projectId);
      const allPoints = (saved?.plans ?? []).flatMap((plan) => plan.turningPoints);
      expect(allPoints).toContain("설정");
      expect(allPoints).toContain("절정");
    });

    // 2화 열 머리글 클릭 시 에피소드 뷰로 전환된다.
    fireEvent.click(screen.getByRole("button", { name: "2화 어둠의 추적" }));
    expect(screen.getByRole("tab", { name: /에피소드/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("관계도 뷰는 빈 세계관에서 예시 채우기 런처를 제공하고, 채우기 즉시 StudioLoreGraph를 마운트·영속한다", async () => {
    const projectId = "proj-relations-empty";
    ensureStudioProjectPlanning(localStorage, projectId);
    renderPlanning(projectId, "relations");

    expect(
      await screen.findByRole("region", { name: "설정 관계도 시작 안내" }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "예시 세계관으로 관계도 채우기" }),
    );

    expect(await screen.findByRole("region", { name: "설정 관계도" }, { timeout: 15_000 })).toBeTruthy();
    expect(
      readStudioWorldLore(localStorage, projectId)?.entries.length,
    ).toBe(createWorldLoreExamples(projectId).entries.length);
  });

  it("복선 장부에서 새 복선 등록과 상태 전이가 studio-foreshadow-ledger에 영속된다", async () => {
    const projectId = "proj-foreshadow";
    seedRichProject(projectId);
    renderPlanning(projectId, "foreshadow");

    const section = await screen.findByRole("region", { name: "복선 장부" });
    fireEvent.click(within(section).getByText(/첫 복선을 등록해 보세요/));

    const form = within(section).getByRole("form", { name: "복선 등록" });
    fireEvent.change(within(form).getByLabelText("복선 이름"), {
      target: { value: "서연이 숨긴 열쇠" },
    });
    fireEvent.change(within(form).getByLabelText("메모"), {
      target: { value: "1화 도서관 문틈에 숨겨 둔 황동 열쇠" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "장부에 등록" }));

    await waitFor(() => {
      const saved = readStudioForeshadowLedger(localStorage, projectId);
      expect(saved?.seeds).toHaveLength(1);
      expect(saved?.seeds[0]?.title).toBe("서연이 숨긴 열쇠");
      expect(saved?.seeds[0]?.status).toBe("planted");
    });

    const card = within(section).getByRole("article", { name: "서연이 숨긴 열쇠" });
    fireEvent.change(within(card).getByLabelText("상태"), {
      target: { value: "paidOff" },
    });

    await waitFor(() => {
      const saved = readStudioForeshadowLedger(localStorage, projectId);
      expect(saved?.seeds[0]?.status).toBe("paidOff");
    });
  });

  it("사실 색인이 기획 본문·바이블·세계관을 역추출 대조하고 확인·원고 수정 기록을 영속한다", async () => {
    const projectId = "proj-concordance";
    seedRichProject(projectId);
    renderPlanning(projectId, "concordance");

    await screen.findByRole("heading", { name: "사실 색인" });

    // 정해졌고 쓰임(서연·침수 도서관), 정해진 적 없음(유리 탑), 정해졌는데 잊음(도현)을 모두 표시한다.
    expect(screen.getByRole("heading", { name: "서연" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "유리 탑" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "도현" })).toBeTruthy();

    const seoyeonCard = screen.getByRole("heading", { name: "서연" }).closest("article")!;
    fireEvent.change(within(seoyeonCard).getByLabelText("확인 메모"), {
      target: { value: "1~2화 본명 표기 일치" },
    });
    fireEvent.click(within(seoyeonCard).getByRole("button", { name: "확인 기록" }));

    await waitFor(() => {
      const saved = loadFactConcordanceSideData(projectId);
      expect(saved.checks).toHaveLength(1);
      expect(saved.checks[0]?.entryKey).toBe("char-seoyeon");
      expect(saved.checks[0]?.note).toBe("1~2화 본명 표기 일치");
    });

    fireEvent.change(within(seoyeonCard).getByLabelText("고친 원고 내용"), {
      target: { value: "서연은 침수 도서관 앞에서 오래된 편지를 발견한다." },
    });
    fireEvent.change(within(seoyeonCard).getByLabelText("수정 이유"), {
      target: { value: "장소 묘사 명확화" },
    });
    fireEvent.click(within(seoyeonCard).getByRole("button", { name: "원고 수정 기록" }));

    await waitFor(() => {
      const saved = loadFactConcordanceSideData(projectId);
      expect(saved.fixes).toHaveLength(1);
      expect(saved.fixes[0]?.target).toBe("manuscript");
      expect(saved.fixes[0]?.reason).toBe("장소 묘사 명확화");
    });
  });

  it("사실 색인에서 회차 작성자 본인이 currentUserId로 전달되면 자기 확인을 정직하게 거부한다", async () => {
    const projectId = "proj-concordance-self-check";
    seedRichProject(projectId);
    renderPlanning(projectId, "concordance", {
      currentUserId: DEFAULT_CONCORDANCE_EPISODE_AUTHOR_ID,
    });

    await screen.findByRole("heading", { name: "사실 색인" });
    const seoyeonCard = screen.getByRole("heading", { name: "서연" }).closest("article")!;
    fireEvent.click(within(seoyeonCard).getByRole("button", { name: "확인 기록" }));

    expect(await within(seoyeonCard).findByText(/스스로 확인할 수 없어요/)).toBeTruthy();
    expect(loadFactConcordanceSideData(projectId).checks).toHaveLength(0);
  });

  it("reconcilePlotlineCardsWithPlans가 비메인 아크 카드를 보존하면서 외부 turningPoints 변경을 동기화한다", () => {
    const initial = ensureStudioProjectPlanning(localStorage, "proj-reconcile");
    const plan = { ...initial.plans[0]!, turningPoints: ["새 전환점"] };
    const existing: readonly PlotlineCard[] = [
      {
        id: "tpl:three-act:setup:plotline-main",
        plotlineId: MAIN_PLOTLINE_ID,
        episodeId: plan.episodeId,
        title: "이전 전환점",
        summary: "안내",
        characterIds: [],
        locationId: null,
        order: 0,
        templateBeatKey: "setup",
      },
      {
        id: "arc-card-1",
        plotlineId: "plotline-char:c1",
        episodeId: plan.episodeId,
        title: "주인공 결심",
        summary: "아크 메모",
        characterIds: ["c1"],
        locationId: null,
        order: 0,
        templateBeatKey: null,
      },
    ];
    const next = reconcilePlotlineCardsWithPlans(existing, [plan]);
    expect(next.filter((card) => card.plotlineId === MAIN_PLOTLINE_ID).map((c) => c.title)).toEqual([
      "새 전환점",
    ]);
    expect(next.find((card) => card.id === "arc-card-1")?.title).toBe("주인공 결심");
  });

  it("episodes 탭 하단 점진 노출을 열면 Fresh Ideas 워크벤치가 지연 마운트되고 스토리 컷 시드 결과를 상태 배너로 피드백한다", async () => {
    const projectId = "proj-fresh-ideas-lazy";
    seedRichProject(projectId);
    vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(plotrDeviceStore.createEmptyPlotrDocument(projectId));
    renderPlanning(projectId, "episodes");
    await waitFor(() => expect(screen.getByLabelText<HTMLFieldSetElement>("컷 원고 연동 생성·인계").disabled).toBe(false));

    const disclosure = screen.getByTestId(
      "story-planning-fresh-ideas-disclosure",
    ) as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(screen.queryByTestId("studio-fresh-ideas-v2-workbench")).toBeNull();

    const summary = disclosure.querySelector("summary");
    expect(summary).not.toBeNull();
    expect(summary?.className).toContain("min-h-11");
    fireEvent.click(summary!);
    expect(disclosure.open).toBe(true);
    const workbench = await screen.findByTestId("studio-fresh-ideas-v2-workbench", {}, { timeout: 8000 });
    expect(workbench).toBeTruthy();

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-export-story-seed-btn"));

    const banner = await screen.findByTestId("story-planning-fresh-ideas-seed-banner");
    expect(banner.textContent).toContain("스토리 컷 시드");
    expect(banner.textContent).toContain("회차 목표 초안");
  });
});

function planningDocumentGate<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("읽기 대기 fixture가 준비되지 않았어요."); };
  let reject: (cause: unknown) => void = () => { throw new Error("읽기 거부 fixture가 준비되지 않았어요."); };
  const promise = new Promise<Value>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}

describe("회차 기획의 컷 원고 로드·재시도·프로젝트 범위", () => {
  it("렌더 전 계정 전환과 같은 계정 재로그인은 이전 원고 권위를 무효화하며 새 계정 읽기 완료 전까지 쓰지 않는다", async () => {
    let ownerId = "owner-before"; let revision = 20;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    vi.spyOn(authSession, "getAuthSessionRevision").mockImplementation(() => revision);
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate("planning-account", "rofan");
    const next = { ...original, title: "새 계정에서 읽은 원고" }; const gate = planningDocumentGate<PlotrDocumentState>();
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValueOnce(original).mockImplementation(() => gate.promise);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocument");
    const hook = renderHook(() => useStoryPlanningDocument(original.projectId));
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    const previousAuthority = hook.result.current.captureAuthority(); expect(previousAuthority?.()).toBe(true);
    ownerId = "owner-next"; revision += 1;
    expect(previousAuthority?.()).toBe(false); expect(hook.result.current.isReady()).toBe(false);
    expect(hook.result.current.captureAuthority()).toBeNull(); expect(hook.result.current.acceptDocument(next)).toBe(false);
    expect(await hook.result.current.reload()).toBe(false); expect(load).toHaveBeenCalledOnce();
    ownerId = "owner-before"; revision += 1;
    expect(previousAuthority?.()).toBe(false); expect(hook.result.current.captureAuthority()).toBeNull();
    ownerId = "owner-next"; revision += 1;
    act(() => { for (const listener of authSession.listeners) listener(null); });
    expect(hook.result.current.document).toBeNull(); expect(hook.result.current.isReady()).toBe(false);
    await act(async () => { gate.resolve(next); await gate.promise; });
    expect(hook.result.current.document).toEqual(next); expect(hook.result.current.isReady()).toBe(true);
    expect(previousAuthority?.()).toBe(false); expect(hook.result.current.captureAuthority()?.()).toBe(true);
    expect(load).toHaveBeenCalledTimes(2); expect(save).not.toHaveBeenCalled();
  });

  it("계정 publication 전에 오래된 원고 읽기가 완료돼도 그 응답을 준비 완료로 채택하지 않는다", async () => {
    let ownerId = "owner-before";
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate("planning-account-late", "rofan");
    const gate = planningDocumentGate<PlotrDocumentState>();
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementation(() => gate.promise);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocument");
    const hook = renderHook(() => useStoryPlanningDocument(original.projectId));
    expect(load).toHaveBeenCalledOnce(); ownerId = "owner-next";
    await act(async () => { gate.resolve(original); await gate.promise; });
    expect(hook.result.current.document).toBeNull(); expect(hook.result.current.isReady()).toBe(false);
    expect(hook.result.current.captureAuthority()).toBeNull(); expect(save).not.toHaveBeenCalled();
  });

  it("로드 실패 원문과 읽기 전용을 표시하고 명시 재시도 성공 전에는 생성·인계를 열거나 빈 원고를 저장하지 않는다", async () => {
    const projectId = "planning-read-retry";
    seedRichProject(projectId);
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate(projectId, "rofan");
    const originalBytes = JSON.stringify(original);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument")
      .mockRejectedValueOnce(new DOMException("원본 DB 읽기 실패 fixture", "NotReadableError"))
      .mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocument");
    renderPlanning(projectId, "episodes");
    const actions = screen.getByLabelText<HTMLFieldSetElement>("컷 원고 연동 생성·인계");
    const status = await screen.findByRole("status", { name: "대본·컷 원고 불러오기" });
    await waitFor(() => expect(status.textContent).toContain("원본 DB 읽기 실패 fixture"));
    expect(status.textContent).toContain("읽기 전용"); expect(actions.disabled).toBe(true); expect(actions.hasAttribute("inert")).toBe(true);
    expect(screen.queryByTestId("story-planning-bidirectional-sync-status")).toBeNull(); expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "컷 원고 다시 불러오기" }));
    await waitFor(() => expect(actions.disabled).toBe(false));
    expect(actions.hasAttribute("inert")).toBe(false); expect(screen.queryByRole("status", { name: "대본·컷 원고 불러오기" })).toBeNull();
    expect(screen.getByTestId("story-planning-bidirectional-sync-status").textContent).toContain(`실측 ${original.cuts.length}컷`);
    expect(load).toHaveBeenCalledTimes(2); expect(save).not.toHaveBeenCalled(); expect(JSON.stringify(original)).toBe(originalBytes);
  });

  it("이전 프로젝트 읽기가 늦게 끝나도 현재 프로젝트의 원고·오류·생성 권한을 바꾸지 않는다", async () => {
    const old = plotrDeviceStore.createPlotrDocumentFromTemplate("planning-old", "rofan");
    const next = plotrDeviceStore.createPlotrDocumentFromTemplate("planning-next", "regression-hunter");
    const delayedOld = planningDocumentGate<PlotrDocumentState>();
    const delayedNext = planningDocumentGate<PlotrDocumentState>();
    let oldReads = 0;
    vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementation((projectId) => projectId === old.projectId
      ? ++oldReads === 1 ? Promise.resolve(old) : delayedOld.promise : delayedNext.promise);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocument");
    const hook = renderHook(({ projectId }) => useStoryPlanningDocument(projectId), { initialProps: { projectId: old.projectId } });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    const previousAuthority = hook.result.current.captureAuthority();
    expect(previousAuthority?.()).toBe(true);
    let pending = Promise.resolve(false);
    act(() => { pending = hook.result.current.reload(); });
    expect(previousAuthority?.()).toBe(false);
    expect(hook.result.current.ready).toBe(false); expect(hook.result.current.document).toEqual(old);
    hook.rerender({ projectId: next.projectId });
    expect(hook.result.current.document).toBeNull(); expect(hook.result.current.isReady()).toBe(false);
    await act(async () => { delayedNext.resolve(next); await delayedNext.promise; });
    expect(hook.result.current.document).toEqual(next); expect(hook.result.current.ready).toBe(true);
    await act(async () => { delayedOld.resolve(old); expect(await pending).toBe(false); });
    expect(hook.result.current.document).toEqual(next); expect(hook.result.current.error).toBeNull();
    expect(hook.result.current.isReady()).toBe(true); expect(previousAuthority?.()).toBe(false); expect(save).not.toHaveBeenCalled();
  });

  it("재로드 실패에도 읽은 원본을 보존하고 검증된 같은 프로젝트 최신 편집을 늦은 실패로 덮지 않는다", async () => {
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate("planning-newest", "rofan");
    const failed = planningDocumentGate<PlotrDocumentState>();
    const late = planningDocumentGate<PlotrDocumentState>();
    vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValueOnce(original).mockImplementationOnce(() => failed.promise).mockImplementationOnce(() => late.promise);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocument");
    const hook = renderHook(() => useStoryPlanningDocument(original.projectId));
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    const previousAuthority = hook.result.current.captureAuthority();
    let pending = Promise.resolve(false);
    act(() => { pending = hook.result.current.reload(); });
    await act(async () => { failed.reject({ message: "다른 realm의 저장소 읽기 실패" }); expect(await pending).toBe(false); });
    expect(hook.result.current.document).toEqual(original); expect(hook.result.current.error).toBe("다른 realm의 저장소 읽기 실패");
    expect(hook.result.current.ready).toBe(false); expect(hook.result.current.isReady()).toBe(false);
    expect(previousAuthority?.()).toBe(false); expect(hook.result.current.captureAuthority()).toBeNull();
    act(() => { pending = hook.result.current.reload(); });
    const latest = { ...original, title: "컷 수와 원문은 같지만 새 화풍·메타데이터", artStyle: { ...original.artStyle, textureGrain: 0.3 } };
    act(() => window.dispatchEvent(new CustomEvent(plotrDeviceStore.STUDIO_PLOTR_UPDATED_EVENT, { detail: latest })));
    expect(hook.result.current.document).toEqual(latest); expect(hook.result.current.isReady()).toBe(true);
    const currentAuthority = hook.result.current.captureAuthority();
    await act(async () => { late.reject(new Error("편집 이전에 시작된 오래된 읽기 실패")); expect(await pending).toBe(false); });
    expect(hook.result.current.document).toEqual(latest); expect(hook.result.current.error).toBeNull();
    expect(previousAuthority?.()).toBe(false); expect(currentAuthority?.()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});
