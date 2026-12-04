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
  const revisions=new WeakMap<CanvasImageSource,number>();
  const layers=Array.from({length:4},(_,i)=>{
    const material=new T.MeshBasicMaterial({toneMapped:false,transparent:true,depthTest:false,depthWrite:false});
    const mesh=new T.Mesh(geometry,material);
    mesh.renderOrder=i;scene.add(mesh);return mesh;
  });
  return {draw(renderer:T.WebGLRenderer,aspect:number,zoom:number,yaw:number,pitch:number,view:PhobosView,seconds=0){
    camera.right=aspect;camera.updateProjectionMatrix();
    const images=optics.layers(phobosFraming(aspect,1,zoom,yaw,pitch,view),view,seconds);
    for(let i=0;i<layers.length;i++){
      const layer=layers[i],src=images[i];layer.visible=!!src;
      if(!src)continue;
      let texture=atlas.get(src.image);
      if(!texture){
        texture=new T.Texture(src.image);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
        if(src.revision!==undefined){
          texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
        }
        atlas.set(src.image,texture);
      }
      if(src.revision!==undefined&&revisions.get(src.image)!==src.revision){
        revisions.set(src.image,src.revision);texture.needsUpdate=true;
      }
      if(texture!==layer.material.map){layer.material.map=texture;layer.material.needsUpdate=true;}
      layer.material.opacity=src.opacity??1;
      layer.position.set(src.x,1-src.y,-1);
      layer.rotation.z=-src.angle;layer.scale.set(src.width,src.height,1);
    }
    renderer.render(scene,camera);
  },dispose(){
    optics.dispose();for(const t of atlas.values())t.dispose();
    for(const l of layers)l.material.dispose();geometry.dispose();
  }};
}
