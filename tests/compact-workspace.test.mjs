import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {Window} from 'happy-dom';

const wait=async predicate=>{
  for(let i=0;i<200;i++){
    if(predicate())return;
    await new Promise(resolve=>setTimeout(resolve,5));
  }
  assert.fail('Workspace did not finish rendering');
};

test('compact workspace preserves controls, a single collection and separate motion endpoints',async t=>{
  const w=new Window({url:'http://localhost/',settings:{disableJavaScriptFileLoading:true,disableJavaScriptEvaluation:true,disableCSSFileLoading:true}});
  const d=w.document,$=id=>d.getElementById(id);
  const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
  d.documentElement.innerHTML=html.replace(/<!doctype html>/i,'').replace(/<html[^>]*>|<\/html>/g,'');
  for(const name of ['window','document','navigator','localStorage','sessionStorage','DOMParser','XMLSerializer','CustomEvent','FormData','File','Event']){
    Object.defineProperty(globalThis,name,{value:name==='window'?w:w[name],configurable:true,writable:true});
  }
  for(const name of ['matchMedia','requestAnimationFrame','cancelAnimationFrame'])globalThis[name]=w[name].bind(w);
  const requests=[];
  globalThis.fetch=async url=>{requests.push(url);return new Response(await fs.readFile(new URL('../'+url,import.meta.url)));};
  const mode=name=>d.querySelector('[data-mode="'+name+'"]').click();
  try{
    await import('../app.js');
    await wait(()=>d.querySelector('.catalog-card')&&JSON.parse(w.localStorage.getItem('iconflow-v1')).custom.favoriteOn);
    await t.test('search shortcut, filter disclosure and list state preserve results and data',()=>{
      const grid=$('catalog-grid'),more=$('catalog-more-filters');
      assert.equal(grid.dataset.layout,'grid');
      assert.equal(grid.children.length,50);
      assert.equal($('catalog-reset').hidden,true);
      const key=new w.KeyboardEvent('keydown',{key:'/',cancelable:true,bubbles:true});
      d.body.dispatchEvent(key);assert.equal(d.activeElement,$('catalog-search'));assert.ok(key.defaultPrevented);
      $('catalog-search').value='收藏';$('catalog-search').dispatchEvent(new w.Event('input'));
      assert.equal(grid.children.length,1);
      more.click();assert.equal(more.getAttribute('aria-expanded'),'true');assert.equal($('catalog-advanced-filters').hidden,false);
      $('catalog-platform').value='App';$('catalog-platform').dispatchEvent(new w.Event('change'));
      more.click();assert.equal(grid.children.length,0);assert.match(more.textContent,/1/);
      $('catalog-reset').click();assert.equal(grid.children.length,50);
      assert.equal(more.getAttribute('aria-expanded'),'false');assert.doesNotMatch(more.textContent,/1/);
      const first=grid.firstElementChild;
      d.querySelector('.view-switch [data-layout=list]').click();
      assert.equal(grid.dataset.layout,'list');assert.equal(grid.firstElementChild,first);
      assert.equal(w.localStorage.getItem('iconlab.catalog.layout.v1'),'list');
      assert.equal(w.localStorage.getItem('iconlab.catalog.local.v1'),null);
    });
    await t.test('preview contrast toggle never edits asset SVG or interferes with dialogs',async()=>{
      d.querySelector('.catalog-card').click();await wait(()=>$('catalog-detail').open);
      const preview=d.querySelector('.catalog-detail-preview'),source=preview.querySelector('img').src;
      preview.querySelector('button').click();
      assert.ok(preview.classList.contains('dark-stage'));
      assert.equal(preview.querySelector('img').src,source);
      const key=new w.KeyboardEvent('keydown',{key:'/',cancelable:true,bubbles:true});
      preview.dispatchEvent(key);assert.ok(!key.defaultPrevented);
      $('catalog-detail').close();
    });
    await t.test('workspace tools are scoped and a morph drop only replaces one endpoint',async()=>{
      mode('morph');assert.equal(d.querySelectorAll('.state-source').length,2);
      assert.match($('reference-count').textContent,/线性 SVG/);
      assert.doesNotMatch($('from-input').accept,/png/);
      const end=w.iconflow.state.to,from=w.iconflow.state.from;
      const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black"><path d="M3 3L21 21"/></svg>';
      const event=new w.Event('drop',{bubbles:true,cancelable:true});
      event.dataTransfer={files:[new w.File([svg],'斜线.svg',{type:'image/svg+xml'})]};
      d.querySelector('.state-source').dispatchEvent(event);
      await wait(()=>w.iconflow.state.from!==from);
      assert.equal(w.iconflow.state.to,end);
      assert.match(d.querySelector('.state-source').textContent,/斜线/);
      mode('state');assert.match($('from-input').accept,/png/);
      mode('generate');assert.ok(!$('generator-controls').hidden);
      assert.ok(!$('ai-consent').checked);assert.equal($('generate').disabled,true);
      assert.equal(d.querySelector('.nav[aria-current=page]').dataset.mode,'generate');
      mode('assets');assert.ok(d.querySelector('.top-actions').hidden);
      assert.ok($('project-restore-open'));assert.ok($('local-backup'));
      $('catalog-nav').click();assert.ok(!d.querySelector('.catalog-heading-actions').hidden);
      assert.equal($('catalog-grid').dataset.layout,'list');
      assert.equal(d.querySelectorAll('.nav[aria-current=page]').length,1);
      assert.ok(requests.every(url=>url.startsWith('samples/')));
    });
  }finally{w.iconflow?.stop();await w.happyDOM.abort();}
});
