'use client';

import { useEffect } from 'react';

export default function SchoolLoginRedirectPage() {
  useEffect(() => {
    window.location.replace('/login?portal=school');
  }, []);

  return (
    <div className="min-h-screen bg-[#f0f4f9] flex items-center justify-center p-4">
      <div className="text-sm text-[#444746]">Redirecting to Student Care Sign In...</div>
    </div>
  );
}
