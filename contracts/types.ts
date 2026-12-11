export const PRESET_LOOK_IDS = [
  "card-crimson-gold-mech",
  "card-heart-tee-scholar",
  "card-orange-hoodie",
  "card-sailor-uniform",
  "card-scarf-sweater",
  "card-trail-backpacker",
] as const;

export const STUB_LABEL = "Preview wiring only";

export type SkinModel = "classic" | "slim";

export type GenerateSource = "text" | "image" | "remix";

export type Job = {
  job_id: string;
  job_type: "generate" | "export_png" | "export_mcpack";
  job_status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  source: GenerateSource | null;
  model: SkinModel;
  look_id: string | null;
  backend: "stub" | "live";
  stub_label: string | null;
  asset_url: string | null;
  raw_asset_url: string | null;
  conversion_method: string | null;
  entitlement_charged: boolean;
  error_code: string | null;
  error_message: string | null;
  relay_http_status: number | null;
  relay_model: string | null;
  relay_endpoint: string | null;
  relay_outcome: string | null;
  relay_error_type: string | null;
  relay_error_code: string | null;
  relay_error_summary: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
};
