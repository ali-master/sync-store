import { ServerStorageClient, type ServerStorageOptions } from "@usex/sync-store/server";
export type Plan = {
  name: string;
  base: number;
  perThousand: number;
  included: number;
  ceiling: number;
};
export type Statement = {
  month: string;
  plan: string;
  requests: number;
  cents: number;
  capped: boolean;
  closed: boolean;
  id: string;
};
export function billing(options: ServerStorageOptions) {
  const client = new ServerStorageClient(options);
  const namespace = "default";
  return {
    subscribe: (input: { month: string; plan: Plan }) =>
      client.adminService<{ month: string }>(namespace, "billing", "subscribe", input),
    estimate: (input: { month: string }) =>
      client.adminService<Statement>(namespace, "billing", "estimate", input),
  };
}

/** Prepare an unsubmitted Stripe invoice item for reconciliation in a test environment. */
export function invoiceItem(statement: Statement, customer: string) {
  if (
    !statement.closed ||
    !/^cus_[a-zA-Z0-9]+$/.test(customer) ||
    !Number.isSafeInteger(statement.cents) ||
    statement.cents < 0
  )
    throw Error("Invalid draft");
  return {
    params: {
      customer,
      amount: statement.cents,
      currency: "usd",
      description: "Sync Store " + statement.month,
    },
    options: { idempotencyKey: statement.id },
  };
}
