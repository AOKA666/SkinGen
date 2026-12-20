import { Link } from "react-router-dom";
import { isRemainingEmpty, remainingLabel, useWorkbench } from "../lib/workbench-store";
import { EmeraldIcon } from "./EmeraldIcon";

/**
 * Minimal remaining-generations entry, shared by the homepage (unused now —
 * the balance lives inside the Generate button) and the editor page. It only
 * renders when the balance is empty, offering a single quiet top-up link;
 * the old large chip (icon + long label + stacked buy button) is gone.
 * Reads the global workbench store so it stays live.
 */
export function QuotaBadge() {
  const { remaining } = useWorkbench();
  if (!remaining || !isRemainingEmpty(remaining)) return null;
  return (
    <p className="quota-inline" role="status" aria-live="polite" aria-label="Remaining generations">
      <EmeraldIcon size={14} />
      {remainingLabel(remaining)}
      <Link className="quota-inline-topup" to={remaining.pricingHref}>
        Top up Emeralds
      </Link>
    </p>
  );
}

export default QuotaBadge;
