import {t} from './i18n.js';
import {logError} from './system-log.js';

const tau=2*Math.PI,{sin,cos,abs,pow,max,min}=Math;
const frac=x=>x-Math.floor(x);
const ease=x=>.5-.5*cos(Math.PI*max(0,min(1,x)));
const cycle=x=>.5+.5*cos(tau*x);
const spin=(a,r)=>[r*sin(a),-r*cos(a)];

// Рисунки из галереи T-0109 и T-0110. Координаты отсчитываются от центра
// квадрата 16 × 16, t проходит от 0 до 1 за один цикл анимации.
export function setupAgentIndicators(canvas){
 let ctx,violet,hot,pink,deep,paper;
 function dot(x,y,r,c=violet,a=1){
  ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=c;ctx.globalAlpha=a;ctx.fill();
 }
 function line(points,w=1,c=violet,a=1){
  ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);
  ctx.strokeStyle=c;ctx.lineWidth=w;ctx.globalAlpha=a;ctx.stroke();
 }
 function fill(points,c=violet,a=1){
  ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);
  ctx.fillStyle=c;ctx.globalAlpha=a;ctx.fill();
 }
 function shape(path,c=violet,a=1){
  ctx.fillStyle=c;ctx.globalAlpha=a;ctx.fill(new Path2D(path));
 }
 function oval(x,y,rx,ry,angle,w,c=violet,a=1){
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,tau);ctx.lineWidth=w;ctx.globalAlpha=a;ctx.strokeStyle=c;ctx.stroke();
 }
 function box(x,y,w,h,r,c=violet,a=1){
  ctx.beginPath();
  if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);else ctx.rect(x,y,w,h);
  ctx.globalAlpha=a;ctx.fillStyle=c;ctx.fill();
 }
 function star(x,y,r,c=hot,a=1){
  const points=Array.from({length:8},(_,i)=>spin(i*tau/8,i%2?r*.32:r));
  fill(points.map(([u,v])=>[x+u,y+v]),c,a);
 }
 function blink(t){return 1-.93*pow(cycle(t),100)}
 // Один цикл длится 2,56 с. У штатных точек за это время блик обходит круг дважды.
 function light(t){
  const p=frac(t);
  return .22+.78*(p<.55?1-ease(p/.55):ease((p-.75)/.25));
 }
 const icons=[
  [t('Кольцо'),t=>{
   for(let i=0;i<8;i++)dot(...spin(i*tau/8,6),1.55,violet,light(t*2-i/8));
  }],
  [t('Волна'),t=>{
   for(let i=0;i<3;i++){
    const p=frac(2*t-i/8),v=p<.38?1-ease(p/.38):ease((p-.66)/.34);
    dot((i-1)*5.5,1-2.5*v,2,violet,.3+.7*v);
   }
  }],
  [t('Лучи'),t=>{
   for(let i=0;i<8;i++)line([spin(i*tau/8,3),spin(i*tau/8,6.8)],1.75,violet,light(t*2-i/8));
  }],
  [t('Эквалайзер'),t=>{
   for(let i=0;i<5;i++){
    const h=.55+(i===0||i===4?3.5:5.7)*(.68*cycle(t*3-i*.27)+.32*cycle(t*5+i*.14));
    line([[3.1*(i-2),-h],[3.1*(i-2),h]],1.95,i===2?pink:violet,.7+h*.047);
   }
  }],
  [t('ДНК'),t=>{
   for(let i=0;i<6;i++){
    const x=(i-2.5)*2.65,u=tau*(t-i*.172),y=4.5*sin(u),z=cos(u);
    line([[x,y],[x,-y]],.65,violet,.47);
    for(const k of [z<0?1:-1,z<0?-1:1])dot(x,y*k,1.08+z*k*.3,k>0?pink:violet,.76+.24*z*k);
   }
  }],
  [t('Комета'),t=>{
   star(0,0,2.1+cycle(2*t)*1.25,pink);
   for(let j=0;j<2;j++)for(let i=32;i>=0;i--){
    const f=1-i/33;
    dot(...spin(tau*(2*t+j*.5-i/97),5.85),.21+f*1.12,j?deep:violet,.08+.9*f*f);
   }
   dot(...spin(tau*2*t,5.85),.78,hot);
  }],
  [t('Бесконечность'),t=>{
   const at=u=>[6.35*sin(tau*u),3.7*sin(2*tau*u)];
   line(Array.from({length:65},(_,i)=>at(i/64)),1.28,violet,.36);
   for(let i=36;i>=0;i--)dot(...at(2*t-i/115),1.06-i*.016,i>12?deep:violet,1-i/40);
   dot(...at(2*t),1.41,hot);
  }],
  [t('Радар'),t=>{
   oval(0,0,6.7,6.7,0,.8,violet,.64);
   oval(0,0,3.8,3.8,0,.62,violet,.37);
   for(let i=0;i<30;i++)fill([[0,0],spin(tau*(t-i/120),6.6),spin(tau*(t-(i+1.6)/120),6.6)],violet,.42*(1-i/30));
   line([[0,0],spin(tau*t,6.6)],1.15,hot);
   for(const [u,r] of [[.14,4.7],[.42,2.8],[.72,5.1]])dot(...spin(u*tau,r),1.13,pink,.16+.84*pow(1-frac(t-u),2));
  }],
  [t('Матрица'),t=>{
   for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
    const v=cycle(2*t-Math.hypot(i,j)*.21);
    dot(i*2.95,j*2.95,.49+.8*v,v>.92?pink:violet,.3+.7*v);
   }
  }],
  [t('Змейка'),t=>{
   const route=[[0,0],[1,0],[2,0],[3,0],[3,1],[2,1],[1,1],[1,2],[2,2],[3,2],[3,3],[2,3],[1,3],[0,3],[0,2],[0,1]];
   const n=Math.floor(16*t);
   for(let j=0;j<16;j++){
    const [x,y]=route[(n-j+16)%16];
    box(x*3.65-6.96,y*3.65-6.96,2.98,2.98,.65,j===0?hot:violet,j<7?1-j*.118:.09);
   }
   const [x,y]=route[(n+3-n%4)%16];
   dot((x-1.5)*3.65,(y-1.5)*3.65,.85,pink);
  }],
  [t('Консоль'),t=>{
   line([[-6.3,-4.1],[-2,0],[-6.3,4.1]],1.88,violet);
   const n=Math.min(2,Math.floor(t*4));
   for(let j=0;j<n;j++)box(.1+j*2.6,-2.8,1.38,5.6,.47,j?pink:deep);
   box(-.12+n*2.6,-3.6,2.4,7.2,.35,hot,t<.58||cycle(5*t)>.36?1:.13);
  }],
  [t('Ветки'),t=>{
   line([[-4.5,5.1],[-4.5,-5.1]],1.25,violet,.82);
   line([[-4.5,4.9],[4.4,.4],[4.4,-5.1]],1.25,violet,.82);
   for(const [x,y] of [[-4.5,5.1],[-4.5,-5.1],[4.4,-5.1]]){
    dot(x,y,2.18,violet);dot(x,y,1.02,paper);
   }
   const p=ease(frac(t*2));
   if(t<.5)dot(-4.5,5.1-10.2*p,1.55,hot);
   else dot(-4.5+8.9*min(1,p*1.5),p<2/3?4.9-6.75*p:.4-(p-2/3)*16.5,1.55,pink);
  }],
  [t('Куб'),t=>{
   // Проекция вращающегося каркаса. Сначала рисуются дальние рёбра.
   const a=tau*t,b=.5+.24*sin(a);
   const v=Array.from({length:8},(_,i)=>{
    const x=i&1?4:-4,y=i&2?4:-4,z=i&4?4:-4,X=x*cos(a)-z*sin(a),Z=z*cos(a)+x*sin(a);
    return [X,y*cos(b)-Z*sin(b),Z*cos(b)+y*sin(b)];
   });
   const edges=[];
   for(let i=0;i<8;i++)for(const bit of [1,2,4])if(!(bit&i))edges.push([v[i],v[i|bit]]);
   edges.sort(([p,q],[c,d])=>p[2]+q[2]-c[2]-d[2]);
   for(const [p,q] of edges)line([p.slice(0,2),q.slice(0,2)],1.12,violet,.63+.033*(p[2]+q[2]));
   for(const [x,y,z] of v)dot(x,y,.76,z>2?hot:violet,.7+z*.04);
  }],
  [t('Калейдоскоп'),t=>{
   const bloom=cycle(t*2);
   for(let j=0;j<6;j++){
    ctx.save();ctx.rotate(tau*(j/6+t/3));ctx.translate(0,-3.85);ctx.rotate(.1+bloom*1.15);
    fill([[0,-3.75],[1.68,0],[0,3.75],[-1.68,0]],j%2?pink:violet,.87);
    ctx.restore();
   }
   dot(0,0,.8+bloom*.6,hot);
  }],
  [t('Орбиты'),t=>{
   for(let i=0;i<3;i++){
    const a=tau*i/6+.3*sin(t*tau),u=tau*(2*t+i/3),x=6.56*cos(u),y=2.51*sin(u);
    oval(0,0,6.56,2.51,a,.86,violet,.73);
    dot(x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),1.1,i===1?pink:hot);
   }
   dot(0,0,1.34+.3*cos(t*tau*2),violet);
  }],
  [t('Песочные часы'),t=>{
   const p=min(1,t/.78);
   ctx.save();ctx.rotate(Math.PI*ease((t-.78)/.22));
   line([[-4.8,-6.45],[4.8,-6.45]],1.35);
   line([[-4.8,6.45],[4.8,6.45]],1.35);
   for(const k of [-1,1])line([[k*4.25,-6.3],[k*4.25,-4.1],[k*.8,0],[k*4.25,4.1],[k*4.25,6.3]],.96,violet,.8);
   const w=3.4*(1-p);
   fill([[-w,-1.35-1.25*w],[w,-1.35-1.25*w],[0,-1.35]],pink);
   fill([[-3.4,5.6],[0,5.6-4.25*p],[3.4,5.6]],pink,p*3>1?1:p*3);
   if(p<1)dot(0,(4-2*p)*frac(6*p),.64,hot);
   ctx.restore();
  }],
  [t('Робот'),t=>{
   const y=-.2+.65*sin(t*tau*2);
   line([[0,y-3],[0,y-5.3]],1.05);
   dot(0,y-5.6,1.1,pink,.6+.4*cycle(4*t));
   box(-7.3,y-.9,14.6,3.7,1.35,deep);
   box(-5.95,y-3.5,11.9,9.3,3,violet);
   box(-4.65,y-1.85,9.3,5.9,2,paper);
   for(const k of [-1,1]){
    const h=2.77*blink(t-.34);
    box(k*2.15-.77+sin(t*tau)*.74,y+1-h/2,1.55,h,.75,hot);
   }
  }],
  [t('Кофе'),t=>{
   oval(4.35,1.1,2.41,2.26,0,1.25,violet);
   box(-5.9,-1.4,10.4,6.35,[.4,.4,3.4,3.4],violet);
   line([[-6,6.42],[5.3,6.42]],1.08,deep);
   for(let j=-1;j<2;j++){
    const p=frac(2*t+j*.22);
    line(Array.from({length:10},(_,i)=>[-.65+j*3+.57*sin(i*.58-tau*p),-2.6-i*.32-p*1.3]),1,pink,.25+.75*sin(p*Math.PI));
   }
  }],
  [t('Кот'),t=>{
   const s=.45*sin(tau*t*2);
   ctx.save();ctx.rotate(s*.25);
   fill([[-6.3,.7],[-5.7,-6.5],[-1.7,-3.4],[1.7,-3.4],[5.7,-6.5],[6.3,.7]],violet);
   box(-6.3,-3.3,12.6,9,4,violet);
   for(const k of [-1,1]){
    const h=2.15*blink(t-.55);
    box(k*2.65-.63+s,.3-h/2,1.3,h,.65,paper);
    line([[k*4.5,2.2],[k*7.33,1.3]],.8,pink);
    line([[k*4.5,3],[k*7.2,3.45]],.8,pink);
   }
   fill([[-1,1.6],[1,1.6],[0,2.6]],paper);
   ctx.restore();
  }],
  [t('Утка'),t=>{
   ctx.save();ctx.translate(0,.62*sin(t*tau*2));ctx.rotate(.1*cos(t*tau*2));
   dot(1.7,-2.5,3.34);
   fill([[3.91,-2.88],[7.54,-2.25],[4.04,-.7]],pink);
   box(-5.7,-.55,10.3,5.04,[1,1.2,3.5,3.2],violet);
   fill([[-3.4,.23],[-6.83,-1.86],[-5.28,2.42]],violet);
   box(-3.43,.42,4.62,2.23,[.4,1.1,1.1,2.1],deep);
   dot(2.5,-3,.68*blink(t-.73),paper);
   ctx.restore();
   line(Array.from({length:27},(_,i)=>[-6.5+.5*i,6+.5*sin(i*.43-t*tau*3)]),1,deep);
  }],
  [t('Сфера'),t=>{
   // Ближние точки перекрывают дальние. Поворот и наклон сохраняют объём шара.
   const points=[],tilt=.55*sin(tau*t);
   for(let row=-2;row<=2;row++)for(let i=0;i<8;i++){
    const a=tau*(t+i/8+row/16),b=row*.57,y=sin(b),z=cos(a)*cos(b);
    points.push([sin(a)*cos(b),y*cos(tilt)-z*sin(tilt),y*sin(tilt)+z*cos(tilt)]);
   }
   for(const [x,y,z] of points.sort((a,b)=>a[2]-b[2]))
    dot(6.5*x,6.5*y,.8+z*.44,z>.72?pink:violet,.59+.41*z);
  }],
  [t('Маятник'),t=>{
   line([[-5.7,-5.1],[5.7,-5.1]],1.2);
   const swing=sin(2*tau*t);
   for(let i=0;i<4;i++){
    const x=(i-1.5)*2.34,a=.405*(i===0?min(0,swing):i===3?max(0,swing):0);
    const p=[x+8.1*sin(a),-5+8.1*cos(a)];
    line([[x,-5],p],.65,deep);dot(...p,1.18,a?pink:violet);
   }
  }],
  [t('Вихрь'),t=>{
   // Частицы спускаются по спирали к узкому концу воронки.
   for(let i=0;i<40;i++){
    const u=frac(i/40+t),a=tau*(u*4-t*3);
    const x=(6-4.9*u)*sin(a)+u*sin(tau*(u+t));
    dot(x,-5.7+u*11.4+cos(a)*(1-u),.95-.52*u,cos(a)>.58?pink:violet,.65+.34*cos(a));
   }
  }],
  [t('Ртуть'),t=>{
   const v=cycle(2*t),d=2+3.1*v,r=2.9-.76*v;
   ctx.save();ctx.rotate(tau*t);
   // Между каплями вытягивается и сужается перемычка.
   for(let k=0;k<3;k++){
    ctx.rotate(tau/3);
    const w=2.6*(1-ease((v-.18)/.75));
    if(w>0)shape('M0 '+(-w)+' Q2 '+(-w*.1)+' '+d+' '+(-r*.82)+' v'+(r*1.64)+' Q2 '+(w*.1)+' 0 '+w+'Z',violet);
    dot(d,0,r);dot(d+.3,-.56,.54,hot,.76);
   }
   ctx.restore();
  }],
  [t('Пульс'),t=>{
   const path=[[-6.78,1],[-4.8,1],[-3.4,-1.2],[-2.2,1],[-.6,-5.7],[1.3,5.1],[3,-2.1],[4.3,1],[6.78,1]];
   line(path,1.06,deep,.6);
   // Отмеряем хвост вдоль ломаной, чтобы на крутых участках не было разрывов.
   const steps=[];
   let length=0;
   for(let i=1;i<path.length;i++){
    const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
    const d=Math.hypot(dx,dy);
    steps.push({x,y,dx,dy,d,at:length});length+=d;
   }
   const lead=frac(2*t)*(length+7);
   for(const {x,y,dx,dy,d,at} of steps){
    const point=u=>[x+dx*u/d,y+dy*u/d];
    for(let j=7;j>=0;j--){
     const end=lead-j-at,lo=max(0,end-1),hi=min(d,end);
     if(hi>lo)line([point(lo),point(hi)],1.42,j<3?hot:pink,1-j/8);
    }
    if(lead>=at&&lead<at+d)dot(...point(lead-at),1.08,hot);
   }
  }],
  [t('Диафрагма'),t=>{
   const open=1-pow(cycle(2*t),5);
   ctx.save();ctx.rotate(-.43*open);
   oval(0,0,7,7,0,.8,violet,.68);
   for(let i=0;i<6;i++){
    ctx.rotate(tau/6);
    const r=.55+open*2.85;
    fill([spin(0,r),spin(.96,r),spin(1.7,6.34),spin(.75,6.34)],i%3===0?pink:i%3===1?violet:deep);
   }
   ctx.restore();star(0,0,3.8*(1-open),hot);
  }],
  [t('Лабиринт'),t=>{
   const path=[[-6,6],[-6,-6],[6,-6],[6,6],[-3,6],[-3,-3],[3,-3],[3,3],[0,3],[0,0]];
   line(path,1.15,deep,.57);
   const length=72;
   for(let j=26;j>=0;j--){
    let n=length*cycle(t-j*.0038);
    for(let i=1;i<path.length;i++){
     const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y,d=abs(dx)+abs(dy);
     if(n<=d){dot(x+n*dx/d,y+n*dy/d,j? .72:1.26,j?pink:hot,1-j/27);break;}
     n-=d;
    }
   }
  }],
  [t('Разряд'),t=>{
   const v=pow(cycle(3*t),3);
   for(let i=0;i<8;i++){
    const a=tau*(i/8+t/8);
    line([spin(a,5.5),spin(a,5.95+1.35*v)],.86,pink,.24+.76*v);
   }
   ctx.save();ctx.scale(.8+v*.2,.8+v*.2);
   fill([[1,-7],[-4.65,.96],[-.76,.96],[-1.42,7],[4.7,-1.1],[.85,-1.1]],violet);
   fill([[1,-7],[-4.65,.96],[-.76,.96],[.85,-1.1]],hot,.18+.82*v);
   ctx.restore();
  }],
  [t('Винил'),t=>{
   dot(-.8,.65,6.38,deep);
   for(let i=0;i<3;i++)oval(-.8,.65,5.7-i,5.7-i,0,.39,paper,.67);
   ctx.save();ctx.translate(-.8,.65);ctx.rotate(t*tau*2);
   for(let i=0;i<2;i++){
    shape('M0 0 L-1.8-6 A6.26 6.26 0 0 1 1.8-6Z',hot,.32);
    ctx.rotate(Math.PI);
   }
   dot(0,0,2.52,pink);dot(0,0,.72,paper);ctx.restore();
   const arm=.7*sin(t*tau);
   line([[5.9,-5.75],[5.9,.2],[3.3+arm,2.88]],.95,hot);
   dot(5.9,-5.75,1.31,violet);
   line([[4.33+arm,1.9],[3.18+arm,3.01]],1.77,hot);
  }],
  [t('Шестерни'),t=>{
   // Общий модуль зубьев, угловые скорости обратно пропорциональны их числу.
   for(const [x,y,n,a,c] of [[-2.85,1.65,9,t*tau*2,violet],[3.69,-2.67,6,-t*tau*3-.15,pink]]){
    const r=n*.52;
    ctx.save();ctx.translate(x,y);ctx.rotate(a);
    for(let i=0;i<n;i++){
     ctx.rotate(tau/n);box(-.74,-r-.48,1.48,1.93,.32,c);
    }
    dot(0,0,r-.61,c);dot(0,0,r*.42,paper);
    ctx.restore();
   }
  }],
  [t('Чип'),t=>{
   box(-4.25,-4.25,8.5,8.5,1.5,violet);
   box(-2.95,-2.95,5.9,5.9,.76,paper);
   box(-1.77,-1.77,3.54,3.54,.6,pink,.28+.72*cycle(4*t));
   ctx.save();
   for(let i=0;i<4;i++){
    ctx.rotate(tau/4);
    for(let j=-1;j<=1;j++){
     const v=frac(2*t+i*.25-j*.15);
     line([[j*2.65,-4.2],[j*2.65,-6.8]],.94,deep);
     dot(j*2.65,-6.8+2.6*v,.95,hot,.18+.82*sin(Math.PI*v));
    }
   }
   ctx.restore();
  }],
  [t('Карандаш'),t=>{
   const u=ease(t/.74),lift=sin(Math.PI*max(0,(t-.74)/.26));
   const point=f=>[-6.4+9*f,3.6+1.14*sin(f*tau*2)];
   const end=point(u);
   line(Array.from({length:36},(_,i)=>point(u*i/35)),1.28,pink,1-ease((t-.79)/.21));
   ctx.save();ctx.translate(end[0]-9*ease((t-.74)/.26),end[1]-1.45*lift);ctx.rotate(.365+.046*cos(2*tau*u));
   box(-1.45,-8.3,2.9,6,.28);
   box(-1.45,-9.64,2.9,1.62,[.5,.5,0,0],pink);
   fill([[-1.45,-2.36],[1.45,-2.36],[0,.12]],hot);
   line([[-1,-7.98],[1,-7.98]],.6,paper);
   ctx.restore();
  }],
  [t('Ракета'),t=>{
   for(let i=0;i<5;i++){
    const u=frac(3*t+i*.31),x=4.4-8.8*u,y=-4.4+8.8*u,k=i%2?3:-3;
    dot(x+k,y+k,.58,pink,sin(u*Math.PI));
   }
   ctx.save();ctx.rotate(.72);ctx.translate(0,-.8+.65*sin(2*tau*t));
   shape('M-2 1Q-5 2-4.55 5.5L-1.6 4H1.6L4.55 5.5Q5 2 2 1Z',deep);
   shape('M0-6.92C-2.85-4.5-3.54 1.25-2.15 3.9H2.15C3.54 1.25 2.85-4.5 0-6.92Z',violet);
   dot(0,-.94,1.63,paper);dot(0,-.94,1.02,hot);
   fill([[-1.28,4.62],[0,6.45+cycle(t*9)*1.47],[1.28,4.62]],pink);
   ctx.restore();
  }],
  [t('Похищение'),t=>{
   const x=sin(tau*t)*.95,y=-2.56+.51*cos(tau*2*t),p=ease((t-.14)/.62);
   ctx.save();ctx.translate(x,y);
   fill([[-1.61,.7],[-4.5,9],[4.5,9],[1.61,.7]],pink,.1+.24*sin(t*Math.PI));
   ctx.save();ctx.translate(0,8.35-7.5*p);ctx.rotate(p*tau);
   box(-1.3,-1.3,2.6,2.6,.4,hot,sin(Math.PI*t));ctx.restore();
   dot(0,-1.33,2.95,deep);
   dot(-.8,-2.36,.71,hot);
   box(-6.48,-1.64,12.96,3.8,[3.2,3.2,1.6,1.6]);
   for(let i=-1;i<=1;i++)dot(i*3.1,.31,.83,paper,.2+.8*cycle(3*t-i/3));
   ctx.restore();
  }],
  [t('Сатурн'),t=>{
   ctx.save();ctx.rotate(-.43);
   const orbit=a=>[7.1*cos(a),1.92*sin(a)],a=t*tau;
   const ring=start=>line(Array.from({length:25},(_,i)=>orbit(start+i*Math.PI/24)),.98,pink);
   ring(Math.PI);
   if(sin(a)<0)dot(...orbit(a),.88,hot);
   dot(0,0,5.08);
   ctx.save();ctx.beginPath();ctx.arc(0,0,5.08,0,tau);ctx.clip();
   for(let j=0;j<4;j++)line(Array.from({length:25},(_,i)=>[i*.5-6,j*2.35-3.68+.46*sin(i*.36+a+j)]),1.16,j%2?deep:hot,.49);
   ctx.restore();
   line(Array.from({length:25},(_,i)=>orbit(i*Math.PI/24)),1.92,paper);
   ring(0);
   if(sin(a)>=0)dot(...orbit(a),.88,hot);
   ctx.restore();
  }],
  [t('Маяк'),t=>{
   const a=cos(t*tau),y=-3+.7*sin(t*tau);
   fill([[0,-3.2],[7.54*a,y-2.3],[7.54*a,y+2.3]],pink,.24+.35*abs(a));
   fill([[-1.3,-1.93],[1.3,-1.93],[2.5,4.11],[-2.5,4.11]]);
   fill([[-1.62,-.48],[1.43,-1.39],[1.78,.41],[-1.97,1.43]],deep);
   box(-2.51,-2.32,5.02,.93,.3,pink);
   fill([[-2.57,-4.36],[0,-6.69],[2.57,-4.36]]);
   dot(0,-3.22,.93+pow(cycle(t-.25),12)*.83,hot);
   for(let k=0;k<2;k++)line(Array.from({length:29},(_,i)=>[-6.57+.47*i,4.27+k*2.16+.58*sin(i*.48+k*2-tau*t*2)]),.96,k?deep:violet);
  }],
  [t('Кит'),t=>{
   const y=.53*sin(tau*t);
   for(let k=-1;k<=1;k++){
    const p=frac(2*t+k*.16);
    dot(-2.46+k*3.82*p,-1.2-20*p*(1-p)+y,.93,pink,sin(Math.PI*p));
   }
   ctx.save();ctx.translate(0,y);
   ctx.save();ctx.translate(4.1,1.9);ctx.scale(.8,.86);ctx.rotate(.33*sin(2*tau*t));
   shape('M0 1Q-1.88-1-2.19-3.73Q.2-3.81 .74-2Q1.44-4 3.44-3.76Q3.1-.27 0 1Z',deep);
   ctx.restore();
   shape('M-7 1.3C-7-3.46-.18-3.96 1.25-.8Q2.46 2.4 5.97.22C5.62 7.25-7.24 7.66-7 1.3Z',violet);
   dot(-4.4,1.26,.66*blink(t-.39),paper);
   shape('M-1.7 2Q.17 1.6 1.77 3.82Q-1.16 4.12-1.7 2Z',deep);
   ctx.restore();
  }],
  [t('Медуза'),t=>{
   const v=cycle(2*t),y=1.76*v-.86;
   ctx.save();ctx.translate(0,y);
   for(let j=-2;j<=2;j++){
    const path=Array.from({length:19},(_,i)=>[2.05*j+.85*sin(i*.42-tau*t*3+j*.65),-1+i*(.42-.065*v)-abs(j)*.58]);
    line(path,1.12,j%2?deep:pink,.88);
   }
   ctx.scale(.88+.21*v,1.04-.16*v);
   shape('M-5.92 0C-6-8.74 6-8.74 5.92 0Q4.36 1.7 2.92 0Q1.5 1.7 0 0Q-1.46 1.7-2.92 0Q-4.36 1.7-5.92 0Z',violet);
   line([[-3.72,-2.91],[-3.04,-4.03],[-1.75,-4.79]],.88,hot);
   ctx.restore();
  }],
  [t('Бабочка'),t=>{
   ctx.save();ctx.translate(.49*sin(tau*t),.55*cos(2*tau*t));ctx.rotate(.09*sin(tau*t));
   for(const k of [-1,1]){
    line([[0,-2.02],[k*1.12,-4.7],[k*2.06,-5.22]],.61,pink);
    ctx.save();ctx.scale(k*(.28+.72*cycle(5*t)),1);
    shape('M0 .33C2-3.86 6.99-7.7 6.94-4.37Q7.37 .99 1.35 1.36Z',violet);
    shape('M.47 1Q6.88-1.33 5.35 3.33Q2.96 8.86 .47 1Z',deep);
    dot(4.74,-2.52,1.09,hot);dot(3.43,2.7,.87,pink);
    ctx.restore();
   }
   box(-.63,-3.37,1.26,7.3,.62,hot);
   ctx.restore();
  }],
  [t('Петушок'),t=>{
   const peck=pow(cycle(2*t-.42),5);
   for(const x of [-2.15,.85])line([[x,3.45],[x,6.13],[x+1.23,6.13]],.86,pink);
   ctx.save();ctx.translate(-3.02,1);ctx.scale(.9,.95);ctx.rotate(.14*sin(t*tau*2));
   shape('M1 1Q-2-2-4.1 .1C-4.64-5.72-.11-5 .97-1.41Q-1.08-6.25-4.65-3.53C-3.39-8.06 2.53-5.46 1 1Z',deep);
   ctx.restore();
   dot(5.32,6.42,.61,pink,1-peck);
   ctx.save();ctx.translate(-.38*peck,1.06*peck);ctx.rotate(1.055*peck);
   shape('M-5.38-.26Q-1.04 1.19 .22-3.04L4.71-2.1C5.4 6.12-4.46 6.79-5.38-.26Z',violet);
   for(const [x,y] of [[.72,-5.31],[2.5,-6.07],[4.21,-5.37]])dot(x,y,1.19,pink);
   fill([[4.16,-3.81],[7.42,-2.93],[4.17,-1.93]],pink);
   dot(2.49,-3,2.71);dot(3.54,-3.34,.66,paper);
   shape('M-3.74 .23Q-1.95 3.99 .85 .79Q-1.34 .01-3.74 .23Z',deep);
   ctx.restore();
  }],
 ];

 // Готовим ленту из 64 кадров только для видимой реплики. CSS сдвигает её
 // на один кадр за 40 мс без таймера и перерисовки холста на каждом шаге.
 const frames=64,size=30;
 canvas.style.setProperty('--frames',String(frames));
 let current;
 function render(){
  if(!current)return;
  try{
   canvas.width=size*frames;canvas.height=size;
   ctx=canvas.getContext('2d');
   if(!ctx){canvas.parentElement.hidden=true;return;}
   const style=getComputedStyle(canvas);
   violet=style.getPropertyValue('--c').trim();
   paper=style.getPropertyValue('--surface').trim();
   [hot,pink,deep]=style.colorScheme==='light'?['#47109c','#ae38b2','#8e6de7']:['#e9d8ff','#ecaff7','#9071ef'];
   ctx.lineCap=ctx.lineJoin='round';
   const [,draw]=current;
   for(let i=0;i<frames;i++){
    ctx.setTransform(size/16,0,0,size/16,size*(i+.5),size/2);
    draw(i/frames);
   }
   canvas.parentElement.hidden=false;
  }catch(error){
   // Ошибка декоративного значка не должна прерывать отправку сообщения.
   canvas.parentElement.hidden=true;
   logError(t('Индикатор агента'),error);
  }
 }
 new MutationObserver(render).observe(document.documentElement,{attributeFilter:['data-theme']});
 return {
  pick:()=>icons[Math.floor(Math.random()*icons.length)],
  show(icon){
   if(icon===current)return;
   current=icon;
   if(!icon){delete canvas.dataset.indicator;return;}
   canvas.dataset.indicator=icon[0];
   render();
  },
 };
}
