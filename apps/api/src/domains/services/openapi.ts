import type { OpenAPIObject } from "@nestjs/swagger";
import * as z from "zod";
import { services } from "./catalog";
import { secretAccess } from "./secrets";
import { identifier, type Operation } from "./operation";

/** Keep the REST contract and validation in sync, including recursive JSON schemas. */
export function addServicePaths(document: OpenAPIObject) {
  const groups: Record<string, Record<string, Operation>> = {
    ...services,
    secrets: { ...services.secrets, ...secretAccess },
  };
  const { pattern } = z.toJSONSchema(identifier);
  const components = (document.components ??= {});
  const models = (components.schemas ??= {});
  for (const [name, actions] of Object.entries(groups)) {
    for (const [action, op] of Object.entries(actions)) {
      const id = name + "-" + action;
      const encoded = z.toJSONSchema(op.schema, {
        target: "openapi-3.0",
        io: "input",
        unrepresentable: "any",
      });
      const { definitions, ...schema } = JSON.parse(
        JSON.stringify(encoded).replaceAll('"#/definitions/', '"#/components/schemas/' + id + "-"),
      );
      for (const [key, def] of Object.entries(definitions ?? {}))
        models[id + "-" + key] = def as (typeof models)[string];
      const admin = op.scope.startsWith("admin:");
      const path =
        "/api/v1/" + (admin ? "admin/" : "") + "services/{namespace}/" + name + "/" + action;
      document.paths[path] = {
        post: {
          operationId: "service-" + id,
          tags: ["Services / " + name],
          summary: op.description,
          description: "Required scope: " + op.scope,
          security: [{ bearer: [], "user-id": [], "instance-id": [] }],
          parameters: [
            { name: "namespace", in: "path", required: true, schema: { type: "string", pattern } },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema, ...(name === "secrets" ? {} : { example: op.sample }) },
            },
          },
          responses: {
            201: { description: "Operation result in payload" },
            400: { description: "Invalid input" },
            401: { description: "Authentication required" },
            403: { description: "Denied by access policy" },
            409: { description: "Conflicting revision" },
            429: { description: "Quota exceeded" },
          },
        },
      };
    }
  }
}
