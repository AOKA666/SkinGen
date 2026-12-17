import { Link } from "react-router-dom";
import { isRemainingEmpty, remainingLabel, useWorkbench } from "../lib/workbench-store";

/**
 * Persistent remaining-generations chip, shared by the homepage generate card
 * and the editor page. Emerald balance for signed-in users, free monthly
 * allowance for guests. Reads the global workbench store, so the count
 * refreshes live whenever a generate completes and the store's entitlement
 * /gem balance is updated. Styling is the existing .quota-chip in site.css.
 */
export function QuotaBadge() {
  const { remaining } = useWorkbench();
  if (!remaining) return null;
  return (
    <p
      className={`quota-chip${isRemainingEmpty(remaining) ? " is-empty" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Remaining generations"
    >
      <span>{remainingLabel(remaining)}</span>
      {isRemainingEmpty(remaining) && (
        <Link className="btn btn-primary quota-chip-topup" to="/pricing">
          Top up Emeralds
        </Link>
      )}
    </p>
  );
}

export default QuotaBadge;
