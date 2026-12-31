export const MAX_ERROR_KEY = 80;

export class InputError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(message);
    this.name = "InputError";
    this.path = path;
  }
}

/** Truncate long key names in error paths and messages. */
export function clipErrorText(value: string, max = MAX_ERROR_KEY): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}...`;
}

export function quoteKey(key: string): string {
  return JSON.stringify(clipErrorText(key));
}

export function fail(path: string, message: string): never {
  throw new InputError(clipErrorText(path), message);
}
