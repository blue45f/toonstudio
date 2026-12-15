/**
 * StudioProductionHubPage용 프로젝트 역할·알림 강도 전환 지연 래퍼.
 *
 * 패널을 열었을 때만 현재 프로필을 불러와 CreatorProjectRoleSwitcher를 장착한다.
 */
import { useEffect, useState } from "react";

import { getCachedMyProfile, getMyProfile, type MeProfile } from "@/platform/me-client";
import Link from "@/shared/navigation/router-link";

import { CreatorProjectRoleSwitcher } from "./CreatorProjectRoleSwitcher";

export interface StudioProductionRoleSwitcherSectionProps {
  readonly projectKey: string;
}

export function StudioProductionRoleSwitcherSection({
  projectKey,
}: StudioProductionRoleSwitcherSectionProps) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<MeProfile | null>(() => getCachedMyProfile());
  const [loading, setLoading] = useState(() => getCachedMyProfile() === null);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    if (profile) {
      setLoading(false);
      return undefined;
    }
    void getMyProfile()
      .then((loaded) => {
        if (active) setProfile(loaded);
      })
      .catch(() => {
        if (active) setProfile(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, profile]);

  return (
    <details
      data-testid="studio-production-role-switcher-disclosure"
      className="mt-4 rounded-2xl border border-line bg-panel p-4"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpen(true);
      }}
    >
      <summary
        onClick={() => setOpen(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span>프로젝트 작업 역할 · 알림 강도 전환</span>
        <span className="font-mono text-xs text-fg-3">개인 작업 모드</span>
      </summary>
      {open ? (
        <div className="mt-4 border-t border-line pt-4">
          {loading ? (
            <p role="status" className="text-xs text-fg-2">
              내 창작 역할 프로필을 확인하는 중…
            </p>
          ) : !profile ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-4 text-xs text-fg-2">
              <p className="[word-break:keep-all]">
                로그인하고 내 창작 역할을 설정하면 프로젝트별 작업 모드와 알림 강도를 여기서 바로 전환할 수 있어요.
              </p>
              <Link
                href="/settings"
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 font-semibold text-fg transition-colors hover:bg-raised"
              >
                계정·역할 설정 열기
              </Link>
            </div>
          ) : (
            <CreatorProjectRoleSwitcher
              profile={profile}
              projectKey={projectKey}
              onProfileChange={setProfile}
            />
          )}
        </div>
      ) : null}
    </details>
  );
}
