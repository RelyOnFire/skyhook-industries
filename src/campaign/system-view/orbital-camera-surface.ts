import {createCameraTextureLoader} from './camera-textures.js';
import {atlanticObservation} from './earth-imagery.js';
import type {EarthFrame} from '../earth-orbit.js';
import * as T from 'three';
import type {SiteId} from '../model.js';
import {createPhobosCameraPlate} from './phobos-webgl.js';
import type {PhobosView} from './phobos-optics.js';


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
uniform vec2 lens;
uniform mat3 basis,geographic;
uniform vec3 sun,neutral,loaded;
uniform float height,earth,surfaceLatitudeScale;
uniform sampler2D surface,clouds,regional,observation;
uniform vec4 observationBounds;
uniform float observationReady,observationFeather;
const float pi=3.14159265359;
vec2 coordinates(vec3 n){
  vec3 v=geographic*n;
  return vec2(atan(-v.z,v.x)/(2.*pi)+.5,asin(clamp(v.y,-1.,1.))/pi+.5);
}
vec3 surfaceColour(vec2 uv){
  vec2 surfaceUV=vec2(uv.x,.5+(uv.y-.5)*surfaceLatitudeScale);
  vec3 base=mix(neutral,texture2D(surface,surfaceUV).rgb,loaded.x);
  if(earth>.5){
    vec2 region=(uv-vec2(75./360.,.5))/vec2(65./360.,55./180.);
    vec2 edge=min(region,1.-region);
    base=mix(base,texture2D(regional,clamp(region,0.,1.)).rgb,loaded.z*smoothstep(0.,.017,min(edge.x,edge.y)));
  }
  return base;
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
    lens:{value:new T.Vector2()},basis:{value:new T.Matrix3()},geographic:{value:new T.Matrix3()},
    sun:{value:new T.Vector3(-.72,.64,.34).normalize()},neutral:{value:new T.Color()},
    surfaceLatitudeScale:{value:1},loaded:{value:new T.Vector3()},height:{value:1},earth:{value:0},
    surface:{value:placeholder as T.Texture},clouds:{value:placeholder as T.Texture},regional:{value:placeholder as T.Texture},
  };
  const shader=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false});
  const quad=new T.Mesh(geometry,shader);quad.frustumCulled=false;scene.add(quad);
  const loader=createCameraTextureLoader(),maps:T.Texture[]=[];
  let phobos:ReturnType<typeof createPhobosCameraPlate>|undefined;
  let generation=0,site:SiteId|undefined,disposed=false;
  const geo=new T.Matrix4();
  function select(next:SiteId){
    site=next;
    const token=++generation;
    uniforms.surface.value=uniforms.clouds.value=uniforms.regional.value=placeholder;
    uniforms.observation.value=placeholder;uniforms.observationReady.value=0;
    phobos?.dispose();phobos=undefined;
    maps.forEach(t=>t.dispose());maps.length=0;
    host.dataset.surface='loading';
    if(next==='phobos'){
      phobos=createPhobosCameraPlate(ready=>{
        if(!disposed&&generation===token){host.dataset.surface=ready?'ready':'unavailable';invalidate();}
      });
      return;
    }
    const earth=next==='earth';
    uniforms.loaded.value.set(0,0,0);
    uniforms.earth.value=earth?1:0;uniforms.surfaceLatitudeScale.value=1;
    uniforms.neutral.value.set(earth?'#344e5b':'#777571');
    let remainingAlbedo=earth?3:1;
    function albedoFailed(){
      if(!disposed&&generation===token&&--remainingAlbedo===0&&!uniforms.loaded.value.x&&!uniforms.loaded.value.z&&!uniforms.observationReady.value){
        host.dataset.surface='unavailable';invalidate();
      }
    }
    function load(key:'surface'|'clouds'|'regional'|'observation',file:string,index?:number,fallback?:string){
      const texture=loader.load('/textures/'+file,map=>{
        if(disposed||generation!==token){map.dispose();return;}
        if(key==='surface')uniforms.surfaceLatitudeScale.value=map.image.naturalWidth/(2*map.image.naturalHeight);
        if(key!=='clouds')map.colorSpace=T.SRGBColorSpace;
        if(key==='surface'||key==='clouds')map.wrapS=T.RepeatWrapping;
        map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
        map.needsUpdate=true;uniforms[key].value=map;
        if(index!==undefined)uniforms.loaded.value.setComponent(index,1);else uniforms.observationReady.value=1;
        if(key!=='clouds')host.dataset.surface='ready';
        invalidate();
      },undefined,()=>{
        if(disposed||generation!==token)return;
        if(fallback)load(key,fallback,index);else if(key!=='clouds')albedoFailed();
      });
      maps.push(texture);
    }
    if(!earth&&renderer.capabilities.maxTextureSize>=4096)load('surface',next+'-orbit.webp',0,next+'.webp');
    else load('surface',next+'.webp',0);
    if(earth){load('observation',atlanticObservation.file+'.webp');load('regional','earth-launch-atlantic.webp',2);load('clouds','earth-clouds.webp',1);}
  }
  return {draw(next:SiteId,view:T.PerspectiveCamera,seconds:number,_rotorBank=0,mode:PhobosView='survey',earthFrame?:EarthFrame,earthBasis?:T.Matrix4){
    if(site!==next)select(next);
    if(next==='phobos'){
      const zoom=Math.tan(27*rad)/Math.tan(view.fov*rad*.5);
      phobos?.draw(renderer,view.aspect,zoom,view.rotation.y,view.rotation.x,mode,seconds);
      return;
    }
    if(!earthFrame||!earthBasis)return;
    const frame=earthFrame,m=geo.elements;
    for(let i=0;i<3;i++){m[i]=frame.right[i];m[4+i]=frame.up[i];m[8+i]=frame.aft[i];}
    uniforms.geographic.value.setFromMatrix4(geo);
    uniforms.basis.value.setFromMatrix4(earthBasis);
    uniforms.height.value=frame.height;uniforms.sun.value.fromArray(frame.sun);
    const half=Math.tan(view.fov*rad*.5);
    uniforms.lens.value.set(half*view.aspect,half);
    renderer.render(scene,screenCamera);
  },dispose(){disposed=true;phobos?.dispose();maps.forEach(t=>t.dispose());placeholder.dispose();shader.dispose();geometry.dispose();}};
}
