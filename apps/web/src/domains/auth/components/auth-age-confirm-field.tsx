import { authFormCopy } from "./auth-form-copy";

export function AuthAgeConfirmField({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-start gap-2.5 text-sm leading-6 text-fg-2">
      <input
        type="checkbox"
        className="mt-1 size-5 shrink-0"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {authFormCopy(
          "domains.auth.components.auth.modal",
          "ko",
          "만 14세 이상이에요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.",
        )}
      </span>
    </label>
  );
}
