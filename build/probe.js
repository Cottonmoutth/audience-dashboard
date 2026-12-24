#!/usr/bin/env node
/* 3회차. KOBIS 일별 좌석점유율(findDailySeatTicketList.do)에서 영화별·일별 좌석 데이터를
   받을 수 있는지 확인한다. 저장하지 않는다. */
'use strict';
const BASE='https://www.kobis.or.kr';
const BOX='/kobis/business/stat/boxs/findDailyBoxOfficeList.do';
const SEAT='/kobis/business/stat/boxs/findDailySeatTicketList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY=process.argv[2]||'2026-12-20';
const ENT={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"};
const text=h=>h.replace(/<[^>]*>/g,'').replace(/&(nbsp|amp|lt|gt|quot|#39);/g,(_,e)=>ENT[e]).replace(/\s+/g,' ').trim();

function cols(html){
 const th=(html.match(/<thead[\s\S]*?<\/thead>/i)||[''])[0];
 return [...th.matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/gi)].map(m=>text(m[1]).replace(/\s*오름차순\s*내림차순$/,'')).filter(Boolean);
}
function rows(html){
 const out=[];
 for(const tr of html.split(/<tr[\s>]/i).slice(1)){
  const b=tr.split(/<\/tr>/i)[0];
  const c=[...b.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)].map(m=>text(m[2]));
  if(c.length>=6&&c.some(v=>/^[\d,]{2,}$/.test(v)))out.push(c);
 }
 return out;
}

(async()=>{
 // 1) 페이지 열기
 const r0=await fetch(BASE+SEAT,{headers:{'User-Agent':UA}});
 console.log('GET',SEAT,'→ HTTP',r0.status);
 if(!r0.ok){console.log('페이지를 열 수 없음. 중단.');return;}
 const html0=await r0.text();
 const cookie=(r0.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
 const tok=(html0.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1];
 console.log('CSRFToken:',tok?'있음':'없음');

 console.log('\n===== 폼 입력 필드 =====');
 const names=new Set();
 for(const m of html0.matchAll(/<(input|select)[^>]*name=["']([^"']+)["'][^>]*>/gi))names.add(m[2]);
 console.log(' ',[...names].join(', ')||'(없음)');

 console.log('\n===== 머리글 (GET 상태) =====');
 console.log(' ',cols(html0).join(' | ')||'(thead 없음)');

 // 2) 박스오피스와 같은 파라미터로 POST
 const body=new URLSearchParams({CSRFToken:tok||'',loadEnd:'0',searchType:'search',
   sSearchFrom:DAY,sSearchTo:DAY,sMultiMovieYn:'',sRepNationCd:'',sWideAreaCd:''});
 const r=await fetch(BASE+SEAT,{method:'POST',headers:{'User-Agent':UA,
   'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+SEAT,
   ...(cookie?{Cookie:cookie}:{})},body});
 console.log('\nPOST →  HTTP',r.status);
 const h=await r.text();
 const C=cols(h), R=rows(h);
 console.log('\n===== 머리글 (POST 결과) =====');
 C.forEach((c,i)=>console.log(`  [${i}] ${c}`));
 console.log('\n===== 상위 3행 =====');
 R.slice(0,3).forEach(c=>console.log('  '+c.map((v,i)=>`[${i}]${v}`).join('  ')));
 console.log('\n총 행 수:',R.length);
 console.log('좌석 관련 단어:',['좌석판매율','좌석점유율','좌석수','총좌석'].map(k=>k+'='+(h.includes(k)?'O':'X')).join(' '));

 // 3) 영화명 칸이 박스오피스와 맞는지
 console.log('\n===== 박스오피스와 영화명 대조 =====');
 const rb=await fetch(BASE+BOX,{headers:{'User-Agent':UA}});
 const hb0=await rb.text();
 const cb=(rb.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
 const tb=(hb0.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1];
 const bb=new URLSearchParams({CSRFToken:tb,loadEnd:'0',searchType:'search',sSearchFrom:DAY,sSearchTo:DAY,sMultiMovieYn:'',sRepNationCd:'',sWideAreaCd:''});
 const hb=await (await fetch(BASE+BOX,{method:'POST',headers:{'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+BOX,Cookie:cb},body:bb})).text();
 const boxTitles=rows(hb).filter(c=>c.length===12).slice(0,5).map(c=>c[1].replace(/\s*(동일|New|신규|\d+\s*(상승|하락))$/,'').trim());
 console.log('  박스오피스 상위5:',boxTitles.join(' / '));
 const seatTitles=R.slice(0,5).map(c=>c.find(v=>v&&!/^[\d,.%()+-]+$/.test(v)&&v.length>1)||'?');
 console.log('  좌석표 상위5   :',seatTitles.join(' / '));
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
