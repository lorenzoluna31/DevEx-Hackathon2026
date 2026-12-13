import type { CSSProperties } from "react";

import "./motion.css";

// A figure whose digits roll when it changes: each digit is a column of 0 to
// 9 behind a window one digit tall, and a new value slides the column to its
// digit in about 300 ms. Only the digits that change move. The columns are
// counted from the right, so a digit that appears in front (60 → 160) leaves
// the others where they are. Whoever asks for less motion sees the new value
// at once. It is drawn for the eye only: the caller gives the figure in words
// to screen readers.

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function RollingDigits({ text, className }: { text: string; className?: string }) {
  const chars = [...text];
  return (
    <span className={`roll ${className ?? ""}`} aria-hidden>
      {chars.map((char, index) => {
        const fromRight = chars.length - index;
        if (char >= "0" && char <= "9") {
          return (
            <span key={`d${fromRight}`} className="roll-col">
              <span className="roll-strip" style={{ "--digit": Number(char) } as CSSProperties}>
                {DIGITS.map((digit) => (
                  <span key={digit} className="roll-cell">
                    {digit}
                  </span>
                ))}
              </span>
              {/* What sets the column's width: the digit itself, unseen. */}
              <span className="roll-ghost">{char}</span>
            </span>
          );
        }
        return (
          <span key={`s${fromRight}`} className="roll-sep">
            {char}
          </span>
        );
      })}
    </span>
  );
}

/**
 * A dollar amount split the way the balance shows it: the whole dollars large,
 * the cents small. "$1.234,50" in Spanish gives `{ whole: "1.234", cents: ",50" }`.
 */
export function splitDollars(value: number, locale: string): { whole: string; cents: string } {
  const parts = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).formatToParts(value);
  let whole = "";
  let cents = "";
  for (const part of parts) {
    if (part.type === "decimal" || part.type === "fraction") cents += part.value;
    else if (part.type === "integer" || part.type === "group" || part.type === "minusSign") whole += part.value;
  }
  return { whole, cents };
}
