import {
  type Acknowledgements,
  acknowledge,
  ackStatus,
  canAcknowledge,
  pruneAcknowledgements,
  restore,
  SEVERITY_LEVEL,
} from "#/sim/lifecycle";
import { GROUND_CONTROL_CATEGORIES } from "#/sim/rules";
import { type ReactNode, useEffect, useState } from "react";
import type { Alert, AlertSeverity, TrackedAlert } from "#/sim/types";

type Props = {
  alerts: Alert[];
  onHover: (flightIds: string[]) => void;
  /**
   * Live mode only: the full tracked set. Alerts absent from detector output
   * but inside their grace period render dimmed as CLEARING instead of
   * vanishing — the visible half of the flicker suppression in lifecycle.ts.
   */
  tracked?: TrackedAlert[];
  /**
   * Shown under the nominal message when there is nothing to list. The
   * scenario page uses it to point a first-time visitor at a replay that
   * does raise an alert; a silent display is otherwise all they see.
   */
  empty?: ReactNode;
};

// Severity is encoded three ways at once — rail colour, text tag, and for
// critical an inverse-video header — so no tier depends on colour vision or
// on reading small print.
const SEV: Record<AlertSeverity, { color: string; tag: string }> = {
  critical: { color: "var(--color-critical)", tag: "CRIT" },
  warning: { color: "var(--color-warning)", tag: "WARN" },
  advisory: { color: "var(--color-advisory)", tag: "ADV" },
  info: { color: "var(--color-info)", tag: "INFO" },
};

/** An alert the controller has set aside: one quiet line, restored by a click. */
function AcknowledgedRow({ a, onHover, onRestore }: { a: Alert; onHover: Props["onHover"]; onRestore: () => void }) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 border-b border-[var(--color-line)] px-3 py-2 text-left opacity-60 hover:bg-[var(--color-panel-strong)] hover:opacity-100"
      onMouseEnter={() => onHover(a.flightIds)}
      onMouseLeave={() => onHover([])}
      onClick={onRestore}
      title="Acknowledged. Click to show it in full again."
      aria-label={`Show acknowledged alert again: ${a.title}`}
    >
      <span className="sev-chip" style={{ color: "var(--color-text-dim)" }}>
        ACK
      </span>
      <span className="font-mono text-xs text-[var(--color-text-dim)]">{SEV[a.severity].tag}</span>
      <span className="truncate text-[13px] text-[var(--color-text-dim)]">{a.title}</span>
    </button>
  );
}

function AlertCard({
  a,
  onHover,
  clearing = false,
  returned = false,
  onAcknowledge,
}: {
  a: Alert;
  onHover: Props["onHover"];
  clearing?: boolean;
  /** Came back at a higher level after being acknowledged. */
  returned?: boolean;
  onAcknowledge?: () => void;
}) {
  const sev = SEV[a.severity];
  const critical = a.severity === "critical" && !clearing;
  return (
    <div
      className={`relative border-b border-[var(--color-line)] hover:bg-[var(--color-panel-strong)] ${
        clearing ? "opacity-45" : ""
      } ${returned ? "alert-returned" : ""}`}
      style={returned ? { outlineColor: sev.color } : undefined}
      onMouseEnter={() => onHover(a.flightIds)}
      onMouseLeave={() => onHover([])}
    >
      {/* Full-height severity rail: tier readable from the card edge alone. */}
      <div
        className="absolute inset-y-0 left-0 w-1"
        style={{ background: sev.color }}
        aria-hidden
      />
      <div className="pl-4 pr-3 py-3">
        <div className="flex items-center gap-2 mb-1.5">
          <span
            className={`sev-chip ${critical ? "sev-inverse" : ""}`}
            style={critical ? undefined : { color: sev.color }}
          >
            {sev.tag}
          </span>
          <span className="font-mono text-xs text-[var(--color-text-dim)]">
            {a.category.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())}
          </span>
          {a.lookaheadMin !== undefined && (
            <span className="font-mono text-xs px-1.5 py-0.5 border border-[var(--color-text-dim)] rounded-sm text-[var(--color-text-dim)]">
              +{a.lookaheadMin} MIN
            </span>
          )}
          {returned && (
            <span className="sev-chip" style={{ background: sev.color, color: "var(--color-critical-ink)", borderColor: sev.color }}>
              RETURNED
            </span>
          )}
          {clearing && (
            <span className="font-mono text-xs px-1.5 py-0.5 border border-[var(--color-text-dim)] rounded-sm text-[var(--color-text-dim)]">
              CLEARING
            </span>
          )}
        </div>
        <div className="text-[15px] font-semibold leading-snug mb-1" style={{ color: sev.color }}>
          {a.title}
        </div>
        <div className="font-mono text-[13px] text-[var(--color-text-dim)] tabular-nums mb-2">
          {a.detail}
        </div>
        <div className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[13px] leading-snug">
          <span className="font-mono text-xs text-[var(--color-text-dim)] pt-0.5">
            Why
          </span>
          <span className="text-[var(--color-text-dim)]">{a.reason}</span>
          <span
            className="font-mono text-xs pt-0.5"
            style={{ color: sev.color }}
          >
            Do
          </span>
          <span className="text-[var(--color-text)]">{a.suggestedAction}</span>
        </div>
        {onAcknowledge && (
          <button
            type="button"
            className="mt-2 border border-[var(--color-line)] px-2 py-1 font-mono text-xs text-[var(--color-text-dim)] hover:border-[var(--color-text-dim)] hover:text-[var(--color-text)]"
            onClick={onAcknowledge}
            title="Set this alert aside. It comes back if its level rises."
            aria-label={`Acknowledge: ${a.title}`}
          >
            Acknowledge
          </button>
        )}
      </div>
    </div>
  );
}

export function AlertsSidebar({ alerts, onHover, tracked, empty }: Props) {
  // Alerts inside their grace period: detectors have stopped emitting them,
  // but they are not yet gone. Shown dimmed so a resolving condition fades
  // instead of blinking out.
  const clearing = (tracked ?? []).filter((t) => t.stale && t.suppressedBy === undefined);

  // What the controller has set aside. An alert that ends is forgotten, so
  // the same condition starting again is shown as new; one still inside its
  // grace period counts as present.
  // ponytail: held in this panel, so it is lost on reload and not shared
  // between screens. Move it to the store when a second position needs it.
  const [acks, setAcks] = useState<Acknowledgements>({});
  const present = [...alerts, ...clearing];
  const ids = present.map((a) => a.id).sort().join("\n");
  // `ids` stands for `present`, which is a new array on every render.
  useEffect(() => setAcks((prev) => pruneAcknowledgements(prev, present)), [ids]);

  // The list arrives in severity order and the sort is stable, so within a
  // level a returned alert leads; acknowledged ones sink to the foot.
  const rank = { returned: 0, open: 1, acknowledged: 2 } as const;
  const shown = alerts.filter((a) => ackStatus(a, acks) !== "acknowledged");
  const setAside = alerts.filter((a) => ackStatus(a, acks) === "acknowledged");
  const byStatus = (list: Alert[]) =>
    [...list].sort(
      (a, b) =>
        SEVERITY_LEVEL[b.severity] - SEVERITY_LEVEL[a.severity] ||
        rank[ackStatus(a, acks)] - rank[ackStatus(b, acks)],
    );
  const tower = byStatus(shown.filter((a) => !GROUND_CONTROL_CATEGORIES.has(a.category)));
  const ground = byStatus(shown.filter((a) => GROUND_CONTROL_CATEGORIES.has(a.category)));
  const card = (a: Alert) => (
    <AlertCard
      key={a.id}
      a={a}
      onHover={onHover}
      returned={ackStatus(a, acks) === "returned"}
      onAcknowledge={canAcknowledge(a) ? () => setAcks((prev) => acknowledge(prev, a)) : undefined}
    />
  );

  // An empty list takes no room: the corner of the scope it sits over stays
  // clear until an alert is raised. The scenario page passes `empty` to keep
  // its pointer to the accident replays there instead.
  if (alerts.length === 0 && clearing.length === 0 && !empty) return null;

  return (
    <aside className="panel flex max-h-full w-full flex-col min-h-0">
      <div className="panel-header flex items-center justify-between">
        <span>Alerts</span>
        <span className="font-mono tabular-nums">{tower.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {alerts.length === 0 && clearing.length === 0 && (
          <div className="p-6 text-center">
            <div className="font-mono text-sm text-[var(--color-phosphor)] mb-2">
              SECTOR NOMINAL
            </div>
            <div className="text-[13px] text-[var(--color-text-dim)]">
              No alerts. All monitored separations inside limits.
            </div>
            {empty}
          </div>
        )}
        {tower.map(card)}
        {ground.length > 0 && (
          <div className="panel-header flex items-center justify-between">
            <span>Ground control</span>
            <span className="font-mono tabular-nums">{ground.length}</span>
          </div>
        )}
        {ground.map(card)}
        {setAside.length > 0 && (
          <div className="panel-header flex items-center justify-between">
            <span>Acknowledged</span>
            <span className="font-mono tabular-nums">{setAside.length}</span>
          </div>
        )}
        {setAside.map((a) => (
          <AcknowledgedRow
            key={a.id}
            a={a}
            onHover={onHover}
            onRestore={() => setAcks((prev) => restore(prev, a))}
          />
        ))}
        {clearing.map((a) => (
          <AlertCard key={a.id} a={a} onHover={onHover} clearing />
        ))}
      </div>
    </aside>
  );
}
