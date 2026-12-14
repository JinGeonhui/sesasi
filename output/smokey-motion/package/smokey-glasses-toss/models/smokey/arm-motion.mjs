import { armPose, KINEMATIC_LENGTHS } from './arm-kinematics.mjs';
import { createArmSurface } from './arm-surface.mjs';

export const ARM_LENGTHS = KINEMATIC_LENGTHS;
const RAD = Math.PI / 180;
const GRIP = { x: 65, y: 5 };
export const RELEASE_TIME = 1.17;
export const DETACH_TIME = .7;
export const ease = p => { p = Math.max(0, Math.min(1, p)); return p * p * p * (p * (p * 6 - 15) + 10); };
export function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t > keys[i][0]) continue;
    const [a, av] = keys[i - 1], [b, bv] = keys[i];
    return av + (bv - av) * ease((t - a) / (b - a));
  }
  return keys.at(-1)[1];
}
export const wrapAngle = angle => ((angle + 180) % 360 + 360) % 360 - 180;

// Hermite timing preserves velocity through the middle of the flick. Explicit
// holds and extrema stop; the painted arm does not ease to a stop at every key.
export function motionCurve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  const tangent = index => {
    if (index === 0 || index === keys.length - 1) return 0;
    const [a, av] = keys[index - 1], [b, bv] = keys[index], [c, cv] = keys[index + 1];
    const left = (bv - av) / (b - a), right = (cv - bv) / (c - b);
    if (left * right <= 0) return 0;
    return Math.sign(left) * Math.min(Math.abs((cv - av) / (c - a)), 3 * Math.min(Math.abs(left), Math.abs(right)));
  };
  for (let i = 1; i < keys.length; i++) {
    if (t > keys[i][0]) continue;
    const [a, av] = keys[i - 1], [b, bv] = keys[i], d = b - a, p = (t - a) / d;
    return (2 * p ** 3 - 3 * p ** 2 + 1) * av + (p ** 3 - 2 * p ** 2 + p) * d * tangent(i - 1)
      + (-2 * p ** 3 + 3 * p ** 2) * bv + (p ** 3 - p ** 2) * d * tangent(i);
  }
  return keys.at(-1)[1];
}


export function createArmRig(spine, skeleton, regions) {
  const data = new spine.SkeletonData();
  data.bones.push(new spine.BoneData(0, 'toss-surface', null));
  for (const name of ['upper', 'forearm']) {
    const slot = new spine.SlotData(data.slots.length, 'toss-' + name, data.bones[0]);
    slot.blendMode = spine.BlendMode.Normal;
    data.slots.push(slot);
  }
  const rig = new spine.Skeleton(data);
  rig.updateWorldTransform();
  const foldedAlpha = regions.open.pixelAlpha?.map((value, index) => Math.max(value, regions.grip.pixelAlpha?.[index] ?? 0));
  const sources = {
    folded: { width: 710, height: 485, alpha: foldedAlpha, source: {
      shoulder: [530, -410], elbow: [70, -260], wrist: [390, -158], pinch: [637, -39],
    } },
    extended: { width: 2172, height: 724, alpha: regions.extended.pixelAlpha, source: {
      shoulder: [2010, -340], elbow: [1190, -530], wrist: [580, -300], pinch: [120, -230],
    } },
  };
  const surfaces = Object.fromEntries(Object.entries(sources).map(([name, source]) => {
    const surface = createArmSurface({ ...source, upperLength: ARM_LENGTHS.upper,
      forearmLength: ARM_LENGTHS.forearm, handLength: Math.hypot(GRIP.x, GRIP.y), columns: 128, rows: 64 });
    const meshes = rig.slots.map((slot, index) => {
      const mesh = new spine.MeshAttachment(slot.data.name);
      mesh.region = name === 'extended' ? regions.extended : regions.open;
      mesh.region.renderObject = mesh.region;
      mesh.bones = null;
      mesh.vertices = surface.vertices;
      mesh.worldVerticesLength = surface.vertices.length;
      mesh.regionUVs = new Float32Array(surface.uvs);
      mesh.triangles = surface.partitions[index];
      mesh.updateUVs();
      return mesh;
    });
    return [name, { surface, meshes }];
  }));
  const originalUpper = skeleton.findBone('arm_l_3');
  const originalForearm = skeleton.findBone('arm_l');
  const originalHand = skeleton.findBone('hand_l');
  let current = null;

  function update(t, anchor) {
    const shoulder = { x: originalUpper.worldX, y: originalUpper.worldY };
    const initialUpper = originalUpper.getWorldRotationX() * RAD;
    const initialForearm = originalForearm.getWorldRotationX() * RAD;
    const initialHand = originalHand.getWorldRotationX() * RAD;
    const pose = time => armPose(time, shoulder, initialUpper, initialForearm, anchor, GRIP, initialHand);
    const value = pose(t);
    const blend = curve([[0, 0], [.18, 1], [2.65, 1], [3.15, 0]], t);
    const grip = t >= .39 && t < RELEASE_TIME;
    const opening = 180 + value.elbow / RAD;
    // Different elbow contours are authored into the two paintings. Switch
    // during the fast release/recovery, never stretch the acute V through it.
    const source = opening >= 82 && t >= RELEASE_TIME ? 'extended' : 'folded';
    const { surface, meshes } = surfaces[source];
    surface.update({ shoulder, elbow: { x: value.elbowX, y: value.elbowY },
      wrist: { x: value.wristX, y: value.wristY }, pinch: { x: value.x, y: value.y } });
    const region = source === 'extended' ? regions.extended : grip ? regions.grip : regions.open;
    meshes.forEach((mesh, index) => {
      if (mesh.region !== region) { mesh.region = region; region.renderObject = region; mesh.updateUVs(); }
      rig.slots[index].setAttachment(mesh);
      rig.slots[index].color.a = blend;
    });
    current = { ...value, blend, grip, source, opening, surface: surface.diagnostics, release: pose(RELEASE_TIME), detach: pose(DETACH_TIME),
      beforeRelease: pose(RELEASE_TIME - .001), afterRelease: pose(RELEASE_TIME + .001) };
    if (blend > 0) {
      skeleton.drawOrder.splice(skeleton.drawOrder.indexOf(skeleton.findSlot('arm_l_1')), 0, rig.slots[0]);
      skeleton.drawOrder.splice(skeleton.drawOrder.indexOf(skeleton.findSlot('head_ex')) + 1, 0, rig.slots[1]);
    }
    return current;
  }
  return {
    update, slots: rig.slots,
    get current() { return current; },
    restore() {
      current = null;
      for (const slot of rig.slots) {
        const index = skeleton.drawOrder.indexOf(slot);
        if (index !== -1) skeleton.drawOrder.splice(index, 1);
      }
    },
  };
}
