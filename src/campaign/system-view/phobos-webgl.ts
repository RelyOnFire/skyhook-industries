import * as T from 'three';
import {createPhobosOptics,phobosFraming,type PhobosView} from './phobos-optics.js';

// Ortho coordinates use image height as one unit. Software uses the same
// projected layers in pixels, including the side-profile surface attachments.
export function createPhobosCameraPlate(invalidate:(ready:boolean)=>void){
  const optics=createPhobosOptics(invalidate);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(0,1,1,0,.1,2);
  scene.background=new T.Color(0);
  const geometry=new T.PlaneGeometry(1,1);
  const atlas=new Map<HTMLImageElement|HTMLCanvasElement,T.Texture>();
  const layers=Array.from({length:3},(_,i)=>{
    const material=new T.MeshBasicMaterial({toneMapped:false,transparent:true,depthTest:false,depthWrite:false});
    const mesh=new T.Mesh(geometry,material);
    mesh.renderOrder=i;scene.add(mesh);return mesh;
  });
  return {draw(renderer:T.WebGLRenderer,aspect:number,zoom:number,yaw:number,pitch:number,view:PhobosView){
    camera.right=aspect;camera.updateProjectionMatrix();
    const images=optics.layers(phobosFraming(aspect,1,zoom,yaw,pitch,view),view);
    for(let i=0;i<layers.length;i++){
      const layer=layers[i],src=images[i];layer.visible=!!src;
      if(!src)continue;
      let texture=atlas.get(src.image);
      if(!texture){
        texture=new T.Texture(src.image);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
        atlas.set(src.image,texture);
      }
      if(texture!==layer.material.map){layer.material.map=texture;layer.material.needsUpdate=true;}
      layer.position.set(src.x,1-src.y,-1);
      layer.rotation.z=-src.angle;layer.scale.set(src.width,src.height,1);
    }
    renderer.render(scene,camera);
  },dispose(){
    optics.dispose();for(const t of atlas.values())t.dispose();
    for(const l of layers)l.material.dispose();geometry.dispose();
  }};
}
