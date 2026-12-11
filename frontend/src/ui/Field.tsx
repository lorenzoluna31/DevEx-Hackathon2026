import { CircleAlert } from "lucide-react";
import { useId } from "react";

import { INPUT, LABEL } from "./tokens";

type FieldProps = {
  label: string;
  value: string;
  onChange(value: string): void;
  /** What is wrong with the value, when something is. */
  error?: string | null;
  hint?: string;
  placeholder?: string;
  inputMode?: "decimal" | "text";
  /** Take the focus when the dialog opens. */
  first?: boolean;
};

/**
 * A field of a form: its label always above it, and under it either what is
 * wrong with what was typed or a line that helps.
 */
export function Field({
  label,
  value,
  onChange,
  error = null,
  hint,
  placeholder,
  inputMode = "text",
  first = false,
}: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode={inputMode}
        autoFocus={first}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-invalid={error !== null || undefined}
        aria-describedby={note === undefined ? undefined : `${id}-note`}
        className={`h-11 ${inputMode === "decimal" ? "tabular-nums" : ""} ${INPUT}`}
      />
      {note !== undefined && (
        <p
          id={`${id}-note`}
          className={`flex items-start gap-1.5 text-small ${error !== null ? "font-medium text-bad" : "text-ink-3"}`}
        >
          {error !== null && <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />}
          {note}
        </p>
      )}
    </div>
  );
}
