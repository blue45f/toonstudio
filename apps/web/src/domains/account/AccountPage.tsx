import {
  getActiveI18nLocale,
  translateBilingualValueForActiveLocale,
} from "@/shared/lib/i18n-bilingual-copy";

// account·settings·userProfile 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./account-i18n";
import "./account-workspace.css";

import { Check, ChevronRight, ExternalLink, FileSpreadsheet, Link2, Music2, RefreshCw, RotateCcw, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";

import {
  ActivityTab,
  DeleteAccountDialog,
  PostsTab,
  ProfilePreview,
  SignInPrompt,
} from "./AccountPageSubSections";
import { CreatorRoleProfileEditor } from "./CreatorRoleProfileEditor";
import { buildAccountProfileSnapshotCsv } from "./account-csv";
import {
  captureProfileDraftScope,
  changedProfileFields,
  clearProfileDraft,
  getProfileDraftIdentityGeneration,
  isProfileDraftScopeCurrent,
  readProfileDraft,
  subscribeProfileDraftIdentity,
  writeProfileDraft,
  type ProfileDraftFields,
} from "./account-profile-draft";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { getCurrentUserId } from "@/platform/creator-client";
import { getMyProfileForEditing, updateMyProfile } from "@/platform/me-client";
import { FLOW_CLARITY_BGM_7, resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { AvatarUploader } from "@/shared/components/avatar-uploader";
import { MySpaceModuleChrome } from "@/shared/components/my-space-module-chrome";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  EMPTY_CREATOR_ROLE_PROFILE,
  creatorRoleDefinition,
  creatorText,
  type CreatorRoleProfile,
} from "@/shared/lib/creator-role-contract";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export { DeleteAccountDialog, ProfilePreview };

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccountPage", ko, en);

const ACCOUNT_MORNING_BGM = FLOW_CLARITY_BGM_7[0];
const ACCOUNT_BGM_CAPTIONS = "data:text/vtt;charset=utf-8,WEBVTT%0A%0A00:00.000%20-->%2001:30.000%0AMorning%20Atelier%20Desk%20BGM";

type Tab = "posts" | "activity" | "profile";
const TABS: { id: Tab; labelKey: string }[] = [
  { id: "posts", labelKey: "account.tabs.posts" },
  { id: "activity", labelKey: "account.tabs.activity" },
  { id: "profile", labelKey: "account.tabs.profile" },
];

function isTab(value: string | null): value is Tab {
  return value === "posts" || value === "activity" || value === "profile";
}

function moveProfileFocus(target: HTMLElement | null) {
  if (target instanceof HTMLDetailsElement) {
    target.open = true;
    target = target.querySelector("summary");
  }
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: "start" });
}

function ProfileTab({ userId }: { userId: string }) {
  const t = useT();
  const { data: session } = useSession();
  const user = session?.user;
  const fallbackInitial = (user?.name ?? user?.email ?? "U").charAt(0).toUpperCase();

  const [name, setName] = useState(user?.name ?? "");
  const [bio, setBio] = useState("");
  const [image, setImage] = useState<string | null>(user?.image ?? null);
  const [creatorRoleProfile, setCreatorRoleProfile] = useState<CreatorRoleProfile>(() => ({
    ...EMPTY_CREATOR_ROLE_PROFILE,
    secondaryRoles: [],
    specialties: [],
  }));
  const [roleProfileTouched, setRoleProfileTouched] = useState(false);
  const [profileLoading, setProfileLoading] = useState(Boolean(user?.id));
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<ProfileDraftFields | null>(null);
  const [draftScope] = useState(() => captureProfileDraftScope(userId));
  const draftRevision = useRef<number | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [draftRecovered, setDraftRecovered] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id) {
      setProfileLoading(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setProfileLoading(true);
    setLoadError(false);
    setRoleProfileTouched(false);
    getMyProfileForEditing(controller.signal)
      .then((profile) => {
        if (!alive || !isProfileDraftScopeCurrent(draftScope)) return;
        const serverFields: ProfileDraftFields = {
          name: profile.name || "",
          bio: profile.bio || "",
          image: profile.image ?? null,
          creatorRoleProfile: profile.creatorRoleProfile,
        };
        const recovered = readProfileDraft(draftScope);
        const fields = { ...serverFields, ...recovered?.patch };
        draftRevision.current = recovered?.revision ?? null;
        setName(fields.name);
        setBio(fields.bio);
        setImage(fields.image);
        setCreatorRoleProfile(fields.creatorRoleProfile);
        setRoleProfileTouched(Boolean(recovered?.patch.creatorRoleProfile));
        setDraftRecovered(recovered !== null);
        setLoaded(serverFields);
      })
      .catch(() => {
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setProfileLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [user?.id, reloadKey, draftScope]);

  const dirty =
    roleProfileTouched ||
    (loaded !== null &&
      (name !== loaded.name || bio !== loaded.bio || (image ?? null) !== loaded.image));

  const profileUnavailable = profileLoading || loadError || loaded === null;
  const editingDisabled = saving || profileUnavailable;

  useEffect(() => {
    if (!loaded || profileUnavailable) return;
    if (dirty) {
      draftRevision.current = writeProfileDraft(
        draftScope,
        changedProfileFields({ name, bio, image, creatorRoleProfile }, loaded, roleProfileTouched),
      );
    } else {
      clearProfileDraft(draftScope, draftRevision.current);
    }
  }, [name, bio, image, creatorRoleProfile, loaded, roleProfileTouched, dirty, profileUnavailable, draftScope]);

  const markEdited = useCallback(() => {
    setSaved(false);
    setError(null);
  }, []);

  const onSave = async () => {
    if (!isProfileDraftScopeCurrent(draftScope)
      || savingRef.current || profileUnavailable || !loaded || !name.trim() || !dirty) return;
    savingRef.current = true;
    const savingDraftRevision = draftRevision.current;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateMyProfile({
        ...(name !== loaded.name ? { name: name.trim() } : {}),
        ...(bio !== loaded.bio ? { bio: bio.trim() } : {}),
        ...(image !== loaded.image ? { image } : {}),
        ...(roleProfileTouched ? { creatorRoleProfile } : {}),
      });
      if (!isProfileDraftScopeCurrent(draftScope)) return;
      clearProfileDraft(draftScope, savingDraftRevision);
      setDraftRecovered(false);
      setCreatorRoleProfile(updated.creatorRoleProfile);
      setRoleProfileTouched(false);
      setLoaded({
        name: updated.name || "",
        bio: updated.bio || "",
        image: updated.image ?? null,
        creatorRoleProfile: updated.creatorRoleProfile,
      });
      setName(updated.name || "");
      setBio(updated.bio || "");
      setImage(updated.image ?? null);
      setSaved(true);
    } catch (err) {
      if (!isProfileDraftScopeCurrent(draftScope)) return;
      setError(err instanceof Error ? err.message : t("account.profile.errorSave"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const discardDraft = () => {
    if (!loaded || editingDisabled) return;
    clearProfileDraft(draftScope, draftRevision.current);
    setName(loaded.name);
    setBio(loaded.bio);
    setImage(loaded.image);
    setCreatorRoleProfile(loaded.creatorRoleProfile);
    setRoleProfileTouched(false);
    setDraftRecovered(false);
    setSaved(false);
    setError(null);
    nameInputRef.current?.focus();
  };

  const handleExportProfileCsv = () => {
    const csv = buildAccountProfileSnapshotCsv({
      userId,
      name,
      bio,
      roleProfile: creatorRoleProfile,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-profile-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const nameInvalid = name.trim().length === 0;
  const previousField = useRef<HTMLElement | null>(null);
  const jump = (id: string) => moveProfileFocus(document.getElementById(id));


  if (profileLoading) {
    return (
      <div className="max-w-4xl space-y-6" role="status">
        <span className="sr-only">{bi("프로필을 불러오는 중…", "Loading profile…")}</span>
        <div className="rounded-2xl border border-line bg-panel/40 p-5" aria-hidden>
          <span className="skeleton mb-4 block h-5 w-28 rounded" />
          <span className="skeleton block size-20 rounded-full" />
        </div>
        <div className="rounded-2xl border border-line bg-panel/40 p-5" aria-hidden>
          <span className="skeleton mb-2 block h-5 w-20 rounded" />
          <span className="skeleton mb-4 block h-11 rounded-xl" />
          <span className="skeleton mb-2 block h-5 w-20 rounded" />
          <span className="skeleton block h-24 rounded-xl" />
        </div>
        <div className="rounded-2xl border border-line bg-panel/40 p-5" aria-hidden>
          <span className="skeleton block h-64 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <form
      aria-label={bi("공개 프로필 편집", "Edit public profile")}
      onSubmit={(event) => { event.preventDefault(); void onSave(); }}
      className="account-profile-form grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start"
      onFocusCapture={({ target }) => {
        if (target instanceof HTMLElement && target.matches("#profile-name, #profile-bio, #profile-role > summary")) {
          previousField.current = target;
        }
      }}
    >
      <div className="account-profile-fields min-w-0 space-y-6">
        {loadError && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/5 px-4 py-3"
            role="alert"
          >
            <p className="text-sm text-bad [word-break:keep-all]">{t("account.profile.loadingError")}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised [word-break:keep-all]"
            >
              <RefreshCw size={14} aria-hidden />
              {bi("다시 불러오기", "Retry")}
            </button>
          </div>
        )}
        {draftRecovered && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/40 px-4 py-3">
            <p className="text-sm text-fg-2 [word-break:keep-all]">{t("account.profile.draftRecovered")}</p>
            <button
              type="button"
              onClick={discardDraft}
              disabled={editingDisabled}
              className={buttonClass({ variant: "outline", className: "min-h-11 [word-break:keep-all]" })}
            >
              {t("account.profile.discardDraft")}
            </button>
          </div>
        )}
        <div className="account-profile-jumps" role="group" aria-label={bi("프로필 편집 이동", "Jump to profile section")}>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => jump("profile-photo-title")} aria-controls="profile-photo-title">{bi("사진", "Photo")}</button>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => jump("profile-name")} aria-controls="profile-name" disabled={editingDisabled}>{bi("이름·소개", "Name and bio")}</button>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => jump("profile-role")} aria-controls="profile-role">{bi("직무·협업", "Roles")}</button>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => jump("profile-preview-title")} aria-controls="profile-preview-title">{bi("미리보기", "Preview")}<ChevronRight size={15} aria-hidden /></button>
        </div>
        <SurfaceTelemetryAudioHud
          testId="account-profile-telemetry-hud"
          audioButtonTestId="account-profile-telemetry-audio-btn"
          locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
          title={bi("공개 프로필 구성 완성도", "Public profile completeness")}
          summaryBadge={dirty ? bi("변경 사항 있음", "Modified") : bi("저장 완료 상태", "Synced")}
          segments={[
            { id: "core", label: bi("기본 항목", "Core fields"), value: [name.trim(), bio.trim(), image].filter(Boolean).length, tone: "good" },
            { id: "roles", label: bi("직무·전문", "Roles & specialties"), value: (creatorRoleProfile.primaryRole ? 1 : 0) + (creatorRoleProfile.secondaryRoles?.length ?? 0) + (creatorRoleProfile.specialties?.length ?? 0), tone: "accent" },
            { id: "pending", label: bi("미저장 변경", "Pending edits"), value: dirty ? 1 : 0, tone: dirty ? "warn" : "cool" },
          ]}
        />
        <section className="rounded-2xl border border-line bg-panel/40 p-5">
          <h2 id="profile-photo-title" tabIndex={-1} className="mb-3 text-sm font-semibold text-fg [word-break:keep-all]">{t("account.profile.photoTitle")}</h2>
          <AvatarUploader
            value={image}
            fallbackText={fallbackInitial}
            onChange={(next) => {
              setImage(next);
              markEdited();
            }}
            onError={setError}
            disabled={editingDisabled}
          />
        </section>

        <section className="space-y-4 rounded-2xl border border-line bg-panel/40 p-5">
          <div>
            <label htmlFor="profile-name" className="mb-1.5 block text-sm font-semibold text-fg [word-break:keep-all]">
              {t("account.profile.nameLabel")}
            </label>
            <input
              ref={nameInputRef}
              id="profile-name"
              type="text"
              value={name}
              maxLength={60}
              required
              aria-invalid={nameInvalid}
              aria-describedby={nameInvalid ? "profile-name-required" : undefined}
              onChange={(e) => {
                setName(e.target.value);
                markEdited();
              }}
              disabled={editingDisabled}
              className="min-h-11 w-full rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm text-fg outline-none transition-colors focus:border-accent/70 focus-visible:ring-2 focus-visible:ring-accent/40"
              placeholder={t("account.profile.namePlaceholder")}
            />
            {nameInvalid && (
              <p id="profile-name-required" className="mt-1 text-xs text-bad [word-break:keep-all]">{t("account.profile.nameRequired")}</p>
            )}
          </div>
          <div>
            <label htmlFor="profile-bio" className="mb-1.5 block text-sm font-semibold text-fg [word-break:keep-all]">
              {t("account.profile.bioLabel")}
            </label>
            <textarea
              id="profile-bio"
              aria-describedby="profile-bio-length"
              value={bio}
              maxLength={280}
              rows={3}
              onChange={(e) => {
                setBio(e.target.value);
                markEdited();
              }}
              disabled={editingDisabled}
              className="w-full resize-y rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm text-fg outline-none transition-colors focus:border-accent/70 focus-visible:ring-2 focus-visible:ring-accent/40"
              placeholder={t("account.profile.bioPlaceholder")}
            />
            <p id="profile-bio-length" className="numeral mt-1 text-right text-xs tabular-nums text-fg-3">
              {t("account.profile.bioLength").replace("{length}", String(bio.length))}
            </p>
          </div>
        </section>

        <details id="profile-role" className="rounded-2xl border border-line bg-panel/40">
          <summary className="min-h-11 cursor-pointer rounded-2xl px-5 py-3 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {bi("직무·협업 정보 (선택)", "Role and collaboration (optional)")}
            <span className="ml-2 text-xs font-normal text-fg-2">
              {roleProfileTouched
                ? bi("저장 전", "Unsaved")
                : creatorRoleProfile.primaryRole
                  ? bi("설정한 직무 확인·수정", "Review or edit your role")
                  : bi("필요할 때 추가하세요", "Add when needed")}
            </span>
          </summary>
          <div className="p-3 pt-0">
            <CreatorRoleProfileEditor
              value={creatorRoleProfile}
              onChange={(next) => {
                setCreatorRoleProfile(next);
                setRoleProfileTouched(true);
                markEdited();
              }}
              disabled={editingDisabled}
            />
          </div>
        </details>

        {error && (
          <p className="rounded-xl border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-sm text-bad [word-break:keep-all]" role="alert">
            {error}
          </p>
        )}

        <div className="account-profile-save flex flex-wrap items-center gap-2.5" data-dirty={dirty || undefined}>
          <button
            type="submit"
            disabled={editingDisabled || nameInvalid || !dirty}
            aria-busy={saving || undefined}
            className={buttonClass({ variant: "solid", className: "min-h-11 gap-1.5" })}
          >
            {saving ? (
              <span
                aria-hidden="true"
                data-testid="account-saving-indicator"
                className="inline-flex h-2 w-5 items-center overflow-hidden rounded-full bg-on-accent/30 p-0.5"
              >
                <span className="h-full w-3 rounded-full bg-on-accent" />
              </span>
            ) : saved ? (
              <Check size={16} aria-hidden="true" />
            ) : null}
            {saving ? t("account.profile.saving") : saved ? t("account.profile.saved") : t("account.profile.saveButton")}
          </button>
          {dirty && !editingDisabled ? (
            <button
              type="button"
              data-testid="account-reset-unsaved"
              onClick={discardDraft}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5" })}
            >
              <RotateCcw size={14} aria-hidden />
              {bi("변경 취소", "Discard changes")}
            </button>
          ) : null}
          <button
            type="button"
            className="account-preview-jump min-h-11 [word-break:keep-all]"
            aria-controls="profile-preview-title"
            onClick={() => jump("profile-preview-title")}
          >
            {bi("공개 모습 확인", "Preview changes")}
          </button>
          <button
            type="button"
            data-testid="account-export-profile-csv"
            disabled={profileUnavailable}
            onClick={handleExportProfileCsv}
            className={buttonClass({ variant: "outline", className: "ml-auto min-h-11 gap-1.5 text-xs [word-break:keep-all]" })}
          >
            <FileSpreadsheet size={14} aria-hidden />
            {bi("프로필 백업 CSV", "Export profile CSV")}
          </button>
        </div>
        <p role="status" aria-live="polite" className="text-sm text-fg-2 [word-break:keep-all]">
          {saved ? bi("프로필을 저장했어요.", "Your profile has been saved.")
            : draftRecovered ? t("account.profile.draftRestored") : null}
        </p>

        <section className="account-profile-security rounded-2xl border border-line bg-panel/40 p-5">
          <h2 className="text-sm font-semibold text-fg [word-break:keep-all]">
            {bi("계정 보안과 탈퇴", "Account security and deletion")}
          </h2>
          <Link
            href="/settings?view=account#account-security"
            className="mt-3 inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg [word-break:keep-all]"
          >
            {bi("설정 계정 탭 열기", "Open account settings")}
            <ChevronRight size={14} />
          </Link>
        </section>
      </div>

      <aside className="account-preview min-w-0 space-y-4 xl:sticky xl:top-[var(--site-header-sticky-offset,5rem)]">
        <Creator3dBusinessCardPreview
          name={name}
          bio={bio}
          image={image}
          fallbackInitial={fallbackInitial}
          creatorRoleProfile={creatorRoleProfile}
          userId={userId}
        />
        <ProfilePreview
          name={name}
          bio={bio}
          image={image}
          fallbackInitial={fallbackInitial}
          creatorRoleProfile={creatorRoleProfile}
          dirty={dirty}
          userId={userId}
        />
        <button
          type="button"
          disabled={editingDisabled}
          className="account-edit-return min-h-11 [word-break:keep-all]"
          onClick={() => {
            const previous = previousField.current;
            moveProfileFocus(previous?.isConnected && !previous.matches(":disabled")
              ? previous : nameInputRef.current);
          }}
        >
          {bi("편집으로 돌아가기", "Back to editing")}
        </button>
      </aside>
    </form>
  );
}

const CARD_FINISHES = [
  { id: "draw" as const, ko: "버밀리온", en: "Vermilion" },
  { id: "3d" as const, ko: "세룰리온", en: "Cerulean" },
  { id: "character" as const, ko: "마리골드", en: "Marigold" },
] as const;

function Creator3dBusinessCardPreview({
  name, bio, image, fallbackInitial, creatorRoleProfile, userId,
}: {
  readonly name: string; readonly bio: string; readonly image: string | null;
  readonly fallbackInitial: string; readonly creatorRoleProfile: CreatorRoleProfile; readonly userId: string;
}) {
  const [finish, setFinish] = useState<"draw" | "3d" | "character">("draw");
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sx: 30, sy: 24 });
  const locale = getActiveI18nLocale().startsWith("ko") ? "ko" : "en";
  const primaryRole = creatorRoleDefinition(creatorRoleProfile.primaryRole);
  const displayName = name.trim() || bi("크리에이터 이름", "Creator Name");
  const displayBio = bio.trim() || bi("작품 세계와 한 줄 소개가 이 명함에 표시돼요.", "Your one-line bio appears on this public card.");

  return (
    <section aria-label={bi("공개 크리에이터 3D 명함 프리뷰", "Public creator 3D business card preview")} data-testid="account-creator-3d-card" data-spectrum-domain={finish} className="space-y-2.5">
      <div
        className="atelier-emblem-stage block w-full p-4 text-left"
        style={{ ["--tilt-x" as string]: `${tilt.rx}deg`, ["--tilt-y" as string]: `${tilt.ry}deg`, ["--sheen-x" as string]: `${tilt.sx}%`, ["--sheen-y" as string]: `${tilt.sy}%` }}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const px = (event.clientX - rect.left) / rect.width;
          const py = (event.clientY - rect.top) / rect.height;
          setTilt({ rx: (0.5 - py) * 9, ry: (px - 0.5) * 11, sx: Math.round(px * 100), sy: Math.round(py * 100) });
        }}
        onPointerLeave={() => setTilt({ rx: 0, ry: 0, sx: 30, sy: 24 })}
      >
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-bold uppercase tracking-wide" style={{ color: "var(--spectrum-domain-pigment)" }}>TOONSTUDIO · CREATOR PASS</span>
          <img src="/brand/toonstudio-premium-icons/character.webp" alt="" aria-hidden="true" width={28} height={28} loading="lazy" decoding="async" className="size-7 shrink-0 object-contain" />
        </div>
        <div className="relative z-10 mt-3 flex items-center gap-3">
          {image ? (
            <img src={image} alt="" width={48} height={48} className="size-12 shrink-0 rounded-full object-cover" />
          ) : (
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full font-display text-base font-bold" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
              {fallbackInitial}
            </span>
          )}
          <div className="min-w-0 flex-1 [word-break:keep-all]">
            <p className="truncate text-sm font-bold text-fg">{displayName}</p>
            <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-fg-2">{displayBio}</p>
          </div>
        </div>
        <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <span className="truncate font-mono text-xs text-fg-3">/u/{userId}</span>
          {creatorRoleProfile.roleVisibility && primaryRole ? (
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
              {creatorText(primaryRole.label, locale)}
            </span>
          ) : null}
        </div>
      </div>
      <div role="group" aria-label={bi("명함 컬러 안료 선택", "Select card pigment")} className="flex flex-wrap gap-1.5">
        {CARD_FINISHES.map((option) => (
          <button key={option.id} type="button" data-spectrum-domain={option.id} aria-pressed={finish === option.id} onClick={() => setFinish(option.id)} className="atelier-kinetic-pill min-h-11 flex-1 px-2.5 py-2 text-xs [word-break:keep-all]">
            {locale === "ko" ? option.ko : option.en}
          </button>
        ))}
      </div>
    </section>
  );
}

export function AccountPage() {
  const t = useT();
  const { status } = useSession();
  const profileIdentityGeneration = useSyncExternalStore(
    subscribeProfileDraftIdentity,
    getProfileDraftIdentityGeneration,
    getProfileDraftIdentityGeneration,
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const [showBgm, setShowBgm] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const urlCopied = copyState === "copied";
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  const tabParam = searchParams.get("tab");
  const tab: Tab = isTab(tabParam) ? tabParam : "posts";
  const userId = getCurrentUserId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (status !== "authenticated" || !userId) {
    return <SignInPrompt />;
  }

  const publicProfilePath = `/u/${encodeURIComponent(userId)}`;

  const copyPublicUrl = async () => {
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(`${window.location.origin}${publicProfilePath}`);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    } finally {
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopyState("idle"), 4500);
    }
  };

  const setTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true, preventScrollReset: true });
  };

  const onTabKeyDown = (index: number) => (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    setTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  const lang = getActiveI18nLocale().startsWith("ko") ? "ko" : "en";

  return (
    <Container size="wide" className="account-workspace py-6 sm:py-10">
      <MySpaceModuleChrome />
      <div className="mb-5">
        <AtelierPageVisualHero {...resolveAtelierClarityHeroLocale("account-profile-atelier", lang)} testId="account-visual-hero">
          <p className="m-0 [word-break:keep-all]">{t("account.page.subtitle")}</p>
          <p className="m-0 [word-break:keep-all]">{t("account.profile.photoDesc")}</p>
          <button
            type="button"
            data-testid="account-bgm-toggle"
            aria-pressed={showBgm}
            onClick={() => setShowBgm((open) => !open)}
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
          >
            {showBgm ? <X size={14} aria-hidden /> : <Music2 size={14} aria-hidden />}
            {showBgm ? bi("작업실 BGM 닫기", "Close atelier BGM") : bi(`${ACCOUNT_MORNING_BGM.titleKo} (${ACCOUNT_MORNING_BGM.durationLabel})`, `${ACCOUNT_MORNING_BGM.titleEn} (${ACCOUNT_MORNING_BGM.durationLabel})`)}
          </button>
          {showBgm ? (
            <audio controls preload="none" src={ACCOUNT_MORNING_BGM.src} aria-label={bi(ACCOUNT_MORNING_BGM.titleKo, ACCOUNT_MORNING_BGM.titleEn)} className="w-full">
              <track kind="captions" src={ACCOUNT_BGM_CAPTIONS} srcLang={lang} label={bi("연주곡 자막", "Music captions")} />
            </audio>
          ) : null}
        </AtelierPageVisualHero>
      </div>
      <header className="account-heading mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-7">
        <div>
          <p className="eyebrow flex items-center gap-1.5 text-accent [word-break:keep-all]">
            <UserRound size={14} /> {t("account.page.eyebrow")}
          </p>
          <h1 className="mt-2 text-[clamp(1.6rem,7vw,1.875rem)] font-bold tracking-tight [word-break:keep-all] sm:text-4xl">
            {t("account.page.title")}
          </h1>
        </div>
        <div className="account-header-actions flex flex-wrap items-center gap-2">
          <Link
            href="/settings?view=account#account-security"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            {bi("계정 설정", "Account settings")}
            <ChevronRight size={14} aria-hidden />
          </Link>
          <button
            type="button"
            data-testid="account-copy-public-url"
            aria-live="polite"
            onClick={() => void copyPublicUrl()}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            {urlCopied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
            {urlCopied
              ? bi("프로필 주소 복사됨", "Profile URL copied")
              : bi("공개 프로필 주소 복사", "Copy public URL")}
          </button>
          <Link
            href={publicProfilePath}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            {bi("내 공개 프로필", "Public profile")}
            <ExternalLink size={14} aria-hidden />
          </Link>
          {copyState === "failed" && (
            <p className="account-copy-error [word-break:keep-all]" role="status">
              {bi("복사할 수 없어요. 내 공개 프로필 링크에서 주소를 복사해 주세요.", "Copy failed. Copy the address from the Public profile link.")}
            </p>
          )}
        </div>
      </header>

      <div
        role="tablist"
        aria-label={t("account.page.tabsAria")}
        className="account-tabs mb-6 flex border-b border-line"
      >
        {TABS.map((option, index) => {
          const on = option.id === tab;
          return (
            <button
              key={option.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`account-tab-${option.id}`}
              aria-controls={`account-panel-${option.id}`}
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => setTab(option.id)}
              onKeyDown={onTabKeyDown(index)}
              className={cn(
                "-mb-px inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors",
                on
                  ? "border-accent text-fg"
                  : "border-transparent text-fg-2 hover:text-fg",
              )}
            >
              <span className="account-tab-number tabular-nums" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
              {t(option.labelKey)}
            </button>
          );
        })}
      </div>

      <section id="account-panel-posts" role="tabpanel" aria-labelledby="account-tab-posts" hidden={tab !== "posts"}>
        {tab === "posts" && <PostsTab userId={userId} />}
      </section>
      <section id="account-panel-activity" role="tabpanel" aria-labelledby="account-tab-activity" hidden={tab !== "activity"}>
        {tab === "activity" && <ActivityTab />}
      </section>
      <section id="account-panel-profile" role="tabpanel" aria-labelledby="account-tab-profile" hidden={tab !== "profile"}>
        <ProfileTab key={`${userId}:${profileIdentityGeneration}`} userId={userId} />
      </section>
    </Container>
  );
}
