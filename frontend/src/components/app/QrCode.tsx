import { useMemo } from "react";
import { encode } from "uqr";

/**
 * A QR code of `text`, drawn as one SVG path: dark modules on a white tile,
 * in both themes, since that is what a phone's camera reads best.
 */
export function QrCode({ text, label, className = "size-48" }: { text: string; label: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      });
    });
    return { path: d, size: qr.size };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={`rounded-control bg-white p-1 ${className}`}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#0b1020" />
    </svg>
  );
}
