import { ENGINEERING_ATLAS_CATEGORIES } from "./engineering-atlas-types";
import { ENGINEERING_MAP_META } from "./engineering-map-types";
import { findEngineeringPage, type EngineeringPageId } from "./engineering-tech-pages";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringHubLookup", ko, en);

const RESOURCE_PAGE_IDS = ["glossary", "drawing-compare", "references", "licenses", "videos"] as const satisfies readonly EngineeringPageId[];

interface LookupRow {
  readonly id: string;
  readonly href: string;
  readonly label: string;
  readonly note: string;
}

function LookupList({ title, rows }: { readonly title: string; readonly rows: readonly LookupRow[] }) {
  return (
    <div>
      <h3 className="text-sm font-bold text-fg-3">{title}</h3>
      <ul className="mt-1 grid gap-x-8 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row.id} className="border-b border-line">
            <Link
              href={row.href}
              className="group grid min-h-11 content-center gap-0.5 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="text-sm font-bold text-fg group-hover:text-accent">{row.label}</span>
              <span className="text-xs leading-5 text-fg-3">{row.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 허브의 찾아보기: 도감 분야, 비교 지도, 그 밖의 자료를 한 줄씩. */
export function EngineeringHubLookup() {
  useBilingualI18nRevision();
  return (
    <section aria-labelledby="engineering-atlas-title" className="grid gap-6">
      <div>
        <h2 id="engineering-atlas-title" className="text-lg font-bold text-fg">
          {bi("기술 도감에서 찾기", "Look it up in the tech atlas")}
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-7 text-fg-2">
          {bi(
            "카드마다 도식, 배경 지식, 쓰인 기능과 파일, 샘플 코드, 공식 참고 링크, 발표 보조 자료를 차례로 담았습니다.",
            "Each card covers a diagram, background, the features and files that use it, sample code, official references and talk aids.",
          )}
        </p>
        <Link
          href="/about/technology/atlas"
          className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {bi("도감 전체 열기", "Open the whole atlas")}
        </Link>
      </div>
      <LookupList
        title={bi("분야", "Fields")}
        rows={ENGINEERING_ATLAS_CATEGORIES.map((category) => ({
          id: category.id,
          href: `/about/technology/atlas?category=${category.id}`,
          label: bi(category.label.ko, category.label.en),
          note: bi(category.description.ko, category.description.en),
        }))}
      />
      <LookupList
        title={bi("비교 지도", "Maps")}
        rows={ENGINEERING_MAP_META.map((map) => ({
          id: map.id,
          href: `/about/technology/atlas#map-${map.id}`,
          label: bi(map.label.ko, map.label.en),
          note: bi(map.question.ko, map.question.en),
        }))}
      />
      <LookupList
        title={bi("더 찾아볼 자료", "More references")}
        rows={RESOURCE_PAGE_IDS.map((id) => {
          const page = findEngineeringPage(id);
          return { id, href: page.href, label: bi(page.label.ko, page.label.en), note: bi(page.purpose.ko, page.purpose.en) };
        })}
      />
    </section>
  );
}
