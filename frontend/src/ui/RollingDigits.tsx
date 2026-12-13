import { type CSSProperties, useEffect, useRef, useState } from "react";

import "./motion.css";

// A figure whose digits roll when it changes: each digit is a column of 0 to
// 9 behind a window one digit tall, and a new value slides the column to its
// digit in about 300 ms. Only the digits that change move. A figure that
// changes (a balance) counts its columns from the right, so a digit that
// appears in front (60 → 160) leaves the others where they are; what is being
// typed counts them from the left (`from="left"`), so the digit typed at the
// end is the one that is new. A character that appears rises into place.
// Whoever asks for less motion sees the new value at once, and so does a
// figure that counts up (`quiet`): the count is its motion. It is drawn for
// the eye only: the caller gives the figure in words to screen readers.

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** One character; `enter` when it appeared after the figure was first drawn. */
function Char({ char, enter }: { char: string; enter: boolean }) {
  // Fixed when it mounts: a character that was there stays still.
  const [entering] = useState(enter);
  const rise = entering ? " roll-in" : "";
  if (char >= "0" && char <= "9") {
    return (
      <span className={`roll-col${rise}`}>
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
  return <span className={`roll-sep${rise}`}>{char}</span>;
}

export function RollingDigits({
  text,
  className,
  from = "right",
  quiet = false,
}: {
  text: string;
  className?: string;
  from?: "left" | "right";
  quiet?: boolean;
}) {
  const chars = [...text];
  const drawn = useRef(false);
  useEffect(() => {
    drawn.current = true;
  }, []);
  return (
    <span className={`roll${quiet ? " roll--quiet" : ""} ${className ?? ""}`} aria-hidden>
      {chars.map((char, index) => {
        const place = from === "right" ? chars.length - index : index;
        const digit = char >= "0" && char <= "9";
        return <Char key={`${digit ? "d" : "s"}${place}`} char={char} enter={drawn.current && !quiet} />;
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
