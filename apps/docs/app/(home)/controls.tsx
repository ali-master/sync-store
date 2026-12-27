"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const command = "bun add @usex/sync-store-sdk";

export function InstallCommand() {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2400);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setFeedback("Copied!");
    } catch {
      setFeedback("Select the command to copy it manually.");
    }
  }

  return (
    <div className="home-install">
      <code>{command}</code>
      <button type="button" onClick={copy} aria-label="Copy install command">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="8" y="8" width="12" height="13" rx="2" />
          <path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2" />
        </svg>
      </button>
      <span role="status">{feedback}</span>
    </div>
  );
}

export function Directory({ children }: { children: ReactNode }) {
  const [list, setList] = useState(false);
  const groups = useRef<HTMLDivElement>(null);

  function switchView(showList: boolean) {
    setList(showList);
    groups.current?.querySelectorAll("details").forEach((group) => {
      group.open = showList;
    });
  }

  return (
    <section className="capabilities" aria-labelledby="capabilities-title">
      <div className="directory-heading">
        <h2 id="capabilities-title">Explore the platform</h2>
        <div role="group" aria-label="Guide layout">
          <button type="button" aria-pressed={!list} onClick={() => switchView(false)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
            </svg>
            Overview
          </button>
          <button type="button" aria-pressed={list} onClick={() => switchView(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5" />
            </svg>
            All guides
          </button>
        </div>
      </div>
      <div ref={groups} className={list ? "guide-list" : "guide-cards"}>
        {children}
      </div>
    </section>
  );
}
