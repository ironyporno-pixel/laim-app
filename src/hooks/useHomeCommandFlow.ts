import { useMemo } from 'react';
import { useRouter } from 'expo-router';

import type { HomeCommandTab, HomeJobDraft, HomeJobFilter } from '@/domain/homeCommand';
import type { ToolId } from '@/domain/toolsCatalog';
import type { CommunityKind, CommunityPost, Job, SeekerPost } from '@/domain/types';
import { useApp } from '@/store/AppStore';

export interface HomeCommandFlow {
  jobs: Job[];
  seekers: SeekerPost[];
  posts: CommunityPost[];
  recentJobs: Job[];
  onOpenJob: (jobId: string) => void;
  onOpenSeeker: () => void;
  onOpenCommunity: (kind?: CommunityKind) => void;
  onQuickTool: (toolId: ToolId) => void;
  onWriteJob: () => void;
  onApplyJobFilter: (filter: HomeJobFilter) => void;
  onOpenDraftJob: (draft: HomeJobDraft) => void;
  onOpenTab: (tab: HomeCommandTab) => void;
}

/**
 * 홈의 AI 커맨드(HomeCommandSheet)가 쓰는 데이터 · 이동 핸들러 묶음.
 *
 *  · 원래 home.tsx 안에 있던 것과 같은 규칙이다 (구인구직 필터 적용 · 초안 채워 등록 · 탭 이동).
 *  · + 메뉴 시트에서 말/검색을 제출했을 때도 홈과 똑같은 AI 실행 흐름으로 이어지도록
 *    TabBar 가 이 훅을 그대로 쓴다 (home.tsx 는 건드리지 않는다).
 */
export function useHomeCommandFlow(): HomeCommandFlow {
  const router = useRouter();
  const { state, setProcess, setRole, setUrgentOnly, setDateFilter, setQuery, setDongFilter } = useApp();

  const activeJobs = useMemo(() => state.jobs.filter((j) => j.status === '모집중'), [state.jobs]);
  const recentJobs = useMemo(
    () => [...activeJobs].sort((a, b) => a.minsAgo - b.minsAgo).slice(0, 3),
    [activeJobs],
  );

  return useMemo<HomeCommandFlow>(() => {
    const goJobs = (board: 'jobs' | 'seekers') => {
      router.navigate({ pathname: '/(tabs)/jobs', params: { board, t: String(Date.now()) } } as never);
    };
    const goCommunity = (tab?: CommunityKind) => {
      if (tab) router.navigate({ pathname: '/(tabs)/community', params: { tab, t: String(Date.now()) } } as never);
      else router.navigate({ pathname: '/(tabs)/community' } as never);
    };
    const goTools = (tool?: string) => {
      if (tool) router.navigate({ pathname: '/(tabs)/tools', params: { tool, t: String(Date.now()) } } as never);
      else router.navigate({ pathname: '/(tabs)/tools' } as never);
    };

    return {
      jobs: activeJobs,
      seekers: state.seekerPosts,
      posts: state.community,
      recentJobs,
      onOpenJob: (id) => router.push(`/job/${id}` as never),
      onOpenSeeker: () => goJobs('seekers'),
      onOpenCommunity: (kind) => goCommunity(kind),
      onQuickTool: (id) => goTools(id),
      onWriteJob: () => router.push('/register' as never),
      onApplyJobFilter: (f) => {
        setProcess((f.process as never) ?? '전체');
        setRole((f.role as never) ?? '전체');
        setUrgentOnly(!!f.urgent);
        setDateFilter((f.dateFilter as never) ?? '전체');
        setQuery(f.query ?? '');
        setDongFilter(f.dongs ?? []);
        router.navigate({ pathname: '/(tabs)/jobs', params: { board: 'jobs', t: String(Date.now()) } } as never);
      },
      onOpenDraftJob: (d) => {
        const params: Record<string, string> = { t: String(Date.now()) };
        if (d.process) params.process = d.process;
        if (d.role) params.role = d.role;
        if (d.title) params.title = d.title;
        if (d.pay) params.pay = String(d.pay);
        if (d.date) params.date = d.date;
        if (d.dong) params.dong = d.dong;
        if (d.urgent) params.urgent = '1';
        router.push({ pathname: '/register', params } as never);
      },
      onOpenTab: (tab) => {
        const t = String(Date.now());
        switch (tab) {
          case 'home':
            router.navigate({ pathname: '/(tabs)/home', params: { t } } as never);
            break;
          case 'jobs':
            router.navigate({ pathname: '/(tabs)/jobs', params: { board: 'jobs', t } } as never);
            break;
          case 'community':
            router.navigate({ pathname: '/(tabs)/community', params: { t } } as never);
            break;
          case 'tools':
            router.navigate({ pathname: '/(tabs)/tools', params: { t } } as never);
            break;
          case 'chats':
            router.navigate({ pathname: '/(tabs)/chats', params: { t } } as never);
            break;
          case 'my':
            router.navigate({ pathname: '/(tabs)/my', params: { t } } as never);
            break;
          case 'info':
            router.push('/info' as never);
            break;
          case 'notifications':
            router.push('/notifications' as never);
            break;
          case 'profile':
            router.push('/profile' as never);
            break;
          case 'register':
            router.push('/register' as never);
            break;
          case 'ledger':
            router.push('/ledger' as never);
            break;
        }
      },
    };
  }, [router, activeJobs, recentJobs, state.seekerPosts, state.community, setProcess, setRole, setUrgentOnly, setDateFilter, setQuery, setDongFilter]);
}
