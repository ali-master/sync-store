import { Select } from "@/components/motion/select";
import { useEffect, useState } from "react";
import { Button } from "@/components/motion/button/base";
import { useConsole } from "@/lib/console-actions";
import { useSession } from "@/lib/session";
import { helpClass, labelClass } from "./sheet";

type SlotStatus = {
  allowOverlap: boolean;
  currentLastUsedAt: string | null;
  previous: { active: boolean; expiresAt: string; lastUsedAt: string | null } | null;
};

function seen(date: string | null) {
  return date ? new Date(date).toLocaleString() : "No requests recorded";
}

export function KeyRotation({
  id,
  root,
  onSecret,
}: {
  id: string;
  root: boolean;
  onSecret: (key: string) => void;
}) {
  const { request, busy, setConfirm, refresh } = useConsole();
  const { token, setToken } = useSession();
  const [status, setStatus] = useState<SlotStatus | null>(null);
  const [failure, setFailure] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [revision, reload] = useState(0);
  const base = "keys/" + encodeURIComponent(id);
  useEffect(() => {
    let active = true;
    setStatus(null);
    setFailure("");
    void request(base + "/rotation")
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch((error) => {
        if (active)
          setFailure(error instanceof Error ? error.message : "Unable to load rotation status");
      });
    return () => {
      active = false;
    };
  }, [request, base, revision]);
  return (
    <section className="w-full space-y-3 rounded-xl border p-4">
      <h3 className="text-sm font-semibold">Secret rotation</h3>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {status && (
        <>
          <p className={helpClass}>Current secret last used: {seen(status.currentLastUsedAt)}</p>
          {status.previous && (
            <p className={helpClass}>
              Previous secret {status.previous.active ? "expires" : "expired"}{" "}
              {new Date(status.previous.expiresAt).toLocaleString()}. Last used:{" "}
              {seen(status.previous.lastUsedAt)}.
            </p>
          )}
          {status.allowOverlap && (
            <label className={labelClass}>
              Keep the previous secret valid for
              <Select
                label="Keep the previous secret valid for"
                className="mt-1 w-full"
                value={String(seconds)}
                onValueChange={(value) => setSeconds(Number(value))}
                disabled={busy}
                options={[
                  { value: "0", label: "Revoke immediately" },
                  { value: "900", label: "15 minutes" },
                  { value: "3600", label: "1 hour" },
                  { value: "86400", label: "1 day" },
                  { value: "604800", label: "7 days" },
                ]}
              />
            </label>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy || (seconds > 0 && !!status.previous?.active)}
            onClick={() =>
              setConfirm({
                text: seconds
                  ? "Rotate this key and keep its existing secret valid for the selected period?"
                  : "Rotate now and immediately invalidate every prior secret?",
                run: async () => {
                  const result = await request(base + "/rotate", "POST", {
                    graceSeconds: status.allowOverlap ? seconds : 0,
                  });
                  if (root) setToken(result.key, token);
                  onSecret(result.key);
                  reload((v) => v + 1);
                  refresh();
                },
              })
            }
          >
            Rotate secret
          </Button>
          {status.previous?.active && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                setConfirm({
                  text: "Revoke the previous secret now? Clients using the new secret will stay connected.",
                  run: async () => {
                    await request(base + "/rotation/revoke", "POST");
                    reload((v) => v + 1);
                    refresh();
                  },
                })
              }
            >
              Revoke previous secret
            </Button>
          )}
        </>
      )}
      <Button type="button" variant="ghost" disabled={busy} onClick={() => reload((v) => v + 1)}>
        Refresh status
      </Button>
    </section>
  );
}
