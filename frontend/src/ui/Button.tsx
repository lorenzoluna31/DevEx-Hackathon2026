import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import {
  BTN_BASE,
  BTN_BLUE_3D,
  BTN_DARK_3D,
  BTN_GLASS,
  BTN_ICON,
  BTN_PINK_3D,
  BTN_REVOKE,
  BTN_SIZE,
} from "./tokens";

const VARIANT = {
  blue: BTN_BLUE_3D,
  pink: BTN_PINK_3D,
  dark: BTN_DARK_3D,
  glass: BTN_GLASS,
  revoke: BTN_REVOKE,
} as const;

export type ButtonVariant = keyof typeof VARIANT;
export type ButtonSize = keyof typeof BTN_SIZE;

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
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
  variant = "blue",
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
  // The pink button is legible at its large size only (see BTN_PINK_3D).
  const sized = BTN_SIZE[variant === "pink" ? "lg" : size];
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${BTN_BASE} ${sized} ${VARIANT[variant]} ${block ? "w-full" : ""} ${className}`}
    >
      {loading ? (
        <LoaderCircle aria-hidden className="size-[1.15em] animate-spin" />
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
  className?: string;
};

/** A button that is an icon. Its label is read out, and shown on hover. */
export function IconButton({ label, className = "", type = "button", children, ...rest }: IconButtonProps) {
  return (
    <button {...rest} type={type} aria-label={label} title={label} className={`${BTN_ICON} ${className}`}>
      <span aria-hidden className="inline-flex [&>svg]:size-[1.125rem]">
        {children}
      </span>
    </button>
  );
}
