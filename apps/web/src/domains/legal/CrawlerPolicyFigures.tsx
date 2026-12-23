import { Ban, Bot, Database, FileCheck2, Link2, Radio, UserCheck } from "lucide-react";
import type { ReactNode } from "react";

import "./crawler-policy.css";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CrawlerPolicyPage", ko, en);

interface CrawlerFoldProps {
  readonly id: string;
  readonly title: string;
  readonly count?: number;
  /** 찾는 중이면 걸린 항목이 바로 보이게 펼친다. */
  readonly open?: boolean;
  readonly children: ReactNode;
}

/** 조항 하나. 접힌 제목 줄이 그대로 목차다. */
export function CrawlerFold({ id, title, count, open, children }: CrawlerFoldProps) {
  useBilingualI18nRevision();
  return (
    <section id={id} tabIndex={-1} aria-labelledby={`${id}-title`} className="scroll-mt-28">
      <details className="legal-fold legal-clause" open={open ? true : undefined}>
        <summary>
          <h2 id={`${id}-title`} className="min-w-0 text-base font-bold text-fg">{title}</h2>
          {count === undefined ? null : <span className="legal-fold__count">{count}</span>}
        </summary>
        <div className="legal-doc-fold__body space-y-3 text-sm leading-7 text-fg-2">
          {children}
          <a href={`#${id}`} className="inline-grid size-11 place-items-center rounded-lg"
            aria-label={bi(`${title} 섹션 링크`, `Link to section: ${title}`)} title={bi("이 섹션으로 연결", "Link to this section")}>
            <Link2 size={14} aria-hidden="true" />
          </a>
        </div>
      </details>
    </section>
  );
}

const SOURCES = [
  { icon: Database, ko: "공식 API", en: "Official API" },
  { icon: Radio, ko: "개방 표준", en: "Standards" },
  { icon: UserCheck, ko: "소유자 피드", en: "Owner feeds" },
  { icon: FileCheck2, ko: "공개 정보", en: "Public info" },
] as const;

const STOPS = [
  { ko: "작품 본문", en: "Full works" },
  { ko: "로그인 정보", en: "Login-only" },
  { ko: "개인정보", en: "Personal data" },
] as const;

/** 무엇을 모으고 무엇에서 멈추는지 한 장으로 보인다. 자세한 기준은 아래 조항에 있다. */
export function CrawlerPolicyRoute() {
  useBilingualI18nRevision();
  return (
    <figure className="crawler-route" aria-label={bi("모으는 곳과 모으지 않는 것", "What we collect and what we never touch")}>
      <ul data-tone="good">
        {SOURCES.map(({ icon: Icon, ko, en }) => (
          <li key={en}><Icon size={22} aria-hidden="true" /><span>{bi(ko, en)}</span></li>
        ))}
      </ul>
      <span className="crawler-route__bot"><Bot size={30} aria-hidden="true" /></span>
      <ul data-tone="bad">
        {STOPS.map((item) => (
          <li key={item.en}><Ban size={22} aria-hidden="true" /><span>{bi(item.ko, item.en)}</span></li>
        ))}
      </ul>
    </figure>
  );
}
