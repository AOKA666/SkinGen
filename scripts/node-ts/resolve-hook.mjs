/** Resolve relative extensionless → .ts / index.ts and bare package files → .js for Node strip-types tests. */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND" && err?.code !== "ERR_UNSUPPORTED_DIR_IMPORT") {
      throw err;
    }
    if (typeof specifier !== "string") throw err;
    const hasExt = /\.[a-zA-Z0-9]+$/.test(specifier);
    if (!hasExt && (specifier.startsWith("./") || specifier.startsWith("../"))) {
      try {
        return await nextResolve(`${specifier}.ts`, context);
      } catch {
        try {
          return await nextResolve(`${specifier}/index.ts`, context);
        } catch {
          throw err;
        }
      }
    }
    if (!hasExt && !specifier.startsWith(".") && !specifier.startsWith("node:")) {
      try {
        return await nextResolve(`${specifier}.js`, context);
      } catch {
        throw err;
      }
    }
    throw err;
  }
}
