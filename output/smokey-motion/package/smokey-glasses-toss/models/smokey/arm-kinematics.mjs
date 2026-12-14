// Angles are radians in Spine world coordinates. The coat's original bones
// are deliberately outside this solver; only the new continuous arm uses it.
export const KINEMATIC_LENGTHS = Object.freeze({ upper: 154, forearm: 138 });
const RAD = Math.PI / 180;
const DEFAULT_GRIP = Object.freeze({ x: 65, y: 5 });
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// Shape-preserving Hermite interpolation keeps the throw moving through its
// passing poses. Repeated positions make an intentional short hold.
function sample(keys, time) {
  if (time <= keys[0][0]) return keys[0][1];
  if (time >= keys.at(-1)[0]) return keys.at(-1)[1];
  const tangent = index => {
    if (index === 0 || index === keys.length - 1) return 0;
    const [at, av] = keys[index - 1], [bt, bv] = keys[index], [ct, cv] = keys[index + 1];
    const left = (bv - av) / (bt - at), right = (cv - bv) / (ct - bt);
    if (left * right <= 0) return 0;
    return Math.sign(left) * Math.min(Math.abs((cv - av) / (ct - at)), 3 * Math.min(Math.abs(left), Math.abs(right)));
  };
  for (let index = 1; index < keys.length; index++) {
    if (time > keys[index][0]) continue;
    const [at, av] = keys[index - 1], [bt, bv] = keys[index];
    const duration = bt - at, p = (time - at) / duration;
    return (2 * p ** 3 - 3 * p ** 2 + 1) * av
      + (p ** 3 - 2 * p ** 2 + p) * duration * tangent(index - 1)
      + (-2 * p ** 3 + 3 * p ** 2) * bv
      + (p ** 3 - p ** 2) * duration * tangent(index);
  }
}

function joints(shoulder, upper, forearm, bend, grip) {
  const hand = forearm + bend;
  const elbowX = shoulder.x + KINEMATIC_LENGTHS.upper * Math.cos(upper);
  const elbowY = shoulder.y + KINEMATIC_LENGTHS.upper * Math.sin(upper);
  const wristX = elbowX + KINEMATIC_LENGTHS.forearm * Math.cos(forearm);
  const wristY = elbowY + KINEMATIC_LENGTHS.forearm * Math.sin(forearm);
  return {
    upper, forearm, hand, bend, elbow: wrap(forearm - upper), shoulder,
    elbowX, elbowY, wristX, wristY,
    x: wristX + grip.x * Math.cos(hand) - grip.y * Math.sin(hand),
    y: wristY + grip.x * Math.sin(hand) + grip.y * Math.cos(hand),
  };
}

/**
 * Exact finger contact until removal at .7 s, release at 1.17 s, a 135-degree
 * open elbow at 1.38 s, then a lower recovery arc. It reaches the original
 * angles before the original arm fades back in at 2.65 s. The hand offset is
 * an art-space landmark, not extra forearm length. It rotates with the wrist.
 */
export function armPose(time, shoulder, initialUpper, initialForearm, anchor, grip = DEFAULT_GRIP, initialHand = initialForearm) {
  // Preserve the authored idle wrist even if it sits just outside the new
  // gesture's +/-20-degree range (the source idle is approximately -20.5).
  const initialBend = wrap(initialHand - initialForearm);
  const rest = joints(shoulder, initialUpper, initialForearm, initialBend, grip);
  if (time <= 0 || time >= 2.65) return { ...rest, target: { x: rest.x, y: rest.y }, contactError: 0 };

  const bend = sample([
    [0, initialBend / RAD], [.12, initialBend / RAD], [.42, 8], [.7, 8], [.9, -12], [1.02, -16],
    [1.15, -4], [1.2, 14], [1.29, 18], [1.38, 4], [1.52, -10],
    [1.78, -5], [2.1, 2], [2.46, -3], [2.65, initialBend / RAD],
  ], time) * RAD;
  const atShoulder = (x, y) => ({ x: shoulder.x + x, y: shoulder.y + y });
  const atAnchor = (x, y) => ({ x: anchor.x + x, y: anchor.y + y });
  // This is a real opening of the elbow, not an upward translation of the
  // same folded silhouette. A matching extended-arm painting is required.
  const extended = joints(shoulder, 195 * RAD, 150 * RAD, 4 * RAD, grip);
  const points = [
    [0, rest], [.12, { x: rest.x + 5, y: rest.y - 3 }],
    [.42, anchor], [.7, anchor],
    [.87, atAnchor(-30, 12)], [1.02, atAnchor(-42, 18)],
    [1.16, atShoulder(-218, 97)], [1.2, atShoulder(-270, 86)],
    [1.38, extended], [1.49, extended],
    [1.65, atShoulder(-309, 43)], [1.87, atShoulder(-290, -10)],
    [2.08, atShoulder(-241, -20)], [2.25, atShoulder(-163, 33)],
    [2.46, atShoulder(-75, 125)],
    [2.61, { x: rest.x - 5, y: rest.y - 3 }], [2.65, rest],
  ];
  const target = {
    x: sample(points.map(([t, p]) => [t, p.x]), time),
    y: sample(points.map(([t, p]) => [t, p.y]), time),
  };

  // A hand with its own bend is an offset from the wrist. Combining that
  // offset in forearm coordinates permits analytic IK with exact contact.
  const lowerX = KINEMATIC_LENGTHS.forearm + grip.x * Math.cos(bend) - grip.y * Math.sin(bend);
  const lowerY = grip.x * Math.sin(bend) + grip.y * Math.cos(bend);
  const lowerLength = Math.hypot(lowerX, lowerY);
  const lowerOffset = Math.atan2(lowerY, lowerX);
  const dx = target.x - shoulder.x, dy = target.y - shoulder.y;
  const cosine = (dx * dx + dy * dy - KINEMATIC_LENGTHS.upper ** 2 - lowerLength ** 2)
    / (2 * KINEMATIC_LENGTHS.upper * lowerLength);
  const effectiveElbow = -Math.acos(clamp(cosine, -1 + 1e-8, 1 - 1e-8));
  const solvedUpper = Math.atan2(dy, dx) - Math.atan2(lowerLength * Math.sin(effectiveElbow),
    KINEMATIC_LENGTHS.upper + lowerLength * Math.cos(effectiveElbow));
  // Keep the angular representation continuous when the lower recovery arc
  // passes below the shoulder (atan2 alone would jump by a full revolution).
  const upper = initialUpper + wrap(solvedUpper - initialUpper);
  const forearm = upper + effectiveElbow - lowerOffset;
  const result = joints(shoulder, upper, forearm, bend, grip);
  return { ...result, target, contactError: Math.hypot(result.x - target.x, result.y - target.y) };
}
