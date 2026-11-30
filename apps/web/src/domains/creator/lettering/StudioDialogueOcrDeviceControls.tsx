/**
 * Studio Dialogue OCR Device Controls — 대사 OCR 가져오기(번역 패널 E 화면)의 기기 안 컨트롤.
 *
 * 상태 훅(useStudioDialogueOcrImport.ts)이 만든 StudioDialogueOcrDeviceState를 그대로 그린다. OCR 섹션이 흐름 순서대로
 * 네 덩어리를 제자리에 놓는다:
 *  · StudioDialogueOcrDeviceControls — "이미지에서 글자 읽기" 카드: 읽을 그림 고르기(읽을 수 없는 이유 포함),
 *    글자 읽기/읽기 취소, 단계별 진행, 결과·오류, 다시 읽기 안내, 기기 안 처리와 읽는 범위 안내.
 *  · StudioDialogueOcrDeviceTranslateControls — 읽은 글자만 무료 텍스트 AI로 번역(진행·오류는 기존 번역 상태).
 *  · StudioDialogueOcrDeviceImportOptions — 초안 목록 뒤(스크롤 영역)의 권리 확인(지울 그림 목록 포함)·원본 백업과
 *    문서 크기 안내·넣을 언어·다른 언어로 번역돼 이번에 넣지 않는 초안.
 *  · StudioDialogueOcrDeviceImportControls — 스크롤 밖 아래 띠: 막는 이유·지난 반영 결과, 그 그림의 초안 버리기,
 *    반영 버튼. 좁은 띠만 고정해 짧은 창과 200% 확대에서도 초안 목록이 보인다.
 * 상태와 문서 변경은 전부 device의 콜백이 하고, 이 파일은 표시와 키보드 초점만 다룬다. 문구는 studio.dialogueOcr.*
 * 키(studio-dialogue-ocr-i18n.ts)로만 쓰고 한국어 폴백은 사전의 ko 값과 같다.
 *
 * 접근성: 컨트롤마다 실제 레이블, 44px 누름 영역, 진행·결과는 aria-live 상태로 알린다. 화면 읽기 프로그램에는 진행을
 * 큰 걸음으로만 알려(줄마다 알리면 말이 끊이지 않는다) 화면 숫자와 따로 둔다. 번역·반영 버튼은 누르는 순간 막히므로
 * disabled 대신 aria-disabled로 막아 초점을 버튼에 남기고, 초안 버리기 뒤에는 초점을 반영 버튼으로 옮긴다.
 */
import { Eraser, Globe2, Import, Loader2, ScanLine, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import type { StudioComicOcrErrorCode } from "../onnx-comic-ocr/studio-comic-ocr-types";
import { STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import { useStudioDialogueOcrFormat, type StudioDialogueOcrFormat } from "./studio-dialogue-ocr-format";
import { SOURCE_LOCALE } from "./studio-dialogue-translate";
import type {
  StudioDialogueOcrCandidate,
  StudioDialogueOcrDeviceState,
  StudioDialogueOcrImageRef,
  StudioDialogueOcrImportIssue,
  StudioDialogueOcrIssue,
} from "./useStudioDialogueOcrImport";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { cx } from "@/shared/lib/cx";
import { useT } from "@/shared/lib/i18n";

import "./studio-dialogue-ocr-i18n";

type Translate = ReturnType<typeof useT>;
type Copy = readonly [key: string, ko: string];

const CARD_CLASS = "space-y-2 rounded-lg border border-line bg-card px-2.5 py-2.5";
const NOTE_CLASS = "text-[0.7rem] leading-relaxed text-fg-3";
const BUTTON_BASE = cx(
  "inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
  "disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
);
// 고대비 선호(어두운 테마)에서는 accent 글자가 accent-soft 면 위에서 4.5:1에 못 미쳐 글자만 fg로 올린다.
const PRIMARY_BUTTON_CLASS = cx(BUTTON_BASE, "border-accent/40 bg-accent-soft text-accent hover:bg-accent/15 contrast-more:text-fg", STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET);
const SECONDARY_BUTTON_CLASS = cx(BUTTON_BASE, "border-line bg-panel text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET);
const SELECT_CLASS = cx(
  "min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg disabled:cursor-not-allowed disabled:opacity-45",
  STUDIO_FOCUS_RING,
);
const CHECK_ROW_CLASS = "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-[0.7rem] leading-relaxed text-fg-2 hover:bg-raised";
const CHECKBOX_CLASS = cx("size-4 shrink-0 cursor-pointer accent-accent", STUDIO_FOCUS_RING);
const SPINNER_CLASS = "shrink-0 animate-spin motion-reduce:animate-none";

/** 사유별 문구 키와 한국어 폴백. tooLong(줄 수)·modelLoad(HTTP 상태)의 갈래 문구는 formatOcrIssue가 고른다. */
const ISSUE_COPY: Readonly<Record<StudioComicOcrErrorCode, Copy>> = {
  notImage: ["studio.dialogueOcr.error.notImage", "그림 레이어를 선택해 주세요."],
  rotated: ["studio.dialogueOcr.error.rotated", "돌린 그림은 아직 읽지 못해요. 회전을 0°로 바꾼 뒤 다시 시도해 주세요."],
  skewed: ["studio.dialogueOcr.error.skewed", "기울인 그림은 아직 읽지 못해요. 기울이기를 0°로 바꾼 뒤 다시 시도해 주세요."],
  animated: ["studio.dialogueOcr.error.animated", "셀 애니메이션이나 GIF처럼 움직이는 그림은 아직 읽지 못해요. 멈춘 그림을 선택해 주세요."],
  adjustment: ["studio.dialogueOcr.error.adjustment", "조정 레이어에는 읽을 그림이 없어요. 그림 레이어를 선택해 주세요."],
  masked: ["studio.dialogueOcr.error.masked", "레이어 마스크가 켜진 그림은 아직 읽거나 지울 수 없어요. 마스크를 끄거나 삭제한 뒤 다시 시도해 주세요."],
  locked: ["studio.dialogueOcr.error.locked", "잠긴 그림은 읽거나 지울 수 없어요. 잠금을 풀어 주세요."],
  hidden: ["studio.dialogueOcr.error.hidden", "숨긴 그림은 읽거나 지울 수 없어요. 그림을 보이게 해 주세요."],
  clipped: ["studio.dialogueOcr.error.clipped", "클리핑된 그림은 원본을 남길 수 없어요. 백업을 끄거나 클리핑을 풀어 주세요."],
  capture3d: ["studio.dialogueOcr.error.capture3d", "3D 장면에서 캡처한 그림은 아직 읽거나 지울 수 없어요."],
  masterEdit: ["studio.dialogueOcr.error.masterEdit", "마스터 편집 중에는 그림 속 글자를 읽거나 지울 수 없어요. 마스터 편집을 끝낸 뒤 다시 시도해 주세요."],
  tooLargeRead: ["studio.dialogueOcr.error.tooLargeRead", "그림이 너무 커요({pixels} 화소). 컷 자동 감지로 나누거나 {limit} 화소 이하로 줄인 뒤 다시 읽어 주세요."],
  tooLargeErase: ["studio.dialogueOcr.error.tooLargeErase", "이 그림은 {limit} 화소를 넘어 기기에서 지우지 못해요. 컷 자동 감지로 나눈 뒤 다시 시도해 주세요."],
  unreadable: ["studio.dialogueOcr.error.unreadable", "그림 픽셀을 읽지 못했어요. 다른 사이트에서 가져온 그림일 수 있으니 그림 파일을 다시 올려 주세요."],
  modelLoad: ["studio.dialogueOcr.error.modelLoad", "글자 인식 모델을 불러오지 못했어요. 네트워크를 확인하고 페이지를 새로고침한 뒤 다시 시도해 주세요."],
  modelIntegrity: ["studio.dialogueOcr.error.modelIntegrity", "모델 파일이 등록 정보와 달라 쓰지 않았어요. 페이지를 새로고침한 뒤 다시 시도해 주세요."],
  inference: ["studio.dialogueOcr.error.inference", "기기에서 글자 인식을 실행하지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요."],
  tooLong: ["studio.dialogueOcr.error.tooLong", "그림이 너무 길어요({slices}조각). 한 번에 {limit}조각까지 읽을 수 있으니 컷 자동 감지로 나눈 뒤 다시 읽어 주세요."],
  noText: ["studio.dialogueOcr.error.noText", "그림에서 글자를 찾지 못했어요. 글자가 있는 그림인지 확인해 주세요."],
  teamAsset: ["studio.dialogueOcr.error.teamAsset", "팀 문서에서 함께 쓰는 소재는 읽거나 지울 수 없어요. 편집 가능한 복사본을 만들어 그 복사본을 읽어 주세요."],
  linked3d: ["studio.dialogueOcr.error.linked3d", "연결된 3D 장면에서 나온 그림은 읽거나 지울 수 없어요. 편집 가능한 복사본을 만들어 그 복사본을 읽어 주세요."],
  memory: ["studio.dialogueOcr.error.memory", "기기 메모리가 모자라 그림을 처리하지 못했어요. 다른 탭을 닫거나 컷 자동 감지로 그림을 나눈 뒤 다시 시도해 주세요."],
  encode: ["studio.dialogueOcr.error.encode", "지운 그림을 저장하지 못해 문서를 바꾸지 않았어요. 다시 시도해 주세요."],
};

/** 고칠 수 없어(그 그림을 기기 안에서 끝내 지울 수 없어) 그 그림의 초안 버리기를 함께 내미는 반영 오류. */
const DISCARDABLE_ERROR_CODES: ReadonlySet<StudioComicOcrErrorCode> = new Set(["teamAsset", "linked3d", "capture3d"]);

/** 화면 읽기 프로그램에 알릴 진행 걸음 수(단계마다 약 열 번). */
const ANNOUNCE_STEPS = 10;

function detailValue(detail: StudioDialogueOcrIssue["detail"], name: string): number | null {
  return Object.hasOwn(detail, name) ? detail[name] : null;
}

/** 글자 인식 오류 문구(studio.dialogueOcr.error.<code>). detail의 숫자는 화면 언어로 쓴다. */
function formatOcrIssue(t: Translate, format: StudioDialogueOcrFormat, issue: StudioDialogueOcrIssue): string {
  const { code, detail } = issue;
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(detail)) values[name] = format.integer(value);
  if (code === "tooLong" && detailValue(detail, "lines") !== null) {
    return t("studio.dialogueOcr.error.tooLongLines", values, "글줄이 너무 많아요({lines}줄). 한 번에 {limit}줄까지 읽을 수 있으니 그림을 나눈 뒤 다시 읽어 주세요.");
  }
  const status = code === "modelLoad" ? detailValue(detail, "status") : null;
  if (status !== null) {
    return t("studio.dialogueOcr.error.modelLoadStatus", { status: String(status) }, "글자 인식 모델을 내려받지 못했어요(HTTP {status}). 잠시 뒤 다시 시도해 주세요.");
  }
  const [key, ko] = ISSUE_COPY[code];
  const text = t(key, values, ko);
  const skippedVertical = code === "noText" ? (detailValue(detail, "skippedVertical") ?? 0) : 0;
  if (skippedVertical <= 0) return text;
  return `${text} ${t("studio.dialogueOcr.skippedVertical", { count: format.integer(skippedVertical) }, "세로쓰기로 보이는 글자 {count}곳은 건너뛰었어요.")}`;
}

function candidateLabel(t: Translate, candidate: StudioDialogueOcrCandidate): string {
  return candidate.name ?? t("studio.dialogueOcr.scan.imageOrdinal", { n: candidate.ordinal }, "그림 {n}");
}

/**
 * 반영 문구가 가리키는 그림의 이름. 레이어 이름 → "그림 {n}" 순이고, 지금 페이지 밖의 그림이면 페이지를 붙인다.
 * 지워진 그림은 읽을 때의 페이지만 알면 "{n}페이지", 그것도 모르면 null이다.
 */
function imageLabel(t: Translate, format: StudioDialogueOcrFormat, image: StudioDialogueOcrImageRef, activePageId: string | null): string | null {
  const base = image.name ?? (image.ordinal === null ? null : t("studio.dialogueOcr.scan.imageOrdinal", { n: image.ordinal }, "그림 {n}"));
  const page = image.pageIndex >= 0 ? format.integer(image.pageIndex + 1) : null;
  if (base === null) return page === null ? null : t("studio.dialogueOcr.page.title", { n: page }, "{n}페이지");
  if (page === null || image.pageId === activePageId) return base;
  return t("studio.dialogueOcr.image.onPage", { page, image: base }, "{page}페이지 {image}");
}

interface IssueContext {
  readonly format: StudioDialogueOcrFormat;
  /** 지금 페이지 id(후보가 없으면 null) — 다른 페이지의 그림이면 이름에 페이지를 붙인다. */
  readonly activePageId: string | null;
  /** 넣을 언어의 화면 이름(reviewLocked cause "locale" 문구). */
  readonly targetName: string;
}

/** 그림을 가리키는 반영 문구 앞에 그 그림 이름을 붙인다(이름을 모르면 문구만). */
function withImageLabel(t: Translate, context: IssueContext, image: StudioDialogueOcrImageRef | null, message: string): string {
  const label = image === null ? null : imageLabel(t, context.format, image, context.activePageId);
  if (label === null) return message;
  return t("studio.dialogueOcr.import.issueImage", { image: label, message }, "{image}: {message}");
}

/** 검토 잠금 때문에 반영할 수 없다는 문구 — 반영할 페이지가 잠겼는지, 언어 전환이 잠긴 페이지를 바꾸는지. */
function reviewLockedText(t: Translate, context: IssueContext, pageIndex: number, cause: "import" | "locale"): string {
  if (pageIndex < 0) return t("studio.dialogueOcr.import.reviewLockedAny", "검토 잠금된 페이지가 있어 넣을 수 없어요. 검토 잠금을 해제한 뒤 다시 시도해 주세요.");
  const page = context.format.integer(pageIndex + 1);
  return cause === "import"
    ? t("studio.dialogueOcr.import.reviewLocked", { page }, "{page}페이지가 검토 잠금 상태라 넣을 수 없어요. 그 페이지의 검토 잠금을 해제한 뒤 다시 시도해 주세요.")
    : t("studio.dialogueOcr.import.reviewLockedLocale", { page, locale: context.targetName }, "{locale} 번역을 넣으면 모든 페이지의 대사가 그 언어로 바뀌어, 검토 잠금된 {page}페이지도 바뀌어요. 그 페이지의 검토 잠금을 해제한 뒤 다시 시도해 주세요.");
}

/** 반영을 막는 이유(asNotice=false) 또는 지난 반영이 실패한 이유(true)의 문구. 빈 문자열이면 보일 문구가 없다. */
function importIssueText(t: Translate, context: IssueContext, issue: StudioDialogueOcrImportIssue, asNotice: boolean): string {
  switch (issue.reason) {
    case "busy":
      return "";
    case "nothing":
      return asNotice ? t("studio.dialogueOcr.import.nothing", "그사이 승인이 바뀌어 넣을 초안이 없었어요.") : "";
    case "locked":
      return t("studio.dialogueOcr.import.locked", "문서가 잠겨 있어 지금은 넣을 수 없어요. 편집 권한이 있는지, 문서를 다시 불러와야 하는지 확인해 주세요.");
    case "refused":
      return t("studio.dialogueOcr.import.refused", "지금은 문서를 고칠 수 없어요. 잠시 뒤 다시 시도해 주세요.");
    case "rights":
      return t("studio.dialogueOcr.rights.required", "글자를 지우고 넣으려면 권리 확인이 필요해요.");
    case "locale":
      return t("studio.dialogueOcr.import.locale", "번역문을 넣을 언어를 먼저 골라 주세요.");
    case "reviewLocked":
      return reviewLockedText(t, context, issue.pageIndex, issue.cause);
    case "stale":
      return withImageLabel(
        t,
        context,
        issue.image,
        issue.image.present
          ? t("studio.dialogueOcr.import.stale", "읽은 뒤 그림이 바뀌었어요. 그림을 다시 읽거나 이 그림의 초안을 버려 주세요.")
          : t("studio.dialogueOcr.import.staleMissing", "읽은 뒤 그림이 지워져 다시 읽을 수 없어요. 이 그림의 초안을 버려 주세요."),
      );
    case "error":
      return withImageLabel(t, context, issue.image, formatOcrIssue(t, context.format, issue));
  }
}

/** 그 그림의 초안을 버리는 것으로 풀 수 있는 이유면 버릴 그림 id. 바뀌었거나 지워진 그림, 끝내 지울 수 없는 그림. */
function discardTargetOf(issue: StudioDialogueOcrImportIssue | null): string | null {
  if (issue?.reason === "stale") return issue.image.sourceElementId;
  if (issue?.reason === "error" && issue.image !== null && DISCARDABLE_ERROR_CODES.has(issue.code)) return issue.image.sourceElementId;
  return null;
}

/** 화면 읽기 프로그램에 알릴 진행 수 — 걸음이 작으면 그대로, 크면 전체의 약 1/10 단위로 내림한다. */
function announcedProgress(done: number, total: number): number {
  if (total <= ANNOUNCE_STEPS || done >= total) return done;
  const step = Math.ceil(total / ANNOUNCE_STEPS);
  return Math.floor(done / step) * step;
}

interface ScanStatus {
  /** 화면에 보이는 문구(진행 숫자는 그대로). */
  readonly text: string;
  /** aria-live로 알릴 문구(진행은 큰 걸음). */
  readonly announced: string;
  readonly tone: "progress" | "result" | "warn";
}

/** 읽기 진행(loading → detect → read)과 지금 고른 그림의 마지막 읽기 결과·오류·취소. */
function scanStatus(t: Translate, format: StudioDialogueOcrFormat, device: StudioDialogueOcrDeviceState): ScanStatus {
  const { scan } = device;
  if (scan.phase === "loading") {
    const text = t("studio.dialogueOcr.progress.loading", "글자 인식 모델을 준비하는 중…");
    return { text, announced: text, tone: "progress" };
  }
  if (scan.phase !== "idle") {
    const total = format.integer(scan.total);
    const progress = (done: number) =>
      scan.phase === "detect"
        ? t("studio.dialogueOcr.progress.detect", { done: format.integer(done), total }, "말풍선과 글자를 찾는 중… ({done}/{total})")
        : t("studio.dialogueOcr.progress.read", { done: format.integer(done), total }, "글자를 읽는 중… ({done}/{total}줄)");
    return { text: progress(scan.done), announced: progress(announcedProgress(scan.done, scan.total)), tone: "progress" };
  }
  if (scan.sourceElementId === null || scan.sourceElementId !== device.sourceElementId) {
    return { text: "", announced: "", tone: "result" };
  }
  if (scan.error) {
    const text = formatOcrIssue(t, format, scan.error);
    return { text, announced: text, tone: "warn" };
  }
  const { summary } = scan;
  if (!summary) {
    const text = t("studio.dialogueOcr.scan.cancelled", "읽기를 취소했어요.");
    return { text, announced: text, tone: "result" };
  }
  const read = t("studio.dialogueOcr.result.summary", { bubbles: format.integer(summary.bubbles), blocks: format.integer(summary.blocks), seconds: format.seconds(summary.totalMs) }, "말풍선 {bubbles}개를 찾고 글자 덩어리 {blocks}개를 읽었어요({seconds}초).");
  const skipped = summary.skippedVertical > 0
    ? ` ${t("studio.dialogueOcr.skippedVertical", { count: format.integer(summary.skippedVertical) }, "세로쓰기로 보이는 글자 {count}곳은 건너뛰었어요.")}`
    : "";
  return { text: `${read}${skipped}`, announced: `${read}${skipped}`, tone: "result" };
}

/**
 * 고를 그림이 있고 읽을 수 있는데 읽기만 막힌 이유 — 섹션이 그려져 있으면 OCR 화면은 열려 있으므로 남는 이유는
 * 협업 잠금이다(canScan 계약: 읽을 그림·읽을 수 있음·읽기와 반영 중 아님·OCR 화면·협업 잠금 아님).
 */
function scanBlockedByLock(device: StudioDialogueOcrDeviceState): boolean {
  return !device.canScan && device.sourceElementId !== null && device.sourceReason === null && device.scan.phase === "idle" && !device.importer.busy;
}

export interface StudioDialogueOcrDeviceControlsProps {
  readonly device: StudioDialogueOcrDeviceState;
}

/** "이미지에서 글자 읽기" 카드 — 그림 고르기·읽기/취소·진행·결과와 기기 안 처리 안내. */
export function StudioDialogueOcrDeviceControls({ device }: StudioDialogueOcrDeviceControlsProps) {
  const t = useT();
  const format = useStudioDialogueOcrFormat();
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const pickId = `${baseId}-pick`;
  const reasonId = `${baseId}-reason`;
  const statusId = `${baseId}-status`;
  const { candidates, scan } = device;
  const scanning = scan.phase !== "idle";
  const runRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancelHadFocusRef = useRef(false);

  useEffect(() => {
    // 누른 버튼이 꺼지거나 사라져도 키보드 초점이 길을 잃지 않게: 읽기가 시작되면 취소 버튼으로, 끝나면(취소 버튼에
    // 있던 초점만) 다시 읽기 버튼으로 옮긴다. 다른 컨트롤에 있는 초점은 건드리지 않는다.
    const active = document.activeElement;
    // 초점 받은 요소가 문서에서 빠지면 브라우저에 따라 body로 가거나 떨어져 나간 요소를 그대로 가리킨다.
    const lost = active === null || active === document.body || !active.isConnected;
    if (scanning) {
      if (lost || active === runRef.current) cancelRef.current?.focus({ preventScroll: true });
      return;
    }
    if (lost && cancelHadFocusRef.current) runRef.current?.focus({ preventScroll: true });
    cancelHadFocusRef.current = false;
  }, [scanning]);

  const reasonText =
    device.sourceReason !== null
      ? formatOcrIssue(t, format, { code: device.sourceReason, detail: {} })
      : scanBlockedByLock(device)
        ? t("studio.dialogueOcr.scan.locked", "문서가 잠겨 있는 동안에는 글자를 읽을 수 없어요.")
        : "";
  const status = scanStatus(t, format, device);
  // 방금 읽은 그림이 그대로 골라져 있으면 한 번 더 누를 때 무엇이 바뀌는지 미리 알린다.
  const rereading = !scanning && scan.summary !== null && scan.sourceElementId !== null && scan.sourceElementId === device.sourceElementId;

  return (
    <section aria-labelledby={titleId} className={CARD_CLASS}>
      <h3 id={titleId} className="flex items-center gap-1.5 text-xs font-bold text-fg">
        <ScanLine size={13} className="shrink-0 text-accent" aria-hidden />
        {t("studio.dialogueOcr.scan.title", "이미지에서 글자 읽기")}
      </h3>
      {candidates.length === 0 ? (
        <p className={NOTE_CLASS}>{t("studio.dialogueOcr.scan.none", "이 페이지에 읽을 수 있는 그림이 없어요.")}</p>
      ) : (
        <div className="space-y-1">
          <label htmlFor={pickId} className="block text-[0.7rem] font-medium text-fg-2">
            {t("studio.dialogueOcr.scan.pick", "읽을 그림")}
          </label>
          <select
            id={pickId}
            value={device.sourceElementId ?? ""}
            disabled={scanning || device.importer.busy}
            aria-describedby={reasonText ? reasonId : undefined}
            onChange={(event) => device.onSourceChange(event.target.value)}
            className={SELECT_CLASS}
          >
            {candidates.map((candidate) => {
              const label = candidateLabel(t, candidate);
              return (
                <option key={candidate.elementId} value={candidate.elementId}>
                  {candidate.reason === null ? label : t("studio.dialogueOcr.scan.unreadableOption", { image: label }, "{image} · 읽을 수 없음")}
                </option>
              );
            })}
          </select>
        </div>
      )}
      <p id={reasonId} role="status" className={cx("text-[0.7rem] leading-relaxed text-warn", !reasonText && "sr-only")}>
        {reasonText}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          ref={runRef}
          type="button"
          disabled={!device.canScan}
          aria-describedby={statusId}
          onClick={() => {
            if (device.canScan) device.onScan();
          }}
          className={PRIMARY_BUTTON_CLASS}
        >
          <ScanLine size={13} aria-hidden />
          {t("studio.dialogueOcr.scan.run", "글자 읽기")}
        </button>
        {scanning ? (
          <button
            ref={cancelRef}
            type="button"
            onClick={device.onCancelScan}
            onFocus={() => {
              cancelHadFocusRef.current = true;
            }}
            className={SECONDARY_BUTTON_CLASS}
          >
            <X size={13} aria-hidden />
            {t("studio.dialogueOcr.scan.cancel", "읽기 취소")}
          </button>
        ) : null}
      </div>
      <p
        aria-hidden="true"
        className={cx(
          "flex items-center gap-1.5 text-[0.7rem] leading-relaxed",
          status.tone === "warn" ? "text-warn" : "text-fg-2",
          !status.text && "hidden",
        )}
      >
        {scanning ? <Loader2 size={11} className={cx(SPINNER_CLASS, "text-accent")} aria-hidden /> : null}
        {status.text}
      </p>
      <p id={statusId} role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status.announced}
      </p>
      {rereading ? (
        <p className={NOTE_CLASS}>
          {t("studio.dialogueOcr.scan.rereadHint", "이 그림을 다시 읽으면 초안을 새로 만들어요. 원문과 자리가 같은 초안은 번역과 검수를 이어받아요.")}
        </p>
      ) : null}
      <p className={NOTE_CLASS}>
        {t("studio.dialogueOcr.scan.onDevice", "그림은 이 기기를 떠나지 않아요. 말풍선 찾기와 글자 읽기는 브라우저 안에서 돌아요. 처음 읽을 때 글자 인식 모델 약 25MB를 내려받아요. 이 브라우저에서 기기 안 AI를 처음 쓰면 다른 기능과 함께 쓰는 실행 엔진 약 30MB도 받아요. 읽는 동안 화면이 잠깐씩 멈출 수 있어요.")}
      </p>
      <p className={NOTE_CLASS}>
        {t("studio.dialogueOcr.scan.scope", "가로로 쓴 한국어와 영어만 읽어요. 세로쓰기와 일본어, 중국어는 아직 지원하지 않아요.")}
      </p>
    </section>
  );
}

export interface StudioDialogueOcrDeviceTranslateControlsProps {
  readonly device: StudioDialogueOcrDeviceState;
}

/**
 * 미번역 초안만 무료 텍스트 AI로 번역하는 버튼과 진행·오류(그림은 보내지 않는다는 안내 포함). 대상 언어가 비었거나
 * 원문이면(번역 화면의 직접 입력) 실행부가 언어 없이 요청하고 반영에서도 거절되므로, 버튼을 막고 고를 곳을 알린다.
 * 버튼은 누르는 순간 막히므로 aria-disabled로 막아 키보드 초점이 버튼에 남는다.
 */
export function StudioDialogueOcrDeviceTranslateControls({ device }: StudioDialogueOcrDeviceTranslateControlsProps) {
  const t = useT();
  const format = useStudioDialogueOcrFormat();
  const noticeId = useId();
  const { translate } = device;
  const target = translate.targetLocale.trim();
  const targetMissing = target === "" || target === SOURCE_LOCALE;
  const canRun = translate.canRun && !targetMissing;
  const targetName = targetMissing ? "—" : format.localeName(target, translate.localeLabel);
  const status = translate.busy
    ? translate.progress
      ? t("studio.dialogueOcr.translate.progress", { done: format.integer(translate.progress.done), total: format.integer(translate.progress.total) }, "무료 AI로 번역하는 중… ({done}/{total} 묶음)")
      : t("studio.dialogueOcr.translate.busy", "무료 AI로 번역하는 중…")
    : translate.pending === 0
      ? t("studio.dialogueOcr.translate.allTranslated", "모든 초안에 번역문이 있어요.")
      : targetMissing
        ? t("studio.dialogueOcr.translate.needsLocale", "대상 언어를 먼저 골라 주세요. OCR 가져오기를 끄면 나오는 번역 화면에서 고를 수 있어요.")
        : canRun
          ? ""
          : t("studio.dialogueOcr.translate.unavailable", "문서가 잠겨 있는 동안에는 번역을 시작할 수 없어요.");

  return (
    <div className={CARD_CLASS}>
      <button
        type="button"
        aria-disabled={!canRun}
        aria-describedby={noticeId}
        onClick={() => {
          if (canRun) device.onTranslate();
        }}
        className={cx(PRIMARY_BUTTON_CLASS, "w-full")}
      >
        {translate.busy ? <Loader2 size={13} className={SPINNER_CLASS} aria-hidden /> : <Globe2 size={13} aria-hidden />}
        {t("studio.dialogueOcr.translate.run", { locale: targetName }, "무료 AI로 번역하기 ({locale})")}
      </button>
      <p role="status" aria-live="polite" aria-atomic="true" className={cx("text-[0.7rem] leading-relaxed text-fg-2", !status && "sr-only")}>
        {status}
      </p>
      {translate.error ? (
        <AiRecoveryNotice message={translate.error} onRetry={canRun ? device.onTranslate : undefined} compact />
      ) : null}
      <p id={noticeId} className={NOTE_CLASS}>
        {t("studio.dialogueOcr.translate.notice", "번역할 때는 그림이 아니라 읽은 글자만 ToonStudio 서버의 텍스트 AI로 보내요. 로그인이 필요하고, 내 텍스트 키가 있으면 AI 설정의 순서를 따라요.")}
      </p>
    </div>
  );
}

export interface StudioDialogueOcrDeviceImportOptionsProps {
  readonly device: StudioDialogueOcrDeviceState;
}

/**
 * 초안 목록 뒤의 반영 설정. 지울 기기 초안이 있으면 권리 확인(이번에 지울 그림 목록으로 설명)·원본 백업(지운 그림의
 * 문서 크기 안내로 설명)을, 넣을 언어와 다른 언어로 번역돼 이번에 넣지 않는 승인 초안이 있으면 그 수를 보인다.
 * 보일 것이 없으면 그리지 않는다.
 */
export function StudioDialogueOcrDeviceImportOptions({ device }: StudioDialogueOcrDeviceImportOptionsProps) {
  const t = useT();
  const format = useStudioDialogueOcrFormat();
  const baseId = useId();
  const imagesId = `${baseId}-images`;
  const sizeId = `${baseId}-size`;
  const { importer, candidates } = device;
  const erasing = importer.eraseCount > 0;
  if (!erasing && importer.otherLocales.length === 0) return null;
  const activePageId = candidates[0]?.pageId ?? null;
  const imageList = importer.eraseImages
    .map((image) => imageLabel(t, format, image, activePageId))
    .filter((label): label is string => label !== null)
    .join(", ");

  return (
    <div className="space-y-0.5 rounded-lg border border-line bg-card px-1.5 py-1.5">
      {erasing ? (
        <>
          <label className={CHECK_ROW_CLASS}>
            <input
              type="checkbox"
              checked={device.rightsConfirmed}
              aria-describedby={imagesId}
              onChange={(event) => device.onRightsConfirmedChange(event.target.checked)}
              className={CHECKBOX_CLASS}
            />
            <span>{t("studio.dialogueOcr.rights.label", "이번에 지울 그림은 내 작품이거나 권리자에게 허락받았어요. 글자를 지우고 번역문을 넣을 권리가 있어요.")}</span>
          </label>
          <p id={imagesId} className={cx(NOTE_CLASS, "pr-1 pl-7")}>
            {t("studio.dialogueOcr.rights.images", { count: format.integer(importer.eraseImages.length), images: imageList }, "지울 그림 {count}장: {images}")}
          </p>
          <label className={CHECK_ROW_CLASS}>
            <input
              type="checkbox"
              checked={device.keepBackup}
              aria-describedby={sizeId}
              onChange={(event) => device.onKeepBackupChange(event.target.checked)}
              className={CHECKBOX_CLASS}
            />
            <span>{t("studio.dialogueOcr.backup.label", "원본 그림을 숨긴 레이어로 남기기")}</span>
          </label>
          <p id={sizeId} className={cx(NOTE_CLASS, "pr-1 pl-7")}>
            {t("studio.dialogueOcr.backup.size", "지운 그림은 PNG로 저장돼 JPEG 원본보다 몇 배 커질 수 있어요. 백업을 남기면 원본 크기만큼 더 늘어요.")}
          </p>
        </>
      ) : null}
      <p className={cx(NOTE_CLASS, "px-1 pt-1")}>
        {t("studio.dialogueOcr.import.target", { locale: format.localeName(importer.locale, importer.localeLabel) }, "번역문을 넣을 언어: {locale}")}
      </p>
      {importer.otherLocales.map((entry) => (
        <p key={entry.locale} className="px-1 text-[0.7rem] leading-relaxed text-warn">
          {t("studio.dialogueOcr.import.otherLocales", { count: format.integer(entry.count), locale: format.localeName(entry.locale, entry.localeLabel) }, "승인 초안 {count}개는 {locale} 번역이라 이번에는 넣지 않아요. 넣으려면 번역 화면에서 대상 언어를 바꿔 주세요.")}
        </p>
      ))}
    </div>
  );
}

export interface StudioDialogueOcrDeviceImportControlsProps {
  readonly device: StudioDialogueOcrDeviceState;
  /** 반영 버튼 — 패널의 onOcrImportApproved(device.onImport와 같은 함수)를 넘긴다. */
  readonly onImport: () => void;
}

/**
 * 반영 띠: 막는 이유나 지난 반영 결과(aria-live), 바뀌었거나 지워진 그림이면 그 그림의 초안 버리기, 반영 버튼.
 * 지울 기기 초안이 있으면 버튼 문구가 "지우고 넣기"로 바뀐다. 버튼은 importer.blocker가 있으면 aria-disabled로 막혀
 * (승인 수가 아니다) 누른 뒤에도 초점이 남고, 지우는 동안에는 진행 문구를 알린다.
 */
export function StudioDialogueOcrDeviceImportControls({ device, onImport }: StudioDialogueOcrDeviceImportControlsProps) {
  const t = useT();
  const format = useStudioDialogueOcrFormat();
  const messageId = useId();
  const importRef = useRef<HTMLButtonElement>(null);
  const { importer, candidates } = device;
  const { notice, blocker } = importer;
  const context: IssueContext = {
    format,
    activePageId: candidates[0]?.pageId ?? null,
    targetName: format.localeName(importer.locale, importer.localeLabel),
  };
  const blockerText = blocker ? importIssueText(t, context, blocker, false) : "";
  const noticeText =
    notice === null
      ? ""
      : notice.reason === "done"
        ? t("studio.dialogueOcr.import.done", { count: format.integer(notice.imported) }, "{count}개를 넣었어요. 되돌리기 한 번으로 모두 되돌릴 수 있어요.")
        : importIssueText(t, context, notice, true);
  const busyText = importer.busy ? t("studio.dialogueOcr.import.busy", "지우고 넣는 중…") : "";
  const message = busyText || blockerText || noticeText;
  const done = !busyText && !blockerText && notice?.reason === "done";
  // 막는 이유가 보이면 그 이유로, 없으면 지난 반영 결과로 버릴 그림을 정한다(반영 중에는 버리지 않는다).
  const discardTarget = importer.busy ? null : blockerText ? discardTargetOf(blocker) : discardTargetOf(notice?.reason === "done" ? null : notice);
  const count = format.integer(importer.approvedCount);
  const label = importer.busy
    ? t("studio.dialogueOcr.import.busy", "지우고 넣는 중…")
    : importer.eraseCount > 0
      ? t("studio.dialogueOcr.import.erase", { count }, "승인된 {count}개: 원래 글자를 지우고 번역문 넣기")
      : t("studio.dialogueOcr.action.import", { count }, "승인된 {count}개 캔버스에 말풍선으로 넣기");

  return (
    <div className="space-y-1.5">
      <p
        id={messageId}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={cx("text-[0.7rem] leading-relaxed", busyText ? "text-fg-2" : done ? "text-good" : "text-warn", !message && "sr-only")}
      >
        {message}
      </p>
      {discardTarget !== null ? (
        <button
          type="button"
          aria-describedby={messageId}
          onClick={() => {
            device.onDiscardSource(discardTarget);
            // 이 버튼은 버린 뒤 사라지므로 초점을 반영 버튼으로 옮긴다.
            importRef.current?.focus();
          }}
          className={cx(SECONDARY_BUTTON_CLASS, "w-full")}
        >
          <Trash2 size={13} aria-hidden />
          {t("studio.dialogueOcr.import.discard", "이 그림의 초안 버리기")}
        </button>
      ) : null}
      <button
        ref={importRef}
        type="button"
        aria-disabled={blocker !== null}
        aria-describedby={message ? messageId : undefined}
        onClick={() => {
          if (blocker === null) onImport();
        }}
        className={cx(PRIMARY_BUTTON_CLASS, "w-full")}
      >
        {importer.busy ? (
          <Loader2 size={13} className={SPINNER_CLASS} aria-hidden />
        ) : importer.eraseCount > 0 ? (
          <Eraser size={13} aria-hidden />
        ) : (
          <Import size={13} aria-hidden />
        )}
        {label}
      </button>
    </div>
  );
}
