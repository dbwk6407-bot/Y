/* ChemToolbox 계산 이력 저장소 (Dexie.js 기반, v2.0.4 신규)
   - Dexie 4.4.7 (Apache-2.0, vendor/dexie.min.js 에 자체 포함)
   - 기존 ct-store(패키지·설정·로그)는 전혀 건드리지 않는다. 별도 DB 'ct-history' 를 만들어
     계산 이력과 문서(첨부)만 관리한다. → 기존 데이터 보존 원칙(지침 6장)과 충돌 없음.
   - 스키마 변경 규칙(logbook 프로젝트에서 채택): 이미 배포된 version(n) 블록은 절대 수정하지
     말고, 항상 새 version(n+1) 블록을 "추가"하고 .upgrade() 로 마이그레이션한다.
   - Dexie 로드·오픈에 실패하면 이 기능만 조용히 끄고(null 반환) 다른 기능은 그대로 동작한다. */
(function () {
'use strict';
const DB_NAME = 'ct-history';
const MAX_ROWS = 500;          // 이력 최대 보관 건수(용량 보호)
let _db = null, _failed = false;

function db() {
  if (_failed) return null;
  if (_db) return _db;
  if (!window.Dexie) { _failed = true; return null; }
  try {
    const d = new window.Dexie(DB_NAME);
    d.version(1).stores({
      history: '++id, t, kind',   // id: 자동증가(기본키), t: 시각, kind: 기능 구분
      docs: '++id, t, name'       // 향후 문서·첨부 저장용 (지침 16-6 로드맵)
    });
    // 스키마를 바꿀 일이 생기면: 여기에 d.version(2).stores({...}).upgrade(tx => {...}) 를 "추가"한다.
    d.open().catch(e => { _failed = true; _db = null; console.warn('ct-history 열기 실패:', e); });
    _db = d;
    return d;
  } catch (e) { _failed = true; return null; }
}

async function add(entry) {
  const d = db(); if (!d) return false;
  try {
    await d.history.add({ t: Date.now(), kind: String(entry.kind || ''), title: String(entry.title || '') });
    // 오래된 이력 자동 정리 (MAX_ROWS 초과분 삭제)
    const n = await d.history.count();
    if (n > MAX_ROWS) {
      const old = await d.history.orderBy('id').limit(n - MAX_ROWS).primaryKeys();
      await d.history.bulkDelete(old);
    }
    return true;
  } catch (e) { console.warn('이력 저장 실패:', e); return false; }
}

async function list(limit) {
  const d = db(); if (!d) return [];
  try { return await d.history.reverse().limit(limit || 50).toArray(); }
  catch (e) { console.warn('이력 읽기 실패:', e); return []; }
}

async function clear() { const d = db(); if (!d) return; try { await d.history.clear(); } catch (e) {} }
async function exportAll() { const d = db(); if (!d) return []; try { return await d.history.toArray(); } catch (e) { return []; } }
async function importAll(rows) {
  const d = db(); if (!d || !Array.isArray(rows)) return;
  try { await d.history.bulkAdd(rows); } catch (e) { console.warn('이력 복원 실패:', e); }
}

window.CTH = { available: () => !!db(), add, list, clear, exportAll, importAll };
})();
