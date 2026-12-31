import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { SeekerDetailView } from '@/components/SeekerDetailView';
import { SwipeBack } from '@/components/SwipeBack';

/**
 * 구직글 상세 화면 — 알림 딥링크 · 공유 링크(/seeker-detail/:id)로 바로 들어오는 길.
 * 구인구직 구직 보드에서는 이 화면으로 넘어가지 않고 SeekerDetailSheet(아래에서 올라오는 시트)가 같은 내용을 보여 준다.
 */
export default function SeekerDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();

  return (
    <SwipeBack>
      <SeekerDetailView seekerId={params.id} onClose={() => router.back()} />
    </SwipeBack>
  );
}
