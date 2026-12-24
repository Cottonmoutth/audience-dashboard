#!/usr/bin/env node
/* 5회차. 좌석 페이지에서 하루 전체 영화를 받는 방법(페이징/전체보기)을 찾는다. */
'use strict';
const BASE='https://www.kobis.or.kr';
const SEAT='/kobis/business/stat/boxs/findDailySeatTicketList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY=process.argv[2]||'2026-12-20';
const ENT={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"};
const text=h=>h.replace(/<[^>]*>/g,'').replace(/&(nbsp|amp|lt|gt|quot|#39);/g,(_,e)=>ENT[e]).replace(/\s+/g,' ').trim();
const rows=h=>{const o=[];for(const tr of h.split(/<tr[\s>]/i).slice(1)){
 const b=tr.split(/<\/tr>/i)[0];
 const c=[...b.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)].map(m=>text(m[2]));
 if(c.length===10&&/^\d+$/.test((c[0]||'').trim()))o.push(c);}return o;};

(async()=>{
 const r0=await fetch(BASE+SEAT,{headers:{'User-Agent':UA}});
 const h0=await r0.text();
 const cookie=(r0.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
 const tok=(h0.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1];

 console.log('===== 페이지 소스에서 페이징 단서 =====');
 for(const k of ['curPage','pageIndex','pageNo','loadEnd','itemPerPage','rowCount','goPage','searchForm','totCnt','pagingTag']){
  const i=h0.indexOf(k);
  if(i<0){console.log(`  ${k}: 없음`);continue;}
  console.log(`  ${k}: ${h0.slice(Math.max(0,i-90),i+110).replace(/\s+/g,' ')}`);
 }
 const sel=h0.match(/<select[^>]*>[\s\S]{0,400}?<\/select>/gi)||[];
 console.log('\n  select 요소:',sel.length,'개');
 sel.slice(0,4).forEach(s=>console.log('   ',text(s).slice(0,120)));

 const base={CSRFToken:tok,searchType:'search',dmlMode:'search',startDate:DAY,endDate:DAY,sMovName:'',sMovLang:'',repNationCd:'',wideareaCd:''};
 const go=async(label,extra)=>{
  const r=await fetch(BASE+SEAT,{method:'POST',headers:{'User-Agent':UA,
   'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+SEAT,Cookie:cookie},
   body:new URLSearchParams({...base,...extra})});
  const R=rows(await r.text());
  console.log(`  ${label.padEnd(42)} → ${String(R.length).padStart(4)}행  1위 ${(R[0]||[])[1]||'?'}  마지막 ${(R[R.length-1]||[])[1]||'?'}`);
  return R.length;
 };
 console.log('\n===== 후보 시도 =====');
 await go('loadEnd=0 (기준)',{loadEnd:'0'});
 await go('loadEnd=1',{loadEnd:'1'});
 await go('loadEnd=0, curPage=2',{loadEnd:'0',curPage:'2'});
 await go('loadEnd=0, pageIndex=2',{loadEnd:'0',pageIndex:'2'});
 await go('loadEnd=0, itemPerPage=200',{loadEnd:'0',itemPerPage:'200'});
 await go('loadEnd=0, rowCount=200',{loadEnd:'0',rowCount:'200'});
 await go('loadEnd=200',{loadEnd:'200'});
 await go('loadEnd=0, pageSize=200',{loadEnd:'0',pageSize:'200'});
 await go('loadEnd=0, sSearchType=all',{loadEnd:'0',sSearchType:'all'});
 await go('dmlMode 없이 loadEnd=1',{loadEnd:'1',dmlMode:''});
 await go('searchType=period',{loadEnd:'0',searchType:'period'});
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
