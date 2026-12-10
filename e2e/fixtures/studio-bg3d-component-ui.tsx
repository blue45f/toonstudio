import { StrictMode, Suspense, useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";

import { SessionProvider } from "@/domains/auth/public/session/auth-session";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { StudioBackground3D, type StudioBackground3DProps } from "@/domains/creator/bg3d/StudioBackground3D";
import { StudioDocumentRuntimeBoundary } from "@/domains/creator/studio-router/StudioDocumentRuntimeBoundary";

// 제품 entry의 전역 스타일 순서를 유지하되 main/App과 전체 Studio host는 가져오지 않는다.
import "@/app/styles/globals.css";
import "@/app/styles/studio-overlay-stacking.css";
import "@/app/styles/design-themes.css";
import "@/app/styles/sitewide-visual-ux.css";
import "@/app/styles/mobile-first-shell.css";
import "@/app/styles/unified-theme-contract.css";
import "@/app/styles/product-journey-readability.css";
import "@/app/styles/reference-visual-system.css";
import "@/app/styles/atelier-motion.css";
import "@/app/styles/ink-motion.css";
import "@/app/styles/atelier-depth-stages.css";
import "@/app/styles/spectrum-editorial-theme.css";
import "@/app/styles/responsive-device-harmony.css";
import "@/shared/styles/studio-route.css";

const FIXTURE_PATH = "/studio/bg3d-component-fixture";
const DEFAULT_DOCUMENT_ID = "default";
const DOCUMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;

type FixtureDocumentResolution =
  | { readonly valid: true; readonly documentId: string; readonly profile: "default" | "low-quality" }
  | { readonly valid: false; readonly message: string };

function readFixtureDocument(search: string): FixtureDocumentResolution {
  const query = new URLSearchParams(search);
  const values = query.getAll("document"), profiles = query.getAll("profile");
  const documentId = values.length === 0 ? DEFAULT_DOCUMENT_ID : values[0];
  if (values.length > 1 || !documentId || !DOCUMENT_ID_PATTERN.test(documentId)) {
    return {
      valid: false,
      message: "document는 한 번만 지정하며, 영문·숫자로 시작하는 1~64자의 영문·숫자·밑줄·하이픈만 사용할 수 있습니다. 빈 값이나 잘못된 값은 기본 문서로 바꾸지 않습니다.",
    };
  }
  const profile = profiles.length === 0 ? "default" : profiles[0];
  if (profiles.length > 1 || (profile !== "default" && profile !== "low-quality")) {
    return { valid: false, message: "profile은 default 또는 low-quality를 한 번만 지정할 수 있습니다." };
  }
  return { valid: true, documentId, profile };
}

// 원고 수신자가 없는 보조 화면에서는 프로젝트 복구 권한을 승인하지 않는다.
const rejectRecoveryAccess: StudioBackground3DProps["validateRecoveryAccess"] = async () => false;

// e2e는 제품 Tailwind source에서 제외되어 있으므로 보조 안내만 inline style을 사용한다.
const frameStyle: CSSProperties = {
  boxSizing: "border-box",
  minHeight: "100svh",
  width: "100%",
  padding: "24px",
  background: "var(--color-canvas)",
  color: "var(--color-fg)",
  fontFamily: "var(--font-sans)",
  lineHeight: 1.6,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
};

const reopenButtonStyle: CSSProperties = {
  minHeight: "44px",
  minWidth: "44px",
  padding: "10px 16px",
  border: "1px solid var(--color-line-strong)",
  borderRadius: "8px",
  background: "var(--color-raised)",
  color: "var(--color-fg)",
  font: "inherit",
  cursor: "pointer",
};

function FixtureFrame({
  documentKey,
  editorOpen = false,
  children,
}: {
  readonly documentKey: string;
  readonly editorOpen?: boolean;
  readonly children: ReactNode;
}) {
  const session = useSession();
  return (
    <main
      data-testid="bg3d-component-fixture"
      data-document-key={documentKey}
      data-editor-open={String(editorOpen)}
      data-session-ready={String(session.ready)}
      data-session-status={session.status}
      style={frameStyle}
    >
      <div style={{ maxWidth: "720px", margin: "0 auto", display: "grid", gap: "16px" }}>
        <h1 style={{ fontSize: "24px", fontWeight: 700 }}>BG3D 컴포넌트 보조 검증</h1>
        <p>
          실제 BG3D 편집기와 제품 렌더러·실행 취소·모델·재질 저장 경로를 직접 사용합니다.
          전체 /studio/bg3d 화면의 UI 검증을 대체하지 않습니다.
        </p>
        <p>
          문서 영구 저장, 로그인, 팀 권한, 부모 원고 삽입 및 외부 API의 실제 서버 통과는
          이 화면의 검증 범위에 포함되지 않습니다. 원고 삽입 요청은 수신자가 없어 거절합니다.
        </p>
        <p>
          닫기·다시 열기는 현재 페이지의 편집 세션 동작입니다.
          다시 열린 장면만으로 문서의 영구 저장 성공을 판정하지 않습니다.
        </p>
        <p>검사 문서: <code>{documentKey || "유효한 문서 없음"}</code></p>
        {children}
      </div>
    </main>
  );
}

function FixtureEditor({ documentKey }: { readonly documentKey: string }) {
  const [open, setOpen] = useState(true);
  const [insertionRejected, setInsertionRejected] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const reopen = useCallback(() => {
    setInsertionRejected(false);
    setOpen(true);
  }, []);
  const rejectInsertion = useCallback<StudioBackground3DProps["onInsert"]>(() => {
    setInsertionRejected(true);
    return false;
  }, []);

  return (
    <FixtureFrame documentKey={documentKey} editorOpen={open}>
      {insertionRejected ? (
        <p role="status">부모 원고 수신자가 없어 삽입을 거절했습니다. 원고 저장 성공으로 처리하지 않았습니다.</p>
      ) : null}
      {!open ? (
        <button type="button" onClick={reopen} style={reopenButtonStyle}>
          3D 편집기 다시 열기
        </button>
      ) : null}
      <Suspense fallback={<p role="status">실제 BG3D 편집기 패널을 여는 중입니다.</p>}>
        <StudioBackground3D
          open={open}
          sharedStageSessionScopeKey={documentKey}
          recoveryScope={null}
          validateRecoveryAccess={rejectRecoveryAccess}
          onClose={close}
          onInsert={rejectInsertion}
        />
      </Suspense>
    </FixtureFrame>
  );
}

type EnginePrecondition =
  | { readonly status: "pending" }
  | { readonly status: "verified"; readonly authority: "sqlite-opfs"; readonly previous: "webgl2" | "webgpu"; readonly readback: "webgpu" }
  | { readonly status: "failed"; readonly error: string };

/** 새 페이지의 실제 엔진 preference만 준비한다. 저품질은 이어서 제품 버튼으로 선택한다. */
function FixtureEnginePrecondition({ documentKey, children }: { readonly documentKey: string; readonly children: ReactNode }) {
  const [state, setState] = useState<EnginePrecondition>({ status: "pending" });
  useEffect(() => {
    let current = true;
    void (async () => {
      const { acquireProductStudioUiPreferencesRepository } = await import("@/domains/creator/studio-ui-preferences-sqlite");
      const repository = await acquireProductStudioUiPreferencesRepository();
      if (!current) return;
      const previous = await repository.loadBg3dEnginePreference();
      if (!current) return;
      await repository.saveBg3dEnginePreference("webgpu");
      if (!current) return;
      const readback = await repository.loadBg3dEnginePreference();
      if (!current) return;
      if (readback !== "webgpu") throw new Error("실제 SQLite 엔진 preference를 다시 읽어 확인하지 못했습니다.");
      setState({ status: "verified", authority: repository.authority, previous, readback });
    })().catch((cause: unknown) => {
      if (current) setState({ status: "failed", error: cause instanceof Error ? cause.message : "엔진 preference 준비에 실패했습니다." });
    });
    // repository와 DB 수명은 제품이 공유한다. 이 fixture가 닫지 않고 늦은 완료만 차단한다.
    return () => { current = false; };
  }, []);
  return <div data-testid="bg3d-component-engine-precondition" data-status={state.status}
    data-store={state.status === "verified" ? state.authority : undefined} data-document-key={documentKey}
    data-previous={state.status === "verified" ? state.previous : undefined}
    data-readback={state.status === "verified" ? state.readback : undefined}>
    {state.status === "verified" ? <>
      <p style={{ margin: 0, padding: "8px", wordBreak: "keep-all" }}>
        보조 검증 설정: 실제 SQLite에 WebGPU 선호를 기록하고 재조회했습니다. 저품질과 WebGL2는 제품 버튼으로 직접 선택합니다.
      </p>
      {children}
    </> : <FixtureFrame documentKey={documentKey}>
      <p role={state.status === "failed" ? "alert" : "status"}>
        {state.status === "failed" ? state.error : "실제 SQLite 엔진 preference를 준비하고 재조회하는 중입니다. 완료 전에는 편집기를 열지 않습니다."}
      </p>
    </FixtureFrame>}
  </div>;
}

function FixtureRoute() {
  const location = useLocation();
  const session = useSession();
  const resolution = readFixtureDocument(location.search);

  if (location.pathname !== FIXTURE_PATH && location.pathname !== `${FIXTURE_PATH}/`) {
    return (
      <FixtureFrame documentKey="">
        <p role="alert">보조 검증 경로를 벗어났습니다. 이 entry에는 제품의 전체 라우터가 없습니다.</p>
        <a href={FIXTURE_PATH} style={{ minHeight: "44px", display: "inline-flex", alignItems: "center" }}>
          BG3D 보조 검증으로 돌아가기
        </a>
      </FixtureFrame>
    );
  }
  if (!resolution.valid) {
    return <FixtureFrame documentKey=""><p role="alert">{resolution.message}</p></FixtureFrame>;
  }

  // 문서 또는 실제 인증 주체가 바뀌면 제품 runtime boundary가 편집기 전체 수명을 교체한다.
  const documentKey = JSON.stringify([
    "bg3d-component-fixture",
    resolution.documentId,
    session.data?.user.id ?? null,
  ]);
  if (!session.ready) {
    return <FixtureFrame documentKey={documentKey}><p role="status">제품 세션 상태를 확인하는 중입니다.</p></FixtureFrame>;
  }

  return (
    <StudioDocumentRuntimeBoundary documentKey={documentKey}>
      {resolution.profile === "low-quality" ? <FixtureEnginePrecondition key={documentKey} documentKey={documentKey}>
        <FixtureEditor documentKey={documentKey} />
      </FixtureEnginePrecondition> : <FixtureEditor documentKey={documentKey} />}
    </StudioDocumentRuntimeBoundary>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("BG3D 컴포넌트 보조 검증을 마운트할 #root가 없습니다.");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <FixtureRoute />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
