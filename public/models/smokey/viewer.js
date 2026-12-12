(async()=>{
 const origin=new URL(document.baseURI).origin;
 const asset=name=>new URL('/models/smokey/'+name,document.baseURI).href;
 const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:false,antialias:true});
 const report=type=>parent.postMessage({type:'sesasi-smokey-'+type},origin);
 if(!gl){report('error');return;}
 try{
 const renderer=new spine.webgl.SceneRenderer(canvas,gl,true);
 const [atlasText,bytes,layers]=await Promise.all([fetch(asset('1601121_spine_idle.atlas')).then(r=>{if(!r.ok)throw Error();return r.text();}),fetch(asset('1601121_spine_idle.skel')).then(r=>{if(!r.ok)throw Error();return r.arrayBuffer();}),fetch(asset('character-layers.json')).then(r=>{if(!r.ok)throw Error();return r.json();})]);
 const pages=atlasText.split(/\r?\n/).filter(line=>/^1601121.*\.png$/.test(line));
 const images={};await Promise.all(pages.map(name=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[name]=image;resolve();};image.onerror=reject;image.src=asset(name);})));
 const atlas=new spine.TextureAtlas(atlasText,name=>new spine.webgl.GLTexture(gl,images[name]));
 const data=new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(bytes));
 const skeleton=new spine.Skeleton(data),state=new spine.AnimationState(new spine.AnimationStateData(data));
 // Match the parts isolated in the original-model viewer. Preserve nonvisual
 // path/clipping attachments; they can drive constraints on visible parts.
 const hiddenSlots=layers.hiddenSlots.map(name=>{const slot=skeleton.findSlot(name);if(!slot)throw Error('Unknown model part: '+name);return slot;});
 const hideParts=()=>hiddenSlots.forEach(slot=>{const attachment=slot.getAttachment();if(attachment instanceof spine.RegionAttachment||attachment instanceof spine.MeshAttachment)slot.setAttachment(null);});
 if(data.defaultSkin)skeleton.setSkin(data.defaultSkin);
 skeleton.setToSetupPose();hideParts();skeleton.updateWorldTransform();
 const offset=new spine.Vector2(),size=new spine.Vector2();skeleton.getBounds(offset,size,[]);
 state.setAnimation(0,layers.animation,true);state.apply(skeleton);hideParts();skeleton.updateWorldTransform();
 let active=true,frame=0,last=0,ready=false;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 function draw(now){frame=0;const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,2);if(!w||!h)return;
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 const scale=Math.min(w/size.x,h/size.y)*.96;renderer.camera.setViewport(w/scale,h/scale);renderer.camera.position.x=offset.x+size.x/2;renderer.camera.position.y=offset.y+size.y/2;
 if(!motion.matches)state.update(last?Math.min((now-last)/1000,.1):0);last=now;state.apply(skeleton);hideParts();skeleton.updateWorldTransform();
 gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);renderer.begin();renderer.drawSkeleton(skeleton,true);renderer.end();
 if(!ready){ready=true;report('ready');}
 if(active&&!document.hidden&&!motion.matches)frame=requestAnimationFrame(tick);
 }
 function tick(now){if(now-last<1000/30){frame=requestAnimationFrame(tick);return;}try{draw(now);}catch{report('error');}}
 function sync(){cancelAnimationFrame(frame);last=0;if(active&&!document.hidden)frame=requestAnimationFrame(draw);}
 addEventListener('message',event=>{if(event.source===parent&&event.origin===origin&&event.data?.type==='sesasi-character-visibility'){active=event.data.visible;sync();}});
 addEventListener('resize',sync);document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);sync();
 }catch{report('error');}
})();
