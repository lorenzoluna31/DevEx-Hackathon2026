import { ArrowUpRight, Eye, EyeOff, Plus } from "lucide-react";
import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { RollingDigits, splitDollars } from "@/ui/RollingDigits";
import { useCountUp } from "@/ui/useCountUp";

import { stackColors } from "./walletColors";
import "./leather.css";

// The hero of the home screen: the account drawn as a leather wallet, in
// OneSign's blue with a rim light that leans to pink. The subscriptions are
// the cards that peek out of its pocket, and the pocket's front holds the
// balance and the actions. Drawn with CSS and inline SVG only.
//
// Front to back: the pocket (leather front, with the balance), up to three
// cards staggered behind it (the first card of the list is the frontmost and
// lowest), and the back panel of the wallet, whose top edge shows behind the
// cards. The pocket's curved lip is a path measured from its box, so that the
// stitches follow it at any width, and taps in the dip of the lip reach the
// card behind it.

export type WalletCard = {
  id: string;
  /** Merchant name, e.g. "Demo API Pro". */
  name: string;
  /** e.g. "$20 por mes" — already formatted by the caller. */
  caption: string;
  /** Optional colour seed; default: derived from id. */
  seed?: string;
};

export type LeatherWalletProps = {
  /** Accessible name of the whole wallet, e.g. "Tu cuenta: saldo $60,00, 2 suscripciones". */
  label: string;
  balanceLabel: string;
  /** In whole dollars, e.g. 60: its digits roll when it changes. */
  balance: number;
  /** The balance in words for screen readers, e.g. "$60,00". */
  formatBalance(value: number): string;
  /** The BCP 47 tag the balance is written with: "es-AR", the default, writes 1.234,50. */
  locale?: string;
  /** Small tag next to the amount, e.g. "USDM de prueba". */
  unitTag?: string;
  /** Show "••••" instead of the amount. */
  hidden: boolean;
  onToggleHidden(): void;
  /** The eye button's name, and its tooltip while the balance shows. */
  hideLabel: string;
  /** The eye button's tooltip while the balance is hidden. */
  showLabel: string;
  topUpLabel: string;
  onTopUp(): void;
  sendLabel: string;
  onSend(): void;
  /** The active subscriptions. */
  cards: WalletCard[];
  onCardClick(id: string): void;
  emptyCardLabel: string;
  onEmptyCardClick(): void;
  /** The badge for the cards that do not fit, e.g. n => `+${n}`. */
  moreLabel(n: number): string;
  /** Accessible label of a card button, e.g. "Demo API Pro, $20 por mes. Ver detalle". */
  cardLabel(card: WalletCard): string;
  /** Small mark on the front card; the caller passes OneSign's logo element. */
  logo?: ReactNode;
  className?: string;
};

/** How many cards peek out of the pocket; the rest are counted on a badge. */
const MAX_VISIBLE = 3;

export function LeatherWallet(props: LeatherWalletProps) {
  const {
    label,
    balanceLabel,
    balance,
    formatBalance,
    locale = "es-AR",
    unitTag,
    hidden,
    onToggleHidden,
    hideLabel,
    showLabel,
    topUpLabel,
    onTopUp,
    sendLabel,
    onSend,
    cards,
    onCardClick,
    emptyCardLabel,
    onEmptyCardClick,
    moreLabel,
    cardLabel,
    logo,
    className,
  } = props;

  const pocketRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const pocket = useBoxSize(pocketRef);
  const back = useBoxSize(backRef);

  const visible = cards.slice(0, MAX_VISIBLE);
  const hiddenCount = cards.length - visible.length;
  const colors = stackColors(visible.map((card) => card.seed ?? card.id));

  // The lip of the pocket dips in its middle, like a card slot.
  const dip = Math.round(Math.min(26, Math.max(14, pocket.width * 0.055)));
  const pocketOutline = pocket.width > 0 ? pocketPath(pocket.width, pocket.height, 0, dip) : null;

  return (
    <section aria-label={label} className={`lw ${className ?? ""}`}>
      <div className="lw-body" style={{ "--stack": Math.max(visible.length, 1) - 1 } as CSSProperties}>
        <div ref={backRef} className="lw-back" aria-hidden>
          <div className="lw-grain" />
          {back.width > 0 && (
            <Stitches path={roundedTop(back.width, back.height, 11)} width={back.width} height={back.height} />
          )}
        </div>

        <div className="lw-cards">
          {visible.length === 0 ? (
            <div className="lw-slot" style={slotStyle(0, 1)}>
              <button type="button" className="lw-card lw-card--empty" onClick={onEmptyCardClick}>
                <span className="lw-card-row">
                  <span className="lw-empty-label">
                    <Plus aria-hidden className="lw-empty-icon" strokeWidth={2.25} />
                    {emptyCardLabel}
                  </span>
                </span>
              </button>
            </div>
          ) : (
            visible.map((card, index) => {
              const color = colors[index];
              const front = index === 0;
              const style = {
                "--card-from": color?.from,
                "--card-to": color?.to,
                "--card-ink": color?.ink,
                "--card-gloss": color?.gloss,
              } as CSSProperties;
              return (
                <div key={card.id} className="lw-slot" style={slotStyle(index, visible.length)}>
                  <button
                    type="button"
                    className={`lw-card ${front ? "lw-card--front" : ""}`}
                    style={style}
                    aria-label={cardLabel(card)}
                    onClick={(event) => {
                      // The card goes on to its place among the subscriptions.
                      event.currentTarget.style.viewTransitionName = "subscription";
                      onCardClick(card.id);
                    }}
                  >
                    <span className="lw-card-row">
                      <span className="lw-card-name">{card.name}</span>
                      {front ? (
                        logo !== undefined && <span className="lw-card-logo">{logo}</span>
                      ) : (
                        <span className="lw-card-caption">{card.caption}</span>
                      )}
                    </span>
                    {front && (
                      <span className="lw-card-row lw-card-row--second">
                        <span className="lw-card-caption">{card.caption}</span>
                        {hiddenCount > 0 && <span className="lw-more">{moreLabel(hiddenCount)}</span>}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="lw-pocket-wrap">
          <div
            ref={pocketRef}
            className="lw-pocket"
            style={pocketOutline !== null ? { clipPath: `path("${pocketOutline}")` } : undefined}
          >
            <div className="lw-leather" aria-hidden>
              <div className="lw-grain" />
            </div>
            {pocketOutline !== null && (
              <svg
                className="lw-lines"
                aria-hidden
                width={pocket.width}
                height={pocket.height}
                viewBox={`0 0 ${pocket.width} ${pocket.height}`}
              >
                {/* The lip: a lit edge, and the shade just under it. */}
                <path className="lw-lip-shade" d={lipPath(pocket.width, dip, 3.5)} />
                <path className="lw-lip-light" d={lipPath(pocket.width, dip, 0.75)} />
                <StitchPaths path={pocketPath(pocket.width, pocket.height, 11, dip)} />
              </svg>
            )}

            <div className="lw-content">
              <div className="lw-label-row">
                <p className="lw-label">{balanceLabel}</p>
                <button
                  type="button"
                  className="lw-round lw-round--small"
                  aria-label={hideLabel}
                  aria-pressed={hidden}
                  onClick={onToggleHidden}
                >
                  {hidden ? (
                    <Eye aria-hidden className="lw-icon" strokeWidth={2} />
                  ) : (
                    <EyeOff aria-hidden className="lw-icon" strokeWidth={2} />
                  )}
                  <span className="lw-tip lw-tip--end lw-tip--below" aria-hidden>
                    {hidden ? showLabel : hideLabel}
                  </span>
                </button>
              </div>
              <p className="lw-amount-line">
                {hidden ? (
                  <span className="lw-amount lw-amount--hidden" aria-hidden>
                    <span className="lw-dots">••••</span>
                  </span>
                ) : (
                  <span className="lw-amount">
                    {/* The whole dollars large, the cents small and grey. */}
                    <Balance balance={balance} locale={locale} />
                    <span className="sr-only">{formatBalance(balance)}</span>
                  </span>
                )}
                {unitTag !== undefined && <span className="lw-unit">{unitTag}</span>}
              </p>
              <div className="lw-actions">
                <button type="button" className="lw-pill lw-pill--light" onClick={onTopUp}>
                  <Plus aria-hidden className="lw-icon" strokeWidth={2.4} />
                  {topUpLabel}
                </button>
                <button type="button" className="lw-pill lw-pill--dark" onClick={onSend}>
                  <ArrowUpRight aria-hidden className="lw-icon" strokeWidth={2.2} />
                  {sendLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Where a card sits: `index` 0 is the frontmost and lowest. The cards above
 * it step up by one strip each, shrink a little and tilt by a degree or two.
 */
/**
 * The balance, the whole dollars large and the cents small: it counts up from
 * zero the first time it shows, then its digits roll when it changes.
 */
function Balance({ balance, locale }: { balance: number; locale: string }) {
  const shown = useCountUp("wallet.balance", balance);
  const counting = shown !== balance;
  const amount = splitDollars(shown, locale);
  return (
    <span aria-hidden>
      <span className="lw-currency">$</span>
      <RollingDigits text={amount.whole} quiet={counting} />
      <RollingDigits text={amount.cents} className="lw-cents" quiet={counting} />
    </span>
  );
}

function slotStyle(index: number, count: number): CSSProperties {
  const tilt = [-0.6, 1.3, -1.7][index] ?? 0;
  return {
    zIndex: MAX_VISIBLE + 1 - index,
    // The back card drops in first, the front one last.
    animationDelay: `${(count - 1 - index) * 70}ms`,
    transform: `translateY(calc(var(--strip) * ${-index})) rotate(${tilt}deg) scale(${1 - index * 0.035})`,
  } as CSSProperties;
}

function useBoxSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

const r = (value: number) => Math.round(value * 10) / 10;

/**
 * The outline of the pocket, inset by `inset` px: rounded corners, and a top
 * edge that leaves the corners level and dips by `dip` px in the middle.
 */
function pocketPath(width: number, height: number, inset: number, dip: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = width - inset;
  const y1 = height - inset;
  const top = Math.max(6, 20 - inset * 0.7);
  const bottom = Math.max(8, 30 - inset);
  const mid = width / 2;
  const depth = dip * (1 - inset / 60);
  const span = mid - (x0 + top);
  return [
    `M${r(x0)} ${r(y0 + top)}`,
    `A${r(top)} ${r(top)} 0 0 1 ${r(x0 + top)} ${r(y0)}`,
    `C${r(x0 + top + span * 0.55)} ${r(y0)} ${r(mid - span * 0.45)} ${r(y0 + depth)} ${r(mid)} ${r(y0 + depth)}`,
    `C${r(mid + span * 0.45)} ${r(y0 + depth)} ${r(x1 - top - span * 0.55)} ${r(y0)} ${r(x1 - top)} ${r(y0)}`,
    `A${r(top)} ${r(top)} 0 0 1 ${r(x1)} ${r(y0 + top)}`,
    `L${r(x1)} ${r(y1 - bottom)}`,
    `A${r(bottom)} ${r(bottom)} 0 0 1 ${r(x1 - bottom)} ${r(y1)}`,
    `L${r(x0 + bottom)} ${r(y1)}`,
    `A${r(bottom)} ${r(bottom)} 0 0 1 ${r(x0)} ${r(y1 - bottom)}`,
    "Z",
  ].join("");
}

/** The lip of the pocket alone, `offset` px below its edge. */
function lipPath(width: number, dip: number, offset: number): string {
  const top = 20;
  const mid = width / 2;
  const span = mid - top;
  const y = offset;
  return [
    `M${r(top * 0.35)} ${r(y + top * 0.12)}`,
    `Q${r(top * 0.6)} ${r(y)} ${r(top)} ${r(y)}`,
    `C${r(top + span * 0.55)} ${r(y)} ${r(mid - span * 0.45)} ${r(y + dip)} ${r(mid)} ${r(y + dip)}`,
    `C${r(mid + span * 0.45)} ${r(y + dip)} ${r(width - top - span * 0.55)} ${r(y)} ${r(width - top)} ${r(y)}`,
    `Q${r(width - top * 0.6)} ${r(y)} ${r(width - top * 0.35)} ${r(y + top * 0.12)}`,
  ].join("");
}

/** A rectangle with rounded top corners, inset by `inset` px (the back panel's seam). */
function roundedTop(width: number, height: number, inset: number): string {
  const radius = 16;
  const x0 = inset;
  const x1 = width - inset;
  const y0 = inset;
  // The seam runs on behind the pocket; it stops well above the bottom corners.
  const bottom = Math.max(y0 + radius, height - 60);
  return [
    `M${x0} ${bottom}`,
    `L${x0} ${y0 + radius}`,
    `A${radius} ${radius} 0 0 1 ${x0 + radius} ${y0}`,
    `L${x1 - radius} ${y0}`,
    `A${radius} ${radius} 0 0 1 ${x1} ${y0 + radius}`,
    `L${x1} ${bottom}`,
  ].join("");
}

/** A seam: the thread over the shadow of its holes. */
function StitchPaths({ path }: { path: string }) {
  return (
    <>
      <path className="lw-stitch-shade" d={path} />
      <path className="lw-stitch" d={path} />
    </>
  );
}

function Stitches({ path, width, height }: { path: string; width: number; height: number }) {
  return (
    <svg className="lw-lines" aria-hidden width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <StitchPaths path={path} />
    </svg>
  );
}
