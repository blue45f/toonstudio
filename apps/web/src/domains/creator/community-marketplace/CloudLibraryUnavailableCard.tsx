import { Cloud, LoaderCircle } from "lucide-react";

import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import { cx } from "@/shared/lib/cx";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { CONTROL, type StudioCloudLibraryEntry } from "./marketplace-constants";

export function StudioCloudLibraryUnavailableCard({
  entry,
  reason,
  membershipPending,
  membershipButtonRef,
  onMembershipChange,
}: {
  readonly entry: StudioCloudLibraryEntry;
  readonly reason: string;
  readonly membershipPending: boolean;
  readonly membershipButtonRef?: (button: HTMLButtonElement | null) => void;
  readonly onMembershipChange: (
    item: CreatorMarketplaceCloudLibraryItem,
    trigger: HTMLButtonElement,
  ) => void;
}) {
  const { item, issue } = entry;
  return (
    <article className="rounded-lg border border-line bg-card p-2.5">
      <div className="flex items-start gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-3">
          <Cloud size={16} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-xs font-bold text-fg">{item.name}</h3>
          <p className="mt-0.5 break-all text-xs text-fg-3">{item.packageId}</p>
        </div>
        <span className="rounded-full border border-line px-1.5 py-0.5 text-xs font-semibold text-fg-3">
          {item.membership === "active"
            ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 활성")
            : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 보관")}
        </span>
      </div>
      <p
        role={issue ? "alert" : "status"}
        className="mt-2 rounded-md border border-warn/25 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-warn"
      >
        {reason} {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "기존 계정의 취득 기록과 설치 확인 이력은 그대로 남지만, 이 카드에서는 설치할 수 없어요.")}
      </p>
      <button
        ref={membershipButtonRef}
        type="button"
        disabled={membershipPending}
        onClick={(event) => onMembershipChange(item, event.currentTarget)}
        className={cx("mt-2 w-full", CONTROL)}
      >
        {membershipPending ? (
          <LoaderCircle size={13} className="mr-1 inline animate-spin" aria-hidden />
        ) : null}
        {membershipPending
          ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 보관 상태 변경 중…")
          : item.membership === "active"
            ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리에 보관")
            : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리로 복원")}
      </button>
    </article>
  );
}
