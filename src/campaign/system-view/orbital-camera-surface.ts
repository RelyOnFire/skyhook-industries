import * as T from 'three';
import type {SiteId} from '../model.js';
import {loadPhobosImage,phobosFraming} from './phobos-optics.js';

// Representative camera orbits, in kilometres. Campaign transport uses its own clock.
// Phobos has a separate anchor-facing optical assembly.
const frames = {
  earth:   {body:'earth', radius:6371, distance:6761, latitude:16.5, longitude:-79.5, period:5540},
  moon:    {body:'moon', radius:1737.4, distance:1937.4, latitude:4, longitude:148.36, period:7650},
  mercury: {body:'mercury', radius:2439.7, distance:2760, latitude:7, longitude:-41, period:6140},
  ceres:   {body:'ceres', radius:469.7, distance:565, latitude:4, longitude:80, period:10750},
} as const;
const rad=Math.PI/180;

const vertexShader=`
varying vec2 screen;
void main(){
  screen=position.xy;
  gl_Position=vec4(position.xy,0.,1.);
}`;

// This pass works in planetary radii. The hardware pass uses metres and a separate
// depth buffer. The limb therefore holds its shape even at maximum camera zoom.
const fragmentShader=`
varying vec2 screen;
uniform vec2 lens,photoLens;
uniform mat3 basis,geographic,photoView,track;
uniform vec3 sun,neutral,loaded;
uniform float height,earth,photoReady;
uniform sampler2D surface,clouds,regional,photoMap;
const float pi=3.14159265359;
vec2 coordinates(vec3 n){
  vec3 v=geographic*n;
  return vec2(atan(-v.z,v.x)/(2.*pi)+.5,asin(clamp(v.y,-1.,1.))/pi+.5);
}
vec3 surfaceColour(vec2 uv){
  vec3 base=mix(neutral,texture2D(surface,uv).rgb,loaded.x);
  if(earth>.5){
    vec2 region=(uv-vec2(75./360.,.5))/vec2(65./360.,55./180.);
    vec2 edge=min(region,1.-region);
    base=mix(base,texture2D(regional,clamp(region,0.,1.)).rgb,loaded.z*smoothstep(0.,.017,min(edge.x,edge.y)));
  }
  return base;
}
vec4 opticalPlate(vec3 direction){
  vec3 original=photoView*direction;
  vec2 uv=.5+.5*original.xy/(max(.0001,-original.z)*photoLens);
  vec2 margins=min(uv,1.-uv);
  float within=smoothstep(0.,.043,min(margins.x,margins.y))*step(.0001,-original.z);
  return vec4(texture2D(photoMap,clamp(uv,0.,1.)).rgb,within);
}
void main(){
  vec3 ray=normalize(basis*vec3(screen*lens,-1.));
  vec3 eye=vec3(0.,height,0.);
  float along=-dot(eye,ray),impact=length(cross(eye,ray));
  vec3 col=vec3(.00016,.00026,.00045);
  if(along>0.){
    float above=impact-1.;
    if(above<0.){
      float range=along-sqrt(max(0.,1.-impact*impact));
      vec3 n=normalize(eye+range*ray);
      vec2 uv=coordinates(n);
      vec3 albedo=surfaceColour(uv);
      float incidence=dot(n,sun),lit=max(0.,incidence);
      vec3 ground=albedo*(.14+1.35*lit);
      float grazing=pow(1.-max(0.,dot(n,-ray)),3.);
      if(earth>.5){
        float cloudRadius=1.+7./6371.;
        vec3 nc=normalize(eye+ray*(along-sqrt(max(0.,cloudRadius*cloudRadius-impact*impact))));
        vec2 cuv=coordinates(nc);
        float cloud=smoothstep(.12,.89,texture2D(clouds,cuv).r)*loaded.y;
        float shadow=texture2D(clouds,cuv+vec2(.00045,.00028)).r*loaded.y;
        ground*=1.-.24*shadow;
        // The ocean is darker and bluer than the land in the regional Blue Marble image.
        float water=smoothstep(.012,.14,albedo.b-albedo.r)*smoothstep(.48,.95,albedo.b/max(.01,albedo.g));
        vec3 halfVector=normalize(sun-ray);
        float glint=pow(max(0.,dot(n,halfVector)),105.)*water*lit;
        ground+=vec3(.51,.46,.39)*glint;
        ground=mix(ground,vec3(.89,.94,1.)*(.30+1.04*lit),cloud*.91);
        vec3 haze=mix(vec3(.12,.26,.45),vec3(.21,.46,.77),lit);
        ground=mix(ground,haze,grazing*(.26+.26*lit));
      }
      col=ground;
    }else if(earth>.5&&above<.019){
      float km=above*6371.;
      vec3 tangent=normalize(eye+ray*along);
      float day=smoothstep(-.10,.42,dot(tangent,sun));
      vec3 air=mix(vec3(.34,.078,.018),vec3(.12,.40,.96),day);
      col+=air*(.40+.60*day)*exp(-km/9.3);
      col+=vec3(.015,.045,.18)*exp(-km/20.5)*day;
    }
  }
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  if(photoReady>.5){
    // Reproject the astronaut photograph onto this body's curvature. Nearby
    // terrain crosses the fixed camera faster than the horizon.
    float reach=max(0.,along-sqrt(max(0.,1.-impact*impact)));
    vec3 localPoint=eye+ray*reach;
    vec3 surfacePoint=track*localPoint;
    vec3 sight=surfacePoint-eye;
    // At the tangent there is no unique ground intersection. Distant cloud and
    // atmosphere are effectively at infinity. Blend the projected foreground
    // into the distant photograph across this shallow viewing angle.
    float incidence=-dot(normalize(localPoint),ray);
    float relief=smoothstep(.06,.30,incidence);
    vec4 farPlate=opticalPlate(ray);
    vec4 terrain=opticalPlate(normalize(sight+vec3(0.,0.,.0000001)));
    float valid=smoothstep(-.032,.04,-dot(normalize(sight+vec3(0.,0.,.0000001)),normalize(surfacePoint)));
    float region=smoothstep(.96,.985,track[1].y);
    float ground=relief*terrain.a*valid,sky=(1.-relief)*farPlate.a;
    gl_FragColor.rgb=gl_FragColor.rgb*(1.-region*(sky+ground))+region*(sky*farPlate.rgb+ground*terrain.rgb);
  }
  #include <colorspace_fragment>
}`;

export function createOrbitalSurface(renderer:T.WebGLRenderer,host:HTMLElement,invalidate:()=>void){
  const scene=new T.Scene(),screenCamera=new T.Camera(),geometry=new T.PlaneGeometry(2,2);
  const placeholder=new T.DataTexture(new Uint8Array([0,0,0,255]),1,1);
  placeholder.needsUpdate=true;
  const uniforms={
    lens:{value:new T.Vector2()},photoLens:{value:new T.Vector2()},basis:{value:new T.Matrix3()},geographic:{value:new T.Matrix3()},
    photoView:{value:new T.Matrix3()},track:{value:new T.Matrix3()},photoReady:{value:0},photoMap:{value:placeholder as T.Texture},
    sun:{value:new T.Vector3(-.72,.64,.34).normalize()},neutral:{value:new T.Color()},
    loaded:{value:new T.Vector3()},height:{value:1},earth:{value:0},
    surface:{value:placeholder as T.Texture},clouds:{value:placeholder as T.Texture},regional:{value:placeholder as T.Texture},
  };
  const shader=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false});
  const quad=new T.Mesh(geometry,shader);quad.frustumCulled=false;scene.add(quad);
  const loader=new T.TextureLoader(),maps:T.Texture[]=[];
  const phobosScene=new T.Scene(),phobosCamera=new T.OrthographicCamera(-1,1,1,-1,.1,2);
  phobosScene.background=new T.Color(0);
  const phobosMaterial=new T.MeshBasicMaterial({toneMapped:false,transparent:true});
  const phobosFace=new T.Mesh(geometry,phobosMaterial);
  phobosFace.position.z=-1;phobosScene.add(phobosFace);
  let phobosImage:HTMLImageElement|null=null;
  function releasePhobos(){
    if(phobosImage){phobosImage.onload=phobosImage.onerror=null;phobosImage.removeAttribute('src');phobosImage=null;}
    phobosMaterial.map=null;phobosFace.visible=false;
  }
  let generation=0,site:SiteId|undefined,disposed=false;
  const rotor=new T.Matrix4(),tilt=new T.Matrix4(),pan=new T.Matrix4(),baseGeo=new T.Matrix4(),geo=new T.Matrix4();
  const geographicTurn=new T.Matrix4(),original=new T.Matrix4(),euler=new T.Euler(0,0,0,'YXZ');
  function select(next:SiteId){
    site=next;
    const token=++generation;
    uniforms.surface.value=uniforms.clouds.value=uniforms.regional.value=placeholder;
    uniforms.photoMap.value=placeholder;uniforms.photoReady.value=0;
    releasePhobos();
    maps.forEach(t=>t.dispose());maps.length=0;
    host.dataset.surface='loading';
    if(next==='phobos'){
      phobosImage=loadPhobosImage(image=>{
        if(disposed||generation!==token)return;
        const texture=new T.Texture(image);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
        maps.push(texture);phobosMaterial.map=texture;phobosMaterial.needsUpdate=true;
        phobosFace.visible=true;host.dataset.surface='ready';invalidate();
      },()=>{if(!disposed&&generation===token){host.dataset.surface='unavailable';invalidate();}});
      return;
    }
    const frame=frames[next],earth=next==='earth',photographic=earth||next==='moon';
    uniforms.loaded.value.set(0,0,0);
    uniforms.height.value=frame.distance/frame.radius;
    uniforms.earth.value=earth?1:0;
    uniforms.neutral.value.set(earth?'#344e5b':'#777571');
    const lat=frame.latitude*rad,lon=frame.longitude*rad;
    const east=new T.Vector3(-Math.sin(lon),0,-Math.cos(lon));
    const radial=new T.Vector3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),-Math.cos(lat)*Math.sin(lon));
    baseGeo.makeBasis(east,radial,east.clone().cross(radial));
    let remainingAlbedo=earth?3:photographic?2:1;
    function albedoFailed(){
      if(!disposed&&generation===token&&--remainingAlbedo===0&&!uniforms.loaded.value.x&&!uniforms.loaded.value.z&&!uniforms.photoReady.value){
        host.dataset.surface='unavailable';invalidate();
      }
    }
    function load(key:'surface'|'clouds'|'regional',file:string,index:number){
      const texture=loader.load('/textures/'+file,map=>{
        if(disposed||generation!==token){map.dispose();return;}
        if(key!=='clouds')map.colorSpace=T.SRGBColorSpace;
        if(key!=='regional')map.wrapS=T.RepeatWrapping;
        map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
        map.needsUpdate=true;uniforms[key].value=map;uniforms.loaded.value.setComponent(index,1);
        if(key!=='clouds')host.dataset.surface='ready';
        invalidate();
      },undefined,()=>{if(key!=='clouds')albedoFailed();});
      maps.push(texture);
    }
    if(photographic){
      maps.push(loader.load('/expeditions/orbit/'+next+'.webp',photo=>{
        if(disposed||generation!==token){photo.dispose();return;}
        photo.colorSpace=T.SRGBColorSpace;
        photo.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());photo.needsUpdate=true;
        uniforms.photoMap.value=photo;uniforms.photoReady.value=1;host.dataset.surface='ready';invalidate();
      },undefined,albedoFailed));
    }
    load('surface',frame.body+'.webp',0);
    if(earth){load('regional','earth-launch-atlantic.webp',2);load('clouds','earth-clouds.webp',1);}
  }
  return {draw(next:SiteId,view:T.PerspectiveCamera,seconds:number,rotorBank=0){
    if(site!==next)select(next);
    if(next==='phobos'){
      // In height-normalised coordinates the shared optical size is unchanged
      // between this WebGL pass and the Canvas2D fallback.
      const zoom=Math.tan(27*rad)/Math.tan(view.fov*rad*.5);
      const {x,y,diameter}=phobosFraming(view.aspect,1,zoom,view.rotation.y,view.rotation.x,seconds);
      phobosFace.position.set(x*2/view.aspect-1,1-2*y,-1);
      phobosFace.scale.set(diameter/view.aspect,diameter,1);
      renderer.render(phobosScene,phobosCamera);
      return;
    }
    const frame=frames[next];
    const dip=Math.acos(frame.radius/frame.distance);
    // Holding the camera on a limb lets terrain transit below the mounting plate.
    const photoHalf=Math.tan(27*rad)*1.07*Math.max(1,view.aspect/1.6);
    const depression=next==='earth'||next==='moon'?Math.atan(.376*photoHalf):.15;
    const bank=next==='earth'?-.16:next==='moon'?.20:-.115;
    euler.set(-dip-depression,-.055,bank,'YXZ');
    uniforms.photoLens.value.set(1.6*photoHalf,photoHalf);
    uniforms.photoView.value.setFromMatrix4(original.makeRotationFromEuler(euler).transpose());
    tilt.makeRotationFromEuler(euler);
    uniforms.basis.value.setFromMatrix4(pan.multiplyMatrices(tilt,view.matrixWorld).multiply(rotor.makeRotationZ(rotorBank)));
    geographicTurn.makeRotationX(-seconds*2*Math.PI/frame.period);
    uniforms.track.value.setFromMatrix4(geographicTurn);
    geo.multiplyMatrices(baseGeo,geographicTurn);
    uniforms.geographic.value.setFromMatrix4(geo);
    const half=Math.tan(view.fov*rad*.5);
    uniforms.lens.value.set(half*view.aspect,half);
    renderer.render(scene,screenCamera);
  },dispose(){disposed=true;releasePhobos();phobosMaterial.dispose();maps.forEach(t=>t.dispose());placeholder.dispose();shader.dispose();geometry.dispose();}};
}
