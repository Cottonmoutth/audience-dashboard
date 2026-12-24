#!/usr/bin/env node
/* 1회성 확인용. KOBIS 일별 표의 12칸이 각각 무엇인지, 스크린수·상영횟수·좌석 관련 칸이 있는지
   실제 응답으로 확인한다. 오픈API 일별 박스오피스와 교차 검증한다. 아무것도 저장하지 않는다. */
'use strict';
const BASE='https://www.kobis.or.kr', PAGE='/kobis/business/stat/boxs/findDailyBoxOfficeList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY=process.argv[2]||'2026-12-20';
const ENT={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"};
const text=h=>h.replace(/<[^>]*>/g,'').replace(/&(nbsp|amp|lt|gt|quot|#39);/g,(_,e)=>ENT[e]).replace(/\s+/g,' ').trim();

(async()=>{
  const r0=await fetch(BASE+PAGE,{headers:{'User-Agent':UA}});
  const html0=await r0.text();
  const cookie=(r0.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
  const tok=(html0.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)||[])[1];
  const body=new URLSearchParams({CSRFToken:tok,loadEnd:'0',searchType:'search',sSearchFrom:DAY,sSearchTo:DAY,sMultiMovieYn:'',sRepNationCd:'',sWideAreaCd:''});
  const html=await (await fetch(BASE+PAGE,{method:'POST',headers:{'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+PAGE,Cookie:cookie},body})).text();

  console.log('===== 1. 표 머리글 (thead) =====');
  const thead=(html.match(/<thead[\s\S]*?<\/thead>/i)||[''])[0];
  const ths=[...thead.matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/gi)].map(m=>text(m[1])).filter(Boolean);
  ths.forEach((t,i)=>console.log(`  th[${i}] = ${t}`));

  console.log('\n===== 2. 데이터 행 12칸 (상위 3편) =====');
  let n=0;
  for(const tr of html.split(/<tr[\s>]/i).slice(1)){
    const b=tr.split(/<\/tr>/i)[0];
    const c=[...b.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)].map(m=>text(m[2]));
    if(c.length!==12||!/^[\d,]+$/.test((c[7]||'').trim()))continue;
    console.log(`  --- ${c[1]} ---`);
    c.forEach((v,i)=>console.log(`    [${i}] ${v}`));
    if(++n>=3)break;
  }

  console.log('\n===== 3. 좌석 관련 문자열이 페이지에 있는가 =====');
  ['좌석판매율','좌석점유율','좌석수','seat'].forEach(k=>console.log(`  "${k}" 등장: ${html.includes(k)?'있음':'없음'}`));

  console.log('\n===== 4. 오픈API 일별 박스오피스 교차 검증 =====');
  const KEY=process.env.KOBIS_API_KEY;
  if(!KEY){console.log('  키 없음 — 건너뜀');return;}
  const api=`https://www.kobis.or.kr/kobisopenapi/webservice/rest/boxoffice/searchDailyBoxOfficeList.json?key=${KEY}&targetDt=${DAY.replace(/-/g,'')}`;
  const j=await (await fetch(api)).json();
  const list=j.boxOfficeResult?.dailyBoxOfficeList||[];
  console.log('  반환 편수:',list.length,'(오픈API는 상위 10편만)');
  console.log('  제공 필드:',Object.keys(list[0]||{}).join(', '));
  list.slice(0,3).forEach(m=>console.log(`  ${m.movieNm}: 관객 ${m.audiCnt} / 스크린 ${m.scrnCnt} / 상영횟수 ${m.showCnt} / movieCd ${m.movieCd}`));

  console.log('\n===== 5. 영화정보 API 제공 필드 (등급·국가 확인) =====');
  const cd=list[0]?.movieCd;
  if(cd){
    const info=await (await fetch(`https://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieInfo.json?key=${KEY}&movieCd=${cd}`)).json();
    const mi=info.movieInfoResult?.movieInfo||{};
    console.log('  필드:',Object.keys(mi).join(', '));
    console.log('  watchGradeNm:',JSON.stringify(mi.audits?.map(a=>a.watchGradeNm)));
    console.log('  genres:',JSON.stringify(mi.genres?.map(g=>g.genreNm)));
    console.log('  nations:',JSON.stringify(mi.nations?.map(x=>x.nationNm)));
    console.log('  showTm:',mi.showTm,'| actors:',(mi.actors||[]).length,'명');
  }
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
