/**
 * 한계 안내 — 점수가 무엇이고 무엇이 아닌지, 이미지가 어디서 처리되는지 모두 적는다. 쪽 머리의 안내 단추 안에 있다.
 *
 * 비교하는 자리에는 AnchorScoreCaution 한 줄이 늘 보인다. 일관성을 보장하거나 같은 캐릭터를 판정한다고 읽힐 수 있는
 * 문구는 이 화면 어디에도 쓰지 않는다.
 */
import { Info } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import "../anchor-lab-i18n";

export function AnchorLimitsNotice() {
  const t = useT();
  return (
    <aside aria-labelledby="anchor-lab-limits-title" className="min-w-0">
      <h2 id="anchor-lab-limits-title" className="flex items-center gap-2 font-semibold text-fg">
        <Info size={16} aria-hidden="true" className="text-accent" />
        {t("anchorLab.limits.title")}
      </h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-2">
        <li>{t("anchorLab.limits.score")}</li>
        <li>{t("anchorLab.limits.noGuarantee")}</li>
        <li>{t("anchorLab.limits.local")}</li>
        <li>{t("anchorLab.limits.virtualOnly")}</li>
        <li>{t("anchorLab.limits.stage")}</li>
      </ul>
    </aside>
  );
}

/** 접히지 않는 한 줄. 점수를 판정으로 읽지 않게 하고, 그림이 기기를 떠나지 않는다는 것을 알린다. */
export function AnchorScoreCaution() {
  const bt = useBilingual("AnchorLimitsNotice");
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-fg-2">
      <Info size={16} aria-hidden="true" className="shrink-0 text-accent" />
      {bt("참고 점수예요 · 이 기기 안에서만", "Reference scores · stays on this device")}
    </p>
  );
}
