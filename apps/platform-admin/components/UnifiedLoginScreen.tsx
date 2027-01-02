'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { InputField } from '@student-care/shared-ui';
import {
  loginPlatformAdmin,
  loginSchoolPortalFromUnified,
} from '@/lib/api-client';

export type PortalType = 'admin' | 'school';

const HERO_IMAGE_CANDIDATES = [
  '/login-hero.png',
  '/login-hero.jpg',
  '/login-hero.jpeg',
  '/login-hero.webp',
  '/images/login-hero.png',
  '/images/login-hero.jpg',
  '/images/login-hero.jpeg',
  '/images/login-hero.webp',
];

interface UnifiedLoginScreenProps {
  portal?: PortalType | null;
}

/**
 * Shared full-bleed 50/50 login view used by `/login`, `/login/admin`, and `/login/school`.
 */
export function UnifiedLoginScreen({ portal = null }: UnifiedLoginScreenProps) {
  const router = useRouter();
  const [heroIndex, setHeroIndex] = useState(0);

  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [schoolCode, setSchoolCode] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [schoolPassword, setSchoolPassword] = useState('');

  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portal) return;
    setError('');

    if (portal === 'admin') {
      if (!adminEmail.trim() || !adminPassword) {
        setError('Please enter your platform email and password.');
        return;
      }

      setIsLoading(true);
      try {
        await loginPlatformAdmin(adminEmail.trim(), adminPassword);
        router.push('/');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Admin sign-in failed.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (!schoolCode.trim() || !schoolEmail.trim() || !schoolPassword) {
      setError('Please enter your school code, staff email, and password.');
      return;
    }

    setIsLoading(true);
    try {
      const trimmedCode = schoolCode.trim();
      const isSchoolIdFormat = trimmedCode.startsWith('sch_');
      await loginSchoolPortalFromUnified({
        ...(isSchoolIdFormat ? { schoolId: trimmedCode } : { schoolCode: trimmedCode }),
        email: schoolEmail.trim(),
        password: schoolPassword,
      });
      router.push('/school');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'School sign-in failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const activeHeroSrc = HERO_IMAGE_CANDIDATES[heroIndex];

  return (
    <div className="h-screen w-full overflow-hidden flex flex-col md:flex-row bg-white">
      {/* Left Side: Full-height Half-width Image with Shader Overlay */}
      <div className="hidden md:block md:w-1/2 relative h-screen overflow-hidden bg-[#041e49] flex-shrink-0">
        {activeHeroSrc ? (
          <>
            <img
              src={activeHeroSrc}
              alt="Student Care Portal"
              onError={() => setHeroIndex((prev) => prev + 1)}
              className="w-full h-full object-cover object-center block"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#041e49]/60 via-[#0b57d0]/15 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#041e49]/35 via-transparent to-transparent"
            />
          </>
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#0b57d0] via-[#174ea6] to-[#041e49] flex flex-col items-center justify-center p-12 text-center text-white space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-white/15 border border-white/25 flex items-center justify-center text-2xl font-bold">
              SC
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">Student Care</h2>
            <p className="text-sm text-white/80 max-w-sm">
              Place your image as <span className="font-mono text-white">login-hero.png</span> inside{' '}
              <span className="font-mono text-white">apps/platform-admin/public/</span>
            </p>
          </div>
        )}
      </div>

      {/* Right Side: Borderless Clean Login Panel */}
      <div className="flex-1 h-screen overflow-hidden flex flex-col justify-center items-center px-8 sm:px-14 bg-white">
        <div className="w-full max-w-md space-y-7">
          <div className="space-y-2.5">
            <div className="w-14 h-14 rounded-2xl bg-[#0b57d0] flex items-center justify-center text-white font-bold text-xl shadow-sm">
              SC
            </div>
            <h1 className="text-3xl font-semibold text-[#1f1f1f] tracking-tight pt-1">
              {portal === 'admin'
                ? 'Platform Admin Login'
                : portal === 'school'
                ? 'School Portal Login'
                : 'Student Care Portal'}
            </h1>
            <p className="text-sm text-[#444746]">
              {portal === 'admin'
                ? 'Sign in with your central administrator credentials.'
                : portal === 'school'
                ? 'Sign in with your school code and staff credentials.'
                : 'Choose which portal you want to enter and sign in.'}
            </p>
          </div>

          {!portal ? (
            <div className="space-y-3.5 pt-2">
              <Link
                href="/login/admin"
                className="w-full p-5 rounded-2xl bg-[#f0f4f9] hover:bg-[#d3e3fd] border border-[#e2e7ee] hover:border-[#c2d7fa] flex items-center justify-between text-left transition-all group"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-[#0b57d0] text-white flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                  </div>
                  <div>
                    <span className="block text-base font-semibold text-[#1f1f1f]">
                      Admin Login
                    </span>
                    <span className="block text-xs text-[#444746] mt-0.5">
                      Main Platform Administration
                    </span>
                  </div>
                </div>
                <span className="text-base font-medium text-[#0b57d0] group-hover:translate-x-0.5 transition-transform">
                  →
                </span>
              </Link>

              <Link
                href="/login/school"
                className="w-full p-5 rounded-2xl bg-[#f0f4f9] hover:bg-[#d3e3fd] border border-[#e2e7ee] hover:border-[#c2d7fa] flex items-center justify-between text-left transition-all group"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-[#041e49] text-white flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                    </svg>
                  </div>
                  <div>
                    <span className="block text-base font-semibold text-[#1f1f1f]">
                      School Login
                    </span>
                    <span className="block text-xs text-[#444746] mt-0.5">
                      School Staff &amp; Principal Portal
                    </span>
                  </div>
                </div>
                <span className="text-base font-medium text-[#0b57d0] group-hover:translate-x-0.5 transition-transform">
                  →
                </span>
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#f0f4f9] hover:bg-[#d3e3fd] border border-[#e2e7ee] hover:border-[#c2d7fa] text-xs font-medium text-[#444746] hover:text-[#0b57d0] transition-all group w-fit"
              >
                <svg
                  className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.2}
                    d="M10 19l-7-7m0 0l7-7m-7 7h18"
                  />
                </svg>
                <span>Back to portal selection</span>
              </Link>

              {error && (
                <div className="p-3 bg-[#fce8e6] text-[#c5221f] text-sm font-medium rounded-2xl">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {portal === 'admin' ? (
                  <>
                    <InputField
                      label="Platform Admin Email"
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@studentcare.lk"
                      className="h-12 px-4 text-[15px]"
                    />
                    <InputField
                      label="Password"
                      type="password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Enter password"
                      className="h-12 px-4 text-[15px]"
                    />
                  </>
                ) : (
                  <>
                    <InputField
                      label="School Code or Tenant ID"
                      value={schoolCode}
                      onChange={(e) => setSchoolCode(e.target.value)}
                      placeholder="Enter school code or ID"
                      className="h-12 px-4 text-[15px]"
                    />
                    <InputField
                      label="School Staff Email"
                      type="email"
                      value={schoolEmail}
                      onChange={(e) => setSchoolEmail(e.target.value)}
                      placeholder="principal@school.edu.lk"
                      className="h-12 px-4 text-[15px]"
                    />
                    <InputField
                      label="Password"
                      type="password"
                      value={schoolPassword}
                      onChange={(e) => setSchoolPassword(e.target.value)}
                      placeholder="Enter password"
                      className="h-12 px-4 text-[15px]"
                    />
                  </>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3 bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-60 text-white text-base font-medium rounded-full transition-colors"
                >
                  {isLoading
                    ? 'Signing in...'
                    : portal === 'admin'
                    ? 'Sign In to Platform Portal'
                    : 'Sign In to School Portal'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
