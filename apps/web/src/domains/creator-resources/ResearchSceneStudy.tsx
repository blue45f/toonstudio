import { ArrowUpRight, ChevronDown, Focus, Lightbulb, Shapes } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface SceneStudy {
  readonly id: "space" | "light" | "object";
  readonly label: readonly [ko: string, en: string];
  readonly icon: LucideIcon;
  readonly query: string;
  readonly detail: readonly [ko: string, en: string];
}

const STUDIES: readonly [SceneStudy, ...SceneStudy[]] = [
  {
    id: "space",
    label: ["공간과 구도", "Space and framing"],
    icon: Focus,
    query: "architecture",
    detail: [
      "난간과 길의 선이 만나는 곳을 보세요. 건축 자료에서 비슷한 눈높이의 구도를 찾아보세요.",
      "Follow the railing and road to their vanishing point. Find architecture shot at the same eye level.",
    ],
  },
  {
    id: "light",
    label: ["빛과 색", "Light and color"],
    icon: Lightbulb,
    query: "landscape painting",
    detail: [
      "낮은 해와 길게 드리운 그림자를 비교해 보세요. 풍경화에서 빛과 그늘의 색을 골라 보세요.",
      "Compare the low sun with the long shadow. Pick out the colors of light and shade in a landscape.",
    ],
  },
  {
    id: "object",
    label: ["복식과 소품", "Costume and props"],
    icon: Shapes,
    query: "costume",
    detail: [
      "어깨끈이 당겨지는 방향과 가방의 무게를 보세요. 복식 자료에서 옷 주름과 소재를 살펴보세요.",
      "See how the weight of the bag pulls on its strap. Study fabric and folds in costume references.",
    ],
  },
];

/** 같은 장면에 소실점·명암·소품을 짚고, 각 관점에 맞는 공개 자료로 잇는다. */
function HarborStudy({ lens }: { lens: SceneStudy["id"] }) {
  return (
    <svg className="research-harbor" viewBox="0 0 480 210" data-study-lens={lens} aria-hidden="true">
      <rect width="480" height="210" fill="var(--study-air)" />
      <circle cx="87" cy="68" r="32" fill="var(--study-sun)" />
      <path fill="var(--study-mist)" d="M0 73l45 6 27 14 34-6 45 14 47-10 26 5 56-25 30 1 55-23 115-7v76H0Z" />
      <path fill="var(--study-sea)" d="M0 106h480v104H0z" />
      <path fill="var(--study-sun)" d="M57 109h57l-36 3h23l-4 5 19 2-55 4 18-4-8-3 15-2zM73 126h24l-13 3H61z" />
      <path stroke="var(--study-air)" strokeWidth="2" d="M39 114H8m15 11h29m-9 9h64m19-15h20m-101 32H7M17 144h38" />
      <g fill="var(--study-paper)" stroke="var(--study-key)" strokeWidth="2" strokeLinejoin="round">
        <path d="M183 111V93l13-5v20h7V79l20-7v39h9V64l27-8v60h9V53l61-19v90H181" />
        <path d="M295 119V38L480-8v191z" />
        <path fill="var(--study-wash)" d="M308 127V42L480 2v168z" />
        <path fill="var(--study-key)" d="M233 78l13-2v11l-13 2zM270 66l18-3v16l-18 2zM323 59l28-4v26l-28 3zM419 40l39-7v40l-39 4z" />
        <path d="M171 112h38l321 58v46H-8v-28z" />
        <path fill="var(--study-wash)" stroke="none" d="M201 112l291 46v52H145L395 183Z" />
        <path fill="none" d="M0 210l181-98M0 120l176-8M0 164l176-52m-31 1v17m-36-14v34m-72-31v68" />
        <path fill="none" strokeWidth="4" d="M0 120l78-3M37 119v70" />
        <path fill="none" d="M134 57q12-1 18 5 6-10 16-12m-6 23q6-3 10 0 3-6 9-7" />
      </g>
      <path fill="var(--study-key)" d="M310 187l34-20 29-2 107 23v22H377z" />
      <g fill="var(--study-key)" stroke="var(--study-key)" strokeWidth="3" strokeLinejoin="round">
        <path d="M326 105l-6 34-10 44 11 3 20-41 8-19 11 40 17-1-9-61z" />
        <path fill="var(--study-coat)" d="M337 50l26-4 18 20 2 39-11 3-1 15-26-2-26 7 3-31-8 8-8-11 15-33z" />
        <path fill="var(--study-paper)" d="M334 40l-6-6 6-15 25-1 3 21-9 13-15-1z" />
        <path d="M330 32l-4-7 7-3-4-5 16-6 11 3 9 8-2 18-10 7-10-8-3-12z" />
        <path fill="var(--study-coat)" d="M336 42l26 5-1 10-22-3-26-7-17 6-16-3 18-10 18-1 18 5z" />
        <path fill="none" strokeWidth="6" d="M331 55l28 37" />
        <path fill="var(--study-sun)" d="M346 90l27-4 6 26-30 7z" />
        <path fill="none" d="M347 98l29-5m-18 5 2 5m-22-9-14 18m44-31 2-14" />
      </g>
      <g key={lens} className="research-study-guide" fill="none" stroke="var(--study-guide)" strokeWidth="2.5">
        {lens === "space" && <>
          <path strokeDasharray="6 4" d="M0 112h480M0 208l176-96L480 19M0 120l176-8 304 54" />
          <circle cx="176" cy="112" r="11" fill="var(--study-paper)" />
          <path d="M176 95v34m-17-17h34" />
        </>}
        {lens === "light" && <>
          <circle cx="87" cy="68" r="38" />
          <path strokeDasharray="7 5" d="M128 67l193-6m-201 28 201 91 159 17" />
          <path d="M303 53l18 8-16 9m149 116 18 10-19 5" />
        </>}
        {lens === "object" && <>
          <path d="M307 64V33h28m34 0h31v31m0 48v26h-31m-34 0h-28v-26" />
          <path strokeDasharray="5 4" d="M337 58l23 29 6 40" />
          <path d="M355 119l11 8 8-12" />
        </>}
      </g>
    </svg>
  );
}

export function ResearchSceneStudy() {
  const bt = useBilingual("ResearchSceneStudy");
  const [study, setStudy] = useState<SceneStudy>(STUDIES[0]);
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  return (
    <section className="research-scene-study" aria-labelledby="research-scene-study-title">
      <h2 id="research-scene-study-title">{bt("장면을 어떻게 볼까요", "How to look at a scene")}</h2>
      <button
        className="research-study-toggle"
        type="button"
        aria-controls={bodyId}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {bt("장면 관찰 예시", "Explore an example scene")}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={bodyId} className="research-study-body">
        <HarborStudy lens={study.id} />
        <div
          className="research-study-lenses"
          role="group"
          aria-label={bt("장면 관찰 관점", "Ways to look at a scene")}
        >
          {STUDIES.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === study.id}
                onClick={() => setStudy(item)}
              >
                <Icon size={14} aria-hidden="true" />
                {bt(...item.label)}
              </button>
            );
          })}
        </div>
        <p aria-live="polite">{bt(...study.detail)}</p>
        <Link
          className="ink-arrow"
          to={`/research/assets?q=${encodeURIComponent(study.query)}&page=1`}
        >
          {bt(`${study.label[0]} 레퍼런스 찾기`, `Find ${study.label[1].toLowerCase()} references`)}{" "}
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
