import { KeyRound, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { type Operation, setConsentPrompt } from "@/lib/consent";
import { testWalletWords } from "@/lib/testWallet";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { SlideToConfirm } from "@/ui/SlideToConfirm";
import { CAPTION, MONO, PROSE, WELL } from "@/ui/tokens";

import { Modal } from "./Modal";

// The test wallet of this browser, as the person sees it: the line that says
// what it is, what can be done with it (see its 24 words, delete it), and the
// sheet on which it asks before it signs (lib/consent.ts).

/** What the test wallet is, in one calm line. */
export function TestWalletBanner() {
  const t = useT();
  return <Notice kind="info">{t.testWallet.banner}</Notice>;
}

/**
 * For the connected test wallet: its 24 words, behind a warning, and the way
 * to delete it, behind a confirmation.
 */
export function TestWalletManage({ onDeleted }: { onDeleted(): void }) {
  const t = useT();
  const wallet = useWallet();
  const words = t.testWallet;
  // "asking": the warning is on screen; a list: the words are.
  const [shown, setShown] = useState<"hidden" | "asking" | string[]>("hidden");
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <TestWalletBanner />
      {shown === "hidden" && (
        <div>
          <Button variant="secondary" size="sm" icon={<KeyRound />} onClick={() => setShown("asking")}>
            {words.showWords}
          </Button>
        </div>
      )}
      {shown === "asking" && (
        <Notice
          kind="warning"
          title={words.showWords}
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setShown(testWalletWords() ?? "hidden")}>
                {words.wordsReveal}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShown("hidden")}>
                {words.cancel}
              </Button>
            </div>
          }
        >
          {words.wordsWarning}
        </Notice>
      )}
      {Array.isArray(shown) && (
        <div className={`flex flex-col gap-2 p-3 ${WELL}`}>
          <ol aria-label={words.showWords} className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {shown.map((word, index) => (
              <li key={index} className={`${MONO} text-ink`}>
                <span className="inline-block w-6 text-ink-3 tabular-nums">{index + 1}.</span>
                {word}
              </li>
            ))}
          </ol>
          <p className={CAPTION}>{words.wordsHelp}</p>
          <div>
            <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setShown("hidden")}>
              {words.wordsHide}
            </Button>
          </div>
        </div>
      )}
      {deleting ? (
        <Notice
          kind="warning"
          title={words.deleteTitle}
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setShown("hidden");
                  wallet.deleteTestWallet();
                  onDeleted();
                }}
              >
                {words.deleteConfirm}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
                {words.keep}
              </Button>
            </div>
          }
        >
          {words.deleteBody}
        </Notice>
      ) : (
        <div>
          <Button variant="dangerQuiet" size="sm" icon={<Trash2 />} onClick={() => setDeleting(true)}>
            {words.delete}
          </Button>
        </div>
      )}
      <p className={CAPTION}>{words.browserData}</p>
    </div>
  );
}

/**
 * The test wallet's window: an extension asks in its own window before it
 * signs, and the test wallet asks here, with "Slide to confirm", when an
 * operation was not confirmed with a slider of its own just before.
 */
export function TestWalletConsent() {
  const t = useT();
  const [asked, setAsked] = useState<{ operation: Operation; answer(yes: boolean): void } | null>(null);

  useEffect(() => {
    setConsentPrompt(
      (operation) =>
        new Promise<boolean>((resolve) => {
          setAsked({
            operation,
            answer(yes) {
              setAsked(null);
              resolve(yes);
            },
          });
        }),
    );
    return () => setConsentPrompt(null);
  }, []);

  return (
    <Modal
      open={asked !== null}
      onClose={() => asked?.answer(false)}
      title={t.testWallet.signTitle}
      footer={
        asked === null ? undefined : (
          <div className="flex w-full flex-col gap-2">
            <SlideToConfirm action={t.testWallet.signAction} onConfirm={() => asked.answer(true)} />
            <Button variant="ghost" block onClick={() => asked.answer(false)}>
              {t.testWallet.cancel}
            </Button>
          </div>
        )
      }
    >
      {asked !== null && (
        <div className="flex flex-col gap-3">
          <p className="text-body font-semibold text-ink">{asked.operation.title}</p>
          <p className={PROSE}>{t.testWallet.signBody}</p>
          <TestWalletBanner />
        </div>
      )}
    </Modal>
  );
}
