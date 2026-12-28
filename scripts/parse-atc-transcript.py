"""Read an NTSB tower-communications transcript, as text, into timed lines.

  pdftotext -layout exhibit-22-A.pdf transcript.txt
  python3 scripts/parse-atc-transcript.py transcript.txt lines.json

Each line of the exhibit's appendix is a clock time, then the source and what
was said. Writes [{t, who, text}], t in seconds of the day on the exhibit's
clock. src/sim/dca-radio-data.ts is the six minutes before 20:47:59 EST of
docket DCA25MA108, exhibit 22-A, with t taken from that instant.
"""
import re, json, sys
src, out = sys.argv[1], sys.argv[2]
L = open(src).read().split('\n')
ev = []; i = 0
tre = re.compile(r'^\s*(\d\d):(\d\d):(\d\d\.\d)\s*$')
while i < len(L):
    m = tre.match(L[i])
    if not m: i += 1; continue
    t = int(m[1])*3600 + int(m[2])*60 + float(m[3]); i += 1
    buf = []
    while i < len(L) and L[i].strip() and not tre.match(L[i]) and 'DCA AIR TRAFFIC' not in L[i] and 'END OF' not in L[i]:
        buf.append(L[i].strip()); i += 1
    if not buf: continue
    who, _, first = buf[0].partition(' ')
    text = ' '.join([first.strip()] + buf[1:]).strip()
    ev.append({'t': t, 'who': who, 'text': text})
json.dump(ev, open(out, 'w'), indent=0)
print(len(ev), ev[0], ev[-1])
