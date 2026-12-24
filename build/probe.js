#!/usr/bin/env node
/* 4회차. 좌석 페이지에 올바른 날짜 파라미터(startDate/endDate)를 넣어 하루치가 나오는지,
   박스오피스 관객수와 일치하는지 확인한다. */
'use strict';
const BASE='https://www.kobis.or.kr';
const BOX='/kobis/business/stat/boxs/findDailyBoxOfficeList.do';
const SEAT='/kobis/business/stat/boxs/findDailySeatTicketList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY=process.argv[2]||'2026-12-20';
const ENT={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"};
const text=h=>h.replace(/<[^>]*>/g,'').replace(/&(nbsp|amp|lt|gt|quot|#39);/g,(_,e)=>ENT[e]).replace(/\s+/g,' ').trim();
const N=v=>Number(String(v).replace(/[^0-9-]/g,''))||0;
const rows=(html,len)=>{const o=[];for(const tr of html.split(/<tr[\s>]/i).slice(1)){
  const b=tr.split(/<\/tr>/i)[0];
  const c=[...b.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)].map(m=>text(m[2]));
  if(c.length===len)o.push(c);}return o;};

async function session(path){
  const r=await fetch(BASE+path,{headers:{'User-Agent':UA}});
  const h=await r.text();
  return {cookie:(r.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; '),
          tok:(h.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1]};
}
async function post(path,s,params){
  const r=await fetch(BASE+path,{method:'POST',headers:{'User-Agent':UA,
    'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+path,Cookie:s.cookie},
    body:new URLSearchParams({CSRFToken:s.tok,...params})});
  return r.text();
}

(async()=>{
 const s=await session(SEAT);
 const tries=[
  {label:'A: startDate/endDate + dmlMode=search',p:{loadEnd:'0',searchType:'search',dmlMode:'search',startDate:DAY,endDate:DAY,sMovName:'',sMovLang:'',repNationCd:'',wideareaCd:''}},
  {label:'B: startDate/endDate 만',p:{loadEnd:'0',searchType:'search',startDate:DAY,endDate:DAY,sMovName:'',sMovLang:'',repNationCd:'',wideareaCd:''}},
 ];
 let good=null;
 for(const t of tries){
  const h=await post(SEAT,s,t.p);
  const R=rows(h,10);
  const top=R[0]||[];
  console.log(`\n--- ${t.label}`);
  console.log(`   행 ${R.length} | 1위 ${top[1]||'?'} 관객 ${top[8]||'?'} 좌석수 ${top[5]||'?'} 판매율 ${top[3]||'?'} 점유율 ${top[4]||'?'}`);
  if(R.length&&R.length<400&&!good)good={...t,R};
 }
 if(!good){console.log('\n하루치로 좁혀지지 않음. 중단.');return;}

 console.log(`\n===== 채택: ${good.label} =====`);
 const sb=await session(BOX);
 const hb=await post(BOX,sb,{loadEnd:'0',searchType:'search',sSearchFrom:DAY,sSearchTo:DAY,sMultiMovieYn:'',sRepNationCd:'',sWideAreaCd:''});
 const B=rows(hb,12).filter(c=>/^[\d,]+$/.test((c[7]||'').trim()));
 const clean=t=>t.replace(/\s*(동일|New|신규|\d+\s*(상승|하락))$/,'').trim();
 const bmap=new Map(B.map(c=>[clean(c[1])+'|'+c[2],{aud:N(c[7]),scr:N(c[10])}]));
 console.log(`박스오피스 ${B.length}행 / 좌석 ${good.R.length}행`);

 let match=0,mismatch=0,only=0;const ex=[];
 for(const c of good.R){
  const k=clean(c[1])+'|'+c[2], b=bmap.get(k);
  if(!b){only++;continue;}
  if(b.aud===N(c[8]))match++; else {mismatch++;if(ex.length<3)ex.push(`${c[1]}: 좌석표 ${c[8]} vs 박스 ${b.aud}`);}
 }
 console.log(`관객수 일치 ${match} / 불일치 ${mismatch} / 좌석표에만 ${only}`);
 ex.forEach(e=>console.log('   '+e));

 console.log('\n===== 지표 정의 검산 (상위 5) =====');
 const tot=good.R.reduce((a,c)=>a+N(c[5]),0);
 good.R.slice(0,5).forEach(c=>{
  const seats=N(c[5]),aud=N(c[8]);
  console.log(`  ${c[1].slice(0,20)} | 판매율 표기 ${c[3]} vs 관객/좌석 ${(aud/seats*100).toFixed(1)}% | 점유율 표기 ${c[4]} vs 좌석/전체 ${(seats/tot*100).toFixed(1)}%`);
 });
 console.log(`  (전체 좌석수 합계 ${tot.toLocaleString()})`);

 console.log('\n===== 과거 날짜도 되는지 =====');
 for(const d of ['2026-08-08','2026-03-15','2026-01-10']){
  const h=await post(SEAT,s,{...good.p,startDate:d,endDate:d});
  const R=rows(h,10);
  console.log(`  ${d}: ${R.length}행, 1위 ${(R[0]||[])[1]||'?'} 좌석수 ${(R[0]||[])[5]||'?'}`);
 }
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
