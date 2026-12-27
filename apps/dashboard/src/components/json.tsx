import { useId, type ComponentProps } from "react";
import { diffHTML, highlight } from "../../../../packages/devtools/src/ui/json";
import { colorEditor } from "../../../../packages/devtools/src/ui/editor";

export function JsonText({ text }: { text: string }) {
  return <span dangerouslySetInnerHTML={{ __html: highlight(text) }} />;
}
export function JsonEditor(props: ComponentProps<"textarea">) {
  return (
    <span className="jx-edit">
      <textarea {...props} ref={colorEditor} />
    </span>
  );
}
export function decode(value: unknown) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
export function JsonDiff({
  before,
  after,
  labels,
}: {
  before: unknown;
  after: unknown;
  labels?: string[];
}) {
  const name = useId();
  return (
    <div
      className="min-w-0"
      dangerouslySetInnerHTML={{ __html: diffHTML(before, after, name, labels) }}
    />
  );
}
