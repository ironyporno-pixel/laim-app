import React, { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Camera } from 'expo-camera';
import { ActivityIndicator, Alert, Linking, Platform, Share, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { formatScanShareBytes, formatScanShareProgress, scanShareLabelFor } from '@/domain/scanShare';
import { walkOnDevice3dWithinShareLimit } from '@/domain/walkScan';
import { isQuickLookAvailable, presentQuickLook } from '../../modules/laim-walk';
import { ScanShareClientError, uploadScanShare } from '@/utils/scanShareApi';
import { colors, radius } from '@/theme/tokens';

/**
 * OnDevice3dResultCard — 온디바이스 3D(빌드 28 · M3) 결과 카드 (빌드 30: 「3D로 보기」 추가)
 *
 *  · [3D로 보기] → 앱 안 3D 뷰어(SceneKit · OnDevice3DViewerModal) — AR 없이 손가락으로 돌리고·확대·이동한다.
 *    (같은 화면에서 [저장] 을 누르면 기기 저장 목록 + 체크한 현장 노트에 붙는다 · 빌드 30)
 *  · [AR로 보기] → 기존 M1 presentQuickLook(url) — 앱 안 AR Quick Look 에서 실제 바닥에 1:1 로 선다.
 *    (카메라 권한이 없으면 설정 안내 · 실패는 공유 시트/파일 앱 폴백 안내)
 *  · [링크 공유] → 기존 M1 uploadScanShare(url) — /api/scans/shares 토큰 업로드(60MB 상한) → https://laim.co.kr/s/<token>
 *    받는 사람은 로그인 없이 아이폰 사파리에서 AR로 본다.
 *  · 결과 USDZ 는 기기 안에만 있다(서버 업로드 0 · 과금 0 — 링크 공유를 누를 때만 올린다).
 */
export function OnDevice3dResultCard({
  usdz,
  summary,
  name,
  onRetake,
  onOpen3d,
  saved,
}: {
  /** 결과 USDZ file:// 주소 */
  usdz: string;
  /** '3.2만 삼각형 · 질감 86% · 12.4MB · 12.3초' */
  summary?: string;
  /** 공유 링크 라벨에 쓸 이름 (없으면 '3D 라이다 스캔') */
  name?: string;
  onRetake?: () => void;
  /** [3D로 보기] — 앱 안 3D 뷰어 모달을 연다 (빌드 30). 없으면 AR로 보기로 대신한다 */
  onOpen3d?: () => void;
  /** 이 3D 를 이미 저장했는지 — 저장됨 안내 줄 */
  saved?: boolean;
}) {
  const [sharing, setSharing] = useState(false);
  const [shareText, setShareText] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedError, setCopiedError] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  const shareFile = useCallback(async () => {
    try {
      await Share.share({ url: usdz, title: name || '3D 라이다 스캔' });
    } catch {
      /* 공유 시트 닫힘 */
    }
  }, [usdz, name]);

  const alertDenied = useCallback(() => {
    Alert.alert('카메라 권한이 필요해요', 'AR로 보려면 라임 앱의 카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.', [
      { text: '닫기', style: 'cancel' },
      { text: '공유 시트로 내보내기', onPress: () => void shareFile() },
      { text: '설정 열기', onPress: () => void Linking.openSettings().catch(() => {}) },
    ]);
  }, [shareFile]);

  const openQuickLook = useCallback(async () => {
    if (!usdz) {
      Alert.alert('3D 파일이 없어요', '온디바이스 3D 파일(USDZ)을 찾지 못했어요. 다시 만들어 주세요.');
      return;
    }
    if (Platform.OS !== 'ios' || !isQuickLookAvailable()) {
      Alert.alert('AR로 보기', 'AR로 보기는 새 빌드(25+)에서 열려요. 공유 시트로 3D 파일을 내보낸 뒤 파일 앱에서 길게 눌러 열 수 있어요.', [
        { text: '닫기', style: 'cancel' },
        { text: '공유 시트로 내보내기', onPress: () => void shareFile() },
      ]);
      return;
    }
    try {
      const perm = await Camera.getCameraPermissionsAsync();
      if (!perm.granted) {
        if (perm.canAskAgain) {
          const asked = await Camera.requestCameraPermissionsAsync();
          if (!asked.granted) {
            alertDenied();
            return;
          }
        } else {
          alertDenied();
          return;
        }
      }
    } catch {
      /* 권한 확인을 못 하면 Quick Look 이 자체 안내를 띄운다 */
    }
    const res = await presentQuickLook(usdz);
    if (res.ok) return;
    if (res.reason === 'camera_denied') {
      alertDenied();
      return;
    }
    if (res.reason === 'file_missing' || res.reason === 'bad_url' || res.reason === 'not_usdz') {
      Alert.alert('AR로 열 수 없어요', '이 3D 파일(USDZ)을 찾지 못했어요. 다시 만들어 주세요.');
      return;
    }
    Alert.alert('AR로 보지 못했어요', '공유 시트로 3D 파일을 내보낸 뒤 파일 앱에서 길게 눌러 AR로 열어 볼 수 있어요.', [
      { text: '닫기', style: 'cancel' },
      { text: '공유 시트로 내보내기', onPress: () => void shareFile() },
    ]);
  }, [usdz, shareFile]);

  const createLink = useCallback(async () => {
    if (sharing) return;
    setShareError(null);
    setCopiedError(null);
    setSharing(true);
    setShareText('공유 링크 준비 중…');
    try {
      const out = await uploadScanShare(usdz, scanShareLabelFor(name || '3D 라이다 스캔'), {
        onProgress: (done, total) => setShareText(formatScanShareProgress(done, total)),
      });
      if (!walkOnDevice3dWithinShareLimit(out.bytes)) {
        setShareText('');
      } else {
        setShareText('');
      }
      setLink(out.url);
      setCopied(false);
    } catch (err) {
      setShareText('');
      if (err instanceof ScanShareClientError) setShareError(err.message);
      else setShareError('공유 링크를 만들지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      setSharing(false);
    }
  }, [sharing, usdz, name]);

  const copyLink = useCallback(async () => {
    if (!link) return;
    try {
      await Clipboard.setStringAsync(link);
      setCopied(true);
      setCopiedError(null);
    } catch {
      setCopiedError('링크를 복사하지 못했어요. 길게 눌러 복사해 주세요.');
    }
  }, [link]);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="checkmark-circle" size={20} color={colors.lime} />
        <Text style={styles.title}>3D가 완성됐어요</Text>
        <View style={styles.chip}>
          <Text style={styles.chipText}>폰 안에서 만듦 · 요금 0원</Text>
        </View>
      </View>
      {summary ? (
        <Text style={styles.sub} numberOfLines={2}>
          {summary}
        </Text>
      ) : null}

      <PressableScale
        onPress={onOpen3d ?? openQuickLook}
        style={styles.primary}
        haptic="medium"
        accessibilityRole="button"
        accessibilityLabel="3D로 보기">
        <Ionicons name="cube" size={19} color={colors.onLime} />
        <Text style={styles.primaryText}>3D로 보기</Text>
      </PressableScale>

      <PressableScale
        onPress={openQuickLook}
        style={styles.ghost}
        haptic="light"
        accessibilityRole="button"
        accessibilityLabel="AR로 보기 (바닥에 세우기)">
        <Ionicons name="phone-portrait-outline" size={16} color="#FFFFFF" />
        <Text style={styles.ghostText}>AR로 보기 (바닥에 세우기)</Text>
      </PressableScale>

      {saved ? (
        <Text style={styles.savedNote}>저장됨 · 「3D 라이다」 아래 「저장된 3D」에서 다시 볼 수 있어요</Text>
      ) : null}

      {link ? (
        <View style={styles.linkBox}>
          <Text style={styles.linkLabel}>현장 밖에서 보기 — 이 링크를 받은 사람은 로그인 없이 아이폰 사파리에서 AR로 봐요</Text>
          <Text style={styles.linkUrl} selectable numberOfLines={2}>
            {link}
          </Text>
          <View style={styles.linkRow}>
            <PressableScale onPress={copyLink} style={styles.linkBtn} haptic="light">
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={15} color={colors.onLime} />
              <Text style={styles.linkBtnText}>{copied ? '복사됨' : '링크 복사'}</Text>
            </PressableScale>
            <PressableScale onPress={() => void Share.share({ message: link }).catch(() => {})} style={styles.linkBtn} haptic="light">
              <Ionicons name="share-outline" size={15} color={colors.onLime} />
              <Text style={styles.linkBtnText}>보내기</Text>
            </PressableScale>
          </View>
          {copiedError ? <Text style={styles.error}>{copiedError}</Text> : null}
        </View>
      ) : (
        <PressableScale
          onPress={createLink}
          style={[styles.ghost, sharing && styles.btnOff]}
          haptic="light"
          disabled={sharing}
          accessibilityRole="button"
          accessibilityLabel="링크 공유 (현장 밖에서 보기)">
          {sharing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="link-outline" size={16} color="#fff" />
          )}
          <Text style={styles.ghostText}>{sharing ? shareText || '공유 링크 만드는 중…' : '링크 공유 (현장 밖에서 보기)'}</Text>
        </PressableScale>
      )}
      {shareError ? <Text style={styles.error}>{shareError}</Text> : null}

      <View style={styles.footRow}>
        <PressableScale onPress={() => void shareFile()} style={styles.smallBtn} haptic="light">
          <Ionicons name="share-outline" size={14} color="rgba(255,255,255,0.8)" />
          <Text style={styles.smallBtnText}>파일로 내보내기</Text>
        </PressableScale>
        {onRetake ? (
          <PressableScale onPress={onRetake} style={styles.smallBtn} haptic="light">
            <Ionicons name="camera-outline" size={14} color="rgba(255,255,255,0.8)" />
            <Text style={styles.smallBtnText}>다시 찍기</Text>
          </PressableScale>
        ) : null}
      </View>
      <Text style={styles.note}>
        이 3D 파일은 폰 안에만 있어요 — 「링크 공유」를 누를 때만 라임 서버(토큰 링크 · 최대 {formatScanShareBytes(60 * 1024 * 1024)})로 올라가요.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    backgroundColor: 'rgba(20,22,18,0.94)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.35)',
    padding: 14,
    gap: 10,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: '#FFFFFF', flexShrink: 1 },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(200,255,62,0.14)',
  },
  chipText: { fontSize: 11, fontWeight: '800', color: colors.lime },
  sub: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: 'rgba(255,255,255,0.72)' },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
  },
  primaryText: { fontSize: 17, fontWeight: '800', color: colors.onLime },
  savedNote: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.lime, textAlign: 'center' },
  ghost: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 46,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    paddingHorizontal: 10,
  },
  ghostText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF', flexShrink: 1 },
  btnOff: { opacity: 0.6 },
  linkBox: {
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.07)',
    padding: 10,
    gap: 6,
  },
  linkLabel: { fontSize: 11.5, lineHeight: 16, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  linkUrl: { fontSize: 14, lineHeight: 19, fontWeight: '800', color: colors.lime },
  linkRow: { flexDirection: 'row', gap: 8 },
  linkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
  },
  linkBtnText: { fontSize: 13, fontWeight: '800', color: colors.onLime },
  error: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: '#FF8A8A' },
  footRow: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  smallBtnText: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  note: { fontSize: 11, lineHeight: 15, fontWeight: '500', color: 'rgba(255,255,255,0.45)' },
});
