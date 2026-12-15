import { panelStatusText } from "./studio-panel-primary-status-i18n";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  getStudio2dAssetMetadata,
  isLargeStudio2dAsset,
  studio2dDisplayName,
  studio2dResolutionLabel,
} from "./workspace/studio-2d-asset-quality";
import { studio2dImageSource } from "./workspace/studio-2d-image-source";
import { StudioSurfaceState } from "./workspace/StudioSurfaceState";
import { useStudio2dImageReadiness } from "./workspace/useStudio2dImageReadiness";
import { useStudioModalSheet } from "./workspace/useStudioModalSheet";

import type { Studio2dScene } from "./workspace/studio-2d-asset-quality";

export function Studio2dScenePreview({ scene, disabled, onPick, onClose }: {
  readonly scene: Studio2dScene;
  readonly disabled: boolean;
  readonly onPick: (scene: Studio2dScene) => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.body);
  const [pixelView, setPixelView] = useState(false);
  const metadata = getStudio2dAssetMetadata(scene);
  const title = studio2dDisplayName(scene);
  const { imageRef, imageKey, state, retry } = useStudio2dImageReadiness(studio2dImageSource(scene), metadata);
  const status = state.status;
  const actualPixels = state.pixels;
  const actualSize = actualPixels ? `${actualPixels.width} × ${actualPixels.height}px` : "";
  const mismatch = status === "mismatch";
  const formatLabel = metadata?.mediaType === "image/jpeg" ? "JPEG"
    : metadata?.mediaType === "image/png" ? "PNG"
      : metadata?.mediaType === "image/webp" ? "WebP"
        : scene.imgSrc ? "이미지" : "SVG";
  const retryImage = () => { setPixelView(false); retry(); };

  useStudioModalSheet({ activeKey: scene.id, dialogRef, rootRef, onDismiss: onClose });
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-center justify-center p-3 sm:p-6">
      <button type="button" tabIndex={-1} aria-hidden="true" data-studio-modal-backdrop="true"
        className="absolute inset-0 bg-scrim/75" onClick={onClose} />
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "{v0}-title"), { v0: String(id) })}
        aria-describedby={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "{v0}-description"), { v0: String(id) })} data-studio-shortcut-boundary="true" tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full min-w-0 max-w-5xl flex-col overflow-hidden rounded-2xl border border-line bg-card text-fg shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line p-4">
          <div className="min-w-0">
            <h2 id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "{v0}-title"), { v0: String(id) })} className="text-sm font-bold">{title}</h2>
            <p id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "{v0}-description"), { v0: String(id) })} className="mt-1 text-xs text-fg-3">{studio2dResolutionLabel(scene)} · {formatLabel}</p>
          </div>
          <button type="button" aria-label={translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "배경 미리보기 닫기")} onClick={onClose}
            className="rounded-lg p-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><X size={18} /></button>
        </header>
        <div className="min-h-0 overflow-y-auto p-3 sm:p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-fg-3">{translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "삽입하기 전에 구도, 인물, 문자 모양을 확인하세요.")}</span>
            <button type="button" aria-pressed={pixelView} disabled={status !== "ready"} onClick={() => { setPixelView((value) => !value); if (!pixelView) viewportRef.current?.focus(); }}
              className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">{pixelView ? translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "화면에 맞추기") : translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "원본 픽셀 보기")}</button>
          </div>
          <div ref={viewportRef} role="region" className="max-h-[55dvh] overflow-auto rounded-lg bg-reader-canvas" tabIndex={-1}
            aria-label={translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "배경 원본 이미지 영역")}>
            <img key={imageKey} ref={imageRef} src={studio2dImageSource(scene)} alt={title} decoding="async"
              className={pixelView ? translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "block max-w-none") : translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "en", "mx-auto block max-h-[55dvh] max-w-full object-contain")}
              style={pixelView && actualPixels ? { width: actualPixels.width, height: actualPixels.height } : undefined}
              />
          </div>
          <div className="mt-3 space-y-2 text-xs leading-relaxed">
            {status === "loading" ? <StudioSurfaceState
              state="loading" compact
              visual={{ src: "/brand/atelier-editorial/about-manuscript-start.webp", objectPosition: "center 45%" }}
              title="원본 이미지를 확인하고 있어요"
              description="픽셀 크기와 검수 기록을 맞춰 본 뒤 삽입할 수 있게 준비해요."
            /> : null}
            {status === "error" ? <StudioSurfaceState
              state="error" compact
              visual={{ src: "/brand/atelier-editorial/export-editable.webp", objectPosition: "center 48%" }}
              title={state.reason === "timeout" ? panelStatusText("studio.panelStatus.scenePreview.timeoutTitle", "이미지 연결 시간이 초과됐어요") : panelStatusText("studio.panelStatus.scenePreview.loadFailedTitle", "원본을 불러오지 못했어요")}
              description={state.reason === "timeout" ? panelStatusText("studio.panelStatus.scenePreview.timeoutDescription", "연결 상태를 확인한 뒤 원본을 다시 불러와 주세요.") : panelStatusText("studio.panelStatus.scenePreview.retryKeepsSettings", "원본을 다시 불러오면 현재 미리보기 설정은 그대로 유지돼요.")}
              action={<button type="button" className="rounded-lg border border-current/25 bg-card/80 px-3 py-1.5 text-xs font-semibold text-fg hover:bg-raised" onClick={retryImage}>{panelStatusText("studio.panelStatus.scenePreview.retry", "다시 불러오기")}</button>}
            /> : null}
            {mismatch ? <StudioSurfaceState
              state="blocked" announce="assertive" compact
              visual={{ src: "/brand/atelier-editorial/start-story-planning.webp", objectPosition: "center 46%" }}
              title="원본 정보가 검수 기록과 달라요"
              description={panelStatusText("studio.panelStatus.scenePreview.sizeMismatch", {"actualSize": actualSize}, "실제 이미지 크기({actualSize})가 검수 기록과 달라요. 이 파일은 재검수 전 삽입할 수 없어요.")}
              action={<button type="button" className="rounded-lg border border-current/25 bg-card/80 px-3 py-1.5 text-xs font-semibold text-fg hover:bg-raised" onClick={retryImage}>{panelStatusText("studio.panelStatus.scenePreview.retry", "다시 불러오기")}</button>}
            /> : null}
            {metadata && <p className="text-fg-3">{metadata.environment} · {metadata.timeOfDay} · {metadata.containsPeople ? "인물 포함" : "인물 없는 배경"} · {isLargeStudio2dAsset(metadata) ? "큰 원본" : "소형 컷용 원본"}</p>}
            {metadata?.review.notes.map((note) => <p key={note} className="rounded-lg border border-line bg-raised p-2">{note}</p>)}
            {metadata?.provenance.licenseStatus === "cc0-verified" ? <p className="rounded-lg border border-line bg-raised p-2 text-fg-3">CC0 1.0 · {metadata.provenance.provider ?? "출처 확인 완료"} · 출처를 확인한 소재라 상업적으로 쓰고 고칠 수 있어요.</p>
              : metadata?.provenance.licenseStatus === "first-party-generated" ? <p className="rounded-lg border border-line bg-raised p-2 text-fg-3">Studio 생성 소재 · {metadata.provenance.provider ?? "생성 이력 확인"} · 프롬프트 해시와 생성 기록이 그대로 남아 있어요.</p>
                : scene.imgSrc && <p className="rounded-lg border border-line p-2 text-fg-3">기존 카탈로그 소재 · 이용 권리 기록을 아직 확인하지 않았어요. 상업적으로 쓰거나 소재를 다시 배포하기 전에 출처와 이용 조건을 확인하세요. 추천 표시가 라이선스 승인을 뜻하지는 않아요.</p>}
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line p-4">
          <p className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "지금 고른 패널 범위에 삽입돼요. 원본보다 크게 키우면 흐려질 수 있어요.")}</p>
          <button type="button" disabled={disabled || status !== "ready" || mismatch}
            onClick={() => { if (!disabled && status === "ready" && !mismatch) { onPick(scene); onClose(); } }}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-40">{translateCurrentStaticSourceText("domains.creator.Studio2dScenePreview", "ko", "이 배경 삽입")}</button>
        </footer>
      </section>
    </div>, document.body,
  );
}
