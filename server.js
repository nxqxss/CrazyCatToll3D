// Run:  node server.js      (no npm install, no admin rights)
// Env:  PORT=3000  BOTS=5 (bots when one human plays; 2+ humans = no bots)
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os');
const PORT=+process.env.PORT||3000,BOTS=+(process.env.BOTS??5),R=50,DT=1/60;

const DIR=typeof __dirname!=='undefined'?__dirname:process.cwd();
process.on('uncaughtException',e=>console.error('Error:',e.message));
console.log('Serving files from: '+DIR);
const srv=http.createServer((q,r)=>{
  console.log('[http] '+(q.socket.remoteAddress||'').replace('::ffff:','')+'  '+q.url);
  let u=decodeURIComponent(q.url.split('?')[0]);
  if(u==='/'){let l=[];try{l=fs.readdirSync(DIR).filter(n=>/^index.*\.html$/i.test(n))}catch(e){}
    u='/'+(l.includes('index.html')?'index.html':l[0]||'index.html')}
  const f=path.join(DIR,u);
  if(!f.startsWith(DIR)||/server\.js$/.test(f))return r.writeHead(404).end();
  fs.readFile(f,(e,d)=>{if(e)return r.writeHead(404,{'Content-Type':'text/plain'}).end('Not found: '+u+'\nThe server is looking in this folder:\n'+DIR+'\nPut index.html in that folder (same place as server.js) and reload.');
    r.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':'application/octet-stream'});r.end(d)});
});

// ---------- minimal WebSocket (RFC 6455) ----------
const clients=new Set();let nextCid=1;
srv.on('upgrade',(req,sock)=>{
  console.log('[game] connection from '+(sock.remoteAddress||'').replace('::ffff:',''));
  const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+
    crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  sock.setNoDelay(true);
  const c={sock,id:nextCid++,name:'',sheep:null,in:{f:0,s:0,d:0,j:0},buf:Buffer.alloc(0)};
  clients.add(c);
  sock.on('data',d=>{c.buf=Buffer.concat([c.buf,d]);parse(c)});
  sock.on('close',()=>drop(c));sock.on('error',()=>drop(c));
});
function parse(c){
  for(;;){
    const b=c.buf;if(b.length<2)return;
    let len=b[1]&127,off=2;
    if(len===126){if(b.length<4)return;len=b.readUInt16BE(2);off=4}
    else if(len===127){if(b.length<10)return;len=Number(b.readBigUInt64BE(2));off=10}
    const masked=b[1]&128;if(masked)off+=4;
    if(b.length<off+len)return;
    const op=b[0]&15;let p=Buffer.from(b.slice(off,off+len));
    if(masked){const m=b.slice(off-4,off);for(let i=0;i<p.length;i++)p[i]^=m[i&3]}
    c.buf=b.slice(off+len);
    if(op===8)return c.sock.end();
    if(op===1)try{onMsg(c,JSON.parse(p.toString()))}catch(e){}
  }
}
function send(c,o){
  if(c.sock.destroyed)return;
  const p=Buffer.from(JSON.stringify(o));let h;
  if(p.length<126)h=Buffer.from([129,p.length]);
  else if(p.length<65536){h=Buffer.alloc(4);h[0]=129;h[1]=126;h.writeUInt16BE(p.length,2)}
  else{h=Buffer.alloc(10);h[0]=129;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2)}
  c.sock.write(Buffer.concat([h,p]));
}
const bcast=o=>clients.forEach(c=>send(c,o));
function drop(c){
  if(!clients.delete(c))return;
  if(c.sheep){const s=c.sheep;s.c=null;s.human=false;s.dead=true;s.gone=true}
}

// ---------- world ----------
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const rocks=[];for(let i=0;i<6;i++){const a=rnd()*6.283,d=12+rnd()*26;rocks.push([+(Math.cos(a)*d).toFixed(1),+(Math.sin(a)*d).toFixed(1),+(2+rnd()*1.5).toFixed(1)])}
const fences=[[-32,-12,-14,-12],[14,16,32,16],[-10,26,-10,42],[22,-40,22,-24],[-38,12,-24,24],[-6,-4,8,-4]];
let sheep=[],drones=[],state='idle',stT=0,sid=1,tn=0;
const r2=x=>Math.round(x*100)/100;

function addSheep(c){
  const id=sid++,a=Math.random()*6.283,d=8+Math.random()*(R-20);
  const s={id,c,human:!!c,name:c?c.name:'Sheep No. '+id,hue:Math.random(),x:Math.cos(a)*d,z:Math.sin(a)*d,y:0,vx:0,vz:0,vy:0,
    yaw:Math.random()*6.283,tx:0,tz:0,wx:0,wz:0,dead:false,gone:false,dT:0,in:{f:0,s:0,j:0}};
  if(c){c.sheep=s;send(c,{t:'you',id})}
  sheep.push(s);return s;
}
const rl=()=>sheep.map(s=>[s.id,s.name,s.hue,s.human?1:0]),roster=()=>bcast({t:'r',l:rl()});
function startRound(){
  sheep=[];drones=[];sid=1;
  clients.forEach(c=>{c.sheep=null;addSheep(c)});
  const nb=clients.size>=2?0:BOTS;   // 1 human -> BOTS bots, 2+ humans -> none
  for(let i=0;i<nb;i++)addSheep(null);
  roster();state='count';stT=3;
}
function onMsg(c,m){
  if(m.t==='hello'){
    c.name=String(m.name||'').trim().slice(0,12)||'Player';send(c,{t:'w',R,rocks,fences});
    if(state==='play'||state==='count'){addSheep(c);if(clients.size>=2)sheep=sheep.filter(s=>s.human);roster()}
    else send(c,{t:'r',l:rl()});
  }else if(m.t==='in')c.in={f:+m.f||0,s:+m.s||0,j:m.j?1:0};
}
function die(s){
  s.dead=true;s.dT=0;
  bcast({t:'x',x:r2(s.x),z:r2(s.z)});
  bcast({t:'e',m:s.name+' has been eliminated.'});
  if(s.human&&s.c){send(s.c,{t:'e',m:'YOU DIED',big:1});drones.push({id:s.id,c:s.c,x:s.x,z:s.z,y:1.8,yaw:s.yaw,vx:0,vz:0})}
}

// ---------- bots ----------
function ai(s){
  let tx=0,tz=0;
  if(Math.hypot(s.x,s.z)<R-8){
    let t=null,best=1e9;
    for(const o of sheep)if(o!==s&&!o.dead){const d=(o.x-s.x)**2+(o.z-s.z)**2;if(d<best){best=d;t=o}}
    if(t&&best<1600){tx=t.x;tz=t.z}
  }
  let da=Math.atan2(tx-s.x,tz-s.z)-s.yaw;da=Math.atan2(Math.sin(da),Math.cos(da));
  s.in={f:Math.abs(da)<1?.8:.2,s:-Math.max(-1,Math.min(1,da*3)),j:0};
}

// ---------- physics (heavy car: fast, momentum, hard to tip, only side/rear hits at speed tip you) ----------
// tilt (tx,tz) = lean vector; |t| = lean angle (rad). Gravity restoring torque vanishes at 1 rad -> falls over.
function move(s,play){
  const m=Math.hypot(s.tx,s.tz);
  if(s.dead){
    s.dT+=DT;if(s.dT>.8)s.gone=true;
    s.vx*=1-4*DT;s.vz*=1-4*DT;s.x+=s.vx*DT;s.z+=s.vz*DT;
    if(m<1.5&&m>1e-6){const k=25*DT/m;s.wx+=s.tx*k;s.wz+=s.tz*k;s.tx+=s.wx*DT;s.tz+=s.wz*DT}
    else if(m>=1.5){s.tx*=1.5/m;s.tz*=1.5/m;s.wx=s.wz=0}
    return;
  }
  const inp=play?(s.human&&s.c?s.c.in:s.in):{f:0,s:0,j:0},ctl=Math.max(0,1-m/.8),gr=s.y<=.001;
  s.yaw-=inp.s*2.4*ctl*DT;
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),lx=fz,lz=-fx;
  let vf=s.vx*fx+s.vz*fz,vl=s.vx*lx+s.vz*lz;
  if(gr){vf+=inp.f*36*ctl*DT;vf-=vf*1.4*DT;vl-=vl*Math.min(1,7*DT);if(inp.j&&ctl>.5)s.vy=8}
  s.vx=fx*vf+lx*vl;s.vz=fz*vf+lz*vl;
  s.x+=s.vx*DT;s.z+=s.vz*DT;
  s.vy-=24*DT;s.y=Math.max(0,s.y+s.vy*DT);if(s.y===0&&s.vy<0)s.vy=0;
  const k=-50*(1-m*m);
  s.wx+=k*s.tx*DT;s.wz+=k*s.tz*DT;s.wx*=1-2.5*DT;s.wz*=1-2.5*DT;
  s.tx+=s.wx*DT;s.tz+=s.wz*DT;
  if(Math.hypot(s.tx,s.tz)>1.2)die(s);
}
// lean target t toward (lx,lz) with closing speed sp; source in direction (sx,sz). Front hit ~ harmless, side = full, rear = partial.
function hit(t,lx,lz,sp,sx,sz){
  const f=Math.sin(t.yaw)*sx+Math.cos(t.yaw)*sz,res=f>.5?.05:f<-.5?.6:1;
  t.wx+=lx*.28*sp*res;t.wz+=lz*.28*sp*res;
}
const bounce=(a,nx,nz)=>{const vn=a.vx*nx+a.vz*nz;if(vn<0){a.vx-=1.2*vn*nx;a.vz-=1.2*vn*nz}};
function collide(){
  const A=sheep.filter(s=>!s.dead);
  for(let i=0;i<A.length;i++){
    const a=A[i];
    for(let j=i+1;j<A.length;j++){
      const b=A[j],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
      if(d<2.2&&d>.001&&Math.abs(a.y-b.y)<1.3){
        const nx=dx/d,nz=dz/d,o=(2.2-d)/2;a.x-=nx*o;a.z-=nz*o;b.x+=nx*o;b.z+=nz*o;
        const va=a.vx*nx+a.vz*nz,vb=b.vx*nx+b.vz*nz,cs=va-vb;
        if(cs>0){hit(b,nx,nz,cs,-nx,-nz);hit(a,-nx,-nz,cs,nx,nz)}
        if(cs>0){const k=1.3*cs/2;a.vx-=k*nx;a.vz-=k*nz;b.vx+=k*nx;b.vz+=k*nz}
      }
    }
    // rocks, fences and the outer wall only STOP you (no tipping)
    for(const [rx,rz,rr] of rocks){
      const dx=a.x-rx,dz=a.z-rz,d=Math.hypot(dx,dz),m=rr+1.1;
      if(d<m&&d>.001){const nx=dx/d,nz=dz/d;a.x=rx+nx*m;a.z=rz+nz*m;bounce(a,nx,nz)}
    }
    for(const [x1,z1,x2,z2] of fences){
      const ex=x2-x1,ez=z2-z1,t=Math.max(0,Math.min(1,((a.x-x1)*ex+(a.z-z1)*ez)/(ex*ex+ez*ez))),
        px=x1+ex*t,pz=z1+ez*t,dx=a.x-px,dz=a.z-pz,d=Math.hypot(dx,dz);
      if(d<1.3&&d>.001){const nx=dx/d,nz=dz/d;a.x=px+nx*1.3;a.z=pz+nz*1.3;bounce(a,nx,nz)}
    }
    const r=Math.hypot(a.x,a.z);
    if(r>R-1.1){const nx=-a.x/r,nz=-a.z/r;a.x=-nx*(R-1.1);a.z=-nz*(R-1.1);bounce(a,nx,nz)}
  }
}
// dead human = drone: flies, bumps sheep around (no tipping, no kills)
function droneStep(d){
  const i=d.c.in;d.yaw-=i.s*2.6*DT;
  const fx=Math.sin(d.yaw),fz=Math.cos(d.yaw);
  d.vx+=fx*i.f*40*DT;d.vz+=fz*i.f*40*DT;d.vx-=d.vx*1.5*DT;d.vz-=d.vz*1.5*DT;
  d.x+=d.vx*DT;d.z+=d.vz*DT;const r=Math.hypot(d.x,d.z);if(r>R-1){d.x*=(R-1)/r;d.z*=(R-1)/r}
  d.y=1.8+(i.j?1.5:0);
  for(const s of sheep){
    if(s.dead)continue;
    const dx=s.x-d.x,dz=s.z-d.z,l=Math.hypot(dx,dz);
    if(l<2.2&&l>.001){const nx=dx/l,nz=dz/l,imp=3+Math.max(0,d.vx*nx+d.vz*nz)*1.2;
      s.vx+=nx*imp;s.vz+=nz*imp;d.vx-=nx*imp*.5;d.vz-=nz*imp*.5;d.x-=nx*(2.2-l)*.5;d.z-=nz*(2.2-l)*.5}
  }
}

// ---------- game loop ----------
function tick(){
  drones=drones.filter(d=>clients.has(d.c));
  for(const s of sheep)if(!s.dead&&!s.human)ai(s);
  for(const s of sheep)move(s,state==='play');
  collide();drones.forEach(droneStep);
  if(state==='count'){if((stT-=DT)<=0){state='play';bcast({t:'e',m:'GO!',big:1})}}
  else if(state==='play'){
    const al=sheep.filter(s=>!s.dead);
    if((sheep.length>1&&al.length<=1)||!al.some(s=>s.human)){
      state='over';stT=5;bcast({t:'e',m:al.length===1&&sheep.length>1?al[0].name+' wins!':'Round over',big:1});
    }
  }else if(state==='over'&&(stT-=DT)<=0)startRound();
}
const snap=()=>({t:'s',st:state,c:Math.ceil(stT),n:sheep.filter(s=>!s.dead).length,
  s:sheep.filter(s=>!s.gone).map(s=>[s.id,r2(s.x),r2(s.y),r2(s.z),r2(s.yaw),r2(s.tx),r2(s.tz),s.dead?1:0]),
  d:drones.map(d=>[d.id,r2(d.x),r2(d.y),r2(d.z),r2(d.yaw)])});
setInterval(()=>{
  if(!clients.size){state='idle';return}
  if(state==='idle')startRound();
  tick();
  if(++tn%3===0){const m=snap();clients.forEach(c=>send(c,m))}
},1000/60);

srv.listen(PORT,'0.0.0.0',()=>{
  console.log('CrazyCatToll3D server running on port '+PORT+' (nobody plays on the server itself).\n  This PC:  http://localhost:'+PORT);
  for(const l of Object.values(os.networkInterfaces()))for(const i of l)
    if(i.family==='IPv4'&&!i.internal)console.log('  Friends:  http://'+i.address+':'+PORT);
});