// Shared by server.js (require) and index.html (<script>): the sheep "car" physics.
// Same code on both sides = client prediction matches the server, so it feels instant at 10-60 ms ping.
(function(){
const DT=1/60,R=130,           // physics step, arena radius (m)
  VMAX=13.5,                    // top speed reached after ~5 s of holding W (m/s, ~30 km/h)
  CREEP=0.0046;                // after that: +1 km/h per 60 s
const cl=(v,a,b)=>Math.max(a,Math.min(b,v)),nrm=a=>Math.atan2(Math.sin(a),Math.cos(a));
function segPt(x,z,f){const ex=f[2]-f[0],ez=f[3]-f[1],t=cl(((x-f[0])*ex+(z-f[1])*ez)/(ex*ex+ez*ez),0,1);return[f[0]+ex*t,f[1]+ez*t]}

// s: {x,z,yaw,vx,vz,run,tx,tz}   i: {f:-1..1, s:-1..1, b:0|1}   (f=W/S, s=D/A, b=Space handbrake)
function drive(s,i,dt){
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),lx=fz,lz=-fx;
  const m=Math.hypot(s.tx,s.tz),ctl=Math.max(0,1-m/.8),hb=!!i.b&&ctl>.3;   // wobbling sheep lose control
  let vf=s.vx*fx+s.vz*fz,vl=s.vx*lx+s.vz*lz;                              // forward / sideways velocity
  if(i.f>0&&!hb&&ctl>.5)s.run+=dt;else s.run=Math.max(0,s.run-(hb?.6:i.f<0?3:.7)*dt);
  const u=Math.min(1,s.run/3),cap=VMAX*u*u*(3-2*u)+CREEP*Math.max(0,s.run-3);
  if(i.f>0&&!hb)vf+=Math.min(9,Math.max(0,cap-vf)*6)*ctl*dt;
  else if(i.f<0)vf=vf>0?vf-12*dt:Math.max(-12,vf-8*dt);
  vf-=vf*(hb?.2:.22)*dt;
  s.sl=hb?1:Math.max(0,(s.sl||0)-.55*dt);                                 // slide memory: grip stays loose after letting go
  vl-=vl*Math.min(1,(hb?.35:6-5*s.sl)*dt);
  const sp=Math.hypot(vf,vl);
  s.yaw-=i.s*(1.5+s.sl)*Math.min(1,.2+sp/5)*ctl*(vf<-.5?-1:1)*dt;
  s.vx=fx*vf+lx*vl;s.vz=fz*vf+lz*vl;
  s.x+=s.vx*dt;s.z+=s.vz*dt;
}
function bounce(a,nx,nz){const vn=a.vx*nx+a.vz*nz;if(vn<0){if(vn<-4)a.run*=.5;a.vx-=1.25*vn*nx;a.vz-=1.25*vn*nz}}
function collideStatic(a,W){
  for(const [rx,rz,rr] of W.rocks){const dx=a.x-rx,dz=a.z-rz,d=Math.hypot(dx,dz),m=rr+1.1;
    if(d<m&&d>.001){const nx=dx/d,nz=dz/d;a.x=rx+nx*m;a.z=rz+nz*m;bounce(a,nx,nz)}}
  for(const f of W.fences){const p=segPt(a.x,a.z,f),dx=a.x-p[0],dz=a.z-p[1],d=Math.hypot(dx,dz);
    if(d<1.3&&d>.001){const nx=dx/d,nz=dz/d;a.x=p[0]+nx*1.3;a.z=p[1]+nz*1.3;bounce(a,nx,nz)}}
  const r=Math.hypot(a.x,a.z);
  if(r>R-1.1){const nx=-a.x/r,nz=-a.z/r;a.x=-nx*(R-1.1);a.z=-nz*(R-1.1);bounce(a,nx,nz)}
}
const api={DT,R,VMAX,cl,nrm,segPt,drive,collideStatic};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.SH=api;
})();
