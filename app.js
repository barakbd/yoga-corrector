import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

const MAX_VIDEOS = 3;        // FIFO cache size
const SAMPLE_MS = 200;       // 5 samples per second
const HOLD_SECONDS = 2;      // stillness needed to count as a held pose
const MOVE_THRESHOLD = 4;    // mean degrees of change between samples that counts as moving
const MIN_MARKER_GAP = 3;    // seconds between markers
const TOLERANCE_DEG = 15;    // ignore differences smaller than this
const AVERAGE_MS = 1500;     // how long to average the user's pose

const $ = (id) => document.getElementById(id);
const setStatus = (msg) => { $("status").textContent = msg; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Geometry ---------- */

const JOINTS = {
  leftElbow: [11, 13, 15], rightElbow: [12, 14, 16],
  leftShoulder: [23, 11, 13], rightShoulder: [24, 12, 14],
  leftHip: [11, 23, 25], rightHip: [12, 24, 26],
  leftKnee: [23, 25, 27], rightKnee: [24, 26, 28],
};
const JOINT_NAMES = Object.keys(JOINTS);

function angleAt(a, b, c) {
  const v1 = [a.x - b.x, a.y - b.y];
  const v2 = [c.x - b.x, c.y - b.y];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (!n) return null;
  const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

function anglesFrom(lm) {
  const out = {};
  for (const [name, [i, j, k]] of Object.entries(JOINTS)) {
    const pts = [lm[i], lm[j], lm[k]];
    const visible = pts.every((p) => (p.visibility ?? 1) > 0.5);
    out[name] = visible ? angleAt(pts[0], pts[1], pts[2]) : null;
  }
  return out;
}

function swapSides(angles) {
  const out = {};
  for (const [name, v] of Object.entries(angles)) {
    out[name.startsWith("left") ? "right" + name.slice(4) : "left" + name.slice(5)] = v;
  }
  return out;
}

function meanAbsDiff(a, b) {
  let sum = 0, n = 0;
  for (const name of JOINT_NAMES) {
    if (a[name] != null && b[name] != null) { sum += Math.abs(a[name] - b[name]); n++; }
  }
  return n ? sum / n : null;
}

function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

/* ---------- Storage: IndexedDB with FIFO eviction ---------- */

const DB_NAME = "yoga-coach";
const STORE = "videos";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "videoId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result.result ?? result);
    t.onerror = () => reject(t.error);
  });
}

const dbGet = (id) => tx("readonly", (s) => s.get(id));
const dbAll = () => tx("readonly", (s) => s.getAll());
const dbDelete = (id) => tx("readwrite", (s) => s.delete(id));

async function saveVideo(record) {
  await tx("readwrite", (s) => s.put(record));
  const all = (await dbAll()).sort((a, b) => a.createdAt - b.createdAt);
  while (all.length > MAX_VIDEOS) {
    await dbDelete(all.shift().videoId); // oldest first out
  }
}

/* ---------- Pose model ---------- */

let landmarker = null;
async function getLandmarker() {
  if (landmarker) return landmarker;
  setStatus("Loading pose model...");
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  landmarker = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
    runningMode: "VIDEO",
    numPoses: 1,
  });
  return landmarker;
}

function detect(videoEl) {
  const res = landmarker.detectForVideo(videoEl, performance.now());
  return res.landmarks && res.landmarks[0] ? anglesFrom(res.landmarks[0]) : null;
}

/* ---------- Speech ---------- */

function say(text) {
  setStatus(text);
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.onend = resolve;
    u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}

/* ---------- YouTube player ---------- */

let player = null;
let videoId = null;

function parseVideoId(input) {
  const m = input.trim().match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{11}$/.test(input.trim()) ? input.trim() : null;
}

function loadYouTubeApi() {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) return resolve();
    window.onYouTubeIframeAPIReady = resolve;
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
}

async function loadVideo(id) {
  await loadYouTubeApi();
  videoId = id;
  if (player) { player.loadVideoById(id); player.pauseVideo(); }
  else {
    await new Promise((resolve) => {
      player = new YT.Player("player", {
        videoId: id,
        playerVars: { playsinline: 1, rel: 0 },
        events: { onReady: resolve },
      });
    });
  }
  const rec = await dbGet(id);
  setStatus(rec ? `Loaded. ${rec.markers.length} poses saved for this video.` : "Loaded. No saved poses yet. Run the prep step.");
}

/* ---------- Prep: capture the instructor ---------- */

let capturing = false;
let stopCapture = null;

function findHolds(samples) {
  const moving = samples.map((s, i) => {
    if (i === 0) return false;
    const d = meanAbsDiff(samples[i - 1].a, s.a);
    return d == null || d > MOVE_THRESHOLD;
  });
  const holds = [];
  let start = 0;
  for (let i = 1; i <= samples.length; i++) {
    if (i === samples.length || moving[i]) {
      const run = samples.slice(start, i);
      if (run.length > 1 && run[run.length - 1].t - run[0].t >= HOLD_SECONDS) {
        const angles = {};
        for (const name of JOINT_NAMES) angles[name] = median(run.map((s) => s.a[name]));
        const last = holds[holds.length - 1];
        if (!last || run[0].t - last.t >= MIN_MARKER_GAP) holds.push({ t: run[0].t, angles });
      }
      start = i;
    }
  }
  return holds;
}

async function prep() {
  if (capturing) { stopCapture?.(); return; }
  if (!videoId) return setStatus("Load a video first.");
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return setStatus("Screen capture is not supported in this browser. Try Chrome on Android or a laptop.");
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch (e) {
    return setStatus("Screen share was cancelled.");
  }
  await getLandmarker();
  const cap = $("cap");
  cap.srcObject = stream;
  await cap.play();

  capturing = true;
  $("prep").textContent = "Stop capture";
  $("prep").classList.add("danger");
  const samples = [];
  let blank = 0;

  player.seekTo(0, true);
  player.playVideo();

  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearInterval(timer); resolve(); } };
    stopCapture = finish;
    stream.getVideoTracks()[0].addEventListener("ended", finish);
    const timer = setInterval(() => {
      const state = player.getPlayerState();
      if (state === 0) return finish();           // video ended
      if (state !== 1) return;                    // paused or buffering
      const a = detect(cap);
      if (a) { samples.push({ t: player.getCurrentTime(), a }); setStatus(`Capturing... ${samples.length} samples`); }
      else if (++blank > 50 && !samples.length) { setStatus("No person detected. Check that the video is visible and not protected."); }
    }, SAMPLE_MS);
  });

  stream.getTracks().forEach((t) => t.stop());
  capturing = false; stopCapture = null;
  $("prep").textContent = "Prep: capture instructor (share this tab)";
  $("prep").classList.remove("danger");
  player.pauseVideo();

  const markers = findHolds(samples);
  if (!markers.length) return setStatus("No held poses found. If the video was black, protected video may block capture.");
  await saveVideo({ videoId, createdAt: Date.now(), markers });
  await renderSaved();
  setStatus(`Saved ${markers.length} poses for this video.`);
}

/* ---------- Practice ---------- */

let running = false;

function describe(joint, diff) {
  const side = joint.startsWith("left") ? "left" : "right";
  const part = joint.slice(side.length).toLowerCase();
  // diff = user angle - instructor angle
  if (part === "elbow" || part === "knee") {
    return diff > 0 ? `Bend your ${side} ${part} more` : `Straighten your ${side} ${part}`;
  }
  if (part === "shoulder") {
    return diff > 0 ? `Lower your ${side} arm` : `Lift your ${side} arm higher`;
  }
  return diff > 0 ? `Fold deeper at your ${side} hip` : `Open your ${side} hip a little`;
}

function compare(user, target) {
  // The instructor may face you, so try both left/right orderings and keep the closer one.
  const direct = meanAbsDiff(user, target);
  const flipped = meanAbsDiff(user, swapSides(target));
  const t = flipped != null && (direct == null || flipped < direct) ? swapSides(target) : target;
  const diffs = [];
  for (const name of JOINT_NAMES) {
    if (user[name] != null && t[name] != null) diffs.push({ name, diff: user[name] - t[name] });
  }
  return diffs.filter((d) => Math.abs(d.diff) >= TOLERANCE_DEG)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 2);
}

async function sampleUser() {
  const cam = $("cam");
  const end = Date.now() + AVERAGE_MS;
  const readings = [];
  while (Date.now() < end && running) {
    const a = detect(cam);
    if (a) readings.push(a);
    await sleep(100);
  }
  const avg = {};
  for (const name of JOINT_NAMES) avg[name] = median(readings.map((r) => r[name]));
  return readings.length ? avg : null;
}

async function checkPose(marker) {
  player.pauseVideo();
  const settle = Math.max(3, Number($("settle").value) || 12);
  await say("Move into the pose.");
  await sleep(settle * 1000);
  if (!running) return;
  await say("Hold still.");
  const user = await sampleUser();
  if (!running) return;
  if (!user) { await say("I can't see you. Step back so your whole body is in view."); }
  else {
    const fixes = compare(user, marker.angles);
    if (!fixes.length) await say("Nice, that matches.");
    else await say(fixes.map((f) => describe(f.name, f.diff)).join(". ") + ".");
  }
  if (running) player.playVideo();
}

async function startPractice() {
  if (running) return stopPractice();
  if (!videoId) return setStatus("Load a video first.");
  const rec = await dbGet(videoId);
  if (!rec) return setStatus("No saved poses for this video. Run the prep step first.");
  await getLandmarker();
  try {
    $("cam").srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
  } catch (e) {
    return setStatus("Camera permission is needed.");
  }
  running = true;
  $("practice").textContent = "Stop practice";
  $("practice").classList.add("danger");
  const markers = rec.markers;
  let next = 0, lastT = 0, busy = false;
  player.seekTo(0, true);
  player.playVideo();
  setStatus("Practicing. The video will pause at each pose.");

  const timer = setInterval(async () => {
    if (!running) { clearInterval(timer); return; }
    if (busy || player.getPlayerState() !== 1) return;
    const t = player.getCurrentTime();
    if (t < lastT - 1 || t > lastT + 3) {          // user rewound or skipped
      const i = markers.findIndex((m) => m.t >= t);
      next = i === -1 ? markers.length : i;
    }
    lastT = t;
    if (next < markers.length && t >= markers[next].t) {
      busy = true;
      await checkPose(markers[next]);
      next++;
      lastT = player.getCurrentTime();
      busy = false;
    }
  }, 250);
}

function stopPractice() {
  running = false;
  speechSynthesis?.cancel();
  player?.pauseVideo();
  $("cam").srcObject?.getTracks().forEach((t) => t.stop());
  $("practice").textContent = "Start practice";
  $("practice").classList.remove("danger");
  setStatus("Stopped.");
}

/* ---------- UI ---------- */

async function renderSaved() {
  const box = $("saved");
  box.textContent = "";
  const all = (await dbAll()).sort((a, b) => b.createdAt - a.createdAt);
  for (const rec of all) {
    const b = document.createElement("button");
    b.textContent = `${rec.videoId} (${rec.markers.length})`;
    b.onclick = () => { $("url").value = rec.videoId; loadVideo(rec.videoId); };
    box.appendChild(b);
  }
}

$("load").onclick = () => {
  const id = parseVideoId($("url").value);
  if (!id) return setStatus("That doesn't look like a YouTube link.");
  loadVideo(id);
};
$("prep").onclick = prep;
$("practice").onclick = startPractice;

renderSaved();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
