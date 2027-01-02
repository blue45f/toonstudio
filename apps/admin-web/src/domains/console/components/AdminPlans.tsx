import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  adminButtonClass,
  adminFetch,
  centsToWon,
  formatNum,
  formatWon,
  wonToCents,
  type AdminApiError,
  type Plan,
} from "../../../platform/http/admin-console-client";
import { useAdminMutationAllowed } from "../../../platform/http/admin-gate-state";
import { useT } from "../../../shared/lib/i18n";
import { useBilingual } from "../../../shared/lib/i18n-bilingual-copy";

import {
  AdminEmptyState,
  AdminNotice,
  AdminSpinner,
  Field,
  adminInputClass,
} from "./admin-ui";
import {
  AdminMembershipOperations,
  AdminMembershipPolicy,
  AdminPaidOperationsToggle,
} from "./AdminMembershipPolicy";
import { AdminOperationsPulseBar } from "./AdminOperationsPulseBar";

const planFormSchema = z.object({
  code: z.string().trim().min(1, "Code & name are required."),
  name: z.string().trim().min(1, "Code & name are required."),
  description: z.string(),
  intervalDays: z.string(),
  priceWon: z.string(),
  perks: z.string(),
  isActive: z.boolean(),
});

type PlanFormValues = z.infer<typeof planFormSchema>;

const emptyDraft: PlanFormValues = {
  code: "",
  name: "",
  description: "",
  intervalDays: "30",
  priceWon: "",
  perks: "",
  isActive: true,
};

function toDraft(plan: Plan): PlanFormValues {
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description ?? "",
    intervalDays: String(plan.intervalDays ?? 30),
    priceWon: String(centsToWon(plan.priceCents)),
    perks: (plan.perks ?? []).join(", "),
    isActive: plan.isActive,
  };
}
export function AdminPlans({ uid }: { uid: string }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const t = useT();
  const bt = useBilingual("AdminPlans");
  const canWrite = useAdminMutationAllowed(uid);
  const mutationActor = useRef<{ uid: string } | null>(null);
  // The resolver can complete asynchronously after a role or account change.
  // Recheck the committed actor immediately before starting a write.
  useLayoutEffect(() => {
    mutationActor.current = canWrite ? { uid } : null;
    return () => { mutationActor.current = null; };
  }, [canWrite, uid]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: emptyDraft,
  });

  const load = useCallback(() => {
    setError(null);
    adminFetch<{ items: Plan[] }>("/plans", uid)
      .then((d) => setPlans(d.items))
      .catch((e: AdminApiError) => setError(e.message));
  }, [uid]);

  useEffect(() => {
    setPlans(null);
    load();
  }, [load]);

  useEffect(() => {
    setEditing(null);
    setFormError(null);
  }, [canWrite, uid]);

  const openNew = () => {
    if (!canWrite) return;
    setFormError(null);
    reset(emptyDraft);
    setEditing({});
  };

  const openEdit = (plan: Plan) => {
    if (!canWrite) return;
    setFormError(null);
    reset(toDraft(plan));
    setEditing({ id: plan.id });
  };

  const close = () => {
    setEditing(null);
    setFormError(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    const authority = mutationActor.current;
    if (!authority || authority.uid !== uid || !editing) {
      event.preventDefault();
      return;
    }
    return handleSubmit(async (values) => {
      if (mutationActor.current !== authority) return;
      setFormError(null);
      try {
        await adminFetch("/plans", uid, {
          method: "POST",
          body: JSON.stringify({
            id: editing?.id,
            code: values.code.trim(),
            name: values.name.trim(),
            description: values.description.trim(),
            intervalDays: Number(values.intervalDays) || 30,
            currency: "KRW",
            priceCents: wonToCents(Number(values.priceWon)),
            perks: values.perks.split(",").map((p) => p.trim()).filter(Boolean),
            isActive: values.isActive,
          }),
        });
        if (mutationActor.current !== authority) return;
        setEditing(null);
        load();
      } catch (e) {
        if (mutationActor.current === authority) setFormError((e as AdminApiError).message);
      }
    })(event);
  };

  const validationError = errors.code?.message ?? errors.name?.message ?? null;

  return (
    <div className="flex flex-col gap-5">
      {!canWrite && (
        <p className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2" role="status">
          {bt("읽기 전용: 요금제와 운영 정보를 조회할 수 있어요. 변경은 관리자만 할 수 있어요.", "Read-only: you can inspect plans and operations. Only administrators can make changes.")}
        </p>
      )}
      {error ? (
        <AdminNotice
          title={t("admin.plans.loadError")}
          body={error}
          onRetry={load}
          retryLabel={t("admin.ui.retry")}
        />
      ) : !plans ? (
        <AdminSpinner />
      ) : (
        <>
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-fg">
              {t("admin.plans.count").replace("{count}", formatNum(plans.length))}
            </h2>
            {canWrite && !editing && (
              <button className={adminButtonClass("accent")} onClick={openNew}>
                <Plus size={15} /> {t("admin.plans.new")}
              </button>
            )}
          </div>

          {canWrite && editing && (
            <form
              className="grid grid-cols-1 gap-3 rounded-2xl border border-line-strong bg-panel p-5 sm:grid-cols-2"
              onSubmit={submit}
            >
              <div className="flex items-center justify-between sm:col-span-2">
                <h3 className="text-sm font-semibold text-fg">{editing.id ? t("admin.plans.edit") : t("admin.plans.new")}</h3>
                <button type="button" aria-label="Close" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-3 hover:text-fg" onClick={close}>
                  <X size={16} />
                </button>
              </div>
              <Field label={t("admin.plans.code")}>
                <input className={adminInputClass} {...register("code")} />
              </Field>
              <Field label={t("admin.plans.name")}>
                <input className={adminInputClass} {...register("name")} />
              </Field>
              <Field label={t("admin.plans.description")} full>
                <input className={adminInputClass} {...register("description")} />
              </Field>
              <Field label={t("admin.plans.interval")}>
                <input type="number" min={1} className={adminInputClass} {...register("intervalDays")} />
              </Field>
              <Field label={t("admin.plans.price")}>
                <input type="number" min={0} className={adminInputClass} {...register("priceWon")} />
              </Field>
              <Field label={t("admin.plans.perks")} full>
                <input className={adminInputClass} {...register("perks")} placeholder={t("admin.plans.perksPlaceholder")} />
              </Field>
              <label className="flex items-center gap-2 text-sm text-fg-2">
                <input type="checkbox" {...register("isActive")} />
                {t("admin.plans.active")}
              </label>
              <div className="flex items-center justify-end gap-2 sm:col-span-2">
                {(validationError || formError) && (
                  <span role="alert" className="mr-auto text-xs text-bad">{validationError ?? formError}</span>
                )}
                <button type="button" className={adminButtonClass("ghost")} onClick={close}>
                  {t("admin.plans.cancel")}
                </button>
                <button type="submit" className={adminButtonClass("accent")} disabled={!canWrite || isSubmitting}>
                  {isSubmitting ? t("admin.plans.saving") : t("admin.plans.save")}
                </button>
              </div>
            </form>
          )}

          {plans.length === 0 ? (
            <AdminEmptyState title={t("admin.plans.empty")}>
              {canWrite && <button type="button" className={adminButtonClass("accent")} onClick={openNew}>
                <Plus size={15} /> {t("admin.plans.new")}
              </button>}
            </AdminEmptyState>
          ) : (
            <>
              <AdminOperationsPulseBar
                title={bt("요금제 카탈로그 활성 분포", "Plan catalog status mix")}
                alertActive={plans.every((p) => !p.isActive)}
                segments={[
                  { id: "active", label: bt("활성 플랜", "Active"), count: plans.filter((p) => p.isActive).length, tone: "good" },
                  { id: "paid", label: bt("유료 과금", "Paid"), count: plans.filter((p) => p.priceCents > 0).length, tone: "warn" },
                  { id: "inactive", label: bt("비활성", "Inactive"), count: plans.filter((p) => !p.isActive).length, tone: "muted" },
                ]}
              />
              <div className="overflow-x-auto rounded-2xl border border-line">
              <table className="w-full text-sm">
              <thead className="bg-raised/50 text-left text-xs text-fg-3">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">{t("admin.plans.tableHeaderPlan")}</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">{t("admin.plans.tableHeaderPrice")}</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">{t("admin.plans.tableHeaderPerks")}</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">{t("admin.plans.tableHeaderStatus")}</th>
                  {canWrite && <th scope="col" className="px-4 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.id} className="border-t border-line">
                    <td className="px-4 py-3">
                      <div className="font-medium text-fg">{plan.name}</div>
                      <div className="text-xs text-fg-3">{plan.code}</div>
                    </td>
                    <td className="px-4 py-3 text-fg-2">
                      <span className="numeral">{formatWon(plan.priceCents)}</span>
                      <span className="text-fg-3"> / {formatNum(plan.intervalDays)}</span>
                    </td>
                    <td className="px-4 py-3 text-fg-3">{(plan.perks ?? []).length}</td>
                    <td className="px-4 py-3">
                      <span className={plan.isActive ? "text-good" : "text-fg-3"}>
                        {plan.isActive ? t("admin.plans.statusActive") : t("admin.plans.statusInactive")}
                      </span>
                    </td>
                    {canWrite && <td className="px-4 py-3 text-right">
                      <button className={adminButtonClass("ghost")} onClick={() => openEdit(plan)}>
                        <Pencil size={13} /> {t("admin.plans.tableHeaderAction")}
                      </button>
                    </td>}
                  </tr>
                ))}
              </tbody>
              </table>
              </div>
            </>
          )}
        </>
      )}

      <AdminMembershipPolicy
        uid={uid}
        paidOperationsSlot={<AdminPaidOperationsToggle uid={uid} />}
      />
      <AdminMembershipOperations uid={uid} />
    </div>
  );
}
