import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {Window} from 'happy-dom';
import {validateGeneratedIcon} from '../ai-core.js';
import {candidateForCanvas} from '../ai-workflow.js';

const html=(await fs.readFile(new URL('../index.html',import.meta.url),'utf8'))
  .replace(/<!doctype html>/i,'').replace(/<html[^>]*>|<\/html>/g,'');
const pathTokens=d=>d.match(/[MLCQZ]|-?\d+(?:\.\d+)?/g).map(v=>isNaN(+v)?v:+v);
const wait=async ready=>{
  for(let i=0;i<200;i++){
    if(ready())return;
    await new Promise(resolve=>setTimeout(resolve,5));
  }
  assert.fail('Page did not finish initialization');
};
let catalogLoaded=false;

function legacyProject(width,height){
  const canvas={width,height},spec={canvas,stroke:2,color:'#252833',cap:'round',join:'round',padding:2,styleNotes:''};
  const aiMeta={prompt:'折线',model:'mock',generatedAt:'2026-10-31T00:00:00Z',references:[],spec};
  const aiCandidates=[
    {name:'横线',d:`M4 6 L${width-4} 6`},
    {name:'折线',d:`M4 4 L${width-4} 10 L8 ${height-4}`},
    {name:'竖线',d:`M8 4 L8 ${height-4}`}
  ].map(icon=>({...validateGeneratedIcon(icon,spec),aiMeta}));
  return {version:1,custom:{},state:{
    mode:'generate',selected:'ai-generated',aiCandidates,aiCandidateIndex:1,aiCanvas:width>height?24:canvas,
    assets:[{id:1,type:'icon',...aiCandidates[1]}]
  }};
}

for(const [width,height,expected] of [
  [48,32,'M4 12 L44 18 L8 36'],
  [32,48,'M12 4 L36 10 L16 44']
]){
  test(`legacy ${width}×${height} AI candidate is centered once, saved square and restored without model calls`,async()=>{
    const w=new Window({url:'http://localhost/',settings:{
      disableJavaScriptFileLoading:true,disableJavaScriptEvaluation:true,disableCSSFileLoading:true
    }});
    const d=w.document,$=id=>d.getElementById(id);
    for(const name of ['window','document','navigator','localStorage','sessionStorage','DOMParser','XMLSerializer','CustomEvent','FormData','File','Event']){
      Object.defineProperty(globalThis,name,{value:name==='window'?w:w[name],configurable:true,writable:true});
    }
    for(const name of ['matchMedia','requestAnimationFrame','cancelAnimationFrame'])globalThis[name]=w[name].bind(w);
    const unexpected=[];
    globalThis.fetch=async url=>{
      if(!String(url).startsWith('samples/')){
        unexpected.push(String(url));
        throw Error('Only local sample icons are expected');
      }
      return new Response(readFileSync(new URL('../'+url,import.meta.url)));
    };
    const original=legacyProject(width,height);
    w.localStorage.setItem('iconflow-v1',JSON.stringify(original));
    w.localStorage.setItem('iconlab.lastView','workbench');
    const saved=()=>JSON.parse(w.localStorage.getItem('iconflow-v1')).state.assets;
    const mount=async pass=>{
      d.documentElement.innerHTML=html;
      await import(`../app.js?legacy=${width}-${pass}`);
      // Let the mocked sample responses settle. The catalog module loads only once per process.
      await new Promise(resolve=>setImmediate(resolve));
      if(!catalogLoaded){
        await wait(()=>d.querySelector('.catalog-card'));
        catalogLoaded=true;
      }
      d.querySelector('[data-mode=generate]').click();
    };
    const checkSquare=()=>{
      const code=new w.DOMParser().parseFromString($('code-view').textContent,'image/svg+xml').documentElement;
      assert.equal(code.getAttribute('width'),'48');
      assert.equal(code.getAttribute('height'),'48');
      const previews=d.querySelectorAll('#icon-stage svg, #actual-previews svg');
      assert.ok(d.querySelector('#icon-stage svg')&&d.querySelector('#actual-previews svg'));
      for(const svg of [code,...previews]){
        assert.equal(svg.getAttribute('viewBox'),'0 0 48 48');
        assert.ok(+svg.getAttribute('width')>0);
        assert.equal(svg.getAttribute('width'),svg.getAttribute('height'));
        assert.deepEqual(pathTokens(svg.querySelector('path').getAttribute('d')),pathTokens(expected));
      }
    };
    try{
      await mount('initial');
      checkSquare();
      assert.deepEqual(saved(),original.state.assets);
      $('save-asset').click();
      const assets=saved();
      assert.equal(assets.length,2);
      assert.deepEqual(assets[0],original.state.assets[0]);
      assert.equal(assets[1].spec.canvas,48);
      assert.deepEqual(pathTokens(assets[1].d),pathTokens(expected));
      w.iconflow.stop();
      await mount('reload');
      checkSquare();
      assert.deepEqual(saved(),assets);
      assert.deepEqual(unexpected,[]);
    }finally{w.iconflow?.stop();await w.happyDOM.abort();}
  });
}

test('square padding translates every curve control and subpath without scaling or altering the original',()=>{
  const spec={canvas:{width:47,height:32},stroke:2,color:'#252833',cap:'round',join:'round',padding:1,styleNotes:''};
  const d='M4 8 Q10 4 16 8 C20 8.2 26 12 30 16 Z M8 21 L12 24 25 24';
  const source=validateGeneratedIcon({name:'弧线',d},spec);
  const icon=candidateForCanvas(source,true);
  assert.equal(icon.spec.canvas,47);
  assert.equal(icon.d,'M4 15.5 Q10 11.5 16 15.5 C20 15.7 26 19.5 30 23.5 Z M8 28.5 L12 31.5 25 31.5');
  assert.equal(icon.stroke,2);
  assert.equal(source.d,d);
  assert.equal(candidateForCanvas(source,false),source);
  assert.equal(candidateForCanvas(icon,true),icon);
});
