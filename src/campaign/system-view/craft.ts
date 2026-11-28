import type {TrafficItem} from '../traffic.js';
import {plus,type Vec,type Projection} from './geometry.js';

// Cargo bus, insulated freight modules and tug arrays in local vehicle axes.
// Face depth sorting and faceted lighting also work on browsers without WebGL.
export function drawCraft(ctx:CanvasRenderingContext2D,view:Projection,at:Vec,size:number,heading:number,item:TrafficItem){
  const cg=Math.cos(heading),sg=Math.sin(heading);
  const vertex=(p:Vec)=>view.project(plus(at,[size*(cg*p[0]-sg*p[2]),size*p[1],size*(sg*p[0]+cg*p[2])]));
  const faces:{p:ReturnType<typeof vertex>[];color:string;z:number}[]=[];
  function face(vertices:Vec[],color:string){
    const p=vertices.map(vertex);if(p.some(v=>!v.visible))return;
    faces.push({p,color,z:p.reduce((n,v)=>n+v.z,0)/p.length});
  }
  function box(x:number,y:number,z:number,dx:number,dy:number,dz:number,colors:string[]){
    const corners:Vec[]=Array.from({length:8},(_,i)=>[x+(i&1?.5:-.5)*dx,y+(i&2?.5:-.5)*dy,z+(i&4?.5:-.5)*dz]);
    const sides=[[0,4,6,2],[1,3,7,5],[2,6,7,3],[0,1,5,4],[0,2,3,1],[4,5,7,6]];
    sides.forEach((s,i)=>face(s.map(j=>corners[j]),colors[i]));
  }
  const metal=['#667786','#ced4d3','#ede9d8','#33434f','#7c8a92','#a8b4b9'];
  const gold=['#785333','#d5ac6f','#e5c18b','#654934','#95704d','#bf915d'];
  const solar=['#435b75','#768899','#344f72','#162538','#29455d','#284967'];
  const black=['#151c23','#38434c','#505966','#151a23','#202736','#2a3541'];
  const grid=['#73828b','#89919a','#8b9db1','#34404e','#4a5a6c','#657788'];
  function drum(x1:number,x2:number,r1:number,r2:number,tint:number[]){
    const ring=(x:number,r:number,i:number):Vec=>[x,r*Math.cos(Math.PI*i/8),r*Math.sin(Math.PI*i/8)];
    for(let i=0;i<16;i++){
      const ang=(i+.5)*Math.PI/8,lum=.43+.64*Math.max(0,Math.cos(ang+.55));
      face([ring(x1,r1,i),ring(x1,r1,i+1),ring(x2,r2,i+1),ring(x2,r2,i)],'rgb('+tint.map(v=>Math.round(v*lum)).join(',')+')');
    }
    face(Array.from({length:16},(_,i)=>ring(x2,r2,i)),'#9ca6a9');
    face(Array.from({length:16},(_,i)=>ring(x1,r1,i)),'#37444f');
  }
  const tug=item.mode==='tug',mirror=item.kind==='mirrors';
  drum(-.69,.01,.33,.35,[191,190,174]);
  drum(-.73,-.66,.345,.345,[139,153,160]);drum(-.15,-.10,.36,.36,[194,152,96]);
  drum(-.88,-.71,.27,.18,[128,139,142]);
  // Recessed bell exit with an annular lip, throat and concentric cooling ribs.
  function nozzle(x:number,y:number,z:number,r:number){
    const circle=(xx:number,rr:number,i:number):Vec=>[xx,y+rr*Math.cos(i*Math.PI/12),z+rr*Math.sin(i*Math.PI/12)];
    for(let i=0;i<24;i++){
      const j=i+1;
      face([circle(x,r,i),circle(x,r,j),circle(x+.14,r*.58,j),circle(x+.14,r*.58,i)],i<12?'#89909b':'#5d6775');
      face([circle(x-.002,r*.87,i),circle(x-.002,r*.87,j),circle(x+.10,r*.32,j),circle(x+.10,r*.32,i)],i<10?'#323745':'#252832');
      face([circle(x-.003,r,i),circle(x-.003,r,j),circle(x-.003,r*.87,j),circle(x-.003,r*.87,i)],'#b2a99b');
    }
    face(Array.from({length:24},(_,i)=>circle(x+.105,r*.32,i)),'#181b21');
  }
  if(tug){nozzle(-1.02,.04,0,.20);for(const side of [-1,1])nozzle(-.92,-.12,side*.21,.075);}
  else{drum(-.92,-.87,.18,.23,[164,166,157]);}
  for(const x of [-.63,-.56,-.20,-.04])drum(x,x+.022,.357,.357,[167,175,177]);
  for(const side of [-1,1]){
    box(-.42,.05,side*.342,.32,.20,.025,black);
    for(let i=0;i<7;i++)box(-.55+i*.042,.05,side*.362,.017,.195,.019,metal);
  }
  box(-.29,.34,0,.18,.07,.14,gold);box(-.29,.397,0,.12,.052,.108,black);
  if(item.kind==='water'){drum(.01,.14,.18,.34,[219,228,225]);drum(.14,.84,.34,.34,[219,228,225]);drum(.84,1.04,.34,.14,[219,228,225]);}
  else if(mirror){for(let i=0;i<6;i++)box(.42,.04+i*.065,0,.83,.042,.76,i%2?metal:gold);}
  else {box(.48,0,0,.98,.55,.56,item.kind==='equipment'?gold:metal);for(const x of [.05,.48,.91])box(x,0,0,.038,.58,.60,gold);
    for(const side of [-1,1]){
      for(const x of [.25,.70]){
        box(x,.018,side*.288,.33,.37,.014,black);box(x,.018,side*.30,.30,.34,.018,metal);
        box(x,.052,side*.312,.16,.045,.010,black);
        for(const y of [-.095,.125])for(const dx of [-.115,.115])box(x+dx,y,side*.315,.022,.022,.012,gold);
      }
      box(.48,side*.27,.292,.95,.034,.035,metal);
    }
    for(const x of [.22,.68]){box(x,.285,0,.32,.025,.34,metal);box(x,.30,0,.20,.014,.047,black);}}
  if(tug){
    box(-.38,.04,0,.065,.07,2.2,metal);
    for(const side of [-1,1])for(let j=0;j<5;j++)for(let k=0;k<2;k++)
      {
        const x=-.38+(k-.5)*.39,z=side*(.64+j*.20);
        box(x,.045,z,.38,.018,.19,solar);
        for(let c=1;c<=4;c++)face([[x-.19+c*.076,.056,z-.091],[x-.187+c*.076,.056,z-.091],[x-.187+c*.076,.056,z+.091],[x-.19+c*.076,.056,z+.091]],'#667e9b');
        box(x,.06,z+.085,.38,.008,.009,grid);
      }
    for(const side of [-1,1])for(const dx of [-.40,.40])box(-.38+dx,.044,side*1.04,.016,.036,1.01,metal);
  }else{for(const side of [-1,1])box(-.39,.05,side*.33,.35,.35,.07,solar);}
  faces.sort((a,b)=>a.z-b.z);
  for(const f of faces){
    ctx.beginPath();f.p.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
    ctx.fillStyle=f.color;ctx.fill();ctx.strokeStyle=f.color;ctx.lineWidth=.45;ctx.stroke();
  }
}
