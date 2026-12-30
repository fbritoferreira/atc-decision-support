import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { RadarMap } from "#/components/RadarMap";
import { TowerPicture } from "#/components/TowerPicture";
import { type RecordedFile, recordedFrames } from "#/lib/recorded-frames";
import { seo } from "#/lib/seo";
import { CLIPS, type Clip, type Condition, CONDITION_NAME, type Participant, plan, PRACTICE, STUDY_STEP_S, type Trial } from "#/lib/study";
import { AIRPORTS } from "#/sim/airports";
import { ALL_RECORDINGS } from "#/sim/recorded-replays";
import type { SimState } from "#/sim/types";

export const Route = createFileRoute("/study/")({
  component: Study,
  head: () =>
    seo({
      path: "/study",
      title: "Screen test: ten clips of recorded traffic",
      description: "A twenty-minute test of the tower screen on recorded traffic, with and without the software's warnings.",
      noIndex: true,
    }),
});

const NONE: string[] = [];
const KEY = "study-run";
type Saved = { id: string; startedAt: string; order: { clip: string; condition: Condition }[]; step: number; done: Trial[] };
const FILES = [...new Set([PRACTICE, ...CLIPS].map((c) => c.file))];
const btn = "cursor-pointer rounded border border-[var(--color-line)] bg-[var(--color-panel-strong)] px-4 py-2 text-base text-[var(--color-text)] disabled:cursor-default disabled:opacity-50";
const field = "rounded border border-[var(--color-line)] bg-[var(--color-bg)] px-3 py-2 text-base text-[var(--color-text)]";

function Study() {
  const [frames, setFrames] = useState<Record<string, SimState[]> | "failed" | null>(null);
  // The run is kept for the tab, so a reload goes back to the clip it was on, from that clip's start.
  const [saved] = useState<Saved>(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
      if (kept?.order.every((o) => o.clip === PRACTICE.id || CLIPS.some((c) => c.id === o.clip))) return kept;
    } catch {
      // Unreadable or blocked storage: start a new run.
    }
    return {
      id: Math.random().toString(16).slice(2, 8),
      startedAt: new Date().toISOString(),
      order: [{ clip: PRACTICE, condition: "alerts" as Condition }, ...plan(CLIPS.map(() => Math.random()), Math.floor(Math.random() * 3))].map((t) => ({ clip: t.clip.id, condition: t.condition })),
      step: -1,
      done: [],
    };
  });
  const run = useMemo(
    () => ({ ...saved, trials: saved.order.map((o) => ({ clip: [PRACTICE, ...CLIPS].find((c) => c.id === o.clip) ?? PRACTICE, condition: o.condition })) }),
    [saved],
  );
  const [step, setStep] = useState(saved.step);
  const [done, setDone] = useState<Trial[]>(saved.done);
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ ...saved, step, done } satisfies Saved));
    } catch {
      // Storage blocked: the test still runs, a reload starts it again.
    }
  }, [saved, step, done]);

  useEffect(() => {
    // The study shows night colours to everyone, whatever another page set.
    delete document.documentElement.dataset.ambient;
    Promise.all(FILES.map((f) => fetch(`/replays/${f}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))))
      .then((files: RecordedFile[]) => setFrames(Object.fromEntries(files.map((file, i) => [FILES[i], recordedFrames(file)]))))
      .catch(() => setFrames("failed"));
  }, []);

  const page = "h-screen overflow-y-auto bg-[var(--color-bg)] text-[var(--color-text)]";
  if (step === -1) {
    return (
      <main className={page}>
        <div className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-10 text-base leading-relaxed">
          <h1 className="m-0 text-2xl font-bold">Screen test: ten clips of recorded traffic</h1>
          <p className="m-0">
            This tests a research screen for an airport tower. You watch ten clips of real traffic, ninety seconds each, recorded from public
            ADS-B. After each clip you answer two questions. It takes about twenty minutes and needs a screen at least 1024 pixels wide.
          </p>
          <p className="m-0">
            Each clip is shown one of three ways: a plan view with no software, one row per runway with distances and times, or the rows with the
            software's warnings. The warnings are sometimes wrong. Your job is the same every time: decide whether something in the clip needed
            a controller to act, and press the button, or the space bar, at the moment you would act.
          </p>
          <p className="m-0">
            Two of the clips are the minutes before accidents in which people died. Nothing is shown but symbols on a screen.
          </p>
          <p className="m-0">
            What is recorded: your answers, when you pressed, the role and years of experience you give at the end, and the size of your screen.
            No name and no address. Nothing leaves this browser by itself: at the end you get a file, and you choose whether to send it. You can
            stop at any time by closing the page.
          </p>
          <p className="m-0 text-[var(--color-text-dim)]">The first clip is a short practice and is not counted.</p>
          <button type="button" className={`${btn} self-start`} disabled={!frames || frames === "failed"} onClick={() => setStep(0)}>
            {frames === "failed" ? "The recordings did not load. Reload to try again." : frames ? "I agree, start" : "Loading the recordings"}
          </button>
        </div>
      </main>
    );
  }
  if (!frames || frames === "failed") return null;
  if (step >= run.trials.length) return <Finish id={run.id} startedAt={run.startedAt} trials={done} />;
  const { clip, condition } = run.trials[step];
  return (
    <Run
      key={step}
      clip={clip}
      condition={condition}
      frames={frames[clip.file]}
      label={step === 0 ? "Practice" : `Clip ${step} of ${CLIPS.length}`}
      onDone={(t) => {
        if (step > 0) setDone((d) => [...d, t]);
        setStep(step + 1);
      }}
    />
  );
}

function Run({ clip, condition, frames, label, onDone }: { clip: Clip; condition: Condition; frames: SimState[]; label: string; onDone: (t: Trial) => void }) {
  const lengthS = (clip.to - clip.from + 1) * STUDY_STEP_S;
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const pressed = useRef<number | null>(null);
  const [pressedS, setPressedS] = useState<number | null>(null);
  const [saidHazard, setSaidHazard] = useState<boolean | null>(null);
  const [which, setWhich] = useState("");
  const [confidence, setConfidence] = useState(0);
  const playing = startedAt !== null && elapsed < lengthS;

  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => setElapsed(Math.min(lengthS, (performance.now() - startedAt) / 1000)), 200);
    return () => clearInterval(timer);
  }, [startedAt, lengthS]);

  const act = () => {
    if (startedAt === null || pressed.current !== null) return;
    pressed.current = Math.round((performance.now() - startedAt) / 100) / 10;
    setPressedS(pressed.current);
  };
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const frame = clip.from + Math.min(clip.to - clip.from, Math.floor(elapsed / STUDY_STEP_S));
  const state = useMemo(
    () => (condition === "alerts" ? frames[frame] : { ...frames[frame], alerts: [] }),
    [frames, frame, condition],
  );
  const rec = ALL_RECORDINGS.find((r) => r.id === `recorded-${clip.file}`);
  const radar = { fitKey: clip.id, center: rec && AIRPORTS[rec.icao]?.arp, mapIcao: rec?.icao, recorded: true, openRangeNm: rec?.rangeNm };

  if (startedAt !== null && !playing) {
    return (
      <main className="flex h-screen flex-col items-center justify-center bg-[var(--color-bg)] text-[var(--color-text)]">
        <form
          className="flex w-full max-w-xl flex-col gap-5 px-6 text-base"
          onSubmit={(e) => {
            e.preventDefault();
            if (saidHazard === null || confidence === 0) return;
            onDone({ clip: clip.id, condition, pressS: pressed.current, saidHazard, which: which.trim(), confidence });
          }}
        >
          <div className="text-[var(--color-text-dim)]">{label}</div>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 font-bold">Did anything in this clip need a controller to act?</legend>
            {[true, false].map((v) => (
              <label key={String(v)} className="flex items-center gap-2">
                <input type="radio" name="hazard" required checked={saidHazard === v} onChange={() => setSaidHazard(v)} />
                {v ? "Yes" : "No"}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-2">
            <span className="font-bold">If yes, which aircraft, and what was wrong?</span>
            <input className={field} value={which} onChange={(e) => setWhich(e.target.value)} placeholder="Callsigns if you have them" />
          </label>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 font-bold">How sure are you?</legend>
            <div className="flex gap-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="flex items-center gap-1">
                  <input type="radio" name="confidence" required checked={confidence === n} onChange={() => setConfidence(n)} />
                  {n}
                </label>
              ))}
            </div>
            <div className="text-sm text-[var(--color-text-dim)]">1 is a guess, 5 is certain.</div>
          </fieldset>
          <button type="submit" className={`${btn} self-start`}>
            Next clip
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="flex h-screen flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <header className="flex shrink-0 items-center gap-4 border-b border-[var(--color-line)] px-4 py-2 text-base">
        <span className="font-bold">{label}</span>
        <span className="text-[var(--color-text-dim)]">{CONDITION_NAME[condition]}</span>
        <progress className="h-2 flex-1 accent-[var(--color-text-dim)]" max={lengthS} value={elapsed} aria-label="Time through the clip" />
        {startedAt === null ? (
          <button type="button" className={btn} onClick={() => setStartedAt(performance.now())}>
            Start the clip
          </button>
        ) : (
          <button type="button" className={btn} disabled={pressedS !== null} onClick={act}>
            {pressedS === null ? "I would act now (space)" : `Recorded at ${Math.round(pressedS)} s`}
          </button>
        )}
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {condition === "scope" ? (
          <RadarMap state={state} highlightedIds={NONE} {...radar} />
        ) : (
          <TowerPicture state={state} nowS={frame * STUDY_STEP_S} radar={radar} fixed={{ plan: true, plot: false, planPct: 28 }} />
        )}
      </div>
    </main>
  );
}

function Finish({ id, startedAt, trials }: { id: string; startedAt: string; trials: Trial[] }) {
  const [role, setRole] = useState("");
  const [years, setYears] = useState("");
  const [comment, setComment] = useState("");
  const result: Participant = { version: 1, id, startedAt, role, years, comment, screen: { w: window.innerWidth, h: window.innerHeight }, trials };
  const json = JSON.stringify(result, null, 1);
  // A data address, not an object address: nothing to revoke, so the link cannot go dead while the page is open.
  const href = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  return (
    <main className="h-screen overflow-y-auto bg-[var(--color-bg)] text-[var(--color-text)]">
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-10 text-base">
        <h1 className="m-0 text-2xl font-bold">Done. Three last things.</h1>
        <label className="flex flex-col gap-2">
          <span className="font-bold">What describes you best?</span>
          <select className={field} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Choose one</option>
            <option>Air traffic controller, tower</option>
            <option>Air traffic controller, other</option>
            <option>Pilot</option>
            <option>Student of aviation or air traffic control</option>
            <option>Human factors or safety researcher</option>
            <option>None of these</option>
          </select>
        </label>
        <label className="flex flex-col gap-2">
          <span className="font-bold">Years in that role</span>
          <input className={field} inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />
        </label>
        <label className="flex flex-col gap-2">
          <span className="font-bold">Anything the screen got wrong, or made harder?</span>
          <textarea className={field} rows={4} value={comment} onChange={(e) => setComment(e.target.value)} />
        </label>
        <p className="m-0">
          Your answers are in the file below and nowhere else. Download it and send it to the person who asked you to take the test.
        </p>
        <div className="flex flex-wrap gap-3">
          <a className={`${btn} no-underline`} href={href} download={`screen-test-${id}.json`}>
            Download my answers
          </a>
          <button type="button" className={btn} onClick={() => navigator.clipboard.writeText(json)}>
            Copy as text
          </button>
        </div>
        <Link to="/study/results" className="text-[var(--color-text-dim)] underline underline-offset-4">
          What each clip was, and how the answers are counted
        </Link>
      </div>
    </main>
  );
}
