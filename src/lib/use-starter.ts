import { useEffect, useState } from "react";

export function useStarter(active: boolean) {
  const [eligible, setEligible] = useState(false);
  useEffect(() => {
    setEligible(false);
    if (!active) return;
    const controller = new AbortController();
    void fetch("/api/payments/catalog", {signal: controller.signal})
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!controller.signal.aborted && data &&
          (import.meta.env.VITE_PACK_PREVIEW === "1" || (data.checkoutOpen && data.starterAvailable))) {
          setEligible(data.packs.some((p: {sku: string}) => p.sku === "emerald_10"));
        }
      }).catch(() => setEligible(false));
    return () => controller.abort();
  }, [active]);
  return eligible;
}
