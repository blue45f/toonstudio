import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ImageGroups, PageGrouping } from "./reference-image-groups";
import { referenceButton } from "./reference-styles";

interface Props {
  readonly mode: PageGrouping;
  readonly plan: ImageGroups<File>;
  readonly onChange: (value: PageGrouping) => void;
}

export function StudioPageGroups({ mode, plan, onChange }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const labels = {
    together: t("한 화로 이어서", "Pages of one episode"),
    separate: t("파일마다 한 화", "One episode per file"),
    numbered: t("파일 이름의 회차대로", "Group by episode number"),
  };
  const problem = {
    name: t("회차와 쪽 번호를 읽을 수 없어요.", "The episode or page number is unclear."),
    work: t("회차 앞 작품명이 달라요. 한 작품의 파일만 골라 주세요.", "Prefixes differ. Select files from one work."),
    duplicate: t("같은 화에 쪽 번호가 겹쳐요.", "A page number occurs twice in the same episode."),
    unnumbered: t("한 화가 여러 장이면 모든 파일에 쪽 번호가 필요해요.", "Number every page of a multi-page episode."),
  };
  return <>
    <div role="group" aria-label={t("원고 이미지 묶기", "Group images")} className="flex flex-wrap gap-2">
      {(["together", "separate", "numbered"] as const).map(key =>
        <button type="button" className={referenceButton} key={key} aria-pressed={mode === key}
          onClick={() => { if (key !== mode) onChange(key); }}>{labels[key]}</button>)}
    </div>
    {mode === "numbered" && <p className="text-sm leading-6 [overflow-wrap:anywhere]">
      {t("‘8화-01.png’, ‘8화-02.png’, ‘9화-01.png’처럼 적으면 8화 두 장과 9화 한 장으로 묶어요. ‘EP8-01’도 읽어요.",
        "Files Ep8-01.png, Ep8-02.png and Ep9-01.png make two pages of episode 8 and one page of episode 9.")}
    </p>}
    {"error" in plan ? <p role="alert" className="leading-6 [overflow-wrap:anywhere]">
      {plan.file} · {problem[plan.error]} {t("파일 이름을 확인하거나 다른 묶음 방식을 골라 주세요.", "Check the file names or choose another grouping.")}
    </p> : mode === "numbered" ? <>
      <p role="status" className="font-semibold">{t(`원고 ${plan.groups.length}편 · 회차와 쪽 순서를 확인해 주세요.`,
        `${plan.groups.length} episodes. Check the page order.`)}</p>
      <ol aria-label={t("회차별 이미지 순서", "Image order by episode")} className="max-h-60 space-y-2 overflow-y-auto text-sm leading-6 [overflow-wrap:anywhere]">
        {plan.groups.map(group => <li key={group.title}>
          <strong>{group.title} · {t(`${group.files.length}장`, `${group.files.length} pages`)}</strong>
          <p>{group.files.map(file => file.name).join(" → ")}</p>
          {group.incomplete && <p className="font-semibold">{t("빠진 쪽 번호가 있어요. 선택한 쪽만 셉니다.",
            "There are gaps in the numbering. Only selected pages count.")}</p>}
        </li>)}
      </ol>
    </> : <p className="max-h-24 overflow-y-auto [overflow-wrap:anywhere]">
      {plan.groups.flatMap(group => group.files.map(file => file.name)).join(" → ")}
    </p>}
  </>;
}
