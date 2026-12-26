import {createTree} from '../../client/physics-methods/chapter-tree.mjs';
import {lessons} from '../../client/physics-methods/lessons.mjs';
const tree=createTree({tax:globalThis.PhysicsTaxonomy,lessons,
  classify:()=>({related:[]}),reviewed:()=>false,confirmed:()=>false,label:()=>''});
const app=document.querySelector('main');
const engine={questions:[]};
function render(){
  app.innerHTML=tree.view(engine);
  app.querySelector('.ct-bank').remove();
  app.querySelectorAll('.ct-books button small').forEach(el=>el.remove());
  tree.bind(app.querySelector('[data-ct]'),render);
}
render();
