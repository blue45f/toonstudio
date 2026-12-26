import { Eye, KeyRound, Link2, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildTimelapseEndcardSpec,
  computeRgbaDiffSummary,
} from "./manuscript-visual-diff";

type Asset = Parameters<typeof studioEcosystemClient.issueDeliveryRightsCertificate>[0]["verifiedAssets"][number];
type EditableAsset = Asset & { readonly id: number };
const assetCategories: readonly [Asset["category"], string, string][] = [
  ["3d-bg", "3D 배경", "3D background"], ["font", "글꼴", "Font"], ["brush", "브러시", "Brush"], ["texture", "질감", "Texture"], ["ai-assist", "AI 보조", "AI assist"],
];
const emptyAsset = (id: number): EditableAsset => ({ id, assetName: "", category: "3d-bg", licenseType: "", licenseVerified: false });
const textField = "min-h-11 w-full rounded border border-line bg-card px-2 text-xs text-fg";
const actionClass = "mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-line bg-card px-2.5 font-medium text-fg transition-colors duration-150 hover:border-accent disabled:opacity-50";

export function HandoffProofGuestDiffPanel({
  workTitle,
}: {
  readonly workTitle: string;
}) {
  const bt = useBilingual("collaboration.handoffProof");
  const [deliveryTitle, setDeliveryTitle] = useState("");
  const [episodeLabel, setEpisodeLabel] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [assets, setAssets] = useState<EditableAsset[]>([emptyAsset(1)]);
  const nextAssetId = useRef(2);
  const [confirmed, setConfirmed] = useState(false);
  const [certResult, setCertResult] = useState<{ shortVerifyCode: string; sha256Digest: string; workTitle: string; episodeLabel: string } | null>(null);
  const [certError, setCertError] = useState("");
  const [certBusy, setCertBusy] = useState(false);
  const canIssue = Boolean(deliveryTitle.trim() && episodeLabel.trim() && creatorName.trim() && confirmed
    && assets.length && assets.every((asset) => asset.assetName.trim() && asset.licenseType.trim() && asset.licenseVerified)
    && new Set(assets.map((asset) => asset.assetName.trim())).size === assets.length);
  const updateAsset = (id: number, patch: Partial<Asset>) => {
    setAssets((items) => items.map((item) => item.id === id ? {
      ...item, ...patch, ...("licenseVerified" in patch ? {} : { licenseVerified: false }),
    } : item));
    setConfirmed(false);
  };

  const [workspaceId, setWorkspaceId] = useState("");
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [guestExpiry, setGuestExpiry] = useState("");
  const [guestRevoked, setGuestRevoked] = useState(false);
  const [guestExpired, setGuestExpired] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState("");
  const guestLabelErrorId = useId();
  const guestLabel = `${deliveryTitle.trim() || workTitle} · ${episodeLabel.trim()}`;
  const guestLabelTooLong = guestLabel.length > 160;
  const guestActive = Boolean(guestToken && !guestRevoked && !guestExpired);

  useEffect(() => {
    if (!guestToken || guestRevoked || guestExpired) return;
    const deadline = Date.parse(guestExpiry);
    if (!Number.isFinite(deadline)) return;
    const checkExpiry = () => {
      if (Date.now() >= deadline) {
        setGuestExpired(true);
        setGuestError("");
      }
    };
    const timer = globalThis.setTimeout(checkExpiry, Math.max(0, deadline - Date.now()));
    window.addEventListener("focus", checkExpiry);
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      globalThis.clearTimeout(timer);
      window.removeEventListener("focus", checkExpiry);
      document.removeEventListener("visibilitychange", checkExpiry);
    };
  }, [guestToken, guestExpiry, guestRevoked, guestExpired]);

  const [diffSummaryKo, setDiffSummaryKo] = useState("");
  const [byokNoticeKo, setByokNoticeKo] = useState("");
  const [byokError, setByokError] = useState("");
  const [byokBusy, setByokBusy] = useState(false);
  const [keyTail, setKeyTail] = useState("");

  const handleIssueCert = async () => {
    if (!canIssue || certBusy) return;
    const submittedTitle = deliveryTitle.trim(), submittedEpisode = episodeLabel.trim();
    setCertBusy(true);
    setCertError("");
    setCertResult(null);
    try {
      const res = await studioEcosystemClient.issueDeliveryRightsCertificate({
        workTitle: submittedTitle,
        episodeLabel: submittedEpisode,
        creatorName: creatorName.trim(),
        verifiedAssets: assets.map(({ assetName, category, licenseType, licenseVerified }) => ({
          assetName: assetName.trim(), category, licenseType: licenseType.trim(), licenseVerified,
        })),
        zeroUnauthorizedAiConfirmed: confirmed,
      });
      if (!res.shortVerifyCode || !res.sha256Digest) throw new Error("확인서 영수증 없음");
      setCertResult({ shortVerifyCode: res.shortVerifyCode, sha256Digest: res.sha256Digest,
        workTitle: submittedTitle, episodeLabel: submittedEpisode });
    } catch {
      setCertError(bt("서버에서 확인서를 발급하지 못했어요. 입력한 자료는 그대로 유지했어요.", "Could not confirm certificate issuance. Your entries are preserved."));
    } finally { setCertBusy(false); }
  };

  const handleCreateGuestLink = async () => {
    if (guestBusy || !workspaceId.trim() || !episodeLabel.trim() || guestLabelTooLong || guestActive) return;
    setGuestBusy(true);
    setGuestError("");
    try {
      const res = await studioEcosystemClient.createGuestReviewLink({
        workspaceId: workspaceId.trim(),
        episodeCutLabel: guestLabel,
        ttlHours: 48,
      });
      if (!res.token || res.status !== "active" || !Number.isFinite(Date.parse(res.expiresAt))) throw new Error("검수 토큰 영수증 없음");
      setGuestToken(res.token);
      setGuestExpiry(res.expiresAt);
      setGuestRevoked(false);
      setGuestExpired(Date.parse(res.expiresAt) <= Date.now());
    } catch {
      setGuestError(bt("검수 링크 발급 응답을 확인하지 못했어요. 발급 여부가 확인되지 않았어요.", "Could not confirm whether a review token was issued."));
    } finally { setGuestBusy(false); }
  };

  const handleRevokeGuestLink = async () => {
    if (!guestToken || guestBusy || !guestActive) return;
    setGuestBusy(true);
    setGuestError("");
    try {
      const result = await studioEcosystemClient.revokeGuestReviewLink(guestToken);
      if (result.status !== "revoked") throw new Error("회수 상태 미확인");
      setGuestRevoked(true);
    } catch {
      setGuestError(bt("서버에서 회수하지 못했어요. 기존 토큰이 아직 활성일 수 있어요. 다시 시도해 주세요.", "Could not confirm revocation. The token may still be active. Try again."));
    } finally { setGuestBusy(false); }
  };

  const handleScanVisualDiff = () => {
    const w = 120;
    const h = 80;
    const v1 = new Uint8Array(w * h * 4).fill(250);
    const v2 = new Uint8Array(v1);
    for (let y = 24; y <= 46; y += 1) {
      for (let x = 32; x <= 68; x += 1) {
        const idx = (y * w + x) * 4;
        v2[idx] = 28;
        v2[idx + 1] = 44;
        v2[idx + 2] = 76;
      }
    }
    const diff = computeRgbaDiffSummary({
      width: w,
      height: h,
      beforeRgba: v1,
      afterRgba: v2,
    });
    const box = diff.boundingBox;
    const endcard = buildTimelapseEndcardSpec({
      workTitle,
      creatorHandle: "studio_creator",
      certificateShortCode: certResult?.shortVerifyCode ?? null,
    });
    setDiffSummaryKo(
      box
        ? `예시 이미지 수정 영역: (${box.minX}, ${box.minY}) 크기 ${box.width}×${box.height}px (${diff.changedRatioPct}%) · 타임랩스 끝 안내(${endcard.durationSec}초) 준비됨`
        : "예시 이미지에서 변경된 픽셀 영역이 없어요.",
    );
  };

  const handleEnableByok = async () => {
    if (byokBusy || !workspaceId.trim() || !/^[0-9a-zA-Z]{4}$/u.test(keyTail.trim())) return;
    const tail = keyTail.trim();
    const submittedWorkspace = workspaceId.trim();
    setByokBusy(true);
    setByokNoticeKo("");
    setByokError("");
    try {
      const res = await studioEcosystemClient.configureStudioByokPolicy(
        submittedWorkspace,
        {
          enabled: true,
          provider: "openai",
          keyTailHint: tail,
        },
      );
      if (!res.enabled || res.workspaceId !== submittedWorkspace) throw new Error("설정 영수증 불일치");
      setByokNoticeKo(bt("스튜디오 자체 AI 키 분리 설정이 저장됐어요.", "The workspace AI key policy was saved.") + ` (${res.maskedKeyHint ?? `****-${tail}`})`);
    } catch {
      setByokError(bt("자체 AI 키 설정을 저장하지 못했어요. 실제 작업방에서 소유자 계정으로 다시 시도해 주세요.", "Could not save the AI key policy. Try from the actual workspace as its owner."));
    } finally { setByokBusy(false); }
  };

  return (
    <div
      data-testid="handoff-proof-guest-diff-panel"
      className="mt-3 rounded-lg border border-line bg-card p-3 text-xs"
    >
      <p className="font-semibold text-fg">
        {bt("납품 확인 · 외부 검수 토큰 · 예시 변경 영역 · AI 키 분리", "Delivery proof · Guest review tokens · Example visual diff · Separate AI key")}
      </p>
      <p className="mt-0.5 text-xs leading-[1.45] text-fg-3 [word-break:keep-all]">
        {bt("실제 입력한 사용권 확인 내역과 서버 영수증을 표시하고, 회수 성공 응답이 있을 때만 토큰을 회수 완료로 표시해요.", "Review declared asset rights and server receipts. A token is shown as revoked only after server confirmation.")}
      </p>

      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-line bg-panel p-2.5">
          <span className="inline-flex items-center gap-1 font-medium text-fg">
            <ShieldCheck size={13} className="text-accent" aria-hidden /> 납품 권리 확인서 발급
          </span>
          <fieldset disabled={certBusy} className="mt-2 space-y-2">
            <label className="block">{bt("납품 작품명", "Work title")}<input className={textField} aria-label={bt("납품 작품명", "Work title")} value={deliveryTitle} maxLength={120} onChange={e => { setDeliveryTitle(e.target.value); setConfirmed(false); }} /></label>
            <label className="block">{bt("납품 회차명", "Episode label")}<input className={textField} aria-label={bt("납품 회차명", "Episode label")} value={episodeLabel} maxLength={80} onChange={e => { setEpisodeLabel(e.target.value); setConfirmed(false); }} /></label>
            <label className="block">{bt("작성자", "Author")}<input className={textField} aria-label={bt("작성자", "Author")} value={creatorName} maxLength={80} onChange={e => { setCreatorName(e.target.value); setConfirmed(false); }} /></label>
            <p className="text-fg-3">{bt("실제 사용한 소재와 사용권 근거를 전부 입력하고 직접 확인하세요. 서버가 사용권을 독립 심사한 인증서는 아니에요.", "Enter every used asset and its license evidence, then confirm them yourself. This is not an independently audited certificate.")}</p>
            {assets.map((asset, index) => (
              <fieldset key={asset.id} className="space-y-1 rounded border border-line p-2">
                <legend>{bt("소재", "Asset")} {index + 1}</legend>
                <input className={textField} aria-label={`${bt("소재", "Asset")} ${index + 1} ${bt("이름", "name")}`} placeholder={bt("실제 소재 이름", "Actual asset name")} value={asset.assetName} maxLength={160} onChange={e => updateAsset(asset.id, { assetName: e.target.value })} />
                <select className={textField} aria-label={`${bt("소재", "Asset")} ${index + 1} ${bt("종류", "category")}`} value={asset.category} onChange={e => { const category = assetCategories.find(([id]) => id === e.target.value); if (category) updateAsset(asset.id, { category: category[0] }); }}>
                  {assetCategories.map(([id,ko,en]) => <option key={id} value={id}>{bt(ko,en)}</option>)}
                </select>
                <input className={textField} aria-label={`${bt("소재", "Asset")} ${index + 1} ${bt("사용권 근거", "license evidence")}`} placeholder={bt("사용권 근거", "License evidence")} value={asset.licenseType} maxLength={120} onChange={e => updateAsset(asset.id, { licenseType: e.target.value })} />
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" aria-label={`${bt("소재", "Asset")} ${index + 1} ${bt("사용권 확인", "license confirmed")}`} checked={asset.licenseVerified} onChange={e => updateAsset(asset.id, { licenseVerified: e.target.checked })} />{bt("본 소재 사용권을 확인했어요", "I verified this asset’s license")}</label>
                {assets.length > 1 ? <button type="button" className={actionClass} onClick={() => { setAssets(items => items.filter(item => item.id !== asset.id)); setConfirmed(false); }}>{bt("소재 제거", "Remove asset")}</button> : null}
              </fieldset>
            ))}
            <button type="button" className={actionClass} disabled={assets.length >= 100} onClick={() => { const next = emptyAsset(nextAssetId.current++); setAssets(items => [...items, next]); setConfirmed(false); }}>{bt("실제 소재 추가", "Add actual asset")}</button>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} aria-label={bt("무단 학습·미허가 생성물 미혼입 확인", "Confirm no unauthorized training or generated content")} />{bt("무단 학습·미허가 생성물이 포함되지 않았음을 확인했어요", "I confirm that no unauthorized training or generated content is included")}</label>
          </fieldset>
          <button type="button" data-testid="issue-rights-cert-btn" disabled={!canIssue || certBusy} onClick={() => void handleIssueCert()} className={actionClass}>
            {bt("해시 서명 확인서 만들기", "Create digest-signed proof")}
          </button>
          {certError ? <p role="alert" className="mt-1 text-bad">{certError}</p> : null}
          {certResult ? <p className="mt-1.5 text-xs tabular-nums text-good">{bt("발급 완료", "Issued")} #{certResult.shortVerifyCode} · {certResult.workTitle} {certResult.episodeLabel} ({bt("작성자 확인 기반", "Issuer-declared")})</p> : null}
        </div>

        <div className="rounded-md border border-line bg-panel p-2.5">
          <span className="inline-flex items-center gap-1 font-medium text-fg">
            <Link2 size={13} className="text-accent" aria-hidden />
            {bt("외부 검수 토큰 발급", "Issue guest review token")}
          </span>
          <label className="mt-2 block">{bt("실제 작업방 ID", "Actual workspace ID")}<input className={textField} aria-label={bt("작업방 ID", "Workspace ID")} value={workspaceId} maxLength={128} disabled={byokBusy || guestBusy || guestActive} onChange={e => { setWorkspaceId(e.target.value); setByokNoticeKo(""); setByokError(""); }} /></label>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              data-testid="create-guest-review-btn"
              disabled={!workspaceId.trim() || !episodeLabel.trim() || guestBusy || guestActive || guestLabelTooLong}
              aria-describedby={guestLabelTooLong ? guestLabelErrorId : undefined}
              onClick={() => void handleCreateGuestLink()}
              className="inline-flex min-h-11 flex-1 disabled:opacity-50 items-center justify-center rounded-md border border-line bg-card px-2 font-medium text-fg transition-colors duration-150 hover:border-accent"
            >
              {bt("검수 링크 발급", "Issue review token")}
            </button>
            {guestActive ? (
              <button
                type="button"
                data-testid="revoke-guest-review-btn"
                disabled={guestBusy}
                onClick={() => void handleRevokeGuestLink()}
                className="inline-flex min-h-11 items-center disabled:opacity-50 justify-center rounded-md border border-line bg-card px-2 text-fg-2 transition-colors duration-150 hover:text-fg"
              >
                즉시 회수
              </button>
            ) : null}
          </div>
          {guestLabelTooLong ? <p id={guestLabelErrorId} className="mt-1 text-bad" role="alert">{bt("작품명과 회차명 및 구분자를 합계 160자 이하로 줄여 주세요.", "Shorten the combined work title, episode and separator to at most 160 characters.")} ({guestLabel.length}/160)</p> : null}
          {guestError ? <p className="mt-1 text-bad" role="alert">{guestError}</p> : null}
          {guestToken ? (
            <p className="mt-1.5 text-xs tabular-nums text-fg-2">
              {guestRevoked
                ? bt("서버 회수 완료", "Revocation confirmed by server")
                : guestExpired
                  ? `${bt("토큰 만료 · 재발급 가능", "Token expired · Reissue available")} (${guestExpiry})`
                  : `${bt("서버 발급 토큰 · 만료 시각", "Server-issued token · Expiry")} ${guestExpiry}`}
            </p>
          ) : null}
          {guestActive ? <input readOnly aria-label={bt("검수 토큰", "Review token")} className={textField} value={guestToken ?? ""} /> : null}
        </div>

        <div className="rounded-md border border-line bg-panel p-2.5">
          <span className="inline-flex items-center gap-1 font-medium text-fg">
            <Eye size={13} className="text-accent" aria-hidden />
            {bt("예시 이미지 변경 위치 미리보기", "Preview example image changes")}
          </span>
          <button
            type="button"
            data-testid="scan-visual-diff-btn"
            onClick={handleScanVisualDiff}
            className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-md border border-line bg-card px-2.5 font-medium text-fg transition-colors duration-150 hover:border-accent"
          >
            {bt("예시 픽셀 영역·타임랩스 확인", "Inspect example pixels and timelapse")}
          </button>
          {diffSummaryKo ? (
            <p className="mt-1.5 text-xs leading-[1.4] text-fg-2 [word-break:keep-all]">
              {diffSummaryKo}
            </p>
          ) : null}
        </div>

        <div className="rounded-md border border-line bg-panel p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-fg">
              <KeyRound size={13} className="text-accent" aria-hidden />
              {bt("스튜디오 자체 AI 키 분리", "Workspace AI key policy")}
            </span>
            <input
              type="text"
              maxLength={4}
              value={keyTail}
              disabled={byokBusy}
              onChange={(e) => { setKeyTail(e.target.value); setByokNoticeKo(""); setByokError(""); }}
              aria-label={bt("키 끝 4자리 표시용", "Last four characters of key")}
              className="h-7 w-16 rounded border border-line bg-card px-2 text-center text-xs tabular-nums text-fg"
            />
          </div>
          <button
            type="button"
            data-testid="enable-studio-byok-btn"
            disabled={byokBusy || !workspaceId.trim() || !/^[0-9a-zA-Z]{4}$/u.test(keyTail.trim())}
            onClick={() => void handleEnableByok()}
            className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-md border border-line bg-card px-2.5 font-medium text-fg transition-colors duration-150 hover:border-accent"
          >
            {bt("원가 분리 모드 켜기", "Save separate cost policy")}
          </button>
          {byokError ? <p className="mt-1 text-bad" role="alert">{byokError}</p> : null}
          {byokNoticeKo ? (
            <p className="mt-1.5 text-xs text-good [word-break:keep-all]">
              {byokNoticeKo}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
