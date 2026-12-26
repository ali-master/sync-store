import { serviceClient, type ServiceOptions } from "@usex/sync-store-sdk";

export class PubSub<T = unknown> {
  private readonly request;
  constructor(options: ServiceOptions) {
    this.request = serviceClient(options, "pubsub");
  }
  publish(channel: string, value: T) {
    return this.request<{ seq: number }>("publish", { value }, channel);
  }
  read(channel: string, after = 0) {
    return this.request<Array<{ seq: number; value: T }>>("read", { after }, channel);
  }
  subscribe(
    channel: string,
    listener: (value: T, sequence: number) => void | Promise<void>,
    onError: (error: unknown) => void,
    after = 0,
  ) {
    let stopped = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      let delay = 1000;
      try {
        const rows = await this.read(channel, after);
        for (const row of rows) {
          if (stopped) return;
          await listener(row.value, row.seq);
          after = row.seq;
        }
        if (rows.length === 32) delay = 0;
      } catch (error) {
        if (!stopped) onError(error);
        delay = 5000;
      }
      if (!stopped) timer = setTimeout(poll, delay);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }
}
