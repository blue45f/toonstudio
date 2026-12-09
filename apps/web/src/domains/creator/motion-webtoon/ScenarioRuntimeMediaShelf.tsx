import type { JSX } from "react";

export interface ScenarioRuntimeVideoItem {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly bytes: number;
  readonly contentType: string;
}

interface ScenarioRuntimeMediaShelfProps {
  readonly busy: string | null;
  readonly receiptPromptId: string | null;
  readonly hasReceipt: boolean;
  readonly error: string;
  readonly message: string;
  readonly textResult: string;
  readonly images: Readonly<Record<string, string>>;
  readonly videos: readonly ScenarioRuntimeVideoItem[];
  readonly onCancel: () => void;
  readonly onDismissReceipt: () => void;
  readonly onDismissImage: (cutId: string) => void;
  readonly onDismissVideo: (video: ScenarioRuntimeVideoItem) => void;
  readonly onSendImageToLayeredStage?: (
    cutId: string,
    dataUrl: string,
    targetStage: "lineart" | "coloring"
  ) => void;
}

const BUTTON =
  "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function ScenarioRuntimeMediaShelf(
  props: ScenarioRuntimeMediaShelfProps
): JSX.Element {
  return (
    <>
      {props.busy ? (
        <button type="button" className={BUTTON} onClick={props.onCancel}>
          {props.busy} · 요청 취소
        </button>
      ) : null}
      {props.hasReceipt ? (
        <div className="rounded-xl bg-panel p-3 text-xs">
          <p>
            {props.receiptPromptId
              ? `작업 ${props.receiptPromptId}를 보관했어요. ComfyUI 버튼으로 같은 작업을 다시 조회할 수 있어요.`
              : "제출 결과가 확정되지 않았어요. 중복 생성을 막기 위해 재제출을 보류했어요."}
          </p>
          {!props.busy ? (
            <button
              type="button"
              className={BUTTON}
              onClick={props.onDismissReceipt}
            >
              서버 대기열을 확인했고 이 영수증 닫기
            </button>
          ) : null}
        </div>
      ) : null}
      {props.error ? (
        <p role="alert" className="rounded-xl bg-bad/15 p-3 text-xs text-bad">
          {props.error}
        </p>
      ) : null}
      {props.message ? (
        <p role="status" className="rounded-xl bg-panel p-3 text-xs text-fg-2">
          {props.message}
        </p>
      ) : null}
      {props.textResult ? (
        <label className="grid gap-1 text-xs">
          생성된 본문 보관
          <textarea
            readOnly
            value={props.textResult}
            rows={5}
            className="w-full rounded-xl border border-line bg-card p-3 text-fg"
          />
        </label>
      ) : null}
      {Object.entries(props.images).length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(props.images).map(([cutId, url]) => (
            <figure key={cutId} className="min-w-0 rounded-xl bg-panel p-3">
              <img
                src={url}
                alt={`${cutId} 실제 생성 콘티`}
                className="max-h-60 w-full rounded-lg object-contain"
              />
              <figcaption className="mt-2 flex flex-wrap items-center gap-2">
                <a
                  href={url}
                  download={`${cutId}-conti.${
                    url.startsWith("data:image/jpeg;")
                      ? "jpg"
                      : url.startsWith("data:image/webp;")
                      ? "webp"
                      : "png"
                  }`}
                  className="inline-flex min-h-11 items-center text-xs font-semibold text-accent"
                >
                  이미지 다운로드
                </a>
                {props.onSendImageToLayeredStage ? (
                  <>
                    <button
                      type="button"
                      data-testid={`shelf-send-to-lineart-${cutId}`}
                      className={BUTTON}
                      onClick={() =>
                        props.onSendImageToLayeredStage?.(cutId, url, "lineart")
                      }
                    >
                      2D 02 선화로 역전송
                    </button>
                    <button
                      type="button"
                      data-testid={`shelf-send-to-coloring-${cutId}`}
                      className={BUTTON}
                      onClick={() =>
                        props.onSendImageToLayeredStage?.(
                          cutId,
                          url,
                          "coloring"
                        )
                      }
                    >
                      2D 03 채색으로 역전송
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => props.onDismissImage(cutId)}
                >
                  다운로드한 결과 닫기
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {props.videos.map((video) => (
        <div key={video.id} className="rounded-xl bg-panel p-3">
          <p className="mb-2 text-xs font-semibold">{video.title}</p>
          <video
            src={video.url}
            muted
            controls
            playsInline
            preload="metadata"
            aria-label={`${video.title} 생성 영상`}
            className="max-h-80 w-full rounded-lg"
          />
          <a
            href={video.url}
            download={`director-shot-${video.id}.${
              video.contentType === "video/webm" ? "webm" : "mp4"
            }`}
            className="inline-flex min-h-11 items-center text-xs font-semibold text-accent"
          >
            영상 다운로드
          </a>
          <button
            type="button"
            className={BUTTON}
            onClick={() => props.onDismissVideo(video)}
          >
            다운로드한 영상 닫기
          </button>
        </div>
      ))}
    </>
  );
}
