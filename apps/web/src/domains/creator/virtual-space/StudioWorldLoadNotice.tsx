import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { resetFailedStudioLocalDatabaseOwnership } from "../workspace/local-database-runtime";
import type { StudioVirtualSpaceWorldLoadStage } from "./state/use-virtual-space-world-runtime";

/**
 * 월드 부팅 중 스테이지 안내. 부팅 전에는 빈 화면 대신 스테이지 구조를
 * 흉내 낸 스켈레톤과 부팅 단계 문구를 보여준다. 라우트 실루엣을 페이지 안에서
 * 다시 그리지 않는다(route-silhouette 규칙) — 스켈레톤은 도메인 소유다.
 */
export function StudioWorldLoadNotice({ error, onRetry, stage = "loading-world" }: {
  error: "floor" | "read" | null;
  onRetry: () => void;
  /** 부팅 단계. 매니페스트 도착 전 "loading-world", 스폰 위치 확정 중 "placing". */
  stage?: StudioVirtualSpaceWorldLoadStage;
}) {
  const bt = useBilingual("StudioWorldLoadNotice");
  const [waiting, setWaiting] = useState(false);
  const retry = async () => {
    setWaiting(true);
    try {
      await resetFailedStudioLocalDatabaseOwnership();
      onRetry();
    } finally {
      setWaiting(false);
    }
  };
  if (error === null) {
    return (
      <div className="studio-vspace-engine-message" role="status">
        <div className="studio-vspace-stage-loading" aria-hidden="true">
          <span className="skeleton studio-vspace-stage-loading__stage" />
          <div className="studio-vspace-stage-loading__chips">
            <span className="skeleton studio-vspace-stage-loading__chip" />
            <span className="skeleton studio-vspace-stage-loading__chip" />
            <span className="skeleton studio-vspace-stage-loading__chip" />
          </div>
        </div>
        <p>{stage === "placing"
          ? bt("캐릭터 준비 중…", "Getting your character ready…")
          : bt("공간 데이터 불러오는 중…", "Loading world data…")}</p>
      </div>
    );
  }
  return (
    <div className="studio-vspace-engine-message" role="status">
      {error === "floor"
        ? bt("이 월드에는 안전하게 시작할 수 있는 바닥이 없어요.", "This world has no safe floor where a player can start.")
        : (<>
          {bt("저장한 공간을 불러오지 못했어요.", "Could not load the saved world.")}
          <button className="min-h-11" type="button" disabled={waiting} onClick={retry}>{bt("다시 불러오기", "Try again")}</button>
        </>)}
    </div>
  );
}
