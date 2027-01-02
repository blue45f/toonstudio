import { ArrowRight, ArrowDown } from "lucide-react";
import type { MouseEvent } from "react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HOME_STORY_CUTS, HOME_TRY_ANCHOR } from "./home-bands-content";
import type { HomeStoryCut } from "./home-bands-content";

/** 같은 쪽 안의 칸으로 내려갈 때는 주소를 바꾸지 않고 부드럽게(모션 줄이기면 바로) 옮긴다. */
function scrollToAnchor(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  // 종이(canvas)는 초점을 받지 못한다. 도구가 아직 없으면 칸 자체로 옮겨 다음 Tab 이 여기서 이어지게 한다.
  (target.querySelector<HTMLElement>('button:not([tabindex="-1"])') ?? target).focus({ preventScroll: true });
}

function CutBody({ cut }: { readonly cut: HomeStoryCut }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const Arrow = cut.href.startsWith("#") ? ArrowDown : ArrowRight;
  return (
    <>
      <span className="home-cut__scene" aria-hidden="true">
        <ScenePanel scene={cut.scene} ratio="banner" playback="hover" decorative />
      </span>
      <span className="home-cut__tag">
        <span className="home-cut__copy">
          <span className="home-cut__title">{bi(cut.label.ko, cut.label.en)}</span>{" "}
          <span className="home-cut__detail">{bi(cut.detail.ko, cut.detail.en)}</span>
        </span>
        <Arrow size={20} strokeWidth={2.6} aria-hidden="true" />
      </span>
    </>
  );
}

/**
 * 첫 컷 아래로 이어지는 장면들. 스크롤이 곧 이야기 진행이다.
 * 컷마다 이름표 하나와 누르는 자리 하나(컷 전체)만 있고, 컷 사이는 사선 거터로 잘린다.
 */
export function HomeStartBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  return (
    <section
      className="home-cuts"
      data-home-band="start"
      data-first-screen-cards={HOME_STORY_CUTS.length}
      data-home-motion={motionAllowed ? "on" : "off"}
      aria-label={bi("장면", "Scenes")}
    >
      <ol className="home-cuts__list">
        {HOME_STORY_CUTS.map((cut, index) => (
          <li key={cut.id} className="home-cut" data-cut={cut.id} data-top={index === 0 ? "flat" : HOME_STORY_CUTS[index - 1]?.edge} data-bottom={cut.edge}>
            {cut.href.startsWith("#") ? (
              <a
                className="home-cut__link"
                href={cut.href}
                onClick={(event) => scrollToAnchor(event, HOME_TRY_ANCHOR)}
              >
                <CutBody cut={cut} />
              </a>
            ) : (
              <Link className="home-cut__link" href={cut.href} prefetch={false}>
                <CutBody cut={cut} />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
