import { createArmRig, curve, motionCurve, RELEASE_TIME, DETACH_TIME } from './arm-motion.mjs';

export const REACTION_DURATION = 3.4;
export const PREVIEW_DURATION = 4.2;
const RAD = Math.PI / 180;

export function createSmokeyReaction(spine, skeleton, faceRegion, eyeRegion, armRegions) {
  const bones = Object.fromEntries(['body4', 'body5', 'head', 'back_hair_1', 'big_hair_r_up'].map(name => [name, skeleton.findBone(name)]));
  const originalArm = ['arm_l_1', 'arm_l_1_ex', 'hand_l', 'arm_l', 'arm_l_ex'].map(name => skeleton.findSlot(name));
  const face = skeleton.findSlot('lian'), eyes = skeleton.findSlot('eye');
  function replacement(slot, region) {
    const mesh = slot.getAttachment().newLinkedMesh();
    region.renderObject = region; mesh.region = region; mesh.updateUVs();
    return mesh;
  }
  const cleanFace = replacement(face, faceRegion), cleanEyes = replacement(eyes, eyeRegion);
  const arm = createArmRig(spine, skeleton, armRegions);
  const glassesSlots = ['glass', 'glass_cut', 'glass_light', 'glass_cut_2', 'glass_light4'].map(name => skeleton.findSlot(name));
  const glassesOriginal = glassesSlots[0].getAttachment();
  const detached = glassesOriginal.copy();
  detached.bones = null; detached.vertices = new Float32Array(detached.worldVerticesLength);
  const flyingData = new spine.SkeletonData();
  flyingData.bones.push(new spine.BoneData(0, 'detached-glasses', null));
  const flyingSlotData = new spine.SlotData(0, 'detached-glasses', flyingData.bones[0]);
  flyingSlotData.blendMode = spine.BlendMode.Normal;
  flyingData.slots.push(flyingSlotData);
  const flying = new spine.Skeleton(flyingData), flyingSlot = flying.slots[0];
  flyingSlot.setAttachment(detached);
  let elapsed = null, glassesOff = false, saved = null;

  function restore() {
    arm.restore();
    const index = skeleton.drawOrder.indexOf(flyingSlot);
    if (index !== -1) skeleton.drawOrder.splice(index, 1);
    if (!saved) return;
    for (const [bone, rotation] of saved.bones) bone.rotation = rotation;
    for (const [slot, attachment, deform, alpha] of saved.slots) {
      slot.setAttachment(attachment); slot.deform.length = 0; slot.deform.push(...deform); slot.color.a = alpha;
    }
    saved = null;
  }
  function apply(time = elapsed) {
    restore();
    const active = time !== null && time >= 0 && time < REACTION_DURATION;
    const bare = time !== null ? time >= DETACH_TIME : glassesOff;
    if (!active && !bare) return;
    saved = {
      bones: Object.values(bones).map(b => [b, b.rotation]),
      slots: [face, eyes, ...glassesSlots, ...originalArm].map(slot => [slot, slot.getAttachment(), slot.deform.slice(), slot.color.a]),
    };
    const t = time ?? REACTION_DURATION;
    const bodyBeat = time => motionCurve([[0, 0], [.18, -.5], [.5, .7], [.85, .3], [1.08, -2.4], [1.32, 5.2], [1.57, 3], [1.9, 1.8], [2.3, -.7], [2.8, 0]], time);
    const lean = bodyBeat(t);
    bones.body4.rotation += lean * .6; bones.body5.rotation += lean * .35;
    bones.head.rotation += motionCurve([[0, 0], [.34, .4], [.85, 0], [1.12, -1.8], [1.4, 3.8], [1.67, -1.1], [1.98, .4], [2.45, 0]], t);
    bones.back_hair_1.rotation -= bodyBeat(t - .16) * 1.1;
    bones.big_hair_r_up.rotation -= bodyBeat(t - .12) * .8;
    skeleton.updateWorldTransform();
    const vertices = [];
    glassesOriginal.computeWorldVertices(glassesSlots[0], 0, glassesOriginal.worldVerticesLength, vertices, 0, 2);
    let minX = Infinity, maxY = -Infinity;
    for (let i = 0; i < vertices.length; i += 2) { minX = Math.min(minX, vertices[i]); maxY = Math.max(maxY, vertices[i + 1]); }
    const anchor = { x: minX + 8, y: maxY - 8 };
    const pose = arm.update(t, anchor);
    for (const slot of originalArm) slot.color.a *= 1 - pose.blend;
    // Keep the original hanging coat on its authored rig. Retargeting its arm
    // drivers exposes unfinished hair under the sleeve and flips the coat hem.
    if (bare) {
      for (const [slot, mesh] of [[face, cleanFace], [eyes, cleanEyes]]) {
        const deform = slot.deform.slice(); slot.setAttachment(mesh); slot.deform.push(...deform);
      }
      for (const slot of glassesSlots) slot.setAttachment(null);
    }
    if (t >= DETACH_TIME && t < RELEASE_TIME + 2.2) {
      for (let i = 0; i < vertices.length; i += 2) { detached.vertices[i] = vertices[i] - anchor.x; detached.vertices[i + 1] = vertices[i + 1] - anchor.y; }
      const flight = Math.max(0, t - RELEASE_TIME), root = flying.bones[0];
      const vx = (pose.afterRelease.x - pose.beforeRelease.x) / .002;
      const vy = (pose.afterRelease.y - pose.beforeRelease.y) / .002;
      root.x = flight ? pose.release.x + vx * flight : pose.x;
      root.y = flight ? pose.release.y + vy * flight - 160 * flight * flight : pose.y;
      root.rotation = (flight ? pose.release.hand - pose.detach.hand : pose.hand - pose.detach.hand) / RAD + 260 * flight;
      root.scaleX = root.scaleY = flight ? 1.02 - .12 * flight : curve([[DETACH_TIME, 1], [.86, 1.02]], t);
      flying.updateWorldTransform();
      const front = pose.blend > 0 ? arm.slots[1] : skeleton.findSlot('arm_l');
      skeleton.drawOrder.splice(skeleton.drawOrder.indexOf(front), 0, flyingSlot);
    }
  }
  return {
    get playing() { return elapsed !== null; },
    get armPose() { return arm.current; },
    get handFocus() { return arm.current?.blend > 0 ? { x: arm.current.x, y: arm.current.y } : null; },
    start() { if (elapsed !== null || glassesOff) return false; elapsed = 0; return true; },
    advance(delta) { if (elapsed === null) return; elapsed += Math.max(0, delta); if (elapsed >= DETACH_TIME) glassesOff = true; if (elapsed >= REACTION_DURATION) elapsed = null; },
    apply, restore,
    cancel() { restore(); elapsed = null; },
  };
}
