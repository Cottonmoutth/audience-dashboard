#!/usr/bin/env node
/* 6회차(마지막). 좌석 페이지의 엑셀 내보내기로 하루 전체 영화를 받을 수 있는지 확인한다. */
'use strict';
const BASE='https://www.kobis.or.kr';
const SEAT='/kobis/business/stat/boxs/findDailySeatTicketList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY=process.argv[2]||'2026-12-20';
(async()=>{
 const r0=await fetch(BASE+SEAT,{headers:{'User-Agent':UA}});
 const h0=await r0.text();
 const cookie=(r0.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
 const tok=(h0.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1];

 console.log('===== 엑셀 링크 주변 원본 =====');
 const i=h0.indexOf('엑셀');
 console.log(h0.slice(Math.max(0,i-500),i+80).replace(/\s+/g,' '));

 console.log('\n===== excel 관련 함수 정의 =====');
 for(const m of h0.matchAll(/function\s+(\w*[Ee]xcel\w*)\s*\([^)]*\)\s*\{[\s\S]{0,400}?\}/g)){
  console.log('  '+m[0].replace(/\s+/g,' ').slice(0,400));
 }
 for(const m of h0.matchAll(/["'][^"']*[Ee]xcel[^"']*\.do[^"']*["']/g))console.log('  경로 후보:',m[0]);

 console.log('\n===== 후보 URL 시도 =====');
 const base={CSRFToken:tok,searchType:'search',dmlMode:'search',startDate:DAY,endDate:DAY,
   sMovName:'',sMovLang:'',repNationCd:'',wideareaCd:'',loadEnd:'0'};
 const cands=[
  ['/kobis/business/stat/boxs/findDailySeatTicketListExcel.do',{}],
  ['/kobis/business/stat/boxs/findDailySeatTicketList.do',{excelYn:'Y'}],
  ['/kobis/business/stat/boxs/onExcelDailySeatTicketList.do',{}],
  ['/kobis/business/stat/boxs/findDailySeatTicketExcel.do',{}],
 ];
 for(const [path,extra] of cands){
  try{
   const r=await fetch(BASE+path,{method:'POST',headers:{'User-Agent':UA,
     'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+SEAT,Cookie:cookie},
     body:new URLSearchParams({...base,...extra})});
   const ct=r.headers.get('content-type')||'';
   const buf=Buffer.from(await r.arrayBuffer());
   let rowN='-';
   if(/sheet|excel|octet/i.test(ct)||buf.slice(0,2).toString()==='PK'||buf.slice(0,8).toString('hex')==='d0cf11e0a1b11ae1'){
    rowN='(바이너리 '+buf.length+'B)';
   } else {
    const s=buf.toString('utf8');
    rowN=(s.match(/<tr[\s>]/gi)||[]).length+'개 tr';
   }
   console.log(`  ${path.split('/').pop()} ${JSON.stringify(extra)} → HTTP ${r.status}, ${ct.split(';')[0]}, ${buf.length}B, ${rowN}`);
  }catch(e){console.log(`  ${path.split('/').pop()} → 실패 ${e.message}`);}
 }
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
