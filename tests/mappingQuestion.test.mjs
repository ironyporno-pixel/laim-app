// 실행: node --experimental-strip-types --test tests/mappingQuestion.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DIAGNOSE_NOTE_MAX,
  EMPTY_SITUATION,
  appendAnswerNote,
  buildDiagnoseContext,
  hasDiagnoseExtras,
  parseDiagnoseResponse,
} from '../src/domain/projectionMapping.ts';

const baseBody = (extra = {}) => ({
  ok: true,
  status: 'needs_adjust',
  summary: '오른쪽 프로젝터가 조금 높아요',
  speech: '오른쪽 프로젝터가 높아 보이는데, 두 프로젝터의 밝기는 서로 어떤가요?',
  steps: [{ target: '프로젝터 B', action: '상단 왼쪽을 아래로', reason: '겹침이 어긋남' }],
  blendTip: '겹침 구간 밝기를 맞춰 보세요',
  ...extra,
});

test('선택 필드 question: 없으면 붙지 않는다 (하위 호환)', () => {
  const r = parseDiagnoseResponse(baseBody());
  assert.equal(r.question, undefined);
  assert.equal('question' in r, false);
  assert.equal(hasDiagnoseExtras(r), false);
});

test('선택 필드 question: text · options 정리 (공백 · 중복 · 최대 4개 · 빈 값 버림)', () => {
  const r = parseDiagnoseResponse(
    baseBody({
      question: {
        text: '  두 프로젝터의 색온도가   서로 같은가요?  ',
        options: [' 서로 달라요 ', '같아요', '모르겠어요', '서로 달라요', '', 42, '네', '다섯 번째 옵션'],
      },
    }),
  );
  assert.deepEqual(r.question, {
    text: '두 프로젝터의 색온도가 서로 같은가요?',
    options: ['서로 달라요', '같아요', '모르겠어요', '네'],
  });
  // question 은 extras(컬러 매칭 섹션) 와 별개
  assert.equal(hasDiagnoseExtras(r), false);
});

test('선택 필드 question: 잘못된 모양 · 빈 값은 조용히 버린다', () => {
  assert.equal(parseDiagnoseResponse(baseBody({ question: '질문?' })).question, undefined);
  assert.equal(parseDiagnoseResponse(baseBody({ question: { text: '   ', options: [] } })).question, undefined);
  assert.equal(parseDiagnoseResponse(baseBody({ question: { text: '', options: ['   ', 3, null] } })).question, undefined);

  const noOptions = parseDiagnoseResponse(baseBody({ question: { text: '밝기는 어떤가요?', options: 'x' } }));
  assert.deepEqual(noOptions.question, { text: '밝기는 어떤가요?', options: [] });

  const withExtras = parseDiagnoseResponse(
    baseBody({
      fineTune: '마지막 미세조정',
      question: { text: '질문', options: ['A', 'B'] },
    }),
  );
  assert.equal(withExtras.fineTune, '마지막 미세조정');
  assert.deepEqual(withExtras.question, { text: '질문', options: ['A', 'B'] });
  assert.equal(hasDiagnoseExtras(withExtras), true);
});

test('appendAnswerNote: 「질문: … / 답변: …」 형식으로 context.note 에 이어 붙인다', () => {
  const one = appendAnswerNote(null, '색온도가 같은가요?', '서로 달라요');
  assert.equal(one, '질문: 색온도가 같은가요? / 답변: 서로 달라요');

  const two = appendAnswerNote(one, '밝기는 어떤가요?', 'B가 더 밝아요');
  assert.equal(two, '질문: 색온도가 같은가요? / 답변: 서로 달라요 | 질문: 밝기는 어떤가요? / 답변: B가 더 밝아요');

  // 질문 문구가 없으면 답변만
  assert.equal(appendAnswerNote(null, '', '그냥 그래요'), '답변: 그냥 그래요');
  // 빈 답변은 아무것도 바꾸지 않는다
  assert.equal(appendAnswerNote(one, '질문', '   '), one);
  assert.equal(appendAnswerNote(null, '질문', '  '), '');
  // 공백 정리
  assert.equal(appendAnswerNote(null, ' 질문   두 줄 ', ' 답변\n  두 줄 '), '질문: 질문 두 줄 / 답변: 답변 두 줄');
});

test('appendAnswerNote: 아무리 많이 답해도 300자 이하 · 최근 답변은 남는다', () => {
  let note = null;
  for (let i = 1; i <= 12; i += 1) {
    note = appendAnswerNote(note, `질문 ${i}: 지금 프로젝터 상태는 어떤가요?`, `답변 ${i}: 조금 어긋나 보여요`);
    assert.ok(note.length <= DIAGNOSE_NOTE_MAX, `note 길이 ${note.length} > ${DIAGNOSE_NOTE_MAX}`);
  }
  assert.ok(note.includes('답변 12'));
  assert.ok(note.includes('답변 11'));
  assert.equal(note.includes('답변 1: '), false);
  assert.equal(note.includes('답변 1 |'), false);
});

test('appendAnswerNote 로 만든 note 는 buildDiagnoseContext 를 통해 300자 이하로 서버에 전달된다', () => {
  let note = null;
  for (let i = 1; i <= 8; i += 1) {
    note = appendAnswerNote(note, '지금 보이는 화면은 어떤가요?', `옵션 ${i}`);
  }
  const ctx = buildDiagnoseContext(
    { ...EMPTY_SITUATION, projectors: 'two-h' },
    { overlapPercent: 15, gamma: 2.2 },
    { note },
  );
  assert.equal(ctx.projectors, '2h');
  assert.ok(ctx.note);
  assert.ok(ctx.note.length <= DIAGNOSE_NOTE_MAX);
  assert.ok(ctx.note.includes('질문: 지금 보이는 화면은 어떤가요?'));
  assert.ok(ctx.note.includes('답변: 옵션 8'));

  // 앱이 만드는 것처럼 「답변 note | 사진 설명」을 붙여도 300자로 잘린다
  const withBase = buildDiagnoseContext(
    EMPTY_SITUATION,
    { overlapPercent: 15, gamma: 2.2 },
    { note: `${note} | MadMapper 프로젝터 매핑 현장 — 방금 촬영한 사진` },
  );
  assert.ok(withBase.note.length <= DIAGNOSE_NOTE_MAX);
  assert.ok(withBase.note.includes('질문: 지금 보이는 화면은 어떤가요?'));
});
