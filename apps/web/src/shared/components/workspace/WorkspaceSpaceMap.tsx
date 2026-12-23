import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import type { RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { CAMPUS_DISTRICTS } from "@/shared/lib/spatial-campus/campus-model";

import { useCampus } from "../spatial-campus/campus-context";
import { WorkspaceContextPanel } from "./WorkspaceContextPanel";

/**
 * 공간 지도. 예전 머리 둘째 줄의 '공간 지도' 단추가 열던 판을 ⋯의 '공간 지도'에서 연다.
 * 걷지 않아도 아홉 공간으로 바로 가고, 원고에서 왔으면 원고로 돌아가는 길도 함께 둔다.
 */
export function WorkspaceSpaceMap({ open, onClose, returnFocusRef }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const bt = useBilingual("WorkspaceSpaceMap");
  const locale = useI18n((state) => (state.lang.startsWith("ko") ? "ko" : "en"));
  const campus = useCampus();
  if (!campus) return null;
  return (
    <WorkspaceContextPanel open={open} title={bt("공간 지도", "Space map")} onClose={onClose} returnFocusRef={returnFocusRef}>
      <nav className="campus-map" aria-label={bt("모든 공간", "All places")}>
        {CAMPUS_DISTRICTS.map((district) => (
          <Link key={district.id} to={district.href} className="campus-place"
            aria-current={campus.district.id === district.id ? "location" : undefined} onClick={onClose}>
            <strong>{district.label[locale]}</strong>
            <small>{district.description[locale]}</small>
          </Link>
        ))}
      </nav>
      {campus.returnHref ? (
        <Link className="campus-control" to={campus.returnHref} onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" />{bt("원고로", "Back to page")}
        </Link>
      ) : null}
    </WorkspaceContextPanel>
  );
}
