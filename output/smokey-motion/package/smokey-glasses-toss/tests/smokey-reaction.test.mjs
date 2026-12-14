import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import sharp from 'sharp';
import { createSmokeyReaction, REACTION_DURATION } from '../models/smokey/reaction.mjs';
import { DETACH_TIME, RELEASE_TIME } from '../models/smokey/arm-motion.mjs';

const root = new URL('../models/smokey/', import.meta.url);
const context = vm.createContext({ console });
vm.runInContext(readFileSync(new URL('../vendor/spine/spine-webgl-3.8.js', import.meta.url), 'utf8'), context);
const spine = context.spine;
function texture(name) {
  const png = readFileSync(new URL(name, root));
  return { setFilters() {}, setWraps() {}, getImage: () => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }) };
}
const atlas = new spine.TextureAtlas(readFileSync(new URL('1601121_spine_idle.atlas', root), 'utf8'), texture);
const data = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas))
  .readSkeletonData(readFileSync(new URL('1601121_spine_idle.skel', root)));
const faceAtlas = new spine.TextureAtlas('face-without-glasses.png\nsize: 235,279\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nface_clean\n  rotate: false\n  xy: 0,0\n  size: 235,279\n  orig: 235,284\n  offset: 0,5\n  index: -1\n', texture);
const eyeAtlas = new spine.TextureAtlas('eyes-without-glasses.png\nsize: 199,73\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\neye_clean\n  rotate: false\n  xy: 0,0\n  size: 199,73\n  orig: 199,80\n  offset: 0,1\n  index: -1\n', texture);
const armRegions = Object.fromEntries([['open','motion-arm-release.png'],['grip','motion-arm-grip.png'],['extended','motion-arm-extended.png']].map(([name,file])=>{const t=texture(file),{width,height}=t.getImage();const a=new spine.TextureAtlas(file+'\nsize: '+width+','+height+'\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\npart\n  rotate: false\n  xy: 0,0\n  size: '+width+','+height+'\n  orig: '+width+','+height+'\n  offset: 0,0\n  index: -1\n',()=>t);return [name,a.findRegion('part')];}));
for (const [name, file] of [['open', 'motion-arm-release.png'], ['grip', 'motion-arm-grip.png'], ['extended', 'motion-arm-extended.png']]) {
  armRegions[name].pixelAlpha = await sharp(readFileSync(new URL(file, root))).extractChannel('alpha').raw().toBuffer();
}
const hidden = JSON.parse(readFileSync(new URL('character-layers.json', root))).hiddenSlots;

function fixture() {
  const skeleton = new spine.Skeleton(data);
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'idle', true);
  const reaction = createSmokeyReaction(spine, skeleton, faceAtlas.findRegion('face_clean'), eyeAtlas.findRegion('eye_clean'), armRegions);
  function pose(base, time = null) {
    reaction.restore();
    state.getCurrent(0).trackTime = base;
    state.apply(skeleton); skeleton.updateWorldTransform();
    reaction.apply(time);
    for (const name of hidden) skeleton.findSlot(name).setAttachment(null);
    skeleton.updateWorldTransform();
  }
  return { skeleton, state, reaction, pose };
}
function world(skeleton) {
  return skeleton.bones.flatMap(b => [b.worldX, b.worldY, b.a, b.b, b.c, b.d]);
}
function almostEqual(actual, expected, tolerance = 1e-7) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) assert.ok(Math.abs(actual[i] - expected[i]) < tolerance, `transform ${i}: ${actual[i]} vs ${expected[i]}`);
}

test('the actual 3.8 renderer draws every toss frame, including the face replacement and detached prop', () => {
  const { skeleton, pose } = fixture();
  const renderer = new spine.webgl.SkeletonRenderer(null, true);
  let draws = 0;
  const batcher = {
    setBlendMode(source, destination) { assert.ok(Number.isFinite(source)); assert.ok(Number.isFinite(destination)); },
    draw(texture, vertices) {
      assert.ok(texture);
      for (const coordinate of vertices) assert.ok(Number.isFinite(coordinate));
      draws++;
    },
  };
  for (const base of [0, 3, 6, 9]) {
    for (let frame = 0; frame <= Math.ceil(REACTION_DURATION * 30); frame++) {
      const time = frame / 30;
      pose(base + time, time);
      assert.doesNotThrow(() => renderer.draw(batcher, skeleton), `base ${base}, time ${time}`);
      assert.ok(skeleton.drawOrder.length >= data.slots.length && skeleton.drawOrder.length <= data.slots.length + 5);
      for (const name of ['eye', 'arm_l', 'arm_l_1', 'lian', 'tfz']) assert.ok(skeleton.findSlot(name).getAttachment(), name);
    }
  }
  assert.ok(draws > 20_000);
});

test('original eye shape, mouth and face geometry remain intact', () => {
  const { skeleton, pose } = fixture();
  pose(1.8);
  const originalFace = skeleton.findSlot('lian').getAttachment();
  const originalEyes = skeleton.findSlot('eye').getAttachment();
  const originals = ['mm', 'tfz', 'arm_l', 'arm_l_1'].map(name => [name, skeleton.findSlot(name).getAttachment()]);
  pose(1.8, 1.4);
  for (const [name, attachment] of originals) assert.equal(skeleton.findSlot(name).getAttachment(), attachment);
  const cleanFace = skeleton.findSlot('lian').getAttachment();
  assert.equal(cleanFace.getParentMesh(), originalFace);
  assert.equal(cleanFace.deformAttachment, originalFace.deformAttachment);
  assert.equal(cleanFace.vertices, originalFace.vertices);
  assert.equal(cleanFace.triangles, originalFace.triangles);
  assert.equal(cleanFace.region.name, 'face_clean');
  const cleanEyes = skeleton.findSlot('eye').getAttachment();
  assert.equal(cleanEyes.getParentMesh(), originalEyes);
  assert.equal(cleanEyes.deformAttachment, originalEyes.deformAttachment);
  assert.equal(cleanEyes.vertices, originalEyes.vertices);
  assert.equal(cleanEyes.region.name, 'eye_clean');
});

test('scrubbing does not accumulate transforms and original pose is restored', () => {
  const { skeleton, pose } = fixture();
  pose(2);
  const baseline = world(skeleton);
  for (let n = 0; n < 30; n++) { pose(2, 2); pose(2, .5); pose(2, 1.3); }
  pose(2);
  almostEqual(world(skeleton), baseline);
  assert.equal(skeleton.drawOrder.length, data.slots.length);
  assert.equal(skeleton.findSlot('glass').getAttachment().name, 'glass');
  assert.equal(skeleton.findSlot('lian').getAttachment().region.name, 'lian');
});

test('start and settled body pose match the original at different idle phases', () => {
  for (const base of [0, 3, 6, 9]) {
    const { skeleton, pose } = fixture();
    pose(base); const baseline = world(skeleton);
    pose(base, 0); almostEqual(world(skeleton), baseline);
    pose(base, REACTION_DURATION); almostEqual(world(skeleton), baseline);
    assert.equal(skeleton.findSlot('glass').getAttachment(), null);
    assert.ok(skeleton.findSlot('eye').getAttachment());
  }
});

test('clicks cannot stack throws or magically restore discarded glasses', () => {
  const { skeleton, reaction, pose } = fixture();
  assert.equal(reaction.start(), true);
  assert.equal(reaction.start(), false);
  reaction.advance(1);
  reaction.advance(REACTION_DURATION);
  assert.equal(reaction.playing, false);
  assert.equal(reaction.start(), false);
  pose(7);
  assert.equal(skeleton.findSlot('glass').getAttachment(), null);
  assert.ok(skeleton.findSlot('eye').getAttachment());
});

test('the rebuilt arm keeps fixed lengths, one elbow branch, and a restrained wrist on every frame', () => {
  const wrap = value => ((value + 180) % 360 + 360) % 360 - 180;
  for (const base of [0, 3, 6, 9]) {
    const { skeleton, reaction, pose } = fixture();
    let previous = null;
    // Dense sampling distinguishes a fast intentional flick from an angle jump.
    for (let frame = 1; frame <= Math.ceil(REACTION_DURATION * 120); frame++) {
      const time = frame / 120;
      pose(base + time, time);
      const p = reaction.armPose;
      assert.ok(p.elbow < 0, 'elbow branch cannot flip');
      assert.ok(Math.abs(p.bend * 180 / Math.PI) < 28, `wrist bend at ${time}`);
      if (p.blend > 0) {
        assert.equal(p.surface.invertedTriangles, 0, `painted skin cannot fold inside out at ${time}`);
        const upper = skeleton.drawOrder.find(slot => slot.data.name === 'toss-upper').getAttachment();
        const forearm = skeleton.drawOrder.find(slot => slot.data.name === 'toss-forearm').getAttachment();
        assert.equal(upper.vertices, forearm.vertices, 'render passes must share the continuous surface');
        assert.ok(Math.abs(Math.hypot(p.elbowX - p.shoulder.x, p.elbowY - p.shoulder.y) - 154) < 1e-6);
        assert.ok(Math.abs(Math.hypot(p.wristX - p.elbowX, p.wristY - p.elbowY) - 138) < 1e-6);
      }
      const angles = [p.upper, p.forearm, p.hand].map(value => value * 180 / Math.PI);
      if (previous) for (let i = 0; i < angles.length; i++) assert.ok(Math.abs(wrap(angles[i] - previous[i])) < 7, `joint discontinuity at ${time}`);
      previous = angles;
      if (time > DETACH_TIME + .03 && time < RELEASE_TIME - .03) {
        const held = skeleton.drawOrder.find(slot => slot.data.name === 'detached-glasses');
        assert.ok(held);
        assert.ok(Math.hypot(held.bone.worldX - p.x, held.bone.worldY - p.y) < 1e-7, 'glasses must remain at the finger grip anchor');
        const glassesIndex = skeleton.drawOrder.indexOf(held);
        assert.ok(glassesIndex > skeleton.drawOrder.indexOf(skeleton.findSlot('head_ex')), 'detached glasses must clear the front hair');
        assert.ok(glassesIndex < skeleton.drawOrder.findIndex(slot => slot.data.name === 'toss-forearm'), 'fingers must remain in front of the held glasses');
      }
    }
  }
});

test('the throw opens outward and the wrist follows through independently', () => {
  for (const base of [0, 3, 6, 9]) {
    const { reaction, pose } = fixture();
    let wristMin = Infinity, wristMax = -Infinity, extendedFrames = 0;
    for (let frame = 120; frame <= 186; frame++) {
      const time = frame / 120;
      pose(base + time, time);
      const p = reaction.armPose;
      wristMin = Math.min(wristMin, p.bend);
      wristMax = Math.max(wristMax, p.bend);
      if (time >= 1.3 && p.opening >= 120 && p.x < p.shoulder.x - 250) {
        extendedFrames++;
        assert.equal(p.source, 'extended', 'an open elbow needs its authored contour');
      }
    }
    assert.ok(extendedFrames >= 18, 'keep an outward open silhouette long enough to read');
    assert.ok((wristMax - wristMin) * 180 / Math.PI >= 10, 'the hand must not remain locked to the forearm');
  }
});
