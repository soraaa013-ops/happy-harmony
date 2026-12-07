function layer(source) {
  const canvas=document.createElement('canvas');
  canvas.width=source.width;canvas.height=source.height;
  canvas.getContext('2d').drawImage(source,0,0);
  return canvas;
}

export function mountPhotoEditor(input, host, report) {
  host.classList.add('photo-editor');
  host.innerHTML=`<label data-which>编辑哪张图片<select data-image></select></label>
    <button type="button" data-open>编辑图片</button>
    <dialog><h2>编辑图片</h2><canvas aria-label="图片画布"></canvas>
    <label>操作<select data-tool><option value="pen">画笔</option><option value="arrow">箭头</option>
    <option value="marker">记号笔</option><option value="neon">霓虹笔</option><option value="blur">模糊</option>
    <option value="erase">擦除标注</option><option value="crop">裁剪</option></select></label>
    <label>画笔颜色<input type="color" value="#de4334"></label><label>笔刷宽度<input type="range" min="1" max="80" value="12"></label>
    <label data-aspect hidden>裁剪比例<select><option value="0">自由</option><option value="1">1∶1</option><option value="1.333333">4∶3</option><option value="1.777778">16∶9</option><option value="0.5625">9∶16</option></select></label>
    <div><button type="button" data-rotate>左转 90°</button><button type="button" data-flip>水平翻转</button>
    <button type="button" data-undo>撤销</button><button type="button" data-redo>重做</button>
    <button type="button" data-cancel>取消</button><button type="button" data-save>应用</button></div></dialog>`;
  const get=s=>host.querySelector(s);
  const dialog=get('dialog'), canvas=get('canvas'), ctx=canvas.getContext('2d');
  const pick=get('[data-image]'), tool=get('[data-tool]'), aspect=get('[data-aspect]');
  const modified=new Map();
  let base, action, undo=[], redo=[], version=0;
  function updateButtons() {get('[data-undo]').disabled=!undo.length;get('[data-redo]').disabled=!redo.length;}
  function reset() {
    ++version;dialog.close();canvas.width=1;canvas.height=1;base=null;action=null;undo=[];redo=[];modified.clear();host.hidden=true;
  }
  input.addEventListener('change',()=>{
    reset();pick.replaceChildren();
    Array.from(input.files).forEach((f,i)=>{if (/^image\/(?:jpeg|png|webp|gif)$/.test(f.type)) pick.add(new Option(f.name,String(i)));});
    host.hidden=!pick.length;get('[data-which]').hidden=pick.length<2;
  });
  get('[data-open]').onclick=async()=>{
    const id=++version, file=modified.get(pick.value) || input.files[Number(pick.value)];
    try {
      const bitmap=await createImageBitmap(file);
      if(id!==version || !host.isConnected){bitmap.close();return;}
      const scale=Math.min(1,3072/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      base=layer(canvas);undo=[];redo=[];action=null;updateButtons();dialog.showModal();
    } catch {report('无法打开这张图片');}
  };
  const snapshot=()=>({pixels:layer(canvas),base});
  function restore(state) {
    canvas.width=state.pixels.width;canvas.height=state.pixels.height;
    ctx.drawImage(state.pixels,0,0);base=state.base;
  }
  function record(state) {
    undo.push(state);redo=[];
    let pixels=0;
    for(let i=undo.length-1;i>=0;i--){
      pixels+=undo[i].pixels.width*undo[i].pixels.height;
      if(i<undo.length-1 && (pixels>12*1024*1024 || undo.length-i>16)){undo.splice(0,i+1);break;}
    }
    updateButtons();
  }
  function transform(fn) {
    const previous=snapshot();record(previous);
    const next=fn(previous.pixels);restore({pixels:next,base:fn(previous.base)});
  }
  function project(source,x,y,w,h) {
    const result=document.createElement('canvas');result.width=w;result.height=h;
    result.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);return result;
  }
  for(const [name,flip] of [['rotate',false],['flip',true]]) get('[data-'+name+']').onclick=()=>transform(source=>{
    const result=document.createElement('canvas');result.width=flip?source.width:source.height;result.height=flip?source.height:source.width;
    const g=result.getContext('2d');
    if(flip){g.translate(result.width,0);g.scale(-1,1);}else{g.translate(0,result.height);g.rotate(-Math.PI/2);}
    g.drawImage(source,0,0);return result;
  });
  get('[data-undo]').onclick=()=>{if(undo.length){redo.push(snapshot());restore(undo.pop());updateButtons();}};
  get('[data-redo]').onclick=()=>{if(redo.length){undo.push(snapshot());restore(redo.pop());updateButtons();}};
  tool.onchange=()=>{aspect.hidden=tool.value!=='crop';};
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return [Math.min(canvas.width,Math.max(0,(e.clientX-r.left)*canvas.width/r.width)),
      Math.min(canvas.height,Math.max(0,(e.clientY-r.top)*canvas.height/r.height))];
  }
  function rect(start,end) {
    let w=Math.abs(start[0]-end[0]),h=Math.abs(start[1]-end[1]);const ratio=Number(aspect.querySelector('select').value);
    if(ratio){w=Math.min(w,h*ratio);h=w/ratio;}
    return [Math.round(start[0]-(end[0]<start[0]?w:0)),Math.round(start[1]-(end[1]<start[1]?h:0)),Math.round(w),Math.round(h)];
  }
  function draw() {
    const {state,points,width,mode,color}=action, start=points[0],end=points[points.length-1];
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(state.pixels,0,0);ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=width;ctx.strokeStyle=color;
    if(mode==='crop') {ctx.strokeRect(...rect(start,end));ctx.restore();return;}
    if(mode==='marker') {ctx.globalAlpha=.42;ctx.lineWidth=width*1.6;}
    if(mode==='neon') {ctx.shadowColor=color;ctx.shadowBlur=width;ctx.strokeStyle='#ffffff';}
    if(mode==='blur' || mode==='erase') ctx.strokeStyle=ctx.createPattern(mode==='blur'?action.blurred:base,'no-repeat');
    ctx.beginPath();ctx.moveTo(...start);
    if(mode==='arrow') {
      ctx.lineTo(...end);const angle=Math.atan2(end[1]-start[1],end[0]-start[0]),len=Math.max(8,width*3);
      for(const offset of [-.52,.52]){ctx.moveTo(...end);ctx.lineTo(end[0]-len*Math.cos(angle+offset),end[1]-len*Math.sin(angle+offset));}
    } else {for (const p of points.slice(1)) ctx.lineTo(...p);if(points.length===1)ctx.lineTo(start[0]+0.01,start[1]);}
    ctx.stroke();ctx.restore();
  }
  canvas.onpointerdown=e=>{
    if(action)return;
    canvas.setPointerCapture(e.pointerId);
    action={id:e.pointerId,state:snapshot(),points:[point(e)],mode:tool.value,color:get('[type=color]').value,width:Math.max(1,Number(get('[type=range]').value)*canvas.width/768)};
    if(tool.value==='blur'){
      const blurred=layer(canvas),g=blurred.getContext('2d');
      g.filter='blur('+Math.max(4,action.width/3)+'px)';g.drawImage(canvas,0,0);action.blurred=blurred;
    }
    draw();
  };
  canvas.onpointermove=e=>{if(action?.id===e.pointerId){action.points.push(point(e));draw();}};
  canvas.onpointerup=e=>{
    if(action?.id!==e.pointerId)return;
    action.points.push(point(e));draw();const {state,points,mode}=action;action=null;
    if(mode==='crop'){
      const box=rect(points[0],points[points.length-1]);restore(state);if(!box[2]||!box[3])return;
      transform(source=>project(source,...box));
    }else record(state);
  };
  canvas.onpointercancel=()=>{if(action){restore(action.state);action=null;}};
  get('[data-cancel]').onclick=()=>dialog.close();
  get('[data-save]').onclick=()=>{
    const current=version,index=pick.value,source=input.files[Number(index)];
    canvas.toBlob(blob=>{
      if(current!==version || !dialog.open)return;
      if(!blob){report('无法导出图片');return;}
      modified.set(index,new File([blob],source.name.replace(/\.[^.]*$/,'')+'.png',{type:'image/png'}));
      dialog.close();report('已应用图片编辑');
    },'image/png');
  };
  reset();
  return {reset,file:()=>modified.get('0') || input.files[0],files:()=>Array.from(input.files,(f,i)=>modified.get(String(i)) || f)};
}
