import { Hammer } from "lucide-react";

import { EngineeringFold } from "./EngineeringFold";
import { deckPageBi as bi } from "./engineering-deck-ui";
import { useEngineeringPlaybookData } from "./engineering-technology-hooks";

import { formatI18nTemplate, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

/* ── 워크숍 확장 모듈 ──────────────────────────────────────── */

export function WorkshopModules() {
  useBilingualI18nRevision();
  const { seminarModules } = useEngineeringPlaybookData();
  const totalMinutes = seminarModules.reduce((sum, module) => sum + module.minutes, 0);
  return (
    <EngineeringFold id="workshop-modules" titleId="workshop-modules-title" title={bi("워크숍 모듈", "Workshop modules")} badge={seminarModules.length} icon={Hammer}>
        <p className="mb-2 text-sm font-bold text-fg">
          {formatI18nTemplate(String(bi("모듈형 실습 {value0}개 · 권장 {value1}분", "{value0} modular sessions · about {value1} minutes")), { value0: seminarModules.length, value1: totalMinutes })}
        </p>
        <p className="max-w-3xl text-sm leading-7 text-fg-2">
          {bi(
            "세미나 뒤 스터디나 사내 워크숍으로 이어갈 때 쓰는 모듈입니다. 표시 시간은 토론과 데모를 포함한 권장 범위이며, 필요한 모듈만 골라도 흐름이 이어집니다.",
            "Use these modules to continue into a study group or internal workshop. Times are recommendations including discussion and demos; any subset keeps the flow coherent.",
          )}
        </p>
        <ol className="mt-5 grid gap-8 lg:grid-cols-2">
          {seminarModules.map((module, moduleIndex) => (
            <li key={module.id} className="grid content-start gap-3">
              <p className="flex items-center justify-between gap-3">
                <span className="text-base font-bold text-fg">
                  <span className="mr-2 font-display text-accent">{String(moduleIndex + 1).padStart(2, "0")}</span>
                  {bi(module.title.ko, module.title.en)}
                </span>
                <span className="shrink-0 font-display text-xs font-bold text-fg-3">{formatI18nTemplate(String(bi("{value0}분", "{value0} min")), { value0: module.minutes })}</span>
              </p>
              <ul className="grid gap-1.5 text-sm leading-6 text-fg-2">
                {module.learning.map((item) => <li key={item.ko} className="flex gap-2"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />{bi(item.ko, item.en)}</li>)}
              </ul>
              <p className="text-xs leading-6 text-fg-3"><strong className="text-fg-2">{bi("데모: ", "Demo: ")}</strong>{bi(module.demo.ko, module.demo.en)}</p>
              <p className="text-xs font-bold leading-6 text-fg-2">{bi(module.discussion.ko, module.discussion.en)}</p>
            </li>
          ))}
        </ol>
    </EngineeringFold>
  );
}
