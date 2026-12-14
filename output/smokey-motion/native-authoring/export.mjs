import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { Writer, Reader, color, parsePrefix, splitSlotTimelines } from './binary.mjs';
import { createSmokeyReaction } from '../package/smokey-glasses-toss/models/smokey/reaction.mjs';

export const sourceDir = path.resolve('output/smokey-motion/package/smokey-glasses-toss/models/smokey');
export const outputDir = path.resolve('output/smokey-motion/native-package');
const originalBytes = fs.readFileSync(path.join(sourceDir, '1601121_spine_idle.skel'));
const runtime = fs.readFileSync('public/vendor/spine/spine-webgl-3.8.js', 'utf8');
const context = vm.createContext({ console }); vm.runInContext(runtime, context);
export const spine = context.spine;
const prefix = parsePrefix(originalBytes);
const originalSkins = [], originalAnimations = [], rawAttachments = new Map();
const readSkin = spine.SkeletonBinary.prototype.readSkin;
spine.SkeletonBinary.prototype.readSkin = function (input, data, isDefault, nonessential) {
  const start = input.index, skin = readSkin.call(this, input, data, isDefault, nonessential);
  originalSkins.push({ start, end: input.index, skin, isDefault }); return skin;
};
const readAttachment = spine.SkeletonBinary.prototype.readAttachment;
spine.SkeletonBinary.prototype.readAttachment = function (input, data, skin, slot, name, nonessential) {
  const start = input.index, attachment = readAttachment.call(this, input, data, skin, slot, name, nonessential);
  rawAttachments.set(`${skin.name}:${slot}:${name}`, originalBytes.subarray(start, input.index)); return attachment;
};
const readAnimation = spine.SkeletonBinary.prototype.readAnimation;
spine.SkeletonBinary.prototype.readAnimation = function (input, name, data) {
  const start = input.index, animation = readAnimation.call(this, input, name, data);
  originalAnimations.push({ start, end: input.index, name, raw: originalBytes.subarray(start, input.index) }); return animation;
};

function texture(name) {
  const png = fs.readFileSync(path.join(sourceDir, name));
  return { setFilters() {}, setWraps() {}, getImage: () => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }) };
}
const extraAssets = [
  ['face-without-glasses.png', 'toss_face', [235,284], [0,5]],
  ['eyes-without-glasses.png', 'toss_eye', [199,80], [0,1]],
  ['motion-arm-release.png', 'toss_arm_open'],
  ['motion-arm-grip.png', 'toss_arm_grip'],
  ['motion-arm-extended.png', 'toss_arm_extended'],
];
const originalAtlasText = fs.readFileSync(path.join(sourceDir, '1601121_spine_idle.atlas'), 'utf8');
const extraAtlasText = extraAssets.map(([file, name, orig, offset]) => {
  const { width, height } = texture(file).getImage();
  return `\n${file}\nsize: ${width},${height}\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n${name}\n  rotate: false\n  xy: 0,0\n  size: ${width},${height}\n  orig: ${(orig ?? [width,height]).join(',')}\n  offset: ${(offset ?? [0,0]).join(',')}\n  index: -1\n`;
}).join('');
export const atlasText = originalAtlasText.trimEnd() + '\n' + extraAtlasText;
export const atlas = new spine.TextureAtlas(atlasText, texture);
export const data = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(originalBytes));
spine.SkeletonBinary.prototype.readSkin = readSkin;
spine.SkeletonBinary.prototype.readAttachment = readAttachment;
spine.SkeletonBinary.prototype.readAnimation = readAnimation;
const alpha = new Map();
for (const [file, name] of extraAssets) {
  const pixels = await sharp(path.join(sourceDir,file)).extractChannel('alpha').raw().toBuffer();
  atlas.findRegion(name).pixelAlpha = pixels; alpha.set(name, pixels);
}
const foldedAlpha = alpha.get('toss_arm_open').map((a,i) => Math.max(a, alpha.get('toss_arm_grip')[i]));
const hidden = new Set(JSON.parse(fs.readFileSync(path.join(sourceDir,'character-layers.json'))).hiddenSlots);
const entries = data.defaultSkin.getAttachments();
const attachmentNames = new Map(entries.map(entry => [entry.attachment, entry.name]));
const cleanFaceName = 'toss_face_clean', cleanEyeName = 'toss_eye_clean';
const extraSlots = ['toss-upper','toss-forearm','detached-glasses'];
const slotIndexes = new Map(data.slots.map(slot => [slot.name, slot.index]));
extraSlots.forEach((name,i) => slotIndexes.set(name, data.slots.length + i));

export function fixture() {
  const skeleton = new spine.Skeleton(data), state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'idle', true);
  const reaction = createSmokeyReaction(spine, skeleton, atlas.findRegion('toss_face'), atlas.findRegion('toss_eye'), {
    open: atlas.findRegion('toss_arm_open'), grip: atlas.findRegion('toss_arm_grip'), extended: atlas.findRegion('toss_arm_extended'),
  });
  return { skeleton, state, reaction, pose(time) {
    reaction.restore(); state.getCurrent(0).trackTime = time; state.apply(skeleton); skeleton.updateWorldTransform();
    reaction.apply(time - .4);
    for (const name of hidden) skeleton.findSlot(name).setAttachment(null);
    skeleton.updateWorldTransform(); return skeleton;
  } };
}

function attachmentName(slot) {
  const a = slot.getAttachment(); if (!a) return null;
  if (a.region?.name === 'toss_face') return cleanFaceName;
  if (a.region?.name === 'toss_eye') return cleanEyeName;
  if (slot.data.name === 'detached-glasses') return 'toss_glasses_mesh';
  if (slot.data.name.startsWith('toss-')) return slot.data.name.replace('-', '_') + '_' + a.region.name.replace('toss_arm_', '');
  return attachmentNames.get(a) ?? a.name;
}

function worldVertices(slot, rootLocal = false) {
  const a = slot.getAttachment(), out = new Float32Array(a.worldVerticesLength);
  a.computeWorldVertices(slot, 0, out.length, out, 0, 2);
  if (rootLocal) {
    const root = currentSkeleton.bones[0], inv = 1 / (root.a * root.d - root.b * root.c);
    for (let i = 0; i < out.length; i += 2) {
      const x = out[i] - root.worldX, y = out[i + 1] - root.worldY;
      out[i] = (x * root.d - y * root.b) * inv;
      out[i + 1] = (y * root.a - x * root.c) * inv;
    }
  }
  return out;
}

// Retain every triangle whose source rectangle touches painted alpha. The
// unused transparent canvas is discarded; the painted UVs are not resampled.
function trimMesh(a) {
  const mask = a.region.name.includes('arm_') ? (a.region.name === 'toss_arm_extended' ? alpha.get(a.region.name) : foldedAlpha) : null;
  const width = a.region.width, height = a.region.height;
  const triangles = [], used = new Set();
  for (let i=0; i<a.triangles.length; i+=3) {
    const tri = a.triangles.slice(i,i+3); let keep = !mask;
    if (mask) {
      const xs = tri.map(index => a.regionUVs[index*2]*width), ys = tri.map(index => a.regionUVs[index*2+1]*height);
      const x0=Math.max(0,Math.floor(Math.min(...xs))-1), x1=Math.min(width-1,Math.ceil(Math.max(...xs))+1);
      const y0=Math.max(0,Math.floor(Math.min(...ys))-1), y1=Math.min(height-1,Math.ceil(Math.max(...ys))+1);
      outer: for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) if(mask[y*width+x]>0) {keep=true;break outer;}
    }
    if(keep) { triangles.push(...tri); for(const index of tri) used.add(index); }
  }
  const indexes=[...used].sort((a,b)=>a-b), lookup=new Map(indexes.map((n,i)=>[n,i]));
  return { indexes, triangles:triangles.map(n=>lookup.get(n)), uvs:indexes.flatMap(n=>[a.regionUVs[n*2],a.regionUVs[n*2+1]]) };
}

const frames = [], meshDefinitions = new Map(), deforms = new Map();
let currentSkeleton;
const sample = fixture();
const times = new Set(Array.from({length:253},(_,i)=>i/60));
for(const t of [.4,.58,.79,1.1,1.57,3.05,3.55,3.8]) { times.add(t); if(t>0) times.add(t-.00001); }
const timelineTimes=[...times].sort((a,b)=>a-b);
for(const sampleTime of timelineTimes) {
  const time=Math.fround(sampleTime);
  currentSkeleton=sample.pose(time);
  const skeleton=currentSkeleton;
  const slots=Array.from({length:data.slots.length+3},(_,index)=>({name:null,color:0xffffffff,dark:null}));
  for(const slot of skeleton.slots) {
    slots[slot.data.index]={name:attachmentName(slot),color:color(slot.color),dark:slot.darkColor ? color({...slot.darkColor,a:1}) : null};
    const a=slot.getAttachment();
    if(!a?.vertices || !a.worldVerticesLength || !slot.deform.length) continue;
    const target=a.deformAttachment ?? a, name=attachmentNames.get(target);
    if(!name) continue;
    const id=`${slot.data.index}:${name}`;
    if(!deforms.has(id)) deforms.set(id,{slot:slot.data.index,name,base:target.vertices,weighted:!!target.bones,frames:[]});
    deforms.get(id).frames.push({time,values:Float32Array.from(slot.deform)});
  }
  for(const slot of skeleton.drawOrder) {
    if(!extraSlots.includes(slot.data.name)) continue;
    const index=slotIndexes.get(slot.data.name), name=attachmentName(slot), a=slot.getAttachment();
    slots[index]={name,color:color(slot.color),dark:null};
    if(!name) continue;
    if(!meshDefinitions.has(name)) {
      const trim=trimMesh(a), world=worldVertices(slot,true);
      const base=Float32Array.from(trim.indexes.flatMap(n=>[world[n*2],world[n*2+1]]));
      meshDefinitions.set(name,{name,slot:index,path:a.path || a.region.name,...trim,base,color:color(a.color),width:a.region.width,height:a.region.height});
      if(slot.data.name.startsWith('toss-')) meshDefinitions.get(name).path=a.region.name;
      deforms.set(`${index}:${name}`,{slot:index,name,base,weighted:false,frames:[]});
    }
    const def=meshDefinitions.get(name), world=worldVertices(slot,true);
    const values=Float32Array.from(def.indexes.flatMap(n=>[world[n*2],world[n*2+1]]));
    deforms.get(`${index}:${name}`).frames.push({time,values});
  }
  const order=skeleton.drawOrder.map(slot=>slotIndexes.get(slot.data.name));
  for(let i=0;i<slots.length;i++) if(!order.includes(i)) order.push(i);
  frames.push({time,slots,order,
    bones:skeleton.bones.map(b=>({rotation:b.rotation,x:b.x,y:b.y,scaleX:b.scaleX,scaleY:b.scaleY,shearX:b.shearX,shearY:b.shearY})),
    ik:skeleton.ikConstraints.map(c=>({mix:c.mix,softness:c.softness,bendDirection:c.bendDirection,compress:c.compress,stretch:c.stretch})),
    transform:skeleton.transformConstraints.map(c=>({rotateMix:c.rotateMix,translateMix:c.translateMix,scaleMix:c.scaleMix,shearMix:c.shearMix})),
    path:skeleton.pathConstraints.map(c=>({position:c.position,spacing:c.spacing,rotateMix:c.rotateMix,translateMix:c.translateMix})),
  });
}

const newNames=[cleanFaceName,cleanEyeName,'toss_face','toss_eye',...meshDefinitions.keys(),...meshDefinitions.values()].flatMap(value=>typeof value==='string'?[value]:[value.path]);
const strings=[...prefix.strings];for(const name of newNames) if(!strings.includes(name))strings.push(name);
const writer=()=>new Writer(strings);
const changes=(values,equal=(a,b)=>JSON.stringify(a.value)===JSON.stringify(b.value))=>values.filter((v,i)=>!i||!equal(values[i-1],v));
function sampled(values) {
  if(values.every(v=>v.value.every((x,i)=>Math.abs(x-values[0].value[i])<1e-7)))return [values[0]];
  return values;
}
function writeContinuous(w, values, put) {
  values=sampled(values);w.int(values.length);
  values.forEach((v,i)=>{w.float(v.time);put(w,v.value);if(i<values.length-1)w.byte(0);});
}

function writeAttachmentTimeline(w, values) {
  const keys=changes(values);w.byte(0).int(keys.length);for(const key of keys)w.float(key.time).ref(key.value);
}
function writeColorTimeline(w, values, twoColor=false) {
  w.byte(twoColor?2:1);writeContinuous(w,values,(o,v)=>{o.int32(v[0]);if(twoColor)o.int32(v[1]);});
}

function writeNewAnimation() {
  const w=writer();
  w.int(frames[0].slots.length);
  for(let slot=0;slot<frames[0].slots.length;slot++) {
    const dark=frames[0].slots[slot].dark!=null;
    w.int(slot).int(2);
    writeAttachmentTimeline(w,frames.map(f=>({time:f.time,value:f.slots[slot].name})));
    writeColorTimeline(w,frames.map(f=>({time:f.time,value:dark?[f.slots[slot].color,f.slots[slot].dark]:[f.slots[slot].color]})),dark);
  }
  const groups=[];
  const channels=[['rotation'],['x','y'],['scaleX','scaleY'],['shearX','shearY']];
  for(const bone of data.bones) {
    const timelines=[];
    channels.forEach((keys,type)=>{
      const values=frames.map(f=>({time:f.time,value:keys.map(key=>type===2?f.bones[bone.index][key]/bone[key]:f.bones[bone.index][key]-bone[key])}));
      if(values.every(v=>v.value.every(n=>Math.abs(n-(type===2?1:0))<1e-7)))return;
      const tw=writer().byte(type);writeContinuous(tw,values,(o,v)=>o.floats(v));timelines.push(tw.finish());
    });
    if(timelines.length)groups.push(writer().int(bone.index).int(timelines.length).raw(Buffer.concat(timelines)).finish());
  }
  w.int(groups.length).raw(Buffer.concat(groups));
  w.int(data.ikConstraints.length);
  data.ikConstraints.forEach((_,index)=>{w.int(index);writeContinuous(w,frames.map(f=>({time:f.time,value:[f.ik[index].mix,f.ik[index].softness,f.ik[index].bendDirection,+f.ik[index].compress,+f.ik[index].stretch]})),(o,v)=>o.float(v[0]).float(v[1]).byte(v[2]).bool(v[3]).bool(v[4]));});
  w.int(data.transformConstraints.length);
  data.transformConstraints.forEach((_,index)=>{w.int(index);writeContinuous(w,frames.map(f=>({time:f.time,value:Object.values(f.transform[index])})),(o,v)=>o.floats(v));});
  w.int(data.pathConstraints.length);
  data.pathConstraints.forEach((_,index)=>{
    w.int(index).int(3);
    for(const [type,keys] of [[0,['position']],[1,['spacing']],[2,['rotateMix','translateMix']]]) {
      w.byte(type);writeContinuous(w,frames.map(f=>({time:f.time,value:keys.map(k=>f.path[index][k])})),(o,v)=>o.floats(v));
    }
  });
  const slotDeforms=new Map();for(const d of deforms.values()){if(!slotDeforms.has(d.slot))slotDeforms.set(d.slot,[]);slotDeforms.get(d.slot).push(d);}
  w.int(1).int(0).int(slotDeforms.size);
  for(const [slot,ds]of slotDeforms){w.int(slot).int(ds.length);for(const d of ds){w.ref(d.name).int(d.frames.length);d.frames.forEach((f,i)=>{
    const offsets=Float32Array.from(f.values,(v,n)=>d.weighted?v:v-d.base[n]);
    let start=0,end=offsets.length;while(start<end&&Math.abs(offsets[start])<1e-7)start++;while(end>start&&Math.abs(offsets[end-1])<1e-7)end--;
    w.float(f.time).int(end-start);if(end>start)w.int(start).floats(offsets.subarray(start,end));if(i<d.frames.length-1)w.byte(0);
  });}}
  const orders=changes(frames.map(f=>({time:f.time,value:f.order})));w.int(orders.length);
  for(const f of orders){w.float(f.time);const offsets=f.value.map((slot,index)=>({slot,offset:index-slot})).filter(o=>o.offset).sort((a,b)=>a.slot-b.slot);w.int(offsets.length);for(const o of offsets)w.int(o.slot).int(o.offset);}
  w.int(0);return w.finish();
}

function writeLinked(pathName,parentName) {
  const w=writer().ref(null).byte(3).ref(pathName).int32(0xffffffff).ref(null).ref(parentName).bool(true);
  if(prefix.header.nonessential)w.float(0).float(0);return w.finish();
}
function writeMesh(def) {
  const w=writer().ref(null).byte(2).ref(def.path).int32(def.color).int(def.base.length/2).floats(def.uvs).shorts(def.triangles).bool(false).floats(def.base).int(0);
  if(prefix.header.nonessential)w.shorts([]).float(def.width).float(def.height);return w.finish();
}

function writeSkin() {
  const groups=new Map();for(const e of entries){if(!groups.has(e.slotIndex))groups.set(e.slotIndex,[]);groups.get(e.slotIndex).push({name:e.name,raw:rawAttachments.get(`default:${e.slotIndex}:${e.name}`)});}
  for(const [slot,name,pathName]of[['lian',cleanFaceName,'toss_face'],['eye',cleanEyeName,'toss_eye']]) {
    const index=slotIndexes.get(slot);groups.get(index).push({name,raw:writeLinked(pathName,data.slots[index].attachmentName)});
  }
  for(const def of meshDefinitions.values()){if(!groups.has(def.slot))groups.set(def.slot,[]);groups.get(def.slot).push({name:def.name,raw:writeMesh(def)});}
  const w=writer().int(groups.size);for(const [slot,es]of groups){w.int(slot).int(es.length);for(const e of es)w.ref(e.name).raw(e.raw);}return w.finish();
}

// Reset slots touched only by the new animation when a viewer switches back
// to an original clip. Existing animation curve records remain byte-identical.
function originalWithResets(original) {
  const parsed=splitSlotTimelines(original.raw), groups=[];
  const affected=new Set([...extraSlots,'lian','eye','arm_l_1','arm_l_1_ex','hand_l','arm_l','arm_l_ex','glass','glass_cut','glass_light','glass_cut_2','glass_light4',...hidden]);
  for(const name of affected){const index=slotIndexes.get(name),slot=data.slots[index],timelines=[];
    if(!parsed.properties.has(index+':0')||hidden.has(name)){const w=writer();writeAttachmentTimeline(w,[{time:0,value:hidden.has(name)?null:slot?.attachmentName??null}]);timelines.push(w.finish());}
    if(slot&&!parsed.properties.has(index+':1')&&!parsed.properties.has(index+':2')){const w=writer();writeColorTimeline(w,[{time:0,value:[color(slot.color)]}]);timelines.push(w.finish());}
    if(timelines.length)groups.push(writer().int(index).int(timelines.length).raw(Buffer.concat(timelines)).finish());
  }
  return writer().int(parsed.count+groups.length).raw(parsed.records).raw(Buffer.concat(groups)).raw(parsed.rest).finish();
}

export function build() {
  fs.mkdirSync(outputDir,{recursive:true});
  const h=prefix.header,w=writer();
  w.string(crypto.createHash('sha256').update(originalBytes).update('smokey-native-toss-v1').digest('hex').slice(0,24)).string(h.version);
  w.float(h.x).float(h.y).float(h.width).float(h.height).bool(h.nonessential);
  if(h.nonessential)w.float(60).string(h.images).string(h.audio);
  w.int(strings.length);for(const s of strings)w.string(s);
  w.raw(originalBytes.subarray(prefix.bonesStart,prefix.slotsStart));
  w.int(data.slots.length+3);
  for(const slot of data.slots)w.string(slot.name).int(slot.boneData.index).int32(color(slot.color)).int32(slot.darkColor?color({...slot.darkColor,a:1})&0xffffff00|255:0xffffffff).ref(hidden.has(slot.name)?null:slot.attachmentName).int(slot.blendMode);
  for(const name of extraSlots)w.string(name).int(0).int32(0xffffffff).int32(0xffffffff).ref(null).int(0);
  const skin=originalSkins.find(s=>s.isDefault);
  w.raw(originalBytes.subarray(prefix.constraintsStart,skin.start)).raw(writeSkin());
  const first=originalAnimations[0],nameLength=new Writer().string(first.name).finish().length,countLength=new Writer().int(originalAnimations.length).finish().length;
  const animationCountStart=first.start-nameLength-countLength;
  w.raw(originalBytes.subarray(skin.end,animationCountStart));
  w.int(originalAnimations.length+1).string('glasses_toss').raw(writeNewAnimation());
  for(const a of originalAnimations)w.string(a.name).raw(originalWithResets(a));
  const result=w.finish();fs.writeFileSync(path.join(outputDir,'smokey-glasses-toss.skel'),result);
  fs.writeFileSync(path.join(outputDir,'smokey-glasses-toss.atlas'),atlasText);
  const pages=[...new Set(atlas.pages.map(page=>page.name))];for(const name of pages)fs.copyFileSync(path.join(sourceDir,name),path.join(outputDir,name));
  const decoded=new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(result));
  const report={version:decoded.version,bytes:result.length,bones:decoded.bones.length,slots:decoded.slots.length,animations:decoded.animations.map(a=>({name:a.name,duration:a.duration,timelines:a.timelines.length})),samples:frames.length,meshes:[...meshDefinitions.values()].map(d=>({name:d.name,vertices:d.base.length/2,triangles:d.triangles.length/3})),skins:data.skins.length};
  fs.writeFileSync(path.join(outputDir,'export-report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
  return {bytes:result,decoded,frames,meshDefinitions,deforms};
}

if(process.argv[1]===new URL(import.meta.url).pathname)build();
