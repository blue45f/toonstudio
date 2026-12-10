import "./global-plaza-physics.css";

import {
  ArrowUpRight,
  BellOff,
  Compass,
  FileSignature,
  Globe2,
  Radio,
  Users,
} from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import Link from "@/shared/navigation/router-link";

import {
  buildCrowdSpatialHash,
  createDivisionOsCutSliceHandoff,
  createGlobalPlazaCrowd,
  createInitialOutsourcingQuests,
  filterPlazaFreelancers,
  negotiateFreelancerRate,
  publishOutsourcingQuest,
  queryVisibleCrowdWithLod,
  type DivisionOsCutSliceHandoffPayload,
  type GlobalRegionTimezoneId,
  type HybridCrowdFilterMode,
  type OutsourcingQuestPost,
  type PlazaCurrencyCode,
  type PlazaFreelancerAvatar,
  type PlazaGuildZoneId,
  type RateNegotiationResult,
} from "./mmorpg-global-outsourcing-plaza";
import {
  createInitialGlobalPlazaChatMessages,
  createInitialVoiceSession,
  createTranslatedChatMessage,
  setTypingStatus,
  setVoicePresenceMode,
  syncVoiceChannelWithRoom,
  toggleHandRaise,
  toggleScreenShare,
  toggleVoiceMute,
  PLAZA_LANGUAGE_CODES,
  type PlazaChatMessage,
  type PlazaLanguageCode,
  type PlazaPresenceMode,
  type VoiceSessionState,
} from "./realtime-meeting-voice-chat-engine";
import { GlobalFreelancerDirectoryView } from "./StudioGlobalPlazaDirectoryView";
import { StudioGlobalPlazaMapStage } from "./StudioGlobalPlazaMapStage";
import { OutsourcingQuestHandoffView } from "./StudioGlobalPlazaRecruitViews";
import { StudioGlobalPlazaVoiceChatDock } from "./StudioGlobalPlazaVoiceChatDock";
import {
  ACOUSTIC_ROOMS,
  STUDIO_WORLD_HEIGHT,
  STUDIO_WORLD_WIDTH,
  createDefaultStudioPhysicsWorld,
  findNearestInteractable,
  interactWithStudioObject,
  setPhysicsTargetPoint,
  stepStudioPhysicsWorld,
  type AcousticRoomId,
  type StudioPhysicsWorldState,
  type Vec2,
} from "./vspace-physics-interactions-engine";

export type PlazaWorkspaceTabId = "map-physics" | "global-directory" | "quest-handoff";

export interface StudioGlobalMmorpgPlazaPanelProps {
  readonly entryContext?: "virtual-space" | "production-hub";
  readonly projectId?: string;
  readonly episodeId?: string;
  readonly className?: string;
}

const FIXED_BASE_ISO = "2026-11-21T15:00:00.000Z";
const DEFAULT_CROWD_COUNT = 60;
const RECRUITING_PLAZA_HREF = "/collaborate?view=plaza";
const POST_LISTING_HREF = "/collaborate/new";

/** 단위 시험(라우터 밖)과 앱(라우터 안) 모두에서 앱 라우터로 이동한다. */
function PanelNavLink({
  href,
  testId,
  children,
}: {
  readonly href: string;
  readonly testId: string;
  readonly children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link href={href} data-testid={testId} className="gpp-btn shrink-0">
        {children}
      </Link>
    );
  }
  return (
    <a href={href} data-testid={testId} className="gpp-btn shrink-0">
      {children}
    </a>
  );
}

function initialViewerLang(appLang: string): PlazaLanguageCode {
  const code = appLang.slice(0, 2);
  return (PLAZA_LANGUAGE_CODES as readonly string[]).includes(code) ? (code as PlazaLanguageCode) : "en";
}

export function StudioGlobalMmorpgPlazaPanel({
  entryContext = "virtual-space",
  projectId = "sample-project",
  episodeId = "episode-12",
  className,
}: StudioGlobalMmorpgPlazaPanelProps) {
  const bt = useBilingual("StudioGlobalPlazaPanel");
  const appLang = useI18n((state) => state.lang);
  const tabBaseId = useId();
  const exampleBodyId = `${tabBaseId}-examples`;
  // 이 화면의 사람·대화·모집은 모두 시드 예시다. 사용자가 켤 때만 보이고, 접속자 수로 세지 않는다.
  const [examplesOn, setExamplesOn] = useState(false);
  const [activeTab, setActiveTab] = useState<PlazaWorkspaceTabId>("map-physics");
  const [presenceMode, setPresenceMode] = useState<PlazaPresenceMode>("plaza-open");

  // 1. 가상 스튜디오 물리 & 10종 오브젝트 & 4개 음향 회의실 상태
  const [world, setWorld] = useState<StudioPhysicsWorldState>(() =>
    createDefaultStudioPhysicsWorld(),
  );

  // 2. 회의실/근접 음성 흉내 & 6개 언어 번역 채팅 상태
  const [voice, setVoice] = useState<VoiceSessionState>(() =>
    createInitialVoiceSession(createDefaultStudioPhysicsWorld(), "plaza-open"),
  );
  const [messages, setMessages] = useState<readonly PlazaChatMessage[]>(() =>
    createInitialGlobalPlazaChatMessages(),
  );
  const [viewerLang, setViewerLang] = useState<PlazaLanguageCode>(() => initialViewerLang(appLang));
  // 내가 쓰는 언어의 기본값도 앱 언어를 따른다(영어 화면에서 영어로 쓰면 영어로 보낸다).
  const [composerLang, setComposerLang] = useState<PlazaLanguageCode>(() => initialViewerLang(appLang));

  // 3. 예시 군중(시드) & 필터 & 퀘스트 상태
  const allCrowd = useMemo(() => createGlobalPlazaCrowd(DEFAULT_CROWD_COUNT), []);
  const [guildZoneFilter, setGuildZoneFilter] = useState<PlazaGuildZoneId | "all">("all");
  const [timezoneFilter, setTimezoneFilter] = useState<GlobalRegionTimezoneId | "all">("all");
  const [languageFilter, setLanguageFilter] = useState<PlazaLanguageCode | "all">("all");
  const [presenceFilter, setPresenceFilter] = useState<HybridCrowdFilterMode>("hybrid-all");
  const [onlyImmediate, setOnlyImmediate] = useState(false);
  const [maxRateKrw, setMaxRateKrw] = useState(26000);
  const [searchQuery, setSearchQuery] = useState("");
  const [targetCurrency, setTargetCurrency] = useState<PlazaCurrencyCode>("VND");
  const [calcCutCount, setCalcCutCount] = useState(20);

  const [selectedFreelancerId, setSelectedFreelancerId] = useState<string>(
    allCrowd[0]?.id ?? "plaza-freelancer-001",
  );
  const [quests, setQuests] = useState<readonly OutsourcingQuestPost[]>(() =>
    createInitialOutsourcingQuests(),
  );
  const [negotiationResult, setNegotiationResult] = useState<RateNegotiationResult | null>(null);
  const [handoffPayload, setHandoffPayload] =
    useState<DivisionOsCutSliceHandoffPayload | null>(null);

  const filteredFreelancers = useMemo(
    () =>
      filterPlazaFreelancers(allCrowd, {
        guildZoneId: guildZoneFilter,
        timezoneId: timezoneFilter,
        language: languageFilter,
        presenceMode: presenceFilter,
        onlyImmediate,
        maxRateKrw,
        searchQuery,
      }),
    [
      allCrowd,
      guildZoneFilter,
      timezoneFilter,
      languageFilter,
      presenceFilter,
      onlyImmediate,
      maxRateKrw,
      searchQuery,
    ],
  );

  const spatialGrid = useMemo(
    () => buildCrowdSpatialHash(filteredFreelancers, 120),
    [filteredFreelancers],
  );

  const visibleCrowd = useMemo(
    () =>
      queryVisibleCrowdWithLod(
        spatialGrid,
        { minX: 0, minY: 0, maxX: STUDIO_WORLD_WIDTH, maxY: STUDIO_WORLD_HEIGHT },
        world.player,
      ),
    [spatialGrid, world.player],
  );

  const nearestObject = useMemo(() => findNearestInteractable(world, 28), [world]);

  const selectedFreelancer = useMemo(
    () => allCrowd.find((item) => item.id === selectedFreelancerId) ?? allCrowd[0]!,
    [allCrowd, selectedFreelancerId],
  );

  const commitWorldAndVoice = (nextWorld: StudioPhysicsWorldState) => {
    setWorld(nextWorld);
    setVoice((prev) => syncVoiceChannelWithRoom(prev, nextWorld, nextWorld.player));
  };

  const handleTogglePresenceMode = () => {
    const nextMode: PlazaPresenceMode =
      presenceMode === "plaza-open" ? "focus-dnd" : "plaza-open";
    setPresenceMode(nextMode);
    setVoice((prev) => setVoicePresenceMode(prev, world, nextMode));
  };

  const handleClickFloor = (point: Vec2) => {
    let next = setPhysicsTargetPoint(world, point);
    for (let i = 0; i < 6; i += 1) {
      next = stepStudioPhysicsWorld(next, { dtSec: 0.04, subSteps: 2 });
    }
    commitWorldAndVoice(next);
  };

  const handleStepDirection = (dx: number, dy: number) => {
    let next = world;
    for (let i = 0; i < 4; i += 1) {
      next = stepStudioPhysicsWorld(next, { moveX: dx, moveY: dy, dtSec: 0.04, subSteps: 2 });
    }
    commitWorldAndVoice(next);
  };

  const handleEnterRoom = (roomId: AcousticRoomId) => {
    const room = ACOUSTIC_ROOMS.find((r) => r.id === roomId);
    if (!room) return;
    const targetX = Math.round((room.bounds.minX + room.bounds.maxX) / 2);
    const targetY =
      roomId === "open-lounge" ? 296 : Math.round((room.bounds.minY + room.bounds.maxY) / 2 + 42);
    const teleported: StudioPhysicsWorldState = {
      ...world,
      player: { ...world.player, x: targetX, y: targetY, vx: 0, vy: 0 },
      targetPoint: null,
      seatedObjectId: null,
      activeRoomId: roomId,
      lastInteractionLog: `${room.nameKo}에 들어왔어요. 음성 채널도 이 방으로 바뀌었어요.`,
      lastInteractionLogEn: `You entered ${room.nameEn}. Voice moved to this room.`,
    };
    commitWorldAndVoice(teleported);
  };

  const handleInteractObject = (objectId: string) => {
    const outcome = interactWithStudioObject(world, objectId);
    let nextWorld = outcome.world;
    if (outcome.sideEffect === "projectile-launched") {
      nextWorld = stepStudioPhysicsWorld(nextWorld, { dtSec: 0.04, subSteps: 2 });
    }
    commitWorldAndVoice(nextWorld);
    if (outcome.sideEffect === "open-quest-board") {
      setActiveTab("quest-handoff");
    }
  };

  const handleSendMessage = (text: string) => {
    const msg = createTranslatedChatMessage({
      id: `msg-user-${messages.length + 1}`,
      channelId: voice.activeChannelId,
      roomId: world.activeRoomId,
      senderId: "player-self",
      senderName: bt("나 (스튜디오 PD)", "Me (studio PD)"),
      senderLang: composerLang,
      text,
      createdAtIso: FIXED_BASE_ISO,
    });
    setMessages((prev) => [...prev, msg]);
  };

  const handleWalkAndNegotiate = (freelancer: PlazaFreelancerAvatar) => {
    setSelectedFreelancerId(freelancer.id);
    setNegotiationResult(null);
    let next = setPhysicsTargetPoint(world, { x: freelancer.x, y: freelancer.y });
    for (let i = 0; i < 6; i += 1) {
      next = stepStudioPhysicsWorld(next, { dtSec: 0.04, subSteps: 2 });
    }
    commitWorldAndVoice({
      ...next,
      lastInteractionLog: `${freelancer.displayName} (${freelancer.countryNameKo})에게 가서 단가 협의를 열었어요.`,
      lastInteractionLogEn: `Walked to ${freelancer.displayNameEn} (${freelancer.countryNameEn}) and opened a rate talk.`,
    });
    setActiveTab("quest-handoff");
  };

  const handleNegotiate = (proposedRateKrw: number, cutCount: number) => {
    const result = negotiateFreelancerRate(selectedFreelancer, proposedRateKrw, cutCount);
    setNegotiationResult(result);
    const chatMsg = createTranslatedChatMessage({
      id: `msg-neg-${messages.length + 1}`,
      channelId: voice.activeChannelId,
      roomId: world.activeRoomId,
      senderId: "player-self",
      senderName: `${bt("나", "Me")} → ${bt(selectedFreelancer.displayName, selectedFreelancer.displayNameEn)}`,
      senderLang: "ko",
      // 용어집 표현만 써서 어느 언어로 보아도 번역이 끝까지 된다. 컷 수는 협상 결과 칸에 나온다.
      text: "단가 협의 · 단계별 에스크로 정산",
      createdAtIso: FIXED_BASE_ISO,
      messageKind: "negotiation",
    });
    setMessages((prev) => [...prev, chatMsg]);
  };

  const handlePublishQuest = (input: {
    readonly titleKo: string;
    readonly guildZoneId: PlazaGuildZoneId;
    readonly cutRangeStart: number;
    readonly cutRangeEnd: number;
    readonly budgetPerCutKrw: number;
    readonly targetCurrency: PlazaCurrencyCode;
  }) => {
    const created = publishOutsourcingQuest({
      ...input,
      roleKey: selectedFreelancer.roleKey,
      episodeId,
      targetLanguages: ["ko", "en", selectedFreelancer.primaryLang],
      existingCount: quests.length,
      nowIso: FIXED_BASE_ISO,
    });
    setQuests((prev) => [created, ...prev]);
  };

  const handleHandoffQuest = (quest: OutsourcingQuestPost) => {
    const payload = createDivisionOsCutSliceHandoff({
      projectId,
      quest,
      freelancer: selectedFreelancer,
      agreedRatePerCutKrw: negotiationResult?.agreedRatePerCutKrw ?? quest.budgetPerCutKrw,
      nowIso: FIXED_BASE_ISO,
    });
    setHandoffPayload(payload);
    setQuests((prev) =>
      prev.map((q) =>
        q.questId === quest.questId
          ? { ...q, status: "handed-off", matchedFreelancerId: selectedFreelancer.id }
          : q,
      ),
    );
  };

  const isFocusDnd = presenceMode === "focus-dnd";
  const workspaceTabs: readonly (readonly [PlazaWorkspaceTabId, string, typeof Compass])[] = [
    ["map-physics", bt("광장 지도 · 회의실", "Plaza map · rooms"), Compass],
    ["global-directory", bt("프리랜서 목록 · 시차·환율", "Freelancers · time zones & rates"), Globe2],
    ["quest-handoff", bt("외주 요청 · 컷 인계", "Requests · cut handoff"), FileSignature],
  ];

  return (
    <section
      className={`gpp-shell space-y-4 ${className ?? ""}`}
      data-testid="studio-global-mmorpg-plaza-panel"
      data-entry-context={entryContext}
      data-lighting-mood={world.lightingMood}
      data-focus-mode={presenceMode}
      data-examples={examplesOn ? "on" : "off"}
      aria-label={bt("해외 협업 광장 · 가상 스튜디오", "Global collaboration plaza · virtual studio")}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3.5">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-bold text-fg">
            {bt("해외 협업 광장 · 가상 스튜디오", "Global collaboration plaza · virtual studio")}
          </h2>
          <p className="text-xs text-fg-2">
            {bt(
              "걷기·방음 회의실·6개 언어 번역 흐름을 예시 인물로 둘러보는 화면이에요. 실제 사람을 찾고 모집을 올리는 곳은 구인 광장이에요.",
              "Try walking, soundproof rooms and 6-language translation with example people. To find real people and post openings, use the recruiting plaza.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PanelNavLink href={RECRUITING_PLAZA_HREF} testId="gpp-open-public-plaza-link">
            <span>{bt("구인 광장 열기", "Open recruiting plaza")}</span>
            <ArrowUpRight className="size-3.5 text-accent" aria-hidden="true" />
          </PanelNavLink>
          <PanelNavLink href={POST_LISTING_HREF} testId="gpp-post-formal-gig-link">
            <span>{bt("공고 올리기", "Post a listing")}</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </PanelNavLink>
        </div>
      </header>

      {/* 사람 수 자리: 이 화면은 서버 접속자를 받지 않는다. 예시는 숫자에 넣지 않는다. */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 text-xs ${examplesOn ? "border-b border-line pb-3.5" : ""}`}
        data-testid="gpp-hybrid-coldstart-bar"
      >
        <div className="flex min-w-0 items-start gap-2">
          <Users className="mt-0.5 size-4 shrink-0 text-fg-3" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="font-bold text-fg" data-testid="gpp-people-status">
              {bt("아직 연결된 사람이 없어요", "No one is connected yet")}
            </p>
            <p className="text-fg-2">
              {examplesOn
                ? bt(
                    "아래 사람·대화는 예시예요. 게시판에 올리기를 고를 때만 실제 공고가 올라가요.",
                    "The people and chat below are examples. A real listing is posted only if you choose to post it to the board.",
                  )
                : bt(
                    "이 화면은 서버에 연결되지 않아 접속자를 세지 않아요.",
                    "This view isn't connected to the server, so it doesn't count anyone.",
                  )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {examplesOn ? (
            <span className="gpp-example-sign" data-testid="gpp-example-sign">
              {bt("예시", "Example")}
            </span>
          ) : null}
          <button
            type="button"
            className="gpp-btn shrink-0"
            aria-expanded={examplesOn}
            aria-controls={exampleBodyId}
            data-testid="gpp-examples-toggle"
            onClick={() => setExamplesOn((on) => !on)}
          >
            {examplesOn ? bt("예시 끄기", "Turn off examples") : bt("예시로 둘러보기", "Browse with examples")}
          </button>
        </div>
      </div>

      {examplesOn ? (
      <div id={exampleBodyId} className="space-y-4" data-testid="gpp-example-body">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={bt("광장 둘러보기 보기", "Plaza preview views")}>
          {workspaceTabs.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`${tabBaseId}-${id}`}
              aria-selected={activeTab === id}
              data-testid={`gpp-tab-${id}`}
              className="gpp-tab-btn"
              onClick={() => setActiveTab(id)}
            >
              <Icon className="size-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* 예시 음성의 방해 금지 스위치 */}
        <button
          type="button"
          className="gpp-btn shrink-0"
          data-variant={isFocusDnd ? "warn" : undefined}
          aria-pressed={isFocusDnd}
          data-testid="gpp-focus-mode-toggle"
          onClick={handleTogglePresenceMode}
        >
          {isFocusDnd ? (
            <BellOff className="size-4" aria-hidden="true" />
          ) : (
            <Radio className="size-4" aria-hidden="true" />
          )}
          <span>{bt("방해 금지", "Do not disturb")}</span>
        </button>
      </div>

      {/* 메인 콘텐츠 영역 */}
      {activeTab === "map-physics" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)]">
          <StudioGlobalPlazaMapStage
            world={world}
            visibleCrowd={visibleCrowd}
            totalCrowdCount={allCrowd.length}
            selectedGuildZone={guildZoneFilter}
            selectedFreelancerId={selectedFreelancerId}
            nearestObject={nearestObject}
            recentMessages={messages}
            viewerLang={viewerLang}
            onSelectGuildZone={setGuildZoneFilter}
            onClickFloor={handleClickFloor}
            onStepDirection={handleStepDirection}
            onEnterRoom={handleEnterRoom}
            onInteractObject={handleInteractObject}
            onSelectFreelancer={handleWalkAndNegotiate}
            onSendPlazaShout={handleSendMessage}
          />
          <StudioGlobalPlazaVoiceChatDock
            voice={voice}
            messages={messages}
            viewerLang={viewerLang}
            composerLang={composerLang}
            onChangeViewerLang={setViewerLang}
            onChangeComposerLang={setComposerLang}
            onToggleMute={() => setVoice((prev) => toggleVoiceMute(prev))}
            onToggleHandRaise={() => setVoice((prev) => toggleHandRaise(prev))}
            onToggleScreenShare={() => setVoice((prev) => toggleScreenShare(prev))}
            onTypingChange={(isTyping) =>
              setVoice((prev) => setTypingStatus(prev, bt("나 (PD)", "Me (PD)"), isTyping))
            }
            onSendMessage={handleSendMessage}
          />
        </div>
      ) : null}

      {activeTab === "global-directory" ? (
        <GlobalFreelancerDirectoryView
          freelancers={filteredFreelancers}
          selectedFreelancer={selectedFreelancer}
          guildZoneFilter={guildZoneFilter}
          timezoneFilter={timezoneFilter}
          languageFilter={languageFilter}
          presenceFilter={presenceFilter}
          onlyImmediate={onlyImmediate}
          maxRateKrw={maxRateKrw}
          searchQuery={searchQuery}
          targetCurrency={targetCurrency}
          calcCutCount={calcCutCount}
          onChangeGuildZone={setGuildZoneFilter}
          onChangeTimezone={setTimezoneFilter}
          onChangeLanguage={setLanguageFilter}
          onChangePresenceFilter={setPresenceFilter}
          onChangeOnlyImmediate={setOnlyImmediate}
          onChangeMaxRateKrw={setMaxRateKrw}
          onChangeSearchQuery={setSearchQuery}
          onChangeTargetCurrency={setTargetCurrency}
          onChangeCalcCutCount={setCalcCutCount}
          onWalkAndNegotiate={handleWalkAndNegotiate}
        />
      ) : null}

      {activeTab === "quest-handoff" ? (
        <OutsourcingQuestHandoffView
          episodeId={episodeId}
          selectedFreelancer={selectedFreelancer}
          quests={quests}
          targetCurrency={targetCurrency}
          negotiationResult={negotiationResult}
          handoffPayload={handoffPayload}
          onNegotiate={handleNegotiate}
          onPublishQuest={handlePublishQuest}
          onHandoffQuestToDivisionOs={handleHandoffQuest}
        />
      ) : null}
      </div>
      ) : null}
    </section>
  );
}
