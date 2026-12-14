// Pure logic: pose math, pose library, sequences, comparison. No browser APIs, so it can be tested in Node.

/* ---------- Geometry ---------- */

// MediaPipe landmark indexes for each measured joint: [point A, vertex, point C].
export const JOINTS = {
  leftElbow: [11, 13, 15], rightElbow: [12, 14, 16],
  leftShoulder: [23, 11, 13], rightShoulder: [24, 12, 14],
  leftHip: [11, 23, 25], rightHip: [12, 24, 26],
  leftKnee: [23, 25, 27], rightKnee: [24, 26, 28],
};
export const JOINT_NAMES = Object.keys(JOINTS);

const SIDE_POINTS = {
  left: [11, 13, 15, 23, 25, 27],
  right: [12, 14, 16, 24, 26, 28],
};

// Landmarks are normalized by image width and height, so scale x by the aspect ratio
// (width / height) to get true angles on non-square video.
export function angleAt(a, b, c, aspect = 1) {
  const v1 = [(a.x - b.x) * aspect, a.y - b.y];
  const v2 = [(c.x - b.x) * aspect, c.y - b.y];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (!n) return null;
  const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function anglesFrom(lm, aspect = 1) {
  const out = {};
  for (const [name, idx] of Object.entries(JOINTS)) {
    const pts = idx.map((i) => lm[i]);
    const visible = pts.every((p) => (p.visibility ?? 1) > 0.5);
    out[name] = visible ? angleAt(pts[0], pts[1], pts[2], aspect) : null;
  }
  return out;
}

export function sideVisibility(lm) {
  const mean = (ids) => ids.reduce((s, i) => s + (lm[i].visibility ?? 1), 0) / ids.length;
  return { left: mean(SIDE_POINTS.left), right: mean(SIDE_POINTS.right) };
}

export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

/* ---------- Pose library ---------- */
// Target angles are in degrees and are estimates, not clinically validated. Tolerance is generous on purpose.
// "front" poses are checked with you facing the camera; "side" poses with the camera to your side.

const both = (part, deg) => ({ ["left" + part]: deg, ["right" + part]: deg });
const merge = (...parts) => Object.assign({}, ...parts);

export function mirrorTargets(t) {
  const out = {};
  for (const [k, v] of Object.entries(t)) {
    out[k.startsWith("left") ? "right" + k.slice(4) : "left" + k.slice(5)] = v;
  }
  return out;
}

const other = (side) => (side === "left" ? "right" : "left");

export const POSES = {
  mountain: {
    name: "Mountain pose", view: "front",
    cue: () => "Stand tall, feet together, arms relaxed at your sides.",
    targets: merge(both("Elbow", 175), both("Shoulder", 15), both("Hip", 175), both("Knee", 175)),
  },
  upwardSalute: {
    name: "Upward salute", view: "front",
    cue: () => "Reach both arms straight up overhead, palms facing in.",
    targets: merge(both("Elbow", 175), both("Shoulder", 165), both("Hip", 175), both("Knee", 175)),
  },
  star: {
    name: "Star pose", view: "front",
    cue: () => "Step your feet wide and reach your arms out to the sides, shoulder height.",
    targets: merge(both("Elbow", 175), both("Shoulder", 90), both("Knee", 175)),
  },
  goddess: {
    name: "Goddess pose", view: "front",
    cue: () => "Wide stance, toes out, bend both knees. Elbows bent, hands up like a cactus.",
    targets: merge(both("Elbow", 90), both("Shoulder", 90), both("Knee", 120)),
  },
  warriorII: {
    name: "Warrior two", view: "front", sided: true,
    // Defined for the RIGHT knee bent; mirrored for left.
    targets: merge(both("Elbow", 175), both("Shoulder", 90), { rightKnee: 100, leftKnee: 175 }),
    cue: (side) => `Step wide. Bend your ${side} knee over your ankle, back leg straight, arms out to the sides.`,
  },
  tree: {
    name: "Tree pose", view: "front", sided: true,
    targets: merge(both("Elbow", 170), both("Shoulder", 165), { rightKnee: 50, leftKnee: 175 }),
    cue: (side) => `Stand on your ${other(side)} leg. Turn your ${side} knee out, foot on your inner thigh. Arms overhead.`,
  },
  chair: {
    name: "Chair pose", view: "side",
    cue: () => "Bend your knees and sit back as if into a chair. Arms reaching up.",
    targets: merge(both("Elbow", 175), both("Shoulder", 165), both("Hip", 100), both("Knee", 110)),
  },
  forwardFold: {
    name: "Forward fold", view: "side",
    cue: () => "Hinge from your hips and fold forward, legs mostly straight.",
    targets: merge(both("Hip", 45), both("Knee", 170)),
  },
  plank: {
    name: "Plank", view: "side",
    cue: () => "Hands under shoulders, body in one straight line from head to heels.",
    targets: merge(both("Elbow", 175), both("Shoulder", 85), both("Hip", 175), both("Knee", 175)),
  },
  downwardDog: {
    name: "Downward dog", view: "side",
    cue: () => "Hips high, press the floor away, arms and legs long.",
    targets: merge(both("Elbow", 175), both("Shoulder", 160), both("Hip", 85), both("Knee", 175)),
  },
};

export const SEQUENCES = [
  {
    id: "wake", name: "Morning wake-up",
    blurb: "Gentle and simple. Face the camera.",
    setup: "Stand about six feet from the phone, facing it, so your whole body is in view.",
    steps: [{ pose: "mountain" }, { pose: "upwardSalute" }, { pose: "star" }, { pose: "goddess" }, { pose: "mountain" }],
  },
  {
    id: "strength", name: "Standing strength",
    blurb: "Warrior and balance, both sides. Face the camera.",
    setup: "Stand about six feet from the phone, facing it, so your whole body is in view.",
    steps: [
      { pose: "mountain" },
      { pose: "warriorII", side: "right" }, { pose: "warriorII", side: "left" },
      { pose: "tree", side: "right" }, { pose: "tree", side: "left" },
      { pose: "mountain" },
    ],
  },
  {
    id: "sidefold", name: "Side-view flow",
    blurb: "Chair, fold, plank and dog. Camera to your side.",
    setup: "Place the phone about six feet away at hip height, and stand sideways to it with room for your mat.",
    steps: [
      { pose: "mountain", view: "side" }, { pose: "chair" }, { pose: "forwardFold" },
      { pose: "plank" }, { pose: "downwardDog" }, { pose: "mountain", view: "side" },
    ],
  },
];

export function resolveStep(step) {
  const pose = POSES[step.pose];
  if (!pose) throw new Error(`Unknown pose: ${step.pose}`);
  const side = step.side || null;
  const targets = pose.sided && side === "left" ? mirrorTargets(pose.targets) : pose.targets;
  return {
    name: pose.name,
    view: step.view || pose.view,
    side,
    targets,
    tol: pose.tol ?? 15,
    cue: pose.cue(side),
  };
}

export function announcement(step) {
  const r = resolveStep(step);
  const label = r.side ? `${r.name}, ${r.side} side` : r.name;
  return { title: label, text: `${label}. ${r.cue}` };
}

/* ---------- Comparison and spoken wording ---------- */

export function describe(joint, diff) {
  const side = joint.startsWith("left") ? "left" : "right";
  const part = joint.slice(side.length).toLowerCase();
  // diff = your angle minus the target angle. A larger elbow or knee angle means straighter.
  if (part === "elbow" || part === "knee") {
    return diff > 0 ? `Bend your ${side} ${part} more` : `Straighten your ${side} ${part}`;
  }
  // A larger shoulder angle means the arm is raised higher.
  if (part === "shoulder") {
    return diff > 0 ? `Lower your ${side} arm` : `Lift your ${side} arm higher`;
  }
  // A larger hip angle means more upright.
  return diff > 0 ? "Fold deeper at your hips" : "Open your hips and lift your chest";
}

// user = { angles, vis }. Returns the biggest one or two differences, and how many joints were compared.
export function compare(user, step) {
  const { targets, view, tol } = resolveStep(step);
  // In a side view, only trust the side of the body the camera can see.
  const sideOnly = view === "side" ? (user.vis.left >= user.vis.right ? "left" : "right") : null;
  const diffs = [];
  for (const [joint, target] of Object.entries(targets)) {
    if (sideOnly && !joint.startsWith(sideOnly)) continue;
    const mine = user.angles[joint];
    if (mine == null) continue;
    diffs.push({ joint, diff: mine - target });
  }
  const fixes = diffs
    .filter((d) => Math.abs(d.diff) >= tol)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 2);
  return { fixes, compared: diffs.length };
}
