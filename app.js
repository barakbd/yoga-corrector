import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { SEQUENCES, JOINT_NAMES, anglesFrom, sideVisibility, median, announcement, compare, describe } from "./poses.js";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

const AVERAGE_MS = 1500;   // how long your pose is averaged
const RETRY_WAIT_S = 6;    // pause after a correction before checking again
const MAX_ATTEMPTS = 3;    // checks per pose before moving on
const MIN_JOINTS = 2;      // need at least this many visible joints to judge a pose

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const setStatus = (msg) => { $("status").textContent = msg; };

let landmarker = null;
let running = false;
let skipFlag = false;
let chosen = 0;
let wakeLock = null;

/* ---------- Settings (best effort; storage can be unavailable) ---------- */

function loadSetting(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

/* ---------- Pose model ---------- */

async function getLandmarker() {
  if (landmarker) return landmarker;
  setStatus("Loading pose model (first time only)...");
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  landmarker = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
    runningMode: "VIDEO",
    numPoses: 1,
  });
  return landmarker;
}

function detect() {
  const cam = $("cam");
  if (cam.readyState < 2 || !cam.videoWidth) return null;
  const res = landmarker.detectForVideo(cam, performance.now());
  const lm = res.landmarks && res.landmarks[0];
  if (!lm) return null;
  return { angles: anglesFrom(lm, cam.videoWidth / cam.videoHeight), vis: sideVisibility(lm) };
}

async function sampleUser() {
  const end = Date.now() + AVERAGE_MS;
  const readings = [];
  const left = [], right = [];
  while (Date.now() < end && running && !skipFlag) {
    const r = detect();
    if (r) { readings.push(r.angles); left.push(r.vis.left); right.push(r.vis.right); }
    await sleep(100);
  }
  if (readings.length < 3) return null;
  const angles = {};
  for (const name of JOINT_NAMES) angles[name] = median(readings.map((a) => a[name]));
  const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  return { angles, vis: { left: mean(left), right: mean(right) } };
}

/* ---------- Speech and waiting ---------- */

function say(text) {
  setStatus(text);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
    // Some phones never fire the end event, so always fall back to a timer.
    const timer = setTimeout(finish, 1500 + text.length * 90);
    if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = finish;
      u.onerror = finish;
      speechSynthesis.speak(u);
    }
  });
}

// Waits, but returns early if the session stops or the user taps Skip.
function wait(ms) {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    const t = setInterval(() => {
      if (!running || skipFlag || Date.now() >= end) { clearInterval(t); resolve(); }
    }, 100);
  });
}

/* ---------- Session ---------- */

async function runStep(step, index, total) {
  skipFlag = false;
  const settle = Math.min(60, Math.max(3, Number($("settle").value) || 10));
  const a = announcement(step);
  $("now").textContent = `${index + 1}/${total}  ${a.title}`;
  await say(a.text);
  if (!running || skipFlag) return;
  setStatus(`Get into position. Checking in ${settle} seconds.`);
  await wait(settle * 1000);

  let matched = false;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS && running && !skipFlag; attempt++) {
    if (attempt === 1) await say("Hold still.");
    const user = await sampleUser();
    if (!running || skipFlag) return;
    const result = user ? compare(user, step) : null;
    if (!result || result.compared < MIN_JOINTS) {
      await say("I can't see you well. Step back so your whole body is in view.");
    } else if (!result.fixes.length) {
      await say("Nice, that matches.");
      matched = true;
      break;
    } else {
      await say(result.fixes.map((f) => describe(f.joint, f.diff)).join(". ") + ".");
    }
    if (attempt < MAX_ATTEMPTS) await wait(RETRY_WAIT_S * 1000);
  }
  if (!matched && running && !skipFlag) await say("Good effort. Moving on.");
}

async function start() {
  if (running) return stop();
  const seq = SEQUENCES[chosen];
  try {
    await getLandmarker();
    $("cam").srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    await $("cam").play();
  } catch (e) {
    return setStatus("I need camera permission and a connection to load the pose model the first time.");
  }
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { wakeLock = null; }

  running = true;
  $("start").textContent = "Stop";
  $("start").classList.add("danger");
  $("skip").disabled = false;

  await say(seq.setup);
  await wait(4000);
  for (let i = 0; i < seq.steps.length && running; i++) {
    await runStep(seq.steps[i], i, seq.steps.length);
  }
  if (running) {
    await say("That's the sequence. Nice work.");
    stop(true);
  }
}

function stop(finished = false) {
  running = false;
  skipFlag = false;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  $("cam").srcObject?.getTracks().forEach((t) => t.stop());
  try { wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
  $("start").textContent = "Start";
  $("start").classList.remove("danger");
  $("skip").disabled = true;
  $("now").textContent = "";
  if (!finished) setStatus("Stopped.");
}

/* ---------- UI ---------- */

function renderSequences() {
  const box = $("sequences");
  box.textContent = "";
  SEQUENCES.forEach((seq, i) => {
    const b = document.createElement("button");
    b.className = "seq" + (i === chosen ? " active" : "");
    b.innerHTML = "";
    const name = document.createElement("strong");
    name.textContent = seq.name;
    const blurb = document.createElement("span");
    blurb.textContent = `${seq.blurb} ${seq.steps.length} poses.`;
    b.append(name, blurb);
    b.onclick = () => {
      if (running) return;
      chosen = i;
      saveSetting("sequence", String(i));
      renderSequences();
    };
    box.appendChild(b);
  });
}

chosen = Math.min(SEQUENCES.length - 1, Math.max(0, Number(loadSetting("sequence", "0")) || 0));
$("settle").value = loadSetting("settle", "10");
$("settle").onchange = () => saveSetting("settle", $("settle").value);
$("start").onclick = start;
$("skip").onclick = () => { skipFlag = true; if ("speechSynthesis" in window) speechSynthesis.cancel(); };
renderSequences();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
