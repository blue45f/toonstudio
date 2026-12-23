export interface BenchmarkCodeEvidenceProps {
  readonly paths: readonly string[];
  readonly locale: "ko" | "en";
  readonly testId?: string;
}

/** 파일 경로는 확인하려는 사람만 펼쳐 본다. 겉에는 이름표만 남긴다. */
export function BenchmarkCodeEvidence({ paths, locale, testId }: BenchmarkCodeEvidenceProps) {
  return (
    <details className="text-xs text-fg-3">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {locale === "ko" ? "근거 보기" : "View evidence"}
      </summary>
      <ul data-testid={testId} className="grid gap-1 font-mono">
        {paths.map((path) => <li key={path} className="[overflow-wrap:anywhere]">{path}</li>)}
      </ul>
    </details>
  );
}
