import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { FilterChip, PrimaryButton } from './Buttons';
import { RadiusSlider } from './RadiusSlider';
import { PressableScale } from './PressableScale';
import { DATE_FILTERS, DONG_LIST, RADII } from '@/data/seed';
import { formatRadiusLabel, haversineKm } from '@/domain/format';
import type { DateFilter, Dong } from '@/domain/types';
import { getDong, useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** GPS 위치를 기다리는 최대 시간 — 넘으면 잠실 기본값으로 떨어진다 */
const GPS_TIMEOUT_MS = 10_000;
/** 위치를 못 받았을 때 쓰는 기본 좌표 (잠실) */
const DEFAULT_LAT = 37.5133;
const DEFAULT_LNG = 127.1;

/** 내 동네 · 반경 · 날짜 변경 시트 */
export function LocationSheet({ visible, onClose }: Props) {
  const { state, setDong, setRadius, setDateFilter, notify } = useApp();
  const [keyword, setKeyword] = useState('');
  const dong = getDong(state);

  const dongList = useMemo(() => {
    const q = keyword.trim();
    const list = q ? DONG_LIST.filter((d) => d.name.includes(q) || d.fullName.includes(q)) : DONG_LIST;
    return list;
  }, [keyword]);

  const gpsPick = async () => {
    const applyAt = (lat: number, lng: number, fromGps: boolean, message?: string) => {
      const nearest = [...DONG_LIST].sort(
        (a, b) => haversineKm(lat, lng, a.lat, a.lng) - haversineKm(lat, lng, b.lat, b.lng),
      )[0] as Dong;
      setDong(nearest.id);
      setKeyword('');
      notify(
        message ??
          (fromGps
            ? `GPS 기준 ${nearest.fullName}으로 내 위치를 잡았어요`
            : `위치를 못 받아 잠실 기준으로 잡았어요`),
      );
    };

    notify('현재 위치를 확인하고 있어요…');

    // 웹(아이폰 홈 화면 앱)은 브라우저 위치 API 를 그대로 쓴다
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => applyAt(pos.coords.latitude, pos.coords.longitude, true),
          () => applyAt(DEFAULT_LAT, DEFAULT_LNG, false),
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
        );
      } else {
        applyAt(DEFAULT_LAT, DEFAULT_LNG, false);
      }
      return;
    }

    // 네이티브 앱 — expo-location 으로 진짜 GPS 위치를 받는다
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        applyAt(DEFAULT_LAT, DEFAULT_LNG, false, '위치 권한이 없어요 · 위치를 못 받아 잠실 기준으로 잡았어요');
        return;
      }
      const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), GPS_TIMEOUT_MS));
      const pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        timeout,
      ]);
      if (!pos) {
        applyAt(DEFAULT_LAT, DEFAULT_LNG, false);
        return;
      }
      applyAt(pos.coords.latitude, pos.coords.longitude, true);
    } catch {
      applyAt(DEFAULT_LAT, DEFAULT_LNG, false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="내 위치 · 반경 · 날짜"
      subtitle="내 위치를 기준으로 반경 안의 현장 공고를 보여 드려요."
      footer={<PrimaryButton label={`${dong.name} · ${formatRadiusLabel(state.radiusKm)} 로 보기`} onPress={onClose} />}>
      {/* 반경 */}
      <View style={styles.radiusHead}>
        <Text style={styles.section}>활동 반경</Text>
        <Text style={styles.radiusValue}>{state.radiusKm >= 300 ? '전국' : `${state.radiusKm}km`}</Text>
      </View>
      <RadiusSlider value={state.radiusKm} min={1} max={300} onChange={setRadius} />
      <View style={styles.radiusHintRow}>
        <Text style={styles.radiusHint}>1km</Text>
        <Text style={[styles.radiusHint, { marginLeft: 'auto' }]}>전국 (300km)</Text>
      </View>
      <View style={styles.chipRow}>
        {RADII.map((km) => (
          <FilterChip
            key={km}
            label={km >= 300 ? '전국' : `${km}km`}
            active={state.radiusKm === km}
            onPress={() => setRadius(km)}
          />
        ))}
      </View>

      {/* 날짜 */}
      <Text style={[styles.section, { marginTop: sp.lg }]}>날짜</Text>
      <View style={styles.chipRow}>
        {DATE_FILTERS.map((f: DateFilter) => (
          <FilterChip key={f} label={f} active={state.dateFilter === f} onPress={() => setDateFilter(f)} />
        ))}
      </View>

      {/* 동네 */}
      <Text style={[styles.section, { marginTop: sp.lg }]}>위치</Text>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={18} color={colors.ink3} />
        <TextInput
          value={keyword}
          onChangeText={setKeyword}
          placeholder="지역 이름 검색 (예: 잠실동)"
          placeholderTextColor={colors.ink4}
          style={styles.searchInput}
          returnKeyType="search"
        />
        {keyword ? (
          <PressableScale onPress={() => setKeyword('')} hitSlop={8} accessibilityLabel="검색어 지우기">
            <Ionicons name="close-circle" size={18} color={colors.ink3} />
          </PressableScale>
        ) : null}
      </View>

      <PressableScale onPress={gpsPick} style={styles.gpsBtn} accessibilityRole="button" accessibilityLabel="현재 위치로 찾기">
        <Ionicons name="locate-outline" size={18} color={colors.limeInk} />
        <Text style={styles.gpsText}>현재 위치로 찾기</Text>
        <Text style={styles.gpsHint}>내 위치 사용</Text>
      </PressableScale>

      <View style={styles.dongList}>
        {dongList.map((d) => {
          const on = d.id === state.dongId;
          return (
            <PressableScale
              key={d.id}
              onPress={() => setDong(d.id)}
              style={[styles.dongRow, on && styles.dongRowOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.dongName, on && { color: colors.ink }]}>{d.name}</Text>
                <Text style={styles.dongFull}>{d.fullName}</Text>
              </View>
              {on ? <Ionicons name="checkmark-circle" size={22} color={colors.limeInk} /> : null}
            </PressableScale>
          );
        })}
        {dongList.length === 0 ? <Text style={styles.emptyText}>검색된 지역이 없어요.</Text> : null}
      </View>
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  radiusHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  radiusValue: {
    ...type.bodyBold,
    color: colors.limeInk,
    fontSize: 16,
  },
  radiusHintRow: {
    flexDirection: 'row',
    marginTop: -6,
    marginBottom: 8,
  },
  radiusHint: {
    ...type.small,
    color: colors.ink4,
  },
  section: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15,
    marginBottom: -2,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  searchInput: {
    flex: 1,
    ...type.body,
    color: colors.ink,
    paddingVertical: 10,
    fontSize: 15,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  gpsText: {
    ...type.chip,
    color: colors.limeInk,
    fontSize: 14.5,
  },
  gpsHint: {
    ...type.small,
    color: colors.ink3,
    marginLeft: 'auto',
  },
  dongList: {
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  dongRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    gap: 8,
  },
  dongRowOn: {
    backgroundColor: colors.surface2,
  },
  dongName: {
    ...type.bodyBold,
    fontSize: 16,
    color: colors.ink2,
  },
  dongFull: {
    ...type.small,
    color: colors.ink4,
    marginTop: 1,
  },
  emptyText: {
    ...type.sub,
    padding: 16,
    textAlign: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
}));
