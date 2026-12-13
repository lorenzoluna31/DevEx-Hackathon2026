import { useState, type ReactNode } from "react";

import { QrCode } from "@/components/app/QrCode";
import { BigAmount, Keypad, RecentRecipients, RecipientChip } from "@/components/app/SendParts";
import { LeatherWallet, type LeatherWalletProps, type WalletCard } from "@/components/home/LeatherWallet";
import { MonthlyCard } from "@/components/home/MonthlyCard";
import { MerchantBadge } from "@/components/pages/SubscriptionsPage";
import { useHiddenBalance } from "@/hooks/useHiddenBalance";
import { useT } from "@/i18n";
import { pressKey } from "@/lib/keypad";
import { TTEST_TOKEN } from "@/lib/onesign";
import { Button } from "@/ui/Button";
import { LogoMark } from "@/ui/Logo";
import { Notice } from "@/ui/Notice";
import { SlideToConfirm } from "@/ui/SlideToConfirm";
import { type Success, SuccessOverlay } from "@/ui/SuccessOverlay";
import { SURFACE } from "@/ui/tokens";

// The development page: the pieces of the app with sample data, in each of
// their states, to look at them without a wallet or a chain. It is not part
// of a production build (`App.tsx`).

const SAMPLE: WalletCard[] = [
  { id: "demo-api-pro", name: "Demo API Pro", caption: "$20,00 cada 5 minutos", seed: "7bc99ed4" },
  { id: "musica-plus", name: "Música Plus", caption: "$8,00 por mes", seed: "musica" },
  { id: "nube-fotos", name: "Nube de fotos", caption: "$3,00 por semana", seed: "nube" },
  { id: "diario-digital", name: "Diario Digital", caption: "$5,00 por mes", seed: "diario" },
  { id: "gimnasio", name: "Gimnasio Centro", caption: "$25,00 por mes", seed: "gimnasio" },
];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The running subscriptions of the "Pagás por mes" samples. */
const monthly = (plans: [string, number, number][]) =>
  plans.map(([puller, dollars, periodMs]) => ({
    state: "active" as const,
    permission: { puller, amount: BigInt(dollars * 1_000_000), periodMs, token: TTEST_TOKEN },
  }));

/** Made-up addresses of the test network, for the people paid lately. */
const RECENT = [
  "addr_test1vq9nq4t6nlzwjr3ntp7693lvzym9hq99eth3gw27sw5vmusd7f3r7",
  "addr_test1vqzn5maymy8yx79dugt5eqdkavs9tz4l7s54ay7gl5ex08qpvy23u",
  "addr_test1vqp54ywcran2mapmsty3q4u7u5k88wspfz8av8ty40ernqq4ca6ej",
  "addr_test1vqgk4scuwh8z0qxex297g0vkaay2r7jn4sz4adcsd8ppkaqw3h3pn",
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    // `min-w-0`: a sample with a long line in it (an address) shrinks to the
    // column instead of widening the page.
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="text-small font-semibold text-ink-3">{title}</h2>
      {children}
    </section>
  );
}

export default function Playground() {
  const t = useT();
  const [hidden, toggle] = useHiddenBalance();
  // The third wallet's balance moves, to watch its digits roll.
  const [moving, setMoving] = useState(1234.5);
  // The slider, against a pretend chain: one that confirms, one that fails.
  const [slides, setSlides] = useState({ ok: 0, fail: 0 });
  const [busy, setBusy] = useState<"ok" | "fail" | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [shownBy, setShownBy] = useState<"ok" | "fail">("ok");
  // "Enviar": the amount, written with the keypad or the keyboard.
  const [sendTo, setSendTo] = useState(RECENT[0]!);
  const [amount, setAmount] = useState("");
  const pretend = (which: "ok" | "fail", point: { x: number; y: number }) => {
    setBusy(which);
    setShownBy(which);
    window.setTimeout(() => {
      setBusy(null);
      if (which === "ok") setSuccess({ title: t.success.sent("$20,00"), body: t.success.sentTo("addr_test1qz…7mk2"), tone: "ok", point });
      // The cancellation fails the first time, and goes through the second.
      else if (slides.fail % 2 === 1) setSuccess({ title: t.success.cancelled, body: t.success.cancelledBody("Demo API Pro"), tone: "brand", point });
      else setSlides((count) => ({ ...count, fail: count.fail + 1 }));
    }, 1500);
  };
  const number = new Intl.NumberFormat(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const wallet = (balance: number, cards: WalletCard[]): LeatherWalletProps => ({
    label: t.home.walletLabel(`$${number.format(balance)}`, cards.length),
    balanceLabel: t.home.balanceLabel,
    balance,
    formatBalance: (value) => `$${number.format(value)}`,
    locale: t.locale,
    unitTag: t.money.dollars,
    hidden,
    onToggleHidden: toggle,
    hideLabel: t.home.hide,
    showLabel: t.home.show,
    topUpLabel: t.home.topUp,
    onTopUp: () => {},
    sendLabel: t.home.send,
    onSend: () => {},
    cards,
    onCardClick: () => {},
    emptyCardLabel: t.home.emptyCard,
    onEmptyCardClick: () => {},
    moreLabel: t.home.more,
    cardLabel: (card) => t.home.cardLabel(card.name, card.caption),
    logo: <LogoMark className="size-[22px]" />,
  });
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-title text-ink">{t.nav.playground}</h1>
      <div className="grid gap-8 md:grid-cols-2">
        <Section title="0">
          <LeatherWallet {...wallet(0, [])} />
        </Section>
        <Section title="2">
          <LeatherWallet {...wallet(60, SAMPLE.slice(0, 2))} />
        </Section>
        <Section title="5">
          <LeatherWallet {...wallet(moving, SAMPLE)} />
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setMoving((value) => value + 20)}>
              +20
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setMoving((value) => Math.max(0, value - 7.25))}>
              −7,25
            </Button>
          </div>
        </Section>
        <Section title="Pagás por mes">
          <MonthlyCard
            hidden={hidden}
            subscriptions={monthly([
              ["musica", 8, 30 * DAY],
              ["nube", 3, 7 * DAY],
              ["diario", 5, 30 * DAY],
              ["gimnasio", 25, 30 * DAY],
              ["peliculas", 6, 30 * DAY],
            ])}
          />
          <MonthlyCard
            hidden={hidden}
            subscriptions={monthly([
              ["7bc99ed4", 20, 5 * MINUTE],
              ["fc6fbdee", 10, MINUTE],
            ])}
          />
        </Section>
        <Section title="Deslizá para confirmar">
          <SlideToConfirm
            key={`ok-${slides.ok}`}
            action="Enviar $20,00"
            busy={busy === "ok"}
            status={t.tx.phase.confirming}
            onConfirm={(point) => pretend("ok", point)}
          />
          <SlideToConfirm
            key={`fail-${slides.fail}`}
            action={t.cancel.confirm}
            tone="danger"
            busy={busy === "fail"}
            status={t.tx.phase.signing}
            onConfirm={(point) => pretend("fail", point)}
          />
          <SuccessOverlay
            success={success}
            onClose={() => {
              setSuccess(null);
              setSlides((count) => ({ ...count, [shownBy]: count[shownBy] + 1 }));
            }}
          />
        </Section>
        <Section title="Enviar">
          <div className={`flex flex-col gap-4 p-4 ${SURFACE}`}>
            <RecentRecipients addresses={RECENT} onPick={setSendTo} />
            <RecipientChip address={sendTo} onChange={() => setAmount("")} />
            <BigAmount
              id="sample-amount"
              value={amount}
              onChange={setAmount}
              keypad
              sending={false}
              invalid={false}
            />
            <Keypad separator="," onKey={(key) => setAmount((value) => pressKey(value, key, ","))} />
          </div>
        </Section>
        <Section title="QR">
          <div className={`flex items-center gap-4 p-4 ${SURFACE}`}>
            <QrCode text="https://onesign.example/subscribe?plan=sample" label="QR" className="size-40" />
            <div className="flex flex-col gap-2">
              {SAMPLE.slice(0, 3).map((card) => (
                <span key={card.id} className="flex items-center gap-2 text-small text-ink">
                  <MerchantBadge keyHash={card.seed ?? card.id} name={card.name} size="size-8" />
                  {card.name}
                </span>
              ))}
            </div>
          </div>
        </Section>
      </div>
      <Section title="Notice / Button">
        <div className="flex flex-col gap-3">
          <Notice kind="info">{t.subscriptions.activating}</Notice>
          <Notice kind="warning">{t.account.backupHint}</Notice>
          <Notice kind="error">{t.errors.TERMS_MISMATCH}</Notice>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">{t.subscribe.button}</Button>
            <Button variant="secondary">{t.home.topUp}</Button>
            <Button variant="dangerQuiet">{t.subscriptions.cancel}</Button>
          </div>
        </div>
      </Section>
    </div>
  );
}
