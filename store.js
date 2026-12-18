/* ChemToolbox 계산 이력 저장소 (Dexie.js 기반, v2.0.5)
   - Dexie 4.4.7 (Apache-2.0, vendor/dexie.min.js 에 자체 포함)
   - 기존 ct-store(패키지·설정·로그)는 전혀 건드리지 않는다. 별도 DB 'ct-history' 를 만들어
     계산 이력과 문서(첨부)만 관리한다. → 기존 데이터 보존 원칙(지침 6장)과 충돌 없음.
   - 스키마 변경 규칙(logbook 프로젝트에서 채택): 이미 배포된 version(n) 블록은 절대 수정하지
     말고, 항상 새 version(n+1) 블록을 "추가"하고 .upgrade() 로 마이그레이션한다.
     (v2.0.5 에서 추가한 input / result / pk / shell 필드는 인덱스가 아니므로 스키마 변경이 필요 없다.)
   - Dexie 로드·오픈에 실패하면 이 기능만 조용히 끄고 이유를 ready() 로 알려 준다. 다른 기능은 그대로 동작한다. */
(function () {
'use strict';
const DB_NAME = 'ct-history';
const MAX_ROWS = 500;            // 이력 최대 보관 건수(용량 보호)
const MAX_TEXT = 20000;          // 결과 원문 최대 길이(글자)
let _db = null, _failed = false, _why = '', _openP = null;

function db() {
  if (_failed) return null;
  if (_db) return _db;
  if (!window.Dexie) { _failed = true; _why = 'Dexie 라이브러리(vendor/dexie.min.js)를 불러오지 못했습니다.'; return null; }
  try {
    const d = new window.Dexie(DB_NAME);
    d.version(1).stores({
      history: '++id, t, kind',   // id: 자동증가(기본키), t: 시각, kind: 기능 구분
      docs: '++id, t, name'       // 향후 문서·첨부 저장용 (지침 16-6 로드맵)
    });
    // 스키마를 바꿀 일이 생기면: 여기에 d.version(2).stores({...}).upgrade(tx => {...}) 를 "추가"한다.
    _db = d;
    _openP = d.open().then(() => ({ ok: true }), e => {
      _failed = true; _db = null; _why = String((e && e.message) || e); console.warn('ct-history 열기 실패:', e);
      return { ok: false, reason: _why };
    });
    return d;
  } catch (e) { _failed = true; _why = String((e && e.message) || e); return null; }
}

/* 저장소를 실제로 열 수 있는지 확인한다 → {ok:boolean, reason?:string} */
function ready() {
  const d = db();
  if (!d) return Promise.resolve({ ok: false, reason: _why || '알 수 없는 이유' });
  return _openP;
}

const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '\n…(이하 생략)' : s; };

async function add(entry) {
  const d = db(); if (!d) return false;
  try {
    await d.history.add({
      t: Date.now(),
      kind: String(entry.kind || ''),
      title: cut(entry.title, 300),
      input: entry.input == null ? null : entry.input,      // 불러오기용 입력값(구조화)
      result: cut(entry.result, MAX_TEXT),                   // 결과 원문(텍스트)
      pk: entry.pk || null,                                  // 계산에 쓰인 패키지 버전 {id: version}
      shell: String(entry.shell || '')                       // 기본 프로그램 버전
    });
    // 오래된 이력 자동 정리 (MAX_ROWS 초과분 삭제)
    const n = await d.history.count();
    if (n > MAX_ROWS) {
      const old = await d.history.orderBy('id').limit(n - MAX_ROWS).primaryKeys();
      await d.history.bulkDelete(old);
    }
    return true;
  } catch (e) { console.warn('이력 저장 실패:', e); return false; }
}

async function list(limit, kind) {
  const d = db(); if (!d) return [];
  try {
    let q = d.history.orderBy('id').reverse();
    if (kind) q = q.filter(x => x.kind === kind);
    return await q.limit(limit || 50).toArray();
  } catch (e) { console.warn('이력 읽기 실패:', e); return []; }
}
async function count(kind) {
  const d = db(); if (!d) return 0;
  try { return kind ? await d.history.where('kind').equals(kind).count() : await d.history.count(); } catch (e) { return 0; }
}
async function get(id) { const d = db(); if (!d) return null; try { return (await d.history.get(+id)) || null; } catch (e) { return null; } }
async function remove(id) { const d = db(); if (!d) return false; try { await d.history.delete(+id); return true; } catch (e) { return false; } }
async function clear() { const d = db(); if (!d) return false; try { await d.history.clear(); return true; } catch (e) { return false; } }
async function exportAll() { const d = db(); if (!d) return []; try { return await d.history.orderBy('id').toArray(); } catch (e) { return []; } }

/* 백업 복원용: 비우기와 넣기를 한 트랜잭션으로 처리한다(중간에 실패하면 기존 이력이 그대로 남는다). */
async function replaceAll(rows) {
  const d = db(); if (!d || !Array.isArray(rows)) return false;
  try {
    const clean = rows.filter(r => r && typeof r === 'object').slice(-MAX_ROWS).map(r => ({
      id: Number.isInteger(r.id) ? r.id : undefined,
      t: Number.isFinite(r.t) ? r.t : Date.now(),
      kind: String(r.kind || ''), title: cut(r.title, 300),
      input: r.input == null ? null : r.input, result: cut(r.result, MAX_TEXT),
      pk: r.pk && typeof r.pk === 'object' ? r.pk : null, shell: String(r.shell || '')
    }));
    await d.transaction('rw', d.history, async () => { await d.history.clear(); await d.history.bulkPut(clean); });
    return true;
  } catch (e) { console.warn('이력 복원 실패:', e); return false; }
}

window.CTH = { available: () => !!db(), ready, add, list, count, get, remove, clear, exportAll, replaceAll, importAll: replaceAll, MAX_ROWS };
})();
