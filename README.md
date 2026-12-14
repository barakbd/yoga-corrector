# Yoga Coach

**Live app: https://barakbd.github.io/yoga-corrector/** (open in Chrome on Android, then add it to your home screen)

A pose coach that runs entirely in the browser. The phone camera watches you, and a voice tells you what to adjust in each pose. No account, no server, no API key, and the camera video never leaves the device.

## How a session works

1. Pick one of three ready-made sequences: Morning wake-up, Standing strength, or Side-view flow.
2. Tap Start and allow the camera. The first run downloads the pose model, so it needs a connection. After that it works offline.
3. For each pose the coach names it, describes it, and gives you a few seconds to get into position.
4. Hold still. The app averages your joint angles for 1.5 seconds, compares them to the pose's target angles, and says the one or two biggest fixes. It checks again after a short pause, up to three times, then moves on.

Skip moves to the next pose. Stop ends the session.

## Pose library

Mountain, upward salute, star, goddess, warrior two (both sides), tree (both sides), chair, forward fold, plank, downward dog. Poses are checked either facing the camera or with the camera to your side, and each sequence says which.

The target angles in `poses.js` are my estimates, not clinically validated, and the tolerance is generous (15 degrees). They have been tested against synthetic data only, not against real people on a real camera, so expect to tune them. This is a form guide, not a judge of whether a pose is safe for your body.

## Run it

Camera access needs HTTPS (localhost counts).

```
python3 -m http.server 8000
```

Open `http://localhost:8000`, or serve the folder from GitHub Pages.

## Tests

```
npm test
```

Covers the angle math (including non-square video), comparison, left/right mirroring, wording, and that every sequence uses valid poses.

## Files

- `poses.js`: pose math, pose library, sequences, comparison. No browser code.
- `app.js`: camera, MediaPipe pose model, speech, session loop.
- `index.html`, `manifest.json`, `icon.svg`, `sw.js`: the page, install info, and offline cache.

## Tuning

Constants at the top of `app.js`: `AVERAGE_MS`, `RETRY_WAIT_S`, `MAX_ATTEMPTS`. Target angles and tolerance are in `poses.js`.

## History

An earlier version synced with YouTube videos by capturing the instructor with screen sharing. That does not work on phones, because mobile browsers do not support screen capture, so this version is standalone.
