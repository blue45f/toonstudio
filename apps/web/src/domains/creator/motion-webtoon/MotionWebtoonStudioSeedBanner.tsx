import { Import } from "lucide-react";
import type { JSX } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

import type { PendingMotionTimelineSeedPayload } from "../editorial-remix/storyboard/motion-timeline-bridge";

export interface MotionWebtoonStudioSeedBannerProps {
  readonly pendingMotionSeed: PendingMotionTimelineSeedPayload | null;
  readonly studioImportTitle: string;
  readonly studioImportJson: string;
  readonly studioImportError: string | null;
  readonly studioImportNotice: string | null;
  readonly onChangeTitle: (next: string) => void;
  readonly onChangeJson: (next: string) => void;
  readonly onImportPendingSeed: () => void;
  readonly onImportStudioJson: () => void;
}

export function MotionWebtoonStudioSeedBanner({
  pendingMotionSeed,
  studioImportTitle,
  studioImportJson,
  studioImportError,
  studioImportNotice,
  onChangeTitle,
  onChangeJson,
  onImportPendingSeed,
  onImportStudioJson,
}: MotionWebtoonStudioSeedBannerProps): JSX.Element {
  return (
    <>
      {studioImportNotice ? (
        <p className="mw-ai-notice" role="status">
          {studioImportNotice}
        </p>
      ) : null}

      {pendingMotionSeed ? (
        <section
          role="status"
          aria-live="polite"
          data-testid="motion-webtoon-storyboard-seed-banner"
          className="mw-panel flex flex-wrap items-center justify-between gap-2 [word-break:keep-all]"
        >
          <div className="flex flex-col gap-1 text-xs text-fg">
            <p>
              <strong>{pendingMotionSeed.sourceTitleKo}</strong> · {pendingMotionSeed.lensIndexTag}{" "}
              {pendingMotionSeed.lensAngleKo} ({pendingMotionSeed.episode.cuts.length}컷 · 총{" "}
              {pendingMotionSeed.totalDurationSeconds}초 · SRT 자막 준비됨)
            </p>
            {pendingMotionSeed.transitionBridgeCount > 0 || pendingMotionSeed.sfxCueCount > 0 ? (
              <p
                data-testid="motion-webtoon-seed-bridge-meta"
                className="font-mono text-xs tabular-nums text-fg-2"
              >
                전환 브리지 {pendingMotionSeed.transitionBridgeCount}건 · 효과음 큐{" "}
                {pendingMotionSeed.sfxCueCount}건 · BGM 덕킹 엔벨로프 포함
              </p>
            ) : null}
          </div>
          <button
            type="button"
            data-testid="motion-webtoon-import-5lens-seed-btn"
            className="mw-btn mw-btn-primary min-h-11!"
            onClick={onImportPendingSeed}
          >
            스튜디오 5-Lens 콘티 패킷 바로 불러오기
          </button>
        </section>
      ) : null}

      <SiteDisclosure title="스튜디오 컷 가져오기" icon={Import} className="mw-fold">
        <p className="mw-panel-desc">
          스튜디오 컷 목록을 JSON 배열([{`{"id, imageUrl, altKo, dialogues: [{text}]}`}] 형태)로
          붙여넣으면 모션 회차로 변환해요. 이미지 주소가 없는 컷이 있으면 전체
          가져오기가 중단돼요.
        </p>
        <label className="mw-field">
          <span>회차 제목</span>
          <input
            value={studioImportTitle}
            onChange={(event) => onChangeTitle(event.target.value)}
            placeholder="스튜디오에서 가져온 회차"
          />
        </label>
        <label className="mw-field">
          <span>스튜디오 컷 JSON</span>
          <textarea
            value={studioImportJson}
            onChange={(event) => onChangeJson(event.target.value)}
            placeholder='[{"imageUrl": "https://…", "altKo": "컷 1", "dialogues": [{"text": "대사"}]}]'
            rows={5}
          />
        </label>
        {studioImportError ? (
          <p className="mw-field-error" role="alert">
            {studioImportError}
          </p>
        ) : null}
        <button
          type="button"
          className="mw-btn mw-btn-primary min-h-11!"
          onClick={onImportStudioJson}
          disabled={!studioImportJson.trim()}
        >
          컷 가져오기
        </button>
      </SiteDisclosure>
    </>
  );
}
