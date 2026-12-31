import { MAX_INPUT_BYTES } from "./types.js";
import { fail } from "./errors.js";

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function assertInputSize(text: string): void {
  const n = utf8ByteLength(text);
  if (n > MAX_INPUT_BYTES) {
    fail("$", `input exceeds ${MAX_INPUT_BYTES} bytes (256 KiB)`);
  }
}
