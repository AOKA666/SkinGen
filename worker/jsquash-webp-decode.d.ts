declare module "@jsquash/webp/decode" {
  export function init(
    module?: WebAssembly.Module | Record<string, unknown>,
    moduleOptionOverrides?: Record<string, unknown>,
  ): Promise<void>;
  export default function decode(buffer: ArrayBuffer): Promise<{
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
  }>;
}
