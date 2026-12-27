import { useEffect, useState } from "react";
import { loadSigner, type SignerView } from "@/lib/guestbook-signer";

export function useSigner(): SignerView | "failed" | null {
  const [view, setView] = useState<SignerView | "failed" | null>(null);
  useEffect(() => {
    const ask = () => void loadSigner().then(setView, () => setView("failed"));
    const again = (event: PageTransitionEvent) => {
      if (event.persisted) ask();
    };
    ask();
    addEventListener("pageshow", again);
    return () => removeEventListener("pageshow", again);
  }, []);
  return view;
}
