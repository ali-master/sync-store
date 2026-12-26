import { assertSchema } from "../services/schema";
import { openValue, sealValue, tenantOfOwner } from "../../modules/db/value-cipher";
import { Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { Database, InjectDatabase } from "../../modules/db";
import { KV_COLLECTION } from "./kv.indexes";
import {
  kvBatchKeys,
  kvKey,
  kvNamespace,
  kvPage,
  kvWrite,
  type KvListOptions,
} from "./kv.validation";

interface KvDocument {
  _id: string;
  owner: string;
  namespace: string;
  key: string;
  json: string;
  expiresAt: Date;
}

// A permanent entry sorts after every real expiry, so one covered date predicate selects live keys.
const noExpiry = new Date(8_640_000_000_000_000);
const live = () => ({ expiresAt: { $gt: new Date() } });
const documentId = (owner: string, namespace: string, key: string) =>
  JSON.stringify([owner, kvNamespace(namespace), kvKey(key)]);
const metadata = ({ key, expiresAt }: Pick<KvDocument, "key" | "expiresAt">) => ({
  key,
  expiresAt: expiresAt.getTime() === noExpiry.getTime() ? null : expiresAt.toISOString(),
});

@Injectable()
export class KvService {
  constructor(@InjectDatabase() private readonly db: Database) {}

  private get entries() {
    return this.db.native.collection<KvDocument>(KV_COLLECTION);
  }

  async get(owner: string, namespace: string, key: string) {
    const entry = await this.entries.findOne(
      { _id: documentId(owner, namespace, key), ...live() },
      { projection: { _id: 0, key: 1, json: 1, expiresAt: 1 } },
    );
    if (!entry) throw new NotFoundException("KV key not found");
    return {
      ...metadata(entry),
      value: JSON.parse(openValue(tenantOfOwner(owner), entry.json)) as unknown,
    };
  }

  async getMany(owner: string, namespace: string, body: unknown) {
    const keys = kvBatchKeys(body);
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    const ids = [...counts.keys()].map((key) => documentId(owner, namespace, key));
    const cursor = this.entries.find(
      { _id: { $in: ids }, ...live() },
      { projection: { _id: 0, key: 1, json: 1, expiresAt: 1 } },
    );
    const found = new Map<string, { key: string; expiresAt: string | null; value: unknown }>();
    const tenant = tenantOfOwner(owner);
    let bytes = 0;
    for await (const entry of cursor) {
      const json = openValue(tenant, entry.json);
      bytes += Buffer.byteLength(json) * counts.get(entry.key)!;
      if (bytes > 512 * 1024)
        throw new PayloadTooLargeException("KV batch values exceed 512 KiB; request fewer keys");
      found.set(entry.key, { ...metadata(entry), value: JSON.parse(json) });
    }
    return { entries: keys.map((key) => found.get(key) ?? null) };
  }

  async put(
    owner: string,
    namespace: string,
    key: string,
    body: unknown,
    session?: import("mongodb").ClientSession,
  ) {
    const _id = documentId(owner, namespace, key);
    const { json, expiresAt } = kvWrite(body);
    await assertSchema(this.db, owner, namespace, JSON.parse(json));
    const expiry = expiresAt ?? noExpiry;
    await this.entries.updateOne(
      { _id },
      {
        $set: { json: sealValue(tenantOfOwner(owner), json), expiresAt: expiry },
        $setOnInsert: { owner, namespace, key },
      },
      { upsert: true, session },
    );
    return metadata({ key, expiresAt: expiry });
  }

  async remove(owner: string, namespace: string, key: string) {
    const result = await this.entries.deleteOne({
      _id: documentId(owner, namespace, key),
      ...live(),
    });
    return { deleted: result.deletedCount === 1 };
  }

  async list(owner: string, namespace: string, options: KvListOptions = {}) {
    const { count, range } = kvPage(options);
    const entries = await this.entries
      .find(
        { owner, namespace: kvNamespace(namespace), key: range, ...live() },
        { projection: { _id: 0, key: 1, expiresAt: 1 } },
      )
      .sort({ key: 1 })
      .limit(count + 1)
      .toArray();
    const more = entries.length > count;
    if (more) entries.pop();
    return {
      keys: entries.map(metadata),
      nextCursor: more ? entries[entries.length - 1].key : null,
    };
  }
}
