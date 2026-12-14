import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build, spine, atlas, data, fixture, outputDir } from './export.mjs';

const { decoded, frames, meshDefinitions } = build();
const native = new spine.Skeleton(decoded), state = new spine.AnimationState(new spine.AnimationStateData(decoded));
state.setAnimation(0,'glasses_toss',false);
const reference=fixture();
const renderer=new spine.webgl.SkeletonRenderer(null,true);
let draws=0;
const batcher={setBlendMode(a,b){assert.ok(Number.isFinite(a)&&Number.isFinite(b));},draw(texture,vertices){assert.ok(texture);for(const n of vertices)assert.ok(Number.isFinite(n));draws++;}};
let maxBoneError=0,maxVertexError=0,maxAlphaError=0;
let worst=null;
for(const frame of frames){
  const time=Math.fround(frame.time), source=reference.pose(time);
  native.setToSetupPose();state.getCurrent(0).trackTime=time;state.apply(native);native.updateWorldTransform();
  for(let i=0;i<data.bones.length;i++)for(const k of ['a','b','c','d','worldX','worldY'])maxBoneError=Math.max(maxBoneError,Math.abs(native.bones[i][k]-source.bones[i][k]));
  const originalSlots=new Map(source.drawOrder.map(slot=>[slot.data.name,slot]));
  for(const slot of native.slots){
    const original=originalSlots.get(slot.data.name), actual=slot.getAttachment();
    if(!original){assert.equal(actual,null,`extra slot at ${time}: ${slot.data.name}`);continue;}
    const expected=original.getAttachment();
    assert.equal(!!actual,!!expected,`attachment visibility ${slot.data.name} at ${time}`);
    if(!actual)continue;
    maxAlphaError=Math.max(maxAlphaError,Math.abs(slot.color.a-original.color.a));
    if(!(actual instanceof spine.MeshAttachment))continue;
    assert.equal(actual.region.name,expected.region.name,`atlas region ${slot.data.name} at ${time}`);
    const av=new Float32Array(actual.worldVerticesLength),ev=new Float32Array(expected.worldVerticesLength);
    actual.computeWorldVertices(slot,0,av.length,av,0,2);expected.computeWorldVertices(original,0,ev.length,ev,0,2);
    const def=meshDefinitions.get(actual.name);
    for(let v=0;v<av.length;v++){
      const ei=def?def.indexes[v>>1]*2+(v&1):v,error=Math.abs(av[v]-ev[ei]);
      if(error>maxVertexError){maxVertexError=error;worst={time,slot:slot.data.name,attachment:actual.name,coordinate:v,actual:av[v],expected:ev[ei]};}
    }
  }
  const visibleNames=s=>s.drawOrder.filter(slot=>slot.getAttachment()).map(slot=>slot.data.name);
  assert.deepEqual(visibleNames(native),visibleNames(source),`draw order at ${time}`);
  renderer.draw(batcher,native);
}
console.log({maxBoneError,maxVertexError,maxAlphaError,worst,draws});
assert.ok(maxBoneError<.015,'bone transforms differ from authored animation');
assert.ok(maxVertexError<.04,'baked mesh differs from authored animation');
assert.ok(maxAlphaError<=1/255+.0001,'slot alpha quantization exceeds format precision');

// Original clips keep their exact original bones, constraints and mesh data.
const hidden=new Set(JSON.parse(fs.readFileSync(path.join(path.dirname(outputDir),'package/smokey-glasses-toss/models/smokey/character-layers.json'))).hiddenSlots);
for(const name of ['idle','Story_norm']){
  const original=new spine.Skeleton(data), os=new spine.AnimationState(new spine.AnimationStateData(data));os.setAnimation(0,name,true);
  state.setAnimation(0,name,true);
  for(const time of [0,.3,1.2,2.5,5.7]){
    os.getCurrent(0).trackTime=time;os.apply(original);original.updateWorldTransform();
    state.getCurrent(0).trackTime=time;state.apply(native);native.updateWorldTransform();
    for(let i=0;i<data.bones.length;i++)for(const k of ['a','b','c','d','worldX','worldY'])assert.ok(Math.abs(native.bones[i][k]-original.bones[i][k])<.01,`${name} bone ${i} ${k}`);
    for(const name of ['toss-upper','toss-forearm','detached-glasses'])assert.equal(native.findSlot(name).getAttachment(),null);
    for(const slot of original.slots){if(hidden.has(slot.data.name))continue;assert.equal(native.findSlot(slot.data.name).getAttachment()?.name,slot.getAttachment()?.name,`${name}: ${slot.data.name}`);}
    renderer.draw(batcher,native);
  }
}
const report={passed:true,checkedFrames:frames.length,animations:decoded.animations.map(a=>a.name),maxBoneError,maxVertexError,maxAlphaError,draws,version:decoded.version};
fs.writeFileSync(path.join(outputDir,'verification.json'),JSON.stringify(report,null,2)+'\n');
console.log('Native export verification passed');
