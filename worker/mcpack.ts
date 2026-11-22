import { zipSync, strToU8 } from "fflate";

export function buildMcpack(png: Uint8Array, model: "classic" | "slim", packName = "SkinGen skin"): Uint8Array {
  const headerUuid = crypto.randomUUID();
  const moduleUuid = crypto.randomUUID();
  const geometry = model === "slim" ? "geometry.humanoid.customSlim" : "geometry.humanoid.custom";
  const manifest = {
    format_version: 2,
    header: {
      name: packName,
      description:
        "Unofficial skin pack from SkinGen. NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.",
      uuid: headerUuid,
      version: [1, 0, 0],
      min_engine_version: [1, 13, 0],
    },
    modules: [{ type: "skin_pack", uuid: moduleUuid, version: [1, 0, 0] }],
  };
  const skins = {
    skins: [
      {
        localization_name: "SkinGen",
        geometry,
        texture: "skins/skin.png",
        type: "free",
      },
    ],
    serialize_name: "SkinGen",
    localization_name: "SkinGen",
  };
  const zipped = zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
      "skins.json": strToU8(JSON.stringify(skins, null, 2)),
      "skins/skin.png": png,
    },
    { level: 6 },
  );
  return zipped;
}
