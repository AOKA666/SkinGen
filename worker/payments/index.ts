export { EMERALD_PACKS, parseEmeraldSku, type EmeraldSku } from "./catalog";
export {
  hasWaffoPaymentConfig,
  previewTestCheckoutOpen,
  waffoEnvMode,
  waffoStoreId,
} from "./config";
export { createEmeraldCheckoutSession } from "./checkout";
export { reconcileEmeraldOrderFromWaffo } from "./reconcile";
export { creditEmeraldOrderOnce, handleWaffoWebhook, verifyWaffoWebhookSignature } from "./webhook";

export async function loadEmeraldBalance(env: import("../types").Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = ?`)
    .bind(userId)
    .first<{ balance: number }>();
  return row?.balance ?? 0;
}
