/**
 * 파괴적 명령 카탈로그 — creator 도메인의 네이티브 `confirm()` 전부를 대체하는 요청 기술.
 *
 * 각 항목의 `reversibility` 는 실측 판단이다(ux-audit-v5 §2.12 후속 조사).
 * 판정 기준은 **문서 히스토리(⌘Z)에 실제로 들어가는가** 하나다.
 *  - `undoable` — `commit`/`commitPages`/`updateActivePage`/`patchEl` 을 지나 `pagesHistory`
 *    에 스냅샷이 쌓이는 명령. 페이지·요소·페이지 사이드카(animTimeline 등)가 여기 속한다.
 *    캐릭터 바이블·작가의 방도 `pagesHistory` 스냅샷에는 안 들어가지만, 통합 실행취소
 *    저널(`studio-history-journal`)이 편집 전 문서를 들고 있어 ⌘Z 로 돌아온다.
 *  - `irreversible` — 히스토리도 저널도 지나지 않는 명령. 서버 삭제(작품·시리즈·공유 포즈),
 *    브라우저 저장소 레코드 삭제(복구 지점·커스텀 포즈·포즈 소재), 그리고 자체 저장소를 쓰는
 *    사이드카(프로덕션 바이블·약속/회수 원장) — 이 사실을 preview 에 명시한다.
 *  - `document-untouched` — 그림 문서를 아예 건드리지 않는 명령(내보내기 분할 선택, 공유 동의,
 *    기기 포즈 라이브러리 가져오기). 되돌림을 약속하지도, 영구 소실을 경고하지도 않는다.
 *
 * 되돌림 범위가 문서 일부에 그치는 경우(`checkpointRestore`)는 `undoNote` 로 한계를 명시한다 —
 * "되돌릴 수 있다"는 말만 하고 일부가 안 돌아오면 숨은 실패다.
 *
 * 문구는 `destructive-command-i18n.ts` 한 곳에 두 언어로 있고, 요청을 만드는 순간의 언어로 읽는다. 호출부는 값만 넘긴다.
 */

import { exportScaleLabel } from "../export/export-scale-label";
import { destructiveCommandText as text } from "./destructive-command-i18n";
import type { StudioDestructiveActionRequest } from "./destructive-action-preview";
import type { StudioVrmRenderedPoseUseContextInput } from "../vrm/studio-vrm-license-product-gate";

export { destructiveCommandText } from "./destructive-command-i18n";

/* ------------------------------------------------------------------ */
/* Wave E 잔여 — 패널·페이지·라이브러리 명령                             */
/* ------------------------------------------------------------------ */

/**
 * ⑪ 페이지 1개 삭제(페이지 목록·스토리보드 격자 공용) — `deletePage` 가 `commitPages` 를
 * 지나므로 ⌘Z 로 되돌아온다.
 */
export function studioDeletePageRequest(input: {
  readonly pageNumber: number;
  readonly elementCount?: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.page.delete",
    title: text("pageDelete.title", { number: input.pageNumber }),
    losses: [
      {
        label: text("pageDelete.loss", { number: input.pageNumber }),
        ...(typeof input.elementCount === "number"
          ? { note: text("pageDelete.note", { count: input.elementCount }) }
          : {}),
      },
    ],
    reversibility: "undoable",
  };
}

/** 페이지 내용 비우기 — 페이지는 남고 요소만 사라진다. `clearPageFor` 가 커밋을 지나 ⌘Z 가능. */
export function studioClearPageRequest(input: {
  readonly pageNumber: number;
  readonly elementCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.page.clear",
    title: text("pageClear.title", { number: input.pageNumber }),
    losses: [
      {
        label: text("pageClear.loss", { number: input.pageNumber }),
        count: input.elementCount,
        note: text("pageClear.note"),
      },
    ],
    reversibility: "undoable",
    confirmLabel: text("pageClear.confirm"),
  };
}

/**
 * ⑫ 선택한 페이지 일괄 삭제 — `deletePagesBulk` 가 `commitPages` 를 지난다.
 * 전부 선택하면 첫 페이지가 보존되므로(`pages.ts`), 그 경우 남는 페이지를 명시한다.
 */
export function studioDeletePagesBulkRequest(
  pageCount: number,
  keptPageNumber?: number,
): StudioDestructiveActionRequest {
  const keepsOne = typeof keptPageNumber === "number" && pageCount > 1;
  return {
    id: "studio.page.delete-bulk",
    title: text("pagesDelete.title"),
    losses: [
      {
        label: text("pagesDelete.loss"),
        count: keepsOne ? pageCount - 1 : pageCount,
        note: keepsOne
          ? text("pagesDelete.noteKept", { number: keptPageNumber })
          : text("pagesDelete.note"),
      },
    ],
    reversibility: "undoable",
  };
}

/**
 * ⑬ 서버 원고 다시 불러오기(로컬 미저장 변경 폐기) — **되돌릴 수 없다.**
 * 재수화는 히스토리 커밋이 아니라 문서 전체 교체이므로 ⌘Z 로 돌아오지 않는다.
 */
export function studioDiscardLocalChangesRequest(): StudioDestructiveActionRequest {
  return {
    id: "studio.work.discard-local-changes",
    title: text("discardLocal.title"),
    losses: [
      {
        label: text("discardLocal.loss"),
        note: text("discardLocal.note"),
      },
    ],
    gains: [text("discardLocal.gain")],
    reversibility: "irreversible",
    // 삭제가 아니라 폐기라 기본 라벨("영구 삭제")이 사실과 어긋난다.
    confirmLabel: text("discardLocal.confirm"),
  };
}

/**
 * SQLite 권위를 읽지 못한 데생 인형 패널 닫기. 현재 탭의 포즈·체형은 문서 히스토리나
 * durable repository에 들어가지 않았으므로 닫는 즉시 복구할 수 없다.
 */
export function studioDiscardUnpersistedMannequinStateRequest(): StudioDestructiveActionRequest {
  return {
    id: "studio.mannequin.discard-unpersisted-state",
    title: text("mannequin.title"),
    losses: [
      {
        label: text("mannequin.loss"),
        note: text("mannequin.note"),
      },
    ],
    gains: [text("mannequin.gain")],
    reversibility: "irreversible",
    confirmLabel: text("mannequin.confirm"),
  };
}

/** ⑭ 레이어 타임라인 트랙 삭제 — `updateActivePage` 경유, ⌘Z 가능. */
export function studioRemoveTimelineTrackRequest(
  layerLabel: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.timeline.remove-track",
    title: text("track.title", { name: layerLabel }),
    losses: [
      {
        label: text("track.loss", { name: layerLabel }),
        note: text("track.note"),
      },
    ],
    reversibility: "undoable",
  };
}

/** ⑮ 프레임 애니메이션 해제 — `patchEl` 경유, ⌘Z 가능. */
export function studioRemoveFrameAnimationRequest(
  frameCount?: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.frame-animation.remove",
    title: text("frames.title"),
    losses: [
      {
        label: text("frames.loss"),
        ...(typeof frameCount === "number" ? { count: frameCount } : {}),
        note: text("frames.note"),
      },
    ],
    gains: [text("frames.gain")],
    reversibility: "undoable",
  };
}

/**
 * 아직 히스토리 밖인 문서 사이드카(프로덕션 바이블·약속/회수 원장)의 공통 요청.
 * 이 둘은 자체 저장소를 쓰고 통합 실행취소 저널을 지나지 않아 ⌘Z 로 돌아오지 않는다.
 */
function sidecarDeleteRequest(input: {
  readonly id: string;
  readonly title: string;
  readonly lossLabel: string;
  readonly note: string;
}): StudioDestructiveActionRequest {
  return {
    id: input.id,
    title: input.title,
    losses: [{ label: input.lossLabel, note: input.note }],
    reversibility: "irreversible",
  };
}

/**
 * 통합 실행취소 저널(`studio-history-journal`)을 지나는 사이드카(캐릭터 바이블·작가의 방)의
 * 공통 요청. `pagesHistory` 스냅샷에는 안 들어가지만 저널이 이전 문서를 들고 있어 ⌘Z 로 돌아온다.
 */
function journaledSidecarDeleteRequest(input: {
  readonly id: string;
  readonly title: string;
  readonly lossLabel: string;
  readonly note?: string;
}): StudioDestructiveActionRequest {
  return {
    id: input.id,
    title: input.title,
    losses: [{ label: input.lossLabel, ...(input.note ? { note: input.note } : {}) }],
    reversibility: "undoable",
  };
}

/** ⑯ 캐릭터 설정 삭제 — 캐릭터 바이블은 통합 저널을 지나므로 ⌘Z 로 돌아온다. */
export function studioDeleteCharacterBibleEntryRequest(
  characterLabel: string,
): StudioDestructiveActionRequest {
  return journaledSidecarDeleteRequest({
    id: "studio.character-bible.delete-entry",
    title: text("character.title", { name: characterLabel }),
    lossLabel: text("character.loss", { name: characterLabel }),
  });
}

/** ⑰ 작가의 방 항목 삭제 — 저널로 ⌘Z 가능. 다만 연결된 참조는 자동 정리되지 않는다. */
export function studioDeleteWriterRoomItemRequest(
  itemLabel: string,
): StudioDestructiveActionRequest {
  return journaledSidecarDeleteRequest({
    id: "studio.writer-room.delete-item",
    title: text("item.title", { name: itemLabel }),
    lossLabel: itemLabel,
    note: text("writerItem.note"),
  });
}

/** ⑱ 프로덕션 바이블 항목 삭제 — 히스토리 밖. 장면의 내부 참조가 함께 정리된다. */
export function studioDeleteProductionBibleEntryRequest(
  entryLabel: string,
): StudioDestructiveActionRequest {
  return sidecarDeleteRequest({
    id: "studio.production-bible.delete-entry",
    title: text("item.title", { name: entryLabel }),
    lossLabel: text("bible.loss", { name: entryLabel }),
    note: text("bible.note"),
  });
}

/** ⑲ 약속/회수 원장 항목 삭제 — 히스토리 밖. 연결된 단서가 함께 사라진다. */
export function studioDeletePromisePayoffEntryRequest(
  entryLabel: string,
): StudioDestructiveActionRequest {
  return sidecarDeleteRequest({
    id: "studio.promise-payoff.delete-entry",
    title: text("promise.title", { name: entryLabel }),
    lossLabel: text("promise.loss", { name: entryLabel }),
    note: text("promise.note"),
  });
}

/** ⑳ 포즈 소재 삭제(이 기기) — 브라우저 저장소 레코드 삭제, 되돌릴 수 없다. */
export function studioDeletePoseMaterialRequest(
  materialName: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.pose-material.delete",
    title: text("material.title", { name: materialName }),
    losses: [
      {
        label: text("material.loss", { name: materialName }),
        note: text("material.note"),
      },
    ],
    reversibility: "irreversible",
  };
}

/** ㉑ 커스텀 포즈 삭제 — 브라우저 저장소 레코드 삭제, 되돌릴 수 없다. */
export function studioDeleteCustomPoseRequest(
  poseLabel?: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.vrm-pose.delete-custom",
    title: poseLabel ? text("pose.titleNamed", { name: poseLabel }) : text("pose.title"),
    losses: [
      {
        label: poseLabel
          ? text("pose.lossNamed", { name: poseLabel })
          : text("pose.loss"),
      },
    ],
    reversibility: "irreversible",
  };
}

/** ㉒ 공유 포즈 삭제(서버) — 다른 사용자에게서도 사라진다. 되돌릴 수 없다. */
export function studioDeleteSharedPoseRequest(
  poseName: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.vrm-pose.delete-shared",
    title: text("sharedPose.title", { name: poseName }),
    losses: [
      {
        label: text("sharedPose.loss", { name: poseName }),
        note: text("sharedPose.note"),
      },
    ],
    reversibility: "irreversible",
  };
}

/**
 * ㉓ 포즈 파일 가져오기 — 문서를 건드리지 않고 이 기기의 포즈 목록에만 추가한다.
 * 사라지는 것이 없으므로 손실 목록 대신 `intro` 로 무슨 일이 일어나는지 말한다.
 */
export function studioImportPosesRequest(
  poseCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.vrm-pose.import",
    title: text("import.title"),
    intro: text("import.intro"),
    losses: [],
    gains: [text("import.gain", { count: poseCount })],
    reversibility: "document-untouched",
    confirmLabel: text("import.confirm", { count: poseCount }),
  };
}

/** 계약이 주는 사용권 이름 가운데 번역이 필요한 것. 나머지(CC)는 어느 언어에서나 같다. */
const STANDARD_LICENSE_LABEL = "ToonStudio 표준 사용권";

/** ㉔ 포즈 공유 권한 확인 — 파괴가 아니라 게시 전 동의 게이트다. */
function boundedStudioShareConsentText(value: string, maxCharacters: number): string {
  const plain = value
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return Array.from(plain).slice(0, maxCharacters).join("");
}

export type StudioVrmPoseShareUseContextDisclosure = Omit<
  StudioVrmRenderedPoseUseContextInput,
  "confirmedByUser"
>;

function studioVrmPoseShareActorStatement(
  basis: StudioVrmPoseShareUseContextDisclosure["avatarPermissionBasis"],
): string {
  if (basis === "author") return text("actor.author");
  if (basis === "separately-licensed-person") {
    return text("actor.licensed");
  }
  if (basis === "other") {
    return text("actor.other");
  }
  return text("actor.unknown");
}

function studioVrmPoseSharePublisherStatement(
  publisherKind: StudioVrmPoseShareUseContextDisclosure["publisherKind"],
): string {
  if (publisherKind === "corporation") {
    return text("publisher.corporation");
  }
  if (publisherKind === "individual") return text("publisher.individual");
  return text("publisher.unknown");
}

function studioVrmPoseShareContentStatement(
  label: string,
  value: StudioVrmPoseShareUseContextDisclosure["excessivelyViolent"],
): string {
  const classification = value === "absent"
    ? text("content.absent")
    : value === "present"
      ? text("content.present")
      : text("content.unknown");
  return `${label}: ${classification}`;
}

function studioVrmPoseShareAlikeStatement(
  shareAlike: StudioVrmPoseShareUseContextDisclosure["shareAlike"],
): string {
  if (shareAlike === "satisfied") {
    return text("alike.satisfied");
  }
  if (shareAlike === "not-satisfied") {
    return text("alike.notSatisfied");
  }
  return text("alike.unknown");
}

/** 공유 플래너의 정확한 크레딧·사용 맥락을 확인한 뒤만 typed receipt를 만든다. */
export function studioVrmPoseShareUseContextConsentRequest(
  input: StudioVrmPoseShareUseContextDisclosure,
): StudioDestructiveActionRequest {
  const attributionText = boundedStudioShareConsentText(input.confirmedAttributionText, 160);
  const attributionStatement = attributionText
    ? text("use.credit", { credit: attributionText })
    : text("use.noCredit");
  const modifiedModelStatement = input.containsModifiedModel
    ? text("use.modified")
    : text("use.unmodified");
  const contentStatement = [
    studioVrmPoseShareContentStatement(text("content.violent"), input.excessivelyViolent),
    studioVrmPoseShareContentStatement(text("content.sexual"), input.excessivelySexual),
    studioVrmPoseShareContentStatement(text("content.political"), input.politicalOrReligious),
    studioVrmPoseShareContentStatement(text("content.hate"), input.antisocialOrHate),
  ].join(", ");
  return {
    id: "studio.vrm-pose.share-use-context",
    title: text("use.title"),
    intro:
      `${studioVrmPoseShareActorStatement(input.avatarPermissionBasis)} `
      + `${studioVrmPoseSharePublisherStatement(input.publisherKind)} `
      + `${modifiedModelStatement} ${text("use.content", { content: contentStatement })} `
      + `${studioVrmPoseShareAlikeStatement(input.shareAlike)} ${attributionStatement}`,
    losses: [],
    gains: [text("use.gain")],
    reversibility: "document-untouched",
    undoNote: text("use.note"),
    confirmLabel: text("use.confirm"),
  };
}

export function studioSharePoseConsentRequest(
  input: Readonly<{
    poseTitle: string;
    licenseLabel: string;
    attributionText: string;
  }>,
): StudioDestructiveActionRequest {
  const poseTitle = boundedStudioShareConsentText(input.poseTitle, 30);
  const licenseLabel = boundedStudioShareConsentText(
    input.licenseLabel === STANDARD_LICENSE_LABEL ? text("standardLicense") : input.licenseLabel,
    80,
  );
  const attributionText = boundedStudioShareConsentText(input.attributionText, 160);
  const attributionStatement = attributionText
    ? text("share.credit", { credit: attributionText })
    : text("share.noCredit");
  return {
    id: "studio.vrm-pose.share-consent",
    title: text("share.title", { name: poseTitle }),
    intro:
      `${text("share.reviewed", { license: licenseLabel })} `
      + `${attributionStatement} `
      + text("share.rights"),
    losses: [],
    gains: [text("share.gain")],
    reversibility: "document-untouched",
    undoNote: text("share.note"),
    confirmLabel: text("share.confirm"),
  };
}

/**
 * ㉕ 내보내기 분할 선택 — 취소가 "아무 일도 안 함"이 아니라 **두 번째 저장 방식**이다.
 * 그래서 두 버튼 라벨을 모두 채운다. 예전 네이티브 confirm 은 "확인/취소"만 보여줘서
 * 취소가 무엇을 하는지 본문을 읽어야만 알 수 있었다.
 */
export function studioExportSplitChoiceRequest(input: {
  readonly scale: number;
  readonly maxCanvasDimLabel: string;
  readonly partCount: number;
  readonly fittingScale: number;
}): StudioDestructiveActionRequest & { readonly dismissLabel: string } {
  return {
    id: "studio.export.split-choice",
    title: text("split.title"),
    intro:
      text("split.intro", { scale: exportScaleLabel(input.scale), limit: input.maxCanvasDimLabel }),
    losses: [],
    gains: [
      text("split.parts", { scale: exportScaleLabel(input.scale), count: input.partCount }),
      text("split.single", { scale: input.fittingScale }),
    ],
    reversibility: "document-untouched",
    confirmLabel: text("split.confirm", { count: input.partCount }),
    cancelLabel: text("split.cancel", { scale: input.fittingScale }),
    dismissLabel: text("split.dismiss"),
  };
}

/** ㉖ 분할 외에 방법이 없는 내보내기 — 취소는 저장 중단이다. */
export function studioExportSplitRequiredRequest(input: {
  readonly scale: number;
  readonly partCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.export.split-required",
    title: text("mustSplit.title"),
    intro:
      text("mustSplit.intro", { scale: exportScaleLabel(input.scale), count: input.partCount }),
    losses: [],
    reversibility: "document-untouched",
    confirmLabel: text("mustSplit.confirm", { count: input.partCount }),
    cancelLabel: text("mustSplit.cancel"),
  };
}

/** ㉗ 시리즈 삭제(서버) — 되돌릴 수 없다. 회차 작품은 삭제되지 않는다. */
export function studioDeleteSeriesRequest(
  seriesTitle: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.series.delete",
    title: text("series.title", { name: seriesTitle }),
    losses: [
      {
        label: text("series.loss", { name: seriesTitle }),
        note: text("series.note"),
      },
    ],
    reversibility: "irreversible",
  };
}

/** ㉘ 창작물 삭제(서버) — 되돌릴 수 없다. */
export function studioDeleteWorkRequest(
  workTitle: string,
): StudioDestructiveActionRequest {
  return {
    id: "studio.work.delete",
    title: text("work.title", { name: workTitle }),
    losses: [
      {
        label: text("work.loss", { name: workTitle }),
      },
    ],
    reversibility: "irreversible",
  };
}

/**
 * ㉙ 앱 설정 전체 초기화 — 그림 문서는 유지되지만, 기기별 단축키·입력·도구막대·격자
 * 개인화는 즉시 기본값으로 덮어써지고 문서 히스토리로 되돌릴 수 없다.
 */
export function studioResetApplicationSettingsRequest(): StudioDestructiveActionRequest {
  return {
    id: "studio.settings.reset-all",
    title: text("settings.title"),
    losses: [
      {
        label: text("settings.loss"),
        note: text("settings.note"),
      },
    ],
    gains: [text("settings.gain")],
    reversibility: "irreversible",
    confirmLabel: text("settings.confirm"),
  };
}
