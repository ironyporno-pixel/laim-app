/**
 * 작업 확정(약속) 알림 — 순수 계산 (2026-12-30)
 *  · 확정 카드의 날짜 'M/D(요일)' · 시간 'HH:MM' 을 오늘 기준 시각(ms)으로 읽고
 *    약속 하루 전 · 1시간 전 · 작업 끝 무렵(도착/완료 확인) 알림 세 개의 시각을 만든다.
 */
import type { ConfirmCard } from './types';

export type WorkReminderKey = 'day-before' | 'hour-before' | 'done-check';

export interface WorkReminder {
  key: WorkReminderKey;
  title: string;
  body: string;
  /** 알림을 띄울 시각 (epoch ms) */
  at: number;
}

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** '12/31(목)' · '12/31' → 월·일. 못 읽으면 null */
export function parseDateLabel(label: string): { month: number; day: number } | null {
  const m = /^(\d{1,2})\s*\/\s*(\d{1,2})/.exec(label.trim());
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { month, day };
}

/** '09:00' · '오전 9:00' · '13:30' → 시·분. 못 읽으면 null */
export function parseTimeLabel(label: string): { hour: number; minute: number } | null {
  const raw = label.trim();
  const pm = /^오후\s*(\d{1,2})(?::(\d{2}))?/.exec(raw);
  const am = /^오전\s*(\d{1,2})(?::(\d{2}))?/.exec(raw);
  let hour: number;
  let minute: number;
  if (pm) {
    hour = Number(pm[1]) % 12 + 12;
    minute = Number(pm[2] ?? 0);
  } else if (am) {
    hour = Number(am[1]) % 12;
    minute = Number(am[2] ?? 0);
  } else {
    const m = /^(\d{1,2}):(\d{2})/.exec(raw);
    if (!m) return null;
    hour = Number(m[1]);
    minute = Number(m[2]);
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/** 확정 카드의 약속 시작 시각 — 지난 날짜처럼 보이면 다음 해로 넘긴다. 못 읽으면 null */
export function parseConfirmStart(card: Pick<ConfirmCard, 'dateLabel' | 'timeLabel'>, now: number = Date.now()): number | null {
  const d = parseDateLabel(card.dateLabel);
  const t = parseTimeLabel(card.timeLabel);
  if (!d || !t) return null;
  const base = new Date(now);
  let start = new Date(base.getFullYear(), d.month - 1, d.day, t.hour, t.minute, 0, 0).getTime();
  // 한 달 넘게 지난 날짜면 내년 약속으로 본다 (12월에 1월 약속을 잡는 경우 등은 미래라 그대로)
  if (start < now - DAY * 30) {
    start = new Date(base.getFullYear() + 1, d.month - 1, d.day, t.hour, t.minute, 0, 0).getTime();
  }
  return start;
}

/** 약속 알림 3개 만들기 — 이미 지난 시각의 알림은 빼고, 완료 확인 알림은 항상 넣는다 */
export function buildWorkReminders(
  card: ConfirmCard,
  meta: { jobTitle: string; peerName: string },
  now: number = Date.now(),
): WorkReminder[] {
  const start = parseConfirmStart(card, now);
  if (start === null) return [];
  const job = meta.jobTitle || '작업';
  const out: WorkReminder[] = [];

  const dayBefore = start - DAY;
  if (dayBefore > now + MIN) {
    out.push({
      key: 'day-before',
      title: '내일은 작업하는 날이에요',
      body: `${card.timeLabel} ${job} · ${meta.peerName}`,
      at: dayBefore,
    });
  }

  const hourBefore = start - HOUR;
  if (hourBefore > now + MIN) {
    out.push({
      key: 'hour-before',
      title: `1시간 뒤 ${card.timeLabel} 작업 시작`,
      body: `${job} · 도착하면 채팅방에서 ‘도착’을 눌러 주세요`,
      at: hourBefore,
    });
  }

  const doneCheck = Math.max(start + 9 * HOUR, now + 2 * MIN);
  out.push({
    key: 'done-check',
    title: '작업이 끝났나요?',
    body: `${job} · 채팅방에서 완료를 알려 주세요`,
    at: doneCheck,
  });

  return out;
}
