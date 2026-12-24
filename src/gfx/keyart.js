// Living illustrations for the menus and results: a painting with a depth map, swaying in 2.5D, with light shafts and drifting embers.
import * as THREE from 'three'; import { texture } from './model.js';
const FS = `varying vec2 v; uniform sampler2D tA,tD; uniform vec2 uRes,uImg,uSway,uFocus; uniform float uTime,uAlpha,uBlur,uDim,uZoom,uEmber,uShaft,uLift; uniform vec3 uEmberC;
float h(float n){return fract(sin(n*127.1)*43758.5453);}
float D(vec2 p){return texture2D(tD,p).r;}
void main(){
  float ra=uRes.x/uRes.y,ia=uImg.x/uImg.y,rl=ra/(1.-uLift),vy=max((v.y-uLift)/(1.-uLift),0.); vec2 s=rl>ia?vec2(1.,ia/rl):vec2(rl/ia,1.); s/=uZoom; vec2 c=clamp(uFocus,s*.5,1.-s*.5); vec2 uv=c+(vec2(v.x,1.-vy)-.5)*s;
  // march through the depth map so near things slide in front of far ones without tearing
  vec2 dir=uSway; float st=1./14.,z=1.; vec2 q=uv; for(int i=0;i<14;i++){q=uv+dir*(z-.45); if(D(q)>=z)break; z-=st;} float z0=z+st,d0=D(uv+dir*(z0-.45))-z0,d1=D(q)-z; float k=clamp(d1/(d1-d0+1e-4),0.,1.); q=mix(q,uv+dir*(z0-.45),k);
  vec3 col; if(uBlur>.01){col=vec3(0.); float w=0.; for(int i=0;i<20;i++){float a=float(i)*2.39996,r=sqrt(float(i)/20.)*uBlur*.028; col+=textureLod(tA,q+vec2(cos(a),sin(a)*ia)*r,uBlur*5.5).rgb; w+=1.;} col/=w;} else col=texture2D(tA,q).rgb;
  vec2 p=vec2((v.x-.5)*ra,v.y-.5); float dz=D(q);
  float an=atan(p.x+.55*ra,-(p.y-.85)); float sh=.5+.5*sin(an*17.+uTime*.12)*sin(an*31.-uTime*.09); col+=vec3(1.,.86,.6)*sh*sh*uShaft*(1.-dz*.7)*smoothstep(1.6,.1,length(p-vec2(-.55*ra,.7)));
  if(uEmber>0.)for(int i=0;i<34;i++){float f=float(i),r1=h(f+1.),r2=h(f+7.3),r3=h(f+13.7),sp=.018+.05*r2,t=fract(uTime*sp+r1); vec2 e=vec2((r3-.5)*ra*1.15+sin(uTime*(.4+r1)+f)*.06+uSway.x*(1.+r2*3.)*3.,t*1.25-.62); float sz=mix(.0016,.006,r2*r2); float g=exp(-dot(p-e,p-e)/(sz*sz)); float hz=exp(-dot(p-e,p-e)/(sz*sz*26.))*.16; col+=uEmberC*(g*1.6+hz)*uEmber*smoothstep(0.,.12,t)*smoothstep(1.,.6,t)*(.6+.4*sin(uTime*3.*(r1+.4)+f));}
  if(uLift>0.)col=mix(vec3(.004,.011,.05),col,smoothstep(uLift*.6,uLift*1.5,v.y));
  col*=1.-uDim; vec2 b=v-.5; col*=1.-.42*smoothstep(.35,.95,length(b*vec2(1.05,1.)));
  gl_FragColor=vec4(pow(max(col,0.),vec3(1./2.2)),uAlpha);
}`;
export class KeyArt {
  constructor(stage, get, sizes) {
    this.stage = stage; this.get = get; this.sizes = sizes; this.tex = {}; this.cur = null; this.alpha = 0; this.goal = 0; this.blur = this.dim = 0; this.blurT = this.dimT = 0; this.p = [0, 0]; this.pt = [0, 0]; this.t = 0; this.zoom = 1.06; this.f = [0.5, 0.5];
    this.mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tA: { value: null }, tD: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uImg: { value: new THREE.Vector2(1, 1) }, uSway: { value: new THREE.Vector2() }, uFocus: { value: new THREE.Vector2(0.5, 0.5) }, uTime: { value: 0 }, uAlpha: { value: 1 }, uBlur: { value: 0 }, uDim: { value: 0 }, uZoom: { value: 1.06 }, uEmber: { value: 1 }, uShaft: { value: 0.16 }, uLift: { value: 0 }, uEmberC: { value: new THREE.Color(1, 0.75, 0.35) } } });
    addEventListener('pointermove', e => { this.pt = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; }, { passive: true });
  }
  name(n) { return n === 'title' ? (innerWidth / innerHeight > 0.95 ? 'title_w' : 'title_p') : n; }
  async load(n) { n = this.name(n); return this.tex[n] ||= Promise.all([this.get(`key/${n}.webp`), this.get(`key/${n}_d.webp`)]).then(async ([a, d]) => { const r = { n, a: await texture(a, { srgb: true, aniso: 1 }), d: await texture(d, { mip: false }) }; this.tex[n].v = r; return r; }).catch(e => { delete this.tex[n]; throw e; }); }
  /** Fetch paintings ahead of time; a failure here is harmless, show() tries again. */
  ahead(...n) { for (const k of n) this.load(k).catch(() => {}); }
  /** Fade a painting in over whatever is on screen. */
  async show(n, { blur = 0, dim = 0, now = false } = {}) { this.want = n; let r; try { r = await this.load(n); } catch { return; } if (this.want !== n) return; this.cur = r; const s = this.sizes[r.n] || {}; this.f = s.focus || [0.5, 0.5]; this.fw = s.wide || this.f; this.mat.uniforms.uEmberC.value.set(...(s.ember || [1, 0.75, 0.35])); this.mat.uniforms.uShaft.value = s.shaft ?? 0.16; this.goal = 1; this.look(blur, dim); if (now) { this.alpha = 1; this.blur = blur; this.dim = dim; } }
  look(blur, dim) { this.blurT = blur; this.dimT = dim; } hide(now) { this.want = null; this.goal = 0; if (now) this.alpha = 0; }
  resize() { if (this.want === 'title' && this.cur && this.cur.n !== this.name('title')) this.show('title', { blur: this.blurT, dim: this.dimT, now: true }); }
  get solid() { return this.alpha > 0.995; }
  render(dt) {
    this.t += dt; this.alpha += Math.sign(this.goal - this.alpha) * Math.min(Math.abs(this.goal - this.alpha), dt * 1.6); if (this.alpha <= 0 || !this.cur) return false; const k = Math.min(1, dt * 5), u = this.mat.uniforms, { a, d } = this.cur, r = this.stage.renderer; this.blur += (this.blurT - this.blur) * k; this.dim += (this.dimT - this.dim) * k; for (const i of [0, 1]) this.p[i] += (this.pt[i] - this.p[i]) * Math.min(1, dt * 2.5);
    u.tA.value = a; u.tD.value = d; u.uImg.value.set(a.image.width, a.image.height); u.uRes.value.set(...this.stage.size); const ra = this.stage.size[0] / this.stage.size[1], ia = a.image.width / a.image.height; u.uLift.value = ra > 0.8 ? 0 : ia < 1 ? Math.max(0, Math.min(0.2, 1 - ra / ia)) : 0.3; const amp = 0.011; u.uSway.value.set((Math.sin(this.t * 0.42) * 0.8 + this.p[0] * 0.9) * amp, (Math.cos(this.t * 0.31) * 0.45 + this.p[1] * 0.6) * amp); const f = ra > 1.95 ? this.fw : this.f; u.uFocus.value.set(f[0] + this.p[0] * 0.006, f[1]); u.uTime.value = this.t; u.uAlpha.value = this.alpha; u.uBlur.value = this.blur; u.uDim.value = this.dim; u.uZoom.value = 1.05 + Math.sin(this.t * 0.17) * 0.012;
    const ac = r.autoClear; r.autoClear = false; this.stage.q.material = this.mat; r.setRenderTarget(null); r.render(this.stage.qs, this.stage.cam2); r.autoClear = ac; return true;
  }
}
