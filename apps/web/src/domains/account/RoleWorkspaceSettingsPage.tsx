import {
  Briefcase,
  Check,
  FileSpreadsheet,
  Film,
  Headphones,
  Loader2,
  LogIn,
  PenLine,
  Play,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { useSiteTabs } from "@/domains/legal/public/site-tabs";

import { CreatorRoleProfileEditor } from "./CreatorRoleProfileEditor";
import { buildRoleProfileCsv } from "./role-profile-csv";

import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getMyProfile, subscribeMyProfile, updateMyProfile, type MeProfile } from "@/platform/me-client";
import type { CreatorRoleProfile } from "@/shared/lib/creator-role-contract";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";

function bi(ko: string, en: string): string {
  return translateBilingualValueForActiveLocale("RoleWorkspaceSettingsPage", ko, en);
}

const StudioLibraryPersonalizePanels = lazyRetry(
  () =>
    import("@/domains/creator/public/role-personalization").then((module) => ({
      default: module.StudioLibraryPersonalizePanels,
    })),
  "RoleWorkspacePersonalizePanels",
);

type RoleSettingsTab = "profile" | "workspace";

const ROLE_SETTINGS_TABS: readonly RoleSettingsTab[] = ["profile", "workspace"];
const WORKSPACE_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[2];
const WORKSPACE_VIDEO_OVERVIEW = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[2];
const MEDIA_TOGGLE_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export function RoleWorkspaceSettingsPage() {
  const lang = useI18n((state) => state.lang);
  const userId = useApp((state) => state.userId);
  const roleHero = resolveAtelierHorizonHeroLocale("role-workspace", lang);
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const { value: tab, select, isMounted } = useSiteTabs({
    ids: ROLE_SETTINGS_TABS,
    fallback: "profile",
    param: "tab",
  });
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const workspaceMounted = isMounted("workspace");
  const tabRef = useRef(tab);
  const workspaceMountedRef = useRef(workspaceMounted);
  const lastSyncedProfileRef = useRef<MeProfile | null>(null);

  useEffect(() => {
    tabRef.current = tab;
    workspaceMountedRef.current = workspaceMounted;
  }, [tab, workspaceMounted]);

  const handleProfileSaved = useCallback((updatedProfile: MeProfile) => {
    if (lastSyncedProfileRef.current === updatedProfile) return;
    lastSyncedProfileRef.current = updatedProfile;
    if (tabRef.current !== "workspace" && workspaceMountedRef.current) {
      setWorkspaceRevision((rev) => rev + 1);
    }
  }, []);

  useEffect(() => {
    lastSyncedProfileRef.current = null;
    if (!userId || typeof subscribeMyProfile !== "function") return;
    return subscribeMyProfile((nextProfile) => {
      if (!nextProfile || nextProfile.id !== userId) return;
      if (lastSyncedProfileRef.current === nextProfile) return;
      lastSyncedProfileRef.current = nextProfile;
      if (tabRef.current !== "workspace" && workspaceMountedRef.current) {
        setWorkspaceRevision((rev) => rev + 1);
      }
    });
  }, [userId]);

  return (
    <Container className="space-y-5 py-4 sm:py-7">
      <SceneHead
        scene="aprons"
        size="strip"
        title={tab === "profile" ? bi("내 직군", "My role") : bi("작업환경", "Workspace")}
        corner={
          <SceneSwitch
            label={bi("직군·작업환경 설정", "Role and workspace settings")}
            items={[
              { id: "profile", icon: Briefcase, label: bi("내 직군", "My role"), active: tab === "profile", onSelect: () => select("profile") },
              { id: "workspace", icon: SlidersHorizontal, label: bi("작업환경", "Workspace"), active: tab === "workspace", onSelect: () => select("workspace") },
            ]}
          />
        }
        {...(!userId && tab === "profile" ? { action: { label: bi("로그인", "Sign in"), icon: LogIn, to: "/auth/login" } } : {})}
        more={[
          { id: "canvas", icon: PenLine, label: bi("스튜디오 캔버스 열기", "Open Studio Canvas"), to: "/studio/canvas" },
          { id: "settings", icon: Settings, label: bi("설정으로 돌아가기", "Back to settings"), to: "/settings" },
        ]}
      />

      <div className="empty:hidden">
        <AtelierPageVisualHero
          {...roleHero}
          testId="role-workspace-atelier-hero"
          disclosureCount={3}
        >
          <p className="m-0">
            {bi(
              "직군은 기능 접근을 막는 권한이 아니라, 자주 쓰는 화면·기본 선택·알림 수준을 내 일에 맞게 바꿔 주는 프리셋이에요. 직군을 바꿔도 모든 기능을 그대로 쓸 수 있어요.",
              "Your role is not a permission gate — it is a preset that tunes default views, shortcuts and notification levels to your work. Every feature stays available either way.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {WORKSPACE_AUDIO_GUIDE ? (
              <button
                type="button"
                data-testid="role-workspace-audio-guide-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((open) => !open)}
                className={`${MEDIA_TOGGLE_CLASS} ${
                  audioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <Headphones size={14} aria-hidden="true" />
                <span>
                  {audioOpen
                    ? bi("오디오 브리핑 닫기", "Close audio briefing")
                    : bi("한국어 오디오 브리핑 듣기", "Listen to Korean audio briefing")}
                </span>
              </button>
            ) : null}
            {WORKSPACE_VIDEO_OVERVIEW ? (
              <button
                type="button"
                data-testid="role-workspace-video-brief-toggle"
                aria-pressed={videoOpen}
                onClick={() => setVideoOpen((open) => !open)}
                className={`${MEDIA_TOGGLE_CLASS} ${
                  videoOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {videoOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <Film size={14} aria-hidden="true" />
                <span>
                  {videoOpen
                    ? bi("동영상 개요 닫기", "Close video overview")
                    : bi(
                        `동영상 개요 보기 (${WORKSPACE_VIDEO_OVERVIEW.durationLabel})`,
                        `Watch video overview (${WORKSPACE_VIDEO_OVERVIEW.durationLabel})`,
                      )}
                </span>
              </button>
            ) : null}
          </div>
          {audioOpen && WORKSPACE_AUDIO_GUIDE ? (
            <audio
              data-testid="role-workspace-audio-guide-player"
              controls
              preload="none"
              src={WORKSPACE_AUDIO_GUIDE.src}
              aria-label={bi(WORKSPACE_AUDIO_GUIDE.titleKo, WORKSPACE_AUDIO_GUIDE.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={WORKSPACE_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={bi("한국어 오디오 브리핑 자막", "Korean audio briefing captions")}
                default
              />
            </audio>
          ) : null}
          {videoOpen && WORKSPACE_VIDEO_OVERVIEW && WORKSPACE_AUDIO_GUIDE ? (
            <video
              data-testid="role-workspace-video-brief-player"
              controls
              preload="none"
              playsInline
              poster={WORKSPACE_VIDEO_OVERVIEW.posterSrc}
              src={WORKSPACE_VIDEO_OVERVIEW.videoSrc}
              aria-label={bi(WORKSPACE_VIDEO_OVERVIEW.titleKo, WORKSPACE_VIDEO_OVERVIEW.titleEn)}
              className="aspect-video w-full max-w-lg rounded-xl border border-line bg-card"
            >
              <track
                kind="captions"
                src={WORKSPACE_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={bi("한국어 동영상 개요 자막", "Korean video overview captions")}
                default
              />
            </video>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      {isMounted("profile") ? (
        <section hidden={tab !== "profile"} aria-label={bi("내 직군", "My role")}>
          <RoleProfileSettingsSection key={userId ?? ""} userId={userId} onProfileSaved={handleProfileSaved} />
        </section>
      ) : null}
      {isMounted("workspace") ? (
      <section hidden={tab !== "workspace"} aria-label={bi("작업환경", "Workspace")}>
        <Suspense
          fallback={
            <div role="status" className="rounded-2xl border border-line bg-panel/40 p-5 text-sm text-fg-2">
              {bi("작업환경 설정을 불러오는 중…", "Loading workspace settings…")}
            </div>
          }
        >
          <StudioLibraryPersonalizePanels key={`${userId ?? ""}:${workspaceRevision}`} locale={lang} />
        </Suspense>
      </section>
      ) : null}
    </Container>
  );
}

function RoleProfileSettingsSection({
  userId,
  onProfileSaved,
}: {
  readonly userId: string | null;
  readonly onProfileSaved?: (profile: MeProfile) => void;
}) {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [value, setValue] = useState<CreatorRoleProfile | null>(null);
  const [initialValue, setInitialValue] = useState<CreatorRoleProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const dirtyRef = useRef(dirty);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!userId || typeof subscribeMyProfile !== "function") return;
    return subscribeMyProfile((nextProfile) => {
      if (!nextProfile || nextProfile.id !== userId) return;
      setInitialValue(nextProfile.creatorRoleProfile);
      setLoadError(null);
      setLoading(false);
      if (!dirtyRef.current) {
        setValue(nextProfile.creatorRoleProfile);
      }
    });
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    getMyProfile(controller.signal)
      .then((profile) => {
        if (!alive) return;
        setValue(profile.creatorRoleProfile);
        setInitialValue(profile.creatorRoleProfile);
        setDirty(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : bi("직군 프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not load your role profile. Please try again."),
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [userId, reloadKey]);

  if (!userId) {
    return (
      <SceneEmpty scene="lock" text={bi("로그인이 필요해요", "Sign in required")}>
        <p className="m-0 text-sm text-fg-2 [word-break:keep-all]">
          {bi("직군은 내 계정에 저장돼요.", "Your role is saved to your account.")}
        </p>
      </SceneEmpty>
    );
  }

  if (loading) {
    return (
      <div role="status" className="rounded-2xl border border-line bg-panel/40 p-5">
        <span className="sr-only">{bi("직군 프로필을 불러오는 중…", "Loading role profile…")}</span>
        <span className="skeleton mb-4 block h-5 w-28 rounded" aria-hidden />
        <span className="skeleton block h-11 rounded-xl" aria-hidden />
        <span className="skeleton mt-3 block h-24 rounded-xl" aria-hidden />
      </div>
    );
  }

  if (loadError || !value) {
    return (
      <section className="rounded-2xl border border-line bg-panel/40 p-5">
        <p role="alert" className="text-sm text-bad">
          {loadError ?? bi("직군 프로필을 불러오지 못했어요.", "Could not load your role profile.")}
        </p>
        <button
          type="button"
          onClick={() => setReloadKey((key) => key + 1)}
          className={buttonClass({
            variant: "outline",
            className: "mt-4 min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          })}
        >
          {bi("다시 시도", "Retry")}
        </button>
      </section>
    );
  }

  const onSave = async () => {
    if (saving || !dirty) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateMyProfile({ creatorRoleProfile: value });
      if (!mountedRef.current) return;
      setValue(updated.creatorRoleProfile);
      setInitialValue(updated.creatorRoleProfile);
      setDirty(false);
      setSaved(true);
      onProfileSaved?.(updated);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : bi("직군 프로필을 저장하지 못했어요.", "Could not save your role profile."),
      );
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const discardChanges = () => {
    if (!initialValue || saving) return;
    setValue(initialValue);
    setDirty(false);
    setSaved(false);
    setError(null);
  };

  const exportCsv = () => {
    const csv = buildRoleProfileCsv(value, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-role-profile-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <div className="space-y-5">
      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="role-workspace-telemetry-hud"
        audioButtonTestId="role-workspace-telemetry-audio-btn"
        locale={isKo ? "ko" : "en"}
        title={bi("직군 프리셋 구성 분포", "Role preset composition")}
        summaryBadge={dirty ? bi("변경 대기", "Modified") : bi("동기화됨", "Synced")}
        segments={[
          { id: "primary", label: bi("대표 직군", "Primary role"), value: value.primaryRole ? 1 : 0, tone: "good" },
          { id: "secondary", label: bi("보조 직군", "Secondary roles"), value: value.secondaryRoles?.length ?? 0, tone: "accent" },
          { id: "specialties", label: bi("전문 분야", "Specialties"), value: value.specialties?.length ?? 0, tone: "cool" },
        ]}
      />
      </PageExtra>
      <CreatorRoleProfileEditor
        value={value}
        onChange={(next) => {
          setValue(next);
          setDirty(true);
          setSaved(false);
        }}
        disabled={saving}
      />
      {error ? (
        <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-sm text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => void onSave()}
          disabled={saving || !dirty}
          className={buttonClass({
            variant: "solid",
            className: "min-h-11 gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          })}
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : saved ? <Check size={16} /> : null}
          {saving
            ? bi("저장 중…", "Saving…")
            : saved
              ? bi("저장됨", "Saved")
              : bi("직군 프로필 저장", "Save role profile")}
        </button>
        {dirty && !saving ? (
          <button
            type="button"
            data-testid="role-profile-discard"
            onClick={discardChanges}
            className={buttonClass({
              variant: "outline",
              className: "min-h-11 gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            })}
          >
            <RotateCcw size={14} aria-hidden />
            {bi("변경 취소", "Discard changes")}
          </button>
        ) : null}
        {dirty ? <span className="text-xs text-fg-3">{bi("저장 전 변경 사항이 있어요", "Unsaved changes")}</span> : null}
        <MoreMenu
          label={bi("직군 더보기", "More for role")}
          className="ml-auto"
          items={[{ id: "csv", icon: FileSpreadsheet, label: bi("직군 설정 CSV", "Export CSV"), onSelect: exportCsv }]}
        />
      </div>
    </div>
  );
}
