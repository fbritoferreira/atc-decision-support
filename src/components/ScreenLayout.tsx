import { useEffect, useRef } from "react";
import { readScreenLayout, SCOPE_LAYOUTS, type ScreenKind, STARTING_LAYOUTS, type ScreenLayout, setScreenLayout, useScreenLayout } from "#/lib/screen-layout";

/** A layout drawn as boxes: the same shares of the screen the layout gives. */
function Thumb({ l, screen }: { l: ScreenLayout; screen: ScreenKind }) {
  const box = { fill: "none", stroke: "currentColor", strokeWidth: 1.5 };
  const frame = <rect x="1" y="1" width="98" height="58" {...box} />;
  const timeline = l.timeline && <line x1="6" x2="94" y1="52" y2="52" stroke="currentColor" strokeWidth="2.5" strokeDasharray="10 4" />;
  const top = l.timeline ? 44 : 54;
  if (screen === "scope") {
    const strips = l.strips ? l.stripsPct : 0;
    const scopeH = l.gates ? top - 8 : top;
    return (
      <svg viewBox="0 0 100 60" className="block w-full" aria-hidden="true">
        {frame}
        <circle cx={(99 - strips) / 2} cy={scopeH / 2 + 1} r={scopeH / 2 - 3} {...box} />
        {l.gates && <line x1="5" x2={95 - strips} y1={top - 4} y2={top - 4} stroke="currentColor" strokeWidth="2.5" strokeDasharray="14 5" />}
        {l.strips && <line x1={99 - strips} x2={99 - strips} y1="1" y2={top} stroke="currentColor" />}
        {l.strips && [8, 16, 24, 32].map((y) => <rect key={y} x={99 - strips + 3} y={y - 4} width={strips - 6} height="5" {...box} strokeWidth="1" />)}
        <line x1="1" x2="99" y1={top} y2={top} stroke="currentColor" />
        {timeline}
      </svg>
    );
  }
  const side = l.side ? l.sidePct : 0;
  const plan = l.plan ? l.planPct : 0;
  return (
    <svg viewBox="0 0 100 60" className="block w-full" aria-hidden="true">
      {frame}
      {l.side && <rect x="1" y="1" width={side} height={top} {...box} strokeDasharray="3 2" />}
      {[0.2, 0.45, 0.7].map((f) => (
        <line key={f} x1={side + 5} x2={99 - plan - 4} y1={top * f + 4} y2={top * f + 4} stroke="currentColor" strokeWidth="2.5" />
      ))}
      {l.plan && <circle cx={99 - plan / 2} cy={(l.plot ? top * 0.7 : top) / 2 + 1} r={Math.min(plan, l.plot ? top * 0.7 : top) / 2 - 3} {...box} />}
      {l.plan && l.plot && <rect x={99 - plan} y={top * 0.7} width={plan} height={top * 0.3} {...box} />}
      {l.plan && <line x1={99 - plan} x2={99 - plan} y1="1" y2={top} stroke="currentColor" />}
      <line x1={side + 1} x2="99" y1={top} y2={top} stroke="currentColor" />
      {timeline}
    </svg>
  );
}

const SECTIONS: Record<ScreenKind, [keyof ScreenLayout, string][]> = {
  lanes: [
    ["side", "Title and key to the marks"],
    ["plan", "Plan view"],
    ["plot", "Pair plot"],
    ["timeline", "Alert timeline (replays)"],
  ],
  scope: [
    ["strips", "Flight strips"],
    ["gates", "Runway row under the scope"],
    ["timeline", "Alert timeline (replays)"],
  ],
};

/**
 * Opens by itself the first time a wide screen shows this site, and from
 * "Layout" in the top strip after that. Every choice is applied and saved as
 * it is made, so the picture behind the dialog is the preview.
 */
export function LayoutChooser({ screen }: { screen: ScreenKind }) {
  const layout = useScreenLayout();
  const dialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    // A phone stacks the sections and scrolls: there is no layout to choose.
    // ?ambient=day in a link sets the room light without answering the chooser.
    const ambient = new URLSearchParams(location.search).get("ambient");
    if (ambient) setScreenLayout({ day: ambient === "day" });
    if (!readScreenLayout().seen && matchMedia("(min-width: 1024px)").matches) dialog.current?.showModal();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.ambient = layout.day ? "day" : "night";
    // The plan view is a canvas and repaints on resize.
    window.dispatchEvent(new Event("resize"));
  }, [layout]);
  const choice = "flex cursor-pointer flex-col justify-start rounded-sm border px-3 py-2 text-left hover:bg-[var(--color-panel-strong)]";
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className="cursor-pointer underline decoration-[var(--color-text-dim)] underline-offset-[3px]">
        Layout
      </button>
      <dialog
        ref={dialog}
        onClose={() => setScreenLayout({ seen: true })}
        aria-labelledby="layout-title"
        className="m-auto w-[min(880px,94vw)] border border-[var(--color-text-dim)] bg-[var(--color-bg)] p-6 font-sans text-[15px] text-[var(--color-text)] backdrop:bg-black/60"
      >
        <h2 id="layout-title" className="m-0 text-2xl font-bold">Set up this screen</h2>
        <p className="mt-1 mb-4 text-[var(--color-text-dim)]">
          Pick a starting layout. It changes behind this box as you choose, and it is saved in this browser. Warnings are always written on the screen, in every layout.
        </p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(screen === "scope" ? SCOPE_LAYOUTS : STARTING_LAYOUTS).map((s) => {
            const on = (Object.keys(s.layout) as (keyof ScreenLayout)[]).every((k) => layout[k] === s.layout[k]);
            return (
              <button key={s.name} type="button" aria-pressed={on} onClick={() => setScreenLayout(s.layout)} className={`${choice} ${on ? "border-[var(--color-text)]" : "border-[var(--color-line)]"}`}>
                <Thumb l={{ ...layout, ...s.layout }} screen={screen} />
                <span className="mt-2 block font-bold">{s.name}{on && " ✓"}</span>
                <span className="block text-[13px] leading-snug text-[var(--color-text-dim)]">{s.what}</span>
              </button>
            );
          })}
        </div>
        <fieldset className="mt-5 border-0 p-0">
          <legend className="mb-1 font-bold">Sections</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {SECTIONS[screen].map(([k, label]) => (
              <label key={k} className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={layout[k] as boolean} onChange={(e) => setScreenLayout({ [k]: e.target.checked })} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4 border-0 p-0">
          <legend className="mb-1 font-bold">Room light</legend>
          <div className="flex gap-3">
            {([[false, "Night or dim room", "black background"], [true, "Daylight", "grey background"]] as const).map(([day, name, what]) => (
              <button key={name} type="button" aria-pressed={layout.day === day} onClick={() => setScreenLayout({ day })} className={`${choice} ${layout.day === day ? "border-[var(--color-text)]" : "border-[var(--color-line)]"}`}>
                <span className="font-bold">{name}{layout.day === day && " ✓"}</span>
                <span className="block text-[13px] text-[var(--color-text-dim)]">{what}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <p className="mt-4 mb-0 text-[13px] text-[var(--color-text-dim)]">
          After this: drag the line between two sections to make one wider. &ldquo;Layout&rdquo; in the top strip opens this box again.
        </p>
        <form method="dialog" className="mt-4 flex justify-end">
          <button type="submit" className="cursor-pointer rounded-sm border border-[var(--color-text)] bg-[var(--color-text)] px-5 py-2 font-bold text-[var(--color-bg)]">
            Use this screen
          </button>
        </form>
      </dialog>
    </>
  );
}

/**
 * The line between two sections, dragged to resize them. `from` says which
 * edge of the screen the share is measured from. Arrow keys move it too.
 */
export function ResizeHandle({ field, from, label }: { field: "sidePct" | "planPct" | "stripsPct"; from: "left" | "right"; label: string }) {
  const layout = useScreenLayout();
  const share = (clientX: number) => (from === "left" ? clientX : window.innerWidth - clientX) / window.innerWidth * 100;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={layout[field]}
      tabIndex={0}
      title={`${label}: drag, or use the arrow keys`}
      className="hidden w-[5px] shrink-0 cursor-col-resize touch-none bg-[var(--color-line)] hover:bg-[var(--color-text)] focus-visible:bg-[var(--color-text)] lg:block"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (e.buttons === 1) setScreenLayout({ [field]: share(e.clientX) });
      }}
      onKeyDown={(e) => {
        const wider = (e.key === "ArrowRight") === (from === "left");
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") setScreenLayout({ [field]: layout[field] + (wider ? 2 : -2) });
      }}
    />
  );
}
