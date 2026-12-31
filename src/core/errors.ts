export class InputError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(message);
    this.name = "InputError";
    this.path = path;
  }
}

export function fail(path: string, message: string): never {
  throw new InputError(path, message);
}
