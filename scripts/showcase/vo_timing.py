"""Measure each narration clip: total length and where speech starts and ends (seconds).

Usage: python vo_timing.py <dir with *.wav>  -> writes <dir>/timing.json
"""

import array
import itertools
import json
import pathlib
import sys
import wave

THRESHOLD = 700  # 16-bit amplitude; the clips' noise floor is far below


def span(path: pathlib.Path) -> dict[str, float]:
    with wave.open(str(path)) as w:
        sr, n = w.getframerate(), w.getnframes()
        a = array.array("h", w.readframes(n))
    win = sr // 50  # 20 ms
    env = [max((abs(x) for x in a[i : i + win]), default=0) for i in range(0, len(a), win)]
    on = [i for i, v in enumerate(env) if v > THRESHOLD]
    start = on[0] * win / sr if on else 0.0
    end = (on[-1] + 1) * win / sr if on else n / sr
    gaps = []  # pauses longer than 0.6 s inside the speech (a spoken instruction shows up here)
    for a_, b_ in itertools.pairwise(on):
        if (b_ - a_) * win / sr > 0.6:
            gaps.append(round(a_ * win / sr, 2))
    return {
        "dur": round(n / sr, 3),
        "start": round(start, 3),
        "end": round(end, 3),
        "long_pauses_at": gaps,
    }


if __name__ == "__main__":
    d = pathlib.Path(sys.argv[1])
    out = {p.stem: span(p) for p in sorted(d.glob("*.wav"))}
    (d / "timing.json").write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=1))
