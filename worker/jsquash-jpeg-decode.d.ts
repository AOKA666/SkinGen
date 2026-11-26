declare module "@jsquash/jpeg/decode" {
  export function init(
    module?: WebAssembly.Module | Record<string, unknown>,
    moduleOptionOverrides?: Record<string, unknown>,
  ): Promise<void>;
  export default function decode(
    buffer: ArrayBuffer,
    options?: { preserveOrientation?: boolean },
  ): Promise<{
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
  }>;
}
