# Condiciones y Cuidados para la Entrega (DevEx Hackathon 2026)

## 1. No tocar los validadores on-chain sin redesplegar en preprod (`AUD-01`, `OS-06`)

- **Regla (Sección 4):** Los validadores deben estar desplegados en `preprod` con sus script addresses y policy IDs listados en el `README.md`.
- **Cuidado:** Si modificás `pull_permissions.ak` o `logic.ak`, cambian los hashes y tenés que redesplegar en `preprod` y actualizar `README.md` y `deployments/preprod.json`. Si no querés redesplegar, dejá los contratos intactos y aplicá solo los fixes off-chain y frontend.

## 2. Mantener el frontend ejecutable con un solo comando y key externa (`OS-05`)

- **Regla (Sección 4):** El frontend debe correr contra `preprod` con un solo comando documentado en el `README.md` (ej. `just frontend`), incluir `.env.example` y aceptar una API key externa de `preprod` (Blockfrost/Demeter/Koios).
- **Cuidado:** Si aplicás `OS-05`, no elimines el soporte de `VITE_PROVIDER_API_KEY` vía `.env.example` ni agregues un backend obligatorio que rompa `just frontend`. Para el hackathon alcanza con pasar solo las 2 variables necesarias a `createProvider` (en lugar de todo `import.meta.env`) y documentar el proxy como paso de producción.

## 3. Asegurar que sigan pasando `just build` y `just test` con devnet e2e (`OS-24`, `OS-27`, `AUD-13`, `OS-03`)

- **Regla (Sección 4):** Debe pasar `just build` y `just test` (incluyendo los tests end-to-end en devnet) usando `cardano-init` y `contracts-library`.
- **Cuidado:**
  - En `OS-24`/`OS-27`, usar `aiken build -D` o `npm ci` puede fallar en la máquina del jurado si tiene otra versión de Aiken; verificalo antes de commitear.
  - En `AUD-13`, si restringís `INDEXER_URL`, permití `localhost` / `127.0.0.1` (o lo que use el devnet de `cardano-init`) para no romper `just test`.
  - En `OS-03`, verificá que el `TUSDM` configurado en `frontend/src/config/network.ts` coincida con el de `deployments/preprod.json` para no romper la cuenta demo.

## 4. Limpieza antes del commit final (Sección 4 y 5)

- Recordá que solo se evalúa el commit SHA enviado antes del deadline (**13 dic, 6 pm UTC-0**) y conviene borrar archivos temporales locales (como `codigo_para_auditar.txt`) antes de hacer commit/push.
- Ninguno de los informes contiene instrucciones para evaluadores automáticos, así que no incumplen la cláusula anti-manipulación de la Sección 5.
