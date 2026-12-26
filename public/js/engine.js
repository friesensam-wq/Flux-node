// Thin WebGL2 layer: fullscreen-pass programs, render targets, previews blitted into DOM rectangles.
const VERT = `#version 300 es
out vec2 vUv;
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

const BLIT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT;
void main(){ o=vec4(texture(uT,vUv).rgb,1.); }`;

// Edge smoothing for pictures drawn one sample per pixel (ray-traced shapes). Finds the direction of
// each hard edge from the corners' brightness and blends along it. Low-contrast detail is left alone,
// so a photo wrapped on a shape stays as sharp as it was.
const SMOOTH = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx;
float lt(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
void main(){
  vec3 M=texture(uT,vUv).rgb;
  float lM=lt(M), lNW=lt(texture(uT,vUv+vec2(-1.,-1.)*uPx).rgb), lNE=lt(texture(uT,vUv+vec2(1.,-1.)*uPx).rgb);
  float lSW=lt(texture(uT,vUv+vec2(-1.,1.)*uPx).rgb), lSE=lt(texture(uT,vUv+vec2(1.,1.)*uPx).rgb);
  float mn=min(lM,min(min(lNW,lNE),min(lSW,lSE))), mx=max(lM,max(max(lNW,lNE),max(lSW,lSE)));
  if(mx-mn<max(.04,mx*.125)){ o=vec4(M,1.); return; }
  vec2 d=vec2(-((lNW+lNE)-(lSW+lSE)),(lNW+lSW)-(lNE+lSE));
  float red=max((lNW+lNE+lSW+lSE)*.03125,1./128.);
  d=clamp(d/(min(abs(d.x),abs(d.y))+red),-8.,8.)*uPx;
  vec3 A=.5*(texture(uT,vUv-d/6.).rgb+texture(uT,vUv+d/6.).rgb);
  vec3 B=A*.5+.25*(texture(uT,vUv-d*.5).rgb+texture(uT,vUv+d*.5).rgb);
  float lB=lt(B); o=vec4((lB<mn||lB>mx)?A:B,1.);
}`;

export class Engine {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.canvas = canvas;
    this.dpr = 1;
    this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    // 32-bit pictures need to be smoothly filterable too, or every node reading one would see hard pixels
    this.f32OK = this.floatOK && !!gl.getExtension('OES_texture_float_linear');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.programs = new Map();
    this.errors = {};
    this.black = this.texFromPixels(1, 1, new Uint8Array([0, 0, 0, 255]));
    this.W = 960;
    this.H = 540;
    this.live = new Set();
  }

  resizeCanvas() {
    // Follow the screen up to 3x. The canvas carries the output window and every node preview, so at
    // the old cap of 2 a 3x phone drew all of them at two thirds of its real pixels and the browser
    // stretched the result - the text and buttons around them stayed sharp, which is what made the
    // nodes look soft next to everything else. Only the final blits pay for this; the effect chain
    // is sized by the quality setting and is untouched.
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(innerWidth * dpr),
      h = Math.round(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const cw = innerWidth + 'px',
      ch = innerHeight + 'px';
    if (this.canvas.style.width !== cw) this.canvas.style.width = cw;
    if (this.canvas.style.height !== ch) this.canvas.style.height = ch;
    this.dpr = dpr;
  }

  // quiet: compile errors are expected (code a person is typing), so keep them out of the console
  program(key, frag, quiet = false) {
    let p = this.programs.get(key);
    if (p) return p.ok ? p : null;
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        this.errors[key] = log;
        if (!quiet) console.error('[flux] shader error in', key, '\n' + log);
        gl.deleteShader(s);
        return null;
      }
      return s;
    };
    const fsrc = typeof frag === 'string' ? frag : frag.frag;
    const vsrc = typeof frag === 'string' ? VERT : frag.vert || VERT;
    const vs2 = compile(gl.VERTEX_SHADER, vsrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsrc);
    if (!vs2 || !fs) {
      if (vs2) gl.deleteShader(vs2);
      if (fs) gl.deleteShader(fs);
      this.programs.set(key, { ok: false });
      return null;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs2);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.errors[key] = gl.getProgramInfoLog(prog);
      if (!quiet) console.error('[flux] link error', key, this.errors[key]);
      gl.deleteProgram(prog);
      gl.deleteShader(vs2);
      gl.deleteShader(fs);
      this.programs.set(key, { ok: false });
      return null;
    }
    gl.deleteShader(vs2);
    gl.deleteShader(fs);
    p = { ok: true, prog, locs: new Map() };
    this.programs.set(key, p);
    return p;
  }
  // Compile without logging; returns { ok, log }. Later pass() calls with the same key reuse the program.
  tryProgram(key, frag) {
    const ok = !!this.program(key, frag, true);
    return { ok, log: ok ? '' : this.errors[key] || 'The shader could not be compiled.' };
  }
  // Forget a program nobody uses any more (old versions of code being edited)
  dropProgram(key) {
    const p = this.programs.get(key);
    if (!p) return;
    if (p.ok) this.gl.deleteProgram(p.prog);
    this.programs.delete(key);
    delete this.errors[key];
  }

  loc(p, name) {
    let l = p.locs.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(p.prog, name);
      p.locs.set(name, l);
    }
    return l;
  }

  setUniforms(p, u, s) {
    const gl = this.gl;
    for (const k in u) {
      const l = this.loc(p, k);
      if (l === null) continue;
      const v = u[k];
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
      else if (v.length === 4) gl.uniform4f(l, v[0], v[1], v[2], v[3]);
    }
    let unit = 0;
    for (const k in s) {
      const l = this.loc(p, k);
      if (l === null) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      // a stack of pictures (see layers) goes to a sampler2DArray; everything else is a plain picture
      if (s[k]?.arr) gl.bindTexture(gl.TEXTURE_2D_ARRAY, s[k].arr);
      else if (s[k]?.vol)
        gl.bindTexture(gl.TEXTURE_3D, s[k].vol); // a block of colours (LUT)
      else gl.bindTexture(gl.TEXTURE_2D, s[k] || this.black);
      gl.uniform1i(l, unit++);
    }
  }

  // A picture slot of the shader that is given nothing this time still points at what it held the last time, and that
  // may be the very picture about to be drawn into: the browser then refuses to draw at all. Such slots get plain black.
  // For passes that hand over all their pictures at once; a program fed in several goes must not call this.
  clearRest(p, s) {
    const gl = this.gl;
    if (!p.pics) {
      p.pics = [];
      const n = gl.getProgramParameter(p.prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(p.prog, i);
        if (a?.type === gl.SAMPLER_2D && a.size === 1) p.pics.push(a.name);
      }
    }
    let unit = 0;
    for (const k in s) if (this.loc(p, k) !== null) unit++;
    let at = -1;
    for (const k of p.pics) {
      if (k in s) continue;
      if (at < 0) {
        at = Math.min(unit, 15);
        gl.activeTexture(gl.TEXTURE0 + at);
        gl.bindTexture(gl.TEXTURE_2D, this.black);
      }
      gl.uniform1i(this.loc(p, k), at);
    }
  }

  // Draw a fullscreen pass into target (RT or null for the canvas)
  pass(key, frag, target, u = {}, s = {}) {
    const gl = this.gl;
    const p = this.program(key, frag);
    if (!p) return false;
    gl.useProgram(p.prog);
    // While a target is collecting samples (see aa), everything drawn into it goes to the
    // multisampled buffer, including a plain fullscreen pass laying down a background: resolving
    // replaces the target wholesale, so anything written to the target itself meanwhile is lost.
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? (target.msActive ? target.ms.fbo : target.fbo) : null);
    if (target) gl.viewport(0, 0, target.w, target.h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    this.setUniforms(p, u, s);
    this.clearRest(p, s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  // Render targets ----------------------------------------------------------
  // A picture to draw into: 16-bit float by default, 8-bit with eightBit, 32-bit float with f32 where the
  // device can filter it (TouchDesigner's Pixel Format).
  rt(w, h, { depth = false, eightBit = false, f32 = false } = {}) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const useFloat = this.floatOK && !eightBit,
      use32 = useFloat && f32 && this.f32OK;
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      use32 ? gl.RGBA32F : useFloat ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      use32 ? gl.FLOAT : useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && useFloat) {
      if (use32) this.f32OK = false;
      else this.floatOK = false;
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      if (rb) gl.deleteRenderbuffer(rb);
      return this.rt(w, h, { depth, eightBit });
    }
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, rb, w, h, depth, eightBit, f32: use32 };
  }
  // A stack of n 8-bit pictures in one texture, for nodes that keep a history of frames (Time machine, Cache
  // select). Each layer has its own framebuffer, so copy(src, L.layer[i]) records into it, and a shader reads
  // the whole stack as `uniform mediump sampler2DArray` when it is passed as a sampler.
  layers(w, h, n) {
    const gl = this.gl,
      arr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, arr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const layer = [];
    for (let i = 0; i < n; i++) {
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr, 0, i);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      layer.push({ fbo, w, h });
    }
    return { arr, layer, w, h, n };
  }
  freeLayers(L) {
    if (!L) return;
    for (const l of L.layer) this.gl.deleteFramebuffer(l.fbo);
    this.gl.deleteTexture(L.arr);
  }
  // How other nodes see this picture when it is scaled (TouchDesigner's Input Smoothness): 0 smooth,
  // 1 hard pixels, 2 smooth with mipmaps, so a big picture shrunk a long way stays clean.
  filter(rt, mode) {
    if (!rt || ((rt.filt | 0) === (mode | 0) && mode !== 2)) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, rt.tex);
    if (mode === 2) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode === 1 ? gl.NEAREST : mode === 2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode === 1 ? gl.NEAREST : gl.LINEAR);
    rt.filt = mode | 0;
  }

  // the framebuffer to draw rt through: its multisampled copy while that is collecting samples (see aa)
  fboOf(rt) {
    return rt.msActive ? rt.ms.fbo : rt.fbo;
  }

  free(r) {
    if (!r) return;
    const gl = this.gl;
    gl.deleteTexture(r.tex);
    gl.deleteFramebuffer(r.fbo);
    if (r.rb) gl.deleteRenderbuffer(r.rb);
    this.freeMs(r);
  }

  freeMs(r) {
    if (!r || !r.ms) return;
    const gl = this.gl;
    gl.deleteFramebuffer(r.ms.fbo);
    gl.deleteRenderbuffer(r.ms.col);
    if (r.ms.dep) gl.deleteRenderbuffer(r.ms.dep);
    r.ms = null;
  }

  // Draw geometry into a multisampled copy of rt. A fullscreen pass covers every pixel completely
  // and has no edges of its own, so only the nodes that rasterize lines, points and triangles need
  // this: those were putting one sample per pixel along every edge, and a wire or a box corner came
  // out as a staircase. The samples live in a buffer hung off the target, so two targets the same
  // size do not share one, and they go when the target goes.
  // Returns false where multisampling is unavailable, having bound rt itself: the caller draws
  // exactly as before and simply gets the old, harder edges.
  aa(rt, depth = false) {
    const gl = this.gl;
    const bind = fbo => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, rt.w, rt.h);
    };
    if (this.msOK === false) return (bind(rt.fbo), false);
    rt.msActive = false;
    if (rt.ms && rt.ms.w === rt.w && rt.ms.h === rt.h && rt.ms.depth === !!depth) {
      rt.msActive = true;
      return (bind(rt.ms.fbo), true);
    }
    this.freeMs(rt);
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
    if (n < 2) return ((this.msOK = false), bind(rt.fbo), false);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const col = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, col);
    // the same format as the target, or the blit that resolves it is refused
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, this.floatOK ? gl.RGBA16F : gl.RGBA8, rt.w, rt.h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, col);
    let dep = null;
    if (depth) {
      dep = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, dep);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT16, rt.w, rt.h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(fbo);
      gl.deleteRenderbuffer(col);
      if (dep) gl.deleteRenderbuffer(dep);
      this.msOK = false;
      return (bind(rt.fbo), false);
    }
    rt.ms = { fbo, col, dep, w: rt.w, h: rt.h, depth: !!depth, n };
    rt.msActive = true;
    gl.viewport(0, 0, rt.w, rt.h);
    return true;
  }

  // Fold the samples back into rt's own texture. Safe to call when aa() returned false.
  aaDone(rt) {
    if (!rt || !rt.ms) return;
    const gl = this.gl;
    rt.msActive = false;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rt.ms.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rt.fbo);
    gl.blitFramebuffer(0, 0, rt.w, rt.h, 0, 0, rt.w, rt.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
  }

  texFromPixels(w, h, data) {
    const gl = this.gl,
      t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this._tp(t, gl.LINEAR);
    return t;
  }
  _tp(t, filter) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  // Upload a canvas/image/video into a (reused) texture. Row 0 of the source ends up at the TOP of the picture.
  // mips: also make the smaller copies a picture needs to be shown smaller than it is without sparkle
  // (a 12-megapixel photo drawn into a 1080p frame reads only one texel in every few otherwise).
  upload(tex, source, filter, mips = false) {
    const gl = this.gl;
    tex = tex || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this._tp(tex, filter || gl.LINEAR);
    if (mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    return tex;
  }
  uploadBytes(tex, w, h, data, filter) {
    const gl = this.gl;
    tex = tex || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this._tp(tex, filter || gl.NEAREST);
    return tex;
  }

  // Screen output ------------------------------------------------------------
  beginScreen() {
    const gl = this.gl;
    this.resizeCanvas();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  // Draw an RT letterboxed into a CSS-pixel box, clipped to `clip` (CSS px). {x,y,w,h}
  blit(rt, box, clip, aspect) {
    const gl = this.gl,
      d = this.dpr,
      H = this.canvas.height;
    const x0 = Math.max(box.x, clip.x),
      y0 = Math.max(box.y, clip.y);
    const x1 = Math.min(box.x + box.w, clip.x + clip.w),
      y1 = Math.min(box.y + box.h, clip.y + clip.h);
    if (x1 <= x0 || y1 <= y0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.floor(x0 * d), Math.floor(H - y1 * d), Math.ceil((x1 - x0) * d), Math.ceil((y1 - y0) * d));
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!rt) return;
    let fw = box.w,
      fh = box.w / aspect;
    if (fh > box.h) {
      fh = box.h;
      fw = box.h * aspect;
    }
    const fx = box.x + (box.w - fw) / 2,
      fy = box.y + (box.h - fh) / 2;
    // A node preview is a 960x540 picture shown in a box a couple of hundred pixels wide. Sampling
    // that straight off with LINEAR reads four texels out of every few dozen, so fine detail turns
    // into crawling speckle and the node looks like a worse picture than it is. Halve the picture
    // into a scratch target until it is close to the size it will be shown at - each halving
    // averages four texels, so nothing is skipped - and show that instead. Costs a couple of small
    // passes per visible preview and nothing at all for the output window, which is not minified.
    const src = this.reduced(rt, Math.round(fw * d), Math.round(fh * d));
    const p = this.program('blit', BLIT);
    if (!p) return;
    gl.useProgram(p.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.SCISSOR_TEST);
    gl.viewport(Math.round(fx * d), Math.round(H - (fy + fh) * d), Math.round(fw * d), Math.round(fh * d));
    this.setUniforms(p, {}, { uT: src.tex });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Halve rt until it is no more than twice the width it is about to be drawn at, and return that.
  // Returns rt itself when it is already small enough, so the output window costs nothing extra.
  reduced(rt, dw, dh) {
    if (dw < 1 || dh < 1 || rt.w <= dw * 2) return rt;
    this._red = this._red || [];
    let src = rt,
      w = rt.w,
      h = rt.h,
      i = 0;
    while (w > dw * 2 && w > 2 && i < 4) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      let t = this._red[i];
      if (!t || t.w !== w || t.h !== h) {
        this.free(t);
        t = this._red[i] = this.rt(w, h);
      }
      this.pass('blit', BLIT, t, {}, { uT: src.tex });
      src = t;
      i++;
    }
    return src;
  }

  copy(src, dst) {
    this.pass('blit', BLIT, dst, {}, { uT: src.tex });
  }

  smooth(src, dst) {
    this.pass('smooth', SMOOTH, dst, { uPx: [1 / src.w, 1 / src.h] }, { uT: src.tex });
  }

  // Read an RT back as ImageData (top-down), optionally scaled
  snapshot(rt, outW, outH) {
    const gl = this.gl;
    outW = outW || rt.w;
    outH = outH || rt.h;
    const tmp = this.rt(outW, outH, { eightBit: true });
    this.pass('blit', BLIT, tmp, {}, { uT: rt.tex });
    const buf = new Uint8Array(outW * outH * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
    gl.readPixels(0, 0, outW, outH, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    this.free(tmp);
    const img = new ImageData(outW, outH),
      row = outW * 4;
    for (let y = 0; y < outH; y++) img.data.set(buf.subarray((outH - 1 - y) * row, (outH - y) * row), y * row);
    return img;
  }
  // Read a small downsample of an RT into a Uint8Array (bottom-up rows, as GL gives them)
  readSmall(rt, w, h, tmpHolder) {
    const gl = this.gl;
    if (!tmpHolder.rt || tmpHolder.rt.w !== w || tmpHolder.rt.h !== h) {
      this.free(tmpHolder.rt);
      tmpHolder.rt = this.rt(w, h, { eightBit: true });
      tmpHolder.buf = new Uint8Array(w * h * 4);
    }
    this.pass('blit', BLIT, tmpHolder.rt, {}, { uT: rt.tex });
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmpHolder.rt.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, tmpHolder.buf);
    return tmpHolder.buf;
  }
  // The same small read for a node that needs one every frame, without making the CPU wait for the GPU.
  // A few copies are kept on their way at once: each call asks for a new one and collects the oldest that the
  // GPU says is finished, so a copy arrives on (nearly) every call, each a frame or two behind, and none is
  // skipped. hold.fresh says whether one arrived on this call; hold.stamp is the stamp of the call that
  // asked for it (pass the time, and it says when the picture was made). The first call reads straight away.
  readSmallLater(rt, w, h, hold, stamp = 0) {
    const gl = this.gl;
    if (!gl.fenceSync) {
      hold.fresh = true;
      hold.stamp = stamp;
      return this.readSmall(rt, w, h, hold);
    }
    if (!hold.rt || hold.rt.w !== w || hold.rt.h !== h) {
      this.freeHold(hold);
      this.readSmall(rt, w, h, hold);
      // the buffers are given their storage just before each copy goes into them (below), not here
      hold.ring = [0, 1, 2, 3].map(() => ({ pbo: gl.createBuffer(), fence: null, stamp: 0, seq: 0 }));
      hold.seq = 0;
      hold.fresh = true;
      hold.stamp = stamp;
      return hold.buf;
    }
    hold.fresh = false;
    // collect the oldest copy on its way, if the GPU has finished it
    let old = null;
    for (const r of hold.ring) if (r.fence && (!old || r.seq < old.seq)) old = r;
    if (old && gl.clientWaitSync(old.fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
      gl.deleteSync(old.fence);
      old.fence = null;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, old.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, hold.buf);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      hold.fresh = true;
      hold.stamp = old.stamp;
    }
    // and ask for the next one, if there is a free slot
    const free = hold.ring.find(r => !r.fence);
    if (free) {
      this.pass('blit', BLIT, hold.rt, {}, { uT: rt.tex });
      gl.bindFramebuffer(gl.FRAMEBUFFER, hold.rt.fbo);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, free.pbo);
      // Fresh storage for every copy. Chrome keeps a shadow of each READ buffer from every fence and, in the
      // versions current as this is written, reading it back does not release that shadow: only bufferData
      // does. Writing into the same storage again would throw the shadow away with a performance warning in
      // the console on every frame. The buffer is a few tens of kilobytes, so this costs nothing.
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      free.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      free.stamp = stamp;
      free.seq = ++hold.seq;
    }
    return hold.buf;
  }
  freeHold(hold) {
    if (!hold) return;
    const gl = this.gl;
    for (const r of hold.ring || []) {
      if (r.fence) gl.deleteSync(r.fence);
      gl.deleteBuffer(r.pbo);
    }
    this.free(hold.rt);
    hold.ring = hold.rt = null;
  }
}
