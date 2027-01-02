/**
 * 캐릭터 토크 — 팬 채팅 페이지 (`/character-chat`, 파일럿).
 *
 * 작가가 챗 공개를 켠(opt-in) 캐릭터와 대화한다. 대화의 근거는 작가가 승인한
 * 캐논 프로필(성격·말투·세계관·금지 주제)뿐이다. 엔진은 어댑터 뒤에 있다 —
 * 파일럿에서는 독자·작가가 등록한 자기 AI 키(BYOK)로 동작하고, 키가 없으면
 * "준비 중/키 등록 안내"를 보여준다. 캐릭터 목록과 인사말은 로그인 없이도
 * 볼 수 있다.
 */

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { toast } from "@/shared/lib/toast-store";
import { Box, ChevronDown, Clapperboard, ClipboardCopy, FileSpreadsheet, Info, KeyRound, Link2, MessageCircle, Network, Search, SlidersHorizontal, Wrench, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useIsMobile } from "@/shared/hooks/use-media-query";
import { cn } from "@/shared/lib/utils";

import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { CharacterChatSceneStarterBar } from "./CharacterChatSceneStarterBar";
import { buildCharacterChatDirectoryCsv, parseCharacterChatGuardParams } from "./character-chat-directory-csv";
import { CharacterAvatar, CharacterChatThread, type ScenePromptDraft } from "./CharacterChatThread";
import {
  findPublicProfileForWork,
  selectPublicCharacterChatProfiles,
} from "./character-chat-profile";
import {
  buildCharacterChatSceneStarters,
  DEFAULT_PERSONA_TONE,
  DEFAULT_SPOILER_FENCE,
  PERSONA_TONE_OPTIONS,
  resolvePersonaToneOption,
  resolveSpoilerFenceOption,
  SPOILER_FENCE_OPTIONS,
  type CharacterChatSceneStarter,
  type PersonaToneId,
  type SceneStarterKind,
  type SpoilerFenceId,
} from "./character-chat-scene-starter";
import { useCharacterChatHydrated, useCharacterChatStore } from "./character-chat-store";
import { useCharacterChatEngine } from "./use-character-chat-engine";
import { useCharacterProfileServerSync } from "./use-character-profile-server-sync";

const OPENING_SCENE: Record<SceneStarterKind, SceneId> = { "first-meeting": "together", "world-secret": "key", "crisis-response": "storm" };

export function CharacterChatPage() {
  const t = useBilingual("characterChat");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const chatHero = resolveAtelierHorizonHeroLocale("character-chat", lang);
  const { engine, ready } = useCharacterChatEngine();
  const hydrated = useCharacterChatHydrated();
  useCharacterProfileServerSync();
  const [searchParams, setSearchParams] = useSearchParams();
  // 캐릭터가 몇 없으면 검색 칸을 숨긴다. 검색 주소로 들어왔을 때는 내내 보인다.
  const [searchShown] = useState(() => searchParams.has("q"));
  const [pickerOpen, setPickerOpen] = useState(searchShown);
  const wide = !useIsMobile();
  const initialGuard = parseCharacterChatGuardParams(searchParams);
  const profiles = useCharacterChatStore((state) => state.profiles);
  const [characterQuery, setCharacterQuery] = useState(initialGuard.query);
  const [spoilerFence, setSpoilerFence] = useState<SpoilerFenceId>(initialGuard.spoilerFence);
  const [personaTone, setPersonaTone] = useState<PersonaToneId>(initialGuard.personaTone);
  const [activeSceneSelection, setActiveSceneSelection] = useState<{
    readonly profileId: string;
    readonly kind: SceneStarterKind;
  } | null>(null);
  const [scenePromptDraft, setScenePromptDraft] = useState<ScenePromptDraft | null>(null);
  const sceneDraftSeqRef = useRef(0);

  const activeFence = resolveSpoilerFenceOption(spoilerFence);
  const activeTone = resolvePersonaToneOption(personaTone);

  const publicProfiles = useMemo(
    () => selectPublicCharacterChatProfiles(profiles),
    [profiles],
  );

  const filteredProfiles = useMemo(() => {
    const q = characterQuery.trim().toLowerCase();
    if (!q) return publicProfiles;
    return publicProfiles.filter((profile) =>
      [profile.characterName, profile.workTitle, profile.authorName, profile.description]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [publicProfiles, characterQuery]);

  const workSlugParam = searchParams.get("work");
  const characterParam = searchParams.get("character");
  const workMatched = useMemo(
    () => findPublicProfileForWork(profiles, workSlugParam),
    [profiles, workSlugParam],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedProfile = useMemo(() => {
    const bySelection = selectedId
      ? publicProfiles.find((profile) => profile.id === selectedId)
      : undefined;
    const byParam = characterParam
      ? publicProfiles.find((profile) => profile.id === characterParam)
      : undefined;
    // 직접 고른 캐릭터가 진입 파라미터보다 우선한다(파라미터는 첫 진입용).
    return bySelection ?? byParam ?? workMatched ?? publicProfiles[0] ?? null;
  }, [characterParam, publicProfiles, selectedId, workMatched]);

  const activeSceneKind =
    selectedProfile && activeSceneSelection?.profileId === selectedProfile.id
      ? activeSceneSelection.kind
      : null;

  // 인사 바로 아래 놓는 말 걸 예시 세 장. 키가 있으면 입력창을 채우고, 없으면 작가가 정한 미리보기를 연다.
  const openingScenes = selectedProfile
    ? buildCharacterChatSceneStarters(selectedProfile, { spoilerFence, personaTone }).map((starter) => ({
        starter,
        scene: OPENING_SCENE[starter.kind],
        label: starter.kind === "first-meeting" ? t("첫 만남", "First hello") : starter.kind === "world-secret" ? t("비밀", "A secret") : t("위기", "A crisis"),
      }))
    : [];
  const handleSelectScene = useCallback(
    (starter: CharacterChatSceneStarter, promptText: string) => {
      if (!selectedProfile) return;
      setActiveSceneSelection({ profileId: selectedProfile.id, kind: starter.kind });
      if (ready) {
        sceneDraftSeqRef.current += 1;
        setScenePromptDraft({
          id: `${selectedProfile.id}-${starter.kind}-${sceneDraftSeqRef.current}`,
          text: promptText,
          autoSend: false,
        });
      }
    },
    [ready, selectedProfile],
  );

  const handleStartSceneNow = useCallback(
    (promptText: string) => {
      if (!selectedProfile || !ready) return;
      sceneDraftSeqRef.current += 1;
      setScenePromptDraft({
        id: `${selectedProfile.id}-send-${sceneDraftSeqRef.current}`,
        text: promptText,
        autoSend: true,
      });
    },
    [ready, selectedProfile],
  );

  const handleConsumeScenePromptDraft = useCallback(() => {
    setScenePromptDraft(null);
  }, []);

  const updateCharacterQuery = (nextQ: string) => {
    setCharacterQuery(nextQ);
    const next = new URLSearchParams(searchParams);
    if (nextQ.trim()) next.set("q", nextQ);
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyCharacterLink = async () => {
    const next = new URLSearchParams();
    if (selectedProfile) next.set("character", selectedProfile.id);
    next.set("fence", spoilerFence);
    next.set("tone", personaTone);
    const ok = await copyText(`${window.location.origin}/character-chat?${next.toString()}`);
    if (ok) {
      toast(pickLang("대화 주소 복사됨", "Chat Link Copied"), { tone: "success" });
    }
  };

  const handleExportDirectoryCsv = () => {
    const source = filteredProfiles.length > 0 ? filteredProfiles : publicProfiles;
    if (source.length === 0) return;
    const csv = buildCharacterChatDirectoryCsv(source, spoilerFence, personaTone);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toonstudio-character-chat-directory.csv";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const copyCanonSheet = async () => {
    if (!selectedProfile) return;
    const summaryLines = isKo
      ? [
          `[공식 캐릭터 설정표] ${selectedProfile.characterName} (${selectedProfile.workTitle})`,
          `- 성격: ${selectedProfile.personality}`,
          `- 말투: ${selectedProfile.speechStyle}`,
          `- 금지 주제: ${selectedProfile.forbiddenTopics.join(", ") || "없음"}`,
          `- 대화 가드: ${activeFence.ko} / ${activeTone.ko}`,
        ]
      : [
          `[Character Canon Sheet] ${selectedProfile.characterName} (${selectedProfile.workTitle})`,
          `- Personality: ${selectedProfile.personality}`,
          `- Speech style: ${selectedProfile.speechStyle}`,
          `- Off-limits: ${selectedProfile.forbiddenTopics.join(", ") || "None"}`,
          `- Guardrail: ${activeFence.en} / ${activeTone.en}`,
        ];
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(summaryLines.join("\n"));
      toast(pickLang("설정 요약 복사됨", "Canon Summary Copied"), { tone: "success" });
    } catch {
      toast(pickLang("복사하지 못했어요.", "Could not copy."), { tone: "error" });
    }
};

  return (
    <Container size="wide" className="py-8">
      <SceneHead scene="alive" size="strip" title={t("말 걸기", "Talk")} titleId="character-chat-title" className="mb-5"
        corner={<span className="rounded-lg bg-panel px-2 py-1 text-xs font-bold text-fg-2">{t("파일럿", "Pilot")}</span>}
        {...(ready ? {} : { action: { label: t("AI 키 등록", "Add AI key"), icon: KeyRound, to: USER_AI_SETTINGS_HREF } })}
        moreLabel={t("더보기", "More")}
        more={[
          ...(selectedProfile ? [
            ...(ready ? [] : [{ label: t("대화 도구", "Chat tools"), icon: Wrench, opensPanel: true, onSelect: () => openTuckedFold("character-chat-tools") }]),
            { label: t("장면 고르기", "Pick a scene"), icon: Clapperboard, opensPanel: true, onSelect: () => openTuckedFold("character-chat-scenes") },
            { label: t("캐릭터 소개", "About them"), icon: Info, opensPanel: true, onSelect: () => openTuckedFold("character-chat-about") },
          ] : []),
          { label: t("대화 설정", "Chat settings"), icon: SlidersHorizontal, opensPanel: true, onSelect: () => openTuckedFold("character-chat-settings") },
          { label: pickLang("내 캐릭터 챗 관리", "Manage my character chats"), icon: MessageCircle, to: "/character-chat/manage" },
          { label: pickLang("3D 캐릭터 작업실 열기", "Open 3D Character Studio"), icon: Box, to: "/studio/assets/characters/new" },
          { label: pickLang("공식 캐릭터 설정표 열기", "Open Official Character Sheet"), icon: Network, to: "/studio/storyworld?view=settings" },
          ...(selectedProfile ? [{ label: pickLang("캐릭터 설정 요약 복사", "Copy Canon Summary"), icon: ClipboardCopy, onSelect: () => void copyCanonSheet() }] : []),
          { label: pickLang("대화 주소 복사", "Copy Chat Link"), icon: Link2, onSelect: () => void handleCopyCharacterLink() },
          { label: pickLang("캐릭터 목록 CSV", "Export Character CSV"), icon: FileSpreadsheet, onSelect: handleExportDirectoryCsv },
        ]} />
      <PageExtra>
        <p className="m-0">{t(
          "작가가 승인한 설정 그대로, 작품 속 캐릭터와 대화해 보세요. 작가가 금지한 주제는 대화에 나오지 않아요.",
          "Chat with characters exactly as their authors approved. Topics the author marked off-limits never come up.",
        )}</p>
        {ready ? null : <p className="m-0">{t(
          "지금은 파일럿 기간이에요. 등록한 AI 키로 대화가 열리며, 등록 전에는 캐릭터 프로필과 인사말을 둘러볼 수 있어요.",
          "We're in pilot for now. Chat runs on your registered AI key; browse characters and greetings freely before setup.",
        )}</p>}
      </PageExtra>

      {hydrated && workSlugParam && !workMatched ? (
        <p role="status" className="mb-4 rounded-xl border border-line bg-panel px-4 py-3 text-xs text-fg-2">
          {t(
            "이 작품은 아직 캐릭터 챗을 열지 않았어요. 대신 지금 열린 캐릭터들과 대화할 수 있어요.",
            "This work hasn't opened a character chat yet. You can still talk with the characters below.",
          )}
        </p>
      ) : null}

      {publicProfiles.length === 0 ? (
        <SceneEmpty scene="clockbird" text={t("아직 열린 캐릭터 챗이 없어요", "No character chats are open yet")}
          action={{ label: t("내 캐릭터 열기", "Open my character"), to: "/character-chat/manage" }} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <section aria-label={t("대화할 캐릭터", "Characters to chat with")}>
            <details open={wide || pickerOpen} onToggle={(event) => { if (!wide) setPickerOpen(event.currentTarget.open); }}>
            {/* 폰에서는 지금 캐릭터 이름 하나만 보이고, 누르면 목록이 열린다. */}
            <summary className="mb-2 flex min-h-14 w-fit max-w-full cursor-pointer list-none items-center gap-3 rounded-2xl border border-line bg-card px-3 lg:hidden focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              {selectedProfile ? <CharacterAvatar profile={selectedProfile} size="sm" /> : null}
              <strong className="truncate text-sm text-fg">{selectedProfile?.characterName}</strong>
              <ChevronDown size={18} aria-hidden="true" className={cn("shrink-0 text-fg-2", pickerOpen && "rotate-180")} />
            </summary>
            {publicProfiles.length > 3 || searchShown ? <div className="mb-2.5 flex items-center gap-1.5">
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg-2 focus-within:border-accent">
                <Search size={14} className="shrink-0 text-fg-3" aria-hidden />
                <span className="sr-only">{t("대화할 캐릭터 검색", "Search characters")}</span>
                <input
                  type="search"
                  value={characterQuery}
                  onChange={(event) => updateCharacterQuery(event.target.value)}
                  placeholder={t("캐릭터·작품명 검색…", "Search character or title…")}
                  aria-label={t("대화할 캐릭터 검색", "Search characters")}
                  className="min-h-11 min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-3"
                />
              </label>
              {characterQuery.trim() ? (
                <button
                  type="button"
                  data-testid="character-chat-search-reset"
                  onClick={() => updateCharacterQuery("")}
                  aria-label={t("캐릭터 검색 지우기", "Clear character search")}
                  className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
                >
                  <X size={14} aria-hidden />
                </button>
              ) : null}
            </div> : null}
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {filteredProfiles.map((profile) => {
                const active = profile.id === selectedProfile?.id;
                return (
                  <li key={profile.id} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(profile.id);
                        setPickerOpen(false);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "flex min-h-11 w-44 items-center gap-3 rounded-2xl border p-3 text-left lg:w-full",
                        active
                          ? "border-[var(--spectrum-pigment-character-border)] bg-[var(--spectrum-pigment-character-soft)]"
                          : "border-line bg-card hover:border-[var(--spectrum-pigment-character-border)]",
                      )}
                    >
                      <CharacterAvatar profile={profile} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <strong className="truncate text-sm text-fg">{profile.characterName}</strong>
                          {profile.isDemo ? (
                            <span className="rounded-full bg-fg-3/10 px-1.5 py-0.5 text-xs font-bold text-fg-3">
                              {t("데모", "Demo")}
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-xs text-fg-3">
                          {profile.workTitle}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            </details>
          </section>

          {selectedProfile ? (
            <section
              aria-label={t(`${selectedProfile.characterName}와의 대화`, `Chat with ${selectedProfile.characterName}`)}
              className="flex flex-col overflow-hidden rounded-2xl bg-panel"
            >
              <CharacterChatThread
                profile={selectedProfile}
                engine={engine}
                ready={ready}
                spoilerFence={spoilerFence}
                personaTone={personaTone}
                scenePromptDraft={scenePromptDraft}
                onConsumeScenePromptDraft={handleConsumeScenePromptDraft}
                opening={(
                  <PictureGrid min="5rem" label={t("말 걸 예시", "Ways to start")} className="max-w-xl">
                    {openingScenes.map(({ starter, scene, label }) => (
                      <PictureTile
                        key={starter.kind}
                        label={label}
                        scene={scene}
                        description={t(starter.promptKo, starter.promptEn)}
                        onSelect={() => {
                          handleSelectScene(starter, t(starter.promptKo, starter.promptEn));
                          if (!ready) requestAnimationFrame(() => document.getElementById("character-chat-scenes")?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "nearest" }));
                        }}
                      />
                    ))}
                  </PictureGrid>
                )}
              />
              <details id="character-chat-about" className={cn("border-t border-line px-4 text-sm text-fg-2", TUCKED_FOLD)}>
                <summary className="flex min-h-11 cursor-pointer items-center gap-3">
                  <span className="min-w-0 flex-1 truncate font-semibold text-fg">{t(`${selectedProfile.characterName} 소개`, `About ${selectedProfile.characterName}`)}</span>
                  <Info size={18} aria-hidden />
                </summary>
                <p className="mb-2 text-fg-2">{selectedProfile.workTitle} · {selectedProfile.authorName}</p>
                <p className="mb-2 text-sm text-fg-2">{selectedProfile.description}</p>
                <dl className="mt-1 mb-2 grid gap-1.5 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="font-bold text-fg">{t("성격", "Personality")}</dt>
                    <dd className="text-fg-2">{selectedProfile.personality}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-fg">{t("말투", "Speech style")}</dt>
                    <dd className="text-fg-2">{selectedProfile.speechStyle}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-fg">{t("금지 주제", "Off-limits topics")}</dt>
                    <dd className="text-fg-2">
                      {selectedProfile.forbiddenTopics.length > 0
                        ? selectedProfile.forbiddenTopics.join(", ")
                        : t("지정된 금지 주제 없음", "None")}
                    </dd>
                  </div>
                </dl>
                {selectedProfile.workSlug ? (
                  <Link
                    href={`/title/${encodeURIComponent(selectedProfile.workSlug)}`}
                    className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:text-accent-2"
                  >
                    {t("작품 보러 가기", "View work")}
                  </Link>
                ) : null}
              </details>
              <details id="character-chat-scenes" className={cn("border-t border-line text-sm", TUCKED_FOLD)} open={activeSceneKind !== null || undefined}>
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 font-semibold text-fg">
                  {t("장면 고르기", "Pick a scene")}<span className="tabular-nums text-fg-2">3</span>
                </summary>
              <CharacterChatSceneStarterBar
                profile={selectedProfile}
                ready={ready}
                spoilerFence={spoilerFence}
                personaTone={personaTone}
                activeSceneKind={activeSceneKind}
                onChangeSpoilerFence={setSpoilerFence}
                onChangePersonaTone={setPersonaTone}
                onSelectScene={handleSelectScene}
                onStartSceneNow={handleStartSceneNow}
              />
              </details>
            </section>
          ) : null}
        </div>
      )}
      <div className="mt-6">
        <AtelierPageVisualHero
          testId="character-chat-atelier-visual-hero"
          imageSrc={chatHero.imageSrc}
          imageAlt={chatHero.imageAlt}
          eyebrow={chatHero.eyebrow}
          title={chatHero.title}
          subtitle={chatHero.subtitle}
          chips={chatHero.chips}
          disclosureLabel={chatHero.disclosureLabel}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {pickLang(
              "작가가 공개를 허용한 캐릭터 설정과 금지 주제 규칙을 그대로 유지한 채 대화를 주고받아요.",
              "Conversations follow the author's approved canon profile and keep off-limits topics blocked.",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {pickLang(
              "아래 대화 설정 예시 영역에서 스포일러 안전선과 말투 온도를 조정하거나 캐릭터 목록을 내보낼 수 있어요.",
              "Open the tools section below to tune the spoiler safety line, adjust voice tone, or export the character list.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>
      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="character-chat-telemetry-hud"
        title={pickLang("캐릭터 디렉터리·안전 가드 현황", "Character directory & canon guard mix")}
        summaryBadge={pickLang(`공개 ${filteredProfiles.length}명`, `${filteredProfiles.length} open`)}
        locale={isKo ? "ko" : "en"}
        className="mb-4"
        segments={[
          { id: "open", label: pickLang("표시 캐릭터", "Listed"), value: filteredProfiles.length, tone: "accent" },
          { id: "author", label: pickLang("작가 공개", "Author live"), value: filteredProfiles.filter((item) => !item.isDemo).length, tone: "good" },
          { id: "guard", label: pickLang("금지 주제 가드", "Off-limit rules"), value: selectedProfile?.forbiddenTopics.length ?? 0, tone: "warn" },
        ]}
      />
      </PageExtra>
      <SiteDisclosure id="character-chat-settings" title={pickLang("대화 설정 예시", "Conversation settings")} className={cn("mt-5", spoilerFence === DEFAULT_SPOILER_FENCE && personaTone === DEFAULT_PERSONA_TONE && TUCKED_FOLD)}>

      <section
        data-testid="character-chat-rea-lorebook-bar"
        aria-label={pickLang("작품 설정 안전선·캐릭터 말투 제어", "Story canon safety line and character voice controls")}
        className="mb-5 rounded-2xl bg-raised/65 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-accent [word-break:keep-all]">
            {pickLang("작품 설정 안전선 · 캐릭터 말투 조절", "Story Canon Safety Line & Character Voice Tone")}
          </span>
          <span className="rounded-lg bg-panel/80 px-3 py-1.5 text-xs font-medium text-fg-3 [word-break:keep-all]">
            {pickLang("작가 승인 설정 기준 · 대화에 바로 반영", "Author-Approved Canon · Applied Live to Chat")}
          </span>
        </div>
        {selectedProfile ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-xl bg-panel/75 px-3 py-2 text-xs">
            {(() => {
              const checks = [
                Boolean(selectedProfile.personality.trim()),
                Boolean(selectedProfile.speechStyle.trim()),
                Boolean(selectedProfile.worldview.trim()),
                Boolean(selectedProfile.greeting.trim()),
                selectedProfile.forbiddenTopics.length > 0,
              ];
              const filled = checks.filter(Boolean).length;
              const pct = Math.round((filled / checks.length) * 100);
              return (
                <>
                  <span className="font-semibold text-fg-2 [word-break:keep-all]">
                    {pickLang(`공식 캐릭터 설정표 완성도 ${pct}%`, `Official sheet completeness ${pct}%`)}
                  </span>
                  <span className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="tabular-nums text-fg-3">{filled}/{checks.length}</span>
                </>
              );
            })()}
          </div>
        ) : null}
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("회차 스포일러 안전선", "Episode spoiler safety line")}
        >
          <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {pickLang("스포일러 안전선", "Spoiler Safety Line")}
          </span>
          {SPOILER_FENCE_OPTIONS.map((item) => {
            const active = item.id === spoilerFence;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`char-chat-rea-fence-${item.id}`}
                aria-pressed={active}
                onClick={() => {
                  setSpoilerFence(item.id);
                }}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 [word-break:keep-all]"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("캐릭터 발화 톤", "Character voice tone")}
        >
          <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {pickLang("말투 온도", "Voice Tone")}
          </span>
          {PERSONA_TONE_OPTIONS.map((item) => {
            const active = item.id === personaTone;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`char-chat-rea-tone-${item.id}`}
                aria-pressed={active}
                onClick={() => {
                  setPersonaTone(item.id);
                }}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 [word-break:keep-all]"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <p
          data-testid="character-chat-rea-status"
          aria-live="polite"
          className="mt-3 rounded-xl bg-panel/80 px-3 py-2 text-xs leading-relaxed text-fg [word-break:keep-all]"
        >
          {pickLang(
            `${activeFence.ko} + ${activeTone.ko} · ${activeFence.detailKo} (${activeTone.detailKo})`,
            `${activeFence.en} + ${activeTone.en} · ${activeFence.detailEn} (${activeTone.detailEn})`,
          )}
        </p>
      </section>

      </SiteDisclosure>
    </Container>
  );
}
