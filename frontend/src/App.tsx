import { lazy, Suspense } from "react";

import { Background } from "@/components/Background";
import { Header } from "@/components/Header";
import { MerchantView } from "@/components/MerchantView";
import { SecurityView } from "@/components/SecurityView";
import { Sidebar } from "@/components/Sidebar";
import { ToastProvider } from "@/components/Toasts";
import { WalletView } from "@/components/WalletView";
import { ChainProvider } from "@/hooks/useChain";
import { TxProvider } from "@/hooks/useTx";
import { useWallet, WalletProvider } from "@/hooks/useWallet";
import { I18nProvider, useT } from "@/i18n";
import { useRoute } from "@/lib/router";
import { Notice } from "@/ui/Notice";
import { PAGE_BACKGROUND } from "@/ui/tokens";

// The playground shows every component with sample data. It is a page of the
// development build: in a production build this is `null`, and neither the
// page nor its sample data is part of the bundle.
const Playground = import.meta.env.DEV ? lazy(() => import("@/dev/Playground")) : null;

/** A wallet on another network cannot be the owner or the merchant of anything here. */
function WrongNetwork() {
  const t = useT();
  const { wrongNetwork } = useWallet();
  if (!wrongNetwork) return null;
  return (
    <div className="mt-5">
      <Notice kind="error">{t.wallet.wrongNetwork}</Notice>
    </div>
  );
}

function Shell() {
  const route = useRoute();
  return (
    <div className={`relative min-h-dvh ${PAGE_BACKGROUND}`}>
      <Background />
      <Sidebar route={route} />
      <div className="relative z-10 mx-auto max-w-[88rem] px-4 pb-32 pt-5 sm:px-6 lg:pb-12 lg:pl-[8.75rem] lg:pr-8 lg:pt-8">
        <Header route={route} />
        <WrongNetwork />
        <main className="mt-6 lg:mt-8">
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
