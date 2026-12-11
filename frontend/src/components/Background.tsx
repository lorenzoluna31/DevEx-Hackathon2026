import { ORBS } from "@/ui/tokens";

/**
 * The lights behind the glass: four blurred orbs, fixed to the window, that
 * nothing can click on.
 */
export function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {ORBS.map((orb) => (
        <div key={orb} className={`absolute rounded-full ${orb}`} />
      ))}
    </div>
  );
}
