import assert from "node:assert/strict";
import { POSES, SEQUENCES, JOINT_NAMES, JOINTS, anglesFrom, sideVisibility, angleAt, compare, describe, resolveStep, announcement } from "../poses.js";

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

// Build 33 landmarks, overriding the ones given.
function landmarks(over = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  for (const [i, p] of Object.entries(over)) lm[i] = { visibility: 1, ...p };
  return lm;
}

// Standing facing the camera, arms down.
const mountain = landmarks({
  11: { x: 0.45, y: 0.30 }, 12: { x: 0.55, y: 0.30 },
  13: { x: 0.44, y: 0.45 }, 14: { x: 0.56, y: 0.45 },
  15: { x: 0.44, y: 0.60 }, 16: { x: 0.56, y: 0.60 },
  23: { x: 0.46, y: 0.60 }, 24: { x: 0.54, y: 0.60 },
  25: { x: 0.46, y: 0.78 }, 26: { x: 0.54, y: 0.78 },
  27: { x: 0.46, y: 0.95 }, 28: { x: 0.54, y: 0.95 },
});

const user = (lm, aspect = 4 / 3) => ({ angles: anglesFrom(lm, aspect), vis: sideVisibility(lm) });

test("right angle is 90 degrees, also on a wide image", () => {
  const a = { x: 0.5, y: 0.3 }, b = { x: 0.5, y: 0.5 }, c = { x: 0.7, y: 0.5 };
  assert.ok(Math.abs(angleAt(a, b, c, 1) - 90) < 1e-6);
  assert.ok(Math.abs(angleAt(a, b, c, 16 / 9) - 90) < 1e-6);
});

test("aspect ratio matters: the same normalized points give a different angle", () => {
  const a = { x: 0.6, y: 0.3 }, b = { x: 0.5, y: 0.5 }, c = { x: 0.4, y: 0.3 };
  assert.ok(Math.abs(angleAt(a, b, c, 1) - angleAt(a, b, c, 2)) > 5);
});

test("standing tall reads as straight elbows, hips and knees", () => {
  const u = user(mountain);
  for (const j of ["leftElbow", "rightElbow", "leftKnee", "rightKnee", "leftHip", "rightHip"]) {
    assert.ok(u.angles[j] > 170, `${j} = ${u.angles[j]}`);
  }
});

test("mountain pose matches itself", () => {
  const r = compare(user(mountain), { pose: "mountain" });
  assert.deepEqual(r.fixes, []);
  assert.ok(r.compared >= 6);
});

test("arms down fails upward salute and says to lift the arm", () => {
  const r = compare(user(mountain), { pose: "upwardSalute" });
  assert.ok(r.fixes.length >= 1 && r.fixes.length <= 2);
  assert.match(describe(r.fixes[0].joint, r.fixes[0].diff), /Lift your (left|right) arm higher/);
});

test("low-visibility joints are ignored, not compared", () => {
  const lm = mountain.map((p, i) => ([13, 15].includes(i) ? { ...p, visibility: 0.1 } : p));
  const u = user(lm);
  assert.equal(u.angles.leftElbow, null);
  const r = compare(u, { pose: "mountain" });
  // Hiding the left elbow point also removes the left shoulder angle, which uses the same point.
  assert.equal(r.compared, 6);
});

test("side view only compares the better-visible side", () => {
  const lm = mountain.map((p, i) => ([12, 14, 16, 24, 26, 28].includes(i) ? { ...p, visibility: 0.55 } : p));
  const u = user(lm);
  assert.ok(u.vis.left > u.vis.right);
  const r = compare(u, { pose: "mountain", view: "side" });
  assert.equal(r.compared, 4); // elbow, shoulder, hip, knee on the left only
});

test("warrior two mirrors for the left side", () => {
  const right = resolveStep({ pose: "warriorII", side: "right" }).targets;
  const left = resolveStep({ pose: "warriorII", side: "left" }).targets;
  assert.equal(right.rightKnee, 100);
  assert.equal(right.leftKnee, 175);
  assert.equal(left.leftKnee, 100);
  assert.equal(left.rightKnee, 175);
});

test("wording covers each joint type and direction", () => {
  assert.equal(describe("leftKnee", 30), "Bend your left knee more");
  assert.equal(describe("rightElbow", -30), "Straighten your right elbow");
  assert.equal(describe("leftShoulder", 30), "Lower your left arm");
  assert.equal(describe("leftHip", 30), "Fold deeper at your hips");
  assert.equal(describe("rightHip", -30), "Open your hips and lift your chest");
});

test("every pose has valid joints and angles", () => {
  for (const [id, pose] of Object.entries(POSES)) {
    assert.ok(["front", "side"].includes(pose.view), id);
    assert.ok(Object.keys(pose.targets).length >= 2, id);
    for (const [j, deg] of Object.entries(pose.targets)) {
      assert.ok(JOINT_NAMES.includes(j), `${id}: ${j}`);
      assert.ok(deg > 0 && deg <= 180, `${id}: ${j}=${deg}`);
    }
  }
});

test("every sequence uses real poses and announces cleanly", () => {
  assert.equal(SEQUENCES.length, 3);
  for (const seq of SEQUENCES) {
    assert.ok(seq.setup && seq.steps.length >= 4, seq.id);
    for (const step of seq.steps) {
      const a = announcement(step);
      assert.ok(a.title && a.text.length > 10 && !a.text.includes("undefined"), `${seq.id}: ${a.text}`);
    }
  }
});

test("joint table matches the joints the poses can use", () => {
  assert.equal(Object.keys(JOINTS).length, 8);
});

console.log(`\n${passed} tests passed`);
