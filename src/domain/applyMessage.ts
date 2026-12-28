/**
 * 지원하기 시트의 '한마디' 기본 문구.
 * 경력이 0년이면 `목공 건축가·설계자 0년차 대표관리자입니다` 처럼 어색한 '0년차'가 들어가므로
 * 0년일 때는 년차를 빼고 자연스럽게 쓴다.
 */
export interface ApplyMessageProfile {
  processes: readonly string[];
  role: string;
  careerYears: number;
  name: string;
}

export function defaultApplyMessage(me: ApplyMessageProfile): string {
  const process = me.processes.join('·');
  const career = me.careerYears > 0 ? ` ${me.careerYears}년차` : '';
  return `안녕하세요! ${process} ${me.role}${career} ${me.name}입니다. 바로 출근 가능합니다.`;
}
