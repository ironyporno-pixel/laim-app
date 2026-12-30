// 실행: node --experimental-strip-types --test tests/inquiry.test.mjs
// 1:1 문의 순수 함수(src/domain/inquiry.ts) 단위 테스트 (2026-12-30 · OTA)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INQUIRY_BODY_MAX,
  INQUIRY_CATEGORIES,
  INQUIRY_CONTACT_MAX,
  INQUIRY_TITLE_MAX,
  INQUIRY_TITLE_MIN,
  checkInquiryDraft,
  countWaitingInquiries,
  hasInquiryReply,
  inquiryDateTime,
  inquiryStatusLabel,
  isWaitingInquiry,
  normalizeInquiryItem,
  normalizeInquiryText,
  sortInquiries,
} from '../src/domain/inquiry.ts';

test('상수: 유형 4종 · 길이 한도 (서버와 같은 값)', () => {
  assert.deepEqual([...INQUIRY_CATEGORIES], ['계정/로그인', '공고/지원', '오류/버그', '제안/기타']);
  assert.equal(INQUIRY_TITLE_MIN, 2);
  assert.equal(INQUIRY_TITLE_MAX, 100);
  assert.equal(INQUIRY_BODY_MAX, 2000);
  assert.equal(INQUIRY_CONTACT_MAX, 200);
});

test('상태 글자 · 대기/답변 판별', () => {
  assert.equal(inquiryStatusLabel('open'), '답변 대기');
  assert.equal(inquiryStatusLabel('answered'), '답변 완료');
  assert.equal(inquiryStatusLabel('closed'), '종료');
  assert.equal(inquiryStatusLabel(''), '답변 대기');
  assert.equal(inquiryStatusLabel('기타'), '기타');
  assert.equal(isWaitingInquiry({ status: 'open' }), true);
  assert.equal(isWaitingInquiry({ status: 'answered' }), false);
  assert.equal(isWaitingInquiry({ status: 'closed' }), false);
  assert.equal(hasInquiryReply({ adminReply: '답변입니다' }), true);
  assert.equal(hasInquiryReply({ adminReply: '   ' }), false);
  assert.equal(hasInquiryReply({ adminReply: '' }), false);
});

test('입력 정리 — \\r\\n → \\n · 앞뒤 공백 제거', () => {
  assert.equal(normalizeInquiryText('  제목  '), '제목');
  assert.equal(normalizeInquiryText('첫 줄\r\n둘째 줄\r셋째'), '첫 줄\n둘째 줄\n셋째');
  assert.equal(normalizeInquiryText(''), '');
  assert.equal(normalizeInquiryText(undefined), '');
  assert.equal(normalizeInquiryText(null), '');
});

test('문의 초안 확인 — 통과하면 정리된 값을 돌려준다', () => {
  const ok = checkInquiryDraft({
    category: '오류/버그',
    title: '  스캔이 멈춰요  ',
    body: '  스캔 중간에\r\n앱이 꺼져요.  ',
    contactNote: '  오후 6시 이후  ',
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, {
    category: '오류/버그',
    title: '스캔이 멈춰요',
    body: '스캔 중간에\n앱이 꺼져요.',
    contactNote: '오후 6시 이후',
  });
  // 연락처 메모는 비워도 된다
  const noContact = checkInquiryDraft({ category: '제안/기타', title: '제안 있어요', body: '이런 기능이 있으면 좋겠어요', contactNote: '' });
  assert.equal(noContact.ok, true);
  assert.equal(noContact.value.contactNote, '');
});

test('문의 초안 확인 — 빈 값 · 너무 짧음 · 너무 긴 값은 어느 칸인지 알려 준다', () => {
  const base = { category: '계정/로그인', title: '제목입니다', body: '내용입니다', contactNote: '' };

  const noTitle = checkInquiryDraft({ ...base, title: '   ' });
  assert.equal(noTitle.ok, false);
  assert.equal(noTitle.field, 'title');
  assert.equal(noTitle.message, '제목을 입력해 주세요.');

  const shortTitle = checkInquiryDraft({ ...base, title: '가' });
  assert.equal(shortTitle.ok, false);
  assert.equal(shortTitle.field, 'title');
  assert.equal(shortTitle.message, '제목은 2자 이상 적어 주세요.');

  const longTitle = checkInquiryDraft({ ...base, title: '가'.repeat(101) });
  assert.equal(longTitle.ok, false);
  assert.equal(longTitle.field, 'title');
  assert.equal(longTitle.message, '제목은 100자 이하로 적어 주세요.');

  const noBody = checkInquiryDraft({ ...base, body: '  ' });
  assert.equal(noBody.ok, false);
  assert.equal(noBody.field, 'body');
  assert.equal(noBody.message, '문의 내용을 입력해 주세요.');

  const shortBody = checkInquiryDraft({ ...base, body: '가' });
  assert.equal(shortBody.ok, false);
  assert.equal(shortBody.field, 'body');
  assert.equal(shortBody.message, '문의 내용은 2자 이상 적어 주세요.');

  const longBody = checkInquiryDraft({ ...base, body: '가'.repeat(2001) });
  assert.equal(longBody.ok, false);
  assert.equal(longBody.field, 'body');
  assert.equal(longBody.message, '문의 내용은 2000자 이하로 적어 주세요.');

  const longContact = checkInquiryDraft({ ...base, contactNote: '가'.repeat(201) });
  assert.equal(longContact.ok, false);
  assert.equal(longContact.field, 'contactNote');
  assert.equal(longContact.message, '연락처 메모는 200자 이하로 적어 주세요.');

  // 경계값은 통과
  assert.equal(checkInquiryDraft({ ...base, title: '가'.repeat(100) }).ok, true);
  assert.equal(checkInquiryDraft({ ...base, body: '가'.repeat(2000) }).ok, true);
  assert.equal(checkInquiryDraft({ ...base, contactNote: '가'.repeat(200) }).ok, true);
});

test('응답 정규화 — 서버 DTO 그대로 · 빠진 필드도 기본값으로 채운다', () => {
  const dto = normalizeInquiryItem({
    id: 'inq_0123456789abcdef',
    category: '계정/로그인',
    title: '로그인이 안 돼요',
    body: '다시 들어갈 수 있나요?',
    status: 'answered',
    statusLabel: '답변 완료',
    answered: true,
    adminReply: '이렇게 하시면 돼요.',
    repliedAt: 2000,
    createdAt: 1000,
    updatedAt: 2000,
  });
  assert.deepEqual(dto, {
    id: 'inq_0123456789abcdef',
    category: '계정/로그인',
    title: '로그인이 안 돼요',
    body: '다시 들어갈 수 있나요?',
    status: 'answered',
    statusLabel: '답변 완료',
    answered: true,
    adminReply: '이렇게 하시면 돼요.',
    repliedAt: 2000,
    createdAt: 1000,
    updatedAt: 2000,
  });

  const sparse = normalizeInquiryItem({ id: 'inq_x', title: '제목', status: 'open' });
  assert.equal(sparse.category, '제안/기타');
  assert.equal(sparse.body, '');
  assert.equal(sparse.statusLabel, '답변 대기');
  assert.equal(sparse.answered, false);
  assert.equal(sparse.adminReply, '');
  assert.equal(sparse.repliedAt, null);
  assert.equal(sparse.createdAt, 0);
  assert.equal(sparse.updatedAt, 0);

  const empty = normalizeInquiryItem({});
  assert.equal(empty.id, '');
  assert.equal(empty.status, 'open');
  assert.equal(empty.statusLabel, '답변 대기');

  // answered 플래그가 빠져도 status 로 판단
  assert.equal(normalizeInquiryItem({ status: 'answered', adminReply: '답' }).answered, true);
  // repliedAt 은 숫자만
  assert.equal(normalizeInquiryItem({ repliedAt: '2000' }).repliedAt, null);
});

test('정렬 — 최신순 · 대기 건수', () => {
  const items = [
    { id: 'inq_a', createdAt: 1000, status: 'open' },
    { id: 'inq_c', createdAt: 3000, status: 'answered' },
    { id: 'inq_b', createdAt: 2000, status: 'open' },
    { id: 'inq_b2', createdAt: 2000, status: 'closed' },
  ];
  const sorted = sortInquiries(items);
  assert.deepEqual(sorted.map((i) => i.id), ['inq_c', 'inq_b2', 'inq_b', 'inq_a']);
  // 원본은 그대로
  assert.equal(items[0].id, 'inq_a');
  assert.equal(countWaitingInquiries(items), 2);
  assert.equal(countWaitingInquiries([]), 0);
});

test('날짜 표기', () => {
  const ms = new Date(2026, 11, 30, 14, 5).getTime();
  assert.equal(inquiryDateTime(ms), '2026. 12. 30 14:05');
  assert.equal(inquiryDateTime(0), '');
  assert.equal(inquiryDateTime(null), '');
  assert.equal(inquiryDateTime(undefined), '');
});
