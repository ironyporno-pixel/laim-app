// 실행: node --test tests/docScanStore.test.mjs   (Node 22.11+ / 타입 스트리핑)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DOC_SCAN_AMOUNT_MAX,
  DOC_SCAN_MAX_ITEMS,
  DOC_SCAN_MAX_PAGES,
  DOC_SCAN_STORE_KEY,
  DOC_SCAN_STORE_VERSION,
  DOC_SCAN_TITLE_MAX,
  addDocScan,
  countNonEmptyLines,
  createDocScanRecord,
  deriveDocScanTitle,
  deserializeDocScans,
  docScanCopyText,
  docScanLineCount,
  docScanMeta,
  extractAmounts,
  findNumberTokens,
  formatDocScanDate,
  formatDocScanName,
  isMoneyToken,
  makeDocScanId,
  parseTokenValue,
  removeDocScan,
  serializeDocScans,
  sortDocScans,
  splitNumberSegments,
} from '../src/domain/docScanStore.ts';

test('숫자 토큰 — 콤마·원·₩·%·소수를 한 토큰으로 잡는다', () => {
  const tokens = findNumberTokens('합계 1,200,000원 / 공급가 ₩50,000 / VAT 10% / 할인 12.5%');
  assert.deepEqual(
    tokens.map((t) => t.raw),
    ['1,200,000원', '₩50,000', '10%', '12.5%'],
  );
  assert.equal(tokens[0].value, 1200000);
  assert.equal(tokens[0].money, true);
  assert.equal(tokens[1].value, 50000);
  assert.equal(tokens[3].value, 12.5);
  assert.equal(tokens[3].money, false);

  assert.equal(parseTokenValue('1,234,567원'), 1234567);
  assert.equal(parseTokenValue('₩ 9,900'), 9900);
  assert.equal(parseTokenValue('없음'), 0);
  assert.equal(isMoneyToken('12,000'), true);
  assert.equal(isMoneyToken('12000원'), true);
  assert.equal(isMoneyToken('12000'), false);
  assert.deepEqual(findNumberTokens(''), []);
});

test('한 글줄 나누기 — 글자 구간과 숫자 구간, 빈 줄·숫자 없는 줄', () => {
  assert.deepEqual(splitNumberSegments('합계 1,200,000원 (부가세 포함)'), [
    { text: '합계 ', kind: 'text' },
    { text: '1,200,000원', kind: 'number' },
    { text: ' (부가세 포함)', kind: 'text' },
  ]);
  assert.deepEqual(splitNumberSegments('1,200,000원'), [{ text: '1,200,000원', kind: 'number' }]);
  assert.deepEqual(splitNumberSegments('계약서'), [{ text: '계약서', kind: 'text' }]);
  assert.deepEqual(splitNumberSegments(''), []);
  // 이어 붙이면 원문 그대로
  const line = '공급가액 800,000원 + 부가세 80,000원 = 880,000원';
  assert.equal(
    splitNumberSegments(line)
      .map((s) => s.text)
      .join(''),
    line,
  );
});

test('금액 뽑기 — 금액처럼 보이는 것을 큰 값부터, 나머지 숫자는 나온 순서대로, 중복은 한 번', () => {
  const text = [
    '2026.12.26 견적서',
    '공급가 1,500,000원',
    '계약금 500,000원',
    '총액 ₩2,000,000',
    '부가세 200,000원',
    '연락처 010-1234-5678',
    '공급가 1,500,000원',
  ].join('\n');
  const amounts = extractAmounts(text);
  assert.deepEqual(amounts.slice(0, 4), ['₩2,000,000', '1,500,000원', '500,000원', '200,000원']);
  // 같은 표기는 한 번만
  assert.equal(amounts.filter((a) => a === '1,500,000원').length, 1);
  // 금액 뒤에 일반 숫자가 이어진다
  assert.ok(amounts.includes('2026.12'));
  assert.ok(amounts.includes('010'));
  assert.equal(amounts.length <= DOC_SCAN_AMOUNT_MAX, true);

  // 0 은 뺀다
  assert.deepEqual(extractAmounts('0 0원 잔액 0'), []);
  // limit
  assert.equal(extractAmounts('1,000원 2,000원 3,000원', 2).length, 2);
  assert.deepEqual(extractAmounts('1,000원 2,000원 3,000원', 2), ['3,000원', '2,000원']);
  assert.deepEqual(extractAmounts(''), []);
});

test('이름·날짜 — 기본 이름과 목록용 날짜 표기', () => {
  const d = new Date(2026, 11, 26, 14, 5, 9);
  assert.equal(formatDocScanName(d), '문서 12/26 14:05');
  assert.equal(makeDocScanId(d, 'abc').startsWith('doc-'), true);
  assert.equal(makeDocScanId(d, 'abc'), makeDocScanId(d, 'abc'));

  const iso = d.toISOString();
  assert.equal(formatDocScanDate(iso, new Date(2026, 11, 27)), '12/26 (토) 14:05');
  assert.equal(formatDocScanDate(iso, new Date(2027, 0, 1)), '2026.12/26 (토) 14:05');
  assert.equal(formatDocScanDate('nope'), '');
});

test('자동 제목 — 첫 글자 있는 줄, 숫자만 있는 줄은 건너뛰고, 없으면 기본 이름', () => {
  const d = new Date(2026, 11, 26, 14, 5);
  assert.equal(deriveDocScanTitle('\n1,200,000원\n2026-12-26\n사업자등록증\n대표 강경민', d), '사업자등록증');
  // 공백 정리 + 길면 줄임
  const long = '가'.repeat(50);
  const title = deriveDocScanTitle(long, d);
  assert.equal(title.length, DOC_SCAN_TITLE_MAX);
  assert.equal(title.endsWith('…'), true);
  // 글자가 없으면 기본 이름
  assert.equal(deriveDocScanTitle('123\n45,000원', d), '문서 12/26 14:05');
  assert.equal(deriveDocScanTitle('', d), '문서 12/26 14:05');
});

test('기록 만들기 — 페이지 글을 잇고 금액을 뽑고, 빈 페이지는 버린다', () => {
  const rec = createDocScanRecord({
    id: 'doc-test-1',
    createdAt: new Date(2026, 11, 26, 14, 5),
    pages: [
      { uri: 'file:///a.jpg', text: '견적서\n합계 1,200,000원', lineCount: 2, width: 1000, height: 1400 },
      { uri: 'file:///b.jpg', text: '계약금 500,000원', lineCount: 1 },
      { uri: '   ', text: '버려질 페이지' },
    ],
    pdfUri: 'file:///a.pdf',
    filesPersisted: true,
  });
  assert.equal(rec.id, 'doc-test-1');
  assert.equal(rec.pages.length, 2);
  assert.equal(rec.pages[0].lineCount, 2);
  assert.equal(rec.pages[0].width, 1000);
  assert.equal(rec.pages[1].lineCount, 1);
  assert.equal(rec.text, '견적서\n합계 1,200,000원\n\n계약금 500,000원');
  assert.equal(rec.title, '견적서');
  assert.equal(rec.pdfUri, 'file:///a.pdf');
  assert.equal(rec.ocr, true);
  assert.equal(rec.filesPersisted, true);
  assert.deepEqual(rec.amounts, ['1,200,000원', '500,000원']);
  assert.equal(docScanLineCount(rec), 3);
  assert.equal(docScanMeta(rec), '2쪽 · 글줄 3 · 금액 2');

  // OCR 없이 저장(빌드 23 이전 등) — 텍스트 없음, 페이지 수만
  const noOcr = createDocScanRecord({
    createdAt: new Date(2026, 11, 26, 14, 5),
    pages: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.jpg' }],
    pdfUri: null,
    ocr: false,
  });
  assert.equal(noOcr.ocr, false);
  assert.equal(noOcr.text, '');
  assert.deepEqual(noOcr.amounts, []);
  assert.equal(noOcr.title, '문서 12/26 14:05');
  assert.equal(noOcr.pdfUri, null);
  assert.equal(noOcr.filesPersisted, false);
  assert.equal(docScanMeta(noOcr), '2쪽 · OCR 없음');

  // 페이지 상한 · 제목 비우면 자동 제목 · 페이지 글 없을 때
  const many = Array.from({ length: 20 }, (_, i) => ({ uri: `file:///p${i}.jpg` }));
  const capped = createDocScanRecord({ pages: many });
  assert.equal(capped.pages.length, DOC_SCAN_MAX_PAGES);
  assert.equal(capped.ocr, false);
  assert.equal(countNonEmptyLines('\n a \n\n b '), 2);
});

test('복사 글 — 페이지 글을 빈 줄로 이어 붙인 전체 글', () => {
  const rec = createDocScanRecord({
    pages: [
      { uri: 'file:///a.jpg', text: '첫 쪽 글' },
      { uri: 'file:///b.jpg', text: '둘째 쪽 글' },
    ],
  });
  assert.equal(docScanCopyText(rec), '첫 쪽 글\n\n둘째 쪽 글');
  assert.equal(docScanCopyText({ text: '  직접 적은 글  ', pages: [] }), '직접 적은 글');
  assert.equal(docScanCopyText({ text: '', pages: [{ uri: 'file:///a.jpg', text: '쪽 글', lineCount: 1 }] }), '쪽 글');
  assert.equal(docScanCopyText({ text: '', pages: [] }), '');
});

test('저장 문자열 — 왕복, 깨진 값·모르는 버전·빈 항목은 버린다', () => {
  assert.equal(DOC_SCAN_STORE_KEY, 'laim:doc-scans:v1');
  assert.equal(DOC_SCAN_STORE_VERSION, 1);

  const older = createDocScanRecord({
    id: 'doc-old',
    createdAt: new Date(2026, 11, 25, 9, 0),
    pages: [{ uri: 'file:///old.jpg', text: '영수증 30,000원' }],
  });
  const newer = createDocScanRecord({
    id: 'doc-new',
    createdAt: new Date(2026, 11, 26, 9, 0),
    pages: [{ uri: 'file:///new.jpg', text: '견적서 1,000,000원' }],
    pdfUri: 'file:///new.pdf',
  });

  const raw = serializeDocScans([older, newer]);
  const back = deserializeDocScans(raw);
  assert.deepEqual(
    back.map((r) => r.id),
    ['doc-new', 'doc-old'],
  );
  assert.deepEqual(back[0], newer);
  assert.deepEqual(back[1], older);

  // 깨진 값
  assert.deepEqual(deserializeDocScans(null), []);
  assert.deepEqual(deserializeDocScans(''), []);
  assert.deepEqual(deserializeDocScans('not json'), []);
  assert.deepEqual(deserializeDocScans('[]'), []);
  assert.deepEqual(deserializeDocScans(JSON.stringify({ version: 99, scans: [newer] })), []);
  assert.deepEqual(deserializeDocScans(JSON.stringify({ version: 1, scans: 'nope' })), []);

  // 깨진 항목 · 중복 id · 페이지 없는 항목은 버린다
  const mixed = JSON.stringify({
    version: 1,
    scans: [
      null,
      { id: 'no-date', pages: [{ uri: 'file:///x.jpg' }] },
      { id: 'no-pages', createdAt: new Date().toISOString(), pages: [] },
      { ...newer, pages: [{ uri: '' }] },
      newer,
      newer,
      older,
    ],
  });
  const cleaned = deserializeDocScans(mixed);
  assert.deepEqual(
    cleaned.map((r) => r.id),
    ['doc-new', 'doc-old'],
  );

  // 최대 건수 제한 — 최신부터 자른다
  assert.equal(deserializeDocScans(raw, 1).length, 1);
  assert.equal(deserializeDocScans(raw, 1)[0].id, 'doc-new');
  assert.equal(DOC_SCAN_MAX_ITEMS >= 10, true);
});

test('목록 추가·정리 — 같은 id 는 한 번, 최대 건수 넘으면 오래된 것부터 밀린다', () => {
  const mk = (id, day) =>
    createDocScanRecord({
      id,
      createdAt: new Date(2026, 11, day, 10, 0),
      pages: [{ uri: `file:///${id}.jpg`, text: `문서 ${id}` }],
    });

  const a = mk('doc-a', 1);
  const b = mk('doc-b', 2);
  const c = mk('doc-c', 3);

  let res = addDocScan([], a);
  assert.equal(res.added, true);
  assert.deepEqual(res.evicted, []);
  res = addDocScan(res.list, b);
  assert.equal(res.added, true);
  // 같은 id 다시 → 추가하지 않고 기존 항목
  res = addDocScan(res.list, b);
  assert.equal(res.added, false);
  assert.equal(res.record.id, 'doc-b');
  assert.equal(res.list.length, 2);

  // 최대 2건 — 가장 오래된 doc-a 가 밀려난다
  res = addDocScan(res.list, c, 2);
  assert.deepEqual(
    res.list.map((r) => r.id),
    ['doc-c', 'doc-b'],
  );
  assert.deepEqual(
    res.evicted.map((r) => r.id),
    ['doc-a'],
  );

  const removed = removeDocScan(res.list, 'doc-b');
  assert.equal(removed.removed?.id, 'doc-b');
  assert.deepEqual(
    removed.list.map((r) => r.id),
    ['doc-c'],
  );
  assert.equal(removeDocScan(removed.list, 'nope').removed, null);
  assert.deepEqual(
    sortDocScans([a, c, b]).map((r) => r.id),
    ['doc-c', 'doc-b', 'doc-a'],
  );
});
