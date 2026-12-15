import {parseProjectBackup,restoreProject,undoProjectRestore,UNDO_KEY} from './project-backup.js?v=20261215-compact-1';
import {basicIcons} from './library.js';
import {GIFEncoder,quantize,applyPalette} from './vendor/gifenc.js';
import {iconToCubics,resampleIcon,buildPlan,allocOutputs,interpPolar,serialize,Spring,SPRING_PRESETS} from './vendor/morphicons/index.js';
import {canonicalD} from './vendor/morphicons/dom.js';
import {svgToIcon} from './vendor/morphicons/adapters.js';
import {generatedSVG,normalizeSpec,validateGeneratedIcon,normalizeCanvas,canvasDimensions} from './ai-core.js?v=20261215-compact-1';
import {createAIWorkflow,targetCanvas,candidateForCanvas} from './ai-workflow.js?v=20261216-square-1';
const $=id=>document.getElementById(id), NS='http://www.w3.org/2000/svg', STORE='iconflow-v1';
const icons={
 search:{name:'搜索',d:'M10.5 3.5a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M15.5 15.5L21 21'},
 star:{name:'收藏',d:'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z'},
 settings:{name:'设置',d:'M4 6h3 M11 6h9 M4 12h9 M17 12h3 M4 18h3 M11 18h9 M9 4v4 M15 10v4 M9 16v4'},
 bell:{name:'通知',d:'M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4'},
 menu:{name:'菜单',d:'M4 6h16 M4 12h16 M4 18h16'},
 close:{name:'关闭',d:'M6 6l12 12 M18 6L6 18'},
 play:{name:'播放',d:'M8 4l12 8-12 8Z'},
 pause:{name:'暂停',d:'M8 4v16 M16 4v16'},
 check:{name:'勾选',d:'M5 12l4 4L19 6'},
 heart:{name:'喜欢',d:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z'},
 arrow:{name:'右箭头',d:'M4 12h16 M13 5l7 7-7 7'},
 down:{name:'下箭头',d:'M12 4v16 M5 13l7 7 7-7'}
};
Object.assign(icons,basicIcons);
let state={project:'基础线性图标',theme:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light',mode:'generate',stroke:2,color:'#252833',cap:'round',join:'round',locked:true,assets:[],references:[],aiCandidates:[],aiCandidateIndex:0,selected:'search',from:'menu',to:'close',spring:'smooth',duration:.8};
let rememberedCustom={};
try{const saved=JSON.parse(localStorage.getItem(STORE));if(saved&&saved.version===1){Object.assign(state,saved.state);rememberedCustom=saved.custom||{};}}catch{}
let progress=0,plan=null,outputs=null,raf=0,toastTimer,variants=[],currentIcon={...icons.search},previewDark=false,custom=rememberedCustom,playbackReverse=false,aiWorkflow=null;
const moduleColor=()=>state.mode==='morph'?'#3B3D3F':state.color;
const svg=(d,size=24)=>`<svg xmlns="${NS}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${moduleColor()}" stroke-width="${state.stroke}" stroke-linecap="${state.cap}" stroke-linejoin="${state.join}"><path d="${d}"/></svg>`;
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),4500);}
function save(){try{localStorage.setItem(STORE,JSON.stringify({version:1,state,custom}));$('save-status').textContent='已保存 · 此浏览器';$('asset-count').textContent=state.assets.length;return true;}catch{toast('本地存储空间不足，请备份项目。');return false;}}
function theme(){document.documentElement.dataset.theme=state.theme;$('theme-toggle').textContent=state.theme==='dark'?'☀':'☾';$('theme-toggle').setAttribute('aria-label',state.theme==='dark'?'切换亮色主题':'切换暗色主题');}
function download(content,type,name){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function xmlEscape(s){return s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');}
function iconFor(key){return custom[key]||icons[key]||icons.menu;}
function setupOptions(){for(const id of ['from-select','to-select']){const el=$(id);el.replaceChildren();for(const [key,value]of Object.entries({...icons,...custom})){if(state.mode==='morph'&&!value.d)continue;const o=document.createElement('option');o.value=key;o.textContent=value.name;el.append(o);}el.value=id==='from-select'?state.from:state.to;}}
function sanitize(markup){
 const doc=new DOMParser().parseFromString(markup,'image/svg+xml');if(doc.querySelector('parsererror')||doc.documentElement.localName!=='svg')throw Error('文件不是有效的 SVG。');
 const root=doc.documentElement;if(root.querySelectorAll('*').length>350)throw Error('元素过多，请先简化图标。');
 const allowed=new Set(['svg','g','path','line','polyline','polygon','rect','circle','ellipse','title','desc','defs','linearGradient','radialGradient','stop','mask','clipPath']);
 const attrs=new Set(['viewBox','width','height','d','points','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','fill-rule','clip-rule','fill-opacity','stroke-opacity','opacity','id','offset','stop-color','stop-opacity','gradientUnits','gradientTransform','fx','fy','maskUnits','maskContentUnits','mask-type','clipPathUnits','clip-path','mask']);
 const styleKeys=['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','fill-rule','fill-opacity','stroke-opacity'];
 const defaults={fill:'black',stroke:'none','stroke-width':'1','stroke-linecap':'butt','stroke-linejoin':'miter','fill-rule':'nonzero','fill-opacity':'1','stroke-opacity':'1'};let samples=[];
 const references=new Map([...root.querySelectorAll('[id]')].map(el=>[el.id,el]));
 function safeValue(value){if(/javascript:|expression\s*\(|[<>]/i.test(value))return false;const urls=[...value.matchAll(/url\s*\(([^)]*)\)/gi)];return urls.every(m=>{const ref=m[1].trim().replace(/^['"]|['"]$/g,'');return /^#[\w.-]+$/.test(ref)&&references.has(ref.slice(1));});}
 function visit(el,inherited,inDefs=false){if(!allowed.has(el.localName)){el.remove();return;}if(el.hasAttribute('transform'))throw Error('暂不支持 transform，请先在设计工具中展开变换。');
  const props={...inherited};const styles=Object.fromEntries((el.getAttribute('style')||'').split(';').filter(x=>x.includes(':')).map(x=>{const p=x.indexOf(':');return[x.slice(0,p).trim(),x.slice(p+1).trim()];}));
  for(const k of styleKeys){if(el.hasAttribute(k))props[k]=el.getAttribute(k);if(styles[k])props[k]=styles[k];}
  for(const attr of [...el.attributes])if(!attrs.has(attr.name)||!safeValue(attr.value))el.removeAttribute(attr.name);
  if(!inDefs&&!['svg','g','title','desc','defs','mask','clipPath','linearGradient','radialGradient','stop'].includes(el.localName)){for(const k of styleKeys){if(!safeValue(props[k]))throw Error('不支持外部资源引用或无效的内部样式。');el.setAttribute(k,props[k]);}samples.push({...props,rx:el.getAttribute('rx'),ry:el.getAttribute('ry')});}
  for(const child of [...el.children])visit(child,props,inDefs||['defs','mask','clipPath'].includes(el.localName));
 }
 visit(root,defaults);if(!samples.length)throw Error('没有可使用的矢量形状。');
 const vb=(root.getAttribute('viewBox')||`0 0 ${parseFloat(root.getAttribute('width'))||24} ${parseFloat(root.getAttribute('height'))||24}`).trim().split(/[\s,]+/).map(Number);
 if(vb.length!==4||vb.some(x=>!Number.isFinite(x))||vb[2]<=0||vb[3]<=0)throw Error('viewBox 无效。');root.setAttribute('viewBox',vb.join(' '));root.setAttribute('width','24');root.setAttribute('height','24');
 const markupClean=new XMLSerializer().serializeToString(root);let d=null,morphError='';
 try{d=canonicalD(svgToIcon(markupClean));resampleIcon(d);}catch(e){morphError=e.message;}
 const unique=k=>[...new Set(samples.map(s=>s[k]))];
 return {original:markup,markup:markupClean,d,vb,widths:unique('stroke-width'),caps:unique('stroke-linecap'),joins:unique('stroke-linejoin'),strokes:unique('stroke'),fills:unique('fill'),morphError,rx:samples.filter(s=>s.rx).map(s=>s.rx)};
}
function seedReferences(){if(state.references.length)return;state.references=['search','star','settings'].map(key=>({...sanitize(svg(icons[key].d)),name:icons[key].name,example:true}));}
function renderReferences(){const container=$('references');container.replaceChildren();state.references.forEach((r,i)=>{const card=document.createElement('div');card.className='ref-item';card.innerHTML=r.markup;const name=document.createElement('small');name.textContent=r.name;card.append(name);const remove=document.createElement('button');remove.textContent='×';remove.setAttribute('aria-label',`移除${r.name}`);remove.onclick=()=>{state.references.splice(i,1);renderReferences();analyze(false);aiWorkflow?.invalidate();save();};card.append(remove);container.append(card);});$('reference-count').textContent=`${state.references.length} 个样本`;}
function syncCanvasFields(){
 const dims=canvasDimensions(targetCanvas(state.aiCanvas??24,state.aiSquare));
 $('square-canvas').checked=state.aiSquare;
 $('canvas-height-field').hidden=$('canvas-times').hidden=state.aiSquare;
 $('canvas-edge-label').textContent=state.aiSquare?'边长':'宽';
 $('ai-canvas-width').value=dims.width;$('ai-canvas-height').value=dims.height;
 $('target-viewbox-display').textContent=`${dims.width} × ${dims.height}`;$('pixel-width').textContent=Number((state.stroke*24/Math.max(dims.width,dims.height)).toFixed(2));
 $('stroke').max=Math.min(dims.width,dims.height)/2;
 $('ai-padding').max=Math.min(dims.width,dims.height)/2;
}
function useReferenceCanvas(){
 const boxes=[...new Set(state.references.map(r=>r.vb.slice(2).join('x')))];
 if(boxes.length!==1){toast('参考尺寸不同，请手动指定生成目标宽高。');return;}
 const [width,height]=state.references[0].vb.slice(2);
 try{state.aiCanvas=targetCanvas({width,height},state.aiSquare);syncCanvasFields();$('ai-canvas-width').dispatchEvent(new Event('input'));}catch(e){toast(e.message);}
}
function analyze(apply=true){const refs=state.references;const values=k=>[...new Set(refs.flatMap(r=>r[k]||[]))];const widths=values('widths').filter(x=>Number.isFinite(Number(x))&&Number(x)>0);const caps=values('caps'),joins=values('joins'),conflict=widths.length>1||caps.length>1||joins.length>1;
 $('analysis-summary').textContent=refs.length?`${refs.length} 个样本 · ${conflict?'规范存在差异':'已读取显式参数'}`:'尚未上传参考';
 if(refs.length){const boxes=[...new Set(refs.map(r=>r.vb.slice(2).join(' × ')))];$('viewbox-display').textContent=boxes.join(' / ');}
 else $('viewbox-display').textContent='待上传';
 if(refs.length&&(apply||state.aiCanvas===undefined)){const sizes=[...new Set(refs.map(r=>r.vb.slice(2).join('x')))];if(sizes.length===1){try{state.aiCanvas=targetCanvas(refs[0].vb.slice(2),state.aiSquare);syncCanvasFields();}catch{}}}
 const standard=refs.every(r=>r.vb[0]===0&&r.vb[1]===0&&r.vb[2]===24&&r.vb[3]===24);
 if(apply&&!conflict){if(widths.length===1&&+widths[0]>=.5&&+widths[0]<=Math.min(...Object.values(canvasDimensions(state.aiCanvas??24)))/2)state.stroke=+widths[0];if(caps.length===1&&['round','butt','square'].includes(caps[0]))state.cap=caps[0];if(joins.length===1&&['round','miter','bevel'].includes(joins[0]))state.join=joins[0];syncFields();renderPreview();}
 if(apply&&!standard)toast('已读取参考画布；生成目标宽高可在右侧调整。');
 if(conflict&&apply)toast('参考参数存在差异，请在规范面板指定目标参数。');
}
async function upload(files,target='references'){for(const file of files){try{const isPNG=/\.png$/i.test(file.name)||file.type==='image/png';if(isPNG){if(target==='references'||state.mode!=='state')throw Error('PNG 请在状态动效中作为起始或目标素材上传。');if(file.size>4*1024*1024)throw Error('PNG 文件超过 4MB。');const bitmap=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});const image=await loadImage(bitmap);if(image.naturalWidth>4096||image.naturalHeight>4096)throw Error('PNG 尺寸过大，最长边需不超过 4096px。');const key=`png-${Date.now()}`;custom[key]={name:file.name.replace(/\.png$/i,''),bitmap,width:image.naturalWidth,height:image.naturalHeight};state[target]=key;state.statePair=[state.from,state.to];setupOptions();buildMotion();toast('PNG 已导入，保留原图。');continue;}if(file.size>1024*1024)throw Error('SVG 文件超过 1MB。');const parsed=sanitize(await file.text());parsed.name=file.name.replace(/\.svg$/i,'').slice(0,40);parsed.example=false;if(target==='references'){if(state.references.length>=8)throw Error('最多保留 8 个参考样本。');state.references.push(parsed);}else{if(state.mode!=='state'&&!parsed.d)throw Error(`此图标暂不支持变形：${parsed.morphError}。可在状态动效中使用填充图标。`);const key=`custom-${Date.now()}`;custom[key]={name:parsed.name,d:parsed.d,markup:parsed.markup};state[target]=key;if(state.mode==='state')state.statePair=[state.from,state.to];setupOptions();buildMotion();}toast(`${parsed.name} 已导入`);}catch(e){toast(e.message);}}
 if(target==='references'){renderReferences();analyze(true);aiWorkflow?.invalidate();}save();}
function syncFields(){$('ai-render-mode').value=state.aiRenderMode??'outline';for(const[id,k]of [['stroke','stroke'],['color','color'],['linecap','cap'],['linejoin','join'],['spring','spring'],['duration','duration']])$(id).value=state[k];$('color-label').textContent=state.color.toUpperCase();$('pixel-width').textContent=Number((state.stroke*24/Math.max(...Object.values(canvasDimensions(state.aiCanvas??24)))).toFixed(2));$('stroke-lock').classList.toggle('active',state.locked);$('stroke-lock').setAttribute('aria-pressed',state.locked);$('project-name').textContent=state.project;$('breadcrumb-name').textContent=state.project;}
function renderPreview(){if(state.mode==='generate'){adaptIconSpec();renderGenerationContext();}if(state.mode==='state'){renderStatePreview();return;}const d=state.mode==='morph'||state.mode==='state'?motionD(progress):currentIcon.d;$('icon-stage').innerHTML=state.mode==='generate'?iconSVG(currentIcon,106):svg(d,106);$('code-view').textContent=(state.mode==='generate'?iconSVG(currentIcon):svg(d,24)).replace(/></g,'>\n<');$('actual-previews').innerHTML=[16,24,32].map(size=>state.mode==='generate'?iconSVG(currentIcon,size):svg(d,size)).join('');$('color-label').textContent=state.color.toUpperCase();$('pixel-width').textContent=Number((state.stroke*24/Math.max(...Object.values(canvasDimensions(state.aiCanvas??24)))).toFixed(2));
 const dims=canvasDimensions(state.mode==='generate'&&currentIcon.aiMeta?currentIcon.spec.canvas:24),sizeLabel=`${dims.width} × ${dims.height}`;const maxEdge=Math.max(dims.width,dims.height);
 if(state.mode==='generate'){
  const frame=$('icon-stage');
  frame.style.width=(148*dims.width/maxEdge)+'px';
  frame.style.height=(148*dims.height/maxEdge)+'px';
 }
 $('candidate-canvas-label').textContent=(state.mode==='generate'?'当前画布 ':'动效画布 ')+(state.mode==='generate'?sizeLabel:'24 × 24');
 const nodes=resampleIcon(d);const all=nodes.flatMap(n=>Array.from(n.pts));const inside=all.every(x=>x>=0&&x<=24);$('checks').innerHTML=`<p><span>✓</span>文件 · 24 × 24 目标画布</p><p><span>✓</span>${currentIcon.fill&&state.mode==='generate'?'面形填充 · '+state.color:'描边 '+state.stroke+' · '+(state.cap==='round'?'圆头':'自定义端点')}</p><p><span>${inside?'✓':'!'}</span>${inside?'规则 · 路径中心线未超出目标画布':'规则 · 路径中心线超出目标画布'}</p><p>人工确认 · 描边外缘留白、语义与视觉一致性</p>`;
 if(state.mode==='generate'&&currentIcon.aiMeta){$('checks').replaceChildren();for(const text of [`${sizeLabel} · 单色${currentIcon.fill?'面形':'线性'} SVG`,currentIcon.fill?`闭合填充 · evenodd 镂空 · 安全留白 ${currentIcon.spec.padding}`:`生成描边 ${currentIcon.spec.stroke} · 安全留白 ${currentIcon.spec.padding}`,'结构与图形边界通过','图形语义、视觉重心与风格仍需人工确认']){const p=document.createElement('p');p.textContent=text;$('checks').append(p);}}
 $('preview-label').textContent=state.mode==='generate'?currentIcon.name:`${iconFor(state.from).name} → ${iconFor(state.to).name}`;
}
const demoCases={
 model:{name:'模型（线性）',variants:[['立体方块','M12 3 21 8v9l-9 5-9-5V8Z M3 8l9 5 9-5 M12 13v9'],['分层模型','M12 3 21 8l-9 5-9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5'],['结构模型','M8 3h8l5 9-5 9H8l-5-9Z M8 3l4 9 4-9 M3 12h18 M8 21l4-9 4 9']]},
 document:{name:'文件（面形-蓝色）',fill:true,color:'#3478F6',variants:[['折角文件','M6 2h8v5a2 2 0 0 0 2 2h4v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M16 2l4 5h-4Z'],['圆角文件','M7 2h7l6 6v12a2 2 0 0 1-2 2H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z M8 11v2h8v-2Z M8 16v2h6v-2Z'],['双页文件','M4 5h2v14h12v2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M9 2h7l6 6v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M11 10v2h7v-2Z']]},
 key:{name:'钥匙（线性）',variants:[['斜向钥匙','M14 10a5 5 0 1 0-7-7 5 5 0 0 0 7 7Z M11 11l10 10 M16 16l3-3 M19 19l3-3'],['横向钥匙','M10 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z M10 12h12 M17 12v4 M21 12v3'],['圆角钥匙','M9 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z M9 13v8h4v-3h3v-3H9 M9 7h.01']]}
};
function iconSVG(icon,size){if(icon.aiMeta)return generatedSVG(icon,size);size??=24;return icon.fill?`<svg xmlns="${NS}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${icon.color||state.color}" fill-rule="evenodd"><path d="${icon.d}"/></svg>`:svg(icon.d,size).replace(`stroke="${moduleColor()}"`,`stroke="${icon.color||state.color}"`).replace(`stroke-width="${state.stroke}"`,`stroke-width="${icon.stroke??state.stroke}"`);}
function renderGenerationContext(){
 const ai=!!currentIcon.aiMeta;
 const padded=ai&&state.aiSquare&&typeof state.aiCandidates[state.aiCandidateIndex]?.spec.canvas==='object';
 $('canvas-hint').textContent=padded?'等比居中 · 正方形':ai?'AI 候选':'示例预览';
 $('generation-context-title').textContent=ai?'生成记录与规范':'示例说明';
 $('generation-context-note').textContent=ai?'勾选正方形后，矩形候选会沿短边补透明留白，保存和导出使用当前画布。边长设置用于下次生成。':'当前候选来自内置预设，与左侧参考无生成关系。参考素材保留；要生成新图标，请读取并确认当前参考规范。';
 $('candidate-source').textContent=ai?`AI · ${variants.length} 个结果 · 点击对比，保存所选`:'内置演示 · 非 AI 结果';

}
function adaptIconSpec(){const filled=(state.aiRenderMode??'outline')==='filled';for(const id of ['stroke','linecap','linejoin'])$(id).closest('.field').hidden=filled;$('analysis-summary').textContent=currentIcon.aiMeta?'当前画布用于保存和导出。生成参数用于下次生成。':demoCases[state.selected]?'预置案例 · 参数可调整':'参考参数与目标参数请人工确认';}
function startDemo(){stop();state.color='#252833';state.stroke=2;state.cap=state.join='round';seedReferences();state.selected='model';state.promptDraft=demoCases.model.name;state.from='favoriteOff';state.to='favoriteOn';state.statePair=['favoriteOff','favoriteOn'];state.stateEffect='bounce';state.stateDuration=.48;state.bounceStrength=.16;$('state-effect').value='bounce';$('state-duration').value=.48;$('bounce-strength').value=.16;$('loop').checked=false;$('code-view').hidden=true;document.querySelector('.icon-stage').hidden=false;$('preview-tab').classList.add('active');$('code-tab').classList.remove('active');syncFields();mode('generate');analyze(false);aiWorkflow?.invalidate();toast('已载入内置演示，参考素材与已保存资产保留。当前候选不是 AI 结果。');}
function showDemo(key,applyDefaults=true){const demo=demoCases[key];state.selected=key;if(applyDefaults){if(demo.fill)state.color=demo.color;else state.color='#252833';state.stroke=2;state.cap=state.join='round';}syncFields();variants=demo.variants.map(([label,d])=>({name:demo.name,label,d,fill:!!demo.fill}));$('candidates').replaceChildren();variants.forEach((v,i)=>{const b=document.createElement('button');b.className='candidate'+(i===0?' active':'');b.innerHTML=iconSVG(v)+`<small>${v.label}</small>`;b.onclick=()=>{currentIcon={...v};document.querySelectorAll('.candidate').forEach(n=>n.classList.remove('active'));b.classList.add('active');renderPreview();};$('candidates').append(b);});currentIcon={...variants[0]};$('prompt').value=demo.name;renderPreview();save();}
function showAICandidates(items,index=0){
 const originals=items.map(icon=>({...validateGeneratedIcon(icon,icon.spec),aiMeta:icon.aiMeta}));
 const checked=originals.map(icon=>candidateForCanvas(icon,state.aiSquare));
 const selected=Number.isInteger(index)&&index>=0&&index<checked.length?index:0;
 state.aiCandidates=originals;state.aiCandidateIndex=selected;state.selected='ai-generated';variants=checked;currentIcon=checked[selected];
 $('candidates').replaceChildren();
 checked.forEach((icon,i)=>{const button=document.createElement('button');button.className='candidate'+(i===selected?' active':'');button.setAttribute('aria-pressed',String(i===selected));button.setAttribute('aria-label',`选择方案 ${i+1}：${icon.name}`);button.innerHTML=generatedSVG(icon);const label=document.createElement('small');label.textContent=`方案 ${i+1} · ${icon.name}`;button.append(label);button.onclick=()=>{currentIcon=icon;state.aiCandidateIndex=i;for(const other of $('candidates').children){other.classList.toggle('active',other===button);other.setAttribute('aria-pressed',String(other===button));}renderPreview();save();};$('candidates').append(button);});
 $('candidate-source').textContent=`AI · ${checked.length} 个结果 · 点击对比，保存所选`;renderPreview();
}
function showCandidates(key='search'){if(key==='ai-generated'){try{return showAICandidates(state.aiCandidates,state.aiCandidateIndex);}catch{state.selected=key='search';}}$('candidate-source').textContent='内置演示 · 非 AI 结果';if(demoCases[key])return showDemo(key,false);const base=icons[key]||icons.search;variants=[{...base,d:base.d,label:'标准轮廓'},{...base,d:base.d,label:'紧凑轮廓'},{...base,d:base.d,label:'舒展轮廓'}].map((item,i)=>{if(i===0)return item;const scale=i===1?.88:1.06;return{...item,d:canonicalD(svgToIcon(`<svg xmlns="${NS}" viewBox="0 0 24 24" fill="none" stroke="black"><path d="${item.d}"/></svg>`)),scale};});
 // Apply a uniform geometric scale to all cubic coordinates, keeping stroke fixed.
 for(const v of variants)if(v.scale){const cubics=resampleIcon(v.d,80).map(p=>({pts:Float64Array.from(p.pts,x=>12+(x-12)*v.scale),closed:p.closed}));v.d=serialize(cubics.map(p=>p.pts),cubics.map(p=>p.closed));}
 $('candidates').replaceChildren();variants.forEach((v,i)=>{const button=document.createElement('button');button.className=`candidate${i===0?' active':''}`;button.innerHTML=svg(v.d)+`<small>${v.label}</small>`;button.onclick=()=>{currentIcon={...v,name:`${base.name} / ${v.label}`};document.querySelectorAll('.candidate').forEach(b=>b.classList.remove('active'));button.classList.add('active');renderPreview();};$('candidates').append(button);});currentIcon={...variants[0]};state.selected=key;renderPreview();}
function choosePrompt(){return aiWorkflow.generate();}
let curve=[];
function bakeCurve(){const physics=new Spring(),preset=SPRING_PRESETS[state.spring];physics.config(preset.k,preset.c);physics.start();const points=[0];for(let i=0;i<1200;i++){if(physics.step(1/240)){points.push(1);break;}points.push(physics.x);}curve=points;}
function curveAt(t){if(t<=0)return 0;if(t>=1)return 1;const x=t*(curve.length-1),i=Math.floor(x);return curve[i]+(curve[i+1]-curve[i])*(x-i);}
function motionD(t){if(!plan)return currentIcon.d;if(t<=0)return iconFor(state.from).d;if(t>=1)return iconFor(state.to).d;interpPolar(plan,curveAt(t),outputs);return serialize(outputs,plan.items.map(p=>p.closed));}
// Preview-only controls. Sample the same paths as playback, keeping the export data intact.
const motionDuration=()=>state.mode==='state'?(state.stateDuration||.48):state.duration;
const seconds=n=>Number(n).toFixed(2)+' s';
// The inspector plots one measured property of each effect. For reverse
// playback, follow the same time transform as stateSVG.
let graphTop=1, graphBottom=0, graphValue=curveAt, graphUnit='%';
const graphY=value=>88-81*(value-graphBottom)/(graphTop-graphBottom);
function drawCurve(){
 const panel=document.querySelector('.curve-panel'),isState=state.mode==='state';
 const slot=isState?$('bounce-field'):$('spring').closest('.field');
 if(panel.previousElementSibling!==slot)slot.after(panel);
 const [label,prop,unit]={
  bounce:['回弹缩放','scale'],scale:['目标缩放','s1'],rotate:['目标旋转','r1','°'],
  fade:['目标不透明度','to'],slide:['目标水平位移','x1',' px'],flip:['横向缩放','sx0'],shake:['目标旋转','r1','°']
 }[state.stateEffect||'bounce']||['目标不透明度','to'];
 graphUnit=isState&&unit?unit:'%';
 graphValue=isState?(t=>stateValues(t)[prop]):curveAt;
 const values=Array.from({length:121},(_,i)=>graphValue(i/120));
 graphBottom=Math.min(...values);graphTop=Math.max(...values);
 if(isState&&prop==='scale'){graphBottom=.7;graphTop=1.22;}
 if(graphTop===graphBottom)graphTop++;
 $('curve-title').textContent=isState?label:'弹簧曲线';
 $('spring-curve').setAttribute('aria-label',$('curve-title').textContent+'随时间变化');
 const path=values.map((v,i)=>(i?'L':'M')+(5+190*i/120).toFixed(2)+' '+graphY(v).toFixed(2)).join(' ');
 $('spring-curve').querySelector('[data-curve]').setAttribute('d',path);
 $('spring-curve').querySelector('[data-fill]').setAttribute('d',path+' L195 88 H5Z');
}
function updateTimeline(){
 const value=Math.round(progress*1000),percent=value/10+'%';
 $('progress').value=value;
 $('progress').style.setProperty('--played',percent);
 $('progress-label').textContent=Math.round(progress*100)+'%';
 $('progress').setAttribute('aria-valuetext',percent);
 $('motion-time').textContent=seconds(progress*motionDuration())+' / '+seconds(motionDuration());
 for(const b of $('motion-frames').children){
  const active=Number(b.dataset.at)===value;
  if(active!==b.classList.contains('current')){
   b.classList.toggle('current',active);
   if(active)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
  }
 }
 const reverse=state.mode==='state'&&playbackReverse;
 const t=reverse?1-progress:progress;
 const metric=graphValue(t),x=5+190*t,y=graphY(metric);
 $('curve-point').setAttribute('cx',x);$('curve-point').setAttribute('cy',y);
 $('curve-guide').setAttribute('x1',x);$('curve-guide').setAttribute('x2',x);$('curve-guide').setAttribute('y1',y);
 $('curve-end').textContent=seconds(motionDuration());
 $('curve-percent').textContent=(graphUnit==='%'?Math.round(metric*100):Number(metric.toFixed(1)))+graphUnit;
}
function seek(t){
 stop();playbackReverse=false;progress=t;
 updateTimeline();renderPreview();
}
function buildTimeline(){
 const strip=$('motion-frames');strip.replaceChildren();
 drawCurve();
 $('strength-label').textContent=Math.round((state.bounceStrength??.16)*100)+'%';
 for(let i=0;i<6;i++){
  const t=i/5,b=document.createElement('button');
  b.type='button';b.dataset.at=String(i*200);
  b.title='跳转至 '+i*20+'%';b.setAttribute('aria-label',b.title);
  b.innerHTML=state.mode==='state'?stateSVG(t,26):svg(motionD(t),26);
  b.firstElementChild.setAttribute('aria-hidden','true');
  const caption=document.createElement('span');caption.textContent=i*20+'%';b.append(caption);
  b.onclick=()=>seek(t);strip.append(b);
 }
 updateTimeline();
}
function buildMotion(){
 stop();playbackReverse=false;renderStateSources();progress=0;
 if(state.mode==='state'){
  plan=null;buildTimeline();renderStatePreview();return;
 }
 try{
  plan=buildPlan(resampleIcon(iconFor(state.from).d,64),resampleIcon(iconFor(state.to).d,64));
  outputs=allocOutputs(plan);bakeCurve();buildTimeline();renderPreview();
 }catch(e){plan=null;$('motion-frames').replaceChildren();toast('无法创建变形：'+e.message);}
}
function stop(){
 cancelAnimationFrame(raf);raf=0;
 $('play').classList.remove('playing');$('play').setAttribute('aria-label','播放');
}
function play(reverse=false){
 if(state.mode!=='state'&&!plan)return toast('请先选择兼容图标。');
 if(raf){stop();return;}
 playbackReverse=reverse;
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){
  progress=reverse?0:1;updateTimeline();renderPreview();toast('已按减少动态效果偏好跳到终点，可拖动进度检查动画。');return;
 }
 const initial=reverse?(progress<=0?1:progress):(progress>=1?0:progress);
 let start=null;
 $('play').classList.add('playing');$('play').setAttribute('aria-label','暂停');
 function tick(time){
  if(start===null)start=time;
  const delta=(time-start)/(motionDuration()*1000);
  progress=Math.max(0,Math.min(1,initial+(reverse?-delta:delta)));
  updateTimeline();renderPreview();
  if(delta<(reverse?initial:1-initial))raf=requestAnimationFrame(tick);
  else{stop();if($('loop').checked)play(!reverse);}
 }
 raf=requestAnimationFrame(tick);
}
function mode(next){$('icon-stage').style.width='';$('icon-stage').style.height='';document.body.dataset.view=next;window.dispatchEvent(new CustomEvent('iconlab:mode',{detail:next}));stop();if(state.mode==='morph')state.morphPair=[state.from,state.to];if(state.mode==='state'&&next!=='state')state.statePair=[state.from,state.to];state.mode=next;$('breadcrumb-name').textContent=state.project;if(next==='state'){if(state.statePair){[state.from,state.to]=state.statePair;}else if(custom.favoriteOff&&custom.favoriteOn){state.from='favoriteOff';state.to='favoriteOn';}}else if(next==='morph'){[state.from,state.to]=state.morphPair||['heart','star'];if(!iconFor(state.from).d||!iconFor(state.to).d){state.from='heart';state.to='star';}}setupOptions();const motion=['morph','state'].includes(next);$('workspace').hidden=next==='assets';$('assets-view').hidden=next!=='assets';document.querySelector('.reference').classList.toggle('state-reference',motion);document.querySelector('.reference .panel-heading h2').textContent=motion?'起止素材':'参考图标';if(!motion)renderReferences();$('generator-controls').hidden=motion;$('motion-controls').hidden=!motion;$('icon-spec').hidden=motion;$('motion-spec').hidden=!motion||next==='state';$('state-spec').hidden=next!=='state';$('bounce-field').hidden=(state.stateEffect||'bounce')!=='bounce';$('icon-stage').setAttribute('role',next==='state'?'button':'img');$('icon-stage').tabIndex=next==='state'?0:-1;$('icon-stage').setAttribute('aria-label',next==='state'?'点击测试状态切换':'图标预览');$('spec-title').textContent=motion?'动效设置':'图标规范';document.querySelectorAll('.nav').forEach(b=>{
    b.classList.toggle('active',b.dataset.mode===next);
    if(b.dataset.mode===next)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  $('page-title').textContent=({generate:'同风格生成',morph:'图标变形',state:'状态动效',assets:'本地项目'})[next];
 $('project-menu').open=false;
 document.querySelector('.top-actions').hidden=next==='assets';
 $('candidate-canvas-label').textContent='动效画布 24 × 24';
 $('canvas-hint').textContent=next==='state'?'点击图标，测试状态切换':motion?'拖动时间轴或点击帧预览':'示例预览';if(motion)buildMotion();if(next==='generate'){showCandidates(state.selected);if(state.promptDraft!==undefined)$('prompt').value=state.promptDraft;aiWorkflow?.update();}if(next==='assets')renderAssets();save();}
function saveAsset(motion=false){const item={id:Date.now(),name:motion?`${iconFor(state.from).name} → ${iconFor(state.to).name}`:currentIcon.name,type:motion?'motion':'icon',d:motion?(iconFor(state.from).d||''):currentIcon.d,stroke:state.stroke,color:moduleColor(),cap:state.cap,join:state.join,fill:!motion&&!!currentIcon.fill};if(motion)Object.assign(item,{from:iconFor(state.from),to:iconFor(state.to),spring:state.spring,duration:state.duration,motionMode:state.mode,stateDuration:state.stateDuration,bounceStrength:state.bounceStrength,stateEffect:state.stateEffect});if(!motion&&currentIcon.aiMeta){try{Object.assign(item,validateGeneratedIcon(currentIcon,currentIcon.spec),{aiMeta:currentIcon.aiMeta});}catch(e){toast('无法保存：'+e.message);return;}}state.assets.push(item);if(!save()){state.assets.pop();return;}$('saved-project-link').hidden=false;toast('已保存到本地项目，仅此浏览器可见；不会自动上传云端。');}
function renderAssets(){const container=$('asset-grid');container.replaceChildren();if(!state.assets.length){const empty=document.createElement('div');empty.className='project-empty';
 const title=document.createElement('h2');title.textContent='暂无本地项目素材';
 const note=document.createElement('p');note.textContent='保存的图标和动效会显示在这里。';
 const start=document.createElement('button');start.className='button';start.textContent='去生成图标';start.onclick=()=>mode('generate');
 empty.append(title,note,start);container.append(empty);return;}state.assets.forEach(item=>{const card=document.createElement('div');card.className='asset-card';card.innerHTML=item.type==='motion'?stateMarkup(item.from):iconSVG(item);const name=document.createElement('strong');name.textContent=item.name;const type=document.createElement('small');type.textContent=item.type==='motion'?'状态动画':'静态 SVG';const actions=document.createElement('div');actions.className='asset-actions';const open=document.createElement('button');open.className='text-button';open.textContent='编辑';open.onclick=()=>{Object.assign(state,{stroke:item.stroke,color:item.color,cap:item.cap,join:item.join});syncFields();if(item.type==='motion'){custom.savedFrom=item.from;custom.savedTo=item.to;state.from='savedFrom';state.to='savedTo';state.spring=item.spring;state.duration=item.duration;state.stateDuration=item.stateDuration||.48;state.bounceStrength=item.bounceStrength||.16;state.stateEffect=item.stateEffect||'bounce';$('state-effect').value=state.stateEffect;state.statePair=['savedFrom','savedTo'];if(item.motionMode==='morph')state.morphPair=['savedFrom','savedTo'];setupOptions();syncFields();mode(item.motionMode||'morph');}else{mode('generate');if(item.aiMeta){showAICandidates([item]);applyAISpec(currentIcon.spec);aiWorkflow.update();}else{currentIcon={name:item.name,d:item.d,fill:item.fill};renderPreview();}save();}};const del=document.createElement('button');del.className='text-button';del.textContent='移除';del.onclick=()=>{state.assets=state.assets.filter(a=>a.id!==item.id);renderAssets();save();};open.addEventListener('click',e=>e.stopPropagation());del.addEventListener('click',e=>e.stopPropagation());const preview=document.createElement('button');preview.className='asset-preview-trigger';preview.setAttribute('aria-label',`${item.type==='motion'?'播放':'查看'} ${item.name}`);const stage=document.createElement('span');stage.className='asset-inline-stage';while(card.firstChild)stage.append(card.firstChild);preview.append(stage);if(item.type==='motion'){attachInlineMotion(preview,stage,item);preview.title='点击图标，正反交替播放';}else{preview.disabled=true;}del.textContent='删除';actions.append(open,del);const more=document.createElement('details');more.className='asset-more';const trigger=document.createElement('summary');trigger.textContent='⋯';trigger.setAttribute('aria-label',`更多操作 ${item.name}`);trigger.title='更多操作';more.append(trigger,actions);more.addEventListener('toggle',()=>{if(more.open)document.querySelectorAll('.asset-more').forEach(other=>{if(other!==more)other.open=false;});});card.append(preview,name,type,more);container.append(card);});}
function assetFrames(item){
 const saved={...state},savedPlan=plan,savedOutputs=outputs,savedCurve=curve;let forward=[],backward=[];
 try{Object.assign(state,item);state.mode=item.motionMode||'morph';
 if(item.type==='motion'){custom.previewFrom=item.from;custom.previewTo=item.to;state.from='previewFrom';state.to='previewTo';
 if(state.mode==='state'){for(let i=0;i<=60;i++){forward.push(stateSVG(i/60,160));backward.push(stateSVG(1-i/60,160,true));}}
 else{plan=buildPlan(resampleIcon(item.from.d,64),resampleIcon(item.to.d,64));outputs=allocOutputs(plan);bakeCurve();for(let i=0;i<=60;i++)forward.push(svg(motionD(i/60),160));backward=[...forward].reverse();}}
 else forward=[iconSVG(item,160)];
 }catch(e){toast('此资产暂时无法预览：'+e.message);return null;}finally{Object.assign(state,saved);plan=savedPlan;outputs=savedOutputs;curve=savedCurve;delete custom.previewFrom;delete custom.previewTo;}
 return {forward,backward};
}
function attachInlineMotion(button,stage,item){let frames=null,reverse=false,running=false,animation=0;button.onclick=()=>{if(running)return;if(!frames)frames=assetFrames(item);if(!frames)return;const sequence=reverse?frames.backward:frames.forward;reverse=!reverse;running=true;button.setAttribute('aria-busy','true');let start;const duration=(item.motionMode==='state'?(item.stateDuration||.48):(item.duration||.8))*1000;function tick(time){if(!button.isConnected){running=false;return;}start??=time;const t=matchMedia('(prefers-reduced-motion: reduce)').matches?1:Math.min(1,(time-start)/duration);stage.innerHTML=sequence[Math.round(t*60)];if(t<1)animation=requestAnimationFrame(tick);else{running=false;button.removeAttribute('aria-busy');}}animation=requestAnimationFrame(tick);};}
function exportFrames(){const fps=60,count=Math.ceil(state.duration*fps),frames=[];for(let f=0;f<=count;f++){const p=curveAt(f/count);interpPolar(plan,p,outputs);frames.push({d:serialize(outputs,plan.items.map(i=>i.closed)),paths:outputs.map((pts,k)=>({v:Array.from({length:pts.length/2},(_,i)=>[+pts[2*i].toFixed(4),+pts[2*i+1].toFixed(4)]),c:plan.items[k].closed}))});}return{frames,fps,count};}
function animatedSVG(){if(state.mode==='state')return stateAnimatedSVG();const{frames,count}=exportFrames();return `<svg xmlns="${NS}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${moduleColor()}" stroke-width="${state.stroke}" stroke-linecap="${state.cap}" stroke-linejoin="${state.join}"><title>${xmlEscape(iconFor(state.from).name+' → '+iconFor(state.to).name)}</title><path d="${frames[0].d}"><animate attributeName="d" values="${frames.map(f=>f.d).join(';')}" keyTimes="${frames.map((_,i)=>(i/count).toFixed(6)).join(';')}" dur="${state.duration}s" fill="freeze" calcMode="linear" repeatCount="${$('loop').checked?'indefinite':'1'}"/></path></svg>`;}
function lottieJSON(){if(state.mode==='state')return stateLottieJSON();const{frames,fps,count}=exportFrames();const rgb=moduleColor().match(/[\da-f]{2}/gi).map(v=>parseInt(v,16)/255);const shapes=plan.items.map((_,k)=>({ty:'sh',nm:`Path ${k+1}`,ks:{a:1,k:frames.map((frame,t)=>{const p=frame.paths[k];return{t,s:[{...p,i:p.v.map(()=>[0,0]),o:p.v.map(()=>[0,0])}],h:1};})}}));return JSON.stringify({v:'5.12.2',fr:fps,ip:0,op:count+1,w:24,h:24,nm:`${iconFor(state.from).name} to ${iconFor(state.to).name}`,ddd:0,assets:[],layers:[{ddd:0,ind:1,ty:4,nm:'Icon',sr:1,ks:{o:{a:0,k:100},r:{a:0,k:0},p:{a:0,k:[0,0,0]},a:{a:0,k:[0,0,0]},s:{a:0,k:[100,100,100]}},ao:0,shapes:[...shapes,{ty:'st',nm:'Stroke',c:{a:0,k:[...rgb,1]},o:{a:0,k:100},w:{a:0,k:state.stroke},lc:{butt:1,round:2,square:3}[state.cap],lj:{miter:1,round:2,bevel:3}[state.join],ml:4}],ip:0,op:count+1,st:0,bm:0}]},null,2);}
function openExport(){const motion=['state','morph'].includes(state.mode);$('export-description').textContent=motion?'下载当前帧，或导出完整矢量动画。':'下载当前候选图标，保留矢量与规范。';document.querySelectorAll('[name=format]').forEach(el=>{if(['animated-svg','lottie'].includes(el.value))el.disabled=!motion;});document.querySelector('[name=format][value=gif]').disabled=!motion;document.querySelector('[name=format][value=png]').disabled=false;document.querySelector('[name=format][value=svg]').checked=true;$('export-size').value=state.exportSize||128;$('export-note').textContent='静态 SVG 可直接用于设计工具和网页。';$('export-dialog').showModal();}

function stateValues(t){
 const ease=u=>{u=Math.max(0,Math.min(1,u));return u*u*(3-2*u);};
 const strength=state.bounceStrength??.16,keys=[[0,1],[.18,1-strength],[.28,1-strength],[.53,1+strength*.72],[.76,1-strength*.18],[1,1]];let scale=1;
 for(let i=1;i<keys.length;i++)if(t<=keys[i][0]){const a=keys[i-1],b=keys[i],e=ease((t-a[0])/(b[0]-a[0]));scale=a[1]+(b[1]-a[1])*e;break;}
 const effect=state.stateEffect||'bounce',mix=effect==='bounce'?ease((t-.22)/.10):ease(t),out=ease(t/.5),incoming=ease((t-.5)/.5);
 const v={scale:effect==='bounce'?scale:1,from:1-mix,to:mix,s0:1,s1:1,r0:0,r1:0,x0:0,x1:0,sx0:1,sx1:1};
 if(effect==='scale'){const blend=ease((t-.25)/.5);v.from=1-blend;v.to=blend;v.s0=1-.5*ease(t/.75);v.s1=.5+.5*ease((t-.25)/.75);}
 if(effect==='rotate'){v.from=1-out;v.to=incoming;v.r0=90*out;v.r1=-90*(1-incoming);v.s0=1-.2*out;v.s1=.8+.2*incoming;}
 if(effect==='flip'){v.from=t<.5?1:0;v.to=t>=.5?1:0;v.sx0=Math.cos(Math.PI*ease(t));v.sx1=-v.sx0;v.s0=v.s1=1;}
 if(effect==='shake'){const blend=ease(t/.28),u=Math.max(0,(t-.28)/.72);v.from=1-blend;v.to=blend;v.r1=10*Math.cos(u*Math.PI*6)*(1-u)*(1-u);}
 if(effect==='slide'){v.x0=-6*mix;v.x1=6*(1-mix);}
 return v;
}
function stateMarkup(icon){return icon.bitmap?`<svg xmlns="${NS}" width="24" height="24" viewBox="0 0 24 24"><image href="${icon.bitmap}" width="24" height="24" preserveAspectRatio="xMidYMid meet"/></svg>`:icon.markup||svg(icon.d,24);}
function stateSVG(t,size=106,reverse=false){const v=stateValues(reverse?1-t:t);const group=(icon,alpha,scale,angle,x,sx)=>`<g opacity="${alpha.toFixed(6)}" transform="translate(12 12) translate(${x.toFixed(6)} 0) rotate(${angle.toFixed(6)}) scale(${(v.scale*scale*sx).toFixed(6)} ${(v.scale*scale).toFixed(6)}) translate(-12 -12)">${stateMarkup(icon)}</g>`;return `<svg xmlns="${NS}" width="${size}" height="${size}" viewBox="0 0 24 24">${group(iconFor(reverse?state.to:state.from),v.from,v.s0,v.r0,v.x0,v.sx0)}${group(iconFor(reverse?state.from:state.to),v.to,v.s1,v.r1,v.x1,v.sx1)}</svg>`;}
function renderStatePreview(){const markup=stateSVG(progress,106,playbackReverse);$('icon-stage').innerHTML=markup;$('code-view').textContent=stateSVG(progress,24,playbackReverse).replace(/></g,'>\n<');$('actual-previews').innerHTML=[16,24,32].map(n=>stateSVG(progress,n,playbackReverse)).join('');$('preview-label').textContent=`${iconFor(state.from).name} → ${iconFor(state.to).name}`;}
function stateAnimatedSVG(){const count=Math.ceil((state.stateDuration||.48)*60),times=Array.from({length:count+1},(_,i)=>(i/count).toFixed(6)),values=times.map(t=>stateValues(+t)),repeat=$('loop').checked?'indefinite':'1',dur=state.stateDuration||.48;
 const animate=(attr,list)=>`<animate attributeName="${attr}" values="${list.join(';')}" keyTimes="${times.join(';')}" dur="${dur}s" fill="freeze" repeatCount="${repeat}"/>`;
 const transform=(type,list)=>`<animateTransform attributeName="transform" type="${type}" values="${list.join(';')}" keyTimes="${times.join(';')}" dur="${dur}s" fill="freeze" repeatCount="${repeat}"/>`;
 const layer=(key,index)=>`<g transform="translate(12 12)"><g transform="translate(${values[0]['x'+index]} 0)">${transform('translate',values.map(v=>v['x'+index].toFixed(6)+' 0'))}<g transform="rotate(${values[0]['r'+index]})">${transform('rotate',values.map(v=>v['r'+index].toFixed(6)))}<g transform="scale(${values[0].scale*values[0]['s'+index]})">${transform('scale',values.map(v=>(v.scale*v['s'+index]*v['sx'+index]).toFixed(6)+' '+(v.scale*v['s'+index]).toFixed(6)))}<g transform="translate(-12 -12)" opacity="${index?0:1}">${stateMarkup(iconFor(key))}${animate('opacity',values.map(v=>(index?v.to:v.from).toFixed(6)))}</g></g></g></g></g>`;
 return `<svg xmlns="${NS}" width="32" height="32" viewBox="0 0 24 24">${layer(state.from,0)}${layer(state.to,1)}</svg>`;
}
function stateLottieJSON(){for(const key of [state.from,state.to]){const markup=iconFor(key).markup||'';if(/<(?:linearGradient|radialGradient|mask|clipPath)\b/.test(markup))throw Error('此素材含渐变、蒙版或裁剪，请使用 GIF、PNG 或 SVG 导出。');}const fps=60,count=Math.ceil((state.stateDuration||.48)*fps),frameValues=Array.from({length:count+1},(_,i)=>stateValues(i/count));
 const animated=(values)=>({a:1,k:values.map((value,t)=>({t,s:value,h:1}))});
 const rgb=value=>{const hex=value==='black'?'#000000':value==='white'?'#ffffff':value;const match=/^#([\da-f]{6}|[\da-f]{3})$/i.exec(hex);if(!match)throw Error('Lottie 当前支持十六进制、black、white 颜色。');const h=match[1].length===3?[...match[1]].map(c=>c+c).join(''):match[1];return h.match(/../g).map(c=>parseInt(c,16)/255);};
 const assets=[];const layers=[state.from,state.to].map((key,layerIndex)=>{const icon=iconFor(key);if(icon.bitmap){const fit=24/Math.max(icon.width,icon.height),assetId=`image-${layerIndex}`;assets.push({id:assetId,w:icon.width,h:icon.height,p:icon.bitmap,u:'',e:1});return{ddd:0,ind:layerIndex+1,ty:2,refId:assetId,nm:icon.name,sr:1,ks:{o:animated(frameValues.map(v=>[100*(layerIndex?v.to:v.from)])),r:animated(frameValues.map(v=>[v['r'+layerIndex]])),p:animated(frameValues.map(v=>[12+v['x'+layerIndex],12,0])),a:{a:0,k:[icon.width/2,icon.height/2,0]},s:animated(frameValues.map(v=>[100*fit*v.scale*v['s'+layerIndex]*v['sx'+layerIndex],100*fit*v.scale*v['s'+layerIndex],100]))},ip:0,op:count+1,st:0,bm:0};}const doc=new DOMParser().parseFromString(stateMarkup(icon),'image/svg+xml'),root=doc.documentElement,vb=root.getAttribute('viewBox').split(/[\s,]+/).map(Number),factor=24/Math.max(vb[2],vb[3]),dx=(24-vb[2]*factor)/2-vb[0]*factor,dy=(24-vb[3]*factor)/2-vb[1]*factor;const groups=[];
  for(const el of root.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')){const attrs=Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]));const paths=iconToCubics([[el.localName,attrs]]);const shapes=paths.map(path=>{const points=Array.from(path.pts),total=(points.length/2-1)/3;let v=[],ins=[],outs=[];for(let j=0;j<=total;j++){const k=j*6,x=points[k],y=points[k+1];v.push([x*factor+dx,y*factor+dy]);ins.push(j?[ (points[k-2]-x)*factor,(points[k-1]-y)*factor]:[0,0]);outs.push(j<total?[(points[k+2]-x)*factor,(points[k+3]-y)*factor]:[0,0]);}if(path.closed&&Math.hypot(v[0][0]-v.at(-1)[0],v[0][1]-v.at(-1)[1])<.001){ins[0]=ins.pop();v.pop();outs.pop();}return{ty:'sh',ks:{a:0,k:{v,i:ins,o:outs,c:path.closed}},nm:'Original SVG path'};});
   const fill=el.getAttribute('fill')||root.getAttribute('fill')||'black',stroke=el.getAttribute('stroke')||root.getAttribute('stroke')||'none',opacity=+(el.getAttribute('opacity')||1)*100;
   if(fill!=='none')shapes.push({ty:'fl',c:{a:0,k:[...rgb(fill),1]},o:{a:0,k:+(el.getAttribute('fill-opacity')||1)*100},r:el.getAttribute('fill-rule')==='evenodd'?2:1});
   if(stroke!=='none')shapes.push({ty:'st',c:{a:0,k:[...rgb(stroke),1]},o:{a:0,k:+(el.getAttribute('stroke-opacity')||1)*100},w:{a:0,k:+(el.getAttribute('stroke-width')||2)*factor},lc:{butt:1,round:2,square:3}[el.getAttribute('stroke-linecap')||'butt'],lj:{miter:1,round:2,bevel:3}[el.getAttribute('stroke-linejoin')||'miter']});
   shapes.push({ty:'tr',p:{a:0,k:[0,0]},a:{a:0,k:[0,0]},s:{a:0,k:[100,100]},r:{a:0,k:0},o:{a:0,k:opacity}});groups.push({ty:'gr',it:shapes,nm:el.localName});
  }
  return{ddd:0,ind:layerIndex+1,ty:4,nm:icon.name,sr:1,ks:{o:animated(frameValues.map(v=>[100*(layerIndex?v.to:v.from)])),r:animated(frameValues.map(v=>[v['r'+layerIndex]])),p:animated(frameValues.map(v=>[12+v['x'+layerIndex],12,0])),a:{a:0,k:[12,12,0]},s:animated(frameValues.map(v=>[100*v.scale*v['s'+layerIndex]*v['sx'+layerIndex],100*v.scale*v['s'+layerIndex],100]))},shapes:groups,ip:0,op:count+1,st:0,bm:0};
 });return JSON.stringify({v:'5.12.2',fr:fps,ip:0,op:count+1,w:24,h:24,nm:'State transition',ddd:0,assets,layers:layers.reverse()},null,2);
}
async function loadFavoriteSamples(){try{for(const[key,url,name]of [['favoriteOff','samples/favorite-off.svg','未收藏'],['favoriteOn','samples/favorite-on.svg','已收藏']]){const response=await fetch(url);if(!response.ok)throw Error('样本无法加载');const parsed=sanitize(await response.text());custom[key]={name,markup:parsed.markup,d:parsed.d};}setupOptions();if(state.mode==='state'&&!state.statePair){state.from='favoriteOff';state.to='favoriteOn';setupOptions();buildMotion();}save();}catch(e){toast('收藏样本加载失败，可手动上传 SVG。');}}


function renderStateSources(){
 const formats=state.mode==='state'?'SVG / PNG':'线性 SVG';
 for(const[side,title]of [['from','起始'],['to','目标']]){
  const icon=iconFor(state[side]),card=document.createElement('button');
  card.type='button';card.className='state-source';card.dataset.side=side;
  card.setAttribute('aria-label',`${title}图标：${icon.name}，点击上传或替换 ${formats}`);
  card.innerHTML=state.mode==='morph'&&icon.d?svg(icon.d,24):stateMarkup(icon);
  const label=document.createElement('span');label.className='sr-only';label.textContent=icon.name;
  const action=document.createElement('span');action.className='state-source-action';action.textContent='＋ 上传 / 替换';
  card.title='点击或拖入 '+formats;
  card.append(label,action);
  card.onclick=()=>$(`${side}-input`).click();
  card.ondragover=e=>{e.preventDefault();e.stopPropagation();card.classList.add('drag');if(e.dataTransfer)e.dataTransfer.dropEffect='copy';};
  card.ondragleave=e=>{if(!card.contains(e.relatedTarget))card.classList.remove('drag');};
  card.ondrop=e=>{e.preventDefault();e.stopPropagation();card.classList.remove('drag');upload(Array.from(e.dataTransfer?.files||[]).slice(0,1),side);};
  $(side+'-slot').replaceChildren(card);
 }
 $('reference-count').textContent=formats;
 for(const side of ['from','to']){
   const input=$(side+'-input');
   input.accept=state.mode==='state'?'.svg,.png,image/svg+xml,image/png':'.svg,image/svg+xml';
 }
}
function loadImage(url){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('图片无法读取。'));image.src=url;});}
const imageCache=new Map();
async function rasterFrame(t,side,background,reverse=false){const canvas=document.createElement('canvas');const dims=state.mode==='generate'&&currentIcon.aiMeta?canvasDimensions(currentIcon.spec.canvas):{width:24,height:24};const scale=side/Math.max(dims.width,dims.height);canvas.width=Math.max(1,Math.round(dims.width*scale));canvas.height=Math.max(1,Math.round(dims.height*scale));const context=canvas.getContext('2d');if(background==='white'){context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);}
 if(state.mode==='state'){const v=stateValues(reverse?1-t:t);for(const[key,alpha,scale,angle,x,sx]of [[reverse?state.to:state.from,v.from,v.s0,v.r0,v.x0,v.sx0],[reverse?state.from:state.to,v.to,v.s1,v.r1,v.x1,v.sx1]]){if(alpha<=0)continue;const icon=iconFor(key),url=icon.bitmap||'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(stateMarkup(icon));if(!imageCache.has(url))imageCache.set(url,loadImage(url));const img=await imageCache.get(url);const fit=side/Math.max(img.naturalWidth,img.naturalHeight);context.save();context.globalAlpha=alpha;context.translate(side/2+x*side/24,side/2);context.rotate(angle*Math.PI/180);context.scale(v.scale*scale*sx,v.scale*scale);context.drawImage(img,-img.naturalWidth*fit/2,-img.naturalHeight*fit/2,img.naturalWidth*fit,img.naturalHeight*fit);context.restore();}}
 else{const markup=state.mode==='morph'?svg(motionD(t),side):iconSVG(currentIcon,side);const img=await loadImage('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup));context.drawImage(img,0,0,canvas.width,canvas.height);}return canvas;
}
async function downloadPNG(){const side=+$('export-size').value,canvas=await rasterFrame(progress,side,$('export-background').value,playbackReverse);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));download(blob,'image/png','iconflow-frame.png');}
async function downloadGIF(){const side=+$('export-size').value,fps=25,duration=state.mode==='state'?(state.stateDuration||.48):state.duration,count=Math.max(5,Math.ceil(duration*fps)),background=$('export-background').value,gif=GIFEncoder();
 const returning=$('loop').checked;const times=Array.from({length:count+1},(_,i)=>i/count);if(returning)times.push(...Array.from({length:count},(_,i)=>1-(i+1)/count));
 for(let f=0;f<times.length;f++){const canvas=await rasterFrame(times[f],side,background),rgba=canvas.getContext('2d').getImageData(0,0,side,side).data,palette=quantize(rgba,256,{format:'rgba4444',oneBitAlpha:true}),indexed=applyPalette(rgba,palette,'rgba4444'),transparentIndex=palette.findIndex(c=>c[3]===0);gif.writeFrame(indexed,side,side,{palette,delay:f===times.length-1?500:40,repeat:0,dispose:2,transparent:transparentIndex>=0,transparentIndex:Math.max(0,transparentIndex)});$('download').textContent=`正在导出 ${Math.round((f+1)/times.length*100)}%`;await new Promise(resolve=>requestAnimationFrame(resolve));}gif.finish();download(gif.bytes(),'image/gif','iconflow-motion.gif');}

document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>{mode(b.dataset.mode);window.scrollTo?.(0,0);});$('theme-toggle').onclick=()=>{state.theme=state.theme==='dark'?'light':'dark';theme();save();};$('project-edit').onclick=()=>{const name=prompt('项目名称',state.project);if(name?.trim()){state.project=name.trim().slice(0,40);syncFields();save();}};
$('export-size').onchange=e=>{state.exportSize=+e.target.value;save();};
$('reference-input').onchange=e=>{upload(e.target.files);e.target.value='';};for(const side of ['from','to'])$(`${side}-input`).onchange=e=>{upload(e.target.files,side);e.target.value='';};const drop=$('reference-drop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag');};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');upload(e.dataTransfer.files);};
for(const[id,key]of [['stroke','stroke'],['color','color'],['linecap','cap'],['linejoin','join']])$(id).oninput=e=>{if(key==='stroke'){const n=+e.target.value;if(!Number.isFinite(n)||n<.5||n>Number($('stroke').max))return;state[key]=n;}else state[key]=e.target.value;renderPreview();document.querySelectorAll('.candidate').forEach((b,i)=>{const existing=b.querySelector('svg');if(existing&&variants[i])existing.outerHTML=iconSVG(variants[i]);});save();};$('stroke-lock').onclick=()=>{state.locked=!state.locked;syncFields();save();toast(state.locked?'目标描边已锁定。':'已解锁目标描边。');};$('grid-toggle').onchange=e=>$('canvas').classList.toggle('no-grid',!e.target.checked);$('canvas-bg').onclick=()=>{previewDark=!previewDark;$('canvas').classList.toggle('alt-bg',previewDark);};
$('preview-tab').onclick=()=>{$('code-view').hidden=true;document.querySelector('.icon-stage').hidden=false;$('preview-tab').classList.add('active');$('code-tab').classList.remove('active');};$('code-tab').onclick=()=>{$('code-view').hidden=false;document.querySelector('.icon-stage').hidden=true;$('code-tab').classList.add('active');$('preview-tab').classList.remove('active');};$('generate').onclick=choosePrompt;$('prompt').onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();choosePrompt();}};document.querySelectorAll('[data-demo]').forEach(b=>b.onclick=()=>{state.promptDraft=demoCases[b.dataset.demo].name;showDemo(b.dataset.demo);$('candidate-source').textContent='内置演示 · 非 AI 结果';aiWorkflow.invalidate('demo');});$('save-asset').onclick=()=>saveAsset();$('save-motion').onclick=()=>saveAsset(true);
$('from-select').onchange=e=>{state.from=e.target.value;if(state.mode==='state')state.statePair=[state.from,state.to];buildMotion();save();};$('to-select').onchange=e=>{state.to=e.target.value;if(state.mode==='state')state.statePair=[state.from,state.to];buildMotion();save();};$('swap').onclick=()=>{[state.from,state.to]=[state.to,state.from];setupOptions();buildMotion();save();};$('progress').oninput=e=>seek(+e.target.value/1000);$('play').onclick=()=>play(progress>=.5);$('spring').onchange=e=>{state.spring=e.target.value;buildMotion();save();};$('duration').onchange=e=>{const n=+e.target.value;if(n>=.2&&n<=4){state.duration=n;updateTimeline();save();}else{e.target.value=state.duration;toast('时长应为 0.2–4 秒。');}};
$('icon-stage').onclick=()=>{if(state.mode==='state'&&!raf)play(progress>=.5);};$('icon-stage').onkeydown=e=>{if(state.mode==='state'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(!raf)play(progress>=.5);}};
$('state-effect').value=state.stateEffect||'bounce';$('state-effect').onchange=e=>{state.stateEffect=e.target.value;$('bounce-field').hidden=state.stateEffect!=='bounce';buildMotion();save();};$('state-duration').value=state.stateDuration||.48;$('bounce-strength').value=state.bounceStrength??.16;
$('state-duration').onchange=e=>{const n=+e.target.value;if(n>=.2&&n<=2){state.stateDuration=n;updateTimeline();save();}else e.target.value=state.stateDuration||.48;};$('bounce-strength').oninput=e=>{state.bounceStrength=+e.target.value;buildTimeline();renderStatePreview();save();};function loadStateCase(kind){stop();const original=(key,color)=>`<svg xmlns="${NS}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key].d}"/></svg>`;
if(kind==='theme'){custom.demoSun={name:'日间模式',markup:original('sun','#3B3D3F')};custom.demoMoon={name:'夜间模式',markup:original('moon','#3B3D3F')};state.from='demoSun';state.to='demoMoon';state.stateEffect='rotate';state.stateDuration=.45;}
else if(kind==='error'){custom.demoSubmit={name:'待提交',markup:original('upload','#3B3D3F')};custom.demoError={name:'操作失败',markup:original('warning','#E24B4B')};state.from='demoSubmit';state.to='demoError';state.stateEffect='shake';state.stateDuration=.6;}
else{if(!custom.favoriteOff||!custom.favoriteOn)return toast('收藏样本正在加载，请稍后重试。');state.from='favoriteOff';state.to='favoriteOn';state.stateEffect='bounce';state.stateDuration=.48;}
state.statePair=[state.from,state.to];$('state-effect').value=state.stateEffect;$('state-duration').value=state.stateDuration;$('bounce-field').hidden=state.stateEffect!=='bounce';setupOptions();buildMotion();save();}
$('favorite-example').onclick=()=>loadStateCase('favorite');$('theme-example').onclick=()=>loadStateCase('theme');
$('save-state-motion').onclick=()=>{state.statePair=[state.from,state.to];saveAsset(true);};
$('export-open').onclick=openExport;$('export-close').onclick=()=>$('export-dialog').close();$('export-dialog').onclick=e=>{if(e.target===$('export-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}};
document.querySelectorAll('[name=format]').forEach(el=>el.onchange=()=>{$('export-note').textContent={png:'下载当前帧；尺寸与背景使用下方所选设置。',gif:'GIF 可直接查看动图；透明背景为二值透明，半透明边缘建议使用白色背景。',svg:'下载当前预览帧。静态 SVG 可直接用于设计工具和网页。','animated-svg':'使用声明式路径动画；打开 SVG 可自动播放。点击触发需要开发者另外绑定。',lottie:'使用 60fps 折线路径关键帧。请在目标播放器验证；点击与循环由宿主控制。'}[el.value];});
$('download').onclick=async()=>{const button=$('download');button.disabled=true;try{const format=Array.from(document.querySelectorAll('[name=format]')).find(input=>input.checked)?.value;if(format==='svg')download(state.mode==='state'?stateSVG(progress,24,playbackReverse):(state.mode==='morph'?svg(motionD(progress)):iconSVG(currentIcon)),'image/svg+xml','iconflow-icon.svg');else if(format==='animated-svg')download(animatedSVG(),'image/svg+xml','iconflow-motion.svg');else if(format==='lottie')download(lottieJSON(),'application/json','iconflow-lottie.json');else if(format==='gif')await downloadGIF();else await downloadPNG();toast('文件已下载。');}catch(e){toast(`导出失败：${e.message}`);}finally{button.disabled=false;button.textContent='下载文件';}};
$('demo-start').onclick=startDemo;
// Keep secondary actions reachable with a keyboard and dismiss menus on outside clicks.
const openMenus=()=>document.querySelectorAll('.tool-menu[open],.asset-more[open]');
document.addEventListener('click',event=>{
 for(const menu of openMenus()){
   if(!menu.contains(event.target)||event.target.closest('button'))menu.open=false;
 }
});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||document.querySelector('dialog[open]'))return;
 for(const menu of openMenus()){menu.open=false;menu.querySelector('summary').focus();}
});
document.querySelector('.brand').onclick=event=>{event.preventDefault();$('catalog-nav')?.click();window.scrollTo?.(0,0);};

let pendingProject=null;
$('local-backup').onclick=()=>$('backup').click();
$('saved-project-link').onclick=()=>{mode('assets');$('saved-project-link').hidden=true;};
$('local-library-link').onclick=()=>$('catalog-import-legacy').click();
$('project-restore-open').onclick=()=>$('project-restore-file').click();
$('project-restore-file').onchange=async event=>{
 const file=event.target.files[0];event.target.value='';if(!file)return;
 try{if(file.size>15*1024*1024)throw Error('项目备份最大为 15MB。');pendingProject=parseProjectBackup(await file.text());$('project-restore-error').textContent='';$('project-restore-summary').textContent=`${pendingProject.state.project||'本地项目'}：${pendingProject.state.assets.length} 个图标或动画，${pendingProject.state.references.length} 个参考。将替换此浏览器的本地项目，原项目可通过“撤销上次恢复”找回；不会上传或修改云端资产。`;$('project-restore-dialog').showModal();}catch(e){pendingProject=null;toast(e.message);}
};
$('project-restore-cancel').onclick=()=>{pendingProject=null;$('project-restore-dialog').close();};
$('project-restore-confirm').onclick=()=>{if(!pendingProject)return;try{restoreProject(localStorage,pendingProject);window.location.reload();}catch(e){$('project-restore-error').textContent='恢复未完成，当前项目保留。可能是本地空间不足，请先备份。';}};
$('project-restore-undo').hidden=localStorage.getItem(UNDO_KEY)===null;
$('project-restore-undo').onclick=()=>{try{undoProjectRestore(localStorage);window.location.reload();}catch(e){toast(e.message);}};
$('backup').onclick=()=>{download(JSON.stringify({version:1,state,custom},null,2),'application/json','iconflow-project.json');toast('本地项目备份已下载，可在另一台电脑通过“恢复项目”导入。');};
for(const ref of state.references){try{const original=ref.original||ref.markup;Object.assign(ref,sanitize(ref.markup),{original});}catch{state.references=state.references.filter(r=>r!==ref);}}
// Only known static icons survive reload; saved animations retain their custom endpoints.
if(!state.morphDefaultVersion){state.morphPair=['heart','star'];state.morphDefaultVersion=1;if(state.mode==='morph')[state.from,state.to]=state.morphPair;}
if(state.mode==='library')localStorage.setItem('iconlab.lastView','catalog');
function applyAISpec(spec){const safe=normalizeSpec(spec);Object.assign(state,{aiCanvas:targetCanvas(safe.canvas,state.aiSquare),aiRenderMode:safe.renderMode??'outline',stroke:safe.renderMode==='filled'?(state.stroke>=.5?state.stroke:2):safe.stroke,color:safe.color,cap:safe.cap,join:safe.join,aiPadding:safe.padding,aiStyleNotes:safe.styleNotes});syncCanvasFields();$('ai-padding').value=safe.padding;$('ai-style-notes').value=safe.styleNotes;syncFields();renderPreview();}
// Older drafts have no aspect preference. Match their first square target
// to the active rectangular candidate, without touching saved assets.
if(state.aiSquare===undefined&&state.selected==='ai-generated'){
 const draft=state.aiCandidates?.[state.aiCandidateIndex]?.spec?.canvas;
 try{if(draft&&typeof normalizeCanvas(draft)!=='number')state.aiCanvas=targetCanvas(draft,true);}catch{}
}
state.aiSquare=state.aiSquare!==false;
if(state.aiCanvas!==undefined)state.aiCanvas=targetCanvas(state.aiCanvas,state.aiSquare);
$('square-canvas').onchange=()=>{
 state.aiSquare=$('square-canvas').checked;
 const source=state.selected==='ai-generated'&&state.aiCandidates?.[state.aiCandidateIndex];
 if(source&&typeof normalizeCanvas(source.spec.canvas)!=='number'){
  showAICandidates(state.aiCandidates,state.aiCandidateIndex);
  state.aiCanvas=currentIcon.spec.canvas;
 }else if(state.aiCanvas!==undefined)state.aiCanvas=targetCanvas(state.aiCanvas,state.aiSquare);
 syncCanvasFields();
 $('ai-canvas-width').dispatchEvent(new Event('input'));
};
syncCanvasFields();$('ai-canvas-reference').onclick=useReferenceCanvas;document.querySelectorAll('[data-canvas-size]').forEach(button=>button.onclick=()=>{state.aiCanvas=+button.dataset.canvasSize;syncCanvasFields();$('ai-canvas-width').dispatchEvent(new Event('input'));});$('ai-padding').value=state.aiPadding??1;$('ai-style-notes').value=state.aiStyleNotes||'';
$('ai-render-mode').addEventListener('input',()=>{state.aiRenderMode=$('ai-render-mode').value;adaptIconSpec();save();});
aiWorkflow=createAIWorkflow({state,getSpec:()=>({...($('ai-render-mode').value==='filled'?{renderMode:'filled'}:{}),canvas:targetCanvas({width:+$('ai-canvas-width').value,height:state.aiSquare?+$('ai-canvas-width').value:+$('ai-canvas-height').value},state.aiSquare),stroke:$('stroke').value===''?NaN:+$('stroke').value,color:state.color,cap:state.cap,join:state.join,padding:$('ai-padding').value===''?NaN:+$('ai-padding').value,styleNotes:$('ai-style-notes').value}),applySpec:applyAISpec,setCandidates:showAICandidates,persist:save,getMode:()=>state.mode});
if(!icons[state.from]&&!custom[state.from])state.from='menu';if(!icons[state.to]&&!custom[state.to])state.to='close';$('figma-help-open').onclick=()=>$('figma-help-dialog').showModal();$('figma-help-close').onclick=()=>$('figma-help-dialog').close();theme();seedReferences();syncFields();renderReferences();analyze(false);setupOptions();showCandidates(state.selected);$('prompt').value=state.promptDraft??(state.selected==='ai-generated'?currentIcon.aiMeta.prompt:'');mode(['generate','morph','state','assets'].includes(state.mode)?state.mode:'generate');
loadFavoriteSamples();
window.iconflow={sanitize,state,buildMotion,exportFrames,animatedSVG,lottieJSON,stop,
 staticAssets:()=>state.assets.filter(a=>a.type!=='motion').map(a=>({name:a.name,svg:iconSVG(a)})),
 demoAssets:()=>Object.entries(icons).map(([key,item])=>({key,name:item.name,svg:`<svg xmlns="${NS}" viewBox="0 0 24 24" fill="none" stroke="#30343b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${item.d}"/></svg>`})),
 useCatalogSVG:async(markup,name,target='from')=>{state.statePair=[state.from,state.to];mode('state');await upload([new File([markup],name+'.svg',{type:'image/svg+xml'})],target);}
};
import('./asset-library.js?v=20261216-square-1').catch(e=>{console.error(e);toast('资产库加载失败，请刷新页面。原动效工作台仍可使用。');});
