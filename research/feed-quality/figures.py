"""Figures for the feed-quality paper, from the CSV files paper-numbers.mjs writes.
    python3 research/feed-quality/figures.py <output directory>
One series (adsb.fi), one colour, so the figures read in greyscale print.
"""
import csv, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

d = sys.argv[1]
plt.rcParams.update({"font.size": 9, "font.family": "serif", "axes.spines.top": False, "axes.spines.right": False})
STYLE = {"adsb.fi": dict(color="#1f4e79", ls="-", marker="o")}  # adsb.lol is polled every 24 minutes: not plotted

rows = list(csv.DictReader(open(f"{d}/hour.csv")))
fig, axes = plt.subplots(3, 1, figsize=(6.3, 6.3), sharex=True)
for ax, col, label in zip(axes, ["admitted_per_poll", "late_share_pct", "alert_late_share_pct"],
                          ["Admitted aircraft per poll", "Late, of admitted aircraft, %", "Alert-polls with a late position, %"]):
    for src, st in STYLE.items():
        xs = [(int(r["hour"]), float(r[col])) for r in rows if r["src"] == src and r[col] != "n/a"]
        ax.plot([x for x, _ in xs], [y for _, y in xs], lw=1.5, ms=3.5, label=src, **st)
    ax.set_ylabel(label); ax.set_ylim(bottom=0); ax.grid(axis="y", lw=0.3, color="0.8")
axes[-1].set_xlabel("Hour of day, UTC"); axes[-1].set_xticks(range(0, 24, 2)); axes[-1].set_xlim(-0.5, 23.5)
fig.tight_layout(); fig.savefig(f"{d}/fig-hour.pdf"); plt.close(fig)

late = [r for r in csv.DictReader(open(f"{d}/late.csv")) if r["src"] == "adsb.fi" and r["alt_ft"] not in ("", "ground")]
fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 3.0))
for typ, mk, fc in [("arrival", "o", "#1f4e79"), ("departure", "^", "none")]:
    xs = [r for r in late if r["type"] == typ]
    a.scatter([float(r["dst_nm"]) for r in xs], [float(r["alt_ft"]) for r in xs], s=10, marker=mk, facecolors=fc, edgecolors="#1f4e79", lw=0.6, label=typ.capitalize() + "s")
a.set_xlabel("Distance from airport, NM"); a.set_ylabel("Pressure altitude, ft"); a.set_xlim(left=0); a.set_ylim(bottom=0); a.legend(frameon=False)
b.hist([float(r["age_s"]) for r in late], bins=range(15, 65, 5), color="#1f4e79", edgecolor="white", lw=0.8)
b.set_xlabel("Position age, s"); b.set_ylabel("Late admitted aircraft, samples"); b.set_xlim(15, 60)
fig.tight_layout(); fig.savefig(f"{d}/fig-late.pdf"); plt.close(fig)
print("wrote fig-hour.pdf, fig-late.pdf")
