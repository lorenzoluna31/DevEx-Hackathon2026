import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { useToasts } from "@/components/Toasts";
import { useT } from "@/i18n";

import { IconButton } from "./Button";

type CopyButtonProps = {
  /** What goes to the clipboard: the whole text, however short it is shown. */
  text: string;
  /** What the button copies, for whoever cannot see it. */
  label: string;
  /** For a button on the account panel. */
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
      toasts.push({ kind: "success", title: t.common.copied });
    } catch {
      toasts.push({ kind: "error", title: t.wallet.copyFailed });
    }
  };

  return (
    <IconButton label={label} onDark={onDark} onClick={copy}>
      {copied ? <Check /> : <Copy />}
    </IconButton>
  );
}
