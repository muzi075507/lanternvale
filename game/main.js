import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const params=new URLSearchParams(location.search);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.42;
renderer.outputColorSpace=THREE.SRGBColorSpace;
document.getElementById('app').appendChild(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x8a5638);
scene.fog=new THREE.FogExp2(0x7a4636,.0042);
const camera=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,.1,600);
scene.add(new THREE.HemisphereLight(0xffe2c0,0x5a3626,1.35));
const sun=new THREE.DirectionalLight(0xffb36b,2.6);
sun.position.set(-42,58,38);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-55,right:55,top:55,bottom:-55});sun.shadow.bias=-.0004;scene.add(sun);
const rim=new THREE.DirectionalLight(0x54e0d2,.75);rim.position.set(35,22,-60);scene.add(rim);

function rustTexture(base,rust,seed=1){
 const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');
 let s=seed*9973;const R=()=>((s=(s*16807)%2147483647)/2147483647);
 x.fillStyle=base;x.fillRect(0,0,512,512);
 for(let i=0;i<900;i++){x.globalAlpha=.04+R()*.13;x.fillStyle=R()<.55?rust:'#201812';
  x.beginPath();x.ellipse(R()*512,R()*512,4+R()*55,3+R()*30,R()*3,0,7);x.fill()}
 x.globalAlpha=.5;x.strokeStyle='#241a12';x.lineWidth=3;
 for(let g=0;g<=512;g+=128){x.beginPath();x.moveTo(g,0);x.lineTo(g,512);x.stroke();
  x.beginPath();x.moveTo(0,g);x.lineTo(512,g);x.stroke()}
 x.globalAlpha=.75;
 for(let i=0;i<220;i++){x.fillStyle=R()<.5?'#e8dcc4':'#2a1c12';
  x.beginPath();x.arc(R()*512,R()*512,1+R()*2.4,0,7);x.fill()}
 for(let i=0;i<130;i++){x.globalAlpha=.08+R()*.2;x.strokeStyle=rust;x.lineWidth=1+R()*3;
  const px=R()*512,py=R()*512;x.beginPath();x.moveTo(px,py);x.lineTo(px+(R()-.5)*12,py+35+R()*120);x.stroke()}
 x.globalAlpha=1;const t=new THREE.CanvasTexture(c);
 t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t}
function mat(base,rust,rough=.48,metal=.62,seed=1){const map=rustTexture(base,rust,seed);
 return new THREE.MeshStandardMaterial({map,bumpMap:map,bumpScale:.035,roughness:rough,metalness:metal})}
const glow=(c,i=2)=>new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:i,roughness:.25,metalness:.1});
const darkMetal=new THREE.MeshStandardMaterial({color:0x252a2e,roughness:.38,metalness:.85});

/* Real skeletal skinning: Bone hierarchy + Skeleton + SkinnedMesh + AnimationMixer.
   Parts use rigid weights (like rigid-armour mecha rigs); clips are quaternion tracks. */
class SkinBuilder{
 constructor(boneDefs){
  this.bones=boneDefs.map(([name,p,pos])=>{const b=new THREE.Bone();b.name=name;
   const pp=p>=0?boneDefs[p][2]:[0,0,0];
   b.position.set(pos[0]-pp[0],pos[1]-pp[1],pos[2]-pp[2]);return b});
  boneDefs.forEach((d,i)=>{if(d[1]>=0)this.bones[d[1]].add(this.bones[i])});
  this.parts=[];this.mats=[]}
 add(geo,bone,material,pos=[0,0,0],rot=[0,0,0],scale=[1,1,1]){
  const g=geo.index?geo.toNonIndexed():geo;
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos),
   new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),new THREE.Vector3(...scale)));
  const n=g.attributes.position.count,si=new Uint16Array(n*4),sw=new Float32Array(n*4);
  for(let i=0;i<n;i++){si[i*4]=bone;sw[i*4]=1}
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));
  if(!g.attributes.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(n*2),2));
  this.parts.push(g);this.mats.push(material);return this}
 tube(points,r,bone,material,seg=24){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  return this.add(new THREE.TubeGeometry(curve,seg,r,8,false),bone,material)}
 build(){const mesh=new THREE.SkinnedMesh(mergeGeometries(this.parts,true),this.mats);
  mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;
  mesh.add(this.bones[0]);mesh.bind(new THREE.Skeleton(this.bones));return mesh}}
function extrudeShape(pts,depth,bevel=.07){
 const sh=new THREE.Shape();pts.forEach((p,i)=>i?sh.lineTo(p[0],p[1]):sh.moveTo(p[0],p[1]));sh.closePath();
 const g=new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3});
 g.translate(0,0,-depth/2);return g}
const SPH=(r,w=24,h=16)=>new THREE.SphereGeometry(r,w,h);
const CYL=(rt,rb,h,s=16)=>new THREE.CylinderGeometry(rt,rb,h,s);
const CONE=(r,h,s=14)=>new THREE.ConeGeometry(r,h,s);
const TOR=(r,t,arc=Math.PI*2)=>new THREE.TorusGeometry(r,t,12,36,arc);

function makeMech(palette){
 const B=new SkinBuilder([
  ['hips',-1,[0,3.35,0]],['spine',0,[0,4.05,0]],['chest',1,[0,5.0,0]],['head',2,[0,6.18,0]],
  ['shL',2,[-1.58,5.55,0]],['foreL',4,[-2.12,4.32,.18]],['handL',5,[-2.3,3.2,.62]],
  ['shR',2,[1.58,5.55,0]],['foreR',7,[2.12,4.32,.18]],['handR',8,[2.3,3.3,.72]],
  ['thighL',0,[-.78,3.22,0]],['shinL',10,[-.84,1.72,0]],['footL',11,[-.84,.34,.18]],
  ['thighR',0,[.78,3.22,0]],['shinR',13,[.84,1.72,0]],['footR',14,[.84,.34,.18]],
  ['cannon',2,[-1.72,6.12,-.32]],['pack',2,[0,5.0,-1.05]]]);
 const main=mat(palette.main,'#8a4a26',.46,.6,palette.seed),
  plate=mat(palette.plate,'#7a4526',.42,.58,palette.seed+3),
  accent=mat(palette.accent,'#5e2c18',.4,.55,palette.seed+6),
  steel=mat('#71828c','#6e3b22',.34,.82,palette.seed+9),
  core=glow(palette.core,2.4),eye=glow(palette.core,3);
 B.add(CYL(1.02,1.28,1.05,10),0,darkMetal,[0,3.42,0],[0,Math.PI/10,0],[1,1,.78]);
 B.add(CYL(1.18,1.42,1.55,10),1,main,[0,4.28,0],[0,Math.PI/10,0],[1,1,.74]);
 B.add(CYL(1.48,1.2,1.75,10),2,main,[0,5.28,0],[0,Math.PI/10,0],[1,1,.72]);
 B.add(extrudeShape([[-1.28,-.92],[1.28,-.92],[1.02,.88],[.42,1.08],[-.72,1.02],[-1.1,.55]],.3,.1),2,plate,[0,5.34,.92],[-.1,0,0]);
 B.add(extrudeShape([[-.95,-.3],[.95,-.3],[.72,.3],[-.72,.3]],.18,.06),2,accent,[-.18,6.02,1.02],[-.12,0,.04]);
 for(let i=0;i<5;i++)B.add(CYL(.055,.055,.62,8),2,darkMetal,[-.72+i*.36,5.78,1.13],[0,0,Math.PI/2]);
 B.add(SPH(.42,24,18),2,core,[0,4.92,1.12],[0,0,0],[1,1,.55]);
 B.add(TOR(.58,.07),2,steel,[0,4.92,1.14]);B.add(TOR(.72,.035),2,core,[0,4.92,1.1]);
 for(let i=0;i<6;i++){const a=i/6*Math.PI*2;
  B.add(extrudeShape([[-.48,-.72],[.48,-.72],[.62,.55],[-.62,.55]],.16,.06),0,i%2?plate:main,
   [Math.sin(a)*1.28,2.86,Math.cos(a)*1.02],[.22,a,0])}
 B.add(SPH(.72,28,20),3,plate,[0,6.42,0],[0,0,0],[.92,1.02,1.02]);
 B.add(SPH(.58,24,16),3,darkMetal,[0,6.34,.3],[0,0,0],[.88,.78,.72]);
 B.add(extrudeShape([[-.5,-.1],[.5,-.1],[.38,.14],[-.38,.14]],.12,.04),3,eye,[0,6.48,.82]);
 B.add(CYL(.34,.46,.55,10),3,steel,[0,5.92,.28],[.25,0,0],[1,1,.8]);
 for(const sd of[-1,1]){B.add(CYL(.3,.36,.34,14),3,accent,[sd*.72,6.38,0],[0,0,Math.PI/2]);
  B.add(SPH(.16,14,10),3,core,[sd*.92,6.38,0])}
 B.tube([[.5,6.9,-.25],[.86,7.65,-.55],[1.05,8.25,-.7]],.035,3,darkMetal,12);
 B.add(SPH(.13,14,10),3,glow(0xff5a36,2.6),[1.05,8.28,-.7]);
 B.add(CYL(.78,.92,2.0,12),17,steel,[0,5.18,-1.28],[0,0,0],[1.25,1,.62]);
 for(const sd of[-1,1]){
  B.add(CYL(.34,.4,1.9,14),17,accent,[sd*.88,5.35,-1.45]);
  B.add(CONE(.42,.85,14),17,darkMetal,[sd*.88,3.95,-1.45],[Math.PI,0,0]);
  B.add(CONE(.24,.62,12),17,core,[sd*.88,3.55,-1.45],[Math.PI,0,0]);
  B.add(extrudeShape([[0,-1.15],[1.45,-.55],[1.7,.75],[.25,1.15]],.14,.05),17,plate,
   [sd*1.25,5.65,-1.55],[0,sd*.32,sd*-.18],[sd,1,1])}
 B.tube([[.8,5.9,-1.35],[1.8,5.5,-.7],[2.15,4.55,.25]],.09,8,darkMetal);
 B.tube([[-.8,5.9,-1.35],[-1.85,5.45,-.65],[-2.15,4.5,.3]],.09,5,darkMetal);
 B.add(CYL(.52,.62,1.5,14),16,accent,[-1.72,6.28,-.15],[Math.PI/2,0,0]);
 B.add(CYL(.24,.3,2.7,14),16,darkMetal,[-1.72,6.42,1.25],[Math.PI/2,0,0]);
 for(let i=0;i<3;i++)B.add(TOR(.36,.07),16,core,[-1.72,6.42,1.55+i*.55]);
 B.add(CONE(.42,.7,14),16,steel,[-1.72,6.42,2.85],[Math.PI/2,0,0]);
 for(const sd of[-1,1]){
  const sh=sd<0?4:7,fo=sd<0?5:8,ha=sd<0?6:9;
  B.add(SPH(.86,26,18),sh,sd<0?plate:main,[sd*1.72,5.62,0],[0,0,sd*.12],[1,.92,1]);
  B.add(TOR(.82,.09),sh,accent,[sd*1.78,5.72,.18],[.4,sd*.5,0]);
  B.add(CYL(.43,.34,1.45,14),sh,steel,[sd*1.98,4.82,.1],[0,0,sd*.1]);
  B.add(SPH(.48,20,14),fo,darkMetal,[sd*2.12,4.32,.18]);
  B.add(CYL(.58,.42,1.45,14),fo,main,[sd*2.22,3.72,.38],[.18,0,sd*.06]);
  B.add(extrudeShape([[-.42,-.72],[.42,-.72],[.55,.62],[-.55,.62]],.16,.06),fo,plate,[sd*2.34,3.78,.82],[.18,sd*.14,0]);
  B.add(SPH(.42,18,12),ha,darkMetal,[sd*2.3,3.02,.66],[0,0,0],[.9,1.05,1.1]);
  for(let f=0;f<3;f++)B.add(CONE(.11,.55,8),ha,steel,[sd*2.3+(f-1)*.24,2.62,.88],[2.65,0,(f-1)*.18])}
 B.add(CYL(.3,.38,3.5,16),9,darkMetal,[2.34,3.12,2.15],[Math.PI/2,0,0]);
 B.add(CYL(.46,.52,1.15,16),9,accent,[2.34,3.12,1.05],[Math.PI/2,0,0]);
 for(let i=0;i<4;i++)B.add(TOR(.43,.075),9,core,[2.34,3.12,2.15+i*.58]);
 B.add(CONE(.5,.8,16),9,steel,[2.34,3.12,4.18],[Math.PI/2,0,0]);
 B.add(extrudeShape([[0,-1.65],[.95,-1.05],[1.05,.75],[.45,1.55],[-.45,1.55],[-1.05,.75],[-.95,-1.05]],.2,.09),
  6,mat('#2e6b6e','#6e3b22',.38,.68,palette.seed+12),[-2.72,3.35,1.18],[.08,.18,.05]);
 B.add(TOR(.52,.08),6,core,[-2.86,3.65,1.42],[0,.18,0]);
 B.add(SPH(.24,18,12),6,core,[-2.86,3.65,1.44]);
 for(const sd of[-1,1]){
  const th=sd<0?10:13,sn=sd<0?11:14,ft=sd<0?12:15;
  B.add(SPH(.78,24,16),th,main,[sd*.82,2.62,0],[0,0,sd*.05],[.82,1.35,.95]);
  B.add(extrudeShape([[-.5,-.85],[.5,-.85],[.62,.7],[-.62,.7]],.18,.07),th,plate,[sd*.84,2.66,.62],[.06,sd*.05,0]);
  B.add(SPH(.52,20,14),sn,darkMetal,[sd*.84,1.72,.18]);
  B.add(CYL(.52,.36,1.55,14),sn,steel,[sd*.84,1.02,-.02],[.05,0,0]);
  B.add(extrudeShape([[-.44,-.78],[.44,-.78],[.56,.66],[-.56,.66]],.16,.06),sn,accent,[sd*.84,1.08,.48],[.1,0,0]);
  B.tube([[sd*.45,2.45,-.62],[sd*.5,1.65,-.72],[sd*.52,.72,-.55]],.09,sn,steel,14);
  B.add(extrudeShape([[-.55,-.22],[.55,-.22],[.48,.28],[-.48,.28]],1.75,.08),ft,darkMetal,[sd*.84,.3,.28],[Math.PI/2,0,0]);
  for(let tI=-1;tI<=1;tI++)B.add(CONE(.17,.72,10),ft,steel,[sd*.84+tI*.36,.24,1.28],[Math.PI/2.25,0,tI*.12])}
 return {mesh:B.build(),bones:B.bones}}
function qTrack(bone,times,eulers){const vals=[];
 eulers.forEach(e=>{const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...e));vals.push(q.x,q.y,q.z,q.w)});
 return new THREE.QuaternionKeyframeTrack(bone+'.quaternion',times,vals)}
function mechClips(){return{
 Walk:new THREE.AnimationClip('Walk',1.1,[
  new THREE.VectorKeyframeTrack('hips.position',[0,.275,.55,.825,1.1],
   [0,3.35,0,0,3.48,0,0,3.35,0,0,3.48,0,0,3.35,0]),
  qTrack('thighL',[0,.55,1.1],[[-.62,0,0],[.58,0,0],[-.62,0,0]]),
  qTrack('thighR',[0,.55,1.1],[[.58,0,0],[-.62,0,0],[.58,0,0]]),
  qTrack('shinL',[0,.28,.55,.83,1.1],[[.25,0,0],[.95,0,0],[.3,0,0],[.12,0,0],[.25,0,0]]),
  qTrack('shinR',[0,.28,.55,.83,1.1],[[.3,0,0],[.12,0,0],[.25,0,0],[.95,0,0],[.3,0,0]]),
  qTrack('shL',[0,.55,1.1],[[.55,0,.08],[-.5,0,.08],[.55,0,.08]]),
  qTrack('shR',[0,.55,1.1],[[-.5,0,-.08],[.55,0,-.08],[-.5,0,-.08]]),
  qTrack('chest',[0,.55,1.1],[[.07,.14,0],[.07,-.14,0],[.07,.14,0]]),
  qTrack('head',[0,.55,1.1],[[0,-.1,0],[0,.1,0],[0,-.1,0]])]),
 Idle:new THREE.AnimationClip('Idle',3,[
  new THREE.VectorKeyframeTrack('hips.position',[0,1.5,3],[0,3.35,0,0,3.42,0,0,3.35,0]),
  qTrack('chest',[0,1.5,3],[[.02,0,0],[.06,.05,0],[.02,0,0]]),
  qTrack('head',[0,.9,1.8,3],[[0,-.28,0],[0,.05,0],[0,.3,0],[0,-.28,0]]),
  qTrack('shL',[0,1.5,3],[[.06,0,.1],[-.05,0,.13],[.06,0,.1]]),
  qTrack('shR',[0,1.5,3],[[-.04,0,-.1],[.06,0,-.13],[-.04,0,-.1]])]),
 Attack:new THREE.AnimationClip('Attack',.72,[
  qTrack('shR',[0,.16,.3,.72],[[-.2,0,-.08],[-1.35,0,-.15],[-1.5,0,-.1],[-.2,0,-.08]]),
  qTrack('foreR',[0,.16,.3,.72],[[0,0,0],[-.35,0,0],[.28,0,0],[0,0,0]]),
  qTrack('chest',[0,.16,.3,.72],[[.03,-.1,0],[.1,-.42,0],[.16,.18,0],[.03,-.1,0]]),
  qTrack('hips',[0,.3,.72],[[0,.12,0],[0,-.08,0],[0,.12,0]])])}}
function animateMech(unit,clip='Walk',phase=0){
 const mixer=new THREE.AnimationMixer(unit.mesh),clips=mechClips(),actions={};
 for(const k in clips){actions[k]=mixer.clipAction(clips[k]);
  if(k==='Attack'){actions[k].setLoop(THREE.LoopOnce);actions[k].clampWhenFinished=true}}
 actions[clip].play();mixer.setTime(phase);
 return {mixer,actions,current:clip,
  play(name,fade=.18){if(this.current===name&&name!=='Attack')return;
   this.actions[name].reset().fadeIn(fade).play();
   this.actions[this.current].fadeOut(fade);this.current=name}}}

function makeBoss(){
 const B=new SkinBuilder([
  ['bHips',-1,[0,4.6,0]],['bSpine',0,[0,5.9,0]],['bChest',1,[0,7.4,0]],['bHead',2,[0,9.35,.35]],
  ['bJaw',3,[0,8.55,.95]],['bShL',2,[-2.7,8.0,0]],['bForeL',5,[-4.15,5.9,.35]],['bClawL',6,[-4.55,3.35,1.0]],
  ['bShR',2,[2.7,8.0,0]],['bForeR',8,[4.25,6.25,.2]],['bClawR',9,[4.9,4.15,1.15]],
  ['bThighL',0,[-1.45,4.35,0]],['bShinL',11,[-1.6,2.15,0]],['bThighR',0,[1.45,4.35,0]],['bShinR',13,[1.65,2.15,0]]]);
 const copper=mat('#8a5a34','#4c2415',.5,.72,31),bone=mat('#cbb99a','#7a4a28',.62,.25,34),
  dark=mat('#3a2c26','#20120c',.55,.55,37),fire=glow(0xff6a1e,2.0),core=glow(0xffb35c,2.1);
 const lathe=new THREE.LatheGeometry([[.2,-2.2],[1.7,-1.9],[2.45,-.8],[2.65,.7],[2.15,1.9],[1.25,2.55]]
  .map(p=>new THREE.Vector2(p[0],p[1])),22);
 B.add(lathe,2,copper,[0,6.55,0],[0,0,0],[1.12,1,.86]);
 B.add(SPH(1.55,28,20),2,dark,[0,6.35,1.45],[0,0,0],[1.05,.92,.55]);
 B.add(SPH(.92,24,18),2,core,[0,6.35,2.05],[0,0,0],[1,1,.5]);
 B.add(TOR(1.22,.13),2,copper,[0,6.35,2.12]);
 for(let i=0;i<12;i++){const a=i/12*Math.PI*2;
  B.add(CONE(.17,.78,9),2,bone,[Math.cos(a)*1.42,6.35+Math.sin(a)*1.42,2.18],[Math.PI/2,0,a+Math.PI/2])}
 B.add(SPH(1.72,32,22),3,bone,[0,9.85,.25],[.12,0,0],[1.02,1.08,.94]);
 B.add(SPH(1.05,24,16),3,copper,[0,10.45,-.35],[0,0,0],[1.15,.72,.9]);
 for(const sd of[-1,1]){
  B.add(SPH(.72,20,14),3,bone,[sd*1.25,9.25,.95],[0,sd*.3,0],[.75,1.05,.8]);
  B.add(CONE(.34,1.65,12),3,copper,[sd*1.55,11.15,-.15],[.25,0,sd*-.62]);
  B.add(CONE(.22,1.15,10),3,bone,[sd*1.05,11.35,-.55],[.55,0,sd*-.35])}
 B.add(TOR(1.28,.2,Math.PI*.92),3,copper,[0,10.18,1.28],[.18,0,Math.PI*.04]);
 B.add(SPH(.46,22,16),3,fire,[-.62,9.92,1.55]);B.add(TOR(.58,.09),3,dark,[-.62,9.92,1.62]);
 B.add(SPH(.4,20,14),3,new THREE.MeshStandardMaterial({color:0x120c09,roughness:.9}),[.66,9.9,1.5]);
 B.tube([[.45,10.55,1.35],[.78,9.95,1.62],[.62,9.25,1.45]],.055,3,dark,10);
 B.add(CONE(.3,1.05,10),3,bone,[0,9.28,1.78],[2.75,0,0]);
 for(let i=0;i<9;i++)B.add(CONE(.14,.78-Math.abs(i-4)*.055,9),3,bone,
  [-1.05+i*.26,8.82,1.55],[Math.PI,0,(i-4)*.05]);
 B.add(SPH(1.28,26,18),4,copper,[0,8.28,.72],[.18,0,0],[1.02,.55,.92]);
 for(let i=0;i<8;i++)B.add(CONE(.13,.66-Math.abs(i-3.5)*.045,9),4,bone,
  [-.92+i*.26,8.62,1.42],[.12,0,(i-3.5)*.04]);
 B.add(SPH(.62,20,14),4,fire,[0,8.48,1.18],[0,0,0],[1.25,.55,.55]);
 for(const sd of[-1,1]){
  const sh=sd<0?5:8,fo=sd<0?6:9,cl=sd<0?7:10;
  B.add(SPH(1.18,26,18),sh,copper,[sd*2.95,8.12,0],[0,0,sd*.15],[1,.95,1]);
  B.add(CYL(.72,.52,2.7,16),sh,dark,[sd*3.65,6.95,.18],[0,0,sd*.34]);
  B.add(SPH(.72,20,14),fo,copper,[sd*4.22,5.95,.35]);
  B.add(CYL(.62,.42,2.75,16),fo,copper,[sd*4.48,4.62,.72],[.16,0,sd*.1]);
  for(let k=0;k<4;k++)B.add(CONE(.2,1.55,10),cl,bone,
   [sd*4.55+(k-1.5)*.42,2.72,1.25],[2.72,0,(k-1.5)*.22]);
  B.add(CYL(.34,.42,2.5,14),sh,dark,[sd*3.05,9.15,-.55],[Math.PI/2.25,0,sd*.12]);
  B.add(TOR(.48,.09),sh,fire,[sd*3.05,9.72,.72],[.45,0,0])}
 for(let i=0;i<6;i++)B.add(CONE(.34-i*.025,1.55-i*.13,11),2,copper,[0,9.15-i*.78,-1.55-i*.12],[-.72,0,0]);
 for(const sd of[-1,1]){
  const th=sd<0?11:13,sn=sd<0?12:14;
  B.add(SPH(1.05,24,16),th,copper,[sd*1.55,3.45,0],[0,0,sd*.06],[.88,1.35,.95]);
  B.add(CYL(.68,.45,2.3,15),sn,dark,[sd*1.68,1.55,.08],[.06,0,0]);
  B.add(extrudeShape([[-.72,-.3],[.72,-.3],[.62,.38],[-.62,.38]],2.25,.1),sn,dark,[sd*1.68,.36,.45],[Math.PI/2,0,0]);
  for(let tI=-1;tI<=1;tI++)B.add(CONE(.22,.95,10),sn,bone,[sd*1.68+tI*.48,.3,1.72],[Math.PI/2.2,0,tI*.14])}
 const mesh=B.build(),mixer=new THREE.AnimationMixer(mesh);
 const idle=new THREE.AnimationClip('BossIdle',3.2,[
  qTrack('bJaw',[0,.8,1.6,2.4,3.2],[[.06,0,0],[.34,0,0],[.1,0,0],[.42,0,0],[.06,0,0]]),
  qTrack('bHead',[0,1.6,3.2],[[.05,-.16,.04],[.12,.14,-.04],[.05,-.16,.04]]),
  qTrack('bShL',[0,1.6,3.2],[[.08,0,.12],[-.14,0,.2],[.08,0,.12]]),
  qTrack('bShR',[0,1.6,3.2],[[-.12,0,-.16],[.1,0,-.08],[-.12,0,-.16]]),
  qTrack('bChest',[0,1.6,3.2],[[.04,-.06,0],[.09,.07,0],[.04,-.06,0]])]);
 mixer.clipAction(idle).play();mixer.setTime(.85);
 return {mesh,mixer}}

function groundH(x,z){return Math.sin(x*.045)*Math.cos(z*.038)*1.15+Math.sin((x+z)*.021)*1.5}
{
 const g=new THREE.PlaneGeometry(340,340,110,110);g.rotateX(-Math.PI/2);
 const pos=g.attributes.position,colors=[];
 const cA=new THREE.Color(0xc99a5b),cB=new THREE.Color(0x8a4f2c),cC=new THREE.Color(0x5c4634),tmp=new THREE.Color();
 for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=pos.getZ(i),d=Math.hypot(x,z+8);
  pos.setY(i,groundH(x,z)*THREE.MathUtils.smoothstep(d,18,58)-.05);
  const n=.5+.5*Math.sin(x*.31+z*.17)*Math.sin(z*.23-x*.11);
  tmp.copy(cA).lerp(cB,n).lerp(cC,Math.max(0,(Math.abs(x)-42)/90));
  if(Math.abs(x)<5.2&&z<34&&z>-62)tmp.lerp(new THREE.Color(0x4a3828),.72);
  colors.push(tmp.r,tmp.g,tmp.b)}
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();
 const ground=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94,
  map:rustTexture('#b98a58','#6e3b22',77)}));
 ground.receiveShadow=true;scene.add(ground);
 const sky=new THREE.Mesh(new THREE.SphereGeometry(420,32,16),new THREE.ShaderMaterial({
  side:THREE.BackSide,depthWrite:false,
  vertexShader:'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 vP;
   float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
   void main(){vec3 d=normalize(vP);float y=d.y;
    vec3 c=mix(vec3(.16,.08,.10),vec3(.98,.42,.18),smoothstep(-.18,.06,y));
    c=mix(c,vec3(.55,.22,.28),smoothstep(.04,.34,y));
    c=mix(c,vec3(.07,.10,.24),smoothstep(.30,.85,y));
    vec3 sd=normalize(vec3(-.55,.30,-.72));float sdcos=dot(d,sd);
    float disc=smoothstep(.9993,.99965,sdcos);
    float corona=pow(max(sdcos,0.),180.)*1.6+pow(max(sdcos,0.),24.)*.55;
    float eclipse=smoothstep(.99955,.99985,dot(d,normalize(sd+vec3(.012,.006,0))));
    c+=vec3(1.,.48,.18)*corona;
    c=mix(c,vec3(.02,.01,.03),disc*(1.-eclipse*.0));
    c+=vec3(1.,.75,.42)*pow(max(sdcos,0.),900.)*2.2;
    vec2 uv=d.xz/(abs(y)+.22);
    float cl=noise(uv*2.2+vec2(3.7,1.3))*.62+noise(uv*5.5-vec2(1.2,4.))*.38;
    float cloud=smoothstep(.52,.78,cl)*smoothstep(-.02,.16,y)*smoothstep(.85,.35,y);
    c=mix(c,mix(vec3(.18,.10,.16),vec3(1.,.52,.28),pow(max(sdcos,0.),3.)),cloud*.72);
    float band=exp(-abs(y-.18)*9.)*(.5+.5*noise(vec2(atan(d.z,d.x)*7.,y*22.)));
    c+=vec3(.95,.36,.14)*band*.20;
    vec2 sp=floor(d.xz/(abs(y)+.35)*90.);
    float star=step(.997,hash(sp))*smoothstep(.34,.75,y);
    c+=vec3(.75,.9,1.)*star*.8;
    gl_FragColor=vec4(c,1.);}`}));
 scene.add(sky)}
const envMats={conc:mat('#9a958a','#6e3b22',.8,.12,51),rust:mat('#9a5636','#4c2415',.62,.45,53),
 teal:mat('#2e6b6e','#4c2415',.55,.5,57),steel:mat('#71828c','#6e3b22',.38,.8,59),
 rock:mat('#6b4a38','#3a2418',.92,.05,61)};
function addMesh(geo,material,pos,rot=[0,0,0],scale=[1,1,1]){
 const m=new THREE.Mesh(geo,material);m.position.set(...pos);m.rotation.set(...rot);
 m.scale.set(...scale);m.castShadow=true;m.receiveShadow=true;scene.add(m);return m}
function tower(x,z,h,r,material){
 const pts=[];for(let i=0;i<=10;i++){const t=i/10;
  pts.push(new THREE.Vector2(r*(1.08-.34*Math.sin(t*Math.PI*.82)),t*h))}
 addMesh(new THREE.LatheGeometry(pts,24),material,[x,groundH(x,z),z]);
 addMesh(TOR(r*.78,.22),envMats.rust,[x,groundH(x,z)+h,z],[Math.PI/2,0,0])}
tower(-34,-58,34,10,envMats.conc);tower(38,-66,27,8,envMats.teal);
tower(-52,-28,20,5.5,envMats.rust);tower(55,-34,17,5,envMats.conc);
for(let i=0;i<7;i++){const a=i/7*Math.PI*2,x=Math.sin(a)*19,z=-34+Math.cos(a)*19;
 if(i===0||i===6)continue;
 addMesh(CYL(1.1,1.7,11,10),envMats.rust,[x,5.2,z],[.08,a,.06]);
 addMesh(SPH(.55,16,12),glow(0xff8a3c,2.4),[x,11.1,z])}
addMesh(TOR(17,.42),envMats.steel,[0,.35,-34],[Math.PI/2,0,0]);
addMesh(TOR(13.5,.24),glow(0xff6a1e,1.5),[0,.42,-34],[Math.PI/2,0,0]);
for(const sx of[-9,9])addMesh(CYL(.45,.6,25,10),envMats.rust,[30+sx,12,-48],[0,0,sx<0?-.12:.12]);
addMesh(CYL(.55,.55,31,10),mat('#ffb35c','#6e3b22',.5,.55,71),[30,25,-48],[0,0,Math.PI/2]);
addMesh(CYL(.06,.06,13,6),darkMetal,[36,18.5,-48]);
addMesh(extrudeShape([[-2.3,-1.7],[2.3,-1.7],[1.8,1.7],[-1.8,1.7]],3.2,.12),envMats.teal,[36,10.5,-48]);
for(let z=26;z>-58;z-=8){
 addMesh(CYL(.82,.82,8.2,14),envMats.steel,[11.5,1.25,z],[Math.PI/2,0,0]);
 addMesh(TOR(.88,.12),envMats.rust,[11.5,1.25,z-4])}
for(let i=0;i<7;i++){const a=(i+.5)/7*Math.PI;
 addMesh(new THREE.BoxGeometry(5.6,.8,26),i%2?envMats.teal:envMats.rust,
  [-48+Math.cos(a)*13,Math.sin(a)*11,-72],[0,.55,a-Math.PI/2])}
let seed=9;const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647);
for(let i=0;i<130;i++){const x=(rnd()*2-1)*95,z=38-rnd()*135;
 if(Math.abs(x)<8||Math.hypot(x,z+34)<22)continue;const r=.35+rnd()*2.1;
 addMesh(new THREE.IcosahedronGeometry(r,1),envMats.rock,[x,groundH(x,z)+r*.35,z],
  [rnd()*3,rnd()*3,rnd()*3],[1,.72+rnd()*.4,1])}
for(let i=0;i<42;i++){const x=(rnd()*2-1)*88,z=34-rnd()*125;
 if(Math.abs(x)<9||Math.hypot(x,z+34)<23)continue;
 const h=2.6+rnd()*3.2,y=groundH(x,z);
 addMesh(CYL(.09,.24,h,7),envMats.rock,[x,y+h/2,z],[0,0,(rnd()-.5)*.3]);
 for(let k=0;k<3;k++)addMesh(CYL(.035,.09,1.7,6),envMats.rock,
  [x+(rnd()-.5)*1.6,y+h*.82,z+(rnd()-.5)*1.6],[(rnd()-.5)*1.5,0,.7+rnd()])}
for(let i=0;i<16;i++){const x=(rnd()*2-1)*70,z=30-rnd()*105;if(Math.abs(x)<8)continue;
 addMesh(CYL(.62,.62,1.55,14),i%2?envMats.rust:envMats.teal,[x,.8,z]);
 addMesh(TOR(.64,.07),darkMetal,[x,1.35,z],[Math.PI/2,0,0])}
for(let i=0;i<20;i++){const a=i/20*Math.PI*2,R=165+rnd()*55;
 addMesh(CYL(16+rnd()*18,26+rnd()*24,34+rnd()*42,8),envMats.rock,
  [Math.sin(a)*R,10,-30+Math.cos(a)*R],[0,rnd()*3,0],[1,1,.72])}
{
 const n=900,p=new Float32Array(n*3);
 for(let i=0;i<n;i++){p[i*3]=(rnd()*2-1)*90;p[i*3+1]=rnd()*24;p[i*3+2]=40-rnd()*130}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));
 const dust=new THREE.Points(g,new THREE.PointsMaterial({color:0xffc38a,size:.14,transparent:true,opacity:.55}));
 dust.name='dust';scene.add(dust)}

/* ===== v7 炫酷场景背景：锈核主题远景/建筑/光影/特效 ===== */
const v7={beacons:[],beams:[],smokes:[],holo:[],lava:[],fans:[]};
const basic=(c,op=1)=>new THREE.MeshBasicMaterial({color:c,transparent:op<1,opacity:op,depthWrite:op>=1});
const silhouette=new THREE.MeshBasicMaterial({color:0x2a1a22});
const silhouette2=new THREE.MeshBasicMaterial({color:0x3d2226});
function beam(from,to,r,color,op=.16){
 const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to),len=a.distanceTo(b);
 const m=new THREE.Mesh(new THREE.CylinderGeometry(r*.25,r,len,18,1,true),
  new THREE.MeshBasicMaterial({color,transparent:true,opacity:op,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
 m.position.copy(a).lerp(b,.5);
 m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),a.clone().sub(b).normalize());
 scene.add(m);return m}
// 远景城市/工厂剪影三层
for(let layer=0;layer<3;layer++){
 const R=128+layer*38,matL=layer===0?silhouette2:silhouette;
 for(let i=0;i<46;i++){const a=i/46*Math.PI*2+layer*.17;
  if(Math.sin(a)>0.55&&layer===0)continue;
  const x=Math.sin(a)*R,z=-34+Math.cos(a)*R*.92,h=14+((i*37+layer*19)%43),w=7+((i*13)%11);
  const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,w*.8),matL);
  b.position.set(x,h/2-2,z);b.rotation.y=a;scene.add(b);
  if(i%3===0){const ant=new THREE.Mesh(new THREE.CylinderGeometry(.18,.3,10+(i%17),5),matL);
   ant.position.set(x,h+4,z);scene.add(ant);
   const bc=new THREE.Mesh(SPH(.55,10,8),basic(0xff3b30));
   bc.position.set(x,h+9+(i%17),z);scene.add(bc);v7.beacons.push(bc)}
  if(i%4===1){const win=new THREE.Mesh(new THREE.PlaneGeometry(w*.72,h*.62),
   new THREE.MeshBasicMaterial({color:0xffb35c,transparent:true,opacity:.20,blending:THREE.AdditiveBlending,depthWrite:false}));
   win.position.set(x-Math.sin(a)*w*.45,h*.48,z-Math.cos(a)*w*.4);win.lookAt(0,h*.48,-20);scene.add(win)}}}
// 巨型机甲残骸地标（左后方）
{
 const g=new THREE.Group();g.position.set(-58,0,-82);g.rotation.y=.65;scene.add(g);
 const addG=(geo,m,pos,rot=[0,0,0],sc=[1,1,1])=>{const mm=new THREE.Mesh(geo,m);
  mm.position.set(...pos);mm.rotation.set(...rot);mm.scale.set(...sc);mm.castShadow=true;g.add(mm);return mm};
 addG(SPH(7,28,20),envMats.rust,[0,13,0],[0,0,.2],[1,1.15,.9]);
 addG(SPH(2.1,20,14),glow(0x54e0d2,1.6),[-2.4,14.5,5.6]);
 addG(TOR(2.7,.35),envMats.steel,[-2.4,14.5,5.9]);
 addG(CYL(3.2,4.4,15,14),envMats.teal,[5,6,0],[0,0,-.5]);
 addG(CYL(2.2,3.0,18,12),envMats.rust,[-7,5,2],[.3,0,.85]);
 for(let i=0;i<5;i++)addG(CONE(.8,7-i*.7,10),envMats.steel,[-4+i*2,20.5,-2],[-.5,0,(i-2)*.18]);
 addG(CYL(.5,.7,26,10),envMats.steel,[10,10,-3],[0,0,-.35]);
 beam([-60,15,-76],[-18,2,-38],3.2,0x54e0d2,.05);
}
// 熔炉高塔群 + 烟柱
for(const [x,z,h,r] of [[-26,-78,46,6],[24,-88,54,7],[48,-58,36,5],[-70,-44,32,5]]){
 tower(x,z,h,r,envMats.rust);
 addMesh(TOR(r*.82,.3),glow(0xff6a1e,1.8),[x,groundH(x,z)+h*.72,z],[Math.PI/2,0,0]);
 addMesh(SPH(1.0,16,12),glow(0xffb35c,2.6),[x,groundH(x,z)+h+1,z]);
 const smoke=new THREE.Group();smoke.position.set(x,groundH(x,z)+h+2,z);scene.add(smoke);
 for(let i=0;i<16;i++){const sp=new THREE.Mesh(SPH(1.6+i*.32,14,10),
   new THREE.MeshBasicMaterial({color:i%3?0x3a2c30:0xff8a4a,transparent:true,opacity:.16-i*.006,depthWrite:false}));
  sp.position.set(Math.sin(i*1.7)*1.8,i*2.0,Math.cos(i*1.3)*1.4);sp.scale.y=.72;smoke.add(sp)}
 v7.smokes.push(smoke);
 const pl=new THREE.PointLight(0xff7a2e,900,85,1.9);pl.position.set(x,groundH(x,z)+h*.7,z);scene.add(pl);
}
// 探照灯光束扫掠
for(const [x,z,tx,tz,c] of [[-38,-20,8,-34,0x9be8ff],[42,-24,-6,-30,0xffd9a0],[-18,-66,20,-20,0x54e0d2]]){
 addMesh(CYL(1.2,1.8,9,10),envMats.steel,[x,4.5,z]);
 addMesh(SPH(.9,16,12),glow(c,3),[x,9.6,z]);
 const bm=beam([x,9.6,z],[tx,1,tz],4.2,c,.055);
 v7.beams.push({m:bm,base:bm.quaternion.clone(),ph:x});
}
// 全息警戒环 / 广告牌
for(const [x,z,ry] of [[-16,-46,.4],[20,-52,-.5],[0,-76,0]]){
 const holo=new THREE.Mesh(new THREE.PlaneGeometry(13,5.2),
  new THREE.MeshBasicMaterial({color:0x54e0d2,transparent:true,opacity:.20,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
 holo.position.set(x,12.5,z);holo.rotation.y=ry;scene.add(holo);v7.holo.push(holo);
 const ring=new THREE.Mesh(TOR(4.6,.09),basic(0x54e0d2,.75));
 ring.position.set(x,12.5,z+.2);ring.rotation.y=ry;scene.add(ring);v7.holo.push(ring);
 addMesh(CYL(.22,.35,10,8),envMats.steel,[x,5,z]);
}
// 地面熔岩裂缝发光
for(let i=0;i<26;i++){
 const x=(rnd()*2-1)*72,z=26-rnd()*105;
 if(Math.abs(x)<6||Math.hypot(x,z+34)<20)continue;
 const len=4+rnd()*11;
 const crack=new THREE.Mesh(new THREE.PlaneGeometry(len,.32+rnd()*.4),
  new THREE.MeshBasicMaterial({color:0xff5a16,transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}));
 crack.rotation.x=-Math.PI/2;crack.rotation.z=rnd()*Math.PI;
 crack.position.set(x,groundH(x,z)*.25+.09,z);scene.add(crack);v7.lava.push(crack);
 const glowPool=new THREE.Mesh(new THREE.CircleGeometry(len*.32,20),
  new THREE.MeshBasicMaterial({color:0xff7a2e,transparent:true,opacity:.16,blending:THREE.AdditiveBlending,depthWrite:false}));
 glowPool.rotation.x=-Math.PI/2;glowPool.position.set(x,crack.position.y+.01,z);scene.add(glowPool);v7.lava.push(glowPool);
}
// 建筑细节：仓库群/拱门/风机/电缆
for(let i=0;i<10;i++){
 const side=i%2?1:-1,x=side*(22+(i*7)%26),z=18-i*10.5,ry=side*-.22;
 const wh=addMesh(extrudeShape([[-5,0],[5,0],[5,3.4],[2.6,5.6],[-2.6,5.6],[-5,3.4]],9,.15),
  i%3?envMats.teal:envMats.rust,[x,0,z],[0,ry,0]);
 addMesh(new THREE.PlaneGeometry(5.8,3.2),basic(0xffc38a,.55),
  [x-side*2.2,1.9,z+4.62],[0,ry+(side>0?Math.PI:0),0]);
 addMesh(TOR(1.5,.16),glow(0x54e0d2,1.4),[x,6.4,z],[0,ry,0]);
}
for(const [x,z] of [[-30,-6],[34,-12],[-44,-52],[58,-70]]){
 addMesh(CYL(.45,.8,24,10),envMats.steel,[x,12,z]);
 const fan=new THREE.Group();fan.position.set(x,24,z);scene.add(fan);
 for(let k=0;k<3;k++){const blade=new THREE.Mesh(extrudeShape([[0,0],[1.1,2.2],[.55,7.5],[-.35,7.2]],.16,.05),envMats.conc);
  blade.rotation.z=k*Math.PI*2/3;fan.add(blade)}
 const hub=new THREE.Mesh(SPH(.85,16,12),glow(0xffb35c,1.8));fan.add(hub);
 v7.fans.push(fan);
}
// 余烬粒子升腾
{
 const n=650,p=new Float32Array(n*3);
 for(let i=0;i<n;i++){p[i*3]=(rnd()*2-1)*85;p[i*3+1]=rnd()*30;p[i*3+2]=36-rnd()*125}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));
 const embers=new THREE.Points(g,new THREE.PointsMaterial({color:0xff9a4a,size:.22,transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}));
 embers.name='embers';scene.add(embers);
}
// Boss竞技场光柱
for(let i=0;i<8;i++){const a=i/8*Math.PI*2;
 beam([Math.sin(a)*17,11,-34+Math.cos(a)*17],[0,15,-34],1.5,i%2?0xff6a1e:0x54e0d2,.045)}
const bossLight=new THREE.PointLight(0xff6a1e,1400,95,1.8);
bossLight.position.set(0,14,-34);scene.add(bossLight);
const cyanLight=new THREE.PointLight(0x54e0d2,650,80,1.9);
cyanLight.position.set(-24,10,-8);scene.add(cyanLight);


const player=makeMech({main:'#66704f',plate:'#d8d2c4',accent:'#ff5a36',core:0x54e0d2,seed:3});
player.mesh.position.set(-4.5,0,4);player.mesh.rotation.y=-.42;scene.add(player.mesh);
const playerAnim=animateMech(player,'Walk',.34);
const enemyA=makeMech({main:'#8a3d2c',plate:'#5c4634',accent:'#ffb35c',core:0xff6a1e,seed:13});
enemyA.mesh.position.set(9.5,0,-13);enemyA.mesh.rotation.y=-.55;enemyA.mesh.scale.setScalar(.88);scene.add(enemyA.mesh);
const enemyAAnim=animateMech(enemyA,'Walk',.72);
const enemyB=makeMech({main:'#2e5a5e',plate:'#8d8a80',accent:'#54e0d2',core:0xffb35c,seed:23});
enemyB.mesh.position.set(-13,0,-18);enemyB.mesh.rotation.y=.72;enemyB.mesh.scale.setScalar(.78);scene.add(enemyB.mesh);
const enemyBAnim=animateMech(enemyB,'Idle',1.2);
const boss=makeBoss();boss.mesh.position.set(1.5,0,-34);boss.mesh.scale.setScalar(1.28);boss.mesh.rotation.y=.08;scene.add(boss.mesh);

const gun=new THREE.Group();
{
 const gm=mat('#3c4a52','#6e3b22',.34,.85,83),ga=mat('#ff5a36','#5e2c18',.42,.6,87);
 const add=(geo,material,pos,rot=[0,0,0])=>{const m=new THREE.Mesh(geo,material);
  m.position.set(...pos);m.rotation.set(...rot);gun.add(m)};
 add(CYL(.09,.13,1.55,18),gm,[0,0,-.55],[Math.PI/2,0,0]);
 add(CYL(.16,.19,.62,18),ga,[0,-.02,.08],[Math.PI/2,0,0]);
 for(let i=0;i<4;i++)add(TOR(.145,.028),glow(0x54e0d2,1.25),[0,0,-.72-i*.24]);
 add(CONE(.17,.34,18),gm,[0,0,-1.48],[-Math.PI/2,0,0]);
 add(SPH(.11,18,12),glow(0x54e0d2,3),[0,.16,-.28]);
 add(extrudeShape([[-.13,-.3],[.13,-.3],[.09,.18],[-.09,.18]],.55,.035),gm,[0,-.28,.18],[.35,0,0]);
 gun.scale.setScalar(.62);gun.position.set(.42,-.4,-.8);gun.rotation.y=.06;camera.add(gun);scene.add(camera)}

let view=params.get('view')||'god',yaw=-.16,pitch=-.08,keys={},drag=null,recoil=0;
const playerPos=new THREE.Vector3(-4.5,0,4);
function setView(v){view=v;
 document.getElementById('cross').style.display=v==='fp'?'block':'none';
 document.getElementById('frame').style.display=v==='fp'?'block':'none';
 gun.visible=v==='fp';player.mesh.visible=v!=='fp'}
setView(view==='boss'?'fp':view);
addEventListener('keydown',e=>{keys[e.key.toLowerCase()]=true;
 if(e.key.toLowerCase()==='v')setView(view==='god'?'fp':'god')});
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
renderer.domElement.addEventListener('pointerdown',e=>drag=[e.clientX,e.clientY]);
addEventListener('pointerup',()=>drag=null);
addEventListener('pointermove',e=>{if(!drag)return;
 yaw-=(e.clientX-drag[0])*.004;
 pitch=THREE.MathUtils.clamp(pitch-(e.clientY-drag[1])*.003,-.7,.55);drag=[e.clientX,e.clientY]});
renderer.domElement.addEventListener('click',()=>{playerAnim.play('Attack');recoil=1;
 setTimeout(()=>playerAnim.play(keys.w?'Walk':'Idle'),760)});
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;
 camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});

const clock=new THREE.Clock();let frames=0;
function tick(){requestAnimationFrame(tick);
 const dt=Math.min(clock.getDelta(),.05),t=clock.elapsedTime;
 const moving=keys.w||keys.a||keys.s||keys.d;
 if(moving&&view==='fp'){
  const sp=7*dt,f=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),
   r=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
  if(keys.w)playerPos.addScaledVector(f,sp);if(keys.s)playerPos.addScaledVector(f,-sp);
  if(keys.d)playerPos.addScaledVector(r,sp);if(keys.a)playerPos.addScaledVector(r,-sp);
  playerAnim.play('Walk')}else if(view==='fp'&&playerAnim.current==='Walk')playerAnim.play('Idle');
 player.mesh.position.copy(playerPos);
 player.mesh.rotation.y=view==='fp'?yaw+Math.PI:-.42;
 playerAnim.mixer.update(dt);enemyAAnim.mixer.update(dt);
 enemyBAnim.mixer.update(dt);boss.mixer.update(dt);
 enemyA.mesh.position.z=-13+Math.sin(t*.45)*2.2;
 enemyA.mesh.rotation.y=-.55+Math.sin(t*.45)*.18;
 const dust=scene.getObjectByName('dust');
 if(dust){dust.rotation.y=t*.006;dust.position.y=Math.sin(t*.4)*.5}

 // v7 场景动画
 v7.beacons.forEach((b,i)=>{b.material.opacity=1;b.visible=Math.sin(t*2.4+i*1.7)>-.15});
 v7.beams.forEach((b,i)=>{const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,Math.sin(t*.35+b.ph)*.22,Math.cos(t*.27+b.ph)*.05));
  b.m.quaternion.copy(q).multiply(b.base)});
 v7.smokes.forEach((sm,i)=>{sm.rotation.y=t*.05+i;sm.position.y+=Math.sin(t*.6+i)*.003;sm.children.forEach((c,j)=>{c.position.x+=Math.sin(t*.5+j)*.004})});
 v7.holo.forEach((h,i)=>{if(h.material)h.material.opacity=.14+.09*Math.sin(t*3+i*2)+(Math.sin(t*17+i)> .92?-.08:0);h.rotation.z+= (i%2?.0015:0)});
 v7.lava.forEach((l,i)=>{l.material.opacity=(i%2?.12:.72)+.16*Math.sin(t*2.2+i)});
 v7.fans.forEach((f,i)=>{f.rotation.z=t*(.55+i*.09);f.lookAt(camera.position.x,24,camera.position.z)});
 const embers=scene.getObjectByName('embers');
 if(embers){embers.position.y=(t*1.15)%7;embers.rotation.y=t*.012}
 bossLight.intensity=1250+320*Math.sin(t*2.6);
 recoil*=Math.pow(.001,dt);
 if(view==='god'){camera.position.set(13.5,9.5,17);camera.lookAt(-1.5,4.4,-17)}
 else{const bossView=params.get('view')==='boss';
  camera.position.set(playerPos.x,bossView?5.4:6.35,playerPos.z);
  camera.rotation.order='YXZ';camera.rotation.y=yaw;camera.rotation.x=pitch+recoil*.035;
  gun.position.z=-.85+recoil*.16;gun.rotation.x=recoil*.12}
 renderer.render(scene,camera);
 if(++frames===12)window.__ready=true}
tick();


/* ===== v8 武器/攻击/对话特效 + 血量能量背包地图 UI ===== */
const $=id=>document.getElementById(id);
const uiStyle=document.createElement('style');uiStyle.textContent=`
.panel{background:linear-gradient(135deg,rgba(10,18,20,.80),rgba(42,20,12,.74));border:1px solid rgba(84,224,210,.55);box-shadow:0 0 24px rgba(84,224,210,.18),inset 0 0 28px rgba(84,224,210,.07);clip-path:polygon(0 0,calc(100% - 16px) 0,100% 16px,100% 100%,16px 100%,0 calc(100% - 16px))}
#quest{top:92px;left:20px;padding:10px 14px;font-size:13px;line-height:1.55}
#quest b{color:#54e0d2;letter-spacing:2px}
#bars{width:330px;padding:10px 16px}
.row{display:flex;justify-content:space-between;font-size:13px;letter-spacing:2px;margin-top:4px}.row b{color:#fff}
#bossbar{padding:8px 18px 10px;width:min(600px,50vw)}
#mapWrap{top:16px;right:20px;width:196px;padding:9px 10px 7px;text-align:center}
#mapWrap b{font-size:12px;letter-spacing:4px;color:#54e0d2}
#minimap{display:block;margin:6px auto 2px;border:1px solid rgba(84,224,210,.5)}
#weapon{right:20px;bottom:20px;width:300px;padding:11px 14px}
.wname{font-size:20px;font-weight:bold;color:#fff;letter-spacing:2px}
.wsub{font-size:12px;color:#54e0d2;letter-spacing:2px;margin:2px 0 8px}
.slots{display:flex;gap:8px}.slot{flex:1;text-align:center;padding:7px 2px;font-size:12px;border:1px solid rgba(255,179,92,.45);background:#0007;color:#ffd9a0}
.slot.active{border-color:#54e0d2;color:#fff;background:rgba(20,120,118,.45);box-shadow:0 0 14px rgba(84,224,210,.55)}
.slot small{display:block;color:#9be8ff;margin-top:2px}
#combo{right:356px;top:148px;text-align:right;font-size:27px;font-weight:bold;color:#ffb35c;opacity:0;transition:opacity .2s}
#combo span{display:block;font-size:12px;letter-spacing:4px;color:#54e0d2}
#backpack{right:20px;top:248px;width:284px;padding:10px 12px;display:none}
#backpack.open{display:block}#backpack h3{margin:0 0 9px;font-size:15px;letter-spacing:4px;color:#54e0d2}
.items{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.item{border:1px solid rgba(255,179,92,.5);background:rgba(0,0,0,.55);padding:5px 3px;text-align:center;font-size:12px}
.item .ic{font-size:22px;color:#ffb35c}.item b{display:block;color:#fff;font-size:13px;margin:2px 0}.item span{color:#9be8ff}
#backpack p{font-size:12px;line-height:1.6;margin:9px 0 0;color:#ffd9a0}
#dialogue{left:50%;bottom:178px;transform:translateX(-50%);width:min(620px,48vw);padding:14px 18px 12px;display:none;pointer-events:auto}
#dialogue.open{display:block;animation:dlgIn .28s ease-out}
@keyframes dlgIn{from{opacity:0;transform:translate(-50%,18px)}to{opacity:1;transform:translate(-50%,0)}}
.dlgHead{display:flex;align-items:center;gap:12px}
.avatar{width:52px;height:52px;flex:0 0 52px;display:grid;place-items:center;font-size:24px;font-weight:bold;color:#062a2c;background:radial-gradient(circle at 35% 30%,#b8fff6,#54e0d2 45%,#0e7c86);border:2px solid #ffb35c;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}
#npcName{font-size:18px;font-weight:bold;letter-spacing:3px;color:#fff}
#npcRole{font-size:12px;color:#54e0d2;letter-spacing:2px}
#dlgText{min-height:48px;font-size:17px;line-height:1.65;margin:10px 2px 8px;color:#fff3df}
#dlgText::after{content:"▌";color:#54e0d2;animation:blink .7s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.choices{display:flex;gap:10px}.choices button{cursor:pointer;background:rgba(14,80,84,.78);color:#eafffb;border:1px solid #54e0d2;padding:7px 14px;font-size:13px}
.choices button:hover{background:rgba(84,224,210,.85);color:#062a2c}
#dlgHint{margin-left:auto;font-size:12px;color:#ffb35c;align-self:center}
#hitmark{left:50%;top:50%;transform:translate(-50%,-50%) rotate(45deg);font-size:36px;color:#fff;opacity:0;z-index:8}
#hurt{position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,transparent 45%,rgba(255,30,10,.55) 100%)}
#toast{left:50%;top:122px;transform:translateX(-50%);padding:9px 20px;font-size:15px;letter-spacing:2px;color:#fff;opacity:0;transition:opacity .25s;z-index:9}
.dmg{position:fixed;z-index:8;pointer-events:none;font-weight:bold;color:#ffd9a0;text-shadow:0 0 8px #ff5a16,0 2px 4px #000;transform:translate(-50%,-50%);animation:dmgUp 1.15s ease-out forwards}
.dmg.crit{color:#fff;font-size:31px;text-shadow:0 0 14px #54e0d2,0 0 26px #ff5a16}
@keyframes dmgUp{0%{opacity:0;margin-top:14px}18%{opacity:1}100%{opacity:0;margin-top:-58px}}
#help{left:20px;right:auto;bottom:228px;text-align:left;font-size:12px;line-height:1.65}
`;document.head.appendChild(uiStyle);
document.body.insertAdjacentHTML('beforeend',`
<div id="hurt"></div>
<div class="hud panel" id="quest"><b>◆ 主线任务</b><br>击破锈核守卫的熔炉核心<br>俯视标记弱点 · 第一人称破核</div>
<div class="hud panel" id="mapWrap"><b>荒原地图</b><canvas id="minimap" width="176" height="176"></canvas>
<div style="font-size:11px;color:#ffd9a0">▲ 你　◆ Boss　● 敌机　✦ NPC</div></div>
<div class="hud" id="combo">12 连击<span>COMBO ×1.8</span></div>
<div class="hud panel" id="weapon"><div class="wname" id="wName">磁轨炮</div>
<div class="wsub" id="wSub">青色电弧 · 破核暴击 · 能量 12</div>
<div class="slots"><div class="slot active">1 磁轨炮<small>破核</small></div>
<div class="slot">2 蜂群导弹<small>范围</small></div><div class="slot">3 电弧鞭<small>失衡</small></div></div></div>
<div class="hud panel" id="backpack"><h3>▣ 机甲背包</h3><div class="items" id="items"></div>
<p>H 修复药剂 +180 血量 · G 能量电池 +45<br>击破核心掉落锈片与装甲片</p></div>
<div class="hud panel" id="dialogue"><div class="dlgHead"><div class="avatar">扳</div>
<div><div id="npcName">老扳手</div><div id="npcRole">营地维修师 · 弱点情报</div></div></div>
<div id="dlgText"></div><div class="choices"><button id="choiceA">接受修复与情报</button>
<button id="choiceB">先去打 Boss</button><span id="dlgHint">F 继续 ▸</span></div></div>
<div class="hud panel" id="toast"></div><div class="hud" id="hitmark">＋</div>`);
$('bars').classList.add('panel');$('bossbar').classList.add('panel');
$('bars').innerHTML=`<div class="row"><span>❤ 装甲血量</span><b id="hpText"></b></div>
<div class="bar"><i id="hpFill"></i></div>
<div class="row"><span>⚡ 核心能量</span><b id="enText"></b></div>
<div class="bar c"><i id="enFill"></i></div>
<div class="row"><span>♨ 武器热量</span><b id="heatText"></b></div>
<div class="bar"><i id="heatFill" style="background:linear-gradient(90deg,#7a2c10,#ffb35c,#fff0b0)"></i></div>`;
$('bossbar').innerHTML=`<b>锈核守卫 · 熔炉巨口</b><div class="bar"><i id="bossFill"></i></div>
<div class="row"><span>姿态失衡</span><b id="bossHpText"></b></div>`;
$('help').innerHTML='WASD 移动 · V 双视角 · 点击攻击<br>1/2/3 换武器 · B 背包 · F 对话<br>H 修复药剂 · G 能量电池';

/* NPC 老扳手 */
const npc=makeMech({main:'#2e6b6e',plate:'#d8d2c4',accent:'#ffb35c',core:0xffb35c,seed:41});
npc.mesh.position.set(3.5,0,9);npc.mesh.rotation.y=-.9;npc.mesh.scale.setScalar(.58);scene.add(npc.mesh);
const npcAnim=animateMech(npc,'Idle',.6);
const npcRing=new THREE.Mesh(TOR(2.4,.07),glow(0x54e0d2,1.6));
npcRing.rotation.x=Math.PI/2;npcRing.position.set(3.5,.18,9);scene.add(npcRing);
const npcBeam=beam([3.5,7,9],[3.5,.4,9],1.1,0x54e0d2,.10);

/* 状态 / 武器 / 背包 */
const S={hp:820,hpMax:1000,en:64,enMax:100,heat:18,bossHp:7200,bossMax:10000,
 combo:0,comboT:0,weapon:0,cool:0,shake:0,hurt:0};
const WEAPONS=[
 {name:'磁轨炮',sub:'青色电弧 · 破核暴击 · 能量 12',color:0x54e0d2,css:'#54e0d2',cost:12,heat:16,dmg:420,cool:.55},
 {name:'蜂群导弹',sub:'橙色蜂群 · 范围爆炸 · 能量 20',color:0xff8a3c,css:'#ff8a3c',cost:20,heat:24,dmg:300,cool:.95},
 {name:'电弧鞭',sub:'紫色电弧 · 姿态失衡 · 能量 8',color:0xb98cff,css:'#b98cff',cost:8,heat:10,dmg:210,cool:.38}];
const BAG=[['✚','修复药剂',3,'H 使用'],['⚡','能量电池',4,'G 使用'],['◆','锈核碎片',12,'货币'],
 ['▣','装甲片',6,'减伤'],['✦','磁力地雷',5,'布阵'],['⬢','燃油罐',2,'推进']];
function renderBag(){$('items').innerHTML=BAG.map(x=>
 `<div class="item"><div class="ic">${x[0]}</div><b>${x[1]}</b><span>× ${x[2]} · ${x[3]}</span></div>`).join('')}
renderBag();
let toastTimer=0;
function toast(msg){const t=$('toast');t.textContent=msg;t.style.opacity=1;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.opacity=0,2200)}
function renderUI(){
 $('hpFill').style.width=(S.hp/S.hpMax*100)+'%';$('hpText').textContent=`${Math.round(S.hp)} / ${S.hpMax}`;
 $('enFill').style.width=(S.en/S.enMax*100)+'%';$('enText').textContent=`${Math.round(S.en)} / ${S.enMax}`;
 $('heatFill').style.width=S.heat+'%';$('heatText').textContent=Math.round(S.heat)+'%';
 $('bossFill').style.width=(S.bossHp/S.bossMax*100)+'%';
 $('bossHpText').textContent=`${Math.round(S.bossHp)} / ${S.bossMax}`;
 const c=$('combo');c.style.opacity=S.combo>=2?1:0;
 c.innerHTML=`${S.combo} 连击<span>COMBO ×${(1+S.combo*.07).toFixed(1)}</span>`}
function setWeapon(i){S.weapon=i;const w=WEAPONS[i];
 $('wName').textContent=w.name;$('wSub').textContent=w.sub;$('wSub').style.color=w.css;
 document.querySelectorAll('.slot').forEach((el,j)=>el.classList.toggle('active',j===i));
 gun.traverse(o=>{if(o.material&&o.material.emissive&&o.material.emissiveIntensity>1)o.material=glow(w.color,2.2)});
 toast('武器切换 · '+w.name);renderUI()}

/* 攻击特效：曳光 / 枪口焰 / 冲击粒子 / 冲击波 / 飘字 */
const fx=[]; // {obj,vel,life,max,grav,spin}
const fxLight=new THREE.PointLight(0x54e0d2,0,42,1.8);scene.add(fxLight);
function addFx(obj,vel,life,grav=0,spin=0){scene.add(obj);
 fx.push({obj,vel,life,max:life,grav,spin});return obj}
function tracer(from,to,color,r=.09,life=.34){
 const len=from.distanceTo(to);
 const core=new THREE.Mesh(new THREE.CylinderGeometry(r*.45,r*.45,len,8,1,true),
  new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false}));
 const halo=new THREE.Mesh(new THREE.CylinderGeometry(r*2.1,r*2.1,len,12,1,true),
  new THREE.MeshBasicMaterial({color,transparent:true,opacity:.42,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
 for(const m of[core,halo]){m.position.copy(from).lerp(to,.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),from.clone().sub(to).normalize());
  addFx(m,new THREE.Vector3(),life)}
 return halo}
function burst(at,color,n=30,speed=11,size=.16){
 for(let i=0;i<n;i++){
  const m=new THREE.Mesh(new THREE.TetrahedronGeometry(size*(0.6+Math.random())),
   new THREE.MeshBasicMaterial({color:i%4?color:0xfff0b0,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));
  m.position.copy(at);
  const v=new THREE.Vector3(Math.random()-.5,Math.random()*.9,Math.random()-.5).normalize()
   .multiplyScalar(speed*(.35+Math.random()));
  addFx(m,v,.55+Math.random()*.5,15,7)}}
function shockwave(at,color){
 const ring=new THREE.Mesh(TOR(1,.045),
  new THREE.MeshBasicMaterial({color,transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false}));
 ring.position.copy(at);ring.lookAt(camera.position);addFx(ring,new THREE.Vector3(),.6);
 ring.userData.ring=true}
function muzzle(at,color){
 const flash=new THREE.Mesh(SPH(.20,16,12),
  new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false}));
 flash.position.copy(at);flash.scale.set(1,1,2.4);addFx(flash,new THREE.Vector3(),.16);
 const halo=new THREE.Mesh(SPH(.38,18,12),
  new THREE.MeshBasicMaterial({color,transparent:true,opacity:.4,blending:THREE.AdditiveBlending,depthWrite:false}));
 halo.position.copy(at);addFx(halo,new THREE.Vector3(),.24);
 fxLight.color.set(color);fxLight.position.copy(at);fxLight.intensity=2600}
function dmgNumber(worldPos,text,crit=false){
 const p=worldPos.clone().project(camera);if(p.z>1)return;
 const el=document.createElement('div');el.className='dmg'+(crit?' crit':'');el.textContent=text;
 el.style.left=((p.x*.5+.5)*innerWidth+(Math.random()-.5)*70)+'px';
 el.style.top=((-p.y*.5+.5)*innerHeight-20)+'px';
 el.style.fontSize=crit?'31px':(19+Math.random()*7)+'px';
 document.body.appendChild(el);setTimeout(()=>el.remove(),1200)}
const TARGETS=[
 {name:'锈核守卫',pos:new THREE.Vector3(1.5,8.1,-31.2),boss:true},
 {name:'锈猎犬',pos:new THREE.Vector3(9.5,4.4,-13)},
 {name:'钉枪手',pos:new THREE.Vector3(-13,3.9,-18)}];
function fire(demo=false){
 const w=WEAPONS[S.weapon];
 if(!demo&&(S.cool>0||S.en<w.cost||S.heat>=96)){
  if(S.en<w.cost)toast('⚡ 能量不足 · 按 G 使用能量电池');
  if(S.heat>=96)toast('♨ 武器过热 · 切俯视散热更快');return}
 if(!demo){S.en-=w.cost;S.heat=Math.min(100,S.heat+w.heat);S.cool=w.cool}
 const from=view==='fp'?camera.position.clone()
   .add(new THREE.Vector3(Math.cos(yaw)*.45,-.35,-Math.sin(yaw)*.45))
   .add(new THREE.Vector3(-Math.sin(yaw)*3.4,0,-Math.cos(yaw)*3.4))
  :playerPos.clone().add(new THREE.Vector3(1.8,4.6,1.5));
 const tgt=demo?TARGETS[0]:TARGETS.reduce((a,b)=>
  from.distanceTo(a.pos)<from.distanceTo(b.pos)?a:b);
 const to=tgt.pos.clone();to.x+=(Math.random()-.5)*.8;to.y+=(Math.random()-.5)*.8;
 muzzle(from,w.color);
 const shots=S.weapon===1?6:1;
 for(let i=0;i<shots;i++){
  const end=to.clone();end.x+=(Math.random()-.5)*(S.weapon===1?4.5:.5);
  end.y+=(Math.random()-.5)*(S.weapon===1?3:.5);
  const mid=from.clone().lerp(end,.5);mid.y+=S.weapon===1?4+Math.random()*3:0;
  if(S.weapon===1){tracer(from,mid,w.color,.07,.5);tracer(mid,end,w.color,.07,.5)}
  else tracer(from,end,w.color,S.weapon===2?.09:.055,.38)}
 if(S.weapon===2){ // 电弧鞭折线
  let prev=from.clone();
  for(let i=1;i<=7;i++){const p=from.clone().lerp(to,i/7);
   p.x+=(Math.random()-.5)*1.6;p.y+=(Math.random()-.5)*1.6;
   tracer(prev,p,0xe6d6ff,.045,.3);prev=p}}
 burst(to,w.color,S.weapon===1?52:34,S.weapon===1?15:11,.17);
 shockwave(to,w.color);
 const crit=Math.random()<.38||demo;
 const dmg=Math.round(w.dmg*(crit?1.8:1)*(1+S.combo*.07)*(0.9+Math.random()*.2));
 if(tgt.boss&&!demo)S.bossHp=Math.max(0,S.bossHp-dmg);
 S.combo++;S.comboT=3.2;S.shake=crit?.5:.28;
 dmgNumber(to,(crit?'暴击 ':'')+'-'+dmg,crit);
 const hm=$('hitmark');hm.style.opacity=1;hm.style.color=crit?'#54e0d2':'#fff';
 setTimeout(()=>hm.style.opacity=0,170);
 if(crit&&Math.random()<.6){BAG[2][2]++;renderBag();toast('◆ 掉落锈核碎片 ×1')}
 renderUI()}
renderer.domElement.addEventListener('click',()=>fire());

/* 对话特效：打字机 / 选项 / 情报 */
const DLG=[
 '鸦，你那台铁鸦号的左臂液压又在漏。先别急着冲熔炉——守卫的巨口核心只在张颌时完全暴露。',
 '俯视指挥能标记弱点、放蜂群和地雷；切回驾驶舱，用磁轨炮打橙色核心，暴击能让它姿态失衡。',
 '我给你补满装甲，再塞一枚能量电池。记住：热量满了就切俯视散热，别在驾驶舱里硬撑。'];
let dlgIdx=0,dlgTimer=null,dlgOpen=false;
function typeLine(){
 const line=DLG[dlgIdx];let i=0;clearInterval(dlgTimer);$('dlgText').textContent='';
 dlgTimer=setInterval(()=>{$('dlgText').textContent=line.slice(0,++i);
  if(i>=line.length)clearInterval(dlgTimer)},26)}
function openDlg(){$('dialogue').classList.add('open');dlgOpen=true;dlgIdx=0;typeLine()}
function closeDlg(){$('dialogue').classList.remove('open');dlgOpen=false;clearInterval(dlgTimer)}
function nextDlg(){if(dlgIdx<DLG.length-1){dlgIdx++;typeLine()}
 else{closeDlg();toast('◆ 弱点情报已标记 · Boss 核心')}}
$('choiceA').onclick=()=>{S.hp=Math.min(S.hpMax,S.hp+180);BAG[1][2]++;renderBag();renderUI();
 toast('✚ 装甲修复 +180 · 获得能量电池 ×1');nextDlg()};
$('choiceB').onclick=()=>{closeDlg();toast('◆ 目标锁定 · 锈核守卫')};

/* 地图 */
const mapCtx=$('minimap').getContext('2d');let mapT=0;
function drawMap(t){
 const c=mapCtx,W=176;c.clearRect(0,0,W,W);
 c.fillStyle='#0a1a1c';c.fillRect(0,0,W,W);
 c.strokeStyle='rgba(84,224,210,.16)';c.lineWidth=1;
 for(let i=0;i<=8;i++){c.beginPath();c.moveTo(i*22,0);c.lineTo(i*22,W);c.stroke();
  c.beginPath();c.moveTo(0,i*22);c.lineTo(W,i*22);c.stroke()}
 const P=(x,z)=>[W/2+x*1.05,W/2+(z+12)*1.05];
 // 道路与竞技场
 c.strokeStyle='rgba(255,179,92,.5)';c.lineWidth=5;c.beginPath();
 let a=P(0,32),b=P(0,-34);c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.stroke();
 c.strokeStyle='rgba(255,106,30,.85)';c.lineWidth=2;c.beginPath();
 a=P(0,-34);c.arc(a[0],a[1],19,0,7);c.stroke();
 c.fillStyle='rgba(255,106,30,.14)';c.fill();
 // 建筑/塔
 c.fillStyle='#8a6a4a';
 for(const [x,z] of [[-34,-58],[38,-66],[-52,-28],[55,-34],[-26,-78],[24,-88]]){
  const p=P(x,z);c.fillRect(p[0]-3,p[1]-3,6,6)}
 // NPC
 let p=P(3.5,9);c.fillStyle='#54e0d2';c.font='13px Arial';c.fillText('✦',p[0]-6,p[1]+5);
 c.beginPath();c.arc(p[0],p[1],7+2*Math.sin(t*4),0,7);
 c.strokeStyle='rgba(84,224,210,.7)';c.stroke();
 // 敌人
 c.fillStyle='#ff5a36';
 for(const e of[enemyA.mesh.position,enemyB.mesh.position]){
  p=P(e.x,e.z);c.beginPath();c.arc(p[0],p[1],4.5,0,7);c.fill()}
 // Boss 菱形脉冲
 p=P(1.5,-34);const r=8+2.5*Math.sin(t*3.4);
 c.fillStyle='#ffb35c';c.beginPath();c.moveTo(p[0],p[1]-r);c.lineTo(p[0]+r,p[1]);
 c.lineTo(p[0],p[1]+r);c.lineTo(p[0]-r,p[1]);c.closePath();c.fill();
 c.fillStyle='#fff';c.font='bold 10px Arial';c.fillText('BOSS',p[0]-15,p[1]-14);
 // 玩家箭头 + 朝向锥
 p=P(playerPos.x,playerPos.z);
 c.save();c.translate(p[0],p[1]);c.rotate(view==='fp'?-yaw:0.42);
 c.fillStyle='rgba(84,224,210,.20)';c.beginPath();c.moveTo(0,0);
 c.lineTo(-13,-30);c.lineTo(13,-30);c.closePath();c.fill();
 c.fillStyle='#fff';c.beginPath();c.moveTo(0,-9);c.lineTo(6,7);c.lineTo(0,3);
 c.lineTo(-6,7);c.closePath();c.fill();c.restore();
 c.fillStyle='#9be8ff';c.font='10px Arial';c.fillText('N',W-14,14)}

/* 按键：武器/背包/对话/道具 */
addEventListener('keydown',e=>{
 const k=e.key.toLowerCase();
 if(k==='1'||k==='2'||k==='3')setWeapon(+k-1);
 if(k==='b'){$('backpack').classList.toggle('open');renderBag()}
 if(k==='f'){dlgOpen?nextDlg():openDlg()}
 if(k==='h'&&BAG[0][2]>0){BAG[0][2]--;S.hp=Math.min(S.hpMax,S.hp+180);
  burst(playerPos.clone().add(new THREE.Vector3(0,4,0)),0x54e0d2,26,7,.14);
  toast('✚ 修复药剂 +180 血量');renderBag();renderUI()}
 if(k==='g'&&BAG[1][2]>0){BAG[1][2]--;S.en=Math.min(S.enMax,S.en+45);
  toast('⚡ 能量电池 +45 能量');renderBag();renderUI()}});

/* v8 独立循环：特效更新 / 回复 / 地图 / 受击 */
const clock8=new THREE.Clock();let enemyAtkT=4;
function tick8(){requestAnimationFrame(tick8);
 const dt=Math.min(clock8.getDelta(),.05),t=clock8.elapsedTime;
 npcAnim.mixer.update(dt);
 npcRing.scale.setScalar(1+.08*Math.sin(t*3.4));
 npcRing.material.emissiveIntensity=1.3+.7*Math.sin(t*3.4);
 S.cool=Math.max(0,S.cool-dt);
 S.en=Math.min(S.enMax,S.en+dt*(view==='god'?7:4.5));
 S.heat=Math.max(0,S.heat-dt*(view==='god'?17:9));
 if(S.comboT>0){S.comboT-=dt;if(S.comboT<=0)S.combo=0}
 enemyAtkT-=dt;
 if(enemyAtkT<=0){enemyAtkT=4.5+Math.random()*2;
  if(view==='fp'&&!params.get('demo')){
   S.hp=Math.max(60,S.hp-38);S.hurt=1;toast('⚠ 装甲受击 -38');renderUI()}}
 S.hurt=Math.max(0,S.hurt-dt*1.4);
 $('hurt').style.opacity=Math.max(S.hurt*.9,S.hp<260?.35+.25*Math.sin(t*5):0);
 fxLight.intensity*=Math.pow(.0001,dt);
 for(let i=fx.length-1;i>=0;i--){const f=fx[i];f.life-=dt;
  if(f.life<=0){scene.remove(f.obj);fx.splice(i,1);continue}
  f.vel.y-=f.grav*dt;f.obj.position.addScaledVector(f.vel,dt);
  f.obj.rotation.x+=f.spin*dt;f.obj.rotation.y+=f.spin*.7*dt;
  const k=f.life/f.max;
  if(f.obj.userData.ring)f.obj.scale.setScalar(1+(1-k)*4.2);
  if(f.obj.material&&f.obj.material.transparent)
   f.obj.material.opacity=Math.min(f.obj.material.opacity,k*1.4)}
 if(S.shake>0){S.shake=Math.max(0,S.shake-dt*1.8);
  camera.position.x+=(Math.random()-.5)*S.shake*.22;
  camera.position.y+=(Math.random()-.5)*S.shake*.18}
 mapT-=dt;if(mapT<=0){mapT=.12;drawMap(t)}
 if(frames%20===0)renderUI()}
renderUI();drawMap(0);tick8();

/* demo 展示态：截图可见全部特效与 UI */
if(params.get('demo')){
 S.combo=12;S.comboT=999;openDlg();
 $('backpack').classList.add('open');renderBag();renderUI();
 setTimeout(()=>{fire(true);
  dmgNumber(TARGETS[0].pos.clone().add(new THREE.Vector3(2,2.2,0)),'暴击 -756',true);
  dmgNumber(TARGETS[1].pos.clone().add(new THREE.Vector3(0,1.6,0)),'-318');
  toast('◆ 掉落锈核碎片 ×1 · 弱点已标记')},650);
 setInterval(()=>{fire(true);S.combo=12;renderUI()},2400)}

/* ===== v9 内容扩充：人物 / Boss / 地图区域 / 枪械 / 剧情任务 =====
   v8 基线：1 场景区域 · 3 枪械 · 1 NPC · 1 Boss(+2 敌机) · 1 主线
   v9 扩充：4 区域 · 6 枪械 · 5 NPC · 3 Boss(+6 敌机) · 5 章剧情任务 */
document.querySelector('#title span').textContent=
 '锈核荒原 v9 · 4区域 / 6枪械 / 5NPC / 3Boss / 5章任务 · V 双视角';
$('help').innerHTML='WASD 移动 · V 双视角 · 点击攻击<br>1-6 换武器 · B 背包 · F/T 对话<br>H 修复 · G 电池 · N 推进任务';

function labelSprite(text,color='#9be8ff',scale=1){
 const c=document.createElement('canvas');c.width=512;c.height=112;
 const x=c.getContext('2d');
 x.fillStyle='rgba(6,20,22,.72)';x.strokeStyle=color;x.lineWidth=4;
 x.beginPath();x.roundRect(56,18,400,76,18);x.fill();x.stroke();
 x.font='bold 44px Arial,"Microsoft YaHei"';x.textAlign='center';
 x.fillStyle='#fff';x.fillText(text,256,72);
 const sp=new THREE.Sprite(new THREE.SpriteMaterial({
  map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false}));
 sp.scale.set(7.2*scale,1.58*scale,1);return sp}
const v9Anims=[],v9Pulse=[];

/* --- NPC ×5：老扳手(v8) + 账本/哨子/小补丁/高塔 --- */
const NPCS=[
 {name:'老扳手',role:'营地维修师 · 弱点情报',mark:'扳',
  lines:DLG.slice()},
 {name:'账本',role:'黑市商人 · 核心回收',mark:'账',pos:[8.5,12.5],ry:-2.4,
  pal:{main:'#6e4a8a',plate:'#d8c8e8',accent:'#ffb35c',core:0xffb35c,seed:61},
  lines:['锈核碎片在我这儿按三倍价收，守卫的熔炉核？那是无价之宝。',
   '新到的熔火喷射器和盐霜炮都在武器架上，按 4、5、6 就能换着用。',
   '磁暴君主的线圈怕盐霜，锈翼母巢怕熔火——别拿错家伙去送死。']},
 {name:'哨子',role:'悬赏猎手 · 怪物图鉴',mark:'哨',pos:[-13,3],ry:.9,
  pal:{main:'#8a6a2c',plate:'#e8dcc4',accent:'#54e0d2',core:0x54e0d2,seed:67},
  lines:['荒原上现在有三头大家伙：熔炉守卫、锈翼母巢、磁暴君主。',
   '锈翼母巢悬在盐碱裂谷上空，翅膀扇起的锈风能刮掉装甲漆。',
   '磁暴君主守着沉没工厂，靠近它武器热量涨得飞快，切俯视散热。']},
 {name:'小补丁',role:'战地医师 · 治疗存档',mark:'补',pos:[-7.5,14.5],ry:.5,
  pal:{main:'#3f7a4a',plate:'#eef2e2',accent:'#ff8a7a',core:0x9be89b,seed:71},
  lines:['鸦，装甲裂了就回来，我这儿有修复药剂和干净的冷却液。',
   '打 Boss 前先把血量和能量补满，背包里多备两支药剂不吃亏。',
   '你要是倒在荒原上，我会把你拖回营地——锈片可就保不住了。']},
 {name:'高塔',role:'瞭望员 · 地图预警',mark:'塔',pos:[16,-1],ry:-1.2,
  pal:{main:'#2c4a7a',plate:'#c8d8e8',accent:'#54e0d2',core:0x9be8ff,seed:73},
  lines:['从塔上看得清清楚楚：营地、裂谷、沉没工厂、熔炉竞技场，四块地。',
   '右上角地图我给你标好了，青色是营地人，橙色菱形是 Boss。',
   '磁暴高塔的电弧越来越密，君主苏醒只是时间问题。']}];
for(const def of NPCS.slice(1)){
 const unit=makeMech(def.pal);
 unit.mesh.position.set(def.pos[0],0,def.pos[1]);
 unit.mesh.rotation.y=def.ry;unit.mesh.scale.setScalar(.56);
 scene.add(unit.mesh);v9Anims.push(animateMech(unit,'Idle',Math.random()*2));
 const ring=new THREE.Mesh(TOR(2.1,.06),glow(0xffb35c,1.5));
 ring.rotation.x=Math.PI/2;ring.position.set(def.pos[0],.16,def.pos[1]);
 scene.add(ring);v9Pulse.push(ring);
 const lb=labelSprite(def.name,'#ffb35c',.5);
 lb.position.set(def.pos[0],5.6,def.pos[1]);scene.add(lb);
 beam([def.pos[0],6.4,def.pos[1]],[def.pos[0],.4,def.pos[1]],.9,0xffb35c,.07)}
const npcLabel=labelSprite('老扳手','#54e0d2',.5);
npcLabel.position.set(3.5,5.6,9);scene.add(npcLabel);

/* --- Boss ×3：锈核守卫(v8) + 锈翼母巢 + 磁暴君主 --- */
function bossUnit(pal,pos,scale,ry){
 const unit=makeMech(pal);const g=new THREE.Group();
 g.add(unit.mesh);g.position.set(...pos);g.rotation.y=ry;g.scale.setScalar(scale);
 scene.add(g);v9Anims.push(animateMech(unit,'Idle',Math.random()*2));
 return {unit,g}}
const wingBoss=bossUnit(
 {main:'#7a2c3a',plate:'#e8c8c8',accent:'#ff8a3c',core:0xff5a36,seed:91},
 [25,5.5,-27],1.55,-.5);
for(const sd of[-1,1]){ // 锈翼：三片扇形翼 + 翼尖炮
 for(let k=0;k<3;k++){
  const wing=new THREE.Mesh(
   extrudeShape([[0,0],[6.5-k*1.1,1.6-k*.5],[7.2-k*1.2,3.4-k*.4],[.6,2.6-k*.4]],.18,.06),
   mat('#8a3d4a','#4c2415',.5,.6,93+k));
  wing.position.set(sd*1.6,6.2-k*.9,-.8);wing.rotation.set(-.25,sd*(.35+k*.22),sd*(.5-k*.28));
  wing.scale.x=sd;wing.castShadow=true;wingBoss.g.add(wing)}
 const tip=new THREE.Mesh(CYL(.28,.4,3.4,12),darkMetal);
 tip.position.set(sd*7.6,8.6,-1.6);tip.rotation.x=Math.PI/2;wingBoss.g.add(tip);
 const eye=new THREE.Mesh(SPH(.34,16,12),glow(0xff5a36,2.6));
 eye.position.set(sd*7.6,8.6,.2);wingBoss.g.add(eye)}
const wingLabel=labelSprite('锈翼母巢','#ff8a3c',1.25);
wingLabel.position.set(25,19,-27);scene.add(wingLabel);
TARGETS.push({name:'锈翼母巢',pos:new THREE.Vector3(25,13,-27),boss:true});

const stormBoss=bossUnit(
 {main:'#2c3a6e',plate:'#9ab8d8',accent:'#9be8ff',core:0x54e0d2,seed:97},
 [-25,0,-29],1.8,.55);
for(let k=0;k<3;k++){ // 磁暴线圈塔 + 电弧球
 const coil=new THREE.Mesh(TOR(1.5-k*.32,.17),glow(0x54e0d2,1.9));
 coil.position.set(0,8.6+k*1.15,-1.5);coil.rotation.x=Math.PI/2;stormBoss.g.add(coil)}
const orb=new THREE.Mesh(SPH(.72,22,16),glow(0xbfefff,2.8));
orb.position.set(0,12.6,-1.5);stormBoss.g.add(orb);v9Pulse.push(orb);
for(const sd of[-1,1]){
 const pylon=new THREE.Mesh(CYL(.32,.55,7.5,10),envMats.steel);
 pylon.position.set(sd*3.4,5.5,-1.2);pylon.rotation.z=sd*-.18;stormBoss.g.add(pylon);
 const tip=new THREE.Mesh(SPH(.4,16,12),glow(0x54e0d2,2.4));
 tip.position.set(sd*4.05,9.4,-1.2);stormBoss.g.add(tip)}
const stormLabel=labelSprite('磁暴君主','#54e0d2',1.25);
stormLabel.position.set(-25,24,-29);scene.add(stormLabel);
TARGETS.push({name:'磁暴君主',pos:new THREE.Vector3(-25,11,-29),boss:true});
const bossLabel=labelSprite('锈核守卫','#ffb35c',1.3);
bossLabel.position.set(1.5,17.5,-34);scene.add(bossLabel);

/* --- 敌机 +4（共 6）：巡逻小怪 --- */
const v9Enemies=[];
for(const [x,z,seed,main] of [[-18,-7,101,'#6e5a2c'],[18,-17,103,'#5a2c6e'],
    [-8,-24,107,'#2c6e5a'],[13,3,109,'#8a4a26']]){
 const unit=makeMech({main,plate:'#c8c0b0',accent:'#ff5a36',core:0xff8a3c,seed});
 unit.mesh.position.set(x,0,z);unit.mesh.scale.setScalar(.72);
 unit.mesh.rotation.y=Math.random()*3;scene.add(unit.mesh);
 v9Anims.push(animateMech(unit,'Walk',Math.random()));
 v9Enemies.push({unit,x,z,ph:Math.random()*6});
 TARGETS.push({name:'巡逻敌机',pos:new THREE.Vector3(x,3.6,z)})}

/* --- 枪械 ×6：+ 熔火喷射 / 盐霜炮 / 重锤冲击炮（键 4/5/6） --- */
WEAPONS.push(
 {name:'熔火喷射',sub:'橙红熔流 · 克锈翼母巢 · 能量 16',color:0xff5a16,css:'#ff8a4a',cost:16,heat:22,dmg:360,cool:.7},
 {name:'盐霜炮',sub:'冰蓝盐霜 · 克磁暴君主 · 能量 14',color:0x9be8ff,css:'#9be8ff',cost:14,heat:6,dmg:330,cool:.6},
 {name:'重锤冲击炮',sub:'金色重锤 · 姿态粉碎 · 能量 26',color:0xffd35c,css:'#ffd35c',cost:26,heat:30,dmg:640,cool:1.25});
$('weapon').style.width='392px';
document.querySelector('#weapon .slots').innerHTML=
 WEAPONS.map((w,i)=>`<div class="slot${i===S.weapon?' active':''}">${i+1} ${w.name}<small>${w.sub.split('·')[1].trim()}</small></div>`).join('');
addEventListener('keydown',e=>{
 if(['4','5','6'].includes(e.key))setWeapon(+e.key-1)});

/* --- 地图区域 ×4：拾荒营地 / 盐碱裂谷 / 沉没工厂 / 熔炉竞技场(v8) --- */
const ZONES=[
 {name:'拾荒营地',x:0,z:16,color:'#54e0d2'},
 {name:'盐碱裂谷',x:40,z:-8,color:'#9be8ff'},
 {name:'沉没工厂',x:-42,z:-14,color:'#ffb35c'},
 {name:'熔炉竞技场',x:0,z:-34,color:'#ff8a3c'}];
// 营地：帐篷 + 篝火 + 货箱 + 串灯
for(const [x,z,ry] of [[-11,18,.5],[11,19,-.6],[-15,10,1.1],[15,10,-1.2]]){
 addMesh(CONE(3.4,4.2,6),mat('#7a6a4a','#4c3418',.85,.1,111),[x,2.1,z],[0,ry,0],[1,1,.82]);
 addMesh(SPH(.34,14,10),glow(0xffb35c,2.6),[x,4.5,z])}
for(let i=0;i<8;i++)addMesh(new THREE.BoxGeometry(1.5,1.5,1.5),
 i%2?envMats.teal:envMats.rust,[-6+i*1.7,.75,21.5+(i%2)*1.2],[0,i*.4,0]);
const campfire=new THREE.Mesh(SPH(.85,18,12),glow(0xff7a2e,2.4));
campfire.position.set(0,1,17);campfire.scale.y=1.5;scene.add(campfire);v9Pulse.push(campfire);
beam([0,7,17],[0,1,17],1.6,0xff8a3c,.08);
// 盐碱裂谷：盐晶簇 + 裂谷拱门
for(let i=0;i<22;i++){
 const x=34+((i*37)%18),z=-18+((i*23)%22),h=1.6+((i*13)%40)/9;
 addMesh(CONE(.55,h,6),i%3?glow(0xd8f4ff,.55):glow(0x9be8ff,.9),
  [x,h/2,z],[((i%5)-2)*.09,0,((i%7)-3)*.08])}
addMesh(TOR(7,.7,Math.PI),envMats.rock,[42,0,-8],[0,.5,0]);
// 沉没工厂：倾斜烟囱 + 断裂厂房 + 管道
for(const [x,z,h,tilt] of [[-42,-20,26,.16],[-48,-8,19,-.22],[-37,-4,14,.3]]){
 addMesh(CYL(1.7,2.6,h,14),envMats.rust,[x,h/2,z],[tilt,0,tilt*.6]);
 addMesh(TOR(1.85,.24),glow(0xff6a1e,1.5),[x+tilt*h*.55,h,z],[Math.PI/2,0,0])}
for(let i=0;i<5;i++)addMesh(new THREE.BoxGeometry(7,4.5-i*.5,6),
 i%2?envMats.teal:envMats.conc,[-46+i*4.2,2,-26+(i%2)*5],[0,i*.35,(i%3-1)*.07]);
for(let i=0;i<6;i++)addMesh(CYL(.7,.7,7,12),envMats.steel,[-34,1,-22+i*3.4],[Math.PI/2,0,.4]);
// 磁暴高塔（裂谷后方地标）
tower(50,-46,40,4.2,envMats.steel);
for(let k=0;k<4;k++)addMesh(TOR(3.4-k*.55,.2),glow(0x54e0d2,1.7),
 [50,26+k*4.4,-46],[Math.PI/2,0,0]);
beam([50,46,-46],[50,20,-46],2.4,0x54e0d2,.10);
for(const zn of ZONES){
 const lb=labelSprite(zn.name,zn.color,1.1);
 lb.position.set(zn.x,zn.name==='熔炉竞技场'?21:13,zn.z);scene.add(lb)}

/* --- 剧情任务 ×5 章 --- */
const CHAPTERS=[
 {t:'第一章 · 锈蚀之日',d:'在拾荒营地与老扳手对话，了解守卫弱点',reward:'修复 +180'},
 {t:'第二章 · 裂谷之翼',d:'前往盐碱裂谷，用熔火喷射(4)击退锈翼母巢',reward:'锈核碎片 ×6'},
 {t:'第三章 · 沉没工厂',d:'深入沉没工厂，用盐霜炮(5)冻结磁暴君主线圈',reward:'装甲片 ×4'},
 {t:'第四章 · 三核归一',d:'集齐三枚 Boss 核心，账本处合成重锤冲击炮(6)',reward:'重锤冲击炮'},
 {t:'第五章 · 熔炉之心',d:'回到熔炉竞技场，俯视标记 + 第一人称破核，终结锈核守卫',reward:'荒原黎明'}];
let chapter=0;
function renderQuest(){
 const ch=CHAPTERS[Math.min(chapter,CHAPTERS.length-1)];
 $('quest').innerHTML=`<b>◆ ${ch.t}</b>（${Math.min(chapter+1,5)}/5）<br>${ch.d}<br>`+
  `<span style="color:#ffb35c">奖励：${ch.reward} · 按 N 推进</span>`}
renderQuest();
addEventListener('keydown',e=>{
 if(e.key.toLowerCase()!=='n')return;
 if(chapter>=CHAPTERS.length-1){toast('◆ 剧情已通关 · 荒原黎明');return}
 const done=CHAPTERS[chapter];chapter++;
 if(chapter===1){S.hp=Math.min(S.hpMax,S.hp+180)}
 if(chapter===2){BAG[2][2]+=6}
 if(chapter===3){BAG[3][2]+=4}
 if(chapter===4){setWeapon(5)}
 renderBag();renderUI();renderQuest();
 toast(`◆ ${done.t} 完成 · ${done.reward}`)});

/* --- T 键轮换 NPC 对话 --- */
let npcTalk=0;
addEventListener('keydown',e=>{
 if(e.key.toLowerCase()!=='t')return;
 npcTalk=(npcTalk+1)%NPCS.length;const def=NPCS[npcTalk];
 document.querySelector('.avatar').textContent=def.mark;
 $('npcName').textContent=def.name;$('npcRole').textContent=def.role;
 DLG.splice(0,DLG.length,...def.lines);openDlg()});

/* --- 小地图扩充：四区域 + 新 Boss/NPC --- */
const drawMapV8=drawMap;
drawMap=function(t){
 drawMapV8(t);const c=mapCtx,W=176;
 const P=(x,z)=>[W/2+x*1.05,W/2+(z+12)*1.05];
 for(const zn of ZONES){const p=P(zn.x,zn.z);
  c.fillStyle=zn.color;c.font='bold 9px Arial';c.textAlign='center';
  c.fillText(zn.name,p[0],p[1]-10);c.textAlign='left'}
 c.fillStyle='#54e0d2';c.font='11px Arial';
 for(const def of NPCS.slice(1)){const p=P(def.pos[0],def.pos[1]);
  c.fillText('✦',p[0]-5,p[1]+4)}
 for(const [x,z,txt,col] of [[25,-27,'翼','#ff8a3c'],[-25,-29,'磁','#54e0d2']]){
  const p=P(x,z),r=6+2*Math.sin(t*3.4);
  c.fillStyle=col;c.beginPath();c.moveTo(p[0],p[1]-r);c.lineTo(p[0]+r,p[1]);
  c.lineTo(p[0],p[1]+r);c.lineTo(p[0]-r,p[1]);c.closePath();c.fill();
  c.fillStyle='#fff';c.font='bold 9px Arial';c.fillText(txt,p[0]-4,p[1]+3)}
 c.fillStyle='#ff5a36';
 for(const e of v9Enemies){const p=P(e.unit.mesh.position.x,e.unit.mesh.position.z);
  c.beginPath();c.arc(p[0],p[1],3.4,0,7);c.fill()}};

/* --- v9 动画循环 --- */
const clock9=new THREE.Clock();
function tick9(){requestAnimationFrame(tick9);
 const dt=Math.min(clock9.getDelta(),.05),t=clock9.elapsedTime;
 for(const a of v9Anims)a.mixer.update(dt);
 wingBoss.g.position.y=5.5+Math.sin(t*1.15)*.85;
 wingBoss.g.rotation.z=Math.sin(t*.8)*.05;
 stormBoss.g.rotation.y=.55+Math.sin(t*.4)*.14;
 for(const e of v9Enemies){
  e.unit.mesh.position.x=e.x+Math.sin(t*.42+e.ph)*3.2;
  e.unit.mesh.position.z=e.z+Math.cos(t*.42+e.ph)*2.4;
  e.unit.mesh.rotation.y=Math.atan2(Math.cos(t*.42+e.ph),-Math.sin(t*.42+e.ph))}
 v9Pulse.forEach((p,i)=>{const s=1+.1*Math.sin(t*3.2+i*1.4);
  if(p.geometry&&p.geometry.type==='TorusGeometry')p.scale.set(s,s,1);
  else p.scale.setScalar(s)});
 campfire.scale.y=1.5+.35*Math.sin(t*7.3)}
tick9();

/* demo 展示态补强：第二章 + 新武器槽可见 */
if(params.get('demo')){chapter=1;renderQuest()}

/* 低配/截图模式：?low=1 关阴影降分辨率，软件渲染也能跑 */
if(params.get('low')){
 renderer.setPixelRatio(1);sun.castShadow=false;
 scene.traverse(o=>{o.castShadow=false})}

/* ===== v10 UI 瘦身：缩小 / 半透明 / 可折叠（不挡画面） =====
   mu 反馈 UI 太大影响画面。原则：默认只留战斗必需信息贴边小条，
   任务/地图/武器/帮助可一键折叠；U 全局隐藏/恢复；面板半透明，
   鼠标悬停才变实。玩法数值零改动。 */
document.title='RUSTCORE v10 — UI 瘦身版';
document.querySelector('#title span').textContent='锈核荒原 v10 · UI缩小半透明 · U 隐藏界面';
const ui10=document.createElement('style');ui10.textContent=`
/* --- 全局：面板半透明毛玻璃，悬停变实 --- */
.panel{background:linear-gradient(135deg,rgba(10,18,20,.42),rgba(42,20,12,.36))!important;
 border:1px solid rgba(84,224,210,.32)!important;box-shadow:0 2px 14px rgba(0,0,0,.28)!important;
 /* 不用 backdrop-filter：全屏 WebGL 上逐帧模糊太吃性能，只用半透明 */
 clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,10px 100%,0 calc(100% - 10px));
 opacity:.86;transition:opacity .18s,transform .22s}
.panel:hover{opacity:1}
.hud{transition:opacity .18s,transform .22s}
/* --- 标题：30px→17px --- */
#title{top:10px;left:12px;opacity:.9}
#title b{font-size:17px;letter-spacing:2px}
#title span{font-size:10px;margin-top:1px;opacity:.75}
/* --- 任务：贴左上小卡，可折叠 --- */
#quest{top:52px;left:12px;width:186px;padding:6px 9px;font-size:11px;line-height:1.45}
#quest b{letter-spacing:1px}
/* --- 血量/能量/热量：300→204px，条 12→6px --- */
#bars{left:12px;bottom:12px;width:204px;padding:6px 10px 8px}
#bars .row{font-size:10px;letter-spacing:1px;margin-top:3px}
#bars .bar{height:6px;margin:2px 0 3px;border-color:rgba(255,179,92,.45)}
/* --- Boss 条：620→360px --- */
#bossbar{top:10px;width:min(360px,42vw);padding:5px 12px 7px;font-size:11px}
#bossbar .bar{height:7px;margin:3px 0 2px}
#bossbar b{letter-spacing:2px;font-size:12px}
#bossbar .row{font-size:10px}
/* --- 地图：196→122px --- */
#mapWrap{top:10px;right:12px;width:122px;padding:5px 6px 4px}
#mapWrap b{font-size:10px;letter-spacing:2px}
#minimap{width:108px;height:108px;margin:3px auto 1px;border-color:rgba(84,224,210,.35)}
#mapWrap div{font-size:9px!important}
/* --- 武器：392→248px，槽位紧凑 --- */
#weapon{right:12px;bottom:12px;width:248px!important;padding:6px 9px 8px}
.wname{font-size:14px;letter-spacing:1px}
.wsub{font-size:10px;letter-spacing:0;margin:0 0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.slots{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
.slot{padding:4px 1px;font-size:10px;line-height:1.25}
.slot small{font-size:9px;margin-top:0}
/* --- 背包 / 对话：同步缩小 --- */
#backpack{right:12px;top:158px;width:216px;padding:7px 9px}
#backpack h3{font-size:12px;letter-spacing:2px;margin-bottom:6px}
.items{gap:5px}.item{font-size:10px;padding:3px 2px}
.item .ic{font-size:15px}.item b{font-size:11px}
#backpack p{font-size:10px;line-height:1.45;margin-top:6px}
#dialogue{bottom:104px;width:min(440px,44vw);padding:9px 13px 8px}
.avatar{width:34px;height:34px;flex-basis:34px;font-size:16px}
#npcName{font-size:14px;letter-spacing:2px}#npcRole{font-size:10px}
#dlgText{min-height:34px;font-size:13px;line-height:1.5;margin:6px 2px 5px}
.choices{gap:6px}.choices button{padding:4px 9px;font-size:11px}
#dlgHint{font-size:10px}
/* --- 帮助 / 连击 / 提示：小字贴边 --- */
#help{left:12px;bottom:104px;font-size:10px;line-height:1.5;opacity:.62}
#help:hover{opacity:.95}
#combo{right:142px;top:64px;font-size:17px}
#combo span{font-size:9px;letter-spacing:2px}
#toast{top:64px;padding:5px 13px;font-size:12px;letter-spacing:1px}
#cross{font-size:18px;opacity:.85}
/* --- 折叠态：只留一条小标签 --- */
.folded{display:none!important}
.foldBtn{pointer-events:auto;cursor:pointer;background:rgba(10,24,26,.55);color:#9be8ff;
 border:1px solid rgba(84,224,210,.4);border-radius:3px;font-size:10px;line-height:1;
 padding:3px 7px;letter-spacing:1px;font-family:inherit}
.foldBtn:hover{background:rgba(84,224,210,.75);color:#062a2c}
.foldBar{position:fixed;z-index:10;right:12px;top:194px;display:flex;gap:4px;pointer-events:auto}
body.uiHidden .hud,body.uiHidden .foldBar{opacity:0!important;pointer-events:none!important}
body.uiHidden #cross{opacity:.85!important}
@media (max-width:900px){#quest{display:none}#help{display:none}
 #bars{width:160px}#weapon{width:196px!important}#mapWrap{width:96px}
 #minimap{width:84px;height:84px}#bossbar{width:52vw}}
`;document.head.appendChild(ui10);

/* 折叠按钮：任务/地图/武器/帮助 各自收起，U 全局隐藏 */
const FOLDABLE=[['quest','任务'],['mapWrap','地图'],['weapon','武器'],['help','帮助']];
const foldBar=document.createElement('div');foldBar.className='foldBar';
for(const [id,label] of FOLDABLE){
 const el=$(id);if(!el)continue;
 const btn=document.createElement('button');btn.className='foldBtn';btn.textContent=label+' ▾';
 btn.title='折叠/展开'+label;
 btn.onclick=e=>{e.stopPropagation();const f=el.classList.toggle('folded');
  btn.textContent=label+(f?' ▸':' ▾')};
 foldBar.appendChild(btn); /* 按钮在面板外，折叠后面板整体消失 */
}
const uiBtn=document.createElement('button');uiBtn.className='foldBtn';uiBtn.textContent='UI 隐藏 (U)';
uiBtn.onclick=e=>{e.stopPropagation();toggleUI()};
foldBar.appendChild(uiBtn);document.body.appendChild(foldBar);
function toggleUI(){const h=document.body.classList.toggle('uiHidden');
 uiBtn.textContent=h?'UI 显示 (U)':'UI 隐藏 (U)';
 if(!h)toast('界面已恢复 · U 隐藏')}
addEventListener('keydown',e=>{
 if(e.key.toLowerCase()==='u')toggleUI()});
/* 截图/展示：?ui=mini 默认折叠任务+帮助，只留战斗必需 */
if(params.get('ui')==='mini'||params.get('demo')){
 for(const id of['quest','help']){const el=$(id);if(el)el.classList.add('folded')}
 document.querySelectorAll('.foldBtn').forEach(b=>{
  if(b.textContent.startsWith('任务'))b.textContent='任务 ▸';
  if(b.textContent.startsWith('帮助'))b.textContent='帮助 ▸'})}
if(params.get('ui')==='hidden')document.body.classList.add('uiHidden');
