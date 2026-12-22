import type { ChatRoom } from '@/domain/types';

/**
 * 채팅 도우미 — 마지막 메시지와 채팅 상태를 보고 흐름에 맞는 답장 문구를 고른다.
 * (체험 모드에서는 규칙으로 돌고, 서버를 붙일 때 AI 추천으로 바꿀 수 있다)
 */
export function suggestReplies(room: ChatRoom): string[] {
  const base =
    room.peerRole === 'applicant'
      ? ['네, 확인했습니다', '일정 조율해 볼게요', '현장 위치 보내드릴게요', '급여·정산 조건 확인했습니다']
      : ['네, 확인했습니다', '일정 만들어서 가겠습니다', '현장 주소 부탁드립니다', '자재·공구 조건 확인 부탁드려요'];

  const last = [...room.messages].reverse().find((m) => m.kind !== 'system');
  const t = (last?.text ?? '').trim();
  const out: string[] = [];

  if (room.status === '작업확정') {
    out.push('확정 감사합니다! 현장에서 뵍겠습니다', '도착하면 연락드릴게요');
  } else if (room.status === '작업완료') {
    out.push('오늘 수고하셨습니다', '다음 현장에서도 잘 부탁드려요');
  }

  if (/주소|위치|어디/.test(t)) {
    out.push('주소 채팅으로 보내드릴게요', '현장 입구 알려 주시면 찾아갈게요');
  }
  if (/일정|날짜|시간|가능/.test(t)) {
    out.push('네, 그 일정 가능합니다', '다른 날짜로 조율해 볼게요');
  }
  if (/급여|일당|정산|지급/.test(t)) {
    out.push('급여 조건 확인했습니다', '정산 시점도 같이 확인 부탁드려요');
  }
  if (/자재|공구|장비/.test(t)) {
    out.push('필요한 공구는 제가 챙겨갈게요', '자재는 현장에 준비돼 있나요?');
  }
  if (/\?$|까요|나요/.test(t)) {
    out.push('네, 확인하고 바로 답드릴게요');
  }
  if (!t || /안녕|반갑/.test(t)) {
    out.push('안녕하세요! 잘 부탁드립니다', '연락 주셔서 감사합니다');
  }

  out.push('감사합니다', '확인했습니다');
  return Array.from(new Set([...out, ...base])).slice(0, 4);
}
