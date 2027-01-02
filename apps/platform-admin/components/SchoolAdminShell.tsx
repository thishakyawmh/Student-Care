'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ConfirmationModal } from '@student-care/shared-ui';
import { BackButton } from './BackButton';
import {
    apiRequest,
    getSchoolToken,
    getStoredSchoolUser,
    logoutSchoolStaff,
    SchoolAuthUser,
} from '@/lib/school-api-client';

interface SchoolAdminShellProps {
    children: React.ReactNode;
}

export const SchoolAdminShell: React.FC<SchoolAdminShellProps> = ({ children }) => {
    const pathname = usePathname();
    const [mobileOpen, setMobileOpen] = useState(false);
    const [showLogoutModal, setShowLogoutModal] = useState(false);
    const [authUser, setAuthUser] = useState<SchoolAuthUser | null>(null);
    const [isLiveSession, setIsLiveSession] = useState(false);

    useEffect(() => {
        setMobileOpen(false);
        const token = getSchoolToken();
        const stored = getStoredSchoolUser();
        setAuthUser(stored);
        setIsLiveSession(Boolean(token));
        if (!token) {
            window.location.replace('/login/school');
            return;
        }
        if (!stored?.schoolCode) {
            let cancelled = false;
            apiRequest<{ schoolCode?: string; schoolName?: string }>('/api/v1/school-settings')
                .then((settings) => {
                    if (cancelled || !settings?.schoolCode) return;
                    const updated: SchoolAuthUser = {
                        ...(stored ?? {
                            id: '',
                            email: '',
                            fullName: 'School Staff',
                            role: 'SCHOOL_STAFF',
                            realm: 'SCHOOL',
                            permissions: [],
                        }),
                        schoolCode: settings.schoolCode,
                        ...(settings.schoolName ? { schoolName: settings.schoolName } : {}),
                    };
                    setAuthUser(updated);
                    if (typeof window !== 'undefined') {
                        localStorage.setItem('sc_school_user', JSON.stringify(updated));
                    }
                })
                .catch(() => {
                    // Best-effort backfill of schoolCode for older sessions
                });
            return () => {
                cancelled = true;
            };
        }
    }, [pathname]);

    useEffect(() => {
        if (!mobileOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMobileOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileOpen]);

    const navItems = [
        {
            id: 'dashboard',
            label: 'Dashboard',
            href: '/school',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                </svg>
            ),
        },
        {
            id: 'attendance',
            label: 'Daily Attendance',
            href: '/school/attendance',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
            ),
        },
        {
            id: 'academics',
            label: 'Manage Classes',
            href: '/school/academics',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                </svg>
            ),
        },
        {
            id: 'students',
            label: 'Student Directory',
            href: '/school/students',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222" />
                </svg>
            ),
        },
        {
            id: 'staff',
            label: 'Staff Directory',
            href: '/school/staff',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
            ),
        },
        {
            id: 'guardians',
            label: 'Guardian Directory',
            href: '/school/guardians',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
            ),
        },
        {
            id: 'notices',
            label: 'School Notices',
            href: '/school/notices',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                </svg>
            ),
        },
        {
            id: 'reports',
            label: 'Reports and Analytics',
            href: '/school/reports',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
            ),
        },
        {
            id: 'settings',
            label: 'School Settings',
            href: '/school/settings',
            icon: (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
            ),
        },
    ];

    if (pathname?.startsWith('/login')) {
        return <>{children}</>;
    }

    return (
        <div className="h-screen w-full flex overflow-hidden bg-[#f0f4f9] text-[#1f1f1f]">
            {/* Mobile Backdrop */}
            {mobileOpen && (
                <div
                    className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 lg:hidden"
                    onClick={() => setMobileOpen(false)}
                    aria-hidden="true"
                />
            )}

            {/* Fixed-Width Left Sidebar */}
            <aside
                className={`fixed inset-y-0 left-0 lg:static h-screen w-64 flex-shrink-0 bg-[#f0f4f9] border-r border-[#e2e7ee] lg:border-r-0 flex flex-col justify-between transition-transform duration-200 z-50 lg:z-30 select-none ${
                    mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
                }`}
            >
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
                    {/* Brand header */}
                    <div className="pt-5 pb-4 px-4 flex items-center justify-center flex-shrink-0">
                        <Link href="/school" className="flex items-center justify-center gap-3.5 overflow-hidden group">
                            <img
                                src="/logo.png"
                                alt="Student Care"
                                className="w-14 h-14 object-contain flex-shrink-0 transition-transform group-hover:scale-105"
                            />
                            <div className="flex flex-col truncate">
                                <span className="font-semibold text-[17px] text-[#1f1f1f] leading-tight truncate">
                                    Student Care
                                </span>
                                <span className="text-[11px] font-semibold text-[#0b57d0] tracking-wider uppercase mt-0.5">
                                    School Admin
                                </span>
                            </div>
                        </Link>
                    </div>

                    {/* School Name & Code Card */}
                    <div className="px-3 pb-3 flex-shrink-0">
                        <div className="p-3 rounded-2xl bg-white border border-[#e2e7ee] shadow-[0_1px_2px_rgba(60,64,67,0.06)] space-y-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-[#0b57d0] text-white flex items-center justify-center font-medium text-xs flex-shrink-0">
                                    {(authUser?.schoolName || 'SC').substring(0, 2).toUpperCase()}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <span className="block text-xs font-medium text-[#1f1f1f] leading-snug truncate">
                                        {authUser?.schoolName || 'School Portal'}
                                    </span>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                                isLiveSession ? 'bg-[#137333]' : 'bg-[#c5221f]'
                                            }`}
                                        />
                                        <span className="text-[11px] font-mono font-medium text-[#444746] truncate">
                                            {authUser?.schoolCode || authUser?.schoolId || '—'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Navigation Links */}
                    <nav className="px-3 py-1 space-y-1">
                        {navItems.map((item) => {
                            const isActive =
                                item.href === '/school'
                                    ? pathname === '/school'
                                    : pathname?.startsWith(item.href);

                            return (
                                <Link
                                    key={item.id}
                                    href={item.href}
                                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full font-medium text-sm transition-all ${isActive
                                            ? 'bg-[#d3e3fd] text-[#041e49] font-semibold'
                                            : 'text-[#444746] hover:bg-[#e2e7ee]/80 hover:text-[#1f1f1f]'
                                        }`}
                                >
                                    <span className={isActive ? 'text-[#041e49]' : 'text-[#444746]'}>
                                        {item.icon}
                                    </span>
                                    <span className="truncate">{item.label}</span>
                                </Link>
                            );
                        })}
                    </nav>
                </div>

                {/* User Card at bottom */}
                <div className="p-3 flex-shrink-0">
                    <div className="p-2.5 rounded-2xl bg-white border border-[#e2e7ee] shadow-[0_1px_2px_rgba(60,64,67,0.06)] flex items-center justify-between">
                        <div className="flex items-center gap-2.5 truncate">
                            <div className="w-8 h-8 rounded-full bg-[#0b57d0] text-white flex items-center justify-center font-medium text-xs flex-shrink-0">
                                {(authUser?.fullName || 'SA')
                                    .split(' ')
                                    .slice(0, 2)
                                    .map((p) => p[0])
                                    .join('')
                                    .toUpperCase()}
                            </div>
                            <div className="flex flex-col truncate">
                                <span className="text-xs font-medium text-[#1f1f1f] truncate">
                                    {authUser?.fullName || 'School Staff'}
                                </span>
                                <span className="text-[10px] text-[#444746] truncate">
                                    {authUser?.role || 'Administrator'}
                                </span>
                            </div>
                        </div>

                        <button
                            type="button"
                            aria-label="Log out"
                            onClick={() => setShowLogoutModal(true)}
                            title="Log out"
                            className="p-1.5 text-[#444746] hover:text-[#b3261e] hover:bg-[#fce8e6] rounded-full transition-colors flex-shrink-0"
                        >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                            </svg>
                        </button>
                    </div>
                </div>
            </aside>

            {/* Main Content Area (No Top Bar on Desktop) */}
            <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto bg-[#f8fafd] lg:rounded-tl-[28px] lg:border-l lg:border-t lg:border-[#e2e7ee]">
                <div className="lg:hidden px-4 pt-3 flex items-center">
                    <button
                        type="button"
                        onClick={() => setMobileOpen(true)}
                        aria-label="Open navigation menu"
                        className="p-2 rounded-full text-[#444746] hover:bg-[#e2e7ee] hover:text-[#1f1f1f] transition-colors"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                        </svg>
                    </button>
                </div>

                {/* Child Page Content */}
                <main className="flex-1 p-6 md:p-8 max-w-[1500px] w-full mx-auto">
                    <div className="mb-3">
                        <BackButton onClick={() => window.history.back()} />
                    </div>
                    {children}
                </main>
            </div>

            {/* Logout modal */}
            <ConfirmationModal
                isOpen={showLogoutModal}
                title="Sign Out of School Portal"
                description="Are you sure you want to sign out of the Ananda College administration portal?"
                confirmLabel="Sign Out"
                cancelLabel="Stay Signed In"
                isDanger={true}
                onConfirm={async () => {
                    await logoutSchoolStaff();
                    if (typeof window !== 'undefined') {
                        window.sessionStorage.removeItem('sc_school_demo');
                    }
                    setShowLogoutModal(false);
                    window.location.assign('/login/school');
                }}
                onClose={() => setShowLogoutModal(false)}
            />
        </div>
    );
};

