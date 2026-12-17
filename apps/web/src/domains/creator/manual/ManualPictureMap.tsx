import { ArrowRight, Monitor } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { MANUAL_ARTICLE_SCREENS } from "./manual-article-screens";
import { MANUAL_REGION_COPY, MANUAL_SURFACES, manualSurfaceRegions, type ManualSurface } from "./manual-screen-map";
import { preserveManualReturnQuery } from "./manual-workbench-model";
import { REGION_ART, gridStyle, type RegionArt } from "./manual-screen-art";
import { RegionArtView } from "./ManualScreenMap";
import { MANUAL_ARTICLES_IN_ORDER, manualArticleHref } from "./studio-manual-search";

const SURFACE_ORDER: readonly ManualSurface[] = ["editor", "three", "ai", "music", "toolchain", "publish"];
const SURFACE_SHORT: Readonly<Record<ManualSurface, readonly [string, string]>> = {
  editor: ["편집기", "Editor"],
  three: ["3D", "3D"],
  ai: ["AI", "AI"],
  music: ["음악", "Music"],
  toolchain: ["툴체인", "Toolchain"],
  publish: ["발행", "Publish"],
};

type RegionCopy = { readonly name: { readonly ko: string; readonly en: string }; readonly hint: { readonly ko: string; readonly en: string } };

function regionCopy(surface: ManualSurface, region: string): RegionCopy | undefined {
  const table: Readonly<Record<string, RegionCopy>> = MANUAL_REGION_COPY[surface];
  return table[region];
}

/** 그 화면 영역을 강조하는 문서(강조 번호가 앞선 문서부터). */
function articlesFor(surface: ManualSurface, region: string) {
  return MANUAL_ARTICLES_IN_ORDER
    .map((article) => {
      const screen = MANUAL_ARTICLE_SCREENS[article.id];
      const rank = screen && screen.surface === surface ? (screen.focus as readonly string[]).indexOf(region) : -1;
      return { article, rank };
    })
    .filter((entry) => entry.rank >= 0)
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 3)
    .map((entry) => entry.article);
}

/** 영역 그림. 단추 전체를 덮는 SVG라 어디를 눌러도 그 영역이 열린다. 아이콘 줄은 위에 겹쳐 그린다. */
function MapSketch({ art }: { readonly art: RegionArt | undefined }) {
  const shapes = (() => {
    switch (art?.kind) {
      case "lines":
        return Array.from({ length: art.count }, (_, index) => <rect key={index} x={22} y={18 + index * 12} width={index % 2 ? 52 : 76} height={5} rx={2.5} />);
      case "thumbs":
        return Array.from({ length: art.count }, (_, index) => <rect key={index} x={60 - (art.count * 14) / 2 + index * 14} y={28} width={10} height={24} rx={2} />);
      case "chips":
        return Array.from({ length: art.count }, (_, index) => <rect key={index} x={60 - (art.count * 22) / 2 + index * 22} y={36} width={18} height={8} rx={4} />);
      case "panels":
        return [
          <rect key="a" x={30} y={14} width={28} height={54} rx={2} />,
          <rect key="b" x={62} y={14} width={28} height={54} rx={2} />,
          <ellipse key="c" cx={60} cy={24} rx={12} ry={8} className="manual-map__balloon" />,
        ];
      case "figure":
        return [<circle key="h" cx={60} cy={24} r={8} />, <path key="b" d="M48 66 L52 38 Q60 32 68 38 L72 66 Z" />];
      case "input":
        return [<rect key="f" x={18} y={32} width={78} height={16} rx={8} />, <path key="s" d="M100 34 L110 40 L100 46 Z" />];
      default:
        return null;
    }
  })();
  return (
    <svg className="manual-map__sketch" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      {shapes}
    </svg>
  );
}

/** 지도 그림의 좁은 줄·칸도 손가락으로 누를 만큼(52px) 넓힌다. */
function roomyTracks(tracks: string): string {
  return tracks.replace(/(\d+(?:\.\d+)?)rem/g, (match, size: string) => (Number(size) < 3.25 ? "3.25rem" : match));
}

export interface ManualPictureMapProps {
  readonly currentSearch: string;
  readonly onNavigate: () => void;
}

/**
 * 매뉴얼 첫 화면의 그림 지도. 작업 화면을 단순화해 그린 그림에서 영역을 누르면 그 부분 설명만 열린다.
 * 실제 캡처가 아니라 위치 도식이라는 점은 그림의 이름(aria)과 화면 바꾸기 목록이 말한다.
 */
export function ManualPictureMap({ currentSearch, onNavigate }: ManualPictureMapProps) {
  const bt = useBilingual("StudioManualPage.map");
  const panelId = useId();
  const [surface, setSurface] = useState<ManualSurface>("editor");
  const [region, setRegion] = useState<string | null>(null);
  const info = MANUAL_SURFACES[surface];
  const regions = manualSurfaceRegions(surface);
  const picked = region ? regionCopy(surface, region) : undefined;
  const related = region ? articlesFor(surface, region) : [];

  const switchSurface = (next: ManualSurface) => {
    setSurface(next);
    setRegion(null);
  };

  return (
    <section className="manual-map" aria-label={bt(`${info.title.ko} 위치 도식`, `${info.title.en} location map`)}>
      <div className="manual-map__bar">
        <span className="manual-map__surface">{bt(...SURFACE_SHORT[surface])}</span>
        <MoreMenu
          label={bt("화면 바꾸기", "Switch screen")}
          icon={Monitor}
          items={SURFACE_ORDER.map((id) => ({ label: bt(MANUAL_SURFACES[id].title.ko, MANUAL_SURFACES[id].title.en), active: id === surface, onSelect: () => switchSurface(id) }))}
        />
      </div>
      <div className="manual-map__frame">
        <svg className="manual-map__backdrop" aria-hidden="true" focusable="false" preserveAspectRatio="none" viewBox="0 0 100 100">
          <rect x="0" y="0" width="100" height="100" />
        </svg>
        <div className="manual-map__chrome" aria-hidden="true"><span /><span /><span /></div>
        <div className="manual-map__grid" style={{ ...gridStyle(surface), gridTemplateRows: roomyTracks(info.rows), gridTemplateColumns: roomyTracks(info.columns) }}>
          {regions.map((id) => {
            const copy = regionCopy(surface, id);
            const name = copy ? bt(copy.name.ko, copy.name.en) : id;
            return (
              <button
                key={`${surface}:${id}`}
                type="button"
                className="manual-map__region"
                style={{ gridArea: id }}
                aria-pressed={region === id}
                aria-controls={panelId}
                aria-label={name}
                title={name}
                onClick={() => setRegion(region === id ? null : id)}
              >
                <MapSketch art={REGION_ART[`${surface}:${id}`]} />
                {REGION_ART[`${surface}:${id}`]?.kind === "icons" ? <RegionArtView art={REGION_ART[`${surface}:${id}`]} /> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div id={panelId} className="manual-map__answer" aria-live="polite">
        {picked ? (
          <>
            <h2 className="manual-map__name">{bt(picked.name.ko, picked.name.en)}</h2>
            <span className="manual-map__hint">{bt(picked.hint.ko, picked.hint.en)}</span>
            {related.length > 0 ? (
              <ul className="manual-map__links">
                {related.map((article) => (
                  <li key={article.id}>
                    <Link to={preserveManualReturnQuery(manualArticleHref(article.id), currentSearch)} onClick={onNavigate} lang="ko">
                      {article.title}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
