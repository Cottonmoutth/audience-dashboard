#!/usr/bin/env node
/* 2회차 확인용. 올해 전체를 수집해 기준선별 편수와 분포만 보고한다. 아무것도 저장하지 않는다. */
'use strict';
const BASE='https://www.kobis.or.kr', PAGE='/kobis/business/stat/boxs/findDailyBoxOfficeList.do';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const END=process.argv[2]||'2026-12-23';
const ENT={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"};
const text=h=>h.replace(/<[^>]*>/g,'').replace(/&(nbsp|amp|lt|gt|quot|#39);/g,(_,e)=>ENT[e]).replace(/\s+/g,' ').trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const med=a=>{const b=a.slice().sort((x,y)=>x-y),n=b.length;return n?(n%2?b[(n-1)/2]:(b[n/2-1]+b[n/2])/2):0;};
const q=(a,p)=>{const b=a.slice().sort((x,y)=>x-y);return b.length?b[Math.min(b.length-1,Math.floor(p*(b.length-1)))]:0;};

function parseRows(html){const rows=[];
 for(const tr of html.split(/<tr[\s>]/i).slice(1)){const b=tr.split(/<\/tr>/i)[0];
  const c=[...b.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)].map(m=>text(m[2]));
  if(c.length!==12)continue;
  const title=c[1].replace(/\s*(동일|New|신규|\d+\s*(상승|하락))$/,'').trim();
  if(!title||!/^[\d,]+$/.test((c[7]||'').trim()))continue;
  const n=i=>Number(String(c[i]).replace(/[^0-9-]/g,''))||0;
  rows.push([title,c[2].trim(),n(7),n(10),n(11)]);}
 return rows;}

(async()=>{
 const r0=await fetch(BASE+PAGE,{headers:{'User-Agent':UA}});
 const h0=await r0.text();
 const cookie=(r0.headers.getSetCookie?.()||[]).map(c=>c.split(';')[0]).join('; ');
 const tok=(h0.match(/name=["\']CSRFToken["\'][^>]*value=["\']([^"\']+)["\']/i)||[])[1];
 const days=[];for(let d=Date.parse('2026-01-01T00:00:00Z');d<=Date.parse(END+'T00:00:00Z');d+=864e5)days.push(new Date(d).toISOString().slice(0,10));
 const Y={};let i=0;
 const worker=async()=>{while(i<days.length){const day=days[i++];
   for(let t=0;t<3;t++){try{
     const body=new URLSearchParams({CSRFToken:tok,loadEnd:'0',searchType:'search',sSearchFrom:day,sSearchTo:day,sMultiMovieYn:'',sRepNationCd:'',sWideAreaCd:''});
     const r=await fetch(BASE+PAGE,{method:'POST',headers:{'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded',Referer:BASE+PAGE,Cookie:cookie},body});
     Y[day]=parseRows(await r.text());break;}catch(e){await sleep(500*(t+1));}}}};
 await Promise.all([worker(),worker(),worker(),worker()]);
 const got=Object.keys(Y).length;
 console.log(`수집 ${got}/${days.length}일`);

 const F={};const rowsPerDay=[];
 for(const d of Object.keys(Y).sort()){rowsPerDay.push(Y[d].length);
  for(const [nm,op,a,sc,sh] of Y[d]){const k=nm+'|'+op;
   (F[k]??={n:nm,open:op,y:0,days:{},sc:{},sh:{}});F[k].y+=a;F[k].days[d]=a;F[k].sc[d]=sc;F[k].sh[d]=sh;}}
 console.log(`하루 행 수: 중앙값 ${med(rowsPerDay)} / 최소 ${Math.min(...rowsPerDay)} / 최대 ${Math.max(...rowsPerDay)}`);
 const all=Object.values(F);
 const ok=all.filter(f=>/^\d{4}-\d{2}-\d{2}$/.test(f.open)&&f.open>='2025-01-01');
 console.log(`\n전체 영화 키 ${all.length}개 / 개봉일 유효+2025년 이후 ${ok.length}개`);
 console.log('\n===== 기준선별 편수 =====');
 [1000,5000,10000,20000,30000,50000,100000].forEach(t=>{
   const s=ok.filter(f=>f.y>=t);
   const carry=s.filter(f=>f.open<'2026-01-01');
   console.log(`  ${String(t).padStart(6)}명 이상 : ${String(s.length).padStart(4)}편  (지난해 개봉 ${carry.length}편)`);});

 console.log('\n===== 첫 7일 관객 분포 (개봉 후 7일 이상 지난 작품) =====');
 const D=s=>Date.parse(s+'T00:00:00Z')/864e5;
 const lastD=D(END);
 const w1=f=>{let s=0;for(let k=0;k<7;k++){const d=new Date((D(f.open)+k)*864e5).toISOString().slice(0,10);s+=f.days[d]||0;}return s;};
 for(const t of [50000,100000]){
   const s=ok.filter(f=>f.y>=t&&f.open>='2026-01-01'&&lastD-D(f.open)>=7).map(w1).filter(v=>v>0);
   if(!s.length)continue;
   console.log(`  ${t}명 이상 ${s.length}편 — 첫7일 최소 ${Math.min(...s).toLocaleString()} / 25% ${q(s,.25).toLocaleString()} / 중앙 ${med(s).toLocaleString()} / 75% ${q(s,.75).toLocaleString()}`);}
 const band=ok.filter(f=>f.y>=50000&&f.y<100000&&f.open>='2026-01-01'&&lastD-D(f.open)>=7);
 const bw=band.map(w1).filter(v=>v>0);
 if(bw.length)console.log(`  5만~10만 구간 ${bw.length}편 — 첫7일 최소 ${Math.min(...bw).toLocaleString()} / 중앙 ${med(bw).toLocaleString()} / 최대 ${Math.max(...bw).toLocaleString()}`);

 console.log('\n===== 스크린수 확보 범위 =====');
 const withSc=ok.filter(f=>Object.values(f.sc).some(v=>v>0));
 console.log(`  스크린수가 1일 이상 잡힌 영화: ${withSc.length}/${ok.length}편`);
 const z=ok.filter(f=>f.y>=50000).map(f=>{const vs=Object.values(f.sc);return vs.filter(v=>v>0).length/vs.length;});
 console.log(`  5만 이상 작품의 '스크린수>0인 날' 비율 중앙값: ${(med(z)*100).toFixed(0)}%`);
 const op1=ok.filter(f=>f.open>='2026-01-01'&&f.y>=50000&&lastD-D(f.open)>=7);
 const peak=op1.map(f=>{let m=0;for(let k=0;k<7;k++){const d=new Date((D(f.open)+k)*864e5).toISOString().slice(0,10);m=Math.max(m,f.sc[d]||0);}return m;}).filter(v=>v>0);
 console.log(`  개봉 첫 7일 최대 스크린수 ${peak.length}편 — 최소 ${Math.min(...peak)} / 25% ${q(peak,.25)} / 중앙 ${med(peak)} / 75% ${q(peak,.75)} / 최대 ${Math.max(...peak)}`);

 console.log('\n===== 데이터 크기 추정 =====');
 [50000,10000].forEach(t=>{
   const s=ok.filter(f=>f.y>=t);
   const bytes=JSON.stringify(s.map(f=>({n:f.n,open:f.open,a:Object.values(f.days),s:Object.values(f.sc),h:Object.values(f.sh)}))).length;
   console.log(`  ${t}명 이상 ${s.length}편 → 약 ${Math.round(bytes/1024)}KB (스크린·상영횟수 포함)`);});
})().catch(e=>{console.error('실패:',e.message);process.exit(1);});
