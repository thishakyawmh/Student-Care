'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { StatCard } from '@student-care/shared-ui';
import type { ClassStream } from '@/lib/types/school-types';
import { apiRequest, getSchoolToken, getStoredSchoolUser } from '@/lib/school-api-client';

export default function SchoolDashboardPage() {
    const [streams, setStreams] = useState<ClassStream[]>([]);
    const [totalClassesCount, setTotalClassesCount] = useState(0);
    const [studentCount, setStudentCount] = useState(0);
    const [staffCount, setStaffCount] = useState(0);
    const [guardianCount, setGuardianCount] = useState(0);
    const [schoolName, setSchoolName] = useState('School Portal');
    const [schoolCode, setSchoolCode] = useState('');

    useEffect(() => {
        const stored = getStoredSchoolUser();
        if (stored?.schoolName) setSchoolName(stored.schoolName);
        if (stored?.schoolCode) {
            setSchoolCode(stored.schoolCode);
        } else if (stored?.schoolId) {
            setSchoolCode(stored.schoolId);
        }
        if (!getSchoolToken()) {
            if (typeof window !== 'undefined') {
                window.location.replace('/login/school');
            }
            return;
        }

        let cancelled = false;
        Promise.allSettled([
            apiRequest<{ streams?: Array<{ classStreamId?: string; id?: string; gradeName?: string; grade?: string; section: string; classTeacher?: string; totalStudents: number; presentCount?: number; lateCount?: number; presentToday?: number; attendanceRate?: number }> } | Array<{ classStreamId?: string; id?: string; gradeName?: string; grade?: string; section: string; classTeacher?: string; totalStudents: number; presentCount?: number; lateCount?: number; presentToday?: number; attendanceRate?: number }>>('/api/v1/attendance/stream-metrics'),
            apiRequest<unknown[]>('/api/v1/students?limit=500'),
            apiRequest<unknown[]>('/api/v1/staff'),
            apiRequest<unknown[]>('/api/v1/guardians'),
            apiRequest<{ schoolCode?: string; schoolName?: string }>('/api/v1/school-settings'),
            apiRequest<unknown[]>('/api/v1/academics/classes'),
        ]).then(([streamRes, stuRes, staffRes, guardRes, settingsRes, classesRes]) => {
            if (cancelled) return;
            if (settingsRes.status === 'fulfilled' && settingsRes.value) {
                if (settingsRes.value.schoolCode) setSchoolCode(settingsRes.value.schoolCode);
                if (settingsRes.value.schoolName) setSchoolName(settingsRes.value.schoolName);
            }
            if (classesRes.status === 'fulfilled' && Array.isArray(classesRes.value)) {
                setTotalClassesCount(classesRes.value.length);
            }
            if (streamRes.status === 'fulfilled' && streamRes.value) {
                const rawStreams = Array.isArray(streamRes.value)
                    ? streamRes.value
                    : (streamRes.value.streams ?? []);
                setStreams(
                    rawStreams.slice(0, 8).map((s, idx) => {
                        const present = (s.presentCount ?? s.presentToday ?? 0) + (s.lateCount ?? 0);
                        const total = s.totalStudents || 1;
                        const label = s.gradeName || s.grade ? `${s.gradeName || s.grade} - ${s.section}` : s.section;
                        return {
                            id: s.classStreamId || s.id || `cls-${idx}`,
                            grade: s.gradeName || s.grade || 'Class',
                            section: label,
                            room: `Room ${idx + 1}`,
                            classTeacher: s.classTeacher || 'Assigned Teacher',
                            totalStudents: s.totalStudents,
                            presentToday: present,
                            attendanceRate: Number(s.attendanceRate ?? Math.round((present / total) * 1000) / 10),
                        };
                    })
                );
            }
            if (stuRes.status === 'fulfilled' && Array.isArray(stuRes.value)) {
                setStudentCount(stuRes.value.length);
            }
            if (staffRes.status === 'fulfilled' && Array.isArray(staffRes.value)) {
                setStaffCount(staffRes.value.length);
            }
            if (guardRes.status === 'fulfilled' && Array.isArray(guardRes.value)) {
                setGuardianCount(guardRes.value.length);
            }
        });
        return () => {
            cancelled = true;
        };
    }, []);
    return (
        <div className="space-y-8">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                    <div className="flex items-center gap-2.5">
                        <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Dashboard</h1>
                        <span className="text-xs font-medium px-3 py-1 rounded-full bg-[#d3e3fd] text-[#041e49]">
                            {schoolCode}
                        </span>
                    </div>
                    <p className="text-sm text-[#444746] mt-0.5">
                        {schoolName} • Today: {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    </p>
                </div>
            </div>

            {/* Metric Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Total Students"
                    value={studentCount.toLocaleString()}
                    subtitle="Active enrolled students"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222" />
                        </svg>
                    }
                />
                <StatCard
                    title="Total Staff"
                    value={String(staffCount)}
                    subtitle="Academic & administrative staff"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                    }
                />
                <StatCard
                    title="Total Classes"
                    value={String(totalClassesCount || streams.length)}
                    subtitle="Active class streams"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                        </svg>
                    }
                />
                <StatCard
                    title="Parental Accounts Linked"
                    value={guardianCount.toLocaleString()}
                    subtitle="Registered guardians"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                        </svg>
                    }
                />
            </div>

            {/* Classroom Stream Attendance */}
            <div className="bg-white rounded-3xl border border-[#e2e7ee] p-6 shadow-[0_1px_2px_0_rgba(60,64,67,0.06)] flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h2 className="text-base font-medium text-[#1f1f1f]">Classroom Stream Attendance</h2>
                            <p className="text-xs text-[#444746]">
                                Real-time morning roll call completion by class teachers.
                            </p>
                        </div>
                        <Link href="/school/attendance" className="text-xs font-medium text-[#0b57d0] px-3 py-1.5 rounded-full hover:bg-[#edf2fa] transition-colors flex-shrink-0">
                            View all {totalClassesCount || streams.length} classes →
                        </Link>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {streams.map((cls) => {
                            const radius = 26;
                            const circumference = 2 * Math.PI * radius;
                            const dashOffset = circumference * (1 - Math.min(100, Math.max(0, cls.attendanceRate)) / 100);
                            const absentCount = cls.totalStudents - cls.presentToday;

                            return (
                                <div
                                    key={cls.id}
                                    className="p-4 bg-[#f8fafd] rounded-2xl border border-[#e2e7ee] hover:border-[#d3e3fd] hover:bg-white hover:shadow-[0_2px_8px_rgba(60,64,67,0.08)] transition-all flex flex-col justify-between gap-4"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <span className="inline-block text-sm font-semibold text-[#1f1f1f] leading-snug">
                                                {cls.section}
                                            </span>
                                            <p className="text-xs text-[#444746] truncate mt-0.5" title={cls.classTeacher}>
                                                {cls.classTeacher}
                                            </p>
                                        </div>

                                        {/* Material 3 Circular Progress Ring */}
                                        <div className="relative w-16 h-16 flex-shrink-0 flex items-center justify-center">
                                            <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                                                <circle
                                                    cx="32"
                                                    cy="32"
                                                    r={radius}
                                                    fill="none"
                                                    stroke="#e2e7ee"
                                                    strokeWidth="5"
                                                />
                                                <circle
                                                    cx="32"
                                                    cy="32"
                                                    r={radius}
                                                    fill="none"
                                                    stroke="#0b57d0"
                                                    strokeWidth="5"
                                                    strokeLinecap="round"
                                                    strokeDasharray={circumference}
                                                    strokeDashoffset={dashOffset}
                                                />
                                            </svg>
                                            <span className="absolute text-[11px] font-semibold text-[#1f1f1f] tabular-nums">
                                                {cls.attendanceRate}%
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-2.5 border-t border-[#e2e7ee]/80 text-[11px]">
                                        <span className="font-medium text-[#041e49] bg-[#d3e3fd] px-2.5 py-0.5 rounded-full tabular-nums">
                                            {cls.presentToday} / {cls.totalStudents} Present
                                        </span>
                                        <span className="text-[#444746] tabular-nums">
                                            {absentCount} absent
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#eff3f8] text-xs text-[#444746]">
                    <span>Morning Roll Call Window closes at 08:45 AM daily.</span>
                </div>
            </div>
        </div>
    );
}

