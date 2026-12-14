# Yoga Coach

**Live app: https://barakbd.github.io/yoga-corrector/** (open in Chrome on Android, then add it to your home screen)

A single-page PWA that watches you through the phone camera and gives spoken corrections against an instructor in a YouTube video.

## How it works

1. **Prep (once per video):** paste a YouTube link, tap the prep button, and share this tab. The app plays the video, runs MediaPipe pose detection on the instructor at 5 frames per second, finds held poses, and saves their joint angles keyed by video ID in IndexedDB.
2. **Practice:** the embedded YouTube player plays. At each saved pose it pauses, gives you a few seconds to settle, averages your angles for 1.5 seconds, compares them to the instructor's, and speaks the biggest one or two corrections with the browser's built-in speech.
3. **Storage:** the 3 most recent videos are kept. Saving a fourth removes the oldest (FIFO).

No API keys or accounts. The YouTube iframe script and MediaPipe library and model load from public CDNs.

## Run it

Camera and screen capture need HTTPS (localhost counts).

```
python3 -m http.server 8000
```

Open `http://localhost:8000` on the same machine, or host the folder somewhere with HTTPS (GitHub Pages works) to use it on a phone.

## Known limits

- The prep step needs screen capture. It works in Chrome on Android and desktop browsers, and not on iPhone Safari.
- Protected video can capture as a black frame, in which case no poses are found.
- Capturing YouTube video may conflict with YouTube's terms. Keep it to personal use.
- Angles are 2D, so poses facing sideways or folded over may read poorly.

## Tuning

Constants at the top of `app.js`: `HOLD_SECONDS`, `MOVE_THRESHOLD`, `TOLERANCE_DEG`, `MAX_VIDEOS`.
