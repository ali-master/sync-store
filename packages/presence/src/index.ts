import { serviceClient, type ServiceOptions } from "@usex/sync-store-sdk";

type Status = { state: "online" | "editing" | "typing" | "away"; position?: number };
export class Presence {
  private readonly request;
  constructor(options: ServiceOptions) {
    this.request = serviceClient(options, "presence");
  }
  list(room: string) {
    return this.request<Array<Status & { member: string; expiresAt: string }>>("list", {}, room);
  }
  heartbeat(room: string, status: Status = { state: "online" }) {
    return this.request("heartbeat", status, room);
  }
  leave(room: string) {
    return this.request("leave", {}, room);
  }
  async join(
    room: string,
    status: Status,
    onChange: (members: Awaited<ReturnType<Presence["list"]>>) => void,
    onError: (error: unknown) => void,
  ) {
    let stopped = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      await this.heartbeat(room, status);
      const members = await this.list(room);
      if (!stopped) onChange(members);
    };
    await refresh();
    let current = Promise.resolve();
    const tick = () => {
      current = refresh()
        .catch(onError)
        .finally(() => {
          if (!stopped) timer = setTimeout(tick, 15000);
        });
    };
    timer = setTimeout(tick, 15000);
    return async () => {
      stopped = true;
      clearTimeout(timer);
      await current;
      await this.leave(room);
    };
  }
}
