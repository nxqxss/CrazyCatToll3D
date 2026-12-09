// Shared by server.js (require) and index.html (<script>): the sheep "car" physics.
// Same code on both sides = client prediction matches the server, so it feels instant at 10-60 ms ping.
(function(){
const OPEN_V=30/3.6,           // chests open when hit head-on at 30 km/h or more (m/s)
  DT=1/60,R=130,               // physics step, arena radius (m)
  VMAX=13.5,                   // top speed reached after ~5 s of holding W (m/s)
  CREEP=0.0046,                // after that: +1 km/h per 60 s
  DASH_CD=6;                   // Shift dash cooldown (s)
const cl=(v,a,b)=>Math.max(a,Math.min(b,v)),nrm=a=>Math.atan2(Math.sin(a),Math.cos(a));
function segPt(x,z,f){const ex=f[2]-f[0],ez=f[3]-f[1],t=cl(((x-f[0])*ex+(z-f[1])*ez)/(ex*ex+ez*ez),0,1);return[f[0]+ex*t,f[1]+ez*t]}

// s: {x,z,yaw,vx,vz,run,tx,tz,dash,dcd,nitro}   i: {f:-1..1, s:-1..1, b:0|1, d:0|1}   (f=W/S, s=D/A, b=Space handbrake, d=Shift dash)
function drive(s,i,dt){
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),lx=fz,lz=-fx;
  s.dcd=Math.max(0,(s.dcd||0)-dt);s.dash=Math.max(0,(s.dash||0)-dt);s.nitro=Math.max(0,(s.nitro||0)-dt);
  const m=Math.hypot(s.tx,s.tz),ctl=Math.max(0,1-m/.8),hb=!!i.b&&ctl>.3;   // wobbling sheep lose control
  let vf=s.vx*fx+s.vz*fz,vl=s.vx*lx+s.vz*lz;                              // forward / sideways velocity
  if(i.d&&s.dcd<=0&&ctl>.5&&!hb){s.dcd=DASH_CD;s.dash=.45;vf=Math.max(vf,0)+4;s.run=Math.max(s.run,3.2)}   // dash: instant kick + short thrust
  const nk=s.nitro>0?1.3:1;                                                // NITRO item: higher top speed and punchier acceleration
  if(i.f>0&&!hb&&ctl>.5)s.run+=dt;else s.run=Math.max(0,s.run-(hb?.6:i.f<0?3:.7)*dt);
  const u=Math.min(1,s.run/3),cap=(VMAX*u*u*(3-2*u)+CREEP*Math.max(0,s.run-3))*nk;
  if(i.f>0&&!hb)vf+=Math.min(9*nk,Math.max(0,cap-vf)*6)*ctl*dt;
  else if(i.f<0)vf=vf>0?vf-12*dt:Math.max(-12,vf-8*dt);
  if(s.dash>0)vf=Math.min(21,vf+20*ctl*dt);
  else if(vf>cap+1.5&&i.f>=0)vf-=(vf-cap)*.9*dt;                          // boosts (dash / pads / explosions) fade back to normal speed
  vf-=vf*(hb?.2:.22)*dt;
  s.sl=hb?1:Math.max(0,(s.sl||0)-.55*dt);                                 // slide memory: grip stays loose after letting go
  vl-=vl*Math.min(1,(hb?.35:6-5*s.sl)*dt);
  const sp=Math.hypot(vf,vl);
  s.yaw-=i.s*(1.5+s.sl)*Math.min(1,.2+sp/5)*ctl*(vf<-.5?-1:1)*dt;
  s.vx=fx*vf+lx*vl;s.vz=fz*vf+lz*vl;
  s.x+=s.vx*dt;s.z+=s.vz*dt;
}
// ground effects. W.zones=[x,z,r,type] (0 mud = slows you, 1 ice = no grip), W.pads=[x,z,yaw] (boost pads)
function terrain(a,W,dt){
  if(W.zones)for(const z of W.zones){const dx=a.x-z[0],dz=a.z-z[1];
    if(dx*dx+dz*dz<z[2]*z[2]){
      if(z[3]===0){const k=Math.max(0,1-2.2*dt);a.vx*=k;a.vz*=k;a.run=Math.max(0,a.run-1.5*dt)}
      else a.sl=Math.max(a.sl||0,.95)}}
  if(W.pads)for(const p of W.pads){const dx=a.x-p[0],dz=a.z-p[1];
    if(dx*dx+dz*dz<9){const fx=Math.sin(p[2]),fz=Math.cos(p[2]);
      if(a.vx*fx+a.vz*fz<19){a.vx+=fx*55*dt;a.vz+=fz*55*dt}
      a.run=Math.max(a.run,3)}}
}
function bounce(a,nx,nz){const vn=a.vx*nx+a.vz*nz;if(vn<0){if(vn<-4)a.run*=.5;a.vx-=1.25*vn*nx;a.vz-=1.25*vn*nz}}
function collideStatic(a,W){
  for(const [rx,rz,rr] of W.rocks){const dx=a.x-rx,dz=a.z-rz,d=Math.hypot(dx,dz),m=rr+1.1;
    if(d<m&&d>.001){const nx=dx/d,nz=dz/d;a.x=rx+nx*m;a.z=rz+nz*m;bounce(a,nx,nz)}}
  for(const f of W.fences){const p=segPt(a.x,a.z,f),dx=a.x-p[0],dz=a.z-p[1],d=Math.hypot(dx,dz);
    if(d<1.3&&d>.001){const nx=dx/d,nz=dz/d;a.x=p[0]+nx*1.3;a.z=p[1]+nz*1.3;bounce(a,nx,nz)}}
  if(W.chests)for(let i=0;i<W.chests.length;i++){const c=W.chests[i];if(c[2])continue;          // c=[x,z,open,respawnTimer]
    const dx=a.x-c[0],dz=a.z-c[1],d=Math.hypot(dx,dz),m=2.2;
    if(d<m&&d>.001){const nx=dx/d,nz=dz/d;
      if(!W.lock&&-(a.vx*nx+a.vz*nz)>=OPEN_V){c[2]=1;a.opened=i}                              // fast enough: smash it open and plough through
      else{a.x=c[0]+nx*m;a.z=c[1]+nz*m;bounce(a,nx,nz)}}}                                      // too slow: it is a solid box
  const r=Math.hypot(a.x,a.z);
  if(r>R-1.1){const nx=-a.x/r,nz=-a.z/r;a.x=-nx*(R-1.1);a.z=-nz*(R-1.1);bounce(a,nx,nz)}
}
const api={OPEN_V,DASH_CD,DT,R,VMAX,cl,nrm,segPt,drive,terrain,collideStatic};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.SH=api;
})();
