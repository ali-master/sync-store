"use client";
import { useLayoutEffect, useRef } from "react";
import { createSelectBox, type SelectProps } from "../../../../../packages/devtools/src/ui/select";

export function Select({ className = "w-full", ...props }: SelectProps & { className?: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const control = useRef<ReturnType<typeof createSelectBox> | null>(null);
  useLayoutEffect(() => {
    const config = { ...props, controlled: true };
    if (control.current) control.current.update(config);
    else control.current = createSelectBox(host.current!, config);
  });
  useLayoutEffect(
    () => () => {
      control.current?.dispose();
      control.current = null;
    },
    [],
  );
  return <span className={"sx-box " + className} ref={host} />;
}
