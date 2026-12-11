import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import {
  BTN_BASE,
  BTN_DANGER,
  BTN_DANGER_QUIET,
  BTN_GHOST,
  BTN_ICON,
  BTN_ICON_ON_DARK,
  BTN_INVERSE,
  BTN_INVERSE_QUIET,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_SIZE,
} from "./tokens";

const VARIANT = {
  primary: BTN_PRIMARY,
  secondary: BTN_SECONDARY,
  ghost: BTN_GHOST,
  danger: BTN_DANGER,
  dangerQuiet: BTN_DANGER_QUIET,
  inverse: BTN_INVERSE,
  inverseQuiet: BTN_INVERSE_QUIET,
} as const;

export type ButtonVariant = keyof typeof VARIANT;
export type ButtonSize = keyof typeof BTN_SIZE;

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  /**
   * How much the action weighs: `primary` for the one a view is about,
   * `secondary` next to it, `ghost` for the rest; `danger` for what takes
   * something away. `inverse` and `inverseQuiet` are the first two on the
   * account panel.
   */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * The button is working: it shows a spinner, says so to assistive
   * technology and cannot be pressed again. For the moment a wallet is asked
   * to sign.
   */
  loading?: boolean;
  /** An icon before the label. A loading button shows its spinner instead. */
  icon?: ReactNode;
  /** Take the whole width of its container. */
  block?: boolean;
  /** Layout only (margins, grid placement): how it looks is the variant's. */
  className?: string;
};

/**
 * A button of the design system.
 *
 * A disabled button cannot be focused or hovered, so it cannot explain
 * itself: whoever disables one puts the reason in words next to it.
 */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  block = false,
  className = "",
  disabled,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${BTN_BASE} ${BTN_SIZE[size]} ${VARIANT[variant]} ${block ? "w-full" : ""} ${className}`}
    >
      {loading ? (
        <LoaderCircle aria-hidden className="size-[1.15em] animate-spin motion-reduce:animate-none" />
      ) : (
        icon !== undefined && (
          <span aria-hidden className="inline-flex [&>svg]:size-[1.15em]">
            {icon}
          </span>
        )
      )}
      {children}
    </button>
  );
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "aria-label"> & {
  /** What the button does: an icon alone says nothing to a screen reader. */
  label: string;
  /** For a button on the account panel or on a toast. */
  onDark?: boolean;
  className?: string;
};

/** A button that is an icon. Its label is read out, and shown on hover. */
export function IconButton({
  label,
  onDark = false,
  className = "",
  type = "button",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      className={`${onDark ? BTN_ICON_ON_DARK : BTN_ICON} ${className}`}
    >
      <span aria-hidden className="inline-flex [&>svg]:size-[1.125rem]">
        {children}
      </span>
    </button>
  );
}
