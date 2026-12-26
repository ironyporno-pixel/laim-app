// 실행: node --experimental-strip-types --test tests/info.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  infoCardA11yLabel,
  infoCategoryLabel,
  infoDateLabel,
  infoMetaLine,
  infoSafeUrl,
  infoSheetModel,
  infoSummaryText,
  infoTitleText,
} from '../src/domain/info.ts';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

/* ───────────── infoSafeUrl — https 원문 주소만 ───────────── */

test('infoSafeUrl: https 주소만 통과하고 앞뒤 공백은 정리한다', () => {
  assert.equal(infoSafeUrl(' https://example.com/news/1 '), 'https://example.com/news/1');
  assert.equal(infoSafeUrl('HTTPS://EXAMPLE.COM/a?b=1'), 'HTTPS://EXAMPLE.COM/a?b=1');
});

test('infoSafeUrl: http · javascript: · data: · 빈 주소는 전부 차단한다', () => {
  for (const bad of [
    'http://example.com',
    'javascript:alert(1)',
    'data:text/html,hi',
    'file:///etc/passwd',
    'https://exa mple.com',
    'https://',
    '',
    '   ',
    null,
    undefined,
  ]) {
    assert.equal(infoSafeUrl(bad), null, `${String(bad)} 은 차단돼야 한다`);
  }
});

/* ───────────── 날짜 · 분류 · 제목 · 출처 ───────────── */

test('infoDateLabel: 게시일 우선, 없으면 수집일, 0 채운 YYYY.MM.DD', () => {
  assert.equal(
    infoDateLabel({ publishedAt: '2026-01-05T10:00:00', createdAt: '2026-02-01T10:00:00' }),
    '2026.01.05',
  );
  assert.equal(infoDateLabel({ publishedAt: null, createdAt: '2026-12-26T09:00:00' }), '2026.12.26');
  assert.equal(infoDateLabel({ publishedAt: '', createdAt: '2026-12-26T09:00:00' }), '2026.12.26');
});

test('infoDateLabel: 날짜가 없거나 읽을 수 없으면 빈 문자열', () => {
  assert.equal(infoDateLabel({ publishedAt: null, createdAt: '' }), '');
  assert.equal(infoDateLabel({ publishedAt: 'not-a-date', createdAt: '' }), '');
});

test('infoCategoryLabel · infoTitleText: 앞뒤 공백을 정리하고 비면 기본 문구로 채운다', () => {
  assert.equal(infoCategoryLabel('  교육 '), '교육');
  assert.equal(infoCategoryLabel(''), '소식');
  assert.equal(infoCategoryLabel(null), '소식');
  assert.equal(infoCategoryLabel(undefined), '소식');
  assert.equal(infoTitleText('  소방시설 점검 안내 '), '소방시설 점검 안내');
  assert.equal(infoTitleText('   '), '현장 정보');
  assert.equal(infoTitleText(null), '현장 정보');
});

test('infoMetaLine: 출처 · 날짜 한 줄, 있는 것만 남긴다', () => {
  assert.equal(
    infoMetaLine({
      source: ' 국토교통부 ',
      publishedAt: '2026-12-20T10:00:00',
      createdAt: '2026-12-21T10:00:00',
    }),
    '국토교통부 · 2026.12.20',
  );
  assert.equal(infoMetaLine({ source: '현장교육원', publishedAt: null, createdAt: '' }), '현장교육원');
  assert.equal(infoMetaLine({ source: '  ', publishedAt: '2026-12-20T10:00:00' }), '2026.12.20');
  assert.equal(infoMetaLine({ source: '', publishedAt: null, createdAt: '' }), '');
});

/* ───────────── 요약 전문 정리 ───────────── */

test('infoSummaryText: 줄바꿈은 살리고 줄 끝 공백 · 빈 줄 3개 이상은 정리한다', () => {
  assert.equal(
    infoSummaryText('  첫 줄  \r\n둘째 줄\n\n\n\n셋째 줄  '),
    '첫 줄\n둘째 줄\n\n셋째 줄',
  );
  assert.equal(infoSummaryText('한 줄 요약'), '한 줄 요약');
});

test('infoSummaryText: 비어 있거나 공백뿐이면 빈 문자열 (시트가 요약 자리를 숨긴다)', () => {
  assert.equal(infoSummaryText(null), '');
  assert.equal(infoSummaryText(undefined), '');
  assert.equal(infoSummaryText(''), '');
  assert.equal(infoSummaryText('   \n  \n '), '');
});

/* ───────────── 접근성 라벨 · 시트 모델 ───────────── */

test('infoCardA11yLabel: "읽기"로 끝나고 예전 "원문 열기" 문구가 없다', () => {
  const label = infoCardA11yLabel({
    category: '교육',
    title: '전기기능사 실기 특강',
    url: 'https://example.com/a',
  });
  assert.equal(label, '교육 전기기능사 실기 특강, 읽기');
  assert.ok(!label.includes('원문 열기'));
  assert.equal(infoCardA11yLabel({ category: '  ', title: '  ' }), '소식 현장 정보, 읽기');
});

test('infoSheetModel: 시트에 보여 줄 값을 정리하고 https 원문 주소를 담는다', () => {
  const m = infoSheetModel({
    category: ' 자격 ',
    title: ' 소방시설관리사 시험 일정 ',
    summary: ' 실제 시험 일정은 ',
    source: ' 한국소방시설협회 ',
    url: ' https://knsa.or.kr/notice/1 ',
    publishedAt: '2026-12-24T09:00:00',
    createdAt: '2026-12-25T09:00:00',
  });
  assert.deepEqual(m, {
    category: '자격',
    title: '소방시설관리사 시험 일정',
    summary: '실제 시험 일정은',
    meta: '한국소방시설협회 · 2026.12.24',
    url: 'https://knsa.or.kr/notice/1',
  });
});

test('infoSheetModel: 원문 주소가 https 가 아니면 url 만 null — 제목·요약은 그대로 읽는다', () => {
  const m = infoSheetModel({ title: '제목만', summary: '', url: 'javascript:alert(1)' });
  assert.equal(m.title, '제목만');
  assert.equal(m.summary, '');
  assert.equal(m.url, null);
  assert.equal(m.category, '소식');
  assert.equal(m.meta, '');
});

/* ───────────── 연결 확인 (정적 검사) ───────────── */

test('openInfoUrlInApp: expo-web-browser 의 openBrowserAsync 로 열고 실패하면 Linking.openURL 로 폴백', () => {
  const src = read('../src/utils/info.ts');
  assert.match(src, /export async function openInfoUrlInApp/);
  assert.match(src, /WebBrowser\.openBrowserAsync\(safe\)/);
  assert.match(src, /Linking\.openURL\(safe\)/);
  assert.match(src, /if \(!safe\) return;/);
});

test('카드 탭은 외부 브라우저 대신 읽기 시트를 연다 (info.tsx · HomeNews.tsx)', () => {
  for (const rel of ['../src/app/info.tsx', '../src/components/HomeNews.tsx']) {
    const src = read(rel);
    assert.match(src, /<InfoDetailSheet item=\{reading\} onClose=\{/, `${rel}: 읽기 시트 연결`);
    assert.ok(!src.includes('openInfoUrl'), `${rel}: 카드에서 openInfoUrl 직접 호출이 남아 있으면 안 된다`);
    assert.ok(!src.includes('원문 열기'), `${rel}: '원문 열기' 문구가 남아 있으면 안 된다`);
  }
});

test('InfoDetailSheet: 줄 제한 없이 제목·요약을 보여 주고, 요약이 비면 숨기며, 원문 보기는 시트 안에서 연다', () => {
  const src = read('../src/components/InfoDetailSheet.tsx');
  assert.match(src, /infoSheetModel\(shown\)/);
  assert.match(src, /\{model\.summary \?/);
  assert.match(src, /\{model\.url \?/);
  assert.match(src, /label="원문 보기"/);
  assert.match(src, /label="닫기"/);
  assert.match(src, /openInfoUrlInApp\(model\.url\)/);
  assert.ok(!/numberOfLines/.test(src), '시트 제목·요약에는 numberOfLines 제한을 두지 않는다');
});
