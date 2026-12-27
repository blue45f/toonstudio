import { Fragment } from "react";

import { findAttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import { NOTICE_SIZE, NOTICE_TEXT, UNCONFIRMED_TEXT, cx } from "./studio-bg3d-asset-panel-styles";
import {
  STUDIO_BG3D_ASSET_RIGHTS_DISCLAIMER,
  STUDIO_BG3D_ASSET_RIGHTS_PROJECT_SUMMARY_NOTICE,
  describeStudioBg3dAssetRightsBasisNotice,
  describeStudioBg3dAssetRightsRows,
  describeStudioBg3dAssetRightsSummary,
} from "./studio-bg3d-asset-rights-copy";

import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import type { StudioBg3dAssetRightsView } from "./studio-bg3d-asset-rights-view";

/** 카드의 한 줄 권리 요약. 권리를 모르면 경고 색으로 "확인 필요"를 드러내고, 허용처럼 보이는 색은 쓰지 않는다. */
function StudioBg3dAssetRightsSummary({ view, id }: { readonly view: StudioBg3dAssetRightsView; readonly id: string }) {
  const summary = describeStudioBg3dAssetRightsSummary(view);
  return (
    <span
      id={id}
      title={summary}
      className={cx(
        "mt-1 line-clamp-2 block text-xs font-semibold leading-snug",
        view.state.license === "unknown" ? UNCONFIRMED_TEXT : "text-fg-2",
      )}
    >
      {summary}
    </span>
  );
}

/** 이름이 비슷한 배경도 장면 설명과 검증 상태, 권리를 차례로 읽고 구분한다. */
export function StudioBg3dAssetCardSummary({ view, entry, description }: {
  readonly view: StudioBg3dAssetRightsView;
  readonly entry: Pick<Bg3dModelLibraryEntry, "id" | "statusMessage">;
  readonly description?: string;
}) {
  return (
    <>
      <StudioBg3dAssetRightsSummary view={view} id={`bg3d-model-rights-summary-${entry.id}`} />
      <span id={`bg3d-model-status-${entry.id}`} className="mt-1 line-clamp-2 block text-xs leading-snug text-fg-3">
        {description && <span className="sr-only">{description} </span>}
        {entry.statusMessage}
      </span>
    </>
  );
}

interface StudioBg3dAssetRightsDetailsProps {
  readonly view: StudioBg3dAssetRightsView;
  readonly id: string;
  /** 영역 이름을 주는 요소의 id(여는 버튼). */
  readonly labelledBy: string;
}

/** 펼친 카드의 권리 상세. 출처·라이선스·표기 의무·상업 사용 여부를 먼저 보이고 모르는 칸은 모두 '미확인'이다. */
export function StudioBg3dAssetRightsDetails({ view, id, labelledBy }: StudioBg3dAssetRightsDetailsProps) {
  const notice = describeStudioBg3dAssetRightsBasisNotice(view);
  const model = view.origin === "bundled" && view.record ? findAttributedStageModel(view.record.contentHash) : undefined;
  return (
    <div
      id={id}
      role="region"
      aria-labelledby={labelledBy}
      className="border-t border-line/80 bg-panel/45 px-2.5 py-2"
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-xs leading-snug">
        {describeStudioBg3dAssetRightsRows(view).map((row) => (
          <Fragment key={row.key}>
            <dt className="font-bold text-fg-2">{row.label}</dt>
            <dd className="m-0 min-w-0 break-words [overflow-wrap:anywhere]">
              <span className={row.tone === "unconfirmed" ? cx("font-bold", UNCONFIRMED_TEXT) : "font-semibold text-fg"}>
                {row.value}
              </span>
              {/* 제공처와 작성자가 같은 글일 수 있어 글만으로는 키가 겹친다. 줄 안의 순서가 바뀌지 않으므로 순번을 함께 쓴다. */}
              {row.userText.map((text, index) => (
                <span key={`${index}:${text}`} className="mt-0.5 block font-medium text-fg-3">{text}</span>
              ))}
            </dd>
          </Fragment>
        ))}
      </dl>
      {model && view.entryId === model.id && view.record?.byteSize === model.byteSize
        && view.licenseName === model.provenance.license && view.attributionText === model.provenance.attribution ? (
        <div className="mt-1 flex flex-wrap gap-x-4 text-xs font-semibold text-fg">
          <a className="inline-flex min-h-11 items-center underline" href={model.provenance.sourceUrl}
            target="_blank" rel="noopener noreferrer">VARCO 3D 원본</a>
          <a className="inline-flex min-h-11 items-center underline" href={model.provenance.licenseUrl}
            target="_blank" rel="noopener noreferrer">CC BY 4.0 이용 조건</a>
        </div>
      ) : null}
      {notice ? <p className={cx("mt-2 font-semibold", NOTICE_SIZE, UNCONFIRMED_TEXT)}>{notice}</p> : null}
      <p className={cx("mt-2", NOTICE_TEXT)}>
        {STUDIO_BG3D_ASSET_RIGHTS_DISCLAIMER} {STUDIO_BG3D_ASSET_RIGHTS_PROJECT_SUMMARY_NOTICE}
      </p>
    </div>
  );
}
