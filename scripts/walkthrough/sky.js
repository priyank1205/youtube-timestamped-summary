// The Moon behind the words. The whole ground is worked out once, on a map, so the globe can
// turn, light up and be flown into at the cost of one picture. The same light goes everywhere:
// the Sun stands where your pointer is.
const SKY_W = 4096, SKY_H = 2048, SKY_ROWS = 64;
const SKY_MAP = GROUND.slice(0, GROUND.indexOf('void main()')).replace(
  '(fbm(p*3.2)-.5)*.34+(fbm(p*11.+3.)-.5)*.13',
  '(fbm(p*2.6+2.)-.5)*.62+(fbm(p*8.+3.)-.5)*.3+(fbm(p*27.)-.5)*.07',
).replace(
  'smoothstep(seas[i].w*1.1+.012,seas[i].w*.82-.012,d)',
  'smoothstep(seas[i].w*1.16+.02,seas[i].w*.86-.014,d)',
) +
  `void main(){ float lon=uv.x*3.14159265, lat=uv.y*1.57079633; vec3 p=vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon)), tx=vec3(cos(lon),0.,-sin(lon)), ty=vec3(-sin(lat)*sin(lon),cos(lat),-sin(lat)*cos(lon)); float s=sea(p), e=.0016;
  float h=ground(p,s), hx=ground(normalize(p+tx*e),s), hy=ground(normalize(p+ty*e),s); vec3 m=normalize(p-(tx*(hx-h)+ty*(hy-h))/e*relief);
` + GROUND.slice(GROUND.indexOf('  float al='), GROUND.indexOf('  o=vec4(m.xy')) + ' o=vec4(m, clamp(al,.08,1.5)); }';
const SKY = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D map; uniform mat3 turn; uniform vec3 globe, sun, key, fill; uniform float aspect, px, time, shine, stars, ecl, dia, bare, noon; uniform vec4 spots[8]; uniform vec4 aim; uniform sampler2D glow; uniform mat3 town; uniform float towns;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float field(vec2 v, float f, float keep){ vec2 g=v*f, c=floor(g); float k=h1(c+f); if(k>keep) return 0.; vec2 at=c+.2+.6*vec2(h1(c+3.1),h1(c+7.7)); float d=length(g-at)/f*px; float size=.55+1.1*pow(h1(c+1.7),6.); return exp(-d*d/(size*size*1.6))*(.25+.75*h1(c+5.3))*(.78+.22*sin(time*(.6+h1(c)*1.7)+k*90.)); }
void main(){ vec2 v=vec2(uv.x*aspect,uv.y), q=(v-globe.xy)/globe.z; float r=length(q); vec3 L=normalize(sun), c=vec3(0.); vec4 D=vec4(0.); float edge=smoothstep(1.,1.-1.6/(globe.z*px),r);
  if(r>.98){ vec2 k=q/r; float d=max(r-1.,0.); vec2 w=v+globe.xy*.03; float st=field(w,5.,.2)+field(w+9.,11.,.16)*.6+field(w+31.,24.,.11)*.36; c+=st*stars*vec3(.9,.94,1.);
    float lit=smoothstep(-.45,.9,dot(vec3(k,0.),L)); c+=mix(vec3(.62,.72,1.),key,smoothstep(.02,.3,length(key-vec3(1.,.985,.96))))*(exp(-d*globe.z*7.)*.13+exp(-d*globe.z*42.)*.3)*lit*lit*(1.-ecl)*(1.-bare);
    if(ecl>.001){ float a=n2(k*2.3+time*.03)*.6+n2(k*5.1-time*.05)*.4, b=n2(k*11.+4.); float s=pow(a,1.6)*1.9; float bright=exp(-d*30.)*1.5+exp(-d*5.2)*(.35+s*.9)+exp(-d*1.75)*s*s*(.5+.5*b)*.42; c+=bright*ecl*mix(vec3(1.,.93,.84),vec3(.72,.83,1.),smoothstep(0.,.5,d)); }
  }
  if(noon>.001&&r>.98){ vec2 k=q/r; float d=max(r-1.,0.), lit=smoothstep(-.3,.9,dot(vec3(k,0.),L)); float A=exp(-d*globe.z*9.)*.3*lit*(1.-ecl); if(ecl>.001){ float a=n2(k*2.3+time*.03)*.6+n2(k*5.1-time*.05)*.4, s=pow(a,1.6)*1.9; A+=ecl*(exp(-d*14.)*.2+exp(-d*4.2)*(.2+s*.14)+exp(-d*1.15)*.24); } A=min(A,1.)*(1.-bare); D=vec4(vec3(A),A); }
  if(r<1.){ float nz=sqrt(1.-r*r); vec3 n=vec3(q,nz), p=turn*n; vec2 t=vec2(atan(p.x,p.z)*.15915494+.5, asin(clamp(p.y,-1.,1.))*.31830989+.5);
    float lod=log2(max(1.,float(${SKY_W})*.15915494/(globe.z*px*max(nz,.22)))); vec4 g=textureLod(map,t,lod); vec3 m=normalize(g.xyz)*turn;
    float mu0=dot(m,L), base=dot(n,L), mu=max(m.z,.05), day=smoothstep(-.05,.12,base); float I=max(mu0,0.)/(max(mu0,0.)+mu)*2.; I=mix(I,max(mu0,0.),.45)*day;
    vec3 F=normalize(vec3(-L.x,-.25,.12)); float back=max(dot(m,F),0.)*pow(smoothstep(1.,.1,nz),1.6); vec3 a=g.w*(I*1.32*key+shine*vec3(.32,.42,.62)*(.35+.65*nz)+fill*back*.95); a=1.-exp(-a*1.35); a=pow(a,vec3(1.12))*1.1;
    for(int i=0;i<8;i++){ float on=spots[i].w*smoothstep(.12,.42,nz); if(on<.004) continue; float d=acos(clamp(dot(p,spots[i].xyz),-1.,1.))*globe.z*px; float s=px/380.; a*=1.-.72*on*exp(-d*d/(130.*s*s)); a+=on*vec3(1.,.95,.86)*(exp(-d*d/(11.*s*s))*1.35+exp(-d/(7.*s))*.3); float f=fract(time*.42+float(i)*.23); a+=on*.42*(1.-f)*(1.-f)*vec3(1.,.95,.86)*exp(-pow((d-(4.+20.*f)*s)/(1.1*s),2.)); }
    vec3 warm=vec3(0.); if(towns>.001){ vec3 w=p*town, k=normalize(g.xyz)*town; if(w.z>.02){ vec4 l=texture(glow,w.xy*.5+.5); float dark=1.-smoothstep(-.12,.2,base); warm=g.w*(max(dot(k,l.xyz),0.)+l.w*.1)*towns*dark*vec3(1.,.6,.29); } a=1.-(1.-a)*exp(-warm*1.5); }
    if(aim.w>.004){ float s=px/380., d=acos(clamp(dot(p,aim.xyz),-1.,1.))*globe.z*px, R=(17.+(1.-aim.w)*26.)*s; a*=1.-.5*aim.w*exp(-pow((d-R)/(5.*s),2.)); a+=aim.w*vec3(1.,.97,.9)*(exp(-pow((d-R)/(1.25*s),2.))*1.1+exp(-d*d/(14.*s*s))+.16*exp(-d/(26.*s))); }
    c=mix(c,mix(a,vec3(.004,.005,.008),ecl),edge);
    if(noon>.001){ float A=clamp(pow(max(g.w,0.)*I*1.12,1.05),0.,1.)*.98, body=min(.6,.17+shine*1.25+.14*pow(1.-nz,2.)); vec3 lit=mix(vec3(1.),key/max(max(key.r,key.g),key.b),.1), dim=mix(vec3(.24,.33,.52),fill/max(max(fill.r,fill.g),max(fill.b,.2)),.4); if(towns>.001){ vec3 dusk=mix(vec3(.10,.15,.30),vec3(.40,.47,.68),clamp(g.w*.95*(.25+.9*pow(max(dot(m,normalize(vec3(.55,.45,.7))),0.),1.5)),0.,1.))+vec3(.10,.13,.2)*pow(1.-nz,2.5); dim=mix(dim,dusk,towns); body=mix(body,.93,towns); } vec4 M=vec4(lit*A+dim*body*(1.-A),A+body*(1.-A)); if(towns>.001){ vec3 w=1.-exp(-warm*vec3(1.25,1.45,1.5)); float k=w.r; M=vec4(M.rgb*(1.-k)+w,M.a*(1.-k)+k); } M=mix(M,vec4(1.),min(ecl,1.)); D=mix(D,M,edge); } }
  if(dia>.001){ vec2 at=vec2(.72,.694); float d=length(q-at); vec2 e=q-at; float ray=exp(-abs(e.x)*34.)*exp(-abs(e.y)*1.5)+exp(-abs(e.y)*34.)*exp(-abs(e.x)*1.1); c+=dia*vec3(1.,.96,.9)*(min(.022/(d*d+.0035),7.)+ray*.75+.22*exp(-d*1.4)); }
  c+=(h1(uv*917.+fract(time))-.5)/255.; o=vec4(max(c,0.),1.)*(bare>.5?edge:1.); if(bare<.5) o.a=1.; o=mix(o,D,noon); }`;

// Lights that live on the ground. Each throws a pool around it, worked out once on a map of the side they
// are on, as light with a direction, so slopes that face it catch it. The lights themselves go on top.
const TOWN = 1536;
const TOWN_IN = `#version 300 es
precision highp float; layout(location=1) in vec4 at; uniform float head, soft, beat; uniform int last;
float born(){ float k=clamp((head-float(gl_VertexID))/soft,0.,1.); return k*k*(3.-2.*k)*(1.+1.6*k*(1.-k)*4.*step(k,.999))*(gl_VertexID==last?beat:1.); }`;
const POOL_V = TOWN_IN + `uniform mat3 town; uniform float reach, high, gain; out vec3 c; out float w; void main(){ c=at.xyz*town; w=born()*at.w*gain; gl_Position=vec4(c.xy,0.,1.); gl_PointSize=w>0.?reach*${TOWN}.:0.; }`;
const POOL_F = `#version 300 es
precision highp float; in vec3 c; in float w; out vec4 o; uniform float reach, high; void main(){ vec2 k=vec2(gl_PointCoord.x,1.-gl_PointCoord.y)*2.-1.; float e=1.-dot(k,k); if(e<=0.||w<=0.) discard; vec2 q=c.xy+k*reach; float z=1.-dot(q,q); if(z<=0.) discard; vec3 to=c*(1.+high)-vec3(q,sqrt(z)); float d=dot(to,to), f=w*high*high/d*e*e; o=vec4(to/sqrt(d)*f,f); }`;
const LAMP_V = TOWN_IN + `uniform mat3 turn; uniform vec3 globe, sun; uniform float aspect, px, core; out float w; out float r; void main(){ vec3 n=at.xyz*turn; vec3 L=normalize(sun); w=born()*(.12+.6*min(at.w,2.2))*smoothstep(.0,.22,n.z)*(1.-smoothstep(-.1,.2,dot(n,L))); r=core*(.7+.4*min(at.w,2.4)); gl_Position=vec4((globe.x+n.x*globe.z)/aspect,globe.y+n.y*globe.z,0.,1.); gl_PointSize=w>.002&&n.z>0.?r*12.:0.; }`;
const LAMP_F = `#version 300 es
precision highp float; in float w; in float r; out vec4 o; void main(){ float d=length(gl_PointCoord*2.-1.)*6.; float f=w*(exp(-d*d*1.1)*3.4+exp(-d*1.25)*.5*smoothstep(6.,2.,d)); vec3 c=1.-exp(-f*vec3(1.5,1.08,.68)); o=vec4(c,max(c.r,c.g)); }`;

/* A sky on a canvas that fills its parent. to() asks for a view and it glides there.
   x, y, z: where the globe sits and its radius, in half heights. sun: degrees round from
   behind (0 is a new Moon, 180 a full one); lift: how high it stands. */
function createSky(host, stops, { calm = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'wk-sky';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');
  host.prepend(canvas);
  const make = (f, v = VERT) => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, v));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, f));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return p;
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ground = make(SKY_MAP),
    tex = gl.createTexture(),
    fb = gl.createFramebuffer(),
    at = (p, n) => gl.getUniformLocation(p, n),
    levels = Math.floor(Math.log2(SKY_W)) + 1;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, SKY_W, SKY_H);
  for (
    const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [
      gl.TEXTURE_WRAP_S,
      gl.REPEAT,
    ], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
  ) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.useProgram(ground);
  gl.uniform1f(at(ground, 'grain'), 1);
  gl.uniform1f(at(ground, 'relief'), 1.1);
  gl.uniform4fv(at(ground, 'seas'), SEAS.flatMap(([a, b, r]) => [...dirOf(a, b), r * rad]));
  gl.uniform4fv(at(ground, 'pits'), CRATERS.flatMap(([a, b, r]) => [...dirOf(a, b), r * rad]));
  gl.uniform1fv(at(ground, 'rays'), CRATERS.map((c) => c[3]));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const sky = make(SKY),
    U = Object.fromEntries(
      [
        'turn',
        'globe',
        'sun',
        'aspect',
        'px',
        'time',
        'shine',
        'stars',
        'ecl',
        'dia',
        'bare',
        'noon',
        'spots',
        'aim',
        'key',
        'fill',
        'glow',
        'town',
        'towns',
      ].map((n) => [n, at(sky, n)]),
    );
  // The lights on the ground, once somebody asks for some.
  let town = null;
  const settle = (at, { lat, lon, reach, high, core, gain = 1 }) => {
    const names = (p, l) => Object.fromEntries(l.map((n) => [n, gl.getUniformLocation(p, n)]));
    if (!town) {
      const pool = make(POOL_F, POOL_V), lamp = make(LAMP_F, LAMP_V), map = gl.createTexture(), to = gl.createFramebuffer(), own = gl.createVertexArray(), buf = gl.createBuffer();
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, map); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, TOWN, TOWN);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.activeTexture(gl.TEXTURE0); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      town = { pool, lamp, map, to, own, buf, P: names(pool, ['town', 'reach', 'high', 'gain', 'head', 'soft', 'beat', 'last']), Q: names(lamp, ['turn', 'globe', 'sun', 'aspect', 'px', 'core', 'head', 'soft', 'beat', 'last']) };
    }
    gl.bindVertexArray(town.own); gl.bindBuffer(gl.ARRAY_BUFFER, town.buf); gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    Object.assign(town, { n: at.length / 4, frame: turnOf(lat, lon), reach, high, core, gain, head: 0, soft: 1, beat: 1, on: 0, want: 1, stale: true });
  };
  const pools = () => {
    const { P } = town; town.stale = false; gl.useProgram(town.pool); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, town.to); gl.viewport(0, 0, TOWN, TOWN); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniformMatrix3fv(P.town, false, town.frame); gl.uniform1f(P.reach, town.reach); gl.uniform1f(P.high, town.high); gl.uniform1f(P.gain, town.gain); born(P); gl.bindVertexArray(town.own); gl.drawArrays(gl.POINTS, 0, town.n); gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, town.map); gl.activeTexture(gl.TEXTURE0);
  };
  const born = (P) => { gl.uniform1f(P.head, town.head); gl.uniform1f(P.soft, town.soft); gl.uniform1f(P.beat, town.beat); gl.uniform1i(P.last, town.n - 1); };
  const lampsOn = (v) => {
    const { Q } = town; gl.useProgram(town.lamp); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniformMatrix3fv(Q.turn, false, turnOf(v.lat, v.lon)); gl.uniform3f(Q.globe, v.x, v.y, v.z); gl.uniform3f(Q.sun, ...sunOf(v.sun, v.lift));
    gl.uniform1f(Q.aspect, canvas.width / canvas.height); gl.uniform1f(Q.core, town.core * S * town.on * v.z * canvas.height / 2 / S / 300); born(Q); gl.bindVertexArray(town.own); gl.drawArrays(gl.POINTS, 0, town.n); gl.bindVertexArray(null); gl.disable(gl.BLEND);
  };
  // The map, a strip at a time, so the page never waits for it.
  let row = 0;
  const bake = () => {
    gl.useProgram(ground);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, SKY_W, SKY_H);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, row, SKY_W, SKY_ROWS);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    row += SKY_ROWS;
    if (row >= SKY_H) gl.generateMipmap(gl.TEXTURE_2D);
  };
  const now = {
      x: 0,
      y: -2.62,
      z: 2.3,
      sun: 16,
      lift: 0.62,
      lat: 12,
      lon: -40,
      stars: 0,
      shine: 0.012,
      ecl: 0,
      dia: 0,
      day: 0,
      kr: 1,
      kg: 0.985,
      kb: 0.96,
      fr: 0,
      fg: 0,
      fb: 0,
    },
    want = { ...now },
    rate = {
      x: 2.4,
      y: 2.4,
      z: 2.4,
      sun: 2.6,
      lift: 2.6,
      lat: 3.4,
      lon: 3.4,
      stars: 1.6,
      shine: 2,
      ecl: 3,
      dia: 5,
      day: 4.5,
      kr: 4,
      kg: 4,
      kb: 4,
      fr: 4,
      fg: 4,
      fb: 4,
    };
  const lamps = stops.map(() => ({ on: 0, want: 0 })), dirs = stops.map((s) => dirOf(s.lat, s.lon));
  let aimed = -1,
    ring = 0,
    ringAt = dirs[0] || [0, 0, 1],
    W = 0,
    H = 0,
    S = 1,
    alive = true,
    asleep = false,
    t0 = performance.now(),
    tl = t0,
    ready,
    dive = null;
  const isReady = new Promise((r) => {
    ready = r;
  });
  const turnOf = (lat, lon) => {
    const d = dirOf(lat, lon),
      l = Math.hypot(d[2], d[0]) || 1,
      e = [d[2] / l, 0, -d[0] / l],
      n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    return new Float32Array([...e, ...n, ...d]);
  };
  const face = (s) => ({ lat: Math.max(-58, Math.min(58, s.lat)), lon: s.lon });
  const sunOf = (deg, lift) => {
    const a = deg * rad;
    return [Math.sin(a), lift, -Math.cos(a)];
  };
  const draw = (v, time) => {
    const lit = town && !v.bare && town.on > 0.002;
    if (lit && town.stale) pools();
    gl.useProgram(sky);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniformMatrix3fv(U.turn, false, turnOf(v.lat, v.lon));
    gl.uniform3f(U.globe, v.x, v.y, v.z);
    gl.uniform3f(U.sun, ...sunOf(v.sun, v.lift));
    gl.uniform1f(U.aspect, canvas.width / canvas.height);
    gl.uniform1f(U.px, canvas.height / 2);
    gl.uniform1f(U.time, time);
    for (const k of ['shine', 'stars', 'ecl', 'dia']) gl.uniform1f(U[k], v[k]);
    gl.uniform1i(U.glow, 1);
    gl.uniform1f(U.towns, lit ? town.on : 0);
    if (lit) gl.uniformMatrix3fv(U.town, false, town.frame);
    gl.uniform1f(U.noon, v.day || 0);
    gl.uniform1f(U.bare, v.bare || 0);
    gl.uniform3f(U.key, v.kr ?? 1, v.kg ?? 0.985, v.kb ?? 0.96);
    gl.uniform3f(U.fill, v.fr || 0, v.fg || 0, v.fb || 0);
    gl.uniform4fv(U.spots, v.bare ? new Float32Array(32) : lamps.flatMap((l, i) => [...dirs[i], l.on]));
    gl.uniform4f(U.aim, ...ringAt, v.bare ? 0 : ring);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (lit) lampsOn(v);
  };
  const size = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return false;
    S = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (w * h)));
    if (w !== W || h !== H) {
      W = w;
      H = h;
      canvas.width = Math.round(w * S);
      canvas.height = Math.round(h * S);
    }
    return true;
  };
  // A small piece of the ground at a place, for the button that goes there.
  const patch = (s, w = 200, h = 80, zoom = 2.1) => {
    const keep = [canvas.width, canvas.height];
    canvas.width = w * 2;
    canvas.height = h * 2;
    const v = {
      x: 0,
      y: 0,
      z: zoom * w / h,
      sun: 132,
      lift: 0.5,
      ...face(s),
      stars: 0,
      shine: 0.05,
      ecl: 0,
      dia: 0,
      bare: 1,
    };
    draw(v, 0);
    const c = document.createElement('canvas');
    c.width = w * 2;
    c.height = h * 2;
    const g = c.getContext('2d');
    g.filter = 'brightness(1.55) contrast(.62) saturate(.7)';
    g.fillStyle = '#e9e6df';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(canvas, 0, 0);
    [canvas.width, canvas.height] = keep;
    return c.toDataURL('image/jpeg', 0.86);
  };
  // A small whole Moon in a light of its own.
  const small = (l, day = 0) => {
    const n = 144, keep = [canvas.width, canvas.height];
    canvas.width = canvas.height = n;
    draw({
      x: 0,
      y: 0,
      z: 0.97,
      day,
      sun: l.sun,
      lift: l.lift,
      lat: 6,
      lon: -14,
      stars: 0,
      shine: 0.05,
      ecl: 0,
      dia: 0,
      bare: 1,
      kr: l.key[0] * 1.25,
      kg: l.key[1] * 1.25,
      kb: l.key[2] * 1.25,
      fr: l.fill[0] * 1.6,
      fg: l.fill[1] * 1.6,
      fb: l.fill[2] * 1.6,
    }, 0);
    const u = canvas.toDataURL('image/png');
    [canvas.width, canvas.height] = keep;
    return u;
  };
  const step = (t) => {
    if (!alive) return;
    requestAnimationFrame(step);
    if (row < SKY_H) {
      bake();
      if (calm) { while (row < SKY_H) bake(); }
      if (row >= SKY_H) ready();
      return;
    }
    if (asleep || document.hidden || !size()) {
      tl = t;
      return;
    }
    const dt = Math.min(0.05, (t - tl) / 1000);
    tl = t;
    if (dive) {
      const k = Math.min(1, (t - dive.t) / dive.ms), e = k * k * k * (k * (k * 6 - 15) + 10);
      for (const n of ['x', 'y', 'z']) {
        now[n] = want[n] = dive.from[n] + (dive.to[n] - dive.from[n]) * (n === 'z' ? k * k * k : e);
      }
    }
    for (const n in want) {
      let d = want[n] - now[n];
      if (n === 'lon') d = ((d + 540) % 360 + 360) % 360 - 180;
      now[n] += calm ? d : d * (1 - Math.exp(-dt * rate[n]));
      if (n === 'lon') now.lon = ((now.lon + 540) % 360 + 360) % 360 - 180;
    }
    lamps.forEach((l) => {
      l.on += (l.want - l.on) * (calm ? 1 : 1 - Math.exp(-dt * 5));
    });
    if (town) town.on += (town.want - town.on) * (calm ? 1 : 1 - Math.exp(-dt * (town.want ? 6 : 9)));
    ring += ((aimed >= 0 ? 1 : 0) - ring) * (calm ? 1 : 1 - Math.exp(-dt * 8));
    draw(now, calm ? 1 : (t - t0) / 1000);
  };
  requestAnimationFrame(step);
  return {
    canvas,
    ready: isReady,
    patch,
    small,
    // What is showing, as a picture. The popup opens with the last one it took.
    picture() {
      draw(now, 0);
      return canvas.toDataURL('image/webp', 0.9);
    },
    now,
    disc() {
      const b = canvas.getBoundingClientRect();
      return [
        b.left + b.width / 2 + want.x * b.height / 2,
        b.top + b.height / 2 - want.y * b.height / 2,
        want.z * b.height / 2,
      ];
    },
    get aspect() {
      return host.clientWidth / host.clientHeight;
    },
    to(v, snap) {
      Object.assign(want, v);
      if (snap) Object.assign(now, want);
    },
    set rates(v) {
      Object.assign(rate, v);
    },
    lamp(i, v = 1) {
      if (lamps[i]) {
        lamps[i].want = v;
        if (v > 1) {
          lamps[i].on = v;
          lamps[i].want = 1;
        }
      }
    },
    lampAll(v) {
      lamps.forEach((l) => {
        l.want = v;
      });
    },
    aim(i) {
      if (i === aimed) return;
      aimed = i;
      if (i >= 0) {
        ringAt = dirs[i];
        ring *= 0.25;
        Object.assign(want, face(stops[i]));
      }
    },
    // Lights on the ground: x, y, z and strength for each. grow() says how many are on so far.
    settle,
    grow(head, soft, beat = 1) {
      if (!town) return;
      if (head !== town.head || soft !== town.soft) town.stale = true;
      Object.assign(town, { head, soft, beat });
    },
    leave() {
      if (town) town.want = 0;
    },
    // Where a place is on the page, or null while it is round the back.
    spot(i) {
      const m = turnOf(now.lat, now.lon),
        d = dirs[i],
        n = [0, 1, 2].map((c) => m[c * 3] * d[0] + m[c * 3 + 1] * d[1] + m[c * 3 + 2] * d[2]),
        b = canvas.getBoundingClientRect();
      return n[2] < 0.02 ? null : [
        b.left + b.width / 2 + (now.x + n[0] * now.z) * b.height / 2,
        b.top + b.height / 2 - (now.y + n[1] * now.z) * b.height / 2,
      ];
    },
    // Down to a place, with it held in the middle of the picture.
    fall(i, ms = 1150) {
      const m = turnOf(want.lat, want.lon),
        d = dirs[i],
        n = [0, 1].map((c) => m[c * 3] * d[0] + m[c * 3 + 1] * d[1] + m[c * 3 + 2] * d[2]),
        z = 4.2;
      aimed = -1;
      dive = {
        t: performance.now(),
        ms,
        from: { x: now.x, y: now.y, z: now.z },
        to: { x: -n[0] * z, y: -n[1] * z, z },
      };
      return new Promise((r) => setTimeout(r, calm ? 0 : ms));
    },
    rest(v) {
      asleep = v;
      if (!v) dive = null;
    },
    free() {
      alive = false;
      canvas.remove();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
