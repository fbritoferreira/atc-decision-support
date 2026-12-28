"""Voice the replay transmissions with Kokoro (local neural TTS, Apache-2.0).

  uv run --python 3.11 --with kokoro --with soundfile --with "torch==2.7.1" \
    scripts/gen-replay-voice.py lines.json public/replay-audio

lines.json is [{id, us, lines: [{i, who, say}]}]: the events of each replay
track that carry a `say` wording, numbered by their place in the track; `us`
is true at an airport in the United States, which gets American voices.
Writes public/replay-audio/<id>/<i>.mp3, band-limited like a VHF channel.
The voices are synthetic; none of this is the recording.
"""
import json, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

# The tower keeps one voice; each other party gets the next one free.
CAST = {
    False: ("b", "bm_george", ["bf_emma", "bm_lewis", "bm_fable", "bf_lily"]),
    True: ("a", "am_michael", ["af_heart", "am_eric", "am_fenrir", "af_bella"]),
}
# How the model should read a word it would otherwise spell wrong.
READ_AS = {"USAir": "U S Air", "ROMEN": "Romen", "Skywest": "Sky West"}
RADIO = "highpass=f=350,lowpass=f=2800,acompressor=threshold=-18dB:ratio=6,volume=1.6"

lines_file, out_root = Path(sys.argv[1]), Path(sys.argv[2])
pipes = {}
for replay in json.loads(lines_file.read_text()):
    out = out_root / replay["id"]
    out.mkdir(parents=True, exist_ok=True)
    lang, TOWER, OTHERS = CAST[bool(replay.get("us"))]
    pipe = pipes.setdefault(lang, KPipeline(lang_code=lang))
    cast = {}
    for line in replay["lines"]:
        who = line["who"]
        if who in ("Tower", "Ground"):
            voice = TOWER
        else:
            voice = cast.setdefault(who, OTHERS[len(cast) % len(OTHERS)])
        text = line["say"]
        for word, read in READ_AS.items():
            text = text.replace(word, read)
        audio = np.concatenate([r[2] for r in pipe(text, voice=voice, speed=1.1)])
        with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
            sf.write(tmp.name, audio, 24000)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-af", RADIO,
                            "-ac", "1", "-b:a", "48k", str(out / f"{line['i']}.mp3")], check=True)
    print(replay["id"], len(replay["lines"]), cast)
