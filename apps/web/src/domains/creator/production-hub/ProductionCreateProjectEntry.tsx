import { useEffect, useRef, useState, type ComponentType } from "react";
import { Plus } from "lucide-react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 실제 생성 UI와 SQLite는 사용자가 생성 화면을 연 뒤에만 불러온다. */
export function ProductionCreateProjectEntry({ actorId, first = false }: { readonly actorId: string; readonly first?: boolean }) {
  const bt = useBilingual("ProductionCreateProjectEntry"), alive = useRef(true);
  const [Dialog, setDialog] = useState<ComponentType<{ readonly actorId: string; readonly onClose: () => void }> | null>(null);
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const show = async () => {
    if (loading) return;
    if (Dialog) { setOpen(true); return; }
    setLoading(true); setError(false);
    try {
      const module = await import("./ProductionCreateProjectDialog");
      if (alive.current) { setDialog(() => module.ProductionCreateProjectDialog); setOpen(true); }
    } catch { if (alive.current) setError(true); }
    finally { if (alive.current) setLoading(false); }
  };
  return <div className="space-y-2">
    <button type="button" aria-haspopup="dialog" aria-busy={loading} disabled={loading} onClick={() => void show()}
      className={buttonClass(first ? { size: "sm", className: "min-h-11 gap-2" } : { variant: "outline", size: "lg", className: "min-h-11 gap-2" })}>
      <Plus className="size-4" aria-hidden="true" />{loading ? bt("불러오는 중…", "Loading…") : bt("내 작품 연결하기", "Connect my work")}
    </button>
    {error ? <p role="alert" className="text-xs text-bad">{bt("연결할 작품을 불러오지 못했어요. 다시 눌러 주세요.", "Could not open the work picker. Try again.")}</p> : null}
    {Dialog && open ? <Dialog actorId={actorId} onClose={() => setOpen(false)} /> : null}
  </div>;
}
