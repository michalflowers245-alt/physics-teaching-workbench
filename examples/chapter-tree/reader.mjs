import {createTree} from '../../client/physics-methods/chapter-tree.mjs';
const tree=createTree({tax:globalThis.PhysicsTaxonomy,
  reviewed:()=>false,confirmed:()=>false,label:()=>''});
const app=document.querySelector('main');
const engine={questions:[]};
function render(){
  app.innerHTML=tree.view(engine);
  app.querySelector('.ct-bank').remove();
  tree.bind(app.querySelector('[data-ct]'),render);
}
render();
