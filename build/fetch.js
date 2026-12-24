#!/usr/bin/env node
/* KOBIS 일별 박스오피스 수집 -> data.json
   오픈API가 아니라 조회 화면을 읽는다. 오픈API는 하루 10위까지만 주는데
   시장 전체 합계를 내려면 그날 순위에 오른 영화 전부가 필요하기 때문이다.
   매번 1/1부터 전부 다시 받는다. 쉬어간 날이 저절로 메워지고 보정값도 반영된다.
   사용: node build/fetch.js [종료일 YYYY-MM-DD]   (기본: 어제 KST) */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://www.kobis.or.kr';
const PAGE = '/kobis/business/stat/boxs/findDailyBoxOfficeList.do';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const YEAR_START = '2026-01-01';
const MIN_ROWS = 30;      // 이보다 적으면 그날은 미집계로 본다
// 세 층의 기준. 화면에서 전환하고, 수집은 가장 낮은 층까지 한 번에 한다.
const CORE_FLOOR    = 100000;  // 핵심
const EXT_FLOOR     =  50000;  // 확장
const EXPLORE_FLOOR =  10000;  // 탐색 (수집 하한)
// 지난해 개봉작은 개봉일까지 거슬러 받아야 곡선이 맞는다. 그 비용 때문에 확장 층부터만 받는다.
// 1만~5만 구간의 지난해 개봉작은 아예 넣지 않는다 (곡선 앞부분이 비어 비교가 불가능하므로).
const CARRY_FLOOR   = EXT_FLOOR;
const WORKERS = 4;

const day = ms => new Date(ms).toISOString().slice(0, 10);
const parse = s => Date.parse(s + 'T00:00:00Z');
const range = (a, b) => { const o = []; for (let t = parse(a); t <= parse(b); t += 864e5) o.push(day(t)); return o; };
const kstYesterday = () => day(Date.now() + 9 * 3600e3 - 864e5);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const text = h => h
  .replace(/<[^>]*>/g, '')
  .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e) => ENT[e])
  .replace(/\s+/g, ' ')
  .trim();

/** 응답 HTML -> [[제목, 개봉일, 관객수, 누적관객, 스크린], ...] (12칸짜리 행만) */
function parseRows(html) {
  const rows = [];
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const body = tr.split(/<\/tr>/i)[0];
    const cells = [];
    for (const m of body.matchAll(/<t([dh])(?:\s[^>]*)?>([\s\S]*?)<\/t\1>/gi)) cells.push(text(m[2]));
    if (cells.length !== 12) continue;
    const title = cells[1].replace(/\s*(동일|New|신규|\d+\s*(상승|하락))$/, '').trim();
    const open = cells[2].trim();
    // 개봉일이 비어 있거나 이상한 행도 버리지 않는다. 시장 전체 합계에는 들어가야 하고,
    // 영화별 집계에서는 아래에서 걸러진다. 대신 머리글 행은 관객수 칸으로 가려낸다.
    if (!title || !/^[\d,]+$/.test(cells[7].trim())) continue;
    const num = i => Number(String(cells[i]).replace(/[^0-9-]/g, '')) || 0;
    rows.push([title, open, num(7), num(10), num(11)]);
  }
  return rows;
}

/** 일시적인 네트워크 오류로 전체가 죽지 않도록 몇 번 다시 해 본다.
    2026-12-21에 Actions가 openSession의 첫 fetch에서 'fetch failed'로 두 번 연속 죽었다. */
async function retry(label, times, fn) {
  let last;
  for (let t = 1; t <= times; t++) {
    try { return await fn(); }
    catch (e) {
      last = e;
      if (t < times) {
        console.log(`  ${label} ${t}차 실패 (${e.message}) — ${2 * t}초 뒤 다시 시도`);
        await sleep(2000 * t);
      }
    }
  }
  throw last;
}

async function openSession() {
  const res = await fetch(BASE + PAGE, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`조회 화면을 열 수 없습니다 (HTTP ${res.status})`);
  const html = await res.text();
  const cookie = (res.headers.getSetCookie?.() || [])
    .map(c => c.split(';')[0]).join('; ');
  const m = html.match(/name=["']CSRFToken["'][^>]*value=["']([^"']+)["']/i)
    || html.match(/value=["']([^"']+)["'][^>]*name=["']CSRFToken["']/i);
  if (!m) throw new Error('CSRFToken을 찾지 못했습니다. 화면 구조가 바뀐 것 같습니다.');
  return { cookie, token: m[1] };
}

async function fetchDay(s, d) {
  const body = new URLSearchParams({
    CSRFToken: s.token, loadEnd: '0', searchType: 'search',
    sSearchFrom: d, sSearchTo: d, sMultiMovieYn: '', sRepNationCd: '', sWideAreaCd: ''
  });
  const res = await fetch(BASE + PAGE, {
    method: 'POST',
    headers: {
      'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': BASE + PAGE, ...(s.cookie ? { Cookie: s.cookie } : {})
    },
    body
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseRows(await res.text());
}

async function collect(s, days, label) {
  const out = {};
  const failed = [];
  let i = 0, done = 0;
  const worker = async () => {
    while (i < days.length) {
      const d = days[i++];
      let ok = false;
      for (let t = 0; t < 3 && !ok; t++) {
        try { out[d] = await fetchDay(s, d); ok = true; }
        catch (e) { await sleep(400 * (t + 1)); }
      }
      if (!ok) failed.push(d);
      if (++done % 50 === 0) console.log(`  ${label} ${done}/${days.length}`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (failed.length) throw new Error(`${label}: ${failed.length}일 수집 실패 (${failed.slice(0, 5).join(', ')}…)`);
  return out;
}

(async () => {
  let end = process.argv[2] || kstYesterday();
  console.log(`수집 ${YEAR_START} ~ ${end}`);

  const s = await retry('조회 화면 열기', 4, openSession);
  const Y = await retry('올해 수집', 2, () => collect(s, range(YEAR_START, end), '올해'));

  // 마지막 날이 아직 집계 전이면 하루 뒤로 물린다
  while (end > YEAR_START && (Y[end] || []).length < MIN_ROWS) {
    console.log(`  ${end} 행 ${(Y[end] || []).length}개 — 미집계로 보고 하루 앞당깁니다`);
    delete Y[end];
    end = day(parse(end) - 864e5);
  }
  const thin = Object.entries(Y).filter(([, r]) => r.length < MIN_ROWS).map(([d]) => d);
  if (thin.length) throw new Error(`중간에 행이 모자란 날이 있습니다: ${thin.slice(0, 5).join(', ')}`);

  // 지난해 개봉작: 올해 관객 10만 이상이고 2025-01-01 이후 개봉인 작품의 지난해 구간
  const tally = {};
  for (const rows of Object.values(Y)) {
    for (const [n, op, a] of rows) {
      const k = n + '|' + op;
      (tally[k] ??= { open: op, t: 0 }).t += a;
    }
  }
  const carry = Object.values(tally).filter(f =>
    /^\d{4}-\d{2}-\d{2}$/.test(f.open) &&
    f.open < YEAR_START && f.open >= '2025-01-01' && f.t >= CARRY_FLOOR);
  let Z = {};
  if (carry.length) {
    const start = carry.map(f => f.open).sort()[0];
    console.log(`지난해 개봉작 ${carry.length}편 — ${start} ~ 2025-12-31 추가 수집`);
    Z = await retry('지난해 수집', 2, () => collect(s, range(start, '2025-12-31'), '지난해'));
  }

  // 집계
  const films = {}, mkt = [];
  const put = (k, n, op, d, a, sc, sh) => {
    (films[k] ??= { n, open: op, rows: {}, scr: {}, shw: {}, y26: 0 });
    films[k].rows[d] = a; films[k].scr[d] = sc; films[k].shw[d] = sh;
  };
  for (const d of Object.keys(Y).sort()) {
    let t = 0;
    for (const [n, op, a, sc, sh] of Y[d]) {
      t += a;
      const k = n + '|' + op;
      put(k, n, op, d, a, sc, sh);
      films[k].y26 += a;
    }
    mkt.push(t);
  }
  for (const d of Object.keys(Z)) {
    for (const [n, op, a, sc, sh] of Z[d]) {
      const k = n + '|' + op;
      if (films[k] && films[k].open < YEAR_START) put(k, n, op, d, a, sc, sh);
    }
  }

  const out = [];
  for (const k of Object.keys(films)) {
    const f = films[k];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.open) || f.open < '2025-01-01') continue;
    const isCarry = f.open < YEAR_START;
    if (f.y26 < (isCarry ? CARRY_FLOOR : EXPLORE_FLOOR)) continue;
    let pre = 0; const a = [], s = [], h = [];
    for (const [d, v] of Object.entries(f.rows)) {
      const i = (parse(d) - parse(f.open)) / 864e5;
      if (i < 0) { pre += v; continue; }
      a[i] = v; s[i] = f.scr[d] || 0; h[i] = f.shw[d] || 0;
    }
    for (let i = 0; i < a.length; i++) { if (a[i] == null) a[i] = 0; if (s[i] == null) s[i] = 0; if (h[i] == null) h[i] = 0; }
    const o = { n: f.n, open: f.open, pre, a, s, h };
    if (isCarry) o.y26 = f.y26;
    out.push(o);
  }
  out.sort((x, y) => x.open < y.open ? -1 : x.open > y.open ? 1 : 0);

  // 검증 — 하나라도 어긋나면 쓰지 않는다
  const expect = range(YEAR_START, end).length;
  if (mkt.length !== expect) throw new Error(`mkt 길이 ${mkt.length}, 기대 ${expect}`);
  if (out.length < 200) throw new Error(`영화 ${out.length}편 — 너무 적습니다 (탐색 하한 1만 기준 250편 안팎이어야 합니다)`);
  if (!out.some(f => f.s.some(v => v > 0))) throw new Error('스크린수가 전부 0입니다 — 파서를 확인하세요');
  if (!out.some(f => f.open < YEAR_START)) throw new Error('지난해 개봉작이 하나도 없습니다');
  if (mkt.some(v => v <= 0)) throw new Error('관객수가 0인 날이 있습니다');
  const dirty = out.find(f => /[<>"]|class=/.test(f.n));
  if (dirty) throw new Error(`영화 이름에 HTML이 섞였습니다 (${dirty.n.slice(0, 40)}) — 파서를 확인하세요`);
  const ranky = out.find(f => / (동일|New|신규|\d+\s*(상승|하락))$/.test(f.n));
  if (ranky) throw new Error(`영화 이름에 순위 변동이 붙었습니다 (${ranky.n.slice(0, 40)}) — 파서를 확인하세요`);

  const prevPath = path.join(ROOT, 'data.json');
  if (fs.existsSync(prevPath)) {
    const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
    if (mkt.length < prev.mkt.length) throw new Error(`날짜가 줄었습니다 (${prev.mkt.length} -> ${mkt.length})`);
    // 지난 수집과 과거 날짜가 크게 달라지면 파싱이 잘못된 것이다 (마지막 3일은 보정될 수 있어 제외)
    let drift = 0;
    for (let i = 0; i < Math.min(prev.mkt.length, mkt.length) - 3; i++) {
      if (prev.mkt[i] > 0 && Math.abs(mkt[i] - prev.mkt[i]) / prev.mkt[i] > 0.05) drift++;
    }
    if (drift > 3) throw new Error(`과거 ${drift}일의 값이 5% 넘게 달라졌습니다 — 수집이 잘못된 것 같습니다`);
    // 수집 하한을 바꾼 날은 편수가 크게 뛰는 게 정상이므로 이 검사를 건너뛴다.
    if (prev.info?.explore === EXPLORE_FLOOR) {
      const jump = Math.max(40, Math.round(prev.films.length * 0.2));
      if (out.length > prev.films.length + jump) throw new Error(`영화가 갑자기 ${prev.films.length} -> ${out.length}편으로 늘었습니다`);
    } else {
      console.log(`  수집 하한이 ${prev.info?.explore ?? '(기록 없음)'} -> ${EXPLORE_FLOOR} 로 바뀌어 편수 급증 검사를 건너뜁니다`);
    }
  }

  const info = {
    end,                                   // 데이터 기준일 (전일 집계)
    collected: new Date().toISOString(),   // 수집을 마친 시각 (UTC)
    core: CORE_FLOOR, ext: EXT_FLOOR, explore: EXPLORE_FLOOR, carry: CARRY_FLOOR
  };
  fs.writeFileSync(prevPath, JSON.stringify({ films: out, mktStart: YEAR_START, mkt, info }));
  const total = mkt.reduce((a, b) => a + b, 0);
  const tier = t => out.filter(f => (f.y26 ?? (f.a.reduce((x, y) => x + y, 0) + f.pre)) >= t).length;
  console.log(`data.json 저장 — ${end}까지 ${mkt.length}일, 누적 ${(total / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}만`);
  console.log(`  층별 편수 — 핵심(10만+) ${tier(CORE_FLOOR)} / 확장(5만+) ${tier(EXT_FLOOR)} / 탐색(1만+) ${out.length}`);
  console.log(`  지난해 개봉작 ${out.filter(f => f.open < YEAR_START).length}편, 스크린수 있는 영화 ${out.filter(f => f.s.some(v => v > 0)).length}편`);
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
