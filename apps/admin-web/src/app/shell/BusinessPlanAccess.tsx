import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { loadAdminIdentity, type AdminIdentity } from "../../platform/http/admin-identity";

const BusinessPlanBoard = lazy(() =>
  import("../../domains/business-plan/BusinessPlanBoard").then((module) => ({ default: module.BusinessPlanBoard })),
);

type Access = { phase: "checking" | "ready" | "denied"; actor: AdminIdentity | null; error: string };

/** 서버에서 활성 관리자임을 확인한 동안에만 사업 자료를 표시한다. */
export function BusinessPlanAccess() {
  const [access, setAccess] = useState<Access>({ phase: "checking", actor: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  const sequence = useRef(0);

  useEffect(() => {
    let active = true;
    let deniedByBoard = false;
    let controller: AbortController | undefined;
    const check = () => {
      if (deniedByBoard) return;
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      const current = ++sequence.current;
      setAccess((previous) => ({ ...previous, phase: "checking", error: "" }));
      void loadAdminIdentity(signal).then((actor) => {
        if (actor.role !== "admin" && actor.role !== "operator") throw new Error("사업계획서는 별도 권한을 받은 활성 관리자나 운영자 계정만 이용할 수 있어요.");
        if (active && current === sequence.current && !signal.aborted) {
          setAccess({ phase: "ready", actor, error: "" });
        }
      }).catch((cause: unknown) => {
        if (active && current === sequence.current && !signal.aborted) {
          setAccess({ phase: "denied", actor: null, error: cause instanceof Error ? cause.message : "관리자 권한을 확인하지 못했어요." });
        }
      });
    };
    const visibilityChanged = () => {
      if (deniedByBoard) return;
      if (document.visibilityState === "visible") check();
      else {
        controller?.abort();
        sequence.current += 1;
        setAccess((previous) => ({ ...previous, phase: "checking" }));
      }
    };
    const boardDenied = () => {
      deniedByBoard = true;
      controller?.abort();
      sequence.current += 1;
      setAccess({ phase: "denied", actor: null, error: "사업계획서 접근 권한을 확인할 수 없어요. 로그인 상태와 관리자 권한을 다시 확인해 주세요." });
    };
    check();
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    window.addEventListener("toonstudio:auth-session-changed", check);
    window.addEventListener("toonstudio:business-plan-access-denied", boardDenied);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      active = false;
      controller?.abort();
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      window.removeEventListener("toonstudio:auth-session-changed", check);
      window.removeEventListener("toonstudio:business-plan-access-denied", boardDenied);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [attempt]);

  return <section className="admin-business-plan-access" aria-label="사업계획서 관리자 권한 확인">
    {access.phase === "checking" && <p role="status">서버에서 관리자 권한을 확인하고 있어요.</p>}
    {access.phase === "denied" && <div className="policy-alert" role="alert">
      <p>{access.error}</p>
      <button type="button" onClick={() => setAttempt((value) => value + 1)}>관리자 권한 다시 확인</button>
    </div>}
    {access.actor && <div hidden={access.phase !== "ready"} inert={access.phase !== "ready"}>
      <Suspense fallback={<p role="status">사업계획서 화면을 불러오고 있어요.</p>}>
        <BusinessPlanBoard key={`${access.actor.id}:${access.actor.role}`} userIdentity={access.actor.id} />
      </Suspense>
    </div>}
  </section>;
}
