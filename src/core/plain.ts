export const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function nullObject(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepFreezeNullProto<T>(value: T): T {
  return freezeWalk(cloneNullProto(value)) as T;
}

function cloneNullProto(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneNullProto);
  }
  if (isPlainObject(value)) {
    const out = nullObject();
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = cloneNullProto(value[key]);
    }
    return out;
  }
  return value;
}

function freezeWalk(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (const item of value) freezeWalk(item);
    return Object.freeze(value);
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) freezeWalk(value[key]);
    return Object.freeze(value);
  }
  return value;
}
