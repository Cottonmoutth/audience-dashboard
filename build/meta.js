#!/usr/bin/env node
/* KOBIS 오픈API로 영화 메타데이터(장르·감독·배급사·국적) 수집 -> meta.json
   data.json 에 있는 영화 중 meta.json 에 아직 없는 것만 받는다. 내용이 바뀌지 않으므로 한 번 받으면 끝이다.
   키는 환경변수 KOBIS_API_KEY 로 받는다. 키가 없으면 아무것도 하지 않고 정상 종료한다
   (메타가 없어도 나머지 페이지는 그대로 만들어져야 하기 때문).
   사용: KOBIS_API_KEY=... node build/meta.js */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const API  = 'https://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieList.json';
const INFO = 'https://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieInfo.json';

/* 대표 장르 선정 규칙 (문서화)
   1) KOBIS 목록 API의 repGenreNm 을 그대로 쓴다. KOBIS가 정한 대표 장르다.
   2) 비어 있으면 상세 API genres 배열의 첫 번째를 쓴다.
   3) 그래도 없으면 대표 장르 없음으로 두고 집계에서 제외한다.
   나머지 장르는 전부 태그(ga)로 따로 보관하며, 집계에서 중복으로 세지 않는다. */
const KEY = process.env.KOBIS_API_KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => s.replace(/\s+/g, '').toLowerCase();

if (!KEY) {
  console.log('KOBIS_API_KEY 가 없어 메타 수집을 건너뜁니다.');
  process.exit(0);
}

const metaPath = path.join(ROOT, 'meta.json');
const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
const films = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')).films;

/** 이름과 개봉일로 KOBIS 영화를 찾는다. 개봉일이 맞는 쪽을 먼저 본다. */
function pick(list, name, open) {
  const od = open.replace(/-/g, '');
  const n = norm(name);
  return list.find(m => m.openDt === od && norm(m.movieNm) === n)
    || list.find(m => m.openDt === od)
    || list.find(m => norm(m.movieNm) === n)
    || null;
}

(async () => {
  // v2 = 상세 조회(searchMovieInfo)까지 마친 항목. 그 전에 받아 둔 것은 등급·제작국·상영시간이
  // 비어 있으므로 한 번 더 받는다. 못 찾은 영화(miss)는 다시 시도하지 않는다.
  const SCHEMA = 2;
  const todo = films.filter(f => { const e = meta[f.n + '|' + f.open]; return !e || (!e.miss && (e.v || 0) < SCHEMA); });
  const refill = todo.filter(f => meta[f.n + '|' + f.open]).length;
  if (!todo.length) { console.log(`메타 ${Object.keys(meta).length}편 — 새로 받을 영화 없음`); return; }
  console.log(`메타 수집 ${todo.length}편 (보유 ${Object.keys(meta).length}편, 이 중 스키마 보강 ${refill}편)`);

  let ok = 0; const missed = [];
  for (const f of todo) {
    const url = `${API}?key=${KEY}&movieNm=${encodeURIComponent(f.n)}&openStartDt=${f.open.slice(0, 4) - 1}&openEndDt=${f.open.slice(0, 4)}&itemPerPage=50`;
    let m = null;
    for (let t = 0; t < 3 && !m; t++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const j = await res.json();
        if (j.faultInfo) throw new Error('API: ' + j.faultInfo.message);
        m = pick(j.movieListResult?.movieList || [], f.n, f.open);
        if (!m) break;           // 응답은 왔는데 못 찾음 — 재시도해도 같다
      } catch (e) {
        if (t === 2) console.log(`  ! ${f.n}: ${e.message}`);
        await sleep(600 * (t + 1));
      }
    }
    if (!m) { missed.push(f.n); meta[f.n + '|' + f.open] = { miss: true }; continue; }
    // 상세 정보(등급·장르 전체·국가 전체·상영시간)는 movieCd 로 한 번 더 받는다.
    let info = null;
    for (let t = 0; t < 2 && !info; t++) {
      try {
        const r = await fetch(`${INFO}?key=${KEY}&movieCd=${m.movieCd}`);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        if (j.faultInfo) throw new Error('API: ' + j.faultInfo.message);
        info = j.movieInfoResult?.movieInfo || null;
      } catch (e) { if (t === 1) console.log(`  ! 상세 ${f.n}: ${e.message}`); await sleep(500); }
    }
    const comp = (info?.companys || m.companys || []);
    const part = k => comp.filter(c => (c.companyPartNm || '').includes(k)).map(c => c.companyNm);
    const genres = (info?.genres || []).map(g => g.genreNm).filter(Boolean);
    const alt = (m.genreAlt || '').split(',').map(s => s.trim()).filter(Boolean);
    const all = [...new Set([...(genres.length ? genres : alt)])];
    meta[f.n + '|' + f.open] = {
      v: SCHEMA,
      cd: m.movieCd,
      g: m.repGenreNm || all[0] || '',                         // 대표 장르 (규칙 1→2)
      ga: all,                                                  // 장르 태그 전체
      nat: m.repNationNm || (info?.nations || [])[0]?.nationNm || '',
      nats: (info?.nations || []).map(x => x.nationNm).filter(Boolean),
      grade: [...new Set((info?.audits || []).map(a => a.watchGradeNm).filter(Boolean))][0] || '',
      tm: Number(info?.showTm) || 0,
      dir: (m.directors || []).map(d => d.peopleNm),
      dist: part('배급')[0] || '',
      prod: part('제작')[0] || ''
    };
    if (!info) meta[f.n + '|' + f.open].noInfo = true;
    ok++;
    await sleep(120);
  }

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 0));
  const V = Object.values(meta);
  const cnt = k => V.filter(v => v && v[k]).length;
  console.log(`meta.json 저장 — 새로 ${ok}편, 전체 ${V.length}편`);
  console.log(`  연결 성공 ${V.filter(v => v && !v.miss).length}편 / 장르 ${cnt('g')} / 등급 ${cnt('grade')} / 제작국 ${cnt('nat')} / 배급사 ${cnt('dist')}`);
  if (missed.length) console.log(`  못 찾은 영화 ${missed.length}편: ${missed.slice(0, 8).join(', ')}`);
})().catch(e => { console.error('메타 수집 실패:', e.message); process.exit(1); });
