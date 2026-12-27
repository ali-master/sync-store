import { JsonText } from "@/components/json";
import { useState } from "react";
import { Button } from "@/components/motion/button/base";
import { Select } from "@/components/motion/select";
import type { Row } from "@/lib/console";
import { useConsole } from "@/lib/console-actions";
import { helpClass, jsonClass, labelClass } from "./sheet";

/** Show one conflict and record a resolution proposal; the recorded result replaces the JSON. */
export function ConflictInspector({
  selected,
  strategy,
  onStrategyChange,
}: {
  selected: Row;
  strategy: string;
  onStrategyChange: (strategy: string) => void;
}) {
  const { request, busy, refresh, setConfirm, setNotice } = useConsole();
  const [editor, setEditor] = useState(() => JSON.stringify(selected, null, 2));
  return (
    <>
      <pre className={jsonClass}>
        <JsonText text={editor} />
      </pre>
      <div className="space-y-4 border-t pt-5">
        <div className="space-y-1.5">
          <span className={labelClass}>Resolution strategy</span>
          <Select
            label="Resolution strategy"
            value={strategy}
            onValueChange={onStrategyChange}
            options={[
              { value: "last_write_wins", label: "Use conflicting value" },
              { value: "first_write_wins", label: "Keep original value" },
              { value: "merge", label: "Merge values" },
            ]}
          />
          <p className={helpClass}>
            Records a proposal only. Review resolvedValue, then apply it explicitly in Data
            explorer.
          </p>
        </div>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() =>
            setConfirm({
              text: "Record this conflict resolution proposal? The stored item will remain unchanged.",
              run: async () => {
                const result = await request("conflicts/" + selected._id + "/resolve", "POST", {
                  strategy,
                });
                setEditor(JSON.stringify(result, null, 2));
                setNotice("Proposal recorded; storage has not changed.");
                refresh();
              },
            })
          }
        >
          Record resolution
        </Button>
      </div>
    </>
  );
}
