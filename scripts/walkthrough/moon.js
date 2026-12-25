// The Moon, in relief. Drawn, not photographed: the seas, the rings of Orientale and
// the named craters sit at their real coordinates, and the small craters are made up.
// One slow pass works out the ground for a view; light then moves over it for free.
const SEAS = [
  [33, -16, 19],
  [28, 18, 11.5],
  [8, 31, 13],
  [17, 59, 8.5],
  [-8, 51, 11],
  [-15, 35, 6],
  [-21, -17, 11],
  [-24, -39, 7],
  [18, -57, 17],
  [0, -48, 16],
  [36, -58, 10],
  [-10, -24, 8],
  [57, -22, 6],
  [57, -2, 6],
  [57, 18, 6],
  [54, 36, 5],
  [13, 4, 4.5],
  [7, -31, 9],
  [-19.4, -92.8, 5.5],
  [-5, -68, 3],
  [27, 148, 5],
  [-20, 129, 3],
  [-1, 87, 6],
  [13, 86, 6],
  [45, -30, 6],
];
// latitude, longitude, radius in degrees, how bright its rays are
const CRATERS = [
  [-43.3, -11.4, 1.45, 1],
  [9.6, -20.1, 1.55, .7],
  [8.1, -38, .55, .55],
  [23.7, -47.4, .7, 1],
  [24.7, -49.3, .6, 0],
  [16, 47, .5, .6],
  [-9, 61, 2.2, .15],
  [51.6, -9.4, 1.7, 0],
  [-58.4, -14.4, 3.8, 0],
  [-9.3, -1.9, 2.6, 0],
  [-13.7, -3.2, 1.8, 0],
  [-18.2, -1.9, 1.6, 0],
  [-11.4, 26.4, 1.7, 0],
  [-13.2, 24, 1.6, 0],
  [-25.3, 60.4, 3, 0],
  [-44.4, -54.6, 3.8, 0],
  [-50, -6.2, 2.7, 0],
  [-89.7, 0, .4, 0],
  [-41, 14, 2.1, 0],
  [14.5, -11.3, 1, 0],
  [29.7, -4, 1.3, 0],
  [-17.5, -40, 1.8, 0],
  [46.7, 44.4, 1.4, 0],
  [50.2, 17.4, 1.4, 0],
  [-21.5, 33.2, 1.6, 0],
  [-88, 40, .9, 0],
  [-86.5, -60, 1.7, 0],
  [-85, 20, 1.8, 0],
  [-84, -140, 1.7, 0],
  [88.5, 30, .9, 0],
  [86, -60, 1.8, 0],
  [84.5, 80, 1.5, 0],
  [88, 150, 1, 0],
  [73, -10, 2.4, 0],
  [63.5, 63, 2.9, 0],
  [-66, -69, 3.4, 0],
  [-29.9, -13.5, 1, 0],
  [21, 30.2, .25, 0],
  [21.7, 28.9, .5, 0],
  [26.7, 31, .7, 0],
];
const rad = Math.PI / 180,
  dirOf = (
    lat,
    lon,
  ) => [Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad), Math.cos(lat * rad) * Math.cos(lon * rad)];
const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p; gl_Position = vec4(p, 0., 1.); }`;
const GROUND = `#version 300 es
precision highp float; in vec2 uv; layout(location=0) out vec4 o;
uniform mat3 turn; uniform vec3 globe; uniform float aspect, grain, relief;
uniform vec4 seas[${SEAS.length}]; uniform vec4 pits[${CRATERS.length}]; uniform float rays[${CRATERS.length}]; uniform vec4 mine; uniform vec3 mineLook;
vec3 h3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float r=0.; for(int k=0;k<8;k++){ vec3 g=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,g); r+=w.x*w.y*w.z*h3(i+g).x; } return r; }
float fbm(vec3 p){ float a=.5,r=0.; for(int i=0;i<5;i++){ r+=a*n3(p); p=p*2.03+7.; a*=.5; } return r; }
float bowl(float t, float flat_){ float rim=exp(-pow(max(0.,abs(t-1.)),1.4)*(t<1.?16.:5.)); float in_=t<1.?max(-1.,(t*t-1.)*flat_):0.; return in_*.62+rim*.3*smoothstep(2.2,1.,t); }
float field(vec3 p, float f, float keep){ vec3 q=p*f, c=floor(q); float r=0.; for(int k=0;k<27;k++){ vec3 g=c+vec3(k%3,(k/3)%3,k/9)-1.; vec3 h=h3(g); if(h.z>keep) continue; vec3 m=g+.25+.5*h3(g+17.); float s=.14+.34*h.x*h.x; float d=length(q-m)/s; if(d<2.2) r+=bowl(d,1.4)*s*(.5+.5*h.y); } return r/f; }
float sea(vec3 p){ float w=(fbm(p*3.2)-.5)*.34+(fbm(p*11.+3.)-.5)*.13; float s=0.; for(int i=0;i<${SEAS.length};i++){ float d=acos(clamp(dot(p,seas[i].xyz),-1.,1.))+w*(.4+seas[i].w*3.); s=1.-(1.-s)*(1.-smoothstep(seas[i].w*1.1+.012,seas[i].w*.82-.012,d)); } return s; }
vec2 around(vec3 p, vec3 c){ vec3 a=normalize(cross(c,vec3(.3,.9,.2))); vec3 t=p-c*dot(p,c); return normalize(vec2(dot(t,a),dot(t,cross(c,a)))+1e-9); }
float ground(vec3 p, float s){ float keep=mix(.62,.14,s);
  float h=(fbm(p*6.)-.5)*.05*(1.-.85*s)-s*.012; h+=field(p,5.,mix(.5,.0,s))*.42; h+=field(p,11.,keep)*.6; h+=field(p,25.,keep)*.75; h+=field(p,57.,keep)*.85; h+=field(p,130.,keep+.1)*.9;
  if(grain>1.5) h+=field(p,290.,keep+.1)*.9;
  for(int i=0;i<${CRATERS.length};i++){ float d=acos(clamp(dot(p,pits[i].xyz),-1.,1.))/pits[i].w; if(d<2.3){ h+=bowl(d,2.6)*pits[i].w*.34; if(d<.22) h+=(1.-d/.22)*pits[i].w*.12; } }
  if(mine.w>0.){ float a=acos(clamp(dot(p,mine.xyz),-1.,1.))/mine.w; if(a<2.4){ vec2 g=around(p,mine.xyz); float d=a*(1.+(n3(vec3(g*2.2,mineLook.x))-.5)*.09+(n3(vec3(g*7.,mineLook.x))-.5)*.05); h+=bowl(d,2.2)*mine.w*.6; h+=exp(-pow((d-mineLook.z)*11.,2.))*mine.w*.03; float k=length(vec2(d*g.x-.05,d*g.y+.03)); if(k<.26) h+=(1.-k/.26)*mine.w*.17*(.6+.8*n3(p*400.)); } }
  vec3 ori=vec3(${
  dirOf(-19.4, -92.8).map((n) => n.toFixed(5)).join(',')
}); float a=acos(clamp(dot(p,ori),-1.,1.))*57.2958+(fbm(p*14.)-.5)*1.6; if(a<24.){ h+=(exp(-pow(a-15.4,2.)*.9)*1.1+exp(-pow(a-10.,2.)*.8)*.75+exp(-pow(a-7.4,2.)*1.1)*.5)*.0075; if(a<15.) h-=.004*(1.-a/15.); }
  return h; }
void main(){ vec2 v=vec2(uv.x*aspect,uv.y); vec2 q=(v-globe.xy)/globe.z; float r2=dot(q,q); if(r2>=1.){ o=vec4(0.,0.,-9.,sqrt(r2)); return; }
  vec3 n=vec3(q,sqrt(1.-r2)); vec3 p=turn*n; float s=sea(p); float e=.0011/globe.z*(grain>1.5?1.3:2.2); vec3 up=abs(n.y)>.9?vec3(1,0,0):vec3(0,1,0); vec3 tx=normalize(cross(up,n)), ty=cross(n,tx);
  float h=ground(p,s), hx=ground(normalize(p+turn*tx*e),s), hy=ground(normalize(p+turn*ty*e),s);
  vec3 m=normalize(n-(tx*(hx-h)+ty*(hy-h))/e*relief);
  float al=mix(.66,.27,s)+(fbm(p*3.+5.)-.5)*mix(.2,.16,s)+(fbm(p*16.)-.5)*.13+(fbm(p*70.)-.5)*.07;
  for(int i=0;i<${CRATERS.length};i++) if(rays[i]>0.){ float d=acos(clamp(dot(p,pits[i].xyz),-1.,1.))/pits[i].w; vec3 t=normalize(p-pits[i].xyz*dot(p,pits[i].xyz)); vec3 a=normalize(cross(pits[i].xyz,vec3(.3,.9,.2))); float g=atan(dot(t,cross(pits[i].xyz,a)),dot(t,a)); float w=pow(n3(vec3(cos(g)*4.,sin(g)*4.,float(i)*9.)),2.4)*1.9+pow(n3(vec3(cos(g)*13.,sin(g)*13.,float(i))),4.)*1.6; al+=rays[i]*(.34*exp(-d*.75)+w*.42*exp(-d*.1)*smoothstep(.8,2.5,d)); }
  if(mine.w>0.){ float d=acos(clamp(dot(p,mine.xyz),-1.,1.))/mine.w; vec2 g=around(p,mine.xyz); float n=mineLook.y; float w=pow(n3(vec3(g*n,mineLook.x*3.)),3.2)*3.4+pow(n3(vec3(g*n*3.3,mineLook.x*7.)),5.)*2.6; float reach=.09+.16*n3(vec3(g*n*.8,mineLook.x*11.)); al*=1.-.42*exp(-d*.13); al+=.3*exp(-abs(d-.9)*1.6)+w*.74*exp(-d*reach)*smoothstep(.9,1.8,d); }
  o=vec4(m.xy, h, clamp(al,.08,1.5)); }`;
const LIGHT = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D g; uniform vec3 sun; uniform vec3 globe; uniform float aspect, shine, thick; uniform vec3 tint;
void main(){ vec4 t=texture(g,uv*.5+.5); vec2 v=vec2(uv.x*aspect,uv.y); vec2 q=(v-globe.xy)/globe.z; float r2=dot(q,q); vec3 L=normalize(sun);
  if(t.z<-5.){ float d=sqrt(r2)-1.; vec2 k=q/sqrt(r2); float lit=smoothstep(-.35,.8,dot(vec3(k,0.),L)); float a=exp(-d*globe.z*9.)*.16*lit; o=vec4(tint*a,a); return; }
  float nz=sqrt(max(0.,1.-r2)); vec3 n=vec3(q,nz); vec3 m=vec3(t.xy,sqrt(max(0.,1.-dot(t.xy,t.xy))));
  float mu0=dot(m,L), base=dot(n,L), mu=max(m.z,.05); float day=smoothstep(-.06,.10,base);
  float sh=1.; if(base>-.1){ vec3 lt=L-n*base; vec2 st=lt.xy*.052/float(16); float rise=max(base,.03)*.052/16.; for(int i=1;i<=16;i++){ vec2 w=(v+st*globe.z*float(i))/vec2(aspect,1.); float hh=texture(g,w*.5+.5).z; if(hh<-5.) break; float over=hh-(t.z+rise*float(i)+.0006); sh=min(sh,1.-smoothstep(0.,.0035,over)); } }
  float I=max(mu0,0.)/(max(mu0,0.)+mu)*2.; I=mix(I,max(mu0,0.),.45)*day*mix(.12,1.,sh);
  vec3 c=t.w*(I*1.32*tint+shine*vec3(.32,.42,.62)*(.35+.65*nz)); c=1.-exp(-c*1.35); c=pow(c,vec3(1.12))*1.12; float edge=smoothstep(1.,1.-.006/globe.z,sqrt(r2)); o=vec4(c*edge,edge); }`;
const shader = (gl, type, src) => {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
  return s;
};
/* A view of the Moon on a canvas. site: [lat, lon] to look at; globe: [x, y, radius] in half
   heights; at: where on the canvas the site sits, same units. light([x,y,z]) redraws. */
function createMoon(
  canvas,
  {
    site = [0, 0],
    globe = [0, 0, 0.9],
    at = [globe[0], globe[1]],
    shine = 0.02,
    tint = [1, 0.985, 0.96],
    fine = false,
    relief = fine ? 1.25 : 0.9,
  } = {},
) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');
  const make = (f) => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, f));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return p;
  };
  const w = canvas.width, h = canvas.height, aspect = w / h, u = (p, n) => gl.getUniformLocation(p, n);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // Turn the globe so the site faces out at the chosen point, north up.
  const q = [(at[0] - globe[0]) / globe[2], (at[1] - globe[1]) / globe[2]],
    out = [...q, Math.sqrt(Math.max(0, 1 - q[0] ** 2 - q[1] ** 2))];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm = (a) => {
      const l = Math.hypot(...a);
      return a.map((x) => x / l);
    };
  const frame = (d) => {
    const e = norm(cross(Math.abs(d[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0], d));
    return [e, cross(d, e), d];
  };
  const A = frame(out), B = frame(dirOf(...site)), turn = new Float32Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) turn[c * 3 + r] = A[0][c] * B[0][r] + A[1][c] * B[1][r] + A[2][c] * B[2][r];
  }
  const ground = make(GROUND), tex = gl.createTexture(), fb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
  for (
    const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [
      gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE,
    ], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
  ) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, w, h);
  gl.useProgram(ground);
  gl.uniformMatrix3fv(u(ground, 'turn'), false, turn);
  gl.uniform3f(u(ground, 'globe'), ...globe);
  gl.uniform1f(u(ground, 'aspect'), aspect);
  gl.uniform1f(u(ground, 'grain'), fine ? 2 : 1);
  gl.uniform1f(u(ground, 'relief'), relief);
  gl.uniform4fv(u(ground, 'seas'), SEAS.flatMap(([a, b, r]) => [...dirOf(a, b), r * rad]));
  gl.uniform4fv(u(ground, 'pits'), CRATERS.flatMap(([a, b, r]) => [...dirOf(a, b), r * rad]));
  gl.uniform1fv(u(ground, 'rays'), CRATERS.map((c) => c[3]));
  const survey = () => {
    gl.useProgram(ground);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  };
  survey();
  const lit = make(LIGHT);
  gl.useProgram(lit);
  gl.uniform3f(u(lit, 'globe'), ...globe);
  gl.uniform1f(u(lit, 'aspect'), aspect);
  gl.uniform1f(u(lit, 'shine'), shine);
  gl.uniform3f(u(lit, 'tint'), ...tint);
  const sun = u(lit, 'sun');
  // Where on the Moon a point of the picture is.
  const spotAt = (x, y) => {
    const q = [(x - globe[0]) / globe[2], (y - globe[1]) / globe[2]],
      n = [...q, Math.sqrt(Math.max(0, 1 - q[0] ** 2 - q[1] ** 2))];
    return [0, 1, 2].map((r) => n[0] * turn[r] + n[1] * turn[3 + r] + n[2] * turn[6 + r]);
  };
  // A crater of your own: how it looks comes from three numbers.
  const strike = (dir, r, look) => {
    gl.useProgram(ground);
    gl.uniform4f(u(ground, 'mine'), ...dir, r * rad);
    gl.uniform3f(u(ground, 'mineLook'), ...look);
    survey();
    gl.useProgram(lit);
  };
  return {
    spotAt,
    strike,
    light(d) {
      gl.uniform3f(sun, ...d);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
/* Tonight's Moon: 0 new, 0.5 full. Good to about half a day. */
function moonPhase(date = new Date()) {
  const d = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5,
    age = ((d / 29.530588853) % 1 + 1) % 1,
    lit = (1 - Math.cos(age * 2 * Math.PI)) / 2;
  const name = lit < 0.02
    ? 'New Moon'
    : lit > 0.98
    ? 'Full Moon'
    : Math.abs(lit - 0.5) < 0.06
    ? (age < 0.5 ? 'First quarter' : 'Last quarter')
    : `${age < 0.5 ? 'Waxing' : 'Waning'} ${lit < 0.5 ? 'crescent' : 'gibbous'}`;
  const a = age * 2 * Math.PI;
  return { age, lit, name, sun: [Math.sin(a), 0.03, -Math.cos(a)] };
}
