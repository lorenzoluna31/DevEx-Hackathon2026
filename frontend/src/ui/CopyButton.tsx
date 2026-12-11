import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { useToasts } from "@/components/Toasts";
import { useT } from "@/i18n";

type CopyButtonProps = {
  /** What goes to the clipboard: the whole text, however short it is shown. */
  text: string;
  /** What the button copies, for whoever cannot see it. */
  label: string;
  /** For a button on the dark glass of the account card. */
  onDark?: boolean;
};

/** Copies a long identifier, and says that it did. */
export function CopyButton({ text, label, onDark = false }: CopyButtonProps) {
  const t = useT();
  const toasts = useToasts();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1_600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toasts.push({ kind: "success", title: t.wallet.addressCopied });
    } catch {
      toasts.push({ kind: "error", title: t.wallet.copyFailed });
    }
  };

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={copy}
      className={`inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors ${
        onDark
          ? "text-white/80 hover:bg-white/15 hover:text-white focus-visible:outline-white"
          : "text-slate-500 hover:bg-white/80 hover:text-[#0F172A]"
      }`}
    >
      {copied ? <Check aria-hidden className="size-[1.125rem]" /> : <Copy aria-hidden className="size-[1.125rem]" />}
    </button>
  );
}
