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
const API = 'https://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieList.json';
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
  const todo = films.filter(f => !meta[f.n + '|' + f.open]);
  if (!todo.length) { console.log(`메타 ${Object.keys(meta).length}편 — 새로 받을 영화 없음`); return; }
  console.log(`메타 수집 ${todo.length}편 (보유 ${Object.keys(meta).length}편)`);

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
    const comp = m.companys || [];
    const part = k => comp.filter(c => (c.companyPartNm || '').includes(k)).map(c => c.companyNm);
    meta[f.n + '|' + f.open] = {
      cd: m.movieCd,
      g: m.repGenreNm || '',
      ga: (m.genreAlt || '').split(',').map(s => s.trim()).filter(Boolean),
      nat: m.repNationNm || '',
      dir: (m.directors || []).map(d => d.peopleNm),
      dist: part('배급')[0] || '',
      prod: part('제작')[0] || ''
    };
    ok++;
    await sleep(120);
  }

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 0));
  const withGenre = Object.values(meta).filter(v => v.g).length;
  console.log(`meta.json 저장 — 새로 ${ok}편, 전체 ${Object.keys(meta).length}편 중 장르 있는 영화 ${withGenre}편`);
  if (missed.length) console.log(`  못 찾은 영화 ${missed.length}편: ${missed.slice(0, 8).join(', ')}`);
})().catch(e => { console.error('메타 수집 실패:', e.message); process.exit(1); });
