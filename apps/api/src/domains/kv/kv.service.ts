import { Injectable, NotFoundException } from "@nestjs/common";
import { Database, InjectDatabase } from "../../modules/db";
import { KV_COLLECTION } from "./kv.indexes";
import { kvKey, kvNamespace, kvPage, kvWrite, type KvListOptions } from "./kv.validation";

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
    return { ...metadata(entry), value: JSON.parse(entry.json) as unknown };
  }

  async put(owner: string, namespace: string, key: string, body: unknown) {
    const _id = documentId(owner, namespace, key);
    const { json, expiresAt } = kvWrite(body);
    const expiry = expiresAt ?? noExpiry;
    await this.entries.updateOne(
      { _id },
      { $set: { json, expiresAt: expiry }, $setOnInsert: { owner, namespace, key } },
      { upsert: true },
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
