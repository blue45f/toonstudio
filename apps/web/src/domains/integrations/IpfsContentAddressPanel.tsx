import { Check, Copy, Download, Fingerprint } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

import {
  computeContentCid,
  fetchVerifiedContent,
  parseContentCid,
  toIpfsGatewayUrl,
  toIpfsUri,
  verifyContentBytes,
} from "./ipfs-content-address";

import type { ParsedContentCid } from "./ipfs-content-address";

/** 해시는 파일 전체를 메모리에 올려 계산하므로 상한을 둔다 (벌크 전송 상한과 같은 256MB). */
const MAX_FILE_BYTES = 256 * 1024 * 1024;

type FetchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; byteLength: number; verifyNote: string; blobUrl: string }
  | { kind: "error"; message: string };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 콘텐츠 주소(IPFS) 도구 — 파일 내용 자체를 주소로 만드는 CID를 계산·검증하고,
 * CID로 게이트웨이에서 검증하며 가져온다. js-ipfs(개발 종료)도 @helia/verified-fetch도
 * 쓰지 않고, multiformats로 CID를 만든 뒤 공개 게이트웨이 fetch로 받은 바이트의 해시를
 * CID와 직접 대조한다(ipfs-content-address.ts 머리말 참조). 브라우저 노드로
 * 네트워크에 제공하는 기능은 없으며, CID는 무결성 주소·공유 링크로 쓴다.
 */
export function IpfsContentAddressPanel() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileCid, setFileCid] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [cidInput, setCidInput] = useState("");
  const [parsed, setParsed] = useState<ParsedContentCid | null>(null);
  const [parseFailed, setParseFailed] = useState(false);
  const [fetchState, setFetchState] = useState<FetchState>({ kind: "idle" });

  const onFile = async (file: File | undefined) => {
    setFileError(null);
    setFileCid(null);
    setCopied(false);
    if (!file) return;
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) {
      setFileError(ko
        ? `파일이 너무 커요. ${formatBytes(MAX_FILE_BYTES)}까지 계산할 수 있어요.`
        : `File is too large. CIDs can be computed up to ${formatBytes(MAX_FILE_BYTES)}.`);
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setFileCid(await computeContentCid(bytes));
    } catch {
      setFileError(ko ? "CID를 계산하지 못했어요." : "Could not compute the CID.");
    }
  };

  const blobUrlRef = useRef<string | null>(null);
  const revokeCurrentBlobUrl = () => {
    if (blobUrlRef.current !== null) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  useEffect(() => () => {
    if (blobUrlRef.current !== null) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  const onParse = (value: string) => {
    revokeCurrentBlobUrl();
    setCidInput(value);
    setFetchState({ kind: "idle" });
    if (!value.trim()) {
      setParsed(null);
      setParseFailed(false);
      return;
    }
    const result = parseContentCid(value);
    setParsed(result);
    setParseFailed(result === null);
  };

  const onFetch = async () => {
    if (!parsed) return;
    revokeCurrentBlobUrl();
    setFetchState({ kind: "loading" });
    try {
      const response = await fetchVerifiedContent(parsed.cid);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      // verified-fetch가 블록 해시를 이미 검증한다. raw CID면 바이트까지 재대조한다.
      const verdict = await verifyContentBytes(bytes, parsed.cid);
      const verifyNote = verdict === "match"
        ? (ko ? "로컬 해시 재검증까지 일치해요." : "Local hash re-verification also matches.")
        : (ko
          ? "게이트웨이 블록 해시 검증은 통과했어요. 파일 단위 재검증은 raw CID에서만 할 수 있어요."
          : "Gateway block-hash verification passed (byte-level re-verification is raw-CID only).");
      const blobUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer]));
      blobUrlRef.current = blobUrl;
      setFetchState({ kind: "done", byteLength: bytes.byteLength, verifyNote, blobUrl });
    } catch (error) {
      setFetchState({
        kind: "error",
        message: ko
          ? `가져오지 못했어요. 게이트웨이에 콘텐츠가 없거나, 검증에 실패했거나, 이 사이트의 보안 정책(CSP)이 게이트웨이 연결을 막았을 수 있어요. (${error instanceof Error ? error.message : "unknown"})`
          : `Fetch failed. The content may be unavailable on gateways, may have failed verification, or this site's security policy (CSP) may have blocked the gateway connection. (${error instanceof Error ? error.message : "unknown"})`,
      });
    }
  };

  const copyCid = async () => {
    if (!fileCid) return;
    try {
      await navigator.clipboard.writeText(fileCid);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const gatewayUrl = fileCid ? toIpfsGatewayUrl(fileCid) : null;

  return (
    <section className="mb-6 rounded-2xl border border-line bg-panel/50 p-4" aria-label={ko ? "콘텐츠 주소(IPFS) 도구" : "Content addressing (IPFS) tool"}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Fingerprint size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-fg">{ko ? "콘텐츠 주소(IPFS) · 파일 지문 검증" : "Content addressing (IPFS)"}</h2>
          <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {ko
              ? "파일 위치(URL)가 아니라 파일 내용 자체로 고유 지문(CID)을 만들어요. 같은 파일은 언제나 같은 지문이 나와서, 소재 원본이 바뀌지 않았는지 확인하거나 공유 링크로 쓰기 좋아요."
              : "A CID addresses content itself, not a location. Identical files always produce the same CID, making it ideal for asset integrity checks and share links."}
          </p>
          <svg viewBox="0 0 600 54" className="mt-3 w-full max-w-2xl" aria-hidden="true">
            <rect x="0" y="6" width="182" height="42" rx="10" fill="var(--color-card)" stroke="var(--color-line)" strokeWidth="1.2" />
            <text x="91" y="24" textAnchor="middle" fill="var(--color-accent)" fontSize="10" fontWeight="700">1. {ko ? "파일 지문 계산" : "Hash File"}</text>
            <text x="91" y="38" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">{ko ? "내용 기반 고유 주소(CID) 생성" : "Compute content CID"}</text>
            <path d="M188 27 L203 27 M199 23 L203 27 L199 31" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="209" y="6" width="182" height="42" rx="10" fill="var(--color-card)" stroke="var(--color-line)" strokeWidth="1.2" />
            <text x="300" y="24" textAnchor="middle" fill="var(--color-accent)" fontSize="10" fontWeight="700">2. {ko ? "공개 게이트웨이 조회" : "Fetch Blocks"}</text>
            <text x="300" y="38" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">{ko ? "브라우저 업로드 없이 수신만" : "Read-only gateway fetch"}</text>
            <path d="M397 27 L412 27 M408 23 L412 27 L408 31" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="418" y="6" width="182" height="42" rx="10" fill="var(--color-good)" fillOpacity="0.12" stroke="var(--color-good)" strokeOpacity="0.55" strokeWidth="1.2" />
            <text x="509" y="24" textAnchor="middle" fill="var(--color-good)" fontSize="10" fontWeight="700">3. {ko ? "무결성 재검증" : "Verify Match"}</text>
            <text x="509" y="38" textAnchor="middle" fill="var(--color-fg)" fontSize="9.5">{ko ? "원본 해시 일치 여부 확정" : "Confirm exact byte match"}</text>
          </svg>
          <details className="mt-3 rounded-xl border border-line bg-card px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-fg-2">
              {ko ? "개발자 상세 (게이트웨이 보안 정책 · CSP 허용 목록)" : "Developer details (Gateway security policy · CSP allow-list)"}
            </summary>
            <p className="mt-2 text-xs leading-5 text-fg-2">
              {ko
                ? "가져오기는 공개 게이트웨이에서 받은 바이트의 해시를 CID와 직접 대조해요. 브라우저가 네트워크에 파일을 내보내지는 않아요. 다만 이 사이트의 보안 정책(CSP)은 허용한 주소로만 연결하는데, 지금 허용 목록(connect-src)에 공개 게이트웨이 주소(ipfs.io, dweb.link, trustless-gateway.link)가 없어서 운영 사이트에서는 브라우저가 가져오기를 막을 수 있어요. 그래도 CID 계산, 복사, 게이트웨이 링크 열기는 그대로 쓸 수 있어요."
                : "Fetches go through public gateways and compare the downloaded bytes' hash with the CID; the browser does not provide files to the network. However, this site's security policy (CSP) only opens connections to allowed addresses, and its current connect-src allow-list does not include the public gateways (ipfs.io, dweb.link, trustless-gateway.link), so fetching may be blocked by the browser on the production site. CID computation, copying and opening gateway links still work."}
            </p>
          </details>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-card p-4">
          <h3 className="text-sm font-bold text-fg">{ko ? "파일 → CID 만들기" : "File → CID"}</h3>
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            aria-label={ko ? "CID를 만들 파일 선택" : "Choose a file to address"}
            onChange={(event) => void onFile(event.currentTarget.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 hover:text-fg"
          >
            {ko ? "파일 선택" : "Choose file"}
          </button>
          {fileName ? <p className="mt-2 text-xs text-fg-3">{fileName}</p> : null}
          {fileError ? <p role="alert" className="mt-2 text-sm text-danger">{fileError}</p> : null}
          {fileCid ? (
            <div className="mt-3 space-y-2 text-sm">
              <p className="break-all rounded-lg bg-canvas p-2 font-mono text-xs text-fg">{fileCid}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyCid()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:text-fg"
                >
                  {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                  {copied ? (ko ? "복사됨" : "Copied") : (ko ? "CID 복사" : "Copy CID")}
                </button>
                {gatewayUrl ? (
                  <a
                    href={gatewayUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:text-fg"
                  >
                    {ko ? "게이트웨이에서 열기" : "Open on gateway"}
                  </a>
                ) : null}
              </div>
              <p className="break-all text-xs text-fg-3">{toIpfsUri(fileCid)}</p>
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-line bg-card p-4">
          <h3 className="text-sm font-bold text-fg">{ko ? "CID 확인 · 검증하며 가져오기" : "Inspect CID · verified fetch"}</h3>
          <label className="mt-3 block">
            <span className="sr-only">{ko ? "CID 입력" : "CID input"}</span>
            <input
              value={cidInput}
              onChange={(event) => onParse(event.currentTarget.value)}
              placeholder="bafkrei… / ipfs://… / https://ipfs.io/ipfs/…"
              className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 font-mono text-xs text-fg"
            />
          </label>
          {parseFailed ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {ko ? "CID 형식이 올바르지 않아요." : "That is not a valid CID."}
            </p>
          ) : null}
          {parsed ? (
            <div className="mt-3 space-y-2 text-sm text-fg-2">
              <details className="rounded-xl border border-line bg-panel px-3 py-2">
                <summary className="cursor-pointer text-xs font-semibold text-fg-2">
                  {ko ? "개발자 상세 (CID 코덱 · 해시 규격)" : "Developer details (CID codec · hash spec)"}
                </summary>
                <p className="mt-1.5 text-xs leading-5 text-fg-2">
                  CID v{parsed.version} · {ko ? "코덱" : "codec"} {parsed.codecName}(0x{parsed.codecCode.toString(16)}) · {ko ? "해시" : "hash"} {parsed.hashName}
                </p>
              </details>
              <button
                type="button"
                onClick={() => void onFetch()}
                disabled={fetchState.kind === "loading"}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-60"
              >
                {fetchState.kind === "loading"
                  ? <span aria-hidden className="inline-block h-2 w-4 rounded-full bg-on-accent/80 motion-safe:animate-pulse motion-reduce:animate-none" />
                  : <Download size={15} aria-hidden />}
                {ko ? "검증하며 가져오기" : "Fetch with verification"}
              </button>
              {fetchState.kind === "loading" ? (
                <p role="status" className="text-xs text-fg-3">
                  {ko ? "게이트웨이에서 블록을 받아 해시를 대조하는 중이에요…" : "Fetching blocks from gateways and checking hashes…"}
                </p>
              ) : null}
              {fetchState.kind === "error" ? (
                <p role="alert" className="text-sm text-danger">{fetchState.message}</p>
              ) : null}
              {fetchState.kind === "done" ? (
                <div className="space-y-2">
                  <p role="status" className="text-xs leading-5 text-fg-2">
                    {formatBytes(fetchState.byteLength)} {ko ? "를 검증해 가져왔어요." : "fetched and verified."} {fetchState.verifyNote}
                  </p>
                  <a
                    href={fetchState.blobUrl}
                    download={`ipfs-${parsed.cid}`}
                    className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:text-fg"
                  >
                    {ko ? "파일로 저장" : "Save as file"}
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
