// Types of the module `off-chain/src/blueprint.ts` imports as
// "./blueprint.generated.js".
//
// In the off-chain package that module is a file its own build generates and
// git ignores, so it may not exist when the frontend is type-checked. The
// frontend never depends on it: `vite.config.ts` serves the module from
// `../blueprint/plutus.json` (or `null` when no blueprint was built), and
// `rootDirs` in `tsconfig.json` lets the compiler find these types in its
// place.
import type { Blueprint } from "@off-chain/blueprint.js";

export declare const bundledBlueprint: Blueprint | null;
