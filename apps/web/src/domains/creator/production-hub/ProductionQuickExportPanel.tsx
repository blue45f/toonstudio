import "./production-hub-i18n";
import { CheckCircle2, Download, FileArchive, LoaderCircle, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import {
  productionReviewMatchesApprovedFinal,
  type ProductionReviewCandidate,
} from "./production-manuscript-competitive-model";
import type { ProductionManuscriptProcess } from "./production-manuscript-model";
import {
  buildProductionPageManifestArchive,
  collectProductionReviewManifestPages,
  downloadProductionPageManifestArchive,
  type ProductionPageManifestTranslate,
} from "./production-page-manifest-archive";
import { productionErrorMessage } from "./production-error-message";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";

export function ProductionQuickExportPanel({
  projectId,
  workId,
  candidate,
  process,
}: {
  readonly projectId: string;
  readonly workId: string;
  readonly candidate: ProductionReviewCandidate | null;
  readonly process: ProductionManuscriptProcess | null;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const i18nT = useT();
  const manifestTranslate: ProductionPageManifestTranslate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) =>
      values ? i18nT(key, values, fallback) : i18nT(key, fallback),
    [i18nT],
  );
  const reviewApproved = candidate?.review.status === "approved";
  const approvedForFinal = productionReviewMatchesApprovedFinal(candidate, process);

  const download = async () => {
    if (!candidate || !process || busy) return;
    setBusy(true);
    setProgress(0);
    setNotice("");
    try {
      const pages = await collectProductionReviewManifestPages(candidate, { translate: manifestTranslate });
      const result = await buildProductionPageManifestArchive({
        projectId,
        workId,
        artifactId: process.artifact.id,
        title: `${process.artifact.title}-${approvedForFinal ? "approved" : "review"}`,
        pages,
        translate: manifestTranslate,
        onProgress: ({ completedFiles, totalFiles }) => setProgress(Math.round((completedFiles / Math.max(1, totalFiles)) * 100)),
      });
      downloadProductionPageManifestArchive(result);
      setNotice(formatI18nTemplate(hubText("{v0}페이지를 검증해 {v1} CBZ로 저장했어요."), { v0: pages.length, v1: approvedForFinal ? "승인 FINAL" : "검수용" }));
    } catch (error) {
      setNotice(productionErrorMessage(error, i18nT("productionHub.status.quickExportFailed", "빠른 출력 파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요.")));
    } finally {
      setBusy(false);
    }
  };

  return <section className="rounded-3xl border border-accent/30 bg-card p-4 sm:p-6" aria-labelledby="quick-export-title" data-production-quick-export="">
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2"><span className="inline-flex min-h-7 items-center rounded-full border border-accent/35 bg-accent-soft px-2.5 text-xs font-bold text-accent">QUICK EXPORT</span>{approvedForFinal ? <span className="inline-flex min-h-7 items-center rounded-full border border-good/35 bg-good/10 px-2.5 text-xs font-bold text-good"><ShieldCheck className="mr-1 size-3.5" aria-hidden="true" />{" "}{hubText("승인 FINAL 일치")}</span> : <span className="inline-flex min-h-7 items-center rounded-full border border-warn/35 bg-warn/10 px-2.5 text-xs font-bold text-warn">{hubText("검수용 출력")}</span>}</div>
        <h2 id="quick-export-title" className="mt-3 text-xl font-bold text-fg">{hubText("원고 페이지를 바로 CBZ로 받아요")}</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">{hubText("선택한 고정 검수본의 모든 페이지를 가져와 크기와 SHA-256을 검증하고, 페이지 순서와 source manifest를 포함한 단순 출력 패키지를 만들어요. 수신자 binding·인수 확인이 필요한 공식 전달은 아래 별도 도구를 사용해요.")}</p>
      </div>
      <button type="button" disabled={!candidate || !process || busy} onClick={() => void download()} className={buttonClass({ size: "sm", className: "min-h-11 shrink-0" })}>{busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} {busy ? formatI18nTemplate(hubText("검증·출력 {v0}%"), { v0: progress }) : hubText("전체 페이지 빠른 출력")}</button>
    </div>
    {!candidate ? <div className="mt-4 rounded-xl border border-dashed border-line p-4 text-sm text-fg-2"><FileArchive className="mr-2 inline size-4" aria-hidden="true" />{" "}{hubText("피드백 탭에서 고정 검수본을 선택하면 빠른 출력을 사용할 수 있어요.")}</div> : <div className="mt-4 grid gap-2 sm:grid-cols-3"><div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("원본")}</p><p className="mt-1 truncate text-xs font-bold text-fg">{candidate.review.title}</p></div><div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("상태")}</p><p className={cn("mt-1 text-xs font-bold", reviewApproved ? "text-good" : "text-warn")}>{reviewApproved ? hubText("검수 승인") : candidate.review.status === "changes-requested" ? hubText("수정 요청") : hubText("검수 중")}</p></div><div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("용도")}</p><p className="mt-1 text-xs font-bold text-fg">{approvedForFinal ? hubText("승인 FINAL 빠른 출력") : hubText("내부 검수·확인용")}</p></div></div>}
    {notice ? <p className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2" role="status"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />{notice}</p> : null}
  </section>;
}
