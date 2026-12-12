import { ArrowUpRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import type { SectionNavItem } from "@/shared/components/section-nav";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const descriptions: Record<string, readonly [string, string]> = {
  display: ["테마, 화면 연출, 별점, 효과음과 읽어주기", "Theme, motion, ratings, sound and narration"],
  region: ["언어, 시간대, 통화와 필터 기억", "Language, time zone, currency and saved filters"],
  age: ["연령 확인 절차와 표시 범위", "Age verification and content visibility"],
  data: ["서재 내보내기, 백업 복원과 기록 정리", "Library exports, backup restore and history cleanup"],
  account: ["프로필, 연결 계정, 계정 병합과 탈퇴", "Profile, linked accounts, merging and deletion"],
};

/** 기존 보기 주소와 프로젝트 문맥을 유지하면서 이동한다. */
export function SettingsOverview({ items }: { readonly items: readonly SectionNavItem[] }) {
  const bt = useBilingual("SettingsOverview");
  const location = useLocation();
  return (
    <nav aria-label={bt("바꾸려는 설정 선택", "Choose a settings area")} className="settings-directory">
      {items.map((item, index) => {
        const Icon = item.icon;
        const params = new URLSearchParams(location.search);
        params.set("view", item.id);
        const label = `settings-area-${item.id}`;
        const description = descriptions[item.id];
        return (
          <Link key={item.id} to={`${location.pathname}?${params}`} className="settings-directory-link"
            aria-labelledby={label} aria-describedby={description ? `${label}-detail` : undefined}>
            <span aria-hidden="true" className="settings-area-number">{String(index + 1).padStart(2, "0")}</span>
            {Icon ? <Icon size={20} aria-hidden="true" /> : null}
            <strong id={label}>{item.label}</strong>
            {description && <span id={`${label}-detail`}>{bt(...description)}</span>}
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        );
      })}
    </nav>
  );
}
