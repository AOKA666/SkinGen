// Site settings — the single source of truth for this repo's measurement ids.
// There is no lib/site-config.json here; the ids Shipsite supplies live in
// this module and are read by src/components/AnalyticsTags.tsx.
export const siteConfig = {
  analyticsTags: {
    ga4: "G-R8BCB9HB00",
    clarity: "zrpl185x4e",
  },
} as const;
