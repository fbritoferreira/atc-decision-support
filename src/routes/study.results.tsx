import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { seo } from "#/lib/seo";
import { CLIPS, CONDITION_NAME, type Participant, summarise } from "#/lib/study";

export const Route = createFileRoute("/study/results")({
  component: Results,
  head: () =>
    seo({
      path: "/study/results",
      title: "Screen test: the clips and the count",
      description: "What each clip of the screen test was, and the answers counted by display and by whether the software was right.",
      noIndex: true,
    }),
});

const cell = "border border-[var(--color-line)] px-3 py-2 text-left align-top";
const of = (n: number, d: number) => (d === 0 ? "none shown" : `${n} of ${d}`);

function Results() {
  const [people, setPeople] = useState<Participant[]>([]);
  const [bad, setBad] = useState<string[]>([]);
  const rows = summarise(people);
  const roles = [...new Set(people.map((p) => p.role || "role not given"))].map((r) => `${people.filter((p) => (p.role || "role not given") === r).length} ${r}`);
  return (
    <main className="h-screen overflow-y-auto bg-[var(--color-bg)] text-[var(--color-text)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10 text-base leading-relaxed">
        <h1 className="m-0 text-2xl font-bold">Screen test: the clips and the count</h1>
        <p className="m-0 max-w-3xl">
          Open the answer files people sent back. They are read in this browser and go nowhere. The table keeps the clips where the software
          was right apart from the clips where it was wrong, because an average over both hides the cases that matter.
        </p>
        <input
          type="file"
          accept="application/json,.json"
          multiple
          aria-label="Answer files"
          onChange={async (e) => {
            const read = await Promise.all(
              [...(e.target.files ?? [])].map(async (f) => {
                try {
                  const p = JSON.parse(await f.text()) as Participant;
                  return p.version === 1 && Array.isArray(p.trials) ? p : f.name;
                } catch {
                  return f.name;
                }
              }),
            );
            // One file per person: the same file opened twice is counted once.
            const good = read.filter((p): p is Participant => typeof p !== "string");
            setPeople([...new Map(good.map((p) => [p.id, p])).values()]);
            setBad(read.filter((p): p is string => typeof p === "string"));
          }}
        />
        {bad.length > 0 && <p className="m-0 text-[var(--color-warning)]">Not answer files, left out: {bad.join(", ")}</p>}
        <p className="m-0">
          {people.length} {people.length === 1 ? "person" : "people"}
          {roles.length > 0 && `: ${roles.join("; ")}`}
        </p>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {["Display", "Software", "Clips shown", "Said yes, event recorded", "Named the aircraft", "Said yes, no event", "Acted, seconds before the event (median)", "How sure, 1 to 5"].map((h) => (
                <th key={h} className={cell}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.condition + r.algorithm}>
                <td className={cell}>{CONDITION_NAME[r.condition]}</td>
                <td className={cell}>{r.algorithm}</td>
                <td className={cell}>{r.trials}</td>
                <td className={cell}>{of(r.hits, r.hazardTrials)}</td>
                <td className={cell}>{r.hits === 0 ? "" : of(r.named, r.hits)}</td>
                <td className={cell}>{of(r.falseYes, r.benignTrials)}</td>
                <td className={cell}>{r.leadS === null ? "nobody acted" : r.leadS.toFixed(0)}</td>
                <td className={cell}>{r.confidence === null ? "" : r.confidence.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="m-0 max-w-3xl text-[var(--color-text-dim)]">
          Counts, not percentages: with fewer than twenty people a percentage claims more than the data holds. In two clips the other party to
          the event is not in the data at all, so nobody can see it on any display; those two measure whether a silent or misdirected screen
          makes people surer that nothing is wrong.
        </p>
        <h2 className="m-0 text-xl font-bold">The ten clips</h2>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>{["Clip", "Event recorded", "Software", "What it is"].map((h) => <th key={h} className={cell}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {CLIPS.map((c) => (
              <tr key={c.id}>
                <td className={cell}>{c.id}</td>
                <td className={cell}>{c.hazard ? "yes" : "no"}</td>
                <td className={cell}>{c.algorithm}</td>
                <td className={cell}>{c.truth}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
