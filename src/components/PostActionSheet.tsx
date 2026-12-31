import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, GhostButton, PrimaryButton } from './Buttons';
import type { ReportTargetType } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

export type ReportTarget = {
  /** 신고 글/공고/채팅방/댓글/구직글 식별자 */
  id: string;
  /** 신고 대상 작성자 이름 */
  author: string;
  /** 차단·신고 대상의 계정 id (서버 회원 차단 /api/blocks 에 쓴다 · 글·공고·채팅방에서 채운다) */
  userId?: string;
  /** 'community' | 'job' | 'seeker' | 'comment' | 'chat' | 'user' | 'etc' — 서버 reports.target_type 값 */
  targetType: ReportTargetType;
  /** 시트에 보여 줄 한 줄 설명 (예: 글 제목) */
  label?: string;
};

const REASONS = ['욕설·비방', '허위 정보', '부적절한 사진', '스팸·광고', '기타'] as const;

/**
 * 게시글·공고·채팅방에서 바로 하는 신고 · 차단 시트.
 * 앱스토어 심사(1.2 UGC)가 요구하는 '맥락 안에서의 신고·차단'을 담당한다.
 */
export function PostActionSheet({
  target,
  onClose,
}: {
  target: ReportTarget | null;
  onClose: () => void;
}) {
  const { submitReport, blockUser, notify } = useApp();
  const [reason, setReason] = useState<(typeof REASONS)[number]>('욕설·비방');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    setDetail('');
    setReason('욕설·비방');
    onClose();
  };

  const handleReport = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      const text = detail.trim();
      await submitReport({
        reason,
        detail: text.length >= 2 ? text : `${reason} · ${target.label ? `${target.label} (${target.author})` : target.author}`,
        targetType: target.targetType,
        targetId: target.id,
      });
      notify('신고를 접수했어요. 운영진이 확인 후 처리할게요.');
      close();
    } catch (err) {
      notify(err instanceof Error ? err.message : '신고를 접수하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  const handleBlock = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      // live 는 서버 차단(user_blocks) → 서버가 글·공고·채팅에서 서로의 내용을 가린다
      await blockUser({ name: target.author, reason: `${target.targetType}에서 차단`, userId: target.userId });
      close();
    } catch (err) {
      notify(err instanceof Error ? err.message : '차단하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={!!target}
      onClose={close}
      title="이 글 어떻게 할까요?"
      subtitle={
        target
          ? `${target.author}님의 ${
              target.targetType === 'comment' ? '댓글' : target.targetType === 'seeker' ? '구직글' : '글'
            } · ${target.label ?? '신고 대상'}`
          : undefined
      }
      footer={
        <View style={styles.footer}>
          <GhostButton label="취소" onPress={close} style={{ flex: 1 }} />
          <PrimaryButton
            label={busy ? '접수 중…' : '신고 접수'}
            icon="megaphone-outline"
            disabled={busy}
            onPress={() => void handleReport()}
            style={{ flex: 1.4 }}
          />
        </View>
      }>
      <Text style={styles.fieldLabel}>신고 사유</Text>
      <View style={styles.chipWrap}>
        {REASONS.map((r) => (
          <FilterChip key={r} label={r} active={reason === r} onPress={() => setReason(r)} compact />
        ))}
      </View>
      <Text style={styles.fieldLabel}>어떤 점이 문제인가요? (선택)</Text>
      <TextInput
        value={detail}
        onChangeText={setDetail}
        placeholder="예: 현장에서 문제가 될 만한 말을 하고 있어요."
        placeholderTextColor={colors.ink4}
        style={styles.input}
        multiline
        maxLength={500}
        textAlignVertical="top"
      />
      <Text style={styles.note}>
        신고는 운영진이 확인한 뒤 처리해요. 이 사람의 글과 채팅이 더 이상 보이지 않게 하려면 아래 차단을 눌러 주세요.
      </Text>
      <GhostButton
        label={`${target?.author ?? '이 사람'} 차단하기`}
        icon="ban-outline"
        disabled={busy}
        onPress={() => void handleBlock()}
        style={{ marginTop: sp.sm }}
      />
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  footer: { flexDirection: 'row', gap: sp.sm },
  fieldLabel: { ...type.chip, color: colors.ink2, marginTop: sp.md, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: sp.xs },
  input: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: sp.md,
    paddingVertical: sp.sm,
    ...type.body,
    color: colors.ink,
    minHeight: 84,
  },
  note: { ...type.small, color: colors.ink3, marginTop: sp.md, lineHeight: 18 },
}));
