/**
 * 연재 웹툰 역자산화 저장 바 (lazyRetry 전용).
 *
 * 현재 이미지에서 온디바이스(₩0) 팔레트 스와치를 추출해 역할·화수·태그와 함께
 * 내 소재 보관함에 저장하거나, Lift3D(로컬 ₩0) · BYOK 3D(외부 API · 개인 키)로 전달한다.
 */

import { Box, FolderPlus, Loader2, Shapes } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  PANEL_IMPORT_RIGHTS_STATEMENT_KO,
  computeSourceSha256,
  createPanelImportRights,
  parsePanelImportRights,
  type PanelImportRights,
} from "../panel-detect/panel-import-rights";
import { publishStudioAi3dSeedRequest } from "../ai/studio-ai-3d-seed-handoff";
import { useStudioArtworkPropAction } from "../cuttoon-editor/useStudioArtworkPropAction";
import {
  registerStudioLift3dImageHandoff,
  studioLift3dImageHandoffHref,
} from "../lift3d/studio-lift3d-image-handoff";

import {
  extractSerialReverseAssetPaletteFromDataUrl,
  type SerialReverseAssetPaletteSwatch,
} from "./serial-reverse-asset-palette";
import {
  SERIAL_REVERSE_ASSET_ROLES,
  SERIAL_REVERSE_ASSET_ROLE_LABELS,
  panelImportRightsToStudioAssetRights,
  saveSerialReverseAssetMetadata,
  type SaveSerialReverseAssetInput,
  type SerialReverseAssetRole,
} from "./serial-reverse-asset-store";

import type { StudioAssetWithContentHash } from "./asset-library";
import type { StudioLift3dSubject } from "../lift3d/studio-lift3d-contract";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";

export interface StudioReverseAssetSaveBarProps {
  readonly src: string;
  readonly defaultName?: string;
  readonly sourceRights?: PanelImportRights;
  readonly aiProvenance?: StudioPublishAiProvenance;
  readonly onSavedAsset?: (asset: StudioAssetWithContentHash) => void;
  readonly onOpenByok3d?: () => void;
}

const ROLE_TO_LIFT_SUBJECT: Readonly<Record<SerialReverseAssetRole, StudioLift3dSubject>> =
  Object.freeze({
    "serial-fg": "character",
    "serial-bg": "background",
    "serial-prop": "prop",
  });

const MIME_TO_EXT: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
});

const DATA_URL_SUPPORTED_MIME_PATTERN = /^data:(image\/(?:png|jpeg|webp))[;,]/iu;

function resolveSupportedMime(rawMime: string, src: string): "image/png" | "image/jpeg" | "image/webp" {
  const normalized = rawMime.trim().toLowerCase();
  if (normalized) {
    if (normalized === "image/jpeg" || normalized === "image/webp" || normalized === "image/png") {
      return normalized;
    }
    throw new Error("PNG, JPEG, WebP 이미지만 저장하거나 3D로 보낼 수 있어요.");
  }
  const headerMime = DATA_URL_SUPPORTED_MIME_PATTERN.exec(src.trim())?.[1]?.toLowerCase();
  if (headerMime === "image/jpeg" || headerMime === "image/webp" || headerMime === "image/png") {
    return headerMime;
  }
  throw new Error("PNG, JPEG, WebP 이미지만 저장하거나 3D로 보낼 수 있어요.");
}

function parseTags(raw: string): string[] {
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function readImageFileFromSrc(
  src: string,
  baseName: string,
): Promise<{
  readonly file: File;
  readonly buffer: ArrayBuffer;
  readonly mimeType: "image/png" | "image/jpeg" | "image/webp";
  readonly width: number;
  readonly height: number;
  readonly dataUrl: string;
}> {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error("원본 이미지를 읽지 못했어요. 다시 시도해 주세요.");
  }
  const blob = await response.blob();
  const mimeType = resolveSupportedMime(blob.type, src);
  const buffer = await blob.arrayBuffer();
  const safeName = baseName.trim().replace(/[\\/]/gu, "_") || "역자산화_소재";
  const ext = MIME_TO_EXT[mimeType] ?? "png";
  const fileName = safeName.toLowerCase().endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
  const file = new File([buffer], fileName, { type: mimeType });

  let width = 512;
  let height = 512;
  if (typeof Image !== "undefined") {
    const probe = new Image();
    probe.src = src;
    try {
      await probe.decode();
      if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        width = probe.naturalWidth;
        height = probe.naturalHeight;
      }
    } catch {
      // 디코드에 실패하면 기본 치수(512x512)로 이어가지 않고 명시적 오류를 낸다.
      throw new Error("이미지 크기를 확인하지 못했어요. 다른 이미지를 선택해 주세요.");
    }
  }

  let dataUrl = src;
  if (!src.startsWith("data:")) {
    dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("이미지를 저장 형식으로 바꾸지 못했어요."));
      };
      reader.onerror = () => reject(new Error("이미지를 저장 형식으로 바꾸지 못했어요."));
      reader.readAsDataURL(new Blob([buffer], { type: mimeType }));
    });
  }

  return { file, buffer, mimeType, width, height, dataUrl };
}

interface PendingSerialAssetSave {
  readonly asset: StudioAssetWithContentHash;
  readonly metadata: SaveSerialReverseAssetInput;
}

export function StudioReverseAssetSaveBar({
  src,
  defaultName = "연재 역자산화 소재",
  sourceRights,
  aiProvenance,
  onSavedAsset,
  onOpenByok3d,
}: StudioReverseAssetSaveBarProps) {
  const navigate = useNavigate();
  const id = useId();
  const roleGroupId = `${id}-role`;
  const [role, setRole] = useState<SerialReverseAssetRole>("serial-fg");
  const [episode, setEpisode] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [rightsNote, setRightsNote] = useState("");
  const [selfConfirmed, setSelfConfirmed] = useState(false);
  const [swatches, setSwatches] = useState<readonly SerialReverseAssetPaletteSwatch[]>([]);
  const [busyAction, setBusyAction] = useState<"save" | "lift3d" | "byok3d" | null>(null);
  const artwork = useStudioArtworkPropAction(role === "serial-prop", busyAction !== null);
  const [pendingSave, setPendingSave] = useState<PendingSerialAssetSave | null>(null);
  const saveInFlightRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const verifiedPropRights = useMemo(
    () => (sourceRights ? parsePanelImportRights(sourceRights) : null),
    [sourceRights],
  );
  const rightsReady = verifiedPropRights !== null || selfConfirmed;
  const assetName = episode.trim() ? `${episode.trim()} ${defaultName}` : defaultName;

  useEffect(() => {
    let active = true;
    void extractSerialReverseAssetPaletteFromDataUrl(src).then((next) => {
      if (active) setSwatches(next);
    });
    return () => {
      active = false;
    };
  }, [src]);

  const resolveRights = async (
    imageInfo: Awaited<ReturnType<typeof readImageFileFromSrc>>,
  ): Promise<PanelImportRights> => {
    if (verifiedPropRights) return verifiedPropRights;
    if (!selfConfirmed) {
      throw new Error("원고 권리 확인 체크를 먼저 완료해 주세요.");
    }
    const sha256 = await computeSourceSha256(imageInfo.buffer);
    return createPanelImportRights({
      confirmed: true,
      attestedAt: new Date().toISOString(),
      note: rightsNote,
      source: {
        fileName: imageInfo.file.name,
        mimeType: imageInfo.mimeType,
        sizeBytes: imageInfo.buffer.byteLength,
        width: imageInfo.width,
        height: imageInfo.height,
        sha256,
      },
    });
  };

  const handleSave = async () => {
    if ((!pendingSave && !rightsReady) || busyAction !== null || saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setBusyAction("save");
    setError(null);
    setNotice(null);
    let receipt = pendingSave;
    try {
      if (!receipt) {
        const imageInfo = await readImageFileFromSrc(src, assetName);
        const rights = await resolveRights(imageInfo);
        const { saveAsset } = await import("./asset-library");
        const saved = await saveAsset({
          name: assetName,
          dataUrl: imageInfo.dataUrl,
          width: imageInfo.width,
          height: imageInfo.height,
          kind: role,
          rights: panelImportRightsToStudioAssetRights(rights),
        });
        receipt = {
          asset: saved,
          metadata: {
            assetId: saved.id,
            contentHash: saved.contentHash,
            name: assetName,
            role,
            episode,
            tags: parseTags(tagsText),
            palette: swatches.map((swatch) => swatch.hex),
            sourceRights: rights,
            aiProvenance,
          },
        };
        setPendingSave(receipt);
      }
      await saveSerialReverseAssetMetadata(receipt.metadata);
      setPendingSave(null);
      setNotice("내 소재함에 역할·화수·대표 색과 함께 저장했어요.");
      try {
        onSavedAsset?.(receipt.asset);
      } catch {
        setError("소재와 정보는 저장했지만 화면에 바로 반영하지 못했어요.");
      }
    } catch (caught) {
      const detail = caught instanceof Error ? caught.message : "내 소재 저장에 실패했어요.";
      setError(receipt
        ? `이미지 '${receipt.metadata.name}'은 내 소재함에 저장했어요. 소재 정보만 다시 저장해 주세요. ${detail}`
        : detail);
    } finally {
      saveInFlightRef.current = false;
      setBusyAction(null);
    }
  };

  const handleSendToLift3d = async () => {
    if (busyAction !== null) return;
    setBusyAction("lift3d");
    setError(null);
    setNotice(null);
    try {
      const imageInfo = await readImageFileFromSrc(src, assetName);
      const rights = rightsReady ? await resolveRights(imageInfo) : undefined;
      const subject = ROLE_TO_LIFT_SUBJECT[role];
      const handoff = registerStudioLift3dImageHandoff({
        file: imageInfo.file,
        name: assetName,
        subject,
        ...(rights ? { sourceRights: rights } : {}),
      });
      navigate(studioLift3dImageHandoffHref(handoff, subject));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Lift3D로 이미지를 넘기지 못했어요.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendToByok3d = async () => {
    if (busyAction !== null) return;
    setBusyAction("byok3d");
    setError(null);
    setNotice(null);
    try {
      const imageInfo = await readImageFileFromSrc(src, assetName);
      const rights = rightsReady ? await resolveRights(imageInfo) : undefined;
      publishStudioAi3dSeedRequest({
        file: imageInfo.file,
        ...(rights ? { sourceRights: rights } : {}),
      });
      onOpenByok3d?.();
      setNotice("이미지를 BYOK 3D 대기열에 담았어요. AI 도구 → 고급 공동 창작·3D에서 바로 이어서 실행하세요.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "BYOK 3D로 이미지를 보내지 못했어요.");
    } finally {
      setBusyAction(null);
    }
  };

  if (artwork.open) return artwork.entry;
  return (
    <div
      data-testid="studio-reverse-asset-save-bar"
      className="grid gap-2.5 rounded-xl border border-line bg-card/65 p-3 text-xs [word-break:keep-all]"
    >
      <div role="radiogroup" aria-labelledby={roleGroupId} className="grid gap-1.5">
        <span id={roleGroupId} className="font-semibold text-fg-2">소재 역할</span>
        <div className="grid grid-cols-3 gap-1.5">
          {SERIAL_REVERSE_ASSET_ROLES.map((candidate) => (
            <button
              key={candidate}
              type="button"
              role="radio"
              aria-checked={role === candidate}
              disabled={pendingSave !== null}
              onClick={() => setRole(candidate)}
              className={`min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                role === candidate
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              {SERIAL_REVERSE_ASSET_ROLE_LABELS[candidate]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 font-semibold text-fg-2">
          화수
          <input
            type="text"
            value={episode}
            disabled={pendingSave !== null}
            onChange={(event) => setEpisode(event.currentTarget.value)}
            placeholder="예: 12화"
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 font-normal text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </label>
        <label className="grid gap-1 font-semibold text-fg-2">
          태그 (쉼표 구분)
          <input
            type="text"
            value={tagsText}
            disabled={pendingSave !== null}
            onChange={(event) => setTagsText(event.currentTarget.value)}
            placeholder="예: 교복, 정면, 밤"
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 font-normal text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </label>
      </div>

      {swatches.length > 0 ? (
        <div className="grid gap-1" aria-label="추출한 대표 색상">
          <span className="font-semibold text-fg-2">대표 색상 (온디바이스 ₩0)</span>
          <div className="flex flex-wrap gap-1.5">
            {swatches.map((swatch) => (
              <span
                key={swatch.hex}
                title={`${swatch.hex} (${Math.round(swatch.ratio * 100)}%)`}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-1.5 py-1 font-mono text-[11px] text-fg-2"
              >
                <span
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rounded-sm border border-line-strong"
                  style={{ backgroundColor: swatch.hex }}
                />
                {swatch.hex}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {verifiedPropRights ? (
        <p className="rounded-lg border border-good/30 bg-good/10 px-2.5 py-2 leading-relaxed text-fg-2">
          원본 권리 확인 기록을 이어받았어요 (SHA-256 {verifiedPropRights.source.sha256.slice(0, 12)}…).
        </p>
      ) : (
        <div className="grid gap-1.5 rounded-lg border border-warn/30 bg-warn/10 p-2.5">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-fg">
            <input
              type="checkbox"
              checked={selfConfirmed}
              disabled={pendingSave !== null}
              onChange={(event) => setSelfConfirmed(event.currentTarget.checked)}
              className="size-5 shrink-0 accent-accent"
            />
            <span>{PANEL_IMPORT_RIGHTS_STATEMENT_KO}</span>
          </label>
          <input
            type="text"
            aria-label="권리 확인 메모"
            value={rightsNote}
            disabled={pendingSave !== null}
            onChange={(event) => setRightsNote(event.currentTarget.value)}
            placeholder="출처·이용 허락 메모 (선택)"
            className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </div>
      )}

      <div className="grid gap-2">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={(!pendingSave && !rightsReady) || busyAction !== null}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 font-bold text-on-accent transition-colors hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busyAction === "save" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FolderPlus size={14} aria-hidden />}
          {pendingSave ? "저장한 소재 정보 다시 저장" : "내 소재 저장"}
        </button>
        {artwork.entry ?? <button
          type="button"
          onClick={() => void handleSendToLift3d()}
          disabled={busyAction !== null}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
        >
          {busyAction === "lift3d" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Box size={14} aria-hidden />}
          Lift3D로 입체화 (₩0 로컬)
        </button>}
        <button
          type="button"
          onClick={() => void handleSendToByok3d()}
          disabled={busyAction !== null}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
        >
          {busyAction === "byok3d" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Shapes size={14} aria-hidden />}
          BYOK 3D로 보내기 (외부 API 전송 · 개인 키 비용)
        </button>
      </div>

      {pendingSave ? (
        <p className="rounded-lg border border-warn/30 bg-warn/10 p-2.5 leading-relaxed text-fg">
          저장한 이미지: {pendingSave.metadata.name}. 이 이미지의 소재 정보만 다시 저장해요.
        </p>
      ) : null}

      {error ? <p role="alert" className="rounded-lg border border-bad/30 bg-bad/10 px-2.5 py-2 text-bad">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-good/30 bg-good/10 px-2.5 py-2 text-fg-2">{notice}</p> : null}

      <p className="border-t border-line/70 pt-2 text-[11px] leading-relaxed text-fg-3">
        한계 안내: Lift3D는 단일 정면 부풀리기/부조 방식이라 뒷면은 자동 복원되지 않아요.
        2D→VRM 자동 리깅은 지원하지 않아요.
        권리 자기 확인은 법률 인증이나 제3자 권리 보증이 아니에요.
      </p>
    </div>
  );
}
