import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useShallow } from "zustand/react/shallow";

import type { PlazaAssistantAvatar, PlazaRecruitmentParty } from "./mmorpg-plaza-matching";
import { PlazaAtelierMediaStrip } from "./plaza/PlazaAtelierMediaStrip";
import { PlazaBoardBridgeStrip } from "./plaza/PlazaBoardBridgeStrip";
import { PlazaClassBoardSheet } from "./plaza/PlazaClassBoardSheet";
import { PlazaContextPane } from "./plaza/PlazaContextPane";
import { PlazaPeopleTab } from "./plaza/PlazaPeopleTab";
import { PlazaPostsTab } from "./plaza/PlazaPostsTab";
import { PlazaPresenceSheet } from "./plaza/PlazaPresenceSheet";
import { PlazaStageFooter } from "./plaza/PlazaStageFooter";
import { PlazaStageTopBar } from "./plaza/PlazaStageTopBar";
import { PlazaStatusLine } from "./plaza/PlazaStatusLine";
import { PlazaTalkTab } from "./plaza/PlazaTalkTab";
import { PlazaStageHud } from "./plaza/avatar/PlazaStageHud";
import { normalizeSpeakerKey } from "./plaza/avatar/plaza-avatar-catalog";
import { usePlazaLiveStage } from "./plaza/avatar/use-plaza-live-stage";
import { PlazaFloorStage } from "./plaza/floor/PlazaFloorStage";
import { availabilityCopyKey, usePlazaCopy } from "./plaza/plaza-copy";
import { evaluatePlazaFit, matchingPersonIds, plazaAssignGate, visibleAxes } from "./plaza/plaza-fit";
import { PLAZA_ZONE_ORDER, zoneOfRole } from "./plaza/plaza-guild-icons";
import { pickPlazaPrimary } from "./plaza/plaza-primary-action";
import { buildPlazaTalkDraft, injectedPeople, injectedPosts, readPlazaZoneFromLocation } from "./plaza/plaza-shell-helpers";
import { resetPlazaStore, usePlazaStore } from "./plaza/plaza-store";
import type { InviteGate, PlazaFit, PlazaZoneId, ProgressStep } from "./plaza/plaza-types";
import { usePlazaBoardBridge } from "./plaza/use-plaza-board-bridge";
import { usePlazaData } from "./plaza/use-plaza-data";

export interface MmorpgRecruitmentPlazaPanelProps {
  /** 시험용 주입만. 기본은 빈 배열(가짜 기본 모집 없음). */
  readonly initialParties?: readonly PlazaRecruitmentParty[];
  readonly initialAvatars?: readonly PlazaAssistantAvatar[];
  /** 자리에 넣기가 서버에서 성공한 뒤에만 부른다(바깥 계약 이름 유지). */
  readonly onInviteMatchedAvatar?: (partyId: string, slotId: string, avatarId: string) => void;
}

const NO_PARTIES: readonly PlazaRecruitmentParty[] = [];
const NO_AVATARS: readonly PlazaAssistantAvatar[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
const NARROW = "(max-width: 1023px)";

// 한 화면 작업대(L24): 사이트 머리 아래의 보기 전환 줄(--plaza-top-offset) + 상태 줄 + 작업대가 화면 하나에 들어간다.
// --plaza-top-offset은 진입 쪽이 주면 그 값, 없으면 진입 스크롤 직후 이 패널이 잰 값(--plaza-top-measured), 그것도 없으면 4.25rem.
// 상태 줄 2.75rem + 간격 0.625rem, 아래 숨 1rem. 두 칸 배치(1024px~)에서도 하단 탭이 보이는 폭(~1179px)이면 그 높이(--site-bottom-tabs-height, 없으면 0)를 뺀다.
// 폰·태블릿 무대는 바닥 높이 + 무대 상단·하단 띠(폰 9.5rem으로 375×812에서 열린 바닥 >= 275px 유지, 넓으면 3.5rem).
const LAYOUT_VARS = {
  "--plaza-wb-h": "clamp(440px, calc(100dvh - var(--site-header-height, 60px) - var(--plaza-top-offset, var(--plaza-top-measured, 4.25rem)) - 3.375rem - 1rem - var(--site-bottom-tabs-height, 0px)), 760px)",
  "--plaza-stage-h": "calc(clamp(260px, 36svh, 360px) + 9.5rem)",
  "--plaza-stage-h-md": "calc(clamp(320px, 46svh, 520px) + 3.5rem)",
} as CSSProperties;

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

interface AssignResult { readonly text: string; readonly draft: string; readonly personId: string; readonly room?: string }

function matches(query: string): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

export function MmorpgRecruitmentPlazaPanel({ initialParties = NO_PARTIES, initialAvatars = NO_AVATARS, onInviteMatchedAvatar }: MmorpgRecruitmentPlazaPanelProps) {
  const data = usePlazaData();
  const StreamBridge = (data as { readonly StreamBridge?: () => null }).StreamBridge;
  const copy = usePlazaCopy();
  const { pc, roleShort, zoneLabel } = copy;
  const ui = usePlazaStore(useShallow((s) => ({ paneTab: s.paneTab, postView: s.postView, selectedPostId: s.selectedPostId, selectedSlotId: s.selectedSlotId, assignConfirmOpen: s.assignConfirmFor !== null, sheet: s.sheet, composeZone: s.composeZone, talkHasText: s.talkHasText, exampleMode: s.exampleMode, announcement: s.announcement, nearbyId: s.nearby?.id ?? null, peopleZone: s.peopleZone, walkRequest: s.walkRequest, walkNonce: s.walkRequest?.nonce ?? 0 })));
  const act = usePlazaStore(useShallow((s) => ({ setPaneTab: s.setPaneTab, openPostDetail: s.openPostDetail, openComposer: s.openComposer, filterPeopleByZone: s.filterPeopleByZone, setNearby: s.setNearby, closeAssignConfirm: s.closeAssignConfirm, openSheet: s.openSheet, closeSheet: s.closeSheet, setTalkDraft: s.setTalkDraft, announce: s.announce, setExampleMode: s.setExampleMode })));
  const sectionRef = useRef<HTMLElement>(null);
  const [injectedAt] = useState(() => Date.now());
  const [startZone] = useState(() => readPlazaZoneFromLocation(typeof window === "undefined" ? null : window.location.search));
  const [coarse] = useState(() => matches("(pointer: coarse)"));
  const [currentStep, setCurrentStep] = useState<ProgressStep | null>(null);
  const [assignResult, setAssignResult] = useState<AssignResult | null>(null);

  const people = useMemo(() => (initialAvatars.length ? [...injectedPeople(initialAvatars, injectedAt), ...data.people] : data.people), [initialAvatars, injectedAt, data.people]);
  const posts = useMemo(() => (initialParties.length ? [...injectedPosts(initialParties), ...data.posts] : data.posts), [initialParties, data.posts]);
  const serverPeople = people.filter((person) => person.provenance === "server").length;
  const serverPosts = posts.filter((post) => post.provenance === "server").length;
  const selectedPost = posts.find((post) => post.postId === ui.selectedPostId) ?? null;
  const selectedSlot = selectedPost?.slots.find((slot) => slot.slotId === ui.selectedSlotId) ?? null;

  const [stageZoneId, setStageZoneId] = useState<PlazaZoneId | null>(startZone);
  const nearbyZone = useMemo<PlazaZoneId | null>(() => {
    if (!ui.nearbyId) return null;
    return people.find((person) => person.id === ui.nearbyId)?.zone ?? null;
  }, [ui.nearbyId, people]);
  const announcedZone = useMemo<PlazaZoneId | null>(() => {
    const text = ui.announcement?.text;
    if (!text) return null;
    return PLAZA_ZONE_ORDER.find((zoneId) => pc("sr.zone", { zone: zoneLabel(zoneId) }) === text) ?? null;
  }, [ui.announcement?.text, pc, zoneLabel]);
  const walkZone = useMemo<PlazaZoneId | null>(() => {
    const req = ui.walkRequest;
    if (!req) return null;
    if (req.kind === "zone") {
      return (PLAZA_ZONE_ORDER as readonly string[]).includes(req.id) ? (req.id as PlazaZoneId) : null;
    }
    if (req.kind === "person") {
      return people.find((person) => person.id === req.id)?.zone ?? null;
    }
    const post = posts.find((item) => item.postId === req.id);
    return post?.slots[0] ? zoneOfRole(post.slots[0].roleCode) : null;
  }, [ui.walkRequest, people, posts]);
  const stageZoneSeenRef = useRef({
    nearbyZone: null as PlazaZoneId | null,
    announcementNonce: 0,
    walkNonce: 0,
    peopleZone: startZone,
  });
  useEffect(() => {
    const seen = stageZoneSeenRef.current;
    if (nearbyZone !== seen.nearbyZone) {
      seen.nearbyZone = nearbyZone;
      if (nearbyZone) setStageZoneId(nearbyZone);
    }
    const announcementNonce = ui.announcement?.nonce ?? 0;
    if (announcementNonce !== seen.announcementNonce) {
      seen.announcementNonce = announcementNonce;
      if (announcedZone) setStageZoneId(announcedZone);
    }
    const walkNonce = ui.walkRequest?.nonce ?? 0;
    if (walkNonce !== seen.walkNonce) {
      seen.walkNonce = walkNonce;
      if (walkZone) setStageZoneId(walkZone);
    }
    if (ui.peopleZone !== seen.peopleZone) {
      seen.peopleZone = ui.peopleZone;
      if (ui.peopleZone) setStageZoneId(ui.peopleZone);
    }
  }, [nearbyZone, announcedZone, ui.announcement?.nonce, walkZone, ui.walkRequest?.nonce, ui.peopleZone]);

  const fits = useMemo(() => {
    const map = new Map<string, PlazaFit>();
    if (selectedPost && selectedSlot) for (const person of people) map.set(person.id, evaluatePlazaFit(selectedPost, selectedSlot, person));
    return map;
  }, [people, selectedPost, selectedSlot]);
  const fitFor = useCallback((personId: string) => fits.get(personId), [fits]);
  const axes = useMemo(() => visibleAxes([...fits.values()]), [fits]);
  const matchIds = useMemo(() => (selectedSlot ? matchingPersonIds(people, fitFor) : NO_IDS), [selectedSlot, people, fitFor]);
  const online = data.liveness !== "offline";
  const inviteGate = useCallback(
    (personId: string): InviteGate => {
      const person = people.find((item) => item.id === personId);
      if (!person) return { ok: false, reason: "no-slot" };
      return plazaAssignGate({ post: selectedPost, slot: selectedSlot, person, actor: data.actor, online });
    },
    [people, selectedPost, selectedSlot, data.actor, online],
  );

  // 주소의 zone(L2): 출발 칸은 무대에 넘기고, 사람 탭을 그 분야로 거르고, 한 번 낭독한다.
  const zoneAnnounced = useRef(false);
  useEffect(() => {
    if (!startZone || zoneAnnounced.current) return;
    zoneAnnounced.current = true;
    act.filterPeopleByZone(startZone);
    act.announce(pc("sr.zone", { zone: zoneLabel(startZone) }));
  }, [startZone, act, pc, zoneLabel]);
  useEffect(
    () => () => {
      // 보기를 떠나면 선택 상태를 비운다(StrictMode 재실행 때 zone 낭독도 다시 하도록 표지를 되돌린다).
      zoneAnnounced.current = false;
      resetPlazaStore();
    },
    [],
  );

  // 받는 쪽(L20): 내 userId가 들어간 자리를 한 번 알린다.
  const seenAssigned = useRef(new Set<string>());
  useEffect(() => {
    for (const item of data.assignedToMe) {
      const key = `${item.postId}:${item.slotId}`;
      if (seenAssigned.current.has(key)) continue;
      seenAssigned.current.add(key);
      const post = posts.find((entry) => entry.postId === item.postId);
      const slot = post?.slots.find((entry) => entry.slotId === item.slotId);
      if (post && slot) act.announce(pc("sr.assigned", { title: post.title, role: roleShort(slot.roleCode) }));
    }
  }, [data.assignedToMe, posts, act, pc, roleShort]);

  // 두 칸 배치에서 진입 스크롤이 끝난 뒤 작업대 위쪽 자리를 한 번 잰다(사이트 머리 아래 ~ 이 패널 위). 화면 위쪽 1/3 안일 때만 쓴다.
  const [topMeasured, setTopMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (matches(NARROW)) return undefined;
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => {
        const top = sectionRef.current?.getBoundingClientRect().top ?? -1;
        const header = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--site-header-height")) || 60;
        if (top > header && top < window.innerHeight / 3) setTopMeasured(Math.round(top - header));
      });
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
    };
  }, []);
  const layoutStyle = useMemo<CSSProperties>(() => (topMeasured === null ? LAYOUT_VARS : ({ ...LAYOUT_VARS, "--plaza-top-measured": `${topMeasured}px` } as CSSProperties)), [topMeasured]);

  // 폰(L8): 무대에서 한 일이 탭을 바꾸면 탭 줄로, [바닥에서 보기]면 무대로 스크롤한다.
  const reveal = useCallback((target: "tabs" | "stage", focusTalk: boolean) => {
    if (!matches(NARROW)) return;
    const behavior: ScrollBehavior = matches("(prefers-reduced-motion: reduce)") ? "auto" : "smooth";
    window.requestAnimationFrame(() => {
      const root = sectionRef.current;
      const node = root?.querySelector<HTMLElement>(target === "tabs" ? "[data-plaza-tabs]" : "[data-plaza-stage-slot]");
      node?.scrollIntoView({ block: "start", behavior });
      if (focusTalk) root?.querySelector<HTMLElement>("[data-plaza-tabpanel='talk'] textarea, [data-plaza-tabpanel='talk'] input[type='text']")?.focus({ preventScroll: true });
    });
  }, []);
  const walkSeen = useRef(ui.walkNonce);
  useEffect(() => {
    if (ui.walkNonce === walkSeen.current) return;
    walkSeen.current = ui.walkNonce;
    reveal("stage", false);
  }, [ui.walkNonce, reveal]);

  const startDraft = useCallback(
    (text: string, targetId: string | null, provenance: "server" | "example" | null) => {
      if (!text) return;
      act.setTalkDraft({ text, targetId, targetProvenance: provenance });
      act.announce(pc(selectedPost ? "talk.public" : "talk.publicAll"));
      reveal("tabs", true);
    },
    [act, pc, selectedPost, reveal],
  );
  const onTalk = useCallback(
    (personId: string) => {
      const person = people.find((item) => item.id === personId) ?? null;
      if (!person) return;
      startDraft(buildPlazaTalkDraft({ person, post: selectedPost, slot: selectedSlot, self: data.self }, copy), person.id, person.provenance);
    },
    [people, selectedPost, selectedSlot, data.self, copy, startDraft],
  );
  const onTalkAboutPost = useCallback(
    (postId: string, slotId: string) => {
      const post = posts.find((item) => item.postId === postId) ?? null;
      const slot = post?.slots.find((item) => item.slotId === slotId) ?? null;
      startDraft(buildPlazaTalkDraft({ person: null, post, slot, self: data.self }, copy), null, null);
    },
    [posts, data.self, copy, startDraft],
  );

  const liveStage = usePlazaLiveStage({
    actor: data.actor,
    self: data.self,
    liveness: data.liveness,
    activeZone: startZone,
    streamEvents: data.streamEvents,
    onDraftToTalk: (text) => startDraft(text, null, null),
  });

  // 전광판(서버 사건): 새 모집이면 그 모집을 열고 쪽지 쪽으로, 대화면 말한 사람 자리로 걸어간다.
  const ticker = liveStage.visualMode === "studio" ? liveStage.latestTicker : null;
  const onTickerJump = useCallback(() => {
    if (!ticker) return;
    const store = usePlazaStore.getState();
    if (ticker.kind === "post" && ticker.postId) {
      store.openPostDetail(ticker.postId);
      store.requestWalkTo({ postId: ticker.postId });
    } else if (ticker.senderName) {
      const key = normalizeSpeakerKey(ticker.senderName);
      const speaker = people.find((person) => normalizeSpeakerKey(person.name) === key);
      if (speaker) store.requestWalkTo({ personId: speaker.id });
    }
    liveStage.dismissTicker();
  }, [ticker, people, liveStage]);

  // 실제 브라우저 런타임에서 SSE 다리가 마운트된 경우에만 정식 구인 게시판 공개 목록을 함께 조회한다.
  const boardBridge = usePlazaBoardBridge(Boolean(StreamBridge) && online && data.liveness !== "down");

  const onAssign = useCallback(
    async (personId: string) => {
      const target = usePlazaStore.getState().assignConfirmFor;
      const postId = target?.personId === personId ? target.postId : selectedPost?.postId;
      const slotId = target?.personId === personId ? target.slotId : selectedSlot?.slotId;
      const post = posts.find((item) => item.postId === postId);
      const slot = post?.slots.find((item) => item.slotId === slotId);
      const person = people.find((item) => item.id === personId);
      if (!post || !slot || !person) throw new Error("not-found");
      const result = await data.assign(post.postId, slot.slotId, personId);
      onInviteMatchedAvatar?.(post.postId, slot.slotId, personId);
      const role = roleShort(slot.roleCode);
      const text = pc("assign.done", { name: person.name, role });
      act.closeAssignConfirm();
      act.openPostDetail(post.postId);
      act.announce(text);
      setAssignResult({ text, personId, draft: pc("talk.draftAssigned", { name: person.name, title: post.title, role }), room: result.handoffReviewPath });
    },
    [selectedPost, selectedSlot, posts, people, data, onInviteMatchedAvatar, roleShort, pc, act],
  );

  const emptyStage = !ui.exampleMode && serverPeople === 0 && serverPosts === 0 && data.liveness !== "loading";
  const countsKnown = data.liveness === "live" || data.liveness === "polling" || data.liveness === "stale";
  const primaryId = pickPlazaPrimary({ assignConfirmOpen: ui.assignConfirmOpen, sheet: ui.sheet, paneTab: ui.paneTab, postView: ui.postView, talkHasText: ui.talkHasText, currentStep: ui.postView === "detail" ? currentStep : null });
  const selfStatus = data.self.visible && data.self.availability ? pc("self.on", { status: pc(availabilityCopyKey(data.self.availability)) }) : pc("self.open");

  const notice = assignResult ? (
    <div className="flex flex-wrap items-center gap-2 text-sm text-fg [word-break:keep-all]" data-plaza-assign-result>
      <span className="min-w-0 flex-1">{assignResult.text}</span>
      <button type="button" className={`min-h-11 min-w-11 rounded-lg border border-line-strong px-3 text-sm text-fg hover:bg-card ${FOCUS_RING}`} onClick={() => { setAssignResult(null); startDraft(assignResult.draft, assignResult.personId, "server"); }}>
        {pc("assign.notify")}
      </button>
      {assignResult.room ? <a href={assignResult.room} className={`inline-flex min-h-11 min-w-11 items-center rounded-lg px-3 text-sm text-fg underline-offset-4 hover:underline ${FOCUS_RING}`}>{pc("assign.room")}</a> : null}
    </div>
  ) : null;

  return (
    <section ref={sectionRef} aria-label={pc("panel.name")} data-plaza-workbench="true" style={layoutStyle} className="relative flex min-w-0 scroll-mt-[var(--site-header-height,60px)] flex-col gap-2.5 text-fg [overflow-wrap:break-word]">
      {typeof StreamBridge === "function" ? <StreamBridge /> : null}
      <PlazaStatusLine liveness={data.liveness} peopleCount={serverPeople} postsCount={serverPosts} asOfMs={data.asOfMs} onReload={data.reload} showExampleButton={!ui.exampleMode && !emptyStage} onExampleOn={() => act.setExampleMode(true)} onOpenClass={() => act.openSheet("class")} />
      <div className="flex min-w-0 flex-col gap-3 lg:grid lg:h-[var(--plaza-wb-h)] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)] lg:gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col lg:min-h-0">
          <div data-plaza-stage-slot className="relative flex h-[var(--plaza-stage-h)] scroll-mt-[var(--site-header-height,60px)] flex-col overflow-hidden rounded-xl border border-line bg-canvas md:h-[var(--plaza-stage-h-md)] lg:h-auto lg:min-h-0 lg:flex-1">
            <PlazaStageTopBar
              visualMode={liveStage.visualMode}
              themeId={liveStage.themeId}
              lightingId={liveStage.lightingId}
              archetypeId={liveStage.archetypeId}
              onChangeVisualMode={liveStage.setVisualMode}
              onChangeTheme={liveStage.setThemeId}
              onChangeLighting={liveStage.setLightingId}
              onChangeArchetype={liveStage.setArchetypeId}
            />
            <div className="relative min-h-0 flex-1">
              <PlazaFloorStage
                people={people} posts={posts} self={data.self} liveness={data.liveness}
                selectedPostId={ui.selectedPostId} selectedSlotId={ui.selectedSlotId} matchIds={matchIds} primaryId={primaryId}
                fitFor={fitFor} inviteGate={inviteGate} onTalk={onTalk} onAssign={onAssign}
                onSelectPost={(postId) => { act.openPostDetail(postId); reveal("tabs", false); }}
                onFilterPeopleByZone={(zone) => { act.filterPeopleByZone(zone); reveal("tabs", false); }}
                onNearbyChange={act.setNearby} exampleMode={ui.exampleMode} startZone={startZone}
                onComposeInZone={(zone) => { act.openComposer(zone); reveal("tabs", false); }}
                onPresenceInZone={(zone) => act.openSheet("presence", zone)}
                onExampleOn={() => act.setExampleMode(true)} streamEvents={data.streamEvents}
                onFloorCardOpen={liveStage.closeFortune}
                liveStage={liveStage}
              />
            </div>
            <PlazaStageFooter
              hint={pc(coarse ? "hint.touch" : "hint.desktop")}
              exampleMode={ui.exampleMode}
              ticker={ticker}
              onTickerJump={onTickerJump}
              onTickerDismiss={liveStage.dismissTicker}
              selfLabel={selfStatus}
              onOpenPresence={() => act.openSheet("presence")}
              controls={
                <PlazaStageHud
                  visualMode={liveStage.visualMode}
                  themeId={liveStage.themeId}
                  lightingId={liveStage.lightingId}
                  archetypeId={liveStage.archetypeId}
                  headline={liveStage.headline}
                  soundEnabled={liveStage.soundEnabled}
                  stageToast={liveStage.stageToast}
                  onChangeVisualMode={liveStage.setVisualMode}
                  onChangeTheme={liveStage.setThemeId}
                  onChangeLighting={liveStage.setLightingId}
                  onToggleSound={liveStage.toggleSound}
                  onTriggerEmote={liveStage.triggerEmote}
                  onSendQuickBubble={liveStage.sendQuickBubble}
                />
              }
            />
          </div>
        </div>
        <PlazaContextPane paneTab={ui.paneTab} onTabChange={act.setPaneTab} counts={countsKnown ? { people: serverPeople, posts: serverPosts } : null} exampleMode={ui.exampleMode} onExampleOff={() => act.setExampleMode(false)} notice={notice}>
          {ui.paneTab === "posts" ? (
            <PlazaPostsTab posts={posts} people={people} actor={data.actor} self={data.self} liveness={data.liveness} primaryId={primaryId} assignedToMe={data.assignedToMe} onPost={data.postOpening} onRetry={data.retryPost} onDiscard={data.discardPost} onHide={data.hidePost} onTalkAboutPost={onTalkAboutPost} onCurrentStepChange={setCurrentStep} />
          ) : ui.paneTab === "people" ? (
            <PlazaPeopleTab people={people} posts={posts} selectedPostId={ui.selectedPostId} selectedSlotId={ui.selectedSlotId} hiddenStaleCount={data.hiddenStaleCount} liveness={data.liveness} actor={data.actor} primaryId={primaryId} fitFor={fitFor} visibleAxes={axes} inviteGate={inviteGate} onTalk={onTalk} onAssign={onAssign} liveStage={liveStage} />
          ) : (
            <PlazaTalkTab posts={posts} selectedPostId={ui.selectedPostId} actor={data.actor} liveness={data.liveness} streamEvents={data.streamEvents} primaryId={primaryId} people={people} />
          )}
        </PlazaContextPane>
      </div>
      <PlazaAtelierMediaStrip
        stageZoneId={stageZoneId}
        onJumpZone={(zoneId) => {
          usePlazaStore.getState().requestWalkTo({ zoneId });
        }}
      />
      <PlazaBoardBridgeStrip posts={boardBridge.posts} status={boardBridge.status} onRetry={boardBridge.reload} />
      <PlazaPresenceSheet
        open={ui.sheet === "presence"}
        onClose={act.closeSheet}
        actor={data.actor}
        self={data.self}
        liveness={data.liveness}
        primaryId={primaryId}
        initialZone={ui.composeZone}
        archetypeId={liveStage.explicitArchetypeId}
        headline={liveStage.headline}
        onChangeArchetype={liveStage.setArchetypeId}
        onApplyHeadline={liveStage.setHeadline}
        onSubmit={data.setSelf}
        onLeave={data.leavePlaza}
      />
      <PlazaClassBoardSheet open={ui.sheet === "class"} onClose={act.closeSheet} actor={data.actor} />
      <div className="sr-only" aria-live="polite" data-plaza-announcer>{ui.announcement?.text ?? ""}</div>
    </section>
  );
}
