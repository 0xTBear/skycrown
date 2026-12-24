// Renderer, lights, shared materials and the post pipeline (MSAA HDR -> bloom -> tone map/grade).
import * as THREE from 'three';

const PATCH_V = `attribute vec3 aPbr; varying vec3 vPbr; varying vec3 vWPos;`;
const PATCH_F = `varying vec3 vPbr; varying vec3 vWPos; uniform vec4 uFlash; uniform float uFrost; uniform float uGhost; uniform vec3 uRim; uniform float uTime;
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n31(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`;
export const sharedTime = { value: 0 };
/** Vertex-coloured standard material with rim light, hit flash, frost and ghost controls. Clone-cheap: all share one program. */
export function toyMaterial({ rim = 1, side = THREE.FrontSide } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side });
  mat.userData.u = { uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uFrost: { value: 0 }, uGhost: { value: 0 }, uRim: { value: new THREE.Color(0.55, 0.72, 1).multiplyScalar(0.55 * rim) }, uTime: sharedTime };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, mat.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PATCH_V).replace('#include <project_vertex>', '#include <project_vertex>\nvPbr=aPbr; vec4 wpp=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwpp=instanceMatrix*wpp;\n#endif\nvWPos=(modelMatrix*wpp).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PATCH_F)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uGhost>0.){ivec2 gp=ivec2(gl_FragCoord.xy)&1; if(float(gp.x^gp.y)<uGhost*2.-.9&&uGhost>.9)discard;}')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vPbr.x,.12,uFrost*.8);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vPbr.y*(1.-uFrost);')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 baseC=diffuseColor.rgb; if(uFrost>0.){float fn=n31(vWPos*4.)*.6+n31(vWPos*11.)*.4; float lum=dot(baseC,vec3(.3,.6,.1)); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.18,.5,.95),vec3(.85,.97,1.),clamp(lum*.7+fn*.6,0.,1.)),uFrost*.86);}`)
      .replace('#include <opaque_fragment>', `
        vec3 vdir=normalize(vViewPosition); float ndv=clamp(dot(normal,vdir),0.,1.); vec3 upv=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); float fr=pow(1.-ndv,2.6);
        outgoingLight+=uRim*fr*(.35+.65*clamp(dot(normal,upv)*.6+.5,0.,1.))*(.35+baseC*1.3);
        outgoingLight+=baseC*vPbr.z*(1.-uFrost*.7);
        outgoingLight+=vec3(.25,.6,1.)*uFrost*(fr*1.2+.08);
        outgoingLight=mix(outgoingLight,uFlash.rgb*(.75+fr),uFlash.a);
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'toy';
  mat.fresh = () => { const c = toyMaterial({ rim, side }); return c; };
  return mat;
}

const VS = `varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}`;
const quad = (fs, u) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false });

export class Stage {
  constructor(canvas, { quality = 'high' } = {}) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }); r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(30, 1, 1, 400); this.quality = quality; this.scale = 1; this.size = [1, 1];
    // the sun stands where the painting has it (behind, to the left) and throws the only shadows; a soft key from the camera side models the faces
    const sun = this.sun = new THREE.DirectionalLight('#ffe3b0', 2.6); sun.position.set(-19, 27, -9); sun.castShadow = true; const c = sun.shadow.camera; c.left = -21; c.right = 21; c.top = 21; c.bottom = -21; c.near = 5; c.far = 75; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3; const keyL = this.keyLight = new THREE.DirectionalLight('#fff4e2', 2.1); keyL.position.set(-9, 20, 21); this.scene.add(keyL, keyL.target); this.scene.add(sun, sun.target);
    this.hemi = new THREE.HemisphereLight('#cfe6ff', '#9aa877', 1.0); this.scene.add(this.hemi); this.scene.environment = this.makeEnv(); this.scene.environmentIntensity = 0.62;
    this.fx = { shake: 0, vignette: 0.2, sat: 1.06, tint: new THREE.Vector4(1, 1, 1, 0), flash: 0, bloom: 0.5, dof: 0, focus: 30, blur: 1.6, ao: 0.7 };
    this.cam2 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); this.q.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.q); this.initPost(); this.setQuality(quality);
  }
  makeEnv() {
    const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 32, 16); const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 d; void main(){float y=d.y; vec3 c=mix(vec3(.95,.93,.85),vec3(.25,.55,1.),smoothstep(0.,.8,y)); c=mix(vec3(.28,.36,.16),c,smoothstep(-.12,.06,y)); vec3 s=normalize(vec3(-.47,.8,.34)); c+=vec3(9.,7.6,5.)*smoothstep(.93,.985,dot(d,s)); c+=vec3(1.4)*smoothstep(.75,.95,dot(d,normalize(vec3(.7,.5,-.5)))); gl_FragColor=vec4(c,1.);}' });
    s.add(new THREE.Mesh(g, mat)); const p = new THREE.PMREMGenerator(this.renderer), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
  }
  setQuality(q) {
    this.quality = q; const sm = q === 'low' ? 1024 : q === 'medium' ? 2048 : 4096; this.aoOn = q === 'high'; this.dofOn = q !== 'low'; this.samples = q === 'low' ? 0 : 4; if (this.sun.shadow.mapSize.x !== sm) { this.sun.shadow.mapSize.set(sm, sm); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } this.resize(...this.size, this.dpr || 1);
  }
  initPost() {
    const px = { value: new THREE.Vector2() };
    this.mDown = quad(`varying vec2 v; uniform sampler2D t; uniform vec2 px; uniform float th; void main(){vec3 c=texture2D(t,v).rgb*4.; c+=texture2D(t,v+px*vec2(-1.,-1.)).rgb*2.; c+=texture2D(t,v+px*vec2(1.,-1.)).rgb*2.; c+=texture2D(t,v+px*vec2(-1.,1.)).rgb*2.; c+=texture2D(t,v+px*vec2(1.,1.)).rgb*2.; c/=12.; c=min(c,vec3(12.)); if(th>0.){float l=max(c.r,max(c.g,c.b)); c*=smoothstep(th,th*1.9,l);} gl_FragColor=vec4(c,1.);}`, { t: { value: null }, px, th: { value: 0 } });
    this.mUp = quad(`varying vec2 v; uniform sampler2D t; uniform sampler2D t2; uniform vec2 px; uniform float k; void main(){vec3 c=texture2D(t,v+px*vec2(-1.,0.)).rgb+texture2D(t,v+px*vec2(1.,0.)).rgb+texture2D(t,v+px*vec2(0.,-1.)).rgb+texture2D(t,v+px*vec2(0.,1.)).rgb; c*=2.; c+=texture2D(t,v+px).rgb+texture2D(t,v-px).rgb+texture2D(t,v+px*vec2(1.,-1.)).rgb+texture2D(t,v+px*vec2(-1.,1.)).rgb; gl_FragColor=vec4(texture2D(t2,v).rgb+c/12.*k,1.);}`, { t: { value: null }, t2: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 0.85 } });
    const DEPTH = `uniform sampler2D d; uniform mat4 iP; vec3 vp(vec2 u){vec4 p=iP*vec4(vec3(u,texture2D(d,u).r)*2.-1.,1.);return p.xyz/p.w;}`;
    // contact shadows: scalable ambient obscurance from the depth buffer, half resolution, then an edge-aware blur
    this.mAO = quad(`varying vec2 v; ${DEPTH} uniform vec2 px; uniform float k; void main(){vec3 p=vp(v); if(p.z<-200.){gl_FragColor=vec4(1.,0.,0.,1.);return;} vec3 r=vp(v+vec2(px.x,0.))-p,l=p-vp(v-vec2(px.x,0.)),u=vp(v+vec2(0.,px.y))-p,b=p-vp(v-vec2(0.,px.y)); vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(b.z)?u:b));
      float a0=6.2831*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),R=1.05,sr=k*R/-p.z,s=0.; for(int i=0;i<14;i++){float q=(float(i)+.5)/14.,a=a0+q*6.2831*5.; vec2 o=vec2(cos(a),sin(a))*max(q*sr,1.5*px.y); vec3 w=vp(v+vec2(o.x*px.x/px.y,o.y))-p; float vv=dot(w,w),vn=dot(w,n); float f=max(R*R-vv,0.); s+=f*f*f*max((vn-.012)/(.015+vv),0.);} float A=max(0.,1.-s*5.2/(pow(R,6.)*14.)); float z=clamp(-p.z/200.,0.,1.); gl_FragColor=vec4(A,floor(z*255.)/255.,fract(z*255.),1.);}`, { d: { value: null }, iP: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, k: { value: 1 } });
    this.mAOb = quad(`varying vec2 v; uniform sampler2D t; uniform vec2 dir; float zz(vec4 c){return (c.g+c.b/255.)*200.;} void main(){vec4 c=texture2D(t,v); float z=zz(c),s=c.r*.2,w=.2; for(int i=-4;i<=4;i++){if(i==0)continue; vec4 q=texture2D(t,v+dir*float(i)); float g=exp(-float(i*i)/9.)*.18*max(0.,1.-abs(zz(q)-z)*2.2); s+=q.r*g; w+=g;} gl_FragColor=vec4(s/w,c.gb,1.);}`, { t: { value: null }, dir: { value: new THREE.Vector2() } });
    // menu depth of field: disc blur at half resolution, circle of confusion in alpha
    this.mCoc = quad(`varying vec2 v; uniform sampler2D t; ${DEPTH} uniform float foc,k; void main(){float z=-vp(v).z; float c=clamp((abs(z-foc)-foc*.22)/foc*k,0.,1.); gl_FragColor=vec4(min(texture2D(t,v).rgb,vec3(6.)),c);}`, { t: { value: null }, d: { value: null }, iP: { value: new THREE.Matrix4() }, foc: { value: 30 }, k: { value: 1 } });
    this.mDof = quad(`varying vec2 v; uniform sampler2D t; uniform vec2 px; void main(){vec4 c=texture2D(t,v); vec3 s=c.rgb; float w=1.,m=c.a; for(int i=1;i<34;i++){float q=sqrt(float(i)/34.),a=float(i)*2.39996; vec4 o=texture2D(t,v+vec2(cos(a),sin(a))*q*px*9.); float g=smoothstep(q-.25,q+.05,o.a); s+=o.rgb*g; w+=g; m=max(m,o.a*g*.8);} gl_FragColor=vec4(s/w,m);}`, { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.mOut = quad(`varying vec2 v; uniform sampler2D t; uniform sampler2D b,ao,df; uniform vec2 px; uniform float bloom,vig,sat,flash,raw,time,aoK,dofK; uniform vec4 tint;
      vec3 neutral(vec3 c){const float s=.8-.04,d=.15; float x=min(c.r,min(c.g,c.b)); float o=x<.08?x-6.25*x*x:.04; c-=o; float p=max(c.r,max(c.g,c.b)); if(p<s)return c; float e=1.-s; float np=1.-e*e/(p+e-s); c*=np/p; float g=1.-1./(d*(p-np)+1.); return mix(c,vec3(np),g);}
      void main(){vec4 s=texture2D(t,v); vec3 c=s.rgb;
      if(raw<.5){vec3 n=min(texture2D(t,v+vec2(px.x,0.)).rgb,3.)+min(texture2D(t,v-vec2(px.x,0.)).rgb,3.)+min(texture2D(t,v+vec2(0.,px.y)).rgb,3.)+min(texture2D(t,v-vec2(0.,px.y)).rgb,3.); vec3 e=min(c,3.)*4.-n; c=max(c+clamp(e*.11,-.06,.06),0.);}
      if(aoK>0.){float o=texture2D(ao,v).r,l=dot(c,vec3(.3,.6,.1)); o=mix(1.,o,aoK*(1.-smoothstep(.7,1.6,l))); c*=mix(vec3(.1,.075,.17),vec3(1.),o);} if(dofK>0.){vec4 q=texture2D(df,v); c=mix(c,q.rgb,smoothstep(.02,.35,q.a)*dofK);}
      c+=texture2D(b,v).rgb*bloom; c=neutral(c*.92); float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,sat),0.); if(raw<.5)c*=mix(vec3(.955,.975,1.07),vec3(1.025,1.004,.965),smoothstep(.05,.7,l)); c=mix(c,c*tint.rgb,tint.a); c=mix(c,vec3(1.),flash);
      vec2 q=v-.5; c*=1.-vig*smoothstep(.25,.85,length(q*vec2(1.,.95)))*(1.-raw); c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); c=mix(c,c*c*(3.-2.*c),.12);
      float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23)))*43758.5); gl_FragColor=vec4(c+(n-.5)/255.,mix(1.,s.a,raw));}`, { t: { value: null }, b: { value: null }, bloom: { value: 0.5 }, vig: { value: 0.3 }, sat: { value: 1.1 }, flash: { value: 0 }, raw: { value: 0 }, time: { value: 0 }, tint: { value: this.fx.tint }, ao: { value: null }, df: { value: null }, px: { value: new THREE.Vector2() }, aoK: { value: 0 }, dofK: { value: 0 } });
  }
  resize(w, h, dpr = 1) {
    this.size = [w, h]; this.dpr = dpr; const k = dpr * this.scale, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)); this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.rt && this.rt.width === W && this.rt.height === H && this.rt.samples === this.samples) return; this.rt?.dispose(); this.mips?.forEach(m => m.dispose()); const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(W, H, { ...o, depthBuffer: true, samples: this.samples }); this.rt.depthTexture?.dispose(); const dt = this.rt.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = THREE.NearestFilter; this.half?.forEach(m => m.dispose()); const hw = Math.max(2, W >> 1), hh = Math.max(2, H >> 1), u8 = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.half = [new THREE.WebGLRenderTarget(hw, hh, u8), new THREE.WebGLRenderTarget(hw, hh, u8), new THREE.WebGLRenderTarget(hw, hh, o), new THREE.WebGLRenderTarget(hw, hh, o)]; this.mips = []; let a = W, b = H; for (let i = 0; i < 5; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.mips.push(new THREE.WebGLRenderTarget(a, b, o), new THREE.WebGLRenderTarget(a, b, o)); }
  }
  pass(mat, target) { this.q.material = mat; this.renderer.setRenderTarget(target); this.renderer.render(this.qs, this.cam2); }
  render(scene = this.scene, camera = this.camera) {
    const r = this.renderer; r.info.reset(); r.setRenderTarget(this.rt); r.clear(); r.render(scene, camera); const D = this.mDown.uniforms, U = this.mUp.uniforms, n = 5; let src = this.rt; const [a0, a1, d0, d1] = this.half, ao = this.aoOn && this.fx.ao > 0, dof = this.dofOn && this.fx.dof > 0.01, O = this.mOut.uniforms;
    if (ao) { const A = this.mAO.uniforms, B = this.mAOb.uniforms; A.d.value = this.rt.depthTexture; A.iP.value.copy(camera.projectionMatrixInverse); A.px.value.set(1 / a0.width, 1 / a0.height); A.k.value = camera.projectionMatrix.elements[5] * 0.5; this.pass(this.mAO, a0); B.t.value = a0.texture; B.dir.value.set(1 / a0.width, 0); this.pass(this.mAOb, a1); B.t.value = a1.texture; B.dir.value.set(0, 1 / a0.height); this.pass(this.mAOb, a0); }
    if (dof) { const C = this.mCoc.uniforms, F = this.mDof.uniforms; C.t.value = this.rt.texture; C.d.value = this.rt.depthTexture; C.iP.value.copy(camera.projectionMatrixInverse); C.foc.value = this.fx.focus; C.k.value = this.fx.blur; this.pass(this.mCoc, d0); F.t.value = d0.texture; F.px.value.set(d0.height / 540 / d0.width, d0.height / 540 / d0.height); this.pass(this.mDof, d1); }
    O.ao.value = a0.texture; O.aoK.value = ao ? this.fx.ao : 0; O.df.value = d1.texture; O.dofK.value = dof ? Math.min(1, this.fx.dof) : 0; O.px.value.set(1 / this.rt.width, 1 / this.rt.height);
    for (let i = 0; i < n; i++) { D.t.value = src.texture; D.px.value.set(1 / src.width, 1 / src.height); D.th.value = i === 0 ? 1.15 : 0; this.pass(this.mDown, this.mips[i * 2]); src = this.mips[i * 2]; }
    for (let i = n - 2; i >= 0; i--) { U.t.value = src.texture; U.t2.value = this.mips[i * 2].texture; U.px.value.set(1 / src.width, 1 / src.height); this.pass(this.mUp, this.mips[i * 2 + 1]); src = this.mips[i * 2 + 1]; }
    O.t.value = this.rt.texture; O.b.value = src.texture; O.bloom.value = this.fx.bloom; O.vig.value = this.fx.vignette; O.sat.value = this.fx.sat; O.flash.value = this.fx.flash; O.raw.value = 0; this.pass(this.mOut, null);
  }
  /** Render a scene to a fresh 2D canvas (used for card art). Transparent where nothing is drawn. */
  snapshot(scene, camera, w, h) {
    const r = this.renderer, a = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }), b = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }); const cc = new THREE.Color(); r.getClearColor(cc); const ca = r.getClearAlpha(); r.setClearColor(0, 0); r.setRenderTarget(a); r.clear(); r.render(scene, camera);
    const O = this.mOut.uniforms; O.t.value = a.texture; O.aoK.value = O.dofK.value = 0; O.bloom.value = 0; O.vig.value = 0; O.sat.value = 1.15; O.flash.value = 0; O.raw.value = 1; this.pass(this.mOut, b); const px = new Uint8Array(w * h * 4); r.readRenderTargetPixels(b, 0, 0, w, h, px); r.setRenderTarget(null); r.setClearColor(cc, ca); a.dispose(); b.dispose();
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h); for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const s = ((h - 1 - y) * w + i) * 4, d = (y * w + i) * 4; im.data[d] = px[s]; im.data[d + 1] = px[s + 1]; im.data[d + 2] = px[s + 2]; im.data[d + 3] = px[s + 3]; } x.putImageData(im, 0, 0); return c;
  }
}
