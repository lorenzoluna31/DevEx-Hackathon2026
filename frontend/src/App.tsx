import { lazy, Suspense, useEffect } from "react";

import { DialogsProvider } from "@/components/app/Dialogs";
import { TestWalletConsent } from "@/components/TestWallet";
import { Shell } from "@/components/app/Shell";
import { ActivityPage } from "@/components/pages/ActivityPage";
import { BusinessPage } from "@/components/pages/BusinessPage";
import { HomePage } from "@/components/pages/HomePage";
import { StartPage } from "@/components/pages/StartPage";
import { SubscribePage } from "@/components/pages/SubscribePage";
import { SubscriptionsPage } from "@/components/pages/SubscriptionsPage";
import { ToastProvider } from "@/components/Toasts";
import { ChainProvider } from "@/hooks/useChain";
import { MyAccountProvider } from "@/hooks/useMyAccount";
import { TxProvider } from "@/hooks/useTx";
import { useWallet, WalletProvider } from "@/hooks/useWallet";
import { I18nProvider } from "@/i18n";
import { revealApp, SPLASH_MAX_MS } from "@/lib/reveal";
import { useRoute } from "@/lib/router";

// The playground shows the pieces of the app with sample data. It is a page
// of the development build: in a production build this is `null`, and
// neither the page nor its sample data is part of the bundle.
const Playground = import.meta.env.DEV ? lazy(() => import("@/dev/Playground")) : null;

function Pages() {
  const route = useRoute();
  // The splash of index.html goes once the app has drawn itself and the
  // wallet of the last visit is back, or once it has waited long enough.
  const { restoring } = useWallet();
  useEffect(() => {
    if (!restoring) revealApp();
  }, [restoring]);
  useEffect(() => {
    const timer = window.setTimeout(revealApp, Math.max(0, SPLASH_MAX_MS - performance.now()));
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Shell route={route}>
      {route === "home" && <HomePage />}
      {route === "subscriptions" && <SubscriptionsPage />}
      {route === "activity" && <ActivityPage />}
      {route === "business" && <BusinessPage />}
      {route === "subscribe" && <SubscribePage />}
      {route === "start" && <StartPage />}
      {route === "playground" && Playground !== null && (
        <Suspense fallback={null}>
          <Playground />
        </Suspense>
      )}
    </Shell>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <ChainProvider>
          <WalletProvider>
            <TxProvider>
              <MyAccountProvider>
                <DialogsProvider>
                  <Pages />
                  <TestWalletConsent />
                </DialogsProvider>
              </MyAccountProvider>
            </TxProvider>
          </WalletProvider>
        </ChainProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
