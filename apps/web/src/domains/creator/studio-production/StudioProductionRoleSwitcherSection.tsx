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
  const [profile, setProfile] = useState<MeProfile | null>(() => getCachedMyProfile());
  const [loading, setLoading] = useState(() => getCachedMyProfile() === null);

  useEffect(() => {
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
  }, [profile]);

  if (loading) {
    return (
      <p role="status" className="text-xs text-fg-2">
        내 창작 역할 프로필을 확인하는 중…
      </p>
    );
  }

  if (!profile) {
    return (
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
    );
  }

  return (
    <CreatorProjectRoleSwitcher
      profile={profile}
      projectKey={projectKey}
      onProfileChange={setProfile}
    />
  );
}
