import { useRef } from "react";

export type AdminRequest = (
  path: string,
  method?: string,
  body?: unknown,
  key?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
) => Promise<any>;

export class AdminRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Build the admin request helper once per console mount so its calls share one instance id. */
export function useAdminRequest(token: string): AdminRequest {
  const instance = useRef(crypto.randomUUID());

  /** Call only this dashboard's API origin; never persist credentials in web storage. */
  return async function request(
    path,
    method = "GET",
    body,
    key = token,
    signal,
    timeoutMs = 15000,
  ) {
    const response = await fetch("/api/v1/admin/" + path, {
      method,
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + key,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        "x-user-id": "dashboard",
        "x-instance-id": instance.current,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) {
      const detail = data.detail ?? data.message;
      throw new AdminRequestError(
        response.status,
        typeof detail === "string" ? detail : "Request failed (" + response.status + ")",
      );
    }
    return data.payload;
  };
}
