import { useEffect, useState } from "react";
import { Lightbulb, X } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { hasSeenMaterialGuide, markMaterialGuideSeen } from "./material-search-ux";
import "./material-discovery.css";

/** 첫 방문 가이드. 8초 뒤 자동으로 사라지되, 닫기 버튼으로 닫았을 때만 봤음으로 기록한다. */
export function MaterialFirstVisitGuide() {
  const bt = useBilingual("MaterialFirstVisitGuide");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (hasSeenMaterialGuide()) return;
    setVisible(true);
    const id = window.setTimeout(() => { setVisible(false); }, 8000);
    return () => window.clearTimeout(id);
  }, []);
  if (!visible) return null;
  const dismiss = () => { setVisible(false); markMaterialGuideSeen(); };
  return <div className="md-guide" role="note" aria-label={bt("소재 탐색 첫 방문 안내", "First-visit guide to finding materials")}>
    <Lightbulb size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
    <p>{bt("검색창에 원하는 배경·소품을 입력하세요. 마음에 드는 소재는 담기로 장면 목록에 모으고, 캔버스로 보내기로 스튜디오에서 바로 쓸 수 있어요.", "Search for the background or prop you need. Add favorites to your scene list, or send them straight to the studio canvas.")}</p>
    <button type="button" aria-label={bt("안내 닫기", "Dismiss guide")} onClick={dismiss} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg hover:bg-raised"><X size={15} aria-hidden="true" /></button>
  </div>;
}
