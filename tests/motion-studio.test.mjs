import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {Window} from 'happy-dom';

test('motion studio keeps its curve and timeline in sync without exporting preview chrome',async t=>{
  const w=new Window({url:'http://localhost/',settings:{
    disableJavaScriptFileLoading:true,disableJavaScriptEvaluation:true,disableCSSFileLoading:true
  }});
  const d=w.document,$=id=>d.getElementById(id);
  const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
  d.documentElement.innerHTML=html.replace(/<!doctype html>/i,'').replace(/<html[^>]*>|<\/html>/g,'');
  for(const name of ['window','document','navigator','localStorage','sessionStorage','DOMParser','XMLSerializer','CustomEvent','FormData','File','Event']){
    Object.defineProperty(globalThis,name,{value:name==='window'?w:w[name],configurable:true,writable:true});
  }
  for(const name of ['matchMedia','requestAnimationFrame','cancelAnimationFrame'])globalThis[name]=w[name].bind(w);
  globalThis.fetch=async url=>new Response(await fs.readFile(new URL('../'+url,import.meta.url)));
  const stored=()=>JSON.parse(w.localStorage.getItem('iconflow-v1'));
  const mode=name=>d.querySelector(`[data-mode="${name}"]`).click();
  const input=(id,value,event='change')=>{
    $(id).value=value;
    $(id).dispatchEvent(new w.Event(event,{bubbles:true}));
  };
  const assertTime=value=>{
    assert.equal($('progress').value,String(value));
    assert.equal($('progress-label').textContent,value/10+'%');
    assert.equal($('progress').style.getPropertyValue('--played').trim(),value/10+'%');
  };
  const curve=()=>{
    const path=d.querySelector('#spring-curve path[data-curve]')?.getAttribute('d');
    assert.ok(path?.trim(),'the spring preset should draw a curve');
    assert.doesNotMatch(path,/NaN|Infinity/);
    return path;
  };
  try{
    await import('../app.js');
    for(let i=0;i<200&&!(d.querySelector('.catalog-card')&&stored()?.custom.favoriteOn);i++){
      await new Promise(resolve=>setTimeout(resolve,5));
    }
    assert.ok(stored()?.custom.favoriteOn);
    await t.test('changing the spring preset redraws the graph but leaves the first icon intact',()=>{
      mode('morph');
      const original=curve(),first=$('code-view').textContent;
      input('spring','bouncy');
      assert.notEqual(curve(),original);
      assert.equal($('code-view').textContent,first);
      input('spring','smooth');
      assert.equal(curve(),original);
    });
    await t.test('links open the requested workspace and frame buttons seek without replacing sources',()=>{
      for(const view of ['state','morph']){
        $('catalog-nav').click();
        const saved=stored().state.assets.length;
        w.location.hash='#'+view;w.dispatchEvent(new w.Event('hashchange'));
        assert.equal(d.body.dataset.view,view);
        assert.equal($('spring-curve').closest('[id$="-spec"]').id,view==='state'?'state-spec':'motion-spec');
        assert.equal($('motion-frames').children.length,6);
        const before=[w.iconflow.state.from,w.iconflow.state.to];
        for(let i=0;i<6;i++){
          const button=$('motion-frames').children[i];
          button.click();assertTime(i*200);
          assert.equal(button.getAttribute('aria-current'),'true');
          assert.equal($('motion-frames').querySelectorAll('.current').length,1);
        }
        assert.deepEqual([w.iconflow.state.from,w.iconflow.state.to],before);
        assert.equal(stored().state.assets.length,saved);
      }
    });
    await t.test('state effects expose a finite graph, including changes to bounce strength',()=>{
      mode('state');
      const original=curve();
      input('bounce-strength','0.23','input');assert.notEqual(curve(),original);
      assert.equal($('strength-label').textContent,'23%');
      for(const effect of ['scale','rotate','fade','slide','flip','shake','bounce']){
        input('state-effect',effect);curve();
        $('motion-frames').children[2].click();
        assertTime(400);assert.doesNotMatch($('curve-percent').textContent,/NaN|undefined/);
      }
    });
    for(const [view,durationId,saveId] of [
      ['morph','duration','save-motion'],['state','state-duration','save-state-motion']
    ]){
      await t.test(`${view} scrubbing, timing and saving are independent of the preview styling`,()=>{
        mode(view);
        assertTime(0);
        const start=$('code-view').textContent;
        input('progress','500','input');
        assertTime(500);
        const middle=$('code-view').textContent;
        assert.notEqual(middle,start);
        input(durationId,'1.2');
        $('canvas-bg').click();
        $('code-tab').click();
        assert.equal($('code-view').textContent,middle);
        assert.match(middle,/viewBox="0 0 24 24"/);
        const animation=w.iconflow.animatedSVG();
        assert.match(animation,/dur="1\.2s"/);
        const before=stored().state.assets.length;
        $(saveId).click();
        const saved=stored().state.assets;
        assert.equal(saved.length,before+1);
        const item=saved.at(-1);
        assert.equal(item.motionMode,view);
        assert.equal(item[view==='state'?'stateDuration':'duration'],1.2);
        assert.ok(item.from.name&&item.to.name);
        for(const value of [middle,animation,JSON.stringify(item)]){
          assert.doesNotMatch(value,/spring-curve|data-curve|--played/);
        }
        $('preview-tab').click();
        $('canvas-bg').click();
        mode(view==='morph'?'state':'morph');
        assertTime(0);
      });
    }
  }finally{w.iconflow?.stop();await w.happyDOM.abort();}
});
