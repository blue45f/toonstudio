/**
 * 외부 게시 연동 기반 모델 (골격).
 *
 * 연동 인터페이스와 자격 증명 없는 검증(드라이런)만 다룬다.
 * 실제 외부 호출, 토큰 저장, 계정 연결은 이 파일에 없다.
 * 자격 증명은 어떤 형태로도 이 모델에 담지 않는다.
 */

export type ExternalPublishTargetKind = "serial-platform" | "social" | "blog" | "video";

export interface ExternalPublishTarget {
  readonly id: string;
  readonly kind: ExternalPublishTargetKind;
  readonly label: string;
  /** 연결 여부만 표시한다. 토큰 값은 담지 않는다. */
  readonly connected: boolean;
  readonly maxImagesPerPost: number | null;
  readonly maxCaptionLength: number | null;
}

export interface ExternalPublishDraft {
  readonly title: string;
  readonly caption: string;
  readonly imageCount: number;
  readonly scheduledAt: string | null;
}

export type ExternalPublishBlocker =
  | "target-not-connected"
  | "title-missing"
  | "too-many-images"
  | "caption-too-long"
  | "images-missing";

/** 드라이런 검증: 보내지 않고 막힌 이유만 돌려준다. */
export function validateExternalPublishDraft(
  target: ExternalPublishTarget,
  draft: ExternalPublishDraft,
): { readonly ready: boolean; readonly blockers: readonly ExternalPublishBlocker[] } {
  const blockers: ExternalPublishBlocker[] = [];
  if (!target.connected) blockers.push("target-not-connected");
  if (!draft.title.trim()) blockers.push("title-missing");
  if (draft.imageCount <= 0) blockers.push("images-missing");
  if (target.maxImagesPerPost !== null && draft.imageCount > target.maxImagesPerPost) {
    blockers.push("too-many-images");
  }
  if (target.maxCaptionLength !== null && draft.caption.length > target.maxCaptionLength) {
    blockers.push("caption-too-long");
  }
  return { ready: blockers.length === 0, blockers };
}

export type ExternalPublishJobState =
  | "draft"
  | "validated"
  | "awaiting-approval"
  | "publishing"
  | "published"
  | "failed"
  | "cancelled";

const TRANSITIONS: Readonly<Record<ExternalPublishJobState, readonly ExternalPublishJobState[]>> = {
  draft: ["validated", "cancelled"],
  validated: ["awaiting-approval", "draft", "cancelled"],
  // 승인 게이트를 거치지 않고 publishing으로 갈 수 없다.
  "awaiting-approval": ["publishing", "draft", "cancelled"],
  publishing: ["published", "failed"],
  published: [],
  failed: ["draft"],
  cancelled: ["draft"],
};

export function canTransitionExternalPublish(
  from: ExternalPublishJobState,
  to: ExternalPublishJobState,
): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * 연동 어댑터 인터페이스. 실제 구현은 자격 증명 보관 방식이 확정된 뒤
 * 별도 작업으로 붙인다. 지금은 검증(dryRun)만 계약으로 고정한다.
 */
export interface ExternalPublishAdapter {
  readonly target: ExternalPublishTarget;
  dryRun(draft: ExternalPublishDraft): {
    readonly ready: boolean;
    readonly blockers: readonly ExternalPublishBlocker[];
  };
}

export function createDryRunOnlyAdapter(target: ExternalPublishTarget): ExternalPublishAdapter {
  return {
    target,
    dryRun: (draft) => validateExternalPublishDraft(target, draft),
  };
}
