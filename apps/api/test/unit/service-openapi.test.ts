import { expect, test } from "bun:test";
import type { OpenAPIObject } from "@nestjs/swagger";
import { addServicePaths } from "../../src/domains/services/openapi";
import { services } from "../../src/domains/services/catalog";
test("service schemas resolve recursive JSON and never expose credential examples", async () => {
  const doc = { paths: {} } as OpenAPIObject;
  addServicePaths(doc);
  for (const [name, actions] of Object.entries(services)) {
    for (const [action, op] of Object.entries(actions)) {
      const path =
        "/api/v1/" +
        (op.scope.startsWith("admin:") ? "admin/" : "") +
        "services/{namespace}/" +
        name +
        "/" +
        action;
      expect(doc.paths[path].post?.operationId).toBe("service-" + name + "-" + action);
    }
  }
  const encoded = JSON.stringify(doc);
  expect(encoded).not.toContain("#/definitions/");
  for (const [, key] of encoded.matchAll(/"#\/components\/schemas\/([^"]+)"/g))
    expect(doc.components?.schemas?.[key]).toBeDefined();
  expect(
    doc.paths["/api/v1/services/{namespace}/secrets/put"].post?.requestBody,
  ).not.toHaveProperty("content.application/json.example");
});
