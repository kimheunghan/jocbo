const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let book = null, view = 'people', hanjaIndex = null, hanjaState = null;
// 새로 고치면 늘 맨 위에서 시작합니다. 크롬이 예전에 있던 자리(맨 아래 등)로 되돌려 화면이 내려가 있었습니다(2026-12-24 사장님).
history.scrollRestoration='manual';
$('#newBook').onclick=()=>{paintNewBookFields();$('#bookDialog').showModal();setTimeout(()=>$('#bookForm').elements.title.focus(),0);};
$('#closeBookDialog').onclick=()=>$('#bookDialog').close();
// The sidebar width is the reader's to set, and it is remembered per browser.
const SIDE_MIN=200,SIDE_MAX=620;
let sideWidth=286;
try{sideWidth=Number(localStorage.getItem('jocbo.sideWidth'))||sideWidth;}catch{}
function applySideWidth(px){
 sideWidth=Math.min(SIDE_MAX,Math.max(SIDE_MIN,Math.round(px)));
 document.documentElement.style.setProperty('--side-width',sideWidth+'px');
 $('#sideResizer').setAttribute('aria-valuenow',String(sideWidth));
 try{localStorage.setItem('jocbo.sideWidth',String(sideWidth));}catch{}
}
applySideWidth(sideWidth);
$('#sideResizer').setAttribute('aria-valuemin',String(SIDE_MIN));
$('#sideResizer').setAttribute('aria-valuemax',String(SIDE_MAX));
$('#sideResizer').onpointerdown=event=>{
 event.preventDefault();
 const handle=$('#sideResizer'),left=$('#workspace').getBoundingClientRect().left;
 // Capture keeps the drag alive over the page; the window listeners keep it alive
 // even where capture is refused.
 try{handle.setPointerCapture(event.pointerId);}catch{}
 document.body.classList.add('resizing');
 const move=moved=>applySideWidth(moved.clientX-left);
 const stop=()=>{
  window.removeEventListener('pointermove',move);
  window.removeEventListener('pointerup',stop);
  window.removeEventListener('pointercancel',stop);
  document.body.classList.remove('resizing');
 };
 window.addEventListener('pointermove',move);
 window.addEventListener('pointerup',stop);
 window.addEventListener('pointercancel',stop);
};
$('#sideResizer').ondblclick=()=>applySideWidth(286);
$('#sideResizer').onkeydown=event=>{
 const step=event.shiftKey?48:16;
 if(event.key==='ArrowLeft'){applySideWidth(sideWidth-step);event.preventDefault();}
 if(event.key==='ArrowRight'){applySideWidth(sideWidth+step);event.preventDefault();}
};
// 가려진 칸(비밀번호, API 키) 오른쪽의 눈 단추로 적은 것을 보거나 다시 가립니다.
const EYE='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const EYE_OFF='<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="1.8"/></svg>';
// API 키 칸은 비밀번호 칸(type=password)이 아니라 글자를 가린 글 칸입니다. 비밀번호 칸이 페이지에
// 있으면 크롬이 인물 검색 칸을 그 아이디 칸으로 짝지어 저장된 메일·비밀번호를 띄웁니다.
for(const field of document.querySelectorAll('input[type="password"],input.secret-field')){
 const wrap=document.createElement('span');wrap.className='reveal';
 field.replaceWith(wrap);wrap.append(field);
 const eye=document.createElement('button');
 eye.type='button';eye.className='reveal-eye';eye.innerHTML=EYE;eye.title='보이기';eye.setAttribute('aria-label','보이기');
 eye.onclick=()=>{const secret=field.classList.contains('secret-field'),shown=secret?field.classList.contains('secret-shown'):field.type==='text';if(secret)field.classList.toggle('secret-shown',!shown);else field.type=shown?'password':'text';eye.innerHTML=shown?EYE:EYE_OFF;eye.title=eye.ariaLabel=shown?'보이기':'가리기';field.focus();};
 wrap.append(eye);
}
const searchNotice=document.createElement('p');
searchNotice.id='searchNotice';searchNotice.className='search-notice';searchNotice.hidden=true;
$('#view').before(searchNotice);
$('#bookForm').elements.volume.value='1';
$('#bookForm').elements.volume.readOnly=true;
$('#bookInfoForm').elements.volume.readOnly=true;
// A 족보 records its names in hanja, which most readers cannot sound out. The
// dictionary gives one reading per character; a surname before 氏 and the
// initial-sound rule are the two places that plain lookup gets wrong.
const HANJA_SURNAME={金:'김',李:'이',柳:'유',劉:'유',羅:'나',盧:'노',梁:'양',林:'임',呂:'여',吕:'여',龍:'용',廉:'염',雷:'뇌',陸:'육',陰:'음'};
// 金이 지명 첫 글자면 금으로 읽습니다: 金水面 금수면(2026-12-22 여상훈 님). 金 뒤 두세 글자 안에 面·里 같은
// 행정 구역 글자가 오면 지명으로 봅니다. 김해·김포·김천·김제·김화는 지명이어도 김입니다.
// 사람 이름은 늘 김입니다(사장님: 이름에 금은 없음): 이름 칸처럼 그 말뿐인 글(金東里처럼 里·洞으로 끝날 때), 괄호 안, 父·配·子 같은 말 뒤.
const PLACE_ENDS='面郡邑縣里洞',KIM_PLACES='海浦泉堤化',KIN_WORDS='父母祖配子女孫妻壻夫兄弟姊妹叔姪甥舅';
function goldPlace(chars,index){
 if(chars[index]!=='金'||KIM_PLACES.includes(chars[index+1]||''))return false;
 let end=index;while(/[一-鿿]/.test(chars[end+1]||''))end++;
 if(chars.slice(0,index).join('').trim()===''&&chars.slice(end+1).join('').trim()===''&&'里洞'.includes(chars[end]))return false;
 const before=chars.slice(0,index).join('').trimEnd();
 if(before.endsWith('(')||before&&KIN_WORDS.includes(before.slice(-1)))return false;
 for(let at=index+2;at<=index+3&&/[一-鿿]/.test(chars[at]||'');at++)if(PLACE_ENDS.includes(chars[at]))return /[一-鿿]/.test(chars[index+1]||'');
 return false;
}
const INITIAL_SOUND={라:'나',래:'내',로:'노',뢰:'뇌',루:'누',르:'느',리:'이',량:'양',려:'여',력:'역',련:'연',렬:'열',렴:'염',령:'영',례:'예',룡:'용',류:'유',륙:'육',륜:'윤',률:'율',름:'늠',릉:'능',림:'임',립:'입',녀:'여',뇨:'요',뉴:'유',니:'이',냑:'약',녕:'영'};
let hanjaReadings=null;
// Three switches: the records on the page, the sidebar's own list and edit
// boxes, and the windows that cover them. Each stands alone, because reading one
// of them in hangul should not turn the others over with it.
// The 기록 follow the page's switch. noteBreaks (on unless turned off) starts
// each line of a note (one GEDCOM NOTE each) on a column of its own on the sheet.
// headScriptMode: 제목 줄 [한글|漢字]. 화면 전체를 바꾸며 제목·성씨·가족 관계가 이것을 따릅니다. scriptMode는 족보 보기만
// 바꿉니다(2026-12-17 사장님: 아래 [한자로 보기]를 눌러도 위 단추와 제목까지 바뀌던 것을 분리).
let headScriptMode='hanja',scriptMode='hanja',sideScriptMode='hanja',dialogScriptMode='hanja',noteBreaks=true;
// 족보책은 이전 버전(12.5) 글자형태로 열리고, [지금 버전 글자형태로](12.6의 큰 기록 글자)를 고른 족보만 여기 적습니다:
// {족보 번호: 1}. 인쇄 창에도 jocbo.* 설정으로 함께 갑니다.
let newLooks={};
// [− 전체 글자 크기 +]: 책 전체 글자를 몇 px 키우거나 줄였는지 {"족보 번호:o(이전 버전)·n(지금 버전)": px}.
let textSteps={};
try{
 scriptMode=localStorage.getItem('jocbo.script')==='hangul'?'hangul':'hanja';
 headScriptMode=(localStorage.getItem('jocbo.headScript')||scriptMode)==='hangul'?'hangul':'hanja';
 sideScriptMode=localStorage.getItem('jocbo.sideScript')==='hangul'?'hangul':'hanja';
 dialogScriptMode=localStorage.getItem('jocbo.dialogScript')==='hangul'?'hangul':'hanja';
 noteBreaks=localStorage.getItem('jocbo.noteBreaks')!=='0';
 newLooks=JSON.parse(localStorage.getItem('jocbo.newLooks')||'{}')||{};
 textSteps=JSON.parse(localStorage.getItem('jocbo.textSteps')||'{}')||{};
}catch{}
// 한글로 보기에서도 `원문:` 줄은 한자 그대로 둡니다(2026-12-04 고객 문의: 원문까지 음독으로 바뀌어
// 바로 아래 `음독:` 줄과 같은 글이 두 번 나옴).
function noteText(text){
 if(scriptMode!=='hangul')return text;
 // 기록 줄 맨 앞에 손으로 적은 "子 宜姬"·"女 鄭"은 이름 위의 子·女처럼 아들·딸로 읽습니다(2026-12-29 손님).
 return String(text??'').split('\n').map(line=>/^\s*원문\s*[:：]/.test(line)?line:(readingOf(leadWord(line))||leadWord(line))).join('\n');
}
const leadWord=line=>line.replace(/^([ \u3000]*)([子女])(?=[ \u3000])/,(all,space,mark)=>space+(mark==='子'?'아들':'딸'));
// 족보책 기록 줄 맨 앞의 子·女(한글로 보기는 아들·딸)를 이름 위의 子·女와 같은 글꼴로 적습니다.
// 글자 수가 같은 표시 글자로 바꾸어 두었다가 evenText가 되돌리므로, 글자 모양 편집의 자리는 그대로입니다.
const LEAD_MARKS='子女아들딸';
// 기록 줄 맨 앞 子·女·아들·딸 글자의 자리.
function leadSpots(text){
 const spots=new Set();
 for(const m of String(text).matchAll(/(^|\n)([ \u3000]*)(子|女|아들|딸)(?=[ \u3000])/g)){
  const at=m.index+m[1].length+m[2].length;
  for(let i=0;i<m[3].length;i++)spots.add(at+i);
 }
 return spots;
}
// 글자 모양 편집은 빈칸·줄바꿈을 뺀 글자(bareText) 순서로 셉니다. 같은 자리를 그 순서로 돌려줍니다.
function leadBare(text){
 const spots=leadSpots(text),bare=new Set();
 let at=0;
 String(text).split('').forEach((c,i)=>{if(/\s/.test(c))return;if(spots.has(i))bare.add(at);at++;});
 return bare;
}
// 이 글자들은 처음부터 굵으므로, 족보책 편집의 [굵게] 표시가 붙어 있으면 거꾸로 '굵게 풀림'입니다(2026-12-29 사장님:
// 굵게를 원치 않는 손님도 있음). plain은 굵게를 푼 자리(bareText 순서), 그 글자는 표시 글자로 바꾸지 않아 기록 글자 그대로 나옵니다.
const markLeads=(text,plain=new Set())=>{const spots=leadSpots(text);let at=0;return String(text).split('').map((c,i)=>{const n=/\s/.test(c)?-1:at++;return spots.has(i)&&!plain.has(n)?String.fromCharCode(0xE000+LEAD_MARKS.indexOf(c)):c;}).join('');};
// 화면에 보이는 굵기: 줄 맨 앞 子·女는 [굵게] 표시와 반대입니다.
const shownBold=(spots,i,flag)=>spots.has(i)?!flag:!!flag;
// 한자 → 한글 음. 한국어 음 사전에 없는 옛 문헌 글자(강희자전 글자, 𠀀 등)의 음은
// hanjaeum-extra.json 에서 더합니다(2026-12-28, tools/build_hanjaeumextra.py). 없으면 앞 사전만 씁니다.
let hanjaReadingsLoad=null;
function fetchHanjaReadings(){
 if(!hanjaReadingsLoad)hanjaReadingsLoad=Promise.all([
  fetch('/hanjaeum.json').then(r=>{if(!r.ok)throw Error('한자 사전 불러오기 실패');return r.json();}),
  fetch('/hanjaeum-extra.json').then(r=>r.ok?r.json():{}).catch(()=>({}))
 ]).then(([data,more])=>{
  // 강희자전의 둘째 음 이하(又 音X)도 더합니다. 첫 음은 그대로 두어 '한글로 보기'는 전처럼 읽습니다.
  for(const [hanja,reading] of Object.entries(more)){
   if(!(hanja in data)){data[hanja]=reading;continue;}
   const have=new Set(data[hanja].split(/[,/\s]+/).filter(Boolean));
   const add=reading.split(',').filter(one=>one&&!have.has(one));
   if(add.length)data[hanja]+=','+add.join(',');
  }
  return data;})
  .catch(err=>{hanjaReadingsLoad=null;throw err;});
 return hanjaReadingsLoad;
}
async function loadHanjaDict(){
 if(hanjaReadings)return hanjaReadings;
 hanjaReadings=await fetchHanjaReadings();
 return hanjaReadings;
}
// 기본 한자에 확장 A·호환 한자·옛 문헌 글자(확장 B 이후, 𠀀 등)까지(2026-12-28).
const HANJA_CHAR=/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{3FFFF}]/u;
function readingOf(text){
 if(!hanjaReadings||!text)return '';
 const chars=Array.from(String(text));
 let changed=false,given=-1;
 const out=chars.map((ch,index)=>{
  if(!HANJA_CHAR.test(ch))return ch;
  // A surname reads as a surname where a name begins: before 氏, or at the start of
  // a word, which is what 金之岱 is inside 英憲公(金之岱).
  const opensWord=index===0||!HANJA_CHAR.test(chars[index-1]);
  if(HANJA_SURNAME[ch]&&(chars[index+1]==='氏'||opensWord&&!goldPlace(chars,index))){
   changed=true;
   // The given name after it is a word of its own and takes the same initial
   // sound as one: 金魯錫 is 김노석, not 김로석.
   if(chars[index+1]!=='氏')given=index+1;
   return HANJA_SURNAME[ch];
  }
  let reading=(hanjaReadings[ch]||'').split(/[,/\s]+/)[0];
  if(!reading)return ch;
  if((index===0||index===given)&&INITIAL_SOUND[reading])reading=INITIAL_SOUND[reading];
  changed=true;
  return reading;
 }).join('');
 return changed?collapseEcho(out):'';
}
// Records often write a name as 東錫(동석); once the hanja is read the bracket
// only repeats what precedes it, so 동석(동석) collapses back to 동석.
function collapseEcho(text){
 let out='';
 for(let index=0;index<text.length;index++){
  if(text[index]==='('){
   const close=text.indexOf(')',index);
   const inner=close>index?text.slice(index+1,close):'';
   if(inner&&out.endsWith(inner)){index=close;continue;}
  }
  out+=text[index];
 }
 return out;
}
// What a label should say in the chosen script; falls back to the record itself.
function scriptText(text){
 return scriptMode==='hangul'?(readingOf(text)||text):text;
}
function headScriptText(text){
 return headScriptMode==='hangul'?(readingOf(text)||text):text;
}
function sideScriptText(text){
 return sideScriptMode==='hangul'?(readingOf(text)||text):text;
}
function dialogScriptText(text){
 return dialogScriptMode==='hangul'?(readingOf(text)||text):text;
}
// 성별 is a fixed choice rather than a transcribed name, so its hanja is set
// here instead of looked up. These are the characters the book itself uses for a
// son and a daughter — 子 and 女, not 男 and 女. What is stored stays hangul in
// either script.
const GENDER_HANJA={미상:'未詳',남:'子',여:'女'};
function genderText(gender,mode=scriptMode){
 return mode==='hangul'?gender:(GENDER_HANJA[gender]||gender);
}
const BOOK_SCRIPT_FIELDS=['title','clan_name','bon_gwan','branch_name','founder'];
// The edit fields read in whichever script is switched on. Each remembers what is
// on record and what it was shown as, so reading a book in hangul and saving it
// never overwrites the hanja — only a field the user actually typed into changes.
function paintBookFields(){
 if(!book)return;
 for(const name of BOOK_SCRIPT_FIELDS){
  const input=$('#bookInfoForm').elements[name];
  if(!input)continue;
  const stored=book[name]||'';
  input.dataset.stored=stored;
  input.value=sideScriptText(stored);
  input.dataset.shown=input.value;
 }
}
function bookFormValues(form){
 const data=formData(form);
 for(const name of BOOK_SCRIPT_FIELDS){
  const input=form.elements[name];
  if(input&&input.value===input.dataset.shown)data[name]=input.dataset.stored;
 }
 return data;
}
function paintReadingFor(input,text){
 if(!input)return;
 // The hint belongs under the whole row, not between the box and its 한자 button.
 const row=input.closest('label')||input.parentElement;
 let hint=row.querySelector('.reading');
 if(!hint){hint=document.createElement('small');hint.className='reading';row.append(hint);}
 // Only hanja needs explaining; in hangul the box already reads plainly. A
 // select shows a label rather than its value, so it passes its own reading in.
 const reading=text===undefined?readingOf(input.value):text;
 hint.textContent=reading;
 hint.hidden=!reading;
}
// A new book has no record behind it yet, so each box is its own: what is typed
// becomes the value, and the switch only changes how it is shown back.
function paintNewBookFields(){
 const form=$('#bookForm');
 for(const name of BOOK_SCRIPT_FIELDS){
  const input=form.elements[name];
  if(!input)continue;
  if(input.value!==input.dataset.shown)input.dataset.stored=input.value;
  input.value=dialogScriptText(input.dataset.stored||'');
  input.dataset.shown=input.value;
  paintReadingFor(input);
 }
}
function paintReadings(){
 if(!book)return;
 for(const name of BOOK_SCRIPT_FIELDS)paintReadingFor($('#bookInfoForm').elements[name]);
}
const SCRIPT_SWITCHES={
 head:{key:'jocbo.headScript',get:()=>headScriptMode,set:mode=>{headScriptMode=mode;}},
 page:{key:'jocbo.script',get:()=>scriptMode,set:mode=>{scriptMode=mode;}},
 side:{key:'jocbo.sideScript',get:()=>sideScriptMode,set:mode=>{sideScriptMode=mode;}},
 dialog:{key:'jocbo.dialogScript',get:()=>dialogScriptMode,set:mode=>{dialogScriptMode=mode;}}
};
async function toggleScript(button){
 if(!hanjaReadings)await busy(button,'불러오는 중…',loadHanjaDict).catch(err=>message(err.message,'error'));
 if(!hanjaReadings)return;
 const which=button.dataset.scriptToggle||'page',switcher=SCRIPT_SWITCHES[which];
 const mode=switcher.get()==='hangul'?'hanja':'hangul';
 // The 한글/漢字 switch under the title turns everything over at once — the
 // sidebar and the windows too; the smaller switches still turn their own part.
 const turned=which==='head'?Object.values(SCRIPT_SWITCHES):[switcher];
 for(const one of turned){one.set(mode);try{localStorage.setItem(one.key,mode);}catch{}}
 paintScriptToggle();
 if(turned.length>1){paintPersonScript();paintRelativeBanner();paintNewBookFields();paintScanScript();}
 // A window's switch turns that window over and leaves the page behind it alone.
 if(which==='dialog'){paintPersonScript();paintRelativeBanner();paintNewBookFields();paintScanScript();return;}
 await drawing(repaintScript);
}
// One switch beside the view tabs, one the windows share, and the sidebar's own.
document.querySelectorAll('[data-script-toggle]').forEach(button=>{
 button.onclick=()=>toggleScript(button);
});
// 터치패드는 한 번 누를 때 클릭이 두 번 들어오기도 합니다: 손을 뗀 뒤 0.01~0.02초 만에 두 번째 클릭이 붙어 와,
// 한글·漢字 단추가 넘어갔다가 바로 되돌아가 "안 넘어간다"처럼 보였습니다(2026-12-25 사장님 창 누름 기록).
// 사람이 아무리 빨리 눌러도 떼고 다시 누르기까지 0.1초쯤 걸리므로, 뗀 뒤 0.05초 안에 다시 눌린 것은 버립니다.
{
 let lastUp=-1e9,echo=false;
 document.addEventListener('pointerdown',event=>{if(event.target.closest?.('[data-script-toggle]'))echo=event.timeStamp-lastUp<50;},true);
 document.addEventListener('pointerup',event=>{if(event.target.closest?.('[data-script-toggle]')&&!echo)lastUp=event.timeStamp;},true);
 document.addEventListener('click',event=>{
  if(!echo||!event.target.closest?.('[data-script-toggle]'))return;
  echo=false;event.preventDefault();event.stopImmediatePropagation();
 },true);
}
// The book's own details read across the page under its title, where there is
// room for them, instead of stacking down a 286px sidebar and running off screen.
function paintBookFacts(){
 const box=$('#bookFacts');
 if(!book){box.hidden=true;return;}
 const items=[['성씨 / 가문',book.clan_name],['본관',book.bon_gwan],['파명',book.branch_name],
  ['권',book.volume?book.volume+'권':''],['페이지',book.page],['시조',book.founder]]
  .filter(([,value])=>value);
 box.hidden=!items.length;
 box.innerHTML=items.map(([label,value])=>{
  const primary=headScriptText(value),other=primary===value?readingOf(value):value;
  return `<div><dt>${esc(label)}</dt><dd>${esc(primary)}${other?`<span>${esc(other)}</span>`:''}</dd></div>`;
 }).join('');
}
function paintScriptToggle(){
 document.querySelectorAll('[data-script-toggle]').forEach(button=>{
  const mode=SCRIPT_SWITCHES[button.dataset.scriptToggle||'page'].get();
  // The page's own switch shows both sides, the one in view filled, so the
  // mode reads at a glance; the others say what a press will do.
  if(button.classList.contains('title-script')){
   // 안의 글자 칸은 갈아 끼우지 않고 표시만 바꿉니다. 갈아 끼우면 누르는 사이(마우스를 누르고 떼기 전)에 다시
   // 그려질 때 브라우저가 그 누름을 버려, 빨리 세 번째 누른 것이 듣지 않았습니다(2026-12-25 사장님).
   const [hangul,hanja]=button.querySelectorAll('span');
   if(hangul&&hanja){hangul.className=mode==='hangul'?'on':'';hanja.className=mode==='hangul'?'':'on';}
   else button.innerHTML=`<span class="${mode==='hangul'?'on':''}">한글</span><span class="${mode==='hangul'?'':'on'}">漢字</span>`;
   button.title=mode==='hangul'?'한자로 보기':'한글로 보기';
   button.setAttribute('aria-label',`표기 전환 — 지금 ${mode==='hangul'?'한글':'한자'}`);
  }else button.textContent=mode==='hangul'?'한자로 보기':'한글로 보기';
  button.setAttribute('aria-pressed',String(mode==='hangul'));
 });
}
// A person's 본관 is a stored hanja value like the book's, so it reads in the
// chosen script and remembers what it was shown as before it is saved.
// The 기록 / 생애 box is not among them: a box being written in shows what is
// stored, as it is, so an edit made while it read in hangul cannot overwrite the
// 원문's hanja.
const PERSON_SCRIPT_FIELDS=['bon_gwan'];
function setPersonScriptField(name,value){
 const input=$('#personForm').elements[name];
 if(!input)return;
 input.dataset.stored=value||'';
 input.value=dialogScriptText(value||'');
 input.dataset.shown=input.value;
 if(name==='bon_gwan')paintReadingFor(input);
}
function paintGenderScript(){
 const select=$('#personForm').elements.gender;
 if(!select)return;
 const hanja=dialogScriptMode!=='hangul';
 for(const option of select.options)option.textContent=hanja?GENDER_HANJA[option.value]||option.value:option.value;
 paintReadingFor(select,hanja?select.value:'');
}
function setPersonScriptFields(person){
 setPersonScriptField('bon_gwan',person.bon_gwan);
 const note=$('#personForm').elements.note;
 if(note)note.value=person.note||'';
 paintGenderScript();
}
// 기록/생애 칸은 원문 그대로 두고(고치다 한자를 덮어쓰지 않게), 창이 한글로 보기일 때만 칸 아래에
// 한글 읽기를 따로 보여 줍니다(2026-12-12 사장님). 읽기 칸은 고칠 수 없고 저장되지 않습니다.
async function paintNoteReading(){
 const box=$('#noteReading'),text=$('#personForm').elements.note.value;
 if(dialogScriptMode!=='hangul'||!/[一-鿿]/.test(text)){box.hidden=true;return;}
 try{await loadHanjaDict();}catch{box.hidden=true;return;}
 // 줄마다 따로 읽어 원문과 줄 수가 같게 둡니다(스크롤을 줄끼리 맞추려고).
 const lines=text.split('\n'),read=lines.map(line=>readingOf(line)||line);
 box.hidden=!read.some((line,i)=>line!==lines[i])||$('#personForm').elements.note.value!==text||dialogScriptMode!=='hangul';
 const holder=box.querySelector('span');
 holder.replaceChildren(...read.map(line=>{const div=document.createElement('div');div.textContent=line||' ';return div;}));
 noteLineTops=null;
 syncNoteScroll('note');
}
let noteReadingTimer=null;
$('#personForm').elements.note.addEventListener('input',()=>{noteLineTops=null;clearTimeout(noteReadingTimer);noteReadingTimer=setTimeout(paintNoteReading,250);});
// 기록 칸과 한글 읽기 칸의 스크롤을 같은 글자끼리 맞춥니다(2026-12-12 사장님: 위아래를 따로
// 내리기 힘듦 → 긴 원문 줄 안에서도 글자 위치가 맞아야 함). 한자와 한글은 폭이 달라 줄바꿈 자리가
// 다르므로, 두 칸에서 화면 줄마다 첫 글자가 몇 번째 글자인지 재어 둡니다. 위 칸 맨 윗줄의 첫 글자와
// 같은 글자(한 줄 안의 같은 순번)가 아래 칸 맨 위에 오게 합니다. 기록 칸은 같은 폭·글꼴의 보이지
// 않는 사본으로 잽니다.
// 따라 움직인 칸의 스크롤은 되돌려 보내지 않습니다(두 칸이 서로 끌어당겨 제자리로 돌아가던 것).
let noteLineTops=null,noteFollowAt={note:null,read:null};
// 한 원문 줄(div)이 화면에서 접힌 줄마다 [위치, 첫 글자 순번]
function noteRowsOf(div,originTop){
 const text=div.firstChild,rows=[];
 if(!text||text.nodeType!==3)return [[div.getBoundingClientRect().top-originTop,0]];
 const range=document.createRange();let last=-Infinity;
 for(let k=0;k<text.length;k++){
  range.setStart(text,k);range.setEnd(text,k+1);
  const rect=range.getClientRects()[0];
  if(!rect)continue;
  if(rect.top>last+2){rows.push([rect.top-originTop,k]);last=rect.top;}
 }
 return rows.length?rows:[[div.getBoundingClientRect().top-originTop,0]];
}
function measureNoteLines(){
 const note=$('#personForm').elements.note,box=$('#noteReading'),rows=[...box.querySelectorAll(':scope > span > div')];
 const css=getComputedStyle(note),mirror=document.createElement('div');
 Object.assign(mirror.style,{position:'absolute',visibility:'hidden',left:'-9999px',top:'0',boxSizing:'border-box',
  width:note.clientWidth+'px',padding:css.padding,border:'0',font:css.font,letterSpacing:css.letterSpacing,lineHeight:css.lineHeight,
  whiteSpace:'pre-wrap',overflowWrap:'break-word',wordBreak:css.wordBreak});
 const lines=note.value.split('\n');
 mirror.replaceChildren(...lines.map(line=>{const div=document.createElement('div');div.textContent=line||' ';return div;}));
 document.body.append(mirror);
 const mirrorTop=mirror.getBoundingClientRect().top;
 const top=[...mirror.children].map(div=>({len:div.textContent.length,rows:noteRowsOf(div,mirrorTop)}));
 mirror.remove();
 const boxTop=box.getBoundingClientRect().top-box.scrollTop;
 const read=rows.map(div=>({len:div.textContent.length,rows:noteRowsOf(div,boxTop)}));
 if(!read.length||read.length!==top.length){noteLineTops=null;return;}
 // 원문 몇 번째 글자가 읽기의 몇 번째 글자인지: 원문 앞부분을 읽은 길이로 셉니다(해석 줄처럼
 // 괄호 속 한자가 빠져 길이가 달라지는 줄도 같은 글자에 맞도록).
 const readLen=(i,k)=>{const head=lines[i].slice(0,k);return head?(readingOf(head)||head).length:0;};
 top.forEach((line,i)=>{line.rows=line.rows.map(([y,k])=>[y,k,readLen(i,k)]);});
 read.forEach((line,i)=>{line.rows=line.rows.map(([y,k])=>{let lo=0,hi=lines[i].length;while(lo<hi){const mid=(lo+hi+1)>>1;if(readLen(i,mid)<=k)lo=mid;else hi=mid-1;}return [y,k,lo];});});
 // 첫 줄을 0으로: 위 칸의 안쪽 여백과 아래 칸의 `한글 읽기` 제목 높이 차이를 없앱니다.
 const shift=list=>{const y0=list[0].rows[0][0];for(const line of list)line.rows=line.rows.map(([y,k,m])=>[y-y0,k,m]);return list;};
 // 아래 칸은 `한글 읽기` 제목만큼 글이 아래에서 시작하므로, 같은 글자가 두 칸에서 같은 높이에 보이게 그만큼 더 내립니다.
 const extra=read[0].rows[0][0]-top[0].rows[0][0];
 noteLineTops={top:shift(top),read:shift(read),rowH:parseFloat(css.lineHeight)||22,extra};
}
function syncNoteScroll(from){
 const note=$('#personForm').elements.note,box=$('#noteReading');
 if(box.hidden)return;
 const self=from==='note'?note:box,other=from==='note'?box:note,otherKey=from==='note'?'read':'note';
 if(noteFollowAt[from]!==null&&Math.abs(self.scrollTop-noteFollowAt[from])<2){noteFollowAt[from]=null;return;}
 noteFollowAt[from]=null;
 if(!noteLineTops)measureNoteLines();
 if(!noteLineTops)return;
 const [src,dst]=from==='note'?[noteLineTops.top,noteLineTops.read]:[noteLineTops.read,noteLineTops.top];
 const extra=noteLineTops.extra,at=from==='note'?note.scrollTop:box.scrollTop-extra,rowH=noteLineTops.rowH;
 // 맨 위에 보이는 화면 줄과 그 줄의 첫 글자
 let i=src.length-1;while(i>0&&src[i].rows[0][0]>at)i--;
 const srcRows=src[i].rows;
 let r=srcRows.length-1;while(r>0&&srcRows[r][0]>at)r--;
 const part=Math.min(1,Math.max(0,(at-srcRows[r][0])/rowH));
 // 맞은편 칸에서 같은 글자
 const k=srcRows[r][2];
 const dstRows=dst[i].rows;
 let d=dstRows.length-1;while(d>0&&dstRows[d][1]>k)d--;
 const to=Math.max(0,dstRows[d][0]+part*rowH+(from==='note'?extra:0));
 const before=other.scrollTop;
 other.scrollTop=to;
 if(Math.abs(other.scrollTop-before)>=1)noteFollowAt[otherKey]=other.scrollTop;
}
$('#personForm').elements.note.addEventListener('scroll',()=>syncNoteScroll('note'));
$('#noteReading').addEventListener('scroll',()=>syncNoteScroll('read'));
// 한글 읽기 칸은 위 기록 칸과 같은 높이(2026-12-12 사장님). 기록 칸 크기를 끌어 바꾸면 함께 바뀝니다.
new ResizeObserver(()=>{noteLineTops=null;const note=$('#personForm').elements.note,box=$('#noteReading');if(note.offsetHeight)box.style.height=note.offsetHeight+'px';}).observe($('#personForm').elements.note);
function paintPersonScript(){
 paintNoteReading();
 for(const name of PERSON_SCRIPT_FIELDS){
  const input=$('#personForm').elements[name];
  if(input)setPersonScriptField(name,input.dataset.stored??input.value);
 }
 paintGenderScript();
}
// Asked before anything is written. Enter in a form submits it straight away, so
// a stray keypress used to file a record with no sign of where it went; this
// stops and says what is about to happen and where it will land. 취소 takes the
// focus, so a second stray Enter turns the save down rather than waving it past.
let confirmSettle=null;
// okFirst: 처음 놓이는 단추를 [확인]쪽으로(Enter가 그 단추). 지우기처럼 되돌릴 수 없는 물음은 [취소]에 둡니다.
function ask(question,okLabel='확인',okFirst=false){
 $('#confirmText').textContent=question;
 $('#confirmOk').textContent=okLabel;
 $('#confirmCancel').hidden=false;
 if(!$('#confirmDialog').open)$('#confirmDialog').showModal();
 setTimeout(()=>$(okFirst?'#confirmOk':'#confirmCancel').focus(),0);
 return new Promise(resolve=>{confirmSettle=resolve;});
}
// 알리기만 할 때: 같은 확인 창에 [확인] 하나만 둡니다(2026-12-24 사장님: 팝업은 확인 창 하나로).
function tell(text){
 $('#confirmText').textContent=text;
 $('#confirmOk').textContent='확인';
 $('#confirmCancel').hidden=true;
 if(!$('#confirmDialog').open)$('#confirmDialog').showModal();
 setTimeout(()=>$('#confirmOk').focus(),0);
 return new Promise(resolve=>{confirmSettle=resolve;});
}
function settleConfirm(answer){
 const settle=confirmSettle;
 confirmSettle=null;
 if($('#confirmDialog').open)$('#confirmDialog').close();
 if(settle)settle(answer);
}
$('#confirmOk').onclick=()=>settleConfirm(true);
$('#confirmCancel').onclick=$('#confirmClose').onclick=()=>settleConfirm(false);
// Esc closes a dialog on its own, and that is a no.
$('#confirmDialog').addEventListener('close',()=>settleConfirm(false));
// The notice now covers part of the page, so it clears itself once it has been
// read — an error is left up longer than a confirmation.
let messageTimer;
// 완료·오류 알림은 모두 확인 창 하나([확인])로 띄웁니다(2026-12-24 사장님: "누르면 닫힙니다" 네모 대신 확인 창).
// 확인 창이 이미 떠 있으면 그 창이 닫힌 뒤에 띄웁니다. message('')는 잠깐 안내(hint)만 지웁니다.
function message(text){
 const el=$('#message');
 el.textContent='';el.classList.remove('passing','error');el.style.left=el.style.top='';
 if(el.matches?.(':popover-open'))try{el.hidePopover();}catch{}
 clearTimeout(messageTimer);
 if(!text)return;
 if($('#confirmDialog').open)$('#confirmDialog').addEventListener('close',()=>setTimeout(()=>message(text),0),{once:true});
 else tell(text);
}
$('#message').onclick=()=>message('');
// 편집하는 동안의 안내: 누르지 않아도 곧 사라지고 화면을 막지 않아, 바로 이어서 편집할 수 있습니다(2026-12-17 사장님).
function hint(text,place=null){
 message('');
 const el=$('#message'),r=(place||$('#view .zoom-scroll'))?.getBoundingClientRect();
 el.textContent=text;
 el.classList.add('passing');
 // 인물 창 같은 창이 열려 있어도 그 창 앞에 보이게, 맨 위 층(popover)에 띄웁니다.
 if(el.showPopover)try{el.showPopover();}catch{}
 // 편집하던 자리에서 바로 보이게, 화면에 보이는 족보책의 아래쪽 가운데에 놓습니다(2026-12-17 사장님).
 if(r){el.style.left=(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2+'px';el.style.top=Math.min(innerHeight,r.bottom)-24+'px';}
 messageTimer=setTimeout(()=>message(''),3500);
}
function errorText(detail) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map(x => x.msg?.replace(/^Value error, /, '') || '입력값을 확인해 주세요.').join('\n');
  return '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}
async function api(path, method='GET', data) {
  const options = {method, credentials:'same-origin'};
  if (data instanceof FormData) options.body=data;
  else if (data !== undefined) {options.body=JSON.stringify(data);options.headers={'Content-Type':'application/json'};}
  // 서버와 연결이 끊기면 브라우저의 영어 글(Failed to fetch) 대신 우리말로 알립니다. TypeError 그대로
  // 두어, 업데이트 창은 이것으로 설치가 끝난 것을 알아봅니다.
  const r=await fetch('/api'+path,options).catch(()=>{throw new TypeError('프로그램 연결 끊김 · 잠시 뒤 다시 시도');});let result={};try{result=await r.json();}catch{}
  // Past the free number of people the server answers 402; the window says so, and
  // the error is kept quiet so the same words do not show twice.
  if(r.status===402){const text=errorText(result.detail);paywall(text);throw Object.assign(Error(text),{quiet:true});}
  // 서버가 준 답 전체(예: PC 자리가 다 찼을 때의 등록된 PC 목록)도 함께 넘깁니다.
  if(!r.ok) throw Object.assign(Error(errorText(result.detail)),{status:r.status,data:result});
  return result;
}
// The installed launcher stops the server once this window goes quiet.
const alive=()=>fetch('/api/alive').catch(()=>{});
alive();setInterval(alive,20000);
// 판 번호를 화면 아래에 적고, 설치 파일판이면 새 버전이 있는지 묻습니다(backend/update.py).
// 켤 때 느려지지 않도록 조금 뒤에 묻고, 서버가 하루에 한 번만 홈페이지에 물어봅니다.
let appVersion='',appChannel='';
api('/app').then(info=>{
 appVersion=info.version||'';
 appChannel=info.channel||'';
 if(info.version)$('#appVersion').textContent=` · 버전 ${info.version}`;
 // 설치 파일판은 홈페이지에, Store 판은 Microsoft Store 에 묻습니다.
 if(info.channel==='exe'||info.channel==='store')setTimeout(checkUpdate,3000);
}).catch(()=>{});
// 새 버전이 있으면 확인 창(팝업)으로 묻습니다. [지금 업데이트] 또는 [나중에].
// The × shows whenever the window may be closed — not while an update installs.
$('#updateClose').onclick=$('#updateX').onclick=()=>$('#updateDialog').close();
// 진행 중에는 Esc 로도 닫지 않습니다.
$('#updateDialog').addEventListener('cancel',event=>{if($('#updateActions').hidden)event.preventDefault();});
async function checkUpdate(){
 let u;
 try{u=await api('/update');}catch{return;}
 if(!u.available)return;
 // FindInside 의 업데이트 창과 같은 모양으로 씁니다.
 $('#confirmHeading').textContent='우리의 족보 업데이트';
 $('#confirmCancel').textContent='나중에';
 const store=appChannel==='store';
 const ok=await ask((u.version?`새 버전(${u.version})이`:'새 버전이')+' 출시되었습니다.'
  +(u.notes?`\n\n변경 사항: ${u.notes}`:'')
  +(appVersion?`\n\n현재 버전: ${appVersion}`:'')
  +(store
   ?'\n\n[지금 업데이트]를 선택하면 Microsoft Store에서 새 버전을 받아 설치한 후 우리의 족보를 다시 실행합니다.'
   :'\n\n[지금 업데이트]를 선택하면 새 버전을 내려받아 설치한 후 우리의 족보를 다시 실행합니다.')
  +' 족보 자료와 정식판 정보는 그대로 유지됩니다.','지금 업데이트');
 $('#confirmHeading').textContent='확인';
 $('#confirmCancel').textContent='취소';
 if(!ok){api('/update/later','POST',{}).catch(()=>{});return;}
 await runUpdate(store);
}
// 업데이트 진행 창. 끝날 때까지 화면을 덮어 다른 단추를 누를 수 없고, 단계와 진행률을 보여 줍니다.
const UPDATE_STAGES={
 download:'새 버전을 받는 중입니다.',
 check:'받은 파일을 확인하는 중입니다.',
 store:'Microsoft Store에서 새 버전을 받는 중입니다.',
 install:'새 버전을 설치하는 중입니다.',
};
// 설치 파일판은 ① 다운로드 ② 설치 두 줄로 보여 줍니다(2026-12-11 사장님 요청). 설치하는 동안
// 앱 서버는 꺼져 있어, 설치를 띄운 도우미가 이 주소로 진행률을 알려 줍니다(desktop/launcher.py INSTALL_PORT).
const INSTALL_PROGRESS='http://127.0.0.1:8771/progress';
function updateStep(id,percent,state,phase){
 const row=$('#'+id),bar=row.querySelector('progress');
 if(percent==null)bar.removeAttribute('value');else bar.value=percent;
 row.querySelector('b').textContent=percent==null?'':`${percent}%`;
 row.querySelector('em').textContent=state;
 row.classList.toggle('active',phase==='active');
 row.classList.toggle('done',phase==='done');
}
function showSteps(on){
 $('#updateSteps').hidden=!on;
 $('#updateBar').hidden=on;
 $('#updatePercent').hidden=on;
}
function updateView(stage,note,percent,closable){
 showSteps(false);
 if(stage)$('#updateStage').textContent=stage;
 if(note!==undefined)$('#updateNote').textContent=note;
 const bar=$('#updateBar');
 if(percent==null){bar.removeAttribute('value');$('#updatePercent').textContent='';}
 else{bar.value=percent;$('#updatePercent').textContent=`${percent}%`;}
 // 끝난 안내([닫기]가 있는 화면)에서는 막대를 숨깁니다. 움직이는 막대가 남으면 아직 받는 중으로 보입니다.
 bar.hidden=!!closable;
 $('#updateActions').hidden=$('#updateX').hidden=!closable;
}
async function runUpdate(store){
 if(!store)return runExeUpdate();
 const box=$('#updateDialog');
 updateView(store?UPDATE_STAGES.store:UPDATE_STAGES.download,
  store?'설치가 끝나면 프로그램이 닫혔다가 새 버전으로 다시 켜집니다.'
   :'받기가 끝나면 설치 창이 뜨고 이 창은 닫힙니다. 설치가 끝나면(1~2분) 새 버전으로 다시 켜집니다.',null,false);
 if(!box.open)box.showModal();
 let misses=0;
 const timer=setInterval(async()=>{
  try{
   const p=await api('/update/progress');misses=0;
   if(UPDATE_STAGES[p.stage])updateView(UPDATE_STAGES[p.stage],undefined,p.percent,false);
  }catch{
   // Store 가 설치를 마치면 Windows 가 이 프로그램의 서버를 끕니다. 그 뒤로는 묻지 못합니다.
   if(++misses>=3&&store){clearInterval(timer);waitForNewVersion();}
  }
 },500);
 try{
  const done=await api('/update/install','POST',{});
  clearInterval(timer);
  // 홈페이지는 새 판을 알렸지만 Store 가 이 PC에 아직 내려 주지 않은 때(심사 통과 직후 등).
  if(done.notyet)updateView('새 버전이 아직 Microsoft Store에 올라오지 않았습니다.','잠시 뒤 다시 [지금 업데이트]를 눌러 주십시오. 지금 쓰시는 버전은 그대로 쓰실 수 있습니다.',null,true);
  else if(done.opened)updateView('Microsoft Store 화면을 열었습니다.','Store에서 [업데이트]를 누르고, 설치가 끝나면 우리의 족보를 다시 열어 주십시오.',null,true);
  else if(done.store)waitForNewVersion();
  else updateView('새 버전을 설치합니다.','곧 설치 창이 뜨고 이 창은 닫힙니다. 설치가 끝나면(1~2분) 새 버전으로 다시 켜집니다.',100,false);
 }catch(error){
  clearInterval(timer);
  // Store 판에서 서버가 꺼져 답을 못 받은 것(Failed to fetch)은 오류가 아니라 설치가 끝났다는 뜻입니다.
  if(store&&(error instanceof TypeError||misses>=3)){waitForNewVersion();return;}
  updateView('지금은 업데이트할 수 없습니다.',error.message||'잠시 뒤 다시 [지금 업데이트]를 눌러 주십시오. 지금 쓰시는 버전은 그대로 쓰실 수 있습니다.',null,true);
 }
}
// 설치 파일판: 받기(①)는 앱 서버에, 설치(②)는 설치 도우미에 묻습니다. 이 창은 설치가 끝날
// 때까지 남고, 새 판이 켜지면 닫힙니다(새 판이 남은 창을 닫고, 이 창도 스스로 닫음).
async function runExeUpdate(){
 const box=$('#updateDialog');
 const steps=(stage,note)=>{
  showSteps(true);$('#updateActions').hidden=$('#updateX').hidden=true;
  if(stage)$('#updateStage').textContent=stage;
  if(note!==undefined)$('#updateNote').textContent=note;
 };
 steps('새 버전으로 업데이트하는 중입니다.','업데이트가 끝나면 새 버전으로 저절로 다시 열립니다. 이 창은 닫지 마십시오.');
 updateStep('stepDownload',0,'다운로드 중','active');
 updateStep('stepInstall',0,'대기','');
 if(!box.open)box.showModal();
 const timer=setInterval(async()=>{
  try{
   const p=await api('/update/progress');
   if(p.stage==='download')updateStep('stepDownload',p.percent??0,'다운로드 중','active');
   if(p.stage==='check')updateStep('stepDownload',100,'확인 중','active');
  }catch{}
 },500);
 try{
  await api('/update/install','POST',{});
 }catch(error){
  clearInterval(timer);
  updateView('지금은 업데이트할 수 없습니다.',error.message||'잠시 뒤 다시 [지금 업데이트]를 눌러 주십시오. 지금 쓰시는 버전은 그대로 쓰실 수 있습니다.',null,true);
  return;
 }
 clearInterval(timer);
 updateStep('stepDownload',100,'완료','done');
 // 앱 서버가 꺼지고 설치 도우미가 뜰 때까지 몇 초는 막대만 움직입니다.
 updateStep('stepInstall',null,'준비 중','active');
 const start=Date.now();
 let heard=false,finished=false;
 const poll=setInterval(async()=>{
  try{
   const p=await (await fetch(INSTALL_PROGRESS,{cache:'no-store'})).json();
   heard=true;
   if(p.stage==='relaunch'){
    if(!finished){finished=true;updateStep('stepInstall',100,'완료','done');
     steps('설치를 마쳤습니다.','새 버전을 여는 중입니다. 잠시 뒤 이 창은 새 버전 창으로 바뀝니다.');}
   }else updateStep('stepInstall',p.percent??0,'설치 중','active');
  }catch{
   // 설치 도우미가 끝났으면(설치 완료) 새 판 서버가 뜨기를 기다립니다.
   if(heard&&!finished){finished=true;updateStep('stepInstall',100,'완료','done');
    steps('설치를 마쳤습니다.','새 버전을 여는 중입니다. 잠시 뒤 이 창은 새 버전 창으로 바뀝니다.');}
  }
  try{
   const info=await (await fetch('/api/app',{cache:'no-store'})).json();
   if(info.version&&info.version!==appVersion){
    clearInterval(poll);
    window.close();
    setTimeout(()=>location.reload(),1500);
    return;
   }
  }catch{}
  if(Date.now()-start>300000){
   clearInterval(poll);
   updateView('업데이트가 끝나지 않았습니다.','바탕화면의 우리의 족보 아이콘으로 다시 열어 주십시오. 족보 자료는 그대로 있습니다.',null,true);
  }
 },500);
}
// Store 판: 설치가 끝나 서버가 꺼져도 이 창(크롬)은 남습니다. 오류 대신 다시 열린다고 안내하고,
// 새 버전의 서버가 뜨면 이 창을 닫습니다. 새 버전은 제 창을 엽니다(작업 스케줄러가 다시 켬).
// 창이 둘이 되거나 "Failed to fetch"가 보이던 문제를 막습니다(2026-12-09 사장님이 봄).
let waitingNew=false;
function waitForNewVersion(){
 if(waitingNew)return;
 waitingNew=true;
 updateView('새 버전을 설치했습니다.','잠시 뒤 새 버전으로 다시 열립니다. 이 창은 그때 저절로 닫힙니다.',null,false);
 const start=Date.now();
 const poll=setInterval(async()=>{
  try{
   const info=await (await fetch('/api/app',{cache:'no-store'})).json();
   if(info.version&&info.version!==appVersion){
    clearInterval(poll);
    window.close();
    // 창을 닫지 못하면 이 창에서 새 버전 화면을 엽니다.
    setTimeout(()=>location.reload(),1500);
    return;
   }
  }catch{}
  if(Date.now()-start>180000){
   clearInterval(poll);
   updateView('새 버전을 설치했습니다.','프로그램이 저절로 열리지 않으면 바탕화면의 우리의 족보 아이콘으로 열어 주십시오.',null,true);
  }
 },2000);
}
// 무료 인원을 넘으면 그렇다고 알리고, [정식판 안내]로 구매·키 입력 창을 엽니다.
function paywall(text){
 $('#confirmHeading').textContent='정식판으로 전환';
 ask(`${text}
정식판은 인원 제한 없음`,'정식판 안내')
  .then(ok=>{$('#confirmHeading').textContent='확인';if(ok)openLicense();});
}
// 정식판 창. 무료 계정에는 구매와 키 등록을, 정식판 계정에는 쓰고 있다는 것만 보여 줍니다.
const PRICE='₩32,000';
async function openLicense(){
 let me;try{me=await api('/me');}catch(err){message(err.message,'error');return;}
 const body=$('#licenseBody');
 if(me.plan!=='free'){
  $('#licenseHeading').textContent='정식판 사용 중';
  body.innerHTML='<p>이 계정은 정식판입니다. 인물 수 제한 없이 씁니다.</p>'
   +(me.licensed?'<p class="muted">키 하나로 PC 2대까지 씁니다. 다른 PC로 옮기려면 이 PC의 등록을 먼저 풀어 주십시오.</p>'
    +'<div class="actions"><button type="button" id="licenseRelease" class="danger">이 PC 등록 풀기</button></div>':'');
  if(me.licensed)$('#licenseRelease').onclick=run(async()=>{
   if(!await ask('이 PC 등록 풀기\n\n무료판(인물 20명)으로 전환 · 기록은 그대로','등록 풀기'))return;
   await busy($('#licenseRelease'),'푸는 중…',()=>api('/license','DELETE'));
   $('#licenseDialog').close();paintPlan();message('이 PC 등록 해제 완료');
  });
 }else{
  // 한 창 안에서 한 단계씩 바뀝니다(2026-12-27 사장님): 처음 → 키 찾기 / 다른 PC 등록 풀기 → 확인 번호.
  // 단계마다 제목과 내용이 바뀌고 [이전]으로 돌아갑니다. 창이 길어지지 않게 한 번에 한 단계만 보입니다.
  const day=t=>t?new Date(t).toLocaleDateString('ko-KR'):'';
  const back='<button type="button" class="secondary" data-back>이전</button>';
  body.innerHTML=`<section data-step="main">`
   // 정식판이 풀린 까닭(다른 PC로 옮긴 자료, 환불 등)을 맨 위에 적습니다.
   +(me.license_note?`<p><b>${me.license_note.split('\n').map(esc).join('<br>')}</b></p>`:'')
   +`<p>지금은 <b>무료판</b>입니다. 무료판은 인물 <b>${me.free_people}명까지</b> 등록할 수 있고(지금 ${me.people}명), 그 이상 등록하려면 정식판(유료)으로 전환해야 합니다. 정식판은 인원 제한이 없고, 한 번 구매로 PC 2대에서 씁니다.</p>`
   +'<ol class="license-steps"><li>[구매하기]로 결제합니다.</li><li>결제 화면과 이메일로 라이선스 키가 옵니다.</li><li>아래 칸에 키를 붙여 넣고 [키 등록]을 누릅니다.</li></ol>'
   +`<div class="actions"><button type="button" id="licenseBuy">구매하기 ${PRICE}</button></div>`
   +'<form id="licenseForm"><label>이미 구매했다면 라이선스 키<input name="key" required minlength="8" maxlength="100" autocomplete="off" spellcheck="false" placeholder="예: JOCBO-1A2B-3C4D-… (구매 완료 화면과 이메일에 있음)"></label>'
   +'<div class="actions"><button class="secondary">키 등록</button><button type="button" id="licenseFindOpen" class="secondary">키 찾기</button></div></form></section>'
   // 키 찾기: 구매한 메일로 키를 다시 받습니다. 문의 없이 손님이 직접.
   +'<section data-step="find" hidden><p>구매한 메일 주소로 라이선스 키를 다시 보냅니다.</p>'
   +'<form id="licenseFind"><label>구매한 메일 주소<input name="email" type="email" required maxlength="200" autocomplete="email" placeholder="예: name@example.com"></label>'
   +`<p id="licenseFindDone" hidden></p><div class="actions">${back}<button>키 받기</button></div></form></section>`
   // PC 2대가 다 찼을 때: 쓰지 않는 PC를 골라 풉니다.
   +`<section data-step="pcs" hidden><p>이 키는 PC 2대에 등록되어 있습니다. 쓰지 않는 PC의 등록을 풀면 이 PC가 등록됩니다.</p><ul class="license-pcs"></ul><div class="actions">${back}</div></section>`
   // 확인 번호: 구매 메일로만 가므로 키만 아는 사람은 풀 수 없습니다.
   +'<section data-step="code" hidden><p id="licenseCodeTo"></p>'
   +'<form id="licenseCode"><label>확인 번호(6자리)<input name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="예: 123456"></label>'
   +`<div class="actions">${back}<button>확인</button></div></form></section>`;
  const titles={main:'정식판으로 전환',find:'키 찾기',pcs:'다른 PC 등록 풀기',code:'확인 번호 입력'},trail=[];
  const step=(name,remember=true)=>{
   const now=body.querySelector('section[data-step]:not([hidden])')?.dataset.step;
   if(remember&&now&&now!==name)trail.push(now);
   body.querySelectorAll('section[data-step]').forEach(x=>x.hidden=x.dataset.step!==name);
   $('#licenseHeading').textContent=titles[name];
   body.querySelector(`section[data-step="${name}"] input`)?.focus();
  };
  body.querySelectorAll('[data-back]').forEach(b=>b.onclick=()=>step(trail.pop()||'main',false));
  step('main',false);
  $('#licenseBuy').onclick=()=>{if(me.checkout_url)window.open(me.checkout_url,'_blank');else message('결제 페이지 여는 중');};
  if(me.license_last)$('#licenseForm').elements.key.value=me.license_last;
  const done=()=>{$('#licenseDialog').close();paintPlan();message('정식판 전환 완료 · 인물 수 제한 없음');};
  let key='',picked='';
  $('#licenseForm').onsubmit=run(async e=>{
   e.preventDefault();
   key=e.target.elements.key.value.trim();
   try{await busy(e.target.querySelector('button'),'확인하는 중…',()=>api('/license','POST',{key}));}
   catch(err){if(err.data?.pcs?.length){showPcs(err.data.pcs);return;}throw err;}
   done();
  });
  $('#licenseFindOpen').onclick=()=>{const f=$('#licenseFind');f.elements.email.value=f.elements.email.value||me.email||'';$('#licenseFindDone').hidden=true;step('find');};
  $('#licenseFind').onsubmit=run(async e=>{
   e.preventDefault();
   const r=await busy(e.target.querySelector('button:not([data-back])'),'보내는 중…',()=>api('/license/resend','POST',{email:e.target.elements.email.value.trim()}));
   const out=$('#licenseFindDone');out.hidden=false;out.textContent=r.detail;
  });
  function showPcs(pcs){
   const list=body.querySelector('.license-pcs');
   list.innerHTML=pcs.map(p=>`<li><span>${esc(p.name)}${p.created?' · '+esc(day(p.created))+' 등록':''}</span><button type="button" class="secondary" data-instance="${esc(p.instance)}">등록 풀기</button></li>`).join('');
   list.querySelectorAll('[data-instance]').forEach(b=>b.onclick=run(async()=>{
    picked=b.dataset.instance;
    const r=await busy(b,'보내는 중…',()=>api('/license/release','POST',{key,instance:picked}));
    if(!r.code_sent){done();return;}
    $('#licenseCodeTo').textContent=`${b.previousElementSibling.textContent.split(' · ')[0]} 등록 풀기 · ${r.email}로 보낸 확인 번호를 10분 안에 입력`;
    $('#licenseCode').elements.code.value='';
    step('code');
   }));
   step('pcs');
  }
  $('#licenseCode').onsubmit=run(async e=>{
   e.preventDefault();
   await busy(e.target.querySelector('button:not([data-back])'),'확인하는 중…',()=>api('/license/release','POST',{key,instance:picked,code:e.target.elements.code.value.trim()}));
   done();
  });
 }
 if(!$('#licenseDialog').open)$('#licenseDialog').showModal();
}
$('#closeLicense').onclick=()=>$('#licenseDialog').close();
$('#licenseOpen').onclick=openLicense;
// 왼쪽 칸에 무료 인원과 지금 인원을 늘 보여 줍니다. 누르면 정식판 창이 열립니다.
// 정식판이면 그렇다고 적고, 정식판이 생기기 전부터 있던 계정이면 감춥니다.
async function paintPlan(){
 let me;try{me=await api('/me');}catch{return;}
 // 위쪽: 무료 계정에는 할 일([정식판으로 전환]), 정식판 계정에는 지금 상태(정식판)를 적습니다.
 const top=$('#licenseOpen'),free=me.plan==='free';
 top.textContent=free?'정식판으로 전환':'정식판';
 top.classList.toggle('upgrade',free);
 top.title=free?'구매하거나 라이선스 키를 넣어 인원 제한을 풉니다':'정식판 사용 중';
 top.hidden=false;
 const note=$('#planNote');
 note.hidden=me.plan!=='free'&&!me.licensed;
 if(note.hidden)return;
 note.onclick=openLicense;
 if(me.licensed){note.classList.remove('full');note.textContent='정식판 사용 중 · 인물 수 제한 없음';return;}
 if(me.license_note){note.classList.add('full');note.textContent=me.license_note.split('\n')[0]+' ▸ 눌러서 키 등록';return;}
 const full=me.people>=me.free_people;
 note.classList.toggle('full',full);
 note.textContent=full
  ?`무료판은 인물 ${me.free_people}명까지 등록할 수 있습니다. ${me.free_people}명을 다 등록했습니다. 더 등록하려면 정식판(유료)으로 전환해 주십시오. ▸ 눌러서 전환`
  :`무료판은 인물 ${me.free_people}명까지 등록할 수 있고, 그 이상은 정식판(유료)으로 전환해야 합니다. 지금 ${me.people}명 등록.`;
}
function run(fn){return async e=>{try{message('');await fn(e);}catch(err){if(!err.quiet)message(err.message,'error');}};}
// Math.min(...list)은 목록을 함수 인자로 펼쳐 넘겨, 30만 명쯤에서 브라우저가 "Maximum call stack size
// exceeded"로 멈춥니다(2026-12-12 30만 명 불러오기 미리보기가 뜨지 않던 원인). 인원 수만큼 커질 수 있는 목록은 이것으로.
function lowest(list){let m=Infinity;for(const v of list)if(v<m)m=v;return m;}
function highest(list){let m=-Infinity;for(const v of list)if(v>m)m=v;return m;}
function formData(form){return Object.fromEntries(new FormData(form));}
// A large book takes seconds to draw again, and the page cannot answer while it
// does: the reader is told so first, and the notice is painted before the work.
// 족보를 열 때와 큰 족보에서 찾을 때도 같은 알림을 띄웁니다(2026-12-12 사장님: 30만 명 족보를 열고
// 찾는 동안 아무 표시가 없어 멈춘 줄 알았음). 열 때는 아직 받지 않은 족보라 목록의 인원 수로 봅니다.
const DRAW_WAIT_FROM=500;
async function drawing(task,text='족보를 다시 그리는 중입니다.',people=book?.persons?.length||0){
 const wait=$('#drawWait');
 if(!wait||people<DRAW_WAIT_FROM||!wait.hidden)return task();
 wait.querySelector('span').textContent=text;
 wait.hidden=false;
 await new Promise(done=>requestAnimationFrame(()=>setTimeout(done,30)));
 try{return await task();}finally{wait.hidden=true;}
}
async function busy(button, label, task){const original=button.textContent;button.disabled=true;button.classList.add('busy');button.textContent=label;try{return await task();}finally{button.disabled=false;button.classList.remove('busy');button.textContent=original;}}
function dialogError(text='', field){const el=$('#personError');el.classList.remove('success');el.textContent=text;el.hidden=!text;$('#personForm').querySelectorAll('[aria-invalid]').forEach(x=>x.removeAttribute('aria-invalid'));if(field){field.setAttribute('aria-invalid','true');field.focus();}
 // 안내 글이 창 위쪽에 가려 보이지 않는 일이 없게, 글이 보이는 자리로 올립니다(2026-12-24 사장님).
 // 창 제목 줄은 위에 붙어 있으므로, 그 밑에 글이 드러나게 합니다.
 if(text){el.scrollIntoView({block:'nearest'});const head=el.parentElement.querySelector('.dialog-head');
  let box=el.parentElement;while(box&&box.scrollHeight<=box.clientHeight)box=box.parentElement;
  const gap=head?el.getBoundingClientRect().top-head.getBoundingClientRect().bottom:0;if(box&&gap<8)box.scrollTop+=gap-8;}}
// Every rule a date has to keep, in one place and asked first. The form carries
// novalidate so that this speaks before the browser refuses the submit with a
// bubble of its own — which is what used to happen, leaving nothing filed and
// nothing said. reportValidity still follows, for the required boxes.
function dateProblem(get){
 const today=todayISO();
 for(const [name,label] of [['birth_date','출생일'],['death_date','사망일']]){
  const box=get(name);
  if(!box)continue;
  const shown=dateShown(box);
  // A year, a month or a day may be left empty; each one filled keeps its rule.
  if(box.dataset.problem)return [shown,`${label} — ${box.dataset.problem}`];
  // A date the browser could not make sense of — 31 February, 29 February in a
  // year with 28 — reads back empty while its segments still show the typing.
  if(box.validity.badInput)
   return [shown,`${label} — 없는 날짜입니다. 월은 12까지, 일은 그 달의 마지막 날까지 적을 수 있습니다. 예: 1956-02-07`];
  const cal=get(name.replace('_date','_cal'));
  if(box.value&&!validDate(box.value,cal&&cal.value))
   return [shown,`${label} — 연도는 4자리로 적으십시오. 예: 1956-02-07`];
  if(box.value&&!box.value.startsWith('--')&&box.value>today.slice(0,box.value.length))
   return [shown,`${label} — 아직 오지 않은 날입니다. 오늘(${today})까지 적을 수 있습니다.`];
 }
 const birth=get('birth_date'),death=get('death_date');
 if(birth&&death&&birth.value&&death.value&&!birth.value.startsWith('--')&&!death.value.startsWith('--')){
  // Only as far as both are known: 1956 and 1956-03-02 do not contradict.
  const known=Math.min(birth.value.length,death.value.length);
  if(death.value.slice(0,known)<birth.value.slice(0,known))return [dateShown(death),'사망일이 출생일보다 이릅니다.'];
 }
 return null;
}
// By the browser's own clock, not UTC: in Korea the two differ for the first
// nine hours of every day, and a birth recorded this morning is not the future.
function todayISO(){
 const now=new Date();
 return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
// 1956-04-27 read back as words, so a month the box quietly corrected is seen
// before it is filed. Typing 43 for a month leaves 4 behind without a murmur.
function plainDate(value){
 const {y,m,d}=dateParts(value);
 return [y?`${y}년`:'',m?`${m}월`:'',d?`${d}일`:''].filter(Boolean).join(' ');
}
// A kept date as far as it goes: {y:1956,m:3,d:0} for 1956-03, y is 0 without a year.
function dateParts(value){
 const text=String(value||'');
 const yearless=/^--(\d{2})-(\d{2})$/.exec(text);
 if(yearless)return {y:0,m:Number(yearless[1]),d:Number(yearless[2])};
 const [y,m,d]=text.split('-').map(Number);
 return {y:y||0,m:m||0,d:d||0};
}
// A list or a tree shows a whole date as it is kept and a part of one in words.
function shownDate(value,cal){
 const mark={solar:'(양)',lunar:'(음)',leap:'(윤)'}[cal]||'';
 return (/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value:plainDate(value))+mark;
}
// 음력 날짜는 양력 달력에 맞추지 않습니다: 어느 달이든 29일이나 30일까지 있습니다.
const CAL_LUNAR=cal=>cal==='lunar'||cal==='leap';
// 양력은 족보에 표시하지 않으므로 고르는 목록에 보이지 않음(2026-12-20 사장님). 이미 양력으로 저장된 사람의 기록이
// 저장할 때 지워지지 않도록 빼지 않고 숨겨 둠. index.html 의 두 칸도 같음.
const CAL_OPTIONS='<option value="">음력이면 선택</option><option value="solar" hidden>양력</option><option value="lunar">음력</option><option value="leap">음력 윤달</option>';
function calMark(cal){
 const marks=scriptMode==='hangul'?{solar:'양',lunar:'음',leap:'윤'}:{solar:'陽',lunar:'陰',leap:'閏'};
 return marks[cal]?`(${marks[cal]})`:'';
}
function calWord(cal){return {solar:'양력',lunar:'음력',leap:'음력 윤달'}[cal]||'';}
function validDate(value,cal){
 if(!/^(\d{4}(-\d{2}(-\d{2})?)?|--\d{2}-\d{2})$/.test(value))return false;
 if(CAL_LUNAR(cal)){const {y,m,d}=dateParts(value);return (value.startsWith('--')||y>0)&&(!m||m<=12)&&(!d||d<=30);}
 // A leap year stands in for a missing one, so that 29 February is let through.
 const {y,m,d}=dateParts(value),year=y||2000,month=m||1,day=d||1;
 if(!value.startsWith('--')&&!y)return false;
 const parsed=new Date(Date.UTC(2000,month-1,day));
 parsed.setUTCFullYear(year,month-1,day);
 return parsed.getUTCFullYear()===year&&parsed.getUTCMonth()===month-1&&parsed.getUTCDate()===day;
}
async function enter(){await api('/me');$('#search').value='';$('#auth').hidden=true;
 // 로그인 칸이 페이지에 남아 있으면 크롬이 인물 검색 칸을 아이디 칸으로 여겨, 저장된 메일·비밀번호를
 // 띄웁니다(2026-12-12 고객 캡처). 로그아웃은 페이지를 새로 불러오므로 칸을 아예 떼어 냅니다.
 const authForm=$('#authForm');if(authForm)authForm.remove();// 왼쪽 칸의 웹 공유·무료판 안내는 서버에 물어본 뒤 채워져, 켤 때 그 아래 족보 선택이 두 번 밀려 튀었습니다(2026-12-23 사장님). 처음 한 번은 다 채운 뒤 왼쪽 칸을 한꺼번에 보입니다(fetchBook). 늦어도 4초 뒤에는 보입니다.
 $('#workspace').classList.add('side-wait');setTimeout(()=>$('#workspace').classList.remove('side-wait'),4000);$('#workspace').hidden=false;$('#logout').hidden=false;// The readings are wanted the moment the workspace opens, not after a click.
 await loadHanjaDict().catch(()=>{});
 // Opened by the program only to print (backend/printing.py): printPrepare opens
 // the one book wanted, so the first book is not opened and drawn for nothing.
 if(new URLSearchParams(location.search).has('printing'))return;
 await loadBooks();
 // 인쇄 창을 열 때 기다리지 않게, 켜고 2초 뒤 프린터 목록과 기본 프린터의 기능을 미리 물어 둡니다(2026-12-23 사장님).
 // 프린터를 물을 수 없는 곳(공유 화면)에서는 실패로 끝나 아무 일도 없습니다.
 setTimeout(()=>{printersAsked=printersAsked||api('/print/printers').then(found=>found,()=>false);
  printersAsked.then(found=>{const one=found&&(found.printers.find(p=>p.default)||found.printers[0]);if(one)printCaps[one.name]=printCaps[one.name]||api('/print/printer?name='+encodeURIComponent(one.name)).catch(()=>null);});},2000);}
let bookList=[];
function paintBookOptions(){const select=$('#bookSelect'),at=select.value;select.innerHTML=bookList.map(b=>`<option value="${b.id}">${esc(sideScriptText(b.title))}</option>`).join('');if(at)select.value=at;bookPickLabel();}
// 족보 선택: 윈도우가 그리는 기본 목록은 항목에 오른쪽 마우스를 받지 못해, 같은 모양의 목록을
// 앱이 그립니다(2026-12-13 사장님: 목록에서 오른쪽 마우스로 지우기). 고른 값은 숨긴
// #bookSelect에 그대로 두어, 족보를 여는 나머지 코드는 바뀌지 않습니다.
function bookPickLabel(){const b=bookList.find(x=>String(x.id)===$('#bookSelect').value);$('#bookPick span').textContent=b?sideScriptText(b.title):'족보 없음';}
function bookPickItems(){return [...$('#bookPickList').querySelectorAll('li[data-id]')];}
function bookPickMark(li){for(const x of bookPickItems())x.setAttribute('aria-selected',String(x===li));li?.scrollIntoView({block:'nearest'});}
function openBookPick(){
 const list=$('#bookPickList'),at=$('#bookSelect').value;
 closeBookMenu();
 list.innerHTML=bookList.map(b=>`<li role="option" data-id="${b.id}">${esc(sideScriptText(b.title))}</li>`).join('');
 list.hidden=false;$('#bookPick').setAttribute('aria-expanded','true');
 bookPickMark(bookPickItems().find(li=>li.dataset.id===at));
}
function closeBookPick(){$('#bookPickList').hidden=true;$('#bookPick').setAttribute('aria-expanded','false');}
async function chooseBook(id){
 closeBookPick();
 const select=$('#bookSelect');
 if(select.value!==String(id)&&!await leaveEdits())return;
 if(select.value!==String(id)){select.value=String(id);bookPickLabel();select.dispatchEvent(new Event('change'));}
}
$('#bookPick').onclick=()=>$('#bookPickList').hidden?openBookPick():closeBookPick();
$('#bookPick').onkeydown=e=>{
 const list=$('#bookPickList');
 if(list.hidden){if(['ArrowDown','ArrowUp','Enter',' '].includes(e.key)){e.preventDefault();openBookPick();}return;}
 const items=bookPickItems(),at=items.findIndex(li=>li.getAttribute('aria-selected')==='true');
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();bookPickMark(items[Math.min(items.length-1,Math.max(0,at+(e.key==='ArrowDown'?1:-1)))]);}
 else if(e.key==='Enter'||e.key===' '){e.preventDefault();if(items[at])chooseBook(items[at].dataset.id);else closeBookPick();}
 else if(e.key==='Escape'||e.key==='Tab')closeBookPick();
};
// 목록은 <label> 안에 있어, 누르면 라벨이 숨긴 칸을 누르지 않게 막습니다.
$('#bookPickList').onclick=e=>{e.preventDefault();const li=e.target.closest('li[data-id]');if(li)chooseBook(li.dataset.id);};
$('#bookPickList').onmousemove=e=>{const li=e.target.closest('li[data-id]');if(li&&li.getAttribute('aria-selected')!=='true')bookPickMark(li);};
// 오른쪽 마우스: 목록의 족보, 또는 닫힌 칸의 지금 족보.
let bookMenuFor=null;
function openBookMenu(e,id){
 e.preventDefault();
 if(!id)return;
 bookMenuFor=Number(id);
 const menu=$('#bookMenu');
 menu.hidden=false;
 menu.style.left=Math.min(e.clientX,innerWidth-menu.offsetWidth-8)+'px';
 menu.style.top=Math.min(e.clientY,innerHeight-menu.offsetHeight-8)+'px';
 $('#bookMenuDelete').focus();
}
function closeBookMenu(){$('#bookMenu').hidden=true;bookMenuFor=null;}
$('#bookPickList').oncontextmenu=e=>{const li=e.target.closest('li[data-id]');if(!li)return e.preventDefault();bookPickMark(li);openBookMenu(e,li.dataset.id);};
$('#bookPick').oncontextmenu=e=>{closeBookPick();openBookMenu(e,$('#bookSelect').value);};
$('#bookMenuDelete').onclick=run(async()=>{const id=bookMenuFor;closeBookMenu();closeBookPick();await deleteBook(id);});
$('#bookMenu').onkeydown=e=>{if(e.key==='Escape'){closeBookMenu();$('#bookPick').focus();}};
document.addEventListener('mousedown',e=>{
 if(!$('#bookMenu').hidden&&!e.target.closest('#bookMenu'))closeBookMenu();
 if(!$('#bookPickList').hidden&&!e.target.closest('.book-pick')&&!e.target.closest('#bookMenu'))closeBookPick();
},true);
addEventListener('blur',()=>{closeBookMenu();closeBookPick();});
// 족보 지우기: 지우기 직전의 족보는 서버가 백업으로 남겨, 족보 불러오기에서 되살릴 수 있습니다
// (사진과 족보 이미지는 백업에 들어가지 않음). 가족에게 공유한 족보는 공유본을 먼저 내립니다.
async function deleteBook(id,button){
 const b=bookList.find(x=>x.id===Number(id));
 if(!b)return;
 const shared=(await api(`/books/${b.id}/share`)).shared;
 const lines=[`'${sideScriptText(b.title)}' 족보를 지웁니다.`,
  `인물 ${(b.people||0).toLocaleString()}명과 관계·기록·사진·족보 이미지가 모두 지워집니다.`];
 if(shared)lines.push('가족에게 보낸 공유 링크도 더 열리지 않습니다.');
 lines.push('지우기 전에 백업을 남겨, 인물·관계·기록은 족보 불러오기의 백업에서 되살릴 수 있습니다. 사진과 족보 이미지는 되살릴 수 없습니다.');
 if(!await ask(lines.join('\n'),'지우기'))return;
 const task=()=>api('/books/'+b.id,'DELETE');
 await (button?busy(button,'지우는 중…',()=>drawing(task,'족보를 지우는 중입니다.',b.people||0)):drawing(task,'족보를 지우는 중입니다.',b.people||0));
 localStorage.removeItem('jocbo.loose.hidden.'+b.id);
 if(book&&book.id===b.id){
  styleDirty.clear();
  const next=bookList.find(x=>x.id!==b.id);
  await loadBooks(next?next.id:undefined);
 }else{
  bookList=await api('/books');paintBookOptions();paintPlan();
 }
 message(`'${sideScriptText(b.title)}' 삭제 완료 · 백업은 [불러오기]에 있음`);
}
$('#deleteBook').onclick=run(async()=>{if(book)await deleteBook(book.id,$('#deleteBook'));});
// 선택한 족보 정보: 평소에는 읽기만 하고, [수정]을 눌러야 칸을 고칠 수 있으며 그때만 저장·취소·
// 지우기가 나옵니다(2026-12-13 사장님: 지우기 단추가 늘 보이면 실수로 누를 수 있음).
function setBookInfoEditing(on){
 const form=$('#bookInfoForm');
 form.classList.toggle('editing',on);
 for(const el of form.querySelectorAll('input,textarea'))if(el.name!=='volume')el.readOnly=!on;
 $('#bookInfoEdit').hidden=on;
 for(const el of form.querySelectorAll('[data-book-edit]'))el.hidden=!on;
}
setBookInfoEditing(false);
$('#bookInfoEdit').onclick=()=>{setBookInfoEditing(true);$('#bookInfoForm').elements.title.focus();};
$('#bookInfoCancel').onclick=()=>{
 if(book){for(const name of ['volume','page','page_breaks','description'])$('#bookInfoForm').elements[name].value=book[name]||'';paintBookFields();}
 setBookInfoEditing(false);
};
async function loadBooks(selected){bookList=await api('/books');paintScriptToggle();paintBookOptions();if(selected)$('#bookSelect').value=selected;await openBook();}
function openBook(){return refresh('족보를 여는 중입니다.');}
function refresh(text='족보를 다시 불러오는 중입니다.'){bookPickLabel();const at=bookList.find(b=>String(b.id)===$('#bookSelect').value);return drawing(fetchBook,text,Math.max(at?.people||0,String(book?.id)===$('#bookSelect').value?book.persons.length:0));}
// 한글/漢字 changes only how the names read: the book already in hand is drawn
// again, not fetched again — fetching 23,519 people anew took seconds of its own.
function repaintScript(){
 paintBookOptions();
 if(book){$('#bookTitle').textContent=headScriptText(book.title);$('#shareBook').textContent=sideScriptText(book.title);paintBookFields();}
 paintReadings();paintBookFacts();
 // 족보책은 화면과 단추를 그대로 두고 장만 갈아 끼웁니다(2026-12-17 사장님: 한자↔한글을 누를 때마다 단추가 깜박임).
 // 아주 큰 족보만 전처럼 새로 그립니다. 검색어가 있으면 갈아 끼운 뒤 찾은 사람을 다시 표시합니다.
 if(bookCanSwap()&&book.persons.length<=3000){
  clearTimeout(styleLayoutTimer);styleLayoutTimer=0;
  bookLetGo();getSelection()?.removeAllRanges();dropCaret();
  renderRelations();
  return relayoutBook().then(()=>{if(view==='book'&&$('#search').value.trim())findInDrawing();});
 }
 render();renderRelations();
}
async function fetchBook(){setBookInfoEditing(false);const bid=$('#bookSelect').value,same=!!book&&String(book.id)===bid;
 // 새 족보 만들기·불러오기로 다른 족보가 열릴 때. 같은 족보를 다시 읽을 때는 저장하지 않은 편집을 그대로 이어 갑니다.
 if(!same)await leaveEdits(true);
 const kept=same?unsavedStyles():[],turned=same?siblingHomes():[];
 book=bid?await api('/books/'+bid):null;keepSavedStyles();
 if(book)await moveOldSpouseOut().catch(()=>{});
 for(const person of book?.persons||[]){const one=kept.find(([id])=>id===person.id);if(one){person.book_style=one[1];styleDirty.add(person.id);}}
 for(const {home,orders} of turned)for(const person of book?.persons||[])if(person.id in orders){home.set(person.id,person.sibling_order||0);person.sibling_order=orders[person.id];}
 if(book){normalizeBookGenerations();warmSearch();rareFontsFor(bookText(book));}$('#bookTitle').textContent=book?headScriptText(book.title):'족보 없음';$('#relationsPanel').hidden=!book;$('#print').disabled=!book;$('#printTree').disabled=!book;$('#newPerson').disabled=!book;$('#bookInfoForm').hidden=!book;if(book){for(const name of ['volume','page','page_breaks','description'])$('#bookInfoForm').elements[name].value=book[name]||'';paintBookFields();}paintReadings();paintBookFacts();render();renderRelations();Promise.allSettled([paintShare(),paintPlan()]).then(()=>$('#workspace').classList.remove('side-wait'));}
$('#authForm').onsubmit=run(async e=>{e.preventDefault();await api('/login','POST',formData(e.target));await enter();});
$('#register').onclick=run(async()=>{if(!$('#authForm').reportValidity())return;const r=await api('/register','POST',formData($('#authForm')));message(r.message);});
$('#logout').onclick=run(async()=>{if(!await leaveEdits())return;await api('/logout','POST');location.reload();});
$('#bookForm').onsubmit=run(async e=>{e.preventDefault();const r=await api('/books','POST',bookFormValues(e.target));e.target.reset();e.target.elements.volume.value='1';paintNewBookFields();$('#bookDialog').close();await loadBooks(r.id);message('새 족보 생성 완료');});
$('#bookInfoForm').oninput=paintReadings;
// 웹 공유: 가족이 링크로 가계도를 봅니다. 고친 내용은 서버가 알아서 올립니다.
let shareTimer=null;
// 앱에서 정한 보기 설정을 공유에 함께 올립니다. 공유 화면은 열 때마다 이 값으로 시작해 앱과 같게 보입니다
// (2026-12-24 사장님: 앱에서 설정한 값은 웹 공유도 동일하게). 이 족보 것만 골라 보냅니다.
const SHARE_PREF_KEYS=['jocbo.tree','jocbo.treeSizes','jocbo.treeAlign','jocbo.zoom.tree','jocbo.zoom.book','jocbo.noteBreaks','jocbo.peopleSort','jocbo.pageSize','jocbo.script','jocbo.headScript','jocbo.sideScript','jocbo.dialogScript'];
function sharePrefs(bid){
 const prefs={};
 try{
  for(const key of SHARE_PREF_KEYS){const value=localStorage.getItem(key);if(value!==null)prefs[key]=value;}
  if(newLooks[bid])prefs['jocbo.newLooks']=JSON.stringify({[bid]:newLooks[bid]});
  const steps=Object.fromEntries(Object.entries(textSteps).filter(([key])=>key.split(':')[0]===String(bid)));
  if(Object.keys(steps).length)prefs['jocbo.textSteps']=JSON.stringify(steps);
 }catch{}
 return JSON.stringify(prefs);
}
let sharePrefsSent={book:null,prefs:null,busy:false};
// 공유 중인 족보를 보는 동안 몇 초마다 설정이 바뀌었는지 보고, 바뀌었으면 올립니다(움직임이 멈춘 뒤 한 번).
async function syncSharePrefs(){
 const bid=book?.id;
 if(!bid||sharePrefsSent.busy||sharePrefsSent.book!==bid||sharePrefsSent.prefs===null)return;
 const prefs=sharePrefs(bid);
 // 확대·축소만 바뀐 것으로는 올리지 않습니다. 족보 전체를 다시 올리므로 큰 족보에서 오래 걸렸습니다.
 // 확대 값은 다른 설정이나 내용이 바뀌어 올라갈 때 함께 실립니다.
 if(prefs===sharePrefsSent.prefs||withoutZoom(prefs)===withoutZoom(sharePrefsSent.prefs))return;
 sharePrefsSent.busy=true;
 try{await api(`/books/${bid}/share`,'PATCH',{view_prefs:prefs});if(sharePrefsSent.book===bid)sharePrefsSent.prefs=prefs;}catch{}
 finally{sharePrefsSent.busy=false;}
}
function withoutZoom(prefs){try{const o=JSON.parse(prefs);delete o['jocbo.zoom.tree'];delete o['jocbo.zoom.book'];return JSON.stringify(o);}catch{return prefs;}}
setInterval(syncSharePrefs,4000);
function shareTime(seconds){if(!seconds)return '';const d=new Date(seconds*1000);return `${d.getMonth()+1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
async function paintShare(){
 clearTimeout(shareTimer);
 const panel=$('#sharePanel'),body=$('#shareBody');panel.hidden=!book;if(!book)return;
 const bid=book.id;let state;
 // 웹 공유는 족보 선택보다 위에 있으므로, 어느 족보를 공유하는지 제목 옆에 적습니다.
 $('#shareBook').textContent=sideScriptText(book.title);
 try{state=await api(`/books/${bid}/share`);}
 catch(err){
  if(!book||book.id!==bid)return;
  // 업데이트 등으로 잠깐 연결이 끊긴 것이면 보이던 화면을 그대로 두고 다시 묻습니다.
  if(err instanceof TypeError){
   if(body.dataset.book!==String(bid)){body.dataset.book='';body.innerHTML='<p class="muted">공유 상태를 확인하는 중…</p>';}
   shareTimer=setTimeout(paintShare,3000);
  }else{body.dataset.book='';body.innerHTML=`<p class="muted">${esc(err.message)}</p>`;}
  return;
 }
 if(!book||book.id!==bid)return;
 body.dataset.book=String(bid);
 // 공유 중이면 올라간 보기 설정을 기억해 두고, 앱 값과 다르면 곧 올립니다.
 sharePrefsSent=state.shared?{book:bid,prefs:state.view_prefs||'',busy:sharePrefsSent.busy}:{book:null,prefs:null,busy:sharePrefsSent.busy};
 if(state.shared)syncSharePrefs();
 if(!state.shared){
  body.innerHTML='<p class="muted">링크로 가족과 가계도 공유</p><button type="button" id="shareStart">공유 시작</button>';
  $('#shareStart').onclick=run(async()=>{if(!await leaveSiblings(false,'저장하지 않은 형제 순서가 있습니다. 저장하고 계속할까요?'))return;await busy($('#shareStart'),'올리는 중…',()=>api(`/books/${bid}/share`,'POST'));await paintShare();message('웹 공유 시작 · 링크 복사 후 가족에게 전달');});
  return;
 }
 const status=state.error?`<p class="share-status error">올리지 못함 · 잠시 뒤 다시 시도<br>${esc(state.error)}</p>`
  :state.pending?'<p class="share-status">올리는 중…</p>'
  :`<p class="share-status">자동 반영 · ${esc(shareTime(state.synced_at))}</p>`;
 body.innerHTML=`<label>링크<input id="shareLink" readonly value="${esc(state.link)}"></label>`
  +'<div class="share-actions"><button type="button" id="shareCopy">링크 복사</button><button type="button" id="shareOpen" class="secondary">열어 보기</button></div>'+status
  // 설정은 [공유 설정] 창에서 한꺼번에 정하고, 칸에는 지금 상태만 두 줄로 적습니다. 설정이 늘어도 칸이 길어지지 않습니다
  // (2026-12-24 사장님: 줄이 아래로 쌓이는 구조 싫음). 켬(출력·표시)은 파랑, 끔(출력금지·미표시)은 빨강.
  +`<div class="share-summary"><span>${shareSummary(state)}</span><button type="button" id="shareSettings" class="share-edit">공유 설정</button></div>`
  +'<button type="button" id="shareStop" class="danger share-stop">공유 끝내기</button>';
 $('#shareSettings').onclick=()=>openShareDialog(bid,state);
 $('#shareLink').onclick=e=>e.target.select();
 // [링크 복사]를 누르면 지금 보기 설정을 바로 올려, 받은 사람이 처음 열 때 이 값으로 보게 합니다.
 $('#shareCopy').onclick=run(async()=>{syncSharePrefs();try{await navigator.clipboard.writeText(state.link);}catch{$('#shareLink').select();document.execCommand('copy');}message('공유 링크 복사됨');});
 $('#shareOpen').onclick=()=>window.open(state.link,'_blank');
 $('#shareStop').onclick=run(async()=>{if(!await ask('웹 공유 끝내기\n\n공유 사본 삭제 · 보낸 링크 더 열리지 않음','공유 끝내기'))return;await busy($('#shareStop'),'끝내는 중…',()=>api(`/books/${bid}/share`,'DELETE'));await paintShare();message('웹 공유 끝남');});
 // 올리는 중이거나 실패했으면 곧 다시, 아니면 가끔 상태를 새로 봅니다.
 shareTimer=setTimeout(()=>{if(!$('#sharePanel').contains(document.activeElement))paintShare();},state.pending?2000:state.error?5000:30000);
}
// [공유 설정] 창: 인쇄·생년월일·관리자 연락처를 한 창에서 정하고 [저장]할 때 한꺼번에 올립니다.
const SHARE_WORDS={print:['공유 화면의 인쇄ㆍPDF','출력','출력금지'],birth:['살아 계신 분 생년월일','표시','미표시'],contact:['관리자 연락처','표시','미표시']};
const shareWord=(what,on)=>`<b class="${on?'share-on':'share-off'}">${SHARE_WORDS[what][on?1:2]}</b>`;
function shareSummary(state){
 return `인쇄 ${shareWord('print',!state.print_locked)} · 연락처 ${shareWord('contact',state.contact_on)}<br>생년월일 ${shareWord('birth',!state.living_hidden)}`;
}
let shareDraft=null;
function paintShareDialog(){
 for(const what of ['print','birth','contact']){
  const on=shareDraft[what];
  $(`#share${what[0].toUpperCase()+what.slice(1)}Label`).innerHTML=`${SHARE_WORDS[what][0]} ${shareWord(what,on)}`;
  $(`[data-share-switch="${what}"]`).setAttribute('aria-checked',String(on));
 }
 // 연락처를 끄면 세 칸은 흐리게 두고 쓰지 못하게 합니다(칸은 늘 그 자리에 있음).
 for(const id of ['contactName','contactPhone','contactEmail'])$('#'+id).disabled=!shareDraft.contact;
 if(!shareDraft.contact)clearShareErrors();
}
function clearShareErrors(){
 $('#shareDialog').querySelectorAll('.share-contact-fields input').forEach(input=>{input.classList.remove('invalid');const note=input.nextElementSibling;note.hidden=true;note.textContent='';});
}
function shareFieldError(id,text){const input=$('#'+id),note=input.nextElementSibling;input.classList.add('invalid');note.textContent=text;note.hidden=false;}
// 이름: 한글·한자·영문·띄어쓰기·가운데점, 30자까지(자음·모음만 있는 글자, 숫자, 특수문자는 안 됨).
const NAME_OK=/^[가-힣\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaffA-Za-z ·]+$/;
// 연락처: 숫자만 9~11자리(하이픈 없이, 사장님), 우리나라 국번(01x·02·031~064·070·050·080)으로 시작.
function phoneProblem(text){
 return !/^\d{9,11}$/.test(text)||!/^(01[016789]|02|0[3-6][1-5]|070|050|080)/.test(text);
}
const EMAIL_OK=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$/;
let shareDialogBook=null;
async function openShareDialog(bid,state){
 shareDialogBook=bid;
 shareDraft={print:!state.print_locked,birth:!state.living_hidden,contact:!!state.contact_on};
 $('#contactName').value=state.contact_name||'';
 $('#contactPhone').value=(state.contact_phone||'').replace(/\D/g,'');
 $('#contactEmail').value=state.contact_email||'';
 clearShareErrors();
 paintShareDialog();
 $('#shareDialog').showModal();
 setTimeout(()=>$('#shareDialogSave').focus(),0);
 // 이메일 칸이 비었으면 로그인 이메일을 넣어 둡니다.
 if(!state.contact_email){try{const me=await api('/me');if(!$('#contactEmail').value&&EMAIL_OK.test(me.email||''))$('#contactEmail').value=me.email;}catch{}}
}
$('#shareDialog').querySelectorAll('[data-share-switch]').forEach(button=>button.onclick=()=>{
 const what=button.dataset.shareSwitch;
 shareDraft[what]=!shareDraft[what];
 paintShareDialog();
 if(what==='contact'&&shareDraft.contact)$('#contactName').focus();
});
$('#shareDialog').querySelectorAll('.share-contact-fields input').forEach(input=>input.addEventListener('input',()=>{input.classList.remove('invalid');input.nextElementSibling.hidden=true;}));
// 연락처 칸에는 숫자만 들어가게 합니다(하이픈·띄어쓰기는 적는 대로 지움).
$('#contactPhone').addEventListener('input',e=>{const kept=e.target.value.replace(/\D/g,'');if(kept!==e.target.value)e.target.value=kept;});
const closeShareDialog=()=>$('#shareDialog').close();
$('#closeShareDialog').onclick=closeShareDialog;
$('#shareDialogCancel').onclick=closeShareDialog;
$('#shareForm').onsubmit=run(async e=>{
 e.preventDefault();
 clearShareErrors();
 const name=$('#contactName').value.trim(),phone=$('#contactPhone').value.trim(),email=$('#contactEmail').value.trim();
 // 연락처를 켰을 때만 확인합니다. 꺼 두면 적어 둔 값은 그대로 남깁니다.
 if(shareDraft.contact){
  let bad=null;
  const fail=(id,text)=>{shareFieldError(id,text);bad=bad||id;};
  if(!name&&!phone&&!email)fail('contactName','이름·연락처·이메일 중 하나 이상 입력');
  if(name&&(!NAME_OK.test(name)||name.length>30))fail('contactName','이름 형식 오류 · 예: 김철수');
  if(phone&&phoneProblem(phone))fail('contactPhone','연락처 형식 오류 · 숫자만 · 예: 01012345678');
  if(email&&!EMAIL_OK.test(email))fail('contactEmail','이메일 형식 오류 · 예: family@example.com');
  if(bad){$('#'+bad).focus();return;}
 }
 await busy($('#shareDialogSave'),'저장 중…',()=>api(`/books/${shareDialogBook}/share`,'PATCH',{
  print_locked:!shareDraft.print,living_hidden:!shareDraft.birth,contact_on:shareDraft.contact,
  contact_name:name,contact_phone:phone,contact_email:email}));
 closeShareDialog();
 await paintShare();
 hint('공유 설정 저장 · 공유 화면에 곧 반영');
});
$('#bookInfoForm').onsubmit=run(async e=>{e.preventDefault();if(!e.target.classList.contains('editing'))return;await busy(e.target.querySelector('button'),'저장 중…',()=>api('/books/'+book.id,'PUT',bookFormValues(e.target)));await loadBooks(book.id);message('족보 기본정보 저장 완료');});
$('#bookSelect').onchange=run(openBook);
// 인물이 1만 명 아래인 족보는 입력이 멈추면 찾고, 그보다 큰 족보는 Enter나 [검색]을 눌러야 찾습니다
// (2026-12-12 고객 의견: 큰 족보에서 글자마다 찾으면 버벅임). 칸을 비우면 어느 족보든 바로 전체로.
const SEARCH_AS_TYPED=10000;
function searchAsTyped(){return !book||book.persons.length<SEARCH_AS_TYPED;}
$('#search').oninput=()=>{
 foundStayPage=false;
 clearTimeout(searchTimer);
 if(searchAsTyped()||!$('#search').value.trim()){searchTimer=setTimeout(searchChanged,250);return;}
 searchTimer=setTimeout(()=>{
  const q=$('#search').value.toLowerCase().trim();
  if(q)paintSearchNotice(q,book.persons.filter(p=>searchMatches(p,q,searchNamesOnly())),true);
 },250);
};
$('#searchGo').onclick=()=>{clearTimeout(searchTimer);searchNow(1);};
// 가계도·족보책에서 같은 검색어로 Enter·[검색]을 다시 누르면 찾은 사람 중 다음 사람에게 가고,
// 마지막 다음에는 첫 사람으로 돌아갑니다. Shift+Enter는 앞사람에게(2026-12-12 사장님: 김조처럼 찾은 사람이 많을 때, 이전도 두기로).
let searchStep={q:'',book:null,at:0};
function searchNow(step=1){
 foundStayPage=false;
 const q=$('#search').value.toLowerCase().trim();
 if(book&&q&&(view==='tree'||view==='book')&&$('#view .zoom-scroll')&&searchStep.q===q&&searchStep.book===book.id&&searchStep.count)
  searchStep.at=((searchStep.at+step)%searchStep.count+searchStep.count)%searchStep.count;
 else searchStep={q,book:book?.id??null,at:0,count:0};
 searchStep.dir=step<0?-1:1;
 return searchAsTyped()?searchChanged():drawing(searchChanged,'찾는 중입니다.');
}
// Enter looks at once. The cursor stays in the box, at the end of what was typed,
// so the next name is typed straight after Backspace; leaving the box selects the
// words found.
$('#search').addEventListener('keydown',event=>{
 if(event.key!=='Enter'||event.isComposing)return;
 event.preventDefault();
 // 인물 목록에서 보이는 검색 결과와 같은 검색어로 Enter를 다시 누르면 다음 쪽으로 넘깁니다. 마지막
 // 쪽 다음은 1쪽, Shift+Enter는 앞쪽으로(2026-12-13 사장님: 김*을 7,709명을 50명씩 Enter로 넘겨 보기).
 const q=$('#search').value.trim(),pager=view==='people'&&q?document.querySelector('#view .pager'):null;
 if(pager&&pager.dataset.q===q){
  const buttons=[...pager.querySelectorAll('.pager-pages [data-page]')];
  const step=buttons[event.shiftKey?0:buttons.length-1];
  const wrap=event.shiftKey?buttons[buttons.length-2]:buttons.find(b=>b.dataset.page==='1');
  const go=step&&!step.disabled?step:wrap&&!wrap.disabled?wrap:null;
  if(go){go.click();return;}
 }
 clearTimeout(searchTimer);
 searchNow(event.shiftKey?-1:1);
});
// A press inside the drawing is the reader's own sweep or drag: the words found
// are not selected over it.
let pressedInDrawing=false;
document.addEventListener('pointerdown',event=>{pressedInDrawing=!!event.target.closest?.('.zoom-scroll');},true);
$('#search').addEventListener('focus',()=>{pressedInDrawing=false;});
$('#search').addEventListener('blur',()=>{
 const waiting=searchHitWaiting;
 if(waiting?.isConnected&&!pressedInDrawing)setTimeout(()=>{if(document.activeElement!==$('#search'))paintSearchHit(waiting);},0);
});
// Chrome fills the saved sign-in e-mail into the search box whatever autocomplete
// says, and then the list shows nobody. It leaves a read-only box alone, so the box
// is read-only until it is taken hold of, and again once it is left empty.
for(const type of ['pointerdown','focus'])$('#search').addEventListener(type,()=>$('#search').removeAttribute('readonly'));
$('#search').addEventListener('blur',()=>{if(!$('#search').value)$('#search').setAttribute('readonly','');});
// [가계도 보기]로 가계도에 가기 전 인물 목록의 높이. 가계도에서 [인물 목록]을 누르면 한 번 되돌리고 비웁니다.
let looseReturnY=null;
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=run(async()=>{
 if(b.dataset.view!==view&&!await leaveEdits())return;
 // 후손 보기·관계 인물 보기 중 탭을 누를 때(2026-12-25 사장님): 가계도 탭을 다시 누르면 그대로 두고 푸는 방법을 알리고,
 // 다른 탭으로 가면 풀어 다시 가계도로 오면 전체가 보이게 합니다. 둘 다 잠깐 뜨는 안내로 알립니다.
 const focusName=treeFocusIds()?treeFocusName():'';
 let note='';
 if(focusName&&b.dataset.view==='tree'&&view==='tree')note=`[전체 가계도 보기]를 누르면 ${focusName} 해제`;
 else if(focusName&&b.dataset.view!=='tree'){treeFocus=null;note=`${focusName} 해제`;}
 if(b.dataset.view!==view)foundStayPage=true;view=b.dataset.view;await drawing(render);
 if(view==='people'&&looseReturnY!==null){const y=looseReturnY;looseReturnY=null;requestAnimationFrame(()=>scrollTo(0,y));}
 else if(view!=='tree')looseReturnY=null;
 // 탭을 막 바꾼 때는 화면이 아직 다 서지 않아, 보이는 화면 맨 아래 가운데에 띄웁니다.
 if(note){const r=$('#view').getBoundingClientRect();hint(note,{getBoundingClientRect:()=>({left:r.left,right:r.right,bottom:Infinity})});}
}));
function personName(id){return book.persons.find(p=>p.id===id)?.korean_name||'';}
// Looked up once per book, not by running down the whole list for each relation.
let personIndex={persons:null,byId:new Map()};
function personById(id){
 if(personIndex.persons!==book.persons)personIndex={persons:book.persons,byId:new Map(book.persons.map(p=>[p.id,p]))};
 return personIndex.byId.get(id);
}
function relationName(id){const p=personById(id);return p?bothNames(p,headScriptMode):'';}
function hanjaNumber(value){const n=Number(value);if(!Number.isInteger(n)||n<0||n>99)return String(value||'');const digits='零一二三四五六七八九';if(n<10)return digits[n];if(n===10)return '十';const tens=n>19?digits[Math.floor(n/10)]+'十':'十';return tens+(n%10?digits[n%10]:'');}
// A child stands a generation below its parent, and husband and wife in one:
// someone who married in, entered at 1, takes the generation of the one married.
function normalizeBookGenerations(){const byId=new Map(book.persons.map(p=>[p.id,p])),parents=book.relations.filter(r=>r.kind==='parent'),spouses=book.relations.filter(r=>r.kind==='spouse');for(let pass=0;pass<Math.min(book.persons.length,1000);pass++){let changed=false;for(const r of parents){const parent=byId.get(r.source_id),child=byId.get(r.target_id);if(parent&&child&&child.generation<parent.generation+1){child.generation=parent.generation+1;changed=true;}}for(const r of spouses){const one=byId.get(r.source_id),other=byId.get(r.target_id);if(one&&other&&one.generation!==other.generation){one.generation=other.generation=Math.max(one.generation,other.generation);changed=true;}}if(!changed)break;}}
// 인물 목록의 둘째 줄: 인물 수와 정렬. 가계도의 표시 항목 줄, 족보책의 편집 줄과 같은 자리·높이라
// 세 보기를 오갈 때 아래 내용이 같은 높이에서 시작합니다(2026-12-24 사장님: 인물 수와 정렬조건을 넣자).
const PEOPLE_SORTS=[['book','족보 순서'],['name','이름순'],['birth','출생일순'],['recent','최근 등록순']];
let peopleSort='book';
try{const saved=localStorage.getItem('jocbo.peopleSort');if(PEOPLE_SORTS.some(([key])=>key===saved))peopleSort=saved;}catch{}
function peopleSorted(people){
 const ordered=inBookOrder(people);
 if(peopleSort==='book')return ordered;
 const rank=new Map(ordered.map((p,i)=>[p.id,i])),tie=(a,b)=>rank.get(a.id)-rank.get(b.id);
 if(peopleSort==='recent')return ordered.sort((a,b)=>b.id-a.id);
 if(peopleSort==='name'){
  const name=p=>(p.korean_name||p.hanja_name||'').trim();
  return ordered.sort((a,b)=>(!name(a))-(!name(b))||name(a).localeCompare(name(b),'ko')||tie(a,b));
 }
 // 출생일순: 날짜가 없는 사람은 맨 뒤에(족보 순서대로).
 const born=p=>(p.birth_date||'').trim();
 return ordered.sort((a,b)=>(!born(a))-(!born(b))||(born(a)<born(b)?-1:born(a)>born(b)?1:0)||tie(a,b));
}
// found: 검색으로 찾은 수(검색하지 않았으면 -1).
function placePeopleTools(found){
 const bar=$('.view-bar');
 if(!bar)return;
 let form=bar.querySelector(':scope > #peopleTools');
 if(!form){
  form=document.createElement('form');
  form.id='peopleTools';form.className='tree-options';
  form.onsubmit=event=>event.preventDefault();
  // 보기: 전체·관계선 인물·관계선 없는 인물 중 하나, 구분선 뒤에 정렬(2026-12-24 사장님).
  form.innerHTML='<strong></strong><span class="people-sort people-show" role="group" aria-label="보기"><b>보기</b>'
   +PEOPLE_SHOWS.map(([key,label])=>`<button type="button" data-show="${key}">${label}</button>`).join('')+'</span>'
   +'<span class="people-sort" role="group" aria-label="정렬"><b>정렬</b>'
   +PEOPLE_SORTS.map(([key,label])=>`<button type="button" data-sort="${key}">${label}</button>`).join('')+'</span>'
   // 휴대폰 공유 화면은 단추 넷 대신 고르는 칸 하나(2026-12-24 사장님: 휴대폰은 기본 보기 기능만).
   +'<select class="people-sort-pick people-show-pick" aria-label="보기">'+PEOPLE_SHOWS.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')+'</select>'
   +'<select class="people-sort-pick" aria-label="정렬">'+PEOPLE_SORTS.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')+'</select>';
  form.querySelectorAll('[data-sort]').forEach(button=>button.onclick=()=>{
   if(peopleSort===button.dataset.sort)return;
   peopleSort=button.dataset.sort;
   try{localStorage.setItem('jocbo.peopleSort',peopleSort);}catch{}
   render();
  });
  form.querySelectorAll('[data-show]').forEach(button=>button.onclick=()=>{if(peopleShow===button.dataset.show)return;peopleShow=button.dataset.show;render();});
  form.querySelector('.people-show-pick').onchange=event=>{peopleShow=event.target.value;render();};
  form.querySelector('.people-sort-pick:not(.people-show-pick)').onchange=event=>{
   peopleSort=event.target.value;
   try{localStorage.setItem('jocbo.peopleSort',peopleSort);}catch{}
   render();
  };
  bar.append(form);
 }
 const [scopeName,scopeCount]=peopleScope(),total=scopeCount.toLocaleString('ko-KR');
 form.querySelector('strong').textContent=found<0?`${scopeName==='전체'?'인물':scopeName} ${total}명`:`찾은 인물 ${found.toLocaleString('ko-KR')}명 / ${scopeName} ${total}명`;
 form.querySelectorAll('[data-sort]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.sort===peopleSort)));
 form.querySelector('.people-sort-pick:not(.people-show-pick)').value=peopleSort;
 form.querySelector('.people-show-pick').value=peopleShow;
 form.querySelectorAll('[data-show]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.show===peopleShow)));
}
const PEOPLE_SHOWS=[['all','전체'],['linked','관계선 인물'],['loose','관계선 없는 인물']];
let peopleShow='all';
// [보기]로 고른 무리와 그 인원(검색 개수의 기준). 가계도·족보책은 늘 전체(2026-12-24 사장님).
function peopleScope(){
 if(view!=='people'||peopleShow==='all')return ['전체',book.persons.length];
 const n=looseIds().size;
 return peopleShow==='loose'?['관계선 없는 인물',n]:['관계선 인물',book.persons.length-n];
}
function looseIds(){return new Set(loosePeople().map(item=>item.person.id));}
// 인물 목록·가계도를 보는 동안 족보책 첫 장들의 글꼴 조각을 미리 받아 둡니다. 받지 않으면 족보책 탭을
// 처음 누를 때 책이 나온 뒤 조각이 와서 첫 장 옆 글씨(始祖 首露王)가 4px 움직였습니다(2026-12-24).
let bookFontsWarmed=null;
function warmBookFonts(){
 if(!book||bookFontsWarmed===book)return;
 bookFontsWarmed=book;
 const kept=book;
 setTimeout(()=>{
  if(book!==kept)return;
  const people=inBookOrder(book.persons).slice(0,300);
  bookFontsLoad(people.map(p=>[p.korean_name,p.hanja_name,p.bon_gwan,p.note,p.birth_date,p.death_date].join('')).join('')+'子女配生卒墓').catch(()=>{});
 },600);
}
// 족보책 편집 줄은 탭을 누른 그때 바로 그리거나 감춥니다. 0.06초 뒤에 하면 책이 먼저 나온 뒤 줄이 끼어들어 책이 밀렸고,
// 다른 탭으로 갈 때는 줄이 잠깐 남았다 사라졌습니다(2026-12-24).
function render(){paintBookEdit();if(view!=='book')warmBookFonts();if(view!=='tree'&&view!=='book')document.querySelector('.view-bar > #treeOptions')?.remove();if(view!=='people'||!book)document.querySelector('.view-bar > #peopleTools')?.remove();document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));$('#viewTools').replaceChildren();searchNotice.hidden=true;if(!book){$('#view').innerHTML='<p class="empty">족보 없음 — 왼쪽에서 새 족보 또는 예제 추가</p>';return;}
 // 자·호로도 찾는 화면(족보책, 기록/생애를 켠 가계도)에서만 자의 예시를 보입니다.
 $('#search').placeholder=searchNamesOnly()?'예: 김지대 또는 金之岱':'예: 김지대, 金之岱, 仁甫(자)';
 const q=$('#search').value.toLowerCase().trim();const loose=view==='people'&&peopleShow!=='all'?looseIds():null;const people=book.persons.filter(p=>(!loose||loose.has(p.id)===(peopleShow==='loose'))&&searchMatches(p,q,searchNamesOnly()));
 if(view==='tree'||view==='book'){
  // 가계도·족보책은 찾은 사람 중 지금 차례인 사람에게(Enter로 다음).
  const ordered=q?inBookOrder(people):[];
  if(searchStep.q!==q||searchStep.book!==book.id)searchStep={q,book:book.id,at:0,count:0};
  searchStep.count=ordered.length;if(searchStep.at>=ordered.length)searchStep.at=0;
  paintSearchNotice(q,ordered,false,searchStep.at);
  const person=q?ordered[searchStep.at]||null:null;
  if(view==='tree'){
   // 찾은 사람이 집안 보기 밖에 있으면 전체로 돌아갑니다.
   if(person&&treeFocusIds()&&!treeFocusIds().has(person.id))treeFocus=null;
   renderTree(treeShownPeople());markFound(person,'[data-tree-person]');if(!q)paintTreeFocus();return;}
  return renderBook(person);
 }
 paintSearchNotice(q,people);
 placePeopleTools(q?people.length:-1);
 // 검색해서 0명: 네이버처럼 검색어를 넣은 한 줄과 다시 찾는 방법(2026-12-24 사장님: 다른 사이트 디자인도 참조).
 if(!people.length&&loose&&!q){$('#view').innerHTML=`<p class="empty">${peopleShow==='loose'?'관계선 없는 인물 없음':'관계선 인물 없음'}</p>`;return;}
 if(!people.length){$('#view').innerHTML=q?`<div class="empty search-empty" role="status"><p><strong>'${esc($('#search').value.trim())}'</strong>에 대한 검색 결과가 없습니다.</p><ul><li>이름의 철자 확인</li><li>모르는 글자는 ?(한 글자)·*(여러 글자)로 바꿔 검색 (예: 김?웅, 김*)</li><li>한글 이름·한자 이름 모두 검색 가능 (예: 김지대, 金之岱)</li></ul></div>`:'<p class="empty">등록된 인물 없음</p>';return;}
 $('#view').innerHTML='<div class="cards"></div>';
 showInPages($('#view .cards'),peopleSorted(people),personCard,
  nodes=>nodesIn(nodes,'[data-person]').forEach(b=>b.onclick=()=>editPerson(Number(b.dataset.person))),'cards','명',peopleScope()[1],peopleScope()[0]);
}
// A search narrows the list. The tree and the book are drawings of the whole
// family, so they keep everyone and move to the person who was found instead.
// waiting: 큰 족보에서 입력만 하고 아직 Enter·[검색]을 누르지 않은 때. 찾은 인원 수는 그대로 보이고
// (세는 데 23,519명도 0.1초 안), 목록·그림은 누를 때 바뀐다고 덧붙입니다.
function paintSearchNotice(q,people,waiting,at=0){
 searchNotice.hidden=!q;
 // 검색하지 않을 때 가계도가 한 집안만 보이고 있으면 그 안내를 둡니다(paintTreeFocus).
 if(!q){paintTreeFocus();return;}
 searchNotice.innerHTML=(view==='people'||waiting
  ?`<span>검색 <strong>${esc($('#search').value.trim())}</strong> · ${peopleScope().join(' ').replace(/\d+$/,c=>Number(c).toLocaleString('ko-KR'))}명 중 <strong>${people.length.toLocaleString('ko-KR')}명</strong>`
   +(waiting?` · Enter 또는 [검색]을 누르면 ${view==='people'?'목록에 보입니다':'그 위치로 옮깁니다'}.`:'')+'</span>'
  :`<span>검색 <strong>${esc($('#search').value.trim())}</strong> · ${people.length?(people.length>1?`<strong>${(at+1).toLocaleString('ko-KR')} / ${people.length.toLocaleString('ko-KR')}</strong>번째 · `:'')+'<strong>'+esc(displayName(people[at]||people[0]).primary)+'</strong>'+((via=>via?` <small>(${esc(via.kind)} ${esc(via.hanja||via.korean)}${via.hanja&&via.korean?'('+esc(via.korean)+')':''}${withRo(via.korean||'')} 찾음)</small>`:'')(searchHitVia(people[at]||people[0],q)))+' 위치로 이동'+(people.length>1?' <small>· Enter 다음 · Shift+Enter 이전</small>':''):'결과 없음'}</span>`)
  // [전체 보기] 단추는 두지 않습니다(사장님 요청): 검색 칸을 비우면 바로 전체로 돌아갑니다.
  ;
}
// The tree and the book already drawn are not drawn again for a search: the
// one found is only brought into view and ringed. Drawing the whole book again
// at every letter typed kept the processor busy for as long as one typed.
function findInDrawing(){
 const q=$('#search').value.toLowerCase().trim();
 // 찾은 사람은 족보 순서(세대·집안 차례)로 하나씩 갑니다.
 const people=q?inBookOrder(book.persons.filter(p=>searchMatches(p,q,searchNamesOnly()))):[];
 if(searchStep.q!==q||searchStep.book!==book.id)searchStep={q,book:book.id,at:0,count:0};
 searchStep.count=people.length;
 if(searchStep.at>=people.length)searchStep.at=0;
 // 족보책을 아직 만드는 중이면, 실린 장이 아직 없는 사람은 건너뛰고 이미 만든 장에 있는 다음
 // 사람으로 갑니다(2026-12-13 사장님: Enter를 눌러도 그 자리에 머물러 있으면 안 됨).
 let skipped=0,none=false;
 if(view==='book'&&people.length&&$('.zoom-body .book-progress')&&!bookHas(people[searchStep.at])){
  // 다른 부분에 실려 화면에 없는 장도 만든 장입니다(bookStore).
  const isMade=bookHas;
  const n=people.length,dir=searchStep.dir||1;
  let found=-1;
  for(let k=0;k<n;k++){const i=((searchStep.at+dir*k)%n+n)%n;if(isMade(people[i])){found=i;skipped=k;break;}}
  if(found>=0)searchStep.at=found;else none=true;
 }
 paintSearchNotice(q,people,false,searchStep.at);
 if(skipped||none)searchNotice.insertAdjacentHTML('beforeend',`<small class="search-wait-note"> · ${none?'찾은 사람이 실린 장을 아직 만드는 중입니다. 만들어지면 바로 옮깁니다.':`아직 만들지 않은 장의 ${skipped.toLocaleString('ko-KR')}명은 건너뜀`}</small>`);
 const person=people[searchStep.at]||null;
 if(view==='tree'){
  if(person&&treeFocusIds()&&!treeFocusIds().has(person.id)){treeFocus=null;render();return;}
  markFound(person,'[data-tree-person]');return;}
 // A sheet still to be made rings its person when it is added.
 bookFound=person;
 bookFoundMarked=!person;
 if(!person||bookHas(person)){markFound(person,'[data-book-person]');bookFoundMarked=true;}
 else document.querySelectorAll('.found').forEach(node=>node.classList.remove('found'));
}
function searchChanged(){
 if(book&&(view==='tree'||view==='book')&&$('#view .zoom-scroll'))findInDrawing();
 else render();
 renderRelations();
}
// Looked for once the typing rests, not at every letter: a name in hangul is
// composed in several keystrokes, each of which would search the whole book.
let searchTimer=null;
// A long list is shown a page at a time (2026-12-12 고객 의견): 50, 100 or 200 to
// a page, the choice kept on this PC, with 이전 · page numbers · 다음 under it.
// A list drawn again (after an edit) stays on the page that was showing.
const PAGE_SIZES=[50,100,200];
const pageAt=new Map();
// 처음은 50명입니다(2026-12-13 사장님: 100명도 많음). 손님이 고른 수는 그대로 따릅니다.
function pageSize(){const n=Number(localStorage.getItem('jocbo.pageSize'));return PAGE_SIZES.includes(n)?n:50;}
function nodesIn(nodes,selector){return nodes.flatMap(node=>[...(node.matches(selector)?[node]:[]),...node.querySelectorAll(selector)]);}
function dropPager(list){if(list._pager){list._pager.remove();list._pager=null;}}
function showInPages(list,items,toHTML,bind,key,unit,total,scope='전체'){
 dropPager(list);
 const place=`${key}:${book?book.id:''}:${$('#search').value.trim()}`;
 const size=pageSize(),pages=Math.max(1,Math.ceil(items.length/size));
 const page=Math.min(pageAt.get(place)||1,pages);
 pageAt.set(place,page);
 const from=(page-1)*size,part=items.slice(from,from+size);
 list.innerHTML=part.map(toHTML).join('');
 bind([...list.children]);
 // 짧은 목록(검색 결과 5명 등)에도 쪽 줄을 둡니다: 숨기면 없어진 것으로 보입니다(사장님 지적).
 if(!items.length)return;
 const near=[...new Set([1,page-2,page-1,page,page+1,page+2,pages])].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);
 let numbers='',last=0;
 for(const n of near){
  if(n-last>1)numbers+='<span class="pager-gap" aria-hidden="true">…</span>';
  numbers+=n===page?`<button type="button" class="pager-now" aria-current="page" disabled>${n}</button>`:`<button type="button" class="secondary" data-page="${n}">${n}</button>`;
  last=n;
 }
 const pager=document.createElement('div');
 pager.className='pager';
 pager.dataset.q=$('#search').value.trim();
 // 검색으로 걸렀으면 몇이 찾아졌는지와 전체를 함께 적습니다(2026-12-12 사장님 요청).
 const n=v=>v.toLocaleString('ko-KR'),range=`${n(from+1)}–${n(from+part.length)}번째`;
 const count=total&&total!==items.length
  ?`검색 결과 <strong>${n(items.length)}${unit}</strong> (${scope} ${n(total)}${unit}) · ${range}`
  :`${scope} <strong>${n(items.length)}${unit}</strong> · ${range}`;
 pager.innerHTML=`<span class="pager-count">${count}</span>`
  +`<span class="pager-pages"><button type="button" class="secondary" data-page="${page-1}"${page===1?' disabled':''}>‹ 이전</button>${numbers}`
  +`<button type="button" class="secondary" data-page="${page+1}"${page===pages?' disabled':''}>다음 ›</button></span>`
  +`<label class="pager-size">한 쪽에<select aria-label="한 쪽에 보일 수">${PAGE_SIZES.map(n=>`<option value="${n}"${n===size?' selected':''}>${n}${unit}</option>`).join('')}</select></label>`;
 const again=()=>{
  showInPages(list,items,toHTML,bind,key,unit,total,scope);
  // The new page is read from its top.
  if(list.getBoundingClientRect().top<0)list.scrollIntoView({block:'start'});
 };
 pager.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{pageAt.set(place,Number(b.dataset.page));again();});
 pager.querySelector('select').onchange=e=>{
  // The first one on the page in view stays on the page shown.
  try{localStorage.setItem('jocbo.pageSize',e.target.value);}catch{}
  pageAt.set(place,Math.floor(from/Number(e.target.value))+1);
  again();
 };
 list.after(pager);
 list._pager=pager;
}
// The book view: the first sheets as soon as they are made, the rest added
// below while the reader reads, with a line under them saying so. A new drawing
// (another view, a switch turned) stops the one under way. Resolves once the
// first sheets show, so the redraw notice comes down then; bookReady resolves
// when the last sheet is in, for printing.
let bookRun=0,bookMadeRun=0,bookReady=Promise.resolve(),bookMadeCount=0,bookWork={done:0,total:0};
// A sheet on screen, head and foot with it, and the gap between two (ux.css);
// the height is read again off the first sheet shown, to the fraction of a pixel.
let bookSheetHeight=968;
const BOOK_SHEET_GAP=26;
// Whom the book is to ring, once that person's sheet is made; a search changes
// it while the book is still being made.
let bookFound=null,bookFoundMarked=true;
// 시집·장가온 사람은 족보책에 따로 칸이 없고 배우자 칸에 함께 적힙니다. 그런 사람을 찾으면
// 그 배우자 칸으로 갑니다(2026-12-12: 김조 검색의 卞金祚壻).
let bookHostOf=new Map();
function bookNodeOf(person){
 if(!person)return null;
 const own=document.querySelector(`[data-book-person="${person.id}"]`);
 if(own)return own;
 const host=bookHostOf.get(person.id);
 return host?document.querySelector(`[data-book-person="${host}"]`):null;
}
// 긴 족보책 나누기(2026-12-12): 브라우저는 약 3,355만 px보다 긴 화면을 그리지 못해, 30만 명
// 족보책(45,003장)은 33,800장 뒤가 보이지 않았습니다. 장을 1만 장(확대 300%에서도 한계 안)씩
// 한 부분으로 묶어 지금 부분만 화면에 둡니다. 따로 단추 줄은 두지 않고, 끝까지 내리면 다음 부분,
// 맨 위에서 더 올리면 앞 부분으로 이어지며, 검색한 사람이 다른 부분에 있으면 그 부분으로 바꿉니다.
const BOOK_PART=10000;
let bookPart=0;
// 화면에는 지금 부분의 장만 둡니다. 나머지 부분은 글로 들고 있다가 그 부분으로 넘어갈 때 넣습니다:
// 46,524장(요소 335만 개)을 모두 두었더니 장이 붙을 때마다 브라우저가 문서 전체를 다시 다뤄, 30만 명
// 족보책을 만드는 동안 스크롤·클릭·인쇄 창이 몇 초씩 늦었습니다(2026-12-13 사장님). 인쇄용 창(?printing)은
// 모든 장이 있어야 하므로 전처럼 다 둡니다.
const BOOK_ALL_IN_PAGE=new URLSearchParams(location.search).has('printing');
let bookStore={parts:new Map(),personPart:new Map(),total:0};
// 그 사람(시집·장가온 사람이면 배우자 칸)이 실린 장이 이미 만들어졌는지, 몇째 부분인지.
function bookPartOf(person){
 if(!person)return undefined;
 const own=bookStore.personPart.get(person.id);
 if(own!==undefined)return own;
 const host=bookHostOf.get(person.id);
 return host===undefined?undefined:bookStore.personPart.get(host);
}
function bookHas(person){return bookPartOf(person)!==undefined;}
// 장 아래 `n / 전체`: 다 만든 뒤 전체 장 수로 채웁니다. 부분을 새로 넣을 때도 채웁니다.
// 이어지는 쪽 번호(견하·견상, 2026-12-18 사장님: 인쇄된 족보의 `9권 660`). 여섯 세대마다 마지막 세대가 다음 장 첫 줄에
// 다시 나오므로, 그 사람의 이름 밑에 이어지는 쪽을 적습니다. 뒤쪽 번호는 책을 다 만든 뒤에야 알아 나중에 채웁니다.
// 이름 밑 빈자리에 얹어 장 나눔은 바뀌지 않습니다.
let bookLinks={next:new Map(),prev:new Map()};
function bookFillLinks(root=document){
 root.querySelectorAll('#view .book-link').forEach(one=>{
  const label=bookLinks[one.dataset.link]?.get(Number(one.closest('[data-book-person]').dataset.bookPerson));
  one.innerHTML=label?label.map(line=>`<b>${esc(line)}</b>`).join(''):'';
  one.title=label?(one.dataset.link==='next'?'자손이 이어지는 쪽':'앞에서 이어진 쪽'):'';
 });
}
function bookFillFeet(){
 if(!bookStore.total)return;
 bookFillLinks();
 document.querySelectorAll('#view .book-sheet').forEach(sheet=>{const foot=sheet.querySelector('.sheet-foot');if(foot)foot.textContent=`${sheet.dataset.no} / ${bookStore.total}`;});
}
function showBookPart(index){
 if(index===bookPart&&document.querySelector('#view .book-group'))return true;
 const stored=bookStore.parts.get(index);
 if(!stored||!stored.length)return false;
 const body=$('#view .zoom-body');
 if(!body)return false;
 if(BOOK_ALL_IN_PAGE){
  body.querySelectorAll('.book-group').forEach(g=>g.classList.toggle('book-off',Number(g.dataset.part)!==index));
 }else{
  body.querySelectorAll('.book-group').forEach(g=>g.remove());
  const line=body.querySelector('.book-progress');
  if(line)line.insertAdjacentHTML('beforebegin',stored.join(''));
  else body.insertAdjacentHTML('beforeend',stored.join(''));
 }
 bookPart=index;
 bookFillFeet();
 refitZoom();
 return true;
}
function bindBookParts(frame){
 let lastTop=frame.scrollTop,moving=false;
 frame.addEventListener('scroll',()=>{
  const top=frame.scrollTop,goingUp=top<lastTop;lastTop=top;
  if(moving)return;
  const atEnd=!goingUp&&top+frame.clientHeight>=frame.scrollHeight-1,atStart=goingUp&&top<=0;
  if(!atEnd&&!atStart)return;
  moving=true;
  if(atEnd&&showBookPart(bookPart+1))frame.scrollTop=8;
  else if(atStart&&bookPart>0&&showBookPart(bookPart-1))frame.scrollTop=frame.scrollHeight-frame.clientHeight-8;
  lastTop=frame.scrollTop;
  requestAnimationFrame(()=>{moving=false;});
 },{passive:true});
}
// 다 만든 족보책은 다른 탭을 보고 와도 다시 만들지 않고 그대로 꺼내 보입니다(2026-12-13 사장님: 가계도에서
// 김문을을 찾고 족보책 탭으로 오면 30만 명 책을 처음부터 다시 만드느라 엉뚱한 장이 보이다 1~1.5초 뒤에 옮겨 감).
// 족보를 다시 불러왔거나(고침·다른 족보) 장 모양에 드는 설정(한글/漢字, 기록 줄바꿈 등)이 바뀌면 새로 만듭니다.
let bookKept=null;
function bookKeptKey(){
 const skip=/^jocbo\.(zoom\.|sideWidth|view$|treePrintScale|bookWidths|dialogScript|sideScript|headScript)/;
 const all=[];
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key&&key.startsWith('jocbo.')&&!skip.test(key))all.push(key+'='+localStorage.getItem(key));}
 return all.sort().join('|');
}
function bookFromKept(found){
 if(BOOK_ALL_IN_PAGE||!bookKept||bookKept.book!==book||bookKept.store!==bookStore||!bookStore.total||bookKept.key!==bookKeptKey())return false;
 const part=found&&bookHas(found)?bookPartOf(found):bookPart;
 const stored=bookStore.parts.get(part);
 if(!stored?.length)return false;
 bookRun++;
 bookFound=found;bookFoundMarked=true;
 bookPart=part;
 $('#view').innerHTML=wrapZoom(stored.join(''));
 bindNoteOptions();
 bindZoom('book');
 const frame=$('#view .zoom-scroll');
 if(frame)bindBookParts(frame);
 bookMadeCount=bookStore.total;
 bookReady=Promise.resolve();
 bookFillFeet();
 refitZoom();
 if(found)markFound(found,'[data-book-person]');
 return true;
}
let bookBoxHeight=0;
function renderBook(found){
 if(bookFromKept(found))return Promise.resolve();
 bookKept=null;
 const run=++bookRun,box=$('#view');
 bookFound=found;bookFoundMarked=!found;
 bookPart=0;
 bookStore={parts:new Map(),personPart:new Map(),total:0};
 let sheetsSoFar=0,refitAt=0;
 let shown=false,firstShown;
 const showing=new Promise(done=>{firstShown=done;});
 // 다른 보기에서 넘어올 때 족보책이 곧바로 나오지 않으면, 이전 화면(인물 목록·가계도)을 남겨 두지 않고
 // 만드는 중이라고 알립니다(2026-12-23 사장님: 족보책 탭을 누르니 인물 목록이 한참 있다가 족보책이 나옴).
 // 0.15초 안에 나오면 알림 없이 바로 바뀌어, 빠른 PC에서 알림이 깜빡이지 않습니다.
 // 알림 칸은 족보책이 차지할 높이(처음엔 이전 화면 높이)만큼 잡아, 아래 '가족 관계'가 올라왔다가 밀려나지 않게 합니다.
 setTimeout(()=>{
  if(run===bookRun&&view==='book'&&!shown&&!box.querySelector('.book-sheet'))
   box.innerHTML=`<div style="min-height:${bookBoxHeight||box.offsetHeight}px"><p class="book-progress book-waiting" role="status"><i aria-hidden="true"></i>족보책을 만드는 중입니다.</p></div>`;
 },150);
 const progress=count=>{bookMadeCount=count;return `<p class="book-progress" role="status"><i aria-hidden="true"></i>뒤쪽 페이지 생성 중 · ${count}장까지 완료</p>`;};
 const add=(sheets,count)=>{
  // 그사이 다른 보기(가계도 인쇄 등)로 바뀌었거나 새로 만들기 시작했으면 붙이지 않습니다. 전에는 사라진
  // 족보책 자리에 붙이려다 `Cannot read properties of null` 오류가 떴습니다(2026-12-13 사장님 창, 30만 명).
  if(run!==bookRun||view!=='book'||(shown&&!$('.zoom-body .book-progress')))return;
  // Each batch of sheets in a box of its own, kept its size while away from the
  // view: the browser asks of every such box at every frame whether it has come
  // into view, and 4,138 sheets asked one by one took three quarters of the
  // processor while the book was scrolled. Far off, only the box is asked.
  const many=(sheets.match(/<section class="book-sheet"/g)||[]).length;
  const part=Math.floor(sheetsSoFar/BOOK_PART);
  sheetsSoFar+=many;
  let here=true;
  if(many){
   const group=`<div class="book-group" data-part="${part}" style="contain-intrinsic-size:auto 680px auto ${many*bookSheetHeight+(many-1)*BOOK_SHEET_GAP}px">${sheets}</div>`;
   if(!bookStore.parts.has(part))bookStore.parts.set(part,[]);
   bookStore.parts.get(part).push(group);
   for(const m of sheets.matchAll(/data-book-person="(\d+)"/g)){const id=Number(m[1]);if(!bookStore.personPart.has(id))bookStore.personPart.set(id,part);}
   here=part===bookPart||BOOK_ALL_IN_PAGE;
   sheets=BOOK_ALL_IN_PAGE&&part!==bookPart?group.replace('class="book-group"','class="book-group book-off"'):group;
  }
  if(!shown){
   box.innerHTML=wrapZoom(sheets+progress(count));
   // Read before the zoom is put on, so it is the sheet's own height.
   const first=$('.zoom-body .book-sheet')?.getBoundingClientRect().height;
   if(first)bookSheetHeight=first;
   bindNoteOptions();
   bindZoom('book');
   const frame=$('#view .zoom-scroll');
   if(frame)bindBookParts(frame);
   // 만드는 동안 왼쪽 메뉴 맨 아래에 작은 알림 카드를 늘 보입니다(2026-12-13 사장님: 장 끝의 표시는
   // 2만 장째까지 내려가야 보여 끝난 줄 앎. 띠는 장을 가려 작은 카드로, 인쇄 창과 같은 자리에). 다 만들면 사라집니다.
   // 0.7초 안에 다 만들면 카드를 띄우지 않습니다. 작은 족보에서 빨간 카드가 번쩍 나왔다 사라지던 것(2026-12-24 사장님: 웹 공유가 깜빡임).
   if(frame)setTimeout(()=>{
    if(run!==bookRun||!frame.isConnected||!$('.zoom-body .book-progress')||$('#view .book-making-bar'))return;
    frame.insertAdjacentHTML('afterend','<div class="book-making-bar" role="status"><i aria-hidden="true"></i><div><strong>족보책 페이지 생성 중</strong><span></span></div></div>');
    const started=Date.now(),bar=$('#view .book-making-bar');
    const tick=()=>{
     if(run!==bookRun||!bar.isConnected){clearInterval(timer);bar.remove();return;}
     const sec=Math.floor((Date.now()-started)/1000),{done,total}=bookWork;
     bar.querySelector('span').textContent=`${bookMadeCount.toLocaleString('ko-KR')}장까지 완료`
      +(total&&done/total>=0.02?` · ${Math.floor(done/total*100)}%`:'')
      +(bookLeft(sec).replace(/\(.*\)/,'')||(sec>=2?` · ${sec>=60?Math.floor(sec/60)+'분 ':''}${sec%60}초 지남`:''));
    };
    const timer=setInterval(tick,1000);tick();
   },700);
   shown=true;
   firstShown();
   requestAnimationFrame(()=>{if(run===bookRun&&view==='book')bookBoxHeight=box.offsetHeight;});
  }else{
   const line=$('.zoom-body .book-progress');
   if(here)line.insertAdjacentHTML('beforebegin',sheets);
   line.outerHTML=progress(count);
   // 화면 크기 다시 재기는 1.5초에 한 번만: 잴 때마다 쌓인 장 전체를 다시 배치해, 장이 늘수록
   // 100장 붙이는 데 드는 시간이 늘었습니다(2026-12-13 사장님: 30만 명 5초에 100장). 끝나면 한 번 더 잽니다.
   if(performance.now()-refitAt>1500){refitZoom();refitAt=performance.now();}
  }
  if(!bookFoundMarked&&bookFound&&bookHas(bookFound)){bookFoundMarked=true;markFound(bookFound,'[data-book-person]');}
 };
 bookReady=makeBook(book.persons,add,()=>run!==bookRun||view!=='book').then(total=>{
  if(total===null)return;
  bookMadeRun=run;
  if(total===0){box.innerHTML='<p class="empty">인쇄할 기록이 없습니다.</p>';firstShown();return;}
  $('.zoom-body .book-progress')?.remove();
  $('#view .book-making-bar')?.remove();
  bookStore.total=total;
  bookKept={book,store:bookStore,key:bookKeptKey()};
  bookFillFeet();
  refitZoom();
 }).catch(err=>{firstShown();message(err.message,'error');});
 return Promise.race([showing,bookReady]);
}
// 편집할 때 족보책 다시 나누기: 화면의 책과 위쪽 단추는 그대로 두고 뒤에서 새로 만든 다음, 달라진 장만 한 번에 갈아
// 끼웁니다. 전에는 고칠 때마다 책 전체를 지웠다가 다시 그려 화면과 단추가 깜박였습니다(2026-12-17 사장님).
// 화면에 다 만든 책이 없으면 false를 돌려주고, 그때는 전처럼 새로 그립니다.
const bookSheetsOf=group=>group.slice(group.indexOf('>')+1,-'</div>'.length).split(/(?=<section class="book-sheet")/);
// 인쇄 창에서는 새로 짜지만, 인쇄 창의 [한글 | 漢字]는 장을 그 자리에서 갈아 끼웁니다(bookSwapInPrint, 2026-12-25 사장님: 깜빡임).
let bookSwapInPrint=false;
function bookCanSwap(){return view==='book'&&!BOOK_ALL_IN_PAGE&&(!printLayerKind||bookSwapInPrint)&&!!book&&bookStore.total>0&&!!$('#view .zoom-body .book-group')&&!$('#view .book-progress');}
async function swapBook(anchor){
 const run=++bookRun,old=bookStore,fresh={parts:new Map(),personPart:new Map(),total:0};
 bookKept=null;
 let sheetsSoFar=0;
 const add=sheets=>{
  const many=(sheets.match(/<section class="book-sheet"/g)||[]).length,part=Math.floor(sheetsSoFar/BOOK_PART);
  if(!many)return;
  sheetsSoFar+=many;
  if(!fresh.parts.has(part))fresh.parts.set(part,[]);
  fresh.parts.get(part).push(`<div class="book-group" data-part="${part}" style="contain-intrinsic-size:auto 680px auto ${many*bookSheetHeight+(many-1)*BOOK_SHEET_GAP}px">${sheets}</div>`);
  for(const m of sheets.matchAll(/data-book-person="(\d+)"/g)){const id=Number(m[1]);if(!fresh.personPart.has(id))fresh.personPart.set(id,part);}
 };
 let swapped=false;
 bookReady=makeBook(book.persons,add,()=>run!==bookRun||view!=='book').then(total=>{
  if(total===null||run!==bookRun||view!=='book')return;
  const body=$('#view .zoom-body'),frame=$('#view .zoom-scroll'),spot=anchor?.();
  fresh.total=total;
  // 보던 사람이 실린 부분. 1만 장이 넘는 책에서만 부분이 여럿입니다.
  const part=spot&&fresh.personPart.has(spot.id)?fresh.personPart.get(spot.id):Math.min(bookPart,Math.max(0,fresh.parts.size-1));
  const before=part===bookPart?old.parts.get(part)||[]:[],after=fresh.parts.get(part)||[],nodes=[...body.querySelectorAll('.book-group')];
  const made=html=>{const hold=document.createElement('template');hold.innerHTML=html;return hold.content.firstElementChild;};
  // 장은 그대로 두고 안의 글만 바꿉니다: 장을 새것으로 바꾸면 한순간 어림 높이(968px)로 놓였다가 제 높이로 튀어,
  // 한자↔한글을 거듭 누를 때 족보책이 흔들렸습니다(2026-12-17 사장님).
  const refill=(sheet,next)=>{
   for(const {name} of [...sheet.attributes])if(!next.hasAttribute(name))sheet.removeAttribute(name);
   for(const {name,value} of next.attributes)if(sheet.getAttribute(name)!==value)sheet.setAttribute(name,value);
   sheet.replaceChildren(...next.childNodes);
  };
  after.forEach((group,g)=>{
   const node=nodes[g];
   if(!node||!before[g]){const one=made(group);node?node.replaceWith(one):body.append(one);return;}
   node.setAttribute('style',group.match(/style="([^"]*)"/)[1]);
   const was=bookSheetsOf(before[g]),now=bookSheetsOf(group),shown=[...node.children];
   now.forEach((sheet,s)=>{
    if(!shown[s])node.append(made(sheet));
    else if(was[s]!==sheet||shown[s].dataset.touched)refill(shown[s],made(sheet));
   });
   shown.slice(now.length).forEach(one=>one.remove());
  });
  nodes.slice(after.length).forEach(one=>one.remove());
  bookStore=fresh;bookPart=part;bookMadeCount=total;bookMadeRun=run;
  bookFound=null;bookFoundMarked=true;
  bookKept={book,store:bookStore,key:bookKeptKey()};
  bookFillFeet();
  refitZoom();
  if(spot&&frame)keepSpot(frame,spot);
  swapped=true;
 }).catch(err=>message(err.message,'error'));
 await bookReady;
 return swapped;
}
// A whole tree or a whole book is too large to search by eye, so the person who
// was searched for is brought into view and ringed.
// The words searched for are selected where they stand in the one found, just
// as if the reader had swept them with the mouse (2026-12-12): ready to copy,
// and let go by a click elsewhere. Where the words are not written as typed
// (김중남 typed, only 金仲南 shown) the name is selected.
// While the search box is being typed in, the page has only one selection and
// it is the box's: taking it for the words found broke a hangul syllable being
// composed and took the cursor out of the box. So the words wait, and are
// selected once the typing is done — Enter, or leaving the box.
let searchHitShown=false,searchHitWaiting=null,searchHitMade=null;
// 찾은 사람이 무엇으로 걸렸는지: 본이름이 아니라 자·호·초명으로 걸렸으면(김*웅 → 초명 光雄)
// 그 자·호·초명 글자를 드래그한 것처럼 표시합니다(2026-12-12 사장님: 이름이 잡히면 이상해 보임).
let searchHitPerson=null;
function searchHitTargets(person,query){
 const {rest:q}=searchGeneration(String(query||'').toLowerCase().trim());
 if(!person||!q)return [];
 const flat=v=>String(v||'').replace(/\s+/g,'').toLowerCase();
 const fits=hasWildcard(q)?(re=>v=>!!re&&re.test(flat(v)))(searchWildcard(q)):(v=>flat(v).includes(flat(q)));
 const korean=familyName(person.korean_name),hanja=familyName(person.hanja_name);
 const own=[person.korean_name,person.hanja_name,...(String(person.korean_name||'').match(/[가-힣]+|[\u3400-\u9fff\uf900-\ufaff]+/g)||[])].filter(Boolean);
 const ownHit=own.find(fits);
 if(ownHit)return [ownHit];
 const via=searchHitVia(person,query);
 return via?[via.hanja,via.korean].filter(Boolean):[];
}
// 본이름이 아니라 자·호·초명으로 걸렸으면 그 이름({kind,hanja,korean}), 아니면 null.
// 받침 있는 낱말 뒤 `으로`, 없거나 ㄹ 받침이면 `로`(광웅으로, 태보로, 신헌으로, 달로).
function withRo(word){const c=String(word).trim().slice(-1).charCodeAt(0)-0xac00;if(!(c>=0&&c<11172))return '(으)로';const end=c%28;return end&&end!==8?'으로':'로';}
function searchHitVia(person,query){
 const {rest:q}=searchGeneration(String(query||'').toLowerCase().trim());
 if(!person||!q)return null;
 const flat=v=>String(v||'').replace(/\s+/g,'').toLowerCase();
 const fits=hasWildcard(q)?(re=>v=>!!re&&re.test(flat(v)))(searchWildcard(q)):(v=>flat(v).includes(flat(q)));
 const own=[person.korean_name,person.hanja_name,...(String(person.korean_name||'').match(/[가-힣]+|[\u3400-\u9fff\uf900-\ufaff]+/g)||[])].filter(Boolean);
 if(own.some(fits))return null;
 const korean=familyName(person.korean_name),hanja=familyName(person.hanja_name);
 return otherNames(person).find(name=>[name.korean,name.korean&&korean+name.korean,name.hanja,name.hanja&&hanja+name.hanja].filter(Boolean).some(fits))||null;
}
function searchHitRange(node){
 const q=$('#search').value.trim().toLowerCase();
 if(!node||!q)return null;
 const find=word=>{
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  for(let text=walker.nextNode();text;text=walker.nextNode()){
   const at=text.data.toLowerCase().indexOf(word);
   if(at>=0){const range=new Range();range.setStart(text,at);range.setEnd(text,at+word.length);return range;}
  }
  return null;
 };
 // 적은 그대로 보이면 그 글자, 아니면 걸린 이름(본이름·자·호·초명) 글자.
 const plain=!hasWildcard(q)&&searchGeneration(q).rest===q?find(q):null;
 if(plain)return plain;
 const targets=searchHitTargets(searchHitPerson,q);
 for(const word of targets){const range=find(String(word).toLowerCase());if(range)return range;}
 // 자·호·초명으로 걸렸는데 그 글자가 화면 칸에 없으면(가계도 카드) 이름을 칠하지 않습니다.
 // 무엇으로 걸렸는지는 검색 안내 줄에 적습니다.
 if(searchHitVia(searchHitPerson,q))return null;
 const name=node.querySelector('strong');
 if(!name)return null;
 const range=new Range();range.selectNodeContents(name);return range;
}
function paintSearchHit(node){
 // In the box the selection is the box's cursor, kept at the end of what was
 // typed so Backspace and the next name follow without a click. The words found
 // are painted in the very colours of a drag selection meanwhile, and become the
 // real selection, to be copied, once the box is left.
 const marks=window.CSS&&CSS.highlights;
 if(document.activeElement===$('#search')){
  searchHitShown=false;searchHitWaiting=node||null;
  if(marks){const range=searchHitRange(node);if(range)marks.set('search-hit',new Highlight(range));else marks.delete('search-hit');}
  return;
 }
 searchHitWaiting=null;
 if(marks)marks.delete('search-hit');
 const selection=window.getSelection();
 if(!selection)return;
 // Only a selection this made is taken away, never one the reader made.
 if(searchHitShown){selection.removeAllRanges();searchHitShown=false;}
 const range=searchHitRange(node);
 if(!range)return;
 selection.removeAllRanges();
 selection.addRange(range);
 searchHitShown=true;searchHitMade=range;
}
// 탭을 옮긴 뒤 첫 찾은 사람 표시는 화면 전체를 움직이지 않습니다. 검색어를 고치거나 Enter를 누르면 풀립니다.
let foundStayPage=false;
function markFound(person,selector){
 document.querySelectorAll('.found').forEach(node=>node.classList.remove('found'));
 if(selector==='[data-tree-person]')treeShown.found=person?person.id:null;
 searchHitPerson=person||null;
 paintSearchHit(null);
 if(!person)return;
 let node=document.querySelector(`${selector.slice(0,-1)}="${person.id}"]`);
 if(!node&&selector==='[data-book-person]')node=bookNodeOf(person);
 // 족보책의 다른 부분에 실린 사람이면 그 부분을 화면에 넣고 찾습니다.
 if(!node&&selector==='[data-book-person]'){
  const part=bookPartOf(person);
  if(part!==undefined&&showBookPart(part))node=bookNodeOf(person);
 }
 // The tree puts in only the cards near what is in view: one further off is
 // brought into view first.
 // 글자 크기만 바꿔 다시 그릴 때는 찾은 표시만 하고 보던 자리에 둡니다. 검색할 때의 이동은 그대로입니다.
 if(treeStay&&selector==='[data-tree-person]'){if(node){node.classList.add('found');paintSearchHit(node);}return;}
 if(!node&&selector==='[data-tree-person]'&&treeShown.bringNear){
  treeShown.bringNear(person.id);
  node=document.querySelector(`${selector.slice(0,-1)}="${person.id}"]`);
 }
 if(!node)return;
 // 족보책의 다른 부분에 있는 사람이면 그 부분을 화면에 둡니다.
 const away=node.closest('.book-group.book-off');
 if(away)showBookPart(Number(away.dataset.part));
 node.classList.add('found');
 paintSearchHit(node);
 const frame=node.closest('.zoom-scroll');
 if(!frame){node.scrollIntoView({block:'center',inline:'center'});return;}
 // scrollIntoView would drag the page about too, so the frame is moved on its own.
 const spot=node.getBoundingClientRect(),within=frame.getBoundingClientRect();
 // While the search box is typed in, the page stays where it is — moving it took
 // the box out of sight under the reader's hands — and the one found is set in
 // the middle of the part of the frame that the window shows.
 // 탭을 옮겨 찾은 사람을 다시 보일 때도 화면 전체는 두고 칸 안쪽만 넘깁니다(2026-12-24 사장님: 가계도에서 족보책으로 옮기니 화면이 위로 올라감).
 if(document.activeElement===$('#search')||foundStayPage){
  const fromTab=foundStayPage;
  foundStayPage=false;
  const top=Math.max(within.top,0),bottom=Math.min(within.bottom,window.innerHeight);
  frame.scrollLeft+=spot.left-within.left-(within.width-spot.width)/2;
  if(bottom-top>40)frame.scrollTop+=spot.top-top-(bottom-top-spot.height)/2;
  // 칸을 끝까지 넘겨도 가려지면(작게 줄인 족보책의 끝 쪽 등) 보일 만큼만 화면을 움직입니다.
  if(fromTab){
   const seen=node.getBoundingClientRect(),bar=document.querySelector('.view-bar'),barBottom=bar?Math.max(0,bar.getBoundingClientRect().bottom):0;
   if(seen.bottom>window.innerHeight)window.scrollBy(0,seen.bottom-window.innerHeight+24);
   else if(seen.top<barBottom)window.scrollBy(0,seen.top-barBottom-24);
  }
  return;
 }
 frame.scrollLeft+=spot.left-within.left-(within.width-spot.width)/2;
 frame.scrollTop+=spot.top-within.top-(within.height-spot.height)/2;
 // The frame may be taller than the window, or the page scrolled elsewhere:
 // then the page moves too, until the card stands in the middle of the window.
 const seen=node.getBoundingClientRect(),bar=document.querySelector('.view-bar');
 const top=bar?bar.getBoundingClientRect().bottom:0;
 if(seen.top<top||seen.bottom>window.innerHeight)
  window.scrollBy(0,seen.top+seen.height/2-(top+window.innerHeight)/2);
}
const HANJA_DIGITS='○一二三四五六七八九';
const HANJA_STEMS='甲乙丙丁戊己庚辛壬癸';
const HANJA_BRANCHES='子丑寅卯辰巳午未申酉戌亥';
const BOOK_ROWS=6;
function hanjaYear(year){return String(year).split('').map(d=>HANJA_DIGITS[Number(d)]??d).join('');}
function ganji(year){const n=year-4;return HANJA_STEMS[((n%10)+10)%10]+HANJA_BRANCHES[((n%12)+12)%12];}
const KR_STEMS='갑을병정무기경신임계';
const KR_BRANCHES='자축인묘진사오미신유술해';
function ganjiKorean(year){const n=year-4;return KR_STEMS[((n%10)+10)%10]+KR_BRANCHES[((n%12)+12)%12];}
// The sheet keeps its shape in either script; only the words change.
function bookDate(iso,kind,cal){
 if(!validDate(iso||'',cal))return '';
 // 글자 이음표(U+2060)로 (陰)이 다음 줄로 혼자 넘어가지 않게 붙입니다.
 const mark=calMark(cal);
 return bookDateText(iso,kind)+(mark?'\u2060'+mark:'');
}
// 공유 화면에서 감춘 생년월일([공유 설정] 살아 계신 분 생년월일 미표시): 날짜 자리에 ○를 넣어 칸과 문단이 비지 않게.
function hiddenBirthText(){return scriptMode==='hangul'?'○○○○년 ○○ ○월 ○일생':'○○○○年○○○月○日生';}
const bookBirth=person=>person.birth_hidden?hiddenBirthText():bookDate(person.birth_date,'生',person.birth_cal);
function bookDateText(iso,kind){
 // Set down only as far as the date is known.
 const {y,m,d}=dateParts(iso);
 // A death known by month and day alone is the day it is remembered: 忌九月十九日.
 if(kind==='卒'&&!y&&m&&d)
  return scriptMode==='hangul'?`기일 ${m}월 ${d}일`:`忌${hanjaNumber(m)}月${hanjaNumber(d)}日`;
 if(scriptMode==='hangul')
  return [y?`${y}년 ${ganjiKorean(y)}`:'',m?`${m}월`:'',d?`${d}일`:''].filter(Boolean).join(' ')+(kind==='生'?'생':'졸');
 return (y?`${hanjaYear(y)}年${ganji(y)}`:'')+(m?`${hanjaNumber(m)}月`:'')+(d?`${hanjaNumber(d)}日`:'')+kind;
}
// 十九 → 19, 二十八 → 28, 初八 → 8, 一二 → 12; NaN when it is not a number.
function hanjaValue(text){
 const digits='〇一二三四五六七八九',value=c=>digits.indexOf(c==='零'||c==='○'?'〇':c);
 const t=String(text||'').replace(/^初/,'');
 if(!t)return NaN;
 if(t.includes('十')){
  const [tens,ones]=t.split('十');
  const a=tens?value(tens):1,b=ones?value(ones):0;
  return a<0||b<0||tens.length>1||ones.length>1?NaN:a*10+b;
 }
 const parts=[...t].map(value);
 return parts.some(n=>n<0)?NaN:Number(parts.join(''));
}
// A record read from a scan keeps 忌는 九月十九日 as the book wrote it. When the
// sheet already prints that day from the death date, the note leaves it out there;
// the record itself keeps it.
function noteWithoutRite(note,death){
 const text=String(note||'');
 if(!/^--\d{2}-\d{2}$/.test(death||''))return text;
 const {m,d}=dateParts(death);
 const same=item=>{
  const rite=/^忌\s*는?\s*([〇○零一二三四五六七八九十初]+)\s*月\s*([〇○零一二三四五六七八九十初]+)\s*日$/.exec(item.trim());
  return !!rite&&hanjaValue(rite[1])===m&&hanjaValue(rite[2])===d;
 };
 return text.split('\n').flatMap(line=>{
  const items=line.split(/\s*·\s*/),kept=items.filter(item=>!same(item));
  if(kept.length===items.length)return [line];
  return kept.length?[kept.join(' · ')]:[];
 }).join('\n');
}
// A note line that says only the person's own 世 (1世, 一世, 1세), put there to
// check the GEDCOM, repeats the 世 column beside it: the sheet leaves it out. A
// line that names another 世 stays, since it points at a mistake.
function noteWithoutGeneration(note,generation){
 return String(note||'').split('\n').filter(line=>{
  const mark=/^\s*(\d+|[〇○零一二三四五六七八九十百]+)\s*[世세]\s*$/.exec(line);
  if(!mark)return true;
  const count=/^\d+$/.test(mark[1])?Number(mark[1]):hanjaValue(mark[1]);
  return count!==Number(generation);
 }).join('\n');
}
function bookWord(hanja,hangul){return scriptMode==='hangul'?hangul:hanja;}
function clanSurname(){const hanja=(book.clan_name||'').replace(/[氏씨\s]/g,'');return {hanja:/[一-鿿]/.test(hanja)?hanja[0]:'',korean:/[가-힣]/.test(hanja)?hanja[0]:''};}
// A married-in spouse shares the row with the lineage member but is printed inside
// that member's column, so only the lineage member may open a column of its own.
function lineageScore(person,parentTargets,surname){
 let score=parentTargets.has(person.id)?4:0;
 if(surname.hanja&&person.hanja_name?.[0]===surname.hanja)score+=2;
 if(surname.korean&&person.korean_name?.[0]===surname.korean)score+=2;
 return score;
}
// 漢字 족보책의 부인 이름: 본관 + 성 + 氏 + 이름(順興安氏貞淑). 이름을 모르는 부인은 한자명에 安氏,
// 安, 順興安氏 가운데 무엇으로 적었든 順興安氏로 한 번만 적습니다(2026-12-14 손님: 順興安氏氏로 나옴).
function wifeName(spouse){
 const hanja=(spouse.hanja_name||'').trim(),bon=(spouse.bon_gwan||'').trim();
 if(!hanja)return spouse.korean_name;
 if(!bon)return hanja;
 // 한자명이 본관으로 시작하면 본관은 빼고 봅니다. 뒤에 氏가 있을 때만: 金海 김씨 金海淑은 이름입니다.
 const clan=/^(.{1,2})([氏씨])(.*)$/u;
 const rest=hanja.startsWith(bon)?hanja.slice(bon.length).trim():'';
 const found=(clan.test(rest)?rest:hanja).match(clan);
 if(found)return `${bon}${found[1]}${found[2]}${found[3].trim()}`;
 // 본관을 다르게 적은 密陽朴氏(본관 칸은 밀양)는 적은 그대로 둡니다.
 if(/[氏씨]/.test(hanja))return hanja;
 const [surname,...given]=hanja;
 return `${bon}${surname}氏${given.join('').trim()}`;
}
function spousePhrase(spouse,index=0){
 const hanja=spouse.hanja_name||'';
 const born=bookBirth(spouse),died=bookDate(spouse.death_date,'卒',spouse.death_cal);
 // 족보는 배우자를 이름 → 父 → 생졸 → 墓 순서로 적습니다(청도김씨대동보, 원주원씨·풍천임씨 수단
 // 기재요령). 父는 기록 칸에 함께 들어 있으므로, 父로 시작하는 줄(또는 · 로 나눈 항목)만 생졸
 // 앞으로 옮기고 나머지 기록은 생졸 뒤에 둡니다(2026-12-13 손님 요청).
 // '在明 女'(청도김씨대동보 방식)와 '在明의 딸'도 父로 봅니다. 이름은 두세 글자만 보며,
 // 長女·二女처럼 한 글자 말이나 外孫女 같은 손녀 말은 父가 아닙니다.
 const father=item=>/^\s*(父|부친|부\s)/.test(item)
  ||(/^\s*[㐀-鿿가-힣]{2,3}(\([가-힣]{2,3}\))?\s*(女|의\s*딸)\s*$/.test(item)&&!/孫|손/.test(item));
 const front=[],back=[];
 String(noteWithoutRite(spouse.note,spouse.death_date)||'').split('\n').forEach(line=>{
  // ' · '와 쉼표로 나눈 항목마다 봅니다. 父가 없는 줄은 손대지 않습니다.
  const parts=line.split(/(\s*[·,，]\s*)/),items=parts.filter((_,i)=>i%2===0);
  if(!items.some(father)){back.push(line);return;}
  front.push(items.filter(father).join(' · '));
  let rest='';
  for(let i=0;i<parts.length;i+=2){
   if(father(parts[i])||!parts[i].trim())continue;
   rest+=(rest?(parts[i-1]||' · '):'')+parts[i];
  }
  if(rest)back.push(rest);
 });
 // 기록 줄바꿈이 켜져 있으면 생졸 뒤의 기록(墓 등)은 전처럼 새 줄에서 시작합니다.
 const head=[noteText(front.join('\n')),born,died].filter(Boolean).join(' '),rest=noteText(back.join('\n')).trim();
 const tail=head&&rest?head+(noteBreaks?'\n':' ')+rest:head||rest;
 // With 기록 줄바꿈 on, the note's own lines stay; any other run of space is one.
 const tidy=text=>noteBreaks?text.replace(/[^\S\n]+/g,' ').replace(/ ?\n ?/g,'\n').trim():text.replace(/\s+/g,' ').trim();
 if(spouse.gender==='남'){
  const origin=spouse.bon_gwan?`${scriptText(spouse.bon_gwan)}${bookWord('人',' 사람')}`:'';
  const name=scriptMode==='hangul'?spouse.korean_name:`${hanja||spouse.korean_name}(${spouse.korean_name})`;
  return tidy(`${bookWord('夫','남편 ')}${name} ${origin} ${tail}`);
 }
 // 둘째 이후의 부인은 繼配(후처)로 적습니다.
 if(scriptMode==='hangul'){
  // 한글명에 본관까지 적었으면(밀양박씨) 본관을 앞에 또 적지 않습니다.
  const bon=spouse.bon_gwan?readingOf(spouse.bon_gwan)||spouse.bon_gwan:'',name=spouse.korean_name||'';
  const clan=bon&&!(name.startsWith(bon)&&/^\s*[가-힣]{1,2}씨/.test(name.slice(bon.length)))?`${bon} `:'';
  return tidy(`${index>0?'후처':'배우자'} ${clan}${name} ${tail}`);
 }
 return tidy(`${index>0?'繼配':'配'}${wifeName(spouse)}(${spouse.korean_name}) ${tail}`);
}
// The book drops the clan surname from a lineage member's own name and keeps it
// only for a married-in spouse, who belongs to another clan.
function lineName(person,surname){
 const hanja=person.hanja_name||'',korean=person.korean_name||'';
 if(surname.hanja&&hanja[0]===surname.hanja&&hanja.length>1)
  return {hanja:hanja.slice(1),korean:korean.length>1&&korean[0]!==hanja[0]?korean.slice(1):korean};
 return {hanja:hanja||korean,korean};
}
// 一 is a single stroke in a full square, so in a column it leaves a wider gap
// around it than its neighbours do; it is marked so the sheet can close the gap.
// … (말줄임표) stands on end in a column and its small dots run together into
// (:), so the sheet sets the vertical ︙ instead; the record keeps its …
// 세로쓰기 속 아라비아 숫자(2026-12-13 사장님: 숫자가 오른쪽으로 누움): 두 자리까지는 한 칸에
// 가로로(23), 세 자리부터는 한 글자씩 세워(1390) 씁니다. &#39; 같은 글자 표기 속 숫자는 건드리지 않습니다.
function evenText(text){return esc(text).replace(/…/g,'︙').replace(/一/g,'<b class="thin-one">一</b>')
 .replace(/&#\d+;|\d+/g,m=>m[0]==='&'?m:`<b class="${m.length<=2?'num-across':'num-upright'}">${m}</b>`)
 .replace(/[\uE000-\uE004]+/g,m=>`<b class="lead-mark">${[...m].map(c=>LEAD_MARKS[c.charCodeAt(0)-0xE000]).join('')}</b>`);}
// ── 족보책 글자 모양: 드래그한 구간만 글자 크기·자간·굵게 (2026-12-17 사장님: 아래한글 기능처럼) ──
// 사람마다 book_style 칸에 JSON으로 둡니다: {"h:n":{"t":글,"r":[[시작,끝,크기,자간%,굵게,줄간격%],…],"l":칸 전체의 줄간격%,"e":[엔터],"j":[붙인 줄],"s":[넣은 공백],"x":[지운 공백]}}.
// 열쇠는 h(한자)·k(한글 보기) + 칸(b 생, d 졸, n 기록, s0… 배우자). 두 보기는 글과 글자 수가 서로 달라
// 자리를 따로 적고, 편집할 때 scriptPairs로 짝을 찾아 서로 맞춥니다. 자리는 빈칸과 줄바꿈을 뺀 글자 수로 세어 [기록 항목마다 줄바꿈]을 켜고 꺼도 그대로입니다.
// 크기 0은 원래 크기라는 뜻입니다.
// 족보책 [편집하기] 크기는 모두 30포인트(40px)까지(2026-12-26 사장님).
const RUN_SIZE=[7,40],RUN_GAP=[-50,50],RUN_LINE=[110,250],RUN_WHERE='[data-run]';
const bareText=text=>String(text??'').replace(/\s+/g,'').replace(/︙/g,'…');
// 기록 글자: 이전 버전(12.5)은 10px, 지금 버전(12.6)은 11px.
const oldLook=()=>!newLooks[book?.id];
const TEXT_STEP=[-3,6],textStepKey=()=>book?.id+(oldLook()?':o':':n');
// 전체 글자 크기도 0.5포인트씩(2026-12-26 사장님). 예전에 0.5px씩 저장한 값은 그대로 씁니다.
const textStep=()=>Math.min(TEXT_STEP[1],Math.max(TEXT_STEP[0],Math.round(Number(textSteps[textStepKey()])*1e4)/1e4||0));
// 이름 칸도 드래그해서 크기·자간을 바꿉니다(2026-12-18 사장님): p 子·女, m 이름, w 옆의 작은 음. 이름은 원래 굵고 한 줄입니다.
const NAME_BASE={p:12,m:18,w:9.5},NAME_SIZE=[7,40],isName=key=>key in NAME_BASE;
// q 이름 밑의 쪽 번호: 크기·자간·굵게는 번호 전체에 한 번에 듭니다. 숫자는 프로그램이 세므로 고치거나 지우지 않습니다.
const LINK_BASE=8,LINK_SIZE=[6,40];
// 화면의 글자 크기(px)와 종이에 찍히는 포인트: 1px = 0.75pt. 크기 칸은 포인트를 소수점 첫째 자리까지 보이고,
// [− 크기 +]는 1포인트씩 바꿉니다(2026-12-18 사장님).
const PT_PX=4/3,pxRound=px=>Math.round(px*1e4)/1e4,ptOf=px=>Math.round(px/PT_PX*10+.005)/10;
const sizeRange=key=>key==='q'?LINK_SIZE:isName(key)?NAME_SIZE:RUN_SIZE;
const runBase=key=>key==='q'?LINK_BASE:NAME_BASE[key]||(key==='n'&&oldLook()?10:11);
const runLine=key=>key==='n'&&oldLook()?135:128;
const runKey=key=>key==='q'?'q':(scriptMode==='hangul'?'k:':'h:')+key;
function bookStyleOf(person){
 if(!person.book_style)return {};
 try{const all=JSON.parse(person.book_style);return all&&typeof all==='object'&&!Array.isArray(all)?all:{};}catch{return {};}
}
// 한 칸의 글자마다의 모양 [크기,자간,굵게] 또는 null. 적은 글을 나중에 고쳤으면 같은 글자를 찾아 옮깁니다.
function styleKept(person,key,bare){
 if(!person.book_style)return null;
 const all=bookStyleOf(person);
 let kept=all[runKey(key)];
 // 배우자의 차례가 바뀌었으면 글이 같은 배우자의 것을 씁니다.
 if(key[0]==='s'&&kept?.t!==bare)kept=Object.entries(all).find(([name,one])=>name.startsWith(runKey('s'))&&one?.t===bare)?.[1]||kept;
 return kept||null;
}
// 줄간격은 드래그한 줄에만 듭니다(2026-12-18 사장님: 몇 줄만 드래그했는데 기록 전체가 넓어짐). 칸의 모든 글자가 같은
// 줄간격이면 l 하나로 적습니다: 12.7에서 저장한 모양도 이것이라 그대로 나옵니다. 0은 원래 줄간격.
const lineKept=value=>{const line=Number(value)||0;return line?Math.min(RUN_LINE[1],Math.max(RUN_LINE[0],line)):0;};
function runsOn(person,key,text){
 const bare=bareText(text),kept=styleKept(person,key,bare);
 const line=lineKept(kept?.l);
 if(!kept||!Array.isArray(kept.r)&&!line||!bare)return null;
 const old=String(kept.t||''),chars=Array.from({length:bare.length},()=>null);
 let pre=0,post=0;
 const short=Math.min(old.length,bare.length);
 while(pre<short&&old[pre]===bare[pre])pre++;
 while(post<short-pre&&old[old.length-1-post]===bare[bare.length-1-post])post++;
 const shift=bare.length-old.length,tail=old.length-post,alike=pre+post>=old.length*0.3;
 if(key[0]==='s'&&!alike)return line?chars.fill([0,0,0,line]):null;
 for(const run of kept.r||[]){
  if(!Array.isArray(run))continue;
  const [s,e,size,gap,bold,own]=run.map(v=>Number(v)||0);
  let from=s,to=e;
  if(old!==bare){
   if(s<=0&&e>=old.length){from=0;to=bare.length;}
   else if(e<=pre){}
   else if(s>=tail){from=s+shift;to=e+shift;}
   else{
    const word=old.slice(s,e);
    let near=-1;
    for(let i=bare.indexOf(word);word&&i>=0;i=bare.indexOf(word,i+1))if(near<0||Math.abs(i-s)<Math.abs(near-s))near=i;
    if(near>=0){from=near;to=near+word.length;}
    else if(!alike)continue;
    else{from=s<=pre?s:pre;to=e>=tail?e+shift:bare.length-post;}
   }
  }
  const look=[size?Math.min(sizeRange(key)[1],Math.max(sizeRange(key)[0],size)):0,Math.min(RUN_GAP[1],Math.max(RUN_GAP[0],gap)),bold?1:0,lineKept(own)];
  for(let i=Math.max(0,from);i<Math.min(bare.length,to);i++)chars[i]=look;
 }
 if(line)chars.forEach((look,i)=>{if(!look?.[3])chars[i]=[look?.[0]||0,look?.[1]||0,look?.[2]||0,line];});
 return chars.some(Boolean)?chars:null;
}
// 글자 모양은 [크기,자간,굵게,줄간격]. sameFont는 줄간격을 빼고 견줍니다.
const fullLook=look=>[0,1,2,3].map(i=>look?.[i]||0);
const sameLook=(a,b)=>String(fullLook(a))===String(fullLook(b)),sameFont=(a,b)=>String(fullLook(a).slice(0,3))===String(fullLook(b).slice(0,3));
function lookCSS([size,gap,bold],line=0){
 return (size?`font-size:${size+textStep()}px;${line?'':`line-height:${size<=10?1.35:1.28};`}`:'')+(gap?`letter-spacing:${gap/100}em;`:'')+(bold?'font-weight:700;color:#1f241f;':'');
}
// 엔터로 나눈 자리(e, 같은 자리를 여러 번 치면 빈 줄)와 백스페이스로 붙인 자리(j), 스페이스로 넣은 공백(s, 여러 번
// 치면 그만큼)과 백스페이스로 지운 원래 공백(x). 그 자리 앞의 글자 수로 셉니다.
// 넣은 공백은 반 글자 너비(U+2002)라, 줄 첫머리에서도 여러 번 넣어도 합쳐지지 않습니다.
const ROOM='\u2002',SPOTS=['e','j','s','x'];
function breaksOn(person,key,text){
 const bare=bareText(text),kept=styleKept(person,key,bare),none={e:[],j:[],s:[],x:[]};
 if(!kept||!SPOTS.some(one=>kept[one]?.length))return none;
 const old=String(kept.t||''),short=Math.min(old.length,bare.length);
 let pre=0,post=0;
 while(pre<short&&old[pre]===bare[pre])pre++;
 while(post<short-pre&&old[old.length-1-post]===bare[bare.length-1-post])post++;
 const moved=list=>(Array.isArray(list)?list:[]).map(Number).filter(at=>at>=0&&(at<=pre||at>=old.length-post))
  .map(at=>at<=pre?at:at+bare.length-old.length).filter(at=>at<bare.length).slice(0,500);
 return Object.fromEntries(SPOTS.map(one=>[one,moved(kept[one])]));
}
const linkLook=person=>runsOn(person,'q','쪽')?.[0]||[0,0,0];
function linkCSS(person){
 const [size,gap,bold]=linkLook(person);
 return lookCSS([size||LINK_BASE,gap,bold],1);
}
// 이름 한 부분. 바꾼 글자가 없으면 전과 똑같이 나옵니다.
function namePiece(person,key,tag,text){
 const chars=runsOn(person,key,text),open=`<${tag} data-run="${key}"`;
 if(!chars)return `${open}>${esc(text)}</${tag}>`;
 const css=look=>lookCSS([look?.[0]||0,look?.[1]||0,key==='w'&&look?.[2]||0],1);
 if(chars.every(look=>sameLook(look,chars[0])))return `${open} style="${css(chars[0])}">${esc(text)}</${tag}>`;
 let at=0;
 return open+'>'+String(text).split('').map(unit=>{
  const look=/\s/.test(unit)?null:chars[at++];
  return look&&!sameLook(look,null)?`<b class="look" style="${key==='w'&&look[2]?'':'font-weight:inherit;'}${css(look)}">${esc(unit)}</b>`:esc(unit);
 }).join('')+`</${tag}>`;
}
// 족보책 기록 칸에 나오는 글(줄바꿈 그대로).
const bookNote=person=>noteText(noteWithoutGeneration(noteWithoutRite(person.note,person.death_date),person.generation)).trim();
// 족보책의 한 칸(생·졸·기록·배우자). 칸 전체가 같은 모양이면 칸 자체에, 아니면 구간마다 입힙니다.
function bookPiece(person,key,text,cls=''){
 // 기록 줄 맨 앞 子·女: [굵게] 표시가 있으면 굵게를 푼 것이라 표시 글자로 바꾸지 않고, 둘 다 칸의 굵게는 입히지 않습니다.
 const leads=key==='n'?leadBare(text):new Set(),stored=runsOn(person,key,text),unbold=new Set([...leads].filter(i=>stored?.[i]?.[2]));
 const chars=stored&&leads.size?stored.map((look,i)=>leads.has(i)&&look?.[2]?[look[0],look[1],0,look[3]||0]:look):stored,lines=new Set(chars?.map(look=>look?.[3]||0)),mixed=lines.size>1,line=mixed?0:[...lines][0]||0,spots=breaksOn(person,key,text),{e,j,s,x}=spots,spread=line?`line-height:${line/100};`:'',open=style=>`<span data-run="${key}"${cls?` class="${cls}"`:''}${style?` style="${style}"`:''}>`;
 const same=!chars||chars.every(look=>sameFont(look,chars[0])),whole=same&&chars?lookCSS(fullLook(chars[0]),line):'';
 const shown=key==='n'?markLeads(text,unbold):text;
 if(same&&!mixed&&!SPOTS.some(one=>spots[one].length))return open(whole+spread)+evenText(shown)+'</span>';
 let out='',piece='',look=null,at=0;
 // 줄간격이 줄마다 다른 칸: 바탕 줄간격(low)은 가장 좁은 것으로 두고, 그보다 넓은 글자에 제 줄간격을 입힙니다. 바탕이
 // 넓으면 그보다 좁힌 줄이 좁아지지 않습니다. 드래그하지 않은 줄은 전과 같은 폭입니다.
 const oneFont=mixed&&chars.every(one=>sameFont(one,chars[0])),base=runBase(key),px=one=>(one?.[0]||base)+textStep(),own=one=>one?.[0]?one[0]<=10?1.35:1.28:runLine(key)/100;
 const ground=oneFont?px(chars[0]):base+textStep(),plain=oneFont?own(chars[0]):runLine(key)/100,low=mixed?Math.min(plain,...[...lines].filter(Boolean).map(one=>one/100)):0;
 const tall=one=>pxRound((one?.[3]?one[3]/100*Math.max(px(one),ground):Math.max(own(one)*px(one),plain*ground))/px(one));
 const wrap=(one,html)=>{
  const font=oneFont?'':lookCSS(fullLook(one),1);
  return one?.[3]||low<plain||font?`<b class="look" style="${one?.[2]&&!oneFont?'':'font-weight:inherit;'}${font}line-height:${tall(one)};">${html}</b>`:html;
 };
 const put=()=>{if(piece&&mixed)out+=wrap(look,evenText(piece));else if(piece)out+=look&&!sameFont(look,null)?`<b class="look" style="${look[2]?'':'font-weight:inherit;'}${lookCSS(look,line)}">${evenText(piece)}</b>`:evenText(piece);piece='';};
 for(const unit of String(shown).split('')){
  if(/\s/.test(unit)){
   const row=unit==='\n'&&!j.includes(at);
   // 줄바꿈을 글자와 함께 싸면 다음 줄까지 넓어집니다.
   if(mixed&&row){if(!x.includes(at)||cls.includes('broken')){put();out+=unit;}continue;}
   if(!x.includes(at)||row&&cls.includes('broken'))piece+=unit==='\n'&&!row?' ':unit;
   continue;
  }
  const rows=e.filter(one=>one===at).length;
  if(rows){put();const empty='<br>'.repeat(rows);out+=mixed&&rows>1&&low<plain?wrap(null,empty):empty;}
  const rooms=s.filter(one=>one===at).length;
  if(rooms){put();out+=ROOM.repeat(rooms);}
  if(mixed?!sameLook(chars[at],look):!same&&!sameFont(chars[at],look)){put();look=chars[at];}
  piece+=unit;at++;
 }
 put();
 return open(mixed?(oneFont?lookCSS(fullLook(chars[0]),1):'')+(low<plain||oneFont&&chars[0]?.[0]?`line-height:${low};`:''):whole+spread)+out+'</span>';
}
// 자녀가 이어진 사람(부모 쪽 id). 족보가 바뀔 때만 다시 셉니다.
let bookParentsKept={relations:null,ids:new Set()};
function bookParents(){
 if(bookParentsKept.relations!==book.relations)bookParentsKept={relations:book.relations,ids:new Set(book.relations.filter(r=>r.kind==='parent').map(r=>r.source_id))};
 return bookParentsKept.ids;
}
function personEntry(person,spouses,surname,adopted=adoptedIds()){
 const hangul=scriptMode==='hangul';
 // 입양된 사람은 系子(양자)·養女(양녀)로 적습니다.
 // 성별 미상이고 배우자도 자녀도 없는 사람은 아들인지 모르므로 子를 적지 않습니다. 대를 잇는 사람은 성별을
 // 비워 두었어도 子를 그대로 적습니다. 이름을 "-"로 적으면 이름도 적지 않아, 윗사람 기록을 아래 칸에 이어 쓰는
 // 칸으로 쓸 수 있습니다(2026-12-29 손님: 未詳이면 子가 없어야 함).
 const unknown=person.gender==='미상'&&!spouses.length&&!bookParents().has(person.id);
 const blank=unknown&&(person.korean_name||'').trim()==='-'&&['','-'].includes((person.hanja_name||'').trim());
 const prefix=unknown?'':adopted.has(person.id)
  ?(person.gender==='여'?bookWord('養女','양녀'):bookWord('系子','양자'))
  :(person.gender==='여'?bookWord('女','딸'):bookWord('子','아들'));
 const name=blank?{hanja:'',korean:''}:lineName(person,surname);
 const lines=[['b',bookBirth(person)],['d',bookDate(person.death_date,'卒',person.death_cal)]].filter(([,line])=>line);
 const note=bookNote(person);
 // 기록 줄바꿈: each line of the note opens a column of its own.
 const broken=noteBreaks?' broken':'',step=textStep();
 return `<section class="genealogy-person"${step?` data-step="${step}"`:''} data-book-person="${person.id}"><strong>${namePiece(person,'p','i',prefix)}`
  +`${namePiece(person,'m','u',hangul?name.korean:name.hanja)}${namePiece(person,'w','em',hangul?name.hanja:name.korean)}</strong>`
  +lines.map(([key,line])=>bookPiece(person,key,line)).join('')
  +(note?bookPiece(person,'n',note,`genealogy-note${oldLook()?'':' large'}${broken}`):'')
  +spouses.filter(spouse=>spouse.gender!=='남').map((spouse,index)=>bookPiece(person,'s'+spouses.indexOf(spouse),spousePhrase(spouse,index),broken.trim())).join('')
  +spouses.filter(spouse=>spouse.gender==='남').map(spouse=>bookPiece(person,'s'+spouses.indexOf(spouse),spousePhrase(spouse),broken.trim())).join('')
  +'</section>';
}
// Columns are printed in the book's own order: each father's children stand under
// him, sons by age before daughters, so a person sorts by its ancestors' keys first.
// 형제의 처음 순서: 아들 먼저, 나이순, 출생일을 모르면 뒤(backend/exchange.py sibling_rule과 같은 규칙).
function siblingRule(a,b){
 const rank=p=>p.gender==='남'?0:p.gender==='여'?2:1,born=p=>/^\d{4}/.test(p.birth_date||'')?p.birth_date:'9999';
 return rank(a)-rank(b)||(born(a)<born(b)?-1:born(a)>born(b)?1:0)||a.id-b.id;
}
const columnPart=p=>[p.gender==='여'?1:0,/^\d{4}/.test(p.birth_date||'')?p.birth_date:'9999-99-99',p.id];
// 가계도에서 형제 순서를 바꾼 집(sibling_order)만: 그 사람 → 누구의 처음 자리에 서는가. 바꾼 사람들끼리
// 처음 자리를 서로 바꾸어 쓰므로 가계도·족보책·목록·인쇄가 모두 같은 순서가 되고, 바꾸지 않은 집은
// 여기에 없어 전과 똑같은 계산을 지납니다. tree는 가계도·족보책의 형제 순서, column은 columnKey의 순서에 씁니다.
let siblingStandsKept={persons:null};
function siblingStands(){
 if(siblingStandsKept.persons===book.persons&&siblingStandsKept.relations===book.relations)return siblingStandsKept;
 const kept=siblingStandsKept={persons:book.persons,relations:book.relations,tree:new Map(),column:new Map()};
 if(!book.persons.some(p=>p.sibling_order>0))return kept;
 const {married,hostOf}=spouseHosts(),parentsOf=new Map(),families=new Map();
 for(const r of book.relations)if(r.kind==='parent'){
  if(!parentsOf.has(r.target_id))parentsOf.set(r.target_id,[]);
  parentsOf.get(r.target_id).push(r.source_id);
 }
 for(const p of book.persons){
  const ids=parentsOf.get(p.id);
  if(!ids||hostOf.has(p.id))continue;
  // 가계도처럼 혼인마다 한 집입니다. 배우자가 한 분이면 어머니가 적히지 않은 형제도 같은 집입니다.
  const host=ids.find(id=>!hostOf.has(id))??hostOf.get(ids[0]),mates=married.get(host)||[];
  const key=host+':'+(mates.length>1?ids.find(id=>mates.some(mate=>mate.id===id))||'':'');
  if(!families.has(key))families.set(key,[]);
  families.get(key).push(p);
 }
 for(const kids of families.values()){
  if(kids.filter(p=>p.sibling_order>0).length<2)continue;
  const slots=kids.sort(siblingRule),order=slots.filter(p=>p.sibling_order>0).sort((a,b)=>a.sibling_order-b.sibling_order);
  // 순서를 정한 뒤에 더한 사람은 처음 순서에서 바로 앞인 사람의 뒤에 섭니다.
  slots.forEach((p,at)=>{if(!(p.sibling_order>0))order.splice(at?order.indexOf(slots[at-1])+1:0,0,p);});
  const columns=slots.slice().sort((a,b)=>compareKeys([columnPart(a)],[columnPart(b)]));
  order.forEach((p,at)=>{kept.tree.set(p.id,slots[at]);kept.column.set(p.id,columns[at]);});
 }
 return kept;
}
function siblingCompare(){
 const {tree}=siblingStands();
 return tree.size?(a,b)=>siblingRule(tree.get(a.id)||a,tree.get(b.id)||b):siblingRule;
}
function columnKey(person,byId,fatherOf){
 const path=[],{column}=siblingStands();
 for(let node=person,guard=0;node&&guard<200;guard++){
  path.unshift(columnPart(column.get(node.id)||node));
  node=byId.get(fatherOf.get(node.id));
 }
 return path;
}
function compareKeys(a,b){
 for(let i=0;i<Math.min(a.length,b.length);i++)
  for(let j=0;j<3;j++)if(a[i][j]!==b[i][j])return a[i][j]<b[i][j]?-1:1;
 return a.length-b.length;
}
// Pairs every marriage down to one lineage member (the host) and the partner who
// married in (the guest), which both the book page and the tree need.
function spouseHosts(){
 const byId=new Map(book.persons.map(p=>[p.id,p]));
 const parentTargets=new Set(book.relations.filter(r=>r.kind==='parent').map(r=>r.target_id));
 const surname=clanSurname(),married=new Map(),hostOf=new Map();
 for(const link of book.relations.filter(r=>r.kind==='spouse')){
  const a=byId.get(link.source_id),b=byId.get(link.target_id);
  if(!a||!b)continue;
  const scoreA=lineageScore(a,parentTargets,surname),scoreB=lineageScore(b,parentTargets,surname);
  const [host,guest]=scoreA===scoreB?(a.id<b.id?[a,b]:[b,a]):(scoreA>scoreB?[a,b]:[b,a]);
  if(!married.has(host.id))married.set(host.id,[]);
  married.get(host.id).push({link,guest});
  hostOf.set(guest.id,host.id);
 }
 // 배우자는 혼인 순서대로: 본처가 먼저, 후처가 다음입니다.
 for(const [hostId,items] of married){
  const guestOf=new Map(items.map(item=>[item.link.id,item.guest]));
  married.set(hostId,inMarriageOrder(items.map(item=>item.link)).map(link=>guestOf.get(link.id)));
 }
 return {byId,surname,married,hostOf};
}
// 족보에서 그 사람의 구분: 혼인으로 들어온 사람(配·繼配·壻)과 입양된 사람(系子·養女).
// 이 집안에서 태어난 사람은 비워 둡니다. 족보책과 가계도에 함께 씁니다.
function personRoles(){
 const {byId,married}=spouseHosts(),roles=new Map(),adopted=adoptedIds();
 const hangul=scriptMode==='hangul';
 for(const [hostId,guests] of married){
  const host=byId.get(hostId);
  guests.forEach((guest,index)=>{
   const husband=guest.gender==='남'||(guest.gender==='미상'&&host&&host.gender==='여');
   roles.set(guest.id,husband?(hangul?'사위':'壻'):index===0?(hangul?'본처':'配'):(hangul?'후처':'繼配'));
  });
 }
 for(const id of adopted){
  if(roles.has(id))continue;
  const person=byId.get(id);
  roles.set(id,person&&person.gender==='여'?(hangul?'양녀':'養女'):(hangul?'양자':'系子'));
 }
 return roles;
}
// The list is read the way the book is: generation by generation, and within
// one each father's children together, sons before daughters, eldest first.
// Those who married in take no part in that order: they come after the line's
// own people of their generation, in the order of the spouses they married.
// The book's order is worked out once per book and kept: a list or a search then
// only picks from it. Worked out afresh at every search it took two seconds for
// 300,000 people.
let bookOrderKept={persons:null,list:[],rank:new Map()};
function inBookOrder(people){
 if(bookOrderKept.persons!==book.persons){
  const list=bookOrderOf(book.persons);
  bookOrderKept={persons:book.persons,list,rank:new Map(list.map((p,i)=>[p.id,i]))};
 }
 if(people===book.persons)return bookOrderKept.list.slice();
 const rank=bookOrderKept.rank;
 return people.slice().sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
}
function bookOrderOf(people){
 const {byId,hostOf}=spouseHosts();
 const fatherOf=fatherIndex(byId),keys=new Map();
 const guest=person=>byId.has(hostOf.get(person.id))?1:0;
 const keyOf=person=>{
  if(!keys.has(person.id)){
   const host=byId.get(hostOf.get(person.id));
   keys.set(person.id,host?[...columnKey(host,byId,fatherOf),[1,'',person.id]]:columnKey(person,byId,fatherOf));
  }
  return keys.get(person.id);
 };
 return people.slice().sort((a,b)=>a.generation-b.generation||guest(a)-guest(b)||compareKeys(keyOf(a),keyOf(b)));
}
function fatherIndex(byId){
 const fatherOf=new Map();
 for(const link of book.relations){
  const parent=byId.get(link.source_id);
  if(link.kind==='parent'&&parent&&parent.gender!=='여')fatherOf.set(link.target_id,parent.id);
 }
 return fatherOf;
}
// Which of a person's two names leads, and which follows underneath.
function displayName(person,mode=scriptMode){
 const hanja=person.hanja_name||'',korean=person.korean_name||'';
 return mode==='hangul'
  ?{primary:korean,other:hanja}
  :{primary:hanja||korean,other:hanja?korean:''};
}
// 고르는 목록과 관계 줄에는 한자를 모르는 사람도 알아보도록 두 이름을 함께 적습니다:
// 한자 보기에서는 金永祖(김영조), 한글 보기에서는 김영조(金永祖).
function bothNames(person,mode=scriptMode){
 const {primary,other}=displayName(person,mode);
 return other&&other!==primary?`${primary}(${other})`:primary;
}
// The list card carries the portrait and the same facts the tree card shows, so
// browsing the list feels like reading the book rather than a bare index.
// A person was once called by more than one name: 字, given on coming of age,
// 初名 from childhood, 號. The record carries them as 字 龍鶴, and each is shown
// beside the name and found by a search in either script.
function otherNames(person){
 const found=[];
 // 字·初名·號·諱는 기록에서 따로 선 낱말일 때만 다른 이름 표시로 봅니다. 글 한가운데의 '十字山', '五號嶝',
 // '先考諱璇', '字九月九日生'은 이름이 아닙니다: `김???` 검색에 이런 글이 세 글자 이름으로 섞였습니다(2026-12-13).
 // 初諱·雅號·舊譜諱·改諱·別號·一諱·本字·小字·雄號처럼 앞에 붙는 말은 그대로 다른 이름입니다.
 // 이름도 그 자리에서 끝나야 합니다(뒤에 띄어쓰기·괄호·문장부호·한글이 오거나 글이 끝남).
 // '원문:' 줄은 사진을 그대로 옮긴 것이라 뒷글자가 붙어 있기도 합니다(字安德七 己卯…). 고친 줄에 같은 표시(字 安德)가
 // 이미 있으면 원문 줄의 것은 쓰지 않습니다: 김찬희가 김안덕칠로 `김???`에 걸렸습니다(2026-12-13 사장님).
 const lines=String(person.note||'').split('\n'),raw=line=>/^\s*원문\s*[:：]/.test(line);
 const clean=lines.filter(line=>!raw(line)).join('\n'),cleanKinds=new Set();
 const text=clean+'\n'+lines.filter(raw).join('\n');
 for(const match of text.matchAll(/(?<![^\s(（\[·,，/:：;初雅舊改別兒譜一本小雄])(字|初名|號|諱)\s*([一-鿿]{1,4}|[가-힣]{2,4})(?![^\s)）\]·,，/:：;…。.가-힣])/g)){
  if(match.index<clean.length)cleanKinds.add(match[1]);
  else if(cleanKinds.has(match[1]))continue;
  // '字 卒未詳'(사망일 모름)이나 '九月九日' 같은 날짜는 이름이 아닙니다. 月峯·日新 같은 호는 그대로 둡니다.
  if(/未詳|[卒歿]|미상|모름|[〇○一二三四五六七八九十]\s*[年月日]/.test(match[2]))continue;
  const hanja=/[一-鿿]/.test(match[2])?match[2]:'';
  found.push({kind:match[1],hanja,korean:hanja?readingOf(hanja)||'':match[2]});
 }
 return found;
}
// The family name a person's own name opens with: 김 of 김상석, 제갈 of 제갈지봉.
// A given name is two characters almost without exception.
function familyName(name){
 // 한 칸에 한글과 한자가 붙어 있으면(김시조金始祖) 앞 부분만 봅니다. 전에는 여섯 글자로 보아 성을 `김시`로 읽어,
 // 자 시보가 `김시시보`가 되어 `김***`(네 글자)에 세 글자 이름이 걸렸습니다(2026-12-13).
 const whole=String(name||'').trim(),text=(whole.match(/[가-힣]+|[\u3400-\u9fff\uf900-\ufaff]+/)||[whole])[0];
 return text.length>=4?text.slice(0,2):text.slice(0,1);
}
// Another name is looked for as the whole name it makes with the family name —
// 김용학, 金龍鶴 — as well as by itself.
// 찾기 글자는 사람마다 한 번만 만들어 둡니다(2026-12-12 사장님: 30만 명 족보에서 관계 찾기 칸이
// 한 번 찾는 데 1초). 족보를 다시 받으면 사람도 새로 오므로 저절로 새로 만들고, 한자 읽기
// 사전이 늦게 오면 그때 다시 만듭니다.
const searchKept=new WeakMap();
function searchKeys(person){
 let kept=searchKept.get(person);
 if(!kept||kept.readings!==hanjaReadings){
  const text=searchTextOf(person);
  kept={readings:hanjaReadings,text,bare:text.replace(/\s+/g,''),names:searchNamesOf(person),own:searchOwnNamesOf(person)};
  searchKept.set(person,kept);
 }
 return kept;
}
// 큰 족보는 연 뒤 쉬는 틈에 5천 명씩 미리 만들어 둡니다. 첫 검색이 정리값을 만드느라 늦지 않게.
function warmSearch(){
 const people=book&&book.persons;if(!people||people.length<SEARCH_AS_TYPED)return;
 let at=0;
 const step=()=>{
  if(!book||book.persons!==people)return;
  const end=Math.min(at+5000,people.length);
  for(;at<end;at++)searchKeys(people[at]);
  if(at<people.length)setTimeout(step,0);
 };
 setTimeout(step,500);
}
function searchText(person){return searchKeys(person).text;}
function searchNames(person){return searchKeys(person).names;}
function searchTextOf(person){
 const korean=familyName(person.korean_name),hanja=familyName(person.hanja_name);
 const others=otherNames(person).flatMap(name=>[
  name.korean,name.korean&&korean+name.korean,name.hanja&&hanja+name.hanja]);
 return [person.korean_name,person.hanja_name,person.note,...others].filter(Boolean).join(' ').toLowerCase();
}
// 사람의 이름(한글·한자)만. 자·호·초명·기록은 넣지 않습니다.
function searchOwnNamesOf(person){
 return [person.korean_name,person.hanja_name].filter(Boolean).map(name=>String(name).replace(/\s+/g,'').toLowerCase())
  .flatMap(name=>{const parts=name.match(/[가-힣]+|[\u3400-\u9fff\uf900-\ufaff]+/g)||[];return parts.length>1?[name,...parts]:[name];});
}
function searchNamesOf(person){
 const korean=familyName(person.korean_name),hanja=familyName(person.hanja_name);
 return [person.korean_name,person.hanja_name,...otherNames(person).flatMap(name=>[
  name.korean,name.korean&&korean+name.korean,name.hanja,name.hanja&&hanja+name.hanja])]
  .filter(Boolean).map(name=>String(name).replace(/\s+/g,'').toLowerCase())
  // 한 칸에 한글과 한자가 붙어 들어온 이름(김충태金忠泰)은 한글·한자 부분으로 따로 맞춰 봅니다. 붙은 그대로는
 // 맞춰 보지 않습니다: 윤씨尹氏를 네 글자로 보아 `윤**`(세 글자 이상)에 두 글자 윤씨가 나왔음(2026-12-13 사장님).
  .flatMap(name=>{const parts=name.match(/[가-힣]+|[\u3400-\u9fff\uf900-\ufaff]+/g)||[];return parts.length>1?parts:[name];});
}
// Spaces are not held against a search: 김 용학 finds 김용학.
// 모르는 글자는 엑셀·윈도우 찾기와 같은 규칙으로 찾습니다(2026-12-13 사장님이 정함): `?`는 꼭 한 글자, `*`는
// 글자 수 상관없음(없어도 됨). `윤??`는 세 글자 이름만, `김*웅`은 김웅·김시웅·김시율웅, `윤*`는 윤으로 시작하는
// 이름 모두. 전에는 `*`만 있었고 한 글자 이상이었습니다(2026-12-12).
// 이런 글자가 있으면 이름(한글·한자·자·호·초명 등)에서만, 이름 처음부터 끝까지 맞춰 봅니다.
function hasWildcard(q){return /[*?]/.test(q);}
let searchPattern={q:null,re:null};
function searchWildcard(q){
 if(searchPattern.q!==q){
  const bare=q.replace(/\s+/g,'');
  const body=bare.split('').map(c=>c==='*'?'[^\\s]*':c==='?'?'[^\\s]':c.replace(/[.+^${}()|[\]\\]/g,'\\$&')).join('');
  // 별표만 적었으면 아무것도 가리지 않습니다. 물음표가 있으면 그 글자 수의 이름을 찾습니다.
  searchPattern={q,re:/[^*]/.test(bare)?new RegExp('^'+body+'$'):null};
 }
 return searchPattern.re;
}
// 이름 뒤에 `20세`·`20세대`·`20대`를 붙이면 그 세대의 사람만 찾습니다(2026-12-12 사장님: 성과 끝
// 글자, 몇 세대까지만 기억날 때 — `김*웅 20세`, `김*태 * 5*대*`). 세대에도 같은 규칙을 써서 `5?대`는 50~59세,
// `5*대`는 5세·50~59세·500세…, 혼자 적힌 별표는 건너뜁니다. 세대만 넣어도 그 세대 사람이 모두 나옵니다.
let searchGenerationOf={q:null,rest:'',generation:null};
function searchGeneration(q){
 if(searchGenerationOf.q!==q){
  let generation=null;
  const rest=q.split(/\s+/).filter(word=>{
   const m=word.replace(/\*+$/,'').match(/^([\d*?]*\d[\d*?]*)(세대|세|대)$/);
   if(m&&generation===null){generation=new RegExp('^'+m[1].replace(/\*/g,'\\d*').replace(/\?/g,'\\d')+'$');return false;}
   return !/^\*+$/.test(word);
  }).join(' ');
  searchGenerationOf={q,rest,generation};
 }
 return searchGenerationOf;
}
// namesOnly: 이름(한글·한자)으로만 찾습니다. 인물 목록과 사람 고르는 칸은 자·호·초명을 보이지 않으므로
// 그것으로 걸린 사람이 엉뚱해 보였습니다(2026-12-13 사장님: `김태`에 호 泰軒인 김덕태, `김을`에 호 乙軒인 김태을).
// 자·호가 적힌 가계도·족보책은 전처럼 자·호·초명으로도 찾습니다.
// 검색 결과에는 화면에 드래그 표시가 되는 사람만 나옵니다(2026-12-13 사장님이 정한 원칙). 자·호·초명·기록이
// 보이는 곳(족보책, 기록/생애를 켠 가계도)만 그것으로도 찾고, 인물 목록과 기록/생애를 끈 가계도는 이름으로만.
function searchNamesOnly(){return view==='people'||(view==='tree'&&!treeOptions.note);}
function searchMatches(person,query,namesOnly=false){
 const asked=String(query||'').toLowerCase().trim();
 const {rest:q,generation}=searchGeneration(asked);
 if(generation&&!generation.test(String(person.generation)))return false;
 if(!q)return true;
 if(namesOnly){
  const own=searchKeys(person).own;
  if(hasWildcard(q)){const re=searchWildcard(q);return re?own.some(name=>re.test(name)):true;}
  const bare=q.replace(/\s+/g,'');
  return own.some(name=>name.includes(bare));
 }
 if(hasWildcard(q)){const re=searchWildcard(q);return re?searchNames(person).some(name=>re.test(name)):true;}
 const kept=searchKeys(person);
 return kept.text.includes(q)||kept.bare.includes(q.replace(/\s+/g,''));
}
function personCard(person){
 const photo=latestPhoto(person.id);
 const tone=person.gender==='남'?' male':person.gender==='여'?' female':'';
 const dates=[person.birth_date?shownDate(person.birth_date,person.birth_cal):person.birth_hidden?'출생일 비공개':'출생일 미상',person.death_date?'~ '+shownDate(person.death_date,person.death_cal):''].filter(Boolean).join(' ');
 return `<button type="button" class="person-card${tone}" data-person="${person.id}">`
  +`<span class="person-portrait">${photo?`<img src="${fileSrc(photo,240)}" alt="">`:esc(person.korean_name.slice(0,1))}</span>`
  +'<span class="person-body">'
  +`<strong>${esc(displayName(person).primary)}</strong>`
  +`<span class="person-hanja">${esc(displayName(person).other||'한자명 미등록')}</span>`
  +otherNames(person).map(name=>`<span class="person-other"><i>${esc(name.kind)}</i> ${esc(name.hanja||name.korean)}${name.hanja&&name.korean?` <em>${esc(name.korean)}</em>`:''}</span>`).join('')
  +`<small>${esc(dates)}</small>`
  +`<span class="badge">${person.generation}세대 · ${esc(genderText(person.gender))}</span>`
  +'</span></button>';
}
// The book records one lineage. Whoever married into it is set under their
// spouse as 配, and their own forebears — kept so the marriage can be traced —
// belong to another clan's book, not to a 世 of this one. Anyone whose only
// issue married in is in the record for that reason alone, and so is anyone
// above them.
function outsideTheLine(hostOf){
 const parentsOf=new Map(),childrenOf=new Map();
 for(const link of book.relations){
  if(link.kind!=='parent')continue;
  if(!childrenOf.has(link.source_id))childrenOf.set(link.source_id,[]);
  childrenOf.get(link.source_id).push(link.target_id);
  if(!parentsOf.has(link.target_id))parentsOf.set(link.target_id,[]);
  parentsOf.get(link.target_id).push(link.source_id);
 }
 const outside=new Set(hostOf.keys());
 for(let pass=0;pass<book.persons.length;pass++){
  let grew=false;
  for(const person of book.persons){
   if(outside.has(person.id))continue;
   const children=childrenOf.get(person.id)||[];
   if(!children.length||!children.every(id=>outside.has(id)))continue;
   // Someone with a forebear of this line in the book is of it, whoever they married.
   if((parentsOf.get(person.id)||[]).some(id=>!outside.has(id)))continue;
   outside.add(person.id);
   grew=true;
  }
  if(!grew)break;
 }
 return outside;
}
// How wide each person's column comes out, and how much of a row a sheet has
// room for, taken from a sheet laid out off screen in the same type.
// '31세 660쪽, 36세 702쪽' → 31 → 660, 36 → 702.
function pageBreaks(text){
 const jumps=new Map();
 for(const match of String(text||'').matchAll(/(\d{1,3})\s*(?:세|世)?\D*?(\d{2,5})/g))jumps.set(Number(match[1]),Number(match[2]));
 return jumps;
}
// A column's width depends only on what it says and on the sheet's styles, so
// one measured stays known: in memory by its HTML, and on this PC by a hash of
// it, kept until the styles change. Measuring is what costs — the browser takes
// about half a millisecond to lay out a column, 19 seconds for a book of 23,519.
const entryWidths=new Map();
const WIDTH_STORE='jocbo.bookWidths',WIDTH_STORE_MAX=200000;
let storedWidths=null,widthsChanged=false;
// The styles, and the screen's scale: at 125% the same column can come out a
// pixel wider than at 100%, and the 23,519-person book ran to 4,126 sheets on
// one and 4,138 on the other.
function styleVersion(){
 return [...document.querySelectorAll('link[rel=stylesheet][href*="?v="]')].map(link=>link.href.split('?v=')[1]).join('.')+'@'+devicePixelRatio;
}
// cyrb53: 53 bits, so tens of thousands of columns do not collide.
function widthKey(html){
 let h1=0xdeadbeef^html.length,h2=0x41c6ce57^html.length;
 for(let i=0;i<html.length;i++){const c=html.charCodeAt(i);h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677);}
 h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
 h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
 return (4294967296*(2097151&h2)+(h1>>>0)).toString(36);
}
function loadStoredWidths(){
 if(storedWidths)return;
 storedWidths=new Map();
 try{
  const saved=JSON.parse(localStorage.getItem(WIDTH_STORE)||'null');
  if(saved&&saved.version===styleVersion())storedWidths=new Map(Object.entries(saved.widths));
 }catch{}
}
// 족보책 칸을 재기 전에 그 글자들의 글꼴 조각을 다 받아 둡니다. 한국판(Noto Serif KR)에 없는
// 한자(吕, 𠮷 등)는 대만판·중국판·Jigmo 조각으로 그려지므로, 그런 글자만 골라 그 글꼴들에도
// 따로 묻습니다. 다 묻지 않으면 조각이 늦게 와 칸을 다른 글꼴로 재고, 온 뒤 글자가 바뀌어 튑니다.
// 글자마다 그 글자를 가진 첫 글꼴(한국판→대만판→중국판→Jigmo)에만 묻습니다. 여러 글꼴에 함께
// 물으면 쓰지도 않을 조각(중국판이 그리는 吕의 Jigmo 조각 등)까지 받습니다.
const BOOK_FAMILIES=['Noto Serif KR','Noto Serif TC','Noto Serif SC'];
const fontCover=new Map();
function fontCoverage(family){
 const faces=[...document.fonts].filter(face=>face.family.replace(/["']/g,'')===family);
 const kept=fontCover.get(family);
 if(kept&&kept.faces===faces.length)return kept.codes;
 const codes=new Set();
 for(const face of faces)for(const part of face.unicodeRange.split(',')){
  const [a,b]=part.trim().replace(/^U\+/i,'').split('-').map(h=>parseInt(h,16));
  for(let c=a;c<=(b||a);c++)codes.add(c);
 }
 fontCover.set(family,{faces:faces.length,codes});
 return codes;
}
// 대만판·중국판·Jigmo 목록(합쳐 약 500KB)은 족보에 한국판에 없는 한자가 있을 때만 받습니다.
// 모든 족보가 처음에 받으면 같은 때 받는 한글 글꼴이 늦게 와, 한글이 늦게 바뀌어 보였습니다.
const RARE_FONT_LINKS=[
 ['rareFonts','https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;900&family=Noto+Serif+TC:wght@400;600;700;900&family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@400;600;700;900&display=swap'],
 ['rareJigmo','https://jocbo.pages.dev/fonts/jigmo.css']];
const HANJA_RE=/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]/u;
// Jigmo 목록은 대만판·중국판 목록을 받은 뒤에 받습니다. Jigmo 가 먼저 오면 중국판이 그릴 吕까지
// Jigmo 로 그렸다가 몇 초 뒤 중국판으로 다시 바뀌어, 글자 모양이 두 번 바뀌어 보였습니다.
function loadRareFonts(at=0){
 const [id,href]=RARE_FONT_LINKS[at]||[];
 if(!id||document.getElementById(id))return;
 const link=Object.assign(document.createElement('link'),{rel:'stylesheet',id,href});
 const next=()=>loadRareFonts(at+1);
 link.onload=()=>{link.dataset.ready='1';next();};link.onerror=()=>{link.dataset.failed='1';next();};
 document.head.append(link);
}
function rareFontsFor(text){
 if(document.getElementById('rareFonts')||!HANJA_RE.test(text))return;
 const kr=fontCoverage('Noto Serif KR');
 // 한국판 목록이 없으면(인터넷 없음) 받을 수도 없습니다.
 if(!kr.size)return;
 for(const ch of text){const c=ch.codePointAt(0);if(HANJA_RE.test(ch)&&!kr.has(c)){loadRareFonts();return;}}
}
function bookText(one){
 if(!one)return '';
 return [one.title,one.clan_name,one.bon_gwan,one.branch_name,one.founder,one.lineage,one.description,
  ...one.persons.flatMap(p=>[p.korean_name,p.hanja_name,p.bon_gwan,p.note])].join('\n');
}
// 칸을 재기 전에는 그 목록이 와 있어야 누가 어느 글자를 그리는지 알 수 있으므로 기다리되,
// 인터넷이 느리거나 끊겨도 족보책이 오래 멈추지 않게 3초까지만 기다립니다.
function rareFontsListed(){
 // 받기 시작한 적이 없으면 기다릴 것도 없고, 시작했으면 차례로 받는 목록이 다 올 때까지 기다립니다.
 if(!document.getElementById(RARE_FONT_LINKS[0][0]))return Promise.resolve();
 const ready=()=>RARE_FONT_LINKS.every(([id])=>{const link=document.getElementById(id);return link&&(link.dataset.ready||link.dataset.failed);});
 if(ready())return Promise.resolve();
 return new Promise(done=>{
  const start=Date.now(),wait=()=>ready()||Date.now()-start>3000?done():setTimeout(wait,50);
  wait();
 });
}
async function bookFontsLoad(text){
 // 첫 장 옆의 족보 이름·파·시조·권(始祖 首露王, 卷之一)도 함께 받습니다. 빠지면 책이 나온 뒤
 // 그 글자의 조각이 늦게 와 옆 글씨가 4px 움직였습니다(2026-12-24 웹 공유).
 if(book)text+=[book.title,book.clan_name,book.bon_gwan,book.branch_name,book.founder,book.volume,book.page].join('')+'始祖卷之一二三四五六七八九十派世';
 rareFontsFor(text);
 await rareFontsListed();
 const covers=BOOK_FAMILIES.map(fontCoverage),others=new Map();
 // 한국판 조각 목록을 못 받았으면(인터넷 없음) 따로 물을 것도 없습니다.
 if(covers[0].size)for(const ch of new Set(text)){
  const c=ch.codePointAt(0);
  if(c<0x2E80||covers[0].has(c))continue;
  const at=covers.findIndex(codes=>codes.has(c)),family=at>0?BOOK_FAMILIES[at]:'Jigmo';
  others.set(family,(others.get(family)||'')+ch);
 }
 const asks=['400','700'].flatMap(weight=>[
  document.fonts.load(`${weight} 11px "Noto Serif KR"`,text),
  ...[...others].map(([family,chars])=>document.fonts.load(`${weight} 11px "${family}"`,chars))]);
 return Promise.all(asks.map(ask=>ask.catch(()=>{})));
}
function saveStoredWidths(){
 if(!widthsChanged)return;
 widthsChanged=false;
 // The book's type is fetched from the web. Where a piece of it could not be
 // had (no connection), the columns were laid out in another face: right for
 // now, but not kept, or they would be wrong once the type comes.
 if([...document.fonts].some(face=>face.status==='error'))return;
 // Too many kept from books long gone: start again rather than grow without end.
 if(storedWidths.size>WIDTH_STORE_MAX)storedWidths=new Map([...storedWidths].slice(-WIDTH_STORE_MAX/2));
 try{localStorage.setItem(WIDTH_STORE,JSON.stringify({version:styleVersion(),widths:Object.fromEntries(storedWidths)}));}catch{}
}
function knownWidth(html){
 if(entryWidths.has(html))return entryWidths.get(html);
 loadStoredWidths();
 const kept=storedWidths.get(widthKey(html));
 if(kept!==undefined)entryWidths.set(html,kept);
 return kept;
}
const bookSheet=inner=>`<article class="book-page traditional-book"><aside class="genealogy-side"></aside><aside class="genealogy-branch"></aside><div class="genealogy-body">${inner}</div></article>`;
const bookRow=inner=>`<section class="genealogy-generation"><h3>世</h3><div class="genealogy-entries">${inner}</div></section>`;
// How much of a row a sheet has room for, from a sheet laid out off screen.
function bookRoom(){
 const probe=document.createElement('div');
 probe.style.cssText='position:absolute;left:-20000px;top:0;visibility:hidden';
 probe.innerHTML=bookSheet(Array.from({length:BOOK_ROWS},()=>bookRow('')).join(''));
 document.body.append(probe);
 const room=Math.max(120,Math.floor(probe.querySelector('.genealogy-entries').clientWidth));
 probe.remove();
 return room;
}
// Lays out the columns not yet known, a hundred to a row (thousands in one row
// took the browser three times as long, for the same widths), each in the first
// of a sheet's BOOK_ROWS rows, as tall as it is in the book.
// The book's type comes in pieces, each fetched the first time one of its
// characters is set; until it arrives the browser lays the text out in another
// face, and a width taken then is wrong — the same book came out at 4,138
// sheets one time and 4,198 the next. So the widths are read only once every
// piece the columns asked for is in.
async function measureBookEntries(htmls){
 const unknown=[...new Set(htmls)].filter(html=>knownWidth(html)===undefined);
 if(!unknown.length)return;
 const probe=document.createElement('div');
 probe.style.cssText='position:absolute;left:-20000px;top:0;visibility:hidden';
 const rest=Array.from({length:BOOK_ROWS-1},()=>bookRow('')).join('');
 const sheets=[];
 for(let at=0;at<unknown.length;at+=100)sheets.push(bookSheet(bookRow(unknown.slice(at,at+100).join(''))+rest));
 probe.innerHTML=sheets.join('');
 // Asking for the very characters these columns hold fetches every piece they
 // need, in both weights the sheet sets; waiting on the page's fonts alone let
 // a piece asked for by the layout slip past.
 const text=probe.textContent;
 await bookFontsLoad(text);
 await document.fonts.ready;
 document.body.append(probe);
 probe.querySelectorAll('[data-book-person]').forEach((one,index)=>{
  const width=Math.ceil(one.getBoundingClientRect().width);
  entryWidths.set(unknown[index],width);
  storedWidths.set(widthKey(unknown[index]),width);
 });
 widthsChanged=true;
 probe.remove();
}
// 한 장 폭보다 긴 기록(2026-12-13: 고객 족보 4,126장 중 89장에서 글씨가 잘림)은 다음 장으로 이어
// 싣습니다. 줄 사이에서만 끊도록, 줄마다 오른쪽 끝에서 떨어진 자리를 재어 끊을 곳을 정합니다.
const entryCuts=new Map();
// 이어진 장의 첫 줄도 보통 기록처럼 장 오른쪽 선에서 띄웁니다(2026-12-13 사장님: 선에 붙어 보임).
const BOOK_RUN_PAD=4;
// 한 기록에서 줄마다의 자리(기록 오른쪽 끝에서 떨어진 거리). scale은 화면 배율입니다.
function entryRows(one,scale=1){
 const box=one.getBoundingClientRect();
 const lines=[];
 const walk=document.createTreeWalker(one,NodeFilter.SHOW_TEXT);
 for(let node;(node=walk.nextNode());){
  const range=document.createRange();range.selectNodeContents(node);
  // 한 칸에 가로로 넣은 숫자(23)는 상자가 좁고 줄 가운데에서 비켜 있어 줄 자리를 셀 때 뺍니다.
  if(node.parentElement.classList.contains('num-across'))continue;
  for(const r of range.getClientRects())if(r.width)lines.push((box.right-(r.left+r.right)/2)/scale);
 }
 // 줄은 가운데 자리로 가립니다. 글자 상자(15px)가 줄 간격(13.5px)보다 넓어 이웃 줄 상자가
 // 겹치므로, 상자 끝으로 줄 사이를 찾으면 줄 한가운데를 자름(2026-12-13 사장님 창).
 // 한 줄 안에서도 한자·한글·숫자 조각의 가운데가 3~5px씩 달라, 줄 간격(13.5px 이상)의 절반보다
 // 가까운 조각은 한 줄로 묶습니다.
 lines.sort((a,b)=>a-b);
 const rows=[];
 for(const c of lines){const last=rows[rows.length-1];if(last&&c-last.lo<=7)last.hi=c;else rows.push({lo:c,hi:c});}
 return rows;
}
function cutsFrom(rows,width,room){
 // 장마다 들어갈 만큼 줄을 채우고, 두 줄 사이의 한가운데에서 끊어 다음 줄부터 다음 장에 싣습니다.
 // 이어진 장은 오른쪽 여백(BOOK_RUN_PAD)만큼 덜 싣습니다.
 const cuts=[0];
 while(width-cuts[cuts.length-1]+(cuts.length>1?BOOK_RUN_PAD:0)>room){
  const from=cuts[cuts.length-1],fits=from?room-BOOK_RUN_PAD:room;
  let cut=0;
  for(let j=0;j+1<rows.length;j++){
   const mid=Math.floor((rows[j].hi+rows[j+1].lo)/2);
   if(mid-from>fits)break;
   if(rows[j].lo>from)cut=mid;
  }
  cuts.push(cut>from+room/4?cut:from+fits);
 }
 return cuts;
}
// 이어 싣는 기록은 이 장에 들 줄만 보이게, 앞뒤 장에 실린 줄은 가립니다.
const pieceRight=(cuts,piece)=>(piece?BOOK_RUN_PAD:0)-cuts[piece];
const pieceClip=(cuts,piece)=>`inset(0 ${cuts[piece]}px 0 ${piece+1<cuts.length?`calc(100% - ${cuts[piece+1]}px)`:'0px'})`;
async function measureBookCuts(htmls,room){
 const unknown=[...new Set(htmls)].filter(html=>!entryCuts.has(html)&&(knownWidth(html)||0)>room);
 if(!unknown.length)return;
 const probe=document.createElement('div');
 probe.style.cssText='position:absolute;left:-20000px;top:0;visibility:hidden';
 const rest=Array.from({length:BOOK_ROWS-1},()=>bookRow('')).join('');
 probe.innerHTML=unknown.map(html=>bookSheet(bookRow(html)+rest)).join('');
 await bookFontsLoad(probe.textContent);
 await document.fonts.ready;
 document.body.append(probe);
 probe.querySelectorAll('[data-book-person]').forEach((one,index)=>{
  entryCuts.set(unknown[index],cutsFrom(entryRows(one),Math.ceil(one.getBoundingClientRect().width),room));
 });
 probe.remove();
}
// The book, made a group of 世 rows at a time: BOOK_ROWS rows to a sheet, the
// last row of a group repeated as the first of the next. A group needs only its
// own people's widths, so each group's sheets are handed to add() as soon as
// they are made — the first sheets show at once and the rest follow while the
// reader reads — with a pause between groups and within a long measuring so the
// page keeps answering. Returns the number of sheets, or 0 when there is nothing
// to print; stops early, returning null, once cancelled() says so.
// 읽는 사람이 마지막으로 스크롤·입력·누른 때. 족보책을 만드는 일은 이때부터 READER_REST만큼 쉽니다.
let readerBusyAt=-Infinity;
const READER_REST=300;
['wheel','keydown','pointerdown','input','touchmove'].forEach(type=>addEventListener(type,()=>{readerBusyAt=performance.now();},{capture:true,passive:true}));
// 한 장에서 자녀마다 바로 위(오른쪽부터 가장 가까운 칸)가 제 부모이고, 첫 자녀가 부모와 나란히 시작하는지.
function underParents(rows,spot,parentOf){
 for(const [generation,row] of rows){
  const above=(rows.get(generation-1)||[]).map(p=>[spot.get(p.id),p.id]).sort((a,b)=>a[0]-b[0]),begun=new Set();
  for(const [r,id] of row.map(p=>[spot.get(p.id),p.id]).sort((a,b)=>a[0]-b[0])){
   const parent=parentOf.get(id);
   if(!spot.has(parent))continue;
   let over;
   for(const [from,who] of above){if(from>r+0.5)break;over=who;}
   if(over!==parent||!begun.has(parent)&&Math.abs(spot.get(parent)-r)>0.5)return false;
   begun.add(parent);
  }
 }
 return true;
}
// 본보기 장(guide)의 위아래 관계를 그대로 두고 한 장 안에 다시 세웁니다: 나란히 시작하던 칸은 나란히, 아래에 있던
// 칸은 아래에, 앞 집안의 자녀는 다음 어른보다 오른쪽에. 한 장을 넘으면 null.
function keepUnder(rows,guide,widthOf,room){
 const sorted=new Map([...rows].map(([g,row])=>[g,[...row].sort((a,b)=>guide.get(a.id)-guide.get(b.id))]));
 const gens=[...sorted.keys()].sort((a,b)=>a-b),spot=new Map();
 for(const row of sorted.values())for(const p of row)spot.set(p.id,0);
 for(let moved=true;moved;){
  moved=false;
  const push=(id,r)=>{if(r>spot.get(id)+0.01){spot.set(id,r);moved=true;}};
  for(const g of gens){
   const row=sorted.get(g),below=sorted.get(g+1)||[];
   for(let n=1;n<row.length;n++)push(row[n].id,spot.get(row[n-1].id)+widthOf(row[n-1].id));
   let k=0;
   for(const up of row){
    const from=guide.get(up.id);
    for(;k<below.length&&guide.get(below[k].id)<from-0.5;k++);
    if(k)push(up.id,spot.get(below[k-1].id)+widthOf(below[k-1].id));
    const kid=below[k];
    if(!kid)continue;
    push(kid.id,spot.get(up.id));
    if(Math.abs(guide.get(kid.id)-from)<=0.5)push(up.id,spot.get(kid.id));
   }
  }
  for(const row of sorted.values()){const end=row[row.length-1];if(spot.get(end.id)+widthOf(end.id)>room)return null;}
 }
 return spot;
}
// 아버지와 첫 자녀를 나란히 세울 자리가 모자란 장은 그 장의 글만 조금 좁힙니다(ux.css의 data-tight): 1~2는 줄간격만,
// 3~5는 기록 글자도 0.5px, 1px, 1포인트 작게. 이름 크기와 손님이 편집한 글자·줄간격은 그대로입니다
// (2026-12-19 사장님: 지금 실린 쪽에서 다음 쪽으로 넘어가면 안 됨).
const TIGHT=5,tightHTML=(html,level)=>html.replace('<section class="genealogy-person"',`<section class="genealogy-person" data-tight="${level}"`);
// 한자 보기에서 정한 장(guide)과 자리를 따라 한글 칸을 놓습니다. 한글이 더 길면 같은 장 안에서 왼쪽으로만 밀고,
// 그 장의 한 줄에 도저히 다 들어가지 않을 때만 그 장의 사람들을 따로 나누어 장을 늘립니다.
// settled: 좁혀서 나란히 세운 장(장 차례 → 자리). loose: 아직 어긋난 장을 여기에 모읍니다.
function followSheets(group,guide,guideWidth,widthOf,room,parentOf,layOut,settled,loose){
 const spans=new Map(),joined=new Set();
 let last=0;
 for(const p of group){
  if(!guide.has(p.id))continue;
  const from=Math.floor(guide.get(p.id)/room),to=Math.floor((guide.get(p.id)+guideWidth(p.id)-1)/room);
  if(!spans.has(from))spans.set(from,[]);
  spans.get(from).push(p);
  // 여러 장에 걸친 긴 기록이 있으면 그 장들은 한 덩어리로 다룹니다.
  for(let n=from;n<to;n++)joined.add(n);
  last=Math.max(last,to);
 }
 const at=new Map();
 let out=0;
 for(let sheet=0;sheet<=last;sheet++){
  const people=[...(spans.get(sheet)||[])],start=sheet;
  while(joined.has(sheet))people.push(...(spans.get(++sheet)||[]));
  if(!people.length)continue;
  const rows=new Map();
  for(const p of people){if(!rows.has(p.generation))rows.set(p.generation,[]);rows.get(p.generation).push(p);}
  const fits=start===sheet&&[...rows.values()].every(row=>row.reduce((sum,p)=>sum+widthOf(p.id),0)<=room);
  if(!fits){
   const own=layOut(new Set(people.map(p=>p.id)));
   let reach=0;
   for(const [id,r] of own){at.set(id,out*room+r);reach=Math.max(reach,r+widthOf(id));}
   out+=Math.max(1,Math.ceil(reach/room));
   continue;
  }
  const spot=new Map();
  for(const generation of [...rows.keys()].sort((a,b)=>a-b)){
   const row=rows.get(generation).sort((a,b)=>guide.get(a.id)-guide.get(b.id));
   let end=0;
   for(const p of row){
    // 부모가 밀리면 그 아래 자녀도 부모 자리부터 섭니다.
    const parent=parentOf.get(p.id),under=spot.has(parent)&&guide.get(p.id)>=guide.get(parent)?spot.get(parent):0;
    const r=Math.max(end,under,guide.get(p.id)-start*room);
    spot.set(p.id,r);end=r+widthOf(p.id);
   }
   for(let n=row.length-1,edge=room;n>=0;n--){
    const r=Math.min(spot.get(row[n].id),edge-widthOf(row[n].id));
    spot.set(row[n].id,r);edge=r;
   }
  }
  // 자녀의 칸이 길어져 왼쪽으로 밀리면 아버지가 첫 자녀 위에 서지 못합니다(2026-12-19 손님 메일).
  // 그런 장만 다시 세우고(settled), 좁혀도 한 장에 들어가지 않으면 제 폭대로 장을 나눕니다. 맞는 장은 그대로 둡니다.
  if(!underParents(rows,spot,parentOf)){
   const done=settled.get(start);
   if(done){
    for(const [id,r] of done)at.set(id,out*room+r);
    out++;
    continue;
   }
   loose.push({start,people,rows});
   const own=layOut(new Set(people.map(p=>p.id)));
   let reach=0;
   for(const [id,r] of own){at.set(id,out*room+r);reach=Math.max(reach,r+widthOf(id));}
   out+=Math.max(1,Math.ceil(reach/room));
   continue;
  }
  for(const [id,r] of spot)at.set(id,out*room+r);
  out++;
 }
 return at;
}
// 이름이 길거나 크게 키워 이름 밑에 쪽 번호를 적을 자리가 없으면 적지 않습니다(칸 높이 155px).
function roomForLink(person,surname,adopted){
 const name=lineName(person,surname),hangul=scriptMode==='hangul',step=textStep();
 const tall=(key,text)=>{const chars=runsOn(person,key,text)||[];return Array.from(bareText(text)).reduce((sum,_,i)=>sum+((chars[i]?.[0]||NAME_BASE[key])+step)*(1+(chars[i]?.[1]||0)/100),0);};
 const lead=hangul||adopted.has(person.id)?'두자':'子';
 return tall('p',lead)+4+tall('m',(hangul?name.korean:name.hanja)||'')+tall('w',(hangul?name.hanja:name.korean)||'')+((linkLook(person)[0]||LINK_BASE)+step)*1.15*(book.volume?2:1)<=136.5;
}
async function makeBook(people,add,cancelled=()=>false){
 // A pause that lets the page answer the reader, by a message to itself rather
 // than a timer: the browser slows a covered window's timers to one a minute,
 // and the book stopped at 255 of 4,138 sheets while another window was on top.
 // 읽는 사람이 스크롤하거나 글자를 넣는 동안에는 쉬었다가, 손을 뗀 뒤 0.3초가 지나면 이어 만듭니다
 // (2026-12-13 사장님: 30만 명 족보책을 만드는 동안 가족 관계 칸에서 화면이 흔들리고 입력이 막힘).
 const pause=async()=>{
  await new Promise(done=>{const channel=new MessageChannel();channel.port1.onmessage=()=>done();channel.port2.postMessage(0);});
  // 작은 족보는 0.1초면 다 만들므로 기다리지 않습니다: 단추를 누른 뒤 책이 늦게 바뀌었습니다(2026-12-17 사장님).
  while(book?.persons.length>3000&&performance.now()-readerBusyAt<READER_REST)await new Promise(done=>setTimeout(done,READER_REST-(performance.now()-readerBusyAt)+10));
 };
 const {byId,surname,married,hostOf}=spouseHosts();
 bookHostOf=hostOf;
 const printed=outsideTheLine(hostOf);
 const fatherOf=fatherIndex(byId);
 const keys=new Map(book.persons.map(p=>[p.id,columnKey(p,byId,fatherOf)]));
 const columns=people.filter(p=>!printed.has(p.id)).sort((a,b)=>compareKeys(keys.get(a.id),keys.get(b.id)));
 bookWork={done:0,total:columns.length};
 if(!columns.length)return 0;
 let first=Infinity,last=-Infinity;
 for(const p of columns){first=Math.min(first,p.generation);last=Math.max(last,p.generation);}
 const volume=book.volume?bookWord(`卷之${hanjaNumber(book.volume)}`,`${book.volume}권`):'';
 const origin=book.founder?bookWord('始祖 '+book.founder,'시조 '+scriptText(book.founder)):'';
 const jumps=pageBreaks(book.page_breaks);
 const adopted=adoptedIds();
 bookEntryOf=person=>personEntry(person,married.get(person.id)||[],surname,adopted);
 const entryHTML=new Map(columns.map(p=>[p.id,bookEntryOf(p)]));
 const room=bookRoom();
 // 이어 싣는 기록은 앞 장들을 통째로 차지하고, 마지막 장에서는 남은 줄 폭만큼 차지합니다.
 const widthIn=htmlOf=>id=>{
  const html=htmlOf.get(id),width=knownWidth(html)||40,cuts=entryCuts.get(html);
  return cuts&&cuts.length>1?(cuts.length-1)*room+width-cuts[cuts.length-1]+BOOK_RUN_PAD:width;
 };
 const widthOf=widthIn(entryHTML);
 // 한글 보기는 한자 보기와 같은 장에 같은 사람을 싣습니다(2026-12-17 사장님: 한글로 바꾸면 지숙·상석이 다음 장으로
 // 밀려 구조가 어긋남). 그래서 한자로 적은 칸도 만들어 그 폭으로 장을 나눕니다. 아주 큰 족보는 시간이 두 배로
 // 들어 한글 폭만으로 나눕니다.
 const written=(script,breaks)=>{
  const was=[scriptMode,noteBreaks],made=new Map();
  scriptMode=script;noteBreaks=breaks;
  try{for(const p of columns)made.set(p.id,bookEntryOf(p));}finally{[scriptMode,noteBreaks]=was;}
  return made;
 };
 const guideHTML=scriptMode==='hangul'&&book.persons.length<=30000?written('hanja',noteBreaks):null;
 // 기록 항목마다 줄바꿈을 켜도 끈 때와 같은 장에 같은 사람을 싣습니다(2026-12-17 사장님: 체크하면 자리가 남는데도
 // 지숙 집안이 다음 장으로 넘어감). 큰 족보는 여는 시간이 늘어 전처럼 나눕니다.
 const plainHTML=noteBreaks&&book.persons.length<=3000?written('hanja',false):null;
 // Whose column each one hangs under: the father, or else the parent on record
 // — through the one they married where that parent married into the line.
 const inBook=new Set(columns.map(p=>p.id)),parentOf=new Map();
 const parentLinks=new Map();
 for(const r of book.relations)if(r.kind==='parent'){
  if(!parentLinks.has(r.target_id))parentLinks.set(r.target_id,[]);
  parentLinks.get(r.target_id).push(r);
 }
 for(const person of columns){
  let parent=fatherOf.get(person.id);
  if(!inBook.has(parent)){
   const link=(parentLinks.get(person.id)||[]).find(r=>inBook.has(r.source_id)||inBook.has(hostOf.get(r.source_id)));
   parent=link?(inBook.has(link.source_id)?link.source_id:hostOf.get(link.source_id)):undefined;
  }
  if(inBook.has(parent)&&parent!==person.id)parentOf.set(person.id,parent);
 }
 // Brothers and sisters as the book sets them: sons eldest first, then daughters.
 // 가계도에서 순서를 바꾼 집은 그 순서대로.
 const bySiblings=siblingCompare();
 const childrenOf=new Map();
 for(const person of columns){
  if(!parentOf.has(person.id))continue;
  if(!childrenOf.has(parentOf.get(person.id)))childrenOf.set(parentOf.get(person.id),[]);
  childrenOf.get(parentOf.get(person.id)).push(person);
 }
 const byGeneration=new Map();
 for(const p of columns){
  if(!byGeneration.has(p.generation))byGeneration.set(p.generation,[]);
  byGeneration.get(p.generation).push(p);
 }
 // Each sheet is printed on paper of its own, headed with the page of the
 // printed book it stands for (617, 618, …) and when it was printed, and footed
 // with its place among the sheets. The browser's own lines — the app's title,
 // its address — are left off the paper.
 // Numbered from the book's first page one sheet at a time, except where the
 // printed book jumps as a generation begins (31세 660쪽): the sheet that
 // opens with that generation takes that page, and the count goes on from it.
 let number=parseInt(book.page,10),count=0;
 const links={next:new Map(),prev:new Map()},lastSheet=new Map();
 if(!bookStore.total)bookLinks={next:new Map(),prev:new Map()};
 const pageLabel=()=>Number.isFinite(number)?[...(book.volume?[`${book.volume}권`]:[]),String(number)]:[`${count}쪽`];
 // Traditional pages hold six 世 rows and repeat the last one as the next page's
 // first row, so the linking generation appears on both sheets.
 for(let top=first;top<=last;top+=BOOK_ROWS-1){
  // The first row repeats the previous sheet's last generation, so a sheet with
  // nothing below that row would only reprint what the reader already has.
  // — unless the printed book picks the line up again on a page of its own at
  // that generation (31세 660쪽): that page is made even before anyone below
  // it is entered, as the book has it.
  let below=false;
  for(let g=top+1;g<top+BOOK_ROWS;g++)if(byGeneration.has(g))below=true;
  if(top>first&&!below&&!jumps.has(top))break;
  const inGroup=p=>p.generation>=top&&p.generation<top+BOOK_ROWS;
  // 마지막 세대가 다음 장들에서 다시 시작하는지.
  const turn=top+BOOK_ROWS-1;
  let continues=jumps.has(turn)&&turn<=last;
  for(let g=turn+1;g<turn+BOOK_ROWS;g++)if(byGeneration.has(g))continues=true;
  const group=[];
  for(let g=top;g<top+BOOK_ROWS;g++)for(const p of byGeneration.get(g)||[])group.push(p);
  // This group's columns measured, 50 at a time with a pause between, so the
  // page keeps answering the reader's scrolling while a large group is measured.
  const htmls=group.map(p=>entryHTML.get(p.id));
  // 남은 시간 어림(인쇄 미리보기): 칸 재기가 가장 오래 걸리므로 잰 사람 수로 셉니다. 앞 묶음의 마지막
  // 세대를 다시 싣는 첫 줄은 이미 센 사람이라 빼고 셉니다.
  const repeated=top>first?(byGeneration.get(top)||[]).length:0;
  // 한 번에 50명씩: 500명씩(2026-12-12)은 한 번 잴 때 화면이 0.3~1초씩 멈춰, 30만 명 족보책을 만드는 동안
  // 화면이 흔들리고 입력이 막혔습니다(2026-12-13 사장님). 첫 장이 뜨는 때는 같았습니다(6초).
  const BATCH=50;
  for(let at=0;at<htmls.length;at+=BATCH){
   await measureBookEntries(htmls.slice(at,at+BATCH));
   // 진행의 절반은 재기, 절반은 장 만들기(2026-12-13 사장님 창: 재기만 셈해 30만 명에서 재기가 끝난 뒤
   // 장을 만드는 몇 분 동안 `약 1초 남음`이 계속 나옴).
   bookWork.done+=0.5*Math.max(0,Math.min(at+BATCH,htmls.length)-Math.max(at,repeated));
   await pause();if(cancelled())return null;
  }
  await measureBookCuts(htmls,room);
  for(const htmlOf of [guideHTML,plainHTML])if(htmlOf){
   const guides=group.map(p=>htmlOf.get(p.id));
   for(let at=0;at<guides.length;at+=BATCH){
    await measureBookEntries(guides.slice(at,at+BATCH));
    await pause();if(cancelled())return null;
   }
   await measureBookCuts(guides,room);
   if(cancelled())return null;
  }
  // Each person's column stands where the book would set it: the first child
  // begins under the parent and brothers and sisters follow to the left, each
  // with all of their line below them. The next brother starts only past the
  // whole of the one before, so every column sits under its own parent and no
  // cousin wanders in under an uncle.
  group.sort((a,b)=>compareKeys(keys.get(a.id),keys.get(b.id)));
  const layOut=(widthOf,members)=>{
   const at=new Map(),blocks=new Map();
   const kidsOf=person=>(childrenOf.get(person.id)||[]).filter(kid=>members.has(kid.id)).sort(bySiblings);
   const block=person=>{
    if(!blocks.has(person.id)){
     blocks.set(person.id,widthOf(person.id));
     blocks.set(person.id,Math.max(widthOf(person.id),kidsOf(person).reduce((sum,kid)=>sum+block(kid),0)));
    }
    return blocks.get(person.id);
   };
   // A column is never cut between two sheets: one that would cross the edge of
   // a sheet starts on the next, and so does a whole family that would fit on one.
   // 한 장보다 긴 기록은 장의 첫머리에서 시작해 다음 장으로 이어집니다.
   const fits=(r,w)=>w>room?r%room===0:Math.floor(r/room)===Math.floor((r+w-1)/room);
   const next=r=>Math.ceil(r/room)*room;
   const place=(person,r)=>{
    const w=widthOf(person.id),whole=block(person);
    if(whole<=room?!fits(r,whole):!fits(r,w))r=next(r);
    at.set(person.id,r);
    const kids=kidsOf(person);
    let end=r;
    kids.forEach(kid=>{end=place(kid,end);});
    // Children that had to start on the next sheet take their parent with them.
    const under=kids.length?at.get(kids[0].id):r;
    if(under>r&&fits(under,w))at.set(person.id,under);
    return Math.max(at.get(person.id)+w,end);
   };
   let end=0;
   group.filter(p=>members.has(p.id)&&!members.has(parentOf.get(p.id)))
    .forEach(root=>{end=place(root,end);});
   return at;
  };
  const everyone=new Set(group.map(p=>p.id));
  // 본보기 장 구성(guide)을 따르되, 기록이 꽉 차 그러면 장이 늘어나는 묶음은 제 폭대로 나눈 것을 그대로 씁니다.
  const sheetsIn=(spots,width)=>{let most=0;for(const [id,r] of spots)most=Math.max(most,r+width(id));return Math.ceil(most/room);};
  // 돌려주는 것: at 자리, width 폭, html 칸(좁힌 장의 사람은 좁힌 것). 그만두었으면 null.
  const following=async(guide,htmlOf,width)=>{
   const own={at:layOut(width,everyone),width,html:id=>htmlOf.get(id)};
   if(!guide)return own;
   const settled=new Map(),tight=new Map();
   const follow=loose=>followSheets(group,guide.at,guide.width,width,room,parentOf,members=>layOut(width,members),settled,loose);
   let left=[],at=follow(left);
   for(let level=0;level<=TIGHT&&left.length;level++){
    const html=id=>level?tightHTML(htmlOf.get(id),level):htmlOf.get(id),now=level?id=>knownWidth(html(id))||40:width;
    if(level){
     const htmls=left.flatMap(sheet=>sheet.people.map(p=>html(p.id)));
     for(let n=0;n<htmls.length;n+=BATCH){
      await measureBookEntries(htmls.slice(n,n+BATCH));
      await pause();if(cancelled())return null;
     }
    }
    left=left.filter(({start,people,rows})=>{
     let spot=layOut(now,new Set(people.map(p=>p.id)));
     if(people.some(p=>spot.get(p.id)+now(p.id)>room)){
      spot=keepUnder(rows,guide.at,now,room);
      if(!spot||!underParents(rows,spot,parentOf))return true;
     }
     settled.set(start,spot);
     if(level)for(const p of people)tight.set(p.id,html(p.id));
     return false;
    });
   }
   if(settled.size)at=follow([]);
   const same={at,width:id=>tight.has(id)?knownWidth(tight.get(id)):width(id),html:id=>tight.get(id)||htmlOf.get(id)};
   return sheetsIn(same.at,same.width)<=sheetsIn(own.at,own.width)?same:own;
  };
  const plain=plainHTML?await following(null,plainHTML,widthIn(plainHTML)):null;
  const guide=guideHTML?await following(plain,guideHTML,widthIn(guideHTML)):plain;
  if(guideHTML&&!guide)return null;
  const shown=await following(guide,entryHTML,widthOf);
  if(!shown)return null;
  const at=shown.at;
  let reach=0;
  for(const [id,r] of at)reach=Math.max(reach,r+shown.width(id));
  // Who stands on which sheet and in which row, sorted out in one pass.
  const onSheet=new Map();
  for(const p of group){
   if(!at.has(p.id))continue;
   const cuts=entryCuts.get(shown.html(p.id))||[0];
   cuts.forEach((_,piece)=>{
    const cell=`${Math.floor(at.get(p.id)/room)+piece}:${p.generation}`;
    if(!onSheet.has(cell))onSheet.set(cell,[]);
    onSheet.get(cell).push({p,piece});
   });
  }
  // What will not go on one sheet runs on over the next, the rows repeated.
  // 100장 만들 때마다 바로 화면에 붙이고 차례를 넘깁니다(2026-12-12: 30만 명은 한 묶음이 수천 장이라,
  // 다 만든 뒤에 붙이느라 20,188장에서 몇 분씩 화면이 멈췄음).
  let made=[];
  const putMade=async()=>{
   if(!made.length)return true;
   if(cancelled())return false;
   add(made.join(''),count);made=[];
   await pause();
   return !cancelled();
  };
  const sheets=Math.max(1,Math.ceil(reach/room)),fresh=0.5*Math.max(0,group.length-repeated),before=bookWork.done;
  for(let sheet=0;sheet<sheets;sheet++){
   bookWork.done=before+fresh*sheet/sheets;
   const rows=[],here=[];
   let any=false;
   for(let offset=0;offset<BOOK_ROWS;offset++){
    const generation=top+offset;
    const linked=offset===0&&top>first?'prev':offset===BOOK_ROWS-1&&continues?'next':'';
    const entries=(onSheet.get(`${sheet}:${generation}`)||[])
     .map(({p,piece})=>{
      any=true;
      const html=shown.html(p.id),cuts=entryCuts.get(html);
      const style=cuts&&cuts.length>1
       ?`right:${pieceRight(cuts,piece)}px;clip-path:${pieceClip(cuts,piece)}`
       :`right:${at.get(p.id)-sheet*room}px`;
      if(linked&&!piece)here.push([linked,p.id]);
      const placed=html.replace('<section class="genealogy-person"',`<section class="genealogy-person placed"${cuts&&cuts.length>1?` data-piece="${piece}"`:''} style="${style}"`);
      return linked&&!piece&&roomForLink(p,surname,adopted)?placed.replace(/<\/section>$/,`<small class="book-link" data-run="q" data-link="${linked}" style="${linkCSS(p)}"></small></section>`):placed;
     }).join('');
    rows.push(`<section class="genealogy-generation"><h3>${scriptMode==='hangul'?evenText(generation+'세'):hanjaNumber(generation)+'世'}</h3><div class="genealogy-entries">${entries}</div></section>`);
   }
   if(!any&&sheet>0)continue;
   // The first sheet carries the book's name and its 파 in two columns at the
   // right, as the book opens; every sheet after it carries them at the left
   // in one column, the name above the 파, and keeps only the 世 at its right.
   const branch=esc(scriptText(book.branch_name||book.bon_gwan||''));
   const margin=count
    ?`<aside class="genealogy-margin"><strong>${esc(scriptText(book.title))}</strong>${branch?`<b>${branch}</b>`:''}${volume?`<span>${scriptMode==='hangul'?evenText(volume):esc(volume)}</span>`:''}${origin?`<small>${esc(origin)}</small>`:''}</aside>`
    :`<aside class="genealogy-side"><strong>${esc(scriptText(book.title))}</strong>${volume?`<span>${scriptMode==='hangul'?evenText(volume):esc(volume)}</span>`:''}${origin?`<small>${esc(origin)}</small>`:''}</aside><aside class="genealogy-branch">${branch}</aside>`;
   if(count)number+=1;
   if(sheet===0&&jumps.has(top))number=jumps.get(top);
   count+=1;
   for(const [kind,id] of here){
    if(kind==='next')lastSheet.set(id,pageLabel());
    else{links.next.set(id,pageLabel());if(lastSheet.has(id))links.prev.set(id,lastSheet.get(id));}
   }
   // The count of all the sheets is written in once the last one is made.
   // data-no: 몇째 장인지. 인쇄용 창은 맡은 장보다 앞의 장을 버리므로 자리 순서로는 셀 수 없습니다.
   made.push(`<section class="book-sheet" data-no="${count}"><div class="sheet-head">`
    +`<span class="sheet-page">${Number.isFinite(number)?number:''}</span><span class="sheet-date">${sheetStampNow}</span></div>`
    +`<article class="book-page traditional-book${count>1?' margin-left':''}${count%2===0?' even-sheet':''}">${margin}<div class="genealogy-body">${rows.join('')}</div></article>`
    +`<div class="sheet-foot">${count} / …</div></section>`);
   if(made.length>=100&&!await putMade())return null;
  }
  if(!await putMade())return null;
  bookWork.done=before+fresh;
  if(top+BOOK_ROWS-1<=last){await pause();if(cancelled())return null;}
 }
 saveStoredWidths();
 bookLinks=links;
 return count;
}
// The moment of printing, as the sheet heads it: 2026. 9. 25. 오후 10:50.
// 인쇄 창이 열려 있는 동안은 미리보기에도 날짜를 보여 [인쇄 날짜 넣기]를 켜고 끈 것이 바로 보이게 합니다
// (2026-12-24 사장님: 켜도 꺼도 미리보기가 그대로라 안 되는 것처럼 보임). 창을 닫으면 지웁니다.
let sheetStampNow='';
function stampSheets(){
 const now=new Date().toLocaleString('ko-KR',{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});
 if(document.body.classList.contains('print-preview'))sheetStampNow=now;
 document.querySelectorAll('.sheet-date').forEach(one=>{one.textContent=now;});
}
function unstampSheets(){sheetStampNow='';document.querySelectorAll('#view .sheet-date').forEach(one=>{one.textContent='';});}
window.addEventListener('beforeprint',stampSheets);
// 장 머리의 인쇄 날짜를 넣을지(2026-12-22 여상훈 님). 처음에는 넣고, 끄면 그 자리만 비워 쪽 모양은 그대로입니다.
let printDate=true;
try{printDate=localStorage.getItem('jocbo.printDate')!=='0';}catch{}
function paintPrintDate(){$('#printDate').checked=printDate;document.body.classList.toggle('print-no-date',!printDate);}
$('#printDate').onchange=event=>{printDate=event.target.checked;try{printDate?localStorage.removeItem('jocbo.printDate'):localStorage.setItem('jocbo.printDate','0');}catch{}paintPrintDate();if(printLayerKind==='book'&&printWhat!=='book')coverPagesPut(printWhat);};
paintPrintDate();
// Which details each tree card shows. The set is shared by every card so one card
// height fits all, and it is remembered per browser.
const TREE_FIELDS=[['generation','세대'],['hanja','이름 병기'],['bon_gwan','본관'],['birth','출생일'],['death','사망일'],['age','나이'],['photo','사진'],['note','기록/생애'],['gender','성별 색']];
// 처음부터 기록/생애도 켭니다(2026-12-13 사장님: 기록에 자·호가 보여야 자·호로 찾은 사람이 왜 나왔는지 보임).
// 한 번 고른 것은 그대로 둡니다.
let treeOptions={generation:true,hanja:true,bon_gwan:false,birth:false,death:false,age:false,photo:false,note:true,gender:true};
try{Object.assign(treeOptions,JSON.parse(localStorage.getItem('jocbo.tree')||'{}'));}catch{}
let treeAlignLeft=false;
try{treeAlignLeft=localStorage.getItem('jocbo.treeAlign')==='left';}catch{}
function saveTreeOptions(){try{localStorage.setItem('jocbo.tree',JSON.stringify(treeOptions));}catch{}}
// 가계도 글자 크기를 항목별로(2026-12-20 사장님: "항목별로 선택 글자 +- 기능이 되어야돼"). 처음에는 모두 0(지금까지의
// 크기)이라 누르지 않은 손님의 가계도는 화면도 인쇄도 그대로입니다. 공유 화면이 treeOptions 를 모두 켜므로 따로 둡니다.
// 카드의 폭과 자리는 그대로 두고 글자만 바뀝니다(treeCardSize). 족보책에는 쓰지 않습니다.
// [항목, 이름, 처음 크기, 한 번에 바뀌는 크기, 가장 작게, 가장 크게]. 1px로는 바뀐 줄 몰라 모두 2px씩(사장님: 변화가 없네).
// 세대·이름 병기·본관·출생일·사망일·나이도 따로따로이고, 이름은 [표시 항목]과 같게 적습니다(2026-12-20 사장님: 다 따로따로). 사진은 높이(px)이고 폭은 78:94 비율로 따라갑니다.
// 글자는 한 번에 0.5씩(2026-12-24 사장님: 2씩이 아니고 0.5씩), 사진은 10씩.
// 글자는 모두 30까지(2026-12-26 사장님). 가장 크게 = 30 − 처음 크기.
// 配·繼配·壻 표시도 따로(2027-01-01 사장님: 처·사위 글자가 작음).
const TREE_SIZES=[['level','왼쪽 세대',12,0.5,-4,18],['name','이름',16,0.5,-4,14],['role','配·壻 표시',11,0.5,-2,19],['gen','세대',11.5,0.5,-2,18.5],['alt','이름 병기',11.5,0.5,-2,18.5],['bon','본관',11.5,0.5,-2,18.5],['birth','출생일',11.5,0.5,-2,18.5],['death','사망일',11.5,0.5,-2,18.5],['age','나이',11.5,0.5,-2,18.5],['photo','사진',94,10,-40,60],['note','기록/생애',11,0.5,-2,19]];
function treeSizeStep(item,way){const [,,,by,least,most]=TREE_SIZES.find(([name])=>name===item);return Math.max(least,Math.min(most,treeSizes[item]+way*by));}
// 이 항목들을 한 번 누른 뒤의 크기. 더 바뀔 것이 없으면 null.
// 카드 안에 자리가 없으면 카드를 넓히고, 그래도 안 들어가면 다음 줄로 넘겨 카드가 길어집니다. 그래서 모든 글자가
// 30까지 갑니다(2026-12-26 사장님: 카드폭을 채우면 밑으로 들어가던가 카드가 커져야). 전에는 카드 안에서만 커졌습니다.
function treeSizeNext(items,way){
 const next={...treeSizes};
 for(const item of items)next[item]=way?treeSizeStep(item,way):0;
 return items.some(item=>next[item]!==treeSizes[item])?next:null;
}
// 카드의 폭·높이와 세대 줄 사이. 크기를 바꾸지 않았으면 전과 같은 값이고, 키운 글자는 같은 폭과 같은 줄 간격 안에서
// 자리를 찾습니다. 들어가지 않는 것(fits 아님)은 글자를 키워 둔 채 표시 항목을 바꾼 때뿐이며, 그때만 카드가 커집니다.
function treeCardSize(sizes){
 const detailRows=treeDetailRows();
 // 날짜 뒤에 (음)·(양)이 붙는 족보는 날짜 줄이 잘리지 않게 카드를 조금 넓힙니다.
 const calShown=(treeOptions.birth&&book.persons.some(p=>p.birth_date&&p.birth_cal))||(treeOptions.death&&book.persons.some(p=>p.death_date&&p.death_cal));
 const baseW=(treeOptions.note?210:treeOptions.photo?188:164)+(calShown?36:0);
 const baseH=30+22+detailRows*16+(treeOptions.photo?100:0)+(treeOptions.note?32:0);
 // Card size follows the chosen fields, so the gaps that the connector lines run
 // through have to grow with it instead of staying at a fixed height.
 const pitch=baseH+Math.max(86,Math.round(baseH*0.45));
 const on=new Set(treeSizeItems('all'));
 if(![...on].some(item=>item!=='level'&&sizes[item]>0))return {nodeW:baseW,nodeH:baseH,rowGap:pitch-baseH,fits:true,dateBreak:false};
 const em=treeLongest(),px=item=>on.has(item)?11.5+sizes[item]:0,half=calShown?8:6.4;
 // 생몰일이 한 줄에 안 들어가면 두 줄로 적습니다. 다른 줄은 이 족보에서 가장 긴 글이 들어가게 봅니다.
 // 配·壻 표시는 이름 줄 끝에 붙어, 키우면 이름 줄이 그만큼 길어집니다(한두 글자 + 안쪽 여백).
 const widths=[sizes.name>0||sizes.role>0?em.name*(16+sizes.name)+52+Math.max(0,sizes.role)*2.2:0,sizes.gen>0||sizes.alt>0?(px('gen')?4.2:0)*px('gen')+em.alt*px('alt')+22:0,
  sizes.bon>0?(2.4+em.bon)*px('bon')+22:0,sizes.birth>0?half*px('birth')+22:0,sizes.death>0?half*px('death')+22:0,sizes.age>0?5*px('age')+22:0,sizes.photo>0?treePhotoW(sizes.photo)+22:0];
 // 카드는 처음 폭의 1.5배까지 넓히고, 그래도 넘치는 줄은 다음 줄로 넘깁니다(그만큼 카드가 길어짐).
 const nodeW=Math.ceil(Math.min(Math.round(baseW*1.5),Math.max(baseW,...widths)));
 const dateBreak=px('birth')>0&&px('death')>0&&(sizes.birth>0||sizes.death>0)&&half*(px('birth')+px('death'))+22>nodeW;
 const lines=(need,pad=22)=>need>0?Math.max(1,Math.ceil((need-pad)/Math.max(40,nodeW-pad))):1;
 const row=size=>size?size*1.35+2:0;
 const needH=Math.ceil(23+(16+sizes.name)*1.3*lines(widths[0],52)+row(Math.max(px('gen'),px('alt')))*lines(widths[1])+row(px('bon'))*lines(widths[2])
  +(dateBreak?row(px('birth'))*lines(widths[3])+row(px('death'))*lines(widths[4]):row(Math.max(px('birth'),px('death')))*lines(half*(px('birth')+px('death'))+22))+row(px('age'))*lines(widths[5])
  +(treeOptions.photo?96+sizes.photo:0)+(treeOptions.note?4+treeNoteLines(sizes.note)*(11+sizes.note)*1.35:0));
 const nodeH=Math.max(baseH,needH);
 // 사진은 154(+60)까지 키울 수 있게, 사진을 크게 둘 때는 세대 줄 사이를 16까지 줄여 씁니다. 카드 자리는 그대로입니다(2026-12-25 사장님: 134는 작음, 154까지).
 const gap=sizes.photo>40?16:36;
 return {nodeW,nodeH,rowGap:Math.max(gap,pitch-nodeH),fits:nodeW===baseW&&nodeH+gap<=pitch,dateBreak};
}
// 이 족보에서 가장 긴 이름·병기·본관의 폭(글자 크기의 몇 배, 여섯 글자까지). 한글·한자는 한 글자가 1, 나머지는 0.6.
// 가계도를 다시 그릴 때마다 새로 셉니다(treeSizeHTML). 인쇄는 장마다 부르므로 센 것을 다시 씁니다.
let treeLongestKept=null;
const treePhotoW=more=>Math.round(78*(94+more)/94);
function treeLongest(){
 if(treeLongestKept?.book===book&&treeLongestKept.mode===scriptMode)return treeLongestKept;
 const em=text=>{let sum=0;for(const c of text||'')sum+=/[\u2e80-\uffff]/.test(c)||c.length>1?1:.6;return Math.min(6,sum);};
 const found={book,mode:scriptMode,name:3,alt:3,bon:2};
 for(const p of book.persons){
  const shown=displayName(p);
  found.name=Math.max(found.name,em(shown.primary));found.alt=Math.max(found.alt,em(shown.other));found.bon=Math.max(found.bon,em(p.bon_gwan?scriptText(p.bon_gwan):''));
 }
 return treeLongestKept=found;
}
let treeSizes=Object.fromEntries(TREE_SIZES.map(([item])=>[item,0])),treeSizeOpen=false,treeSizeFocus='';
try{const kept=JSON.parse(localStorage.getItem('jocbo.treeSizes')||'{}');for(const [item,,,,least,most] of TREE_SIZES){const v=Math.round(Number(kept[item])*2)/2;if(v)treeSizes[item]=Math.max(least,Math.min(most,v));}}catch{}
// 바꾼 항목만 적으므로, 바꾸지 않았으면 그림이 전과 글자 하나 다르지 않습니다.
function treeSizeStyle(){return ['level','name','role','note'].filter(item=>treeSizes[item]).map(item=>`;--tree-${item}:${treeSizes[item]}px`).join('')+(treeSizes.note>0?`;--tree-note-lines:${treeNoteLines(treeSizes.note)}`:'');}
// 기록을 크게 하면 한 줄에 드는 글자가 줄어드는 만큼 줄을 늘려, 보이던 글이 그대로 보이게 합니다.
function treeNoteLines(note){return Math.ceil(2*(1+Math.max(0,note)/11));}
const treeLevelWidth=(px,digits)=>Math.ceil(px*(1.84+.6*digits));
// 항목마다 자기 [−][+]가 있어 고를 것 없이 여러 항목을 이어서 바꿉니다. 체크 칸은 쓰지 않습니다
// (2026-12-20 사장님: 하나만 고르면 안 됨, 체크 칸은 표시 항목으로 오인할 수 있음).
function treeSizeItems(which){
 const shown={level:true,name:true,role:true,gen:treeOptions.generation,alt:treeOptions.hanja,bon:treeOptions.bon_gwan,birth:treeOptions.birth,death:treeOptions.death,age:treeOptions.age,photo:treeOptions.photo,note:treeOptions.note};
 return TREE_SIZES.map(([item])=>item).filter(item=>shown[item]&&(which==='all'||which===item));
}
function treeSizeHTML(){
 treeLongestKept=null;
 const button=(item,label,step,glyph,title,off)=>`<button type="button" data-tree-size="${step}" data-size-of="${item}" title="${off&&step>0&&item!=='level'&&treeSizeItems(item).some(i=>treeSizeStep(i,1)>treeSizes[i])?'카드에 남은 자리가 없습니다. 다른 글자를 줄이면 더 커집니다.':label+' '+title}" aria-label="${label} ${title}"${off?' disabled':''}>${glyph}</button>`;
 const row=([item,label,base])=>{
  const items=treeSizeItems(item);
  return `<span class="tree-size-row${item==='all'?' all':''}${items.length?'':' off'}"${items.length?'':' title="표시 항목에서 켜면 바꿀 수 있습니다"'}><b>${label}</b>`
   +button(item,label,-1,'−','작게',!treeSizeNext(items,-1))
   +(item==='all'?'<i></i>':`<i title="지금 크기">${base+treeSizes[item]}</i>`)
   +button(item,label,1,'+','크게',!treeSizeNext(items,1))
   +button(item,label,0,'↺','초기화',!(item==='all'?Object.values(treeSizes).some(Boolean):items.some(i=>treeSizes[i])))+'</span>';
 };
 // 끌 수 없는 글자와 [표시 항목]에서 켜고 끄는 글자를 제목으로 나눕니다(2026-12-21 사장님: 구분도 문구도 없음).
 const heads={level:'항상 보이는 글자',gen:'표시 항목별 글자 크기'};
 return `<details class="tree-size"${treeSizeOpen?' open':''}><summary>글자 크기</summary><span class="tree-size-list">${[...TREE_SIZES,['all','모두 함께']].map(one=>(heads[one[0]]?`<span class="tree-size-head">${heads[one[0]]}</span>`:'')+row(one)).join('')}</span></details>`;
}
// 글자 크기 목록은 바깥을 누르거나 Esc를 누르면 닫힙니다. [표시 항목]을 켜고 끄는 동안에는 열려 있어, 켠 항목이 바로 눌리는 것이 보입니다. 글자를 바꾸어 다시 그려도 열린 채로 둡니다.
document.addEventListener('pointerdown',event=>{const list=$('details.tree-size[open]');if(list&&!event.target.closest?.('#treeOptions'))list.open=treeSizeOpen=false;});
document.addEventListener('keydown',event=>{const list=event.key==='Escape'&&$('details.tree-size[open]');if(list){list.open=treeSizeOpen=false;list.querySelector('summary').focus();}});
// 글자 크기를 바꿔 다시 그려도 보던 사람이 화면의 같은 자리에 있게 합니다. 화면 가운데에 가장 가까운 카드를 잡고,
// 이어서 누르는 동안에는 같은 카드를 계속 잡습니다.
let treeHeld=null,treeStay=false;
function treeSizeHold(){
 const frame=$('.zoom-scroll');if(!frame)return;
 if(treeHeld&&treeHeld.left===frame.scrollLeft&&treeHeld.top===frame.scrollTop&&treeHeld.frame===frame){treeHeld.on=true;return;}
 const box=frame.getBoundingClientRect(),cx=box.left+box.width/2,cy=box.top+Math.min(box.height,innerHeight-box.top)/2;
 let best=null,least=Infinity;
 for(const node of frame.querySelectorAll('.tree-node')){
  const a=node.getBoundingClientRect(),d=Math.hypot(a.left+a.width/2-cx,a.top+a.height/2-cy);
  if(d<least){least=d;best={id:Number(node.dataset.treeNode),x:a.left+a.width/2-box.left,y:a.top-box.top};}
 }
 treeHeld=best&&{...best,on:true};
}
function treeSizeRelease(frame,pos,shift,nodeW,zoom){
 if(!treeHeld||!treeHeld.on)return;
 const at=pos.get(treeHeld.id);treeHeld.on=false;
 if(!at){treeHeld=null;return;}
 const pad=frame.querySelector('.zoom-body').getBoundingClientRect(),box=frame.getBoundingClientRect();
 const x0=pad.left-box.left+frame.scrollLeft,y0=pad.top-box.top+frame.scrollTop;
 frame.scrollLeft=x0+(at.x-shift+nodeW/2)*zoom-treeHeld.x;
 frame.scrollTop=y0+at.y*zoom-treeHeld.y;
 Object.assign(treeHeld,{left:frame.scrollLeft,top:frame.scrollTop,frame});
}
function ageText(person){
 // An age needs both years; the month and day only settle a birthday not yet reached.
 if(!/^\d{4}/.test(person.birth_date||''))return '';
 const dead=/^\d{4}/.test(person.death_date||''),end=dead?person.death_date:todayISO();
 let years=Number(end.slice(0,4))-Number(person.birth_date.slice(0,4));
 // 음력과 양력은 월·일을 견줄 수 없으므로, 어느 한쪽이 음력이면 해의 차이로 셉니다.
 const lunar=CAL_LUNAR(person.birth_cal)||(dead&&CAL_LUNAR(person.death_cal));
 if(!lunar&&end.length===10&&person.birth_date.length===10&&end.slice(5)<person.birth_date.slice(5))years--;
 // No 졸년 on a long-past birth means the record is simply unfinished, not a 139-year-old.
 if(years<0||(!dead&&years>120))return '';
 return (dead?'향년 ':'만 ')+years+'세';
}
// Every card keeps the same number of detail rows, empty ones included, so the rows
// of the tree stay level.
function treeDetailRows(){
 return [treeOptions.generation||treeOptions.hanja,treeOptions.bon_gwan,treeOptions.birth||treeOptions.death,treeOptions.age].filter(Boolean).length;
}
// treeDetails 의 줄마다 어느 항목인지. 크기를 바꾼 줄에만 크기를 적으므로 바꾸지 않은 카드는 전과 똑같습니다.
function treeLineItems(){
 return [(treeOptions.generation||treeOptions.hanja)&&'gen',treeOptions.bon_gwan&&'bon',(treeOptions.birth||treeOptions.death)&&'date',treeOptions.age&&'age'].filter(Boolean);
}
function treeLineHTML(row,item,dateBreak){
 const size=one=>treeSizes[one]?` style="font-size:${11.5+treeSizes[one]}px"`:'';
 // 한 줄에 두 항목이 있으면(세대 · 이름 병기, 출생일 ~ 사망일) 항목마다 자기 크기를 적습니다.
 const pair=item==='gen'?['gen','alt']:item==='date'?['birth','death']:[item];
 if(!pair.some(one=>treeSizes[one]))return `<span class="tree-line">${esc(row)}</span>`;
 // 키운 줄은 카드 폭을 넘으면 다음 줄로 넘깁니다(낱말 단위).
 const line='tree-line wrap';
 const part=(one,text)=>text?`<span${size(one)}>${esc(text)}</span>`:'';
 if(item==='date'){
  const cut=row.indexOf('~ '),birth=(cut<0?row:row.slice(0,cut)).trim(),death=cut<0?'':row.slice(cut);
  return `<span class="${line}">${part('birth',birth)}${birth&&death?(dateBreak?'<br>':' '):''}${part('death',death)}</span>`;
 }
 if(item!=='gen')return `<span class="${line}"${size(item)}>${esc(row)}</span>`;
 const cut=treeOptions.generation?row.indexOf(' · '):-1;
 if(cut<0)return `<span class="${line}">${part(treeOptions.generation?'gen':'alt',row)}</span>`;
 return `<span class="${line}">${part('gen',row.slice(0,cut))} · ${part('alt',row.slice(cut+3))}</span>`;
}
function treeDetails(person,outside){
 const rows=[];
 if(treeOptions.generation||treeOptions.hanja)
  rows.push([treeOptions.generation?(outside?'外家':person.generation+'세대'):'',treeOptions.hanja?displayName(person).other:''].filter(Boolean).join(' · '));
 if(treeOptions.bon_gwan)rows.push(person.bon_gwan?'본관 '+scriptText(person.bon_gwan):'');
 if(treeOptions.birth||treeOptions.death)
  rows.push([treeOptions.birth&&person.birth_date?shownDate(person.birth_date,person.birth_cal):treeOptions.birth&&person.birth_hidden?'출생일 비공개':'',treeOptions.death&&person.death_date?'~ '+shownDate(person.death_date,person.death_cal):''].filter(Boolean).join(' '));
 if(treeOptions.age)rows.push(ageText(person));
 return rows;
}
function treeOptionsHTML(){
 return `<form id="treeOptions" class="tree-options"><strong>표시 항목</strong>${TREE_FIELDS.map(([name,label])=>
  `<label><input type="checkbox" name="${name}"${treeOptions[name]?' checked':''}>${label}</label>`).join('')}`
  +treeSizeHTML()+siblingButtonHTML()
  +`<button type="button" id="treeAlign" class="align-switch" role="switch" aria-checked="${treeAlignLeft}" aria-label="왼쪽 정렬" title="가운데 정렬과 왼쪽 정렬을 바꿉니다. 왼쪽이면 모든 세대를 왼쪽으로 모읍니다"><span>정렬</span><i><b>가운데</b><b>왼쪽</b></i></button>`+'</form>';
}
// 드래그한 구간의 글자 모양 바꾸기. 족보책 위 글자 편집 줄의 단추로 바꿉니다. 아래한글과 같은
// 단축키도 되지만 화면에는 적지 않습니다(2026-12-17 사장님: 단축키는 외워서 쓰는 것, 편집 기능이 있어야 함).
let bookEntryOf=null,styleDirty=new Set(),styleSaving=null,savedStyles=new Map(),bookEditing=false,savedLook=null,styleLayoutTimer=0,bookPointerDown=false;
addEventListener('pointerdown',()=>{bookPointerDown=true;},true);
['pointerup','pointercancel'].forEach(type=>addEventListener(type,()=>{bookPointerDown=false;},true));
function bookStyleKey(event){
 const {code}=event;
 if(event.altKey&&event.shiftKey&&!event.ctrlKey)return {KeyE:['size',1],KeyR:['size',-1],KeyW:['gap',1],KeyN:['gap',-1],KeyZ:['line',5],KeyA:['line',-5]}[code];
 if(event.ctrlKey&&!event.altKey&&!event.shiftKey)return {KeyB:['bold',0],BracketRight:['size',1],BracketLeft:['size',-1]}[code];
}
// 드래그한 구간에 든 칸마다의 자리. 같은 사람이 두 장에 실려 있어도 칸은 하나로 모읍니다.
function bookSelected(){
 const selection=getSelection(),found=[];
 if(!selection||!selection.rangeCount||selection.isCollapsed)return found;
 const range=selection.getRangeAt(0),frame=$('#view .zoom-body');
 if(!frame||!range.intersectsNode(frame))return found;
 const within=range.commonAncestorContainer,root=within.nodeType===1?within:within.parentElement;
 const own=root.closest(RUN_WHERE),sections=root.closest('[data-book-person]')?[root.closest('[data-book-person]')]:[...root.querySelectorAll('[data-book-person]')];
 for(const section of sections){
  if(!range.intersectsNode(section))continue;
  for(const part of own?[own]:section.querySelectorAll(RUN_WHERE)){
   if(!range.intersectsNode(part))continue;
   const count=(node,offset)=>{const r=document.createRange();r.selectNodeContents(part);r.setEnd(node,offset);return bareText(r.toString()).length;};
   const text=bareText(part.textContent);
   const from=part.contains(range.startContainer)?count(range.startContainer,range.startOffset):0;
   const to=part.contains(range.endContainer)?count(range.endContainer,range.endOffset):text.length;
   const whole=part.dataset.run==='q';
   if(to>from)found.push({id:Number(section.dataset.bookPerson),section,key:part.dataset.run,text,from:whole?0:from,to:whole?text.length:to});
  }
 }
 return found;
}
function bookSections(id){return [...document.querySelectorAll(`#view [data-book-person="${id}"]`)];}
// 다시 그린 뒤에도 드래그한 글자를 그대로 잡아 둡니다. 단축키를 이어서 누를 수 있어야 합니다.
// 쪽이 다시 나뉘면 여러 사람의 자리가 흩어져, 처음부터 끝까지를 다시 잡으면 드래그하지 않은 사람까지
// 들어갔습니다(2026-12-17 시험). 그때는 드래그한 글자마다 따로 칠해 둡니다.
let bookHeld=null;
const sameSpots=(a,b)=>a.length===b.length&&a.every((one,i)=>one.id===b[i].id&&one.key===b[i].key&&one.from===b[i].from&&one.to===b[i].to);
function bookSpot({id,key,nth},at,end){
 const all=bookSections(id),part=all[Math.min(nth,all.length-1)]?.querySelector(`[data-run="${key}"]`);
 if(!part)return null;
 const walk=document.createTreeWalker(part,NodeFilter.SHOW_TEXT);
 let seen=0;
 for(let node;(node=walk.nextNode());)for(let i=0;i<node.data.length;i++){
  if(/\s/.test(node.data[i]))continue;
  seen++;
  if(end?seen===at:seen===at+1)return [node,end?i+1:i];
 }
 return null;
}
function bookHold(picked){
 const held=picked.map(one=>({id:one.id,key:one.key,from:one.from,to:one.to,text:one.text,nth:one.nth??Math.max(0,bookSections(one.id).indexOf(one.section))}));
 const first=held[0],last=held[held.length-1],from=bookSpot(first,first.from,false),to=bookSpot(last,last.to,true),selection=getSelection();
 bookLetGo();
 if(from&&to)selection.setBaseAndExtent(...from,...to);
 if(!sameSpots(bookSelected(),held)){
  selection.removeAllRanges();
  bookMark(held);
 }
}
// 드래그한 글자를 선택이 아니라 칠로 잡아 둡니다(여러 곳으로 흩어진 때, 크기를 적는 칸에 커서가 가 있는 때).
function bookMark(held){
  const ranges=held.map(one=>[bookSpot(one,one.from,false),bookSpot(one,one.to,true)]).filter(([a,b])=>a&&b)
   .map(([a,b])=>{const range=new Range();range.setStart(...a);range.setEnd(...b);return range;});
  if(window.CSS&&CSS.highlights)CSS.highlights.set('book-held',new Highlight(...ranges));
  bookHeld=held;
}
function bookLetGo(){bookHeld=null;if(window.CSS&&CSS.highlights)CSS.highlights.delete('book-held');}
// 이미 잡힌 글자 안에서 다시 드래그하면 브라우저는 글자 옮기기로 알아들어 새로 잡히지 않습니다. 누르는
// 순간 앞서 잡은 것을 풀어, 어디서든 바로 새로 드래그되게 합니다.
let pointerPresses=0;
addEventListener('pointerdown',event=>{
 if(!bookEditing||event.target.closest?.('#bookEdit'))return;
 caretAnchor=null;
 commitSize();
 pointerPresses++;
 bookLetGo();
 if(event.button===0&&!event.shiftKey&&event.target.closest?.('#view .genealogy-person'))getSelection()?.removeAllRanges();
},true);
// 지금 바꿀 글자: 새로 드래그한 것, 없으면 방금 바꾸고 잡아 둔 것.
function bookPicked(){const picked=bookSelected();return picked.length?picked:bookHeld||[];}
// Ctrl+Z: 방금 바꾼 것을 한 번씩 되돌립니다. 족보를 바꾸거나 모두 되돌리면 비웁니다.
let styleUndo=[];
function undoBookStyle(){
 if(!bookEditing)return false;
 const last=styleUndo[styleUndo.length-1];
 if(!last||last.book!==book.id)return false;
 styleUndo.pop();
 if('step' in last){setTextStep(last.step);drawing(redrawBook);return true;}
 const held=bookPicked().map(one=>({...one,nth:one.nth??Math.max(0,bookSections(one.id).indexOf(one.section))}));
 const people=book.persons.filter(p=>last.was.has(p.id));
 for(const person of people)person.book_style=last.was.get(person.id);
 paintBookStyle(people,held);
 paintCaret();
 return true;
}
// 글자는 누르는 즉시 바뀌고, 쪽 나누기는 손을 뗀 뒤 한 번만 다시 합니다.
function paintBookStyle(people,held){
 for(const person of people){
  styleDirty.add(person.id);
  const fresh=document.createElement('div');
  fresh.innerHTML=bookEntryOf(person);
  bookSections(person.id).forEach(section=>{const link=section.querySelector('.book-link');section.innerHTML=fresh.firstElementChild.innerHTML;if(link){link.style.cssText=linkCSS(person);section.append(link);}const sheet=section.closest('.book-sheet');if(sheet)sheet.dataset.touched='1';});
 }
 fitNow(people);
 if(held.length)bookHold(held);
 bookKept=null;
 relayoutLater();
}
// 쪽을 다시 나누기 전까지(큰 족보는 몇 초) 보이는 모습: 폭이 달라진 기록의 자르는 자리를 다시 맞추고 왼쪽 기록을
// 밀어냅니다. 전에는 그동안 장 끝의 줄이 반쪽만 보이고 옆 기록과 글자가 겹쳤습니다(2026-12-18 사장님).
// 보이는 장과 그 앞뒤 장만 맞춥니다. 나머지는 쪽을 다시 나눌 때 제자리에 놓입니다.
function fitNow(people){
 const seen=one=>{const r=one?.getBoundingClientRect();return !!r&&r.bottom>-1500&&r.top<innerHeight+1500;};
 const rows=new Set(people.flatMap(person=>bookSections(person.id)).filter(one=>seen(one.closest('.book-group'))&&seen(one.closest('.book-sheet'))).map(one=>one.closest('.genealogy-entries')));
 for(const row of rows){
  if(!row)continue;
  const scale=row.getBoundingClientRect().width/row.offsetWidth||1,room=Math.floor(row.clientWidth);
  const all=[...row.querySelectorAll('.genealogy-person.placed')].map(one=>{
   one.dataset.right??=parseFloat(one.style.right)||0;
   return {one,piece:one.dataset.piece,right:Number(one.dataset.right),width:Math.ceil(one.getBoundingClientRect().width/scale-.01)};
  }).map(it=>{
   if(it.piece===undefined)return it;
   const piece=Number(it.piece),cuts=cutsFrom(entryRows(it.one,scale),it.width,room),gone=piece>=cuts.length;
   return {...it,cuts,gone,order:0,right:gone?0:pieceRight(cuts,piece),end:gone?0:(piece?BOOK_RUN_PAD:0)-cuts[piece]+(cuts[piece+1]??it.width)};
  }).sort((a,b)=>(a.order??a.right)-(b.order??b.right));
  let reach=0;
  for(const it of all){
   let clip='';
   if(it.cuts){clip=it.gone?'inset(0 0 0 100%)':it.cuts.length>1?pieceClip(it.cuts,Number(it.piece)):'';reach=Math.max(reach,it.end);}
   else{
    it.right=Math.max(it.right,reach);reach=it.right+it.width;
    if(reach>room){
     // 이 장에 다 들지 않으면 온전한 줄까지만 보입니다.
     const at=entryRows(it.one,scale);
     let keep=0;
     for(let i=0;i+1<at.length;i++){const mid=Math.floor((at[i].hi+at[i+1].lo)/2);if(it.right+mid<=room)keep=mid;}
     clip=`inset(0 0 0 calc(100% - ${keep}px))`;
    }
   }
   it.one.style.right=it.right+'px';it.one.style.clipPath=clip;
  }
 }
}
// 한자 보기와 한글 보기는 편집을 함께 가집니다(2026-12-17 사장님: 동기화). 한쪽에서 바꾼 것만 다른 쪽의 짝이 되는
// 글자에 옮깁니다. 글이 서로 달라(志煥(지환) ↔ 지환, 十五日 ↔ 15일) 글자의 짝을 먼저 찾습니다.
function putBookStyle(person,styles,key,text,runs,spots){
 const look=()=>({chars:runsOn(person,key,text)||[],spots:breaksOn(person,key,text)});
 const was=look();
 writeBookStyle(person,styles,key,text,runs,spots);
 if(key==='q')return;
 if(!hanjaReadings||!bookEntryOf)return;
 const now=look(),mine=scriptMode;
 scriptMode=mine==='hangul'?'hanja':'hangul';
 try{
  const hold=document.createElement('template');hold.innerHTML=bookEntryOf(person);
  const other=bareText(hold.content.querySelector(`[data-run="${key}"]`)?.textContent);
  if(!other)return;
  const hanjaHere=mine!=='hangul',pair=scriptPairs(hanjaHere?text:other,hanjaHere?other:text);
  const back=hanjaHere?pair.hanjaOf:pair.hangulOf,spotOf=hanjaHere?pair.hangulSpot:pair.hanjaSpot;
  const kept=runsOn(person,key,other)||[],chars=Array.from({length:other.length},(_,i)=>{
   const from=back[i];
   if(!(from>=0)||sameLook(was.chars[from],now.chars[from]))return kept[i];
   const before=fullLook(was.chars[from]),after=fullLook(now.chars[from]),mineKept=fullLook(kept[i]);
   return after.map((value,n)=>value===before[n]?mineKept[n]:value);
  });
  // 칸 전체의 줄간격을 바꿨으면 짝이 없는 글자도 함께 바꿉니다.
  const lineOf=chars=>{const all=new Set(Array.from({length:text.length},(_,i)=>chars[i]?.[3]||0));return all.size===1?[...all][0]:-1;},line=lineOf(now.chars);
  if(line>=0&&line!==lineOf(was.chars))chars.forEach((one,i)=>{chars[i]=[...fullLook(one).slice(0,3),line];});
  const places=breaksOn(person,key,other);
  for(const one of SPOTS)for(const at of new Set([...was.spots[one],...now.spots[one]])){
   const to=spotOf[at],count=list=>list.filter(v=>v===at).length;
   if(!(to>=0))continue;
   for(let n=count(now.spots[one])-count(was.spots[one]);n;n+=n>0?-1:1){
    if(n>0)places[one].push(to);
    else if(places[one].includes(to))places[one].splice(places[one].indexOf(to),1);
   }
  }
  writeBookStyle(person,bookStyleOf(person),key,other,runsFrom(chars),places);
 }finally{scriptMode=mine;}
}
// 글자마다의 모양을 [시작,끝,크기,자간,굵게,줄간격] 구간으로 모읍니다. 줄간격이 원래대로면 적지 않습니다.
function runsFrom(chars){
 const runs=[];
 chars.forEach((look,i)=>{
  if(sameLook(look,null))return;
  const last=runs[runs.length-1],[size,gap,bold,line]=fullLook(look);
  if(last&&last[1]===i&&sameLook(last.slice(2),look))last[1]=i+1;else runs.push([i,i+1,size,gap,bold,...(line?[line]:[])]);
 });
 return runs;
}
// 한자 글과 한글 글의 글자 짝. ~Of는 글자의 모양을 어디서 가져올지(짝이 없으면 바로 앞 글자의 짝),
// ~Spot은 엔터·공백을 어디로 옮길지(짝이 없으면 -1).
const pairCache=new Map();
function scriptPairs(hanja,hangul){
 const name=hanja+'|'+hangul;
 if(pairCache.has(name))return pairCache.get(name);
 const n=hanja.length,m=hangul.length,sounds=new Map();
 // 만 자 안팎의 글끼리는 기억 공간을 너무 많이 써 맞추지 않습니다.
 if(n*m>4e7)return {hangulOf:[],hanjaOf:[],hangulSpot:[],hanjaSpot:[]};
 const soundsOf=ch=>{
  if(!sounds.has(ch)){
   const all=new Set((hanjaReadings[ch]||'').split(/[,/\s]+/).filter(Boolean));
   if(HANJA_SURNAME[ch])all.add(HANJA_SURNAME[ch]);
   for(const one of [...all])if(INITIAL_SOUND[one])all.add(INITIAL_SOUND[one]);
   const digit='〇一二三四五六七八九'.indexOf(ch==='○'?'〇':ch);
   if(digit>=0)all.add(String(digit));
   if(ch==='十'){all.add('1');all.add('0');}
   if(ch==='卒')all.add('졸');
   sounds.set(ch,all);
  }
  return sounds.get(ch);
 };
 const score=(a,b)=>a===b?(/[가-힣]/.test(a)?2:3):/[㐀-鿿〇○]/.test(a)&&soundsOf(a).has(b)?3:0;
 // 가장 잘 맞는 짝(LCS). 아주 긴 글은 비슷한 자리 둘레에서만 찾습니다.
 const wide=Math.max(300,Math.abs(n-m)+50),width=m+1,best=new Int32Array((n+1)*width);
 for(let i=n-1;i>=0;i--){
  const mid=n?Math.round(i*m/n):0,from=n*m>4e6?Math.max(0,mid-wide):0,to=n*m>4e6?Math.min(m-1,mid+wide):m-1;
  for(let j=to;j>=from;j--){
   const s=score(hanja[i],hangul[j]),down=best[(i+1)*width+j],right=best[i*width+j+1];
   best[i*width+j]=Math.max(down,right,s?s+best[(i+1)*width+j+1]:0);
  }
 }
 const hangulOf=Array(n).fill(-1),hanjaOf=Array(m).fill(-1),hangulSpot=Array(n).fill(-1),hanjaSpot=Array(m).fill(-1);
 const match=(i,j)=>{hangulOf[i]=j;hanjaOf[j]=i;hangulSpot[i]=j;hanjaSpot[j]=i;};
 let i=0,j=0,gi=0,gj=0;
 const gap=()=>{
  // 서로 짝이 없는 말끼리 마주 보면(繼配 ↔ 후처) 차례대로 나누어 잇습니다. 한쪽에만 있으면(괄호 속 음독) 앞 글자를 따릅니다.
  const a=i-gi,b=j-gj;
  for(let k=0;k<a;k++)hangulOf[gi+k]=b?gj+Math.min(b-1,Math.floor(k*b/a)):gj-1;
  for(let k=0;k<b;k++)hanjaOf[gj+k]=a?gi+Math.min(a-1,Math.floor(k*a/b)):gi-1;
  if(a&&b){hangulSpot[gi]=gj;hanjaSpot[gj]=gi;}
 };
 while(i<n&&j<m){
  const s=score(hanja[i],hangul[j]);
  if(s&&best[i*width+j]===s+best[(i+1)*width+j+1]){gap();match(i,j);i++;j++;gi=i;gj=j;}
  else if(best[(i+1)*width+j]>=best[i*width+j+1])i++;else j++;
 }
 i=n;j=m;gap();
 const pair={hangulOf,hanjaOf,hangulSpot,hanjaSpot};
 if(pairCache.size>2000)pairCache.clear();
 pairCache.set(name,pair);
 return pair;
}
function writeBookStyle(person,styles,key,text,runs,spots){
 // 칸의 모든 글자가 같은 줄간격이면 l 하나로 적습니다.
 const chars=Array(text.length).fill(null);
 for(const [from,to,...look] of runs)chars.fill(look,from,to);
 const same=chars[0]?.[3]||0,line=same&&chars.every(look=>look?.[3]===same)?same:0;
 if(line)runs=runsFrom(chars.map(look=>look.slice(0,3)));
 const put=SPOTS.filter(one=>spots[one].length);
 if(runs.length||line||put.length)styles[runKey(key)]={t:text,r:runs,...(line?{l:line}:{}),...Object.fromEntries(put.map(one=>[one,spots[one].sort((a,b)=>a-b)]))};
 else delete styles[runKey(key)];
 person.book_style=Object.keys(styles).length?JSON.stringify(styles):'';
}
// ── 커서: 글자 사이를 누르면 깜박이고, 엔터로 줄을 나누고 스페이스로 공백을 넣고 백스페이스로 지웁니다(2026-12-17 사장님: 편집이 되면
// 다 되어야 함). 기록 글은 그대로 두고 족보책의 모양에만 적으므로 Ctrl+Z와 [이전 버전 글자형태로]로 돌아갑니다.
let bookCaret=null;
const caretMark=document.createElement('div');
caretMark.className='book-caret';caretMark.hidden=true;document.body.append(caretMark);
// 커서가 놓일 자리: 다음 글자의 앞, 칸 끝이면 마지막 글자의 뒤. 한 사람이 여러 장에 나오면 누른 장부터 봅니다.
function caretRect(){
 if(!bookCaret)return null;
 const {id,key,at}=bookCaret,all=bookSections(id);
 const mine=Math.min(bookCaret.nth||0,all.length-1);
 for(const [nth,section] of [...all.entries()].sort((a,b)=>Math.abs(a[0]-mine)-Math.abs(b[0]-mine))){
  const part=section.querySelector(`[data-run="${key}"]`);
  if(!part)continue;
  const size=bareText(part.textContent).length,last=at>=size,a=bookSpot({id,key,nth},last?size-1:at,false);
  if(!a)continue;
  const range=document.createRange();range.setStart(...a);range.setEnd(a[0],a[1]+1);
  const r=range.getBoundingClientRect(),row=section.closest('.genealogy-entries')?.getBoundingClientRect();
  if(all.length>1&&row&&(r.left+r.right)/2<row.left||all.length>1&&row&&(r.left+r.right)/2>row.right)continue;
  return {left:r.left,width:r.width,top:last?r.bottom:r.top,nth};
 }
 return null;
}
function paintCaret(){
 const open=view==='book'&&!printLayerKind&&!document.querySelector('dialog[open]'),r=open?caretRect():null,frame=$('#view .zoom-scroll')?.getBoundingClientRect();
 const top=document.body.classList.contains('view-full')?112:$('.view-bar').getBoundingClientRect().bottom;
 caretMark.hidden=!r||!frame||r.top<Math.max(frame.top,top)||r.top>frame.bottom||r.left<frame.left-2||r.left>frame.right;
 if(caretMark.hidden)return;
 caretMark.style.cssText=`left:${r.left}px;top:${r.top-1}px;width:${r.width}px`;
 // 옮길 때마다 다시 켜져 보이게 합니다.
 caretMark.getAnimations().forEach(one=>{one.currentTime=0;});
}
function setCaret(node,offset){
 const part=(node?.nodeType===1?node:node?.parentElement)?.closest?.(`#view ${RUN_WHERE}`);
 if(!part)return false;
 const r=document.createRange();r.selectNodeContents(part);r.setEnd(node,offset);
 const section=part.closest('[data-book-person]'),id=Number(section.dataset.bookPerson);
 bookCaret={id,key:part.dataset.run,at:bareText(r.toString()).length,nth:bookSections(id).indexOf(section)};
 paintCaret();paintBookEditSoon();
 return true;
}
function dropCaret(){if(!bookCaret)return;bookCaret=null;caretMark.hidden=true;paintBookEditSoon();}
addEventListener('pointerup',event=>{
 if(!bookEditing||event.button!==0||event.target.closest?.('#bookEdit'))return;
 // 브라우저가 누른 자리를 정한 다음에 읽습니다. 드래그했으면 커서를 두지 않습니다.
 setTimeout(()=>{
  const selection=getSelection();
  if(view!=='book'||!event.target.closest?.('#view .genealogy-person')||!selection?.isCollapsed||!selection.anchorNode||!setCaret(selection.anchorNode,selection.anchorOffset))dropCaret();
 });
},true);
addEventListener('scroll',()=>{if(bookCaret)requestAnimationFrame(paintCaret);},true);
addEventListener('resize',()=>{if(bookCaret)paintCaret();});
// 커서가 든 칸. 화면이 아니라 글에서 만듭니다: 쪽을 다시 나누는 동안에는 화면에 그 사람이 잠깐 없어, 그때 친
// 엔터가 무시되었습니다(2026-12-17 느린 PC 시험).
function caretPart(){
 const person=book.persons.find(p=>p.id===bookCaret.id);
 if(!person||!bookEntryOf)return {};
 if(bookCaret.key==='q')return {person,part:bookSections(person.id)[bookCaret.nth||0]?.querySelector('.book-link')};
 const hold=document.createElement('div');hold.innerHTML=bookEntryOf(person);
 return {person,part:hold.querySelector(`[data-run="${bookCaret.key}"]`)};
}
function caretText(){return bareText(caretPart().part?.textContent);}
function moveCaret(code){
 const size=caretText().length;
 if(code==='ArrowUp')bookCaret.at=Math.max(0,bookCaret.at-1);
 else if(code==='ArrowDown')bookCaret.at=Math.min(size,bookCaret.at+1);
 else{
  // 세로쓰기라 왼쪽이 다음 줄입니다. 옆줄의 같은 높이로 옮깁니다.
  const r=caretRect();
  if(!r)return;
  const x=r.left+r.width/2+(code==='ArrowLeft'?-1:1)*r.width*1.05,spot=document.caretPositionFromPoint?.(x,r.top+2)||(range=>range&&{offsetNode:range.startContainer,offset:range.startOffset})(document.caretRangeFromPoint?.(x,r.top+2));
  if(spot)setCaret(spot.offsetNode,spot.offset);
 }
 paintCaret();
}
// Shift+방향키: 커서를 둔 자리에서 옮긴 자리까지 드래그한 것처럼 고릅니다(2026-12-29 사장님).
let caretAnchor=null;
// 커서 자리(글자 앞)를 화면 글자의 자리로. 칸 끝이면 마지막 글자 뒤입니다.
function caretNode({id,key,nth,at}){
 const part=bookSections(id)[Math.min(nth||0,bookSections(id).length-1)]?.querySelector(`[data-run="${key}"]`);
 if(!part)return null;
 const size=bareText(part.textContent).length;
 return at<size?bookSpot({id,key,nth:nth||0},at,false):bookSpot({id,key,nth:nth||0},size,true);
}
function shiftCaret(code){
 if(!caretAnchor)caretAnchor={...bookCaret};
 moveCaret(code);
 const from=caretNode(caretAnchor),to=caretNode(bookCaret),selection=getSelection();
 bookLetGo();
 if(from&&to)selection.setBaseAndExtent(...from,...to);
 paintBookEditSoon();
}
const EDIT_ELSEWHERE='글자를 고치거나 지우려면 인물 목록이나 가계도에서 해당 인물을 선택해서 수정해 주세요.';
const LINK_FIXED='쪽 번호는 프로그램이 자동으로 넣습니다. 크기, 자간, 굵게만 바꿀 수 있습니다.';
const typedHint=()=>{const picked=bookPicked();return bookCaret?.key==='q'||picked.length&&picked.every(one=>one.key==='q')?LINK_FIXED:EDIT_ELSEWHERE;};
// what: 'line' 엔터, 'space' 스페이스, 'back' 백스페이스.
function typeAtCaret(what){
 const {key,at}=bookCaret,{person,part}=caretPart();
 if(!person||!part)return;
 if(key==='q'||isName(key)){hint(typedHint());return;}
 const text=bareText(part.textContent),chars=runsOn(person,key,text),spots=breaksOn(person,key,text),{e,j,s,x}=spots,drop=list=>list.splice(list.indexOf(at),1),was=person.book_style||'';
 if(at>=text.length)return;
 if(what==='line'){
  // 앞에 넣은 공백은 나뉜 줄의 끝에 남으므로 없앱니다.
  while(s.includes(at))drop(s);
  if(j.includes(at))drop(j);
  else if(e.filter(one=>one===at).length<5)e.push(at);
 }else if(what==='space'){
  if(x.includes(at))drop(x);
  else if(s.filter(one=>one===at).length<40)s.push(at);
 }else if(s.includes(at))drop(s);
 else if(e.includes(at))drop(e);
 else if(at>0&&!j.includes(at)&&naturalBreak(part,at))j.push(at);
 else if(at>0&&!x.includes(at)&&naturalSpace(part,at))x.push(at);
 else{hint(EDIT_ELSEWHERE);return;}
 $('#message.passing')&&message('');
 putBookStyle(person,bookStyleOf(person),key,text,runsFrom(chars||[]),spots);
 if((person.book_style||'')===was)return;
 styleUndo.push({book:book.id,was:new Map([[person.id,was]])});
 if(styleUndo.length>200)styleUndo.shift();
 paintBookStyle([person],[]);
 paintCaret();paintBookEditSoon();
}
// 이 자리가 기록에 적힌 줄바꿈으로 나뉜 자리인지([기록 항목마다 줄바꿈]이 켜져 있을 때만 줄이 나뉩니다).
function naturalBreak(part,at){
 if(!part.classList.contains('broken'))return false;
 let seen=0;
 for(const unit of part.textContent)if(/\s/.test(unit)){if(seen===at&&unit==='\n')return true;}else if(++seen>at)return false;
 return false;
}
// 이 자리에 기록에 적힌 공백이 있는지.
function naturalSpace(part,at){
 let seen=0;
 for(const unit of part.textContent)if(/\s/.test(unit)){if(seen===at&&unit!==ROOM)return true;}else if(++seen>at)return false;
 return false;
}
// 줄간격은 줄의 것이라, 한 줄에서 몇 글자만 드래그했어도 그 줄 전체에 듭니다. 드래그한 자리가 든 줄의 처음과 끝.
function wholeRows({id,key,nth,section,from,to}){
 const part=(section?.isConnected?section:bookSections(id)[nth||0])?.querySelector(`[data-run="${key}"]`);
 if(!part)return [from,to];
 const spots=[],walk=document.createTreeWalker(part,NodeFilter.SHOW_TEXT);
 for(let node;(node=walk.nextNode());)for(let i=0;i<node.data.length;i++)if(!/\s/.test(node.data[i]))spots.push([node,i]);
 const sheet=part.closest('.genealogy-entries'),scale=sheet?sheet.getBoundingClientRect().width/sheet.offsetWidth||1:1,range=document.createRange();
 const box=([node,i])=>{range.setStart(node,i);range.setEnd(node,i+1);const r=range.getBoundingClientRect();return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2};};
 // 바로 다음 글자가 아래에 있고 옆으로 벗어나지 않으면 같은 줄입니다. 한 칸에 가로로 쓴 숫자(23)도 같은 줄입니다.
 const together=i=>{
  if(spots[i][0]===spots[i+1][0]&&spots[i][0].parentElement.classList.contains('num-across'))return true;
  const a=box(spots[i]),b=box(spots[i+1]);
  return b.y>a.y&&Math.abs(b.x-a.x)<=7*scale;
 };
 while(from>0&&from<spots.length&&together(from-1))from--;
 while(to>0&&to<spots.length&&together(to-1))to++;
 return [from,to];
}
function changeBookStyle([what,step]){
 if(!bookEditing)return false;
 const chosen=bookPicked();
 if(!chosen.length)return false;
 // 이름은 원래 굵고 한 줄이라 굵게와 줄간격이 없습니다(옆의 작은 음은 굵게만 됩니다).
 const picked=what==='bold'?chosen.filter(one=>!['p','m'].includes(one.key)):what==='line'?chosen.filter(one=>!isName(one.key)&&one.key!=='q'):chosen;
 if(!picked.length){hint(what==='bold'?'이름은 원래 굵은 글자입니다.':'줄간격은 기록 글자에서 바꿀 수 있습니다.');return true;}
 const held=chosen.map(one=>({...one,nth:one.nth??Math.max(0,bookSections(one.id).indexOf(one.section))})),people=new Map(book.persons.map(p=>[p.id,p])),jobs=new Map();
 for(const one of picked){
  const person=people.get(one.id),name=one.id+'|'+one.key;
  if(!person)continue;
  const chars=jobs.get(name)?.chars||Array.from(runsOn(person,one.key,one.text)||Array(one.text.length).fill(null),look=>fullLook(look));
  if(!jobs.has(name))jobs.set(name,{person,key:one.key,text:one.text,chars,on:new Set(),leads:one.key==='n'?leadBare(bookNote(person)):new Set()});
  const [from,to]=what==='line'?wholeRows(one):[one.from,one.to];
  for(let i=from;i<to;i++)jobs.get(name).on.add(i);
 }
 // 기록 줄 맨 앞 子·女는 기본이 굵게라 [굵게] 표시가 반대(표시가 있으면 보통 글씨)입니다.
 const all=[...jobs.values()],bold=all.every(job=>[...job.on].every(i=>shownBold(job.leads,i,job.chars[i][2])))?0:1;
 const keep=(value,[low,high])=>Math.min(high,Math.max(low,value));
 const was=new Map(all.map(job=>[job.person.id,job.person.book_style||'']));
 for(const {person,key,text,chars,on,leads} of all){
  const base=runBase(key),plain=runLine(key);
  for(const i of on){
   const look=chars[i];
   if(what==='size'||what==='sizeTo'){// 원래 크기와 같은 숫자를 적으면 원래 크기로(8.25가 8.3으로 보임).
    // [크기 +][−]는 한 번에 0.5포인트(2026-12-24 사장님: 1씩이 아니고 0.5씩).
    const now=look[0]||base,size=what==='size'?now+step*PT_PX/2:ptOf(base+textStep())===step?base:step*PT_PX-textStep(),kept=pxRound(keep(size,sizeRange(key)));look[0]=kept===base?0:kept;}
   else if(what==='gap')look[1]=keep(look[1]+step,RUN_GAP);
   else if(what==='line'){const line=keep((look[3]||plain)+step,RUN_LINE);look[3]=line===plain?0:line;}
   else look[2]=leads.has(i)?1-bold:bold;
  }
  putBookStyle(person,bookStyleOf(person),key,text,runsFrom(chars),breaksOn(person,key,text));
 }
 const changed=[...new Set(all.map(job=>job.person))];
 // 더 바뀌지 않았으면(크기 한계 등) 취소할 것으로 세지 않습니다.
 if(changed.some(person=>(person.book_style||'')!==was.get(person.id)))styleUndo.push({book:book.id,was});
 if(styleUndo.length>200)styleUndo.shift();
 paintBookStyle(changed,held);
 return true;
}
// ── 저장: [저장]이나 Ctrl+S를 눌러야 저장됩니다(2026-12-17 사장님: 사람이 실수를 할 수 있으니까). [취소]는 마지막으로
// 저장한 모양으로 돌아갑니다. savedStyles는 저장되어 있는 모양(인물 번호 → book_style)입니다.
function keepSavedStyles(){styleDirty.clear();savedStyles=new Map((book?.persons||[]).filter(p=>p.book_style).map(p=>[p.id,p.book_style]));}
function unsavedStyles(){
 if(!book||!styleDirty.size)return [];
 return book.persons.filter(p=>styleDirty.has(p.id)&&(p.book_style||'')!==(savedStyles.get(p.id)||'')).map(p=>[p.id,p.book_style||'']);
}
// [편집하기]를 눌러야 글자를 고칠 수 있고, 그때만 편집 단추가 켜집니다(2026-12-17 사장님: 실수를 막음).
// 단추는 늘 제자리에 있고, [편집하기] 자리에 [저장] [취소]가 나옵니다.
// [기록 항목마다 줄바꿈], [이전 버전 글자형태로]도 편집에 듭니다: 저장해야 남고, 취소하면 savedLook으로 돌아갑니다.
function holdLook(){savedLook=book?{old:oldLook(),breaks:noteBreaks,steps:JSON.stringify(textSteps),back:readStyleBack()}:null;}
function lookChanged(){
 if(!bookEditing||!savedLook)return false;
 const back=readStyleBack();
 return oldLook()!==savedLook.old||noteBreaks!==savedLook.breaks||JSON.stringify(textSteps)!==savedLook.steps||(back!==savedLook.back&&JSON.stringify(back)!==JSON.stringify(savedLook.back));
}
const hasEdits=()=>unsavedStyles().length>0||lookChanged();
function setOldLook(old){if(old)delete newLooks[book.id];else newLooks[book.id]=1;bookKept=null;}
async function saveEdits(){await saveBookStyles();keepStyleBack(readStyleBack());keepLook();holdLook();}
function setBookEditing(on){
 bookEditing=on;holdLook();
 styleUndo=[];
 dropCaret();bookLetGo();getSelection()?.removeAllRanges();
 paintBookEdit();
}
async function cancelEdits(){
 const ids=new Set(unsavedStyles().map(([id])=>id)),people=book.persons.filter(p=>ids.has(p.id)),look=lookChanged();
 if(!people.length&&!look)return;
 people.forEach(p=>{p.book_style=savedStyles.get(p.id)||'';});
 styleUndo=[];
 if(look){
  clearTimeout(styleLayoutTimer);styleLayoutTimer=0;
  noteBreaks=savedLook.breaks;textSteps=JSON.parse(savedLook.steps);
  setOldLook(savedLook.old);
  styleBack={book:book.id,styles:savedLook.back};
  bookKept=null;
 }else paintBookStyle(people,[]);
 styleDirty.clear();
 // 단추부터 [편집하기]로 돌려놓고 책을 다시 나눕니다.
 setBookEditing(false);
 if(look)await drawing(redrawBook);
}
async function keepEdits(){
 if(!hasEdits()){message('저장할 변경 없음');return;}
 await saveEdits();
 paintBookEdit();
 message('저장 완료');
}
// 족보책을 떠나기 전에 묻습니다. [취소]면 떠나지 않고 이어서 편집합니다(must: 이미 다른 족보로 넘어가는 중이면 저장).
async function leaveEdits(must=false){
 if(!await leaveSiblings(must))return false;
 if(!hasEdits()){if(bookEditing)setBookEditing(false);return true;}
 if(!must&&!await ask('저장하지 않은 편집 있음 · [저장]을 누르면 저장하고 이동','저장'))return false;
 await saveEdits();
 setBookEditing(false);
 return true;
}
addEventListener('beforeunload',event=>{if(hasEdits()||hasSiblingEdits()||pendingMoves().length)event.preventDefault();});
async function saveBookStyles(){
 await styleSaving?.catch(()=>{});
 if(!book||!styleDirty.size)return;
 const ids=styleDirty,styles={};
 styleDirty=new Set();
 for(const person of book.persons)if(ids.has(person.id))styles[person.id]=person.book_style||'';
 styleSaving=api('/books/'+book.id+'/book-styles','PUT',{styles});
 try{await styleSaving;for(const id in styles)styles[id]?savedStyles.set(Number(id),styles[id]):savedStyles.delete(Number(id));}catch(err){ids.forEach(id=>styleDirty.add(id));throw err;}finally{styleSaving=null;}
}
// 쪽을 다시 나누기 전에 기다리는 시간. 단추를 이어 누르는 동안은 기다립니다. 다시 나누는 일은 5천 명에 0.4초, 2만 3천 명에
// 1초라, 3천 명이 넘으면 무조건 4초를 기다리던 것을 줄였습니다(2026-12-18 사장님: 멈칫함). 1천 명까지는 다시 나누는 데
// 0.05초쯤이라 바로 나눕니다. 0.3초를 기다리면 아버지 줄이 아들 줄보다 한 박자 늦게 따라갑니다(2026-12-19 사장님).
const relayoutRest=()=>{const many=book.persons.length;return many>50000?4000:many>10000?2000:many>3000?1000:many>1000?300:0;};
function relayoutLater(rest=relayoutRest()){
 clearTimeout(styleLayoutTimer);
 styleLayoutTimer=setTimeout(()=>{
  if(bookPointerDown){relayoutLater(Math.max(300,relayoutRest()));return;}
  styleLayoutTimer=0;
  if(view==='book'&&!printLayerKind)relayoutBook();
 },rest);
}
// 같은 분이 여러 장에 실릴 때(다음 묶음의 첫 줄에 되풀이, 긴 기록은 다음 장에 이어짐) 어느 자리인지. 전에는 몇 번째로
// 나오는지(nth)로만 찾아, 줄간격을 넓혀 실리는 장 수가 달라지면 270쪽에서 69쪽으로 화면이 올라갔습니다(2026-12-18
// 사장님, 손님 메일). 장에서 몇째 줄(세대)인지와 이어진 조각으로 찾습니다.
function bookPlace(section){
 const row=section?.closest('.genealogy-generation'),edge=section?.closest('.genealogy-entries')?.getBoundingClientRect().right;
 return {row:row?[...row.parentElement.children].filter(one=>one.classList.contains('genealogy-generation')).indexOf(row):-1,piece:Number(section?.dataset.piece||0),cut:section?.dataset.piece!==undefined,edge};
}
// char({key,at})를 주면 그 글자가 보이는 조각을 고릅니다.
function bookPlaceNth(id,nth,place,char){
 const all=bookSections(id);
 if(!all.length)return 0;
 const same=place?[...all.keys()].filter(i=>bookPlace(all[i]).row===place.row):[];
 if(!same.length)return Math.min(nth||0,all.length-1);
 const shown=char&&same.find(i=>{
  const at=bookSpot({id,key:char.key,nth:i},char.at,false),box=all[i].closest('.genealogy-entries')?.getBoundingClientRect();
  if(!at||!box)return false;
  const range=document.createRange();range.setStart(...at);range.setEnd(at[0],at[1]+1);
  const r=range.getBoundingClientRect(),x=(r.left+r.right)/2;
  return x>box.left&&x<box.right;
 });
 return shown??same[Math.min(place.piece,same.length-1)];
}
// 보던 자리(spot)를 화면의 같은 높이에 둡니다. 여러 장에 이어진 기록은 조각마다 오른쪽 끝이 달라 장의 오른쪽 끝을 맞춥니다.
function keepSpot(frame,spot){
 const node=bookSections(spot.id)[bookPlaceNth(spot.id,spot.nth,spot.place,spot.char)];
 if(!node)return;
 const r=node.getBoundingClientRect(),now=bookPlace(node),sheet=spot.place?.edge!==undefined&&(now.cut||spot.place.cut);
 frame.scrollLeft+=sheet?now.edge-spot.place.edge:r.right-spot.right;frame.scrollTop+=r.top-spot.top;
}
// 쪽을 다시 나누되, 보던 사람이 화면의 같은 자리에 있게 합니다.
function bookAnchor(picked){
 const frame=$('#view .zoom-scroll'),within=frame?.getBoundingClientRect();
 return (picked[0]&&bookSections(picked[0].id)[picked[0].nth])||(bookCaret&&bookSections(bookCaret.id)[caretRect()?.nth||0])||[...document.querySelectorAll('#view [data-book-person]')].find(one=>{const r=one.getBoundingClientRect();return within&&r.bottom>Math.max(0,within.top)&&r.top<Math.min(innerHeight,within.bottom)&&r.right>within.left&&r.left<within.right;});
}
// 쪽을 나누는 사이 다른 글자를 잡았거나 화면을 옮겼으면, 앞서 고친 사람이 아니라 지금 보는 자리를 지킵니다. 전에는 큰
// 족보에서 멈칫하는 동안 다른 사람을 드래그하면 화면이 몇 장 위나 아래로 밀렸습니다(2026-12-18 사장님, 손님 메일).
function bookAnchorNow(picked){
 const within=$('#view .zoom-scroll')?.getBoundingClientRect();
 const seen=one=>{if(!one||!within)return false;const r=one.getBoundingClientRect();return r.bottom>Math.max(0,within.top)&&r.top<Math.min(innerHeight,within.bottom)&&r.right>within.left&&r.left<within.right;};
 const now=bookPicked()[0],live=now?.section||(now&&bookSections(now.id)[now.nth]);
 return [live,picked[0]&&bookSections(picked[0].id)[picked[0].nth],bookCaret&&bookSections(bookCaret.id)[caretRect()?.nth||0]].find(seen)||bookAnchor([]);
}
// 단추를 거듭 눌러도 처음 보던 자리로 돌아오게, 기준으로 삼은 사람과 자리를 적어 둡니다. 전에는 누를 때마다 기준이
// 바뀌어, 체크를 했다 풀었다 하면 화면이 엉뚱한 장으로 밀려났습니다(2026-12-17 사장님). 화면을 움직이면 새로 잡습니다.
let viewSpot=null;
const zoomNow=()=>document.querySelector('.zoom-level')?.textContent||'';
async function relayoutBook(){
 const picked=bookPicked().map(one=>({...one,nth:one.nth??Math.max(0,bookSections(one.id).indexOf(one.section))}));
 if(bookCanSwap()){
  const presses=pointerPresses;
  if(picked.length)bookHeld=picked;
  // later: 나누는 사이 새로 드래그한 글자. 장을 갈아 끼우면 풀리므로 다시 잡습니다.
  let used=null,later=null;
  const done=await swapBook(()=>{
   const frame=$('#view .zoom-scroll'),box=frame.getBoundingClientRect(),kept=viewSpot;
   if(!picked.length&&!bookCaret&&kept&&kept.book===book&&kept.zoom===zoomNow()&&kept.left===frame.scrollLeft&&kept.down===frame.scrollTop){
    used=kept;
    return kept.id?{id:kept.id,nth:kept.nth,place:{...kept.place,edge:box.left+kept.edge},right:box.left+kept.right,top:box.top+kept.top}:null;
   }
   if(presses!==pointerPresses)later=bookPicked().map(it=>({...it,nth:it.nth??Math.max(0,bookSections(it.id).indexOf(it.section))}));
   for(const it of [...picked,...later||[],...bookCaret?[bookCaret]:[]])it.place=bookPlace(bookSections(it.id)[it.nth||0]);
   const one=bookAnchorNow(picked);
   if(!one){used={id:0};return null;}
   const id=Number(one.dataset.bookPerson),r=one.getBoundingClientRect(),nth=bookSections(id).indexOf(one);
   const place=bookPlace(one),mine=(later||picked).find(it=>it.id===id)||(bookCaret?.id===id?{key:bookCaret.key,from:bookCaret.at}:null);
   used={id,nth,place,edge:place.edge-box.left,right:r.right-box.left,top:r.top-box.top};
   return {id,nth,place,char:mine&&{key:mine.key,at:mine.from},right:r.right,top:r.top};
  });
  if(!done)return;
  const held=$('#view .zoom-scroll');
  for(const it of [...picked,...later||[]])it.nth=bookPlaceNth(it.id,it.nth,it.place,{key:it.key,at:it.from});
  if(bookCaret?.place)bookCaret.nth=bookPlaceNth(bookCaret.id,bookCaret.nth,bookCaret.place,{key:bookCaret.key,at:bookCaret.at});
  viewSpot=picked.length||bookCaret||!used||!held?null:{...used,book,zoom:zoomNow(),left:held.scrollLeft,down:held.scrollTop};
  if(picked.length&&presses===pointerPresses)bookHold(picked);
  else if(later?.length)bookHold(later);
  paintCaret();
  return;
 }
 const section=bookAnchor(picked);
 const id=section?Number(section.dataset.bookPerson):0,nth=section?bookSections(id).indexOf(section):0;
 const was=section?.getBoundingClientRect(),place=section&&bookPlace(section),page=scrollY;
 const presses=pointerPresses;
 // 다시 나누는 동안 누른 단추도 드래그한 글자에 그대로 듭니다.
 if(picked.length)bookHeld=picked;
 renderBook(null);
 const run=bookRun;
 if(!section)return;
 for(let tries=0;tries<1200&&run===bookRun&&!bookStore.personPart.has(id);tries++)await new Promise(done=>setTimeout(done,tries<40?25:250));
 if(book.persons.length<=3000)await bookDone();
 if(run!==bookRun||view!=='book')return;
 showBookPart(bookStore.personPart.get(id));
 const now=$('#view .zoom-scroll');
 if(!bookSections(id).length||!now)return;
 scrollTo(scrollX,page);
 keepSpot(now,{id,nth,place,right:was.right,top:was.top});
 // 다시 나누는 사이에 새로 드래그했으면 그것을 둡니다.
 if(picked.length&&presses===pointerPresses)bookHold(picked);
 paintCaret();
}
document.addEventListener('keydown',event=>{
 if(!bookEditing||view!=='book'||!book||printLayerKind||document.querySelector('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||''))return;
 if(bookCaret&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing&&document.activeElement===document.body){
  if(event.key==='Enter'){event.preventDefault();typeAtCaret('line');return;}
  if(event.key===' '){event.preventDefault();typeAtCaret('space');return;}
  if(event.key==='Backspace'||event.key==='Delete'){event.preventDefault();typeAtCaret('back');return;}
  if(/^Arrow/.test(event.key)){event.preventDefault();if(event.shiftKey)shiftCaret(event.key);else{caretAnchor=null;getSelection().removeAllRanges();moveCaret(event.key);}return;}
  if(event.key==='Escape')dropCaret();
 }
 // 편집하는 동안 스페이스는 공백을 넣는 키입니다. 커서가 없어도 화면이 내려가지 않습니다.
 if(event.key===' '&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!document.activeElement?.closest?.('button,a,summary,[role=button]')){event.preventDefault();hint('공백 넣을 자리 선택 필요');return;}
 // 글자를 치거나 드래그한 글자를 지우려 하면 고치는 곳을 알립니다.
 if(!event.ctrlKey&&!event.altKey&&!event.metaKey&&(bookCaret||bookPicked().length)&&(event.key.length===1||['Process','Backspace','Delete'].includes(event.key))&&!document.activeElement?.closest?.('button,a')){event.preventDefault();if(!event.repeat)hint(typedHint());return;}
 if(event.ctrlKey&&!event.altKey&&!event.shiftKey&&event.code==='KeyS'){event.preventDefault();run(keepEdits)(event);return;}
 if(event.ctrlKey&&!event.altKey&&!event.shiftKey&&event.code==='KeyZ'){if(undoBookStyle())event.preventDefault();return;}
 const change=bookStyleKey(event);
 if(change&&changeBookStyle(change))event.preventDefault();
});
// 글자 편집 줄: 족보책의 편집과 보기 설정을 한 줄에 모았습니다(2026-12-17 사장님: 아래한글처럼 간단하게).
function paintBookEdit(){
 const bar=$('#bookEdit'),show=view==='book'&&!!book&&!printLayerKind;
 if(show&&!hanjaReadings)loadHanjaDict().catch(()=>{});
 bar.hidden=!show;
 // 가계도 표시 항목 줄은 편집 줄이 나오는 바로 그때 뺍니다. 먼저 빼면 위 띠가 잠깐 줄었다 늘어 화면이 튑니다.
 if(show)document.querySelector('.view-bar > #treeOptions')?.remove();
 document.body.classList.toggle('book-editing',show);
 if(!show){caretMark.hidden=true;return;}
 const people=new Map(book.persons.map(p=>[p.id,p])),bold=new Set();
 for(const one of bookPicked()){
  const person=people.get(one.id);
  if(!person)continue;
  const chars=runsOn(person,one.key,one.text),leads=one.key==='n'?leadBare(bookNote(person)):new Set();
  for(let i=one.from;i<one.to;i++)bold.add(shownBold(leads,i,chars?.[i]?.[2])?1:0);
 }
 bar.querySelector('[data-edit=bold]').setAttribute('aria-pressed',String(bold.size===1&&bold.has(1)));
 paintSize();
 $('#noteBreaks').checked=noteBreaks;
 $('#styleEdit').hidden=bookEditing;bar.querySelector('.edit-save').hidden=!bookEditing;
 bar.classList.toggle('locked',!bookEditing);
 bar.querySelectorAll('[data-edit],#styleSize,#noteBreaks,#bookStyleReset').forEach(button=>{button.disabled=!bookEditing;});
 const undone=oldLook(),reset=$('#bookStyleReset');
 reset.textContent=undone?'지금 버전 글자형태로':'이전 버전 글자형태로';
 reset.title=undone?'지금 버전(12.6)의 글자구조로 바꾸기':'이전 버전(12.5)의 글자구조로 되돌리기';
 if(!people.has(bookCaret?.id))bookCaret=null;
 if(!bookCaret)caretMark.hidden=true;
}
// 크기를 숫자로 적는 칸(2026-12-18 사장님: 아래한글처럼). 드래그한 글자의 크기가 보이고, 크기가 섞였으면 비어 있습니다.
// 적고 Enter를 누르거나 다른 곳을 누르면 바뀝니다. Esc는 그만두기.
// 커서만 놓고 적으면 커서가 든 칸(이름, 생년, 기록 …) 전체의 크기가 바뀌고, 바뀔 글자가 칠해집니다(2026-12-18 사장님:
// 수동 입력인데 드래그하지 않으면 적지 못하게 막혀 있었음).
let sizeTyped=false,sizeCaret=null,sizeFixed=false;
// 세대 표시(二十八世)나 족보 제목만 드래그했는지. 이름과 기록이 아니라 모양을 바꾸지 않는 글자입니다(2026-12-18 사장님:
// 드래그했는데 드래그하라고 나왔음).
const LABEL_FIXED='세대 표시와 족보 제목은 바꿀 수 없습니다. 이름이나 기록 글자를 드래그해 주세요.';
function fixedPicked(){
 const selection=getSelection();
 return !!selection?.rangeCount&&!selection.isCollapsed&&!bookPicked().length&&!!$('#view .book-sheet')&&selection.getRangeAt(0).intersectsNode($('#view .zoom-body'));
}
function caretPiece(){
 if(!bookCaret)return [];
 const text=caretText(),{id,key}=bookCaret,nth=bookCaret.nth||0,section=bookSections(id)[nth];
 return text&&section?[{id,key,text,from:0,to:text.length,nth,section}]:[];
}
function pickedSizes(){
 const people=new Map(book.persons.map(p=>[p.id,p])),sizes=new Set();
 for(const one of bookPicked()){
  const person=people.get(one.id);
  if(!person)continue;
  const chars=runsOn(person,one.key,one.text);
  for(let i=one.from;i<one.to;i++)sizes.add(ptOf((chars?.[i]?.[0]||runBase(one.key))+textStep()));
 }
 // 드래그하지 않고 누르기만 했으면 커서 다음 글자의 크기(칸 끝이면 마지막 글자).
 if(!sizes.size&&bookCaret){
  const {person,part}=caretPart(),text=bareText(part?.textContent);
  if(person&&text)sizes.add(ptOf((runsOn(person,bookCaret.key,text)?.[Math.min(bookCaret.at,text.length-1)]?.[0]||runBase(bookCaret.key))+textStep()));
 }
 return sizes;
}
function paintSize(){
 if(sizeTyped||document.activeElement===$('#styleSize'))return;
 const sizes=bookEditing?pickedSizes():new Set();
 $('#styleSize').value=sizes.size===1?[...sizes][0].toFixed(1):'';
}
function commitSize(){
 const box=$('#styleSize'),typed=sizeTyped,size=Math.round(parseFloat(box.value)*10)/10;
 sizeTyped=false;
 if(document.activeElement===box)box.blur();
 sizeCaret=null;
 const picked=bookPicked();
 if(typed&&size>0&&!picked.length&&bookEditing)hint(sizeFixed?LABEL_FIXED:'크기를 바꿀 글자를 먼저 눌러 주세요.');
 if(typed&&size>0&&picked.length&&bookEditing){
  const step=textStep(),ranges=picked.map(one=>sizeRange(one.key)),low=ptOf(Math.min(...ranges.map(one=>one[0]))+step),high=ptOf(Math.max(...ranges.map(one=>one[1]))+step);
  changeBookStyle(['sizeTo',size]);
  if(size<low||size>high)hint(`글자 크기 ${low.toFixed(1)}~${high.toFixed(1)}포인트만 가능`);
 }
 paintBookEdit();
}
(()=>{
 const box=$('#styleSize');
 box.addEventListener('pointerdown',event=>{
  if(document.activeElement===box)return;
  const chosen=bookPicked(),picked=chosen.length?chosen:caretPiece();
  sizeFixed=fixedPicked();
  event.preventDefault();
  sizeCaret=chosen.length?null:bookCaret;
  const held=picked.map(one=>({...one,nth:one.nth??Math.max(0,bookSections(one.id).indexOf(one.section))}));
  bookLetGo();
  if(held.length){dropCaret();bookMark(held);}
  box.focus();box.select();
 });
 box.addEventListener('mousedown',event=>{if(document.activeElement!==box||event.detail<2&&box.selectionStart!==box.selectionEnd)event.preventDefault();});
 box.addEventListener('input',()=>{sizeTyped=true;const clean=box.value.replace(/[^0-9.]/g,'');if(clean!==box.value)box.value=clean;});
 box.addEventListener('keydown',event=>{
  if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();event.stopPropagation();commitSize();}
  else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();sizeTyped=false;box.blur();const held=bookHeld;if(sizeCaret){bookLetGo();bookCaret=sizeCaret;sizeCaret=null;paintCaret();}else if(held?.length)bookHold(held);paintBookEdit();}
  else if(event.ctrlKey&&event.code==='KeyS')commitSize();
 });
})();
let editPaintTimer=0;
function paintBookEditSoon(){clearTimeout(editPaintTimer);editPaintTimer=setTimeout(paintBookEdit,60);}
document.addEventListener('selectionchange',()=>{if(view==='book')paintBookEditSoon();});
(()=>{
 const bar=$('#bookEdit');
 let holding=0;
 const stop=()=>{clearTimeout(holding);holding=0;};
 const press=button=>{
  const what=button.dataset.edit;
  if(what==='all'){changeTextStep(Number(button.dataset.step));return;}
  const chosen=bookPicked();
  if(what&&!chosen.length){stop();hint(fixedPicked()?LABEL_FIXED:'바꿀 글자를 먼저 드래그해 주세요.');return;}
  // 크기·자간·줄간격 모두 한 번에 전보다 절반만(2026-12-24 사장님: 0.5씩).
  if(what)changeBookStyle([what,Number(button.dataset.step)*(what==='line'?2.5:what==='gap'?0.5:1)]);
  paintBookEdit();
 };
 // 누르고 있으면 이어서 바뀝니다. 드래그한 글자가 풀리지 않게 누르는 동작은 글자 쪽에 넘기지 않습니다.
 bar.addEventListener('pointerdown',event=>{
  if(event.target.id==='styleSize')return;
  if(sizeTyped||document.activeElement?.id==='styleSize')commitSize();
  event.preventDefault();
  const button=event.target.closest('button');
  if(event.button!==0||!button||button.disabled)return;
  stop();press(button);
  const whole=button.dataset.edit==='all';
  if(!whole&&(!['size','gap','line'].includes(button.dataset.edit)||!bookPicked().length))return;
  const again=()=>{holding=setTimeout(again,whole?350:90);press(button);};
  holding=setTimeout(again,600);
 });
 bar.addEventListener('mousedown',event=>{if(event.target.id!=='styleSize')event.preventDefault();});
 ['pointerup','pointercancel','blur'].forEach(type=>addEventListener(type,stop));
 // 키보드로 누른 때(마우스는 위에서 이미 처리).
 bar.addEventListener('click',event=>{const button=event.target.closest('button');if(button&&event.detail===0)press(button);});
})();
// 족보책은 이전 버전(12.5) 글자형태로 열립니다. [지금 버전 글자형태로]를 누르면 12.6의 큰 기록 글자가 되고
// 단추는 [이전 버전 글자형태로]가 됩니다(2026-12-17 사장님: 12.6으로 올린 손님의 책 모양이 다 바뀜). 두 모양은 저마다
// 편집한 글자를 따로 가지며, 누를 때마다 서로 바뀌어 잃는 것이 없습니다. 보이지 않는 쪽의 편집은 저장할 때 이 PC에 적어 둡니다.
// 부인 이름은 두 모양 모두 안씨·安氏로 한 번만 나옵니다(2026-12-17 사장님).
// [기록 항목마다 줄바꿈]은 이전 버전에도 있던 손님의 설정이라 이 단추로는 바뀌지 않습니다.
let styleBack=null;
const styleBackKey=()=>'jocboBack.'+book.id;
function readStyleBack(){
 if(styleBack?.book!==book.id){
  let kept=null;
  try{kept=JSON.parse(localStorage.getItem(styleBackKey())||'null');}catch{}
  styleBack={book:book.id,styles:kept?.styles||{}};
 }
 return styleBack.styles;
}
function keepStyleBack(styles){
 styleBack={book:book.id,styles};
 // 아주 큰 족보라 적어 둘 자리가 모자라면 앱을 닫을 때까지만 남습니다.
 try{localStorage.removeItem(styleBackKey());if(Object.keys(styles).length)localStorage.setItem(styleBackKey(),JSON.stringify({styles}));}catch{}
}
function keepLook(){
 try{
  localStorage.setItem('jocbo.noteBreaks',noteBreaks?'1':'0');
  Object.keys(textSteps).length?localStorage.setItem('jocbo.textSteps',JSON.stringify(textSteps)):localStorage.removeItem('jocbo.textSteps');
  Object.keys(newLooks).length?localStorage.setItem('jocbo.newLooks',JSON.stringify(newLooks)):localStorage.removeItem('jocbo.newLooks');
 }catch{}
}
function setTextStep(step){if(step)textSteps[textStepKey()]=step;else delete textSteps[textStepKey()];bookKept=null;}
// 책 전체의 이름·생졸·기록·배우자 글자를 한꺼번에 0.5포인트씩. 드래그해서 따로 바꾼 글자도 그만큼 함께 바뀝니다.
function changeTextStep(by){
 if(!bookEditing)return;
 const was=textStep(),step=pxRound(was+by*PT_PX/2);
 if(step<TEXT_STEP[0]-1e-6||step>TEXT_STEP[1]+1e-6){hint(by<0?'더 작게 줄일 수 없습니다.':'더 크게 늘릴 수 없습니다.');return;}
 styleUndo.push({book:book.id,step:was});
 if(styleUndo.length>200)styleUndo.shift();
 clearTimeout(styleLayoutTimer);styleLayoutTimer=0;
 setTextStep(step);
 run(()=>drawing(redrawBook))();
}
const redrawBook=()=>bookCanSwap()?relayoutBook():render();
async function switchLook(){
 if(!bookEditing)return;
 clearTimeout(styleLayoutTimer);styleLayoutTimer=0;
 bookLetGo();dropCaret();
 const coming=readStyleBack(),going=Object.fromEntries(book.persons.filter(p=>p.book_style).map(p=>[p.id,p.book_style]));
 for(const person of book.persons){
  const style=coming[person.id]||'';
  if((person.book_style||'')!==style){person.book_style=style;styleDirty.add(person.id);}
 }
 styleBack={book:book.id,styles:going};
 setOldLook(!oldLook());
 styleUndo=[];
 bookKept=null;
 // 단추 이름은 책이 다시 나뉘기를 기다리지 않고 누르는 즉시 바꿉니다. 느린 PC에서는 눌리지 않은 것처럼 보여
 // 한 번 더 누르고, 그러면 제자리로 돌아왔습니다(2026-12-17 사장님).
 paintBookEdit();
 await drawing(redrawBook);
 paintBookEdit();
}
function bindNoteOptions(){
 paintBookEditSoon();
}
// 두 번 빠르게 누른 것(더블클릭)은 한 번으로 셉니다. 바뀌었다가 바로 돌아와 동작하지 않은 것처럼 보였습니다.
let lookPressed=0;
$('#bookStyleReset').onclick=event=>{
 if(event.timeStamp-lookPressed<250)return;
 lookPressed=event.timeStamp;
 run(switchLook)(event);
};
// [편집하기]와 [저장] [취소]는 같은 자리라, 더블클릭하면 켜졌다가 바로 꺼졌습니다. 바뀐 바로 뒤에 누른 것은 세지 않습니다.
let editTurned=0;
const turnOnce=fn=>event=>{if(event.timeStamp-editTurned<350)return;editTurned=event.timeStamp;fn(event);};
$('#styleEdit').onclick=turnOnce(run(async()=>{await loadHanjaDict().catch(()=>{});setBookEditing(true);}));
$('#styleSave').onclick=turnOnce(run(async()=>{if(hasEdits())await keepEdits();setBookEditing(false);}));
$('#styleCancel').onclick=turnOnce(run(async()=>{await cancelEdits();setBookEditing(false);}));
$('#noteBreaks').onchange=event=>{
 noteBreaks=event.target.checked;
 bookKept=null;
 drawing(redrawBook);
};
function treeLegendHTML(){
 const clan=book?[book.bon_gwan,book.clan_name].filter(Boolean).map(scriptText).join(' '):'';
 return `<p class="tree-legend"><span><i class="line-solid"></i>${esc(clan||'이 족보')} 계대</span>`
  +'<span><i class="line-dashed"></i>혼인으로 들어온 분의 친가</span></p>';
}
const RELATIVE_LABELS={parent:'부모',child:'자녀',spouse:'배우자',sibling:'형제자매'};
// 배우자가 한 분이면 오른쪽에, 둘 이상이면 본처를 왼쪽에 두고 후처는 오른쪽에 혼인 순서대로 세웁니다
// (2026-12-21 손님 요청). 형제는 왼쪽부터 나이순이므로 본처의 자녀가 후처의 자녀보다 왼쪽에 섭니다.
// 혼인마다 자녀와 내려가는 선을 따로 가지는 것은 그대로입니다.
function orderMembers(host,mates){
 return mates.length>1?[mates[0],host,...mates.slice(1)]:[host,...mates];
}
// 한 남편의 자녀 선이 어머니끼리 같은 높이에서 겹치면 한 어머니의 자녀처럼 보이므로, 겹치는 선만 높이를 나눕니다
// (2026-12-21). 다른 선의 범위 안에서 내려오는 선을 위에 두면 서로 건너지르지 않습니다. 겹치지 않으면 전과 같은 가운데입니다.
function splitRails(rails){
 const meets=(a,b)=>a!==b&&a.from<b.to-.5&&b.from<a.to-.5;
 const mixed=rails.filter(a=>rails.some(b=>meets(a,b)));
 const inside=a=>mixed.filter(b=>meets(a,b)&&a.sx>b.from&&a.sx<b.to).length;
 mixed.map(a=>[a,inside(a)]).sort((a,b)=>b[1]-a[1]).forEach(([a],i)=>{a.rail=(i+1)/(mixed.length+1);});
 return rails;
}
// Zooming keeps the point under the pointer still, so a wide tree can be pulled
// back to see its shape and pushed in to read a card without losing your place.
const ZOOM_MIN=0.25,ZOOM_MAX=3;
function wrapZoom(inner,trailing=''){
 return '<div class="zoom-bar" title="끌어서 이동 · Ctrl + 휠로 확대·축소">'
  +'<button type="button" class="secondary" data-zoom="out" aria-label="축소">−</button>'
  +'<span class="zoom-level">100%</span>'
  +'<button type="button" class="secondary" data-zoom="in" aria-label="확대">+</button>'
  +'<button type="button" class="secondary" data-zoom="reset">100%</button>'
  +'<button type="button" class="secondary" data-zoom="fit">맞추기</button>'
  +'<button type="button" class="secondary" data-zoom="full" aria-pressed="false">전체 화면</button>'
  // Printing is looked for where the drawing is, not only at the top of the page.
  // 후손 보기·관계 인물 보기에서는 보이는 사람만 인쇄되므로 단추 이름과 색을 바꿉니다(2026-12-25 사장님).
  +(()=>{const focus=view==='tree'&&treeFocusIds()?treeFocus.kind:'';
   return focus?`<button type="button" class="zoom-print-focus" data-zoom-print>${focus==='desc'?'후손 인쇄':'관계인물 인쇄'}</button>`:'<button type="button" class="secondary" data-zoom-print>인쇄 / PDF</button>';})()
  // The view tabs' own 한글/한자 switch is covered in 전체 화면, so it rides
  // along on this bar there.
  +'<button type="button" class="secondary zoom-script" data-script-toggle="page">한글로 보기</button>'
  +'<small><span class="long">끌어서 이동 · Ctrl + 휠로 확대·축소</span><span class="short">끌어서 이동<br>Ctrl+휠 확대</span></small>'+trailing+'</div>'
  +`<div class="zoom-scroll"><div class="zoom-sizer"><div class="zoom-body">${inner}</div></div></div>`
  +'<div class="zoom-hbar" aria-hidden="true" hidden><div></div></div>'
  +'<div class="frame-resizer" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="보기 높이 조절" title="끌어서 높이 조절 · 두 번 누르면 기본 높이"></div>';
}
// The window onto a wide tree can be dragged taller from the rule under it, and
// the height is kept; or the view can take the whole browser window. That is a
// class on <body> rather than the browser's fullscreen, so it survives the redraw
// after a person is saved, and the dialogs still open above it.
const FRAME_MIN=240;
let frameHeight=0;
try{frameHeight=Number(localStorage.getItem('jocbo.frameHeight'))||0;}catch{}
function applyFrameHeight(px){
 frameHeight=px?Math.max(FRAME_MIN,Math.round(px)):0;
 const scroll=$('.zoom-scroll');
 if(scroll){scroll.style.height=frameHeight?frameHeight+'px':'';scroll.style.maxHeight=frameHeight?'none':'';}
 try{frameHeight?localStorage.setItem('jocbo.frameHeight',String(frameHeight)):localStorage.removeItem('jocbo.frameHeight');}catch{}
 if(!frameHeight)fitFrame();
}
function setViewFull(on){
 document.body.classList.toggle('view-full',on);
 // In 전체 화면 the bar floats over the whole window, which it cannot do from
 // inside the sticky row of tabs; it goes back there after.
 const bar=$('.zoom-bar');
 if(bar)(on?document.body:$('#viewTools')).append(bar);
 (on?document.body:$('.view-bar')).append($('#bookEdit'));
 if(!on)fitFrame();
 document.querySelectorAll('[data-zoom="full"]').forEach(button=>{button.textContent=on?'전체 화면 닫기':'전체 화면';button.setAttribute('aria-pressed',String(on));});
}
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&document.body.classList.contains('view-full')&&!document.querySelector('dialog[open]'))setViewFull(false);
});
function bindFrame(){
 const handle=$('.frame-resizer'),scroll=$('.zoom-scroll');
 if(!handle||!scroll)return;
 applyFrameHeight(frameHeight);
 setViewFull(document.body.classList.contains('view-full'));
 $('[data-zoom="full"]').onclick=()=>setViewFull(!document.body.classList.contains('view-full'));
 const script=$('.zoom-bar [data-script-toggle]');
 if(script){script.onclick=()=>toggleScript(script);paintScriptToggle();}
 handle.onpointerdown=event=>{
  event.preventDefault();
  try{handle.setPointerCapture(event.pointerId);}catch{}
  document.body.classList.add('resizing-rows');
  const move=moved=>applyFrameHeight(moved.clientY-scroll.getBoundingClientRect().top);
  const stop=()=>{
   window.removeEventListener('pointermove',move);
   window.removeEventListener('pointerup',stop);
   window.removeEventListener('pointercancel',stop);
   document.body.classList.remove('resizing-rows');
  };
  window.addEventListener('pointermove',move);
  window.addEventListener('pointerup',stop);
  window.addEventListener('pointercancel',stop);
 };
 handle.ondblclick=()=>applyFrameHeight(0);
 handle.onkeydown=event=>{
  const step=event.shiftKey?120:40,now=scroll.getBoundingClientRect().height;
  if(event.key==='ArrowDown'){applyFrameHeight(now+step);event.preventDefault();}
  if(event.key==='ArrowUp'){applyFrameHeight(now-step);event.preventDefault();}
 };
}
// Switching script or a display option redraws the whole view, so where the
// reader had scrolled to is kept and put back rather than snapping to the corner.
const zoomScrollAt=new Map();
// Where the frame's top stands once the row of tabs has stuck at the top of
// the window: just under that row.
function underTabs(){
 const bar=document.querySelector('.view-bar');
 return bar?(parseFloat(getComputedStyle(bar).top)||0)+bar.getBoundingClientRect().height+8:0;
}
// Unless the reader has set the frame's height, it takes what is left of the
// window under the row of tabs.
function fitFrame(){
 const frame=$('.zoom-scroll');
 if(!frame||frameHeight||document.body.classList.contains('view-full'))return;
 frame.style.maxHeight=Math.max(240,window.innerHeight-underTabs()-14)+'px';
}
window.addEventListener('resize',()=>fitFrame());
// How many turns of the wheel rest at the foot of the drawing before the
// page goes on below it, and the count of those taken so far.
const FOOT_REST_TURNS=2;
const footRest={count:0,last:0};
let refitZoom=()=>{};
// Told when the zoom changes, which need not move the scroll: the tree puts in
// the cards that zooming out brings into view.
let zoomMoved=()=>{};
// 보기 칸의 아래 끝(제 가로 스크롤바)이 창 밖에 있으면, 창 아래에 붙은 가로 스크롤바를 따로 보여
// 페이지를 끝까지 내리지 않아도 좌우로 옮길 수 있게 합니다(2026-12-25 손님 메일: 세대가 많으면 좌우 이동이 많음).
let hbarWatch=null;
function bindHBar(scroll){
 const hbar=scroll.parentElement.querySelector(':scope > .zoom-hbar');
 hbarWatch?.disconnect();hbarWatch=null;
 if(!hbar)return;
 const fill=hbar.firstElementChild;
 const paint=()=>{
  if(!scroll.isConnected)return;
  const r=scroll.getBoundingClientRect(),wide=scroll.scrollWidth>scroll.clientWidth+1;
  // 가계도에만 띄웁니다: 족보책은 좌우로 옮길 일이 거의 없고(2026-12-26 사장님), 인쇄용 창(?printing)에
  // 뜨면 종이에 찍혀 장이 줄어들었습니다.
  const show=!BOOK_ALL_IN_PAGE&&view==='tree'&&wide&&r.bottom>innerHeight&&r.top<innerHeight-40;
  hbar.hidden=!show;
  if(!show)return;
  hbar.style.width=scroll.clientWidth+'px';
  hbar.style.marginLeft=(r.left-hbar.parentElement.getBoundingClientRect().left+scroll.clientLeft)+'px';
  fill.style.width=scroll.scrollWidth+'px';
  if(Math.abs(hbar.scrollLeft-scroll.scrollLeft)>1)hbar.scrollLeft=scroll.scrollLeft;
 };
 let from=null;
 hbar.onscroll=()=>{if(from==='frame'){from=null;return;}from='bar';scroll.scrollLeft=hbar.scrollLeft;};
 scroll.addEventListener('scroll',()=>{if(from==='bar'){from=null;return;}from='frame';if(!hbar.hidden)hbar.scrollLeft=scroll.scrollLeft;else from=null;},{passive:true});
 hbarWatch=new ResizeObserver(paint);hbarWatch.observe(scroll);
 const sizer=scroll.querySelector('.zoom-sizer');if(sizer)hbarWatch.observe(sizer);
 paint();
}
addEventListener('scroll',()=>{const s=$('.zoom-scroll');const h=s?.parentElement.querySelector(':scope > .zoom-hbar');if(h){const r=s.getBoundingClientRect(),show=!BOOK_ALL_IN_PAGE&&view==='tree'&&s.scrollWidth>s.clientWidth+1&&r.bottom>innerHeight&&r.top<innerHeight-40;if(h.hidden===show){h.hidden=!show;if(show){h.style.width=s.clientWidth+'px';h.firstElementChild.style.width=s.scrollWidth+'px';h.scrollLeft=s.scrollLeft;}}}},{passive:true});
addEventListener('resize',()=>{const s=$('.zoom-scroll');if(s)bindHBar(s);});
function bindZoom(key){
 const scroll=$('.zoom-scroll'),sizer=$('.zoom-sizer'),body=$('.zoom-body');
 zoomMoved=()=>{};
 if(!scroll)return;
 bindHBar(scroll);
 // The controls sit in the row of the view tabs, where there is room, rather
 // than on a line of their own above the drawing.
 const bar=$('#view .zoom-bar');
 // The figure is the new bar's: an old bar still in the row of tabs comes
 // first in the page, and it is about to go.
 const level=bar?.querySelector('.zoom-level')||$('.zoom-level');
 // A bar left floating over the window from before this drawing goes; only
 // the new one stays.
 document.querySelectorAll('body > .zoom-bar').forEach(old=>old.remove());
 if(bar){$('#viewTools').querySelectorAll('.zoom-bar').forEach(old=>old.remove());$('#viewTools').append(bar);}
 bindFrame();
 const wasAt=zoomScrollAt.get(key);
 body.style.transform='none';
 let base={w:body.scrollWidth,h:body.scrollHeight};
 let zoom=1;
 try{zoom=Number(localStorage.getItem('jocbo.zoom.'+key))||1;}catch{}
 const apply=(next,pointerX,pointerY)=>{
  const previous=zoom;
  zoom=Math.min(ZOOM_MAX,Math.max(ZOOM_MIN,next));
  const box=scroll.getBoundingClientRect();
  const ax=pointerX===undefined?box.width/2:pointerX-box.left;
  const ay=pointerY===undefined?box.height/2:pointerY-box.top;
  const px=(scroll.scrollLeft+ax)/previous,py=(scroll.scrollTop+ay)/previous;
  body.style.transform=`scale(${zoom})`;
  sizer.style.width=Math.round(base.w*zoom)+'px';
  sizer.style.height=Math.round(base.h*zoom)+'px';
  scroll.scrollLeft=px*zoom-ax;
  scroll.scrollTop=py*zoom-ay;
  level.textContent=Math.round(zoom*100)+'%';
  try{localStorage.setItem('jocbo.zoom.'+key,String(zoom));}catch{}
  zoomMoved();
 };
 apply(zoom);
 fitFrame();
 // Where the reader was, put back as soon as the drawing reaches that far: a
 // book still being made may not yet. Their own scrolling or dragging first
 // wins.
 let goBack=wasAt||null;
 const tryGoBack=()=>{
  if(!goBack)return;
  if(scroll.scrollHeight-scroll.clientHeight<goBack.top-1||scroll.scrollWidth-scroll.clientWidth<goBack.left-1)return;
  restoring=true;
  scroll.scrollLeft=goBack.left;scroll.scrollTop=goBack.top;
  goBack=null;
 };
 let restoring=false;
 tryGoBack();
 // 족보책은 세로 글이 오른쪽부터 시작합니다. 칸보다 넓은 장(휴대폰 등)을 처음 열면 오른쪽을 먼저 보입니다.
 // 왼쪽 끝 빈 칸만 보여 빈 종이 같았습니다(2026-12-24 사장님). 보던 자리가 있으면 그 자리로 갑니다.
 if(key==='book'&&!wasAt&&scroll.scrollWidth>scroll.clientWidth+1){restoring=true;scroll.scrollLeft=scroll.scrollWidth;}
 // Sheets added to a book being made: the size the zoom scales from grows.
 refitZoom=()=>{
  // 숨어 있는 동안(인쇄 창에서 표지를 볼 때)은 크기가 0으로 읽혀 스크롤 넓이가 0이 됩니다. 재지 않습니다.
  if(!body.offsetParent)return;
  const shown=body.style.transform;
  body.style.transform='none';
  base={w:body.scrollWidth,h:body.scrollHeight};
  body.style.transform=shown;
  sizer.style.width=Math.round(base.w*zoom)+'px';
  sizer.style.height=Math.round(base.h*zoom)+'px';
  tryGoBack();
 };
 scroll.addEventListener('scroll',()=>{
  if(!restoring&&goBack)goBack=null;
  restoring=false;
  zoomScrollAt.set(key,{left:scroll.scrollLeft,top:scroll.scrollTop});
 });
 // Dragging the canvas beats reaching for the scrollbar once the tree is wider
 // than the window. The plain wheel keeps scrolling; Ctrl with it zooms about the
 // pointer, which stays put while everything around it grows.
 scroll.addEventListener('wheel',event=>{
  // Shift + 휠은 좌우로 옮깁니다. 아래로 돌리면 오른쪽, 위로 돌리면 왼쪽(2026-12-25 사장님).
  // 예전에는 아래로 돌릴 때 페이지가 먼저 내려가 오른쪽으로 가지 않았습니다.
  if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&(event.deltaY||event.deltaX)){
   const unit=event.deltaMode===1?40:event.deltaMode===2?scroll.clientWidth:1;
   event.preventDefault();
   scroll.scrollLeft+=(event.deltaY||event.deltaX)*unit;
   return;
  }
  if(!event.ctrlKey&&!event.metaKey){
   // At the top or foot of the frame the wheel goes on to the page. Left to
   // the browser, a turn of the wheel that began inside the frame stays with
   // it after it has reached its end, and the page stands still until the
   // wheel rests.
   // In the print preview the frame is the window's own: the wheel moves the
   // sheets only, never the page behind the layer.
   if(document.body.classList.contains('view-full')||document.body.classList.contains('print-preview')||!event.deltaY)return;
   const step=event.deltaY*(event.deltaMode===1?40:event.deltaMode===2?window.innerHeight:1);
   // Going down, the page comes first: it scrolls until the row of tabs
   // sticks at the top of the window and the frame fills the rest under it,
   // and only then does the drawing inside it move.
   if(step>0){
    const gap=scroll.getBoundingClientRect().top-underTabs();
    const room=document.documentElement.scrollHeight-window.innerHeight-window.scrollY;
    if(gap>1&&room>1){
     event.preventDefault();
     window.scrollBy(0,Math.min(step,gap,room));
     return;
    }
   }
   const atTop=scroll.scrollTop<=0,atFoot=scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-1;
   // At the foot of the drawing the page waits: two more turns rest there,
   // so the end of the tree or the book is seen whole, and the third goes
   // on down to 가족 관계 below it.
   if(step>0&&atFoot){
    event.preventDefault();
    const now=Date.now();
    if(now-footRest.last>1500)footRest.count=0;
    footRest.last=now;
    if(++footRest.count<=FOOT_REST_TURNS)return;
    window.scrollBy(0,step);
    return;
   }
   footRest.count=0;
   if(step<0&&atTop){
    event.preventDefault();
    window.scrollBy(0,step);
   }
   return;
  }
  event.preventDefault();
  apply(zoom*(event.deltaY<0?1.12:1/1.12),event.clientX,event.clientY);
 },{passive:false});
 let pan=null,dragged=false;
 // Where the press lands decides what the drag means. Running prose is left alone
 // so it can be swept and copied; everywhere else — canvas, cards, the handles on
 // them — moves the view, since a press inside a button never starts a selection
 // anyway and a drag there would otherwise do nothing at all. A press that does
 // not move still counts as a click.
 const KEEPS_ITS_OWN_DRAG='.tree-card strong,.tree-card small,.tree-line,.genealogy-person,.genealogy-side,.genealogy-branch,.genealogy-generation h3,input,textarea,select,a';
 // Nothing is cancelled on the press itself: doing so swallows the click the
 // browser would fire afterwards, and a card could no longer be opened. The press
 // only notes where it began; the drag declares itself on the first real movement.
 scroll.addEventListener('pointerdown',event=>{
  const middle=event.button===1;
  if(!middle&&event.button!==0)return;
  // The book as the tree: a drag over the writing selects it, to be copied, and
  // anywhere else — the margins, between the sheets, an empty stretch of a row —
  // it moves the sheets. The middle button moves them from anywhere.
  if(!middle&&event.target.closest(KEEPS_ITS_OWN_DRAG))return;
  // 떨어진 사람을 옮기려고 [+]를 누르거나 부모를 고르는 동안에는 끌면 선이 따라오고 화면은 움직이지 않습니다(2026-12-24 사장님).
  if(!middle&&(event.target.closest('.tree-add.off')||looseSpouseAdd(event.target)))return;
  // 집어 둔 뒤 빈 곳을 눌러 끌면 화면이 움직입니다. 멀리 있는 부모에게 가려고(2026-12-26 사장님). 카드·번호 자리·[+]는 그대로 고르기.
  if(!middle&&siblingPick){
   if(event.target.closest('.tree-node,[data-pick-slot],.tree-add,#siblingNote,button'))return;
   siblingPick.downX=null;
  }
  pan={x:event.clientX,y:event.clientY,left:scroll.scrollLeft,top:scroll.scrollTop,page:window.scrollY};
  dragged=false;
 });
 scroll.addEventListener('pointermove',event=>{
  if(!pan)return;
  const dx=event.clientX-pan.x,dy=event.clientY-pan.y;
  if(!dragged&&Math.abs(dx)<4&&Math.abs(dy)<4)return;
  if(!dragged){
   dragged=true;
   scroll.classList.add('panning');
   if(siblingPick)siblingPick.panning=true;
   // A selection may have begun before this became a drag; drop it.
   const selection=window.getSelection();
   if(selection?.rangeCount)selection.removeAllRanges();
   try{scroll.setPointerCapture(event.pointerId);}catch{}
  }
  event.preventDefault();
  scroll.scrollLeft=pan.left-dx;
  const want=pan.top-dy;
  scroll.scrollTop=want;
  // Past the top or foot of the frame the drag carries on with the page, so
  // the forebears at the top of the tree come down into view even when the
  // page itself was scrolled past them.
  if(!document.body.classList.contains('view-full'))window.scrollTo(window.scrollX,pan.page+want-scroll.scrollTop);
 });
 // 끄는 동안 글자가 선택되지 않게 합니다.
 scroll.addEventListener('selectstart',event=>{if(pan&&dragged)event.preventDefault();});
 const endPan=()=>{pan=null;scroll.classList.remove('panning');if(siblingPick)siblingPick.panning=false;};
 scroll.addEventListener('pointerup',endPan);
 scroll.addEventListener('pointercancel',endPan);
 // A drag that ends on a card must not also open that card.
 scroll.addEventListener('click',event=>{
  if(!dragged)return;
  dragged=false;
  event.preventDefault();
  event.stopPropagation();
 },true);
 // Two fingers spread or pinched zoom about the point between them, as on a
 // phone's photos; one finger still scrolls. The frame's touch-action leaves
 // the pinch to this page rather than to the browser, which would zoom the
 // whole page instead of the drawing.
 let pinch=null;
 const spread=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
 scroll.addEventListener('touchstart',event=>{
  if(event.touches.length!==2)return;
  endPan();
  pinch={distance:spread(event.touches)||1,zoom};
 },{passive:true});
 scroll.addEventListener('touchmove',event=>{
  if(!pinch||event.touches.length!==2)return;
  event.preventDefault();
  const [a,b]=event.touches;
  apply(pinch.zoom*spread(event.touches)/pinch.distance,(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2);
 },{passive:false});
 const endPinch=event=>{if(event.touches.length<2)pinch=null;};
 scroll.addEventListener('touchend',endPinch);
 scroll.addEventListener('touchcancel',endPinch);
 $('[data-zoom="in"]').onclick=()=>apply(zoom*1.2);
 $('[data-zoom="out"]').onclick=()=>apply(zoom/1.2);
 $('[data-zoom="reset"]').onclick=()=>apply(1);
 $('[data-zoom="fit"]').onclick=()=>apply((scroll.clientWidth-26)/base.w);
 // 가계도 화면 줄의 [인쇄 / PDF]만 보이는 사람(후손 보기·관계 인물 보기)대로 인쇄합니다. 위 [가계도 인쇄 / PDF]는 늘 전체(2026-12-25 사장님).
 $('[data-zoom-print]').onclick=()=>{setViewFull(false);if(key==='tree')treePrintShown=true;(key==='tree'?$('#printTree'):$('#print')).click();};
}
// What the whole book says about everyone, worked out once. Printing lays the
// tree out hundreds of times over, one group of people after another, and
// holds these for all of them rather than going through the whole book each time.
let treeFactsHeld=null;
function treeFacts(){
 if(treeFactsHeld)return treeFactsHeld;
 const hosts=spouseHosts();
 // A 配 keeps the 세 they married into; it is their own forebears who have none.
 const outside=new Set([...outsideTheLine(hosts.hostOf)].filter(id=>!hosts.hostOf.has(id)));
 const fatherOf=fatherIndex(hosts.byId);
 const keys=new Map();
 const key=id=>{if(!keys.has(id))keys.set(id,columnKey(hosts.byId.get(id),hosts.byId,fatherOf));return keys.get(id);};
 const parentLinks=new Map();
 for(const link of book.relations){
  if(link.kind!=='parent')continue;
  if(!parentLinks.has(link.target_id))parentLinks.set(link.target_id,[]);
  parentLinks.get(link.target_id).push(link.source_id);
 }
 let roles=null;
 return {hosts,outside,key,parentLinks,roles:()=>roles||(roles=personRoles())};
}
// 표시 항목 줄은 족보책 편집 줄처럼 위 보기 줄(.view-bar) 안 둘째 줄에 둡니다. 그래서 자리·높이·틈이
// 족보책 화면과 같고, 내려 보아도 함께 위에 머뭅니다(2026-12-23 사장님). 다른 보기로 가면 render()가 뺍니다.
function placeTreeOptions(){
 const bar=$('.view-bar'),form=$('#view > #treeOptions');
 if(!bar||!form)return;
 bar.querySelector(':scope > #treeOptions')?.remove();
 // 족보책 편집 줄은 같은 때에 숨깁니다. 둘이 잠깐 함께 있으면 위 띠가 두 줄 높이로 튑니다.
 $('#bookEdit').hidden=true;
 bar.append(form);
}
function renderTree(people){
 const options=treeOptionsHTML();
 if(!people.length){$('#view').innerHTML=options+'<p class="empty">표시할 인물이 없습니다.</p>';placeTreeOptions();bindTreeOptions();return;}
 const layout=treeLayout(people);
 const {lines,pos,placedCards,cardOf,marriedIn,nodeW,nodeH,unitOf}=layout;
 const part=treePartFor(layout);
 layout.setShift(part?part.shift:0);
 // On screen only what is in view and around it is put in: 23,519 people made
 // 250,000 elements, and the browser took seconds over every one of them each
 // time the tree was drawn, and stayed heavy after. Printing draws it whole.
 const whole=drawWholeTree;
 treeShown.watch?.disconnect();
 treeShown={found:treeShown.found,paint:null,pos,watch:null,part,unitOf,nodeW,nodeH};
 // Solid for this book's own line, dashed for a forebear of someone who married
 // in — a different clan, and no part of the 계대 this book records. Easy to read
 // once said, impossible to guess until then, so it is said beside the drawing.
 $('#view').innerHTML=options+wrapZoom(treeCanvasHTML(layout,whole,part),marriedIn.length?treeLegendHTML():'');
 placeTreeOptions();
 treeAfterDrawn({lines,pos,placedCards,cardOf,nodeW,nodeH,whole,part});
}
// 화면 가계도 나누기(2026-12-12 사장님: 30만 명·표시 항목 모두에서 검색한 사람 자리로 가지 못함).
// 브라우저는 한 요소를 약 3,355만 px보다 넓게 그리지 못해, 그보다 넓은 가계도의 오른쪽은 비어
// 보였습니다. 1,000만 px(확대 300%에서도 한계 안)씩 나누어 한 부분씩 그립니다. 단추 줄은 두지 않고
// (사장님: 줄이 늘면 가계도가 밑으로 밀림) 끝까지 끌어 가면 이어진 부분을 보던 자리에서 이어 그리고,
// 검색한 사람이 다른 부분에 있으면 그 부분으로 바꿉니다. 인쇄는 나누지 않음.
const TREE_PART_W=10000000;
const treePartAt=new Map();
function treePartFor(layout){
 const count=Math.ceil(layout.width/TREE_PART_W);
 if(count<=1||drawWholeTree)return null;
 let index=treePartAt.get(book.id);
 if(index===undefined){
  // 처음에는 1세대가 있는 부분.
  let root=null;
  for(const [,at] of layout.pos)if(!root||at.y<root.y||(at.y===root.y&&at.x<root.x))root=at;
  index=root?Math.floor(root.x/TREE_PART_W):0;
 }
 index=Math.max(0,Math.min(count-1,index));
 treePartAt.set(book.id,index);
 const from=index*TREE_PART_W,to=index===count-1?layout.width:(index+1)*TREE_PART_W;
 // 앞뒤로 카드 몇 장만큼 겹쳐 그려, 경계에 걸친 가족이 잘려 보이지 않게 합니다.
 const pad=Math.min(from,layout.nodeW*3),shift=from-pad,end=Math.min(layout.width,to+layout.nodeW*3);
 return {index,count,size:TREE_PART_W,from,to,shift,width:end-shift};
}
// The drawing as markup: the lines and cards all in when whole, else the empty
// frame the screen fills with what is in view.
function treeCanvasHTML(layout,whole,part=null){
 const {height,lines,labels,placedCards,cardOf}=layout,width=part?part.width:layout.width,shift=part?part.shift:0;
 return `<div class="tree-canvas" style="width:${width}px;height:${height}px${treeSizeStyle()}">`
  +`<svg class="family-tree" width="${width}" height="${height}" aria-hidden="true"><g class="tree-lines"${shift?` transform="translate(${-shift} 0)"`:''}>${whole?lines.map(line=>line.html).join(''):''}</g>${labels}</svg>`
  +`<div class="tree-cards">${whole?placedCards.map(cardOf).join(''):''}</div></div>`;
}
// Where everyone stands, and the lines between them: worked out without drawing
// anything, so printing can measure a group of people by it alone.
function treeLayout(people){
 const facts=treeFacts();
 const {byId,married,hostOf}=facts.hosts;
 const outside=facts.outside;
 const visible=new Set(people.map(p=>p.id));
 const units=new Map(),unitOf=new Map();
 for(const p of people){
  const host=hostOf.has(p.id)&&visible.has(hostOf.get(p.id))?byId.get(hostOf.get(p.id)):p;
  if(!units.has(host.id)){
   const mates=(married.get(host.id)||[]).filter(mate=>visible.has(mate.id));
   units.set(host.id,{host,members:orderMembers(host,mates),families:[],children:[],x:0});
  }
 }
 for(const unit of units.values())for(const member of unit.members)unitOf.set(member.id,unit);
 const byBookOrder=(a,b)=>compareKeys(facts.key(a.host.id),facts.key(b.host.id));
 const parentsOf=new Map();
 for(const p of people){
  const from=(facts.parentLinks.get(p.id)||[]).filter(id=>visible.has(id));
  if(from.length)parentsOf.set(p.id,new Set(from));
 }
 // Children hang off the marriage they belong to, not off the person, so a second
 // marriage gets its own group and its own descent line.
 const attached=new Set();
 for(const childUnit of units.values()){
  const ids=[...(parentsOf.get(childUnit.host.id)||[])];
  const candidates=ids.map(id=>unitOf.get(id)).filter(Boolean);
  const parentUnit=candidates.find(u=>ids.includes(u.host.id))||candidates[0];
  if(!parentUnit||parentUnit===childUnit)continue;
  const mate=ids.map(id=>parentUnit.members.find(m=>m.id===id)).find(m=>m&&m.id!==parentUnit.host.id)||null;
  let family=parentUnit.families.find(f=>(f.mate?f.mate.id:null)===(mate?mate.id:null));
  if(!family){family={mate,children:[]};parentUnit.families.push(family);}
  family.children.push(childUnit);
  attached.add(childUnit.host.id);
 }
 // Someone who married in may have their own forebears in the book. Their unit
 // hangs from the marriage, not from those forebears, so the descent to them is
 // kept as a link of its own and drawn to the single card rather than by
 // attaching the whole unit — which would make their spouse a child too.
 const marriedIn=[];
 for(const unit of units.values()){
  for(const member of unit.members){
   if(member.id===unit.host.id)continue;
   const ids=[...(parentsOf.get(member.id)||[])];
   const parentUnit=ids.map(id=>unitOf.get(id)).find(Boolean);
   if(!parentUnit||parentUnit===unit)continue;
   marriedIn.push({parentUnit,member,ids});
  }
 }
 // With one marriage there is one family: a child with only the father on
 // record and a brother with both belong to the same couple, and splitting them
 // put the brother apart from the rest.
 // 자녀가 모두 '배우자 없이'로 등록되어 있어도 같습니다: 배우자가 한 분이면 선은 부부 사이에서 내려옵니다
 // (2026-12-25 손님 메일: 처음 기본값 '배우자 없이'로 자녀를 많이 등록함).
 for(const unit of units.values()){
  if(unit.members.length===2&&(unit.families.length>1||unit.families.length===1&&!unit.families[0].mate)){
   const mate=unit.members.find(m=>m!==unit.host);
   unit.families=[{mate,children:unit.families.flatMap(family=>family.children)}];
  }
 }
 // Brothers and sisters stand left to right as a 가계도 sets them: the sons,
 // eldest first, then the daughters, eldest first; an unknown birth goes last.
 // Where the reader has put them in another order, that order.
 const siblings=siblingCompare(),bySiblingOrder=(a,b)=>siblings(a.host,b.host);
 for(const unit of units.values()){
  unit.families.sort((a,b)=>unit.members.indexOf(a.mate||unit.host)-unit.members.indexOf(b.mate||unit.host));
  unit.families.forEach(family=>{family.children.sort(bySiblingOrder);for(const child of family.children){child.parent=unit;child.family=family;}});
  unit.children=unit.families.flatMap(family=>family.children);
 }
 const roots=[...units.values()].filter(u=>!attached.has(u.host.id))
  .sort((a,b)=>a.host.generation-b.host.generation||byBookOrder(a,b));
 // Rows are the 世 numbers actually recorded, so 30세대 never shares a row with 21세대.
 const levels=[...new Set([...units.values()].map(u=>u.host.generation))].sort((a,b)=>a-b);
 const rowOf=new Map(levels.map((generation,index)=>[generation,index]));
 // 글자 크기 [+]는 이 카드와 줄 간격 안에 들어갈 때까지만 눌리므로, 누르는 동안 카드는 움직이지 않습니다.
 const {nodeW,nodeH,rowGap,dateBreak}=treeCardSize(treeSizes);
 const mateGap=18,unitGap=52,padY=46;
 // 왼쪽 세대 글자를 크게 하면 첫 카드를 그만큼 오른쪽에서 시작합니다. 18px까지는 82 안에 들어갑니다.
 const padX=Math.max(82,16+treeLevelWidth(12+treeSizes.level,String(levels.at(-1)||1).length)+8);
 const unitWidth=unit=>unit.members.length*nodeW+(unit.members.length-1)*mateGap;
 // A broken parent chain could point a branch back at itself; the seen sets keep a
 // bad record from locking the browser up while laying the tree out.
 const shift=(unit,dx,seen=new Set())=>{
  if(seen.has(unit))return;
  seen.add(unit);unit.x+=dx;unit.children.forEach(child=>shift(child,dx,seen));
 };
 const placed=new Set();
 let cursor=padX;
 // Children take the next free slots and the parents centre over them, sliding the
 // whole branch right when centring would collide with the branch already placed.
 const place=unit=>{
  if(placed.has(unit))return;
  placed.add(unit);
  if(!unit.children.length){unit.x=cursor;cursor+=unitWidth(unit)+unitGap;return;}
  const start=cursor;
  unit.children.forEach(place);
  const first=unit.children[0],last=unit.children[unit.children.length-1];
  let x=(first.x+unitWidth(first)/2+last.x+unitWidth(last)/2)/2-unitWidth(unit)/2;
  if(x<start){unit.children.forEach(child=>shift(child,start-x));x=start;}
  unit.x=x;
  cursor=Math.max(cursor,x+unitWidth(unit)+unitGap);
 };
 // [왼쪽 정렬]: 부모는 맏이 바로 위에 두고, 세대 줄마다 앞 카드에 바짝 붙여 왼쪽으로 모읍니다
 // (2026-12-22 손님 요청·사장님: 하려면 모든 세대를 다). 끄면 위의 가운데 정렬 그대로입니다.
 const rowRight=new Map();
 const packLeft=(unit,minX)=>{
  if(placed.has(unit))return;
  placed.add(unit);
  const row=rowOf.get(unit.host.generation);
  let x=Math.max(minX,(rowRight.get(row)??-Infinity)+unitGap);
  const own=unit.children.filter(child=>!placed.has(child));
  let at=x;
  for(const child of own){packLeft(child,at);at=child.x;}
  if(own.length)x=Math.max(x,own[0].x);
  unit.x=x;
  rowRight.set(row,x+unitWidth(unit));
  cursor=Math.max(cursor,x+unitWidth(unit)+unitGap);
 };
 if(treeAlignLeft)roots.forEach(root=>packLeft(root,padX));
 else{
  // 자녀 없이 따로 떨어진 사람은 가계도 오른쪽의 같은 세로 줄에 세대 자리대로 왼쪽을 맞춰 둡니다.
  // 같은 세대 줄에 둘 이상이면 그 줄에서만 옆으로 놓습니다(2026-12-24 사장님).
  const alone=roots.filter(root=>!root.children.length);
  roots.filter(root=>root.children.length).forEach(place);
  if(alone.length){
   const column=cursor,ends=new Map();
   for(const unit of alone){
    placed.add(unit);
    const row=rowOf.get(unit.host.generation);
    unit.x=ends.get(row)??column;
    ends.set(row,unit.x+unitWidth(unit)+unitGap);
    cursor=Math.max(cursor,ends.get(row));
   }
  }
 }
 const pos=new Map();
 for(const unit of units.values()){
  const y=padY+rowOf.get(unit.host.generation)*(nodeH+rowGap);
  unit.members.forEach((member,index)=>pos.set(member.id,{x:unit.x+index*(nodeW+mateGap),y}));
 }
 const width=Math.max(820,cursor-unitGap+82);
 const height=padY*2+levels.length*(nodeH+rowGap)-rowGap;
 // Every line kept with the box it spans, so that only those near what is on
 // screen need be put in.
 const mateLines=[...units.values()].flatMap(unit=>unit.members.filter(m=>m!==unit.host).map(mate=>{
  const a=pos.get(unit.host.id),b=pos.get(mate.id),left=a.x<b.x?a:b,right=a.x<b.x?b:a;
  return {x1:left.x+nodeW,y1:left.y,x2:right.x,y2:left.y+nodeH,
   html:`<path class="spouse-line" d="M ${left.x+nodeW} ${left.y+nodeH/2} H ${right.x}"/>`};
 }));
 const parentLines=[...units.values()].flatMap(unit=>splitRails(unit.families.filter(f=>f.children.length).map(family=>{
  const host=pos.get(unit.host.id);
  // Children come from between the couple. Often only one parent is on record —
  // a mother not yet identified — and the line must still start in the middle of
  // the marriage, which is where a 가계도 puts it. Where there is more than one
  // marriage there is no telling which it belongs to, so it drops from under the
  // parent who is on record instead.
  const spouses=unit.members.filter(m=>m!==unit.host);
  const partner=family.mate||(spouses.length===1?spouses[0]:null);
  const mateIndex=partner?unit.members.indexOf(partner):-1;
  const hostIndex=unit.members.indexOf(unit.host);
  const adjacent=mateIndex>=0&&Math.abs(mateIndex-hostIndex)===1;
  const mate=partner?pos.get(partner.id):null;
  // A couple drops its line from the gap between the pair; anything else drops it
  // from under the card that owns the children.
  const sx=adjacent?(Math.min(host.x,mate.x)+nodeW+Math.max(host.x,mate.x))/2
   :mate?mate.x+nodeW/2:host.x+nodeW/2;
  const sy=adjacent?host.y+nodeH/2:host.y+nodeH;
  const tops=family.children.map(child=>pos.get(child.host.id));
  const bottom=host.y+nodeH,ty=Math.min(...tops.map(top=>top.y));
  const centers=tops.map(top=>top.x+nodeW/2);
  return {sx,sy,bottom,ty,tops,centers,from:Math.min(sx,...centers),to:Math.max(sx,...centers),rail:.5};
 })).map(({sx,sy,bottom,ty,tops,centers,rail})=>{
  const railY=bottom+(ty-bottom)*rail;
  return {x1:Math.min(sx,...centers),y1:Math.min(sy,railY),x2:Math.max(sx,...centers),y2:Math.max(...tops.map(top=>top.y)),
   html:`<path class="parent-line" d="M ${sx} ${sy} V ${railY} M ${Math.min(sx,...centers)} ${railY} H ${Math.max(sx,...centers)}"/>`
   +centers.map((cx,index)=>`<path class="parent-line" d="M ${cx} ${railY} V ${tops[index].y}"/>`).join('')};
 }));
 // Drawn like any other descent, but ending at the one card instead of a rail
 // of siblings.
 const marriedInLines=marriedIn.map(({parentUnit,member,ids})=>{
  const target=pos.get(member.id);
  const from=ids.map(id=>pos.get(id)).filter(Boolean);
  if(!target||!from.length)return null;
  const sx=from.reduce((sum,at)=>sum+at.x+nodeW/2,0)/from.length;
  const sy=Math.max(...from.map(at=>at.y))+nodeH;
  if(sy>=target.y)return null;
  const cx=target.x+nodeW/2,railY=sy+(target.y-sy)/2;
  return {x1:Math.min(sx,cx),y1:sy,x2:Math.max(sx,cx),y2:target.y,
   html:`<path class="parent-line married-in" d="M ${sx} ${sy} V ${railY} H ${cx} V ${target.y}"/>`};
 }).filter(Boolean);
 const lines=[...parentLines,...marriedInLines,...mateLines];
 const labels=levels.map((generation,index)=>`<text class="level-label" x="16" y="${padY+index*(nodeH+rowGap)+34}">${generation}세대</text>`).join('');
 const photoOf=id=>treeOptions.photo?latestPhoto(id):null;
 // A sibling is reached through a shared parent, so the handle says up front when
 // there is no parent to share.
 const addButton=(id,kind,glyph,unavailable)=>{
  const label=typeof unavailable==='string'&&unavailable?unavailable:unavailable?(kind==='child'?'자녀는 아버지 쪽에 등록':'부모·형제 자리로 옮기기'):RELATIVE_LABELS[kind]+' 추가';
  return `<button type="button" class="tree-add ${kind}${unavailable?' off':''}" data-add="${kind}" data-person="${id}" title="${label}" aria-label="${label}">${glyph}</button>`;
 };
 // 마우스를 올렸을 때의 글은 누르면 하는 일과 같게(2026-12-26 사장님). 부모 없는 사람의 왼쪽 [+]는 옮기기,
 // 다만 혼인으로 들어온 사람과 배우자에게서 떨어진 사람은 옮기지 않으므로 그 까닭을 적습니다.
 const siblingAdd=p=>{
  if(parentsOf.has(p.id))return false;
  if(isMarriedIn(p))return '혼인으로 들어온 인물';
  if(spouseOut().has(p.id))return '오른쪽 [+]로 배우자 자리에 잇기';
  return true;
 };
 // 떨어진 사람의 오른쪽 [+]는 새 배우자를 만들지 않고 배우자 자리로 잇습니다. 모양(흐림)은 그대로 두고 글만 바꿉니다.
 const spouseAdd=p=>{
  const block=relativeBlock(p,'spouse');
  if(block||!looseSpouseMate(p))return addButton(p.id,'spouse','+',block);
  return addButton(p.id,'spouse','+',false).replace(/(title|aria-label)="배우자 추가"/g,'$1="배우자 자리로 잇기"');
 };
 // 혼인으로 들어온 사람(配·繼配·壻)과 입양된 사람(系子·養女)은 이름 옆에 작게 표시합니다.
 // 화면 가계도가 여러 부분으로 나뉘면 지금 부분의 왼쪽 끝을 0으로 놓고 그립니다(브라우저 폭 한계).
 let shiftX=0;
 const lineItems=treeLineItems();
 const cardOf=p=>{
  const roles=facts.roles();
  const at=pos.get(p.id),photo=photoOf(p.id);
  const tone=(treeOptions.gender&&p.gender!=='미상'?(p.gender==='남'?' male':' female'):'')
   +(outside.has(p.id)?' outside':'')+(treeShown.found===p.id?' found':'');
  return `<div class="tree-node" data-tree-node="${p.id}" style="left:${at.x-shiftX}px;top:${at.y}px;width:${nodeW}px;height:${nodeH}px">`
   +`<div class="tree-card${tone}" data-tree-person="${p.id}" role="button" tabindex="0">`
   +(treeOptions.photo?`<span class="tree-photo"${treeSizes.photo?` style="width:${treePhotoW(treeSizes.photo)}px;height:${94+treeSizes.photo}px"`:''}>${photo?`<img src="${fileSrc(photo,240)}" alt="">`:''}</span>`:'')
   +`<strong${treeSizes.name>0||treeSizes.role>0?' class="wrap"':''}>${esc(displayName(p).primary)}${roles.has(p.id)?`<em class="tree-role">${esc(roles.get(p.id))}</em>`:''}</strong>`
   +treeDetails(p,outside.has(p.id)).map((row,i)=>treeLineHTML(row,lineItems[i],dateBreak)).join('')
   +(treeOptions.note?`<small>${esc(noteText(p.note||''))}</small>`:'')
   +'</div>'
   // 부모·배우자 [+]도 오른쪽 클릭 메뉴와 같은 규칙으로 흐리게(며느리·사위, 아버지·어머니 모두 연결됨).
   +addButton(p.id,'parent','+',relativeBlock(p,'parent'))+addButton(p.id,'child','+',noChildSide(p))
   +spouseAdd(p)+addButton(p.id,'sibling','+',siblingAdd(p))
   +'</div>';
 };
 const placedCards=people.filter(p=>pos.has(p.id));
 const levelMarks=levels.map((generation,index)=>({y:padY+index*(nodeH+rowGap)+34,text:`${generation}세대`}));
 return {width,height,pos,lines,labels,levelMarks,placedCards,cardOf,marriedIn,nodeW,nodeH,unitOf,setShift:x=>{shiftX=x;}};
}
function treeAfterDrawn({lines,pos,placedCards,cardOf,nodeW,nodeH,whole,part=null}){
 const shift=part?part.shift:0;
 bindTreeOptions();
 const firstLook=!zoomScrollAt.has('tree');
 bindZoom('tree');
 const canvas=$('.tree-canvas'),frame=$('.zoom-scroll'),body=$('.zoom-body');
 treeSizeRelease(frame,pos,shift,nodeW,Number((body.style.transform.match(/scale\(([\d.]+)\)/)||[])[1])||1);
 // A very wide tree (300,000 people) opened at its top left corner showed only
 // empty paper and the 세대 labels: its 1세대 stands far to the right. The first
 // time, when no card would be in view there, the view starts at the 1세대 card.
 if(firstLook&&!whole&&pos.size){
  const zoom=Number((body.style.transform.match(/scale\(([\d.]+)\)/)||[])[1])||1;
  let seen=false,root=null;
  for(const [,at] of pos){
   if(part&&(at.x<part.from||at.x>=part.to))continue;
   if((at.x-shift)*zoom<frame.clientWidth&&at.y*zoom<frame.clientHeight){seen=true;break;}
   if(!root||at.y<root.y||(at.y===root.y&&at.x<root.x))root=at;
  }
  if(!seen&&root){
   frame.scrollLeft=Math.max(0,(root.x-shift+nodeW/2)*zoom-frame.clientWidth/2);
   frame.scrollTop=Math.max(0,root.y*zoom-60);
  }
 }
 const cardsBox=canvas.querySelector('.tree-cards'),linesBox=canvas.querySelector('.tree-lines');
 // One listener on the drawing for every card, those put in later included.
 canvas.addEventListener('click',event=>{
  if(siblingPick){const slot=event.target.closest('[data-pick-slot]');if(slot){placeInSlot(slot.dataset.pickSlot);return;}const card=event.target.closest('.tree-node');if(card)pickParentCard(Number(card.dataset.treeNode));return;}
  const add=event.target.closest('[data-add]');
  if(add&&add.dataset.add==='sibling'&&!parentsOfPerson(Number(add.dataset.person)).length)return;
  if(add&&looseSpouseAdd(add))return;
  if(add&&add.dataset.add==='child'&&add.classList.contains('off')){const p=book.persons.find(x=>x.id===Number(add.dataset.person));siblingNote(`${pickName(p)} — ${childBlockNote(p)}`,[],4000);return;}
  if(add){addRelative(add.dataset.add,Number(add.dataset.person));return;}
  const node=event.target.closest('[data-tree-person]');
  if(!node)return;
  // Finishing a sweep inside the card means the reader wanted the text, not the
  // person window. A plain click leaves the selection collapsed, so the hand
  // shaking by a pixel never costs you the click.
  const selection=window.getSelection();
  if(selection&&!selection.isCollapsed&&String(selection).trim()&&node.contains(selection.anchorNode))return;
  editPerson(Number(node.dataset.treePerson));
 });
 canvas.addEventListener('keydown',event=>{
  const node=event.target.closest('[data-tree-person]');
  if(node&&(event.key==='Enter'||event.key===' ')){event.preventDefault();editPerson(Number(node.dataset.treePerson));}
 });
 if(whole)return;
 const zoomOf=()=>Number((body.style.transform.match(/scale\(([\d.]+)\)/)||[])[1])||1;
 const shown=new Map();
 let painted=null;
 // What is in view, and half as much again on every side, so a scroll or a drag
 // finds the cards already there; nothing is done until the view leaves that.
 const paint=(again=false)=>{
  if(!frame.isConnected){treeShown.watch?.disconnect();return;}
  const zoom=zoomOf();
  const x1=frame.scrollLeft/zoom+shift,y1=frame.scrollTop/zoom,x2=x1+frame.clientWidth/zoom,y2=y1+frame.clientHeight/zoom;
  if(!again&&painted&&x1>=painted.x1&&y1>=painted.y1&&x2<=painted.x2&&y2<=painted.y2)return;
  const mx=(x2-x1)/2,my=(y2-y1)/2;
  painted={x1:x1-mx,y1:y1-my,x2:x2+mx,y2:y2+my};
  const near=(a1,b1,a2,b2)=>a2>=painted.x1&&a1<=painted.x2&&b2>=painted.y1&&b1<=painted.y2;
  linesBox.innerHTML=lines.filter(line=>near(line.x1,line.y1,line.x2,line.y2)).map(line=>line.html).join('');
  const want=new Set();
  for(const p of placedCards){const at=pos.get(p.id);if(near(at.x,at.y,at.x+nodeW,at.y+nodeH))want.add(p.id);}
  // A card being used — focused from the keyboard — stays.
  for(const [id,node] of shown)if(!want.has(id)&&!node.contains(document.activeElement)){node.remove();shown.delete(id);}
  const added=document.createElement('template');
  added.innerHTML=placedCards.filter(p=>want.has(p.id)&&!shown.has(p.id)).map(cardOf).join('');
  for(const node of added.content.children)shown.set(Number(node.dataset.treeNode),node);
  const foundBack=added.content.querySelector('.tree-card.found');
  cardsBox.append(added.content);
  // The card searched for, put in again after it was scrolled away: its words
  // are selected again, unless the reader has selected something meanwhile.
  if(foundBack&&(document.activeElement===$('#search')||searchHitShown&&window.getSelection()?.isCollapsed))paintSearchHit(foundBack);
  if(siblingMode)paintSiblings();
 };
 treeShown.paint=paint;
 treeShown.bringNear=id=>{
  const at=pos.get(id);
  if(!at)return;
  // 다른 부분에 있는 사람이면 그 부분으로 바꿔 그린 뒤 옮겨 갑니다.
  if(part&&(at.x<part.from||at.x>=part.to)){
   treePartAt.set(book.id,Math.min(part.count-1,Math.floor(at.x/part.size)));
   renderTree(treeShownPeople());
   treeShown.bringNear?.(id);
   return;
  }
  const zoom=zoomOf();
  frame.scrollLeft=(at.x-shift+nodeW/2)*zoom-frame.clientWidth/2;
  frame.scrollTop=(at.y+nodeH/2)*zoom-frame.clientHeight/2;
  paint(true);
 };
 frame.addEventListener('scroll',()=>paint(),{passive:true});
 // 나뉜 가계도: 오른쪽·왼쪽 끝까지 끌어 가면 다음·앞 부분을 그려, 보던 자리에서 이어 봅니다.
 if(part){
  const drawnAt=performance.now();
  let moving=false;
  frame.addEventListener('scroll',()=>{
   if(moving||performance.now()-drawnAt<1000)return;
   const atEnd=frame.scrollLeft+frame.clientWidth>=frame.scrollWidth-2,atStart=frame.scrollLeft<=1;
   const next=atEnd&&part.index<part.count-1?part.index+1:atStart&&part.index>0?part.index-1:null;
   if(next===null)return;
   moving=true;
   const zoom=zoomOf(),x=(frame.scrollLeft+frame.clientWidth/2)/zoom+shift,y=(frame.scrollTop+frame.clientHeight/2)/zoom;
   treePartAt.set(book.id,next);
   zoomScrollAt.delete('tree');
   drawing(()=>{
    renderTree(treeShownPeople());
    const again=$('#view .zoom-scroll'),now=treeShown.part;
    if(!again||!now)return;
    again.scrollLeft=(x-now.shift)*zoom-again.clientWidth/2;
    again.scrollTop=y*zoom-again.clientHeight/2;
    treeShown.paint?.(true);
   },'가계도 이어진 부분을 그리는 중입니다.');
  },{passive:true});
 }
 zoomMoved=()=>paint();
 treeShown.watch=new ResizeObserver(()=>paint());
 treeShown.watch.observe(frame);
 paint(true);
}
// The tree on screen: who is ringed as found, and how to put in what comes into
// view. Printing sets drawWholeTree, for a drawing with every card in it.
let treeShown={found:null,paint:null,pos:null,watch:null};
let drawWholeTree=false;
function bindTreeOptions(){
 bindNoteOptions();
 $('#treeOptions').onchange=event=>{
  treeOptions[event.target.name]=event.target.checked;
  saveTreeOptions();
  treeSizeHold();drawing(render);
 };
 $('#treeOptions').onpointerdown=event=>{
  if(event.button!==0||!event.target.closest('#treeAlign'))return;
  event.preventDefault();flipTreeAlign();
 };
 $('#treeOptions').onclick=event=>{
  if(event.target.closest('#siblingMode')){turnSiblingMode(event.detail);return;}
  // 마우스·터치는 누르는 순간(pointerdown) 바꾸고, 여기서는 키보드(Enter·Space)만 받습니다.
  if(event.target.closest('#treeAlign')){if(!event.detail)flipTreeAlign();return;}
  const button=event.target.closest('[data-tree-size]');if(!button)return;
  const step=Number(button.dataset.treeSize);
  // [모두 함께]의 ↺는 지금 꺼 둔 항목까지 처음 크기로 돌립니다.
  const next=treeSizeNext(!step&&button.dataset.sizeOf==='all'?Object.keys(treeSizes):treeSizeItems(button.dataset.sizeOf),step);if(!next)return;
  treeSizes=next;
  try{localStorage.setItem('jocbo.treeSizes',JSON.stringify(treeSizes));}catch{}
  treeSizeOpen=true;treeSizeHold();treeSizeFocus=`[data-size-of="${button.dataset.sizeOf}"][data-tree-size="${step}"]`;
  treeStay=true;drawing(render).finally(()=>{treeStay=false;});
 };
 // 다시 그려도 누르던 단추에 그대로 머물러, 이어서 누를 수 있습니다.
 if(treeSizeFocus){const at=$(`#treeOptions ${treeSizeFocus}:not([disabled])`)||$('#treeOptions summary');treeSizeFocus='';at.focus({preventScroll:true});}
 $('#treeOptions details').ontoggle=event=>{treeSizeOpen=event.target.open;};
}
// 정렬 스위치는 누르는 순간 알이 옮겨 가고, 가계도는 잠깐 뒤에 한 번만 다시 그립니다. 그리는 동안 단추가 새로
// 바뀌어 연달아 누른 것이 사라지던 일을 막습니다(2026-12-23 사장님: 연속 누르면 버벅이고 안 바뀜).
let treeAlignTimer=0;
function flipTreeAlign(){
 treeAlignLeft=!treeAlignLeft;
 try{localStorage.setItem('jocbo.treeAlign',treeAlignLeft?'left':'center');}catch{}
 $('#treeAlign')?.setAttribute('aria-checked',String(treeAlignLeft));
 clearTimeout(treeAlignTimer);
 // 키보드로 누르던 손님은 다시 그린 뒤에도 스위치에 그대로 머뭅니다.
 const keyed=document.activeElement?.id==='treeAlign';
 treeAlignTimer=setTimeout(()=>{treeAlignTimer=0;if(keyed)treeSizeFocus='#treeAlign';drawing(render);},250);
}
// ── 형제순서 바꾸기 ──────────────────────────────────────────────────
// [형제순서 바꾸기]를 켠 동안 가계도 카드를 끌어, 또는 한 번 눌러 집고 한 번 더 눌러 놓아, 같은 부모의
// 형제 사이에 끼웁니다(2026-12-21 손님 요청·사장님: 같은 부모 밑에서 끼우기 식으로). 끄면 카드를 누르거나 끄는 일은
// 모두 전과 같습니다. 배우자와 자손은 함께 옮겨 가고, 부모·자녀 관계는 바뀌지 않습니다.
// 터치패드는 톡 친 직후에 누른 채 끌기가 잘 잡히지 않아 "눌러 집고 눌러 놓기"를 함께 둡니다(2026-12-21 사장님).
let siblingMode=false,siblingModeAt=0,siblingHold=null;
const siblingShared=()=>document.documentElement.classList.contains('share-mode');
function siblingButtonHTML(){
 // 안내는 켠 동안에만 단추 바로 밑에 띄웁니다. 줄의 자리를 차지하지 않아 한 줄에 들어갑니다(2026-12-23 사장님).
 return siblingShared()?'':`<span class="sibling-wrap"><button type="button" id="siblingMode" class="sibling-button" aria-pressed="${siblingMode}" title="같은 부모의 형제 카드를 옮겨 순서를 바꿉니다">형제순서 바꾸기</button><small class="sibling-how"><i></i>점선박스 끌어옮기기</small></span>`;
}
function turnSiblingMode(clicks=1){
 // 연달아 두 번 눌러도 켜졌다가 바로 꺼지지 않습니다.
 const now=performance.now(),again=siblingMode&&(clicks>1||now-siblingModeAt<700);
 siblingModeAt=now;
 if(again)return;
 if(siblingMode)run(()=>leaveSiblings(false,'저장하지 않은 형제 순서가 있습니다. 저장하고 마칠까요?'))();
 else setSiblingMode(true);
}
function setSiblingMode(on){
 if(siblingHold)dropSibling(false);
 siblingMode=on;
 $('#siblingMode')?.setAttribute('aria-pressed',on);
 $('#view').classList.toggle('sibling-mode',on);
 if(on)paintSiblings();
 // 하는 방법은 단추 옆 괄호에 있으므로 아래 안내는 카드를 집거나 옮겼을 때만 띄웁니다(2026-12-21 사장님).
 siblingNote();
}
// 화면 아래 한 줄 안내. buttons: [[단추 이름, 누르면 할 일], …]. ms: 그만큼 보인 뒤 평소 안내로 돌아갑니다.
let siblingNoteTimer=0;
function siblingNote(text='',buttons=[],ms=0){
 clearTimeout(siblingNoteTimer);
 let note=$('#siblingNote');
 if(!text){note?.remove();return;}
 if(!note){note=document.createElement('div');note.id='siblingNote';note.setAttribute('role','status');document.body.append(note);}
 const escNote=buttons.some(([name])=>name==='취소')?' · Esc 취소':'';
 note.innerHTML=`<span>${esc(text)}${escNote}</span>${buttons.map(([name,,cls])=>`<button type="button"${cls?` class="${cls}"`:''}>${name}</button>`).join('')}`;
 note.querySelectorAll('button').forEach((button,i)=>button.onclick=run(buttons[i][1]));
 if(ms)siblingNoteTimer=setTimeout(()=>siblingRest(),ms);
}
// 그 카드가 속한 부부와 함께 옮길 수 있는 형제들(가계도에 선 순서대로). 형제가 없으면 null.
function siblingUnitOf(id){
 const unit=treeShown.unitOf?.get(id);
 return unit?.family&&unit.family.children.length>1?unit:null;
}
// 화면에 있는 형제 본인 카드에만 점선을 두르고(배우자는 형제가 아니므로 뺌, 2026-12-21 사장님), 옮기는 중이면 새로 들어온 카드도 제자리로 보냅니다.
function paintSiblings(){
 for(const node of document.querySelectorAll('.tree-cards .tree-node'))node.classList.toggle('has-siblings',siblingUnitOf(Number(node.dataset.treeNode))?.host.id===Number(node.dataset.treeNode));
 if(siblingHold?.on)moveSiblings();
}
function siblingName(unit){return displayName(unit.host).primary;}
function holdSibling(event,unit){
 const frame=$('.zoom-scroll'),card=document.querySelector(`.tree-cards [data-tree-node="${unit.host.id}"]`)||event.target.closest('.tree-node');
 siblingHold={unit,frame,pointer:event.pointerId,touch:event.pointerType==='touch',x:event.clientX,y:event.clientY,nowX:event.clientX,nowY:event.clientY,left:frame.scrollLeft,top:frame.scrollTop,
  scale:card.getBoundingClientRect().width/card.offsetWidth||1,on:false,picked:0};
 document.querySelector(`.tree-cards [data-tree-node="${unit.host.id}"]`)?.classList.add('sibling-held');
 window.getSelection()?.removeAllRanges();
 try{frame.setPointerCapture(event.pointerId);}catch{}
}
// 부모 없이 떨어진 사람 옮기기(2026-12-24 사장님): 왼쪽 [+]를 누르면 카드에서 선이 나와 손끝을 따라오고,
// ① 부모 카드를 누르면(끌어 놓아도 됨) ② 그 부모의 자녀 줄에 형제 자리마다 빈 점선 박스가 나타나며
// ③ 박스를 누르면 그 자리로 옮겨집니다. 안내와 [되돌리기]는 화면 아래 한 줄에서 하고 창을 띄우지 않습니다.
let siblingPick=null;
const pickName=p=>displayName(p).primary;
function pickCardsBox(){return $('.zoom-scroll .tree-cards');}
function pickZoom(){return Number(($('.zoom-scroll .zoom-body')?.style.transform.match(/scale\(([\d.]+)\)/)||[])[1])||1;}
function pickCenter(id){
 const at=treeShown.pos?.get(id);if(!at)return null;
 const shift=treeShown.part?.shift||0;
 return {x:at.x-shift+treeShown.nodeW/2,y:at.y+treeShown.nodeH/2};
}
// 떨어진 사람(부모도 배우자도 없는 사람)의 오른쪽 [+]: 배우자 자리로 잇기(2026-12-24 사장님).
function looseSpouseAdd(el){
 const add=el?.closest?.('#view .tree-add[data-add="spouse"]');if(!add)return null;
 return looseSpouseMate(book?.persons.find(p=>p.id===Number(add.dataset.person)));
}
// 오른쪽 [+]를 누르면 배우자 자리로 잇는(점선이 나오는) 사람인가. 카드의 [+] 글도 이것으로 정합니다.
function looseSpouseMate(me){
 // 자녀 자리에서 떼어낸 배우자 없는 사람: 남자는 자녀가 있어도, 여자는 자녀가 없을 때만 오른쪽(배우자) 점선(2026-12-24 사장님).
 if(!me||parentsOfPerson(me.id).length||spousesOf(me.id).length)return null;
 if(me.gender==='여'&&book.relations.some(r=>r.kind==='parent'&&r.source_id===me.id))return null;
 // 이 집안(족보와 같은 성·본관) 남자는 남의 배우자 자리로 잇지 않습니다. 오른쪽 [+]는 부인 추가 창을 엽니다(2026-12-25 사장님: 김태준).
 // 다만 배우자에게서 떨어진 사람(김도윤: 김해김씨 사위)은 성·본관이 같아도 오른쪽 [+]로 배우자 자리에 다시 잇습니다(2026-12-25 사장님).
 if(me.gender!=='여'&&clanMan(me)&&!spouseOut().has(me.id))return null;
 return me;
}
// 점선이 나오는 [+]에 마우스를 올리면, 누르기 전에도 카드 둘레 점선을 함께 보입니다(2026-12-24 사장님).
function pickReadyAdd(el){
 const mate=looseSpouseAdd(el);if(mate)return mate;
 const add=el?.closest?.('#view .tree-add.off[data-add="sibling"]');if(!add)return null;
 const me=book?.persons.find(p=>p.id===Number(add.dataset.person));
 // 혼인으로 들어온 사람(며느리·사위)에게는 점선을 걸지 않습니다. 부모에게서 끊어진 사람은 배우자·자녀가 있어도 겁니다(2026-12-25 사장님).
 // 배우자에게서 떨어진 사람은 성·본관과 상관없이 오른쪽 [+]만(김지민·김도윤, 2026-12-25 사장님). 기록만으로는 집안 아들과 같은 성의 사위를 가를 수 없습니다.
 return me&&!parentsOfPerson(me.id).length&&!spouseOut().has(me.id)&&!marriedIn(me)?me:null;
}
document.addEventListener('pointerover',event=>{
 if(view!=='tree'||siblingPick)return;
 document.querySelectorAll('.tree-node.pick-ready').forEach(n=>n.classList.remove('pick-ready'));
 if(pickReadyAdd(event.target))event.target.closest('.tree-node')?.classList.add('pick-ready');
});
function startSiblingPick(me,event,kind='parent'){
 if(!me)return;
 endSiblingPick('',true);
 // 선은 형제 자리면 카드 왼쪽 [+], 배우자 자리면 오른쪽 [+]에서 나옵니다.
 const box=pickCardsBox(),center=pickCenter(me.id);if(!box||!center)return;
 const from={x:center.x+(kind==='spouse'?1:-1)*treeShown.nodeW/2,y:center.y};
 const line=document.createElementNS('http://www.w3.org/2000/svg','svg');line.setAttribute('class','pick-line');
 line.innerHTML=`<line x1="${from.x}" y1="${from.y}" x2="${from.x}" y2="${from.y}"/>`;
 box.append(line);
 siblingPick={me,kind,from,line,phase:'parent',downX:event?.clientX,downY:event?.clientY,slots:[]};
 $('#view').classList.add('sibling-picking');
 document.querySelector(`.tree-cards [data-tree-node="${me.id}"]`)?.classList.add('moved-mark');
 // 점선이 나오는 [+]에 붉은 테두리를 둘러, 어디서 시작했는지 보이게 합니다(2026-12-24 사장님).
 document.querySelector(`.tree-cards [data-tree-node="${me.id}"] .tree-add.${kind==='spouse'?'spouse':'sibling'}`)?.classList.add('pick-from');
 if(event)movePickLine(event);
 siblingNote(`${pickName(me)} — ${kind==='spouse'?'배우자':'부모'}가 될 카드 선택`,[['취소',()=>endSiblingPick()]]);
}
// 손끝 아래의 가계도 카드. 화면 아래 안내 줄에 가려져 있어도 찾습니다.
function pickCardAt(x,y){
 return document.elementsFromPoint(x,y).map(e=>e.closest?.('.tree-cards .tree-node')).find(Boolean)||null;
}
function movePickLine(event){
 const pick=siblingPick;if(!pick||pick.phase!=='parent')return;
 if(event){pick.nowX=event.clientX;pick.nowY=event.clientY;}
 if(pick.nowX==null)return;
 const rect=pickCardsBox()?.getBoundingClientRect();if(!rect)return;
 const zoom=pickZoom(),end=pick.line.querySelector('line');
 end.setAttribute('x2',(pick.nowX-rect.left)/zoom);end.setAttribute('y2',(pick.nowY-rect.top)/zoom);
 if(!pick.edge){pick.edge=true;requestAnimationFrame(pickEdge);}
 const over=pickCardAt(pick.nowX,pick.nowY);
 document.querySelectorAll('.pick-hover').forEach(n=>n!==over&&n.classList.remove('pick-hover'));
 if(over&&Number(over.dataset.treeNode)!==pick.me.id)over.classList.add('pick-hover');
}
// 손끝이 가계도 가장자리나 아래 안내 줄 위에 오면 가계도가 그쪽으로 움직여, 가려진 카드도 꺼내 고를 수 있습니다.
function pickEdge(){
 const pick=siblingPick,frame=$('.zoom-scroll');
 if(!pick||!frame?.isConnected){if(pick)pick.edge=false;return;}
 // 부모를 고른 뒤 번호 자리를 고를 때도 가장자리로 가면 흐릅니다(2026-12-26 사장님: 4번 자리가 화면 밖). 이때는 그림 칸 안에서만,
 // 아래 안내 줄([취소]) 위에서는 흐르지 않습니다.
 if(pick.phase!=='parent'){
  const at=pick.nowX==null?null:document.elementFromPoint(pick.nowX,pick.nowY);
  if(!at?.closest('.zoom-scroll')||at.closest('#siblingNote')){requestAnimationFrame(pickEdge);return;}
 }
 const box=frame.getBoundingClientRect(),note=$('#siblingNote')?.getBoundingClientRect();
 const top=Math.max(box.top,0),bottom=Math.min(box.bottom,innerHeight,note&&note.height?note.top:Infinity);
 const x=pick.nowX,y=pick.nowY,step=d=>Math.ceil((70-Math.max(0,d))/5);
 let dx=0,dy=0;
 // 빈 곳을 끌어 화면을 옮기는 동안에는 가장자리 흐름을 멈춥니다(둘이 겹치면 화면이 튐).
 if(pick.panning){requestAnimationFrame(pickEdge);return;}
 if(x-box.left<70)dx=-step(x-box.left);else if(box.right-x<70)dx=step(box.right-x);
 if(y-top<70)dy=-step(y-top);else if(bottom-y<70||y>bottom)dy=step(Math.min(bottom-y,70));
 if(dx||dy){
  const was=[frame.scrollLeft,frame.scrollTop,scrollY];
  frame.scrollLeft+=dx;frame.scrollTop+=dy;
  // 가계도 틀 안에서 더 갈 곳이 없으면 화면(페이지)을 움직입니다.
  if(dy&&frame.scrollTop===was[1]&&((dy>0&&box.bottom>bottom)||(dy<0&&box.top<0)))window.scrollBy(0,dy);
  if(frame.scrollLeft!==was[0]||frame.scrollTop!==was[1]||scrollY!==was[2]){treeShown.paint?.();movePickLine();}
 }
 requestAnimationFrame(pickEdge);
}
function endSiblingPick(text='',quiet=false){
 const pick=siblingPick;siblingPick=null;
 pick?.line?.remove();pick?.slots?.forEach(slot=>slot.remove());
 $('#view')?.classList.remove('sibling-picking');
 document.querySelectorAll('.moved-mark,.pick-hover,.pick-parent,.pick-from,.pick-ready').forEach(n=>n.classList.remove('moved-mark','pick-hover','pick-parent','pick-from','pick-ready'));
 if(quiet)return;
 if(moveUndo.some(step=>step.book===book?.id))showMoveUndo(text);
 else if(text)siblingNote(text,[],3500);else siblingRest();
}
// ① 부모 카드를 골랐을 때: 선을 그 카드에 붙이고, 자녀 줄에 넣을 자리마다 빈 점선 박스를 둡니다.
// 번호 칸이 화면 밖에 생기면 보이는 곳으로 가계도를 옮깁니다(2026-12-24 사장님: 칸이 안 보임).
function showPickSlots(slots){
 const frame=$('#view .zoom-scroll');if(!frame||!slots.length)return;
 const rs=slots.map(s=>s.getBoundingClientRect()),f=frame.getBoundingClientRect(),pad=40;
 const left=Math.min(...rs.map(r=>r.left)),right=Math.max(...rs.map(r=>r.right));
 const top=Math.min(...rs.map(r=>r.top)),bottom=Math.max(...rs.map(r=>r.bottom));
 const viewTop=Math.max(f.top,0),viewBottom=Math.min(f.bottom,innerHeight-90);
 let dx=0,dy=0;
 const padL=110;
 if(left<f.left+padL)dx=left-f.left-padL;else if(right>f.right-pad)dx=Math.min(right-f.right+pad,left-f.left-padL);
 if(top<viewTop+pad)dy=top-viewTop-pad;else if(bottom>viewBottom-pad)dy=Math.min(bottom-viewBottom+pad,top-viewTop-pad);
 if(dx)frame.scrollLeft+=dx;
 if(dy){const before=frame.scrollTop;frame.scrollTop+=dy;const left2=dy-(frame.scrollTop-before);if(left2)scrollBy(0,left2);}
}
function pickParentCard(id){
 if(siblingPick?.kind==='spouse')return pickSpouseCard(id);
 const pick=siblingPick,me=pick.me;
 let parent=book.persons.find(p=>p.id===id);
 if(!parent||parent.id===me.id)return;
 // 족보는 자녀를 아버지 쪽에 올립니다: 여자 카드를 고르면 남편에게 잇고, 남편이 없으면 받지 않습니다(2026-12-24 사장님).
 if(parent.gender==='여'){
  const husband=childFather(parent);
  if(!husband)return siblingNote(`${pickName(parent)} — ${childBlockNote(parent)}`,[['취소',()=>endSiblingPick()]]);
  pick.mother=parent;parent=husband;
 }else if(!lineFather(parent))return siblingNote(`${pickName(parent)} — ${childBlockNote(parent)}`,[['취소',()=>endSiblingPick()]]);
 if(parent.id===me.id)return;
 // 부인이 둘 이상인 남편 카드를 누르면 어느 부인의 자녀인지 먼저 묻습니다. 고른 부인의 자녀들 사이에 자리가 나옵니다(2026-12-24 사장님).
 const mates=spousesOf(parent.id),wives=inMarriageOrder(book.relations.filter(r=>r.kind==='spouse'&&(r.source_id===parent.id||r.target_id===parent.id))).map(r=>mates.find(m=>m.id===(r.source_id===parent.id?r.target_id:r.source_id))).filter(Boolean);
 const mother=pick.mother&&wives.some(m=>m.id===pick.mother.id)?pick.mother:wives.length===1?wives[0]:null;pick.mother=null;
 if(parent.id===pick.parent?.id&&(mother?.id??null)===(pick.parents?.find(p=>p.id!==parent.id)?.id??null))return;
 if(wives.length>1&&!mother){
  const father=parent,at=pickCenter(father.id),end=pick.line.querySelector('line');
  end.setAttribute('x2',at.x);end.setAttribute('y2',at.y);
  pick.slots.forEach(slot=>slot.remove());pick.slots=[];pick.parent=null;pick.phase='mother';
  document.querySelectorAll('.pick-hover,.pick-parent').forEach(n=>n.classList.remove('pick-hover','pick-parent'));
  document.querySelector(`.tree-cards [data-tree-node="${father.id}"]`)?.classList.add('pick-parent');
  return siblingNote(`${pickName(me)} — 어머니 선택`,[...wives.map((w,i)=>[`${pickName(w)}(${i?'후처':'본처'})`,()=>{pick.mother=w;pickParentCard(father.id);},'pick-choice']),['취소',()=>endSiblingPick()]]);
 }
 // 다른 세대의 부모 밑으로 옮기면 세대가 부모 + 1로 바뀌고, 자손(과 혼인으로 들어온 배우자)도 같은 만큼 바뀝니다(2026-12-24 사장님).
 const moving=pickMoving(me),shiftBy=parent.generation+1-me.generation;
 if(moving.some(p=>p.id===parent.id))return siblingNote(`${pickName(parent)} — 자손이라 부모로 고를 수 없음`,[['취소',()=>endSiblingPick()]]);
 if(moving.some(p=>p.generation+shiftBy>200))return siblingNote('세대는 1~200까지만 가능',[['취소',()=>endSiblingPick()]]);
 // 아버지가 먼저, 어머니(클릭한 부인, 고른 부인, 또는 하나뿐인 부인)도 함께 겁니다(2026-12-24 사장님).
 const parents=[parent,...(mother?[mother]:[])].sort((a,b)=>(a.gender==='남'?0:1)-(b.gender==='남'?0:1));
 const childOf=(who,p)=>book.relations.some(r=>r.kind==='parent'&&r.source_id===who.id&&r.target_id===p.id);
 const kids=book.persons.filter(p=>p.id!==me.id&&childOf(parent,p)&&(!mother||childOf(mother,p))).sort(siblingCompare());
 const to=pickCenter(parent.id),end=pick.line.querySelector('line');
 end.setAttribute('x2',to.x);end.setAttribute('y2',to.y);
 document.querySelectorAll('.pick-hover').forEach(n=>n.classList.remove('pick-hover'));
 // 빈 박스가 나온 뒤에 다른 카드를 누르면 부모가 그 카드로 바뀝니다.
 pick.slots.forEach(slot=>slot.remove());pick.slots=[];
 document.querySelectorAll('.pick-parent').forEach(n=>n.classList.remove('pick-parent'));
 document.querySelector(`.tree-cards [data-tree-node="${parent.id}"]`)?.classList.add('pick-parent');
 Object.assign(pick,{phase:'slot',parent,parents,kids,moving,shiftBy});
 // 형제 사이 자리: 형제 카드(배우자 포함)의 왼쪽·오른쪽 끝 사이 가운데. 자녀가 없으면 부모 아래 한 자리.
 const {nodeW,nodeH}=treeShown,shift=treeShown.part?.shift||0,pos=treeShown.pos,box=pickCardsBox();
 // 고른 부인에게 아직 자녀가 없으면, 아버지의 다른 자녀 줄에서 본처는 맨 왼쪽, 후처는 맨 오른쪽 옆에 자리를 둡니다
 // (그 아래 다른 카드와 겹치지 않게. 가계도는 본처의 자녀를 왼쪽, 후처의 자녀를 오른쪽에 세웁니다).
 const others=kids.length||!mother?[]:book.persons.filter(p=>p.id!==me.id&&childOf(parent,p)&&pos.has(p.id)).sort(siblingCompare());
 const rowY=(kids.length?pos.get(kids[0].id).y:others.length?pos.get(others[0].id).y:pos.get(parent.id).y+nodeH+Math.max(60,nodeH*.9));
 const span=p=>{const unit=treeShown.unitOf?.get(p.id),ids=unit?unit.members.map(m=>m.id):[p.id];const xs=ids.map(i=>pos.get(i)?.x).filter(x=>x!=null);return [Math.min(...xs)-shift,Math.max(...xs)-shift+nodeW];};
 const spots=[];
 if(!kids.length&&others.length){const spans=others.map(span),later=wives.findIndex(w=>w.id===mother.id)>0;
  spots.push({x:later?Math.max(...spans.map(s=>s[1]))+8:Math.min(...spans.map(s=>s[0]))-nodeW-8,w:nodeW,at:0});}
 else if(!kids.length)spots.push({x:pos.get(parent.id).x-shift,w:nodeW,at:0});
 else{
  const spans=kids.map(span),slim=44;
  spots.push({x:spans[0][0]-slim-8,w:slim,at:0});
  for(let i=1;i<spans.length;i++)spots.push({x:(spans[i-1][1]+spans[i][0])/2-slim/2,w:slim,at:i});
  spots.push({x:spans.at(-1)[1]+8,w:slim,at:spans.length});
 }
 pick.slots=spots.map(spot=>{
  const slot=document.createElement('button');slot.type='button';slot.className='pick-slot';slot.dataset.pickSlot=spot.at;
  slot.title=`${spot.at+1}번째 자리`;slot.textContent=spot.at+1;
  Object.assign(slot.style,{left:spot.x+'px',top:rowY+'px',width:spot.w+'px',height:nodeH+'px'});
  box.append(slot);return slot;
 });
 showPickSlots(pick.slots);
 siblingNote(`${pickName(me)} — 옮길 위치 번호 선택`,[['취소',()=>endSiblingPick()]]);
}
// ② 빈 점선 박스를 눌렀을 때: 부모와 잇고, 그 자리를 형제 순서로 저장하고, 옮겨지는 모습을 보입니다.
async function placeInSlot(at){
 if(siblingPick?.kind==='spouse')return placeSpouse(at);
 at=Number(at);
 const {me,parents,kids,moving,shiftBy}=siblingPick;
 siblingNote('옮기는 중…');
 const was=Object.fromEntries(kids.map(p=>[p.id,p.sibling_order||0]));
 const made=[],regen=async by=>{for(const p of moving)await api('/persons/'+p.id,'PUT',personPayload(p,{generation:p.generation+by}));};
 try{
  if(shiftBy)await regen(shiftBy);
  for(const p of parents)made.push((await api('/relations','POST',{source_id:p.id,target_id:me.id,kind:'parent'})).id);
 }catch(error){
  for(const id of made)await api('/relations/'+id,'DELETE').catch(()=>{});
  if(shiftBy)await regen(0).catch(()=>{});
  endSiblingPick();await refresh();message(error.message,'error');return;
 }
 const order=kids.slice();order.splice(at,0,me);
 if(kids.length)try{await api(`/books/${book.id}/sibling-order`,'PUT',{orders:Object.fromEntries(order.map((p,i)=>[p.id,i+1]))});}catch{}
 const from=pickCenter(me.id);
 endSiblingPick('',true);
 await refresh();
 moveUndo.push({book:book.id,name:pickName(me),run:async()=>{
  for(const id of made)await api('/relations/'+id,'DELETE');
  if(shiftBy)await regen(0);
  if(kids.length)try{await api(`/books/${book.id}/sibling-order`,'PUT',{orders:was});}catch{}
 }});
 siblingNote(`${pickName(me)} — ${parents.map(pickName).join('·')}의 ${at+1}번째 자녀로 이동 완료`);
 await showMoved(me.id,from&&{x:from.x-treeShown.nodeW/2,y:from.y-treeShown.nodeH/2});
 // 옮긴 모습을 보인 뒤 바로 확인 창으로 저장할지 묻습니다(2026-12-24 사장님).
 await settleMoves();
}
// 배우자 자리: 고른 사람에게 배우자가 없으면 오른쪽에 [배우자] 박스 하나, 있으면 왼쪽 [본처]·오른쪽 [후처]
// (가계도에서 본처는 남편 왼쪽, 후처는 오른쪽). 세대는 고른 사람과 같아지고, 자손도 같은 만큼 바뀝니다.
function sameSex(a,b){return (a.gender==='남'||a.gender==='여')&&a.gender===b.gender;}
function pickSpouseCard(id){
 // 혼인으로 들어온 사람(권영자 등)을 눌러도 그 집안 사람(김지훈)의 배우자 자리로 잇습니다.
 const unitHost=treeShown.unitOf?.get(id)?.host;if(unitHost&&unitHost.id!==id&&!parentsOfPerson(id).length)id=unitHost.id;
 const pick=siblingPick,me=pick.me,mate=book.persons.find(p=>p.id===id);
 if(!mate||mate.id===me.id||mate.id===pick.parent?.id)return;
 // 남자가 여자의 배우자(사위)로 들어가면 족보에 그 자녀가 나오지 않으므로 자녀와의 관계를 끊습니다(2026-12-24 사장님).
 const asHusband=me.gender==='남'&&mate.gender==='여';
 const kidLinks=asHusband?book.relations.filter(r=>r.kind==='parent'&&book.relations.some(x=>x.kind==='parent'&&x.source_id===me.id&&x.target_id===r.target_id)):[];
 const kids=[...new Set(kidLinks.map(r=>r.target_id))].map(id=>book.persons.find(p=>p.id===id)).filter(Boolean);
 const moving=kids.length?[me]:pickMoving(me),shiftBy=mate.generation-me.generation;
 if(pickMoving(me).some(p=>p.id===mate.id))return siblingNote(`${pickName(mate)} — 자손이라 배우자로 고를 수 없음`,[['취소',()=>endSiblingPick()]]);
 if(sameSex(me,mate))return siblingNote(`${pickName(mate)} — 같은 성별이라 배우자로 고를 수 없음`,[['취소',()=>endSiblingPick()]]);
 if(kinWithin(me.id).has(mate.id))return siblingNote(`${pickName(mate)} — 8촌 이내 혈족이라 배우자로 고를 수 없음`,[['취소',()=>endSiblingPick()]]);
 const to=pickCenter(mate.id),end=pick.line.querySelector('line');
 end.setAttribute('x2',to.x);end.setAttribute('y2',to.y);
 document.querySelectorAll('.pick-hover,.pick-parent').forEach(n=>n.classList.remove('pick-hover','pick-parent'));
 document.querySelector(`.tree-cards [data-tree-node="${mate.id}"]`)?.classList.add('pick-parent');
 pick.slots.forEach(slot=>slot.remove());
 const links=inMarriageOrder(book.relations.filter(r=>r.kind==='spouse'&&(r.source_id===mate.id||r.target_id===mate.id)));
 Object.assign(pick,{phase:'slot',parent:mate,links,moving,shiftBy,kidLinks,kids});
 const {nodeW,nodeH}=treeShown,shift=treeShown.part?.shift||0,pos=treeShown.pos,box=pickCardsBox();
 const unit=treeShown.unitOf?.get(mate.id),xs=(unit?unit.members.map(m=>m.id):[mate.id]).map(i=>pos.get(i)?.x).filter(x=>x!=null);
 const y=pos.get(mate.id).y,w=64;
 const spots=links.length?[{x:Math.min(...xs)-shift-w-8,at:'first',text:'본처'},{x:Math.max(...xs)-shift+nodeW+8,at:'later',text:'후처'}]
  :[{x:pos.get(mate.id).x-shift+nodeW+8,at:'only',text:'배우자'}];
 pick.slots=spots.map(spot=>{
  const slot=document.createElement('button');slot.type='button';slot.className='pick-slot';slot.dataset.pickSlot=spot.at;
  slot.title=spot.text+' 자리';slot.textContent=spot.text;
  Object.assign(slot.style,{left:spot.x+'px',top:y+'px',width:w+'px',height:nodeH+'px'});
  box.append(slot);return slot;
 });
 showPickSlots(pick.slots);
 siblingNote(`${pickName(me)} — 옮길 자리 선택`,[['취소',()=>endSiblingPick()]]);
}
// 끊었던 부모-자녀 관계를 되살립니다(입양 표시도 함께).
async function relinkParent(r){
 const made=await api('/relations','POST',{source_id:r.source_id,target_id:r.target_id,kind:'parent'});
 if(r.adopted)await api('/relations/'+made.id,'PUT',{adopted:true});
}
async function placeSpouse(at){
 const {me,parent:mate,links,moving,shiftBy,kidLinks=[],kids=[]}=siblingPick;
 siblingNote('잇는 중…');
 const was=links.map(r=>[r.id,r.marriage_order||0]);
 let made=null;const regen=async by=>{for(const p of moving)await api('/persons/'+p.id,'PUT',personPayload(p,{generation:p.generation+by}));};
 try{
  if(shiftBy)await regen(shiftBy);
  for(const r of kidLinks)await api('/relations/'+r.id,'DELETE');
  made=(await api('/relations','POST',{source_id:mate.id,target_id:me.id,kind:'spouse'})).id;await markSpouseOut(me.id,false,'spouse_join',mate.id);
  // 본처면 새 사람이 1, 있던 배우자는 한 자리씩 뒤로. 후처면 있던 배우자 다음.
  if(at==='first'||at==='later')await placeNewSpouse(mate.id,made,at);
 }catch(error){
  if(made)await api('/relations/'+made,'DELETE').catch(()=>{});
  for(const [id,order] of was)await api('/relations/'+id,'PUT',{marriage_order:order}).catch(()=>{});
  if(shiftBy)await regen(0).catch(()=>{});
  for(const r of kidLinks)await relinkParent(r).catch(()=>{});
  endSiblingPick();await refresh();message(error.message,'error');return;
 }
 const from=pickCenter(me.id);
 endSiblingPick('',true);
 await refresh();
 // 첫 혼인이면 배우자 추가와 같이, 어머니(아버지) 기록이 없는 자녀를 두 분의 자녀로 함께 기록합니다(2026-12-25 사장님:
 // 점선으로 이은 본처의 자녀가 어머니 없이 남아, 후처를 더하자 김태호가 본처 아들이 아닌 것처럼 그려짐).
 const before=new Set(book.relations.filter(r=>r.kind==='parent').map(r=>r.id));
 await settleMarriage('spouse',mate.id,me.id).catch(()=>{});
 const took=book.relations.filter(r=>r.kind==='parent'&&!before.has(r.id)).map(r=>r.id);
 moveUndo.push({book:book.id,name:pickName(me),note:kids.length?`자녀 ${kids.map(pickName).join('·')}와의 관계는 끊어집니다.`:'',run:async()=>{
  for(const id of took)await api('/relations/'+id,'DELETE').catch(()=>{});
  await api('/relations/'+made,'DELETE');await markSpouseOut(me.id,true,'undo',mate.id);
  for(const [id,order] of was)await api('/relations/'+id,'PUT',{marriage_order:order});
  if(shiftBy)await regen(0);
  for(const r of kidLinks)await relinkParent(r).catch(()=>{});
 }});
 siblingNote(`${pickName(me)} — ${pickName(mate)}의 ${{first:'본처',later:'후처',only:'배우자'}[at]}로 이동 완료`);
 await showMoved(me.id,from&&{x:from.x-treeShown.nodeW/2,y:from.y-treeShown.nodeH/2});
 await settleMoves();
}
// 옮기면 바로 확인 창으로 저장할지 묻습니다. [저장]은 그대로 두고, [취소]·Esc는 옮긴 것을 되돌립니다(2026-12-24 사장님).
let moveUndo=[];
const pendingMoves=()=>moveUndo.filter(step=>step.book===book?.id);
function showMoveUndo(text){
 moveUndo=pendingMoves();
 if(!moveUndo.length){if(text)siblingNote(text,[],3500);else siblingNote();return;}
 siblingNote(text||moveUndo.map(step=>step.name).join('·')+' 옮김',[
  ['취소',async()=>{const names=moveUndo.map(step=>step.name).join('·');siblingNote('취소 중…');while(moveUndo.length)await moveUndo.pop().run();await refresh();siblingNote(`${names} — 취소 완료`,[],3000);}],
  ['저장',()=>{const names=moveUndo.map(step=>step.name).join('·');moveUndo=[];siblingNote(`${names} — 저장 완료`,[],3000);}]]);
}
async function settleMoves(next){
 moveUndo=pendingMoves();
 if(!moveUndo.length)return;
 const names=moveUndo.map(step=>step.name).join('·');
 const notes=moveUndo.map(step=>step.note).filter(Boolean);
 if(await ask(`${names} — 옮긴 위치 저장${notes.length?'\n'+notes.join('\n'):''}`,'저장',true)){moveUndo=[];siblingNote(`${names} — 저장 완료`,[],3000);return;}
 siblingNote('취소 중…');
 while(moveUndo.length)await moveUndo.pop().run();
 await refresh();
 siblingNote(`${names} — 취소 완료`,[],3000);
}
// 함께 세대가 바뀌는 사람: 본인과 자손, 그리고 그들의 배우자 중 부모가 족보에 없는(혼인으로 들어온) 사람.
function pickMoving(me){
 const seen=new Map([[me.id,me]]),todo=[me];
 const byId=new Map(book.persons.map(p=>[p.id,p]));
 while(todo.length){
  const p=todo.pop();
  for(const r of book.relations){
   let other=null;
   if(r.kind==='parent'&&r.source_id===p.id)other=byId.get(r.target_id);
   else if(r.kind==='spouse'&&(r.source_id===p.id||r.target_id===p.id)){const m=byId.get(r.source_id===p.id?r.target_id:r.source_id);if(m&&!parentsOfPerson(m.id).length)other=m;}
   if(other&&!seen.has(other.id)){seen.set(other.id,other);todo.push(other);}
  }
 }
 return [...seen.values()];
}
function personPayload(p,changes={}){
 const keys=['korean_name','hanja_name','bon_gwan','generation','gender','birth_date','death_date','note','birth_cal','death_cal'];
 return Object.fromEntries(keys.map(k=>[k,k in changes?changes[k]:(p[k]??(k==='generation'?1:''))]));
}
// [+]를 누르는 순간 선이 나옵니다. 누른 채 끌어도, 떼고 움직여도 선이 손끝을 따라옵니다.
document.addEventListener('pointerdown',event=>{
 if(event.button!==0||view!=='tree')return;
 const mateOf=looseSpouseAdd(event.target),kind=mateOf?'spouse':'parent';
 const add=mateOf?event.target.closest('.tree-add'):event.target.closest?.('#view .tree-add.off[data-add="sibling"]');if(!add)return;
 const me=book.persons.find(p=>p.id===Number(add.dataset.person));
 if(!me||parentsOfPerson(me.id).length||(kind==='parent'&&marriedIn(me)))return;
 event.preventDefault();
 // 배우자 자리에서 떼어낸 사람은 오른쪽 [+]로만 다시 잇습니다. 왼쪽 [+]는 점선이 나오지 않습니다(2026-12-25 사장님: 김지민·김도윤).
 if(kind==='parent'&&spouseOut().has(me.id))return;
 // 앞서 옮긴 것을 저장하지 않았으면 먼저 저장할지 묻고, 저장한 뒤에 다음 사람을 옮깁니다(2026-12-24 사장님).
 const moves=pendingMoves();
 if(moves.length){
  const at={clientX:event.clientX,clientY:event.clientY};
  run(async()=>{
   await settleMoves(`${pickName(me)} 옮기기`);
   startSiblingPick(book.persons.find(p=>p.id===me.id)||me,at,kind);
   siblingPick&&(siblingPick.downX=null);
  })();
  return;
 }
 startSiblingPick(me,event,kind);
},true);
// 옮긴 것을 저장하지 않은 채 다른 편집(카드 열기, [+], 형제순서 바꾸기, 관계 잇기·삭제 등)을
// 누르면 같은 확인 창을 먼저 띄우고, 고른 뒤에 누른 일을 그대로 이어 합니다(2026-12-24 사장님).
// 보기만 바꾸는 단추(확대·맞추기·인쇄·표시 항목·글자 크기·정렬·탭)는 묻지 않습니다.
const MOVE_FREE='#siblingNote, dialog, .zoom-bar, [data-view], [data-script-toggle], #treeOptions input, #treeOptions .tree-size, #treeAlign, .tree-add.off, [data-loose-toggle], [data-loose-tree], [data-loose-unhide], [data-relation-more]';
let moveGuardPass=false;
document.addEventListener('click',event=>{
 if(moveGuardPass||siblingPick||!pendingMoves().length)return;
 const t=event.target.closest?.('button, [data-tree-person], input[type=checkbox]');
 if(!t||!t.closest('#view, #relationsPanel, #viewTools, #treeOptions')||t.closest(MOVE_FREE)||looseSpouseAdd(t))return;
 event.preventDefault();event.stopImmediatePropagation();
 const person=t.closest('[data-tree-person]');
 const who=person&&book.persons.find(p=>p.id===Number(person.dataset.treePerson));
 const word=person?`${who?pickName(who):'인물'} 수정`
  :((t.textContent.trim().length>1?t.textContent:t.getAttribute('aria-label')||t.title)||'').trim().replace(/\s+/g,' ')||'편집';
 // 되돌리면 화면을 새로 그리므로, 같은 단추를 data 값으로 다시 찾아 누릅니다.
 const keys=[...t.attributes].filter(a=>a.name==='id'||a.name.startsWith('data-'));
 const again=()=>t.isConnected?t:keys.length?document.querySelector(t.tagName+keys.map(a=>`[${a.name}="${CSS.escape(a.value)}"]`).join('')):null;
 run(async()=>{
  await settleMoves(word);
  const now=again();if(!now)return;
  moveGuardPass=true;try{now.click();}finally{moveGuardPass=false;}
 })();
},true);
document.addEventListener('pointermove',event=>{
 const pick=siblingPick;if(!pick)return;
 if(pick.phase==='parent')return movePickLine(event);
 pick.nowX=event.clientX;pick.nowY=event.clientY;
 if(!pick.edge){pick.edge=true;requestAnimationFrame(pickEdge);}
});
// 안내 줄의 글자 위를 눌러도 그 밑에 가려진 카드를 고릅니다(단추는 그대로).
document.addEventListener('click',event=>{
 const pick=siblingPick;if(pick?.phase!=='parent'||!event.target.closest?.('#siblingNote')||event.target.closest('button'))return;
 const over=pickCardAt(event.clientX,event.clientY);
 if(over)pickParentCard(Number(over.dataset.treeNode));
},true);
// 끌어서 부모 카드 위에 놓아도 고릅니다(누른 자리에서 10px 넘게 움직였을 때).
document.addEventListener('pointerup',event=>{
 const pick=siblingPick;if(!pick||pick.phase!=='parent'||pick.downX==null)return;
 if(Math.hypot(event.clientX-pick.downX,event.clientY-pick.downY)<10)return;
 const over=pickCardAt(event.clientX,event.clientY);
 if(over)pickParentCard(Number(over.dataset.treeNode));
});
// 옮겨진 것이 눈에 보이도록: 옛 자리에서 점선 빈 박스가 점선을 따라 새 자리로 움직이고,
// 도착하면 그 카드에 점선 테두리를 남깁니다. 다른 곳을 누르면 테두리가 사라집니다(2026-12-24 사장님).
async function showMoved(id,from){
 const frame=$('.zoom-scroll');
 for(let i=0;i<40&&!(treeShown.pos?.get(id)&&$('.zoom-scroll .tree-cards'));i++)await new Promise(r=>requestAnimationFrame(r));
 const at=treeShown.pos?.get(id),box=$('.zoom-scroll .tree-cards');
 if(!at||!box)return;
 const {nodeW,nodeH}=treeShown,shift=treeShown.part?.shift||0,to={x:at.x-shift,y:at.y};
 const zoom=Number(($('.zoom-scroll .zoom-body')?.style.transform.match(/scale\(([\d.]+)\)/)||[])[1])||1;
 const mid=from?{x:(from.x+to.x)/2,y:(from.y+to.y)/2}:to;
 $('.zoom-scroll')?.scrollIntoView({block:'nearest',behavior:'instant'});
 $('.zoom-scroll').scrollTo({left:(mid.x+nodeW/2)*zoom-frame.clientWidth/2,top:(mid.y+nodeH/2)*zoom-frame.clientHeight/2,behavior:'instant'});
 treeShown.paint?.();
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const card=()=>document.querySelector(`.tree-cards [data-tree-node="${id}"]`);
 if(from&&(from.x!==to.x||from.y!==to.y)){
  card()?.classList.add('move-arriving');
  const x1=from.x+nodeW/2,y1=from.y+nodeH/2,x2=to.x+nodeW/2,y2=to.y+nodeH/2,L=Math.min(x1,x2)-4,T=Math.min(y1,y2)-4;
  const trail=document.createElementNS('http://www.w3.org/2000/svg','svg');trail.setAttribute('class','move-trail');
  Object.assign(trail.style,{left:L+'px',top:T+'px',width:Math.abs(x2-x1)+8+'px',height:Math.abs(y2-y1)+8+'px'});
  trail.innerHTML=`<line x1="${x1-L}" y1="${y1-T}" x2="${x2-L}" y2="${y2-T}"/>`;
  const ghost=document.createElement('div');ghost.className='move-ghost';
  Object.assign(ghost.style,{left:from.x+'px',top:from.y+'px',width:nodeW+'px',height:nodeH+'px'});
  box.append(trail,ghost);
  await wait(500);
  Object.assign(ghost.style,{left:to.x+'px',top:to.y+'px'});
  await wait(1300);
  ghost.remove();trail.remove();
  card()?.classList.remove('move-arriving');
 }
 card()?.classList.add('moved-mark');
 const off=()=>{document.querySelectorAll('.moved-mark').forEach(n=>n.classList.remove('moved-mark'));document.removeEventListener('pointerdown',off,true);};
 setTimeout(()=>document.addEventListener('pointerdown',off,true),0);
}
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&siblingPick){event.preventDefault();event.stopPropagation();endSiblingPick();}},true);
// 옮긴 뒤 안내 줄에 [취소] [저장]이 있을 때 Esc는 [취소]와 같습니다(2026-12-24 사장님). 열린 창이 있으면 그 창이 먼저 받습니다.
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||siblingPick||!pendingMoves().length||document.querySelector('dialog[open]'))return;
 const cancel=[...document.querySelectorAll('#siblingNote button')].find(b=>b.textContent.trim()==='취소');
 if(!cancel)return;
 event.preventDefault();event.stopPropagation();cancel.click();
},true);
function startSiblingMove(){
 const hold=siblingHold,{pos,nodeW,nodeH,part}=treeShown,all=hold.unit.family.children;
 const span=unit=>{const xs=unit.members.map(member=>pos.get(member.id).x);return [Math.min(...xs),Math.max(...xs)+nodeW];};
 const spans=all.map(span),wide=i=>i+1<all.length?spans[i+1][0]-spans[i][0]:spans[i][1]-spans[i][0]+36;
 hold.on=true;hold.was=all.indexOf(hold.unit);hold.at=null;hold.mine=spans[hold.was];hold.wide=wide(hold.was);hold.shift=part?part.shift:0;
 hold.rest=all.map((unit,i)=>({unit,wide:wide(i)})).filter(one=>one.unit!==hold.unit);
 // 자손 카드가 어느 형제의 집에 드는가: 가계도의 부모를 따라 올라가 찾습니다.
 const brothers=new Set(all);hold.houseOf=new Map();
 hold.house=id=>{
  if(!hold.houseOf.has(id)){
   let unit=treeShown.unitOf.get(id);
   for(let guard=0;unit&&!brothers.has(unit)&&guard<200;guard++)unit=unit.parent;
   hold.houseOf.set(id,unit||null);
  }
  return hold.houseOf.get(id);
 };
 hold.slot=document.createElement('div');hold.slot.className='sibling-slot';
 Object.assign(hold.slot.style,{top:pos.get(hold.unit.host.id).y-6+'px',width:hold.mine[1]-hold.mine[0]+12+'px',height:nodeH+12+'px'});
 hold.slot.style.setProperty('--zoom',hold.scale);
 hold.frame.querySelector('.tree-cards').append(hold.slot);
 $('#view').classList.add('sibling-moving');
 requestAnimationFrame(siblingEdge);
}
function moveSiblings(){
 const hold=siblingHold;if(!hold?.on)return;
 const dx=(hold.nowX-hold.x+hold.frame.scrollLeft-hold.left)/hold.scale,dy=(hold.nowY-hold.y+hold.frame.scrollTop-hold.top)/hold.scale;
 // 옆 형제 자리의 3분의 1만 넘어가면 그 형제가 비켜섭니다.
 let at=hold.was,far=0;
 if(dx>0)for(let i=hold.was;i<hold.rest.length&&dx>far+hold.rest[i].wide*.33;i++){far+=hold.rest[i].wide;at=i+1;}
 else for(let i=hold.was-1;i>=0&&-dx>far+hold.rest[i].wide*.33;i--){far+=hold.rest[i].wide;at=i;}
 hold.at=at;
 hold.slot.style.left=hold.mine[0]-hold.shift-6+(at>hold.was?far:-far)+'px';
 hold.slot.dataset.text=at===hold.was?'지금 자리':'여기에 넣기';
 const place=new Map(hold.rest.map((one,i)=>[one.unit,i]));
 for(const node of hold.frame.querySelectorAll('.tree-cards .tree-node')){
  const house=hold.house(Number(node.dataset.treeNode)),i=place.get(house);
  const mine=house===hold.unit,aside=i===undefined?0:i>=hold.was&&i<at?-hold.wide:i<hold.was&&i>=at?hold.wide:0;
  node.classList.toggle('sibling-lifted',mine);
  node.style.transform=mine?`translate(${dx}px,${dy}px)`:aside?`translateX(${aside}px)`:'';
 }
}
// 화면 끝으로 끌면 가계도가 그쪽으로 움직입니다.
function siblingEdge(){
 const hold=siblingHold;if(!hold?.on)return;
 if(!hold.frame.isConnected){dropSibling(false);return;}
 const box=hold.frame.getBoundingClientRect(),left=hold.nowX-box.left,right=box.right-hold.nowX,was=hold.frame.scrollLeft;
 if(left<70&&hold.nowX<hold.x)hold.frame.scrollLeft-=(70-Math.max(0,left))/5;
 else if(right<70&&hold.nowX>hold.x)hold.frame.scrollLeft+=(70-Math.max(0,right))/5;
 if(hold.frame.scrollLeft!==was)moveSiblings();
 requestAnimationFrame(siblingEdge);
}
function dropSibling(put){
 const hold=siblingHold;if(!hold)return;
 siblingHold=null;
 try{hold.frame.releasePointerCapture(hold.pointer);}catch{}
 hold.slot?.remove();
 $('#view').classList.remove('sibling-moving');
 for(const node of document.querySelectorAll('.tree-cards .tree-node')){node.classList.remove('sibling-held','sibling-lifted');node.style.transform='';}
 siblingRest();
 if(!put||!hold.on||hold.at===hold.was)return;
 const order=hold.rest.map(one=>one.unit.host);order.splice(hold.at,0,hold.unit.host);
 moveSibling(order,`${siblingName(hold.unit)} — ${hold.was+1}번째에서 ${hold.at+1}번째로 옮겼습니다.`);
}
// 옮긴 것은 [저장]을 눌러야 저장됩니다(2026-12-21 사장님). homes: 집마다 저장되어 있는 순서, steps: 되돌릴 순서들.
let siblingEdits={homes:[],steps:[]};
const siblingHomes=()=>{
 if(!siblingEdits.homes.length)return [];
 const now=new Map(book.persons.map(p=>[p.id,p.sibling_order||0]));
 return siblingEdits.homes.map(home=>({home,orders:Object.fromEntries([...home].filter(([id])=>now.has(id)).map(([id])=>[id,now.get(id)]))}))
  .filter(one=>Object.entries(one.orders).some(([id,order])=>order!==one.home.get(Number(id))));
};
const hasSiblingEdits=()=>siblingHomes().length>0;
// order: 새 순서대로 선 형제들. 처음 순서와 같으면 정한 것을 지웁니다.
function moveSibling(order,text){
 const first=order.slice().sort(siblingRule),plain=order.every((p,i)=>p===first[i]);
 const was=new Map(order.map(p=>[p.id,p.sibling_order||0]));
 if(!siblingEdits.homes.some(home=>home.has(order[0].id)))siblingEdits.homes.push(was);
 siblingEdits.steps.push(was);
 applySiblings(new Map(order.map((p,i)=>[p.id,plain?0:i+1])));
 siblingRest(text);
}
function applySiblings(orders){
 for(const p of book.persons)if(orders.has(p.id))p.sibling_order=orders.get(p.id);
 book.persons=book.persons.slice();
 redrawTreeStill();
}
// 카드를 들고 있지 않을 때의 안내. 저장하지 않은 것이 있으면 [취소]와 [저장]을 늘 보입니다.
// [저장]하면 바꾸기도 끝나 점선 박스가 사라집니다(2026-12-25 사장님: 저장했는데 점선이 남음).
function siblingRest(text=''){
 if(!hasSiblingEdits()&&pendingMoves().length){showMoveUndo(text);return;}
 if(hasSiblingEdits())siblingNote(text||'저장하지 않은 형제 순서가 있습니다.',[['취소',undoSibling],['저장',async()=>{await saveSiblings();setSiblingMode(false);siblingNote('형제 순서 저장 완료',[],3000);}]]);
 else if(text)siblingNote(text,[],3000);
 else siblingNote();
}
// [취소]는 저장하지 않은 옮김을 모두 되돌리고 바꾸기를 끝냅니다. [저장]과 같이 누르면 그 일이 끝납니다(2026-12-25 사장님).
function undoSibling(){
 while(siblingEdits.steps.length)applySiblings(siblingEdits.steps.pop());
 siblingEdits={homes:[],steps:[]};
 setSiblingMode(false);
 siblingNote('취소 완료',[],3000);
}
async function saveSiblings(){
 for(const {home,orders} of siblingHomes()){
  await api(`/books/${book.id}/sibling-order`,'PUT',{orders});
  for(const id in orders)home.set(Number(id),orders[id]);
 }
 siblingEdits={homes:[],steps:[]};
}
// 가계도를 떠나기 전에 묻습니다. [취소]면 떠나지 않습니다(must: 이미 다른 족보로 넘어가는 중이면 저장).
async function leaveSiblings(must=false,question='가계도에 저장하지 않은 형제 순서가 있습니다. 저장하고 이동할까요?'){
 if(siblingPick)endSiblingPick('',true);
 const moves=pendingMoves();
 if(moves.length){
  if(must){moveUndo=[];siblingNote();}else await settleMoves('이동');
 }
 if(!siblingMode)return true;
 if(siblingHold)dropSibling(false);
 if(hasSiblingEdits()&&bookList.some(b=>b.id===book.id)){
  if(!must&&!await ask(question,'저장'))return false;
  try{await saveSiblings();}catch(error){if(!must)throw error;message(error.message,'error');}
 }
 siblingEdits={homes:[],steps:[]};
 setSiblingMode(false);
 return true;
}
// 순서만 바꾸어 다시 그릴 때는 보던 자리에 그대로 둡니다.
function redrawTreeStill(){
 const frame=$('.zoom-scroll'),held=view==='tree'&&frame?[frame.scrollLeft,frame.scrollTop,window.scrollY]:null;
 bookKept=null;
 treeStay=true;
 drawing(()=>{
  render();
  const now=$('.zoom-scroll');
  if(held&&now){now.scrollLeft=held[0];now.scrollTop=held[1];window.scrollTo({top:held[2],behavior:'instant'});treeShown.paint?.();}
 }).finally(()=>{treeStay=false;});
 renderRelations();
}
const siblingAt=event=>siblingMode&&view==='tree'&&!!event.target.closest?.('#view .zoom-scroll');
document.addEventListener('pointerdown',event=>{
 if(!siblingAt(event)||event.button)return;
 if(siblingHold){event.stopPropagation();event.preventDefault();return;}
 const node=event.target.closest('.tree-node');if(!node)return;
 const unit=siblingUnitOf(Number(node.dataset.treeNode));
 if(!unit){siblingNote(`${node.querySelector('strong').firstChild.textContent} — 형제가 없어 순서를 바꿀 수 없음`,[],3500);return;}
 event.stopPropagation();event.preventDefault();
 holdSibling(event,unit);
},true);
window.addEventListener('pointermove',event=>{
 const hold=siblingHold;if(!hold||event.pointerId!==hold.pointer)return;
 hold.nowX=event.clientX;hold.nowY=event.clientY;
 if(!hold.on){if(Math.hypot(hold.nowX-hold.x,hold.nowY-hold.y)<3)return;startSiblingMove();}
 moveSiblings();
});
window.addEventListener('pointerup',event=>{
 const hold=siblingHold;if(!hold||event.pointerId!==hold.pointer||event.target.closest?.('#siblingNote'))return;
 const inside=!!event.target.closest?.('.zoom-scroll');
 if(hold.picked){
  if(hold.on)dropSibling(inside);
  else if(!inside||performance.now()-hold.picked>600)dropSibling(false);
  return;
 }
 if(hold.on||hold.touch){dropSibling(inside||hold.on);return;}
 // 누르기만 했으면 집은 것입니다. 옮긴 다음 한 번 더 누르면 놓습니다.
 Object.assign(hold,{picked:performance.now(),x:event.clientX,y:event.clientY,left:hold.frame.scrollLeft,top:hold.frame.scrollTop});
 const kids=hold.unit.family.children.map(unit=>unit.host);
 siblingNote(`${siblingName(hold.unit)} — 옮길 자리 선택`,
  kids.some(p=>siblingStands().tree.has(p.id))?[['이 형제들 처음 순서로',()=>{dropSibling(false);moveSibling(kids.sort(siblingRule),'처음 순서로 돌렸습니다.');}]]:[]);
});
window.addEventListener('pointercancel',()=>dropSibling(false));
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&siblingHold){event.preventDefault();event.stopPropagation();dropSibling(false);}},true);
// 켠 동안에는 카드를 눌러도 인물 창이 열리지 않고, 글자가 선택되거나 브라우저가 글자를 끌어 가지 않습니다.
document.addEventListener('click',event=>{if(siblingAt(event)&&event.target.closest('.tree-node')){event.stopPropagation();event.preventDefault();}},true);
for(const type of ['dragstart','selectstart','mousedown'])document.addEventListener(type,event=>{
 const at=event.target.nodeType===1?event.target:event.target.parentElement;
 if(siblingMode&&view==='tree'&&at?.closest('#view .tree-node'))event.preventDefault();
},true);
// Set while the person dialog is opened from a + button on a tree card, so saving
// creates the person and the relationship in one go.
let pendingRelative=null;
function spousesOf(id){
 return book.relations.filter(r=>r.kind==='spouse'&&(r.source_id===id||r.target_id===id))
  .map(r=>book.persons.find(p=>p.id===(r.source_id===id?r.target_id:r.source_id))).filter(Boolean);
}
function parentsOfPerson(id){
 return book.relations.filter(r=>r.kind==='parent'&&r.target_id===id)
  .map(r=>book.persons.find(p=>p.id===r.source_id)).filter(Boolean);
}
// The edges a new or picked relative needs, given who it was added from.
function relativeGeneration(kind,anchor){
 if(kind==='parent')return Math.max(1,anchor.generation-1);
 if(kind==='child')return anchor.generation+1;
 return anchor.generation;
}
// 족보는 자녀를 아버지 쪽에 올립니다: 남편이 없는 여자에게는 자녀를 달지 않습니다(2026-12-24 사장님).
// 아버지가 될 수 있는 사람: 집안 남자. 딸, 사위(부모 없이 혼인으로 들어온 남자)는 아닙니다.
function lineFather(p){
 if(!p||p.gender==='여')return false;
 if(parentsOfPerson(p.id).length)return true;
 const mates=spousesOf(p.id);
 if(mates.some(clanChild))return false;
 // 부모에게서 뗀 딸의 남편: 둘 다 부모가 없으면 가계도의 壻 표시(spouseHosts)를 따릅니다. 전에는 사위가 집안 남자로,
 // 딸이 며느리로 잡혔습니다(2026-12-26 사장님: 金順熙·金熙旋, 金珍英·金興漢).
 if(mates.some(m=>m.gender==='여'&&!parentsOfPerson(m.id).length)&&spouseHostsNow().hostOf.has(p.id))return false;
 return true;
}
// spouseHosts는 관계 전체를 돌므로 같은 자료에서는 한 번만 셉니다.
let spouseHostsMemo=null;
function spouseHostsNow(){
 const key=[book.persons,book.relations,book.persons.length,book.relations.length,clanSurname().hanja,clanSurname().korean];
 if(!spouseHostsMemo||spouseHostsMemo.key.some((v,i)=>v!==key[i]))spouseHostsMemo={key,value:spouseHosts()};
 return spouseHostsMemo.value;
}
// 이 집안에서 태어난 사람(딸 등): 부모가 있고, 그 아버지가 이 집안 성씨입니다. 며느리의 친정아버지를 넣은 경우
// (점선 "혼인으로 들어온 분의 친가")는 아닙니다. 아니면 시조처럼 부모 기록이 없는 남자가 사위로 잘못 잡혔습니다.
// 족보 성씨를 모르면 예전처럼 부모가 있는 사람을 이 집안 사람으로 봅니다.
function clanChild(p){
 const ups=parentsOfPerson(p.id);if(!ups.length)return false;
 const {hanja,korean}=clanSurname();if(!hanja&&!korean)return true;
 const father=ups.find(u=>u.gender!=='여')||ups[0];
 return (!!hanja&&father.hanja_name?.[0]===hanja)||(!!korean&&father.korean_name?.[0]===korean);
}
// 며느리(혼인으로 들어온 여자)는 남편이 집안 남자이면 자녀를 둡니다. 딸·사위·남편 없는 여자는 두지 않습니다.
function childFather(p){if(!p)return null;if(lineFather(p))return p;if(p.gender==='여'&&!clanChild(p))return spousesOf(p.id).find(lineFather)||null;return null;}
function noChildSide(p){return !childFather(p);}
// 자녀를 잇지 못하는 까닭(2027-01-01 손님 문의: 딸·사위 칸에서 "아버지 쪽"이 누구인지 알 수 없음).
// 딸·사위 칸이면 외손을 잇지 않는다는 까닭을, 그 밖에는 전처럼 아버지 쪽을 말합니다. short는 흐린 칸 밑의 짧은 글.
function childBlockNote(p,short){
 const daughter=p&&p.gender==='여'&&clanChild(p);
 const sonInLaw=p&&p.gender!=='여'&&!lineFather(p)&&spousesOf(p.id).some(clanChild);
 if(daughter||sonInLaw)return short?'외손 연결 불가':`${daughter?'딸':'사위'}의 자녀(외손)는 연결 불가 · 자녀는 집안 남자 쪽에만 연결`;
 return short?'아버지 쪽에만 연결':'자녀는 아버지 쪽에만 연결 가능';
}
// 혼인으로 들어온 사람: 부모 기록 없이 이 집안 사람과 혼인한 며느리·사위.
// 가계도 그리는 함수 안에는 같은 이름의 목록(marriedIn)이 있어, 거기서는 이 이름으로 부릅니다.
const isMarriedIn=p=>marriedIn(p);
function marriedIn(p){
 if(!p||parentsOfPerson(p.id).length)return false;
 const mates=spousesOf(p.id);
 if(!mates.length)return false;
 return p.gender==='여'?mates.some(lineFather):!lineFather(p);
}
// 부모·배우자·자녀 추가를 막는 규칙 하나: 오른쪽 클릭 메뉴, 인물 편집 [가족 추가], 가계도 [+]가 모두 이것을 씁니다
// (2026-12-25 사장님: 메뉴에만 규칙이 있고 인물 편집에서는 아무나 추가되어 족보가 꼬임). 막는 까닭을 돌려주고, 되면 ''.
function relativeBlock(p,kind){
 // 흐린 칸 밑의 까닭은 짧게(2026-12-26 사장님: 부모 밑에 긴 글이 필요 없음).
 if(!p)return '';
 if((kind==='parent'||kind==='spouse')&&marriedIn(p))return '혼인으로 들어온 인물';
 if(kind==='parent'){const ups=parentsOfPerson(p.id);if(ups.some(u=>u.gender!=='여')&&ups.some(u=>u.gender==='여'))return '부모 모두 있음';}
 if(kind==='child'&&noChildSide(p))return childBlockNote(p,true);
 return '';
}
// 혼인 순서를 묻는 칸: 기준 인물에게 배우자가 있으면 그 사람의 순서, 없고 고른 사람에게 배우자가 있으면
// 고른 사람의 순서를 묻습니다(2026-12-25 사장님: 본처가 있는 남자에게도 본처·후처로 들어감).
function paintSpouseOrder(pickedId){
 const r=pendingRelative;if(!r)return;
 const picked=pickedId?book.persons.find(p=>p.id===pickedId):null;
 const host=r.kind!=='spouse'?null:spousesOf(r.anchor.id).length?r.anchor:picked&&spousesOf(picked.id).length?picked:null;
 if((host?.id??null)!==(r.orderHost??null)){r.order=null;$('#relativeOrder').value='';}
 r.orderHost=host?.id??null;
 $('#relativeOrderWrap').hidden=!host;
 if(!host)return;
 // 딸에게 남편을 더하면 본처·후처 대신 사위1·사위2로 묻습니다(2026-12-25 사장님).
 const son=host.gender!=='여',orderBox=$('#relativeOrder').options;
 orderBox[0].textContent=son?'선택 · 본처 또는 후처':'선택 · 첫째 남편 또는 둘째 남편';
 orderBox[1].textContent=son?'본처(첫째 부인)':'첫째 남편';
 orderBox[2].textContent=son?'후처(둘째 이후 부인)':'둘째 이후 남편';
}
function addRelative(kind,personId,pickFirst=false){
 const anchor=book.persons.find(p=>p.id===personId);
 if(!anchor)return;
 const blocked=relativeBlock(anchor,kind);
 if(blocked){hint(`${anchor.korean_name} — ${blocked}`);return;}
 if(kind==='sibling'&&!parentsOfPerson(anchor.id).length){
  message(`${anchor.korean_name} — 부모가 없어 형제자매를 이을 수 없음 · 부모를 먼저 등록`,'error');
  return;
 }
 editPerson();
 const mates=kind==='child'?spousesOf(anchor.id):[];
 // 부인이 둘 이상이면 본처·후처 중 어머니를 반드시 고르게 미리 고르지 않습니다(2026-12-25 사장님).
 pendingRelative={kind,anchor,mateId:mates.length>1?'pick':mates.length?mates[0].id:null,order:null};
 $('#personHeading').textContent=`${RELATIVE_LABELS[kind]} 등록`;
 $('#relativeBanner').hidden=false;
 $('#relativeMateWrap').hidden=mates.length<1;
 $('#relativeMate').onchange=event=>{pendingRelative.mateId=event.target.value?Number(event.target.value):null;};
 // 배우자가 이미 있으면 본처인지 후처인지 묻습니다(2026-12-25 사장님: 본처를 잘못 적어 나중에 넣는 일도 있음).
 paintSpouseOrder(null);
 $('#relativeOrder').onchange=event=>{pendingRelative.order=event.target.value||null;};
 // `기존 인물` 칸은 창을 열 때마다 비웁니다(2026-12-12 사장님: 앞서 다른 창에서 고른 20세대 사람이
 // 10세대 김을광의 자녀 후보로 남아 있었음 — 모르고 연결하면 엉뚱한 사람이 이어짐).
 relativePicker.set('');
 paintRelativeBanner();
 const form=$('#personForm');
 form.elements.generation.value=relativeGeneration(kind,anchor);
 if(kind!=='spouse')setPersonScriptField('bon_gwan',anchor.bon_gwan||book.bon_gwan||'');
 $('#relativePickMode').hidden=book.persons.length<2;
 // 이어지지 않은 사람 목록에서 왔으면 이을 사람이 이미 족보에 있으므로 "기존 인물에서 고르기"로 엽니다.
 setRelativeMode(pickFirst&&book.persons.length>=2);
}
// ── 인물 오른쪽 단추 메뉴(2026-12-25 사장님: 하다가 오른쪽 단추를 누르게 됨, 다른 사람도 그럴 것) ──
// 가계도 보기와 인물 목록의 인물 칸에서 오른쪽 단추(터치패드는 두 손가락 톡)로 엽니다. 족보 고르기 칸의
// 오른쪽 메뉴와 같은 모양입니다. 고른 일은 이미 있는 기능을 그대로 부릅니다: 편집 창, 칸 옆 [+], 이 분과 후손 인쇄,
// 편집 창의 [삭제]와 같은 확인. 웹 공유는 보기 전용이라 편집·추가·삭제를 빼고, 인쇄를 막은 공유는 인쇄도 뺍니다.
const personMenu=document.createElement('div');
personMenu.id='personMenu';personMenu.className='book-menu person-menu';personMenu.setAttribute('role','menu');personMenu.hidden=true;
document.body.append(personMenu);
let personMenuFor=null;
const shareView=()=>document.documentElement.classList.contains('share-mode');
function closePersonMenu(){personMenu.hidden=true;personMenuFor=null;}
function openPersonMenu(event,id){
 const p=book?.persons.find(x=>x.id===id);
 if(!p)return;
 event.preventDefault();
 personMenuFor=id;
 const share=shareView();
 const item=(act,label,off='')=>`<button type="button" role="menuitem" data-person-act="${act}"${off?` disabled title="${esc(off)}"`:''}>${esc(label)}</button>`;
 const items=[item('edit',share?'인물 보기':'인물 편집')];
 if(!share){
  // 혼인으로 들어온 며느리·사위는 이 집안의 부모·배우자·형제자매를 두지 않습니다. 며느리는 남편과 함께 자녀만 둡니다
  // (2026-12-25 사장님). 아버지·어머니가 다 이어졌으면 부모 추가를 흐리게 합니다.
  items.push('<hr>',item('parent','부모 추가',relativeBlock(p,'parent')),item('spouse','배우자 추가',relativeBlock(p,'spouse')),
   item('child','자녀 추가',relativeBlock(p,'child')));
   // 형제자매 추가는 넣지 않습니다(2026-12-25 사장님): 형제는 부모 아래 자녀로 들어가므로 아버지의 [자녀 추가]와 같습니다.
 }
 items.push('<hr>');
 // 둘 다 가계도 화면으로 옮겨 그 사람들만 보입니다(2026-12-25 사장님).
 items.push(item('desc','이 인물과 후손 보기'),item('focus','이 인물 중심 관계 인물 보기'));
 if(!share)items.push('<hr>',item('delete','삭제'));
 personMenu.innerHTML=items.join('');
 personMenu.hidden=false;
 personMenu.style.left=Math.max(8,Math.min(event.clientX,innerWidth-personMenu.offsetWidth-8))+'px';
 personMenu.style.top=Math.max(8,Math.min(event.clientY,innerHeight-personMenu.offsetHeight-8))+'px';
 personMenu.querySelector('button:not([disabled])')?.focus({preventScroll:true});
}
document.addEventListener('contextmenu',event=>{
 // 터치패드는 오른쪽 클릭 한 번에 0.01~0.03초 뒤 한 번 더 눌림이 붙어 와, 막 뜬 메뉴 위에 떨어져 메뉴가 바로
 // 닫혔음(2026-12-25 사장님 창 누름 기록). 메뉴 위의 오른쪽 클릭은 메뉴를 그대로 둡니다.
 if(event.target.closest?.('#personMenu')){event.preventDefault();return;}
 const card=event.target.closest?.('#view [data-tree-person], #view .person-card[data-person]');
 // 직접 드래그해 고른 글자 위, 글 적는 칸에서는 브라우저 메뉴(복사·붙여넣기)를 그대로 둡니다.
 // 찾기·이동이 칠한 이름 표시는 직접 고른 것이 아니므로 우리 메뉴를 띄웁니다.
 const sel=getSelection();
 const picked=sel&&!sel.isCollapsed&&String(sel).trim()&&sel.rangeCount&&sel.getRangeAt(0)!==searchHitMade&&[...sel.getRangeAt(0).getClientRects()].some(r=>event.clientX>=r.left-2&&event.clientX<=r.right+2&&event.clientY>=r.top-2&&event.clientY<=r.bottom+2);
 const typing=event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
 if(picked||typing){closePersonMenu();return;}
 if(!card){
  closePersonMenu();
  // 인물 칸을 살짝 비껴 누르면 뒤로·새로고침 같은 브라우저 메뉴가 떠 정작 인물 메뉴를 띄우기 어려웠음(2026-12-25 사장님).
  // 앱에서는 어디서도 띄우지 않고, 웹 공유는 인물 목록·가계도 칸 안에서만 막습니다.
  if(!shareView()||event.target.closest?.('#view'))event.preventDefault();
  return;
 }
 openPersonMenu(event,Number(card.dataset.treePerson||card.dataset.person));
});
document.addEventListener('mousedown',event=>{if(!personMenu.hidden&&!event.target.closest('#personMenu'))closePersonMenu();},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!personMenu.hidden){event.preventDefault();closePersonMenu();}},true);
addEventListener('blur',closePersonMenu);
addEventListener('resize',closePersonMenu);
document.addEventListener('scroll',closePersonMenu,true);
personMenu.addEventListener('keydown',event=>{
 if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
 event.preventDefault();
 const all=[...personMenu.querySelectorAll('button:not([disabled])')],at=all.indexOf(document.activeElement);
 all[(at+(event.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus();
});
personMenu.addEventListener('click',event=>{
 const button=event.target.closest('[data-person-act]');
 if(!button||button.disabled)return;
 const id=personMenuFor,act=button.dataset.personAct;
 closePersonMenu();
 personMenuAct({act,id});
});
const personMenuAct=run(async({act,id})=>{
 const p=book.persons.find(x=>x.id===id);
 if(!p)return;
 if(act==='focus'||act==='desc'){await showTreeFocus(id,act);return;}
 // 가계도에서 옮긴 칸을 저장하지 않았으면, 편집·추가·삭제 전에 지금처럼 먼저 묻습니다.
 if(pendingMoves().length)await settleMoves(pickName(p));
 if(act==='edit'){editPerson(id,true);return;}
 if(act==='delete'){
  if(!await ask(`${p.korean_name} — 연결된 관계와 첨부파일까지 모두 삭제되고,\n되돌릴 수 없음`,'삭제'))return;
  await api('/persons/'+id,'DELETE');
  if(treeFocus?.id===id)treeFocus=null;
  await refresh();message('삭제 완료');
  return;
 }
 // 가계도에서는 칸 옆 [+]를 누른 것과 같게 합니다(혼인으로 들어온 배우자 잇기 등 [+]만의 처리도 그대로).
 const plus=view==='tree'&&document.querySelector(`#view .tree-add[data-add="${act}"][data-person="${id}"]`);
 // 떨어진 사람의 오른쪽 [+]는 끌어서 잇는 점선이라 눌러도 창이 안 뜸 → 메뉴에서는 배우자 등록 창을 바로 엽니다.
 if(plus&&!plus.classList.contains('off')&&!looseSpouseAdd(plus)){moveGuardPass=true;try{plus.click();}finally{moveGuardPass=false;}return;}
 addRelative(act,id);
});
// ── 이 인물 중심으로 보기: 가계도에 그분 집안만 남깁니다 ──
// 그분, 위로 곧장 이어지는 조상과 그 배우자, 아래로 내려가는 후손과 그 배우자(descendantIds), 그분의 형제자매
// (그 배우자·자녀는 넣지 않음). 위 안내 줄의 [전체 보기]로 돌아갑니다. 족보를 바꾸면 풀립니다.
let treeFocus=null;
function treeFamilyIds(id){
 const ups=new Map(),mates=new Map();
 for(const r of book.relations){
  if(r.kind==='parent'){if(!ups.has(r.target_id))ups.set(r.target_id,[]);ups.get(r.target_id).push(r.source_id);}
  else if(r.kind==='spouse')for(const [a,b] of [[r.source_id,r.target_id],[r.target_id,r.source_id]]){if(!mates.has(a))mates.set(a,[]);mates.get(a).push(b);}
 }
 const all=descendantIds(id),queue=[id],seen=new Set([id]);
 while(queue.length){
  const at=queue.shift();
  for(const up of ups.get(at)||[])if(!seen.has(up)){seen.add(up);queue.push(up);all.add(up);for(const mate of mates.get(up)||[])all.add(mate);}
 }
 const parents=new Set(ups.get(id)||[]);
 for(const [kid,mine] of ups)if(kid!==id&&mine.some(up=>parents.has(up)))all.add(kid);
 return all;
}
function treeFocusIds(){
 if(!treeFocus||!book||treeFocus.book!==book.id||!book.persons.some(p=>p.id===treeFocus.id)){treeFocus=null;return null;}
 return treeFocus.kind==='desc'?descendantIds(treeFocus.id):treeFamilyIds(treeFocus.id);
}
function treeFocusName(){
 const p=book.persons.find(x=>x.id===treeFocus.id);
 return `${pickName(p)} ${treeFocus.kind==='desc'?'후손 보기':'관계 인물 보기'}`;
}
function treeShownPeople(){const ids=treeFocusIds();return ids?book.persons.filter(p=>ids.has(p.id)):book.persons;}
async function showTreeFocus(id,kind){
 if(view!=='tree'&&!await leaveEdits())return;
 treeFocus={book:book.id,id,kind};
 // 검색어가 남아 있으면 render()가 찾은 사람으로 가며 후손 보기를 풀고, [전체 가계도 보기] 줄 대신 검색 줄을 띄웠습니다.
 $('#search').value='';
 view='tree';
 await drawing(render);
 const p=book.persons.find(x=>x.id===id);
 if(p){markFound(p,'[data-tree-person]');treeNameDragMark(p);}
 treeFocusBarInView();
}
// 인물 목록을 내려 보다 옮기면 [전체 보기] 줄이 위에 붙은 도구 줄 밑에 숨으므로, 그 줄이 보이도록 화면만 올립니다.
function treeFocusBarInView(){
 for(let i=0;i<3&&!searchNotice.hidden;i++){
  const b=searchNotice.getBoundingClientRect();
  if(b.top<0){scrollBy(0,b.top-8);continue;}
  const hit=document.elementFromPoint(b.left+Math.min(40,b.width/2),b.top+b.height/2);
  if(!hit||searchNotice.contains(hit))return;
  let cover=hit;while(cover&&!['sticky','fixed'].includes(getComputedStyle(cover).position))cover=cover.parentElement;
  if(!cover)return;
  scrollBy(0,b.top-cover.getBoundingClientRect().bottom-8);
 }
}
function paintTreeFocus(){
 const ids=view==='tree'?treeFocusIds():null;
 if(!ids){if(!$('#search').value.trim())searchNotice.hidden=true;return;}
 const p=book.persons.find(x=>x.id===treeFocus.id);
 searchNotice.hidden=false;
 searchNotice.innerHTML=`<span><strong>${esc(pickName(p))}</strong> ${treeFocus.kind==='desc'?'후손 보기 · 본인·후손·배우자':'관계 인물 보기 · 조상·후손·형제자매'} <strong>${ids.size.toLocaleString('ko-KR')}명</strong> · 전체 ${book.persons.length.toLocaleString('ko-KR')}명 중</span> <button type="button" class="tree-focus-off" data-tree-focus-off>전체 가계도 보기</button>`;
 searchNotice.querySelector('[data-tree-focus-off]').onclick=async()=>{const was=treeFocus?.id;treeFocus=null;searchNotice.hidden=true;await drawing(render);const p=book.persons.find(x=>x.id===was);if(p){markFound(p,'[data-tree-person]');treeNameDragMark(p);}};
}
// The banner and both pickers name people, so they are written in the window's
// own script and repainted whenever its switch is thrown.
function paintRelativeBanner(){
 if(!pendingRelative)return;
 const {kind,anchor}=pendingRelative,name=p=>esc(bothNames(p,dialogScriptMode));
 $('#relativeText').innerHTML=kind==='sibling'
  ? `<strong>${name(anchor)}</strong>의 형제자매로 등록 · 부모 ${parentsOfPerson(anchor.id).map(name).join('·')}에 함께 연결`
  : `<strong>${name(anchor)}</strong>의 ${RELATIVE_LABELS[kind]}로 등록`;
 // Repainting must not quietly move either choice, so each is put back.
 const mate=$('#relativeMate');
 const host=kind==='parent'?pendingRelative.motherOf:anchor.id;
 const mates=kind==='child'||(kind==='parent'&&host)?spousesOf(host):[];
 const wives=mates.length>1?inMarriageOrder(book.relations.filter(r=>r.kind==='spouse'&&(r.source_id===host||r.target_id===host))).map(r=>r.source_id===host?r.target_id:r.source_id):[];
 $('#relativeMateWrap').firstChild.textContent=kind==='parent'?'어머니':'배우자 선택';
 mate.innerHTML=(mates.length>1?'<option value="pick" disabled>어머니 선택 · 본처 또는 후처</option>':'')
  +(wives.length?wives.map(id=>mates.find(m=>m.id===id)).filter(Boolean):mates).map(m=>`<option value="${m.id}">${name(m)}${wives.length?(wives.indexOf(m.id)?' (후처)':' (본처)'):''}</option>`).join('')
  // 부인이 둘 이상이면 어머니는 그 가운데 한 사람이므로 "없이"를 두지 않습니다(2026-12-25 사장님).
  +(mates.length>1?'':'<option value="">배우자 없이 (이 사람만)</option>');
 // 고른 값은 pendingRelative가 들고 있어, 다시 그려도 그대로 둡니다.
 mate.value=pendingRelative.mateId==null?'':String(pendingRelative.mateId);
 // 고른 사람은 그대로 두고 이름만 창의 표기로 다시 씁니다.
 relativePicker.refresh();
}
// 고를 사람은 그 관계에 맞는 세대(부모는 한 세대 위, 배우자는 같은 세대, 자녀는 한 세대 아래)를 앞에 둡니다.
// 칸에 글자를 칠 때마다 다시 따지지 않도록, 족보·기준 인물·고른 어머니가 같으면 앞의 목록을 씁니다.
let relativePoolKept=null;
function relativePool(){
 if(!pendingRelative||!book)return [];
 const k=relativePoolKept,r=pendingRelative;
 if(k&&k.persons===book.persons&&k.relations===book.relations&&k.kind===r.kind&&k.anchor===r.anchor.id&&k.mate===r.mateId)return k.list;
 const list=relativePoolMake();
 relativePoolKept={persons:book.persons,relations:book.relations,kind:r.kind,anchor:r.anchor.id,mate:r.mateId,list};
 return list;
}
// 같은 집안: 한글 성(이름 첫 글자)과 본관이 같은 사람. 본관이 비었으면 족보의 본관으로 봅니다.
function clanMan(p){
 // 집안 남자만: 배우자에서 떨어진 여자는 성이 같아도 오른쪽 [+]로 다시 잇습니다(2026-12-25 사장님).
 if(p.gender==='여')return false;
 const {hanja,korean}=clanSurname(),bon=String(p.bon_gwan||book.bon_gwan||'').trim();
 const sur=(!!hanja&&(p.hanja_name||'')[0]===hanja)||(!!korean&&(p.korean_name||'')[0]===korean);
 return sur&&(!book.bon_gwan||bon===String(book.bon_gwan).trim());
}
// 8촌 이내 혈족(민법 혼인 금지 범위): 공통 조상까지 올라간 칸 + 내려간 칸 ≤ 8. 같은 집안이라도 그보다 먼 사람은 배우자가 될 수 있습니다(2026-12-25 사장님).
function kinWithin(id,limit=8){
 const ups=new Map(),downs=new Map();
 for(const r of book.relations)if(r.kind==='parent'){
  if(!ups.has(r.target_id))ups.set(r.target_id,[]);ups.get(r.target_id).push(r.source_id);
  if(!downs.has(r.source_id))downs.set(r.source_id,[]);downs.get(r.source_id).push(r.target_id);
 }
 const upAt=new Map([[id,0]]),queue=[id];
 while(queue.length){const x=queue.shift(),d=upAt.get(x);if(d>=limit)continue;for(const u of ups.get(x)||[])if(!upAt.has(u)){upAt.set(u,d+1);queue.push(u);}}
 const best=new Map();
 for(const [top,d] of upAt){
  if(!(best.get(top)<=d))best.set(top,d);let row=[top];
  for(let step=d+1;step<=limit&&row.length;step++){const next=[];for(const x of row)for(const k of downs.get(x)||[])if(!(best.get(k)<=step)){best.set(k,step);next.push(k);}row=next;}
 }
 best.delete(id);return new Set(best.keys());
}
function relativePoolMake(){
 const {kind,anchor}=pendingRelative;
 const fitting={parent:anchor.generation-1,spouse:anchor.generation,child:anchor.generation+1,sibling:anchor.generation}[kind];
 let others=book.persons.filter(p=>p.id!==anchor.id);
 // 자녀·배우자로 고를 사람은 끊어져 있는 인물만: 부모가 없고 기준 인물(과 그 배우자)의 조상도 아닌 사람. 배우자는 배우자도 없어야 함
 // (2026-12-25 사장님: 이미 이어진 사람을 자녀·배우자로 다시 이을 수 없어야 함). 떨어진 가지의 맨 윗사람은 자손과 함께 이어집니다.
 if(kind==='child'||kind==='spouse'){
  const ups=new Map(),mates=new Map();
  for(const r of book.relations){
   if(r.kind==='spouse')for(const [x,y] of [[r.source_id,r.target_id],[r.target_id,r.source_id]]){if(!mates.has(x))mates.set(x,[]);mates.get(x).push(y);}
   else if(r.kind==='parent'){if(!ups.has(r.target_id))ups.set(r.target_id,[]);ups.get(r.target_id).push(r.source_id);}
  }
  const anchorMates=mates.get(anchor.id)||[];
  const above=new Set(),queue=[anchor.id,...anchorMates];
  while(queue.length){for(const up of ups.get(queue.shift())||[])if(!above.has(up)){above.add(up);queue.push(up);}}
  const byId=new Map(book.persons.map(p=>[p.id,p]));
  // 자손과 형제(같은 부모 아래): 배우자로 고르지 않습니다.
  const blood=new Set(),down=[anchor.id],kidsOf=new Map();
  for(const [kid,parents] of ups)for(const up of parents){if(!kidsOf.has(up))kidsOf.set(up,[]);kidsOf.get(up).push(kid);}
  while(down.length){for(const kid of kidsOf.get(down.shift())||[])if(!blood.has(kid)){blood.add(kid);down.push(kid);}}
  for(const up of ups.get(anchor.id)||[])for(const kid of kidsOf.get(up)||[])blood.add(kid);
  const kin=kind==='spouse'?kinWithin(anchor.id):new Set();
  others=others.filter(p=>{
   if(above.has(p.id)||anchorMates.includes(p.id))return false;
   // 단, 배우자에게만 이어진 자녀(예: '배우자 없이'로 아버지에게만 등록한 자녀)는 고를 수 있습니다: 어머니 쪽 선만 더 잇습니다
   // (2026-12-25 손님 메일: 처음 기본값 '배우자 없이'로 자녀를 많이 등록함).
   if(kind==='child'&&ups.has(p.id)&&!ups.get(p.id).every(up=>anchorMates.includes(up)))return false;
   const mine=mates.get(p.id)||[];
   // 배우자: 성별이 다르면 됩니다. 이미 배우자가 있어도 그 사람의 본처·후처(사위1·사위2)로 들어갑니다(2026-12-25 사장님).
   // 자기 조상(위에서 뺌)·자손·형제와 이미 배우자인 사람은 뺍니다.
   // 여자에게는 남자만, 남자에게는 여자만 보입니다. 성별 미상은 빼고, 기준 인물이 미상이면 남녀 모두.
   if(kind==='spouse'){
    if(!(anchor.gender==='여'?p.gender==='남':anchor.gender==='남'?p.gender==='여':p.gender!=='미상')||blood.has(p.id))return false;
    // 같은 집안이라도 8촌 밖이면 됩니다. 8촌 이내 혈족(삼촌·조카, 사촌 등)만 뺍니다(2026-12-25 사장님).
    if(kin.has(p.id))return false;
    // 여자는 남편이 없을 때만. 남자는 부인이 있어도 되지만(본처·후처), 이 집안 딸의 남편(사위)은 뺍니다.
    return p.gender==='여'?!mine.length:!mine.some(m=>byId.get(m)&&clanChild(byId.get(m)));
   }
   // 자녀: 부모와 끊어진 사람. 부인·자녀가 있는 떨어진 가지의 맨 윗사람도 나옵니다(2026-12-25 사장님: 부모와 끊은 김지훈이
   // 안 나옴). 그 배우자 쪽이 이어진 집안 사람이면(며느리·사위로 들어온 사람) 빼고, 부부가 함께 떨어져 있으면 남편만 둡니다.
   if(!mine.length)return true;
   if(mine.some(m=>ups.has(m)))return false;
   return p.gender!=='여'||mine.every(m=>byId.get(m)?.gender==='여');
  });
 }
 // 연결할 때와 같은 검사(relativePlan)를 목록에도 돌려, 골라도 막히는 사람은 처음부터 보이지 않게 합니다
 // (2026-12-25 사장님: 고르고 나서야 오류가 나면 안 됨). 아주 큰 족보는 시간이 걸리므로 연결할 때만 검사합니다.
 if(others.length*Math.max(1,book.relations.length)<4e7){
  const me=book.persons.find(p=>p.id===anchor.id)||anchor,mateId=kind==='parent'?'any':pendingRelative.mateId==='pick'?null:pendingRelative.mateId;
  others=others.filter(p=>{try{relativePlan(kind,me,p,mateId);return true;}catch{return false;}});
 }
 return [...others.filter(p=>p.generation===fitting),...others.filter(p=>p.generation!==fitting)];
}
const relativePicker=makePersonPicker($('#relativePickWrap .person-picker'),{pool:relativePool,mode:()=>dialogScriptMode,onPick:p=>{dialogError();paintSpouseOrder(p.id);paintParentMother(p);}});
// 부모 추가에서 아버지를 골랐는데 부인이 여럿이면 어머니 칸을 열어 본처·후처 중 고르게 합니다(2026-12-25 사장님: 김지훈에 김문수가 안 나옴).
function paintParentMother(p){
 const r=pendingRelative;if(!r||r.kind!=='parent')return;
 const wives=p&&p.gender!=='여'?spousesOf(p.id):[];
 const known=parentsOfPerson(r.anchor.id).some(x=>wives.some(w=>w.id===x.id));
 const ask=wives.length>1&&!known;
 r.motherOf=ask?p.id:null;r.mateId=ask?'pick':null;
 $('#relativeMateWrap').hidden=!ask;
 paintRelativeBanner();
}
// 기존 인물을 고르는 동안 [저장]은 고른 사람으로 잇습니다. 숨은 새 인물 칸의 필수 검사에 걸리지 않게 보내기 전에 가로챕니다.
$('#savePerson').addEventListener('click',event=>{if($('#relativePickWrap').hidden)return;event.preventDefault();$('#relativeLink').onclick();});
// Registering someone new and picking someone already recorded are both offered
// at once; a single toggle kept whichever one it was not showing out of sight.
function setRelativeMode(pick){
 $('#relativePickWrap').hidden=!pick;
 // [이 인물로 연결] 단추는 두지 않고 아래 [저장]으로 잇습니다(2026-12-25 사장님: 단추는 저장·취소만).
 $('#relativeLink').hidden=true;
 $('#personForm').querySelector('.form-grid').hidden=pick;
 $('#personNoteField').hidden=pick;
 $('#attachments').hidden=pick;
 $('#savePerson').hidden=false;
 $('#relativeNew').setAttribute('aria-pressed',String(!pick));
 $('#relativePickMode').setAttribute('aria-pressed',String(pick));
 paintSpouseOrder(pick?Number($('#relativePick').value)||null:null);
 if(pendingRelative?.kind==='parent')paintParentMother(pick?book.persons.find(p=>p.id===Number($('#relativePick').value))||null:null);
}
$('#relativeNew').onclick=()=>setRelativeMode(false);
$('#relativePickMode').onclick=()=>setRelativeMode(true);
// 가족 추가·관계 추가·부모 잇기로 이을 때도 점선 옮기기와 같은 족보 규칙을 따릅니다(2026-12-24 사장님).
// 자녀는 아버지(집안 남자) 쪽에만, 며느리를 고르면 그 남편과 함께. 세대는 관계가 정합니다:
// 자녀·형제는 아버지 + 1, 혼인으로 들어온 사람은 배우자와 같은 세대. 맞지 않으면 그 사람과 자손·배우자를 함께 옮깁니다.
function relativePlan(kind,me,other,mateId){
 const name=p=>p.korean_name||'';
 const no=text=>{throw new Error(text);};
 const has=(p,list)=>list.some(x=>x.id===p.id);
 const parentsOf=p=>p.id>0?parentsOfPerson(p.id):[];
 const edges=[],spouse=[];let align=null;
 if(kind==='child'||kind==='sibling'){
  let father,mother=null;
  if(kind==='child'){
   father=childFather(me)||no(`${name(me)} — ${childBlockNote(me)}`);
   mother=me.gender==='여'?me:(mateId?book.persons.find(p=>p.id===mateId)||null:null);
  }else{
   const ps=parentsOf(me);father=ps.find(lineFather)||no(`${name(me)} — 아버지가 없어 형제자매를 이을 수 없음`);mother=ps.find(p=>p.id!==father.id)||null;
  }
  if(parentsOf(other).some(p=>p.id!==father.id&&p.id!==mother?.id))no(`${name(other)} — 이미 다른 부모가 있어 이을 수 없음`);
  edges.push([father,other]);if(mother)edges.push([mother,other]);
  align=[other,father.generation+1];
 }else if(kind==='parent'){
  const was=parentsOf(me),oldFather=was.find(lineFather);
  let father,mother=null;
  if(other.gender==='여'){
   if(other.id>0&&childFather(other)){father=childFather(other);mother=other;}
   else if(!parentsOf(other).length&&oldFather){father=oldFather;mother=other;if(other.id<0||!has(other,spousesOf(father.id)))spouse.push([father,other]);}
   else if(other.id>0&&parentsOf(other).length)no(`${name(other)} — ${childBlockNote(other)}`);
   else no(`${name(other)} — 아버지를 먼저 등록해야 이을 수 있음`);
  }else{
   if(other.id>0&&!lineFather(other))no(`${name(other)} — ${childBlockNote(other)}`);
   father=other;
   // 아버지만 고르면 어머니도 함께: 부인이 한 사람이면 그 사람, 여럿이면 가계도에서 어머니를 고르게 합니다.
   const wives=other.id>0?spousesOf(other.id):[];
   // 부인이 여럿이면 창의 어머니 칸에서 고른 사람(0이면 어머니 없이). 목록을 만들 때('any')는 묻지 않습니다(2026-12-25 사장님).
   const chosen=typeof mateId==='number'&&mateId>0?wives.find(w=>w.id===mateId)||null:null;
   if(wives.length>1&&!was.some(p=>has(p,wives))&&mateId!=='any'&&mateId!==0&&!chosen)no(`${name(other)} — 부인이 여럿이라 어머니를 먼저 선택`);
   mother=was.find(p=>has(p,wives))||chosen||(mateId===0?null:wives.length>1?null:wives[0]||null);
  }
  if(oldFather&&oldFather.id!==father.id)no(`${name(me)} — 아버지(${name(oldFather)})가 이미 있어 이을 수 없음`);
  if(other.id>0&&has(father,pickMoving(me)))no(`${name(father)} — 자손이라 부모로 고를 수 없음`);
  if(!was.some(p=>p.id===father.id))edges.push([father,me]);
  if(mother&&!was.some(p=>p.id===mother.id))edges.push([mother,me]);
  if(was.length&&me.generation!==father.generation+1)no(`${name(me)} — 아버지가 ${father.generation}세대라 세대가 맞지 않음`);
  align=[me,father.generation+1];
 }else if(kind==='spouse'){
  // 같은 성별(남·남, 여·여)은 배우자로 잇지 않습니다(2026-12-24 사장님).
  if(sameSex(me,other))no(`${name(other)} — 같은 성별이라 배우자로 고를 수 없음`);
  else if(!parentsOf(other).length)align=[other,me.generation];
  else if(!parentsOf(me).length)align=[me,other.generation];
  else if(me.generation!==other.generation)no(`${name(other)} — 세대가 달라 배우자로 이을 수 없음 (${name(me)} ${me.generation}세대, ${name(other)} ${other.generation}세대)`);
  else align=null;
  spouse.push([me,other]);
 }
 return {edges,spouse,align};
}
// 골라야 할 것을 고르지 않고 [저장]하면 창을 닫지 않고, 있던 확인 창으로 알린 뒤 그 칸으로 돌아갑니다(2026-12-25 사장님:
// 선택하지 않고 넘어가면 안 됨, 확인 창으로 안내).
async function needChoice(text,field){await tell(text+' · 저장 안 됨');field?.focus();}
async function relativeChoicesOk(){
 const r=pendingRelative;
 if(!r)return true;
 if((r.kind==='child'||r.kind==='parent')&&r.mateId==='pick'){await needChoice('본처·후처 중 어머니를 아직 고르지 않음',$('#relativeMate'));return false;}
 if(r.kind==='spouse'&&!$('#relativeOrderWrap').hidden&&!r.order){const host=book.persons.find(p=>p.id===r.orderHost)||r.anchor;await needChoice(host.gender==='여'?'첫째·둘째 남편을 아직 고르지 않음':'본처·후처를 아직 고르지 않음',$('#relativeOrder'));return false;}
 return true;
}
// 새 배우자의 혼인 순서: 본처면 새 사람이 1, 있던 배우자는 한 자리씩 뒤로. 후처면 있던 배우자 다음(가계도 점선 옮기기와 같음).
async function placeNewSpouse(hostId,madeId,at){
 const links=inMarriageOrder(book.relations.filter(r=>r.kind==='spouse'&&r.id!==madeId&&(r.source_id===hostId||r.target_id===hostId)));
 if(!links.length)return;
 if(at==='first'){await api('/relations/'+madeId,'PUT',{marriage_order:1});for(const [i,r] of links.entries())await api('/relations/'+r.id,'PUT',{marriage_order:i+2});}
 // 후처는 있던 배우자 가운데 가장 뒤 순서 다음. 있던 분이 이미 2(후처)로 적혀 있어도 겹치지 않게 합니다(2026-12-25 저장 시험).
 else{let last=0;for(const [i,r] of links.entries()){const rank=Math.max(r.marriage_order||i+1,last+1);if(rank!==r.marriage_order)await api('/relations/'+r.id,'PUT',{marriage_order:rank});last=rank;}await api('/relations/'+madeId,'PUT',{marriage_order:last+1});}
}
async function linkRelative(otherId){
 const {kind,anchor,mateId}=pendingRelative;
 if(!book.persons.some(p=>p.id===otherId))await refresh();
 const me=book.persons.find(p=>p.id===anchor.id)||anchor,other=book.persons.find(p=>p.id===otherId);
 if(!other)throw new Error('인물 없음');
 const {edges,spouse,align}=relativePlan(kind,me,other,mateId);
 // 세대를 먼저 맞춥니다(서버는 자녀가 부모보다 윗세대이면 받지 않습니다). 잇다가 막히면 되돌립니다.
 const [who,to]=align||[null,0],by=who?to-who.generation:0,group=by?pickMoving(who):[];
 if(group.some(p=>p.generation+by<1||p.generation+by>200))throw new Error('세대는 1~200까지만 가능');
 const regen=async back=>{for(const p of group)await api('/persons/'+p.id,'PUT',personPayload(p,{generation:p.generation+(back?0:by)}));};
 const made=[];
 try{
  if(by)await regen(false);
  for(const [a,b] of spouse)made.push((await api('/relations','POST',{source_id:a.id,target_id:b.id,kind:'spouse'})).id);
  if(kind==='spouse'&&pendingRelative.order&&made.length)await placeNewSpouse(pendingRelative.orderHost??me.id,made[0],pendingRelative.order);
  for(const [a,b] of edges){
   try{made.push((await api('/relations','POST',{source_id:a.id,target_id:b.id,kind:'parent'})).id);}
   catch(err){if(!/이미 등록된 관계/.test(err.message))throw err;}
  }
 }catch(err){
  for(const id of made)await api('/relations/'+id,'DELETE').catch(()=>{});
  if(by)await regen(true).catch(()=>{});
  throw err;
 }
}
$('#relativeLink').onclick=async()=>{
 dialogError();
 const otherId=Number($('#relativePick').value);
 if(!otherId){await needChoice('연결할 인물을 아직 고르지 않음',relativePicker.input);return;}
 if(!await relativeChoicesOk())return;
 const {kind,anchor}=pendingRelative;
 // 기존 인물에서 고른 사람만 목록 규칙으로 다시 봅니다(새로 등록한 사람은 성별 미상이어도 됨).
 if((kind==='child'||kind==='spouse')&&!relativePool().some(p=>p.id===otherId)){await needChoice('목록에 없는 인물 · 목록에서 다시 선택',relativePicker.input);return;}
 try{
  await busy($('#savePerson'),'저장 중…',()=>linkRelative(otherId));
  $('#personDialog').close();
  const also=await settleMarriage(kind,anchor.id,otherId);
  await refresh();
  hint(relativeDoneText(kind,anchor.id,otherId)+also);
 }catch(err){dialogError(err.message);}
};
// 관계 추가 뒤 안내: 누가 누구의 무엇으로 들어갔는지(2026-12-25 사장님: "가족 관계 추가 완료"만으로는 알 수 없음).
// 받침 따라 조사: 김지민이/김태호가, 김지민과/김태호와, 아버지로/남편으로. 한자 이름으로 보여도 한글 이름의 받침으로 고릅니다.
function hasBatchim(text){const c=String(text||'').trim().slice(-1).charCodeAt(0);return c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28!==0;}
const iga=p=>pickName(p)+(hasBatchim(p.korean_name||pickName(p))?'이':'가');
const wagwa=p=>pickName(p)+(hasBatchim(p.korean_name||pickName(p))?'과':'와');
const roParticle=word=>{const c=word.slice(-1).charCodeAt(0),j=(c-0xAC00)%28;return word+(c>=0xAC00&&c<=0xD7A3&&j!==0&&j!==8?'으로':'로');};
const parentsSorted=p=>parentsOfPerson(p.id).slice().sort((a,b)=>(a.gender==='남'?0:1)-(b.gender==='남'?0:1));
function relativeDoneText(kind,anchorId,otherId){
 const byId=id=>book.persons.find(p=>p.id===id),me=byId(anchorId),other=byId(otherId);
 if(!me||!other)return '가족 관계가 추가되었습니다';
 const nm=pickName,both=list=>list.map(nm).join('·');
 const done=role=>`${iga(other)} ${nm(me)}의 ${roParticle(role)} 추가되었습니다`;
 if(kind==='parent'){
  const role=other.gender==='여'?'어머니':other.gender==='남'?'아버지':'부모';
  const mate=parentsSorted(me).find(p=>p.id!==other.id);
  return done(role)+(mate?` (${other.gender==='여'?'아버지':'어머니'} ${nm(mate)})`:'');
 }
 if(kind==='child'){const ps=parentsSorted(other);return `${iga(other)} ${both(ps.length?ps:[me])}의 자녀로 추가되었습니다`;}
 if(kind==='sibling'){const ps=parentsSorted(other);return done('형제')+(ps.length?` (부모 ${both(ps)})`:'');}
 if(kind==='spouse'){
  const order=inMarriageOrder(book.relations.filter(r=>r.kind==='spouse'&&(r.source_id===me.id||r.target_id===me.id)));
  const at=order.findIndex(r=>r.source_id===other.id||r.target_id===other.id);
  if(order.length<2||at<0)return done('배우자');
  return done(other.gender==='여'?(at?'후처':'본처'):`${['첫째','둘째','셋째','넷째','다섯째'][at]||at+1+'번째'} 남편`);
 }
 return '가족 관계가 추가되었습니다';
}
// 관계를 끊은 뒤 안내(끊기 전 기록으로 만듦): "김지영이 부모 김영조·밀양박씨에게서 끊어졌습니다",
// "김지민이 배우자 김지훈에게서 끊어졌습니다"(2026-12-25 사장님: 간단하게 부모 누가 정도로).
function cutDoneText(links,subject){
 const byId=id=>book.persons.find(p=>p.id===id),lines=[],kids=new Map();
 for(const r of links){
  if(r.kind==='spouse'){let a=byId(r.source_id),b=byId(r.target_id);if(subject&&b?.id===subject)[a,b]=[b,a];if(a&&b)lines.push(`${iga(a)} 배우자 ${pickName(b)}에게서 끊어졌습니다`);}
  else if(r.kind==='parent'){if(!kids.has(r.target_id))kids.set(r.target_id,[]);kids.get(r.target_id).push(r.source_id);}
 }
 for(const [kid,ups] of kids){const k=byId(kid),ps=ups.map(byId).filter(Boolean).sort((a,b)=>(a.gender==='남'?0:1)-(b.gender==='남'?0:1));
  if(k)lines.push(`${iga(k)} ${ps.length>1?'부모':ps[0]?.gender==='여'?'어머니':'아버지'} ${ps.map(pickName).join('·')}에게서 끊어졌습니다`);}
 // 한 줄만: 배우자를 끊었으면 그 한 줄(자녀의 어머니 기록이 함께 빠진 것은 적지 않음), 아니면 첫 줄
 // (2026-12-25 사장님: 세 줄이 나옴, 하나만 나오면 됨).
 return lines[0]||'관계가 끊어졌습니다';
}
function editPerson(id,toFamily=false){
 const f=$('#personForm');
 f.reset();dialogError();
 pendingRelative=null;
 $('#relativeBanner').hidden=true;
 setRelativeMode(false);
 f.elements.id.value=id||'';
 const p=book.persons.find(p=>p.id===id);
 if(!p)f.elements.bon_gwan.value=book.bon_gwan||'';
 if(p)Object.entries(p).forEach(([k,v])=>{if(f.elements.namedItem(k))f.elements.namedItem(k).value=v;});
 $('#personHeading').textContent=p?'인물 수정':'인물 등록';
 $('#deletePerson').hidden=!p;
 $('#addFamily').hidden=!p;
 $('#fileInput').value='';
 pendingFile=null;
 paintPersonFiles(p?id:null);
 familyCuts=new Set();familyCutGroups=new Map();familyAdds=new Map();familyOrder=new Map();
 paintPersonFamily(p?id:null);
 setPersonScriptFields(p||{bon_gwan:book.bon_gwan||'',note:''});
 paintDateBoxes(f);
 paintNoteReading();
 // The relation window reopens this one in place, so it may already be up.
 if(!$('#personDialog').open)$('#personDialog').showModal();
 personSnapshot=personState();
 // 가계도 오른쪽 클릭 메뉴 [인물 편집]으로 열면 창 안 스크롤을 맨 아래(가족 칸)까지 내려 보입니다. 이름 칸에 커서를 두어도 위로 올라가지 않게 합니다(2026-12-25 사장님).
 setTimeout(()=>{
  f.elements.korean_name.focus({preventScroll:!!(p&&toFamily)});
  const down=!!(p&&toFamily);
  for(let el=$('#personFamily').parentElement;el&&el!==document.body;el=el.parentElement)if(el.scrollHeight>el.clientHeight+1)el.scrollTop=down?el.scrollHeight:0;
 },0);
}
// 인물 창의 가족 칸: 부모·배우자·자녀를 보이고, 이름을 누르면 그 사람 창으로, ×를 누르면 관계를 지우고,
// [가계도 위치로 이동](12-25 [가계도에서 보기]에서 이름 바꿈)은 가계도에서 그 사람을 가운데에 둡니다(2026-12-24 사장님, 손님 요청 ⑥).
// 지우기와 이동 확인은 창을 하나 더 띄우지 않고 이 칸 안에서 묻습니다. 맨 아래 가족 관계 칸은 그대로입니다.
// 부모 한 사람과 자녀의 관계를 지우면, 그 부모의 배우자이면서 같은 자녀의 부모인 사람과의 관계도 함께 지웁니다.
// 가계도는 부모 한 사람만 이어져도 부부 사이에 자녀를 그리므로, 한쪽만 끊으면 화면에서 떨어지지 않습니다(2026-12-24 사장님).
function parentLinksWith(r){
 if(!r||r.kind!=='parent')return r?[r]:[];
 const mates=new Set(book.relations.filter(x=>x.kind==='spouse'&&(x.source_id===r.source_id||x.target_id===r.source_id))
  .map(x=>x.source_id===r.source_id?x.target_id:x.source_id));
 return [r,...book.relations.filter(x=>x!==r&&x.kind==='parent'&&x.target_id===r.target_id&&mates.has(x.source_id))];
}
function parentLinksText(links){
 const name=id=>book.persons.find(p=>p.id===id)?.korean_name||'';
 return links.map(x=>name(x.source_id)).join('·')+' → '+name(links[0].target_id);
}
// 배우자 자리에서 떨어진 사람(혼인으로 들어온 쪽)을 기억합니다. 그 사람은 오른쪽(배우자) [+]로만 다시 잇습니다(2026-12-24 사장님).
// 표시는 족보 DB의 관계 기록(relation_log)에 남깁니다. 다른 PC, 브라우저를 지운 뒤에도 같게 보입니다(2026-12-26 사장님).
function spouseOut(){return new Set(book?.spouse_out||[]);}
async function markSpouseOut(id,on,reason,other){
 if(!book||spouseOut().has(id)===on)return;
 const r=await api('/persons/'+id+'/spouse-out','POST',{on,reason,other_id:other??null});
 book.spouse_out=r.spouse_out;
}
// 전에 이 브라우저에만 적어 두던 표시는 처음 열 때 한 번 DB 기록으로 옮기고 지웁니다. 지금 배우자가 있는 사람은 옮기지 않습니다.
async function moveOldSpouseOut(){
 const key='jocbo.spouseOut.'+book.id;let ids=[];
 try{ids=JSON.parse(localStorage.getItem(key)||'[]');}catch{}
 if(!Array.isArray(ids)||!ids.length){try{localStorage.removeItem(key);}catch{}return;}
 const here=new Set(book.persons.map(p=>p.id)),married=new Set(book.relations.filter(r=>r.kind==='spouse').flatMap(r=>[r.source_id,r.target_id]));
 for(const id of ids)if(here.has(id)&&!married.has(id))await markSpouseOut(id,true,'migrate');
 try{localStorage.removeItem(key);}catch{}
}
async function deleteRelationLinks(links){
 // 끊기 전의 부부 판단(가계도의 配·壻): 둘 다 부모가 없을 때 여자 쪽을 떨어진 사람으로 적던 것을 이것으로 정합니다.
 const {hostOf}=spouseHosts();
 for(const x of links){
  await api('/relations/'+x.id,'DELETE');
  if(x.kind==='parent'){await markSpouseOut(x.target_id,false,'parent_cut',x.source_id);continue;}
  const a=book.persons.find(p=>p.id===x.source_id),b=book.persons.find(p=>p.id===x.target_id);if(!a||!b)continue;
  const aIn=!parentsOfPerson(a.id).length,bIn=!parentsOfPerson(b.id).length;
  const out=(aIn&&!bIn)?a:(bIn&&!aIn)?b:hostOf.get(a.id)===b.id?a:hostOf.get(b.id)===a.id?b:(a.gender==='여'&&b.gender!=='여'?a:b);
  await markSpouseOut(out.id,true,'spouse_cut',out===a?b.id:a.id);
 }
}
// × 는 묻지 않고 그 칸에 줄만 긋고, 아래 [저장]을 누를 때 관계를 끊습니다. [취소]면 그대로입니다(2026-12-24 사장님).
let familyCuts=new Set(),familyCutGroups=new Map(),familyAdds=new Map(),familyOrder=new Map();
function familyCutText(){
 const name=id=>book.persons.find(p=>p.id===id)?.korean_name||'';
 return book.relations.filter(r=>familyCuts.has(r.id)).map(r=>r.kind==='spouse'?`${name(r.source_id)}·${name(r.target_id)} 배우자`:`${name(r.source_id)} → ${name(r.target_id)}`).join(', ');
}
function paintPersonFamily(id){
 const box=$('#personFamily');
 const person=id&&book.persons.find(p=>p.id===id);
 box.hidden=!person;
 if(!person){box.innerHTML='';return;}
 const byId=new Map(book.persons.map(p=>[p.id,p]));
 const order=siblingCompare();
 const parents=[],spouses=[],children=[];
 for(const r of book.relations){
  if(r.kind==='parent'&&r.target_id===id&&byId.has(r.source_id))parents.push([byId.get(r.source_id),r]);
  else if(r.kind==='parent'&&r.source_id===id&&byId.has(r.target_id))children.push([byId.get(r.target_id),r]);
  else if(r.kind==='spouse'&&(r.source_id===id||r.target_id===id)){const other=byId.get(r.source_id===id?r.target_id:r.source_id);if(other)spouses.push([other,r]);}
 }
 // 부모 한 분에게만 이어진 자녀도, 그 부모의 배우자가 한 분뿐이면 가계도처럼 부부의 자녀로 보입니다(2026-12-26 사장님:
 // 아버지 창에는 자녀 5명, 어머니 창에는 1명). 자료는 그대로 두고 보이기만 하므로 이 줄에는 ×가 없습니다.
 const onlyMate=pid=>{const m=spousesOf(pid);return m.length===1&&spousesOf(m[0].id).length===1?m[0]:null;};
 const mate=onlyMate(id);
 if(mate)for(const r of book.relations)if(r.kind==='parent'&&r.source_id===mate.id&&byId.has(r.target_id)&&parentsOfPerson(r.target_id).length===1
  &&!children.some(([c])=>c.id===r.target_id))children.push([byId.get(r.target_id),null]);
 if(parents.length===1){const other=onlyMate(parents[0][0].id);if(other&&other.id!==id)parents.push([other,null]);}
 parents.sort((x,y)=>(x[0].gender==='남'?0:1)-(y[0].gender==='남'?0:1));
 spouses.sort((x,y)=>(x[1].marriage_order||1)-(y[1].marriage_order||1));
 children.sort((x,y)=>order(x[0],y[0]));
 const chip=([p,r])=>{const {primary,other}=displayName(p,dialogScriptMode);
  const cut=!!r&&familyCuts.has(r.id);
  const name=`<button type="button" class="family-name" data-family-open="${p.id}">${esc(primary)}${other&&other!==primary?` <small>${esc(other)}</small>`:''}</button>`;
  if(!r)return `<span class="family-chip">${name}</span>`;
  return `<span class="family-chip${cut?' cut':''}">${name}<button type="button" class="family-cut" data-family-cut="${r.id}" aria-label="${esc(p.korean_name)} ${cut?'초기화':'관계 삭제'}" title="${cut?'초기화':'관계 삭제 · [저장] 시 반영'}">${cut?'↺':'×'}</button></span>`;};
 const row=(label,list)=>list.length?`<div class="family-row"><span class="family-label">${label}</span><div class="family-chips">${list.map(chip).join('')}</div></div>`:'';
 // 배우자가 둘 이상이면 자녀를 어머니(아버지)별로 나눠 보입니다: 본처 ○○○, 후처 ○○○, 미상(2026-12-26 사장님).
 // 족보 원본이 配별로 적는 것과 맞추고, 어머니 줄이 빠진 자녀가 눈에 띄게 합니다.
 let childRows=row('자녀',children);
 if(spouses.length>=2&&children.length){
  const ranked=inMarriageOrder(spouses.map(([,r])=>r)).map(link=>spouses.find(([,r])=>r===link)[0]);
  const NTH=['첫째','둘째','셋째','넷째','다섯째','여섯째'];
  const role=(mate,at)=>mate.gender==='여'?(at?'후처':'본처'):`${NTH[at]||at+1+'번째'} 남편`;
  const groups=ranked.map((mate,at)=>({head:`${role(mate,at)} ${displayName(mate,dialogScriptMode).primary}`,list:[]}));
  const unknown={head:person.gender==='여'?'아버지 미상':'어머니 미상',list:[]};
  for(const item of children){
   const at=ranked.findIndex(mate=>parentsOfPerson(item[0].id).some(p=>p.id===mate.id));
   (at<0?unknown:groups[at]).list.push(item);
  }
  childRows=[...groups,unknown].filter(g=>g.list.length).map(g=>`<div class="family-row"><span class="family-label">자녀</span><div class="family-chips"><span class="family-of">${esc(g.head)}</span>${g.list.map(chip).join('')}</div></div>`).join('');
 }
 const rows=row('부모',parents)+row('배우자',spouses)+childRows;
 box.innerHTML=`<div class="family-head"><span>가족</span><span class="family-head-actions"><button type="button" class="secondary" data-family-tree>가계도 위치로 이동</button></span></div>`
  +(rows?'<div class="family-warn"><p><svg viewBox="0 0 26 23" aria-hidden="true"><path d="M13 1.5 25 21.5H1z" fill="#ffc107" stroke="#e0a000" stroke-width="1" stroke-linejoin="round"/><rect x="11.7" y="7.5" width="2.6" height="8" rx="1" fill="#5a4300"/><circle cx="13" cy="18.3" r="1.4" fill="#5a4300"/></svg>[×]는 가족 관계를 다시 잇거나 수정하실 때에만 사용하시기 바랍니다.</p>'
   +'<p>※ 끊어진 인물은 [인물 목록] → 보기 [관계선 없는 인물]에서 확인하실 수 있습니다.</p></div>'+rows
   :'<p class="family-none">등록된 가족 없음 · 아래 [+ 가족 추가]로 등록</p>')
  +'<div class="family-ask" role="alert" hidden><p></p><button type="button" class="danger" data-family-yes></button><button type="button" class="secondary" data-family-no>취소</button></div>';
 const askBox=box.querySelector('.family-ask');
 // 칸 안에서 한 번 더 묻습니다. 고르면 그 일을 하고, 취소하면 물음만 닫습니다.
 const confirmHere=(text,yes,act)=>{
  askBox.querySelector('p').textContent=text;
  askBox.querySelectorAll('[data-family-also]').forEach(x=>x.remove());
  const ok=askBox.querySelector('[data-family-yes]');ok.textContent=yes;ok.className='';ok.hidden=false;
  askBox.hidden=false;
  ok.onclick=run(async()=>{askBox.hidden=true;await act();});
  askBox.querySelector('[data-family-no]').onclick=()=>{askBox.hidden=true;};
  setTimeout(()=>{askBox.scrollIntoView({block:'nearest'});askBox.querySelector('[data-family-no]').focus({preventScroll:true});},0);
 };
 const unsaved=()=>personState()!==personSnapshot;
 const leave=(text,act)=>unsaved()?confirmHere('저장하지 않은 내용 있음 · [확인]을 누르면 저장하지 않고 이동','확인',act):run(act)();
 box.querySelectorAll('[data-family-open]').forEach(button=>button.onclick=()=>{
  const other=byId.get(Number(button.dataset.familyOpen));
  leave(other.korean_name+' 인물 창으로 이동',async()=>editPerson(other.id));
 });
 box.querySelectorAll('[data-family-cut]').forEach(button=>button.onclick=()=>{
  const r=book.relations.find(x=>x.id===Number(button.dataset.familyCut));if(!r)return;
  if(familyCuts.has(r.id)){for(const x of familyCutGroups.get(r.id)||parentLinksWith(r))familyCuts.delete(x.id);familyCutGroups.delete(r.id);familyAdds.delete(r.id);familyOrder.delete(r.id);paintPersonFamily(id);return;}
  const take=links=>{for(const x of links)familyCuts.add(x.id);familyCutGroups.set(r.id,links);paintPersonFamily(id);};
  if(r.kind!=='spouse')return take(parentLinksWith(r));
  // 배우자를 빼면 자녀는 늘 아버지(집안 남자) 쪽에 남고, 어머니만 바뀝니다. 남편에게 다른 부인이 있으면
  // 어느 부인(본처·후처)의 자녀로 둘지 이 칸 안에서 묻습니다(2026-12-24 사장님). 여자 쪽에 자녀를 두지 않습니다.
  const a=byId.get(r.source_id),b=byId.get(r.target_id);
  const father=lineFather(a)&&a.gender!=='여'?a:lineFather(b)&&b.gender!=='여'?b:(a.gender==='여'?b:a),wife=father===a?b:a;
  const kidLinks=book.relations.filter(x=>x.kind==='parent'&&x.source_id===wife.id&&book.relations.some(y=>y.kind==='parent'&&y.source_id===father.id&&y.target_id===x.target_id));
  const kids=kidLinks.map(x=>byId.get(x.target_id)).filter(Boolean);
  const wifeLinks=inMarriageOrder(book.relations.filter(x=>x.kind==='spouse'&&(x.source_id===father.id||x.target_id===father.id)&&(x.id===r.id||!familyCuts.has(x.id))));
  const wives=wifeLinks.map(x=>byId.get(x.source_id===father.id?x.target_id:x.source_id)).filter(Boolean);
  const others=wives.filter(w=>w.id!==wife.id);
  // 본처를 끊고 후처가 둘 이상 남으면, 남은 후처 가운데 누가 본처가 될지도 묻습니다(2026-12-25 사장님: 무조건 첫째가 아님).
  const bonCut=wives[0]?.id===wife.id&&others.length>=2;
  const NTH=['첫째','둘째','셋째','넷째','다섯째','여섯째'];
  const label=w=>bonCut?`${w.korean_name}(후처 ${NTH[others.indexOf(w)]||others.indexOf(w)+1})`:`${w.korean_name}(${wives.indexOf(w)?'후처':'본처'})`;
  // 칸 안에서 하나를 고르게 합니다. 고르면 다음 일, [취소]면 물음만 닫고 아무것도 끊지 않습니다.
  const yes=askBox.querySelector('[data-family-yes]');
  const pickHere=(text,list,done)=>{
   askBox.querySelector('p').textContent=text;
   askBox.querySelectorAll('[data-family-also]').forEach(x=>x.remove());
   yes.hidden=true;
   const choices=list.map(w=>{const btn=document.createElement('button');btn.type='button';btn.dataset.familyAlso='';btn.className='pick-choice';
    btn.textContent=label(w);btn.onclick=()=>{askBox.hidden=true;yes.hidden=false;done(w);};return btn;});
   yes.after(...choices);
   askBox.hidden=false;
   askBox.querySelector('[data-family-no]').onclick=()=>{askBox.hidden=true;yes.hidden=false;};
   setTimeout(()=>{askBox.scrollIntoView({block:'nearest'});choices[0].focus({preventScroll:true});},0);
  };
  const finish=(mother,bon)=>{
   if(mother)familyAdds.set(r.id,kids.map(k=>[mother.id,k.id]));
   // 남은 부인은 1, 2, 3…으로 다시 매깁니다. 새 본처를 골랐으면 그 사람이 1(남은 부인이 하나면 그 사람이 본처).
   const rest=wifeLinks.filter(x=>x.id!==r.id),mine=bon&&rest.find(x=>x.source_id===bon.id||x.target_id===bon.id);
   if(rest.length)familyOrder.set(r.id,(mine?[mine,...rest.filter(x=>x!==mine)]:rest).map(x=>x.id));
   take(kids.length?[r,...kidLinks]:[r]);
  };
  const askBon=mother=>bonCut?pickHere('새 본처 선택',others,bon=>finish(mother,bon)):finish(mother,null);
  if(kids.length&&others.length)pickHere(`${kids.map(k=>k.korean_name).join('·')}의 어머니 선택`,others,askBon);
  else askBon(null);
 });
 // [이 분과 후손 인쇄]는 뺐습니다(2026-12-25 사장님): 오른쪽 클릭 [이 인물과 후손 보기] 뒤 가계도 화면 줄 [인쇄 / PDF]로 인쇄합니다.
 box.querySelector('[data-family-tree]').onclick=()=>leave('가계도로 이동',async()=>{
  $('#personDialog').close();
  if(view!=='tree'){if(!await leaveEdits())return;view='tree';await drawing(render);}
  const now=book.persons.find(p=>p.id===id);
  if(!now)return;
  markFound(now,'[data-tree-person]');
  treeNameDragMark(now);
 });
}
// 검색어가 없어도 옮겨 간 사람의 이름을 드래그 표시로 보입니다(2026-12-24 사장님).
function treeNameDragMark(person){
 const card=document.querySelector(`[data-tree-person="${person.id}"]`),sel=getSelection();
 if(!card||!sel||(sel.rangeCount&&!sel.isCollapsed&&sel.getRangeAt(0)!==searchHitMade))return;
 const names=[person.korean_name,person.hanja_name].filter(Boolean);
 const walker=document.createTreeWalker(card,NodeFilter.SHOW_TEXT);
 for(let t=walker.nextNode();t;t=walker.nextNode()){
  const name=names.find(n=>t.data.includes(n));if(!name)continue;
  const at=t.data.indexOf(name),range=new Range();range.setStart(t,at);range.setEnd(t,at+name.length);
  sel.removeAllRanges();sel.addRange(range);searchHitShown=true;searchHitMade=range;break;
 }
}
// What the form held when it opened, so an unsaved edit is not thrown away
// silently when the relation window takes the form over.
let personSnapshot='';
function personState(){return JSON.stringify([formData($('#personForm')),[...familyCuts].sort(),[...familyAdds.entries()],[...familyOrder.entries()]]);}
let relativeAnchorId=null;
async function openRelativeKinds(){
 const anchor=book.persons.find(p=>p.id===Number($('#personForm').elements.id.value));
 if(!anchor)return;
 if(personState()!==personSnapshot
  &&!await ask('저장하지 않은 내용 있음 · [확인]을 누르면 저장하지 않고 가족 추가로 이동','확인'))return;
 relativeAnchorId=anchor.id;
 $('#relativeKindText').innerHTML=`<strong>${esc(displayName(anchor,dialogScriptMode).primary)}</strong> — 맺을 관계 선택`;
 // 오른쪽 클릭 메뉴와 같은 규칙: 막힌 관계는 흐리게 하고 아래 작은 글에 까닭. 형제자매는 메뉴처럼 뺍니다
 // (부모 아래 [자녀 추가]와 같음, 2026-12-25 사장님).
 for(const button of $('#relativeKindList').querySelectorAll('[data-kind]')){
  const kind=button.dataset.kind,small=button.querySelector('small');
  if(kind==='sibling'){button.hidden=true;continue;}
  small.dataset.plain??=small.textContent;
  const blocked=relativeBlock(anchor,kind);
  button.classList.toggle('off',!!blocked);button.setAttribute('aria-disabled',String(!!blocked));
  small.textContent=blocked||small.dataset.plain;
 }
 $('#relativeKindNote').hidden=true;
 $('#relativeKindDialog').showModal();
}
$('#addFamily').onclick=openRelativeKinds;
$('#closeRelativeKind').onclick=()=>$('#relativeKindDialog').close();
$('#relativeKindList').querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{
 const kind=button.dataset.kind;
 // The refusal is written inside this window; a notice on the page would sit
 // behind the dialog that is covering it.
 if(button.classList.contains('off'))return;
 $('#relativeKindDialog').close();
 addRelative(kind,relativeAnchorId);
});
// ── 날짜 칸 ──
// The browser's date box gives back nothing at all while one of its year, month
// and day is empty, so a date the book gives only in part could not be kept.
// It is replaced by a box of the same look — 연도-월-일 and a calendar at the
// end — whose parts may each be left empty. Every part filled keeps its rule:
// a year of four figures, a month of 1 to 12, a day up to the end of its month.
// The date is kept in a hidden box under the field's name, as 1956, 1956-03,
// 1956-03-02, or --03-02 when there is no year.
const CALENDAR_ICON='<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M4 0h1.5v2h5V0H12v2h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h2zM2.5 6v8.5h11V6z"/></svg>';
function dateShown(box){
 const shell=box.previousElementSibling;
 return shell&&shell.classList.contains('date-box')?shell.querySelector('[data-seg="y"]'):box;
}
function dateFromSegments(y,m,d,cal){
 if(!y&&!m&&!d)return {value:''};
 if(y&&!/^\d{4}$/.test(y))return {problem:'연도는 4자리로 적으십시오. 예: 1956',seg:'y'};
 if(y&&Number(y)<1)return {problem:'연도는 1년부터 적을 수 있습니다.',seg:'y'};
 if(m&&!(Number(m)>=1&&Number(m)<=12))return {problem:'월은 1부터 12까지 적을 수 있습니다.',seg:'m'};
 if(d&&!(Number(d)>=1&&Number(d)<=31))return {problem:'일은 1부터 31까지 적을 수 있습니다.',seg:'d'};
 if(d&&!m)return {problem:'월 없이 일만 적을 수 없습니다. 월도 적으십시오.',seg:'m'};
 if(!y&&!d)return {problem:'연도 없이 월만 적을 수 없습니다. 일도 적으십시오.',seg:'d'};
 const pad=n=>String(Number(n)).padStart(2,'0');
 const value=y?[y,m&&pad(m),d&&pad(d)].filter(Boolean).join('-'):`--${pad(m)}-${pad(d)}`;
 if(!validDate(value,cal)){
  if(CAL_LUNAR(cal))return {problem:'음력은 30일까지 있습니다.',seg:'d'};
  // 양·음을 고르지 않고 2월 30일처럼 음력에만 있는 날을 적으면, 음력을 고르면 된다고 알려 줍니다.
  const hint=!cal&&validDate(value,'lunar')?'음력 날짜이면 바로 아래 칸에서 [음력]을 고르십시오.':'그 달의 마지막 날까지 적을 수 있습니다.';
  return {problem:`${Number(m)}월에는 ${Number(d)}일이 없습니다. ${hint}`,seg:'d'};
 }
 return {value};
}
// The 양력·음력 choice that goes with a date box: in the same row or form.
function calBoxOf(hidden){
 const holder=hidden.closest('.scan-row')||hidden.form;
 return holder?holder.querySelector(`select[name="${hidden.name.replace('_date','_cal')}"]`):null;
}
// 날짜가 틀렸다는 안내는 그 날짜가 맞게 되면(음력을 고르거나 고쳐 적으면) 바로 사라집니다.
function settleDateError(shell){
 if(shell.dataset.told!=='1'||shell.nextElementSibling.dataset.problem)return;
 shell.dataset.told='';
 if(shell.querySelector('[aria-invalid="true"]'))dialogError();
}
function readDateBox(shell){
 const hidden=shell.nextElementSibling;
 const seg=name=>shell.querySelector(`[data-seg="${name}"]`).value.trim();
 const cal=calBoxOf(hidden);
 const found=dateFromSegments(seg('y'),seg('m'),seg('d'),cal&&cal.value);
 hidden.value=found.value||'';
 hidden.dataset.problem=found.problem||'';
 hidden.dataset.seg=found.seg||'';
 hidden.dataset.typed=['y','m','d'].some(name=>seg(name))?'1':'';
 shell.classList.toggle('empty',!hidden.dataset.typed);
 settleDateError(shell);
 paintDateClears();
}
// After a date is set in code — a record opened, a reading filled in, 지우기 —
// its parts are shown from it.
function paintDateBoxes(root){
 for(const shell of root.querySelectorAll('.date-box')){
  const hidden=shell.nextElementSibling,{y,m,d}=dateParts(hidden.value);
  shell.querySelector('[data-seg="y"]').value=y?String(y).padStart(4,'0'):'';
  shell.querySelector('[data-seg="m"]').value=m?String(m).padStart(2,'0'):'';
  shell.querySelector('[data-seg="d"]').value=d?String(d).padStart(2,'0'):'';
  hidden.dataset.problem='';
  hidden.dataset.seg='';
  hidden.dataset.typed=hidden.value?'1':'';
  shell.classList.toggle('empty',!hidden.value);
  settleDateError(shell);
 }
 paintDateClears();
}
function upgradeDateInput(native){
 const name=native.name;
 const shell=document.createElement('div');
 shell.className='date-box empty';
 shell.innerHTML='<input data-seg="y" inputmode="numeric" maxlength="4" placeholder="연도" autocomplete="off" aria-label="연도">'
  +'<span>-</span><input data-seg="m" inputmode="numeric" maxlength="2" placeholder="월" autocomplete="off" aria-label="월">'
  +'<span>-</span><input data-seg="d" inputmode="numeric" maxlength="2" placeholder="일" autocomplete="off" aria-label="일">'
  +`<button type="button" class="date-calendar" tabindex="-1" title="달력에서 고르기" aria-label="달력에서 고르기">${CALENDAR_ICON}</button>`;
 const hidden=document.createElement('input');
 hidden.type='hidden';
 hidden.name=name;
 native.removeAttribute('name');
 native.tabIndex=-1;
 native.setAttribute('aria-hidden','true');
 native.classList.add('date-native');
 native.replaceWith(shell);
 shell.append(native);
 shell.after(hidden);
 const segs=['y','m','d'].map(seg=>shell.querySelector(`[data-seg="${seg}"]`));
 segs.forEach((box,index)=>{
  // As the browser's box does: figures only, and on to the next part once
  // this one can take no more.
  box.addEventListener('input',()=>{
   box.value=box.value.replace(/\D/g,'');
   const full=box.value.length>=Number(box.maxLength)
    ||(box.dataset.seg==='m'&&Number(box.value)>1)||(box.dataset.seg==='d'&&Number(box.value)>3);
   if(full&&segs[index+1])segs[index+1].focus(),segs[index+1].select();
   readDateBox(shell);
  });
  box.addEventListener('keydown',event=>{
   if(event.key==='Backspace'&&!box.value&&segs[index-1]){event.preventDefault();segs[index-1].focus();}
   if((event.key==='-'||event.key==='/'||event.key==='.')&&segs[index+1]){event.preventDefault();segs[index+1].focus();segs[index+1].select();}
  });
  box.addEventListener('blur',()=>{
   if(box.dataset.seg!=='y'&&/^\d$/.test(box.value)&&box.value!=='0')box.value='0'+box.value;
   readDateBox(shell);
  });
 });
 shell.querySelector('.date-calendar').onclick=()=>openDatePicker(shell,hidden);
 native.addEventListener('change',()=>{
  if(!native.value)return;
  hidden.value=native.value;
  paintDateBoxes(shell.parentElement);
 });
 // 지우기 and anything else that sets the date from outside.
 hidden.addEventListener('input',()=>paintDateBoxes(shell.parentElement));
}
// 달력(2026-12-12 사장님: 브라우저 달력은 연도를 위아래 목록으로 한참 올려야 찾음). 큰 단위부터 격자로
// 좁혀 갑니다: 연대(10년 묶음 12칸, 120년씩 넘김) → 연도 12칸 → 월 12칸 → 일. 맨 위 제목을 누르면
// 한 단계 위로. 날짜가 있으면 그 달에서 열고, 없으면 연대부터. 음력은 요일 없이 1~30일. 오늘 뒤는 고를 수 없음.
// 달력 안의 [음력][음력 윤달](2026-12-20 사장님: 달력에서 2월 30일을 고를 수 없음): 날짜가 없을 때에도
// 먼저 고를 수 있고, 날을 누르면 아래 양·음 칸에 함께 들어감. 누른 것을 다시 누르면 꺼짐. 양력은 족보에 표시하지 않으므로 단추를 두지 않음(사장님).
let datePicker=null;
function closeDatePicker(){if(!datePicker)return;datePicker.pop.remove();document.removeEventListener('pointerdown',datePicker.outside,true);document.removeEventListener('keydown',datePicker.escape,true);datePicker=null;}
function openDatePicker(shell,hidden){
 if(datePicker?.shell===shell){closeDatePicker();return;}
 closeDatePicker();
 const today=todayISO(),[ty,tm,td]=today.split('-').map(Number);
 const cal=calBoxOf(hidden),lunar=()=>CAL_LUNAR(kind);
 let kind=cal?.value||'',at=dateParts(hidden.value);
 let level=at.y&&at.m?'day':at.y?'month':'decades',y=at.y||ty,m=at.m||1;
 let base=Math.floor((at.y||ty-60)/120)*120;            // 연대 화면의 첫 해
 if(level==='decades'&&!at.y)base=Math.floor(ty/10)*10-110; // 처음에는 지금 연대로 끝나는 120년
 const pop=document.createElement('div');
 pop.className='date-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','날짜 고르기');
 (shell.closest('dialog')||document.body).append(pop);
 const place=()=>{const r=shell.getBoundingClientRect(),h=pop.offsetHeight,below=r.bottom+4+h<=innerHeight;
  pop.style.left=Math.max(8,Math.min(r.left,innerWidth-pop.offsetWidth-8))+'px';
  pop.style.top=(below?r.bottom+4:Math.max(8,r.top-4-h))+'px';};
 const applyKind=()=>{if(cal&&!cal.disabled&&cal.value!==kind){cal.value=kind;cal.dispatchEvent(new Event('change',{bubbles:true}));}};
 const pick=(yy,mm,dd)=>{
  hidden.value=`${String(yy).padStart(4,'0')}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
  paintDateBoxes(shell.parentElement);applyKind();readDateBox(shell);closeDatePicker();shell.querySelector('[data-seg="d"]').focus();
 };
 const cell=(label,attrs,cls='')=>`<button type="button" class="date-cell ${cls}" ${attrs}>${label}</button>`;
 const draw=()=>{
  let title='',body='',up=true,prevOk=true,nextOk=true;
  if(level==='decades'){
   title=`${base}년 ~ ${base+119}년`;up=false;prevOk=base>0;nextOk=base+120<=ty;
   body='<div class="date-grid g3">'+Array.from({length:12},(_,i)=>{const d=base+i*10;const off=d>ty||d+9<1;
    return cell(`${d}년대`,`data-decade="${d}" ${off?'disabled':''}`,at.y>=d&&at.y<=d+9?'chosen':'')}).join('')+'</div>';
  }else if(level==='years'){
   const d=Math.floor(y/10)*10;title=`${d}년대`;prevOk=d>0;nextOk=d+10<=ty;
   body='<div class="date-grid g3">'+Array.from({length:12},(_,i)=>{const yy=d-1+i;const off=yy<1||yy>ty;
    return cell(`${yy}`,`data-year="${yy}" ${off?'disabled':''}`,(yy===at.y?'chosen ':'')+(i===0||i===11?'edge':''))}).join('')+'</div>';
  }else if(level==='month'){
   title=`${y}년`;prevOk=y>1;nextOk=y<ty;
   body='<div class="date-grid g3">'+Array.from({length:12},(_,i)=>{const mm=i+1;const off=y===ty&&mm>tm;
    return cell(`${mm}월`,`data-month="${mm}" ${off?'disabled':''}`,y===at.y&&mm===at.m?'chosen':'')}).join('')+'</div>';
  }else{
   title=`${y}년 ${m}월${lunar()?` (${calWord(kind)})`:''}`;prevOk=y>1||m>1;nextOk=y<ty||m<tm;
   const last=lunar()?30:(m===2?((y%4===0&&(y%100!==0||y%400===0))?29:28):[31,28,31,30,31,30,31,31,30,31,30,31][m-1]);
   let lead=0;if(!lunar()){const t=new Date(Date.UTC(2000,m-1,1));t.setUTCFullYear(y);lead=t.getUTCDay();}
   body=(lunar()?'':'<div class="date-week">'+'일월화수목금토'.split('').map(w=>`<span>${w}</span>`).join('')+'</div>')
    +'<div class="date-grid g7">'+'<span></span>'.repeat(lead)+Array.from({length:last},(_,i)=>{const dd=i+1;const off=y>ty||(y===ty&&(m>tm||(m===tm&&dd>td)));
     return cell(`${dd}`,`data-day="${dd}" ${off?'disabled':''}`,(y===at.y&&m===at.m&&dd===at.d?'chosen ':'')+(y===ty&&m===tm&&dd===td?'today':''))}).join('')+'</div>';
  }
  pop.innerHTML=`<div class="date-head"><button type="button" class="date-step" data-step="-1" aria-label="앞으로" ${prevOk?'':'disabled'}>‹</button>`
   +`<button type="button" class="date-title" ${up?'':'disabled'} title="${up?'한 단계 위로':''}">${title}${up?' <small>▲</small>':''}</button>`
   +`<button type="button" class="date-step" data-step="1" aria-label="뒤로" ${nextOk?'':'disabled'}>›</button>`
   +`<button type="button" class="dialog-close date-close" aria-label="달력 닫기">×</button></div>`
   +(cal?'<div class="date-kinds">'+['lunar','leap'].map(k=>`<button type="button" class="date-kind" data-kind="${k}" aria-pressed="${k===kind}">${calWord(k)}</button>`).join('')+'</div>':'')+body;
  place();
 };
 pop.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b||b.disabled)return;
  if(b.classList.contains('date-close')){closeDatePicker();return;}
  if(b.classList.contains('date-title')){
   if(level==='day')level='month';else if(level==='month')level='years';
   else if(level==='years'){level='decades';base=Math.floor(y/120)*120;}
   draw();return;
  }
  if(b.dataset.kind){
   kind=kind===b.dataset.kind?'':b.dataset.kind;applyKind();
   // 2월 30일을 적어 둔 채 [음력]을 누르면 그제야 맞는 날이 되므로, 그 달을 엽니다.
   const had=at.y;at=dateParts(hidden.value);
   if(!had&&at.y){y=at.y;m=at.m||1;level=at.m?'day':'month';}
   draw();pop.querySelector(`[data-kind="${b.dataset.kind}"]`).focus();return;
  }
  if(b.dataset.step){const k=Number(b.dataset.step);
   if(level==='decades')base+=120*k;else if(level==='years')y+=10*k;else if(level==='month')y+=k;
   else{m+=k;if(m<1){m=12;y--;}if(m>12){m=1;y++;}}
   draw();return;}
  if(b.dataset.decade){y=Number(b.dataset.decade)+(at.y&&Math.floor(at.y/10)*10===Number(b.dataset.decade)?at.y%10:5);level='years';draw();return;}
  if(b.dataset.year){y=Number(b.dataset.year);level='month';draw();return;}
  if(b.dataset.month){m=Number(b.dataset.month);level='day';draw();return;}
  if(b.dataset.day)pick(y,m,Number(b.dataset.day));
 });
 // Esc는 달력만 닫고 인물 창은 그대로 둡니다.
 const escape=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeDatePicker();shell.querySelector('[data-seg="y"]').focus();}};
 const outside=event=>{if(!pop.contains(event.target)&&!event.target.closest?.('.date-calendar'))closeDatePicker();};
 document.addEventListener('pointerdown',outside,true);
 document.addEventListener('keydown',escape,true);
 datePicker={shell,pop,outside,escape};
 draw();
 pop.querySelector('.date-cell.chosen, .date-cell:not([disabled])')?.focus();
}
for(const native of $('#personForm').querySelectorAll('input[type="date"]'))upgradeDateInput(native);
// 음력이면 30일까지 맞는 날이 되므로, 고를 때마다 날짜를 다시 봅니다.
function watchCal(root){
 for(const cal of root.querySelectorAll('select[name$="_cal"]'))cal.addEventListener('change',()=>{
  const shell=cal.parentElement.querySelector('.date-box');
  if(shell)readDateBox(shell);
 });
}
watchCal($('#personForm'));
// A date box has no clear of its own: emptying it means deleting the year, the
// month and the day one at a time. This empties the whole date in one press, and
// stays greyed out while there is nothing in it to clear.
// The calendar stops at today as well, so a later day is never offered.
for(const name of ['birth_date','death_date']){
 const input=$('#personForm').elements[name];
 if(input)input.max=todayISO();
}
function paintDateClears(){
 for(const button of document.querySelectorAll('[data-clear-date]')){
  const input=$('#personForm').elements[button.dataset.clearDate];
  button.disabled=!input||!(input.value||input.dataset.typed);
 }
 // 날짜가 없으면 양력·음력을 고를 것도 없습니다. 날짜를 적기 시작하면 바로 고를 수 있습니다.
 for(const hidden of document.querySelectorAll('input[type="hidden"][name$="_date"]')){
  const cal=calBoxOf(hidden);
  if(!cal)continue;
  cal.disabled=!(hidden.value||hidden.dataset.typed);
  if(cal.disabled)cal.value='';
 }
}
for(const button of document.querySelectorAll('[data-clear-date]')){
 const input=$('#personForm').elements[button.dataset.clearDate];
 if(!input)continue;
 button.onclick=()=>{
  input.value='';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.focus();
 };
 input.addEventListener('input',paintDateClears);
 input.addEventListener('change',paintDateClears);
}
$('#personForm').elements.gender.onchange=paintGenderScript;
$('#newPerson').onclick=()=>editPerson();$('#cancelPerson').onclick=()=>$('#personDialog').close();$('#closePersonDialog').onclick=()=>$('#personDialog').close();
async function loadHanjaIndex(){if(hanjaIndex)return hanjaIndex;const data=await fetchHanjaReadings();hanjaIndex={};for(const [hanja,readings] of Object.entries(data))for(const reading of readings.split(/[,/\s]+/)){if(!hanjaIndex[reading])hanjaIndex[reading]=[];hanjaIndex[reading].push(hanja);}
 // 訓, the word a character is taught by (天 하늘 천), per reading from the most
 // used character down (tools/build_hanjahun.py). Without it the picker still
 // works, as it did before, on readings alone.
 // The same dictionary reads a field already in hanja back to hangul.
 if(!hanjaReadings)hanjaReadings=data;
 hanjaMeanings=await fetch('/hanjahun.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
 // 생김새만 다른 같은 글자의 짝(정자·간체자·이체자). 없으면 짝 없이 그대로 보입니다.
 hanjaVariants=await fetch('/hanjavariant.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
 // 한국 한자 사전에 뜻이 없는 글자의 뜻(짝 글자에서 빌린 뜻, 유니코드 영어 뜻을 옮긴 뜻). 뜻으로 찾기에 씁니다.
 hanjaExtra=await fetch('/hanjahun-extra.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
 return hanjaIndex;}
let hanjaMeanings=null,hanjaVariants=null,hanjaExtra=null;
// The picker walks a queue of fields, one syllable at a time, writing each
// finished field back where it came from. A person's name is a queue of one.
const HANJA_FIELD_LABELS={note:'기록 / 생애',title:'족보명',clan_name:'성씨 / 가문',bon_gwan:'본관',branch_name:'파명',founder:'시조',hanja_name:'한자명'};
// 金 is filed in the dictionary under 금; 김 is how it is read as a surname. The
// surname sits at the head of a person's name but in the middle of a book's —
// 청도김씨대동보 — so the reading is tried wherever the syllable stands, with the
// plain reading's characters first and the surname's own put at the front.
const SURNAME_READINGS={김:'금',이:'리',임:'림',유:'류',나:'라',노:'로',여:'려',양:'량',륙:'유',령:'영'};
const SURNAME_HANJA={김:'金',이:'李',박:'朴',최:'崔',정:'鄭',강:'姜',조:'趙',윤:'尹',장:'張',임:'林',한:'韓',오:'吳',서:'徐',신:'申',권:'權',황:'黃',안:'安',송:'宋',전:'全',홍:'洪',유:'柳',여:'呂',고:'高',문:'文',양:'梁',손:'孫',배:'裴',백:'白',허:'許',남:'南',심:'沈',노:'盧',추:'秋',우:'禹',구:'具',류:'柳'};
// The characters a syllable may be written with, in one list (2026-12-28 사장님: 잘 쓰지 않는
// 한자를 접어 두면 아래에 더 있는 줄 모름): those with a meaning first, in the order they are
// most used, then the rest by stroke. A character written another way (呂·吕, 峰·峯) stands right
// beside the one first met, so look-alikes are found together (tools/build_hanjavariant.py).
// A character read two ways (呂 여·려) comes once.
const VARIANT_KIND={s:'간체자',t:'정자',v:'이체자'};
// 사전처럼 뜻마다 음을 붙입니다(핥을 첨, 맛볼 첨, 呂의 간체자 려).
const withReading=(meaning,reading)=>!reading?meaning:meaning.split(', ').map(x=>x.endsWith(' '+reading)?x:`${x} ${reading}`).join(', ');
// 글자의 음: 여러 음이 있으면 지금 고르는 음절(여)이나 그 성씨 음(려) 쪽을 씁니다.
const readingFor=(hanja,syllable)=>{const all=String(hanjaReadings?.[hanja]||'').split(/[,/\s]+/).filter(Boolean);return all.find(r=>r===syllable)||all.find(r=>r===SURNAME_READINGS[syllable])||all[0]||syllable||'';};
// 뜻은 글자마다 하나("핥을, 맛볼")이거나, 음마다 따로({"개":"빌, 줄","갈":"빌"})입니다(2026-12-28 옛 뜻·옛 음).
const extraRaw=(hanja,syllable)=>{const m=hanjaExtra?.[hanja];if(!m||typeof m==='string')return m||'';const r=readingFor(hanja,syllable);return m[r]||m[SURNAME_READINGS[syllable]]||Object.values(m)[0]||'';};
const extraMeaning=(hanja,syllable)=>{const m=extraRaw(hanja,syllable);return m?withReading(m,readingFor(hanja,syllable)):'';};
function hanjaCandidates(syllable){
 const byStroke=(a,b)=>{
  // 기본 한자, 확장 A, 옛 문헌 글자(확장 B 이후, 𠀀 등) 차례.
  const common=ch=>{const at=ch.codePointAt(0);return at>=0x4e00&&at<=0x9fff?0:at<0x20000?1:2;};
  return common(a)-common(b)||a.localeCompare(b,'ko');
 };
 const readings=[syllable];
 if(SURNAME_READINGS[syllable])readings.push(SURNAME_READINGS[syllable]);
 const seen=new Set(),order=[];
 for(const reading of readings)
  for(const [hanja,meaning] of (hanjaMeanings?.[reading]||[]))
   if(!seen.has(hanja)){seen.add(hanja);order.push({hanja,meaning});}
 for(const reading of readings)
  for(const hanja of (hanjaIndex[reading]||[]).slice().sort(byStroke))
   if(!seen.has(hanja)){seen.add(hanja);order.push({hanja,meaning:extraMeaning(hanja,syllable)});}
 const first=SURNAME_HANJA[syllable];
 const at=order.findIndex(one=>one.hanja===first);
 if(at>0)order.unshift(...order.splice(at,1));
 const byHanja=new Map(order.map(one=>[one.hanja,one])),placed=new Set(),common=[];
 const put=one=>{placed.add(one.hanja);common.push(one);};
 for(const one of order){
  if(placed.has(one.hanja))continue;
  put(one);
  for(const [other,kind] of hanjaVariants?.[one.hanja]||[]){
   const twin=byHanja.get(other);
   if(!twin||placed.has(other))continue;
   // 뜻이 없는 글자는 무슨 글자의 다른 모양인지 적습니다(예: 呂 간체자).
   // kind는 one이 짝에게 무엇인지, 짝 쪽 목록은 짝이 one에게 무엇인지 적혀 있습니다.
   const role=(hanjaVariants[other]||[]).find(([x])=>x===one.hanja)?.[1]||{s:'t',t:'s'}[kind]||'v';
   // 짝 글자 뜻 가운데 'one의 이체자'처럼 앞 말과 겹치는 것은 빼고 나머지 뜻(빌, 취할)을 잇습니다.
   const own=extraRaw(other,syllable).split(', ').filter(x=>x&&!x.startsWith(one.hanja)).join(', ');
   put(twin.meaning&&!extraRaw(other,syllable)?twin:{hanja:other,meaning:withReading(`${one.hanja}의 ${VARIANT_KIND[role]}`,readingFor(other,syllable))+(own?`, ${withReading(own,readingFor(other,syllable))}`:'')});
  }
 }
 // 어느 자료에도 뜻이 없는 글자는 맨 뒤에, 제 음과 함께 "뜻 미상 려"로 적습니다(2026-12-28 사장님: '여'만 있으면 무엇인지 모름).
 const known=common.filter(one=>one.meaning),unknown=common.filter(one=>!one.meaning)
  .map(one=>({hanja:one.hanja,meaning:`뜻 미상 ${readingFor(one.hanja,syllable)}`,unknown:true}));
 return {common:[...known,...unknown],rare:[]};
}
// 金 under 김: "사람의 성 김", the first of the meanings given for that reading.
function hanjaMeaning(hanja,syllable){
 for(const reading of [syllable,SURNAME_READINGS[syllable]]){
  const found=(hanjaMeanings?.[reading]||[]).find(([one])=>one===hanja);
  if(found)return found[1].split(',')[0].trim();
 }
 return extraMeaning(hanja,syllable).split(',')[0].trim();
}

function finishHanjaField(){
 const {target,chosen,chars,text}=hanjaState;
 // Every syllable comes back, those not picked as hangul, so a syllable with
 // no hanja (a native Korean name) is skipped by simply not picking it.
 const picked=chars.map((ch,i)=>chosen[i]||ch);
 // Closing before picking anything leaves the field as it was.
 if(picked.some((h,i)=>h!==chars[i])){
  // 한글 글자 자리에만 고른 한자를 넣고, 한자·띄어쓰기는 적힌 자리에 둡니다
  // (2026-12-29 사장님: 金海金 뒤에 "씨세명"을 적고 반영했더니 氏世明金海金으로 앞뒤가 바뀜).
  let at=0;
  target.value=Array.from(text).map(ch=>/[가-힣]/.test(ch)?picked[at++]:ch).join('');
  target.dispatchEvent(new Event('input',{bubbles:true}));
 }
 startHanjaField();
}
function startHanjaField(){
 const queue=hanjaState?hanjaState.queue:[];
 const next=queue.shift();
 if(!next){$('#hanjaDialog').close();hanjaState=null;return;}
 // Only hangul syllables are picked; anything else rides along untouched.
 let text=next.value.trim(),written=null;
 // A field already in hanja (本관 金海) is read back to hangul (김해) and opens
 // with its characters in their boxes, so one of them can be picked again.
 if(/^[一-鿿]+$/.test(text)){
  const read=readingOf(text);
  if(/^[가-힣]+$/.test(read)&&read.length===Array.from(text).length){written=Array.from(text);text=read;}
 }
 const chars=Array.from(text).filter(ch=>/[가-힣]/.test(ch));
 if(!chars.length){hanjaState.queue=queue;startHanjaField();return;}
 const keep=next.dataset.keep==='1';
 hanjaState={chars,chosen:written||[],index:0,target:next,text,queue,label:HANJA_FIELD_LABELS[next.name]||'',keep};
 if(!$('#hanjaDialog').open)$('#hanjaDialog').showModal();
 renderHanjaStep();
}
// The word stands at the top, one box per syllable, the character picked so far
// above its reading; any box can be gone back to. Below are the characters for
// the syllable in hand, each with its meaning, and a box to find one by meaning.
function renderHanjaStep(){
 const {chars,chosen,index,label}=hanjaState;
 if(index>=chars.length){finishHanjaField();return;}
 const syllable=chars[index];
 hanjaState.candidates=hanjaCandidates(syllable);
 const {common,rare}=hanjaState.candidates;
 $('#hanjaStep').textContent=`${label||'한자'} 고르기`;
 $('#hanjaSyllables').innerHTML=chars.map((ch,i)=>{
  // A syllable left in hangul shows as itself.
  const picked=chosen[i]||'';
  return `<button type="button" class="hanja-syllable${i===index?' current':''}${picked?' picked':''}" data-syllable="${i}"${i===index?' aria-current="step"':''} title="'${esc(ch)}' 다시 고르기">`
   +`<b>${esc(picked||'?')}</b><span>${esc(ch)}</span></button>`;
 }).join('');
 const meanings=chars.map((ch,i)=>{
  const picked=chosen[i];
  if(!picked||picked===ch)return '';
  const meaning=hanjaMeaning(picked,ch);
  return `<span><b>${esc(picked)}</b> ${esc(meaning||ch)}</span>`;
 }).filter(Boolean);
 $('#hanjaMeaning').innerHTML=meanings.length?meanings.join('<i>·</i>'):'고른 한자의 뜻이 여기에 이어서 나옵니다';
 $('#hanjaCount').innerHTML=`<b>'${esc(syllable)}'</b> 음의 한자 ${common.length+rare.length}자`;
 $('#hanjaSearch').value='';
 $('#hanjaBack').disabled=index===0;
 $('#hanjaFoot').textContent=hanjaState.keep
  ?'바꿀 글자 칸을 누르고 한자를 고른 뒤 [반영]을 누릅니다. 고른 한자를 한 번 더 누르면 취소되고, ×를 누르면 아무것도 바뀌지 않습니다.'
  :'위의 글자 칸을 누르면 그 글자를 다시 고릅니다. [반영]을 누르면 들어가고, 고르지 않은 글자는 한글로 남습니다. ×를 누르면 아무것도 바뀌지 않습니다.';
 paintHanjaCandidates();
 // A mouse user starts on the list; the box is a keystroke away for anyone who types.
 if(!matchMedia('(pointer: coarse)').matches)$('#hanjaSearch').focus();
}
function paintHanjaCandidates(){
 const {chars,chosen,index,candidates:{common,rare}}=hanjaState;
 const syllable=chars[index],query=$('#hanjaSearch').value.trim();
 const matches=one=>!query||one.hanja===query||(!one.unknown&&one.meaning.includes(query));
 const shown=common.filter(matches);
 const rareShown=query?rare.filter(one=>one===query):rare;
 const card=(hanja,meaning)=>`<button type="button" class="hanja-card${chosen[index]===hanja?' chosen':''}" data-hanja="${esc(hanja)}"${meaning?` title="${esc(meaning)}"`:''}>`
  +`<span class="hanja-glyph">${esc(hanja)}</span><span class="hanja-hun">${esc(meaning||syllable)}</span></button>`;
 let html=shown.map(one=>card(one.hanja,one.meaning)).join('');
 if(!html&&!rareShown.length)
  html=query
   ?`<p class="hanja-none">'${esc(query)}' 뜻의 '${esc(syllable)}' 한자가 없습니다. 다른 말로 찾아보세요.</p>`
   :`<p class="hanja-none">'${esc(syllable)}' 음의 한자가 없습니다. 이 글자는 한글로 남습니다.</p>`;
 if(rareShown.length)
  html+=`<details class="hanja-rare"${query||!shown.length?' open':''}><summary>잘 쓰지 않는 한자 ${rareShown.length}자 더 보기</summary>`
   +`<div>${rareShown.map(hanja=>`<button type="button" class="hanja-rare-one${chosen[index]===hanja?' chosen':''}" data-hanja="${esc(hanja)}">${esc(hanja)}</button>`).join('')}</div></details>`;
 const list=$('#hanjaCandidates');
 list.innerHTML=html;
 list.scrollTop=0;
 list.querySelectorAll('[data-hanja]').forEach(button=>button.onclick=()=>pickHanja(button.dataset.hanja));
}
// Puts the character in the syllable's box and moves to the next box still
// open, after this one if there is one; the field is written once none is.
function pickHanja(hanja){
 const state=hanjaState;
 // In 기록 / 생애 the picker stays on the syllable just picked; another is
 // picked by its box, and nothing goes in until [반영]. The character picked,
 // pressed again, is taken back and the syllable is hangul once more.
 if(state.keep){
  state.chosen[state.index]=state.chosen[state.index]===hanja?undefined:hanja;
  renderHanjaStep();
  return;
 }
 state.chosen[state.index]=hanja;
 // 다음 글자로 넘어가기만 하고, 칸에는 [반영]을 눌러야 들어갑니다(2026-12-28 사장님: 고르기만 했는데 들어감).
 let next=state.chars.findIndex((_,i)=>i>state.index&&!state.chosen[i]);
 if(next<0)next=state.chars.findIndex((_,i)=>!state.chosen[i]);
 if(next<0)next=Math.min(state.index+1,state.chars.length-1);
 state.index=next;
 renderHanjaStep();
}
// A name already in hanja, one character to each syllable, opens with its
// characters in their boxes, so one wrong character is all that is picked again.
function prefillHanja(value){
 const state=hanjaState,have=Array.from((value||'').trim());
 if(!state?.chars||have.length!==state.chars.length)return;
 state.chosen=have;
 state.index=0;
 renderHanjaStep();
}
$('#hanjaSyllables').onclick=event=>{
 const box=event.target.closest('[data-syllable]');
 if(!box||!hanjaState?.chars)return;
 hanjaState.index=Number(box.dataset.syllable);
 renderHanjaStep();
};
$('#hanjaSearch').oninput=()=>{if(hanjaState?.chars)paintHanjaCandidates();};
$('#hanjaSearch').onkeydown=event=>{
 // 한글을 조합하는 중의 Enter는 글자를 끝내는 키입니다. 여기서 고르면 Enter 한 번에 두 글자가 골라지고,
 // 끝난 글자가 다음 음절의 찾기 칸에 미리 들어가 있습니다(2026-12-28 사장님: 두 개씩, 미리 작성됨).
 if(event.key!=='Enter'||event.isComposing||event.keyCode===229||!hanjaState?.chars)return;
 event.preventDefault();
 const first=$('#hanjaCandidates [data-hanja]');
 if(first)pickHanja(first.dataset.hanja);
};
$('#hanjaBack').onclick=()=>{if(hanjaState?.chars&&hanjaState.index>0){hanjaState.index--;renderHanjaStep();}};
$('#hanjaDone').onclick=()=>{if(hanjaState?.chars)finishHanjaField();};
// 창이 닫히면 키보드 자리를 연 단추로 돌려놓습니다. 이름 칸으로 가 있으면 그때 누른 글쇠(한글 ㅇ 등)가 이름 뒤에 붙습니다(2026-12-28 사장님).
let hanjaOpener=null;
$('#hanjaDialog').addEventListener('close',()=>{
 const back=hanjaOpener;hanjaOpener=null;
 $('#hanjaSearch').value='';
 if(back&&back.id!=='noteHanja'&&back.isConnected)requestAnimationFrame(()=>back.focus());
});
async function openHanjaPicker(fields,busyButton){
 hanjaOpener=busyButton||null;
 const queue=fields.filter(field=>field&&field.value.trim());
 if(!queue.length)return '한글로 적은 칸이 없습니다.';
 await busy(busyButton,'사전 여는 중…',loadHanjaIndex);
 // 고를 한자에는 한국판에 없는 글자도 많아(확장 A 등) 그 글꼴 목록을 받아 둡니다.
 loadRareFonts();
 hanjaState={queue};
 startHanjaField();
 return '';
}
// ×는 아무것도 넣지 않고 닫습니다. 고른 한자는 [반영]을 눌러야 칸에 들어갑니다(2026-12-28 사장님).
$('#closeHanja').onclick=()=>{$('#hanjaDialog').close();hanjaState=null;};
$('#convertHanja').onclick=async()=>{
 const form=$('#personForm'),name=form.elements.korean_name.value.trim();
 if(Array.from(name).filter(ch=>/[가-힣]/.test(ch)).length<2){
  dialogError('한글명 입력 필요',form.elements.korean_name);return;
 }
 dialogError();
 // The picker writes into 한자명, so it reads the hangul name through a stand-in.
 const source=Object.assign(document.createElement('input'),{name:'hanja_name',value:name});
 try{
  await openHanjaPicker([source],$('#convertHanja'));
  if(hanjaState){hanjaState.target=form.elements.hanja_name;prefillHanja(form.elements.hanja_name.value);}
 }catch(err){dialogError(err.message);}
};
// 기록 / 생애 mixes hangul and hanja. The hangul word that is selected, or that
// ends where the cursor stands, goes through the same picker and comes back in
// hanja where hanja was picked.
// Pressing the button must not take the focus, and the selection with it, off the box.
$('#noteHanja').onmousedown=event=>event.preventDefault();
$('#noteHanja').onclick=async event=>{
 event.preventDefault();
 const note=$('#personForm').elements.note,text=note.value;
 // What is selected is what changes: one syllable, two or more, spaces and
 // marks between them left where they are. With nothing selected, the word the
 // cursor follows.
 let start=note.selectionStart,end=note.selectionEnd;
 if(start===end)while(start>0&&/[가-힣]/.test(text[start-1]))start--;
 const span=Array.from(text.slice(start,end));
 const syllables=span.filter(ch=>/[가-힣]/.test(ch));
 if(!syllables.length){
  dialogError('바꿀 글자 선택 필요 · 마우스로 선택 또는 낱말 바로 뒤에 커서',note);
  return;
 }
 dialogError();
 const source=Object.assign(document.createElement('input'),{name:'note',value:syllables.join('')});
 // Syllables not picked stay hangul. Picking goes from the first syllable on,
 // in the order they were written.
 source.dataset.keep='1';
 source.addEventListener('input',()=>{
  // Only the characters change; a reading in brackets is the writer's to add.
  const picked=Array.from(source.value);
  let at=0;
  const put=span.map(ch=>/[가-힣]/.test(ch)?picked[at++]??ch:ch).join('');
  note.setRangeText(put,start,end,'end');
  note.dispatchEvent(new Event('input',{bubbles:true}));
  note.focus();
 });
 try{await openHanjaPicker([source],$('#noteHanja'));}catch(err){dialogError(err.message);}
};
// One button per field, beside the box it fills.
document.querySelectorAll('[data-hanja-field]').forEach(button=>{
 button.onclick=async()=>{
  const input=button.parentElement.querySelector('input');
  try{
   const note=await openHanjaPicker([input],button);
   if(note)message('칸에 한글을 먼저 입력','error');
  }catch(err){message(err.message,'error');}
 };
});
$('#personForm').oninput=event=>{if(event.target.name==='bon_gwan')paintReadingFor(event.target);};
$('#personForm').onsubmit=async e=>{e.preventDefault();const f=e.target;dialogError();
 // 가족 칸의 물음(어머니 선택 등)에 답하지 않고 [저장]을 누르면 저장하지 않고 알립니다(2026-12-25 사장님: 고르지 않고 저장했더니
 // "저장 완료"가 뜨고 관계는 그대로 남음).
 const familyAsk=$('#personFamily .family-ask');
 // 있던 확인 창으로 알리고, [확인]을 누르면 그 물음 자리로 돌아갑니다.
 if(familyAsk&&!familyAsk.hidden){
  const q=familyAsk.querySelector('p').textContent;
  await tell((q.endsWith('의 어머니 선택')?'본처·후처 중 '+q.replace(/ 선택$/,'를 아직 고르지 않음'):q==='새 본처 선택'?'후처 중 새 본처를 아직 고르지 않음':'가족 칸 물음에 아직 답하지 않음')+' · 저장 안 됨');
  familyAsk.scrollIntoView({block:'nearest'});familyAsk.querySelector('[data-family-also],[data-family-yes]:not([hidden])')?.focus({preventScroll:true});
  return;
 }
 const problem=dateProblem(name=>f.elements[name]);
 if(problem){
  dialogError(problem[1],problem[0]);
  const shell=problem[0].closest('.date-box');
  if(shell)shell.dataset.told=shell.nextElementSibling.dataset.problem?'1':'';
  return;
 }
 if(!f.reportValidity())return;
 const birth=f.elements.birth_date,death=f.elements.death_date;const data=formData(f),id=data.id;delete data.id;data.generation=Number(data.generation);for(const name of PERSON_SCRIPT_FIELDS){const box=f.elements[name];if(box&&box.dataset.shown!==undefined&&box.value===box.dataset.shown)data[name]=box.dataset.stored;}
 // 안이라고 적은 부인은 안씨로 보입니다. 이름을 고치지 않았으면 적은 그대로 둡니다.
 const before=id&&book.persons.find(p=>p.id===Number(id));
 if(before&&before.korean_typed!==undefined&&data.korean_name===before.korean_name&&data.hanja_name===before.hanja_name){data.korean_name=before.korean_typed;data.hanja_name=before.hanja_typed;}
 const relative=pendingRelative;
 const who=f.elements.korean_name.value.trim();
 if(!id&&relative&&!await relativeChoicesOk())return;
 if(!id&&relative){try{relativePlan(relative.kind,book.persons.find(p=>p.id===relative.anchor.id)||relative.anchor,{...data,id:-1},relative.mateId);}catch(err){dialogError(err.message);return;}}
 // 세대를 바꾸면 배우자(혼인으로 들어온 사람)와 자손도 같은 만큼 함께 바뀝니다(2026-12-24 사장님).
 const shift=before?data.generation-before.generation:0;
 // 부모가 있으면 세대는 부모 + 1, 혼인으로 들어온 사람은 배우자와 같은 세대로 정해져 있어 고칠 수 없습니다(2026-12-24 사장님).
 // 세대를 옮기려면 그 관계를 먼저 끊습니다. 떨어진 사람만 세대를 고치고, 그때 배우자·자손이 함께 바뀝니다.
 if(shift){
  const fathers=parentsOfPerson(before.id),mates=spousesOf(before.id).filter(m=>parentsOfPerson(m.id).length);
  const fixed=fathers.length?[fathers[0],fathers[0].generation+1,'부모']:!fathers.length&&mates.length?[mates[0],mates[0].generation,'배우자']:null;
  if(fixed&&data.generation!==fixed[1]){await tell(`${who} — ${fixed[2]} ${iga(fixed[0])} ${fixed[0].generation}세대라 ${fixed[1]}세대만 가능`);dialogError('',f.elements.generation);return;}
 }
 const along=shift?pickMoving(before).filter(p=>p.id!==before.id):[];
 if(along.some(p=>p.generation+shift<1||p.generation+shift>200)){dialogError('함께 옮길 가족의 세대가 1~200을 벗어나 옮길 수 없음',f.elements.generation);return;}
 const question=relative
  ?`${who} — ${relative.anchor.korean_name}의 ${RELATIVE_LABELS[relative.kind]}로 등록`
  :id?`${who} — 수정 내용 저장${along.length?`\n세대 함께 변경: ${along.slice(0,3).map(p=>p.korean_name).join('·')}${along.length>3?` 외 ${along.length-3}명`:''}`:''}${familyCuts.size?'\n관계 삭제: '+familyCutText():''}`
  :`${who} — ${data.generation}세대 인물로 신규 등록 · 인물 목록과 가계도에 반영`;
 const calOf=name=>calWord(f.elements[name].disabled?'':f.elements[name].value);
 const dates=[birth.value?`출생 ${[calOf('birth_cal'),plainDate(birth.value)].filter(Boolean).join(' ')}`:'',
  death.value?`사망 ${[calOf('death_cal'),plainDate(death.value)].filter(Boolean).join(' ')}`:''].filter(Boolean).join('  ·  ');
 // 인물 수정은 [저장]을 누르면 묻지 않고 바로 저장합니다(2026-12-24 사장님: 상관없는 확인 창). 새로 등록할 때만 묻습니다.
 if(!id&&!await ask(dates?`${question}\n\n${dates}`:question,'저장'))return;
 try{const saved=await busy($('#savePerson'),'저장 중…',()=>api(id?'/persons/'+id:'/books/'+book.id+'/persons',id?'PUT':'POST',data));if(!id&&relative){pendingRelative=relative;await linkRelative(saved.id);pendingRelative=null;}
  for(const p of along)await api('/persons/'+p.id,'PUT',personPayload(p,{generation:p.generation+shift}));
  let cutNote='';
  if(id&&familyCuts.size){const adds=[...familyAdds.values()].flat(),gone=new Set(familyCuts);cutNote=cutDoneText(book.relations.filter(r=>familyCuts.has(r.id)),Number(id));await deleteRelationLinks(book.relations.filter(r=>familyCuts.has(r.id)));
   for(const [m,k] of adds)await api('/relations','POST',{source_id:m,target_id:k,kind:'parent'}).catch(err=>{if(!/이미 등록된 관계/.test(err.message))throw err;});
   // 본처를 끊고 새 본처를 골랐으면 그 사람이 1, 나머지 후처는 있던 순서대로 2, 3…
   for(const ids of familyOrder.values())for(const [i,rid] of ids.filter(x=>!gone.has(x)).entries())await api('/relations/'+rid,'PUT',{marriage_order:i+1});
   familyCuts=new Set();familyAdds=new Map();familyOrder=new Map();}
  // A photo picked before the person existed goes up now they do.
  let fileNote='';
  if(!id&&pendingFile){try{await sendPersonFile(saved.id,pendingFile);fileNote=' · 첨부파일 저장';}catch(err){fileNote=` · 첨부파일은 올리지 못함(${err.message})`;}pendingFile=null;}
  $('#personDialog').close();
  const alsoTook=relative&&!id?await settleMarriage(relative.kind,relative.anchor.id,saved.id):'';if(!id)$('#search').value='';await refresh();
  // 완료는 잠깐 안내만 띄웁니다. 확인 창으로 띄우면 저장 뒤에도 창이 하나 남아 닫아야 했습니다(2026-12-25 사장님).
  hint((id?(cutNote||`${who} — 저장 완료`):relative?relativeDoneText(relative.kind,relative.anchor.id,saved.id)+alsoTook:`${who} — 등록 완료 · 검색어 해제됨`)+fileNote);}catch(err){dialogError(err.message);}};
$('#deletePerson').onclick=async()=>{if(!await ask(`${$('#personForm').elements.korean_name.value} — 연결된 관계와 첨부파일까지 모두 삭제되고,\n되돌릴 수 없음`,'삭제'))return;dialogError();try{await busy($('#deletePerson'),'삭제 중…',()=>api('/persons/'+$('#personForm').elements.id.value,'DELETE'));$('#personDialog').close();await refresh();message('삭제 완료');}catch(err){dialogError(err.message);}};
// Photos and scanned records sit at the top of the window, beside the fields,
// rather than under the buttons where nobody scrolled to them. Picking a file
// sends it at once; for someone not yet saved it waits and goes with 저장.
// 인물의 대표 사진은 맨 마지막에 올린 사진입니다(번호가 가장 큰 것). 예전에는 처음 올린 사진이 계속
// 나와, 새 사진을 올려도 바뀌지 않았습니다(2026-12-25 사장님).
function fileSrc(file,size){return '/api/files/'+file.id+'?'+(size?'size='+size+'&':'')+'v='+encodeURIComponent(file.v||'');}
// 대표로 정한 사진이 있으면 그 사진, 없으면 맨 마지막에 올린 사진입니다(2026-12-25 사장님).
function latestPhoto(id){
 let last=null;
 for(const file of book.files)if(file.person_id===id&&/\.(png|jpe?g)$/i.test(file.name)){
  if(file.main)return file;
  if(!last||file.id>last.id)last=file;
 }
 return last;
}
let pendingFile=null;
function paintPersonFiles(id){
 const files=id?book.files.filter(x=>x.person_id===id):[];
 const photo=latestPhoto(id);
 $('#personPortrait').innerHTML=photo?`<img src="${fileSrc(photo,240)}" alt="${esc(photo.name)} 크게 보기" title="크게 보기" data-view-file="${photo.id}">`:'<span>사진 없음</span>';
 $('#fileList').innerHTML=id?fileListHTML(id):'';
 // 별표 안내는 파일 안내와 한 줄로(사장님: 두 줄을 한 줄로).
 const photos=files.filter(x=>/\.(png|jpe?g)$/i.test(x.name)).length;
 $('#fileHint').innerHTML=(photos>1?'<b class="file-main-note">★ 대표 · ☆ 변경</b> · ':'')+'PNG, JPG, PDF · 최대 5MB';
 const waiting=$('#pendingFile');
 waiting.hidden=!pendingFile;
 waiting.textContent=pendingFile?`${pendingFile.name} — 저장하면 함께 올라갑니다`:'';
}
async function sendPersonFile(id,file){
 const data=new FormData();
 data.append('file',file);
 await api('/persons/'+id+'/files','POST',data);
}
$('#upload').onclick=()=>$('#fileInput').click();
$('#fileInput').onchange=async()=>{
 dialogError();
 const file=$('#fileInput').files[0];
 $('#fileInput').value='';
 if(!file)return;
 if(file.size>5*1024*1024){dialogError('5MB 이하 파일만 가능');return;}
 const id=Number($('#personForm').elements.id.value);
 if(!id){pendingFile=file;paintPersonFiles(null);return;}
 try{
  await busy($('#upload'),'올리는 중…',()=>sendPersonFile(id,file));
  await refresh();
  paintPersonFiles(id);
  const el=$('#personError');el.textContent='첨부파일을 저장했습니다.';el.hidden=false;el.classList.add('success');
 }catch(err){dialogError(err.message);}
};
// Each attachment with a 삭제 beside it; a wrong photo is taken off again.
// 파일 이름을 누르면 족보 창 안에서 크게 보고 오른쪽 위 ×로 닫습니다. 예전에는 족보 창 자체가 사진으로 바뀌어,
// 그 창의 ×를 누르면 프로그램이 닫혔습니다(2026-12-25 손님 알림, 사장님: 크게 보기 후 ×로 닫기).
function fileListHTML(id){
 // 사진(PNG·JPG)이 둘 이상이면 줄마다 ★(대표)·☆, 아래에 안내 한 줄(사장님: 별표, 글씨는 짧게).
 const photos=book.files.filter(x=>x.person_id===id&&/\.(png|jpe?g)$/i.test(x.name)),chosen=photos.some(x=>x.main),auto=chosen?null:latestPhoto(id);
 // 주소(href)를 두지 않습니다. 마우스를 올리면 창 왼쪽 아래에 사진 주소가 떴습니다(2026-12-30, 웹 공유와 같게).
 return book.files.filter(x=>x.person_id===id).map(x=>`<p class="file-row"><a role="button" tabindex="0" data-view-file="${x.id}">${esc(x.name)}</a>`
  +(photos.length>1&&photos.includes(x)?`<button type="button" class="file-main${x.main?' on':x===auto?' auto':''}" title="${x.main?'대표 사진 · 누르면 해제(마지막 사진이 대표)':x===auto?'대표 사진(마지막에 올린 사진) · 누르면 고정':'누르면 대표 사진'}" aria-label="${esc(x.name)} 대표 사진" aria-pressed="${x.main||x===auto?'true':'false'}" data-main-file="${x.id}">${x.main||x===auto?'★':'☆'}</button>`:'')
  +`<button type="button" class="danger small" data-remove-file="${x.id}">삭제</button></p>`).join('');
}
function viewFile(file){
 const box=$('#fileView .file-view-body'),url=fileSrc(file);
 box.innerHTML=/\.pdf$/i.test(file.name)?`<iframe src="${url}" title="${esc(file.name)}"></iframe>`:`<img src="${url}" alt="${esc(file.name)}">`;
 $('#fileView .file-view-name').textContent=file.name;
 // 사진은 비율을 지켜 화면의 96%(가로·세로)까지 키우고(2026-12-25 사장님: 좀 더 확대), 창은 사진 크기에 맞춥니다(사장님: 창은 크고 사진은 작음).
 const img=box.querySelector('img'),view=$('#fileView');
 if(!img){view.showModal();return;}
 // 사진이 오기 전에 창을 띄우면 이름 줄만 있는 긴 막대가 잠깐 보였습니다(2026-12-29 사장님). 사진이 오면 그 크기로 띄우고,
 // 0.3초 넘게 걸리면 먼저 "사진 불러오는 중" 창을 띄웠다가 사진 크기로 바꿉니다.
 const slow=setTimeout(()=>{if(img.isConnected&&!view.open){box.classList.add('loading');view.style.width='360px';view.showModal();}},300);
 img.onload=img.onerror=()=>{
  clearTimeout(slow);
  // 그사이 창을 닫았거나 다른 사진을 열었으면 그대로 둡니다.
  if(!img.isConnected)return;
  box.classList.remove('loading');
  if(img.naturalWidth){const k=Math.min(innerWidth*.96/img.naturalWidth,(innerHeight*.96-56)/img.naturalHeight);
   const w=Math.max(360,Math.round(img.naturalWidth*k));img.style.width=w+'px';img.style.height=Math.round(img.naturalHeight*k)+'px';view.style.width=w+'px';}
  if(!view.open)view.showModal();
 };
}
$('#closeFileView').onclick=()=>$('#fileView').close();
$('#fileView').addEventListener('close',()=>{$('#fileView .file-view-body').innerHTML='';$('#fileView').style.width='';});
$('#fileView').addEventListener('click',event=>{if(event.target===$('#fileView'))$('#fileView').close();});
// 작은 사진을 눌러도 이름을 누를 때와 같이 크게 봅니다(사장님: 사진을 누르면 커져야 함).
$('#personPortrait').onclick=event=>{const img=event.target.closest('[data-view-file]');if(!img)return;const file=book.files.find(x=>x.id===Number(img.dataset.viewFile));if(file)viewFile(file);};
// 주소가 없는 사진 이름도 Tab으로 가서 Enter·스페이스로 크게 봅니다.
$('#fileList').addEventListener('keydown',event=>{
 if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-view-file]')){event.preventDefault();event.target.click();}
});
$('#fileList').onclick=async event=>{
 const link=event.target.closest('[data-view-file]');
 if(link){event.preventDefault();const file=book.files.find(x=>x.id===Number(link.dataset.viewFile));if(file)viewFile(file);return;}
 const pick=event.target.closest('[data-main-file]');
 if(pick){
  // 체크하면 그 사진이 대표, 체크를 풀면 다시 맨 마지막에 올린 사진이 대표입니다(대표 체크는 원할 때만).
  const file=book.files.find(x=>x.id===Number(pick.dataset.mainFile));if(!file)return;
  // ☆·흐린 ★(자동 대표)를 누르면 그 사진을 대표로 정하고, 진한 ★를 누르면 풀어 다시 마지막 사진이 대표입니다.
  const on=!pick.classList.contains('on');
  // 별표만 바뀌고 화면은 그대로: 위쪽 안내 글을 띄우지 않고, 누른 별표가 있던 높이와 포커스를 지킵니다(사장님: 별표 누를 때마다 화면이 튐).
  const top=pick.getBoundingClientRect().top;
  try{pick.disabled=true;await api('/files/'+file.id+'/main',on?'PUT':'DELETE');await refresh();paintPersonFiles(file.person_id);
   const again=$(`#fileList [data-main-file="${file.id}"]`);
   if(again){let box=again.parentElement;while(box&&!(box.scrollHeight>box.clientHeight&&/auto|scroll/.test(getComputedStyle(box).overflowY)))box=box.parentElement;
    if(box)box.scrollTop+=again.getBoundingClientRect().top-top;again.focus({preventScroll:true});}}
  catch(err){pick.disabled=false;dialogError(err.message);}
  return;
 }
 const button=event.target.closest('[data-remove-file]');
 if(!button)return;
 const file=book.files.find(x=>x.id===Number(button.dataset.removeFile));
 if(!file||!await ask(`${file.name} — 첨부파일 삭제 · 되돌릴 수 없음`,'삭제'))return;
 dialogError();
 try{
  await busy(button,'삭제 중…',()=>api('/files/'+file.id,'DELETE'));
  await refresh();
  paintPersonFiles(file.person_id);
  const el=$('#personError');el.textContent='첨부파일을 삭제했습니다.';el.hidden=false;el.classList.add('success');
 }catch(err){dialogError(err.message);}
};
const openRelationRows=new Set();
// The box of every person is made again only when the people or the script
// change: a search only picks another of them.
// 사람을 이름으로 찾아 고르는 칸(2026-12-12 사장님 요청: 사람이 많으면 고르기 칸을 뒤질 수 없음).
// 글자를 치면 칸 바로 아래에 맞는 사람이 50명까지 펼쳐지고(세대·아버지 이름을 함께 적어 동명이인을
// 가림), 화살표·Enter·마우스로 고릅니다. 고른 사람의 번호는 숨은 칸(hidden)에 둡니다.
const PICK_SHOWN=50;
let relationSearchSeen={q:null,book:null};
let relationsKept={relations:null,persons:null,list:[]};
let pickFathers={relations:null,of:new Map()};
function pickFather(id){
 if(pickFathers.relations!==book.relations){
  const of=new Map();
  for(const r of book.relations){
   if(r.kind!=='parent')continue;
   const parent=personById(r.source_id);
   if(parent&&(parent.gender==='남'||!of.has(r.target_id)))of.set(r.target_id,parent);
  }
  pickFathers={relations:book.relations,of};
 }
 return pickFathers.of.get(id)||null;
}
function makePersonPicker(box,{pool,mode,onPick,hint,onClear}){
 const input=box.querySelector('.picker-input'),hidden=box.querySelector('input[type="hidden"]'),list=box.querySelector('.picker-list');
 let shown=[],active=-1,typed=false,held='';
 const label=p=>`${bothNames(p,mode())} (${p.generation}세대)`;
 // 목록 줄은 이름과 세대만(2026-12-25 사장님: "김문수(金文秀) 25세대"만).
 const line=p=>`<strong>${esc(bothNames(p,mode()))}</strong><small>${p.generation}세대</small>`;
 const close=()=>{list.hidden=true;input.setAttribute('aria-expanded','false');active=-1;};
 const paintActive=()=>list.querySelectorAll('li[data-id]').forEach((li,i)=>{li.setAttribute('aria-selected',String(i===active));if(i===active)li.scrollIntoView({block:'nearest'});});
 const open=()=>{
  if(!book){close();return;}
  // 치기 전이나 칸을 비웠을 때는 위 인물 검색의 검색어로(있으면), 아니면 앞에서부터 보여 줍니다.
  // 전에는 칸을 지우면 위 검색어와 상관없이 처음 사람부터 모두 나왔습니다(2026-12-13 사장님: `김을?`로 찾았으면 같이).
  const q=((typed&&input.value.trim())?input.value:(hint&&hint())||'').toLowerCase().trim();
  const all=pool();
  const found=[];let total=0;
  for(const p of all){if(!q||searchMatches(p,q,true)){total++;if(found.length<PICK_SHOWN)found.push(p);}}
  shown=found;active=found.findIndex(p=>String(p.id)===hidden.value);if(active<0&&typed)active=found.length?0:-1;
  list.innerHTML=found.length
   ?found.map(p=>`<li role="option" data-id="${p.id}" aria-selected="false">${line(p)}</li>`).join('')
    +(total>found.length?`<li class="picker-more">${total.toLocaleString('ko-KR')}명 중 ${found.length}명 · 더 좁혀 입력하십시오</li>`:'')
   :`<li class="picker-more">${all.length?'맞는 사람 없음':'연결할 수 있는 인물 없음'}</li>`;
  list.hidden=false;input.setAttribute('aria-expanded','true');paintActive();
 };
 const set=id=>{
  const p=id?personById(Number(id)):null;
  hidden.value=p?String(p.id):'';
  input.value=p?label(p):'';
  typed=false;held='';
 };
 // 위 인물 검색어를 칸에 그대로 넣습니다(사람은 아직 고르지 않음). 칸을 누르면 그 글자로 찾은 사람이 나옵니다
 // (2026-12-13 사장님: 인물 목록에서 `김을?`로 찾았으면 기준 인물 칸에도 `김을?`가 있어야 관계를 빨리 잇는다).
 const query=text=>{hidden.value='';input.value=text;typed=true;held=text;};
 // 고르지 않고 벗어나면: 고른 사람이 있으면 그 사람으로, 검색어만 있으면 검색어로 돌아갑니다.
 const restore=()=>{if(!hidden.value&&held){input.value=held;typed=true;}else set(hidden.value);};
 const pick=p=>{set(p.id);close();onPick&&onPick(p);};
 input.addEventListener('focus',()=>{input.select();open();});
 // 1만 명 이상 족보는 글자마다(한글 자모마다) 찾지 않고, 치기를 멈추면 한 번 찾습니다
 // (2026-12-12 사장님: 30만 명에서 칠 때마다 끊김). 기다리는 동안은 칸 아래에 `찾는 중`.
 let waitTimer=0;
 const later=()=>{
  clearTimeout(waitTimer);
  list.innerHTML='<li class="picker-more">찾는 중…</li>';
  list.hidden=false;input.setAttribute('aria-expanded','true');shown=[];active=-1;
  waitTimer=setTimeout(()=>{waitTimer=0;if(document.activeElement===input)open();},300);
 };
 const now=()=>{if(waitTimer){clearTimeout(waitTimer);waitTimer=0;open();}};
 // 칸을 다 지우면 고른 사람도 풉니다(2026-12-25 사장님: 검색 칸을 지워도 목록이 그대로).
 input.addEventListener('input',()=>{typed=true;if(!input.value.trim()&&(hidden.value||held)){hidden.value='';held='';onClear&&onClear();}if(searchAsTyped())open();else later();});
 input.addEventListener('keydown',event=>{
  if(event.isComposing)return;
  if(event.key==='ArrowDown'||event.key==='ArrowUp'||event.key==='Enter')now();
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
   event.preventDefault();
   if(list.hidden){open();return;}
   if(shown.length){active=(active+(event.key==='ArrowDown'?1:-1)+shown.length)%shown.length;paintActive();}
  }else if(event.key==='Enter'){
   // 목록이 펼쳐져 있으면 Enter는 고르기만 하고, 칸이 든 폼을 보내지 않습니다.
   if(!list.hidden&&shown[active]){event.preventDefault();pick(shown[active]);}
   else if(!list.hidden)event.preventDefault();
  }else if(event.key==='Escape'&&!list.hidden){event.preventDefault();event.stopPropagation();clearTimeout(waitTimer);waitTimer=0;restore();close();}
 });
 // 마우스를 누르는 순간 고릅니다(칸을 벗어나는 blur보다 먼저).
 list.addEventListener('pointerdown',event=>{const li=event.target.closest('li[data-id]');if(!li)return;event.preventDefault();pick(personById(Number(li.dataset.id)));});
 // 고르지 않고 칸을 벗어나면 앞서 고른 사람으로 돌아갑니다.
 input.addEventListener('blur',()=>{setTimeout(()=>{if(document.activeElement!==input){restore();close();}},0);});
 return {set,query,get value(){return hidden.value;},input,refresh(){if(document.activeElement!==input)restore();}};
}
function renderRelations(){if(!book)return;const anchor=$('#relationForm').elements.source_id;const kept=anchor.value;
 // Whoever was searched for is the one the reader has in mind, so the form
 // starts from them rather than from the first name in the book.
 // 위 검색어가 바뀌었을 때만 그 첫 사람으로 바꿉니다. 아래 칸에서 다른 사람을 고르면 그대로 둡니다.
 const q=$('#search').value.toLowerCase().trim();
 const searchWas=relationSearchSeen.q!==undefined&&relationSearchSeen.q!==q&&!!relationSearchSeen.q;
 const fresh=q!==relationSearchSeen.q||book!==relationSearchSeen.book;
 relationSearchSeen={q,book};
 // 위 검색어가 바뀌면 그 글자를 기준 인물 칸에 그대로 넣습니다(전에는 찾은 첫 사람을 골라 넣었음).
 // 위 검색어를 다 지우면 기준 인물도 비웁니다(2026-12-25 사장님: 검색 칸을 지워도 목록이 그대로).
 if(fresh&&q)sourcePicker.query($('#search').value.trim());
 else if(!q&&searchWas)sourcePicker.set('');
 else if(!(fresh===false&&!anchor.value&&sourcePicker.input.value))sourcePicker.set(kept&&personById(Number(kept))?kept:'');
 $('#relationForm').querySelector('button').disabled=!book.persons.length;
 // A search is about one family. The book holds other branches that never meet
 // it, and listing those under a name the reader just searched for is noise.
 // Read once: the box holds every person, and asked for its value at each of
 // 23,519 people it took twelve seconds over a search.
 const chosenId=Number(anchor.value);
 const chosen=book.persons.find(p=>p.id===chosenId);
 // 기준 인물의 부모·배우자·형제자매·자녀 관계만 보입니다(2026-12-25 사장님). 조상·후손 전체는 너무 깁니다.
 // 형제자매는 같은 부모에서 내려온 줄(부모 → 형제)로 나옵니다.
 const kin=chosen?(()=>{const ups=new Set(book.relations.filter(r=>r.kind==='parent'&&r.target_id===chosen.id).map(r=>r.source_id));
  return new Set(book.relations.filter(r=>r.source_id===chosen.id||r.target_id===chosen.id||r.kind==='parent'&&ups.has(r.source_id)));})():null;
 let shown=(kin?book.relations.filter(r=>kin.has(r)):book.relations).slice();
 // The list was in the order the relations happened to be entered, so a forebear
 // registered late sat under his own descendants. It reads like the book now:
 // the oldest generation first, and each person's marriage before their issue.
 // Each relation's place is worked out once, not at every comparison, and the
 // whole book's list is kept until the book changes (514,284 relations took 1.3 s).
 if(!kin&&relationsKept.relations===book.relations&&relationsKept.persons===book.persons)shown=relationsKept.list.slice();
 else{
  const whom=new Map(book.persons.map(p=>[p.id,p]));
  const order=new Map(book.persons.map((p,index)=>[p.id,index]));
  const keyed=shown.map(link=>({link,k:[
   whom.get(link.source_id)?whom.get(link.source_id).generation:999,
   order.has(link.source_id)?order.get(link.source_id):999,
   link.kind==='spouse'?0:1,
   whom.get(link.target_id)?whom.get(link.target_id).generation:999,
   order.has(link.target_id)?order.get(link.target_id):999]}));
  keyed.sort((a,b)=>{
   const x=a.k,y=b.k;
   for(let at=0;at<x.length;at++)if(x[at]!==y[at])return x[at]-y[at];
   return 0;
  });
  shown=keyed.map(item=>item.link);
  if(!kin)relationsKept={relations:book.relations,persons:book.persons,list:shown.slice()};
 }
 $('#relationScope').hidden=!chosen;
 if(chosen)$('#relationScope').textContent=`${bothNames(chosen,headScriptMode)} 부모·배우자·형제·자녀 · 관계 ${shown.length}건 (전체 ${book.relations.length}건)`;
 // 배우자 관계에는 혼인 순서(본처·후처)를, 부모-자녀 관계에는 입양 여부를 정하는 칸을 둡니다.
 // 본처·후처는 양자처럼 체크 하나로 정합니다. 체크하지 않으면 본처, 체크하면 후처이고,
 // 후처가 여럿이면 등록한 순서대로 섭니다. 예전에 둘째·셋째로 정한 기록은 후처로 읽힙니다.
 const detail=r=>r.kind==='spouse'
  ?`<label class="relation-detail" title="첫 부인과 사별·이혼한 뒤 다시 혼인한 배우자이면 체크합니다. 족보책과 가계도에서 본처 다음 자리에 섭니다."><input type="checkbox" data-later="${r.id}"${(r.marriage_order||0)>=2?' checked':''}> 후처(둘째 이후 부인)</label>`
  :`<label class="relation-detail" title="친자식이 아니라 대를 잇기 위해 양자·양녀로 들인 경우에만 체크합니다. 체크하면 가계도와 족보책에 양자로 표시됩니다."><input type="checkbox" data-adopted="${r.id}"${r.adopted?' checked':''}> 양자·양녀(입양)</label>`;
 // 두 칸은 특별한 경우에만 쓰므로 평소에는 접어 두고, 정해 둔 것만 작은 표시로 보여 줍니다.
 // [자세히]를 누른 줄만 펼치며, 펼친 줄은 다시 그려도 펼친 채로 둡니다.
 const badge=r=>r.kind==='spouse'
  ?((r.marriage_order||0)>=2?'<em class="relation-badge">후처</em>':'')
  :(r.adopted?'<em class="relation-badge">양자·양녀</em>':'');
 // 후처 표시는 한 사람이 배우자를 둘 이상 두었을 때(또는 이미 후처로 적혀 있을 때)만 보입니다.
 const spouseCount=new Map();
 for(const r of book.relations)if(r.kind==='spouse')for(const id of [r.source_id,r.target_id])spouseCount.set(id,(spouseCount.get(id)||0)+1);
 const hasDetail=r=>r.kind!=='spouse'||(spouseCount.get(r.source_id)||0)>1||(spouseCount.get(r.target_id)||0)>1||(r.marriage_order||0)>=2;
 const row=r=>{
  const open=openRelationRows.has(r.id)&&hasDetail(r);
  return `<div class="relation-row"><span>${esc(relationName(r.source_id))} ${r.kind==='parent'?'→ 자녀':'↔ 배우자'} ${esc(relationName(r.target_id))}${badge(r)}</span>`
   +(open?detail(r):'')
   +`<span class="relation-actions">`+(hasDetail(r)?`<button type="button" class="secondary" data-relation-more="${r.id}" aria-expanded="${open}" title="${r.kind==='spouse'?'후처 표시하기':'양자·양녀(입양) 표시하기'}">${open?'접기':'자세히'}</button>`:'')
   +`<button class="secondary" data-relation="${r.id}">관계 삭제</button></span></div>`;
 };
 const list=$('#relationList');
 // 관계 목록은 기준 인물을 찾아 고른 때만 그 사람의 직계 관계를 보입니다. 고르지 않으면 목록을 두지 않습니다
 // (2026-12-25 손님 메일·사장님: 가계도 아래 목록이 너무 김, 검색해서 나오는 것만).
 if(!chosen){dropPager(list);list.innerHTML='';}
 else if(!shown.length){
  dropPager(list);
  list.innerHTML=book.persons.length<2?'<p class="muted">인물 2명 이상 등록 후 관계 지정 가능</p>':'<p class="muted">등록된 관계 없음</p>';
 }else showInPages(list,shown,row,nodes=>bindRelationRows(nodes,spouseCount),'relations','건');
 renderLoose();}
// The buttons and boxes of the relation rows just drawn.
function bindRelationRows(nodes,spouseCount){
 nodesIn(nodes,'[data-relation]').forEach(b=>b.onclick=run(async()=>{const links=parentLinksWith(book.relations.find(x=>x.id===Number(b.dataset.relation)));if(!links.length)return;if(!await ask(links.length>1?`${parentLinksText(links)} 관계 함께 삭제 · 인물 기록은 유지`:'가족 관계만 삭제 · 인물 기록은 유지','삭제'))return;const note=cutDoneText(links);await deleteRelationLinks(links);await refresh();message(note);}));
 nodesIn(nodes,'[data-relation-more]').forEach(b=>b.onclick=()=>{
  const id=Number(b.dataset.relationMore);
  if(openRelationRows.has(id))openRelationRows.delete(id);else openRelationRows.add(id);
  renderRelations();
 });
 nodesIn(nodes,'[data-later]').forEach(box=>box.onchange=run(async()=>{
  const r=book.relations.find(x=>x.id===Number(box.dataset.later));
  // 후처의 자리: 배우자가 더 많은 쪽(남편)의 다른 후처들 다음. 본처로 되돌리면 1.
  const host=(spouseCount.get(r.source_id)||0)>=(spouseCount.get(r.target_id)||0)?r.source_id:r.target_id;
  const later=book.relations.filter(x=>x.kind==='spouse'&&x.id!==r.id&&(x.source_id===host||x.target_id===host)&&(x.marriage_order||0)>=2);
  const order=box.checked?2+later.length:1;
  await api('/relations/'+r.id,'PUT',{marriage_order:order});await refresh();
  message(box.checked?'후처로 표시했습니다.':'본처로 표시했습니다.');
 }));
 nodesIn(nodes,'[data-adopted]').forEach(box=>box.onchange=run(async()=>{await api('/relations/'+box.dataset.adopted,'PUT',{adopted:box.checked});await refresh();message(box.checked?'입양으로 표시했습니다.':'입양 표시를 없앴습니다.');}));
}
// 이어지지 않은 사람: 옛 족보는 빠진 쪽, 잘못 옮긴 곳이 흔해서, 사진 판독·불러오기·직접 입력
// 어느 길로 들어와도 부모와 끊겨 가계도에서 따로 떨어진 사람이 생깁니다. 그런 사람을 모아
// 보여 주고, 기존 "가족 관계" 등록 창(addRelative)으로 바로 잇게 합니다.
const SET_ASIDE='[불러올 때 뺀 관계]';
function hiddenLooseKey(){return 'jocbo.loose.hidden.'+(book?book.id:'');}
function hiddenLoose(){try{return new Set(JSON.parse(localStorage.getItem(hiddenLooseKey())||'[]'));}catch{return new Set();}}
function saveHiddenLoose(ids){try{localStorage.setItem(hiddenLooseKey(),JSON.stringify([...ids]));}catch{}}
function loosePeople(){
 const persons=book.persons,byId=new Map(persons.map(p=>[p.id,p]));
 const parents=new Map(),children=new Map(),mates=new Map();
 const push=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value);};
 for(const r of book.relations){
  if(!byId.has(r.source_id)||!byId.has(r.target_id))continue;
  if(r.kind==='parent'){push(parents,r.target_id,r.source_id);push(children,r.source_id,r.target_id);}
  else{push(mates,r.source_id,r.target_id);push(mates,r.target_id,r.source_id);}
 }
 const order=new Map(persons.map((p,i)=>[p.id,i]));
 const orphan=persons.filter(p=>!parents.has(p.id));
 // 시집·장가온 사람(配·繼配·壻)은 가계도·족보책과 같은 판단(spouseHosts)으로 뺍니다. 전에는 부부가 둘 다
 // 부모가 없으면 여자 쪽을 뺐습니다. 그래서 부모에게서 뗀 딸(金順熙)은 빠지고 사위(金熙旋)가 "부모 없음"으로
 // 올라왔습니다(2026-12-26 사장님).
 const {hostOf}=spouseHosts();
 const guest=p=>hostOf.has(p.id);
 const heads=orphan.filter(p=>!guest(p));
 // 맨 윗대 조상: 자손이 가장 많은 줄기의 맨 위 사람(같으면 세가 높고 먼저 적힌 사람).
 const issue=p=>{
  const seen=new Set([p.id]),todo=[p.id,...(mates.get(p.id)||[])];
  while(todo.length){const id=todo.pop();for(const c of children.get(id)||[])if(!seen.has(c)){seen.add(c);todo.push(c,...(mates.get(c)||[]));}}
  return seen.size;
 };
 const counted=heads.map(p=>({p,n:issue(p)}));
 counted.sort((a,b)=>b.n-a.n||a.p.generation-b.p.generation||order.get(a.p.id)-order.get(b.p.id));
 const top=counted.length?counted[0].p.id:null;
 const list=[];
 for(const {p} of counted){
  if(p.id===top)continue;
  const alone=!(mates.get(p.id)||[]).length&&!(children.get(p.id)||[]).length;
  // 혼자 떨어진 "○씨" 부인은 남편과 이어야 하므로 배우자 잇기를 권합니다.
  const wife=alone&&p.gender!=='남'&&/[씨氏]$/.test(p.korean_name||'');
  // 배우자에게서 뗀 사람(DB 기록)은 가계도와 같게 배우자 잇기를 권합니다(2026-12-26 사장님).
  const mateOut=!(mates.get(p.id)||[]).length&&spouseOut().has(p.id);
  list.push({person:p,why:alone?'관계 없음':'부모 없음',kind:wife||mateOut?'spouse':'parent'});
 }
 // 불러올 때 뺀 관계가 기록 칸에 남은 사람.
 for(const p of persons){
  const lines=(p.note||'').split('\n').filter(line=>line.startsWith(SET_ASIDE));
  for(const line of lines){
   const rest=line.slice(SET_ASIDE.length).trim();
   const kind=rest.startsWith('배우자')?'spouse':rest.startsWith('자녀')?'child':'parent';
   list.push({person:p,why:'불러올 때 뺀 관계: '+rest,kind,line});
  }
 }
 return list;
}
function renderLoose(){
 const box=$('#looseBox');
 if(!book||book.persons.length<2){box.hidden=true;box.innerHTML='';return;}
 const hidden=hiddenLoose();
 const all=loosePeople();
 const items=all.filter(item=>!hidden.has(item.line?`${item.person.id}:${item.line}`:String(item.person.id)));
 const tucked=all.length-items.length;
 if(!items.length&&!tucked){box.hidden=true;box.innerHTML='';return;}
 const closed=box.dataset.closed==='1';
 const WORD={parent:'부모 잇기',spouse:'배우자 잇기',child:'자녀 잇기'};
 box.hidden=false;
 box.innerHTML=`<div class="loose-head"><strong>${items.length?`⚠ 관계선 없는 인물 ${items.length}명`:'관계선 없는 인물 없음'}</strong>`
  +`<button type="button" class="secondary" data-loose-toggle>${closed?'펼치기':'접기'}</button></div>`
  +(closed?'':`<p class="muted">부모·배우자와 이어지지 않은 인물</p>`
  +items.map((item,i)=>`<div class="loose-row"><span><b>${esc(bothNames(item.person,headScriptMode))}</b> · ${item.person.generation}세대 · ${esc(item.why)}</span>`
   +`<span class="loose-actions"><button type="button" data-loose-link="${i}">${WORD[item.kind]}</button>`
   +(item.line?`<button type="button" class="secondary" data-loose-done="${i}" title="기록 칸에서 이 표시를 지웁니다">고쳤음</button>`
     :`<button type="button" class="secondary" data-loose-tree="${i}" title="가계도의 이 인물 자리로 이동">가계도 보기</button>`)
   +'</span></div>').join('')
  +(tucked?`<p class="muted">목록에서 숨긴 사람 ${tucked}명 · <button type="button" class="link-button" data-loose-unhide>다시 보이기</button></p>`:''));
 box.querySelector('[data-loose-toggle]').onclick=()=>{box.dataset.closed=closed?'':'1';renderLoose();};
 box.querySelectorAll('[data-loose-link]').forEach(b=>b.onclick=()=>{
  const item=items[Number(b.dataset.looseLink)];
  sourcePicker.set(item.person.id);
  $('#relationForm').elements.kind.value=item.kind;
  addRelative(item.kind,item.person.id,true);
 });
 // [목록에서 숨기기] 자리에 [가계도 보기]를 둡니다(2026-12-26 사장님: 가계도에서 바로 부모를 잇게). 인물 창의 [가계도 위치로 이동]처럼 가계도에서 그 사람을 가운데에 둡니다.
 // 전에 숨긴 사람은 아래 [다시 보이기]로 그대로 되돌릴 수 있습니다.
 box.querySelectorAll('[data-loose-tree]').forEach(b=>b.onclick=run(async()=>{
  const id=items[Number(b.dataset.looseTree)].person.id;
  // [인물 목록]으로 돌아오면 이 칸을 보던 높이로 되돌립니다(2026-12-26 사장님: 긴 목록에서는 가계도의 높이에 머물러 칸이 화면 밖).
  if(view==='people')looseReturnY=scrollY;
  if(view!=='tree'){if(!await leaveEdits())return;view='tree';await drawing(render);}
  const now=book.persons.find(p=>p.id===id);
  if(!now)return;
  markFound(now,'[data-tree-person]');
  treeNameDragMark(now);
 }));
 box.querySelectorAll('[data-loose-done]').forEach(b=>b.onclick=run(async()=>{
  const item=items[Number(b.dataset.looseDone)],p=item.person;
  const note=(p.note||'').split('\n').filter(line=>line!==item.line).join('\n');
  const fields=['korean_name','hanja_name','bon_gwan','generation','gender','birth_date','death_date','birth_cal','death_cal'];
  await api('/persons/'+p.id,'PUT',{...Object.fromEntries(fields.map(f=>[f,p[f]])),note});
  await refresh();message(`${p.korean_name} — 뺀 관계 표시 삭제 완료`);
 }));
 const unhide=box.querySelector('[data-loose-unhide]');
 if(unhide)unhide.onclick=()=>{saveHiddenLoose(new Set());renderLoose();};
}
// 한 사람의 배우자 관계들을 혼인 순서대로 세웁니다(backend/exchange.py in_marriage_order와 같은 규칙).
// 혼인 순서를 정한 관계는 그 순서를, 정하지 않은 관계(0)는 그 사람의 배우자 가운데 등록한 순서를 씁니다.
function inMarriageOrder(links){
 return links.slice().sort((a,b)=>a.id-b.id).map((link,index)=>({link,rank:link.marriage_order||index+1}))
  .sort((a,b)=>a.rank-b.rank||a.link.id-b.link.id).map(item=>item.link);
}
function adoptedIds(){return new Set(book.relations.filter(r=>r.kind==='parent'&&r.adopted).map(r=>r.target_id));}
// One person's line: up through their forebears, down through their issue, and
// whoever married into either. Not their forebears' other children, which is
// where a separate branch of the book would come in.
function directLine(id){
 const up=new Set([id]),down=new Set([id]);
 const parents=book.relations.filter(r=>r.kind==='parent');
 for(let pass=0;pass<book.persons.length;pass++){
  let grew=false;
  for(const r of parents){
   if(up.has(r.target_id)&&!up.has(r.source_id)){up.add(r.source_id);grew=true;}
   if(down.has(r.source_id)&&!down.has(r.target_id)){down.add(r.target_id);grew=true;}
  }
  if(!grew)break;
 }
 const kin=new Set([...up,...down]);
 for(const r of book.relations){
  if(r.kind!=='spouse')continue;
  if(kin.has(r.source_id))kin.add(r.target_id);
  else if(kin.has(r.target_id))kin.add(r.source_id);
 }
 return kin;
}
// 부모 → 자녀 and 배우자 ↔ 배우자 were the only two shapes this form could make,
// and it could not make a sibling at all. All four are on the list now, and the
// button opens the same registration the tree cards use, already set to the one
// that was picked — so a new person can be entered or an existing one chosen.
// Choosing someone in the box narrows the list to them at once.
const sourcePicker=makePersonPicker($('#relationForm .person-picker'),{
 pool:()=>book?inBookOrder(book.persons):[],mode:()=>headScriptMode,onPick:()=>renderRelations(),onClear:()=>renderRelations(),
 hint:()=>$('#search').value});
$('#relationForm').onsubmit=e=>{
 e.preventDefault();
 const form=$('#relationForm'),id=Number(form.elements.source_id.value);
 if(!id){message('기준 인물 선택 필요','error');return;}
 addRelative(form.elements.kind.value,id);
};
// 인쇄 미리보기(2026-12-12 사장님 요청): 인쇄 단추를 누르면 브라우저의 흰 인쇄 창이 바로
// 뜨지 않고, 앱 안의 레이어 팝업에 인쇄될 장이 먼저 보입니다. 테두리가 있고 맨 위 오른쪽에
// × 닫기가 있으며(Esc도), [인쇄 / PDF 저장]을 눌러야 브라우저 인쇄 창이 열립니다.
// 인쇄 창 하나에서 끝납니다(2026-12-12 사장님: 창 위에 창 금지). 설치판은 프로그램이
// 직접 PDF를 만들어 다운로드 폴더에 저장하거나 고른 프린터로 보내므로 브라우저 인쇄 창은
// 뜨지 않습니다(backend/printing.py). 그렇게 할 수 없는 곳에서만 브라우저 인쇄를 씁니다.
let printLayerKind=null,printDirect=null,printJob=null,printTimer=null;
function printStatus(text,tone=''){
 const el=$('#printStatus'),changed=el.textContent!==text;
 el.textContent=text;el.className='print-status'+(tone?' '+tone:'');
 // 장을 만드는 동안 왼쪽 아래에 뜨는 진행 카드가 이 안내(`저장했습니다` 등)를 가리면, 왼쪽 칸을 올려
 // 카드 위에 보이게 합니다(2026-12-13 사장님). 가려지지 않았으면 읽는 자리를 건드리지 않습니다.
 // 안내 아래의 [폴더 열기] 단추가 나타난 뒤에 재고, 가려졌으면 칸을 끝까지 내립니다(칸 아래에 카드 높이만큼
 // 빈자리가 있어, 끝까지 내리면 안내와 단추가 카드 바로 위에 옵니다).
 if(changed&&text)requestAnimationFrame(()=>{
  const card=document.body.classList.contains('print-making')&&$('#printLayer .print-wait');
  const side=el.closest('.print-layer-side');
  if(card&&side&&el.getBoundingClientRect().bottom>card.getBoundingClientRect().top-12)side.scrollTop=side.scrollHeight;
 });
}
function printMadeSheets(){
 // 족보책은 만든 장 수로: 화면에는 지금 부분의 장만 있습니다.
 return printLayerKind==='book'?(document.querySelector('#view .book-sheet')?bookMadeCount:0):(document.querySelector('.tree-print-pages')?.children.length||0);
}
// 장이 보이기 시작하면 다 만들기 전에도 인쇄·PDF를 누를 수 있습니다(만든 장까지). 배율도 바꿀 수 있고,
// 바꾸면 하던 것은 멈추고 새 배율로 다시 만듭니다.
function printEarly(){
 if(!printMaking||printJob)return;
 printBusy(false);
 printStatus(printLayerKind==='tree'?'':'지금 누르면 그때까지 만든 장까지만 인쇄하거나 PDF로 만듭니다.');
}
function printBusy(on){
 $('#printDo').disabled=$('#printPdf').disabled=on;
 document.querySelectorAll('.print-layer-side select,.print-layer-side input').forEach(el=>{el.disabled=on;});
 $('#printScale').disabled=$('#printGens').disabled=on;
}
let printersAsked=null;
async function printLoadPrinters(){
 // Asked once; the list takes Windows a second or two.
 printersAsked=printersAsked||api('/print/printers').then(found=>found,()=>false);
 // 처음 한 번은 윈도우가 프린터 목록을 1~2초 걸려 줍니다. 그동안 빈 칸 대신 찾는 중이라고 적습니다(2026-12-23 사장님: 깜빡임).
 if(!$('#printPrinter').dataset.filled)$('#printPrinter').innerHTML='<option value="">프린터를 찾는 중…</option>';
 printDirect=await printersAsked;
 const direct=!!printDirect;
 const none=!direct||!printDirect.printers.length;
 // 프린터에 물을 수 없는 곳(웹 공유 등 브라우저)에서도 매수·색·페이지는 이 창에서 고릅니다. 고른 장만, 매수만큼,
 // 흑백이면 흑백으로 만들어 브라우저 인쇄 창에 넘깁니다(printInBrowser, 2026-12-24 사장님).
 $('#printPrinterBox').hidden=none;
 $('#printCopiesBox').hidden=$('#printPagesBox').hidden=false;
 // 브라우저 인쇄에도 양면 칸을 둡니다. 자동 양면은 브라우저 인쇄 창에서 고르고, 양면 수동은 이 앱이 홀수 장·짝수 장을
 // 두 번에 나눠 브라우저 인쇄 창을 엽니다(2026-12-24 사장님: 웹 공유에 양면 수동이 없었음).
 if(none){
  $('#printTrayBox').hidden=true;$('#printColorBox').hidden=false;$('#printDuplexBox').hidden=false;
  if(!$('#printDuplex').dataset.browser){$('#printDuplex').dataset.browser='1';try{$('#printDuplex').value=localStorage.getItem(manualDuplexKey())==='1'?'manual':'simplex';}catch{}}
 }
 paintBookDuplex();
 // 프린터를 물을 수 없는 곳(공유 화면 등 브라우저)에서는 빈 칸 대신 어디서 고르는지 알립니다(2026-12-23 사장님).
 $('#printBrowserNote').hidden=!none;
 if(direct){
  const list=printDirect.printers;
  if(!$('#printPrinter').dataset.filled){
   $('#printPrinter').dataset.filled='1';
   $('#printPrinter').innerHTML=list.map(p=>`<option value="${esc(p.name)}"${p.default?' selected':''}>${esc(p.name)}</option>`).join('');
   printLoadCaps();
  }
  $('#printDo').hidden=!list.length||!printDirect.printer_tool;
 }else $('#printDo').hidden=false;
}
// What the chosen printer can do — colour, both sides, which tray — as its
// driver says, with its own settings chosen to begin with. What it cannot do
// is not offered.
const printCaps={};
async function printLoadCaps(){
 const name=$('#printPrinter').value;
 if(!name)return;
 printCaps[name]=printCaps[name]||api('/print/printer?name='+encodeURIComponent(name)).catch(()=>null);
 if(!$('#printTray').options.length)$('#printTray').innerHTML='<option value="">찾는 중…</option>';
 const caps=await printCaps[name];
 if($('#printPrinter').value!==name)return;
 $('#printColorBox').hidden=!caps?.color;
 $('#printColor').value=caps?.color_on===false?'monochrome':'color';
 $('#printDuplexBox').hidden=!caps?.duplex;
 $('#printDuplex').value=caps?.duplex_on||'simplex';
 try{if(caps?.duplex&&localStorage.getItem(manualDuplexKey())==='1')$('#printDuplex').value='manual';}catch{}
 const trays=caps?.trays||[];
 $('#printTrayBox').hidden=trays.length<2;
 $('#printTray').innerHTML='<option value="">프린터 기본</option>'+trays.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
 paintBookDuplex();
}
$('#printPrinter').onchange=printLoadCaps;
// 족보책을 양면 (긴 쪽으로 넘김)으로 찍으면 짝수 장의 제목 줄을 오른쪽에(ux.css html.book-duplex). 미리보기에도 바로 보입니다.
const bookDuplexOn=()=>printLayerKind==='book'&&!$('#printDuplexBox').hidden&&['duplexlong','manual'].includes($('#printDuplex').value);
// 양면 수동(2026-12-24 사장님: 프린터가 수동 양면이라 뒷면이 빠짐): 한쪽 면을 찍고 확인 창을 띄운 뒤 나머지 면을 찍습니다.
// 프린터마다 고른 것을 기억합니다.
const manualDuplexKey=()=>'jocbo.printDuplexManual.'+$('#printPrinter').value;
const manualDuplexOn=()=>!$('#printDuplexBox').hidden&&$('#printDuplex').value==='manual';
// 양면 칸 아래에 넘기는 모양 그림(2026-12-24 사장님: 아래한글처럼 그림이 없어 헷갈림).
const DUPLEX_PAGE=(x,y,w,h,n)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="#fffdf6" stroke="#7a5a2e" stroke-width="1.4"/><text x="${x+w/2}" y="${y+h/2+4}" text-anchor="middle" font-size="11" font-weight="700" fill="#7a5a2e">${n}</text>`;
const DUPLEX_PICS={
 duplexlong:['책처럼 옆으로 넘김',`<svg viewBox="0 0 70 46" width="70" height="46" aria-hidden="true">${DUPLEX_PAGE(36,10,24,32,1)}${DUPLEX_PAGE(8,10,24,32,2)}<path d="M50 7 Q34 -1 18 7" fill="none" stroke="#b0802e" stroke-width="1.6"/><path d="M18 7 l5.5 -3.2 M18 7 l5.2 2.6" stroke="#b0802e" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`],
 manual:['한쪽 면 인쇄 후 종이를 뒤집어 넣기',null],
 duplexshort:['달력처럼 위로 넘김',`<svg viewBox="0 0 70 46" width="70" height="46" aria-hidden="true">${DUPLEX_PAGE(27,24,17,20,1)}${DUPLEX_PAGE(27,2,17,20,2)}<path d="M50 36 Q60 23 50 10" fill="none" stroke="#b0802e" stroke-width="1.6"/><path d="M50 10 l0.4 6 M50 10 l5.4 2.6" stroke="#b0802e" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`]
};
function paintBookDuplex(){
 document.documentElement.classList.toggle('book-duplex',bookDuplexOn());
 const value=$('#printDuplex').value,pic=DUPLEX_PICS[value]&&[DUPLEX_PICS[value][0],DUPLEX_PICS[value][1]||DUPLEX_PICS.duplexlong[1]],box=$('#printDuplexPic');
 box.hidden=$('#printDuplexBox').hidden||!pic;
 box.innerHTML=pic?`${pic[1]}<span>${pic[0]}</span>`:'';
}
$('#printDuplex').addEventListener('change',()=>{
 try{if($('#printDuplex').value==='manual')localStorage.setItem(manualDuplexKey(),'1');else localStorage.removeItem(manualDuplexKey());}catch{}
 paintBookDuplex();
});
// The sheet in the middle of the preview: 현재 페이지.
function printCurrentSheet(){
 const tree=printLayerKind==='tree';
 const frame=document.querySelector(tree?'.tree-print-pages':'.zoom-scroll');
 // 1만 장이 넘는 족보책은 지금 부분만 펼쳐 두고 나머지 묶음은 접어 둡니다(book-off). 접힌 장은 자리가
 // 0으로 재어져 첫 장을 보고 있어도 마지막 장(46,524장)이 현재 페이지로 나왔습니다(2026-12-13 사장님).
 if(!frame)return 0;
 const box=frame.getBoundingClientRect(),mid=box.top+box.height/2;
 const middle=list=>{let lo=0,hi=list.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(list[m].getBoundingClientRect().top<=mid)lo=m;else hi=m-1;}return list[lo];};
 if(tree){
  const sheets=[...document.querySelectorAll('.tree-print-pages .tree-page')];
  return sheets.length?sheets.indexOf(middle(sheets))+1:0;
 }
 // 지금 부분의 묶음 가운데 화면 가운데 것을 먼저 찾고, 그 안에서 장을 찾습니다.
 const groups=document.querySelectorAll('#view .book-group:not(.book-off)');
 if(!groups.length)return 0;
 const group=middle(groups);
 const sheets=group.querySelectorAll(':scope > .book-sheet');
 return sheets.length?Number(middle(sheets).dataset.no)||0:0;
}
let printCurrentWaiting=false;
function printShowCurrent(){
 if(printCurrentWaiting)return;
 printCurrentWaiting=true;
 requestAnimationFrame(()=>{
  printCurrentWaiting=false;
  if(!printLayerKind||document.body.classList.contains('print-waiting'))return;
  const n=printCurrentSheet();
  $('#printCurrentNo').textContent=n?`(${n}장)`:'';
  if(printLayerKind==='tree')treePreviewMore(n);
 });
}
document.addEventListener('scroll',event=>{
 if(printLayerKind&&event.target instanceof Element&&event.target.matches('.zoom-scroll,.tree-print-pages'))printShowCurrent();
},true);
let printWaitTimer=null;
// 끝날 시각: 오후 9:42
function clockAt(ms){return new Date(ms).toLocaleTimeString('ko-KR',{hour:'numeric',minute:'2-digit'});}
// 족보책: 지금까지 잰 사람의 비율로 남은 시간과 끝날 시각을 어림합니다(5초 지나고 2% 넘게 했을 때부터).
function bookLeft(sec){
 const {done,total}=bookWork;
 if(sec<5||!total||done/total<0.02)return '';
 const left=Math.max(1,Math.round(sec*(total-done)/done));
 return ` · 약 ${left>=60?Math.ceil(left/60)+'분':left+'초'} 남음(${clockAt(Date.now()+left*1000)}쯤 끝남)`;
}
// 가계도 인쇄는 시작할 때 인원으로 어림한 시간을 보이지 않습니다(2026-12-13 사장님: 10초라더니
// 1분 넘게 걸림 — 배율·표시 항목·PC마다 걸리는 시간이 크게 달라 인원만으로는 맞힐 수 없음).
// 실제로 나아간 비율로 남은 시간을 매초 다시 셉니다(treePrintLeft).
// 만드는 중에 화면에 넘겨 주는 진행: 갈래로 나눈 인원(앞 절반), 장마다 배치한 수(뒤 절반).
let treePrintWork={people:0,placed:0,tiles:0,tilesDone:0};
function treePrintLeft(sec){
 const w=treePrintWork;
 const f=w.stream?Math.min(1,w.placed/w.people):w.people?0.5*Math.min(1,w.placed/w.people)+(w.tiles?0.5*w.tilesDone/w.tiles:0):(w.tiles?w.tilesDone/w.tiles:0);
 // 30만 명은 3%까지 1분이 넘어 그동안 `남은 시간을 재는 중…`만 보였습니다(2026-12-13 사장님).
 // 조금이라도 나아갔으면 10초 뒤부터 보입니다(처음 어림은 거칠고 갈수록 맞아 갑니다).
 if(sec<10||f<0.002)return '';
 const left=Math.max(1,Math.round(sec*(1-f)/f));
 return ` · ${Math.round(f*100)}% · 약 ${left>=60?Math.ceil(left/60)+'분':left+'초'} 남음(${clockAt(Date.now()+left*1000)}쯤 끝남)`;
}
function printWaitStart(kind){
 // 인쇄할 장을 만드는 동안: 족보책은 만든 장 수와 지난 초를, 가계도는(한 번에 셈하느라 그동안 숫자를
 // 바꿀 수 없어) 인원으로 어림한 시간을 미리 알립니다(2026-12-12 사장님: 30만 명은 오래 걸리는데 표시가 없음).
 const people=book?.persons?.length||0,started=Date.now();
 bookMadeCount=0;
 const tick=()=>{
  if(printLayerKind!==kind||!printMaking){clearInterval(printWaitTimer);return;}
  const sec=Math.floor((Date.now()-started)/1000),passed=sec>=2?` · ${sec>=60?Math.floor(sec/60)+'분 ':''}${sec%60}초 지남`:'';
  // 족보책 미리보기의 카드와 같은 두 줄: 무엇을 하는지, 그리고 만든 장 수 · % · 남은 시간(모르면 지난 시간).
  // 배율을 바꾼 뒤 새 장이 보이기 전에는 뒤에 남은 장(바꾸기 전 배율)을 세지 않습니다.
  const made=kind==='tree'?(document.body.classList.contains('print-rescale')?0:printMadeSheets()):bookMadeCount;
  const left=(kind==='tree'?(treePrintPaused?treePrintLeft(sec).replace(/ · 약 .*$/,''):treePrintLeft(sec)):((total,done)=>(total&&done/total>=0.02?` · ${Math.floor(done/total*100)}%`:'')+bookLeft(sec))(bookWork.total,bookWork.done)).replace(/\(.*\)/,'');
  const detail=`${made?`${made.toLocaleString('ko-KR')}장까지 완료`:''}${left||passed||''}${!left&&kind==='tree'&&!treePrintPaused&&sec>=2?' · 남은 시간을 재는 중…':''}`.replace(/^ · /,'');
  const text=$('#printWaitText');
  text.innerHTML=`<strong>${kind==='tree'?'가계도':'족보책'} 페이지 생성 중</strong><span>${esc(detail)}</span>`;
 };
 clearInterval(printWaitTimer);printWaitTimer=setInterval(tick,1000);tick();
}
// 인쇄할 장을 아직 만드는 중인지(대기 화면을 걷은 뒤에도 끝날 때까지 참).
let printMaking=false;
// 인쇄 창 [한글 | 漢字]: 누르기를 멈출 때까지 기다리는 타이머와, 지금 장에 그려진 표기.
let printScriptTimer=0,printScriptDrawn='';
// 족보책 인쇄 창의 [책 본문 인쇄] 본문(처음), [책 표지 인쇄] · 표지 · 속지 · 뒷지. 표지·속지·뒷지는 한 장만 따로
// 미리보고 인쇄합니다. 족보책의 장·쪽 수는 그대로입니다(2026-12-24 사장님, 손님 요청 6-나).
let printWhat='book',printBookBusy=null,printBookCount=0,printBookSpot=null;
const HANJA_DIGIT='〇一二三四五六七八九';
function hanjaNumber(n){
 if(n<=0||n>99)return String(n).replace(/\d/g,d=>HANJA_DIGIT[d]);
 const t=Math.floor(n/10),o=n%10;
 return (t?(t>1?HANJA_DIGIT[t]:'')+'十':'')+(o?HANJA_DIGIT[o]:'');
}
function coverParts(what){
 const hangul=scriptMode==='hangul',raw=v=>String(v||'').trim();
 const named=raw(book.bon_gwan)&&raw(book.clan_name)&&raw(book.branch_name);
 // 한글 보기는 말마다 읽습니다(例示派 → 예시파; 이어 읽으면 "례시파").
 // 표지 제목은 적은 그대로 씁니다. 譜를 저절로 붙이지 않습니다
 // (2026-12-26: 파명 "…家乘"에 譜가 더 붙어 띠를 넘침. 家乘·世譜·族譜처럼 끝말은 족보마다 달라 칸에 적은 대로 둠).
 // 본관·성씨·파명 칸에 앞 칸 글자를 다시 적은 족보(예: 파명 "金海金氏例示派", 본관 "金海金氏")도 氏·본관이 두 번 나오지 않게 합칩니다
 // (2026-12-25 사장님: 氏도 중복 제거). 앞 글의 끝과 뒤 칸의 처음이 두 글자 이상 같으면 그만큼 한 번만 씁니다.
 // 한 글자만 같은 것은 합치지 않습니다(尙州+周 → 상주+주: 성씨가 빠지면 안 됨).
 const glue=(sum,part)=>{if(!part)return sum;for(let k=Math.min(sum.length,part.length);k>=2;k--)if(sum.endsWith(part.slice(0,k)))return sum+part.slice(k);return part.includes(sum)&&sum?part:sum+part;};
 const joined=[book.bon_gwan,book.clan_name,book.branch_name].map(v=>hangul?scriptText(raw(v)):raw(v)).reduce(glue,'');
 // 인쇄 창에서 적은 표지·속지 제목이 있으면 그것을 적은 그대로 씁니다(2026-12-30 사장님, 손님 문의: 표지와 속지가 같게 나옴).
 // 속지 제목이 비면 표지와 같은 제목, 표지 제목도 비면 전처럼 본관·성씨·파명(없으면 족보명).
 const own=what==='inner'?raw(book.inner_title)||raw(book.cover_title):what==='front'?raw(book.cover_title):'';
 const title=own?scriptText(own):named?joined:scriptText(raw(book.title));
 const v=raw(book.volume),num=/^\d+$/.test(v)?Number(v):0;
 const volume=!v?'':hangul?(num?`${num}권`:scriptText(v)):num?`卷${hanjaNumber(num)}`:v;
 const founder=raw(book.founder)?(hangul?'시조 ':'始祖 ')+scriptText(raw(book.founder)):'';
 const now=new Date(),y=now.getFullYear(),m=now.getMonth()+1;
 const ganji='甲乙丙丁戊己庚辛壬癸'[(y-4)%10]+'子丑寅卯辰巳午未申酉戌亥'[(y-4)%12];
 const date=!printDate?'':hangul?`${y}년 ${m}월`:`${String(y).replace(/\d/g,d=>HANJA_DIGIT[d])}年 ${ganji} ${hanjaNumber(m)}月`;
 return {title,volume,founder,date};
}
function coverPageHTML(what){
 const {title,volume,founder,date}=coverParts(what),len=[...title].length||1;
 if(what==='back')return '<section class="cover-page cover-old" data-no="1"></section>';
 // 겉표지 띠(안 높이 183mm)에 제목과 권 표시가 함께 들어가게 글자 크기를 줄입니다(권 글자 7.5mm, 줄 간격 1.06).
 if(what==='front')return `<section class="cover-page cover-old" data-no="1"><div class="cover-slip"><b style="font-size:${Math.min(14,(183-(volume?[...volume].length*7.5*1.06+8:0))/(len*1.06)).toFixed(2)}mm">${esc(title)}</b>${volume?`<span>${esc(volume)}</span>`:''}</div></section>`;
 return `<section class="cover-page cover-inner" data-no="1"><div class="cover-frame"></div><div class="cover-main"><b style="font-size:${Math.min(19,(volume?176-[...volume].length*8.6:190)/(len*1.07)).toFixed(2)}mm">${esc(title)}</b>${volume?`<span class="cover-vol">${esc(volume)}</span>`:''}</div>`
  +`<div class="cover-foot">${founder?`<p>${esc(founder)}</p>`:''}${date?`<p>${esc(date)}</p>`:''}</div></section>`;
}
function coverPagesPut(what){
 document.querySelector('.cover-print-pages')?.remove();
 document.body.classList.toggle('print-cover',what!=='book');
 if(what==='book')return;
 const box=document.createElement('div');box.className='cover-print-pages';box.innerHTML=coverPageHTML(what);
 $('#view').append(box);
 coverFit();
 paintCoverTitleHint();
}
// 미리보기에서는 한 장이 칸 안에 다 보이게 줄입니다(인쇄·PDF 크기는 그대로).
function coverFit(){
 const box=document.querySelector('.cover-print-pages'),page=box?.querySelector('.cover-page');
 if(!box||!page||!document.body.classList.contains('print-preview'))return;
 page.style.zoom='';
 const fit=Math.min(1,(box.clientHeight-48)/page.offsetHeight,(box.clientWidth-48)/page.offsetWidth);
 if(fit>0)page.style.zoom=String(fit);
}
window.addEventListener('resize',coverFit);
function paintPrintWhat(){
 document.querySelectorAll('[data-print-what]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.printWhat===printWhat)));
 const cover=printWhat!=='book';
 $('#printPagesBox').hidden=cover;
 paintCoverTitleField();
 if(cover){$('#printLayerInfo').textContent=`1장 · ${printPaper()}`;}
 else if(printBookCount)$('#printLayerInfo').textContent=`모두 ${printBookCount}장 · ${printPaper()}`;
 else $('#printLayerInfo').textContent='';
}
// 표지·속지 제목 칸(2026-12-30 사장님): [표지]·[속지]를 골랐을 때만 그 아래에 나옵니다.
// 적은 그대로 표지·속지에 찍고([한글]/[漢字]는 찍을 때만 따름), 족보마다 저장합니다. 비우면 전과 같습니다.
const COVER_TITLE_FIELDS={
 // 표지를 비우면 무엇으로 찍히는지 그 족보에 맞는 말 하나만 적습니다
 // (2026-12-30 사장님: "(없으면 족보명)"·"비우면 金海金氏三賢派" 모두 뜻을 알기 어려움).
 front:{key:'cover_title',word:'표지 제목',example:'예: 金海金氏世譜',
  hint:()=>[book.bon_gwan,book.clan_name,book.branch_name].every(v=>String(v||'').trim())?'※ 비우면 본관·성씨·파명으로 인쇄':'※ 비우면 족보명으로 인쇄'},
 inner:{key:'inner_title',word:'속지 제목',example:'예: 金海金氏三賢派譜',hint:()=>'※ 비우면 표지와 같은 제목'},
};
// [한글]/[漢字]를 바꾸면 비웠을 때 나올 제목도 그 글자로 다시 적습니다.
function paintCoverTitleHint(){
 const field=!$('#printCoverTitle').hidden&&book?COVER_TITLE_FIELDS[printWhat]:null;
 if(field)$('#printCoverTitleHint').textContent=field.hint();
}
let coverTitleTimer=0;
function paintCoverTitleField(){
 const field=printLayerKind==='book'&&book?COVER_TITLE_FIELDS[printWhat]:null,box=$('#printCoverTitle'),input=$('#printCoverTitleInput');
 box.hidden=!field;
 if(!field)return;
 $('#printCoverTitleWord').textContent=field.word;
 $('#printCoverTitleHint').textContent=field.hint();
 input.placeholder=field.example;
 input.dataset.key=field.key;
 input.value=book[field.key]||'';
}
// 적은 때의 족보와 글을 들고 있다가 보냅니다. 그 사이 다른 족보를 열어도 적은 족보에 저장됩니다.
let coverTitlePending=null;
function saveCoverTitles(){
 clearTimeout(coverTitleTimer);coverTitleTimer=0;
 const pending=coverTitlePending;coverTitlePending=null;
 if(!pending)return Promise.resolve();
 return api(`/books/${pending.id}/cover-titles`,'PUT',pending.body).catch(err=>message(err.message,'error'));
}
$('#printCoverTitleInput').addEventListener('input',event=>{
 const key=event.target.dataset.key;
 if(!book||!key)return;
 book[key]=event.target.value;
 coverTitlePending={id:book.id,body:{cover_title:book.cover_title||'',inner_title:book.inner_title||''}};
 coverPagesPut(printWhat);
 clearTimeout(coverTitleTimer);coverTitleTimer=setTimeout(saveCoverTitles,600);
});
$('#printCoverTitleInput').addEventListener('change',saveCoverTitles);
function setPrintWhat(what){
 if(printWhat===what||printLayerKind!=='book')return;
 const was=printWhat;printWhat=what;
 // 족보책을 만드는 중이면 인쇄 단추가 잠겨 있습니다. 표지는 바로 인쇄할 수 있게 풀고, 족보책으로 돌아오면 그대로.
 if(was==='book')printBookBusy=$('#printDo').disabled;
 // 표지를 보는 동안 본문 칸은 숨어 스크롤이 0으로 돌아갑니다. 보던 자리를 두었다가 본문으로 돌아오면 되돌립니다
 // (2026-12-24 사장님: 표지를 보다 본문을 보면 오른쪽으로 쏠림).
 const scroll=document.querySelector('#view .zoom-scroll');
 if(was==='book'&&scroll)printBookSpot={left:scroll.scrollLeft,top:scroll.scrollTop};
 coverPagesPut(what);
 if(what==='book')refitZoom();
 if(what==='book'&&scroll&&printBookSpot){const spot=printBookSpot;scroll.scrollLeft=spot.left;scroll.scrollTop=spot.top;requestAnimationFrame(()=>{scroll.scrollLeft=spot.left;scroll.scrollTop=spot.top;});}
 if(what!=='book'){if(!printJob)printBusy(false);}
 else if(printBookBusy!==null&&!printJob)printBusy(printBookBusy);
 paintPrintWhat();
 printStatus('');
 if(what==='book'&&printBookStale)printBookRescript();
}
document.querySelectorAll('[data-print-what]').forEach(b=>b.onclick=()=>setPrintWhat(b.dataset.printWhat));
function openPrintLayer(kind){
 printLayerKind=kind;
 printMaking=true;
 $('#printLayerTitle').textContent=kind==='tree'?'가계도 인쇄 / PDF':'족보책 인쇄 / PDF';
 $('#printLayerInfo').textContent='';
 $('#printAllCount').textContent='';
 $('#printCurrentNo').textContent='';
 $('#printScaleBox').hidden=$('#printGensBox').hidden=kind!=='tree';
 printWhat='book';printBookBusy=null;printBookCount=0;printBookStale=false;clearTimeout(printScriptTimer);printScriptDrawn=SCRIPT_SWITCHES.page.get();coverPagesPut('book');$('#printWhatBox').hidden=kind!=='book';paintPrintWhat();
 // 족보책은 장이 세로로 정해져 있어 방향 칸은 가계도에만 둡니다.
 $('#printPaper').value=printPaper(kind);$('#printTurn').value=treePrintTurn();$('#printTurnBox').hidden=kind!=='tree';$('#printPaperRow').hidden=kind!=='tree';
 treePrintGens=$('#printGens').value='';treeGensCheck();
 $('#printScale').value=String(treePrintScale());
 $('#printShow').hidden=true;
 printStatus('인쇄할 페이지 생성 중…');
 printBusy(true);
 $('#printLayer').hidden=false;
 document.body.classList.add('print-preview');
 paintScriptToggle();
 if(kind==='book')stampSheets();
 // The view behind may still be the other one while the sheets are made: the
 // book's frame showed under 가계도 인쇄 until the tree's sheets were in.
 document.body.classList.toggle('print-tree',kind==='tree');
 document.body.classList.toggle('print-waiting',true);
 printWaitStart(kind);
 $('#printLayerClose').focus();
 printLoadPrinters();
 // 양면 칸은 창을 닫았다 열어도 고른 값이 남아 있으므로, 열 때 제목 줄 자리도 그 값에 맞춥니다.
 paintBookDuplex();
}
// 한글·漢字 전환처럼 금방 끝나는 다시 만들기는 진행 상자·잠금을 바로 띄우지 않습니다. 떴다 사라지며 깜빡였습니다
// (2026-12-25 사장님). 0.7초가 넘게 걸리는 큰 족보에서만 한 번 띄우고 끝날 때까지 둡니다.
let printQuiet=null;
function printQuietStart(kind){
 printQuietEnd();
 const quiet={shown:false};
 quiet.timer=setTimeout(()=>{
  if(printQuiet!==quiet||!printMaking||printLayerKind!==kind)return;
  quiet.shown=true;printBusy(true);printStatus('인쇄할 페이지 생성 중…');
  document.body.classList.add('print-making');printWaitStart(kind);
 },700);
 printQuiet=quiet;
}
function printQuietEnd(){if(printQuiet){clearTimeout(printQuiet.timer);printQuiet=null;}}
const printQuietHidden=()=>!!printQuiet&&!printQuiet.shown;
function printLayerReady(count){
 printQuietEnd();
 printMaking=false;
 document.body.classList.remove('print-rescale');
 document.body.classList.remove('print-making');
 printBookCount=count;printBookBusy=false;
 paintBookDuplex();
 $('#printLayerInfo').textContent=`모두 ${count}장 · ${printPaper()}`;
 $('#printAllCount').textContent=`(${count}장)`;
 // 본문을 만드는 동안 [표지]·[속지]·[뒷지]를 누르면, 본문을 그리며 미리보기 자리를 비워 그 장이 지워졌습니다.
 // 다 만든 뒤 지워졌으면 다시 넣습니다(2026-12-30: 인쇄 창을 열자마자 [표지]를 누르면 빈 화면).
 if(printWhat!=='book'){if(!document.querySelector('.cover-print-pages'))coverPagesPut(printWhat);paintPrintWhat();}
 document.body.classList.remove('print-waiting');
 printShowCurrent();
 // 만드는 중에 누른 인쇄·PDF가 아직 도는 중이면 그 표시와 잠금은 그대로 둡니다.
 if(printJob)return;
 printStatus('');
 printBusy(false);
}
function closePrintLayer(){
 if(!printLayerKind)return;
 printQuietEnd();clearTimeout(printScriptTimer);
 if(printScriptChanged){printScriptChanged=false;setTimeout(()=>drawing(repaintScript));}
 printMaking=false;
 // A print or PDF still being made stops with the window.
 if(printJob){api('/print/'+printJob,'DELETE').catch(()=>{});printJob=null;}
 clearTimeout(printTimer);
 printLayerKind=null;
 treePrintRoot=null;treePrintFamily=null;$('#printRootBox').hidden=true;
 document.documentElement.classList.remove('book-duplex');
 printWhat='book';coverPagesPut('book');$('#printPagesBox').hidden=false;
 $('#printGensError').hidden=true;
 $('#printLayer').hidden=true;
 document.body.classList.remove('print-preview','print-tree','print-waiting','print-making','print-rescale');
 unstampSheets();
 document.querySelector('.tree-print-pages')?.remove();
 treeSheetsWatch?.disconnect();treeSheetsWatch=null;treeSheetsHeld=null;
 // 미리보기 동안 숨은 채로 다시 그린 가계도는 크기를 0으로 재어, 닫은 뒤 카드 없이 세대 글자만
 // 보였습니다(2026-12-13). 닫을 때 크기를 다시 재고 보이는 곳의 카드를 넣습니다.
 // 인쇄 창이 떠 있는 동안 숨긴 글자 편집 줄을 다시 보입니다(2026-12-18).
 paintBookEdit();
 refitZoom();
 if(view==='tree')treeShown.paint?.(true);
}
$('#printLayerClose').onclick=closePrintLayer;
$('#printRange').addEventListener('focus',()=>{document.querySelector('[name=printPages][value=some]').checked=true;});
// 고른 페이지 글(`1-5, 8`)을 장 번호 목록으로. 알아볼 수 없으면 null.
function printPagesFrom(text,nums){
 const want=new Set();
 for(const part of String(text).split(/[,，、\s]+/).filter(Boolean)){
  const m=part.match(/^(\d+)(?:\s*[-~–]\s*(\d+))?$/);
  if(!m)return null;
  const a=Number(m[1]),b=Number(m[2]||m[1]);
  for(let n=Math.min(a,b);n<=Math.max(a,b)&&n<=a+100000;n++)want.add(n);
 }
 return nums.filter(n=>want.has(n));
}
// 브라우저(웹 공유)로 인쇄: 고른 장만 남기고, 매수만큼 이어 붙이고, 흑백이면 흑백으로 바꿔 브라우저 인쇄 창을
// 엽니다. 창을 닫으면 미리보기를 그대로 되돌립니다. 프린터·양면·용지 공급은 그 창에서 고릅니다.
async function printCoverInBrowser(){
 const page=document.querySelector('.cover-print-pages .cover-page');if(!page)return;
 const copies=Math.min(99,Math.max(1,Number($('#printCopies').value)||1)),clones=[];
 for(let c=1;c<copies;c++){const copy=page.cloneNode(true);page.parentNode.append(copy);clones.push(copy);}
 await document.fonts.ready;
 document.documentElement.classList.toggle('print-mono',!$('#printColorBox').hidden&&$('#printColor').value==='monochrome');
 bookPaperMark();
 printStatus('');
 try{window.print();}
 finally{clones.forEach(one=>one.remove());document.documentElement.classList.remove('print-mono');}
}
async function printInBrowser(){
 if(printLayerKind==='book'&&printWhat!=='book'){await printCoverInBrowser();return;}
 const kind=printLayerKind,tree=kind==='tree';
 const all=[...document.querySelectorAll(tree?'.tree-print-pages .tree-page':'#view .book-sheet')];
 const nums=all.map((one,i)=>tree?Number(one.dataset.sheet)+1||i+1:Number(one.dataset.no)||i+1);
 const choice=document.querySelector('[name=printPages]:checked').value;
 let keep=nums;
 if(choice==='current')keep=[printCurrentSheet()||nums[0]];
 else if(choice==='odd')keep=nums.filter(n=>n%2===1);
 else if(choice==='even')keep=nums.filter(n=>n%2===0);
 else if(choice==='some'){
  const text=$('#printRange').value.trim();
  if(!text){printStatus('인쇄할 페이지를 적어 주십시오. 예: 1-5, 8','error');$('#printRange').focus();return;}
  keep=printPagesFrom(text,nums);
  if(!keep){printStatus('페이지를 알아볼 수 없습니다. 예: 1-5, 8','error');$('#printRange').focus();return;}
 }
 if(!keep.length){printStatus(`고른 페이지가 없습니다. 이 인쇄는 ${nums.length}페이지입니다.`,'error');return;}
 printStatus('');
 // 양면 수동: 홀수 장을 먼저 찍고, 종이를 뒤집어 넣은 뒤 짝수 장(앱의 프린터 인쇄와 같은 순서·같은 확인 창).
 const odd=keep.filter(n=>n%2===1),even=keep.filter(n=>n%2===0);
 if(manualDuplexOn()&&(choice==='all'||choice==='some')&&odd.length&&even.length){
  await printKeptInBrowser(kind,all,odd);
  const go=await ask('앞면 인쇄 완료 · 나온 종이를 순서 그대로 뒤집어 용지함에 넣은 뒤 [확인]','확인',true);
  if(!go){printStatus('나머지 면 인쇄 취소');return;}
  await printKeptInBrowser(kind,all,even);
  return;
 }
 await printKeptInBrowser(kind,all,keep);
}
async function printKeptInBrowser(kind,all,keep){
 const tree=kind==='tree';
 const drawn=tree?all.filter(one=>one.dataset.drawn):[];
 await printKeep(kind,keep);
 stampSheets();
 const copies=Math.min(99,Math.max(1,Number($('#printCopies').value)||1)),kept=all.filter(one=>one.style.display!=='none'),clones=[];
 if(copies>1&&kept.length){
  kept[kept.length-1].style.breakAfter='';
  const after=kept[kept.length-1];let at=after;
  for(let c=1;c<copies;c++)for(const one of kept){const copy=one.cloneNode(true);copy.classList.add('print-copy');at.after(copy);at=copy;clones.push(copy);}
  clones[clones.length-1].style.breakAfter='auto';
 }
 document.documentElement.classList.toggle('print-mono',!$('#printColorBox').hidden&&$('#printColor').value==='monochrome');
 bookPaperMark();
 try{window.print();}
 finally{
  clones.forEach(one=>one.remove());
  document.documentElement.classList.remove('print-mono');
  all.forEach(one=>{one.style.display='';one.style.breakAfter='';});
  drawn.forEach(treeSheetFill);
 }
}
async function startPrint(target,pass=null){
 // 세대 칸이 틀렸으면 앞의 장을 그대로 인쇄하지 않고 고치게 합니다.
 if(printLayerKind==='tree'&&!treeGensCheck()){$('#printGens').focus();return;}
 // 인쇄·PDF는 저장된 족보로 만들므로, 방금 적은 표지·속지 제목을 먼저 저장합니다.
 await saveCoverTitles();
 await printLoadPrinters();
 if(!printDirect){printInBrowser();return;}
 const cover=printLayerKind==='book'&&printWhat!=='book';
 const choice=cover?'all':document.querySelector('[name=printPages]:checked').value,some=choice==='some';
 let pages=some?$('#printRange').value.trim():choice==='current'?String(printCurrentSheet()||1):choice==='odd'||choice==='even'?choice:'';
 if(some&&!pages){printStatus('인쇄할 페이지를 적어 주십시오. 예: 1-5, 8','error');$('#printRange').focus();return;}
 // 양면 수동: 먼저 홀수 장, 종이를 뒤집어 넣은 뒤 짝수 장. 한 장만이거나 홀수·짝수만 고른 때는 한 번에.
 const manual=target==='printer'&&!cover&&manualDuplexOn()&&(choice==='all'||some);
 if(manual&&!pass){
  const asked=some?pages.split(/[,\s]+/).flatMap(part=>{const m=part.match(/^(\d+)(?:-(\d+))?$/);if(!m)return [];const a=Number(m[1]),b=Number(m[2]||m[1]);return b-a>2?[a,a+1]:Array.from({length:Math.max(0,b-a+1)},(_,i)=>a+i);}):[1,2];
  // 홀수 장과 짝수 장이 다 있을 때만 두 번에 나눕니다(한쪽만 있으면 그대로 한 번).
  if(asked.some(n=>n%2===1)&&asked.some(n=>n%2===0))pass={pages:some?'odd:'+pages:'odd',next:some?'even:'+pages:'even'};
 }
 if(pass)pages=pass.pages;
 const settings={};
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key&&key.startsWith('jocbo.'))settings[key]=localStorage.getItem(key);}
 if(printLayerKind==='tree'&&treePrintGens)settings[TREE_GENS_KEY]=treePrintGens;
 if(printLayerKind==='tree'&&treeFamilyPerson())settings[TREE_FAMILY_KEY]=String(treePrintFamily);
 else if(printLayerKind==='tree'&&treeRootPerson())settings[TREE_ROOT_KEY]=String(treePrintRoot);
 // 인쇄용 창은 맡은 장까지만 만들어 뒤쪽 번호를 모르므로, 다 만든 책의 이어지는 쪽 번호를 함께 보냅니다.
 if(cover)settings['jocbo.bookPrintWhat']=printWhat;
 if(printLayerKind==='book')settings['jocbo.bookDuplex']=bookDuplexOn()?'1':'';
 if(printLayerKind==='book')settings['jocbo.bookPrintPaper']='A4';
 if(printLayerKind==='book'&&!printMaking&&!cover){
  const links=JSON.stringify([[...bookLinks.next],[...bookLinks.prev]]);
  if(links.length<1500000)settings['jocbo.bookLinks']=links;
 }
 const copies=Math.min(99,Math.max(1,Number($('#printCopies').value)||1));
 $('#printShow').hidden=true;
 printBusy(true);
 printStatus('준비하는 중입니다…');
 // 아직 만드는 중이면 지금까지 만든 장까지만 냅니다(2026-12-13 사장님).
 // 가계도는 미리보기가 보는 곳까지만 만들므로, 고른 장(현재·범위)은 그 마지막 장까지, 모두·홀수·짝수는
 // 끝까지 프로그램이 따로 만듭니다(upto 0). 미리보기에 아직 없는 장도 낼 수 있습니다.
 const treeLazy=printMaking&&printLayerKind==='tree';
 const upto=cover||!printMaking?0:treeLazy?(choice==='current'||some?Math.max(0,...(pages.match(/\d+/g)||[]).map(Number)):0):printMadeSheets();
 if(printMaking&&!treeLazy&&!upto&&!cover){printStatus('아직 만든 페이지가 없습니다. 잠시 뒤에 눌러 주십시오.','error');return;}
 // 다 만든 족보책이면 그 장 수: 프로그램이 낼 장을 먼저 정해, 필요한 장까지만 만들게 합니다.
 const total=cover?1:printMaking?0:printLayerKind==='book'?bookStore.total||bookMadeCount:treeSheetsHeld?.length||printMadeSheets();
 let job;
 try{job=await api('/print','POST',{upto,total,kind:printLayerKind,book_id:book.id,target,printer:$('#printPrinter').value,copies,pages,settings,scale:window.devicePixelRatio||1,
  color:$('#printColorBox').hidden?'':$('#printColor').value,
  duplex:$('#printDuplexBox').hidden?'':manualDuplexOn()?'simplex':$('#printDuplex').value,
  tray:$('#printTrayBox').hidden?'':$('#printTray').value});}
 catch(err){printBusy(false);printStatus(err.message,'error');return;}
 printJob=job.id;
 // 준비하는 동안 몇 %가 한참 그대로일 수 있어(족보를 여는 데만 십여 초) 지난 시간을 함께 보입니다.
 const started=Date.now(),since=()=>{const sec=Math.floor((Date.now()-started)/1000);return `${sec>=60?Math.floor(sec/60)+'분 ':''}${sec%60}초 지남`;};
 const watch=async()=>{
  if(printJob!==job.id)return;
  let s;
  try{s=await api('/print/'+job.id);}catch(err){printBusy(false);printStatus(err.message,'error');printJob=null;return;}
  if(s.stage==='error'){printBusy(false);printStatus(s.error,'error');printJob=null;return;}
  if(s.stage==='done'){
   printBusy(false);printJob=null;
   if(target==='pdf'){printStatus(`저장했습니다 · ${s.file}`,'done');hint('PDF 저장 완료 · '+String(s.file).split(/[\\/]/).pop());$('#printShow').hidden=false;$('#printShow').scrollIntoView({block:'nearest'});$('#printShow').onclick=()=>api(`/print/${job.id}/show`,'POST').catch(err=>printStatus(err.message,'error'));}
   else printStatus(`프린터로 보냈습니다 · ${s.total}페이지${copies>1?` × ${copies}부`:''}`,'done');
   if(target==='printer'&&pass?.next){
    const go=await ask('앞면 인쇄 완료 · 나온 종이를 순서 그대로 뒤집어 용지함에 넣은 뒤 [확인]','확인',true);
    if(go)startPrint(target,{pages:pass.next,next:''});
    else printStatus('나머지 면 인쇄 취소','done');
   }
   return;
  }
  // 준비(장 만들기)도 몇 분 걸릴 수 있어 몇 %인지 보입니다(2026-12-13 사장님: `준비하는 중`에서 멈춘 줄 앎).
  printStatus(s.stage==='pdf'?`PDF 만드는 중 · ${s.done.toLocaleString('ko-KR')} / ${s.total.toLocaleString('ko-KR')}페이지`:s.stage==='save'?'PDF를 하나로 묶는 중입니다…':s.stage==='printing'?'프린터로 보내는 중입니다…'
   :s.stage==='prepare'&&s.total?`인쇄할 장을 준비하는 중 · ${Math.min(99,Math.floor(s.done*100/s.total))}% · ${since()}`:'준비하는 중입니다…');
  printTimer=setTimeout(watch,400);
 };
 watch();
}
$('#printDo').onclick=()=>startPrint('printer');
$('#printPdf').onclick=()=>startPrint('pdf');
// Used by the program's own off-screen browser (backend/printing.py): the book
// opened as this window shows it, its sheets made, and their number given back.
// upto: 이 창이 맡은 마지막 장(0이면 끝까지). 그만큼 만들면 멈춥니다. from: 맡은 첫 장. 그 앞의 장은
// 만드는 대로 버립니다: 30만 명 족보(46,524장)를 창 넷이 모두 다 만들어 PC 메모리가 모자랐고, 1장만
// 인쇄해도 십몇 분을 기다렸습니다(2026-12-13 사장님). total: 화면에서 다 만든 장 수(장 아래 `n / 전체`).
// 진행은 window.printPrepared에 적어 두고, 프로그램이 몇 초마다 읽습니다(한 번에 10분을 넘기면 끊겼음).
async function printPrepare(kind,bookId,upto=0,from=1,total=0){
 const state=window.printPrepared||(window.printPrepared={});
 Object.assign(state,{made:0,work:0,of:0});
 await entered;
 await loadBooks(bookId);
 while(!(book&&book.id===bookId))await new Promise(done=>setTimeout(done,50));
 await document.fonts.ready;
 $('#search').value='';
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 bookPaperMark();
 const coverWhat=kind==='book'?localStorage.getItem('jocbo.bookPrintWhat'):null;
 if(coverWhat&&coverWhat!=='book'){
  $('#view').innerHTML='';coverPagesPut(coverWhat);
  await document.fonts.ready;
  state.made=1;
  return 1;
 }
 if(kind==='book'){
  document.documentElement.classList.toggle('book-duplex',localStorage.getItem('jocbo.bookDuplex')==='1');
  view='book';render();
  let finished=false;bookDone().then(()=>{finished=true;});
  // 맡은 첫 장보다 앞의 장은 앞에서부터 버립니다.
  const trim=()=>{
   for(let one=$('#view .book-sheet');one&&Number(one.dataset.no)<from;){
    let next=one.nextElementSibling;
    if(!next||!next.matches('.book-sheet'))next=null;
    one.remove();
    one=next||$('#view .book-sheet');
   }
  };
  for(;;){
   if(from>1)trim();
   Object.assign(state,{made:bookMadeCount,work:bookWork.done,of:bookWork.total});
   if(finished||(upto&&bookMadeCount>=upto))break;
   await new Promise(r=>setTimeout(r,200));
  }
  if(!finished)bookRun++;
  if(from>1)trim();
  if(upto)document.querySelectorAll('#view .book-sheet').forEach(one=>{if(Number(one.dataset.no)>upto)one.remove();});
  // 장 아래 `n / 전체`: 다 만들기 전에는 전체 장 수를 모르므로 알려 준 수(화면에서 다 만든 장 수, 없으면
  // 낼 마지막 장)로 채웁니다(전에는 `12 / …`). 앞의 장을 버렸으므로 자리 순서가 아니라 장 번호로 씁니다.
  const sheets=document.querySelectorAll('#view .book-sheet');
  const last=sheets.length?Number(sheets[sheets.length-1].dataset.no):0;
  const all=total||(finished?bookMadeCount:0)||upto||last;
  if(!finished)try{const [next,prev]=JSON.parse(localStorage.getItem('jocbo.bookLinks')||'[[],[]]');bookLinks={next:new Map(next),prev:new Map(prev)};}catch{}
  bookFillLinks();
  sheets.forEach(one=>{const foot=one.querySelector('.sheet-foot');if(foot)foot.textContent=`${one.dataset.no} / ${all}`;});
  state.made=last;
  stampSheets();
  return last;
 }else{
  view='tree';
  // 가계도도 맡은 마지막 장까지만 만들고 멈춥니다(2026-12-13 사장님: 30만 명 가계도는 약 27만 장이라 1장
  // PDF도 탭 넷이 전부 만드느라 PC가 멈춤). 진행은 1초마다 printPrepared에 적습니다.
  let made=null;
  const tell=()=>Object.assign(state,{made:made?.length||0,work:treePrintWork.placed||0,of:treePrintWork.people||0});
  const timer=setInterval(tell,1000);
  let full;
  try{full=await treePrintHTML(()=>!!upto&&made!==null&&made.length>=upto,got=>{made=got;});}
  finally{clearInterval(timer);}
  // 중간에 멈추면 빈 목록이 오고, 그때까지 만든 장은 made에 있습니다.
  const finished=full.length>0;
  const sheets=upto?(finished?full:made||[]).slice(0,upto):full;
  // 머리의 `n / 전체`: 알려 준 전체 장 수(화면에서 다 만든 장 수), 끝까지 만들었으면 그 수. 둘 다 모르면
  // (미리보기가 아직 만드는 중) 번호만 적습니다. 전에는 그때까지 만든 장 수가 전체처럼 적혔습니다.
  const of=total||(finished?full.length:0);
  if(made)made.upto=of;
  sheets.upto=of;
  treeSheetsPut(sheets,false);
  // 맡은 첫 장보다 앞의 장은 칸도 두지 않습니다(장 번호는 data-sheet로 셉니다).
  if(from>1)document.querySelectorAll('.tree-print-pages .tree-page').forEach(one=>{if(Number(one.dataset.sheet)+1<from)one.remove();});
  document.body.classList.add('print-tree');
  state.made=sheets.length;
  stampSheets();
  return sheets.length;
 }
}
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&printLayerKind&&!document.querySelector('dialog[open]')){event.preventDefault();closePrintLayer();}
});
const nextPaint=()=>new Promise(done=>requestAnimationFrame(()=>setTimeout(done,30)));
// 지금 도는 족보책 만들기가 끝날 때까지 기다립니다. 기다리는 동안 족보책이 다시 그려져 만들기가
// 새로 시작되면 그것을 다시 기다립니다(전에는 그만둔 앞 것을 끝난 것으로 알고 0장을 보임, 2026-12-13 사장님).
async function bookDone(){
 for(let ready=bookReady;;ready=bookReady){await ready;if(ready===bookReady)return;}
}
// Every sheet has to be made before the paper is: the button waits until the
// last one is in, and the sheets show in the layer meanwhile.
$('#print').onclick=async()=>{
 // 족보책 화면에 이미 만든(또는 만드는 중인) 책이 있으면 그대로 씁니다. 전에는 인쇄를 누를 때마다
 // 처음부터 다시 만들어 30만 명은 몇 분씩 걸렸습니다(2026-12-13 사장님). 검색 표시가 있으면 지우려고 새로 만듭니다.
 // 저장하지 않은 편집이 있으면 묻고(PDF는 저장된 것으로 만듦) 쪽을 다시 나눕니다.
 if(!await leaveEdits())return;
 const restyled=styleLayoutTimer;
 clearTimeout(styleLayoutTimer);styleLayoutTimer=0;
 const reuse=!restyled&&view==='book'&&!$('#search').value.trim()&&!!$('#view .book-sheet');
 view='book';$('#search').value='';
 openPrintLayer('book');
 await nextPaint();
 if(!reuse)render();
 else if(bookPart!==0)showBookPart(0);
 // 만든 장부터 바로 미리보기에 보입니다. 진행은 미리보기 아래쪽에, 인쇄·PDF 단추는 다 만들 때까지 잠급니다.
 (async()=>{
  while(printLayerKind==='book'&&printMaking&&!$('#view .book-sheet'))await new Promise(done=>setTimeout(done,100));
  // 대기 화면을 걷으면 같은 진행 표시가 미리보기 아래쪽 띠로 내려갑니다(ux.css print-making).
  if(printLayerKind==='book'&&printMaking){document.body.classList.add('print-making');document.body.classList.remove('print-waiting');printEarly();}
 })();
 // The preview opens on the first sheet, whole, wherever the book was scrolled to.
 const frame=$('#view .zoom-scroll');
 if(frame)frame.scrollTo(0,0);
 await bookDone();
 // 그래도 끝까지 만들지 못하고 그만두어졌으면(그사이 보기가 바뀌는 등) 다시 만들어 기다립니다.
 // 다 만들기 전에는 장 수를 내보이지 않습니다(사장님: 0장, 시간 표시도 사라짐).
 for(let tries=0;tries<3&&printLayerKind==='book'&&bookMadeRun!==bookRun;tries++){view='book';render();await bookDone();}
 if(printLayerKind==='book')printLayerReady(bookStore.total||bookMadeCount);
};
// The tree goes on one landscape sheet, shrunk to fit whatever its size, with
// the book's name and the moment of printing above it. The + handles and the
// screen's controls stay off the paper.
// The tree printed as the reader can read it. The first sheet shows the whole
// tree small. The sheets after it are the tree branch by branch at a readable
// size: a sheet holds whole families, each from its forebears at the top down
// to its youngest generation, and the forebears are drawn again on every sheet
// that needs them, so no line is cut off from the ones above it. A branch too
// wide for one sheet is shared out a generation further down, the same way.
// A4, 10mm margin: lying down, or standing where the tree is too tall to read
// lying down.
const TREE_SHEET={width:1047,height:660};
const TREE_SHEET_TALL={width:718,height:990};
// 용지(A4·A3)와 가계도 방향(자동·가로·세로)은 인쇄 창에서 고르고 다음 인쇄에도 남습니다(2026-12-24 사장님: 웹 공유에서도
// 보는 사람이 다 설정할 수 있게). 프로그램의 인쇄용 창은 같은 저장소 값을 넘겨받습니다(startPrint의 settings).
// A3는 A4를 가로세로 1.414배 한 종이: 여백 10mm와 머리 줄은 그대로라 가계도는 한 장에 더 많이 싣고,
// 족보책은 장 모양이 정해져 있어 같은 장을 1.414배로 키워 찍습니다.
const printPaperKey=kind=>kind==='tree'?'jocbo.treePrintPaper':'jocbo.bookPrintPaper';
// 족보책은 늘 A4, A3는 가계도만(2026-12-24 사장님). 예전에 족보책을 A3로 골라 둔 값은 쓰지 않습니다.
function printPaper(kind=printLayerKind){if(kind!=='tree')return 'A4';try{return localStorage.getItem(printPaperKey(kind))==='A3'?'A3':'A4';}catch{return 'A4';}}
function treePrintTurn(){try{const v=localStorage.getItem('jocbo.treePrintTurn');return v==='wide'||v==='tall'?v:'auto';}catch{return 'auto';}}
function treeSheetSizes(){return printPaper('tree')==='A3'?[{width:1511,height:988},{width:1046,height:1454}]:[TREE_SHEET,TREE_SHEET_TALL];}
function bookPaperMark(){document.documentElement.classList.toggle('book-a3',printPaper('book')==='A3');}
bookPaperMark();
const TREE_READABLE=0.75;
// The strip at a sheet's left that holds the 世 of its rows, clear of the cards.
const TREE_GUTTER=64;
const TREE_PART_LARGEST=2;
// 세대 구간을 적은 인쇄: 여러 집안을 한 장에 함께 실을 때와, 한 집안을 한 장에 모을 때 줄이는 한계.
const TREE_RANGE_SHARED=0.7,TREE_RANGE_LEAST=0.5;
// 가계도 인쇄 창의 세대 칸(2026-12-16 손님: 마지막 4~5대만 한 장에 크게): `1-5, 4-6, 10-11`처럼 적은 구간
// 차례대로 장을 만듭니다. 비우면 족보 전체. 인쇄 창을 열 때마다 비우고, 프로그램의 인쇄용 창은 넘겨받은
// 값을 저장소에서 읽습니다(startPrint).
const TREE_GENS_KEY='jocbo.treePrintGens';
let treePrintGens=BOOK_ALL_IN_PAGE?localStorage.getItem(TREE_GENS_KEY)||'':'';
// 한 사람과 그 후손만 가계도 인쇄(2026-12-24 Hoyong Jin 님: 파마다 종중 사무실에 걸기). 인물 창 [이 분과 후손 인쇄]로
// 고르고, 인쇄 창을 닫으면 지웁니다. 프로그램 인쇄용 창에는 설정으로 함께 갑니다.
const TREE_ROOT_KEY='jocbo.treePrintRoot';
let treePrintRoot=BOOK_ALL_IN_PAGE?Number(localStorage.getItem(TREE_ROOT_KEY))||null:null;
// 가계도에서 [이 인물 중심 관계 인물 보기] 중에 인쇄하면 보이는 사람(조상·후손·형제자매)만 싣습니다(2026-12-25 사장님).
const TREE_FAMILY_KEY='jocbo.treePrintFamily';
let treePrintFamily=BOOK_ALL_IN_PAGE?Number(localStorage.getItem(TREE_FAMILY_KEY))||null:null;
function treeFamilyPerson(){return treePrintFamily&&book?book.persons.find(p=>p.id===treePrintFamily)||null:null;}
// 그분, 자녀를 따라 내려간 모든 후손, 그분들의 배우자. 윗대·형제·다른 파는 넣지 않습니다. 양자처럼 두 번 닿는 사람도 한 번만.
function descendantIds(rootId){
 const kids=new Map(),mates=new Map();
 for(const r of book.relations){
  if(r.kind==='parent'){if(!kids.has(r.source_id))kids.set(r.source_id,[]);kids.get(r.source_id).push(r.target_id);}
  else if(r.kind==='spouse'){for(const [a,b] of [[r.source_id,r.target_id],[r.target_id,r.source_id]]){if(!mates.has(a))mates.set(a,[]);mates.get(a).push(b);}}
 }
 const line=new Set([rootId]),queue=[rootId];
 while(queue.length){const id=queue.shift();for(const kid of kids.get(id)||[])if(!line.has(kid)){line.add(kid);queue.push(kid);}}
 const all=new Set(line);
 for(const id of line)for(const mate of mates.get(id)||[])all.add(mate);
 return all;
}
function treeRootPerson(){return treePrintRoot&&book?book.persons.find(p=>p.id===treePrintRoot)||null:null;}
function paintPrintRoot(){
 const family=printLayerKind==='tree'?treeFamilyPerson():null;
 const person=family||(printLayerKind==='tree'?treeRootPerson():null);
 $('#printRootBox').hidden=!person;
 // 가계도 화면 안내 줄과 같은 말로, 세대는 나이로 읽히지 않게 "세대"로 적습니다(2026-12-25 사장님).
 $('#printRootBox').firstChild.textContent=family?'관계 인물 보기: ':'후손 보기: ';
 if(person)$('#printRootName').textContent=`${bothNames(person,headScriptMode)}${person.generation?` · ${person.generation}세대`:''}`;
}
function treeGenerations(text){
 const ranges=[];
 for(const part of String(text||'').split(/[,，、]/).map(one=>one.trim()).filter(Boolean)){
  const m=part.match(/^(\d{1,3})\s*(?:세대|세|世)?(?:\s*[-~–—∼〜]\s*(\d{1,3})\s*(?:세대|세|世)?)?$/);
  if(!m)return {ranges:[],error:`알아볼 수 없습니다: ${part} · 예: 1-5, 4-6, 10-11`};
  const from=Number(m[1]),to=Number(m[2]||m[1]);
  if(from>to)return {ranges:[],error:`작은 세대부터 적어 주십시오: ${to}-${from}`};
  if(!book.persons.some(p=>p.generation>=from&&p.generation<=to)){
   let low=Infinity,high=0;for(const p of book.persons){if(p.generation<low)low=p.generation;if(p.generation>high)high=p.generation;}
   return {ranges:[],error:`${from===to?from:`${from}~${to}`}세 인물이 없습니다. 이 족보는 ${low}세부터 ${high}세까지입니다.`};
  }
  ranges.push([from,to]);
 }
 return {ranges,error:''};
}
// 적은 글이 맞는지 보고, 틀리면 칸 아래에 까닭을 보입니다.
function treeGensCheck(){
 const error=treeGenerations($('#printGens').value).error;
 const box=$('#printGensError');
 box.textContent=error;box.hidden=!error;
 box.style.right=`${Math.max(20,document.documentElement.clientWidth-$('#printGens').getBoundingClientRect().right)}px`;
 $('#printGens').setAttribute('aria-invalid',String(!!error));
 return !error;
}
// 30만 명 가계도는 인쇄 장을 나누는 데 몇 분이 걸립니다. 그동안 화면을 쉬지 않고 붙잡으면
// 브라우저가 `응답 없는 페이지` 창을 띄우므로(2026-12-12 사장님), 40ms마다 한 번씩 화면에
// 차례를 넘깁니다. 인쇄 창을 닫으면 그 자리에서 멈춥니다.
const TREE_PRINT_STOP=Symbol('tree print stopped');
let treePrintBreath=0,treePrintCancelled=()=>false;
// 미리보기는 보고 있는 곳 앞의 장까지만 만들고 쉽니다(2026-12-13 사장님: 30만 명 가계도 13만 장을 창이
// 한꺼번에 만드느라 몇 초씩 멈추고 누르기·닫기도 안 됨). 아래로 내리면 이어서 만듭니다(treePreviewWant).
let treePrintEnough=()=>false,treePrintPaused=false,treePrintWake=null;
// now: 큰 셈 바로 뒤라 40ms를 기다리지 않고 바로 화면에 차례를 넘깁니다.
async function treePrintBreathe(now=false){
 if(!now&&performance.now()-treePrintBreath<40)return;
 await new Promise(done=>{const channel=new MessageChannel();channel.port1.onmessage=()=>done();channel.port2.postMessage(0);});
 treePrintBreath=performance.now();
 if(treePrintCancelled())throw TREE_PRINT_STOP;
 if(treePrintEnough()){
  treePrintPaused=true;
  try{while(treePrintEnough()&&!treePrintCancelled())await new Promise(done=>{treePrintWake=done;setTimeout(done,1000);});}
  finally{treePrintPaused=false;treePrintWake=null;}
  treePrintBreath=performance.now();
  if(treePrintCancelled())throw TREE_PRINT_STOP;
 }
}
// keepAbove: 장마다 다시 그리는 윗대를 몇 대까지 둘지(종이에 맞춤은 시조부터 모두). 고정 배율은
// 시조부터 모두 그리면 깊은 집안의 장 위쪽이 조상 한 줄로만 몇 장씩 차므로 바로 윗대 2대만 둡니다.
// onSheet: 장 하나가 정해질 때마다 바로 알립니다(미리보기에 만든 장부터 보이게, 2026-12-13 사장님).
// people: 그릴 사람(세대 구간을 적으면 그 구간의 사람만). familyLimit: 맨 윗사람부터의 한 집안은 이 폭까지
// 줄여서라도 한 장에 모읍니다(구간을 적었을 때만 limit보다 큼).
async function treeBranches(limit,keepAbove=Infinity,onSheet=null,people=book.persons,familyLimit=limit){
 const {hostOf}=spouseHosts();
 await treePrintBreathe(true);
 const byId=new Map(people.map(p=>[p.id,p]));
 const parentsOf=new Map(),childrenOf=new Map();
 for(const r of book.relations){
  if(r.kind!=='parent'||!byId.has(r.source_id)||!byId.has(r.target_id))continue;
  if(!childrenOf.has(r.source_id))childrenOf.set(r.source_id,new Set());
  childrenOf.get(r.source_id).add(r.target_id);
  if(!parentsOf.has(r.target_id))parentsOf.set(r.target_id,new Set());
  parentsOf.get(r.target_id).add(r.source_id);
 }
 const matesOf=new Map();
 for(const r of book.relations)if(r.kind==='spouse')for(const [one,other] of [[r.source_id,r.target_id],[r.target_id,r.source_id]]){
  if(!matesOf.has(one))matesOf.set(one,[]);
  matesOf.get(one).push(other);
 }
 await treePrintBreathe(true);
 const mates=id=>(matesOf.get(id)||[]).filter(other=>byId.has(other));
 const order=siblingCompare();
 // A family's children are those of either partner.
 const kidsOf=id=>[...new Set([id,...mates(id)].flatMap(one=>[...(childrenOf.get(one)||[])]))]
  .map(kid=>byId.get(kid)).filter(kid=>kid&&!hostOf.has(kid.id)).sort(order).map(kid=>kid.id);
 const line=(id,into=new Set())=>{
  if(into.has(id))return into;
  into.add(id);mates(id).forEach(mate=>into.add(mate));
  kidsOf(id).forEach(kid=>line(kid,into));
  return into;
 };
 // Drawing the tree to measure it is the slow part, so each set of people is
 // drawn once.
 const widths=new Map();
 // 한 세대 줄에 선 사람 수×카드 폭은 그림 폭보다 클 수 없습니다. 이것만으로 한 장을 넘는 게 뻔한
 // 큰 갈래(30만 명의 윗대)는 그려 보지 않고 넘깁니다. 비교에만 쓰이므로 결과는 같습니다.
 const cardW=treeLayout([people[0]]).nodeW;
 const genOf=new Map(people.map(p=>[p.id,p.generation]));
 const surelyWider=ids=>{
  if(ids.size*cardW<=familyLimit)return false;
  const rows=new Map();
  for(const id of ids){const g=genOf.get(id);const n=(rows.get(g)||0)+1;if(n*cardW>familyLimit)return true;rows.set(g,n);}
  return false;
 };
 const width=ids=>{
  if(surelyWider(ids))return Infinity;
  const key=[...ids].sort((a,b)=>a-b).join(',');
  // Only the drawing's size is wanted here: it is worked out, not drawn.
  if(!widths.has(key))widths.set(key,treeLayout(treePeople(ids)).width);
  return widths.get(key);
 };
 const sheets=[];
 // 장에 넣을 윗대: 그 장 사람 중 가장 윗세대보다 keepAbove대 위까지, 그리고 아직 어느 장에도
 // 그리지 않은 윗대는 모두. 그래서 시조부터의 윗대가 처음 나오는 장에 한 번은 이어서 그려집니다
 // (2026-12-13 사장님 창: 부모 1대만 남기니 1~3세대가 어느 장에도 없고 첫 장이 4세대부터였음).
 const drawn=new Set();
 const withHeads=(heads,members)=>{
  if(keepAbove===Infinity||!heads.size)return new Set([...heads,...members]);
  let top=Infinity;for(const id of members){const g=genOf.get(id);if(g<top)top=g;}
  const kept=[...heads].filter(id=>!drawn.has(id)||genOf.get(id)>=top-keepAbove);
  return new Set([...kept,...members]);
 };
 const put=set=>{set.forEach(id=>drawn.add(id));sheets.push(set);onSheet?.(set);};
 // The families under one head, shared out over as few sheets as they fill,
 // each sheet with the head and the forebears above it.
 const share=async(heads,branches)=>{
  let group=new Set();
  const flush=()=>{if(group.size){put(withHeads(heads,group));treePrintWork.placed+=group.size;group=new Set();}};
  for(const branch of branches){
   await treePrintBreathe();
   const whole=line(branch);
   if(width(withHeads(heads,whole))>familyLimit){
    flush();
    const above=new Set([...heads,branch,...mates(branch)]);
    const kids=kidsOf(branch);
    if(kids.length)await share(above,kids);else{put(withHeads(heads,whole));treePrintWork.placed+=whole.size;}
    continue;
   }
   if(group.size&&width(withHeads(heads,new Set([...group,...whole])))>limit)flush();
   whole.forEach(id=>group.add(id));
  }
  flush();
 };
 const roots=people.filter(p=>!hostOf.has(p.id)&&!(parentsOf.get(p.id)||new Set()).size)
  .sort((a,b)=>a.generation-b.generation||a.id-b.id).map(p=>p.id);
 await share(new Set(),roots);
 return sheets;
}
// The people of a group in the book's own order, as the whole tree has them.
let treeBookOrder=null;
function treePeople(ids){
 if(!treeBookOrder||treeBookOrder.persons!==book.persons)
  treeBookOrder={persons:book.persons,at:new Map(book.persons.map((p,index)=>[p.id,index]))};
 const at=treeBookOrder.at;
 return [...ids].filter(id=>at.has(id)).sort((a,b)=>at.get(a)-at.get(b)).map(id=>book.persons[at.get(id)]);
}
// The print scale chosen in the print window: 0 fits each branch to its sheet.
function treePrintScale(){
 const v=Number(localStorage.getItem('jocbo.treePrintScale'));
 return [0.5,0.75,1,1.25,1.5].includes(v)?v:0;
}
// Where to cut a length into sheets: as near the sheet's end as can be without
// running through a card, else at the sheet's end.
// 카드 자리는 한 번 정렬해 겹친 것끼리 합쳐 두고 나눠 찾기로 봅니다. 전에는 자를 자리마다 모든 카드를
// 처음부터 훑어, 30만 명을 50%로 인쇄하면 화면이 1분 넘게 멈추고 × 닫기도 듣지 않았습니다(2026-12-13
// 사장님). 카드를 지나지 않는 자리는 합친 묶음의 시작뿐이므로, 고르는 자리는 전과 같습니다.
function treeCuts(spans,length,size,whole=false){
 const merged=[];
 for(const [a,b] of spans.slice().sort((p,q)=>p[0]-q[0])){
  const last=merged[merged.length-1];
  if(last&&a<last[1]){if(b>last[1])last[1]=b;}else merged.push([a,b]);
 }
 // 시작이 c보다 작은 마지막 묶음의 번호(없으면 -1).
 const before=c=>{let lo=0,hi=merged.length;while(lo<hi){const mid=(lo+hi)>>1;if(merged[mid][0]<c)lo=mid+1;else hi=mid;}return lo-1;};
 const inside=c=>{const i=before(c);return i>=0&&c<merged[i][1];};
 const cuts=[];let from=0;
 while(from<length){
  let to=from+size;
  if(to>=length){cuts.push([from,length]);break;}
  if(inside(to)){
   const i=before(to);
   if(i>=0&&merged[i][0]>from+size/3)to=merged[i][0];
  }
  // 카드를 지나지 않고 자를 자리가 없으면, 걸리는 카드는 이 장에 싣지 않고 다음 장을 그 카드부터 시작합니다
  // (2026-12-21 사장님: 잘리는 것이 그냥 나가는 것은 용납 못함. 전에는 이름이 종이 끝에서 반으로 잘렸음).
  let next=to;
  if(whole)for(const [a,b] of spans)if(a>from&&a<to&&b>to&&a<next)next=a;
  cuts.push([from,to]);from=next;
 }
 return cuts;
}
// One sheet's share of a branch: the lines that reach into it and the cards that stand wholly in it.
function treeTileHTML(layout,x,y,w,h){
 const {width,height,lines,labels,placedCards,cardOf,pos,nodeW,nodeH}=layout;
 const drawn=lines.filter(l=>l.x2>=x&&l.x1<=x+w&&l.y2>=y&&l.y1<=y+h).map(l=>l.html).join('');
 const cards=placedCards.filter(p=>{const a=pos.get(p.id);return a.x>=x-.5&&a.x+nodeW<=x+w+.5&&a.y+nodeH>y&&a.y<y+h;}).map(cardOf).join('');
 return `<div class="tree-canvas" style="width:${width}px;height:${height}px${treeSizeStyle()}">`
  +`<svg class="family-tree" width="${width}" height="${height}" aria-hidden="true"><g class="tree-lines">${drawn}</g>${labels}</svg>`
  +`<div class="tree-cards">${cards}</div></div>`;
}
// 가계도를 다시 그려도 인쇄 미리보기의 장은 그대로 둡니다. 배율을 바꾸면 새 장이 보일 때까지 보던 장이
// 뒤에 남아 있어야 하고(2026-12-13 사장님: 100%를 보다가 75%를 고르면 뒤에 100% 화면, 다 되면 75%),
// 다 만든 뒤 다시 그려도 보던 자리가 처음으로 돌아가지 않습니다.
// 가계도 인쇄를 여는 동안 뒤의 화면: 그리지 않고 비워 둡니다(만든 인쇄 장은 그대로).
function treePrintClearView(){
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 $('#viewTools').replaceChildren();searchNotice.hidden=true;
 treeShown.watch?.disconnect();
 // 미리보기 장은 떼었다 붙이지 않습니다: 떼면 스크롤이 맨 위로 돌아가 장이 튀었습니다(2026-12-25 사장님).
 const keep=document.querySelector('.tree-print-pages');
 [...$('#view').childNodes].forEach(one=>{if(one!==keep)one.remove();});
}
function renderKeepingSheets(){
 const keep=document.querySelector('.tree-print-pages'),top=keep?.scrollTop||0,left=keep?.scrollLeft||0;
 render();
 if(keep&&!keep.isConnected){$('#view').append(keep);keep.scrollTop=top;keep.scrollLeft=left;}
}
async function treePrintHTML(cancelled=()=>false,onMore=null,enough=null){
 // The pages are worked out, not drawn on screen one after another; what the
 // whole book says about everyone is gone through once for all of them.
 // 인쇄 창 뒤에 가려 보이지 않는 가계도 화면은 여는 동안 그리지 않고 닫을 때 그립니다(아래 finally).
 // 30만 명이면 그 그리기와 기록 모으기, 전체 자리 셈이 한꺼번에 돌아 열 때 2~3초 멈췄습니다(2026-12-13 사장님 창).
 view='tree';treePrintClearView();
 treePrintCancelled=cancelled;treePrintBreath=performance.now();
 // 큰 걸음 사이마다 화면에 차례를 넘겨, 그 사이에 누른 × 닫기가 바로 듣게 합니다.
 try{
  await treePrintBreathe(true);
  treeFactsHeld=null;treeFactsHeld=treeFacts();
  await treePrintBreathe(true);
  return await treePrintPages(onMore,enough);
 }
 catch(err){if(err===TREE_PRINT_STOP)return [];throw err;}
 // 닫힌 가계도 인쇄가 뒤늦게 멈출 때 그사이 족보책 인쇄 창이 열려 있으면 화면을 다시 그리지
 // 않습니다. 다시 그리면 만들던 족보책 장이 처음부터 다시 시작됩니다(2026-12-13 사장님: 족보책 인쇄가 0장).
 finally{treeFactsHeld=null;treePrintCancelled=()=>false;treePrintEnough=()=>false;if(printLayerKind==='tree')renderKeepingSheets();else if(printLayerKind!=='book')render();}
}
// onMore(sheets): 장이 늘 때마다(1초에 한 번쯤) 지금까지 만든 장을 알립니다. 장 번호의 전체 수는 다
// 만든 뒤에 정해지므로 그전에는 `3 / …`로 적힙니다.
async function treePrintPages(onMore=null,enough=null){
 const sheets=[];
 const ranges=treeGenerations(treePrintGens).ranges;
 const family=treeFamilyPerson(),root=family?null:treeRootPerson();
 const line=family?treeFamilyIds(family.id):root?descendantIds(root.id):null;
 const base=line?book.persons.filter(p=>line.has(p.id)):book.persons;
 const parts=ranges.length?ranges.map(([from,to])=>base.filter(p=>p.generation>=from&&p.generation<=to)).filter(people=>people.length):[base];
 // 진행: 갈래로 나눈 인원. 장 수는 끝나야 알므로 나눈 인원을 따라갑니다.
 treePrintWork={people:parts.reduce((sum,people)=>sum+people.length,0),placed:0,tiles:0,tilesDone:0,stream:true};
 let before=0;
 for(const people of parts){
  if(!people.length)continue;
  await treePrintPart(sheets,people,!!ranges.length,onMore,enough);
  before+=people.length;treePrintWork.placed=before;
 }
 treePrintWork.tiles=treePrintWork.tilesDone;
 sheets.total=sheets.length;
 return sheets;
}
// 한 구간(구간을 적지 않았으면 족보 전체)의 장을 만들어 sheets 뒤에 잇습니다.
async function treePrintPart(sheets,people,ranged,onMore,enough){
 const all=treeLayout(people);
 await treePrintBreathe(true);
 const W=all.width,H=all.height;
 // 세대 구간을 적으면 형제가 나란히 들어가게 되도록 누운 종이를 씁니다. 여러 대라 너무 작아질 때만 세웁니다.
 // 구간과 배율을 함께 골랐을 때는 누운 종이에 세대가 다 들어가지 않으면 세워, 구간이 위아래로 덜 잘리게 합니다.
 const fixed=treePrintScale();
 const [WIDE,TALL]=treeSheetSizes(),turn=treePrintTurn(),a3=printPaper('tree')==='A3'?' a3':'';
 // 줄이는 정도와 가로·세로는 A4 종이로 정합니다. A3는 같은 글자 크기로 남는 너비만큼 사람을 더 싣습니다
 // (2026-12-25 사장님: A3도 A4와 한 장에 든 내용이 같고 크게만 찍혔음).
 const tall=turn==='wide'?false:turn==='tall'?true:ranged&&fixed?TREE_SHEET.height/H<fixed:TREE_SHEET.height/H<(ranged?TREE_RANGE_LEAST:TREE_READABLE);
 const sheet=tall?TALL:WIDE;
 const scale=Math.min(1,(tall?TREE_SHEET_TALL:TREE_SHEET).height/H);
 // The whole tree on a standing sheet; a tree wider than it is tall is
 // turned a quarter clockwise to lie along the sheet's length, the eldest
 // generation at the right and the line running on leftward, as a 족보 is
 // read.
 // The browser prints every page on the paper of the first: the whole tree
 // goes on a sheet lying the same way as the sheets after it (a standing one
 // made them print shrunk into its top corner), turned where it runs across it.
 const paper=sheet,turned=(paper.height>paper.width)===(W>H);
 // 전체 그림 장도 갈래 장처럼 종이에 맞게 키웁니다(최대 2배): 1배에서 멈춰 작은 족보는 종이 한쪽에 작게 찍혔습니다.
 const grow=TREE_PART_LARGEST*(printPaper('tree')==='A3'?Math.SQRT2:1);
 const best={paper,turned,scale:turned?Math.min(paper.width/H,paper.height/W,grow):Math.min(paper.width/W,paper.height/H,grow)};
 // A tree too large for one sheet to show anything — 5,181 people came out a
 // hairline down its edge — has no whole-tree sheet; the branch sheets follow.
 // 세대 구간을 적었으면 전체를 줄인 장은 두지 않습니다: 한 장에 들어가는 구간이면 같은 장이 두 번 나옵니다.
 const withOverview=!ranged&&best.scale>=0.05;
 // 배율(2026-12-12 사장님 요청): 종이에 맞춤이면 갈래마다 한 장에 맞춰 줄이고, 100%·125%·150%면
 // 그 크기 그대로 그려 한 장에 안 들어가는 갈래를 가로·세로 여러 장에 나눕니다.
 const levelPx=13+treeSizes.level;
 const G=Math.max(TREE_GUTTER,treeSizes.level>0?treeLevelWidth(levelPx,String(people.reduce((most,p)=>Math.max(most,p.generation),1)).length)+6:0);
 const levelStyle=treeSizes.level?`;font-size:${levelPx}px;width:${G-4}px;white-space:nowrap`:'';
 const title=esc(scriptText(book.title))+' 가계도';
 const page=`tree-page${tall?' tall':''}${a3}`;
 // 전체 장 수: 다 만들면 그 수, 인쇄용 창이 알려 받은 수(sheets.upto), 모르고 인쇄하면(0) 번호만.
 const head=(number,note='')=>{const of=sheets.total??sheets.upto;return `<div class="tree-print-head"><strong>${title}</strong><span>${note?`<span class="tree-print-cont">${note}</span> · `:''}${number}${of===0?'':` / ${of??'…'}`}<span class="sheet-date-gap"> · </span><span class="sheet-date"></span></span></div>`;};
 const k=best.scale;
 // 쉴 때는 그때까지 만든 장을 미리보기에 먼저 세웁니다.
 if(enough)treePrintEnough=()=>{if(!enough(sheets))return false;if(!treePrintPaused)onMore?.(sheets);return true;};
 const start=sheets.length;
 if(withOverview)sheets.push({cls:`tree-page${best.paper===TALL?' tall':''}${a3}`,inner:()=>head(start+1)
  +(best.turned
   ?`<div class="tree-turned" style="width:${Math.ceil(H*k)}px;height:${Math.ceil(W*k)}px"><div class="tree-turned-inner" style="width:${Math.ceil(W*k)}px;height:${Math.ceil(H*k)}px;transform:translateX(${Math.ceil(H*k)}px) rotate(90deg)"><div class="tree-tile" style="zoom:${k};width:${W}px;height:${H}px">${treeCanvasHTML(all,true)}</div></div></div>`
   :`<div class="tree-tile" style="zoom:${k};width:${W}px;height:${H}px">${treeCanvasHTML(all,true)}</div>`)});
 // Each sheet is markup made when it is wanted: the preview puts in only the
 // sheets near what is in view, and the program's own browser only those it is
 // printing. Put in all at once, 2,092 sheets took the browser 5 to 18 seconds.
 const addTile=tile=>{
  // 장 번호는 그릴 때 셉니다. 전체 그림 장을 뒤에 뺄 수 있어서입니다.
  const entry={cls:page,inner:()=>{
   const number=sheets.indexOf(entry)+1;
   const {part,x,y,w,h,zoom}=tile;
   const whole=!x&&!y&&w===part.width&&h===part.height;
   const labels=(part.levelMarks||[]).filter(level=>level.y>=y&&level.y<y+h)
    .map(level=>`<span class="tree-tile-level" style="top:${level.y-14-y}px${levelStyle}">${esc(level.text)}</span>`).join('');
   const drawing=whole?treeCanvasHTML(part,true):treeTileHTML(part,x,y,w,h);
   return `${head(number,tile.place||'')}<div class="tree-tile tree-tile-part" style="zoom:${zoom};width:${w+G}px;height:${h}px">`
    +`<div class="tree-tile-shift" style="left:${G}px;top:0;width:${w}px;height:${h}px;overflow:hidden"><div style="position:absolute;left:${-x}px;top:${-y}px">${drawing}</div></div>${labels}</div>`;
  }};
  sheets.push(entry);
 };
 // 갈래 하나가 정해질 때마다 바로 그 장을 만듭니다.
 const tw=fixed?sheet.width/fixed-G:sheet.width/scale-G,th=fixed?sheet.height/fixed:Infinity;
 let told=performance.now();
 const onBranch=ids=>{
  treePrintWork.tilesDone++;
  const part=treeLayout(treePeople(ids));
  // Each sheet draws its own share as large as the sheet holds it, up to
  // twice the screen's size: a small branch no longer sits tiny in a corner.
  // A3는 종이가 1.414배라 키우는 한계도 1.414배로 둡니다(전에는 A3 종이에 A4 크기로 작게 찍혔음).
  if(!fixed)addTile({part,x:0,y:0,w:part.width,h:part.height,zoom:Math.min(TREE_PART_LARGEST*(a3?Math.SQRT2:1),sheet.width/(part.width+G),sheet.height/part.height)});
  else if(part.width<=tw+1&&part.height<=th+1)addTile({part,x:0,y:0,w:part.width,h:part.height,zoom:fixed});
  else{
   // 고정 배율도 갈래로 나눕니다(2026-12-13 사장님: 큰 그림을 벽보처럼 자르니 30만 명에서 윗대끼리
   // 수천 장씩 떨어져 빈 종이가 되고 1·2·3·4세대가 이어 보이지 않음). 종이보다 길거나 넓은 갈래는
   // 사람이 선 곳만 이어지는 장으로 나누고 `이어짐`을 적습니다.
   const boxes=part.placedCards.map(p=>part.pos.get(p.id));
   const cols=treeCuts(boxes.map(a=>[a.x,a.x+part.nodeW]),part.width,tw,true);
   const rows=treeCuts(boxes.map(a=>[a.y,a.y+part.nodeH]),part.height,th);
   // 장끼리 조금 겹칠 수 있으므로, 앞 장에 없던 사람이 온전히 들어가는 장만 만듭니다.
   const pieces=[];
   for(const [y0,y1] of rows){
    const row=boxes.filter(a=>a.y>=y0&&a.y<y1),printed=new Set();
    for(const [x0,x1] of cols){
     const fresh=row.filter(a=>!printed.has(a)&&a.x>=x0&&a.x+part.nodeW<=x1);
     if(!fresh.length)continue;
     fresh.forEach(a=>printed.add(a));
     pieces.push({part,x:x0,y:y0,w:x1-x0,h:y1-y0,zoom:fixed});
    }
   }
   pieces.forEach((piece,i)=>{if(pieces.length>1)piece.place=`이어짐 ${i+1}/${pieces.length}`;addTile(piece);});
  }
  if(onMore&&performance.now()-told>3000){told=performance.now();onMore(sheets);}
 };
 onMore?.(sheets);
 if(!ranged){
  await treeBranches(tw,fixed?1:Infinity,onBranch,people);
  // 갈래 장이 한 장뿐이면 전체 그림 장과 같은 그림이 두 번 나옵니다(2026-12-24 사장님: 후손 인쇄 1·2장이 같음). 전체 장을 뺍니다.
  if(withOverview&&sheets.length-start===2)sheets.splice(start,1);
  return;
 }
 // 구간을 적었을 때: 짧은 구간이 한 집안에 한 장씩 흩어지지 않게 읽을 만한 크기까지 줄여 여러 집안을 함께
 // 싣고, 한 집안은 조금 더 줄여서라도 한 장에 모읍니다. 배율을 골랐으면 그 배율을 지킵니다.
 const room=fixed?tw:Math.max(tw,sheet.width/TREE_RANGE_SHARED-G);
 await treeBranches(room,fixed&&H>th?1:Infinity,onBranch,people,fixed?room:Math.max(room,sheet.width/TREE_RANGE_LEAST-G));
}
// The tree's sheets in the preview: every one stands in its place at its size,
// and only those near what is in view are drawn.
let treeSheetsHeld=null,treeSheetsWatch=null,printStamp='';
function treeSheetFill(section){
 if(section.dataset.drawn)return;
 const sheet=treeSheetsHeld?.[Number(section.dataset.sheet)];
 if(!sheet)return;
 section.innerHTML=sheet.inner();
 section.dataset.drawn='1';
 section.querySelectorAll('.sheet-date').forEach(one=>{one.textContent=printStamp;});
}
function treeSheetEmpty(section){
 if(!section.dataset.drawn)return;
 section.innerHTML='';
 delete section.dataset.drawn;
}
// 가계도 인쇄 미리보기도 족보책처럼 Ctrl+휠이면 미리보기의 장만 키우고 줄입니다. 전에는 이 칸에 받는 곳이
// 없어 창 전체(설정 칸·단추까지)가 커지고 작아졌습니다(2026-12-13 사장님). 마우스가 가리키는 자리는 그대로 둡니다.
let treePreviewZoom=1,treePreviewZoomHand=false;
document.addEventListener('wheel',event=>{
 if(!(event.ctrlKey||event.metaKey)||!document.body.classList.contains('print-preview'))return;
 const frame=event.target instanceof Element&&event.target.closest('.tree-print-pages');
 if(!frame)return;
 event.preventDefault();
 const next=Math.min(4,Math.max(0.2,treePreviewZoom*(event.deltaY<0?1.12:1/1.12)));
 if(next===treePreviewZoom)return;
 const box=frame.getBoundingClientRect(),x=event.clientX-box.left,y=event.clientY-box.top;
 const ratio=next/treePreviewZoom,left=(frame.scrollLeft+x)*ratio-x,top=(frame.scrollTop+y)*ratio-y;
 treePreviewZoom=next;treePreviewZoomHand=true;
 frame.style.setProperty('--tree-preview-zoom',next);
 frame.scrollLeft=left;frame.scrollTop=top;
},{passive:false});
// 가계도 그림 칸 밖(도구 줄·왼쪽 칸·페이지 위쪽)에서 돌린 Shift+휠도 그림을 좌우로 옮깁니다. 탭을 옮긴 직후에는
// 그림 칸이 화면 아래쪽에서 시작해 마우스가 그 위에 있으면 먹히지 않았습니다(2026-12-26 사장님: 먹혔다 안 먹혔다).
document.addEventListener('wheel',event=>{
 if(!event.shiftKey||event.ctrlKey||event.metaKey||event.defaultPrevented||!(event.deltaY||event.deltaX))return;
 if(document.body.classList.contains('print-preview')||document.querySelector('dialog[open]'))return;
 const frame=document.querySelector('#view .zoom-scroll');
 if(view!=='tree'||!frame?.offsetParent||!frame.querySelector('.tree-cards')||frame.scrollWidth<=frame.clientWidth)return;
 if(event.target instanceof Element&&event.target.closest('.zoom-scroll, input, textarea, select'))return;
 event.preventDefault();
 const unit=event.deltaMode===1?40:event.deltaMode===2?frame.clientWidth:1;
 frame.scrollLeft+=(event.deltaY||event.deltaX)*unit;
},{passive:false});
let treeSheetsKeepSpot=false;
function treeSheetsPut(sheets,watch=true){
 treeSheetsWatch?.disconnect();
 // 한글·漢字만 바꿀 때는 장 크기가 같으므로 보던 자리를 그대로 둡니다(2026-12-25 사장님: 화면이 튐).
 const old=document.querySelector('.tree-print-pages'),spot=treeSheetsKeepSpot&&old?{top:old.scrollTop,left:old.scrollLeft}:null;
 treeSheetsKeepSpot=false;
 old?.remove();
 treeSheetsHeld=sheets;
 printStamp=new Date().toLocaleString('ko-KR',{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});
 $('#view').insertAdjacentHTML('beforeend',`<div class="tree-print-pages">${sheets.map((sheet,i)=>`<section class="${sheet.cls}" data-sheet="${i}"></section>`).join('')}</div>`);
 const frame=document.querySelector('.tree-print-pages');
 // The program's own browser draws the sheets it prints itself (printKeep).
 if(!watch)return;
 // 가로 장이나 A3 장은 미리보기 칸보다 넓어 오른쪽이 가려졌습니다(2026-12-24). Ctrl+휠로 직접 맞춘 적이
 // 없으면 칸 너비에 맞게 줄여 보여 줍니다(키우지는 않음). 인쇄·PDF 크기는 그대로입니다.
 const first=frame.querySelector('section');
 if(!treePreviewZoomHand&&first&&frame.clientWidth>100){
  frame.style.setProperty('--tree-preview-zoom',1);
  const wide=first.getBoundingClientRect().width;
  if(wide)treePreviewZoom=Math.min(1,(frame.clientWidth-48)/wide);
 }
 frame.style.setProperty('--tree-preview-zoom',treePreviewZoom);
 if(spot){frame.scrollTop=spot.top;frame.scrollLeft=spot.left;}
 // 보이는 장은 바로 그립니다. 지켜보기(IntersectionObserver)에만 맡기면 한두 화면 동안 빈 종이가 보였습니다.
 const reach=frame.getBoundingClientRect().bottom+1200;
 for(const section of frame.children){if(section.getBoundingClientRect().top>reach)break;treeSheetFill(section);}
 treeSheetsWatch=new IntersectionObserver(entries=>{
  for(const entry of entries)(entry.isIntersecting?treeSheetFill:treeSheetEmpty)(entry.target);
 },{root:frame,rootMargin:'1200px 0px'});
 frame.querySelectorAll('section').forEach(section=>treeSheetsWatch.observe(section));
}
// 만드는 중에도 다 된 장부터 미리보기에 세웁니다(2026-12-13 사장님: 다 만들 때까지 빈 화면이면 뭔가
// 나오는지 알 수 없음). 처음 부르면 칸을 새로 놓고, 그다음부터는 새로 생긴 장만 뒤에 붙입니다.
function treeSheetsGrow(sheets){
 let frame=document.querySelector('.tree-print-pages');
 if(!frame||treeSheetsHeld!==sheets){
  if(!sheets.length)return;
  treeSheetsPut(sheets);
  document.body.classList.add('print-tree');
  if(!printQuietHidden())document.body.classList.add('print-making');
  document.body.classList.remove('print-waiting','print-rescale');
  if(!printQuietHidden())printEarly();
  return;
 }
 const have=frame.children.length;
 if(have>=sheets.length)return;
 let html='';
 for(let i=have;i<sheets.length;i++)html+=`<section class="${sheets[i].cls}" data-sheet="${i}"></section>`;
 frame.insertAdjacentHTML('beforeend',html);
 for(let i=have;i<sheets.length;i++)treeSheetsWatch?.observe(frame.children[i]);
}
// Only the sheets asked for, drawn and shown; the rest set aside. The program's
// own browser calls this before each share of the PDF (backend/printing.py).
async function printKeep(kind,keep){
 const on=new Set(keep),last=highest(keep);
 const all=document.querySelectorAll(kind==='tree'?'.tree-print-pages .tree-page':'#view .book-sheet');
 all.forEach((one,i)=>{
  // 족보책은 장 번호(data-no)로: 인쇄용 창은 맡은 장보다 앞의 장을 버려 자리 순서가 장 번호와 다릅니다.
  const no=kind==='tree'?Number(one.dataset.sheet)+1||i+1:Number(one.dataset.no)||i+1,kept=on.has(no);
  if(kind==='tree')(kept?treeSheetFill:treeSheetEmpty)(one);
  one.style.display=kept?'':'none';
  one.style.breakAfter=no===last?'auto':'';
 });
 await document.fonts.ready;
 await Promise.all([...document.images].filter(img=>!img.complete).map(img=>new Promise(done=>{img.onload=img.onerror=done;})));
 return all.length;
}
// 만드는 중에 배율을 바꾸면 하던 것은 멈추고 새 배율로 다시 만듭니다(한 번에 하나만).
let treePrintRun=0,treePrintGoing=null;
// 미리보기는 보고 있는 장보다 이만큼 앞까지만 만들어 둡니다. 아래로 내리면 이어서 만듭니다.
const TREE_PREVIEW_AHEAD=40;
let treePreviewWant=TREE_PREVIEW_AHEAD;
function treePreviewMore(seen){
 if(printLayerKind!=='tree'||!printMaking||seen+TREE_PREVIEW_AHEAD<=treePreviewWant)return;
 treePreviewWant=seen+TREE_PREVIEW_AHEAD;
 treePrintWake?.();
}
async function treePrintBuild(){
 const run=++treePrintRun;
 // 쉬고 있던 앞의 만들기를 바로 깨워 멈추게 합니다(깨우지 않으면 1초 뒤에야 멈춤을 알아챕니다).
 treePrintWake?.();
 if(treePrintGoing)await treePrintGoing.catch(()=>{});
 if(run!==treePrintRun)return;
 await nextPaint();
 const current=()=>printLayerKind==='tree'&&run===treePrintRun;
 treePreviewWant=TREE_PREVIEW_AHEAD;
 treePrintGoing=treePrintHTML(()=>!current(),sheets=>{if(current())treeSheetsGrow(sheets);},sheets=>sheets.length>=treePreviewWant);
 let sheets;
 try{sheets=await treePrintGoing;}finally{treePrintGoing=null;}
 if(!current())return;
 if(!sheets.length){closePrintLayer();message('인쇄할 인물 없음','error');return;}
 // 미리 세운 장은 그대로 두고 남은 장만 붙입니다. 이미 그린 장은 머리의 `… / 전체`를 고쳐 다시 그립니다.
 if(treeSheetsHeld===sheets&&document.querySelector('.tree-print-pages')){
  treeSheetsGrow(sheets);
  document.querySelectorAll('.tree-print-pages section[data-drawn]').forEach(one=>{treeSheetEmpty(one);treeSheetFill(one);});
 }else treeSheetsPut(sheets);
 document.body.classList.add('print-tree');
 printLayerReady(sheets.length);
}
// 인쇄 창의 [한글 | 漢字](2026-12-25 사장님): 족보 보기(본문) 표기를 따르고 바꿉니다(처음에 제목 줄 표기를 따랐더니
// 단추는 한글인데 족보책은 漢字로 나왔음). 창을 닫았다 열면 화면이 튀고 깜빡여(사장님) 창은 그대로 두고 그 자리에서
// 장만 다시 만듭니다: 가계도는 배율을 바꿀 때처럼, 족보책은 책을 다시 짜고 표지·속지·뒷지는 그 표기로 다시 그립니다.
// 뒤의 본 화면은 인쇄 창을 닫을 때 새 표기로 다시 그립니다.
let printScriptChanged=false;
$('#printScript').onclick=async()=>{
 const kind=printLayerKind;
 if(!kind)return;
 if(!hanjaReadings)await loadHanjaDict().catch(()=>{});
 if(!hanjaReadings)return;
 const sw=SCRIPT_SWITCHES.page,mode=sw.get()==='hangul'?'hanja':'hangul';
 sw.set(mode);try{localStorage.setItem(sw.key,mode);}catch{}
 paintScriptToggle();
 printScriptChanged=true;
 // 빨리 여러 번 누르면 누를 때마다 장을 새로 만들어 장이 한글·漢字로 오락가락했습니다(2026-12-25 사장님).
 // 단추는 바로 바꾸고, 장은 누르기를 멈춘 뒤 마지막 표기로 한 번만 만듭니다. 처음 표기로 돌아왔으면 그대로 둡니다.
 clearTimeout(printScriptTimer);
 printScriptTimer=setTimeout(()=>printScriptApply(kind),300);
};
async function printScriptApply(kind){
 if(printLayerKind!==kind)return;
 const mode=SCRIPT_SWITCHES.page.get();
 if(mode===printScriptDrawn)return;
 printScriptDrawn=mode;
 if(kind==='tree'){await treePrintRemake(true);return;}
 // 표지·속지·뒷지는 그 한 장만 다시 그리고, 본문 장은 [본문]으로 돌아올 때 갈아 끼웁니다.
 if(printWhat!=='book'){coverPagesPut(printWhat);printBookStale=true;return;}
 await printBookRescript();
}
let printBookStale=false;
async function printBookRescript(){
 printBookStale=false;
 printMaking=true;
 printQuietStart('book');
 view='book';
 bookSwapInPrint=true;
 try{await relayoutBook();}finally{bookSwapInPrint=false;}
 await bookDone();
 // 표지·속지·뒷지로 옮겨 가 있어도 끝난 것은 알립니다. 아니면 "생성 중"과 잠금이 남았습니다.
 if(printLayerKind==='book')printLayerReady(bookStore.total||bookMadeCount);
 printScriptChanged=false;
}
let treePrintShown=false;
$('#printTree').onclick=async()=>{
 const shown=treePrintShown;treePrintShown=false;
 if(!await leaveEdits())return;
 // 가계도 화면 줄의 [인쇄 / PDF]로 열었고 [이 인물과 후손 보기]·[이 인물 중심 관계 인물 보기]로 몇 사람만 보이면 보이는 그대로 인쇄합니다(2026-12-25 사장님).
 // 인물 창 [이 분과 후손 인쇄]로 고른 분이 있으면 그쪽을 따릅니다.
 if(shown&&view==='tree'&&!treePrintRoot&&treeFocusIds()){
  if(treeFocus.kind==='desc')treePrintRoot=treeFocus.id;else treePrintFamily=treeFocus.id;
 }
 view='tree';$('#search').value='';
 treePreviewZoomHand=false;
 openPrintLayer('tree');
 paintPrintRoot();
 await treePrintBuild();
};
// A new scale makes the sheets again; the choice stays for the next print, and
// the program's own browser (backend/printing.py) reads it from the same place.
$('#printPaper').onchange=async()=>{
 try{localStorage.setItem(printPaperKey(printLayerKind),$('#printPaper').value);}catch{}
 if(printLayerKind==='tree')await treePrintRemake();
 else{bookPaperMark();$('#printLayerInfo').textContent=$('#printLayerInfo').textContent.replace(/A[34]$/,printPaper());}
};
$('#printTurn').onchange=async()=>{
 try{localStorage.setItem('jocbo.treePrintTurn',$('#printTurn').value);}catch{}
 await treePrintRemake();
};
$('#printScale').onchange=async()=>{
 try{localStorage.setItem('jocbo.treePrintScale',$('#printScale').value);}catch{}
 await treePrintRemake();
};
$('#printGens').oninput=()=>{$('#printGensError').hidden=true;$('#printGens').removeAttribute('aria-invalid');};
$('#printGens').onchange=async()=>{
 if(!treeGensCheck())return;
 const text=$('#printGens').value.trim();
 if(text===treePrintGens)return;
 treePrintGens=text;
 await treePrintRemake();
};
// 배율이나 세대 구간을 바꾸면 장을 처음부터 다시 만듭니다.
async function treePrintRemake(quiet=false){
 if(printLayerKind!=='tree')return;
 printMaking=true;
 // 한글·漢字만 바꿀 때는 회색 대기 막을 덮지 않고 보던 장을 둔 채 새 장이 서면 한 번에 바꿉니다
 // (2026-12-25 사장님: 화면 전체가 어두워졌다 밝아지며 깜빡임).
 if(quiet&&document.querySelector('.tree-print-pages section')){
  treeSheetsKeepSpot=true;
  printQuietStart('tree');
  await treePrintBuild();
  return;
 }
 treeSheetsKeepSpot=false;
 printBusy(true);
 // 배율을 바꾸면 전처럼 가운데 대기 표시로 돌아갑니다. 진행 카드 모양이 남아 있으면 대기 표시가
 // 왼쪽의 큰 붉은 칸으로 나왔습니다(2026-12-13 사장님). 새 장이 보이기 시작하면 다시 카드가 됩니다.
 document.body.classList.remove('print-making');
 document.body.classList.add('print-waiting');
 // 바꾸기 전의 장이 보이고 있을 때만 그 위에 글씨만 띄웁니다. 아직 장이 없으면 처음 열 때와 같은 바탕.
 if(document.querySelector('.tree-print-pages section'))document.body.classList.add('print-rescale');
 printWaitStart('tree');
 $('#printLayerInfo').textContent='';
 printStatus('인쇄할 페이지 생성 중…');
 await nextPaint();
 await treePrintBuild();
}
window.addEventListener('afterprint',()=>{
 // In the preview the pages stay, for another print or a PDF, until it is closed.
 if(printLayerKind||!document.body.classList.contains('print-tree'))return;
 document.body.classList.remove('print-tree');
 document.querySelector('.tree-print-pages')?.remove();
});
$('#sample').onclick=run(async()=>{const button=$('#sample');button.disabled=true;try{const b=await api('/books/sample','POST');await loadBooks(b.id);message('예제 족보 추가 완료 — 金海金氏族譜 (가상 인물 20명)');}finally{button.disabled=false;}});
// ── 내보내기 · 불러오기 ────────────────────────────
// 족보를 엑셀 가계도나 GEDCOM 파일로 내려받고, 같은 파일을 새 족보로 불러옵니다.
// 불러올 파일은 먼저 서버가 읽어 보여 주고, [새 족보로 저장]을 눌러야 저장됩니다.
function download(path){const a=document.createElement('a');a.href='/api'+path;a.download='';document.body.append(a);a.click();a.remove();}
// 내보낼 족보는 창 안에서 고릅니다. 처음에는 지금 보고 있는 족보가 골라져 있고,
// 이름이 같은 족보도 구분되도록 인원을 함께 적습니다.
$('#exportOpen').onclick=run(async()=>{
 if(!await leaveSiblings(false,'저장하지 않은 형제 순서가 있습니다. 저장하고 계속할까요?'))return;
 const all=await api('/books');
 if(!all.length){message('내보낼 족보 없음','error');return;}
 $('#exportBook').innerHTML=all.map(b=>`<option value="${b.id}">${esc(headScriptText(b.title))} · ${b.people}명</option>`).join('');
 if(book)$('#exportBook').value=String(book.id);
 $('#exportDialog').showModal();
});
$('#closeExport').onclick=()=>$('#exportDialog').close();
// 30만 명 족보는 파일을 만드는 데 GEDCOM 14초, 엑셀 53초가 걸립니다(2026-12-12 시험). 만드는 동안은
// 창 안에 돌아가는 표시와 안내를 두고, 다 받은 뒤에 저장하고 창을 닫습니다.
const EXPORT_NOTE='파일은 내려받기 폴더에 저장됩니다.';
document.querySelectorAll('[data-export]').forEach(button=>button.onclick=async()=>{
 const select=$('#exportBook'),title=select.selectedOptions[0]?.textContent.replace(/ · [\d,]+명$/,'')||'';
 const kind=button.dataset.export==='ged'?'GEDCOM 파일':'엑셀 가계도',note=$('#exportDialog .export-note');
 const parts=[select,...document.querySelectorAll('[data-export]')];
 parts.forEach(el=>el.disabled=true);
 note.classList.add('export-working');
 note.innerHTML=`<i aria-hidden="true"></i><span>「${esc(title)}」 ${kind}${button.dataset.export==='ged'?'을':'를'} 만드는 중입니다. 인물이 많으면 1분쯤 걸립니다.</span>`;
 try{
  const r=await fetch(`/api/books/${select.value}/export?format=${button.dataset.export}`,{credentials:'same-origin'});
  if(!r.ok){let detail;try{detail=(await r.json()).detail;}catch{}throw Error(errorText(detail)||'파일을 만들지 못했습니다.');}
  const header=r.headers.get('Content-Disposition')||'',named=/filename\*=UTF-8''([^;]+)/.exec(header);
  const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');
  a.href=url;a.download=named?decodeURIComponent(named[1]):'';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  $('#exportDialog').close();
  message(`「${title}」 ${kind} 내려받기 완료`);
 }catch(err){$('#exportDialog').close();message(err.message,'error');}
 finally{parts.forEach(el=>el.disabled=false);note.classList.remove('export-working');note.textContent=EXPORT_NOTE;}
});
// 불러오기는 30만 명이면 읽기 40초, 저장 2분 반이 걸립니다(2026-12-12 시험). 버튼 글자만 바뀌면 멈춘 줄
// 알므로, 창 아래에 돌아가는 표시와 안내, 지난 초를 둡니다.
async function importBusy(label,text,task){
 const note=$('#importWorking'),started=Date.now();
 const tick=()=>{const s=Math.floor((Date.now()-started)/1000);note.querySelector('span').textContent=text+(s>=3?` · ${s}초 지남`:'');};
 tick();note.hidden=false;const timer=setInterval(tick,1000);
 $('#importFile').disabled=true;
 try{return await busy($('#importSave'),label,task);}
 finally{clearInterval(timer);note.hidden=true;$('#importFile').disabled=false;}
}
let importFamily=null;
const IMPORT_FORMATS={gedcom:'GEDCOM',xlsx:'엑셀 가계도',csv:'CSV'};
// 창 안의 빨간 안내 줄(인물·원문 읽기·불러오기 창)마다 오른쪽에 × 닫기를 둡니다(2026-12-12 사장님).
// 글이 바뀔 때마다 ×를 다시 붙이고, 누르면 그 줄만 닫습니다.
function closableNote(el){
 const add=()=>{if(!el.querySelector(':scope > .note-close')&&el.textContent.trim()){
  const b=document.createElement('button');b.type='button';b.className='note-close';b.setAttribute('aria-label','안내 닫기');b.textContent='×';
  b.onclick=()=>{el.hidden=true;};el.append(b);}};
 new MutationObserver(add).observe(el,{childList:true,characterData:true,subtree:true});add();
}
document.querySelectorAll('dialog .form-error').forEach(closableNote);
function importError(text=''){const el=$('#importError');el.textContent=text;el.hidden=!text;}
function resetImport(){importFamily=null;importPlan=null;$('#importFile').value='';$('#importPreview').hidden=true;$('#importMode').hidden=true;$('#importSave').disabled=true;$('#importSave').textContent='새 족보로 저장';importError('');}
$('#importOpen').onclick=()=>{resetImport();$('#importDialog').showModal();};
$('#closeImport').onclick=$('#importCancel').onclick=()=>$('#importDialog').close();
document.querySelectorAll('[data-template]').forEach(button=>button.onclick=()=>download('/import/template?format='+button.dataset.template));
$('#importFile').onchange=async()=>{
 const file=$('#importFile').files[0];
 importFamily=null;importPlan=null;$('#importSave').disabled=true;$('#importPreview').hidden=true;$('#importMode').hidden=true;$('#importSave').textContent='새 족보로 저장';importError('');
 if(!file)return;
 const data=new FormData();data.append('file',file);
 await readImport(()=>api('/import/preview','POST',data));
};
async function readImport(request){
 try{importFamily=await importBusy('읽는 중…','파일을 읽는 중입니다. 인물이 많으면 1분쯤 걸립니다.',request);}
 catch(err){importFamily=null;$('#importSave').disabled=true;importError(err.message);return;}
 paintImport(importFamily);
}
// 반영 직전에 저장해 둔 백업. 펼칠 때 목록을 받아 오고, 고르면 파일을 고른 것처럼 미리보기로 읽습니다.
$('#importBackups').ontoggle=async()=>{
 if(!$('#importBackups').open)return;
 const list=$('#importBackupList');
 list.innerHTML='<p class="muted">읽는 중…</p>';
 let backups=[];
 try{backups=await api('/backups');}catch(err){list.innerHTML=`<p class="form-error">${esc(err.message)}</p>`;return;}
 list.innerHTML=backups.length?backups.map(b=>`<button type="button" class="link-button" data-backup="${esc(b.name)}">${esc(headScriptText(b.title))} · ${esc(b.time)}</button>`).join('')
  :'<p class="muted">백업이 없습니다. 기존 족보에 반영하거나 족보를 지우면, 그 직전의 족보가 저절로 저장되어 여기에 나옵니다.</p>';
 list.querySelectorAll('[data-backup]').forEach(button=>button.onclick=async()=>{
  $('#importFile').value='';importError('');
  await readImport(()=>api('/import/backup','POST',{name:button.dataset.backup}));
 });
};
// 미리보기는 가계도처럼 들여 써서 보여 줍니다. 배우자는 같은 줄에 配로 붙입니다.
function importOutline(f,limit=400){
 const byKey=new Map(f.people.map(p=>[p.key,p]));
 const parentsOf=new Map(),childrenOf=new Map(),matesOf=new Map();
 const push=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value);};
 f.parents.forEach(([p,c])=>{push(parentsOf,c,p);push(childrenOf,p,c);});
 f.spouses.forEach(([a,b])=>{push(matesOf,a,b);push(matesOf,b,a);});
 const order=new Map(f.people.map((p,i)=>[p.key,i]));
 // 혼인으로 들어온 사람: 부모가 기록에 없고, 배우자는 부모가 있거나 먼저 적힌 사람.
 const guest=new Set();
 f.spouses.forEach(([a,b])=>{
  const pa=parentsOf.has(a),pb=parentsOf.has(b);
  if(pa&&!pb)guest.add(b);else if(pb&&!pa)guest.add(a);else if(!pa&&!pb)guest.add(order.get(a)<order.get(b)?b:a);
 });
 const name=p=>p.hanja_name&&p.hanja_name!==p.korean_name?`${p.hanja_name}(${p.korean_name})`:p.korean_name;
 const lines=[],seen=new Set(),base=lowest(f.people.map(p=>p.generation));
 const walk=(key,depth)=>{
  const stack=[[key,depth]];
  while(stack.length&&lines.length<limit){
   const [k,d]=stack.pop();
   if(seen.has(k))continue;
   seen.add(k);
   const p=byKey.get(k),mates=(matesOf.get(k)||[]).filter(m=>guest.has(m)&&!seen.has(m));
   mates.forEach(m=>seen.add(m));
   const born=p.birth_date?` ${p.birth_date}`:'';
   lines.push(`${'    '.repeat(d)}${p.generation}세 ${name(p)}${born}`+mates.map(m=>` · 配 ${name(byKey.get(m))}`).join(''));
   const kids=[...new Set([k,...mates].flatMap(x=>childrenOf.get(x)||[]))].sort((a,b)=>order.get(a)-order.get(b));
   kids.reverse().forEach(c=>stack.push([c,d+1]));
  }
 };
 f.people.filter(p=>!parentsOf.has(p.key)&&!guest.has(p.key)).sort((a,b)=>a.generation-b.generation||order.get(a.key)-order.get(b.key)).forEach(p=>walk(p.key,p.generation-base));
 f.people.forEach(p=>{if(!seen.has(p.key))walk(p.key,0);});
 const rest=f.people.length-seen.size;
 return lines.join('\n')+(rest>0?`\n… 외 ${rest}명`:'');
}
// 반영할 족보와 그 족보에 반영하면 바뀌는 내용. 이 프로그램에서 내보낸 파일이면 미리 정해져 오고,
// 다른 파일은 "반영할 족보"를 고르면 그때 서버에 물어 받습니다.
let importPlan=null;
function importBody(extra={}){
 return {people:importFamily.people,parents:importFamily.parents,spouses:importFamily.spouses,
  book:importFamily.book,book_key:importFamily.book_key||'',...extra};
}
async function paintImport(f){
 $('#importTitle').value=f.book.title||'';
 const gens=f.people.map(p=>p.generation);
 const range=gens.length?` · ${lowest(gens)}세~${highest(gens)}세`:'';
 $('#importSummary').innerHTML=`<strong>${esc(IMPORT_FORMATS[f.format]||'')}</strong> · 인물 ${f.people.length}명 · 부모-자녀 ${f.parents.length}건 · 부부 ${f.spouses.length}건${range}`;
 const shown=50;
 $('#importNotes').innerHTML=f.errors.map(t=>`<li class="error">${esc(t)}</li>`).join('')
  +f.warnings.slice(0,shown).map(t=>`<li>${esc(t)}</li>`).join('')
  +(f.warnings.length>shown?`<li>외 알림 ${f.warnings.length-shown}건</li>`:'');
 $('#importTree').textContent=f.people.length&&!f.errors.length?importOutline(f):'';
 importPlan=f.target||null;
 $('#importMode').hidden=!!f.errors.length;
 // 이 프로그램에서 내보낸 파일이고 그 족보가 아직 있으면 "기존 족보에 반영"을 먼저 골라 둡니다.
 document.querySelector(`[name="importMode"][value="${importPlan?'merge':'new'}"]`).checked=true;
 let all=[];
 try{all=await api('/books');}catch{}
 $('#importTarget').innerHTML='<option value="">반영할 족보를 고르십시오</option>'
  +all.map(b=>`<option value="${b.id}">${esc(headScriptText(b.title))} · ${b.people}명</option>`).join('');
 $('#importTarget').value=importPlan?String(importPlan.id):'';
 $('#importPreview').hidden=false;
 paintImportMode();
 if(f.errors.length)importError('고칠 줄 있음 · 아래 줄을 파일에서 고친 뒤 다시 선택');
}
function importMode(){return document.querySelector('[name="importMode"]:checked')?.value==='merge'?'merge':'new';}
// 반영이면 반영할 족보와 바뀌는 내용을, 새 족보면 족보명과 가계도 미리보기를 보여 줍니다.
function paintImportMode(){
 const merge=importMode()==='merge',ready=importFamily&&!importFamily.errors.length;
 $('#importTargetWrap').hidden=!merge;
 $('#importTitleWrap').hidden=merge;
 $('#importPlan').hidden=!merge;
 $('#importPlan').innerHTML=merge?(importPlan?importPlanHTML(importPlan.plan,importPlan.title):'<p class="muted">반영할 족보를 고르면, 반영했을 때 바뀌는 내용을 여기에 보여 드립니다.</p>'):'';
 const tree=!merge&&!!$('#importTree').textContent;
 $('#importTree').hidden=$('#importTreeHead').hidden=!tree;
 $('#importSave').textContent=merge?'기존 족보에 반영':'새 족보로 저장';
 $('#importSave').disabled=!ready||(merge&&!importPlan);
}
document.querySelectorAll('[name="importMode"]').forEach(radio=>radio.onchange=paintImportMode);
$('#importTarget').onchange=async()=>{
 const id=$('#importTarget').value;
 importPlan=null;importError('');
 if(id){
  try{importPlan=await importBusy('계산 중…','기존 족보와 견주어 바뀌는 곳을 셈하는 중입니다. 인물이 많으면 몇 분 걸립니다.',()=>api(`/books/${id}/merge/preview`,'POST',importBody()));}
  catch(err){if(!err.quiet)importError(err.message);}
 }
 paintImportMode();
};
// "…으로/…로": 마지막 글자에 받침이 있으면(ㄹ 받침은 빼고) "으로"를 붙입니다. 숫자는 읽는 소리로 봅니다.
function ro(text){
 const last=String(text).trim().slice(-1),digits={'0':1,'1':0,'2':0,'3':1,'4':0,'5':0,'6':1,'7':0,'8':0,'9':0};
 if(last in digits)return text+(digits[last]?'으로':'로');
 const code=last.charCodeAt(0)-0xAC00;
 if(code<0||code>11171)return text+'(으)로';
 const final=code%28;
 return text+(final===0||final===8?'로':'으로');
}
function subject(word){return word+(word==='세'?'가':'이');}
// 반영 미리보기. 짧게 끊지 않고 문장으로 적습니다. 지워지는 내용이 있으면 붉은 경고를 맨 위에 둡니다.
function importPlanHTML(plan,title){
 const limit=100,names=list=>list.slice(0,limit).map(name=>esc(name)+' 님').join(', ')+(list.length>limit?` 외 ${list.length-limit}명`:'');
 const longText=word=>word==='기록';
 let html='';
 if(plan.erased.length){
  html+=`<div class="import-warning" role="alert"><strong>⚠ 주의: 파일에 비어 있는 칸이 있어, 족보의 기존 내용 ${plan.erased.length}건이 지워집니다.</strong><ul>`
   +plan.erased.slice(0,limit).map(e=>`<li>${esc(e.name)} 님의 ${esc(e.word)}${longText(e.word)?'':' '+esc(e.old)}</li>`).join('')
   +`</ul><p>지우려는 것이 아니라면 [닫기]를 누르고, 파일에서 그 칸을 다시 채운 뒤 불러오십시오.</p></div>`;
 }
 const sentences=[];
 if(plan.added.length)sentences.push(`새로 추가되는 사람은 ${plan.added.length}명입니다.`);
 if(plan.changed.length)sentences.push(`기록이 바뀌는 사람은 ${plan.changed.length}명입니다.`);
 if(plan.erased.length)sentences.push(`지워지는 내용은 ${plan.erased.length}건입니다.`);
 if(plan.same)sentences.push(`나머지 ${plan.same}명은 그대로입니다.`);
 const nothing=!plan.added.length&&!plan.changed.length&&!plan.erased.length&&!plan.links_added&&!plan.links_removed;
 html+=`<p class="import-summary">이 파일을 「${esc(headScriptText(title))}」에 반영하면 다음과 같이 바뀝니다. ${sentences.join(' ')}</p>`;
 if(nothing)html='<p class="import-summary">이 파일과 「'+esc(headScriptText(title))+'」의 내용이 같아서, 반영해도 바뀌는 내용이 없습니다.</p>';
 const lines=[];
 if(plan.added.length)lines.push(`새로 추가되는 사람: ${plan.added.slice(0,limit).map(esc).join(', ')}${plan.added.length>limit?` 외 ${plan.added.length-limit}명`:''}`);
 for(const c of plan.changed.slice(0,limit)){
  for(const [word,old,now] of c.fields){
   if(longText(word))lines.push(`${esc(c.name)} 님의 기록이 바뀝니다.`);
   else if(old===''||old==null)lines.push(`${esc(c.name)} 님의 ${esc(subject(word))} ${esc(ro(String(now)))} 새로 적힙니다.`);
   else lines.push(`${esc(c.name)} 님의 ${esc(subject(word))} ${esc(String(old))}에서 ${esc(ro(String(now)))} 바뀝니다.`);
  }
 }
 if(plan.links_added&&plan.links_removed)lines.push(`가족 관계 ${plan.links_added}건이 새로 이어지고, ${plan.links_removed}건이 끊어집니다.`);
 else if(plan.links_added)lines.push(`가족 관계 ${plan.links_added}건이 새로 이어집니다.`);
 else if(plan.links_removed)lines.push(`가족 관계 ${plan.links_removed}건이 끊어집니다.`);
 if(lines.length)html+=`<ul class="import-changes">${lines.map(line=>`<li>${line}</li>`).join('')}</ul>`;
 if(plan.ambiguous&&plan.ambiguous.length)html+=`<p class="import-plan-line">${names(plan.ambiguous)}은(는) 족보에 이름과 세가 같은 사람이 여럿 있어 같은 사람인지 알 수 없으므로, 새 사람으로 추가됩니다. 같은 사람이라면 [닫기]를 누르고, 파일에서 그 사람의 부모를 족보와 같게 적은 뒤 다시 불러오십시오.</p>`;
 // 다른 프로그램의 일부만 담긴 파일이면 거의 모두가 "파일에 없는 사람"이라, 이름은 다섯까지만 적습니다.
 if(plan.missing.length){
  const few=plan.missing.slice(0,5).map(name=>esc(name)+' 님').join(', ');
  const rest=plan.missing.length>5?` 외 ${plan.missing.length-5}명`:'';
  html+=`<p class="muted">${few}${rest}은(는) 파일에 없지만 족보에서 지우지 않습니다.</p>`;
 }
 html+='<p class="muted">반영하기 직전에 지금의 족보를 백업 파일로 저장해 둡니다.</p>';
 return html;
}
$('#importSave').onclick=run(async()=>{
 if(!importFamily){await needChoice('불러올 파일을 아직 고르지 않음',$('#importFile'));return;}
 importError('');
 if(importMode()==='merge'){
  if(!importPlan){await needChoice('반영할 족보를 아직 고르지 않음');return;}
  const target=importPlan;
  let r;
  try{r=await importBusy('반영 중…','족보에 반영 중 · 인물이 많으면 몇 분 걸림',()=>api(`/books/${target.id}/merge`,'POST',importBody()));}
  catch(err){if(!err.quiet)importError(err.message);return;}
  $('#importDialog').close();
  await loadBooks(target.id);
  const done=[r.added?`추가 ${r.added}명`:'',r.changed?`수정 ${r.changed}명`:'',r.erased?`삭제 ${r.erased}건`:''].filter(Boolean);
  message(`「${headScriptText(target.title)}」 반영 완료 · ${done.length?done.join(' · '):'바뀐 내용 없음'}\n반영 전 족보 백업: ${r.backup}`);
  return;
 }
 const title=$('#importTitle').value.trim();
 if(!title){importError('족보명 입력 필요');$('#importTitle').focus();return;}
 let r;
 try{r=await importBusy('저장 중…','새 족보로 저장하는 중입니다. 인물이 많으면 몇 분 걸립니다(30만 명은 2분 반쯤).',()=>api('/books/import','POST',importBody({book:{...importFamily.book,title}})));}
 catch(err){if(!err.quiet)importError(err.message);return;}
 $('#importDialog').close();
 await loadBooks(r.id);
 message(`새 족보 불러오기 완료 · 인물 ${r.people}명`);
});
// Kept so that printing (printPrepare) starts only once the app has opened its
// own book: else the opening drew over the sheets just made.
const entered=enter().catch(()=>{});

// ── 스캔 보고 옮겨 적기 ────────────────────────
// A photographed page is read by eye and typed in beside it. Nothing is filed
// until the whole page is confirmed, and the server takes the lines together or
// not at all, so a page is never left half entered.
let scanRowSeq=0,scanZoom=1;
function scanError(text='',field){
 const box=$('#scanError');
 box.classList.remove('success');
 box.textContent=text;
 box.hidden=!text;
 if(field)field.focus();
}
// The notice the page shows for a save sits under the open dialog, which the
// browser keeps above everything; what a line's own save did is said inside it.
function scanNotice(text){
 const box=$('#scanError');
 box.classList.add('success');
 box.textContent=text;
 box.hidden=!text;
}
function scanRowFields(row){
 return name=>row.querySelector(`[name="${name}"]`);
}
// The image window's 한글/한자 switch turns each line's 본관 and 기록 over as
// the person window's does: what is shown may be the reading, what is kept
// is the text as read or typed.
const SCAN_SCRIPT_FIELDS=['bon_gwan','note'];
function scanStored(input){
 return input.dataset.shown!==undefined&&input.value===input.dataset.shown?input.dataset.stored:input.value;
}
function paintScanScript(){
 for(const row of document.querySelectorAll('.scan-row')){
  for(const name of SCAN_SCRIPT_FIELDS){
   const input=scanRowFields(row)(name);
   if(!input)continue;
   if(input.value!==input.dataset.shown)input.dataset.stored=input.value;
   input.value=dialogScriptText(input.dataset.stored||'');
   input.dataset.shown=input.value;
  }
  paintScanMatch(row);
 }
}
function scanRowHTML(id,generation){
 // 壻(사위): 딸의 남편 줄. 성별은 남으로 저장하고 바로 위 딸과 부부로 잇습니다(2027-01-03 손님 메일: 女 사위이름이 두 사람으로 나뉘어 헷갈림).
 const genders=[['미상','미상'],['남','남'],['여','여'],['壻','壻(사위)']]
  .map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
 return `<div class="scan-row" data-row="${id}">
  <label>세대<input name="generation" type="number" min="1" max="200" value="${generation}" placeholder="예: 9"></label>
  <label>한글명<input name="korean_name" maxlength="100" autocomplete="off" placeholder="예: 김지대"></label>
  <label>한자명<input name="hanja_name" maxlength="100" autocomplete="off" placeholder="예: 金之岱"></label>
  <button type="button" class="secondary scan-hanja" data-hanja-row="${id}">한자</button>
  <label>성별<select name="gender">${genders}</select></label>
  <button type="button" class="scan-drop" data-drop="${id}" aria-label="이 줄 지우기" title="이 줄 지우기">×</button>
  <label>본관<input name="bon_gwan" maxlength="200" autocomplete="off" placeholder="예: 청도"></label>
  <label>출생일<div class="date-control"><input name="birth_date" type="date" min="0001-01-01" max="${todayISO()}"><select name="birth_cal" class="date-cal" aria-label="출생일 양력·음력">${CAL_OPTIONS}</select></div></label>
  <label>사망일<div class="date-control"><input name="death_date" type="date" min="0001-01-01" max="${todayISO()}"><select name="death_cal" class="date-cal" aria-label="사망일 양력·음력">${CAL_OPTIONS}</select></div></label>
  <label>기록<textarea name="note" rows="2" maxlength="10000" autocomplete="off" placeholder="예: 字 仁甫(인보) · 號 靑山(청산)"></textarea></label>
  <p class="scan-match" hidden></p>
 </div>`;
}
function scanAddRow(){
 const rows=[...document.querySelectorAll('.scan-row')];
 const last=rows[rows.length-1];
 // A page runs down one generation at a time, so a new line starts where the
 // one above it left off rather than back at 1.
 const generation=last?(scanRowFields(last)('generation').value||1):1;
 $('#scanList').insertAdjacentHTML('beforeend',scanRowHTML(++scanRowSeq,generation));
 const added=$('#scanList').lastElementChild;
 if($('#scanFamily'))added.dataset.family='1';
 for(const native of added.querySelectorAll('input[type="date"]'))upgradeDateInput(native);
 watchCal(added);
 scanRowFields(added)('bon_gwan').value=book?dialogScriptText(book.bon_gwan||''):'';
 bindScanRow(added);
 paintScanCount();
 return added;
}
function bindScanRow(row){
 row.querySelector('[data-drop]').onclick=()=>{
  row.remove();
  if(!document.querySelector('.scan-row'))scanAddRow();
  paintScanCount();
 };
 const hanja=row.querySelector('[data-hanja-row]');
 hanja.onclick=async()=>{
  const korean=scanRowFields(row)('korean_name');
  if(!korean.value.trim()){scanError('한글명 입력 필요',korean);return;}
  scanError();
  // The picker writes into whatever field it was handed, so the hangul name is
  // read through a stand-in and the choice lands in 한자명.
  const source=Object.assign(document.createElement('input'),{name:'hanja_name',value:korean.value.trim()});
  try{
   const note=await openHanjaPicker([source],hanja);
   if(note){scanError(note);return;}
   hanjaState.target=scanRowFields(row)('hanja_name');
   prefillHanja(hanjaState.target.value);
  }catch(err){scanError(err.message);}
 };
 for(const name of ['korean_name','hanja_name','generation'])
  row.querySelector(`[name="${name}"]`).addEventListener('input',()=>{
   paintScanMatch(row);
   paintScanCount();
  });
}
// What a clearer reading is allowed to fill in, and what counts as nothing known.
const SCAN_FILLABLE=[['hanja_name','','한자명'],['bon_gwan','','본관'],
 ['gender','미상','성별'],['birth_date','','출생일'],['death_date','','사망일'],['note','','기록'],
 ['birth_cal','','출생일 양력·음력'],['death_cal','','사망일 양력·음력']];
// A name already in the book is far likelier to be the same person read again
// than a second person of the same name, so the line offers to fill that record
// in rather than quietly making a double.
function scanMatch(row){
 if(!book)return null;
 // A family read off the same spread but not of this book's line is not matched
 // against it: its 金鍾煥 is another man than this book's 金鍾煥.
 if(row.dataset.family==='1'&&scanFamilyTarget()!=='same')return null;
 const get=scanRowFields(row);
 const korean=get('korean_name').value.trim(),hanja=get('hanja_name').value.trim();
 if(!korean&&!hanja)return null;
 const generation=Number(get('generation').value)||0;
 const hits=book.persons.filter(person=>
  (korean&&person.korean_name===korean)||(hanja&&person.hanja_name&&person.hanja_name===hanja));
 if(!hits.length)return null;
 // The same characters are the same person before a shared hangul name is:
 // 金哲純 is not 金澈純, though both are 김철순.
 const exact=hits.filter(person=>hanja&&person.hanja_name===hanja);
 const pool=exact.length?exact:hits;
 return pool.find(person=>person.generation===generation)||pool[0];
}
// Another person with the same hangul name: the characters on the line and on
// record are both there and differ, or the book already holds more than one
// person of that name.
function isNamesake(row,found){
 const hanja=scanRowFields(row)('hanja_name').value.trim();
 if(hanja&&found.hanja_name&&found.hanja_name!==hanja)return true;
 if(otherPerson(row,found))return true;
 return book.persons.filter(person=>person.korean_name===found.korean_name).length>1;
}
// The same name is another person when the page puts the line in another
// 세대, or when it is a clan name alone (崔氏, a wife named by her clan) with
// another 본관: 全州崔氏 and 慶州崔氏 are two women.
function otherPerson(row,found){
 const get=scanRowFields(row);
 const generation=Number(get('generation').value)||0;
 if(generation&&found.generation&&generation!==found.generation)return true;
 const bon=get('bon_gwan').value.trim();
 return clanOnly(row,found)&&!!bon&&!!found.bon_gwan&&bon!==found.bon_gwan;
}
// 崔氏, 최씨: named by the clan alone, as a wife who married in is.
function clanOnly(row,found){
 const get=scanRowFields(row);
 return /[氏씨]$/.test(get('hanja_name').value.trim()||get('korean_name').value.trim()||found.hanja_name||'');
}
// The same rule the server keeps when it updates a note: an item is said
// already when, readings in brackets and spacing aside, the old note holds it.
// A second 父 or 字 is a misreading of the one on record, not news.
// A grave is one place too: the one on record, perhaps set right by hand, is
// kept over another reading of it.
const NOTE_ONE_OF=new Set(['父','夫','字','初名','一名','號','諱','墓','墓는']);
function mergedNote(old,fresh){
 const bare=text=>text.replace(/[\s·]|[(（][^)）]*[)）]/g,'');
 const held=bare(old);
 // 墓는 and 墓 are the one label.
 const head=item=>item.split(/\s+/)[0].replace(/는$/,'');
 const said=new Set(old.split(/\s*·\s*|\n/).map(item=>head(item.trim())).filter(Boolean));
 const extra=fresh.split(/\s*·\s*|\n/).map(item=>item.trim())
  .filter(item=>item&&bare(item)&&!held.includes(bare(item))
   &&!(NOTE_ONE_OF.has(head(item))&&said.has(head(item))));
 return extra.length?old+extra.map(item=>'\n'+item).join(''):old;
}
// 판독 줄 아래에 고르는 법을 적습니다(2027-01-03 사장님: 무엇이 동명이인인지, 어느 단추를 누르는지 알 수 없음).
// 안내 속 단추 이름은 옆 단추와 같은 모양으로 그립니다(2027-01-03 사장님: 글 대신 단추 모양이라야 바로 알아봄).
const SCAN_LOOK={update:'<i class="scan-look scan-look-update">업데이트</i>',apart:'<i class="scan-look scan-look-new">별도 등록</i>',add:'<i class="scan-look scan-look-add">신규 등록</i>'};
const SCAN_CHOICE=`같은 사람이면 ${SCAN_LOOK.update} · 다른 사람이면 ${SCAN_LOOK.apart}`;
// 족보에 있는 그 사람이 누구인지: 배우자, 없으면 아버지.
function scanWho(found){
 const mates=spousesOf(found.id).map(person=>esc(displayName(person,dialogScriptMode).primary));
 if(mates.length)return ` · 배우자 ${mates.join('·')}`;
 const father=parentsOfPerson(found.id).find(person=>person.gender==='남');
 return father?` · 부 ${esc(displayName(father,dialogScriptMode).primary)}`:'';
}
function paintScanMatch(row){
 const found=scanMatch(row),note=row.querySelector('.scan-match');
 if(!found){
  row.dataset.matchId='';
  row.dataset.fillId='';
  row.classList.remove('filling');
  // A line with a name that is not in the book yet says so, so every line
  // shows whether it adds a person or updates one.
  const get=scanRowFields(row);
  const named=get('korean_name').value.trim()||get('hanja_name').value.trim();
  note.hidden=!named;
  note.innerHTML=named?'<span><b class="scan-tag scan-tag-new">신규 인물</b> 족보에 없는 인물이면 '+SCAN_LOOK.add+'</span><button type="button" class="scan-new" data-save-row title="이 줄만 지금 족보에 등록">신규 등록</button>':'';
  if(named)note.querySelector('[data-save-row]').onclick=()=>saveScanRow(row);
  return;
 }
 // A 동명이인 — the same hangul name, other characters — may be someone else
 // altogether, so the line offers both: update the one on record, or enter a
 // new person. Filing the page takes it as the new person the characters say
 // it is, unless 업데이트 was chosen.
 // The very characters of a record are that record, even with a 동명이인 in
 // the book; only other characters make the line a question of who it is.
 const sameHanja=scanRowFields(row)('hanja_name').value.trim()===found.hanja_name;
 // Another 세대, or another 본관 for a clan name alone: likely someone else, so
 // the line asks, and is filed as a person apart unless 업데이트 is chosen.
 const other=otherPerson(row,found);
 // 崔氏 in the same 세대 and 본관 is likely the one on record, yet two brothers'
 // wives can both be 全州崔氏: the line may still be filed apart.
 const namesakes=book.persons.filter(person=>person.korean_name===found.korean_name).length>1||clanOnly(row,found);
 // 李氏처럼 본관·성씨만 적힌 부인은 같은 세대·본관이어도 다른 사람일 때가 많아, 기존 인물로 묶지 않고
 // [업데이트]·[별도 등록]을 묻고 [모두 등록]에서는 따로 등록합니다(2027-01-01 손님 메일: 여러 부인이 한 사람으로
 // 합쳐져 한 부인에게 남편이 여럿 붙음).
 const clan=clanOnly(row,found);
 if((isNamesake(row,found)&&!sameHanja)||other||clan){
  row.dataset.matchId=String(found.id);
  row.dataset.replace='';
  row.dataset.shownId='';
  // Filed with the page, a line with other characters is a new person; one
  // with the very characters of a record is that record.
  const same=scanRowFields(row)('hanja_name').value.trim()===found.hanja_name;
  if(row.dataset.namesake!==String(found.id)){row.dataset.namesake=String(found.id);row.dataset.fillId=same&&!other&&!clan?String(found.id):'';}
  row.classList.remove('filling');
  note.hidden=false;
  const bon=found.bon_gwan&&clanOnly(row,found)?` · ${esc(found.bon_gwan)}`:'';
  note.innerHTML=`<span><b class="scan-tag scan-tag-namesake">동명이인</b> <strong>${esc(displayName(found,dialogScriptMode).primary)}</strong> · ${found.generation}세대${bon}${scanWho(found)}`
   +`<br>${SCAN_CHOICE}</span>`
   +'<button type="button" class="scan-new scan-update" data-namesake="update" title="기존 인물의 빈칸·미상만 채움">업데이트</button>'
   +'<button type="button" class="scan-new" data-namesake="apart" title="다른 사람으로 따로 등록">별도 등록</button>';
  note.querySelector('[data-namesake="update"]').onclick=()=>{row.dataset.fillId=String(found.id);saveScanRow(row);};
  note.querySelector('[data-namesake="apart"]').onclick=()=>{row.dataset.fillId='';saveScanRow(row);};
  return;
 }
 // A name already in the book is that person read again, so the line always
 // updates the record; there is no second copy to make.
 row.dataset.matchId=String(found.id);
 row.dataset.fillId=String(found.id);
 row.classList.add('filling');
 // The line shows the record as 업데이트 will leave it, and 업데이트 keeps it
 // as the line shows it, corrections and all. Once, when the line first
 // meets the record: what the book already holds stands in each field, the
 // reading fills what it lacks, and the note has the book's items first and
 // the reading's new ones under them. After that the line is the reader's to
 // correct, and nothing puts back what was taken out.
 const get=scanRowFields(row);
 if(row.dataset.shownId!==String(found.id)){
  // 판독한 그대로를 남겨 두어 [별도 등록]을 누르면 그 값으로 새 인물을 등록합니다.
  if(!row.dataset.reading)row.dataset.reading=JSON.stringify(Object.fromEntries(['generation','note',...SCAN_FILLABLE.map(([name])=>name)].map(name=>[name,get(name).value])));
  row.dataset.shownId=String(found.id);
  for(const [name,blank] of SCAN_FILLABLE){
   if(name==='note'||!found[name]||found[name]===blank)continue;
   get(name).value=found[name];
  }
  get('generation').value=found.generation;
  if(found.note)get('note').value=mergedNote(found.note,get('note').value);
  paintDateBoxes(row);
 }
 row.dataset.replace='1';
 const noteBox=get('note');
 noteBox.rows=Math.min(6,Math.max(2,noteBox.value.split('\n').length));
 const blanks=SCAN_FILLABLE.filter(([name,blank])=>!name.endsWith('_cal')&&found[name]===blank).map(([,,label])=>label);
 note.hidden=false;
 note.innerHTML=`<span><b class="scan-tag scan-tag-same">기존 인물</b> <strong>${esc(displayName(found,dialogScriptMode).primary)}</strong> · ${found.generation}세대${scanWho(found)} · `
  +(blanks.length?`빈칸 ${esc(blanks.join('·'))}`:'빈칸 없음')+`<br>${SCAN_CHOICE}</span>`
  +'<button type="button" class="scan-new scan-update" data-save-row title="이 줄만 지금 반영 · 줄에 보이는 그대로 기존 인물에 저장">업데이트</button>'
  // 기존 인물 줄에도 [별도 등록]을 늘 둡니다(2027-01-03 사장님: 중복 체크 칸 대신 줄마다 고르게). 판독한 그대로 새 인물로 등록합니다.
  +'<button type="button" class="scan-new" data-namesake="apart" title="다른 사람으로 따로 등록">별도 등록</button>';
 note.querySelector('[data-save-row]').onclick=()=>{row.dataset.fillId=String(found.id);saveScanRow(row);};
 note.querySelector('[data-namesake="apart"]').onclick=()=>{
  if(row.dataset.reading){
   for(const [name,value] of Object.entries(JSON.parse(row.dataset.reading)))get(name).value=value;
   paintDateBoxes(row);
  }
  row.dataset.fillId='';row.dataset.replace='';
  saveScanRow(row);
 };
}
function scanLines(){
 return [...document.querySelectorAll('.scan-row')].map(row=>{
  const get=scanRowFields(row);
  return {row,get,korean:get('korean_name').value.trim(),hanja:get('hanja_name').value.trim()};
 });
}
function paintScanCount(){
 const written=scanLines().filter(line=>line.korean||line.hanja).length;
 $('#scanCount').textContent=written?`입력 ${written}명`:'입력된 인물 없음';
}
// ── 스캔 보기 ──────────────────────────────
// The width is a share of the frame, so 100% is the page fitted to it and
// anything more scrolls — which is what reading small print off a scan needs.
function paintScanZoom(){
 $('#scanImage').style.width=Math.round(scanZoom*100)+'%';
 $('#scanLevel').textContent=Math.round(scanZoom*100)+'%';
}
function setScanZoom(next,anchor){
 const frame=$('#scanFrame'),was=scanZoom;
 scanZoom=Math.min(8,Math.max(0.2,next));
 if(anchor){
  const rect=frame.getBoundingClientRect();
  const x=anchor.clientX-rect.left+frame.scrollLeft,y=anchor.clientY-rect.top+frame.scrollTop;
  paintScanZoom();
  const grew=scanZoom/was;
  frame.scrollLeft=x*grew-(anchor.clientX-rect.left);
  frame.scrollTop=y*grew-(anchor.clientY-rect.top);
  return;
 }
 paintScanZoom();
}
function showScan(id){
 const image=$('#scanImage'),empty=$('#scanEmpty');
 if(!id){image.hidden=true;image.removeAttribute('src');empty.hidden=false;return;}
 empty.hidden=true;
 image.hidden=false;
 image.src='/api/scans/'+id;
 scanZoom=1;
 paintScanZoom();
 $('#scanFrame').scrollTo(0,0);
}
function paintScanList(keep){
 const pick=$('#scanPick'),scans=(book&&book.scans)||[];
 pick.innerHTML=scans.map(scan=>`<option value="${scan.id}">${esc(scan.name)}</option>`).join('')
  ||'<option value="">올려둔 스캔이 없습니다</option>';
 const chosen=scans.some(scan=>scan.id===keep)?keep:(scans[0]&&scans[0].id);
 pick.value=chosen||'';
 pick.disabled=!scans.length;
 $('#scanDelete').disabled=!scans.length;
 showScan(chosen);
}
async function openScanDialog(){
 $('#claudeKeyBox').hidden=true;
 if(!book){message('족보 선택 필요','error');return;}
 scanError();
 $('#scanFile').value='';
 $('#scanList').innerHTML='';
 scanRowSeq=0;
 scanAddRow();
 paintScanList();
 if(!$('#scanDialog').open)$('#scanDialog').showModal();
}
$('#openScan').onclick=openScanDialog;
$('#closeScan').onclick=()=>$('#scanDialog').close();
$('#scanCancel').onclick=()=>$('#scanDialog').close();
// 다른 가족을 새 족보로 등록했으면 닫을 때 족보 목록을 다시 읽어 그 족보가 보이게 합니다.
$('#scanDialog').addEventListener('close',()=>{if($('#scanFamily')?.dataset.bookId&&book)loadBooks(book.id);});
$('#scanAddRow').onclick=()=>{
 const row=scanAddRow();
 scanRowFields(row)('korean_name').focus();
};
$('#scanPick').onchange=event=>showScan(Number(event.target.value)||0);
document.querySelectorAll('[data-scan-zoom]').forEach(button=>{
 button.onclick=()=>{
  const how=button.dataset.scanZoom;
  if(how==='fit'){scanZoom=1;paintScanZoom();$('#scanFrame').scrollTo(0,0);return;}
  setScanZoom(how==='in'?scanZoom*1.25:scanZoom/1.25);
 };
});
$('#scanFrame').addEventListener('wheel',event=>{
 if(!event.ctrlKey)return;
 event.preventDefault();
 setScanZoom(scanZoom*(event.deltaY<0?1.12:1/1.12),event);
},{passive:false});
// The scan is a picture, so dragging it can only mean moving it about.
let scanPan=null;
$('#scanFrame').addEventListener('pointerdown',event=>{
 if(event.button!==0||$('#scanImage').hidden)return;
 scanPan={x:event.clientX,y:event.clientY,left:$('#scanFrame').scrollLeft,top:$('#scanFrame').scrollTop};
 $('#scanFrame').setPointerCapture(event.pointerId);
 $('#scanFrame').classList.add('dragging');
 event.preventDefault();
});
$('#scanFrame').addEventListener('pointermove',event=>{
 if(!scanPan)return;
 $('#scanFrame').scrollLeft=scanPan.left-(event.clientX-scanPan.x);
 $('#scanFrame').scrollTop=scanPan.top-(event.clientY-scanPan.y);
});
for(const kind of ['pointerup','pointercancel'])$('#scanFrame').addEventListener(kind,()=>{
 scanPan=null;
 $('#scanFrame').classList.remove('dragging');
});
$('#scanUpload').onclick=async()=>{
 scanError();
 const file=$('#scanFile').files[0];
 if(!file){await needChoice('올릴 파일을 아직 고르지 않음',$('#scanFile'));return;}
 if(file.size>20*1024*1024){scanError('20MB 초과 — 올릴 수 없음',$('#scanFile'));return;}
 const data=new FormData();
 data.append('file',file);
 try{
  const made=await busy($('#scanUpload'),'올리는 중…',()=>api('/books/'+book.id+'/scans','POST',data));
  $('#scanFile').value='';
  await refresh();
  paintScanList(made.id);
 }catch(err){scanError(err.message);}
};
$('#scanDelete').onclick=async()=>{
 scanError();
 const id=Number($('#scanPick').value);
 if(!id)return;
 const name=$('#scanPick').selectedOptions[0].textContent;
 if(!await ask(`${name} — 스캔 사진만 삭제 · 등록한 인물은 그대로`,'지우기'))return;
 try{
  await busy($('#scanDelete'),'지우는 중…',()=>api('/scans/'+id,'DELETE'));
  await refresh();
  paintScanList();
 }catch(err){scanError(err.message);}
};
// ── 다른 가족 ─────────────────────────────
// A spread carries this book's family on from the right-hand page and may start
// another family on the left. That family is set apart under a rule of its own
// and goes, by default, into a book (계통) of its own rather than into this one.
function scanFamilyHTML(people){
 const others=people.filter(person=>person.family===1&&person.hanja_name&&person.generation);
 const top=others.reduce((best,person)=>!best||person.generation<best.generation?person:best,null);
 const books=[...$('#bookSelect').options].filter(option=>Number(option.value)!==book.id)
  .map(option=>`<option value="book:${option.value}">${esc(option.textContent)}에 등록</option>`).join('');
 return `<div class="scan-family" id="scanFamily">
  <strong>여기부터 다른 가족</strong>
  <span>${top?`${top.generation}世 ${esc(top.hanja_name)}부터 · `:''}앞 가족보다 윗세대에서 새로 시작하는 계통 — 이 족보의 가족과 섞지 않음</span>
  <label>등록할 곳<select id="scanFamilyTarget">
   <option value="new">새 족보(계통)로 따로 만들기</option>
   <option value="same">이 족보에 함께 등록</option>
   <option value="skip">등록하지 않음</option>${books}
  </select></label>
 </div>`;
}
function scanFamilyTarget(){
 const select=$('#scanFamilyTarget');
 return select?select.value:'same';
}
function bindScanFamily(){
 const select=$('#scanFamilyTarget');
 if(!select)return;
 select.onchange=()=>{
  for(const row of document.querySelectorAll('.scan-row[data-family="1"]'))paintScanMatch(row);
  $('#scanFamily').classList.toggle('skipped',select.value==='skip');
 };
}
// The given name of the new family's eldest, which the new book is traced from.
function scanFamilyLineage(people){
 const top=people.reduce((best,person)=>!best||person.generation<best.generation?person:best,null);
 if(!top)return '';
 const name=top.hanja_name||top.korean_name;
 const surname=(book.clan_name||'').replace(/[氏씨\s]/g,'')[0];
 return surname&&name.length>2&&name[0]===surname?name.slice(1):name;
}
// One line as a record, or null once the line's own problem has been shown.
function scanLineRecord(line,label){
 const {get}=line;
 if(!line.korean){
  scanError(`${label} — 한글명이 없어 등록할 수 없음 · 한글명 입력 필요`,get('korean_name'));
  return null;
 }
 const generation=Number(get('generation').value);
 if(!(generation>=1&&generation<=200)){
  scanError(`${label} — 세대는 1~200`,get('generation'));
  return null;
 }
 const problem=dateProblem(get);
 if(problem){scanError(`${label} — ${problem[1]}`,problem[0]);return null;}
 const fillId=Number(line.row.dataset.fillId)||0;
 return {
  korean_name:line.korean,hanja_name:line.hanja,
  bon_gwan:scanStored(get('bon_gwan')).trim(),generation,
  gender:get('gender').value==='壻'?'남':get('gender').value,birth_date:get('birth_date').value,
  death_date:get('death_date').value,birth_cal:get('birth_date').value?get('birth_cal').value:'',
  death_cal:get('death_date').value?get('death_cal').value:'',note:scanStored(get('note')).trim(),
  ...(fillId?{id:fillId}:{}),
  ...(fillId&&line.row.dataset.replace==='1'&&line.row.dataset.shownId===String(fillId)?{replace:true}:{}),
  family:line.row.dataset.family==='1'?1:0,
  key:line.row.dataset.key,spouse:line.row.dataset.spouse
 };
}
// 업데이트·별도 등록·신규 등록은 그 줄을 바로 등록합니다. 다른 가족의 줄은 [등록할 곳]에서 고른 족보로 갑니다
// ([모두 등록]은 2027-01-03 사장님 지시로 없앰 — 줄 단추로 다 됨).
async function scanFamilyBook(){
 const target=scanFamilyTarget(),box=$('#scanFamily');
 if(target.startsWith('book:'))return Number(target.slice(5));
 if(box.dataset.bookId)return Number(box.dataset.bookId);
 // The new book keeps this one's clan, 본관, 파, 권, 쪽 and 시조, and is
 // named for the eldest of the family it holds.
 const family=scanLines().filter(line=>line.row.dataset.family==='1'&&(line.korean||line.hanja))
  .map(line=>({korean_name:line.korean,hanja_name:line.hanja,generation:Number(line.get('generation').value)||999}));
 const lineage=scanFamilyLineage(family);
 const keep=['clan_name','bon_gwan','branch_name','volume','page','founder'];
 const values=Object.fromEntries(keep.map(name=>[name,book[name]||'']));
 const made=await api('/books','POST',{...values,title:`${book.title} (${lineage} 계통)`,
  description:`「${book.title}」${book.page?` ${book.page}쪽`:''} 판독에서 나뉜 가족 — ${lineage} 계통`});
 box.dataset.bookId=String(made.id);
 box.dataset.bookTitle=made.title||`${book.title} (${lineage} 계통)`;
 return made.id;
}
async function saveScanRow(row){
 scanError();
 const apart=row.dataset.family==='1'&&scanFamilyTarget()!=='same';
 if(apart&&scanFamilyTarget()==='skip'){
  scanError('다른 가족의 줄 — 등록할 곳: 등록하지 않음');
  return;
 }
 const get=scanRowFields(row);
 const line={row,get,korean:get('korean_name').value.trim(),hanja:get('hanja_name').value.trim()};
 const record=scanLineRecord(line,line.korean||'이 줄');
 if(!record)return;
 const updating=Boolean(record.id);
 delete record.family;delete record.key;delete record.spouse;
 const button=row.querySelector(updating?'[data-save-row],[data-namesake="update"]':'[data-namesake="apart"],[data-save-row]');
 try{
  const where=apart?await busy(button,'반영 중…',scanFamilyBook):book.id;
  const done=await busy(button,'반영 중…',()=>api('/books/'+where+'/persons/bulk','POST',{people:[record]}));
  await refresh();
  const fields=(done.filled||[])[0]?.fields||[];
  const labels={korean_name:'한글명',generation:'세대',...Object.fromEntries(SCAN_FILLABLE.map(([name,,label])=>[name,label]))};
  row.classList.add('saved');
  row.dataset.savedId=String(updating?record.id:(done.added||[])[0]||'');
  row.dataset.existing=updating?'1':'';
  // 줄 단추로 등록해도 짝(配·夫·壻) 줄이 이미 등록되어 있으면 부부로 잇습니다([모두 등록]과 같게, 2027-01-03 사장님).
  const joined=await scanJoinSaved(row);
  const kids=await scanJoinChildren(scanLines().filter(line=>line.korean||line.hanja));
  paintScanMatch(row);
  const said=(updating
   ?(fields.length?`업데이트 완료 · ${fields.map(name=>labels[name]||name).join('·')} 반영`:'업데이트 완료 · 새로 채울 내용 없음(기존과 같음)')
   :'신규 등록 완료')+(apart?` · ${scanFamilyTarget().startsWith('book:')?$('#scanFamilyTarget').selectedOptions[0].textContent.replace(/에 등록$/,''):'새 족보 「'+$('#scanFamily').dataset.bookTitle+'」'}`:'')+(joined?` · 배우자 ${joined}명 연결`:'')+(kids?` · 자녀 ${kids}명 부모 연결`:'');
  // Said on the line itself, where the button was pressed, and above.
  const status=row.querySelector('.scan-match span');
  if(status)status.innerHTML=`<strong class="scan-done">✓ ${esc(said)}</strong>`;
  scanNotice(`${record.korean_name} — ${said}`);
 }catch(err){scanError(err.message);}
}
// 방금 등록한 줄과, 이미 등록된 짝 줄을 부부로 잇습니다. 혼인으로 들어온 쪽(짝 표시가 있는 줄)이 target입니다.
// 이미 족보에 있던 사람(업데이트한 줄)에게 관계를 새로 붙일 때는 먼저 묻습니다. 아니요면 관계선 없이 둡니다(2027-01-03 사장님).
function scanPersonName(id){
 const person=book.persons.find(one=>one.id===Number(id));
 return person?`${person.hanja_name||person.korean_name}(${person.generation}세대)`:'';
}
const scanDeclined=new Set();
async function scanAskLink(pair,question){
 if(scanDeclined.has(pair))return false;
 $('#confirmCancel').textContent='아니요';
 const yes=await ask(question,'예',true);
 $('#confirmCancel').textContent='취소';
 if(!yes)scanDeclined.add(pair);
 return yes;
}
async function scanJoinSaved(row){
 const lines=scanLines().filter(line=>line.korean||line.hanja);
 scanPairSons(lines);
 const mine=row.dataset.key,partnerKey=row.dataset.spouse;
 let joined=0;
 for(const {row:other} of lines){
  if(other===row||!other.dataset.savedId||other.dataset.family!==row.dataset.family)continue;
  let source,target;
  if(partnerKey!==''&&partnerKey!==undefined&&other.dataset.key===partnerKey){source=other.dataset.savedId;target=row.dataset.savedId;}
  else if(mine!==''&&mine!==undefined&&other.dataset.spouse===mine){source=row.dataset.savedId;target=other.dataset.savedId;}
  else continue;
  if(!source||!target||spousesOf(Number(source)).some(person=>person.id===Number(target)))continue;
  const old=other.dataset.existing==='1'?other:row.dataset.existing==='1'?row:null;
  if(old){
   const mate=old===row?other:row;
   if(!await scanAskLink(`s${source}-${target}`,`${scanPersonName(old.dataset.savedId)}에 배우자 ${scanPersonName(mate.dataset.savedId)} 추가할까요?\n\n기존 인물: ${scanPersonName(old.dataset.savedId)}\n[아니요] 클릭 시 부부 관계 연결 없이 인물만 생성합니다.`))continue;
  }
  try{await api('/relations','POST',{source_id:Number(source),target_id:Number(target),kind:'spouse'});joined++;}catch{}
 }
 if(joined)await refresh();
 return joined;
}
// 자녀 잇기(2027-01-03 사장님: 단순한 것부터 단계로).
// 1단계: 판독한 면에서 바로 윗세대의 집안 남자가 한 명뿐이면 아랫세대의 子·女를 그 사람의 자녀로 잇습니다.
// 2단계: 윗세대 남자가 여럿이면 칸 자리로 찾습니다. 족보는 자녀를 아버지 칸 바로 아래부터 왼쪽으로 적으므로,
//        자녀 칸의 오른쪽(같은 자리 포함)에 있는 윗세대 남자 가운데 가장 가까운 사람이 아버지입니다.
//        칸 자리를 모르는 줄(손으로 넣은 줄)이면 잇지 않습니다.
// 아버지의 配가 면에 한 명이면 어머니로도 잇습니다. 이미 다른 아버지가 있는 사람은 건드리지 않습니다.
function scanFatherOf(child,fathers){
 if(fathers.length===1)return fathers[0];
 const x=Number(child.row.dataset.x);
 if(!child.row.dataset.x||!fathers.every(one=>one.row.dataset.x))return null;
 const right=fathers.filter(one=>Number(one.row.dataset.x)+Number(one.row.dataset.w||0)/2>=x);
 return right.sort((a,b)=>Number(a.row.dataset.x)-Number(b.row.dataset.x))[0]||null;
}
async function scanJoinChildren(lines){
 const marriedIn=line=>Boolean(line.row.dataset.spouse)||line.get('gender').value==='壻';
 const gen=line=>Number(line.get('generation').value);
 let linked=0;
 for(const child of lines){
  const childId=Number(child.row.dataset.savedId);
  if(!childId||marriedIn(child))continue;
  const fathers=lines.filter(one=>gen(one)===gen(child)-1&&one.get('gender').value==='남'&&!marriedIn(one)&&one.row.dataset.family===child.row.dataset.family);
  const father=scanFatherOf(child,fathers);
  if(!father)continue;
  const fatherId=Number(father.row.dataset.savedId);
  if(!fatherId)continue;
  const parents=parentsOfPerson(childId);
  // 다른 아버지가 이미 있으면 건드리지 않습니다. 같은 아버지면 어머니만 더 잇습니다(부인 줄을 나중에 등록한 경우).
  const hasFather=parents.some(person=>person.id===fatherId);
  if(!hasFather&&parents.some(person=>person.gender==='남'))continue;
  const wives=father.row.dataset.key?lines.filter(one=>one.row.dataset.spouse===father.row.dataset.key&&one.get('gender').value==='여'):[];
  const motherId=wives.length===1?Number(wives[0].row.dataset.savedId):0;
  const needMother=motherId&&!parents.some(person=>person.id===motherId);
  if(hasFather&&!needMother)continue;
  const old=[father,child,...wives].find(one=>one.row.dataset.existing==='1'&&(one!==wives[0]||needMother));
  if(old){
   const parentId=hasFather?motherId:fatherId;
   if(!await scanAskLink(`p${parentId}-${childId}`,`${scanPersonName(parentId)}에 자녀 ${scanPersonName(childId)} 추가할까요?\n\n기존 인물: ${scanPersonName(old.row.dataset.savedId)}\n[아니요] 클릭 시 부모·자녀 관계 연결 없이 인물만 생성합니다.`))continue;
  }
  try{
   if(!hasFather)await api('/relations','POST',{source_id:fatherId,target_id:childId,kind:'parent'});
   if(needMother)await api('/relations','POST',{source_id:motherId,target_id:childId,kind:'parent'}).catch(()=>{});
   linked++;
  }catch{}
 }
 if(linked)await refresh();
 return linked;
}
// 壻 줄은 아직 짝이 없으면 바로 위의 같은 세대 딸(여) 줄과 부부로 잇습니다. 손으로 넣은 줄에도 짝 표시를 붙입니다.
function scanPairSons(lines){
 for(const [index,line] of lines.entries()){
  if(line.get('gender').value!=='壻'||line.row.dataset.spouse)continue;
  const generation=line.get('generation').value;
  const wife=lines.slice(0,index).reverse().find(one=>one.get('gender').value==='여'&&one.get('generation').value===generation);
  if(!wife)continue;
  if(!wife.row.dataset.key)wife.row.dataset.key='r'+wife.row.dataset.row;
  if(!line.row.dataset.key)line.row.dataset.key='r'+line.row.dataset.row;
  line.row.dataset.spouse=wife.row.dataset.key;
 }
}
// ── 판독 ─────────────────────────────────
// The reader proposes; it never files. Every line it offers lands in the same
// boxes a hand would have typed into, so it is corrected before it counts — and
// a woodblock page will always give it some trouble.
// The book prints a name's hangul beside it — 學龍(학룡) — and a note reads the
// same way: each run of two or more hanja gets its reading in brackets, where
// the reading is known for every character and the page gave none already.
const NOTE_LABELS=new Set(['初名','一名','系子','生父']);
// A line the reader marked with () takes readings only there, each for the
// words just before it, as the page prints them: 陽里(대구시 달성군 유가면 양리)
// covers 大邱市 達城郡 瑜伽面 陽里.
function fillMarkedReadings(line){
 const words=line.split(' ');
 for(let i=0;i<words.length;i++){
  // 鍾萬()女: the page's 女 follows the bracket within the word.
  const tail=(words[i].match(/\(\)([^\s()]+)$/)||[])[1]||'';
  if(tail)words[i]=words[i].slice(0,-tail.length);
  if(!words[i].endsWith('()')){words[i]+=tail;continue;}
  const base=words[i].slice(0,-2),group=[base];
  for(let j=i-1;j>=0;j--){
   const word=words[j];
   // \u7891\u77f3 \ubc0f \u5e8a\u77f3(\ube44\uc11d \ubc0f \uc0c1\uc11d): one reading covers both stones and the \ubc0f.
   if(word==='\ubc0f'){group.unshift(word);continue;}
   if(!/^[\u3400-\u9fff\uf900-\ufaff]+$/.test(word)||/^[〇一二三四五六七八九十百千]+$/.test(word)||NOTE_LABELS.has(word))break;
   group.unshift(word);
  }
  const reading=base?readingOf(group.join(' ')):'';
  words[i]=base+(reading&&/^[가-힣 ]+$/.test(reading)?`(${reading})`:'')+tail;
 }
 return words.filter(Boolean).join(' ');
}
function withReadings(text){
 if(text.includes('()'))return text.split('\n').map(line=>line.includes('()')?fillMarkedReadings(line):withReadings(line)).join('\n');
 return text.replace(/[㐀-鿿豈-﫿]{2,}(?![(（][가-힣])/g,run=>{
  if(NOTE_LABELS.has(run))return run;
  // A lot number (一六五一) is read as figures, not as a word.
  if(/^[〇一二三四五六七八九十百千]+$/.test(run))return run;
  // 忌는 九月十九日: a day is written in figures too, with no reading after it.
  if(/^[〇一二三四五六七八九十]+月[〇一二三四五六七八九十]+日$/.test(run))return run;
  const reading=readingOf(run);
  return reading&&/^[가-힣]+$/.test(reading)?`${run}(${reading})`:run;
 });
}
function scanFillRow(row,person,generation){
 const get=scanRowFields(row);
 get('generation').value=generation;
 get('hanja_name').value=person.hanja_name||'';
 // The page gives the characters; the reading follows from them — unless the
 // reader could read the hangul the page prints beside the name itself.
 get('korean_name').value=person.korean_name||readingOf(person.hanja_name||'')||'';
 // Someone who married in (a 配 wife, a daughter's 夫) is of another family:
 // the book's own 본관 is not theirs, so only what the page gives stands.
 get('bon_gwan').value=person.bon_gwan||(person.married_in?'':(book?book.bon_gwan||'':''));
 // 혼인으로 들어온 남자(딸의 夫)는 壻로 보입니다.
 get('gender').value=person.married_in&&person.gender==='남'?'壻':person.gender||'미상';
 get('birth_date').value=person.birth_date||'';
 get('death_date').value=person.death_date||'';
 // 면에서 그 사람 칸이 선 자리(가운데·너비). 윗세대 남자가 여럿일 때 자녀의 아버지를 찾는 데 씁니다.
 row.dataset.x=person.x!=null?String(person.x):'';
 row.dataset.w=person.w!=null?String(person.w):'';
 paintDateBoxes(row);
 get('birth_cal').value=person.birth_cal||'';
 get('death_cal').value=person.death_cal||'';
 // 字·初名·墓, a daughter's husband, a day remembered without a year.
 get('note').value=withReadings(person.note||'');
 get('note').rows=Math.min(6,Math.max(2,get('note').value.split('\n').length));
 // A year and its 간지 that disagree mean one of the two was misread.
 row.classList.toggle('doubted',person.ganji_agrees===false);
 // Who this line married, as the page says (配 after a son, 夫 in a daughter's
 // entry), so the two are joined when the page is filed.
 row.dataset.key=person.key??'';
 row.dataset.spouse=person.spouse??'';
 row.title=person.ganji_agrees===false?'간지가 생년과 맞지 않음 — 원본과 대조 필요':'';
 paintScanMatch(row);
}
// Two readers fill the same lines: the one on this computer, which knows hanja
// only, and Claude, which reads the hangul beside every name and the notes too
// but needs the photo sent to Anthropic and a key to do it.
$('#scanRead').onclick=()=>readScan('',$('#scanRead'),'판독 중…');
$('#scanReadClaude').onclick=async()=>{
 scanError();
 let status;
 try{status=await api('/claude');}catch(err){scanError(err.message);return;}
 if(!status.available){scanError('Claude 판독 꾸러미 미설치 · start.bat 다시 실행 필요');return;}
 if(!status.configured){
  $('#claudeKeyBox').hidden=false;
  $('#claudeKey').focus();
  scanError('Claude API 키 입력 필요 · 한 번만 입력');
  return;
 }
 await readScan('claude',$('#scanReadClaude'),'Claude 판독 중… (1~3분)');
};
$('#claudeKeySave').onclick=async()=>{
 scanError();
 const key=$('#claudeKey').value.trim();
 if(!key){scanError('API 키 입력 필요',$('#claudeKey'));return;}
 try{
  await busy($('#claudeKeySave'),'확인 중…',()=>api('/claude/key','PUT',{key}));
 }catch(err){scanError(err.message,$('#claudeKey'));return;}
 $('#claudeKey').value='';
 $('#claudeKeyBox').hidden=true;
 message('Claude API 키 저장 완료 · [Claude로 판독]을 다시 누르면 판독 시작');
};
// Reading a page takes half a minute or more; the dialog says so, counts the
// seconds and keeps a bar moving, so the wait is not taken for a hang.
async function withScanProgress(label,work){
 const box=$('#scanProgress'),started=Date.now();
 $('#scanProgressText').textContent=label.replace(/….*$/,'');
 $('#scanProgressHint').textContent=/Claude/.test(label)?'Claude 판독은 1~3분쯤 걸립니다. 창을 닫지 마십시오.':'사진 한 장에 30초~1분쯤 걸립니다. 창을 닫지 마십시오.';
 const tick=()=>{$('#scanProgressTime').textContent=Math.round((Date.now()-started)/1000)+'초';};
 tick();box.hidden=false;
 const timer=setInterval(tick,1000);
 try{return await work();}finally{clearInterval(timer);box.hidden=true;}
}
async function readScan(engine,button,waiting){
 scanError();
 const id=Number($('#scanPick').value);
 if(!id){scanError('족보 이미지 없음 — 먼저 올리기');return;}
 let found;
 try{
  found=await withScanProgress(waiting,()=>busy(button,waiting,()=>api('/scans/'+id+'/read'+(engine?'?engine='+engine:''),'POST')));
 }catch(err){
  if(engine==='claude'&&/키/.test(err.message))$('#claudeKeyBox').hidden=false;
  scanError(err.message);
  return;
 }
 const people=found.people||[];
 const note=$('#scanReadNote');
 note.hidden=false;
 // The page number as the photo prints it; blank when it could not be read,
 // and open to correction either way.
 $('#scanPage').value=found.page||'';
 $('#scanPageBox').hidden=false;
 if(!people.length){
  note.textContent='판독 결과 없음';
  return;
 }
 // Where the margin names each band's generation (二十六世), the page says it;
 // otherwise the bands count on from the first one found below, or from 1,
 // and each line's own 세대 box is there to set it right.
 let first=1;
 const labelled=people.some(person=>person.generation);
 // Where the margin's 世 could not be read, a son headed by his forebears
 // (芝淑 相錫 正煥 over 澈純) still tells it: his father 正煥 is in the book at
 // 30世, so the son's band is 31世 and the bands above and below follow.
 if(!labelled){
  const surname=clanSurname().hanja;
  for(const person of people){
   const father=(person.forebears||[]).slice(-1)[0];
   if(!father)continue;
   const known=book.persons.find(one=>one.hanja_name===surname+father||one.hanja_name===father);
   if(known){first=known.generation+1-(person.band||0);break;}
  }
 }
 $('#scanList').innerHTML='';
 scanRowSeq=0;
 // Each generation the page holds is headed in the list, with how many it has,
 // so a later one is not lost below the fold of a long first one.
 const generationOf=person=>Math.min(200,person.generation||first+(person.band||0));
 const counts=new Map();
 for(const person of people)counts.set(generationOf(person),(counts.get(generationOf(person))||0)+1);
 let heading=null;
 for(const person of people){
  if(person.family===1&&!$('#scanFamily'))$('#scanList').insertAdjacentHTML('beforeend',scanFamilyHTML(people));
  if(generationOf(person)!==heading){
   heading=generationOf(person);
   $('#scanList').insertAdjacentHTML('beforeend',`<p class="scan-generation">${heading}세 · ${counts.get(heading)}명</p>`);
  }
  const row=scanAddRow();
  scanFillRow(row,person,generationOf(person));
 }
 bindScanFamily();
 // Just the count; the lines say the rest.
 note.textContent=(found.engine==='claude'?'Claude ':'')+`판독 ${people.length}명`;
 if(dialogScriptMode==='hangul')paintScanScript();
 paintScanCount();
}

// ── 혼인과 자녀 ─────────────────────────────────────
// A child recorded under one parent alone belongs to that parent's marriage as
// soon as there is one, so the first spouse is entered as a parent too. A second
// marriage is a question the record cannot answer by itself — which children are
// of which — so it is asked rather than guessed.
function childrenOf(id){
 return book.relations.filter(r=>r.kind==='parent'&&r.source_id===id)
  .map(r=>book.persons.find(p=>p.id===r.target_id)).filter(Boolean);
}
function otherParentsOf(childId,exceptId){
 return book.relations.filter(r=>r.kind==='parent'&&r.target_id===childId&&r.source_id!==exceptId)
  .map(r=>book.persons.find(p=>p.id===r.source_id)).filter(Boolean);
}
let marriageState=null;
async function settleMarriage(kind,anchorId,spouseId){
 if(kind!=='spouse')return '';
 await refresh();
 const anchor=book.persons.find(p=>p.id===anchorId);
 const spouse=book.persons.find(p=>p.id===spouseId);
 if(!anchor||!spouse)return '';
 const spouses=spousesOf(anchorId);
 if(spouses.length<=1&&spousesOf(spouseId).length<=1){
  // The first marriage takes in the children already standing under one parent,
  // whichever of the two they were standing under.
  let taken=0;
  for(const [parent,partner] of [[anchorId,spouseId],[spouseId,anchorId]]){
   for(const child of childrenOf(parent).filter(one=>!otherParentsOf(one.id,parent).length)){
    try{await api('/relations','POST',{source_id:partner,target_id:child.id,kind:'parent'});taken++;}
    catch(err){if(!/이미 등록된 관계/.test(err.message))throw err;}
   }
   await refresh();
  }
  return taken?` 자녀 ${taken}명도 두 분의 자녀로 함께 기록`:'';
 }
 // 두 번째 배우자부터는 배우자만 잇고 자녀 선택 창을 띄우지 않습니다(2026-12-25 사장님: 배우자만 추가했는데 자녀 선택이 왜 나오나).
 // 자녀의 어머니는 그 자녀의 인물 편집([가족 추가] → 부모)이나 [자녀 추가]의 어머니 칸에서 정합니다.
 return '';
}
// 기준 인물이 남자면 새 배우자는 자녀의 어머니, 여자면 아버지입니다.
function marriageRoles(anchor){return anchor?.gender==='여'?{mine:'어머니',theirs:'아버지'}:{mine:'아버지',theirs:'어머니'};}
function openMarriageDialog(anchorId,spouseId){
 const anchor=book.persons.find(p=>p.id===anchorId);
 const spouse=book.persons.find(p=>p.id===spouseId);
 if(!anchor||!spouse)return;
 marriageState={anchorId,spouseId,mates:spousesOf(anchorId).map(m=>m.id)};
 const name=p=>esc(displayName(p,dialogScriptMode).primary);
 // "이 혼인" 같은 말 대신 사람 이름과 어머니·아버지로 적습니다(2026-12-25 사장님).
 const {mine,theirs}=marriageRoles(anchor);
 $('#marriageHeading').textContent=`${displayName(spouse,dialogScriptMode).primary}의 자녀 선택`;
 // 한 줄 물음 + 목록 + 바뀌는 것 한 줄(채운 칸)만 둡니다(2026-12-25 사장님: 글이 한눈에 안 들어옴).
 $('#marriageText').innerHTML=`<strong>${name(anchor)}</strong>의 자녀 중 <strong>${name(spouse)}</strong>의 자녀 선택`;
 // 바뀌는 것을 따로 풀어 쓴 줄은 두지 않습니다(2026-12-25 사장님: 뜻을 알 수 없는 글). 물음 한 줄이면 됩니다.
 $('#marriageNote').hidden=true;
 const children=childrenOf(anchorId);
 $('#marriageChildren').innerHTML=children.length?children.map(child=>{
  const others=otherParentsOf(child.id,anchorId).filter(p=>p.id!==spouseId);
  const here=otherParentsOf(child.id,anchorId).some(p=>p.id===spouseId);
  const where=`${theirs} `+(here?name(spouse):others.length?others.map(p=>esc(displayName(p,dialogScriptMode).primary)).join('·'):'미정');
  return `<label class="marriage-child"><input type="checkbox" value="${child.id}"${here?' disabled':''}>`
   +`<span><strong>${name(child)}</strong> · ${child.generation}세대</span>`
   +`<em>${where}</em></label>`;
 }).join(''):'<p class="muted">기준 인물에게 기록된 자녀 없음</p>';
 if(!$('#marriageDialog').open)$('#marriageDialog').showModal();
}
$('#closeMarriage').onclick=()=>$('#marriageDialog').close();
$('#marriageSkip').onclick=()=>$('#marriageDialog').close();
$('#marriageNew').onclick=()=>{
 const {anchorId,spouseId}=marriageState||{};
 $('#marriageDialog').close();
 if(!anchorId)return;
 addRelative('child',anchorId);
 // The new child belongs to the marriage just made, so that is the one set.
 if(pendingRelative)pendingRelative.mateId=spouseId;
 const mate=$('#relativeMate');
 if(mate)mate.value=String(spouseId);
};
$('#marriageMove').onclick=async()=>{
 const picked=[...document.querySelectorAll('#marriageChildren input:checked')].map(box=>Number(box.value));
 // 아무도 고르지 않고 [확인]이면 닫지 않고 확인 창으로 알립니다. 옮길 자녀가 없으면 [취소](2026-12-25 사장님).
 if(!picked.length){await needChoice('자녀를 아직 고르지 않음',document.querySelector('#marriageChildren input'));return;}
 const {anchorId,spouseId,mates}=marriageState;
 const names=picked.map(id=>displayName(book.persons.find(p=>p.id===id),dialogScriptMode).primary).join(', ');
 const spouse=displayName(book.persons.find(p=>p.id===spouseId),dialogScriptMode).primary;
 // 확인 창을 또 띄우지 않습니다. 이 창에서 자녀를 직접 선택하고 안내 글로 무엇이 바뀌는지 보았으므로,
 // 창 위에 창이 겹치지 않게 바로 옮깁니다(2026-12-25 사장님: 창은 하나씩).
 const {theirs}=marriageRoles(book.persons.find(p=>p.id===anchorId));
 try{
  await busy($('#marriageMove'),'저장 중…',async()=>{
   for(const childId of picked){
    // Only the anchor's other marriages are let go of; a parent recorded outside
    // them is nothing to do with this choice.
    for(const link of book.relations.filter(r=>r.kind==='parent'&&r.target_id===childId
      &&r.source_id!==anchorId&&r.source_id!==spouseId&&mates.includes(r.source_id)))
     await api('/relations/'+link.id,'DELETE');
    try{await api('/relations','POST',{source_id:spouseId,target_id:childId,kind:'parent'});}
    catch(err){if(!/이미 등록된 관계/.test(err.message))throw err;}
   }
  });
  $('#marriageDialog').close();
  await refresh();
  hint(`${names} — ${theirs} 변경 완료 · ${spouse}`);
 }catch(err){message(err.message,'error');}
};
