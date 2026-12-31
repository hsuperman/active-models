import type { PanelProps, PanelTaskBoard, PanelTaskRow } from "@infinitary/contracts";
import { Empty, MicroLabel, nowGroupOf, workingLightOf } from "@infinitary/ui";
import { useEffect, useMemo, useState } from "react";
import styles from "./panel.css";

const STATUSES = ["working", "merging", "blocked"] as const;
type Status = (typeof STATUSES)[number];

const STATUS_LABELS: Record<Status, string> = {
  working: "Working",
  merging: "Merging",
  blocked: "Blocked or stalled",
};

type ModelRow = { id: string; name: string; counts: Record<Status, number>; total: number };
type Harness = { id: string; name: string; models: ModelRow[]; total: number };

type TaskPosture = { reason?: string; review?: unknown };

// Keep in step with classifyTask in ../queue-backlog/panel.tsx: a panel cannot import another's files.
// Its blocked, stalled and access counts are all "blocked" here; queued and backlog are left out.
function statusOf(task: PanelTaskRow): Status | null {
  if (nowGroupOf(task) !== "working") return null;
  const light = workingLightOf(task);
  if (light === "now") return "working";
  if (light !== "idle") return null;
  const posture = (task as PanelTaskRow & { workPosture?: TaskPosture }).workPosture;
  return posture?.reason === "checks" || posture?.review ? "merging" : "blocked";
}

const HARNESS_NAMES: Record<string, string> = {
  "anthropic-claude": "Claude",
  "openai-codex": "Codex",
  "google-antigravity": "Antigravity",
};

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** claude-opus-5-5 reads Opus 5.5, gpt-6.2-sol reads GPT-6.2 Sol. */
function modelName(model: string): string {
  return model
    .replace(/^claude-/, "")
    .replace(/(\d)-(?=\d{1,2}(-|$))/g, "$1.")
    .split("-")
    .map(capitalize)
    .join(" ")
    .replace(/^Gpt /, "GPT-");
}

function harnessesOf(board: PanelTaskBoard): Harness[] {
  const harnesses = new Map<string, Harness>();
  const models = new Map<string, ModelRow>();

  for (const task of board.tasks) {
    const status = statusOf(task);
    if (!status) continue;

    // A task's model is "<harness>/<model>" and names no account or computer.
    const id = task.model ?? "";
    const slash = id.indexOf("/");
    const harnessId = slash < 0 ? "" : id.slice(0, slash);

    let harness = harnesses.get(harnessId);
    if (!harness) {
      const name = HARNESS_NAMES[harnessId] ?? (harnessId ? modelName(harnessId) : "Other");
      harness = { id: harnessId, name, models: [], total: 0 };
      harnesses.set(harnessId, harness);
    }
    let model = models.get(id);
    if (!model) {
      const name = id ? modelName(id.slice(slash + 1)) : "Model not known";
      model = { id, name, counts: { working: 0, merging: 0, blocked: 0 }, total: 0 };
      models.set(id, model);
      harness.models.push(model);
    }
    model.counts[status] += 1;
    model.total += 1;
    harness.total += 1;
  }

  const busiestFirst = (a: { total: number; name: string }, b: { total: number; name: string }) =>
    b.total - a.total || a.name.localeCompare(b.name);
  const sorted = [...harnesses.values()].sort(busiestFirst);
  for (const harness of sorted) harness.models.sort(busiestFirst);
  return sorted;
}

function ModelLine({ model, largest }: { model: ModelRow; largest: number }) {
  const shown = STATUSES.filter((status) => model.counts[status] > 0);
  const words = shown
    .map((status) => `${model.counts[status]} ${STATUS_LABELS[status].toLowerCase()}`)
    .join(", ");
  return (
    <div className="am-row" title={`${model.name}: ${words}`}>
      <span className="am-name">{model.name}</span>
      <div className="am-track" role="img" aria-label={words}>
        <div className="am-bar" style={{ width: `${(model.total / largest) * 100}%` }}>
          {shown.map((status) => (
            <span
              key={status}
              className={`am-segment am-${status}`}
              style={{ flexGrow: model.counts[status] }}
            />
          ))}
        </div>
      </div>
      <span className="am-total">{model.total}</span>
    </div>
  );
}

export default function Panel({ reads, rail }: PanelProps) {
  const [board, setBoard] = useState<PanelTaskBoard | null>(null);

  useEffect(() => reads.subscribe("tasks.board", { closed: false }, setBoard), [reads]);

  const harnesses = useMemo(() => (board ? harnessesOf(board) : null), [board]);

  useEffect(() => {
    const total = harnesses?.reduce((sum, harness) => sum + harness.total, 0);
    rail?.summarize(total ? [{ text: `${total} active` }] : null);
  }, [rail, harnesses]);

  if (!harnesses) return <Empty>Loading tasks</Empty>;
  if (harnesses.length === 0) return <Empty>No active tasks</Empty>;

  const largest = Math.max(...harnesses.flatMap((harness) => harness.models.map((m) => m.total)));

  return (
    <>
      <style>{styles}</style>
      <div className="am-root">
        {harnesses.map((harness) => (
          <section key={harness.id} className="am-harness">
            <MicroLabel>{harness.name}</MicroLabel>
            {harness.models.map((model) => (
              <ModelLine key={model.id} model={model} largest={largest} />
            ))}
          </section>
        ))}
        <div className="am-legend">
          {STATUSES.map((status) => (
            <span key={status} className="am-key">
              <span className={`am-swatch am-${status}`} />
              {STATUS_LABELS[status]}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
