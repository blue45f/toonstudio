import {
  Accessibility,
  Bot,
  Copyright,
  Database,
  FileText,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { LEGAL_DOCUMENTS, type LegalDocumentEntry } from "./legal-documents";
import "./legal-scene.css";
import "./policy-page.css";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("LegalDocTools", ko, en);

const DOCUMENT_ICONS: Readonly<Record<LegalDocumentEntry["id"], LucideIcon>> = {
  terms: FileText,
  privacy: ShieldCheck,
  copyright: Copyright,
  crawler: Bot,
  accessibility: Accessibility,
  data: Database,
};

/** 문서 읽기 진행률 바: 긴 문서의 현재 위치를 상단 고정 바에 표시한다. (PolicyPage에서 공유 템플릿으로 승격) */
export function DocumentReadingProgress() {
  useBilingualI18nRevision();
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const update = () => {
      const element = document.documentElement;
      const total = element.scrollHeight - element.clientHeight;
      setProgress(total > 0 ? Math.min(1, Math.max(0, element.scrollTop / total)) : 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <div
      className="policy-page__progress"
      role="progressbar"
      aria-label={bi("문서 읽기 진행률", "Document reading progress")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <div className="policy-page__progress-bar" style={{ transform: `scaleX(${progress})` }} />
    </div>
  );
}

/** 관련 문서 이동: 법무·신뢰 문서군 안에서 현재 문서를 뺀 나머지를 이름표만으로 펼쳐 둔다. */
export function LegalRelatedDocs({ currentHref }: { currentHref: string }) {
  useBilingualI18nRevision();
  const related = LEGAL_DOCUMENTS.filter((doc) => doc.href !== currentHref);
  return (
    <details className="legal-fold">
      <summary>{bi("관련 문서", "Related")}</summary>
      <section aria-labelledby="legal-related-docs-title">
        <h2 id="legal-related-docs-title" className="sr-only">{bi("관련 문서", "Related documents")}</h2>
        <ul className="legal-fold__list">
          {related.map((doc) => {
            const Icon = DOCUMENT_ICONS[doc.id];
            const name = bi(doc.name.ko, doc.name.en);
            return (
              <li key={doc.id}>
                <Icon size={18} aria-hidden="true" />
                {/* 정책 문서와 같은 정적 문서 이동이라 라우터 Link가 아닌 기본 앵커를 쓴다 (라우터 밖 렌더에서도 동작). */}
                <a href={doc.href} className="inline-flex min-h-11 items-center">{name}</a>
              </li>
            );
          })}
        </ul>
      </section>
    </details>
  );
}
