import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioExportActualScopeSummary, StudioExportPageFact } from "../project/project-export-snapshot";
import "./studio-workflow-examples.css";

/** 실제 검토 세션과 분리된 시연이다. 원고, 핀, 승인 내역에 쓰지 않는다. */
export function StudioReviewPlacementExample() {
  const bt = useBilingual("StudioReviewPanel");
  const [step, setStep] = useState(0);
  const [missingArt, setMissingArt] = useState(false);
  const title = bt("검토 예시", "Review example");
  const steps = [
    {
      label: bt("위치 표시", "Pin a spot"),
      copy: bt("말풍선과 얼굴이 겹치는 자리에 핀을 찍어요.", "Pin the spot where the speech balloon covers the face."),
    },
    {
      label: bt("의견 남기기", "Leave a note"),
      copy: bt("“말풍선을 왼쪽 여백으로 옮겨 주세요.”", "“Could you move the balloon into the space on the left?”"),
    },
    {
      label: bt("반영 확인", "Check the edit"),
      copy: bt("얼굴과 대사가 모두 잘 보이면 해당 의견을 해결로 표시해요.", "Once the face and the line are both clear, mark the note as resolved."),
    },
  ];

  return (
    <details className="studio-review-example">
      <summary>
        <strong>{title}</strong>
        <span>{bt("말풍선 위치 고치기", "Adjust a speech balloon")}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="studio-review-example-body">
        <div className="studio-review-example-art" aria-hidden="true" data-demo-step={step}>
          {missingArt ? (
            <svg viewBox="0 0 300 164" fill="none" stroke="currentColor" strokeWidth="3">
              <path d="M105 164Q112 119 176 111T248 164M135 51Q170 8 211 49L214 76Q184 134 148 98Z" />
              <path d="M132 74Q120 17 183 17T212 98L205 51L179 67L182 51L144 75Z" fill="currentColor" />
              <path d="M164 78h6m15 0h6m-18 16h10" strokeLinecap="round" />
            </svg>
          ) : (
            <img src="/brand/ink-tide/courier.jpg" loading="lazy" decoding="async" alt="" onError={() => setMissingArt(true)} />
          )}
          <span className="studio-review-speech">{bt("지금이야!", "Now!")}</span>
          {step < 2 ? <i /> : null}
        </div>
        <div>
          <div role="group" aria-label={title} className="studio-review-example-controls">
            {steps.map(({ label }, index) => (
              <button key={index} type="button" aria-pressed={step === index} onClick={() => setStep(index)}>
                <span aria-hidden="true">0{index + 1}</span> {label}
              </button>
            ))}
          </div>
          <p aria-live="polite" aria-atomic="true">{steps[step]?.copy}</p>
        </div>
      </div>
    </details>
  );
}

const PAGES_PER_GROUP = 6;

/** 페이지가 길어도 컷마다 별도의 요소를 그리지 않는다. 출력용 그림이나 대사를 표시하지 않는다. */
function CutArrangement({ page }: { readonly page: StudioExportPageFact }) {
  if (!page.cutBounds?.length) return null;
  const path = page.cutBounds.map(({ x, y, width, height }) =>
    `M${x} ${y}h${width}v${height}h-${width}Z`,
  ).join(" ");
  return <path data-export-cuts={page.cutBounds.length} d={path} fill="currentColor" fillOpacity=".34" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />;
}

/** 화면 안에 맞춘 전체 길이와 컷 간격을 읽기 좋은 폭 사이를 전환한다. */
function CutPreview({ page }: { readonly page: StudioExportPageFact }) {
  const bt = useBilingual("StudioExportPanel");
  const [wide, setWide] = useState(false);
  const action = wide ? bt("한 페이지 전체 보기", "Fit whole page") : bt("가로 폭에 맞추기", "Fit to width");
  return (
    <section className="studio-cut-layout-scroll" aria-label={bt("컷 배치 확대", "Enlarged panel layout")}>
      <button type="button" data-fit={wide ? "width" : "page"} onClick={(event) => {
        const frame = event.currentTarget.parentElement;
        if (frame) frame.scrollTop = 0;
        setWide((current) => !current);
      }}>
        <span>{action}</span>
        <svg viewBox={`0 0 ${page.width} ${page.height}`} aria-hidden="true">
          <CutArrangement page={page} />
        </svg>
      </button>
    </section>
  );
}

// 원고를 화면 너비에 맞췄을 때의 길이와 컷 위치만 사용한다. 기기 배율과 관계없이 같은 비율을 보여 준다.
function ReadingWindow({ page }: { readonly page: StudioExportPageFact }) {
  const bt = useBilingual("StudioExportPanel");
  const [position, setPosition] = useState(0);
  const screenHeight = page.width * 844 / 390;
  const range = Math.max(0, page.height - screenHeight);
  const offset = range * position / 1000;
  const start = Math.floor(100 * offset / page.height);
  const end = Math.min(100, Math.ceil(100 * (offset + screenHeight) / page.height));
  const ratio = page.height / screenHeight;
  const lengthText = ratio <= 1
    ? bt("한 화면에 들어와요", "Fits on one screen")
    : ratio < 1.05
      ? bt("한 화면보다 조금 길어요", "Just over one screen")
      : bt(`한 화면 높이의 약 ${ratio.toFixed(1)}배`, `About ${ratio.toFixed(1)} screen heights`);
  const scale = Math.min(68 / page.width, 110 / page.height);
  const width = page.width * scale;
  const height = page.height * scale;
  const x = 77 - width;
  const y = (126 - height) / 2;
  const top = y + offset * scale;
  const bottom = Math.min(y + height, top + screenHeight * scale);
  const visible = page.cutBounds?.filter((cut) => cut.y < offset + screenHeight && cut.y + cut.height > offset).length;
  const interval = bt(`원고의 ${start}~${end}%`, `${start}–${end}% of page`);
  const status = visible === undefined ? interval : bt(`${interval} · ${visible}컷`, `${interval} · ${visible} panels`);
  return (
    <section className="studio-reading-window" aria-label={bt("휴대폰 비율로 보기", "Phone proportions")}>
      <svg viewBox="0 0 164 126" aria-hidden="true" focusable="false">
        <rect x={x} y={y} width={width} height={height} fill="var(--folio-paper)" stroke="currentColor" />
        <g transform={`translate(${x} ${y}) scale(${scale})`}><CutArrangement page={page} /></g>
        <path d={`M77 ${top} L105 13 M77 ${bottom} L105 113`} stroke="currentColor" strokeDasharray="3 3" />
        <rect x={x} y={top} width={width} height={bottom - top} fill="currentColor" fillOpacity=".18" stroke="currentColor" strokeWidth="2" />
        <rect x="105" y="7" width="54" height="112" rx="8" fill="var(--folio-paper)" stroke="currentColor" strokeWidth="2" />
        <svg x="109" y="13" width="46" height="100" viewBox={`0 ${offset} ${page.width} ${screenHeight}`}
          overflow="hidden" preserveAspectRatio="none" data-reading-viewport="">
          <rect width={page.width} height={page.height} fill="currentColor" fillOpacity=".13" />
          <CutArrangement page={page} />
        </svg>
        <path d="M127 10h10 M125 116h14" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
      </svg>
      <section>
        <strong>{lengthText}</strong>
        <p className="sr-only">{page.cutBounds?.length
          ? bt("390 × 844 화면에 맞춘 컷 배치예요.", "Panel layout on a 390 × 844 screen.")
          : bt("390 × 844 화면과 원고 길이를 비교해요.", "Page length on a 390 × 844 screen.")}</p>
        {range > 0 ? (
          <label>
            <span>{status}</span>
            <input
              type="range" min={0} max={1000} step={1} value={position}
              aria-label={bt("원고에서 볼 위치", "Reading position")}
              aria-valuetext={status}
              onChange={(event) => setPosition(event.currentTarget.valueAsNumber)}
            />
          </label>
        ) : null}
      </section>
    </section>
  );
}

/** 현재 내보내기 설정의 페이지 정보만 사용한다. 새 스냅샷을 불러오거나 저장하지 않는다. */
export function StudioExportPageMap({ actual, format }: {
  readonly actual: StudioExportActualScopeSummary;
  readonly format: string;
}) {
  const bt = useBilingual("StudioExportPanel");
  const [inspectedPage, setInspectedPage] = useState<number | null>(null);
  const { selectedPages, hasLocalManuscript } = actual;
  const index = Math.max(0, selectedPages.findIndex((page) => page.pageNumber === inspectedPage));
  const active = selectedPages[index];
  if (!actual.selectionValid || !active) return null;

  const start = Math.floor(index / PAGES_PER_GROUP) * PAGES_PER_GROUP;
  const pages = selectedPages.slice(start, start + PAGES_PER_GROUP);
  const scale = pages.reduce((ratio, page) => Math.min(ratio, 62 / page.width, 78 / page.height), Infinity);
  const exportScale = actual.sourceCanvasWidth ? actual.plannedOutputWidth / actual.sourceCanvasWidth : 1;
  const outputWidth = Math.max(1, Math.round(active.width * exportScale));
  const outputHeight = Math.max(1, Math.round(active.height * exportScale));
  const title = hasLocalManuscript
    ? bt("출력 순서 미리보기", "Preview page order")
    : bt("출력 예시", "Export example");

  return (
    <figure className="studio-export-page-map" aria-label={title}>
      <figcaption>
        {hasLocalManuscript ? null : <strong>{title}</strong>}
        <p className="sr-only">{hasLocalManuscript
          ? selectedPages.length === 1
            ? bt("원고 비율과 출력 크기", "Page proportions and output size")
            : bt("페이지를 눌러 원고 비율과 출력 크기를 확인하세요.", "Select a page to check its proportions and output size.")
          : bt("원고를 연결하기 전에는 선택한 규격으로 예시를 보여 드려요.", "Until you connect a manuscript, this example uses the selected dimensions.")}</p>
        <div aria-live="polite" aria-atomic="true">
          {hasLocalManuscript ? <span>{bt(`${active.pageNumber}페이지`, `Page ${active.pageNumber}`)}</span> : null}
          <b>{format.toUpperCase()} · {outputWidth} × {outputHeight} px</b>
        </div>
        <ReadingWindow key={`${active.id}:${active.pageNumber}:${active.width}:${active.height}`} page={active} />
        {active.cutBounds?.length ? (
          <details className="studio-cut-layout" key={active.id}>
            <summary>
              {bt(`${active.pageNumber}페이지 · ${active.cutBounds.length}컷 배치`,
                `Page ${active.pageNumber} · panel layout (${active.cutBounds.length})`)}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <p>{bt("저장한 원고에서 보이는 컷의 위치와 크기만 표시합니다.", "Only the positions and sizes of visible panels in the saved page are shown.")}</p>
            <CutPreview page={active} />
          </details>
        ) : null}
      </figcaption>
      {selectedPages.length > 1 ? (
        <div className="studio-export-map-strip">
          {selectedPages.length > PAGES_PER_GROUP ? (
            <button
              type="button"
              disabled={start === 0}
              aria-label={bt("이전 페이지 묶음", "Previous group of pages")}
              onClick={() => setInspectedPage(selectedPages[start - PAGES_PER_GROUP]?.pageNumber ?? null)}
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          ) : null}
          <ol start={start + 1}>
            {pages.map((page) => (
              <li key={page.pageNumber}>
                <button
                  type="button"
                  aria-label={bt(`${page.pageNumber}페이지 규격 확인`, `Inspect page ${page.pageNumber}`)}
                  aria-pressed={page.pageNumber === active.pageNumber}
                  disabled={selectedPages.length === 1}
                  onClick={() => setInspectedPage(page.pageNumber)}
                >
                  <svg viewBox="0 0 66 82" aria-hidden="true">
                    <rect
                      x={(66 - page.width * scale) / 2}
                      y={80 - page.height * scale}
                      width={page.width * scale}
                      height={page.height * scale}
                      fill="currentColor"
                      fillOpacity=".11"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <g transform={`translate(${(66 - page.width * scale) / 2} ${80 - page.height * scale}) scale(${scale})`}>
                      <CutArrangement page={page} />
                    </g>
                  </svg>
                  {String(page.pageNumber).padStart(2, "0")}
                </button>
              </li>
            ))}
          </ol>
          {selectedPages.length > PAGES_PER_GROUP ? (
            <button
              type="button"
              disabled={start + PAGES_PER_GROUP >= selectedPages.length}
              aria-label={bt("다음 페이지 묶음", "Next group of pages")}
              onClick={() => setInspectedPage(selectedPages[start + PAGES_PER_GROUP]?.pageNumber ?? null)}
            >
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </figure>
  );
}
