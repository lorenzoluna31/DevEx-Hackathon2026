import { CircleAlert } from "lucide-react";
import { useId } from "react";

import { RollingDigits } from "./RollingDigits";
import { INPUT, LABEL } from "./tokens";

/** Past this length an amount is shown as the browser draws it (it would scroll). */
const TYPED_MAX = 16;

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
 * wrong with what was typed or a line that helps. In an amount, each digit
 * typed rises into place: the input keeps its own caret and selection, its
 * text unseen, and the same text is drawn over it (`motion.css`).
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
  const amount = inputMode === "decimal";
  // Drawn over the input while it is short; even empty, so that the first
  // digit typed rises too.
  const drawn = amount && value.length <= TYPED_MAX;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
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
          data-typed={(drawn && value !== "") || undefined}
          className={`h-11 ${amount ? "typed-input tabular-nums" : ""} ${INPUT}`}
        />
        {amount && (
          <span className="typed-over text-body text-ink tabular-nums">
            <RollingDigits text={drawn ? value : ""} from="left" />
          </span>
        )}
      </div>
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
