import { useFormat } from "@/hooks/useFormat";
import type { TokenInfo } from "@/types";
import { useCountUp } from "@/ui/useCountUp";

/**
 * An amount that counts up from zero the first time it shows after the app
 * opens (ui/useCountUp.ts). `id` names the figure, so that it counts once.
 * While it counts, screen readers are given the amount itself.
 */
export function CountUpMoney({ id, quantity, token }: { id: string; quantity: bigint; token: TokenInfo }) {
  const format = useFormat();
  const target = Number(quantity);
  const shown = useCountUp(id, target);
  const text = format.money(quantity, token);
  if (shown === target) return <>{text}</>;
  return (
    <>
      <span aria-hidden>{format.money(BigInt(Math.round(shown)), token)}</span>
      <span className="sr-only">{text}</span>
    </>
  );
}
