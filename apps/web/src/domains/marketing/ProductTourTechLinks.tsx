import { ArrowUpRight, BookOpen, ChevronDown, Cpu } from "lucide-react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  PRODUCT_TOUR_TECH_LINKS,
  PRODUCT_TOUR_TECH_STATUS_LABEL,
  productTourAtlasHref,
  productTourStoryHref,
  type ProductTourTechChapterId,
} from "./public/product-tour-tech-links";

/**
 * 투어 챕터 카드 안의 "이 장면에 쓰인 기술": 카드당 배지 폭주를 줄이기 위해 컴팩트 접기(<details>)로 두고,
 * 펼치면 기술 도감 카드 칩 1~3개와 제작 스토리 챕터 링크(상태 배지 포함)를 보여 준다.
 * 도감·스토리 데이터는 가져오지 않고 링크 문자열만 만든다(대조는 legal/technology/product-tour-tech-links.test.ts).
 */
export function ProductTourTechLinks({ chapterId }: { readonly chapterId: ProductTourTechChapterId }) {
  const bi = useBilingualLocalizer("domains.marketing.ProductTourTechLinks");
  const tech = PRODUCT_TOUR_TECH_LINKS[chapterId];
  const status = PRODUCT_TOUR_TECH_STATUS_LABEL[tech.story.status];
  const labelId = `product-tour-tech-${chapterId}`;
  const techCount = tech.atlas.length;
  return (
    <div className="product-tour__tech" role="group" aria-labelledby={labelId} data-tech-chapter={chapterId}>
      <details className="product-tour__tech-fold">
        <summary className="product-tour__tech-summary">
          <span id={labelId} className="product-tour__tech-title">
            <Cpu size={14} aria-hidden="true" />
            <span>{bi(`이 장면에 쓰인 기술 · ${techCount}`, `Technology in this scene · ${techCount}`)}</span>
          </span>
          <ChevronDown size={15} className="product-tour__tech-chevron" aria-hidden="true" />
        </summary>
        <div className="product-tour__tech-body">
          <ul className="product-tour__tech-chips">
            {tech.atlas.map((link) => (
              <li key={link.atlasId}>
                <Link className="mk-chip" href={productTourAtlasHref(link.atlasId)}>
                  {bi(link.label.ko, link.label.en)}
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <Link className="product-tour__tech-story" href={productTourStoryHref(tech.story.chapterId)}>
            <BookOpen size={14} aria-hidden="true" />
            <span>{bi("제작 스토리", "Engineering story")} · {bi(tech.story.label.ko, tech.story.label.en)}</span>
            <em className="product-tour__tech-status" data-status={tech.story.status}>{bi(status.ko, status.en)}</em>
          </Link>
        </div>
      </details>
    </div>
  );
}
