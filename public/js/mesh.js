// 3D mesh node: turns any picture into wireframe, surface, point-cloud or voxel terrain. Optional cage + floor grid.
import { R, S, C, B, hexRGB as hex } from './kit.js';

const XFORM = `#version 300 es
precision highp float; precision highp int;
uniform vec3 uRot; uniform float uCam; uniform float uAspect; uniform float uScale; uniform vec2 uPan;
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); p=vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); return p; }
vec4 proj(vec3 p){ p=rotv(p)*uScale; p.xy+=uPan; float d=uCam-p.z; float k=uCam/max(d,.1); return vec4(p.x/uAspect*k,p.y*k,(d-uCam)*.15,1.); }
float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
`;

const MESH_VERT =
  XFORM +
  `
uniform sampler2D uH; uniform sampler2D uC; uniform float uHasC;
uniform vec2 uGrid; uniform float uMode; uniform float uHeight; uniform float uQuant; uniform float uWave; uniform float uScatter; uniform float uTime;
uniform float uPt; uniform vec2 uRes;
out vec3 vCol; out float vH;
vec3 vertexAt(vec2 ij){
  vec2 uv=ij/(uGrid-1.); vec3 hc=texture(uH,uv).rgb; float l=dot(hc,vec3(.299,.587,.114));
  if(uQuant>1.5) l=floor(l*uQuant+.5)/uQuant;
  vec3 col=uHasC>.5?texture(uC,uv).rgb:hc;
  float h=l*uHeight+sin(uv.x*11.+uTime*1.7)*cos(uv.y*8.-uTime*1.3)*uWave*.12;
  vec2 j=(vec2(hash21(ij+floor(uTime*3.)*.17),hash21(ij.yx+7.+floor(uTime*3.)*.11))-.5)*uScatter*.06*(.4+l);
  h+=(hash21(ij*1.31)-.5)*uScatter*.35*smoothstep(.25,.9,l);
  vCol=col; vH=l;
  return vec3((uv.x-.5)*2.*uAspect+j.x,(uv.y-.5)*2.+j.y,h);
}
void main(){
  int id=gl_VertexID; int nx=int(uGrid.x), ny=int(uGrid.y); vec2 ij; gl_PointSize=1.;
  if(uMode<.5){ int cell=id/4; int k=id%4; int i=cell%nx, j=cell/nx; int e=k%2; ij=vec2(float(i),float(j)); if(k<2) ij.x=min(ij.x+float(e),uGrid.x-1.); else ij.y=min(ij.y+float(e),uGrid.y-1.); }
  else if(uMode<1.5){ int cell=id/6; int k=id%6; int i=cell%(nx-1), j=cell/(nx-1); vec2 o=k==0?vec2(0.,0.):k==1?vec2(1.,0.):k==2?vec2(0.,1.):k==3?vec2(1.,0.):k==4?vec2(1.,1.):vec2(0.,1.); ij=vec2(float(i),float(j))+o; }
  else { ij=vec2(float(id%nx),float(id/nx)); }
  vec3 p=vertexAt(ij); vec4 P=proj(p); gl_Position=P;
  float persp=uCam/max(uCam-rotv(p).z*uScale,.1);
  if(uMode>2.5) gl_PointSize=max(1.,uRes.y*uScale/uGrid.y*1.12*persp*uPt); else gl_PointSize=max(1.,uPt*persp*uRes.y/540.);
}`;
const MESH_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vH; out vec4 o;
uniform float uMode; uniform vec3 uTint; uniform float uTintMix; uniform float uGain;
void main(){
  vec3 c=vCol*uGain; c=mix(c,uTint*(.25+vH*1.3)*uGain,uTintMix);
  if(uMode>.5&&uMode<1.5){ /* surface */ }
  else if(uMode>1.5&&uMode<2.5){ vec2 q=gl_PointCoord-.5; float d=length(q); if(d>.5) discard; c*=smoothstep(.5,.05,d)*1.3; }
  else if(uMode>2.5){ vec2 q=abs(gl_PointCoord-.5); c*=1.-smoothstep(.36,.5,max(q.x,q.y))*.75; }
  o=vec4(c,1.);
}`;
const LINE_VERT =
  XFORM +
  `
uniform float uKind; uniform float uDepth;
const vec3 CV[8]=vec3[8](vec3(-1,-1,-1),vec3(1,-1,-1),vec3(1,1,-1),vec3(-1,1,-1),vec3(-1,-1,1),vec3(1,-1,1),vec3(1,1,1),vec3(-1,1,1));
const int CE[24]=int[24](0,1,1,2,2,3,3,0,4,5,5,6,6,7,7,4,0,4,1,5,2,6,3,7);
void main(){
  int id=gl_VertexID; vec3 p;
  if(uKind<.5){ vec3 c=CV[CE[id]]; p=vec3(c.x*uAspect*1.04,c.y*1.04,c.z*uDepth); }
  else { int line=id/2; int e=id%2; int n=16; float f=(float(line%(n+1))/float(n)*2.-1.);
    if(line<n+1) p=vec3(f*uAspect,-1.04,(e==0?-1.:1.)*uDepth); else p=vec3((e==0?-1.:1.)*uAspect,-1.04,f*uDepth); }
  gl_Position=proj(p);
}`;
const LINE_FRAG = `#version 300 es
precision highp float; out vec4 o; uniform vec3 uLine;
void main(){ o=vec4(uLine,1.); }`;

export const MESH_NODES = [
  {
    type: 'mesh',
    label: '3D mesh',
    cat: 'd3',
    inputs: 2,
    inputNames: ['height map', 'color (optional)'],
    depth: true,
    desc: 'Lifts a picture into 3D by brightness. Wireframe, surface, point cloud or voxels, with a cage and floor grid.',
    params: [
      S('mode', 'Style', ['Wireframe', 'Surface', 'Point cloud', 'Voxels'], 3),
      R('detail', 'Grid detail', 24, 280, 120, 1),
      R('height', 'Height', 0, 1.6, 0.55),
      R('quant', 'Height steps', 0, 32, 0, 1),
      R('pt', 'Point / voxel size', 0.2, 6, 1),
      R('gain', 'Brightness', 0.3, 3, 1.4),
      S('color', 'Color', ['From picture', 'Tint'], 0),
      C('tint', 'Tint', '#cfe0ff'),
      R('wave', 'Ripple', 0, 2, 0),
      R('scatter', 'Scatter / dust', 0, 2, 0),
      R('rx', 'Tilt X', -90, 90, 18, 1, '°'),
      R('ry', 'Turn Y', -180, 180, -24, 1, '°'),
      R('rz', 'Roll Z', -180, 180, 0, 1, '°'),
      R('spin', 'Auto spin', -60, 60, 8, 1, '°/s'),
      R('zoom', 'Zoom', 0.3, 2.5, 0.85),
      R('cam', 'Perspective', 1.5, 12, 4.2),
      R('px', 'Pan X', -1, 1, 0),
      R('py', 'Pan Y', -1, 1, 0),
      B('cage', '3D cage', true),
      B('floor', 'Floor grid', false),
      C('line', 'Cage color', '#8fa0c8'),
      C('bg', 'Background', '#000000'),
    ],
    render(c) {
      const e = c.eng,
        gl = e.gl,
        P = c.P,
        out = c.out;
      const nx = Math.round(P.detail),
        ny = Math.max(2, Math.round(nx / c.aspect)),
        mode = P.mode | 0;
      const tint = hex(P.tint),
        lc = hex(P.line),
        bg = hex(P.bg);
      const common = {
        uRot: [(P.rx * Math.PI) / 180, ((P.ry + P.spin * c.t) * Math.PI) / 180, (P.rz * Math.PI) / 180],
        uCam: P.cam,
        uAspect: c.aspect,
        uScale: P.zoom,
        uPan: [P.px, P.py],
      };
      // Real geometry, straight to the output: a wireframe grid, a solid surface with a silhouette,
      // a cage and a floor, all turning in 3D. Every one of those edges was getting a single sample
      // per pixel, so a line a shade off horizontal climbed in steps. Collect four samples instead
      // and fold them back in at the end.
      e.aa(out, true);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(bg[0], bg[1], bg[2], 1);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const pm = e.program('3d:mesh', { vert: MESH_VERT, frag: MESH_FRAG });
      if (!pm) return e.aaDone(out); // the samples still have to be folded back in, or the frame is lost
      gl.useProgram(pm.prog);
      e.setUniforms(
        pm,
        {
          ...common,
          uGrid: [nx, ny],
          uMode: mode,
          uHeight: P.height,
          uQuant: P.quant,
          uWave: P.wave,
          uScatter: P.scatter,
          uTime: c.t,
          uPt: P.pt,
          uRes: [out.w, out.h],
          uHasC: c.ins[1] ? 1 : 0,
          uTint: tint,
          uTintMix: P.color > 0.5 ? 1 : 0,
          uGain: P.gain,
        },
        { uH: c.ins[0]?.tex, uC: (c.ins[1] || c.ins[0])?.tex },
      );
      if (mode === 0 || mode === 2) {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
      } else {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.disable(gl.BLEND);
      }
      if (mode === 0) gl.drawArrays(gl.LINES, 0, nx * ny * 4);
      else if (mode === 1) gl.drawArrays(gl.TRIANGLES, 0, (nx - 1) * (ny - 1) * 6);
      else gl.drawArrays(gl.POINTS, 0, nx * ny);
      if (P.cage || P.floor) {
        const pl = e.program('3d:lines', { vert: LINE_VERT, frag: LINE_FRAG });
        if (pl) {
          gl.useProgram(pl.prog);
          gl.disable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          e.setUniforms(pl, { ...common, uLine: lc.map(v => v * 0.7), uDepth: Math.max(0.35, P.height * 0.8) }, {});
          if (P.cage) {
            e.setUniforms(pl, { uKind: 0 }, {});
            gl.drawArrays(gl.LINES, 0, 24);
          }
          if (P.floor) {
            e.setUniforms(pl, { uKind: 1 }, {});
            gl.drawArrays(gl.LINES, 0, 17 * 2 * 2);
          }
        }
      }
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      e.aaDone(out);
    },
  },
];
