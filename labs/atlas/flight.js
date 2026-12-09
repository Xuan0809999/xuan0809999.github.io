"use strict";
const $=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString("zh-CN"),pad=n=>String(n).padStart(2,"0"),isLate=r=>r[3]>=15;
const pct=a=>a.length?100*a.filter(isLate).length/a.length:null;
const asPct=v=>v===null?"—":v.toFixed(1)+"%";
const state={data:null,matching:[],base:[],routes:[],hubs:new Map(),page:0,guess:"",verdict:""};
const pageSize=6;
function selectedBaseRows(r){
 const m=+$("month").value,d=$("distance").value,ap=$("airport").value;
 return (!m||r[0]===m)
  &&(d==="all"||(d==="short"&&r[4]<500)||(d==="mid"&&r[4]>=500&&r[4]<1000)||(d==="long"&&r[4]>=1000))
  &&(ap==="all"||r[5]===ap||r[6]===ap);
}
function selectedRows(r){
 const status=$("statusFilter").value;
 return selectedBaseRows(r)
  &&(status==="all"||(status==="late"&&isLate(r))||(status==="severe"&&r[3]>=60)||(status==="ontime"&&r[3]<15));
}
function countAirports(rows){
 const counts=new Map();
 for(const r of rows){
  for(const id of new Set([r[5],r[6]])){
   if(!counts.has(id))counts.set(id,{count:0,late:0});
   const hub=counts.get(id);hub.count++;if(isLate(r))hub.late++;
  }
 }
 return counts;
}
function countRoutes(rows){
 const counts=new Map();
 for(const r of rows){
  const key=r[5]+":"+r[6];
  if(!counts.has(key))counts.set(key,{key,origin:r[5],dest:r[6],count:0,late:0});
  const route=counts.get(key);route.count++;if(isLate(r))route.late++;
 }
 return [...counts.values()];
}
function populateAirports(){
 const select=$("airport"),top=[...countAirports(state.data.flights)]
  .sort((a,b)=>b[1].count-a[1].count||a[0].localeCompare(b[0])).slice(0,25);
 const all=document.createElement("option");all.value="all";all.textContent="全部机场";select.replaceChildren(all);
 for(const [id,hub] of top){
  const option=document.createElement("option");option.value=id;option.textContent=id+" · "+fmt(hub.count)+" 班";select.append(option);
 }
}
function renderDelayBins(){
 const counts=[0,0,0,0],labels=["提前到达 (<0分)","准点 (0–14分)","轻度晚点 (15–59分)","严重晚点 (≥60分)"];
 for(const r of state.matching)counts[r[3]<0?0:r[3]<15?1:r[3]<60?2:3]++;
 $("delayBins").replaceChildren(...labels.map((label,i)=>{
  const row=document.createElement("div"),name=document.createElement("span"),value=document.createElement("span");
  const track=document.createElement("div"),fill=document.createElement("span"),rate=state.matching.length?100*counts[i]/state.matching.length:0;
  row.className="bin-row";name.className="bin-label";name.textContent=label;value.className="bin-value";
  value.textContent=fmt(counts[i])+" 班 · "+asPct(rate);
  track.className="bin-track";track.setAttribute("aria-hidden","true");fill.className="bin-fill";fill.style.width=rate+"%";track.append(fill);row.append(name,track,value);return row;
 }));
}
function renderTopRoutes(){
 const container=$("topRoutes"),select=$("airport"),note=document.createElement("p");
 let minimum=5,routes=state.routes.filter(r=>r.count>=minimum);
 if(routes.length<3){minimum=2;routes=state.routes.filter(r=>r.count>=minimum);}
 routes.sort((a,b)=>b.late/b.count-a.late/a.count||b.count-a.count||a.key.localeCompare(b.key));
 note.className="note muted";note.setAttribute("role","status");
 note.textContent=routes.length?"每条至少 "+minimum+" 班；点击按起降机场筛选。":"当前筛选下，没有至少 2 班的航线。";
 const buttons=routes.slice(0,6).map(route=>{
  const button=document.createElement("button"),label=document.createElement("span"),value=document.createElement("span");
  const name=route.origin+" → "+route.dest;
  button.type="button";button.className="route-btn";label.textContent=name;value.className="route-value";
  value.textContent=fmt(route.count)+" 班 · 晚点 "+asPct(100*route.late/route.count);
  button.title="筛选起降机场 "+route.origin;
  button.setAttribute("aria-label",name+"，"+value.textContent+"；"+button.title);button.append(label,value);
  button.addEventListener("click",()=>{
   if(![...select.options].some(option=>option.value===route.origin)){
    const option=document.createElement("option");option.value=route.origin;option.textContent=route.origin;select.append(option);
   }
   select.value=route.origin;update("airport");select.focus();
  });return button;
 });
 container.replaceChildren(...buttons,note);
}
function renderAnalytics(){
 renderDelayBins();renderTopRoutes();
}
function reportGuess(){
 const guess=state.guess;
 document.querySelectorAll("[data-guess]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.guess===guess)));
 if(!guess){state.verdict="选一个时段，揭开两组航班的结果。";$("verdict").textContent=state.verdict;return;}
 const morning=state.base.filter(r=>r[2]>=360&&r[2]<720),evening=state.base.filter(r=>r[2]>=1080),a=pct(morning),b=pct(evening);
 const decision=a===null||b===null?"样本不足，暂时无法比较。":a===b?"两组晚点率相同。":(guess==="morning") === (a>b)?"这次猜中了。":"这一次，数据给出了另一个答案。";
 state.verdict=decision+" 早班 "+asPct(a)+"（"+fmt(morning.length)+" 班），晚班 "+asPct(b)+"（"+fmt(evening.length)+" 班）。";
 $("verdict").textContent=state.verdict+" 比较采用当前月份、航程和机场，包含两个完整时段，不受延误状态筛选影响。";
}
function renderTable(){
 const list=state.matching,n=list.length,start=state.page*pageSize;
 $("pageN").textContent=n?(start+1)+"–"+Math.min(n,start+pageSize)+" / "+fmt(n):"0 条";
 $("prev").disabled=state.page<=0;$("next").disabled=start+pageSize>=n;
 $("rows").replaceChildren(...list.slice(start,start+pageSize).map(r=>{
  const row=document.createElement("tr");
  [pad(r[0])+"/"+pad(r[1]),pad(Math.floor(r[2]/60))+":"+pad(r[2]%60),r[5]+" → "+r[6],fmt(r[4]),(r[3]>0?"+":"")+r[3]+" 分"].forEach((v,i)=>{
   const td=document.createElement("td");td.textContent=v;if(i===4&&isLate(r))td.className="late";row.append(td);
  });return row;
 }));
 if(!n){const td=document.createElement("td");td.colSpan=5;td.textContent="这个筛选组合没有航班。";const tr=document.createElement("tr");tr.append(td);$("rows").append(tr);}
}
// Albers equal-area projection, standard parallels 29.5° and 45.5° N.
const rad=Math.PI/180,cone=(Math.sin(29.5*rad)+Math.sin(45.5*rad))/2,constant=Math.cos(29.5*rad)**2+2*cone*Math.sin(29.5*rad);
function albers(p){const rho=Math.sqrt(constant-2*cone*Math.sin(p[1]*rad))/cone,theta=(p[0]+96)*rad*cone;return [rho*Math.sin(theta),rho*Math.cos(theta)];}
let baseMap=null;
const mapHover={routes:[],hubs:[],active:null,width:0,height:0};
function curvePoint(p,control,q,t){
 const u=1-t;return [u*u*p[0]+2*u*t*control[0]+t*t*q[0],u*u*p[1]+2*u*t*control[1]+t*t*q[1]];
}
function strokeRoute(c,route,color,width){
 c.beginPath();c.moveTo(...route.p);c.quadraticCurveTo(...route.control,...route.q);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
function drawMap(){
 mapHover.routes=[];mapHover.hubs=[];
 if(!state.data)return;
 const el=$("routeMap"),w=el.clientWidth,h=el.clientHeight;if(w<5||h<5)return;
 mapHover.width=w;mapHover.height=h;
 const scale=Math.min(2,window.devicePixelRatio||1);el.width=Math.round(w*scale);el.height=Math.round(h*scale);
 const c=el.getContext("2d");c.scale(scale,scale);
 const bg=c.createLinearGradient(0,0,w,h);bg.addColorStop(0,"#21434a");bg.addColorStop(.6,"#173a3b");bg.addColorStop(1,"#102d32");c.fillStyle=bg;c.fillRect(0,0,w,h);
 if(!baseMap){const polys=state.data.states.map(r=>r.map(albers));const all=polys.flat();baseMap={polys,minX:Math.min(...all.map(a=>a[0])),maxX:Math.max(...all.map(a=>a[0])),minY:Math.min(...all.map(a=>a[1])),maxY:Math.max(...all.map(a=>a[1]))};}
 const box=baseMap,k=Math.min((w-26)/(box.maxX-box.minX),(h-21)/(box.maxY-box.minY)),ox=(w-(box.maxX-box.minX)*k)/2,oy=(h-(box.maxY-box.minY)*k)/2;
 function screen(p){return [ox+(p[0]-box.minX)*k,oy+(p[1]-box.minY)*k];}
 c.lineWidth=.6;c.strokeStyle="#8faf9b24";for(let x=0;x<w;x+=26){c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();}for(let y=0;y<h;y+=26){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
 for(const poly of box.polys){c.beginPath();poly.forEach((p,i)=>{const [x,y]=screen(p);i?c.lineTo(x,y):c.moveTo(x,y);});c.closePath();c.fillStyle="#31554f";c.fill();c.strokeStyle="#9eb8a18c";c.lineWidth=.7;c.stroke();}
 const within=p=>p&&p[0]>=-125&&p[0]<=-66&&p[1]>=24&&p[1]<=50,air=state.data.airports;
 const top=state.routes.filter(r=>within(air[r.origin])&&within(air[r.dest]))
  .sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key)).slice(0,32),cities=new Map();
 for(const route of [...top].reverse()){
  const a=route.origin,b=route.dest,n=route.count,p=screen(albers(air[a])),q=screen(albers(air[b]));
  const dx=q[0]-p[0],dy=q[1]-p[1],control=[(q[0]+p[0])/2+dy*.16,(q[1]+p[1])/2-dx*.16];
  const [midX,midY]=curvePoint(p,control,q,.5),width=.7+1.8*n/top[0].count;
  const hit={key:"route:"+route.key,label:a+" → "+b,a,b,midX,midY,count:n,lateCount:route.late,p,q,control,width};
  mapHover.routes.push(hit);strokeRoute(c,hit,n>=top[0].count*.65?"#ffc989d9":"#93cdb3a3",width);
  for(const id of new Set([a,b]))cities.set(id,(cities.get(id)||0)+n);
 }
 const activeRoute=mapHover.routes.find(route=>route.key===mapHover.active);
 if(activeRoute)strokeRoute(c,activeRoute,"#ffe6a8",activeRoute.width+2);
 const labels=[];
 for(const [id] of [...cities].sort((a,b)=>b[1]-a[1])){
  const [x,y]=screen(albers(air[id])),hub=state.hubs.get(id),key="hub:"+id,active=key===mapHover.active;
  // A hub counts all matching arrivals/departures, including routes outside the map's top 32.
  mapHover.hubs.push({key,label:id,id,x,y,count:hub.count,lateCount:hub.late});
  c.beginPath();c.arc(x,y,active?4:2.4,0,Math.PI*2);c.fillStyle="#ffe6a8";c.fill();
  if(active){c.beginPath();c.arc(x,y,8,0,Math.PI*2);c.strokeStyle="#ffe6a8";c.lineWidth=1.5;c.stroke();}
  if(labels.length>=7||labels.some(p=>Math.abs(p[0]-x)<40&&Math.abs(p[1]-y)<18))continue;
  labels.push([x,y]);c.font="bold 10px Consolas,monospace";c.fillStyle="#f2f6df";c.strokeStyle="#1c3837";c.lineWidth=3;c.strokeText(id,x+4,y-3);c.fillText(id,x+4,y-3);
 }
 $("mapNote").textContent=top.length?"当前显示 "+top.length+" 条高频航线 · 悬停查看详情":"当前条件下无可绘制的本土航线";
}
function hideMapTip(redraw=true){
 $("mapTip").hidden=true;$("routeMap").style.cursor="";
 const hadActive=mapHover.active!==null;mapHover.active=null;
 if(redraw&&hadActive)drawMap();
}
function hoverMap(event){
 const canvas=$("routeMap"),rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
 const x=(event.clientX-rect.left)*mapHover.width/rect.width,y=(event.clientY-rect.top)*mapHover.height/rect.height;
 let hit=null,nearest=14;
 function consider(target,px,py){
  const distance=Math.hypot((x-px)*rect.width/mapHover.width,(y-py)*rect.height/mapHover.height);
  if(distance<=14&&(!hit||distance<nearest)){nearest=distance;hit=target;}
 }
 for(const hub of mapHover.hubs)consider(hub,hub.x,hub.y);
 for(const route of mapHover.routes)consider(route,route.midX,route.midY);
 if(!hit){hideMapTip();return;}
 if(mapHover.active!==hit.key){mapHover.active=hit.key;drawMap();}
 canvas.style.cursor="help";
 const tip=$("mapTip"),visual=canvas.closest(".visual"),box=visual.getBoundingClientRect();
 tip.textContent=hit.label+"\n"+fmt(hit.count)+" 班 · 晚点率 "+asPct(100*hit.lateCount/hit.count);tip.style.whiteSpace="pre-line";tip.style.pointerEvents="none";tip.hidden=false;
 const left=event.clientX-box.left-visual.clientLeft+12,top=event.clientY-box.top-visual.clientTop+12;
 tip.style.left=Math.max(8,Math.min(left,visual.clientWidth-tip.offsetWidth-8))+"px";
 tip.style.top=Math.max(8,Math.min(top,visual.clientHeight-tip.offsetHeight-8))+"px";
}
function update(changed){
 const low=$("from"),high=$("to");if(+low.value>+high.value){if(changed==="from")high.value=low.value;else low.value=high.value;}
 const from=+low.value,to=+high.value;$("fromVal").textContent=pad(from)+":00";$("toVal").textContent=pad(to)+":59";
 // Keep the full status/time sample for the morning-versus-evening comparison.
 state.base=state.data.flights.filter(selectedBaseRows);state.matching=state.base.filter(r=>selectedRows(r)&&r[2]>=from*60&&r[2]<(to+1)*60);state.page=0;
 state.routes=countRoutes(state.matching);state.hubs=countAirports(state.matching);hideMapTip(false);
 const n=state.matching.length,s=state.matching.map(r=>r[3]).sort((a,b)=>a-b);
 $("sampleN").textContent=fmt(n);$("lateRate").textContent=asPct(pct(state.matching));$("median").textContent=n?String((s[(n-1)>>1]+s[n>>1])/2):"—";
 const groups=Array.from({length:24},()=>[]);for(const r of state.base)groups[Math.floor(r[2]/60)].push(r);
 for(let i=0;i<24;i++){const b=$("hourBars").children[i],rate=pct(groups[i]),desc=pad(i)+" 时 · "+asPct(rate)+" 晚点 · "+fmt(groups[i].length)+" 班";
  b.title=desc;b.setAttribute("aria-label",desc);b.setAttribute("aria-pressed",String(from===i&&to===i));b.classList.toggle("miss",i<from||i>to);b.firstChild.style.height=(rate||0)+"%";}
 $("hourNote").textContent="柱高按当前月份、航程和机场计算，不受时段和延误状态筛选影响。点一根柱子，可只看该小时的记录。";$("saved").textContent="";
 renderTable();renderAnalytics();reportGuess();drawMap();
}
function downloadBlob(blob,filename){
 const a=document.createElement("a"),url=URL.createObjectURL(blob);
 a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function csvField(value){
 const text=String(value);return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
}
function downloadCsv(){
 const lines=["date,dep_time,origin,dest,distance_miles,arr_delay_min"];
 for(const r of state.matching){
  lines.push(["2001-"+pad(r[0])+"-"+pad(r[1]),pad(Math.floor(r[2]/60))+":"+pad(r[2]%60),r[5],r[6],r[4],r[3]].map(csvField).join(","));
 }
 const blob=new Blob(["\uFEFF",lines.join("\r\n")+"\r\n"],{type:"text/csv;charset=utf-8"});
 downloadBlob(blob,"flights_filtered.csv");$("saved").textContent=" 已导出当前筛选 "+fmt(state.matching.length)+" 班（CSV）";
}
function downloadCard(){
 const c=document.createElement("canvas");c.width=1000;c.height=580;const g=c.getContext("2d");
 g.fillStyle="#f5efdd";g.fillRect(0,0,1000,580);g.fillStyle="#234840";g.fillRect(0,0,1000,128);g.fillStyle="#ffe8be";g.font='bold 45px "Microsoft YaHei",sans-serif';g.fillText("航班延误调查卡",46,82);
 const lines=["美国民航样本 · 2001 年第一季度","筛选："+$("month").selectedOptions[0].text+" / "+$("distance").selectedOptions[0].text+" / "+$("fromVal").textContent+"–"+$("toVal").textContent,
  "枢纽机场："+$("airport").selectedOptions[0].textContent+" / 延误状态："+$("statusFilter").selectedOptions[0].text,
  "符合条件 "+$("sampleN").textContent+" 班　｜　到达晚点率 "+$("lateRate").textContent,"到达延误中位数 "+$("median").textContent+" 分钟"];
 if(state.guess){lines.push("我的猜想："+(state.guess==="morning"?"早班":"晚班")+"更易晚点",state.verdict);}
 g.fillStyle="#23483d";g.font='26px "Microsoft YaHei",sans-serif';lines.forEach((l,i)=>g.fillText(l,44,182+i*49,910));
 g.font='20px "Microsoft YaHei",sans-serif';g.fillText("Mingxuan  /  数据：U.S. BTS · Vega Datasets  /  晚点阈值：15 分钟",44,540,916);
 c.toBlob(blob=>{if(!blob){$("saved").textContent="当前浏览器未能生成图片。";return;}downloadBlob(blob,"航班延误调查卡.png");$("saved").textContent=" 已生成调查卡";},"image/png");
}
async function startFlight(){
 try{const res=await fetch("atlas/flights-data.json");if(!res.ok)throw Error("data");state.data=await res.json();if(!state.data.flights.length)throw Error("empty");}catch{$("dataStatus").textContent="航班记录暂未载入。请刷新页面重试。";return;}
 populateAirports();
 for(let i=0;i<24;i++){const b=document.createElement("button");b.type="button";b.className="hourbar";b.append(document.createElement("span"));b.onclick=()=>{$("from").value=i;$("to").value=i;update("hour");};b.onfocus=b.onmouseenter=()=>{$("hourNote").textContent=b.title;};$("hourBars").append(b);}
 ["month","distance","airport","statusFilter"].forEach(id=>$(id).addEventListener("change",()=>update(id)));
 ["from","to"].forEach(id=>$(id).addEventListener("input",()=>update(id)));
 $("reset").onclick=()=>{$("month").value="0";$("distance").value="all";$("airport").value="all";$("statusFilter").value="all";$("from").value=0;$("to").value=23;state.guess="";update("reset");};
 document.querySelectorAll("[data-guess]").forEach(b=>b.onclick=()=>{state.guess=b.dataset.guess;reportGuess();});
 $("prev").onclick=()=>{if(state.page>0)state.page--;renderTable();};$("next").onclick=()=>{if((state.page+1)*pageSize<state.matching.length)state.page++;renderTable();};$("export").onclick=downloadCard;$("exportCsv").onclick=downloadCsv;
 $("routeMap").addEventListener("mousemove",hoverMap);$("routeMap").addEventListener("mouseleave",()=>hideMapTip());
 const resizeMap=()=>{hideMapTip(false);drawMap();};
 $("app").hidden=false;$("dataStatus").hidden=true;update("init");if(window.ResizeObserver)new ResizeObserver(resizeMap).observe($("routeMap"));else window.addEventListener("resize",resizeMap);
}
startFlight();
