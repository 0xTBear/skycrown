// Surface look of every painted model: hand-painted colour, soft wrapped light, sky rim, team recolour, hit flash, frost.
import * as THREE from 'three'; import { sharedTime } from './stage.js';
export const TEAM = [new THREE.Color('#2f7bff'), new THREE.Color('#ff3b30')];
export const NOISE = `float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n31(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`;
/** tex.color: painted colour, alpha = glow. tex.orm: R team cloth, G roughness, B metal. */
export function modelMaterial(tex, team = 0, { glow = 2.2, rim = 1, gain = 1 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: tex.color, normalMap: tex.normal, roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1, envMapIntensity: 1 }); mat.normalScale.set(0.9, 0.9);
  mat.userData.u = { uRed: { value: team ? 1 : 0 }, uGlow: { value: glow }, uGain: { value: gain }, uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uFrost: { value: 0 }, uGhost: { value: 0 }, uDis: { value: 0 }, uDark: { value: 0 }, uRim: { value: (team ? new THREE.Color(1.25, 0.72, 0.5) : new THREE.Color(0.6, 0.9, 1.3)).multiplyScalar(0.8 * rim) }, uTime: sharedTime };
  mat.onBeforeCompile = s => { Object.assign(s.uniforms, mat.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nvWP=(modelMatrix*wq).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform vec3 uRim; uniform vec4 uFlash; uniform float uRed,uGlow,uGain,uFrost,uGhost,uTime,uDis,uDark; vec3 gBase; float gGlow;\n${NOISE}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uGhost>.9){ivec2 gp=ivec2(gl_FragCoord.xy)&1; if(gp.x==gp.y)discard;}')
      .replace('#include <map_fragment>', `vec4 tx=texture2D(map,vMapUv); vec3 cc=tx.rgb*uGain; gGlow=tx.a; float tm=texture2D(roughnessMap,vRoughnessMapUv).r;
        cc=mix(cc,vec3(cc.b*1.28+cc.g*.1,mix(cc.r,cc.g,.3)*.8,cc.r*.95+cc.g*.06),smoothstep(.25,.75,tm)*uRed); if(uDark>0.){float so=n31(vWP*1.6)*.6+n31(vWP*5.2)*.4,sk=smoothstep(.78-uDark*.62,.98-uDark*.62,so); cc=mix(cc,cc*vec3(.2,.17,.19),sk*.88); gGlow=max(gGlow*(1.-sk),0.);} diffuseColor.rgb=cc; gBase=cc;
        if(uFrost>0.){float fn=n31(vWP*4.)*.6+n31(vWP*13.)*.4,lu=dot(gBase,vec3(.3,.6,.1)); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.12,.42,.9),vec3(.82,.96,1.),clamp(lu*.8+fn*.6,0.,1.)),uFrost*.84);}
        if(uDis>0.){float dn=n31(vWP*5.)*.65+n31(vWP*14.)*.35-uDis; if(dn<0.)discard; gGlow=max(gGlow,smoothstep(.09,0.,dn)*1.5);}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.1,uFrost*.85);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-uFrost;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 L=directionalLights[0].direction; float w=dot(normal,L),sc=smoothstep(-.6,.3,w)*(1.-smoothstep(.0,.7,w)); reflectedLight.directDiffuse+=gBase*directionalLights[0].color*RECIPROCAL_PI*sc*.3; }`)
      .replace('#include <opaque_fragment>', `
        vec3 vdir=normalize(vViewPosition); float ndv=clamp(dot(normal,vdir),0.,1.); vec3 upv=normalize((viewMatrix*vec4(.3,1.,-.7,0.)).xyz); float fr=pow(1.-ndv,2.8);
        outgoingLight+=uRim*fr*smoothstep(-.2,.75,dot(normal,upv))*(.22+gBase*1.2);
        outgoingLight+=gBase*gGlow*uGlow*(1.-uFrost*.7); outgoingLight+=vec3(.25,.6,1.)*uFrost*(fr*1.3+.06);
        if(uDis>0.)outgoingLight+=vec3(1.,.75,.35)*max(0.,gGlow-1.)*3.;
        outgoingLight=mix(outgoingLight,uFlash.rgb*(.75+fr),uFlash.a);
        #include <opaque_fragment>`); };
  mat.customProgramCacheKey = () => 'model'; return mat;
}
