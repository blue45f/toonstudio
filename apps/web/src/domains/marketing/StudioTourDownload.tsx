import { DocumentDownloadSection } from "./DocumentDownloadSection";
import { buildStudioTourDocument } from "./technical-document-downloads";

/**
 * 작업실 둘러보기 문서 내려받기 구역.
 *
 * CreatorStudioIntroduction에서 React.lazy로 불러온다. 내려받기 문서
 * 원본이 경쟁 비교·기술 도감까지 끌어오므로, 이 파일(과 그 import
 * 그래프)을 소개 서사의 첫 청크에서 빼야 홈에서 소개를 펼칠 때 첫
 * 렌더가 늦어지지 않는다.
 */
export function StudioTourDownload({
  locale,
  heading,
  description,
}: {
  readonly locale: "ko" | "en";
  readonly heading: string;
  readonly description: string;
}) {
  return (
    <DocumentDownloadSection
      document={buildStudioTourDocument(locale)}
      locale={locale}
      heading={heading}
      description={description}
      testId="studio-tour-download"
    />
  );
}
