import { AlertTriangle } from "lucide-react";

import type { StudioDrawingSaveDotState } from "./use-studio-drawing-save-dot";
import "./StudioDrawingDocument.css";

/** 색과 모양을 함께 써서 저장 상태를 구분한다. 설명은 제목 버튼의 접근 이름에서 읽는다. */
export function StudioDrawingSaveDot({ dot }: { readonly dot: StudioDrawingSaveDotState }) {
  return (
    <span className="studio-drawing-save-dot" data-state={dot} aria-hidden="true">
      {dot === "problem" ? <AlertTriangle size={12} strokeWidth={2.25} /> : null}
    </span>
  );
}

/** 44px 제목 버튼 안에서 원고 이름과 실제 기기 저장 상태를 함께 보여 준다. */
export function StudioDrawingDocumentIdentity({ id, title, dot, summary }: {
  readonly id: string;
  readonly title: string;
  readonly dot: StudioDrawingSaveDotState;
  readonly summary: string;
}) {
  return (
    <span id={id} className="studio-drawing-document-identity">
      <span className="studio-drawing-document-trigger-title" title={title}>{title}</span>{" "}
      <span className="studio-drawing-document-trigger-status" data-state={dot}>
        <StudioDrawingSaveDot dot={dot} />
        <span>{summary}</span>
      </span>
    </span>
  );
}
