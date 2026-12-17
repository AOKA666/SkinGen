import { Link } from "react-router-dom";
import { isRemainingEmpty, remainingLabel, useWorkbench } from "../lib/workbench-store";
import { EmeraldIcon } from "./EmeraldIcon";

/**
 * Persistent remaining-generations chip, shared by the homepage generate card
 * and the editor page. Emerald balance for signed-in users, free monthly
 * allowance for guests. Reads the global workbench store, so the count
 * refreshes live whenever a generate completes and the store's entitlement
 * /gem balance is updated. Styling is the existing .quota-chip in site.css.
 * When a guest's free count hits zero, the chip offers the sign-in reward
 * (1 free Emerald gem on first sign-in) alongside the buy entry.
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
      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
        {remaining.kind === "gems" && !remaining.unlimited ? <EmeraldIcon size={16} /> : null}
        {remainingLabel(remaining)}
      </span>
      {isRemainingEmpty(remaining) && (
        <>
          {remaining.kind === "guest" && (
            <Link className="btn quota-chip-reward" to="/login?reason=quota">
              Sign in — get 1 free Emerald
            </Link>
          )}
          <Link className="btn btn-primary quota-chip-topup" to={remaining.pricingHref}>
            Top up Emeralds
          </Link>
        </>
      )}
    </p>
  );
}

export default QuotaBadge;
