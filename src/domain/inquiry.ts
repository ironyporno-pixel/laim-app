/**
 * 라임(LAIM) 1:1 문의 — 순수 함수 (앱 화면 · API 클라이언트 · node 테스트가 함께 쓴다)
 *
 *  · 앱 마이 → '1:1 문의하기' (/inquiry) 에서 로그인한 사용자가 문의를 남기고 내역·답변을 본다.
 *  · 서버(laim-web): POST /api/inquiries · GET /api/inquiries/mine
 *  · 유형 4종 · 상태 3종(open 답변 대기 · answered 답변 완료 · closed 종료)은 서버와 같은 글자다.
 */

export const INQUIRY_CATEGORIES = ['계정/로그인', '공고/지원', '오류/버그', '제안/기타'] as const;
export type InquiryCategory = (typeof INQUIRY_CATEGORIES)[number];

export type InquiryStatus = 'open' | 'answered' | 'closed';

export const INQUIRY_TITLE_MIN = 2;
export const INQUIRY_TITLE_MAX = 100;
export const INQUIRY_BODY_MIN = 2;
export const INQUIRY_BODY_MAX = 2000;
export const INQUIRY_CONTACT_MAX = 200;

/** GET /api/inquiries/mine 이 돌려주는 문의 한 건 (서버 DTO 와 같은 모양) */
export interface InquiryItem {
  id: string;
  category: string;
  title: string;
  body: string;
  status: string;
  statusLabel: string;
  answered: boolean;
  adminReply: string;
  repliedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

/** 문의 작성 화면의 입력 초안 */
export interface InquiryDraft {
  category: InquiryCategory;
  title: string;
  body: string;
  contactNote: string;
}

export type InquiryDraftField = 'category' | 'title' | 'body' | 'contactNote';

export type InquiryDraftCheck =
  | { ok: true; value: { category: InquiryCategory; title: string; body: string; contactNote: string } }
  | { ok: false; field: InquiryDraftField; message: string };

/** 입력 정리 — \\r\\n → \\n 으로 바꾸고 앞뒤 공백을 지운다 (서버 cleanInquiryText 와 같은 규칙) */
export function normalizeInquiryText(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

/** 보내기 전 입력 확인 — 서버 검증과 같은 글자 · 같은 순서 */
export function checkInquiryDraft(draft: InquiryDraft): InquiryDraftCheck {
  if (!(INQUIRY_CATEGORIES as readonly string[]).includes(draft.category)) {
    return { ok: false, field: 'category', message: '문의 유형을 하나 골라 주세요.' };
  }
  const title = normalizeInquiryText(draft.title);
  if (!title) return { ok: false, field: 'title', message: '제목을 입력해 주세요.' };
  if (title.length < INQUIRY_TITLE_MIN) {
    return { ok: false, field: 'title', message: `제목은 ${INQUIRY_TITLE_MIN}자 이상 적어 주세요.` };
  }
  if (title.length > INQUIRY_TITLE_MAX) {
    return { ok: false, field: 'title', message: `제목은 ${INQUIRY_TITLE_MAX}자 이하로 적어 주세요.` };
  }
  const body = normalizeInquiryText(draft.body);
  if (!body) return { ok: false, field: 'body', message: '문의 내용을 입력해 주세요.' };
  if (body.length < INQUIRY_BODY_MIN) {
    return { ok: false, field: 'body', message: `문의 내용은 ${INQUIRY_BODY_MIN}자 이상 적어 주세요.` };
  }
  if (body.length > INQUIRY_BODY_MAX) {
    return { ok: false, field: 'body', message: `문의 내용은 ${INQUIRY_BODY_MAX}자 이하로 적어 주세요.` };
  }
  const contactNote = normalizeInquiryText(draft.contactNote);
  if (contactNote.length > INQUIRY_CONTACT_MAX) {
    return { ok: false, field: 'contactNote', message: `연락처 메모는 ${INQUIRY_CONTACT_MAX}자 이하로 적어 주세요.` };
  }
  return { ok: true, value: { category: draft.category, title, body, contactNote } };
}

/** 상태 글자 — 모르는 값이면 받은 글자를 그대로 돌려준다 */
export function inquiryStatusLabel(status: string): string {
  if (status === 'open') return '답변 대기';
  if (status === 'answered') return '답변 완료';
  if (status === 'closed') return '종료';
  return status || '답변 대기';
}

/** 아직 운영팀 답변을 기다리는 문의인가 */
export function isWaitingInquiry(item: Pick<InquiryItem, 'status'>): boolean {
  return item.status === 'open';
}

/** 운영팀 답변이 붙어 있는가 */
export function hasInquiryReply(item: Pick<InquiryItem, 'adminReply'>): boolean {
  return item.adminReply.trim().length > 0;
}

/** 응답 한 건을 화면이 믿고 쓸 수 있는 모양으로 맞춘다 (필드가 빠져도 화면이 깨지지 않게) */
export function normalizeInquiryItem(raw: Partial<InquiryItem> | Record<string, unknown>): InquiryItem {
  const r = (raw ?? {}) as Partial<InquiryItem> & Record<string, unknown>;
  const status = typeof r.status === 'string' && r.status ? r.status : 'open';
  const adminReply = typeof r.adminReply === 'string' ? r.adminReply : '';
  return {
    id: String(r.id ?? ''),
    category: typeof r.category === 'string' && r.category ? r.category : '제안/기타',
    title: typeof r.title === 'string' ? r.title : '',
    body: typeof r.body === 'string' ? r.body : '',
    status,
    statusLabel: typeof r.statusLabel === 'string' && r.statusLabel ? r.statusLabel : inquiryStatusLabel(status),
    answered: r.answered === true || status === 'answered',
    adminReply,
    repliedAt: typeof r.repliedAt === 'number' ? r.repliedAt : null,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Number(r.createdAt) || 0,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Number(r.updatedAt) || 0,
  };
}

/** 최신 문의가 맨 위 — 같은 시각이면 id 큰 것 우선(서버 정렬과 같은 방향) */
export function sortInquiries(list: InquiryItem[]): InquiryItem[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/** 내 문의 목록에서 기다리는 건수 (탭 배지) */
export function countWaitingInquiries(list: Pick<InquiryItem, 'status'>[]): number {
  return list.filter(isWaitingInquiry).length;
}

/** '2026. 12. 30 14:05' — 앱의 다른 기록 화면(안전·신고 센터)과 같은 날짜 표기 */
export function inquiryDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}. ${p(d.getMonth() + 1)}. ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 내 문의가 없을 때 보여 줄 안내 (빈 목록 문구) */
export const INQUIRY_EMPTY_TEXT = '아직 남긴 문의가 없어요.\n불편한 점이나 궁금한 점이 있으면 위의 문의하기에서 편하게 알려 주세요.';
