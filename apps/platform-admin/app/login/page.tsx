'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { UnifiedLoginScreen } from '@/components/UnifiedLoginScreen';

function PortalSelectorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const portalParam = searchParams.get('portal');

  useEffect(() => {
    if (portalParam === 'admin') {
      router.replace('/login/admin');
    } else if (portalParam === 'school') {
      router.replace('/login/school');
    }
  }, [portalParam, router]);

  return <UnifiedLoginScreen portal={null} />;
}

export default function UnifiedLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen bg-white flex items-center justify-center p-4 text-sm text-[#444746]">
          Loading portal sign in...
        </div>
      }
    >
      <PortalSelectorContent />
    </Suspense>
  );
}
