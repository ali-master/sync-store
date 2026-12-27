import { JsonEditor, JsonDiff, decode } from "@/components/json";
import { useState } from "react";
import { Button } from "@/components/motion/button/base";
import { display, prettyJson, type Row } from "@/lib/console";
import { useConsole } from "@/lib/console-actions";
import { helpClass, labelClass, textareaClass } from "./sheet";

/** Preview a retained version against the current value before restoring it. */
export function HistoryInspector({ selected }: { selected: Row }) {
  const { request, run, busy, setConfirm, mutationDone } = useConsole();
  const [historyPreview, setHistoryPreview] = useState<Row | null>(null);
  return (
    <div className="space-y-5">
      <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <p className="font-medium">
          Version {selected.version} · {display(selected.lastModified)}
        </p>
        <p className="font-mono text-xs break-all text-muted-foreground">
          {selected.userId} / {selected.key}
        </p>
        <p className={helpClass}>
          {selected.isDeleted
            ? "This version represents a deletion."
            : "This version contains a stored value."}
        </p>
      </div>
      <label className="block space-y-1.5">
        <span className={labelClass}>Retained value</span>
        <JsonEditor
          readOnly
          rows={8}
          value={selected.isDeleted ? "Deleted" : prettyJson(selected.value)}
          className={textareaClass}
        />
      </label>
      <Button
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const preview = await request("history/preview", "POST", {
              userId: selected.userId,
              key: selected.key,
              revision: selected._id,
            });
            setHistoryPreview({ ...preview, requestId: crypto.randomUUID() });
          })
        }
      >
        Preview restore
      </Button>
      {historyPreview && (
        <section className="space-y-4 border-t pt-5">
          <h3 className="text-sm font-semibold">Review before restoring</h3>
          <JsonDiff
            before={
              historyPreview.current && !historyPreview.current.isDeleted
                ? decode(historyPreview.current.value)
                : undefined
            }
            after={
              historyPreview.snapshot.isDeleted ? undefined : decode(historyPreview.snapshot.value)
            }
            labels={["Current value", "Retained value"]}
          />
          <details>
            <summary className="cursor-pointer text-sm font-medium marker:text-muted-foreground">
              Metadata changes
            </summary>
            <JsonDiff
              before={decode(historyPreview.current?.metadata)}
              after={decode(historyPreview.snapshot.metadata)}
              labels={["Current metadata", "Retained metadata"]}
            />
          </details>
          <p className={helpClass}>
            This creates a new version and notifies connected clients. If another client changes the
            item, restore will stop and ask for a fresh preview.
          </p>
          <Button
            disabled={busy}
            onClick={() =>
              setConfirm({
                text: "Restore this version? Apply the previewed value as a new change. This action is recorded in the activity log.",
                run: async () => {
                  await request("history/restore", "POST", {
                    userId: selected.userId,
                    key: selected.key,
                    revision: selected._id,
                    expected: historyPreview.current
                      ? {
                          id: historyPreview.current.id,
                          version: historyPreview.current.version,
                        }
                      : null,
                    requestId: historyPreview.requestId,
                  });
                  mutationDone("Version restored and synchronized.");
                },
              })
            }
          >
            Restore version
          </Button>
        </section>
      )}
    </div>
  );
}
