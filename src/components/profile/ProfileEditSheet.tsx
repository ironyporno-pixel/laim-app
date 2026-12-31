import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import {
  apiAddPortfolioItem,
  apiDeletePortfolioItem,
  apiGetPublicProfile,
  apiUpdatePortfolioItem,
  apiUpdateProfilePage,
  getStoredToken,
} from '@/api/client';
import {
  defaultHeadline,
  portfolioCaption,
  variantSpec,
  type ProfileVariant,
} from '@/domain/profileVariant';
import type { PublicPortfolioItem, PublicProfileResponse, SelfProjectSummary } from '@/domain/publicProfile';
import { PROCESSES } from '@/data/seed';
import { useApp } from '@/store/AppStore';
import { GLASS } from '@/theme/spatial';
import { pickImages } from '@/utils/photoPicker';

/**
 * 내 프로필 꾸미기 — 다크 유리 바텀 시트 (2026-12-31)
 *
 *  · 커버 사진 (갤러리에서 고르기 · 기본 배경으로 되돌리기)
 *  · 한 줄 소개
 *  · 시공 분야 (최대 8개 칩 — 작업자 · 업체)
 *  · 셀프 공사 기록 4칸 — 계획 · 기간 · 예산 · 참여 작업자 (셀프 소비자)
 *  · 포트폴리오 사진 추가 · 설명 달기 · 지우기 (최대 24장)
 *
 *  저장하면 PATCH /api/me/profile-page + 바뀐 설명 PATCH /api/me/portfolio/:id → onRefresh() 로 화면을 다시 읽는다.
 */
export function ProfileEditSheet({
  visible,
  onClose,
  data,
  variant,
  onRefresh,
}: {
  visible: boolean;
  onClose: () => void;
  data: PublicProfileResponse;
  variant: ProfileVariant;
  onRefresh: () => Promise<void> | void;
}) {
  const { notify } = useApp();
  const spec = variantSpec(variant);
  const profile = data.profile;

  const [coverUrl, setCoverUrl] = useState<string | null>(data.coverUrl);
  const [headline, setHeadline] = useState(data.headline);
  const [specialties, setSpecialties] = useState<string[]>(data.specialties);
  const [selfProject, setSelfProject] = useState<SelfProjectSummary>(data.selfProject);
  const [items, setItems] = useState<PublicPortfolioItem[]>(data.portfolioItems);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  /** 시트를 열 때마다 서버의 최신 값으로 맞춘다 */
  useEffect(() => {
    if (!visible) return;
    setCoverUrl(data.coverUrl);
    setHeadline(data.headline);
    setSpecialties(data.specialties);
    setSelfProject(data.selfProject);
    setItems(data.portfolioItems);
    setCaptions({});
    setConfirmId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /** 포트폴리오 전체(최대 24장)를 다시 읽는다 */
  const reloadItems = useCallback(async (): Promise<PublicPortfolioItem[]> => {
    const token = getStoredToken();
    if (!token) return items;
    try {
      const res = await apiGetPublicProfile('me', token, { portfolioOffset: 0, portfolioLimit: 24 });
      const list = res.portfolioItems ?? [];
      setItems(list);
      return list;
    } catch {
      return items;
    }
  }, [items]);

  // 열릴 때 첫 페이지만 넘어온 목록(12장)을 전체로 채운다
  useEffect(() => {
    if (visible && data.counts.portfolio > items.length) void reloadItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const toggleSpecialty = (p: string) => {
    setSpecialties((prev) => {
      if (prev.includes(p)) return prev.filter((x) => x !== p);
      if (prev.length >= 8) {
        notify('시공 분야는 최대 8개까지 고를 수 있어요.');
        return prev;
      }
      return [...prev, p];
    });
  };

  const pickCover = async () => {
    const urls = await pickImages(1);
    if (urls[0]) setCoverUrl(urls[0]);
  };

  const addPhoto = async () => {
    const token = getStoredToken();
    if (!token || adding) return;
    if (items.length >= 24) {
      notify('포트폴리오는 최대 24장까지 올릴 수 있어요.');
      return;
    }
    setAdding(true);
    try {
      const urls = await pickImages(1);
      const url = urls[0];
      if (!url) return;
      await apiAddPortfolioItem(token, { imageUrl: url });
      await reloadItems();
      await onRefresh();
      notify('사진을 추가했어요');
    } catch (err) {
      notify(err instanceof Error ? err.message : '사진을 추가하지 못했어요.');
    } finally {
      setAdding(false);
    }
  };

  const pressDelete = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    const token = getStoredToken();
    if (!token) return;
    setConfirmId(null);
    setBusyId(id);
    try {
      await apiDeletePortfolioItem(token, id);
      setItems((prev) => prev.filter((x) => x.id !== id));
      setCaptions((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await onRefresh();
      notify('사진을 지웠어요');
    } catch (err) {
      notify(err instanceof Error ? err.message : '사진을 지우지 못했어요.');
    } finally {
      setBusyId(null);
    }
  };

  const save = async () => {
    const token = getStoredToken();
    if (!token || saving) return;
    setSaving(true);
    try {
      await apiUpdateProfilePage(token, {
        coverUrl,
        headline: headline.trim(),
        specialties: variant === 'self' ? data.specialties : specialties,
        selfProject: variant === 'self' ? selfProject : undefined,
      });
      // 바뀐 설명만 골라 저장
      for (const it of items) {
        const next = captions[it.id];
        if (next !== undefined && next.trim() !== it.caption) {
          await apiUpdatePortfolioItem(token, it.id, { caption: next.trim() });
        }
      }
      await onRefresh();
      notify('프로필을 저장했어요');
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const placeholderHeadline = useMemo(() => defaultHeadline(profile, variant), [profile, variant]);

  const footer = (
    <View style={styles.footer}>
      <GhostButton label="닫기" onPress={onClose} style={{ flex: 1 }} disabled={saving} />
      <PrimaryButton
        label={saving ? '저장 중…' : '저장'}
        icon="checkmark"
        onPress={() => void save()}
        style={{ flex: 1.5 }}
        disabled={saving}
      />
    </View>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} title="프로필 꾸미기" subtitle="내 페이지에 보여 줄 사진과 이야기를 정해요" footer={footer}>
      {/* 커버 사진 */}
      <Text style={styles.label}>커버 사진</Text>
      <View style={styles.coverPreview}>
        {coverUrl ? (
          <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
        ) : (
          <LinearGradient colors={spec.coverGradient} style={StyleSheet.absoluteFill}>
            <View style={styles.coverDefaultHint}>
              <Ionicons name="image-outline" size={20} color={GLASS.text2} />
              <Text style={styles.coverDefaultHintText}>기본 배경</Text>
            </View>
          </LinearGradient>
        )}
      </View>
      <View style={styles.rowBtns}>
        <PressableScale onPress={() => void pickCover()} haptic="selection" style={styles.outlineBtn} accessibilityRole="button" accessibilityLabel="커버 사진 고르기">
          <Ionicons name="images-outline" size={16} color={GLASS.lime} />
          <Text style={styles.outlineBtnText}>{coverUrl ? '사진 바꾸기' : '사진 고르기'}</Text>
        </PressableScale>
        {coverUrl ? (
          <PressableScale onPress={() => setCoverUrl(null)} haptic="selection" style={styles.ghostBtn} accessibilityRole="button" accessibilityLabel="기본 배경으로">
            <Text style={styles.ghostBtnText}>기본 배경으로</Text>
          </PressableScale>
        ) : null}
      </View>

      {/* 한 줄 소개 */}
      <Text style={styles.label}>한 줄 소개</Text>
      <TextInput
        value={headline}
        onChangeText={setHeadline}
        style={styles.input}
        placeholder={placeholderHeadline}
        placeholderTextColor={GLASS.text4}
        maxLength={60}
        accessibilityLabel="한 줄 소개"
      />
      <Text style={styles.hint}>비우면 기본 문구가 보여요 · {headline.trim().length}/60</Text>

      {/* 시공 분야 (작업자 · 업체) */}
      {variant !== 'self' ? (
        <>
          <Text style={styles.label}>시공 분야</Text>
          <Text style={styles.hint}>최대 8개 · 고른 분야가 프로필에 칩으로 보여요</Text>
          <View style={styles.chipWrap}>
            {PROCESSES.filter((p) => p !== '설계' && p !== '디자인').map((p) => {
              const on = specialties.includes(p);
              return (
                <PressableScale
                  key={p}
                  onPress={() => toggleSpecialty(p)}
                  haptic="selection"
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`시공 분야 ${p}`}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{p}</Text>
                </PressableScale>
              );
            })}
          </View>
        </>
      ) : null}

      {/* 셀프 공사 기록 4칸 */}
      {variant === 'self' ? (
        <>
          <Text style={styles.label}>공사 기록</Text>
          <Text style={styles.hint}>계획 · 기간 · 예산 · 참여 작업자를 적어 두면 카드에 2×2로 보여요</Text>
          <View style={styles.tileInputs}>
            {(
              [
                { key: 'plan', label: '계획', ph: '2026.04 시작' },
                { key: 'period', label: '기간', ph: '6주' },
                { key: 'budget', label: '예산', ph: '1,850만원' },
                { key: 'workers', label: '참여 작업자', ph: '4명' },
              ] as const
            ).map((f) => (
              <View key={f.key} style={styles.tileInputBox}>
                <Text style={styles.tileInputLabel}>{f.label}</Text>
                <TextInput
                  value={selfProject[f.key]}
                  onChangeText={(v) => setSelfProject((prev) => ({ ...prev, [f.key]: v }))}
                  style={styles.input}
                  placeholder={f.ph}
                  placeholderTextColor={GLASS.text4}
                  maxLength={30}
                  accessibilityLabel={`공사 기록 ${f.label}`}
                />
              </View>
            ))}
          </View>
        </>
      ) : null}

      {/* 포트폴리오 사진 */}
      <Text style={styles.label}>{variant === 'self' ? spec.portfolioTitle : `${spec.portfolioTitle} 사진`}</Text>
      <Text style={styles.hint}>{`최대 24장 · 지금 ${items.length}장`}</Text>
      {items.length === 0 ? <Text style={styles.emptyItems}>아직 사진이 없어요. 아래에서 첫 사진을 추가해 보세요.</Text> : null}
      <View style={styles.itemList}>
        {items.map((it) => {
          const confirming = confirmId === it.id;
          return (
            <View key={it.id} style={styles.itemRow}>
              <Image source={{ uri: it.imageUrl }} style={styles.itemThumb} contentFit="cover" contentPosition="center" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <TextInput
                  value={captions[it.id] ?? it.caption}
                  onChangeText={(v) => setCaptions((prev) => ({ ...prev, [it.id]: v }))}
                  style={styles.input}
                  placeholder={variant === 'company' ? '시공 설명 (예: 32평 전체 리모델링)' : '설명 (선택)'}
                  placeholderTextColor={GLASS.text4}
                  maxLength={40}
                  accessibilityLabel={`${portfolioCaption(it) || '사진'} 설명`}
                />
              </View>
              {confirming ? (
                <View style={styles.confirmCol}>
                  <PressableScale onPress={() => setConfirmId(null)} haptic="selection" style={styles.ghostBtn} accessibilityRole="button" accessibilityLabel="취소">
                    <Text style={styles.ghostBtnText}>취소</Text>
                  </PressableScale>
                  <PressableScale
                    onPress={() => void pressDelete(it.id)}
                    haptic="medium"
                    disabled={busyId === it.id}
                    style={styles.dangerBtn}
                    accessibilityRole="button"
                    accessibilityLabel="삭제 확인">
                    <Text style={styles.dangerBtnText}>{busyId === it.id ? '…' : '삭제'}</Text>
                  </PressableScale>
                </View>
              ) : (
                <PressableScale
                  onPress={() => void pressDelete(it.id)}
                  haptic="selection"
                  style={styles.trashBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`${portfolioCaption(it) || '사진'} 지우기`}>
                  <Ionicons name="trash-outline" size={17} color={GLASS.text2} />
                </PressableScale>
              )}
            </View>
          );
        })}
      </View>
      <PressableScale
        onPress={() => void addPhoto()}
        haptic="selection"
        disabled={adding}
        style={styles.addBtn}
        accessibilityRole="button"
        accessibilityLabel="사진 추가">
        {adding ? <ActivityIndicator size="small" color={GLASS.lime} /> : <Ionicons name="add" size={18} color={GLASS.lime} />}
        <Text style={styles.addBtnText}>{adding ? '올리는 중…' : '사진 추가'}</Text>
      </PressableScale>
      <View style={{ height: 8 }} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', gap: 10 },
  label: { fontSize: 15.5, lineHeight: 21, fontWeight: '800', color: GLASS.text, marginTop: 18 },
  hint: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: GLASS.text3, marginTop: 4, marginBottom: 8 },
  coverPreview: {
    height: 116,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    marginTop: 8,
  },
  coverDefaultHint: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
  coverDefaultHintText: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: GLASS.text2 },
  rowBtns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.borderActive,
  },
  outlineBtnText: { fontSize: 13.5, lineHeight: 18, fontWeight: '800', color: GLASS.lime },
  ghostBtn: {
    height: 36,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  ghostBtnText: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: GLASS.text2 },

  input: {
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    color: GLASS.text,
    fontSize: 15,
    lineHeight: 20,
  },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 12,
    height: 36,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  chipOn: { backgroundColor: GLASS.lime, borderColor: GLASS.lime },
  chipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: GLASS.text2 },
  chipTextOn: { color: GLASS.onLime },

  tileInputs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tileInputBox: { width: '48.4%', flexGrow: 1, gap: 6 },
  tileInputLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: GLASS.text3 },

  emptyItems: { fontSize: 13.5, lineHeight: 19, color: GLASS.text3, paddingVertical: 6 },
  itemList: { gap: 8 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemThumb: { width: 52, height: 52, borderRadius: 12, backgroundColor: GLASS.inset },
  trashBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  confirmCol: { gap: 4 },
  dangerBtn: {
    height: 24,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: GLASS.dangerDim,
    borderWidth: 1,
    borderColor: GLASS.danger,
  },
  dangerBtnText: { fontSize: 11.5, lineHeight: 15, fontWeight: '800', color: GLASS.danger },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 46,
    marginTop: 10,
    borderRadius: 14,
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: GLASS.borderActive,
    borderStyle: 'dashed',
  },
  addBtnText: { fontSize: 14, lineHeight: 19, fontWeight: '800', color: GLASS.lime },
});
