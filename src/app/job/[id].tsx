import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { JobDetailView } from '@/components/JobDetailView';
import { SwipeBack } from '@/components/SwipeBack';

/**
 * 구인 공고 상세 화면 — 알림 딥링크 · 공유 링크(/job/:id)로 바로 들어오는 길.
 * 구인구직 목록에서는 이 화면으로 넘어가지 않고 JobDetailSheet(아래에서 올라오는 시트)가 같은 내용을 보여 준다.
 */
export default function JobDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();

  return (
    <SwipeBack>
      <JobDetailView
        jobId={params.id}
        onClose={() => router.back()}
        onLoggedIn={(isNew) => router.replace((isNew ? '/profile?from=signup' : '/home') as never)}
      />
    </SwipeBack>
  );
}
