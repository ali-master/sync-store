import { All, Controller, HttpException, Req, Res } from "@nestjs/common";
import type { FastifyRequest, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { Public } from "../../decorators/public.decorator";
import { Database, InjectDatabase } from "../../modules/db";
import { directory, scimAuth } from "../services/identity";

@Public()
@Controller("scim/v2")
export class ScimController {
  constructor(@InjectDatabase() private db: Database) {}
  @All([":kind", ":kind/:id"])
  async dispatch(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    res.header("Cache-Control", "private, no-store").type("application/scim+json");
    try {
      scimAuth(req.headers.authorization);
      const { kind, id } = req.params as { kind: string; id?: string };
      const output = await directory(
        this.db,
        req.method,
        kind,
        id,
        req.body,
        req.query as Record<string, unknown>,
        req.headers["if-match"],
      );
      if ("meta" in output) res.header("ETag", output.meta.version);
      if (req.method === "DELETE") return res.code(204).send();
      return res.code(req.method === "POST" ? 201 : 200).send(output);
    } catch (e) {
      const status = e instanceof HttpException ? e.getStatus() : e instanceof ZodError ? 400 : 500;
      return res.code(status).send({
        schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
        status: String(status),
        detail: "Directory operation rejected",
      });
    }
  }
}
