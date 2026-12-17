import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 협업·승인 흐름을 그림으로 보여 주는 밴드.
 * 그림은 개념 이미지이며 실제 화면 캡처가 아니다. 캡션에 그 성격을 밝힌다.
 */
const HERO_FIGURES = [
  {
    base: "home-hero-01-review-comments",
    ko: "컷마다 검토 의견 남기기",
    en: "Leave review notes on each cut",
  },
  {
    base: "home-hero-02-approval-progress",
    ko: "승인 상태와 진행률 한눈에 보기",
    en: "See approval status and progress at a glance",
  },
  {
    base: "home-hero-03-export-episode",
    ko: "완성한 회차 내보내기",
    en: "Export the finished episode",
  },
] as const;

const DIAGRAM_FIGURES = [
  {
    src: "/brand/collab/deck-diagram-5stage-flow.webp",
    ko: "제작 다섯 단계",
    en: "Five production stages",
    altKo: "기획·콘티에서 출고·독자 발견까지 다섯 단계가 순서대로 이어지는 다이어그램",
    altEn: "Diagram of the five stages from planning and storyboards to delivery and reader discovery",
  },
  {
    src: "/brand/collab/deck-diagram-review-approval-flow.webp",
    ko: "검토·승인 흐름",
    en: "Review and approval flow",
    altKo: "검토 의견이 승인 상태로 이어지는 흐름 다이어그램",
    altEn: "Diagram of review notes flowing into approval status",
  },
] as const;

export function CollabFigureBand() {
  const bi = useBilingualLocalizer("domains.marketing.CollabFigureBand");
  return (
    <section className="mt-10 min-w-0" aria-labelledby="features-collab-figures-title">
      <h2
        id="features-collab-figures-title"
        className="break-keep text-xl font-bold text-fg sm:text-2xl"
      >
        {bi("팀과 함께 만드는 흐름", "Making an episode together")}
      </h2>
      <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">
        {bi(
          "아래 그림은 흐름을 설명하는 개념 이미지예요. 실제 화면은 각 기능에서 바로 열어 볼 수 있어요.",
          "These are concept images that explain the flow. Open each feature to see the real screens.",
        )}
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-3">
        {HERO_FIGURES.map((figure) => (
          <li key={figure.base} className="min-w-0">
            <figure className="overflow-hidden rounded-xl border border-line bg-card">
              <img
                src={`/brand/collab/${figure.base}-960.webp`}
                srcSet={`/brand/collab/${figure.base}-640.webp 640w, /brand/collab/${figure.base}-960.webp 960w, /brand/collab/${figure.base}-1920x1080.webp 1920w`}
                sizes="(max-width: 639px) 100vw, 33vw"
                alt=""
                width={1920}
                height={1080}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="break-keep px-3 py-2.5 text-sm font-semibold text-fg">
                {bi(figure.ko, figure.en)}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {DIAGRAM_FIGURES.map((figure) => (
          <li key={figure.src} className="min-w-0">
            <figure className="overflow-hidden rounded-xl border border-line bg-card">
              <img
                src={figure.src}
                alt={bi(figure.altKo, figure.altEn)}
                width={2560}
                height={1440}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="break-keep px-3 py-2.5 text-sm font-semibold text-fg">
                {bi(figure.ko, figure.en)}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <figure className="mt-3 overflow-hidden rounded-xl border border-line bg-card">
        <img
          src="/brand/collab/character-expression-sample-4.webp"
          alt=""
          width={2048}
          height={1024}
          loading="lazy"
          decoding="async"
          className="aspect-[2/1] w-full object-cover"
        />
        <figcaption className="break-keep px-3 py-2.5 text-sm font-semibold text-fg">
          {bi(
            "같은 캐릭터의 표정 샘플. 실제 제공 소재와는 구분해요.",
            "Expression samples of one character, kept apart from the assets you can use.",
          )}
        </figcaption>
      </figure>
    </section>
  );
}
