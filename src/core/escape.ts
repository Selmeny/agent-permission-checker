const C0_C1 = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

function hex(code: number, width: number): string {
  return code.toString(16).toUpperCase().padStart(width, "0");
}

/** Escape C0, C1, DEL, and bidi override characters for terminal-safe output. */
export function escapeControls(value: string): string {
  return value.replace(C0_C1, (ch) => {
    const code = ch.charCodeAt(0);
    if (code === 0x1b) return "\\x1B";
    if (code <= 0xff) return `\\x${hex(code, 2)}`;
    return `\\u${hex(code, 4)}`;
  });
}

/** Escape control characters and ANSI introducers from untrusted input strings. */
export function sanitizeOutput(value: string): string {
  return escapeControls(value);
}

export function jsonEscapeControls(value: string): string {
  return value.replace(C0_C1, (ch) => {
    const code = ch.charCodeAt(0);
    return `\\u${hex(code, 4)}`;
  });
}
