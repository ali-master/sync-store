import { BSON } from "mongodb";
import {
  openValue,
  protectsTenant,
  sealValue,
  tenantOfOwner,
} from "../../../modules/db/value-cipher";
import { storageTenant } from "../services/access-policy";

export type ReceiptCollection = "mutation_receipts" | "durable_object_receipts";

/** A durable receipt is scoped by [objectKey, operationId]; objectKey is [owner, namespace, id]. */
export function receiptTenant(collection: ReceiptCollection, id: string): string {
  const [scope] = JSON.parse(id);
  return collection === "mutation_receipts"
    ? storageTenant(scope)
    : tenantOfOwner(JSON.parse(scope)[0]);
}

/** Preserve BSON dates and other native result types that a JSON round trip would change. */
export function sealReceiptResult(tenant: string, result: unknown): string {
  if (!protectsTenant(tenant)) throw new Error("Tenant receipt encryption is not configured");
  const bson = BSON.serialize({ result: result ?? null });
  return sealValue(tenant, Buffer.from(bson).toString("base64"));
}

export function openReceiptResult(tenant: string, sealed: string): unknown {
  if (!sealed.startsWith("ssenc1.")) throw new Error("Invalid encrypted receipt");
  const bytes = Buffer.from(openValue(tenant, sealed), "base64");
  return BSON.deserialize(bytes).result;
}
