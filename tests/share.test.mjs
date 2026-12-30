import test from 'node:test';
import assert from 'node:assert/strict';

import { shareMessage, shareUrl } from '../src/domain/share.ts';

test('공유 링크는 laim.co.kr/p/:id 공개 페이지다', () => {
  assert.equal(shareUrl('job', 'job_abc'), 'https://laim.co.kr/p/job_abc');
  assert.equal(shareUrl('post', 'cp_1'), 'https://laim.co.kr/p/cp_1');
});

test('공유 문구에는 종류별 머리말과 링크가 들어간다', () => {
  assert.equal(shareMessage('job', 'job_1', '거실 도배'), '라임 구인 공고: 거실 도배\nhttps://laim.co.kr/p/job_1');
  assert.match(shareMessage('post', 'cp_1', '남은 자재 나눔'), /^라임 커뮤니티 글: .*\nhttps:\/\/laim\.co\.kr\/p\/cp_1$/);
  assert.match(shareMessage('seeker', 'seek_1', '목수 구합니다'), /^라임 구직글: /);
});
