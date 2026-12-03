import { ArrowUpRight, Focus, Lightbulb, Shapes } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface SceneStudy {
  readonly id: string;
  readonly label: readonly [ko: string, en: string];
  readonly icon: LucideIcon;
  readonly query: string;
  readonly detail: readonly [ko: string, en: string];
}

const STUDIES: readonly SceneStudy[] = [
  {
    id: "space",
    label: ["공간과 구도", "Space and framing"],
    icon: Focus,
    query: "architecture",
    detail: [
      "시선이 들어오고 머무는 곳. 건축 자료에서 원근과 공간의 리듬을 찾아보세요.",
      "Where the eye enters and rests. Look for perspective and spatial rhythm in architecture.",
    ],
  },
  {
    id: "light",
    label: ["빛과 색", "Light and color"],
    icon: Lightbulb,
    query: "landscape painting",
    detail: [
      "빛을 받는 면과 그림자의 온도. 회화 자료에서 장면의 시간과 감정을 읽어보세요.",
      "Lit planes and the temperature of shadows. Read a scene's time and mood in paintings.",
    ],
  },
  {
    id: "object",
    label: ["복식과 소품", "Costume and props"],
    icon: Shapes,
    query: "costume",
    detail: [
      "인물이 살아온 흔적을 남기는 옷과 물건. 재료와 쓰임을 확인하고 웹툰 장면에 설득력을 더하세요.",
      "Clothes and objects carry a character's history. Check materials and use to make scenes convincing.",
    ],
  },
];

/** 장면을 볼 관점을 고르고 그 관점의 공개 자료 검색으로 잇는다. 생성형 안내 그림은 걷었다. */
export function ResearchSceneStudy() {
  const bt = useBilingual("ResearchSceneStudy");
  const [selected, setSelected] = useState(0);
  const study = STUDIES[selected]!;

  return (
    <section className="research-scene-study" aria-labelledby="research-scene-study-title">
      <h2 id="research-scene-study-title">{bt("장면을 어떻게 볼까요", "How to look at a scene")}</h2>
      <div
        className="research-study-lenses"
        role="group"
        aria-label={bt("장면 관찰 관점", "Ways to look at a scene")}
      >
        {STUDIES.map((item, index) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={index === selected}
              onClick={() => setSelected(index)}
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
    </section>
  );
}
