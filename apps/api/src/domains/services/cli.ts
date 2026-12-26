import * as z from "zod";
import { identifier, operation } from "./operation";
import { NotFoundException } from "@nestjs/common";
async function catalog() {
  return (await import("./catalog")).services;
}
export const cli = {
  commands: operation(
    "admin:read",
    "List service commands and their scopes",
    z.strictObject({}),
    {},
    async () => {
      const services = await catalog();
      return Object.entries(services).flatMap(([service, actions]) =>
        Object.entries(actions).map(([action, op]) => ({
          service,
          action,
          scope: op.scope,
          read: op.read,
        })),
      );
    },
  ),
  describe: operation(
    "admin:read",
    "Inspect a command before running it",
    z.strictObject({ service: identifier, action: identifier }),
    { service: "incidents", action: "budget" },
    async (_, v) => {
      const services = await catalog();
      const actions = Object.hasOwn(services, v.service) && services[v.service];
      if (!actions || !Object.hasOwn(actions, v.action)) throw new NotFoundException();
      const { scope, description, sample, read } = actions[v.action];
      return { scope, description, sample, read };
    },
  ),
};
