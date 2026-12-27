import Link from "next/link";
import { source } from "@root/lib/source";
import { Logo } from "../logo";
import { SyncDiagram } from "./sync-diagram";
import { CapabilityArt } from "./capability-art";
import { Directory, InstallCommand } from "./controls";
import "./home.css";

const categories = [
  {
    art: "sync",
    title: "Real-time sync",
    description:
      "Write JSON locally, sync across tabs and replay queued changes after reconnecting.",
    guides: ["client-sdk", "offline-sync", "tabs", "idempotency", "cdc"],
  },
  {
    art: "storage",
    title: "Storage & search",
    description: "Store keys, documents and files. Query by text, tags or vector similarity.",
    guides: ["server-storage", "database", "storage", "cache", "schema", "search", "vector"],
  },
  {
    art: "version",
    title: "Version control",
    description: "Branch your data, review changes and restore a single key or a full snapshot.",
    guides: [
      "branches-and-commits",
      "version-control",
      "history",
      "recovery",
      "project-backups",
      "backup",
    ],
  },
  {
    art: "collab",
    title: "Collaboration & rollouts",
    description: "Merge offline edits, track who’s in a room and test changes with feature flags.",
    guides: ["collab", "presence", "pubsub", "flags", "experiments"],
  },
  {
    art: "jobs",
    title: "Jobs & workflows",
    description: "Schedule jobs, coordinate workers and retry failed deliveries.",
    guides: [
      "queues",
      "scheduler",
      "workflows",
      "transactions",
      "locks",
      "webhooks",
      "dead-letters",
    ],
  },
  {
    art: "ai",
    title: "AI & MCP",
    description:
      "Connect assistants to your store, give agents memory and require approval for sensitive actions.",
    guides: ["mcp", "mcp-gateway", "memory", "agents"],
  },
  {
    art: "access",
    title: "Identity & access",
    description: "Isolate tenants, scope project keys and connect your identity provider.",
    guides: [
      "multi-tenancy",
      "projects",
      "permissions",
      "api-key-management",
      "dashboard-sso",
      "identity",
      "workload-identity",
    ],
  },
  {
    art: "protection",
    title: "Data protection",
    description: "Encrypt values and traffic, manage secrets and audit changes to your data.",
    guides: ["value-encryption", "transport-encryption", "secrets", "audit", "governance"],
  },
  {
    art: "insights",
    title: "Dashboard & insights",
    description:
      "Inspect records and sessions, configure your installation and track usage over time.",
    guides: ["dashboard", "settings", "operational-reports", "metrics", "telemetry", "alerts"],
  },
  {
    art: "scale",
    title: "Reliability & scale",
    description: "Set limits, replicate data across regions and rehearse recovery from outages.",
    guides: ["regions", "edge", "capacity", "rate-limiter", "resilience", "incidents", "chaos"],
  },
  {
    art: "tools",
    title: "Developer tools",
    description: "Replay sync events with DevTools, integrate your framework and test locally.",
    guides: ["devtools", "react", "frameworks", "languages", "cli", "emulator", "plugin-sdk"],
  },
  {
    art: "hosting",
    title: "Self-hosting",
    description:
      "Run Sync Store with Docker, plan database upgrades and deploy enterprise services.",
    guides: ["self-hosted", "deployment", "database-upgrades", "infra", "enterprise"],
  },
] as const;

export default function HomePage() {
  return (
    <div className="docs-home">
      <section className="home-hero" aria-labelledby="hero-title">
        <div className="home-width">
          <div className="hero-copy">
            <p className="hero-kicker">Developer documentation</p>
            <h1 id="hero-title">
              One store.
              <br />
              <span>Everywhere.</span>
            </h1>
            <p className="hero-description">
              Self-host real-time JSON sync across tabs, devices and services. Write offline and
              catch up automatically when you reconnect.
            </p>
            <div className="hero-actions">
              <Link href="/docs/getting-started">
                Get started
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 12h16m-7-7 7 7-7 7" />
                </svg>
              </Link>
              <Link href="/docs/playground">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 4q0-2 2-1l13 8q1 1 0 2L8 21q-2 1-2-1Z" />
                </svg>
                Playground
              </Link>
            </div>
            <InstallCommand />
          </div>
          <SyncDiagram />
        </div>
      </section>
      <div className="home-width">
        <Directory>
          {categories.map(({ art, title, description, guides }) => (
            <details key={title}>
              <summary>
                <CapabilityArt name={art} />
                <h3>{title}</h3>
                <p>{description}</p>
                <span>
                  {guides.length} guides
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 9l7 7 7-7" />
                  </svg>
                </span>
              </summary>
              <ul>
                {guides.map((slug) => {
                  const page = source.getPage(["guides", slug]);
                  if (!page) throw new Error(`Missing guide: ${slug}`);
                  return (
                    <li key={slug}>
                      <Link href={page.url} prefetch={false}>
                        {page.data.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </Directory>
        <footer className="home-footer">
          <span>
            <Logo size={24} /> Sync Store
          </span>
          <Link href="/docs">Documentation</Link>
          <Link href="/docs/reference/http-api">API reference</Link>
          <Link href="/docs/reference/configuration">Configuration</Link>
          <Link href="/docs/troubleshooting">Troubleshooting</Link>
          <a href="https://github.com/ali-master/sync-store">GitHub ↗</a>
        </footer>
      </div>
    </div>
  );
}
