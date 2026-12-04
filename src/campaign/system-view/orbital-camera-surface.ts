import {atlanticObservation} from './earth-imagery.js';
import type {EarthFrame} from '../earth-orbit.js';
import * as T from 'three';
import type {SiteId} from '../model.js';
import {createPhobosCameraPlate} from './phobos-webgl.js';
import type {PhobosView} from './phobos-optics.js';

import {mountingPitch,mountingRoll,opticalFrames as frames} from './rotor-bank.js';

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
uniform float height,earth,photoReady,photoExposure;
uniform sampler2D surface,clouds,regional,photoMap,observation;
uniform vec4 observationBounds;
uniform float observationReady,observationFeather;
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
  float within=smoothstep(0.,.24,min(margins.x,margins.y))*step(.0001,-original.z)*photoExposure;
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
        float coverage=texture2D(clouds,cuv).r;
        float cloud=smoothstep(.04,.90,coverage)*loaded.y;
        float shadow=texture2D(clouds,cuv+vec2(.00045,.00028)).r*loaded.y;
        ground*=1.-.24*shadow;
        // The ocean is darker and bluer than the land in the regional Blue Marble image.
        float water=smoothstep(.012,.14,albedo.b-albedo.r)*smoothstep(.48,.95,albedo.b/max(.01,albedo.g));
        vec3 halfVector=normalize(sun-ray);
        float glint=pow(max(0.,dot(n,halfVector)),105.)*water*lit;
        float ocean=clamp((pow(albedo.b,1./2.2)-pow(albedo.r,1./2.2)-.015)*14.,0.,1.);
        ground+=vec3(.009,.025,.061)*ocean*(.42+.58*lit);
        ground+=vec3(.51,.46,.39)*glint;
        ground=mix(ground,vec3(.89,.94,1.)*(.30+1.04*lit),cloud*.91);
        vec3 haze=mix(vec3(.12,.26,.45),vec3(.21,.46,.77),lit);
        vec2 observedUV=(uv-observationBounds.xy)*observationBounds.zw;
        vec2 border=min(observedUV,1.-observedUV);
        float coverageWeight=smoothstep(0.,observationFeather,min(border.x,border.y))*observationReady;
        if(coverageWeight>0.){
          // This observed colour already includes the clouds in this scene.
          vec3 observed=texture2D(observation,clamp(observedUV,0.,1.)).rgb;
          ground=mix(ground,observed*(.14+1.15*lit),coverageWeight);
        }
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
  const {west,east,south,north,feather}=atlanticObservation;
  const uniforms={
    observation:{value:placeholder as T.Texture},observationReady:{value:0},
    observationBounds:{value:new T.Vector4((west+180)/360,(south+90)/180,360/(east-west),180/(north-south))},
    observationFeather:{value:feather/(east-west)},
    lens:{value:new T.Vector2()},photoLens:{value:new T.Vector2()},basis:{value:new T.Matrix3()},geographic:{value:new T.Matrix3()},
    photoView:{value:new T.Matrix3()},track:{value:new T.Matrix3()},photoReady:{value:0},photoExposure:{value:1},photoMap:{value:placeholder as T.Texture},
    sun:{value:new T.Vector3(-.72,.64,.34).normalize()},neutral:{value:new T.Color()},
    loaded:{value:new T.Vector3()},height:{value:1},earth:{value:0},
    surface:{value:placeholder as T.Texture},clouds:{value:placeholder as T.Texture},regional:{value:placeholder as T.Texture},
  };
  const shader=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false});
  const quad=new T.Mesh(geometry,shader);quad.frustumCulled=false;scene.add(quad);
  const loader=new T.TextureLoader(),maps:T.Texture[]=[];
  let phobos:ReturnType<typeof createPhobosCameraPlate>|undefined;
  let generation=0,site:SiteId|undefined,disposed=false;
  const rotor=new T.Matrix4(),tilt=new T.Matrix4(),pan=new T.Matrix4(),baseGeo=new T.Matrix4(),geo=new T.Matrix4();
  const geographicTurn=new T.Matrix4(),original=new T.Matrix4(),euler=new T.Euler(0,0,0,'YXZ');
  function select(next:SiteId){
    site=next;
    const token=++generation;
    uniforms.surface.value=uniforms.clouds.value=uniforms.regional.value=placeholder;
    uniforms.observation.value=placeholder;uniforms.observationReady.value=0;
    uniforms.photoMap.value=placeholder;uniforms.photoReady.value=0;
    phobos?.dispose();phobos=undefined;
    maps.forEach(t=>t.dispose());maps.length=0;
    host.dataset.surface='loading';
    if(next==='phobos'){
      phobos=createPhobosCameraPlate(ready=>{
        if(!disposed&&generation===token){host.dataset.surface=ready?'ready':'unavailable';invalidate();}
      });
      return;
    }
    const frame=frames[next],earth=next==='earth',photographic=next==='moon';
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
      if(!disposed&&generation===token&&--remainingAlbedo===0&&!uniforms.loaded.value.x&&!uniforms.loaded.value.z&&!uniforms.photoReady.value&&!uniforms.observationReady.value){
        host.dataset.surface='unavailable';invalidate();
      }
    }
    function load(key:'surface'|'clouds'|'regional'|'observation',file:string,index?:number){
      const texture=loader.load('/textures/'+file,map=>{
        if(disposed||generation!==token){map.dispose();return;}
        if(key!=='clouds')map.colorSpace=T.SRGBColorSpace;
        if(key==='surface'||key==='clouds')map.wrapS=T.RepeatWrapping;
        map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
        map.needsUpdate=true;uniforms[key].value=map;
        if(index!==undefined)uniforms.loaded.value.setComponent(index,1);else uniforms.observationReady.value=1;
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
    if(earth){load('observation',atlanticObservation.file);load('regional','earth-launch-atlantic.webp',2);load('clouds','earth-clouds.webp',1);}
  }
  return {draw(next:SiteId,view:T.PerspectiveCamera,seconds:number,rotorBank=0,mode:PhobosView='survey',earthFrame?:EarthFrame,earthBasis?:T.Matrix4){
    if(site!==next)select(next);
    if(next==='phobos'){
      const zoom=Math.tan(27*rad)/Math.tan(view.fov*rad*.5);
      phobos?.draw(renderer,view.aspect,zoom,view.rotation.y,view.rotation.x,mode);
      return;
    }
    if(next==='earth'&&earthFrame&&earthBasis){
      const f=earthFrame, m=geo.elements;
      for(let i=0;i<3;i++){m[i]=f.right[i];m[4+i]=f.up[i];m[8+i]=f.aft[i];}
      uniforms.geographic.value.setFromMatrix4(geo);
      uniforms.basis.value.setFromMatrix4(earthBasis);
      uniforms.height.value=f.height;uniforms.sun.value.fromArray(f.sun);
      const half=Math.tan(view.fov*rad*.5);
      uniforms.lens.value.set(half*view.aspect,half);
      renderer.render(scene,screenCamera);
      return;
    }
    const frame=frames[next];
    uniforms.sun.value.set(-.72,.64,.34).normalize();
    const gate=Math.max(0,1-Math.abs(Math.atan2(Math.sin(rotorBank),Math.cos(rotorBank)))/.50);
    uniforms.photoExposure.value=gate*gate*(3-2*gate);
    // Holding the camera on a limb lets terrain transit below the mounting plate.
    const photoHalf=Math.tan(27*rad)*1.07*Math.max(1,view.aspect/1.6);
    euler.set(mountingPitch(next),-.055,mountingRoll(next),'YXZ');
    uniforms.photoLens.value.set(1.6*photoHalf,photoHalf);
    uniforms.photoView.value.setFromMatrix4(original.makeRotationFromEuler(euler).transpose());
    tilt.makeRotationFromEuler(euler);
    uniforms.basis.value.setFromMatrix4(pan.multiplyMatrices(tilt,rotor.makeRotationX(-rotorBank)).multiply(view.matrixWorld));
    geographicTurn.makeRotationX(-seconds*2*Math.PI/frame.period);
    uniforms.track.value.setFromMatrix4(geographicTurn);
    geo.multiplyMatrices(baseGeo,geographicTurn);
    uniforms.geographic.value.setFromMatrix4(geo);
    const half=Math.tan(view.fov*rad*.5);
    uniforms.lens.value.set(half*view.aspect,half);
    renderer.render(scene,screenCamera);
  },dispose(){disposed=true;phobos?.dispose();maps.forEach(t=>t.dispose());placeholder.dispose();shader.dispose();geometry.dispose();}};
}
