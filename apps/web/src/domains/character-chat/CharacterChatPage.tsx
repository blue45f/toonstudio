/**
 * 캐릭터 토크 — 팬 채팅 페이지 (`/character-chat`, 파일럿).
 *
 * 작가가 챗 공개를 켠(opt-in) 캐릭터와 대화한다. 대화의 근거는 작가가 승인한
 * 캐논 프로필(성격·말투·세계관·금지 주제)뿐이다. 엔진은 어댑터 뒤에 있다 —
 * 파일럿에서는 독자·작가가 등록한 자기 AI 키(BYOK)로 동작하고, 키가 없으면
 * "준비 중/키 등록 안내"를 보여준다. 캐릭터 목록과 인사말은 로그인 없이도
 * 볼 수 있다.
 */

import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Box, Check, ClipboardCopy, FileSpreadsheet, KeyRound, Link2, MessageCircle, Network, Search, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { CharacterChatSceneStarterBar } from "./CharacterChatSceneStarterBar";
import { buildCharacterChatDirectoryCsv, parseCharacterChatGuardParams } from "./character-chat-directory-csv";
import { CharacterAvatar, CharacterChatThread, type ScenePromptDraft } from "./CharacterChatThread";
import {
  findPublicProfileForWork,
  selectPublicCharacterChatProfiles,
} from "./character-chat-profile";
import {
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

export function CharacterChatPage() {
  const t = useBilingual("characterChat");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const chatHero = resolveAtelierHorizonHeroLocale("character-chat", lang);
  const { engine, ready } = useCharacterChatEngine();
  const hydrated = useCharacterChatHydrated();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialGuard = parseCharacterChatGuardParams(searchParams);
  const profiles = useCharacterChatStore((state) => state.profiles);
  const [characterQuery, setCharacterQuery] = useState(initialGuard.query);
  const [spoilerFence, setSpoilerFence] = useState<SpoilerFenceId>(initialGuard.spoilerFence);
  const [personaTone, setPersonaTone] = useState<PersonaToneId>(initialGuard.personaTone);
  const [chatLinkCopied, setChatLinkCopied] = useState(false);
  const [activeSceneSelection, setActiveSceneSelection] = useState<{
    readonly profileId: string;
    readonly kind: SceneStarterKind;
  } | null>(null);
  const [scenePromptDraft, setScenePromptDraft] = useState<ScenePromptDraft | null>(null);
  const [canonSheetCopied, setCanonSheetCopied] = useState(false);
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
      setChatLinkCopied(true);
      window.setTimeout(() => setChatLinkCopied(false), 2000);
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

  return (
    <Container size="wide" className="py-8">
      <SceneHead scene="alive" title={t("말 걸기", "Talk")} titleId="character-chat-title" corner={<span className="rounded-lg bg-panel px-2 py-1 text-xs font-bold text-fg-2">{t("파일럿", "Pilot")}</span>} />
      <details className="mb-6 mt-3 text-sm text-fg-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium">{t("대화 규칙", "Chat rules")}</summary>
        <p className="max-w-xl leading-relaxed">
            {t(
              "작가가 승인한 설정 그대로, 작품 속 캐릭터와 대화해 보세요. 작가가 금지한 주제는 대화에 나오지 않아요.",
              "Chat with characters exactly as their authors approved. Topics the author marked off-limits never come up.",
            )}
        </p>
      </details>

      {!ready ? (
        <section
          aria-label={t("AI 키 등록 안내", "AI key setup notice")}
          className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card p-4"
        >
          <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
            <KeyRound size={18} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-fg">
              {t("지금은 파일럿 기간이에요", "We're in pilot for now")}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {t(
                "등록한 AI 키로 대화가 열리며, 등록 전에는 캐릭터 프로필과 인사말을 둘러볼 수 있어요.",
                "Runs on your registered AI key; browse characters and greetings freely before setup.",
              )}
            </p>
          </div>
          <Link
            href={USER_AI_SETTINGS_HREF}
            className={buttonClass({ size: "sm", className: "min-h-11" })}
          >
            {t("AI 키 등록하러 가기", "Register an AI key")}
          </Link>
        </section>
      ) : null}

      {hydrated && workSlugParam && !workMatched ? (
        <p role="status" className="mb-4 rounded-xl border border-line bg-panel px-4 py-3 text-xs text-fg-2">
          {t(
            "이 작품은 아직 캐릭터 챗을 열지 않았어요. 대신 지금 열린 캐릭터들과 대화할 수 있어요.",
            "This work hasn't opened a character chat yet. You can still talk with the characters below.",
          )}
        </p>
      ) : null}

      {publicProfiles.length === 0 ? (
        <ActionableEmptyState
          art="generic"
          icon={MessageCircle}
          title={t("아직 열린 캐릭터 챗이 없어요", "No character chats are open yet")}
          description={t(
            "작가가 캐릭터 챗을 공개하면 여기에 나타나요. 작가라면 먼저 내 캐릭터부터 열어 보세요.",
            "When an author opens a character chat, it shows up here. If you're an author, try opening your own character first.",
          )}
          primary={{ href: "/character-chat/manage", label: t("캐릭터 챗 관리로 가기", "Go to chat management") }}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <section aria-label={t("대화할 캐릭터", "Characters to chat with")}>
            <div className="mb-2.5 flex items-center gap-1.5">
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
            </div>
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {filteredProfiles.map((profile) => {
                const active = profile.id === selectedProfile?.id;
                return (
                  <li key={profile.id} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(profile.id);
                        setCanonSheetCopied(false);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "flex min-h-11 w-56 items-center gap-3 rounded-2xl border p-3 text-left lg:w-full",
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
                          {profile.workTitle} · {profile.authorName}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-fg-2">
                          {profile.description}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {selectedProfile ? (
            <section
              aria-label={t(`${selectedProfile.characterName}와의 대화`, `Chat with ${selectedProfile.characterName}`)}
              className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel"
            >
              <div className="flex items-center gap-3 border-b border-line bg-card px-4 py-3">
                <CharacterAvatar profile={selectedProfile} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-fg">
                    {selectedProfile.characterName}
                    <span className="ml-2 text-xs font-medium text-fg-3">{selectedProfile.workTitle}</span>
                  </p>
                  <p className="truncate text-xs text-fg-3">
                    {t("작가가 승인한 설정으로 대화해요", "Chatting with author-approved canon")}
                  </p>
                </div>
                {selectedProfile.workSlug ? (
                  <Link
                    href={`/title/${encodeURIComponent(selectedProfile.workSlug)}`}
                    className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-accent hover:text-accent-2"
                  >
                    {t("작품 보러 가기", "View work")}
                  </Link>
                ) : null}
              </div>
              <details className="border-b border-line bg-card/60 px-4 py-1 text-xs text-fg-2">
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-fg-2">
                  {t("캐릭터 성격·말투·금지 주제 안내 보기", "View character personality, tone & off-limits topics")}
                </summary>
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
              </details>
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
              <CharacterChatThread
                profile={selectedProfile}
                engine={engine}
                ready={ready}
                spoilerFence={spoilerFence}
                personaTone={personaTone}
                scenePromptDraft={scenePromptDraft}
                onConsumeScenePromptDraft={handleConsumeScenePromptDraft}
              />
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
      <SiteDisclosure title={pickLang("대화 설정 예시 · 작가 도구", "Conversation examples and author tools")} className="mt-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Link
            href="/studio/assets/characters/new"
            data-testid="character-chat-shaper-bridge"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-3.5" })}
          >
            <Box size={14} aria-hidden />
            {pickLang("3D 캐릭터 작업실 열기", "Open 3D Character Studio")}
          </Link>
          <Link
            href="/studio/storyworld?view=settings"
            data-testid="character-chat-storyworld-bridge"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-3.5" })}
          >
            <Network size={14} aria-hidden />
            {pickLang("공식 캐릭터 설정표 열기", "Open Official Character Sheet")}
          </Link>
          {selectedProfile ? (
            <button
              type="button"
              data-testid="character-chat-copy-canon-sheet"
              onClick={async () => {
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
                  setCanonSheetCopied(true);
                } catch {
                  setCanonSheetCopied(false);
                }
              }}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-3.5" })}
            >
              {canonSheetCopied ? <Check size={14} aria-hidden /> : <ClipboardCopy size={14} aria-hidden />}
              <span role="status">
                {canonSheetCopied
                  ? pickLang("설정 요약 복사됨", "Canon Summary Copied")
                  : pickLang("캐릭터 설정 요약 복사", "Copy Canon Summary")}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="character-chat-copy-link"
            onClick={() => { void handleCopyCharacterLink(); }}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-3.5" })}
          >
            {chatLinkCopied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
            {pickLang(
              chatLinkCopied ? "대화 주소 복사됨" : "대화 주소 복사",
              chatLinkCopied ? "Chat Link Copied" : "Copy Chat Link",
            )}
          </button>
          <button
            type="button"
            data-testid="character-chat-export-csv"
            onClick={handleExportDirectoryCsv}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-3.5" })}
          >
            <FileSpreadsheet size={14} aria-hidden />
            {pickLang("캐릭터 목록 CSV", "Export Character CSV")}
          </button>
          <Link
            href="/character-chat/manage"
            className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1.5 rounded-full px-4" })}
          >
            <MessageCircle size={14} aria-hidden />
            {pickLang("작가이신가요? 캐릭터 챗 열기", "Are you an author? Open a character chat")}
          </Link>
        </div>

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
                  setCanonSheetCopied(false);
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
                  setCanonSheetCopied(false);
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
