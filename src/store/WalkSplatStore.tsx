/**
 * 걸으며 3D 스캔 — 백그라운드 3D 생성 매니저 (WalkSplatProvider, 빌드 23 OTA · 2026-12-27)
 *
 *  [3D로 만들기] 를 누르면 WalkScanModal 은 바로 닫히고, 이 전역 매니저가 화면과 무관하게
 *     3D 서버 자동 켜기(wake) → 준비되면 프레임 업로드(upload) → 복원 상태 폴링(processing) → 완성/실패
 *  을 이어서 돌린다. 모달이 언마운트돼도 작업이 끊기지 않는다.
 *
 *  · 진행 상태는 AsyncStorage(laim:walk:splatJob:v1)에 저장돼 앱을 껐다 켜도 이어서 폴링한다
 *    (iOS 가 앱을 완전히 멈춘 동안에는 폴링도 멈췄다가, 다시 열면 이어서 확인한다)
 *  · 완성되면 결과(jobId·제목·시각·치수)를 저장 목록(laim:walk:splatResults:v1)에 남기고
 *    앱 어디에 있어도 완료 배너([보기]/[닫기])를 띄운다 — 3D 스캔 모달이 열려 있으면 중복으로 띄우지 않는다
 *  · 실패하면 조용히 사라지지 않고 ScanTool 아래쪽 진행 카드에 [다시 시도]를 남긴다
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import {
  SPLAT_WAKE_ETA_MAX_SEC,
  SPLAT_WAKE_ETA_MIN_SEC,
  WALK_GPU_3D_ENABLED,
  WALK_MIN_FRAMES,
  WALK_SPLAT_ADOPT_MAX_AGE_MS,
  WALK_SPLAT_BANNER_MS,
  WALK_SPLAT_NO_FRAMES_TEXT,
  WALK_SPLAT_NOT_FOUND_TEXT,
  WALK_SPLAT_POLL_INTERVAL_MS,
  WALK_SPLAT_UPLOAD_MAX_BYTES,
  WALK_SPLAT_UPLOAD_MAX_IMAGES,
  WALK_SPLAT_UPLOAD_RETRIES,
  WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS,
  WALK_SPLAT_WAKE_POLL_INTERVAL_MS,
  WALK_SPLAT_WAKE_REWAKE_MS,
  WALK_SPLAT_WAKE_SLEEP_GAP_MS,
  createWalkSplatJob,
  excludeWalkSplatWakeSleep,
  findWalkSplatResult,
  planWalkUploadFrames,
  planWalkSplatRetry,
  removeWalkSplatResult,
  splatErrorText,
  upsertWalkSplatResult,
  walkSplatErrorRetryable,
  walkSplatIsActive,
  walkSplatPollOutcome,
  walkSplatRetryKind,
  walkSplatResultFromJob,
  walkSplatResultTitle,
  walkSplatStagedResumable,
  walkSplatWakeOutcome,
  type SplatQuality,
  type SplatServerStatus,
  type ViewerDim,
  type WalkScanSnapshot,
  type WalkSplatJob,
  type WalkSplatResult,
} from '@/domain/walkScan';
import {
  ApiClientError,
  apiAttachSiteSplat,
  getStoredToken,
} from '@/api/client';
import {
  SplatClientError,
  commitChunkedUpload,
  fetchSplatJob,
  fetchSplatServer,
  uploadWalkFrames,
  wakeSplatServer,
} from '@/utils/splatApi';
import {
  attachJobToLastWalkScan,
  clearLastWalkScan,
  inspectWalkFrames,
  loadLastWalkScan,
  loadPendingScanSite,
  loadWalkSplatJob,
  loadWalkSplatResults,
  saveLastWalkScan,
  savePendingScanSite,
  saveWalkSplatJob,
  saveWalkSplatResults,
  walkFramesStillOnDisk,
  type PendingScanSite,
} from '@/utils/walkScanStorage';
import { useApp } from '@/store/AppStore';

export interface WalkSplatViewerTarget {
  jobId: string;
  dims: ViewerDim[];
}

export interface WalkSplatContextValue {
  /** 진행 중이거나 실패한 3D 생성 잡 (없으면 null) */
  job: WalkSplatJob | null;
  /** 완성돼 저장 목록에 남는 3D 스캔 (최신순) */
  results: WalkSplatResult[];
  /** 방금 막 완성된 결과 — 모달이 열려 있어 배너를 못 띄운 동안 모달 안에서 안내한다 */
  recentDone: WalkSplatResult | null;
  /** 앱 어디에 있어도 뜨는 완료 배너 */
  banner: WalkSplatResult | null;
  /** [보기] 로 연 전역 뷰어 */
  viewer: WalkSplatViewerTarget | null;
  hydrated: boolean;
  /** [3D로 만들기] — 백그라운드 잡을 시작한다. 이미 진행 중이면 그 잡을, 프레임이 부족하면 null 을 돌려준다 */
  startJob: (scan: WalkScanSnapshot, quality: SplatQuality, dims?: ViewerDim[]) => WalkSplatJob | null;
  /** 실패한 잡 다시 시도 — 서버가 실패로 끝낸 잡은 남은 프레임으로 새 업로드 세션을 시작하고, 확인 시간 초과는 같은 잡을 이어 폴링 */
  retryJob: () => Promise<void>;
  /** 실패한 잡 카드 닫기 (진행 중인 잡은 닫지 않는다) */
  dismissJob: () => void;
  /** 저장된 3D 결과 삭제 */
  removeResult: (jobId: string) => void;
  /** WalkScanModal 이 열려 있는지 알려 준다 — 열려 있으면 완료 배너 대신 모달 안에서 안내 */
  setWalkModalOpen: (open: boolean) => void;
  openViewer: (jobId: string, dims?: ViewerDim[]) => void;
  openResultViewer: (result: WalkSplatResult) => void;
  closeViewer: () => void;
  dismissBanner: () => void;
  /** 현장 노트: 지금 스캔을 붙일 현장 (현장 상세 '3D 스캔 추가'로 3D 스캔 도구를 열었을 때) — 완성되면 그 현장에 붙인다 */
  scanSite: PendingScanSite | null;
  /** null 이면 다음에 완성되는 스캔을 현장에 붙이지 않는다 (도구 메뉴에서 연 보통 스캔) */
  setScanSite: (site: { siteId: string; siteTitle: string } | null) => void;
  /** ScanTool 이 열려 있을 때 '물량 계산기로' 버튼을 연결한다 (뷰어 안 버튼) */
  setCalcHandler: (fn: (() => void) | null) => void;
  /** 뷰어의 '물량 계산기로' — 뷰어를 닫고 등록된 핸들러를 부른다 */
  goCalcFromViewer: () => void;
  hasCalcHandler: boolean;
}

const WalkSplatContext = createContext<WalkSplatContextValue | null>(null);

export function useWalkSplat(): WalkSplatContextValue {
  const ctx = useContext(WalkSplatContext);
  if (!ctx) throw new Error('useWalkSplat must be used inside <WalkSplatProvider>');
  return ctx;
}

interface WakeMeta {
  jobId: string | null;
  didWake: boolean;
  lastWakeAt: number;
  /** 마지막 waking tick 이 돈 시각 — 앱이 백그라운드에 있던(타이머가 멈춘) 시간을 기동 대기 경과에서 빼는 데 쓴다 */
  lastTickAt: number;
}

export function WalkSplatProvider({ children }: { children: React.ReactNode }) {
  const [job, setJobState] = useState<WalkSplatJob | null>(null);
  const jobRef = useRef<WalkSplatJob | null>(null);
  const [results, setResultsState] = useState<WalkSplatResult[]>([]);
  const resultsRef = useRef<WalkSplatResult[]>([]);
  const [recentDone, setRecentDoneState] = useState<WalkSplatResult | null>(null);
  const recentDoneRef = useRef<WalkSplatResult | null>(null);
  const [banner, setBannerState] = useState<WalkSplatResult | null>(null);
  const bannerRef = useRef<WalkSplatResult | null>(null);
  const [viewer, setViewer] = useState<WalkSplatViewerTarget | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [scanSite, setScanSiteState] = useState<PendingScanSite | null>(null);
  const scanSiteRef = useRef<PendingScanSite | null>(null);
  /** 알림 문구 — AppStore 가 다시 그려져도 콜백을 다시 만들지 않도록 ref 로만 쓴다 */
  const { notify } = useApp();
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const walkModalOpenRef = useRef(false);
  const wakeMetaRef = useRef<WakeMeta>({ jobId: null, didWake: false, lastWakeAt: 0, lastTickAt: 0 });
  const calcHandlerRef = useRef<(() => void) | null>(null);
  const [hasCalcHandler, setHasCalcHandler] = useState(false);

  const applyJob = useCallback((next: WalkSplatJob | null, persist: boolean) => {
    jobRef.current = next;
    setJobState(next);
    if (persist) void saveWalkSplatJob(next);
  }, []);
  const applyResults = useCallback((next: WalkSplatResult[]) => {
    resultsRef.current = next;
    setResultsState(next);
    void saveWalkSplatResults(next);
  }, []);
  const applyBanner = useCallback((next: WalkSplatResult | null) => {
    bannerRef.current = next;
    setBannerState(next);
  }, []);
  const applyRecentDone = useCallback((next: WalkSplatResult | null) => {
    recentDoneRef.current = next;
    setRecentDoneState(next);
  }, []);

  /** 현장 노트 — 스캔을 붙일 현장 기억 (기기에도 저장해 앱을 껐다 켜도 이어 붙인다) */
  const setScanSite = useCallback((site: { siteId: string; siteTitle: string } | null) => {
    const next: PendingScanSite | null = site
      ? { siteId: site.siteId, siteTitle: site.siteTitle || '', setAt: Date.now() }
      : null;
    scanSiteRef.current = next;
    setScanSiteState(next);
    void savePendingScanSite(next);
  }, []);

  /** 완성된 3D 스캔을 기억해 둔 현장에 붙인다 — 실패하면 알리고, 다시 해 볼 수 없을 오류면 기억을 지운다 */
  const attachResultToScanSite = useCallback((jobId: string) => {
    const site = scanSiteRef.current;
    if (!site || !jobId) return;
    void (async () => {
      const token = getStoredToken();
      if (!token) {
        notifyRef.current('현장에 붙이려면 로그인이 필요해요');
        return;
      }
      try {
        await apiAttachSiteSplat(token, site.siteId, jobId);
        scanSiteRef.current = null;
        setScanSiteState(null);
        void savePendingScanSite(null);
        notifyRef.current(`「${site.siteTitle || '현장'}」에 3D 스캔을 붙였어요`);
      } catch (err) {
        const status = err instanceof ApiClientError ? err.status : 0;
        const message = err instanceof ApiClientError ? err.message : '잠시 후 다시 시도해 주세요.';
        if (status >= 400 && status < 500) {
          // 이미 다른 현장에 붙어 있다(409) · 현장이 사라졌다(404) — 다시 해도 안 되는 오류라 기억을 지운다
          scanSiteRef.current = null;
          setScanSiteState(null);
          void savePendingScanSite(null);
        }
        notifyRef.current(`3D 스캔을 현장에 붙이지 못했어요 — ${message}`);
      }
    })();
  }, []);

  const failJob = useCallback(
    (id: string, errorText: string, opts?: { clearJobId?: boolean; errorCode?: string | null }) => {
      const cur = jobRef.current;
      if (!cur || cur.id !== id) return;
      const next: WalkSplatJob = {
        ...cur,
        phase: 'error',
        errorText,
        errorCode: opts?.errorCode ?? null,
        jobId: opts?.clearJobId ? null : cur.jobId,
        // 실패하면 올려 둔 세션은 버린다 — [다시 시도]는 새 업로드 세션으로 시작한다
        stagedUploadId: null,
        stagedAt: null,
      };
      applyJob(next, true);
    },
    [applyJob],
  );

  const completeJob = useCallback(
    (cur: WalkSplatJob, status: Parameters<typeof walkSplatResultFromJob>[1]) => {
      const result = walkSplatResultFromJob(cur, status, Date.now());
      if (!result.jobId) {
        failJob(cur.id, splatErrorText(0, 'splat_invalid_response'));
        return;
      }
      const list = upsertWalkSplatResult(resultsRef.current, result);
      applyResults(list);
      applyJob(null, true);
      applyRecentDone(result);
      if (!walkModalOpenRef.current) applyBanner(result);
      // 현장 상세 '3D 스캔 추가'로 찍은 스캔이면 그 현장에 붙인다
      attachResultToScanSite(result.jobId);
    },
    [applyBanner, applyJob, applyRecentDone, applyResults, attachResultToScanSite, failJob],
  );

  /* ── 앱을 열 때: 저장된 완성 목록 · 진행 중이던 잡 복원 ── */
  useEffect(() => {
    let alive = true;
    (async () => {
      const savedResults = await loadWalkSplatResults();
      if (!alive) return;
      resultsRef.current = savedResults;
      setResultsState(savedResults);

      // 현장 노트 — 스캔을 붙일 현장 기억을 복원한다
      const savedScanSite = await loadPendingScanSite();
      if (!alive) return;
      if (savedScanSite) {
        scanSiteRef.current = savedScanSite;
        setScanSiteState(savedScanSite);
      }

      const savedJob = await loadWalkSplatJob();
      if (!alive) return;
      let restored: WalkSplatJob | null = null;
      let persistRestored = false;
      // 2026-12-30: GPU 3D 주력 끔 (온디바이스 전환) — 예전 GPU 잡은 이어 돌리지 않는다.
      //   저장된 잡·결과 보관록(laim:walk:splatJob:v1 · splatResults:v1)은 지우지 않고 그대로 둔다.
      if (WALK_GPU_3D_ENABLED && savedJob) {
        if (walkSplatIsActive(savedJob.phase)) {
          if (savedJob.phase === 'waking' || savedJob.phase === 'uploading') {
            if (walkSplatStagedResumable(savedJob, Date.now())) {
              // 2026-12-29: 사진을 다 올려 둔 세션(stagedUploadId)이 아직 살아 있다 —
              //   프레임 없이도 서버가 깨면 그 세션으로 commit 만 다시 부를 수 있다.
              restored = {
                ...savedJob,
                phase: 'waking' as const,
                wakeStartedAt: Date.now(),
                serverElapsedSec: null,
                errorText: null,
                errorCode: null,
                uploadAttempt: 0,
                uploadedCount: 0,
                uploadTotalCount: 0,
              };
              persistRestored = true;
            } else {
              let frames = walkFramesStillOnDisk(savedJob.frames);
              if (frames.length < WALK_MIN_FRAMES) {
                const last = await loadLastWalkScan();
                if (!alive) return;
                if (last && last.scan.frames.length >= WALK_MIN_FRAMES) frames = walkFramesStillOnDisk(last.scan.frames);
              }
              if (!alive) return;
              if (frames.length >= WALK_MIN_FRAMES) {
                // 앱을 다시 연 시점부터 기동 대기 시간을 새로 센다 (서버 경과는 서버가 알려 주는 값과 큰 쪽을 쓴다)
                restored = {
                  ...savedJob,
                  frames,
                  frameCount: frames.length,
                  phase: 'waking' as const,
                  wakeStartedAt: Date.now(),
                  serverElapsedSec: null,
                  errorText: null,
                  errorCode: null,
                  uploadAttempt: 0,
                  uploadedCount: 0,
                  uploadTotalCount: 0,
                  // 만료된 스테이징 세션은 버리고 프레임으로 새로 올린다
                  stagedUploadId: null,
                  stagedAt: null,
                };
                persistRestored = true;
              } else if (savedJob.jobId) {
                // 프레임은 사라졌지만 서버 잡은 이미 있으니 그 결과만 이어서 확인한다
                restored = {
                  ...savedJob,
                  phase: 'processing',
                  frames: [],
                  processingStartedAt: Date.now(),
                  errorText: null,
                  errorCode: null,
                  stagedUploadId: null,
                  stagedAt: null,
                };
                persistRestored = true;
              } else {
                restored = {
                  ...savedJob,
                  phase: 'error',
                  frames: [],
                  jobId: null,
                  errorText: WALK_SPLAT_NO_FRAMES_TEXT,
                  errorCode: 'files_missing',
                  stagedUploadId: null,
                  stagedAt: null,
                };
                persistRestored = true;
              }
            }
          } else if (savedJob.jobId) {
            // processing — 앱을 다시 연 시점부터 폴링 시간을 새로 센다
            restored = { ...savedJob, processingStartedAt: Date.now() };
            persistRestored = true;
          } else {
            restored = { ...savedJob, phase: 'error', errorText: savedJob.errorText ?? WALK_SPLAT_NO_FRAMES_TEXT };
            persistRestored = true;
          }
        } else {
          restored = savedJob;
        }
      } else if (WALK_GPU_3D_ENABLED) {
        // 예전 버전(모달 안에서 만들던 방식)에서 남은 '마지막 스캔의 jobId' 를 이어받는다
        const last = await loadLastWalkScan();
        if (!alive) return;
        if (
          last &&
          last.jobId &&
          !findWalkSplatResult(savedResults, last.jobId) &&
          Date.now() - last.savedAt <= WALK_SPLAT_ADOPT_MAX_AGE_MS
        ) {
          restored = {
            id: `ws-adopt-${last.jobId.slice(0, 8)}`,
            phase: 'processing',
            createdAt: last.savedAt,
            wakeStartedAt: null,
            uploadStartedAt: null,
            processingStartedAt: Date.now(),
            quality: last.quality,
            frameCount: last.scan.count,
            frames: [],
            dims: [],
            jobId: last.jobId,
            progress: 0,
            stage: null,
            etaMinSec: SPLAT_WAKE_ETA_MIN_SEC,
            etaMaxSec: SPLAT_WAKE_ETA_MAX_SEC,
            serverElapsedSec: null,
            errorText: null,
            title: walkSplatResultTitle(new Date(last.savedAt)),
          };
          persistRestored = true;
        }
      }
      if (!alive) return;
      if (restored) {
        jobRef.current = restored;
        setJobState(restored);
        if (persistRestored) void saveWalkSplatJob(restored);
      }
      setHydrated(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ── 1) 3D 서버 자동 켜기 (waking) ── */
  useEffect(() => {
    if (!WALK_GPU_3D_ENABLED) return;
    const current = jobRef.current;
    if (!hydrated || !current || current.phase !== 'waking') return;
    const jobId = current.id;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;
    if (wakeMetaRef.current.jobId !== jobId) {
      wakeMetaRef.current = { jobId, didWake: false, lastWakeAt: 0, lastTickAt: 0 };
    }

    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        await tickOnce();
      } finally {
        busy = false;
      }
    };

    const tickOnce = async () => {
      let cur = jobRef.current;
      if (!alive || !cur || cur.id !== jobId || cur.phase !== 'waking') return;
      const meta = wakeMetaRef.current;
      const now = Date.now();
      // 2026-12-28(IMG_5179): 앱이 백그라운드에 있어 타이머가 멈춰 있던 시간은 대기 경과에서 뺀다.
      //   돌아온 첫 tick 이 30초 넘게 벌어졌으면 서버를 다시 깨우게 되는데, 그때 멈추기 전 wakeStartedAt 으로
      //   20분을 경과로 세어 곧바로 '12분 초과' 타임아웃으로 실패하던 문제를 막는다.
      if (meta.lastTickAt > 0) {
        const sleepGap = now - meta.lastTickAt;
        if (sleepGap > WALK_SPLAT_WAKE_SLEEP_GAP_MS) {
          const shifted = excludeWalkSplatWakeSleep(cur, sleepGap);
          if (shifted !== cur) {
            applyJob(shifted, true);
            cur = shifted;
          }
        }
      }
      meta.lastTickAt = now;

      // 2026-12-29(서버 자동 commit): 사진을 다 올려 둔 세션(stagedUploadId)이 있으면 서버를 깨우기 전에 먼저 그 세션으로
      // commit 을 불러 본다.
      //  · 서버(reap cron)가 이미 대신 commit 했으면 GPU 를 다시 켜지 않고 바로 같은 job_id 를 돌려받는다 (duplicate)
      //  · 아직 기동 중이면 503 splat_waking — 그 호출이 서버를 깨운다(ensureAwake). 다음 tick 에 다시 확인
      //  · 다른 commit 이 진행 중이면 409 commit_in_progress — 다음 tick 에 다시 확인
      //  · 스테이징이 만료·정리됐으면 404 upload_not_found — 세션을 버리고 기기 프레임으로 다시 올린다 (uploading)
      if (cur.stagedUploadId) {
        const stagedId = cur.stagedUploadId;
        try {
          const id = await commitChunkedUpload(stagedId, cur.quality);
          if (!alive) return;
          const latest = jobRef.current;
          if (!latest || latest.id !== jobId || latest.phase !== 'waking') return;
          applyJob(
            {
              ...latest,
              phase: 'processing',
              jobId: id,
              processingStartedAt: Date.now(),
              frames: [],
              progress: 0,
              stage: null,
              errorText: null,
              errorCode: null,
              uploadAttempt: 0,
              uploadedCount: 0,
              uploadTotalCount: 0,
              stagedUploadId: null,
              stagedAt: null,
            },
            true,
          );
          void attachJobToLastWalkScan(id);
          return;
        } catch (err) {
          if (!alive) return;
          const latest = jobRef.current;
          if (!latest || latest.id !== jobId || latest.phase !== 'waking') return;
          if (err instanceof SplatClientError && err.code === 'upload_not_found') {
            applyJob(
              {
                ...latest,
                phase: 'uploading',
                uploadStartedAt: Date.now(),
                stagedUploadId: null,
                stagedAt: null,
                uploadAttempt: 0,
                uploadedCount: 0,
                uploadTotalCount: 0,
                errorText: null,
                errorCode: null,
              },
              true,
            );
            return;
          }
          if (
            err instanceof SplatClientError &&
            (err.code === 'splat_power_unavailable' ||
              err.code === 'splat_wake_failed' ||
              err.code === 'splat_not_configured')
          ) {
            failJob(jobId, err.message, { errorCode: err.code });
            return;
          }
          // splat_waking · commit_in_progress · 일시적 네트워크 오류 — 다음 tick 에 다시 확인
          timer = setTimeout(() => void tick(), WALK_SPLAT_WAKE_POLL_INTERVAL_MS);
          return;
        }
      }

      let st: SplatServerStatus | null = null;
      try {
        if (!meta.didWake || now - meta.lastWakeAt > WALK_SPLAT_WAKE_REWAKE_MS) {
          // 처음 한 번, 그리고 꺼진 채로 보이면 30초마다 다시 켜기 요청
          meta.didWake = true;
          meta.lastWakeAt = now;
          st = await wakeSplatServer();
        } else {
          st = await fetchSplatServer();
        }
      } catch (err) {
        if (!alive) return;
        if (
          err instanceof SplatClientError &&
          (err.code === 'splat_power_unavailable' ||
            err.code === 'splat_wake_failed' ||
            err.code === 'splat_not_configured')
        ) {
          failJob(jobId, err.message, { errorCode: err.code });
          return;
        }
        // 일시적 네트워크 오류 — 다음 폴링에서 다시 확인
      }
      if (!alive) return;
      const latest = jobRef.current;
      if (!latest || latest.id !== jobId || latest.phase !== 'waking') return;
      if (st && st.state === 'stopped') meta.lastWakeAt = 0; // wake 가 반영되지 않았다 — 다음 tick 에 다시 wake
      const out = walkSplatWakeOutcome(latest, st, Date.now());
      if (out.action === 'upload') {
        applyJob(
          {
            ...latest,
            phase: 'uploading',
            uploadStartedAt: Date.now(),
            errorText: null,
            errorCode: null,
            uploadAttempt: 0,
            uploadedCount: 0,
            uploadTotalCount: 0,
            etaMinSec: out.etaMinSec,
            etaMaxSec: out.etaMaxSec,
            serverElapsedSec: out.serverElapsedSec,
          },
          true,
        );
        return;
      }
      if (out.action === 'error') {
        failJob(jobId, out.errorText ?? splatErrorText(0, 'splat_wake_failed'));
        return;
      }
      if (
        st &&
        (latest.etaMinSec !== out.etaMinSec ||
          latest.etaMaxSec !== out.etaMaxSec ||
          latest.serverElapsedSec !== out.serverElapsedSec)
      ) {
        applyJob(
          { ...latest, etaMinSec: out.etaMinSec, etaMaxSec: out.etaMaxSec, serverElapsedSec: out.serverElapsedSec },
          false,
        );
      }
      timer = setTimeout(() => void tick(), WALK_SPLAT_WAKE_POLL_INTERVAL_MS);
    };

    const appStateSub = AppState.addEventListener('change', (next) => {
      // 백그라운드에 있던 동안 멈춰 있던 폴링을 돌아오는 즉시 재개한다 (2026-12-29)
      if (next !== 'active') return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void tick();
    });

    void tick();
    return () => {
      alive = false;
      appStateSub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [hydrated, job?.id, job?.phase, applyJob, failJob]);

  /* ── 2) 프레임 업로드 (uploading) ──
   *  IMG_5142(2026-12-27): 49장을 한 번에 올리다 연결이 끊겼는데 catch {} 가 원인을 삼켰다.
   *  ① 올리기 전에 기기의 프레임 파일을 실제로 확인 (없으면 files_missing → [다시 찍기])
   *  ② 서버 상한(120장 · 80MB)에 맞춰 고르게 추림 (긴 스캔도 413 없이 올라간다)
   *  ③ 연결 끊김·타임아웃·5xx 는 조용히 두 번 더 시도한 뒤에만 사용자에게 보여 준다
   */
  useEffect(() => {
    if (!WALK_GPU_3D_ENABLED) return;
    const current = jobRef.current;
    if (!hydrated || !current || current.phase !== 'uploading') return;
    const jobId = current.id;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wakeWait: (() => void) | null = null;

    const run = async () => {
      const cur = jobRef.current;
      if (!alive || !cur || cur.id !== jobId || cur.phase !== 'uploading') return;

      // 2026-12-29: 사진을 먼저 다 올려 둔 세션(stagedUploadId)이 있으면 다시 올리지 않고 commit 만 부른다
      //   (사진을 올리는 동안 GPU 가 아직 기동 중이어서 commit 이 503 splat_waking 으로 끝났던 경우)
      //   단, 그 세션이 사라졌으면(404 upload_not_found) 세션을 버리고 기기 프레임으로 다시 올린다 (pass 1)
      for (let pass = 0; pass < 2; pass += 1) {
        const curPass = jobRef.current;
        if (!alive || !curPass || curPass.id !== jobId || curPass.phase !== 'uploading') return;
        const stagedId = pass === 0 ? (curPass.stagedUploadId ?? null) : null;

        let plan: string[] = [];
        let planSizes: (number | null)[] = [];
        if (!stagedId) {
          // ① 업로드 전 기기 안의 프레임 파일 확인
          const files = inspectWalkFrames(curPass.frames);
          const present = files.filter((f) => f.exists);
          if (present.length < WALK_MIN_FRAMES) {
            failJob(jobId, WALK_SPLAT_NO_FRAMES_TEXT, { clearJobId: true, errorCode: 'files_missing' });
            return;
          }

          // ② 서버 상한에 맞춰 고르게 추림 — 장수가 상한 안이면 모두 그대로 올린다
          plan = planWalkUploadFrames(
            present.map((f) => f.uri),
            {
              sizes: present.map((f) => f.bytes),
              maxImages: WALK_SPLAT_UPLOAD_MAX_IMAGES,
              maxBytes: WALK_SPLAT_UPLOAD_MAX_BYTES,
            },
          );
          if (plan.length < WALK_MIN_FRAMES) {
            failJob(jobId, WALK_SPLAT_NO_FRAMES_TEXT, { clearJobId: true, errorCode: 'files_missing' });
            return;
          }

          // ③ 업로드 + 일시적 실패 자동 재시도
          //   2026-12-28(IMG_5160): 1~4장(약 4MB)씩 나눠 올리고 진행률(받은 장수 / 전체 장수)을 카드에 보여 준다
          const sizeByUri = new Map<string, number>();
          for (const f of present) {
            if (typeof f.bytes === 'number' && Number.isFinite(f.bytes) && f.bytes > 0) sizeByUri.set(f.uri, f.bytes);
          }
          planSizes = plan.map((uri) => sizeByUri.get(uri) ?? null);
        }

        const maxAttempts = 1 + WALK_SPLAT_UPLOAD_RETRIES;
        let staleStaging = false;
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          if (!alive) return;
          try {
            const id = stagedId
              ? await commitChunkedUpload(stagedId, curPass.quality)
              : await uploadWalkFrames(plan, curPass.quality, {
                  sizes: planSizes,
                  onProgress: (uploaded, total) => {
                    if (!alive) return;
                    const latest = jobRef.current;
                    if (!latest || latest.id !== jobId || latest.phase !== 'uploading') return;
                    const nextUploaded = Math.max(0, Math.floor(uploaded));
                    const nextTotal = Math.max(0, Math.floor(total));
                    if (latest.uploadedCount === nextUploaded && latest.uploadTotalCount === nextTotal) return;
                    applyJob({ ...latest, uploadedCount: nextUploaded, uploadTotalCount: nextTotal }, false);
                  },
                });
            if (!alive) return;
            const latest = jobRef.current;
            if (!latest || latest.id !== jobId) return;
            applyJob(
              {
                ...latest,
                phase: 'processing',
                jobId: id,
                processingStartedAt: Date.now(),
                frames: [],
                progress: 0,
                stage: null,
                errorText: null,
                errorCode: null,
                uploadAttempt: 0,
                uploadedCount: 0,
                uploadTotalCount: 0,
                stagedUploadId: null,
                stagedAt: null,
              },
              true,
            );
            void attachJobToLastWalkScan(id);
            return;
          } catch (err) {
            if (!alive) return;
            const latest = jobRef.current;
            if (!latest || latest.id !== jobId) return;
            if (stagedId && err instanceof SplatClientError && err.code === 'upload_not_found') {
              // 2026-12-29: 스테이징 세션이 만료·정리됐다 — 세션을 버리고 기기 프레임으로 다시 올린다
              applyJob(
                {
                  ...latest,
                  stagedUploadId: null,
                  stagedAt: null,
                  uploadAttempt: 0,
                  uploadedCount: 0,
                  uploadTotalCount: 0,
                  errorText: null,
                  errorCode: null,
                },
                true,
              );
              staleStaging = true;
              break;
            }
            if (err instanceof SplatClientError && (err.code === 'splat_waking' || err.code === 'commit_in_progress')) {
              // GPU 가 아직 기동 중이거나(splat_waking) 다른 commit(서버 자동 commit 포함)이 진행 중이다 —
              // 사진은 이미 서버에 올라가 있으니(uploadId) 기동 대기로 돌아가, 준비되면 다시 올리지 않고 그 세션으로 commit 만 다시 부른다
              const nextStagedId = err.uploadId ?? stagedId ?? latest.stagedUploadId ?? null;
              const nextStagedAt = nextStagedId ? (stagedId && latest.stagedAt ? latest.stagedAt : Date.now()) : null;
              wakeMetaRef.current = { jobId, didWake: false, lastWakeAt: 0, lastTickAt: 0 };
              applyJob(
                {
                  ...latest,
                  phase: 'waking',
                  stagedUploadId: nextStagedId,
                  stagedAt: nextStagedAt,
                  wakeStartedAt: Date.now(),
                  serverElapsedSec: null,
                  errorText: null,
                  errorCode: null,
                  uploadAttempt: 0,
                  uploadedCount: 0,
                  uploadTotalCount: 0,
                },
                true,
              );
              return;
            }
            const code = err instanceof SplatClientError ? err.code : 'unknown';
            const status = err instanceof SplatClientError ? err.status : 0;
            const message = err instanceof SplatClientError ? err.message : splatErrorText(0, 'unknown');
            if (attempt < maxAttempts - 1 && walkSplatErrorRetryable(status, code)) {
              // 조용히 잠깐 쉬었다가 다시 올린다 — 이 동안에는 에러를 띄우지 않는다
              const delay = WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS[Math.min(attempt, WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS.length - 1)];
              applyJob(
                { ...latest, uploadAttempt: attempt + 1, uploadedCount: 0, uploadTotalCount: stagedId ? 0 : plan.length, errorText: null, errorCode: null },
                true,
              );
              await new Promise<void>((resolve) => {
                wakeWait = resolve;
                timer = setTimeout(() => {
                  wakeWait = null;
                  resolve();
                }, delay);
              });
              timer = null;
              continue;
            }
            failJob(latest.id, message, { errorCode: code });
            return;
          }
        }
        // 스테이징이 사라졌으면 다음 pass 에서 기기 프레임으로 처음부터 올린다
        if (!staleStaging) return;
      }
    };

    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      wakeWait?.();
    };
  }, [hydrated, job?.id, job?.phase, applyJob, failJob]);

  /* ── 3) 복원 상태 폴링 (processing) ── */
  useEffect(() => {
    if (!WALK_GPU_3D_ENABLED) return;
    const current = jobRef.current;
    if (!hydrated || !current || current.phase !== 'processing' || !current.jobId) return;
    const jobId = current.id;
    const serverJobId = current.jobId;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;

    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        await tickOnce();
      } finally {
        busy = false;
      }
    };

    const tickOnce = async () => {
      const cur = jobRef.current;
      if (!alive || !cur || cur.id !== jobId || cur.phase !== 'processing') return;
      try {
        const st = await fetchSplatJob(serverJobId);
        if (!alive) return;
        const latest = jobRef.current;
        if (!latest || latest.id !== jobId) return;
        const out = walkSplatPollOutcome(latest, st, Date.now());
        if (out.action === 'done') {
          completeJob(latest, st);
          return;
        }
        if (out.action === 'error') {
          failJob(latest.id, out.errorText ?? splatErrorText(0, 'unknown'), { errorCode: out.errorCode ?? null });
          return;
        }
        if (latest.progress !== out.progress || latest.stage !== out.stage) {
          applyJob({ ...latest, progress: out.progress, stage: out.stage }, false);
        }
      } catch (err) {
        if (!alive) return;
        const latest = jobRef.current;
        if (!latest || latest.id !== jobId) return;
        if (err instanceof SplatClientError && (err.status === 404 || err.code === 'not_found')) {
          failJob(latest.id, WALK_SPLAT_NOT_FOUND_TEXT, { clearJobId: true, errorCode: 'not_found' });
          return;
        }
        // 일시적 네트워크 오류 — 다음 폴링에서 다시 확인
      }
      if (alive) timer = setTimeout(() => void tick(), WALK_SPLAT_POLL_INTERVAL_MS);
    };

    const appStateSub = AppState.addEventListener('change', (next) => {
      // 백그라운드에 있던 동안 멈춰 있던 폴링을 돌아오는 즉시 재개한다 (2026-12-29)
      if (next !== 'active') return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void tick();
    });

    void tick();
    return () => {
      alive = false;
      appStateSub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [hydrated, job?.id, job?.phase, job?.jobId, applyJob, completeJob, failJob]);

  /* ── 완료 배너 자동 닫힘 ── */
  useEffect(() => {
    if (!banner) return;
    const id = banner.jobId;
    const timer = setTimeout(() => {
      if (bannerRef.current && bannerRef.current.jobId === id) applyBanner(null);
    }, WALK_SPLAT_BANNER_MS);
    return () => clearTimeout(timer);
  }, [banner, applyBanner]);

  const startJob = useCallback(
    (scan: WalkScanSnapshot, quality: SplatQuality, dims?: ViewerDim[]): WalkSplatJob | null => {
      // GPU 업로드 끔 — [3D로 만들기] 는 이제 온디바이스(WalkScanModal/Lidar3DTool)가 직접 만든다
      if (!WALK_GPU_3D_ENABLED) return null;
      const existing = jobRef.current;
      if (existing && walkSplatIsActive(existing.phase)) return existing;
      const frames = Array.isArray(scan?.frames) ? scan.frames.filter((f) => typeof f === 'string' && f.length > 0) : [];
      if (frames.length < WALK_MIN_FRAMES) return null;
      const next = createWalkSplatJob({ scan, quality, dims: dims ?? [], now: Date.now() });
      wakeMetaRef.current = { jobId: next.id, didWake: false, lastWakeAt: 0, lastTickAt: 0 };
      applyJob(next, true);
      applyBanner(null);
      applyRecentDone(null);
      // 앱을 껐다 켜도 재시도·이어하기가 되도록 모은 프레임을 한 번 더 기록해 둔다
      void saveLastWalkScan(scan, quality, null);
      return next;
    },
    [applyBanner, applyJob, applyRecentDone],
  );

  const retryJob = useCallback(async () => {
    if (!WALK_GPU_3D_ENABLED) return;
    const cur = jobRef.current;
    if (!cur || cur.phase !== 'error') return;
    const now = Date.now();
    // 2026-12-29: 서버가 실패로 끝낸 잡(jobId)은 같은 잡을 다시 폴링하지 않는다 —
    //   3초 뒤 같은 실패가 반복될 뿐이다. 남은 프레임으로 새 업로드 세션(chunk → commit → 새 job)을 시작한다.
    if (walkSplatRetryKind(cur) === 'resume') {
      const resumed = planWalkSplatRetry(cur, [], now).job;
      if (resumed) applyJob(resumed, true);
      return;
    }
    let frames = cur.frames.length >= WALK_MIN_FRAMES ? walkFramesStillOnDisk(cur.frames) : [];
    if (frames.length < WALK_MIN_FRAMES) {
      const last = await loadLastWalkScan();
      frames = last && last.scan.frames.length >= WALK_MIN_FRAMES ? walkFramesStillOnDisk(last.scan.frames) : [];
    }
    // 기다리는 동안 잡이 닫혔거나 다른 잡이 시작됐으면 건드리지 않는다
    const latest = jobRef.current;
    if (!latest || latest.id !== cur.id || latest.phase !== 'error') return;
    const plan = planWalkSplatRetry(latest, frames, now);
    if (!plan.job) return;
    if (plan.kind === 'reupload') {
      wakeMetaRef.current = { jobId: plan.job.id, didWake: false, lastWakeAt: 0, lastTickAt: 0 };
    }
    applyJob(plan.job, true);
  }, [applyJob]);

  const dismissJob = useCallback(() => {
    const cur = jobRef.current;
    if (!cur || walkSplatIsActive(cur.phase)) return;
    applyJob(null, true);
  }, [applyJob]);

  const removeResult = useCallback(
    (jobId: string) => {
      const list = removeWalkSplatResult(resultsRef.current, jobId);
      applyResults(list);
      setViewer((cur) => (cur && cur.jobId === jobId ? null : cur));
      if (bannerRef.current && bannerRef.current.jobId === jobId) applyBanner(null);
      if (recentDoneRef.current && recentDoneRef.current.jobId === jobId) applyRecentDone(null);
    },
    [applyBanner, applyRecentDone, applyResults],
  );

  const setWalkModalOpen = useCallback(
    (open: boolean) => {
      walkModalOpenRef.current = open;
      if (!open && recentDoneRef.current) {
        const done = recentDoneRef.current;
        applyRecentDone(null);
        if (!bannerRef.current) applyBanner(done);
      }
    },
    [applyBanner, applyRecentDone],
  );

  const openViewer = useCallback(
    (jobId: string, dims?: ViewerDim[]) => {
      if (!jobId) return;
      setViewer({ jobId, dims: dims ?? [] });
      if (bannerRef.current && bannerRef.current.jobId === jobId) applyBanner(null);
      if (recentDoneRef.current && recentDoneRef.current.jobId === jobId) applyRecentDone(null);
      // 본 뒤에는 저장해 둔 '마지막 스캔' 이 이 결과와 같으면 지워 다음에 열면 카메라부터 시작한다
      void (async () => {
        try {
          const last = await loadLastWalkScan();
          if (last && last.jobId === jobId) await clearLastWalkScan();
        } catch {
          /* 무시 */
        }
      })();
    },
    [applyBanner, applyRecentDone],
  );

  const openResultViewer = useCallback((result: WalkSplatResult) => openViewer(result.jobId, result.dims), [openViewer]);
  const closeViewer = useCallback(() => setViewer(null), []);
  const dismissBanner = useCallback(() => applyBanner(null), [applyBanner]);
  const setCalcHandler = useCallback((fn: (() => void) | null) => {
    calcHandlerRef.current = fn;
    setHasCalcHandler(!!fn);
  }, []);
  const goCalcFromViewer = useCallback(() => {
    const fn = calcHandlerRef.current;
    setViewer(null);
    if (fn) fn();
  }, []);

  const value = useMemo<WalkSplatContextValue>(
    () => ({
      job,
      results,
      recentDone,
      banner,
      viewer,
      hydrated,
      scanSite,
      setScanSite,
      startJob,
      retryJob,
      dismissJob,
      removeResult,
      setWalkModalOpen,
      openViewer,
      openResultViewer,
      closeViewer,
      dismissBanner,
      setCalcHandler,
      goCalcFromViewer,
      hasCalcHandler,
    }),
    [
      job,
      results,
      recentDone,
      banner,
      viewer,
      hydrated,
      scanSite,
      setScanSite,
      startJob,
      retryJob,
      dismissJob,
      removeResult,
      setWalkModalOpen,
      openViewer,
      openResultViewer,
      closeViewer,
      dismissBanner,
      setCalcHandler,
      goCalcFromViewer,
      hasCalcHandler,
    ],
  );

  return <WalkSplatContext.Provider value={value}>{children}</WalkSplatContext.Provider>;
}
