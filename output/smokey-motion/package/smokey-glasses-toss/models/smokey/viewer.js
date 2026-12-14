import { createSmokeyReaction, PREVIEW_DURATION } from './reaction.mjs';

(async()=>{
 const origin=new URL(document.baseURI).origin;
 const asset=name=>new URL(name,import.meta.url).href;
 const previewMode=document.querySelector('canvas').dataset.preview==='true';
 const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:false,antialias:true,preserveDrawingBuffer:previewMode});
 const report=type=>parent.postMessage({type:'sesasi-smokey-'+type},origin);
 if(!gl){report('error');return;}
 try{
 const renderer=new spine.webgl.SceneRenderer(canvas,gl,true);
 const [atlasText,bytes,layers]=await Promise.all([fetch(asset('1601121_spine_idle.atlas')).then(r=>{if(!r.ok)throw Error();return r.text();}),fetch(asset('1601121_spine_idle.skel')).then(r=>{if(!r.ok)throw Error();return r.arrayBuffer();}),fetch(asset('character-layers.json')).then(r=>{if(!r.ok)throw Error();return r.json();})]);
 const pages=atlasText.split(/\r?\n/).filter(line=>/^1601121.*\.png$/.test(line));
 const armFiles=['motion-arm-release.png','motion-arm-grip.png','motion-arm-extended.png'];
 const images={};await Promise.all([...pages,'face-without-glasses.png','eyes-without-glasses.png',...armFiles].map(name=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[name]=image;resolve();};image.onerror=reject;image.src=asset(name);})));
 const atlas=new spine.TextureAtlas(atlasText,name=>new spine.webgl.GLTexture(gl,images[name]));
 const data=new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(bytes));
 const skeleton=new spine.Skeleton(data),state=new spine.AnimationState(new spine.AnimationStateData(data));
 const faceAtlas=new spine.TextureAtlas('face-without-glasses.png\nsize: 235,279\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nface_clean\n  rotate: false\n  xy: 0,0\n  size: 235,279\n  orig: 235,284\n  offset: 0,5\n  index: -1\n',()=>new spine.webgl.GLTexture(gl,images['face-without-glasses.png']));
 const eyeAtlas=new spine.TextureAtlas('eyes-without-glasses.png\nsize: 199,73\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\neye_clean\n  rotate: false\n  xy: 0,0\n  size: 199,73\n  orig: 199,80\n  offset: 0,1\n  index: -1\n',()=>new spine.webgl.GLTexture(gl,images['eyes-without-glasses.png']));
 const armRegions=Object.fromEntries(armFiles.map((name,i)=>{
   const {width,height}=images[name];
   const atlas=new spine.TextureAtlas(`${name}\nsize: ${width},${height}\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\npart\n  rotate: false\n  xy: 0,0\n  size: ${width},${height}\n  orig: ${width},${height}\n  offset: 0,0\n  index: -1\n`,()=>new spine.webgl.GLTexture(gl,images[name]));
   const region=atlas.findRegion('part');
   const mask=document.createElement('canvas');mask.width=width;mask.height=height;
   const context=mask.getContext('2d',{willReadFrequently:true});context.drawImage(images[name],0,0);
   const rgba=context.getImageData(0,0,width,height).data;
   region.pixelAlpha=Uint8Array.from({length:width*height},(_,p)=>rgba[p*4+3]);
   return [['open','grip','extended'][i],region];
 }));
 const reaction=createSmokeyReaction(spine,skeleton,faceAtlas.findRegion('face_clean'),eyeAtlas.findRegion('eye_clean'),armRegions);
 // Match the parts isolated in the original-model viewer. Preserve nonvisual
 // path/clipping attachments; they can drive constraints on visible parts.
 const hiddenSlots=layers.hiddenSlots.map(name=>{const slot=skeleton.findSlot(name);if(!slot)throw Error('Unknown model part: '+name);return slot;});
 const hideParts=()=>hiddenSlots.forEach(slot=>{const attachment=slot.getAttachment();if(attachment instanceof spine.RegionAttachment||attachment instanceof spine.MeshAttachment)slot.setAttachment(null);});
 if(data.defaultSkin)skeleton.setSkin(data.defaultSkin);
 skeleton.setToSetupPose();hideParts();skeleton.updateWorldTransform();
 const offset=new spine.Vector2(),size=new spine.Vector2();skeleton.getBounds(offset,size,[]);
 state.setAnimation(0,layers.animation,true);state.apply(skeleton);hideParts();skeleton.updateWorldTransform();
 let active=true,frame=0,last=0,ready=false,preview=null;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 function draw(now){frame=0;const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,2);if(!w||!h)return;
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 const scale=Math.min(w/size.x,h/size.y)*.96*(preview?.handCloseup?7:preview?.closeup?3:1);renderer.camera.setViewport(w/scale,h/scale);renderer.camera.position.x=offset.x+size.x/2;renderer.camera.position.y=offset.y+size.y/2;
 const delta=last?Math.min((now-last)/1000,.1):0;last=now;
 reaction.restore();
 if(preview){state.getCurrent(0).trackTime=preview.base+preview.time;}
 else if(!motion.matches){state.update(delta);reaction.advance(delta);}
 state.apply(skeleton);skeleton.updateWorldTransform();
 if(preview)reaction.apply(preview.reaction?preview.time-.4:null);
 else reaction.apply();
 hideParts();skeleton.updateWorldTransform();
 if(preview?.closeup){
   // Fixed camera across both panes and every pose, centered on the original face.
   renderer.camera.position.x=offset.x+size.x*.52;
   renderer.camera.position.y=offset.y+size.y*.81;
 }
 if(preview?.handCloseup){
   const index=skeleton.findBone('hand_l3'),middle=skeleton.findBone('hand_l5');
   renderer.camera.position.x=reaction.handFocus?.x??(index.worldX+middle.worldX)/2;
   renderer.camera.position.y=reaction.handFocus?.y??(index.worldY+middle.worldY)/2;
 }
 gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);renderer.begin();renderer.drawSkeleton(skeleton,true);renderer.end();
 if(previewMode&&preview)parent.postMessage({type:'sesasi-smokey-frame',time:preview.time},origin);
 if(!ready){ready=true;report('ready');}
 if(active&&!document.hidden&&!motion.matches&&!preview)frame=requestAnimationFrame(tick);
 }
 function fail(error){if(previewMode)console.error(error);report('error');}
 function tick(now){if(now-last<1000/30){frame=requestAnimationFrame(tick);return;}try{draw(now);}catch(error){fail(error);}}
 function sync(){cancelAnimationFrame(frame);last=0;if(preview){try{draw(performance.now());}catch(error){fail(error);}return;}if(active&&!document.hidden)frame=requestAnimationFrame(now=>{try{draw(now);}catch(error){fail(error);}});}
 addEventListener('message',event=>{
   if(event.source!==parent||event.origin!==origin)return;
   if(event.data?.type==='sesasi-character-visibility'){active=event.data.visible===true;sync();}
   if(event.data?.type==='sesasi-character-react'&&active&&!document.hidden&&!motion.matches&&!preview){reaction.start();}
   if(previewMode&&event.data?.type==='sesasi-smokey-preview'){
     const {time,base,reaction:enabled,closeup,handCloseup}=event.data;
     if(!Number.isFinite(time)||time<0||time>PREVIEW_DURATION||!Number.isFinite(base)||base<0||base>12)return;
     preview={time,base,reaction:enabled===true,closeup:closeup===true,handCloseup:handCloseup===true};
     canvas.setAttribute('aria-label',`스모키 ${enabled?'안경 던지기':'원본'} ${time.toFixed(2)}초${handCloseup?' 손 확대':closeup?' 얼굴 확대':''}`);
     sync();
   }
 });
 addEventListener('resize',sync);document.addEventListener('visibilitychange',sync);
 motion.addEventListener('change',()=>{reaction.cancel();sync();});sync();
 }catch{report('error');}
})();
