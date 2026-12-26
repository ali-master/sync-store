import { NotFoundException } from "@nestjs/common";
import * as z from "zod";
import { identifier, operation } from "./operation";
const templates = {
  python: [
    "class SyncStore:\n    def __init__(self, post): self.post = post",
    "    def NAME(self, body): return self.post(PATH, body)",
    "",
  ],
  go: [
    "package syncstore\ntype Client struct{Post func(string, []byte)([]byte,error)}",
    "func (c Client) NAME(body []byte)([]byte,error){return c.Post(PATH,body)}",
    "",
  ],
  rust: [
    "pub struct Client<F>(pub F);\n#[allow(non_snake_case)]\nimpl<F> Client<F> where F: Fn(&str,&str)->Result<String,String> {",
    "pub fn NAME(&self, body:&str)->Result<String,String>{(self.0)(PATH,body)}",
    "}",
  ],
  php: [
    "<?php\nfinal class SyncStore {\n public function __construct(private Closure $post){}",
    " public function NAME(array $body): mixed {return ($this->post)(PATH,$body);}",
    "}",
  ],
  java: [
    "public record SyncStore(java.util.function.BiFunction<String,String,String> post) {",
    " public String NAME(String json){return post.apply(PATH,json);}",
    "}",
  ],
  csharp: [
    "public sealed class SyncStore(System.Func<string,string,string> post) {",
    " public string NAME(string json) => post(PATH,json);",
    "}",
  ],
  dart: [
    "class SyncStore {\n final Future<Object?> Function(String,Map<String,dynamic>) post;\n SyncStore(this.post);",
    " Future<Object?> NAME(Map<String,dynamic> body) => post(PATH,body);",
    "}",
  ],
  swift: [
    "import Foundation\npublic struct SyncStore {\n let post:(String,Data)async throws->Data\n public init(post:@escaping (String,Data)async throws->Data){self.post=post}",
    " public func NAME(_ body:Data) async throws -> Data {try await post(PATH,body)}",
    "}",
  ],
};
const targets = z.enum(["python", "go", "rust", "php", "java", "csharp", "dart", "swift"]);
async function routes(namespace: string) {
  const { services } = await import("./catalog");
  return Object.entries(services).flatMap(([service, actions]) =>
    Object.entries(actions)
      .filter(([, op]) => !op.scope.startsWith("admin:"))
      .map(([action, op]) => ({
        name: ("Call_" + service + "_" + action).replaceAll("-", "_"),
        path: "/api/v1/services/" + namespace + "/" + service + "/" + action,
        op,
      })),
  );
}
export const languages = {
  routes: operation(
    "admin:read",
    "List the portable data methods and their required grants",
    z.strictObject({}),
    {},
    async (ctx) =>
      (await routes(ctx.namespace)).map(({ name, path, op }) => ({ name, path, scope: op.scope })),
  ),
  contract: operation(
    "admin:read",
    "Inspect a backend binding and its JSON schema",
    z.strictObject({ name: identifier }),
    { name: "Call_database_list" },
    async (ctx, v) => {
      const row = (await routes(ctx.namespace)).find((r) => r.name === v.name);
      if (!row) throw new NotFoundException();
      return {
        path: row.path,
        scope: row.op.scope,
        sample: row.op.sample,
        schema: z.toJSONSchema(row.op.schema, { io: "input", unrepresentable: "any" }),
      };
    },
  ),
  generate: operation(
    "admin:read",
    "Generate a backend client for the selected namespace",
    z.strictObject({ language: targets }),
    { language: "python" },
    async (ctx, v) => {
      const [header, line, footer] = templates[v.language];
      const methods = (await routes(ctx.namespace)).map((r) =>
        line.replace("NAME", r.name).replace("PATH", JSON.stringify(r.path)),
      );
      return { source: [header, ...methods, footer].join("\n") };
    },
  ),
};
