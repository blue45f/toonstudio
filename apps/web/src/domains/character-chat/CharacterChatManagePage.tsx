/** 캐릭터 챗 관리 — 작가 승인 캐논 편집 및 활동 요약 (`/character-chat/manage`). */
import { QueryInput } from "@/shared/components/QueryInput";
import { Eye, EyeOff, FileSpreadsheet, Headphones, MessageCircle, Pencil, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import Link from "@/shared/navigation/router-link";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { GEMINI_CLARITY_QUICK_CARDS_8, NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4, resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { CharacterAvatar, CharacterChatThread } from "./CharacterChatThread";
import {
  buildCharacterChatManageCsv,
  parseCharacterChatVisibilityFilter,
  type CharacterChatVisibilityFilter,
} from "./character-chat-manage-csv";
import { CharacterChatVoiceFields } from "./CharacterChatVoiceFields";
import {
  characterChatProfileToDraft,
  validateCharacterChatProfileDraft,
} from "./character-chat-profile";
import { useCharacterChatHydrated, useCharacterChatStore } from "./character-chat-store";
import type {
  CharacterChatProfile,
  CharacterChatProfileDraft,
} from "./character-chat-types";
import { DEFAULT_CHARACTER_CHAT_VOICE } from "./character-chat-voice";
import { useCharacterChatEngine } from "./use-character-chat-engine";

const CHARACTER_GUIDE_AUDIO = NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4[0];
const CHARACTER_QUICK_CARD = GEMINI_CLARITY_QUICK_CARDS_8[1];

const EMPTY_DRAFT: CharacterChatProfileDraft = {
  characterName: "",
  workTitle: "",
  workSlug: "",
  authorName: "",
  description: "",
  personality: "",
  speechStyle: "",
  worldview: "",
  greeting: "",
  forbiddenTopics: [],
  appearanceHint: "",
  avatarUrl: "",
  canonSheetId: "",
  chatEnabled: false,
};

function parseForbiddenTopicsInput(value: string): string[] {
  return value
    .split(/[,，、\n]/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

function Field({
  label,
  hint,
  children,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold text-fg-2">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs leading-relaxed text-fg-3">{hint}</span> : null}
    </label>
  );
}

const inputClass =
  "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2.5 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none";

function ProfileCard({
  profile,
  onEdit,
  onToggleEnabled,
  onDelete,
  testOpen,
  onToggleTest,
}: {
  readonly profile: CharacterChatProfile;
  readonly onEdit: () => void;
  readonly onToggleEnabled: () => void;
  readonly onDelete: () => void;
  readonly testOpen: boolean;
  readonly onToggleTest: () => void;
}) {
  const t = useBilingual("characterChat");
  const activitySummary = useCharacterChatStore((state) => state.activitySummary);
  const { engine, ready } = useCharacterChatEngine();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const summary = activitySummary(profile.id);

  return (
    <li className="rounded-2xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <CharacterAvatar profile={profile} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5">
            <strong className="text-sm text-fg">{profile.characterName}</strong>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-bold",
                profile.chatEnabled ? "bg-good/10 text-good" : "bg-fg-3/10 text-fg-3",
              )}
            >
              {profile.chatEnabled ? t("챗 공개 중", "Chat open") : t("비공개", "Private")}
            </span>
            {profile.isDemo ? (
              <span className="rounded-full bg-fg-3/10 px-2 py-0.5 text-xs font-bold text-fg-3">
                {t("체험 예시", "Sample")}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 truncate text-xs text-fg-3">
            {profile.workTitle} · {profile.authorName || t("작가 이름 없음", "No author name")}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-2">{profile.description}</p>
          <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-3">
            <div className="flex gap-1">
              <dt>{t("대화", "Chats")}</dt>
              <dd className="font-bold text-fg-2">{summary.sessionCount}</dd>
            </div>
            <div className="flex gap-1">
              <dt>{t("팬 메시지", "Fan messages")}</dt>
              <dd className="font-bold text-fg-2">{summary.fanMessageCount}</dd>
            </div>
            <div className="flex gap-1">
              <dt>{t("캐릭터 답변", "Replies")}</dt>
              <dd className="font-bold text-fg-2">{summary.characterMessageCount}</dd>
            </div>
            <div className="flex gap-1">
              <dt>{t("금지 주제 차단", "Blocked topics")}</dt>
              <dd className="font-bold text-fg-2">{summary.blockedCount}</dd>
            </div>
            {summary.lastActiveAt ? (
              <div className="flex gap-1">
                <dt>{t("마지막 대화", "Last chat")}</dt>
                <dd className="font-bold text-fg-2">
                  {new Date(summary.lastActiveAt).toLocaleDateString(document.documentElement.lang || undefined)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onToggleEnabled}
          aria-pressed={profile.chatEnabled}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
        >
          {profile.chatEnabled ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
          {profile.chatEnabled ? t("공개 끄기", "Close chat") : t("챗 공개하기", "Open chat")}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
        >
          <Pencil size={14} aria-hidden />
          {t("설정 수정", "Edit canon")}
        </button>
        <button
          type="button"
          onClick={onToggleTest}
          aria-expanded={testOpen}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
        >
          <MessageCircle size={14} aria-hidden />
          {t("테스트 대화", "Test chat")}
        </button>
        {profile.chatEnabled ? (
          <Link
            href={`/character-chat?character=${encodeURIComponent(profile.id)}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
          >
            {t("팬 화면에서 보기", "Open fan view")}
          </Link>
        ) : null}
        {confirmingDelete ? (
          <span className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onDelete}
              className="min-h-11 rounded-lg bg-bad px-3 text-xs font-bold text-on-accent hover:bg-bad/90"
            >
              {t("정말 삭제", "Delete for real")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="min-h-11 rounded-lg border border-line px-3 text-xs font-bold text-fg-2"
            >
              {t("취소", "Cancel")}
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-bold text-fg-2 hover:border-bad/50 hover:text-bad"
          >
            <Trash2 size={14} aria-hidden />
            {t("삭제", "Delete")}
          </button>
        )}
      </div>

      {testOpen ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-line bg-panel">
          <p className="border-b border-line bg-card px-4 py-2 text-xs font-bold text-fg-2">
            {t("테스트 대화: 공개 전에도 여기서 캐릭터를 시험할 수 있어요", "Test chat — try the character here before opening it")}
            {!ready ? (
              <span className="ml-2 font-medium text-fg-3">
                {t("(AI 키를 등록하면 답변이 동작해요)", "(Replies need a registered AI key)")}
              </span>
            ) : null}
          </p>
          <CharacterChatThread profile={profile} engine={engine} ready={ready} />
        </div>
      ) : null}
    </li>
  );
}

export function CharacterChatManagePage() {
  const t = useBilingual("characterChat");
  const lang = useI18n((state) => state.lang) === "en" ? "en" : "ko";
  const actorId = useAuthActorId();
  const hydrated = useCharacterChatHydrated();
  const claimUnownedProfiles = useCharacterChatStore((state) => state.claimUnownedProfiles);
  const syncProfilesFromServer = useCharacterChatStore((state) => state.syncProfilesFromServer);
  const profiles = useCharacterChatStore((state) => state.profiles);
  const createProfile = useCharacterChatStore((state) => state.createProfile);
  const updateProfile = useCharacterChatStore((state) => state.updateProfile);
  const removeProfile = useCharacterChatStore((state) => state.removeProfile);
  const setProfileChatEnabled = useCharacterChatStore((state) => state.setProfileChatEnabled);
  const activitySummary = useCharacterChatStore((state) => state.activitySummary);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CharacterChatProfileDraft>(EMPTY_DRAFT);
  const [forbiddenInput, setForbiddenInput] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [testOpenId, setTestOpenId] = useState<string | null>(null);
  const [showAudioGuide, setShowAudioGuide] = useState(false);

  const myProfiles = useMemo(
    () =>
      profiles.filter(
        (profile) =>
          !profile.isDemo &&
          ((profile.ownerId ?? null) === null || (profile.ownerId ?? null) === actorId),
      ),
    [profiles, actorId],
  );
  const demoProfiles = useMemo(
    () => profiles.filter((profile) => profile.isDemo),
    [profiles],
  );

  const openNew = () => {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setForbiddenInput("");
    setErrors([]);
    setEditorOpen(true);
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const filterQuery = searchParams.get("q") ?? "";
  const visibilityFilter: CharacterChatVisibilityFilter = parseCharacterChatVisibilityFilter(
    searchParams.get("visibility"),
  );
  const hasManageFilters = Boolean(filterQuery.trim() || visibilityFilter !== "all");

  const visibleMyProfiles = useMemo(() => {
    const normalizedQ = filterQuery.trim().toLowerCase();
    return myProfiles.filter((profile) => {
      if (visibilityFilter === "open" && !profile.chatEnabled) return false;
      if (visibilityFilter === "private" && profile.chatEnabled) return false;
      if (!normalizedQ) return true;
      return `${profile.characterName} ${profile.workTitle} ${profile.authorName} ${profile.description}`
        .toLowerCase()
        .includes(normalizedQ);
    });
  }, [myProfiles, filterQuery, visibilityFilter]);
  const visibleDemoProfiles = useMemo(() => {
    const normalizedQ = filterQuery.trim().toLowerCase();
    return demoProfiles.filter((profile) => {
      if (visibilityFilter === "open" && !profile.chatEnabled) return false;
      if (visibilityFilter === "private" && profile.chatEnabled) return false;
      if (!normalizedQ) return true;
      return `${profile.characterName} ${profile.workTitle} ${profile.authorName} ${profile.description}`
        .toLowerCase()
        .includes(normalizedQ);
    });
  }, [demoProfiles, filterQuery, visibilityFilter]);

  const updateManageFilters = (nextQ: string, nextVisibility: CharacterChatVisibilityFilter) => {
    const next = new URLSearchParams(searchParams);
    if (nextQ.trim()) next.set("q", nextQ);
    else next.delete("q");
    if (nextVisibility !== "all") next.set("visibility", nextVisibility);
    else next.delete("visibility");
    setSearchParams(next, { replace: true });
  };

  const handleExportManageCsv = () => {
    const combined = [...visibleMyProfiles, ...visibleDemoProfiles];
    const source = combined.length > 0 ? combined : [...myProfiles, ...demoProfiles];
    if (source.length === 0) return;
    const csv = buildCharacterChatManageCsv(source, activitySummary);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toonstudio-character-chat-manage.csv";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // 복원이 끝난 뒤, 미귀속(레거시·게스트 작성) 프로필을 현재 계정 소유로 확정한다.
  // 소유가 확정된 뒤에는 다른 계정의 관리 화면에 나타나지 않는다.
  useEffect(() => {
    if (hydrated && actorId) claimUnownedProfiles(actorId);
  }, [hydrated, actorId, claimUnownedProfiles]);
  // 다른 기기에서 저장한 프로필을 서버에서 불러와 병합한다(실패해도 로컬 유지).
  useEffect(() => {
    if (hydrated && actorId) void syncProfilesFromServer();
  }, [hydrated, actorId, syncProfilesFromServer]);
  // 빈 상태의 "새 캐릭터 챗 만들기"는 ?new=1 딥링크로 들어온다 — 편집기를 바로 열고,
  // 파라미터는 소비 즉시 지워 새로고침·뒤로 가기로 편집기가 다시 열리지 않게 한다.
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    openNew();
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const openEdit = (profile: CharacterChatProfile) => {
    setEditingId(profile.id);
    setDraft(characterChatProfileToDraft(profile));
    setForbiddenInput(profile.forbiddenTopics.join(", "));
    setErrors([]);
    setEditorOpen(true);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const nextDraft: CharacterChatProfileDraft = {
      ...draft,
      forbiddenTopics: parseForbiddenTopicsInput(forbiddenInput),
    };
    const validationErrors = validateCharacterChatProfileDraft(nextDraft);
    if (validationErrors.length > 0) {
      setErrors(validationErrors);
      return;
    }
    const saved = editingId
      ? updateProfile(editingId, nextDraft)
      : createProfile(nextDraft);
    if (!saved) {
      setErrors([t("저장할 수 있는 프로필 수를 넘었어요. 오래된 프로필을 지우고 다시 시도해 주세요.", "You've reached the profile limit. Delete an old profile and try again.")]);
      return;
    }
    setEditorOpen(false);
    setEditingId(null);
    setStatus(
      saved.chatEnabled
        ? t(`"${saved.characterName}" 챗을 공개했어요. 팬 화면에서 바로 대화할 수 있어요.`, `Opened the chat for "${saved.characterName}". Fans can talk right away.`)
        : t(`"${saved.characterName}" 설정을 저장했어요. 공개는 목록에서 켤 수 있어요.`, `Saved "${saved.characterName}". You can open the chat from the list.`),
    );
  };

  const renderCard = (profile: CharacterChatProfile) => (
    <ProfileCard
      key={profile.id}
      profile={profile}
      onEdit={() => openEdit(profile)}
      onToggleEnabled={() => setProfileChatEnabled(profile.id, !profile.chatEnabled)}
      onDelete={() => {
        removeProfile(profile.id);
        setStatus(t(`"${profile.characterName}" 프로필을 지웠어요.`, `Deleted "${profile.characterName}".`));
      }}
      testOpen={testOpenId === profile.id}
      onToggleTest={() => setTestOpenId((current) => (current === profile.id ? null : profile.id))}
    />
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <SceneHead scene="pair" size="strip" className="mb-5" title={t("내 캐릭터 챗", "My characters")}
        action={{ label: t("만들기", "Create"), icon: Plus, onSelect: openNew }}
        moreLabel={t("더보기", "More")}
        more={[
          { label: t("팬 화면 보기", "Fan view"), icon: Eye, to: "/character-chat" },
          ...(myProfiles.length > 0 || demoProfiles.length > 0 ? [{ label: t("캐논·반응 요약 CSV", "Export canon summary CSV"), icon: FileSpreadsheet, onSelect: handleExportManageCsv }] : []),
        ]} />
      <AtelierPageVisualHero
        {...resolveAtelierClarityHeroLocale("character-persona-studio", lang)}
        testId="character-persona-visual-hero"
      >
        <p className="m-0">{t("저장한 승인 캐논만 팬 챗에 반영되며 금지 주제는 대화에서 자동 차단돼요.", "Only saved canon powers fan chats, and off-limits topics are blocked automatically.")}</p>
        {actorId ? null : <p className="m-0">{t("게스트 프로필은 이 브라우저에만 저장되며 로그인 시 계정에 동기화돼요.", "Guest profiles stay in this browser; sign in to sync across devices.")}</p>}
        <div className="grid gap-2.5 pt-1 sm:grid-cols-[minmax(0,1fr)_140px] sm:items-center">
          <div className="grid gap-2">
            <button
              type="button"
              data-testid="character-persona-audio-toggle"
              aria-pressed={showAudioGuide}
              onClick={() => setShowAudioGuide((open) => !open)}
              className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {showAudioGuide ? <X size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
              <span>{showAudioGuide ? t("오디오 가이드 닫기", "Close audio guide") : t(CHARACTER_GUIDE_AUDIO.titleKo, CHARACTER_GUIDE_AUDIO.titleEn)}</span>
            </button>
            {showAudioGuide ? (
              <audio controls preload="none" src={CHARACTER_GUIDE_AUDIO.src} aria-label={t(CHARACTER_GUIDE_AUDIO.titleKo, CHARACTER_GUIDE_AUDIO.titleEn)} className="w-full">
                <track kind="captions" src={CHARACTER_GUIDE_AUDIO.captionsSrc} srcLang="ko" label={t("한국어 자막", "Korean captions")} default />
              </audio>
            ) : null}
          </div>
          <figure className="m-0 overflow-hidden rounded-xl border border-line bg-card">
            <img src={CHARACTER_QUICK_CARD.src} alt={t(CHARACTER_QUICK_CARD.titleKo, CHARACTER_QUICK_CARD.titleEn)} loading="lazy" decoding="async" width={800} height={600} className="aspect-[4/3] h-auto w-full object-cover" />
          </figure>
        </div>
      </AtelierPageVisualHero>

      {status ? (
        <p role="status" className="mb-4 rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-xs font-semibold text-good">
          {status}
        </p>
      ) : null}

      {editorOpen ? (
        <form
          onSubmit={handleSubmit}
          aria-label={t("캐릭터 챗 설정 폼", "Character chat canon form")}
          className="mb-6 rounded-2xl border border-line bg-card p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-fg">
              {editingId ? t("승인 캐논 수정", "Edit approved canon") : t("새 캐릭터 챗 만들기", "New character chat")}
            </h2>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              aria-label={t("폼 닫기", "Close form")}
              className="grid size-11 place-items-center rounded-lg border border-line text-fg-3 hover:bg-raised hover:text-fg"
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          {errors.length > 0 ? (
            <div role="alert" className="mb-4 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3">
              <p className="text-xs font-bold text-bad">{t("저장 전에 확인해 주세요", "Check before saving")}</p>
              <ul className="mt-1 list-inside list-disc text-xs leading-relaxed text-bad">
                {errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("캐릭터 이름 *", "Character name *")}>
              <input
                value={draft.characterName}
                onChange={(event) => setDraft({ ...draft, characterName: event.target.value })}
                maxLength={60}
                required
                className={inputClass}
                placeholder={t("예: 레이나", "e.g. Reina")}
              />
            </Field>
            <Field label={t("작품 이름 *", "Work title *")}>
              <input
                value={draft.workTitle}
                onChange={(event) => setDraft({ ...draft, workTitle: event.target.value })}
                maxLength={80}
                required
                className={inputClass}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t("성격 *", "Personality *")} hint={t("어떤 사람인지, 무엇을 소중히 여기는지.", "Who they are and what they value.")}>
                <textarea
                  value={draft.personality}
                  onChange={(event) => setDraft({ ...draft, personality: event.target.value })}
                  rows={3}
                  maxLength={800}
                  required
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t("말투 *", "Speech style *")} hint={t("예: 짧은 반말, 조심스러운 존댓말, 사투리.", "e.g. blunt short sentences, careful honorifics, dialect.")}>
                <textarea
                  value={draft.speechStyle}
                  onChange={(event) => setDraft({ ...draft, speechStyle: event.target.value })}
                  rows={2}
                  maxLength={400}
                  required
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field
                label={draft.chatEnabled ? t("세계관·배경 *", "World & background *") : t("세계관·배경 (공개 시 필수)", "World & background (required to open)")}
                hint={t("챗을 공개하려면 필요해요. 캐릭터가 아는 세계의 범위를 정해요.", "Required to open the chat. Defines what the character knows.")}
              >
                <textarea
                  value={draft.worldview}
                  onChange={(event) => setDraft({ ...draft, worldview: event.target.value })}
                  rows={3}
                  maxLength={1500}
                  required={draft.chatEnabled}
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <SiteDisclosure title={t("더 적기", "Add more")} badge={9} defaultOpen={editingId !== null} bodyClassName="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("작품 주소 이름", "Work URL name")}
              hint={t("작품 페이지 주소 끝부분과 같으면 작품 페이지에서 바로 연결돼요.", "Match the end of the work page URL to link from the work page.")}
            >
              <input
                value={draft.workSlug}
                onChange={(event) => setDraft({ ...draft, workSlug: event.target.value })}
                maxLength={80}
                className={inputClass}
              />
            </Field>
            <Field label={t("작가 표시 이름", "Author display name")}>
              <input
                value={draft.authorName}
                onChange={(event) => setDraft({ ...draft, authorName: event.target.value })}
                maxLength={60}
                className={inputClass}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t("한 줄 소개", "One-line intro")} hint={t("캐릭터 목록에 보여요.", "Shown in the character list.")}>
                <input
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  maxLength={160}
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t("첫 인사말", "Greeting")} hint={t("대화를 열 때 캐릭터가 먼저 건네는 말. 비우면 기본 인사를 써요.", "The first line the character says. Leave empty for a default greeting.")}>
                <textarea
                  value={draft.greeting}
                  onChange={(event) => setDraft({ ...draft, greeting: event.target.value })}
                  rows={2}
                  maxLength={300}
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <CharacterChatVoiceFields
                value={draft.voice ?? DEFAULT_CHARACTER_CHAT_VOICE}
                onChange={(voice) => setDraft({ ...draft, voice })}
                previewText={
                  draft.greeting.trim()
                  || t("안녕하세요. 이런 목소리로 읽어 드려요.", "Hello. This is how I will sound.")
                }
              />
            </div>
            <div className="sm:col-span-2">
              <Field
                label={t("금지 주제 (쉼표로 구분)", "Off-limits topics (comma separated)")}
                hint={t("스포일러나 다루기 싫은 주제를 적으면 입력과 답변 양쪽에서 막아요.", "Spoilers or topics you don't want handled — blocked in both input and replies.")}
              >
                <input
                  value={forbiddenInput}
                  onChange={(event) => setForbiddenInput(event.target.value)}
                  className={inputClass}
                  placeholder={t("예: 최종화 결말, 주인공의 정체", "e.g. the finale ending, the hero's identity")}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t("외모 단서", "Appearance hint")} hint={t("팬이 캐릭터를 알아보는 단서예요.", "Cues so fans recognize the character.")}>
                <textarea
                  value={draft.appearanceHint}
                  onChange={(event) => setDraft({ ...draft, appearanceHint: event.target.value })}
                  rows={2}
                  maxLength={300}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label={t("캐릭터 이미지 주소", "Character image URL")} hint={t("웹 주소 또는 사이트 이미지 경로를 입력하세요.", "Enter a web URL or site image path.")}>
              <input
                value={draft.avatarUrl}
                onChange={(event) => setDraft({ ...draft, avatarUrl: event.target.value })}
                maxLength={500}
                className={inputClass}
              />
            </Field>
            <Field label={t("스튜디오 캐릭터 시트 연결 (선택)", "Link Studio character sheet (optional)")} hint={t("스튜디오 캐릭터 설정 시트와 연결할 때만 적어요.", "Only when linking a Studio character sheet.")}>
              <input
                value={draft.canonSheetId}
                onChange={(event) => setDraft({ ...draft, canonSheetId: event.target.value })}
                maxLength={80}
                className={inputClass}
              />
            </Field>
              </SiteDisclosure>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-fg-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.chatEnabled}
                onChange={(event) => setDraft({ ...draft, chatEnabled: event.target.checked })}
                className="size-4 accent-current"
              />
              {t("저장하면서 바로 챗 공개하기", "Open the chat as soon as I save")}
            </label>
          </div>

          <div className="mt-5 flex flex-wrap gap-1.5">
            <button
              type="submit"
              className="min-h-11 rounded-xl bg-accent px-5 text-sm font-bold text-on-accent hover:bg-accent/90"
            >
              {editingId ? t("승인 캐논 저장", "Save approved canon") : t("캐릭터 챗 만들기", "Create character chat")}
            </button>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="min-h-11 rounded-xl border border-line px-4 text-sm font-bold text-fg-2 hover:border-accent/50"
            >
              {t("취소", "Cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {(myProfiles.length > 0 || demoProfiles.length > 0) ? (
        <PageExtra>
        <SurfaceTelemetryAudioHud
          testId="character-chat-manage-telemetry-hud"
          audioButtonTestId="character-chat-manage-audio-btn"
          locale={t("ko", "en") === "en" ? "en" : "ko"}
          className="mb-4"
          title={t("승인 캐논 공개 현황", "Approved canon status")}
          summaryBadge={t(`총 ${myProfiles.length + demoProfiles.length}종`, `${myProfiles.length + demoProfiles.length} profiles`)}
          segments={[
            { id: "open", label: t("공개 캐논", "Open canon"), value: [...myProfiles, ...demoProfiles].filter((p) => p.chatEnabled).length, tone: "good" },
            { id: "closed", label: t("비공개 초안", "Private drafts"), value: [...myProfiles, ...demoProfiles].filter((p) => !p.chatEnabled).length, tone: "muted" },
            { id: "demo", label: t("체험 예시", "Samples"), value: demoProfiles.length, tone: "cool" },
          ]}
        />
        </PageExtra>
      ) : null}

      {myProfiles.length > 0 || hasManageFilters ? (
        <section
          aria-label={t("캐릭터 챗 검색 및 공개 상태 필터", "Filter character chats")}
          className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end"
        >
          <Field label={t("캐릭터·작품 검색", "Search character or work")}>
            <div className="relative">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
              <QueryInput
                type="search"
                data-testid="char-manage-search"
                value={filterQuery}
                onChange={(event) => updateManageFilters(event.target.value, visibilityFilter)}
                placeholder={t("캐릭터 이름, 작품명 검색", "Search character or work title")}
                className={`${inputClass} pl-9`}
              />
            </div>
          </Field>
          <Field label={t("공개 상태", "Chat visibility")}>
            <select
              data-testid="char-manage-visibility-filter"
              value={visibilityFilter}
              onChange={(event) =>
                updateManageFilters(
                  filterQuery,
                  parseCharacterChatVisibilityFilter(event.target.value),
                )
              }
              className={inputClass}
            >
              <option value="all">{t("전체 프로필", "All profiles")}</option>
              <option value="open">{t("챗 공개 중", "Chat open")}</option>
              <option value="private">{t("비공개", "Private")}</option>
            </select>
          </Field>
          {hasManageFilters ? (
            <button
              type="button"
              data-testid="char-manage-filter-reset"
              onClick={() => updateManageFilters("", "all")}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-fg"
            >
              <RotateCcw size={14} aria-hidden />
              {t("필터 초기화", "Reset")}
            </button>
          ) : null}
        </section>
      ) : null}

      <section aria-label={t("내 캐릭터 챗", "My character chats")}>
        <h2 className="sr-only">{t("내 캐릭터 챗", "My character chats")}</h2>
        {!hydrated ? (
          <p role="status" className="text-sm text-fg-2">
            {t("캐릭터 챗을 불러오는 중이에요…", "Loading your character chats…")}
          </p>
        ) : myProfiles.length === 0 ? (
          <SceneEmpty scene="clockbird" text={t("아직 만든 캐릭터 챗이 없어요", "You haven't created a character chat yet")} />
        ) : visibleMyProfiles.length === 0 ? (
          <p role="status" className="rounded-xl border border-dashed border-line bg-card p-6 text-center text-xs text-fg-3">
            {t("현재 검색·공개 필터 조건에 맞는 내 캐릭터가 없어요.", "No characters match the current search and visibility filters.")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">{visibleMyProfiles.map(renderCard)}</ul>
        )}
      </section>

      {demoProfiles.length > 0 ? (
        <SiteDisclosure className="mt-8" title={t("체험 예시 캐릭터", "Sample characters")} badge={demoProfiles.length} defaultOpen={hasManageFilters}>
          <p className="mb-3 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {t(
              "체험용으로 넣어 둔 가상의 캐릭터예요. 감을 잡는 데 쓰고, 지워도 돼요.",
              "Fictional sample characters to try things out. Get a feel, then delete them if you like.",
            )}
          </p>
          <ul className="flex flex-col gap-3">{visibleDemoProfiles.map(renderCard)}</ul>
        </SiteDisclosure>
      ) : null}
    </div>
  );
}
