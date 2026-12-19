import { Link } from "react-router-dom";
import {
  closePaymentPrompt,
  isRemainingEmpty,
  remainingLabel,
  useWorkbench,
} from "../lib/workbench-store";
import { EmeraldIcon } from "./EmeraldIcon";

/**
 * Persistent remaining-generations chip, shared by the homepage generate card
 * and the editor page. Emerald balance for signed-in users, free monthly
 * allowance for guests. Reads the global workbench store, so the count
 * refreshes live whenever a generate completes and the store's entitlement
 * /gem balance is updated. Styling is the existing .quota-chip in site.css.
 * When the count hits zero the chip offers only the buy entry — there is no
 * sign-in-for-free-quota path; quota is obtained by purchasing only.
 *
 * It also renders the shared quota-exhausted dialog when the workbench store
 * opens the payment prompt (quota exhausted / IP quota exhausted): fully
 * English copy, Buy Emeralds routes to the pricing page, Not now dismisses.
 */
export function QuotaBadge() {
  const { remaining, paymentPrompt } = useWorkbench();
  const empty = isRemainingEmpty(remaining);
  return (
    <>
      {remaining ? (
        <p
          className={`quota-chip${empty ? " is-empty" : ""}`}
          role="status"
          aria-live="polite"
          aria-label="Remaining generations"
        >
          <span className="quota-chip-label">
            {remaining.kind === "gems" && !remaining.unlimited ? <EmeraldIcon size={16} /> : null}
            {remainingLabel(remaining)}
          </span>
          {empty && (
            <Link className="btn btn-primary quota-chip-topup" to={remaining.pricingHref}>
              Top up Emeralds
            </Link>
          )}
        </p>
      ) : null}
      {paymentPrompt && remaining ? (
        <div className="quota-exhausted-overlay" role="alertdialog" aria-modal="true" aria-label="Free generations used up">
          <div className="quota-exhausted-modal">
            <p className="quota-exhausted-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <EmeraldIcon size={20} />
              <span>Your free generations are used up — purchase Emeralds to keep generating</span>
            </p>
            <p className="quota-exhausted-copy">
              Emeralds are one-time purchases with no subscription. Pick a pack on the pricing page to keep generating.
            </p>
            <div className="btn-row">
              <Link className="btn btn-primary" to={remaining.pricingHref}>
                Buy Emeralds
              </Link>
              <button type="button" className="btn" onClick={closePaymentPrompt}>
                Not now
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export default QuotaBadge;
