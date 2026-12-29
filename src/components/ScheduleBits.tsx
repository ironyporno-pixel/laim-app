/**
 * 현장 노트 2단계 공용 UI — 월간 달력 · 일정 카드 · 공정 21종 칩 · 일정 입력칸 (2026-12-29)
 *
 *  · 라임 기존 유리(GLASS) 테마 그대로 — 다크 에메랄드 반투명 판 + 1px 라임 림 + 큰 글씨
 *  · 월간 달력은 순수 도메인 함수(domain/schedules.ts buildMonthCalendar)로만 그린다 — 네이티브 모듈 추가 없음
 *  · 현장 상세 「일정」 탭과 마이 「내 달력」(/site/calendar) 이 같이 쓴다
 */
import React, { useMemo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { GlassCard, SiteField, SiteFormError, SiteFormHint, SiteTextInput } from '@/components/SiteBits';
import {
  SCHEDULE_PROCESSES,
  WEEKDAY_LABELS,
  buildMonthCalendar,
  formatScheduleRange,
  monthTitle,
  nextScheduleStatus,
  normalizeScheduleStatus,
  scheduleStatusLabel,
  type ScheduleFormValues,
  type SiteSchedule,
} from '@/domain/schedules';
import { GLASS } from '@/theme/spatial';

/* ───────────────────────── 월간 달력 ───────────────────────── */

export function MonthCalendar({
  month,
  todayYmd,
  selectedYmd,
  dayCounts,
  onChangeMonth,
  onSelectDate,
  testIDPrefix = 'schedule-cal',
}: {
  month: string;
  todayYmd: string;
  selectedYmd: string;
  /** 날짜(ymd) → 그 날 걸친 일정 수 (달력 칸 점/배지) */
  dayCounts: Record<string, number>;
  onChangeMonth: (delta: number) => void;
  onSelectDate: (ymd: string) => void;
  testIDPrefix?: string;
}) {
  const cal = useMemo(() => buildMonthCalendar(month, todayYmd), [month, todayYmd]);
  return (
    <GlassCard style={styles.calCard}>
      <View style={styles.calHead}>
        <PressableScale
          onPress={() => onChangeMonth(-1)}
          haptic="selection"
          hitSlop={6}
          pressedScale={0.9}
          style={styles.calNav}
          accessibilityRole="button"
          accessibilityLabel="이전 달">
          <Ionicons name="chevron-back" size={22} color={GLASS.text} />
        </PressableScale>
        <Text style={styles.calTitle} accessibilityRole="header">
          {monthTitle(month)}
        </Text>
        <PressableScale
          onPress={() => onChangeMonth(1)}
          haptic="selection"
          hitSlop={6}
          pressedScale={0.9}
          style={styles.calNav}
          accessibilityRole="button"
          accessibilityLabel="다음 달">
          <Ionicons name="chevron-forward" size={22} color={GLASS.text} />
        </PressableScale>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAY_LABELS.map((w, i) => (
          <Text
            key={w}
            style={[
              styles.weekdayText,
              i === 0 && { color: 'rgba(255,138,122,0.85)' },
              i === 6 && { color: 'rgba(125,190,255,0.85)' },
            ]}>
            {w}
          </Text>
        ))}
      </View>

      {cal.weeks.map((week, wi) => (
        <View key={`w-${wi}`} style={styles.weekRow}>
          {week.map((cell) => {
            const count = Number(dayCounts[cell.ymd]) || 0;
            const selected = cell.ymd === selectedYmd;
            return (
              <View key={cell.ymd} style={styles.daySlot}>
                <PressableScale
                  onPress={() => onSelectDate(cell.ymd)}
                  haptic="selection"
                  pressedScale={0.9}
                  style={styles.dayPress}
                  testID={`${testIDPrefix}-${cell.ymd}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${cell.day}일${count > 0 ? `, 일정 ${count}개` : ''}${cell.isToday ? ', 오늘' : ''}`}>
                  <View
                    style={[
                      styles.dayCell,
                      cell.isToday && !selected && styles.dayCellToday,
                      selected && styles.dayCellSelected,
                    ]}>
                    <Text
                      style={[
                        styles.dayNum,
                        !cell.inMonth && styles.dayNumDim,
                        cell.isToday && !selected && styles.dayNumToday,
                        selected && styles.dayNumSelected,
                      ]}>
                      {cell.day}
                    </Text>
                    {count > 0 ? (
                      count <= 3 ? (
                        <View style={styles.dotRow}>
                          {Array.from({ length: count }).map((_, i) => (
                            <View key={i} style={[styles.dot, selected && styles.dotSelected]} />
                          ))}
                        </View>
                      ) : (
                        <View style={[styles.countPill, selected && styles.countPillSelected]}>
                          <Text style={[styles.countPillText, selected && { color: GLASS.onLime }]}>{count}</Text>
                        </View>
                      )
                    ) : (
                      <View style={styles.dotRow} />
                    )}
                  </View>
                </PressableScale>
              </View>
            );
          })}
        </View>
      ))}

      <View style={styles.calLegend}>
        <View style={styles.legendDot} />
        <Text style={styles.legendText}>일정이 있는 날 · 날짜를 누르면 그날 일정이 아래에 보여요</Text>
      </View>
    </GlassCard>
  );
}

/* ───────────────────────── 공정 21종 선택 칩 ───────────────────────── */

export function ProcessChipGrid({
  value,
  onChange,
  allowClear = true,
}: {
  value: string | null;
  onChange: (code: string | null) => void;
  allowClear?: boolean;
}) {
  return (
    <View style={styles.procGrid}>
      {SCHEDULE_PROCESSES.map((name) => {
        const on = value === name;
        return (
          <PressableScale
            key={name}
            onPress={() => onChange(allowClear && on ? null : name)}
            haptic="selection"
            pressedScale={0.94}
            style={[styles.procChip, on && styles.procChipOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${name} 공정${on ? ' 선택됨' : ''}`}>
            <Text style={[styles.procChipText, on && styles.procChipTextOn]} numberOfLines={1}>
              {name}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/* ───────────────────────── 상태 뱃지 · 일정 카드 ───────────────────────── */

export function ScheduleStatusPill({ status }: { status: unknown }) {
  const s = normalizeScheduleStatus(status);
  const tone = s === 'done' ? styles.pillDone : s === 'doing' ? styles.pillDoing : styles.pillTodo;
  const text = s === 'done' ? styles.pillTextDone : s === 'doing' ? styles.pillTextDoing : styles.pillTextTodo;
  return (
    <View style={[styles.pill, tone]}>
      <Text style={[styles.pillText, text]} numberOfLines={1}>
        {scheduleStatusLabel(s)}
      </Text>
    </View>
  );
}

export function ScheduleCard({
  schedule,
  canEdit,
  canToggle,
  busy,
  onToggleStatus,
  onEdit,
  onDelete,
  siteName,
  onOpenSite,
}: {
  schedule: SiteSchedule;
  /** 관리자만 편집 · 삭제 */
  canEdit: boolean;
  /** 관리자 · 작업자만 상태 변경 (발주자는 보기만) */
  canToggle: boolean;
  busy?: boolean;
  onToggleStatus?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** 내 달력에서만 — 현장 이름 배지 */
  siteName?: string;
  onOpenSite?: () => void;
}) {
  const status = normalizeScheduleStatus(schedule.status);
  const next = nextScheduleStatus(status);
  const done = status === 'done';
  return (
    <View style={[styles.schCard, done && styles.schCardDone]}>
      <PressableScale
        onPress={() => {
          if (canToggle) onToggleStatus?.();
          else if (onOpenSite) onOpenSite();
        }}
        disabled={busy || (!canToggle && !onOpenSite)}
        haptic="light"
        pressedScale={0.985}
        style={styles.schPress}
        accessibilityRole="button"
        accessibilityLabel={`${schedule.title}, ${scheduleStatusLabel(status)}${canToggle ? ', 눌러서 상태 바꾸기' : ''}`}>
        <View style={styles.schTop}>
          {schedule.process_code ? (
            <View style={styles.procTag}>
              <Text style={styles.procTagText}>{schedule.process_code}</Text>
            </View>
          ) : null}
          {siteName ? (
            <View style={styles.siteTag}>
              <Ionicons name="business-outline" size={12} color={GLASS.lime} />
              <Text style={styles.siteTagText} numberOfLines={1}>
                {siteName}
              </Text>
            </View>
          ) : null}
          <ScheduleStatusPill status={status} />
          <View style={{ flex: 1 }} />
          <Text style={styles.schDate} numberOfLines={1}>
            {formatScheduleRange(schedule)}
          </Text>
        </View>

        <Text style={[styles.schTitle, done && styles.schTitleDone]} numberOfLines={2}>
          {schedule.title}
        </Text>

        {schedule.assignee_name ? (
          <Text style={styles.schMeta} numberOfLines={1}>
            담당 · {schedule.assignee_name}
          </Text>
        ) : null}
        {schedule.memo ? (
          <Text style={styles.schMemo} numberOfLines={4}>
            {schedule.memo}
          </Text>
        ) : null}

        {canToggle ? (
          <Text style={styles.schHint}>탭해서 상태 바꾸기 → {scheduleStatusLabel(next)}</Text>
        ) : onOpenSite ? (
          <Text style={styles.schHint}>탭하면 현장 일정으로 이동</Text>
        ) : null}
      </PressableScale>

      {canEdit ? (
        <View style={styles.schActions}>
          <PressableScale
            onPress={onEdit}
            haptic="light"
            hitSlop={4}
            pressedScale={0.9}
            style={styles.schActionBtn}
            accessibilityRole="button"
            accessibilityLabel={`${schedule.title} 일정 편집`}>
            <Ionicons name="create-outline" size={19} color={GLASS.lime} />
          </PressableScale>
          <PressableScale
            onPress={onDelete}
            haptic="light"
            hitSlop={4}
            pressedScale={0.9}
            style={styles.schActionBtn}
            accessibilityRole="button"
            accessibilityLabel={`${schedule.title} 일정 삭제`}>
            <Ionicons name="trash-outline" size={19} color={GLASS.danger} />
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

/* ───────────────────────── 일정 입력칸 ───────────────────────── */

export function ScheduleFormFields({
  values,
  onChange,
  error,
}: {
  values: ScheduleFormValues;
  onChange: (patch: Partial<ScheduleFormValues>) => void;
  error: string | null;
}) {
  return (
    <View style={{ gap: 14 }}>
      <SiteField label="제목" required>
        <SiteTextInput
          value={values.title}
          onChangeText={(t) => onChange({ title: t })}
          placeholder="예: 욕실 타일 시작"
          maxLength={60}
          accessibilityLabel="일정 제목"
        />
      </SiteField>

      <SiteField label="공정 21종 (하나 고르기 · 비워도 돼요)">
        <ProcessChipGrid value={values.processCode} onChange={(code) => onChange({ processCode: code })} />
      </SiteField>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <SiteField label="날짜" required>
            <SiteTextInput
              value={values.workDate}
              onChangeText={(t) => onChange({ workDate: t })}
              placeholder="2026-12-29"
              maxLength={10}
              accessibilityLabel="일정 날짜"
            />
          </SiteField>
        </View>
        <View style={{ flex: 1 }}>
          <SiteField label="종료일 (선택)">
            <SiteTextInput
              value={values.endDate}
              onChangeText={(t) => onChange({ endDate: t })}
              placeholder="2026-12-30"
              maxLength={10}
              accessibilityLabel="일정 종료일"
            />
          </SiteField>
        </View>
      </View>
      <SiteFormHint>
        날짜는 2026-12-29 또는 12.29 처럼 적어도 돼요. 공정만 고르고 제목을 비우면 공정 이름이 제목이 돼요.
      </SiteFormHint>

      <SiteField label="담당자 (선택)">
        <SiteTextInput
          value={values.assigneeName}
          onChangeText={(t) => onChange({ assigneeName: t })}
          placeholder="예: 김목수"
          maxLength={30}
          accessibilityLabel="일정 담당자"
        />
      </SiteField>

      <SiteField label="메모 (선택)">
        <SiteTextInput
          value={values.memo}
          onChangeText={(t) => onChange({ memo: t })}
          placeholder="예: 현관 보양 먼저, 엘리베이터 사용 9시 전"
          maxLength={500}
          multiline
          style={styles.memoInput}
          accessibilityLabel="일정 메모"
        />
      </SiteField>

      <SiteFormError text={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  calCard: {
    marginBottom: 12,
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 10,
  },
  calHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  calNav: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  calTitle: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: GLASS.text,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  weekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12.5,
    lineHeight: 20,
    fontWeight: '800',
    color: GLASS.text4,
    paddingVertical: 4,
  },
  daySlot: {
    flex: 1,
    paddingVertical: 2,
    paddingHorizontal: 1,
  },
  dayPress: {
    alignItems: 'stretch',
  },
  dayCell: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    gap: 3,
  },
  dayCellToday: {
    borderWidth: 1.5,
    borderColor: GLASS.lime,
    backgroundColor: 'rgba(200,255,62,0.06)',
  },
  dayCellSelected: {
    backgroundColor: GLASS.lime,
  },
  dayNum: {
    fontSize: 15.5,
    lineHeight: 19,
    fontWeight: '700',
    color: GLASS.text,
  },
  dayNumDim: {
    color: 'rgba(255,255,255,0.24)',
    fontWeight: '600',
  },
  dayNumToday: {
    color: GLASS.lime,
    fontWeight: '900',
  },
  dayNumSelected: {
    color: GLASS.onLime,
    fontWeight: '900',
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    height: 6,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: GLASS.lime,
  },
  dotSelected: {
    backgroundColor: GLASS.onLime,
  },
  countPill: {
    height: 13,
    minWidth: 16,
    paddingHorizontal: 3,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
  },
  countPillSelected: {
    backgroundColor: GLASS.onLime,
  },
  countPillText: {
    fontSize: 9.5,
    lineHeight: 12,
    fontWeight: '900',
    color: GLASS.lime,
  },
  calLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  legendDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: GLASS.lime,
  },
  legendText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: GLASS.text4,
    flex: 1,
  },

  procGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  procChip: {
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  procChipOn: {
    backgroundColor: GLASS.lime,
    borderColor: GLASS.lime,
  },
  procChipText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: GLASS.text2,
  },
  procChipTextOn: {
    color: GLASS.onLime,
    fontWeight: '800',
  },

  pill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  pillTodo: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderColor: 'transparent',
  },
  pillDoing: {
    backgroundColor: 'rgba(255,209,102,0.15)',
    borderColor: 'rgba(255,209,102,0.32)',
  },
  pillDone: {
    backgroundColor: GLASS.limeDim,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  pillText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '800',
  },
  pillTextTodo: { color: GLASS.text3 },
  pillTextDoing: { color: '#FFD166' },
  pillTextDone: { color: GLASS.lime },

  schCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: 8,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    overflow: 'hidden',
  },
  schCardDone: {
    opacity: 0.78,
  },
  schPress: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  schTop: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  procTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  procTagText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '800',
    color: GLASS.text2,
  },
  siteTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: GLASS.limeDim,
    maxWidth: 150,
  },
  siteTagText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '800',
    color: GLASS.lime,
  },
  schDate: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: GLASS.text3,
  },
  schTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
    marginTop: 7,
  },
  schTitleDone: {
    textDecorationLine: 'line-through',
    color: GLASS.text3,
  },
  schMeta: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: GLASS.text3,
    marginTop: 4,
  },
  schMemo: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: GLASS.text2,
    marginTop: 4,
  },
  schHint: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    color: GLASS.text4,
    marginTop: 7,
  },
  schActions: {
    justifyContent: 'center',
    gap: 6,
    paddingRight: 9,
    paddingLeft: 2,
  },
  schActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },

  memoInput: {
    minHeight: 84,
    paddingTop: 12,
    paddingBottom: 12,
    textAlignVertical: 'top',
  },
});
