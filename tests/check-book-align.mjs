// 배포 전 점검: 족보책에서 자녀가 제 부모 아래에 서는지, 첫 자녀가 부모와 나란한지 셉니다(2026-12-19).
//   node tests/check-book-align.mjs        → 모두 "어긋남 0"이면 종료 코드 0, 아니면 1
// 가짜 이름의 족보를 만들어 화면 밖 브라우저에서 frontend/app.js 의 makeBook 을 그대로 돌립니다.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','frontend');
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',svg:'image/svg+xml',png:'image/png'};
const server=http.createServer((q,r)=>{
 const at=new URL(q.url,'http://x').pathname;
 if(at.startsWith('/api')){r.writeHead(401,{'Content-Type':'application/json'});return r.end('{"detail":""}');}
 const file=path.join(root,at==='/'?'index.html':at);
 fs.readFile(file,(err,data)=>{r.writeHead(err?404:200,{'Content-Type':types[file.split('.').pop()]||'application/octet-stream'});r.end(err?'':data);});
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const exe=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].flatMap(b=>b?[b+'/Google/Chrome/Application/chrome.exe',b+'/Microsoft/Edge/Application/msedge.exe']:[]).find(f=>fs.existsSync(f));
const home=fs.mkdtempSync(path.join(os.tmpdir(),'jocbo-align-'));
const chrome=spawn(exe,['--headless=new','--remote-debugging-port=0','--user-data-dir='+home,'about:blank'],{stdio:['ignore','ignore','pipe']});
const port=await new Promise((done,fail)=>{let text='';chrome.stderr.on('data',d=>{text+=d;const m=text.match(/ws:\/\/127\.0\.0\.1:(\d+)/);if(m)done(m[1]);});setTimeout(()=>fail(new Error('브라우저가 열리지 않음')),30000);});
const tab=(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page');
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(done=>ws.onopen=done);
let n=0;const waiting=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id)waiting.get(m.id)?.(m.result);};
const cdp=(method,params={})=>new Promise(done=>{waiting.set(++n,done);ws.send(JSON.stringify({id:n,method,params}));});
const js=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description);return r.result.value;};

// 무작위 집안: seed 씨앗, cap 한 세대의 최대 인원, gens 세대 수, longs 아주 긴 기록의 비율.
function family(seed,cap,gens,longs,meta={}){
 let s=seed,id=0,rid=0;
 const R=()=>(s=(s*48271)%2147483647)/2147483647,I=(a,b)=>a+Math.floor(R()*(b-a+1)),two=v=>String(v).padStart(2,'0');
 const H='相仁敦國浩達根信成文武永東洙鎭泰權秉基煥',K='상인돈국호달근신성문무영동수진태권병기환';
 const b={id:1,title:'시험족보',clan_name:'朴氏',bon_gwan:'密陽',volume:'',branch_name:'',founder:'',page:'',lineage:'',page_breaks:'',description:'',persons:[],relations:[],...meta};
 const per=(korean_name,hanja_name,generation,gender,birth_date='',note='')=>{b.persons.push({id:++id,book_id:1,korean_name,hanja_name,generation,gender,birth_date,death_date:'',note,bon_gwan:'',birth_cal:'',death_cal:'',book_style:''});return id;};
 const rel=(source_id,target_id,kind)=>b.relations.push({id:++rid,book_id:1,source_id,target_id,kind,marriage_order:0,adopted:false});
 let row=[per('박시조','朴始祖',1,'남')];
 for(let g=2;g<=gens;g++){
  const next=[];
  for(const p of row)for(let j=row.length>6?[0,1,1,2,2,3][I(0,5)]:2;j>0&&next.length<cap;j--){
   const a=I(0,19),c=(a+I(1,19))%20;
   const items=['忌七月十三日','譜名 '+H[a]+H[c],'墓 顯南面 北盆里 山三四坐','字 子文','忌 墓','號 東山'].filter(()=>R()<.35);
   if(R()<longs)items.push('行狀 '+'公諱相仁字子文號東山生而穎悟孝友出天讀書不倦'.repeat(I(15,60)));
   const q=per('박'+K[a]+K[c],'朴'+H[a]+H[c],g,R()<.75?'남':'여',`${1500+g*25+I(0,20)}-${two(I(1,12))}-${two(I(1,28))}`,items.join('\n'));
   rel(p,q,'parent');
   if(R()<.6){const w=per('이씨','李氏',g,'여',String(1500+g*25+I(0,20)),'父 相赫\n忌 墓');rel(q,w,'spouse');}
   next.push(q);
  }
  if(next.length)row=next;
 }
 return b;
}
// 한 장에서 세대 줄을 위아래로 짝지어, 자녀 위의 가장 가까운 칸이 제 부모인지와 첫 자녀가 부모와 나란한지 봅니다.
const measure=async(people,breaks,script)=>{
 book=people;noteBreaks=breaks;scriptMode=script;
 const parent=new Map(book.relations.filter(r=>r.kind==='parent').map(r=>[r.target_id,r.source_id])),box=document.createElement('div');
 let html='',right=0,wrong=0;
 const sheets=await makeBook(book.persons,part=>html+=part);
 box.innerHTML=html;
 for(const sheet of box.querySelectorAll('.book-sheet')){
  const rows=[...sheet.querySelectorAll('.genealogy-generation')].map(g=>[...g.querySelectorAll('.genealogy-person')].filter(e=>!Number(e.dataset.piece)).map(e=>({id:Number(e.dataset.bookPerson),r:parseFloat(e.style.right),slack:e.dataset.piece===undefined?1:12})));
  for(let g=1;g<rows.length;g++)for(const kid of rows[g]){
   const up=rows[g-1].find(x=>x.id===parent.get(kid.id));
   if(!up)continue;
   const slack=Math.max(kid.slack,up.slack),first=kid.r===Math.min(...rows[g].filter(x=>parent.get(x.id)===up.id).map(x=>x.r));
   const over=rows[g-1].filter(x=>x.r<=kid.r+slack).sort((a,b)=>b.r-a.r)[0];
   if(over!==up||first&&Math.abs(up.r-kid.r)>slack)wrong++;else right++;
  }
 }
 return {people:book.persons.length,sheets,right,wrong};
};
let bad=0;
try{
 await cdp('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
 for(let i=0;i<150&&await js('typeof makeBook').catch(()=>'')!=='function';i++)await new Promise(done=>setTimeout(done,200));
 await new Promise(done=>setTimeout(done,800));
 const books=[['집안 1',family(7,45,16,0)],['집안 2',family(42,45,16,0)],['권·쪽',family(5,45,16,0,{volume:'9',page:'660',page_breaks:'11세 720쪽'})],['긴 기록',family(9,30,14,.05)],['큰 족보',family(13,330,14,0)]];
 for(const [name,people] of books)for(const breaks of [true,false])for(const script of ['hanja','hangul']){
  const r=await js(`(${measure})(${JSON.stringify(people)},${breaks},'${script}')`);
  bad+=r.wrong+(r.right?0:1);
  console.log(`${name} ${r.people}명 · 줄바꿈 ${breaks?'켬':'끔'} · ${script==='hanja'?'한자':'한글'} · ${r.sheets}장 · 맞음 ${r.right} · 어긋남 ${r.wrong}`);
 }
}finally{cdp('Browser.close');await new Promise(done=>{chrome.on('exit',done);setTimeout(done,5000);});server.close();try{fs.rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:300});}catch{}}
console.log(bad?`어긋난 곳이 ${bad}곳 있습니다. 내보내지 마십시오.`:'어긋난 곳이 없습니다.');
process.exit(bad?1:0);
