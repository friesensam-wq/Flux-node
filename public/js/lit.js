// Lighting shared by the smooth 3D nodes (Melting shapes, Blobs): a photographer's studio made from maths for
// shiny things to reflect, and six materials. Everything here is linear light; finish with litOut().
export const MATERIALS = ['Glossy', 'Liquid metal', 'Glass', 'Jelly', 'Matte clay', 'Oil slick'];
export const LIT = `
vec3 litIn(vec3 c){ return pow(max(c,0.),vec3(2.2)); }
// bright light rolls off instead of clipping
vec3 litOut(vec3 c){ return pow(1.-exp(-1.3*max(c,0.)),vec3(1./2.2)); }
// what a mirror pointing at r would see: a big soft light round the key light, a tall strip light on the other
// side, a pale ceiling, a dark band under a glimmer of horizon, and the backdrop colours above and below
vec3 studio(vec3 r,vec3 key,vec3 kc,vec3 fc,vec3 top,vec3 bot){
  vec3 c=mix(bot,top,smoothstep(-.4,.9,r.y))*.9+(kc*.42+.05)*smoothstep(-.02,1.,r.y);
  c*=1.-.65*smoothstep(.05,-.12,r.y)*smoothstep(-.95,-.2,r.y); c+=kc*.12*smoothstep(-.35,-1.,r.y);
  float k=dot(r,key); c+=kc*(smoothstep(.84,.93,k)*2.4+pow(max(k,0.),5.)*.22);
  vec3 sd=normalize(vec3(-key.x,.05,.35-key.z*.4)), u=normalize(cross(sd,vec3(0.,1.,0.)));
  c+=fc*smoothstep(.17,.08,abs(dot(r,u)))*smoothstep(0.,.3,dot(r,sd))*smoothstep(.85,.5,abs(r.y))*1.9;
  c+=(kc+fc)*.07*exp(-pow((r.y+.05)*8.,2.));
  return c; }
// n: surface, e: to the eye, l: to the key light, ref: what it reflects, thru: what is behind it,
// sh: in the light (1) or in shadow (0), ao: how open the spot is, thick: how much stuff light has to get through (0..1)
vec3 material(int m,vec3 n,vec3 e,vec3 l,vec3 base,vec3 kc,vec3 fc,vec3 sky,vec3 ref,vec3 thru,float sh,float ao,float gloss,float refl,float amb,float thick){
  float nl=dot(n,l), ne=max(dot(n,e),0.), d=max(nl,0.)*sh, g=mix(6.,500.,gloss*gloss);
  float sp=min(pow(max(dot(n,normalize(l+e)),0.),g)*(g+8.)/50.,5.)*sh, fr=pow(1.-ne,5.), rim=pow(1.-ne,3.);
  vec3 fill=fc*(max(dot(n,normalize(vec3(-l.x,.15,.35-l.z*.4))),0.)*.55+rim*.35)*ao;
  vec3 am=(sky*.7+.3*dot(sky,vec3(.333)))*amb*(.65+.35*n.y)*ao*3.;
  if(m==0) return base*(am+kc*d+fill)+ref*(.05+.95*fr)*refl*ao*1.3+kc*sp*.6;
  if(m==1){ vec3 F=base+(1.-base)*fr; return ref*F*(.4+.6*ao)*(.45+refl)+kc*F*sp*.9+base*(am*.25+kc*d*.12); }
  if(m==2) return thru*mix(vec3(1.),base,clamp(thick,0.,1.)*.8)*(1.-fr*.85)+ref*(.07+.93*fr)*(.35+refl)+kc*sp+base*rim*(kc+fc)*.1;
  if(m==3){ float wr=max((nl+.55)/1.55,0.)*mix(.45,1.,sh), thin=1.-clamp(thick,0.,1.);
    return base*(am+kc*wr*.75+fill)+base*sqrt(base)*(thin*thin*.9+rim*.5)*kc+ref*(.05+.9*fr)*refl+kc*sp*.8; }
  if(m==4) return base*(am*1.15+kc*pow(max((nl+.2)/1.2,0.),1.15)*mix(.18,1.,sh)+fill*.9);
  vec3 ir=.5+.5*cos(6.2832*(ne*1.1+vec3(0.,.33,.67)+dot(base,vec3(.35))+n.y*.18));
  return mix(base,ir,.85)*(am+kc*d*.6+fill)+ref*mix(ir,vec3(1.),.25)*(.3+.7*fr)*(.3+refl)*(.5+.5*ao)+kc*sp*.7; }
`;
