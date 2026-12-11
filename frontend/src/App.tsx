import { lazy, Suspense } from "react";

import { Header } from "@/components/Header";
import { MerchantView } from "@/components/MerchantView";
import { SecurityView } from "@/components/SecurityView";
import { Sidebar } from "@/components/Sidebar";
import { ToastProvider } from "@/components/Toasts";
import { WalletView } from "@/components/WalletView";
import { ChainProvider, useChain } from "@/hooks/useChain";
import { TxProvider } from "@/hooks/useTx";
import { useWallet, WalletProvider } from "@/hooks/useWallet";
import { I18nProvider, useT } from "@/i18n";
import { useRoute } from "@/lib/router";
import { Notice } from "@/ui/Notice";

// The playground shows every component with sample data. It is a page of the
// development build: in a production build this is `null`, and neither the
// page nor its sample data is part of the bundle.
const Playground = import.meta.env.DEV ? lazy(() => import("@/dev/Playground")) : null;

/**
 * What stands between the person and the chain, said once at the top of
 * every view: a wallet on another network, which cannot be the owner or the
 * merchant of anything here, and a provider that does not answer.
 */
function Banners() {
  const t = useT();
  const { wrongNetwork } = useWallet();
  const { status } = useChain();
  if (!wrongNetwork && status !== "offline") return null;
  return (
    <div className="mt-5 flex flex-col gap-3">
      {wrongNetwork && <Notice kind="error">{t.wallet.wrongNetwork}</Notice>}
      {status === "offline" && (
        <Notice kind="warning" title={t.header.network.offline}>
          {t.errors.providerUnreachable}
        </Notice>
      )}
    </div>
  );
}

function Shell() {
  const route = useRoute();
  return (
    <div className="min-h-dvh bg-canvas">
      <Sidebar route={route} />
      <div className="lg:pl-60">
        <div className="mx-auto w-full max-w-[78rem] px-4 pb-28 pt-4 sm:px-6 lg:px-10 lg:pb-14 lg:pt-7">
          <Header route={route} />
          <Banners />
          <main className="mt-6 lg:mt-7">
            {route === "wallet" && <WalletView />}
            {route === "merchant" && <MerchantView />}
            {route === "security" && <SecurityView />}
            {route === "playground" && Playground !== null && (
              <Suspense fallback={null}>
                <Playground />
              </Suspense>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <ChainProvider>
          <WalletProvider>
            <TxProvider>
              <Shell />
            </TxProvider>
          </WalletProvider>
        </ChainProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
