import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { mutationSession, receipted } from "../sync-storage/repositories/mutation-context";
import { durableReceipts } from "./durable-objects.indexes";
import { encodeStorageJson } from "../server-storage/json";
import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { MongoServerError } from "mongodb";
import { Database, InjectDatabase } from "@root/modules/db";

type StoredObject = {
  _id: string;
  owner: string;
  namespace: string;
  id: string;
  version: number;
  exists: boolean;
  value: string | null;
  updatedAt: Date;
};

const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

function name(value: unknown, label: string): string {
  if (typeof value !== "string" || !namePattern.test(value))
    throw new BadRequestException(`Invalid durable object ${label}`);
  return value;
}

function integer(value: unknown, label: string, min: number, max: number): number {
  const parsed =
    typeof value === "string" && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isSafeInteger(parsed) || parsed < min || parsed > max)
    throw new BadRequestException(`Invalid ${label}`);
  return parsed;
}

function snapshot(
  id: string,
  row: Pick<StoredObject, "exists" | "version" | "value" | "updatedAt"> | null,
) {
  return {
    id,
    version: row?.version ?? 0,
    exists: row?.exists ?? false,
    value: row?.value == null ? null : JSON.parse(row.value),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

@Injectable()
export class DurableObjectsService {
  constructor(@InjectDatabase() private readonly database: Database) {}

  private get objects() {
    return this.database.native.collection<StoredObject>("durable_objects", {
      readPreference: "primary",
      readConcern: { level: "majority" },
    });
  }

  async list(owner: string, namespace: string, after?: string, limit?: string | number) {
    const size = integer(limit === undefined ? 50 : limit, "limit", 1, 100);
    const rows = await this.objects
      .find(
        {
          owner,
          namespace: name(namespace, "namespace"),
          exists: true,
          ...(after === undefined ? {} : { id: { $gt: name(after, "cursor") } }),
        },
        { projection: { _id: 0, id: 1, version: 1, updatedAt: 1 } },
      )
      .sort({ id: 1 })
      .limit(size + 1)
      .toArray();
    const items = rows.slice(0, size).map(({ id, version, updatedAt }) => ({
      id,
      version,
      updatedAt: updatedAt.toISOString(),
    }));
    return { items, nextCursor: rows.length > size ? items[size - 1].id : null };
  }

  async get(owner: string, namespace: string, id: string) {
    const key = JSON.stringify([owner, name(namespace, "namespace"), name(id, "id")]);
    const row = await this.objects.findOne({ _id: key });
    if (row?.value != null) row.value = openValue(tenantOfOwner(owner), row.value);
    return snapshot(id, row);
  }

  put(owner: string, namespace: string, id: string, body: unknown, requestId?: string) {
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !Object.hasOwn(body, "value") ||
      !Object.hasOwn(body, "expectedVersion")
    )
      throw new BadRequestException("Provide value and expectedVersion");
    if (Object.keys(body).some((key) => key !== "value" && key !== "expectedVersion"))
      throw new BadRequestException("Unknown durable object write option");
    const { expectedVersion, value } = body as { expectedVersion: unknown; value: unknown };
    if (typeof expectedVersion !== "number")
      throw new BadRequestException("Invalid expectedVersion");
    return this.change(
      owner,
      namespace,
      id,
      expectedVersion,
      encodeStorageJson(value, "Durable object state"),
      requestId,
    );
  }

  delete(
    owner: string,
    namespace: string,
    id: string,
    expectedVersion: unknown,
    requestId?: string,
  ) {
    return this.change(owner, namespace, id, expectedVersion, null, requestId);
  }

  private async change(
    owner: string,
    namespace: string,
    id: string,
    expected: unknown,
    value: string | null,
    requestId?: string,
  ) {
    const key = JSON.stringify([owner, name(namespace, "namespace"), name(id, "id")]);
    const version = integer(expected, "expectedVersion", 0, Number.MAX_SAFE_INTEGER - 1);
    const write = () => this.compareAndSwap(key, owner, namespace, id, version, value);
    if (requestId === undefined) return write();
    const result = await receipted(
      this.database,
      key,
      requestId,
      {
        method: value === null ? "DELETE" : "PUT",
        version,
        value: value === null ? null : JSON.parse(value),
      },
      async () => JSON.stringify(await write()),
      { ...durableReceipts, tenant: tenantOfOwner(owner) },
    );
    // Keep application JSON opaque to the BSON driver, including keys such as _bsontype.
    return JSON.parse(result) as Awaited<ReturnType<typeof write>>;
  }

  private async compareAndSwap(
    key: string,
    owner: string,
    namespace: string,
    id: string,
    version: number,
    value: string | null,
  ) {
    const session = mutationSession.getStore();
    if (value === null && version === 0) {
      if (await this.objects.findOne({ _id: key }, { projection: { _id: 1 }, session }))
        throw new ConflictException("Durable object version changed");
      return snapshot(id, null);
    }
    const next = { exists: value !== null, version: version + 1, value, updatedAt: new Date() };
    try {
      const result = await this.objects.updateOne(
        { _id: key, version },
        {
          $set: { ...next, value: value === null ? null : sealValue(tenantOfOwner(owner), value) },
          $setOnInsert: { owner, namespace, id },
        },
        { upsert: version === 0, ...(session ? { session } : { writeConcern: { w: "majority" } }) },
      );
      if (result.matchedCount || result.upsertedCount) return snapshot(id, next);
    } catch (error) {
      // Competing creates contend on the same unique MongoDB _id.
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    }
    throw new ConflictException("Durable object version changed");
  }
}
