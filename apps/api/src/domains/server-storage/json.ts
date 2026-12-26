import { BadRequestException, PayloadTooLargeException } from "@nestjs/common";

type Field =
  "Channel event" | "Cache value" | "KV value" | "Durable object state" | "Queue message";

function validate(value: unknown, field: Field, depth: number) {
  if (depth > 64) throw new BadRequestException(`${field} exceeds 64 levels of nesting`);
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return;
  if (typeof value !== "object" || Object.getOwnPropertySymbols(value).length)
    throw new BadRequestException(`${field} must be JSON`);
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new BadRequestException(`${field} must be a plain JSON object`);
  for (const child of Array.isArray(value) ? value : Object.values(value))
    validate(child, field, depth + 1);
}

/** Serialize customer JSON as a string so fields such as "$set" remain ordinary data in BSON. */
export function encodeStorageJson(value: unknown, field: Field): string {
  validate(value, field, 0);
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > 256 * 1024)
    throw new PayloadTooLargeException(`${field} exceeds 256 KiB`);
  return json;
}
