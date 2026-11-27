"""Generate the showcase voice-over with Gemini text-to-speech (run inside the API container).

Reads /tmp/voiceover.json ({voice, style, lines: [{id, text}]}), writes /tmp/vo/<id>.wav
(24 kHz mono 16-bit PCM) and /tmp/vo/durations.json. Uses GEMINI_API_KEY from the app
settings; only the narration script is sent. Retries on 429/503 (free tier).
"""

import base64
import json
import pathlib
import time
import wave

import httpx

from app.config import get_settings

MODELS = ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"]
URL = "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent"


def synth(client: httpx.Client, text: str, voice: str, style: str) -> bytes:
    body = {
        # A short "Say …:" prefix is read as direction; a long instruction gets spoken aloud.
        "contents": [{"parts": [{"text": f"{style} {text}"}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        },
    }
    last = ""
    for model in MODELS:
        for attempt in range(4):
            r = client.post(URL.format(m=model), json=body)
            if r.status_code == 200:
                part = r.json()["candidates"][0]["content"]["parts"][0]
                print(f"  {model}")
                return base64.b64decode(part["inlineData"]["data"])
            last = f"{model} {r.status_code} {r.text[:160]}"
            if r.status_code in (429, 500, 503):
                time.sleep(15 * (attempt + 1))
                continue
            break  # 400/404: try the next model
    raise SystemExit(f"TTS failed: {last}")


def main() -> None:
    spec = json.loads(pathlib.Path("/tmp/voiceover.json").read_text())
    out = pathlib.Path("/tmp/vo")
    out.mkdir(exist_ok=True)
    durations = {}
    key = get_settings().gemini_api_key
    with httpx.Client(timeout=120, headers={"x-goog-api-key": key}) as client:
        for line in spec["lines"]:
            pcm = synth(client, line["text"], spec["voice"], spec["style"])
            path = out / f"{line['id']}.wav"
            with wave.open(str(path), "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(24000)
                w.writeframes(pcm)
            durations[line["id"]] = round(len(pcm) / 2 / 24000, 3)
            print(line["id"], durations[line["id"]], "s")
            time.sleep(2)
    (out / "durations.json").write_text(json.dumps(durations, indent=2))


if __name__ == "__main__":
    main()
