import type { ReactNode } from "react";

import { DocumentReadingProgress, LegalRelatedDocs } from "./LegalDocTools";
import { DocumentToneSurface } from "./document-tone-surface";
import { formatPolicyDate, shortContentHash, type PolicyDocument } from "./policy-content";
import "./legal-scene.css";
import "./privacy-policy-layout.css";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("PrivacyPolicyLayout", ko, en);

interface PrivacyPolicyLayoutProps {
  doc: PolicyDocument;
  /** 모두 펼치기·인쇄·주소 복사·조항 바로가기. 목차는 ⋯ 안에 있다. */
  more: readonly MoreItem[];
  summaries: { ko: readonly string[]; en: readonly string[] };
  children: ReactNode;
}

/** 개인정보 안내: 얇은 장면 띠, 쉬운 말 요약 펼침, 조항별 펼침 본문. 본문 글은 그대로다. */
export function PrivacyPolicyLayout({ doc, more, summaries, children }: PrivacyPolicyLayoutProps) {
  useBilingualI18nRevision();
  const title = doc.name || bi("개인정보처리방침", "Privacy Policy");
  const effective = formatPolicyDate(doc.effectiveAt);
  useDocumentTitle(title);

  return (
    <DocumentToneSurface kind="legal">
      <div className="legal-scene policy-page privacy-policy">
        <DocumentReadingProgress />
        <SceneHead scene="lock" size="strip" title={title} titleId="privacy-policy-title" more={more} moreLabel={bi("더보기", "More")} />
        <dl className="privacy-policy__metadata">
          {effective ? <div><dt>{bi("시행일", "Effective")}</dt><dd>{effective}</dd></div> : null}
        </dl>

        <details className="legal-fold privacy-policy__summary">
          <summary>{bi("쉬운 요약", "Summary")}</summary>
          <section aria-labelledby="privacy-summary-title" className="legal-doc-fold__body">
            <h2 id="privacy-summary-title" className="sr-only">{bi("먼저 보는 쉬운 말 요약", "A plain-language summary first")}</h2>
            <ul>{bi(summaries.ko, summaries.en).map((item) => <li key={item}>{item}</li>)}</ul>
            <p>{bi(
              "아래 요약은 이해를 돕기 위한 안내이며, 권리와 의무는 전체 정책 본문을 기준으로 합니다.",
              "The summary below is a guide to help understanding; rights and duties follow the full policy text.",
            )}</p>
            {bi("", "The full policy text is provided in Korean, which is the authoritative version. The summary here is an English guide.") ? (
              <p>The full policy text is provided in Korean, which is the authoritative version. The summary here is an English guide.</p>
            ) : null}
            <dl className="privacy-policy__metadata">
              <div><dt>{bi("버전", "Version")}</dt><dd>{doc.versionLabel}</dd></div>
              <div><dt>{bi("문서 ID", "Document ID")}</dt><dd><code>{shortContentHash(doc.contentHash)}</code></dd></div>
            </dl>
            <p>{bi("문의할 때는 문서의 버전과 시행일을 함께 확인해 주십시오.", "Check the version and effective date with the document.")}</p>
          </section>
        </details>

        <article lang="ko" id="privacy-policy-document" className="privacy-policy__document" aria-labelledby="privacy-policy-title" tabIndex={-1}>
          {children}
        </article>
        <div className="print:hidden"><LegalRelatedDocs currentHref="/privacy" /></div>
      </div>
    </DocumentToneSurface>
  );
}
