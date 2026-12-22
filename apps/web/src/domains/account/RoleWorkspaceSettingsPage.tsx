import {
  Briefcase,
  Check,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { SiteSectionTabs, SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabs } from "@/domains/legal/public/site-tabs";

import { CreatorRoleProfileEditor } from "./CreatorRoleProfileEditor";
import { buildRoleProfileCsv } from "./role-profile-csv";

import { PageIntro } from "@/shared/components/page-intro";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getMyProfile, updateMyProfile } from "@/platform/me-client";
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
const TAB_PREFIX = "role-settings";

export function RoleWorkspaceSettingsPage() {
  const lang = useI18n((state) => state.lang);
  const userId = useApp((state) => state.userId);
  const { value: tab, select, isMounted } = useSiteTabs({
    ids: ROLE_SETTINGS_TABS,
    fallback: "profile",
    param: "tab",
  });

  return (
    <Container className="py-10">
      <div data-own-control-size="">
        <PageIntro variant="restrained">
          {bi("직군과 작업환경", "Role and workspace")}
        </PageIntro>
        <SitePageHeader
          surface="plain"
          className="mb-6"
          icon={Briefcase}
          eyebrow={bi("설정", "Settings")}
          title={bi("내 직군 · 작업환경", "My role · workspace")}
          description={bi(
            "직군은 기능 접근을 막는 권한이 아니라, 자주 쓰는 화면·기본 선택·알림 수준을 내 일에 맞게 바꿔 주는 프리셋이에요. 직군을 바꿔도 모든 기능을 그대로 쓸 수 있어요.",
            "Your role is not a permission gate — it is a preset that tunes default views, shortcuts and notification levels to your work. Every feature stays available either way.",
          )}
          aside={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/studio/canvas"
                className={buttonClass({
                  variant: "outline",
                  className: "min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                })}
              >
                {bi("스튜디오 캔버스 열기", "Open Studio Canvas")}
              </Link>
              <Link
                to="/settings"
                className={buttonClass({
                  variant: "outline",
                  className: "min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                })}
              >
                {bi("설정으로 돌아가기", "Back to settings")}
              </Link>
            </div>
          }
        />

        <SiteSectionTabs
          tabs={[
            { id: "profile", icon: Briefcase, label: bi("내 직군", "My role") },
            { id: "workspace", icon: SlidersHorizontal, label: bi("작업환경", "Workspace") },
          ]}
          label={bi("직군·작업환경 설정", "Role and workspace settings")}
          idPrefix={TAB_PREFIX}
          value={tab}
          onChange={select}
          className="mb-6"
        />
      </div>

      <SiteTabPanel idPrefix={TAB_PREFIX} id="profile" active={tab === "profile"} mounted={isMounted("profile")}>
        <RoleProfileSettingsSection key={userId ?? ""} userId={userId} />
      </SiteTabPanel>
      <SiteTabPanel idPrefix={TAB_PREFIX} id="workspace" active={tab === "workspace"} mounted={isMounted("workspace")}>
        <Suspense
          fallback={
            <div role="status" className="rounded-2xl border border-line bg-panel/40 p-5 text-sm text-fg-2">
              {bi("작업환경 설정을 불러오는 중…", "Loading workspace settings…")}
            </div>
          }
        >
          <StudioLibraryPersonalizePanels key={userId ?? ""} locale={lang} />
        </Suspense>
      </SiteTabPanel>
    </Container>
  );
}

function RoleProfileSettingsSection({ userId }: { readonly userId: string | null }) {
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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
      <section className="rounded-2xl border border-line bg-panel/40 p-5">
        <h2 className="text-sm font-semibold text-fg">{bi("로그인이 필요해요", "Sign in required")}</h2>
        <p className="mt-1 text-sm leading-6 text-fg-2">
          {bi(
            "내 직군은 로그인한 계정의 프로필에 저장돼요. 로그인하면 직군과 작업 스타일을 정할 수 있어요.",
            "Your role is saved on your account profile. Sign in to set your role and working style.",
          )}
        </p>
        <Link
          to="/auth/login"
          className={buttonClass({
            variant: "solid",
            className: "mt-4 min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          })}
        >
          {bi("로그인하기", "Sign in")}
        </Link>
      </section>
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
        <button
          type="button"
          data-testid="role-profile-export-csv"
          onClick={exportCsv}
          className={buttonClass({
            variant: "outline",
            className: "ml-auto min-h-11 gap-1.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          })}
        >
          <FileSpreadsheet size={14} aria-hidden />
          {bi("직군 설정 CSV", "Export CSV")}
        </button>
        {dirty ? <span className="text-xs text-fg-3">{bi("저장 전 변경 사항이 있어요", "Unsaved changes")}</span> : null}
      </div>
    </div>
  );
}
