import { Delete } from "lucide-react";
import { type Ref, useSyncExternalStore } from "react";

import { MerchantBadge } from "@/components/pages/SubscriptionsPage";
import { useT } from "@/i18n";
import { AMOUNT_MAX, PAD, type PadKey } from "@/lib/keypad";
import { RollingDigits } from "@/ui/RollingDigits";
import { FOCUS } from "@/ui/tokens";

import "./send.css";

// The pieces of "Enviar": the people the account paid lately, a tap away;
// whom the money goes to; the amount, large; and on a phone, the keypad that
// writes it.

/** A phone's screen: below 640 px, where a dialog is a sheet. */
const PHONE = "(max-width: 639.98px)";

function onPhoneChange(listener: () => void): () => void {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the screen is a phone's. */
export function usePhone(): boolean {
  return useSyncExternalStore(onPhoneChange, () => window.matchMedia(PHONE).matches);
}

/** An address said short: its start and its end. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 14)}…${address.slice(-6)}`;
}

/** A round badge for an address: its colour comes from the address, its letters are its last two. */
function AddressBadge({ address, size }: { address: string; size: string }) {
  return <MerchantBadge keyHash={address} name="" initials={address.slice(-2).toUpperCase()} size={size} />;
}

/** The people the account sent money to lately. Nothing when there are none. */
export function RecentRecipients({
  addresses,
  onPick,
}: {
  addresses: readonly string[];
  onPick(address: string): void;
}) {
  const t = useT();
  if (addresses.length === 0) return null;
  return (
    <section aria-labelledby="send-recents" className="flex flex-col gap-1.5">
      <h3 id="send-recents" className="text-small font-semibold text-ink">
        {t.send.recents}
      </h3>
      <ul className="recents">
        {addresses.map((address) => (
          <li key={address}>
            <button
              type="button"
              className={`recent ${FOCUS}`}
              aria-label={t.send.recentLabel(shortAddress(address))}
              onClick={() => onPick(address)}
            >
              <AddressBadge address={address} size="size-12" />
              <span aria-hidden className="recent-name">
                …{address.slice(-6)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whom the money goes to, above the amount, and the way back to change it. */
export function RecipientChip({ address, onChange }: { address: string; onChange(): void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 rounded-full border border-line bg-sunken py-1.5 pl-1.5 pr-1.5">
      <AddressBadge address={address} size="size-9" />
      <span className="min-w-0 flex-1 truncate text-small font-semibold text-ink">{t.send.to(shortAddress(address))}</span>
      <button
        type="button"
        onClick={onChange}
        className={`shrink-0 rounded-full px-3 py-2 text-small font-semibold text-brand-ink hover:bg-brand-soft ${FOCUS}`}
      >
        {t.send.change}
      </button>
    </div>
  );
}

/**
 * The amount to send, large. It is an input, with its label, its caret and
 * whatever the keyboard types; what shows is drawn over it, each digit rising
 * into place (`send.css`). With the keypad, the phone's own keyboard stays
 * away. It turns green once the payment is on its way.
 */
export function BigAmount({
  id,
  value,
  onChange,
  keypad,
  sending,
  invalid,
  describedBy,
  inputRef,
}: {
  id: string;
  value: string;
  onChange(value: string): void;
  keypad: boolean;
  sending: boolean;
  invalid: boolean;
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className={`big-amount${sending ? " is-sending" : ""}`}>
      <input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\s+/g, ""))}
        inputMode={keypad ? "none" : "decimal"}
        autoComplete="off"
        spellCheck={false}
        maxLength={AMOUNT_MAX}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-empty={value === "" || undefined}
        className="big-amount-input"
      />
      <span aria-hidden className="big-amount-over">
        <span className="big-amount-sign">$</span>
        <RollingDigits text={value} from="left" />
        {value === "" && <span className="big-amount-zero">0</span>}
      </span>
    </div>
  );
}

/** The keypad: digits, the separator of the language and a key that deletes. */
export function Keypad({ separator, onKey }: { separator: "," | "."; onKey(key: PadKey): void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t.send.keypad} className="keypad">
      {PAD.map((key) => (
        <button
          key={key}
          type="button"
          className={`keypad-key ${FOCUS}`}
          aria-label={key === "back" ? t.send.erase : undefined}
          // A tap leaves the focus, and the caret, in the amount.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onKey(key)}
        >
          {key === "back" ? <Delete aria-hidden className="size-6" /> : key === "sep" ? separator : key}
        </button>
      ))}
    </div>
  );
}
