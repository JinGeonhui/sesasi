// Generic Spine 3.8 playback only. No procedural toss/arm modules are imported.
(async () => {
  const status=document.querySelector('#status');
  try {
    const base=new URL('../native-package/',document.baseURI);
    const [atlasText,bytes]=await Promise.all([fetch(new URL('smokey-glasses-toss.atlas',base)).then(r=>r.text()),fetch(new URL('smokey-glasses-toss.skel',base)).then(r=>r.arrayBuffer())]);
    const names=atlasText.split(/\r?\n/).filter(line=>line.endsWith('.png')&&!line.startsWith(' '));
    const images={};await Promise.all(names.map(name=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{images[name]=image;resolve();};image.onerror=reject;image.src=new URL(name,base).href;})));
    const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false});
    const renderer=new spine.webgl.SceneRenderer(canvas,gl,true);
    const atlas=new spine.TextureAtlas(atlasText,name=>new spine.webgl.GLTexture(gl,images[name]));
    const data=new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(bytes));
    const skeleton=new spine.Skeleton(data),state=new spine.AnimationState(new spine.AnimationStateData(data));
    skeleton.setToSetupPose();skeleton.updateWorldTransform();
    const offset=new spine.Vector2(),size=new spine.Vector2();skeleton.getBounds(offset,size,[]);
    const select=document.querySelector('#animation'),slider=document.querySelector('#time'),label=document.querySelector('#time-label'),play=document.querySelector('#play');
    for(const animation of data.animations){const option=document.createElement('option');option.value=animation.name;option.textContent=animation.name;select.append(option);}
    let playing=true,time=0,last=0,duration=4.2;
    function choose(){skeleton.setToSetupPose();const entry=state.setAnimation(0,select.value,false);duration=entry.animation.duration;slider.max=String(duration);time=0;playing=true;play.textContent='일시정지';}
    choose();select.addEventListener('change',choose);
    play.addEventListener('click',()=>{playing=!playing;play.textContent=playing?'일시정지':'재생';});
    document.querySelector('#restart').addEventListener('click',choose);
    document.querySelector('#throw').addEventListener('click',()=>{select.value='glasses_toss';choose();time=1.72;playing=false;play.textContent='재생';});
    slider.addEventListener('input',()=>{time=Number(slider.value);playing=false;play.textContent='재생';});
    status.textContent=`Spine ${data.version} · ${data.animations.map(a=>a.name).join(' / ')} · 별도 모션 코드 없이 SKEL 재생`;
    function draw(now){
      const delta=last?Math.min(.05,(now-last)/1000):0;last=now;
      if(playing){time=Math.min(duration,time+delta);if(time>=duration){playing=false;play.textContent='재생';}}
      const width=canvas.clientWidth,height=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
      const scale=Math.min(width/size.x,height/size.y)*.94;
      renderer.camera.setViewport(width/scale,height/scale);renderer.camera.position.x=offset.x+size.x/2;renderer.camera.position.y=offset.y+size.y/2;
      skeleton.setToSetupPose();state.getCurrent(0).trackTime=time;state.apply(skeleton);skeleton.updateWorldTransform();
      gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);renderer.begin();renderer.drawSkeleton(skeleton,true);renderer.end();
      slider.value=String(time);label.textContent=time.toFixed(2)+'초';canvas.setAttribute('aria-label',`${select.value} ${time.toFixed(2)}초`);
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }catch(error){status.textContent='재생 오류: '+error.message;console.error(error);}
})();
