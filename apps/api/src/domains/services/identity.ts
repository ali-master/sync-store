import { createHash, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  HttpException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  UnauthorizedException,
} from "@nestjs/common";
import * as z from "zod";
import type { Database } from "../../modules/db";
import { BOOTSTRAP_KEY_ID } from "../admin/bootstrap-key";
import { operation, type Context } from "./operation";

const id = z.string().regex(/^[0-9a-f]{64}$/);
const email = z.email().max(254).toLowerCase();
const groupName = z.string().trim().min(1).max(128);
const members = z.array(z.object({ value: id })).max(1000);
const kind = z.enum(["Users", "Groups"]);
type Kind = z.infer<typeof kind>;
type Entry = {
  _id: string;
  kind: Kind;
  name: string;
  active: boolean;
  members: { value: string }[];
  version: number;
};
const rows = (db: Database) => db.native.collection<Entry>("service_directory");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const urn = "urn:ietf:params:scim:schemas:core:2.0:";
function resource(row: Entry) {
  return {
    schemas: [urn + (row.kind === "Users" ? "User" : "Group")],
    id: row._id,
    meta: { version: 'W/"' + row.version + '"' },
    ...(row.kind === "Users"
      ? { userName: row.name, active: row.active }
      : { displayName: row.name, members: row.members }),
  };
}
export function scimAuth(auth?: string) {
  const token = process.env.SCIM_TOKEN;
  if (
    !token ||
    token.length < 32 ||
    !auth ||
    !timingSafeEqual(Buffer.from(hash(auth)), Buffer.from(hash("Bearer " + token)))
  )
    throw new UnauthorizedException();
}
export async function assertDirectory(db: Database, address: string) {
  if (process.env.SCIM_TOKEN === undefined && !process.env.SSO_REQUIRED_GROUP) return;
  const user = hash("Users/" + address.toLowerCase());
  const group = process.env.SSO_REQUIRED_GROUP;
  if (
    !(await rows(db).findOne({ _id: user, active: true })) ||
    (group &&
      !(await rows(db).findOne({
        _id: hash("Groups/" + group),
        active: true,
        "members.value": user,
      })))
  )
    throw new ForbiddenException("Directory membership required");
}
export async function directory(
  db: Database,
  method: string,
  target: string,
  key?: string,
  body?: unknown,
  query: Record<string, unknown> = {},
  ifMatch?: string,
) {
  if (method === "GET" && !key && target === "ServiceProviderConfig") {
    return {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
      patch: { supported: true },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: 100 },
      sort: { supported: false },
      changePassword: { supported: false },
      etag: { supported: true },
      authenticationSchemes: [
        {
          type: "oauthbearertoken",
          name: "Bearer",
          description: "Installation provisioning credential",
        },
      ],
    };
  }
  const type = kind.parse(target);
  const table = rows(db);
  if (method === "GET" && !key) {
    const q = z
      .object({
        startIndex: z.coerce.number().int().min(1).max(100001).default(1),
        count: z.coerce.number().int().min(0).max(100).default(50),
        filter: z.string().max(512).optional(),
      })
      .parse(query);
    const match = q.filter?.match(/^(userName|displayName) eq "([^"]+)"$/i);
    if (
      q.filter &&
      (!match || match[1].toLowerCase() !== (type === "Users" ? "username" : "displayname"))
    )
      throw new BadRequestException("Unsupported filter");
    const filter = {
      kind: type,
      ...(type === "Groups" ? { active: true } : {}),
      ...(match
        ? { _id: hash(type + "/" + (type === "Users" ? match[2].toLowerCase() : match[2])) }
        : {}),
    };
    const [totalResults, list] = await Promise.all([
      table.countDocuments(filter),
      q.count
        ? table
            .find(filter)
            .sort({ _id: 1 })
            .skip(q.startIndex - 1)
            .limit(q.count)
            .toArray()
        : [],
    ]);
    return {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
      totalResults,
      startIndex: q.startIndex,
      itemsPerPage: list.length,
      Resources: list.map(resource),
    };
  }
  if (method === "POST" && !key) {
    const name =
      type === "Users"
        ? z.object({ userName: email }).parse(body).userName
        : z.object({ displayName: groupName }).parse(body).displayName;
    const fields = z
      .object({ active: z.boolean().default(true), members: members.default([]) })
      .parse(body);
    const row: Entry = {
      _id: hash(type + "/" + name),
      kind: type,
      name,
      active: fields.active,
      members: type === "Groups" ? fields.members : [],
      version: 1,
    };
    try {
      await table.insertOne(row);
    } catch (e) {
      if ((e as { code?: number }).code === 11000)
        throw new ConflictException("Account already exists");
      throw e;
    }
    return resource(row);
  }
  const prev = await table.findOne({ _id: id.parse(key), kind: type });
  if (!prev) throw new NotFoundException();
  if (method === "GET") return resource(prev);
  if (ifMatch !== undefined && ifMatch !== "*" && ifMatch !== resource(prev).meta.version)
    throw new HttpException("Directory version changed", 412);
  const next = { ...prev, version: prev.version + 1 };
  if (method === "DELETE") {
    next.active = false;
    next.members = [];
  } else if (method === "PUT") {
    if (type === "Users") {
      const v = z.object({ userName: email, active: z.boolean() }).parse(body);
      if (v.userName !== prev.name) throw new BadRequestException("Immutable name");
      next.active = v.active;
    } else {
      const v = z.object({ displayName: groupName, members }).parse(body);
      if (v.displayName !== prev.name) throw new BadRequestException("Immutable name");
      next.members = v.members;
      next.active = true;
    }
  } else if (method === "PATCH") {
    for (const o of z
      .object({
        Operations: z
          .array(
            z.object({
              op: z.string().toLowerCase(),
              path: z.string().optional(),
              value: z.unknown().optional(),
            }),
          )
          .min(1)
          .max(32),
      })
      .parse(body).Operations) {
      if (type === "Users" && o.op === "replace" && (!o.path || o.path === "active"))
        next.active = z
          .boolean()
          .parse(o.path ? o.value : z.object({ active: z.boolean() }).parse(o.value).active);
      else if (type === "Groups" && o.op === "remove" && o.path !== "members") {
        const match = o.path?.match(/^members\[value eq "([0-9a-f]{64})"\]$/i);
        if (!match) throw new BadRequestException("Unsupported member path");
        next.members = next.members.filter((m) => m.value !== match[1]);
      } else if (
        type === "Groups" &&
        o.path === "members" &&
        ["add", "remove", "replace"].includes(o.op)
      ) {
        const values = members.parse(o.value);
        const map = new Map(next.members.map((m) => [m.value, m]));
        if (o.op === "replace") map.clear();
        for (const m of values) {
          if (o.op === "remove") map.delete(m.value);
          else map.set(m.value, m);
        }
        next.members = members.parse([...map.values()]);
      } else throw new BadRequestException("Unsupported operation");
    }
  } else throw new BadRequestException();
  const result = await table.replaceOne({ _id: prev._id, version: prev.version }, next);
  if (!result.matchedCount) throw new ConflictException();
  return resource(next);
}
function installation(ctx: Context) {
  if (ctx.tenant || ctx.actor !== BOOTSTRAP_KEY_ID)
    throw new ForbiddenException("Installation administrator required");
  return ctx.database;
}
export const identity = {
  list: operation(
    "admin:read",
    "Browse installation users or groups",
    z.strictObject({ kind, startIndex: z.int().min(1) }),
    { kind: "Users", startIndex: 1 },
    async (ctx, v) => directory(installation(ctx), "GET", v.kind, undefined, undefined, v),
  ),
  sync: operation(
    "admin:write",
    "Provision a directory user or group",
    z.strictObject({
      kind,
      entry: z.union([
        z.strictObject({ userName: email, active: z.boolean() }),
        z.strictObject({ displayName: groupName, members }),
      ]),
    }),
    { kind: "Users", entry: { userName: "operator@example.org", active: false } },
    async (ctx, v) => directory(installation(ctx), "POST", v.kind, undefined, v.entry),
  ),
  status: operation(
    "admin:write",
    "Enable or suspend an SSO user",
    z.strictObject({ id, active: z.boolean() }),
    { id: "0".repeat(64), active: false },
    async (ctx, v) =>
      directory(installation(ctx), "PATCH", "Users", v.id, {
        Operations: [{ op: "replace", path: "active", value: v.active }],
      }),
  ),
};
