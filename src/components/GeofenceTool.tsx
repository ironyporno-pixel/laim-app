import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Linking, Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { ApiClientError, apiListSites, getStoredToken } from '@/api/client';
import { ActionBtn, EmptyBox, NoticeBox, SectionHead, ToolCard, WarnBox } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  DEFAULT_RADIUS_M,
  MAX_ACTIVE_GEOFENCES,
  RADIUS_OPTIONS,
  countActiveGeofenceSites,
  formatKstTime,
  formatStayDuration,
  isOngoingCheckin,
  isValidLatLng,
  kstDateKey,
  setGeofenceEnabled,
  stayDurationMs,
  todayCheckinRecords,
  updateGeofenceSite,
  upsertGeofenceSite,
  type CheckinRecord,
  type GeoPoint,
  type GeofenceSiteConfig,
  type GeofenceState,
  type GeofenceTriggerKind,
} from '@/domain/geofence';
import { siteStatusLabel, type SiteSummary } from '@/domain/sites';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import {
  getCurrentPoint,
  getGeofencePermissionLevel,
  getGeofenceSupport,
  loadGeofenceState,
  requestGeofenceBackgroundPermission,
  requestGeofenceForegroundPermission,
  runGeofenceEvent,
  saveGeofenceState,
  syncGeofenceRegistration,
  type GeofencePermissionLevel,
} from '@/utils/geofenceTask';

/**
 * 32번 「현장 출퇴근 지오펜스 자동 알림」 — 도구 화면 (/tool/geofence)
 *
 *  · 전체 ON/OFF 토글 + 위치 권한 상태(미허용 / 앱 사용 중 / 항상 허용) + 단계별 권한 요청 · 설정 열기
 *  · 「내 현장」(GET /api/sites) 목록과 연동 — 현장별 ON/OFF · 반경(50/100/200/300m) · 위치가 없는 현장은 「현재 위치로 지정」
 *  · 오늘 출퇴근 기록(진입 시각 · 이탈 시각 · 체류 시간) + 모의 테스트(도착/퇴근 알림 — 실제 현장에 가지 않아도 흐름 확인)
 *  · iOS 지오펜스 20개 한도 → 켜 둔 현장 중 최대 15곳만 등록 · 배터리 절약(저전력 하드웨어 지오펜싱) 안내
 *
 *  저장은 전부 기기 로컬(AsyncStorage `laim:geofence:v1`). 서버 동기화는 하지 않는다.
 *  웹·시뮬레이터·빌드 30 이하에서는 안내 문구로 안전하게 넘어가고, 모의 테스트로 기록 흐름만 확인한다.
 */

type SiteLoad = 'loading' | 'ok' | 'login' | 'error';

type SiteRow = {
  siteId: string;
  title: string;
  address: string;
  statusLabel: string;
  config: GeofenceSiteConfig | null;
};

type Preview = { title: string; body: string; notified: boolean };

const OPENED_AT = Date.now();

function permissionLabel(level: GeofencePermissionLevel | 'loading'): string {
  switch (level) {
    case 'always':
      return '항상 허용';
    case 'when_in_use':
      return '앱 사용 중만 허용';
    case 'none':
      return '미허용';
    case 'loading':
      return '확인 중…';
    default:
      return '지원 안 됨';
  }
}

function coordText(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export function GeofenceTool() {
  useThemeVersion();
  const support = useMemo(() => getGeofenceSupport(), []);

  const [state, setState] = useState<GeofenceState | null>(null);
  const [perm, setPerm] = useState<GeofencePermissionLevel | 'loading'>('loading');
  const [sites, setSites] = useState<SiteSummary[]>([]);
  const [siteLoad, setSiteLoad] = useState<SiteLoad>('loading');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [busySite, setBusySite] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [nowMs, setNowMs] = useState<number>(OPENED_AT);

  /* ── 저장된 상태 · 권한 불러오기 ── */
  useEffect(() => {
    let alive = true;
    (async () => {
      const loaded = await loadGeofenceState();
      if (!alive) return;
      setState(loaded);
      if (support.supported) {
        const level = await getGeofencePermissionLevel();
        if (alive) setPerm(level);
      } else {
        setPerm('unavailable');
      }
    })();
    return () => {
      alive = false;
    };
  }, [support.supported]);

  /* ── 「내 현장」 목록 (서버 · 로그인 필요) ── */
  const loadSites = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setSites([]);
      setSiteLoad('login');
      return;
    }
    setSiteLoad('loading');
    try {
      const res = await apiListSites(token);
      setSites(Array.isArray(res.sites) ? res.sites : []);
      setSiteLoad('ok');
      setSiteError(null);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setSiteLoad('login');
      } else {
        setSiteLoad('error');
        setSiteError(err instanceof Error ? err.message : '내 현장을 불러오지 못했어요.');
      }
    }
  }, []);

  useEffect(() => {
    void loadSites();
  }, [loadSites]);

  /* ── 체류 중 기록의 시간이 흐르도록 30초마다 다시 그린다 ── */
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const rows: SiteRow[] = useMemo(() => {
    const cfgById = new Map((state?.sites ?? []).map((c) => [c.siteId, c]));
    const out: SiteRow[] = [];
    const seen = new Set<string>();
    for (const s of sites) {
      seen.add(s.id);
      out.push({
        siteId: s.id,
        title: s.title,
        address: s.address ?? '',
        statusLabel: siteStatusLabel(s.status),
        config: cfgById.get(s.id) ?? null,
      });
    }
    for (const c of state?.sites ?? []) {
      if (seen.has(c.siteId)) continue;
      out.push({
        siteId: c.siteId,
        title: c.title,
        address: c.address ?? '',
        statusLabel: '진행 중',
        config: c,
      });
    }
    return out;
  }, [sites, state?.sites]);

  const activeCount = state ? countActiveGeofenceSites(state) : 0;
  const today = useMemo(() => (state ? todayCheckinRecords(state, nowMs) : []), [state, nowMs]);

  const testTarget = useMemo(() => {
    return (
      rows.find((r) => r.config && r.config.enabled && isValidLatLng(r.config.latitude, r.config.longitude)) ??
      rows.find((r) => r.config && isValidLatLng(r.config.latitude, r.config.longitude)) ??
      null
    );
  }, [rows]);

  /** 상태를 저장하고, (네이티브 지원 시) 지오펜스 감시를 다시 등록한다 */
  const applyState = useCallback(
    async (next: GeofenceState, origin?: GeoPoint | null) => {
      setNowMs(Date.now());
      setState(next);
      await saveGeofenceState(next);
      if (!support.supported) return;
      const res = await syncGeofenceRegistration(next, origin);
      if (res.ok) {
        setSyncNote(res.active.length > 0 ? `${res.active.length}곳 현장을 감시 중이에요.` : null);
      } else if (res.reason === 'permission') {
        setSyncNote('백그라운드 위치를 「항상 허용」으로 바꾸면 감시가 시작돼요.');
      } else if (res.reason !== 'unsupported') {
        setSyncNote('감시 등록에 실패했어요. 위치 권한과 설정을 확인해 주세요.');
      }
    },
    [support.supported],
  );

  const onToggleGlobal = (value: boolean) => {
    tapHaptic();
    if (!state) return;
    setMsg(null);
    if (value && !support.supported) setSyncNote(null);
    void applyState(setGeofenceEnabled(state, value));
  };

  const onToggleSite = (row: SiteRow, value: boolean) => {
    tapHaptic();
    if (!state) return;
    if (!row.config) {
      setMsg(`'${row.title}'에 위치가 없어요. 먼저 「현재 위치로 지정」을 눌러 주세요.`);
      return;
    }
    setMsg(null);
    void applyState(updateGeofenceSite(state, row.siteId, { enabled: value, title: row.title, address: row.address || undefined }));
  };

  const onPickRadius = (row: SiteRow, radiusM: number) => {
    tapHaptic();
    if (!state || !row.config) return;
    void applyState(updateGeofenceSite(state, row.siteId, { radiusM }));
  };

  const onLocate = async (row: SiteRow) => {
    if (!state || busySite) return;
    tapHaptic();
    setBusySite(row.siteId);
    setMsg('현재 위치를 확인하고 있어요…');
    const pt = await getCurrentPoint();
    if (!pt) {
      setBusySite(null);
      setMsg(
        Platform.OS === 'web'
          ? '브라우저 위치 권한을 허용해야 현재 위치를 받을 수 있어요. 아이폰 앱에서는 GPS로 바로 잡아요.'
          : '현재 위치를 받지 못했어요. 위치 권한을 확인하고 다시 시도해 주세요.',
      );
      return;
    }
    const existing = state.sites.find((s) => s.siteId === row.siteId);
    const radiusM = existing?.radiusM ?? DEFAULT_RADIUS_M;
    const next = upsertGeofenceSite(state, {
      siteId: row.siteId,
      title: row.title,
      address: row.address || undefined,
      latitude: pt.latitude,
      longitude: pt.longitude,
      radiusM,
      enabled: existing ? existing.enabled : true,
      locatedAt: Date.now(),
      lastActiveAt: existing?.lastActiveAt ?? null,
    });
    await applyState(next, pt);
    setBusySite(null);
    setMsg(`'${row.title}' 위치를 지정했어요 · 반경 ${radiusM}m`);
  };

  const onMock = async (kind: GeofenceTriggerKind) => {
    if (!testTarget) return;
    tapHaptic();
    const out = await runGeofenceEvent(testTarget.siteId, kind, Date.now(), { force: true });
    if (out.fired) {
      setNowMs(Date.now());
      setState(out.state);
      setPreview(out.notification ? { ...out.notification, notified: out.notified } : null);
      setMsg(kind === 'enter' ? '도착 기록을 남겼어요. (모의 테스트)' : '퇴근 기록을 남겼어요. (모의 테스트)');
    } else {
      setMsg('현장 위치를 먼저 지정해 주세요.');
    }
  };

  const onRequestForeground = async () => {
    tapHaptic();
    setPerm('loading');
    const level = await requestGeofenceForegroundPermission();
    setPerm(level);
    if (level === 'none') setMsg('위치 권한이 허용되지 않았어요. 아이폰 설정에서 라임 위치를 허용해 주세요.');
    else if (state) await applyState(state);
  };

  const onRequestBackground = async () => {
    tapHaptic();
    setPerm('loading');
    const level = await requestGeofenceBackgroundPermission();
    setPerm(level);
    if (level === 'always') {
      setMsg('「항상 허용」으로 바뀌었어요.');
      if (state) await applyState(state);
    } else {
      setMsg('아직 「앱 사용 중만」이에요. 아이폰 설정 > 라임 > 위치에서 「항상」을 골라 주세요.');
    }
  };

  const openSettings = () => {
    tapHaptic();
    Linking.openSettings().catch(() => {
      setMsg('설정 화면을 열지 못했어요. 아이폰 설정 > 라임 > 위치에서 바꿔 주세요.');
    });
  };

  const loaded = state !== null;
  const globalOn = !!state?.enabled;
  const fgGranted = perm === 'when_in_use' || perm === 'always';
  const bgGranted = perm === 'always';

  return (
    <>
      {/* ── 전체 ON/OFF ── */}
      <ToolCard>
        <View style={styles.heroRow}>
          <View style={styles.flexShrink}>
            <Text style={styles.heroTitle}>현장 출퇴근 자동 알림</Text>
            <Text style={styles.heroSub}>
              등록한 현장 반경(기본 100m) 안으로 들어오면 도착, 나가면 퇴근을 알려 드려요.
            </Text>
          </View>
          <Switch
            value={globalOn}
            onValueChange={onToggleGlobal}
            disabled={!loaded}
            trackColor={{ false: colors.surface3, true: colors.lime }}
            thumbColor={globalOn ? colors.onLime : '#FFFFFF'}
            ios_backgroundColor={colors.surface3}
            accessibilityLabel="출퇴근 자동 알림"
            accessibilityState={{ checked: globalOn }}
          />
        </View>
        <View style={styles.heroStateRow}>
          <View style={[styles.stateDot, globalOn && styles.stateDotOn]} />
          <Text style={styles.heroState}>{globalOn ? '켜짐' : '꺼짐'}</Text>
          <Text style={styles.heroCount}>
            켠 현장 {activeCount}곳 · 최대 {MAX_ACTIVE_GEOFENCES}곳 감시
          </Text>
        </View>
      </ToolCard>

      {msg ? <NoticeBox text={msg} /> : null}
      {syncNote ? <NoticeBox icon="navigate-circle-outline" text={syncNote} /> : null}
      {!support.supported && support.reason ? <NoticeBox text={support.reason} /> : null}
      {support.supported && support.simulator && support.reason ? <WarnBox text={support.reason} /> : null}

      {/* ── 위치 권한 ── */}
      <ToolCard>
        <SectionHead title="위치 권한" right={permissionLabel(perm)} />
        {support.supported ? (
          <>
            {perm === 'always' ? (
              <NoticeBox icon="shield-checkmark-outline" text="항상 허용 — 앱을 닫아 둬도 현장 반경 진입·이탈을 지켜봐요." />
            ) : perm === 'when_in_use' ? (
              <WarnBox text="지금은 앱을 쓰는 동안만 위치를 볼 수 있어요. 백그라운드 알림을 받으려면 「항상 허용」이 필요해요." />
            ) : perm === 'none' ? (
              <WarnBox text="위치 권한이 없어요. 아래 1단계부터 차례로 허용해 주세요." />
            ) : null}
            {!fgGranted ? (
              <ActionBtn
                label="1. 앱 사용 중 위치 허용"
                icon="location-outline"
                kind="primary"
                onPress={() => void onRequestForeground()}
                disabled={perm === 'loading'}
              />
            ) : null}
            {fgGranted && !bgGranted ? (
              <ActionBtn
                label="2. 백그라운드 위치 「항상 허용」 요청"
                icon="navigate-circle-outline"
                kind="primary"
                onPress={() => void onRequestBackground()}
              />
            ) : null}
            <ActionBtn
              label={Platform.OS === 'ios' ? '아이폰 설정에서 위치 권한 바꾸기' : '기기 설정에서 위치 권한 바꾸기'}
              icon="settings-outline"
              kind="ghost"
              onPress={openSettings}
            />
            <Text style={styles.hintText}>
              아이폰은 위치를 「항상 허용」으로 바꿔야 앱을 닫은 뒤에도 도착·퇴근 알림이 떠요. 설정 &gt; 라임 &gt; 위치 &gt; 항상.
            </Text>
          </>
        ) : (
          <Text style={styles.hintText}>
            백그라운드 위치 권한은 아이폰 실기기 앱(빌드 31 이상)에서 켤 수 있어요. 아래 「내 현장」과 출퇴근 기록·모의 테스트는 지금도
            그대로 쓸 수 있어요.
          </Text>
        )}
      </ToolCard>

      {/* ── 내 현장 ── */}
      <ToolCard>
        <SectionHead title="내 현장" right={rows.length > 0 ? `${activeCount}/${rows.length}곳 켜짐` : undefined} />

        {siteLoad === 'login' ? (
          <NoticeBox text="내 현장 목록을 불러오려면 로그인이 필요해요. 로그인 전에는 아래 모의 테스트와 기록만 확인할 수 있어요." />
        ) : null}
        {siteLoad === 'error' ? (
          <>
            <WarnBox text={siteError ?? '내 현장을 불러오지 못했어요.'} />
            <ActionBtn label="다시 불러오기" icon="refresh-outline" kind="ghost" onPress={() => void loadSites()} />
          </>
        ) : null}
        {siteLoad === 'loading' && rows.length === 0 ? <Text style={styles.hintText}>내 현장을 불러오는 중…</Text> : null}

        {siteLoad !== 'loading' && rows.length === 0 ? (
          <EmptyBox
            icon="business-outline"
            text="등록된 내 현장이 없어요. 현장 노트에서 현장을 먼저 만들면 여기에 나타나요."
          />
        ) : null}

        {rows.map((row) => {
          const cfg = row.config;
          const hasPoint = !!cfg && isValidLatLng(cfg.latitude, cfg.longitude);
          return (
            <View key={row.siteId} style={styles.siteCard}>
              <View style={styles.siteHead}>
                <View style={styles.flexShrink}>
                  <Text style={styles.siteTitle} numberOfLines={1}>
                    {row.title}
                  </Text>
                  <Text style={styles.siteAddr} numberOfLines={1}>
                    {row.statusLabel} · {row.address || '주소 없음'}
                  </Text>
                </View>
                <Switch
                  value={!!cfg?.enabled}
                  onValueChange={(v) => onToggleSite(row, v)}
                  disabled={!hasPoint}
                  trackColor={{ false: colors.surface3, true: colors.lime }}
                  thumbColor={cfg?.enabled ? colors.onLime : '#FFFFFF'}
                  ios_backgroundColor={colors.surface3}
                  accessibilityLabel={`${row.title} 현장 알림`}
                  accessibilityState={{ checked: !!cfg?.enabled, disabled: !hasPoint }}
                />
              </View>

              {hasPoint && cfg ? (
                <>
                  <Text style={styles.siteMeta}>
                    {cfg.enabled ? '감시 중' : '꺼짐'} · 위치 {coordText(cfg.latitude, cfg.longitude)} · 반경 {cfg.radiusM}m
                  </Text>
                  <View style={styles.radiusRow}>
                    {RADIUS_OPTIONS.map((m) => {
                      const on = cfg.radiusM === m;
                      return (
                        <PressableScale
                          key={m}
                          onPress={() => onPickRadius(row, m)}
                          style={[styles.radiusChip, on && styles.radiusChipOn]}
                          haptic="light"
                          accessibilityRole="button"
                          accessibilityLabel={`${row.title} 반경 ${m}m`}
                          accessibilityState={{ selected: on }}>
                          <Text style={[styles.radiusChipText, on && styles.radiusChipTextOn]}>{m}m</Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                  <ActionBtn
                    label={busySite === row.siteId ? '위치 확인 중…' : '현재 위치로 다시 지정'}
                    icon="locate-outline"
                    kind="ghost"
                    onPress={() => void onLocate(row)}
                    disabled={busySite !== null}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.siteMeta}>
                    위치 미지정 — 현장에 도착했을 때 「현재 위치로 지정」을 누르면 그 자리가 현장 위치가 돼요.
                  </Text>
                  <ActionBtn
                    label={busySite === row.siteId ? '위치 확인 중…' : '현재 위치로 지정'}
                    icon="locate-outline"
                    kind="soft"
                    onPress={() => void onLocate(row)}
                    disabled={busySite !== null}
                  />
                </>
              )}
            </View>
          );
        })}
      </ToolCard>

      {/* ── 20개 한도 · 배터리 ── */}
      <ToolCard>
        <SectionHead title="한도와 배터리" right={`최대 ${MAX_ACTIVE_GEOFENCES}곳`} />
        <View style={styles.infoRow}>
          <Ionicons name="layers-outline" size={19} color={colors.limeInk} />
          <Text style={styles.infoText}>
            아이폰은 앱마다 지오펜스를 20곳까지만 등록해요. 라임은 여유분을 두고 켠 현장 중 최대 {MAX_ACTIVE_GEOFENCES}곳만
            감시해요 — 최근에 간 현장, 지금 위치에서 가까운 현장부터 등록돼요.
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="battery-charging-outline" size={19} color={colors.limeInk} />
          <Text style={styles.infoText}>
            지오펜싱은 GPS를 계속 켜 두지 않고 휴대폰의 저전력 위치 하드웨어가 경계를 지켜봐요. 배터리를 거의 쓰지 않아요.
          </Text>
        </View>
      </ToolCard>

      {/* ── 오늘 출퇴근 기록 ── */}
      <ToolCard>
        <SectionHead title="오늘 출퇴근 기록" right={`${kstDateKey(nowMs).slice(5).replace('-', '.')} · ${today.length}건`} />
        {today.length === 0 ? (
          <EmptyBox icon="time-outline" text="아직 오늘 출퇴근 기록이 없어요. 현장에 도착하거나 아래 모의 테스트를 눌러 보세요." />
        ) : (
          <View style={styles.logList}>
            {today.map((r, i) => (
              <CheckinRow key={r.id} record={r} now={nowMs} last={i === today.length - 1} />
            ))}
          </View>
        )}
      </ToolCard>

      {/* ── 모의 테스트 ── */}
      <ToolCard>
        <SectionHead title="모의 테스트" right={testTarget ? testTarget.title : undefined} />
        <Text style={styles.hintText}>
          실제 현장에 가지 않아도 알림 문구와 기록 흐름을 확인해요. 모의 테스트는 10분 쿨다운을 건너뛰고, 켜 둔 현장이 아니어도
          기록을 남겨요.
        </Text>
        {preview ? (
          <View style={styles.previewCard}>
            <View style={styles.previewHead}>
              <Ionicons name="notifications" size={17} color={colors.limeInk} />
              <Text style={styles.previewLabel}>알림 미리보기</Text>
              <Text style={styles.previewWhere} numberOfLines={1}>
                {preview.notified ? '로컬 알림으로 보냈어요' : Platform.OS === 'web' ? '웹 미리보기 · 아이폰 앱에서 실제 알림' : '알림 권한을 허용하면 실제로 떠요'}
              </Text>
            </View>
            <Text style={styles.previewTitle}>{preview.title}</Text>
            <Text style={styles.previewBody}>{preview.body}</Text>
          </View>
        ) : null}
        <View style={styles.mockRow}>
          <ActionBtn
            label="도착 알림 테스트"
            icon="enter-outline"
            kind="primary"
            onPress={() => void onMock('enter')}
            disabled={!testTarget}
            style={styles.mockBtn}
          />
          <ActionBtn
            label="퇴근 알림 테스트"
            icon="exit-outline"
            kind="soft"
            onPress={() => void onMock('exit')}
            disabled={!testTarget}
            style={styles.mockBtn}
          />
        </View>
        {!testTarget ? (
          <Text style={styles.hintText}>모의 테스트를 하려면 위 「내 현장」에서 위치를 먼저 지정해 주세요.</Text>
        ) : (
          <Text style={styles.hintText}>대상 현장: {testTarget.title}</Text>
        )}
      </ToolCard>
    </>
  );
}

function CheckinRow({ record, now, last }: { record: CheckinRecord; now: number; last: boolean }) {
  useThemeVersion();
  const stay = stayDurationMs(record, now);
  const ongoing = isOngoingCheckin(record);
  return (
    <View style={[styles.logRow, !last && styles.logRowBorder]}>
      <View style={styles.flexShrink}>
        <Text style={styles.logSite} numberOfLines={1}>
          {record.siteTitle}
        </Text>
        <Text style={styles.logTimes}>
          {record.enterAt !== null ? `진입 ${formatKstTime(record.enterAt)}` : '진입 기록 없음'}
          {'  ·  '}
          {record.exitAt !== null ? `이탈 ${formatKstTime(record.exitAt)}` : '체류 중'}
        </Text>
      </View>
      {stay !== null ? (
        <Text style={styles.logStay}>{ongoing ? `${formatStayDuration(stay)}째` : formatStayDuration(stay)}</Text>
      ) : (
        <Text style={styles.logStayNone}>이탈만</Text>
      )}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    flexShrink: { flex: 1, minWidth: 0 },
    heroRow: { flexDirection: 'row', alignItems: 'center', gap: sp.md },
    heroTitle: { fontSize: 19, lineHeight: 26, fontWeight: '800', color: colors.ink },
    heroSub: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.ink3, marginTop: 3 },
    heroStateRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    stateDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.ink4 },
    stateDotOn: { backgroundColor: colors.lime },
    heroState: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: colors.ink },
    heroCount: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: colors.ink3, marginLeft: 'auto' },

    hintText: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: colors.ink3 },

    siteCard: {
      backgroundColor: colors.inset,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.md,
      gap: sp.sm,
    },
    siteHead: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    siteTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
    siteAddr: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3, marginTop: 1 },
    siteMeta: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
    radiusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: sp.sm },
    radiusChip: {
      minHeight: 40,
      paddingHorizontal: 16,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radiusChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    radiusChipText: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    radiusChipTextOn: { color: colors.onLime },

    infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    infoText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.ink2 },

    logList: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: sp.md,
    },
    logRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, paddingVertical: sp.md },
    logRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    logSite: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink },
    logTimes: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2, marginTop: 2 },
    logStay: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: colors.limeInk },
    logStayNone: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink3 },

    previewCard: {
      backgroundColor: colors.surface2,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.limeLine,
      padding: sp.md,
      gap: 5,
    },
    previewHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    previewLabel: { fontSize: 13, lineHeight: 18, fontWeight: '800', color: colors.limeInk },
    previewWhere: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.ink3, textAlign: 'right' },
    previewTitle: { fontSize: 16.5, lineHeight: 23, fontWeight: '800', color: colors.ink },
    previewBody: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: colors.ink2 },

    mockRow: { flexDirection: 'row', gap: sp.sm },
    mockBtn: { flex: 1, paddingHorizontal: 8 },
  }),
);
