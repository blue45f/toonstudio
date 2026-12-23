import { Flag, Flame, FunctionSquare, Gem, Heart, Info, Sprout, Star, TrendingUp, Waves, type LucideIcon } from "lucide-react";

import { RANK_AXES, type RankAxis } from "@/shared/lib/ranking";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { RANK_AXIS_EN } from "./ranking-axis-names";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ranking-method", ko, en);

const AXIS_ICONS: Record<RankAxis, LucideIcon> = {
  popular: Flame,
  trending: TrendingUp,
  favorites: Heart,
  rating: Star,
  hidden: Gem,
  binge: Waves,
  completed: Flag,
  rookie: Sprout,
};

const AXIS_EN: Record<RankAxis, { label: string; desc: string }> = {
  popular: { label: "Popular now", desc: "Views, interest and likes combined" },
  trending: { label: "Rising", desc: "Titles gaining readers fast" },
  favorites: { label: "Most saved", desc: "Titles readers bookmark most" },
  rating: { label: "Top rated", desc: "Proven by reader ratings" },
  hidden: { label: "Hidden gems", desc: "Highly rated, still under-read" },
  binge: { label: "Binge-worthy", desc: "Hard to put down once started" },
  completed: { label: "Completed binge", desc: "Finished series to read through" },
  rookie: { label: "New voices", desc: "Recently debuted, rising titles" },
};

// 랭킹 선정 방식 — 축별 산식과 보정 원칙을 공개한다.
export function RankingMethod() {
  const notes: ReadonlyArray<{ title: string; body: string }> = [
    {
      title: bi("평점 보정", "Rating adjustment"),
      body: bi(
        "평가가 적은 작품의 평점이 부풀지 않도록, 전체 평균 쪽으로 끌어당겨 보정해요. 평가가 쌓일수록 실제 평점에 가까워져요.",
        "Ratings from few reviews are pulled toward the overall average so they don't inflate. As reviews accumulate, the score converges on the real rating.",
      ),
    },
    {
      title: bi("기간별 차이", "Period differences"),
      body: bi(
        "일간은 최근 움직임, 월간·전체는 누적 신호의 비중이 커요. 같은 데이터에서는 언제나 같은 순위가 나와요.",
        "Daily rankings weight recent movement; monthly and all-time weight accumulated signals. The same data always produces the same ranking.",
      ),
    },
    {
      title: bi("연재 상태 반영", "Serialisation status"),
      body: bi(
        "연재 중인 작품은 소폭 우대하고, 휴재·완결작은 급상승 축에서 감쇠해요. 여러 플랫폼에 있는 작품은 도달 범위를 반영해요.",
        "Ongoing series get a small boost; hiatus and completed titles decay on the rising axis. Titles on several platforms reflect that reach.",
      ),
    },
    {
      title: bi("데이터 출처", "Data sources"),
      body: bi(
        "제목·작가·장르·표지와 공개된 평점·조회 신호는 플랫폼 공개 카탈로그에서 수집해요. 공개되지 않는 지표는 추정값으로 표시해요.",
        "Titles, authors, genres, covers and public rating/view signals come from public platform catalogs. Non-public metrics are marked as estimates.",
      ),
    },
  ];
  return (
    <section className="rounded-xl border border-line bg-panel/40 p-5 surface-hl sm:p-6">
      <div className="mb-5 flex items-center gap-2">
        <FunctionSquare size={18} className="text-accent" />
        <h2 className="text-lg font-bold tracking-tight">{bi("랭킹은 이렇게 정해져요", "How rankings are decided")}</h2>
        <span className="eyebrow ml-1 text-fg-3">{bi("산정 방식", "Method")}</span>
      </div>

      <p className="mb-6 max-w-2xl text-sm leading-relaxed text-fg-2">
        {bi(
          "순위는 작품 정보에 같은 산식을 적용해 계산해요. 사람이 손으로 매기지 않아요.",
          "Rankings apply the same formula to catalog data. Nobody ranks titles by hand.",
        )}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {RANK_AXES.map((a) => {
          const AxisIcon = AXIS_ICONS[a.key];
          return (
            <div key={a.key} className="rounded-xl border border-line bg-card p-4">
              <div className="mb-1.5 flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-lg border border-accent/30 bg-accent-soft text-accent">
                  <AxisIcon size={15} />
                </span>
                <span className="text-sm font-semibold text-fg">{bi(a.label, AXIS_EN[a.key].label)}</span>
              </div>
              <p className="mb-2 text-xs text-fg-3">{bi(a.desc, AXIS_EN[a.key].desc)}</p>
              <code className="block overflow-x-auto rounded-md bg-canvas px-2.5 py-1.5 font-mono text-xs leading-relaxed text-fg-2">
                {bi(a.formula, RANK_AXIS_EN[a.key].formula)}
              </code>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-col gap-2.5 border-t border-line pt-5 text-xs leading-relaxed text-fg-3">
        {notes.map((note) => (
          <p key={note.title} className="flex gap-2">
            <Info size={14} className="mt-0.5 shrink-0 text-fg-2" />
            <span>
              <span className="font-medium text-fg-2">{note.title}</span> — {note.body}
            </span>
          </p>
        ))}
      </div>
    </section>
  );
}
