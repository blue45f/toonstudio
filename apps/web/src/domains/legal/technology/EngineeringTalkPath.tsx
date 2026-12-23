import { ENGINEERING_PATH_PAGES, findEngineeringPage, type EngineeringPageEntry } from "./engineering-tech-pages";

import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringTalkPath", ko, en);

const DECK_TALK_MINUTES = findEngineeringPage("deck").talkMinutes ?? 0;

function pageMeta(page: EngineeringPageEntry): string {
  if (page.readingMinutes) {
    return formatI18nTemplate(String(bi("읽기 약 {value0}분", "About {value0} min read")), { value0: page.readingMinutes });
  }
  return page.talkMinutes
    ? formatI18nTemplate(String(bi("발표 {value0}분", "{value0}-minute talk")), { value0: page.talkMinutes })
    : "";
}

/** 이야기에서 발표까지 이어지는 다섯 단계. */
export function EngineeringTalkPath() {
  useBilingualI18nRevision();
  return (
    <section aria-labelledby="engineering-path-title">
      <h2 id="engineering-path-title" className="text-lg font-bold text-fg">
        {bi("발표 동선 다섯 단계", "Talk path in five steps")}
      </h2>
      <p className="mt-1.5 max-w-3xl text-sm leading-7 text-fg-2">
        {formatI18nTemplate(String(bi(
          "1~4단계에서 근거를 쌓고 5단계에서 발표합니다. 발표는 세미나 {value0}분이 기본이고 요약, 강의, 도감도 고를 수 있습니다.",
          "Steps 1–4 build the evidence and step 5 presents it. The talk defaults to a {value0}-minute seminar, with brief, lecture and atlas versions.",
        )), { value0: DECK_TALK_MINUTES })}
      </p>
      <ol className="mt-2">
        {ENGINEERING_PATH_PAGES.map((page) => (
          <li key={page.id} className="border-b border-line last:border-b-0">
            <Link
              href={page.href}
              className="group grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-accent-soft text-sm font-bold tabular-nums text-accent">{page.step}</span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-fg group-hover:text-accent">
                  <span className="sr-only">{formatI18nTemplate(String(bi("{value0}단계 ", "Step {value0} ")), { value0: page.step ?? "" })}</span>
                  {bi(page.label.ko, page.label.en)}
                </span>
                <span className="block text-xs leading-5 text-fg-3">{bi(page.purpose.ko, page.purpose.en)}</span>
              </span>
              <span className="text-xs font-bold tabular-nums text-fg-3">{pageMeta(page)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
