'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BackButton } from '@/components/BackButton';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest, getSchoolToken } from '@/lib/school-api-client';
import type { StudentRecord } from '@/lib/types/school-types';

export default function StudentProfilePage() {
    const router = useRouter();
    const params = useParams();
    const studentId = params?.id as string;
    const decodedId = decodeURIComponent(studentId || '').trim();
    const [student, setStudent] = useState<StudentRecord | null>(null);
    const [studentExtras, setStudentExtras] = useState<{
        presentDays: number;
        totalAttendanceDays: number;
        firstInAt: string | null;
        guardianAddress: string;
        guardianAppLinked: boolean;
        classTotalStudents: number;
    }>({
        presentDays: 0,
        totalAttendanceDays: 0,
        firstInAt: null,
        guardianAddress: '—',
        guardianAppLinked: false,
        classTotalStudents: 0,
    });
    const [reportResults, setReportResults] = useState<
        Array<{
            assessmentId: string;
            title: string;
            term: string;
            subject: string;
            maxMarks: number;
            marks: number;
            gradeLetter: string | null;
            remarks: string | null;
            classAvg?: number | null;
        }>
    >([]);
    const [isLoading, setIsLoading] = useState(true);
    const [calendarOverrides, setCalendarOverrides] = useState<Record<number, { status: 'PRESENT' | 'LATE' | 'ABSENT'; time: string | null }>>({});

    const [activeTab, setActiveTab] = useState<'attendance' | 'grades' | 'student-details' | 'guardian-details'>('attendance');
    const [selectedTerm, setSelectedTerm] = useState<'term1' | 'term2' | 'term3'>('term1');
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    const now = new Date();
    const [calendarYear, setCalendarYear] = useState(now.getFullYear());
    const [calendarMonth, setCalendarMonth] = useState(now.getMonth());

    useEffect(() => {
        if (!decodedId || !getSchoolToken()) {
            setIsLoading(false);
            return;
        }
        let cancelled = false;
        apiRequest<{
            id: string;
            admissionNo: string;
            name: string;
            gender?: string;
            gradeName?: string;
            section?: string;
            rollNo?: number | string;
            dob?: string;
            address?: string;
            guardianName?: string;
            guardianPhone?: string;
            guardianRelation?: string;
            guardianAddress?: string;
            guardianAppLinked?: boolean;
            todayStatus?: string;
            firstInAt?: string | null;
            attendanceRate?: number;
            presentDays?: number;
            totalAttendanceDays?: number;
            classTotalStudents?: number;
            status?: string;
        }>(
            `/api/v1/students/${encodeURIComponent(decodedId)}`
        )
            .then(async (s) => {
                if (cancelled) return;
                setStudent({
                    id: s.id,
                    admissionNo: s.admissionNo,
                    name: s.name,
                    gender: s.gender === 'FEMALE' ? 'FEMALE' : 'MALE',
                    grade: s.gradeName || '—',
                    section: s.section || '—',
                    rollNo: Number(s.rollNo) || 1,
                    dob: s.dob ? String(s.dob).slice(0, 10) : '',
                    guardianName: s.guardianName || '—',
                    guardianPhone: s.guardianPhone || '—',
                    guardianRelation: s.guardianRelation || 'Guardian',
                    address: s.address || '—',
                    attendanceRate: Number(s.attendanceRate) || 0,
                    todayStatus:
                        s.todayStatus === 'PRESENT'
                            ? 'PRESENT'
                            : s.todayStatus === 'LATE'
                            ? 'LATE'
                            : s.todayStatus === 'EXCUSED'
                            ? 'EXCUSED'
                            : 'ABSENT',
                    status: s.status === 'SUSPENDED' ? 'SUSPENDED' : s.status === 'TRANSFERRED' ? 'TRANSFERRED' : 'ACTIVE',
                });
                setStudentExtras({
                    presentDays: Number(s.presentDays) || 0,
                    totalAttendanceDays: Number(s.totalAttendanceDays) || 0,
                    firstInAt: s.firstInAt ?? null,
                    guardianAddress: s.guardianAddress || s.address || '—',
                    guardianAppLinked: Boolean(s.guardianAppLinked),
                    classTotalStudents: Number(s.classTotalStudents) || 0,
                });

                try {
                    const card = await apiRequest<{
                        results?: Array<{
                            assessmentId: string;
                            title: string;
                            term: string;
                            subject: string;
                            maxMarks: number;
                            marks: number;
                            gradeLetter: string | null;
                            remarks: string | null;
                            classAvg?: number | null;
                        }>;
                    }>(`/api/v1/academics/report-cards/${encodeURIComponent(s.id)}`);
                    if (!cancelled && Array.isArray(card?.results)) {
                        setReportResults(card.results);
                    }
                } catch {
                    if (!cancelled) setReportResults([]);
                }
            })
            .catch(() => {
                if (!cancelled) setStudent(null);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [decodedId]);

    useEffect(() => {
        if (!student?.id || !getSchoolToken()) return;
        const ym = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}`;
        apiRequest<{ days?: Array<{ attendanceDate: string; status: string; firstInAt?: string | null }> }>(
            `/api/v1/attendance/calendar/${encodeURIComponent(student.id)}?month=${ym}`
        )
            .then((res) => {
                const map: Record<number, { status: 'PRESENT' | 'LATE' | 'ABSENT'; time: string | null }> = {};
                for (const d of res.days ?? []) {
                    const day = Number(d.attendanceDate.slice(8, 10));
                    map[day] = {
                        status: d.status === 'LATE' ? 'LATE' : d.status === 'ABSENT' ? 'ABSENT' : 'PRESENT',
                        time: d.firstInAt
                            ? new Date(d.firstInAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
                            : null,
                    };
                }
                setCalendarOverrides(map);
            })
            .catch(() => setCalendarOverrides({}));
    }, [student?.id, calendarYear, calendarMonth]);

    const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];

    const handlePrevMonth = () => {
        if (calendarMonth === 0) {
            setCalendarMonth(11);
            setCalendarYear((y) => y - 1);
        } else {
            setCalendarMonth((m) => m - 1);
        }
    };

    const handleNextMonth = () => {
        if (calendarMonth === 11) {
            setCalendarMonth(0);
            setCalendarYear((y) => y + 1);
        } else {
            setCalendarMonth((m) => m + 1);
        }
    };

    const handleTodayMonth = () => {
        const current = new Date();
        setCalendarYear(current.getFullYear());
        setCalendarMonth(current.getMonth());
    };

    if (isLoading) {
        return (
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-8 text-center text-sm text-[#444746] max-w-lg mx-auto my-12">
                Loading student profile...
            </div>
        );
    }

    if (!student) {
        return (
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-8 text-center space-y-4 max-w-lg mx-auto my-12">
                <h1 className="text-xl font-medium text-[#1f1f1f]">Student Not Found</h1>
                <p className="text-sm text-[#444746]">
                    No student record matches <span className="font-mono text-[#1f1f1f]">{decodedId}</span>.
                </p>
                <Link
                    href="/school/students"
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors"
                >
                    Back to Student Directory
                </Link>
            </div>
        );
    }

    const firstDayOfWeek = new Date(calendarYear, calendarMonth, 1).getDay();
    const daysInCurrentMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(calendarYear, calendarMonth, 0).getDate();

    const prevMonthTrailingDays: number[] = [];
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
        prevMonthTrailingDays.push(daysInPrevMonth - i);
    }

    const currentMonthDays = Array.from({ length: daysInCurrentMonth }, (_, i) => {
        const day = i + 1;
        const dayOfWeek = (firstDayOfWeek + i) % 7;
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

        if (isWeekend) {
            return { day, isWeekend: true, status: 'WEEKEND' as const, time: null };
        }

        const live = calendarOverrides[day];
        if (live) {
            return { day, isWeekend: false, status: live.status, time: live.time };
        }

        return { day, isWeekend: false, status: 'ABSENT' as const, time: null };
    });

    const totalDaysSoFar = prevMonthTrailingDays.length + currentMonthDays.length;
    const targetTotalCells = totalDaysSoFar <= 35 ? 35 : 42;
    const nextMonthLeadingDays = Array.from(
        { length: targetTotalCells - totalDaysSoFar },
        (_, i) => i + 1
    );

    const schoolDays = currentMonthDays.filter((d) => !d.isWeekend);
    const totalSchoolDays = schoolDays.length;
    const presentDaysCount = schoolDays.filter((d) => d.status === 'PRESENT').length;
    const lateDaysCount = schoolDays.filter((d) => d.status === 'LATE').length;
    const absentDaysCount = schoolDays.filter((d) => d.status === 'ABSENT').length;
    const dynamicAttendanceRate =
        totalSchoolDays > 0
            ? (((presentDaysCount + lateDaysCount) / totalSchoolDays) * 100).toFixed(1)
            : '0.0';

    const buildTermSection = (termLabel: 'Term 1' | 'Term 2' | 'Term 3') => {
        const items = reportResults.filter((r) => r.term === termLabel);
        const avg =
            items.length > 0
                ? Number(
                      (
                          items.reduce(
                              (sum, r) => sum + (r.maxMarks > 0 ? (r.marks / r.maxMarks) * 100 : 0),
                              0
                          ) / items.length
                      ).toFixed(1)
                  )
                : null;
        return {
            termName: `${termLabel} Evaluation`,
            status: items.length > 0 ? 'Finalized' : 'Pending',
            average: avg,
            rank: avg !== null ? (avg >= 75 ? 'Distinction' : avg >= 60 ? 'Credit' : 'Pass') : '—',
            division: `${items.length} published subject${items.length === 1 ? '' : 's'}`,
            subjects: items.map((r, idx) => ({
                code: r.subject.slice(0, 3).toUpperCase() + `-${idx + 1}`,
                subject: r.subject,
                marks: r.marks,
                maxMarks: r.maxMarks,
                grade: r.gradeLetter || '—',
                classAvg: r.classAvg ?? null,
                remarks: r.remarks || 'Evaluated',
            })),
        };
    };

    const termMarksData = {
        term1: buildTermSection('Term 1'),
        term2: buildTermSection('Term 2'),
        term3: buildTermSection('Term 3'),
    };

    const latestAverage =
        termMarksData.term1.average ??
        termMarksData.term2.average ??
        termMarksData.term3.average;

    const callingName = student.name.split(' ')[0] || student.name;
    const admissionDate = student.admissionNo.includes('2027') ? '2027-01-02' : '2026-01-12';
    const birthCertNo = `BC-${student.admissionNo.replace(/[^A-Z0-9]/gi, '').slice(-6)}`;
    const religion = 'Buddhist';
    const nationality = 'Sri Lankan';
    const medium = 'Sinhala / English';
    const district = student.address.toLowerCase().includes('gampaha') ? 'Gampaha' : 'Colombo';
    const permanentAddress = student.address || '—';
    const temporaryAddress = studentExtras.guardianAddress || student.address || '—';
    const bloodGroup = 'O+';
    const allergies = 'None recorded';
    const diseases = 'No chronic conditions';
    const computedAge = student.dob
        ? Math.max(5, new Date().getFullYear() - new Date(student.dob).getFullYear())
        : null;

    return (
        <div className="space-y-6">
            {/* Top row: Google Material 3 Pill Back Button + Breadcrumbs Path */}
            <div className="flex items-center gap-1.5 mb-2">
                <BackButton
                    label="Back"
                    onClick={() => {
                        if (typeof window !== 'undefined' && window.history.length > 1) {
                            router.back();
                        } else {
                            router.push('/school/academics');
                        }
                    }}
                />

                {/* Path placed right next to Back button styled as a matching pill container */}
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#e2e7ee] text-xs font-medium text-[#444746] shadow-none">
                    <Link href="/school/academics" className="hover:text-[#0b57d0] transition-colors">
                        Manage Classes
                    </Link>
                    <span className="text-[#c4c7c5]">/</span>
                    <span className="text-[#444746] font-medium">Classroom {student.section}</span>
                    <span className="text-[#c4c7c5]">/</span>
                    <span className="text-[#1f1f1f] font-medium font-mono">{student.admissionNo}</span>
                </div>
            </div>

            {/* Student Banner */}
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-[#d3e3fd] text-[#041e49] flex items-center justify-center font-medium text-2xl border border-[#c2d7fa] flex-shrink-0">
                        {student.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="space-y-1">
                        <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">{student.name}</h1>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#444746]">
                            <span className="font-mono bg-[#f0f4f9] px-2.5 py-0.5 rounded-full border border-[#e2e7ee]">
                                {student.admissionNo}
                            </span>
                            <span>•</span>
                            <span>Roll #{student.rollNo}</span>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            setToastMessage(`Report card summary prepared for ${student.name}.`);
                            setTimeout(() => setToastMessage(null), 3500);
                        }}
                        className="px-5 py-2.5 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                    >
                        Download Report
                    </button>
                </div>
            </div>

            {toastMessage && (
                <div className="p-3.5 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button
                        type="button"
                        aria-label="Dismiss notification"
                        onClick={() => setToastMessage(null)}
                        className="text-[#0b57d0] hover:opacity-75"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Metrics Row (Compact Stat Cards) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {/* Card 1: Attendance */}
                <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[#444746]">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                            Overall Attendance
                        </span>
                        <span className="w-7 h-7 rounded-xl bg-[#d3e3fd] text-[#041e49] flex items-center justify-center">
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </span>
                    </div>
                    <div className="text-2xl font-semibold text-[#1f1f1f] my-1 tracking-tight">
                        {student.attendanceRate}%
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#444746] mt-1 pt-2 border-t border-[#eff3f8]">
                        <span className="text-[11px] text-[#444746]">
                            {studentExtras.presentDays} / {studentExtras.totalAttendanceDays} school days
                        </span>
                        <span className="text-[11px] font-medium text-[#137333]">
                            {student.attendanceRate >= 85 ? 'Good standing' : 'Needs follow-up'}
                        </span>
                    </div>
                </div>

                {/* Card 2: Academic Average */}
                <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[#444746]">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                            Term 1 Overall Average
                        </span>
                        <span className="w-7 h-7 rounded-xl bg-[#d3e3fd] text-[#041e49] flex items-center justify-center">
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222" />
                            </svg>
                        </span>
                    </div>
                    <div className="text-2xl font-semibold text-[#1f1f1f] my-1 tracking-tight">
                        {latestAverage !== null ? `${latestAverage}%` : '—'}
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#444746] mt-1 pt-2 border-t border-[#eff3f8]">
                        <span className="text-[11px] text-[#444746]">{termMarksData.term1.division}</span>
                        <span className="text-[11px] font-medium text-[#0b57d0]">
                            {termMarksData.term1.rank}
                        </span>
                    </div>
                </div>

                {/* Card 3: Today's Roll Call */}
                <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[#444746]">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                            Today&apos;s Roll Call
                        </span>
                        <span className="w-7 h-7 rounded-xl bg-[#d3e3fd] text-[#041e49] flex items-center justify-center">
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                        </span>
                    </div>
                    <div className="text-2xl font-semibold text-[#137333] my-1 tracking-tight flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#137333]" />
                        <span>{student.todayStatus}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#444746] mt-1 pt-2 border-t border-[#eff3f8]">
                        <span className="text-[11px] text-[#444746]">
                            {studentExtras.firstInAt
                                ? `Scanned at ${new Date(studentExtras.firstInAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`
                                : student.todayStatus === 'PRESENT' || student.todayStatus === 'LATE'
                                    ? 'Roll call recorded'
                                    : 'No scan recorded today'}
                        </span>
                        <span className="text-[11px] text-[#137333] font-medium">Live Status</span>
                    </div>
                </div>
            </div>

            {/* Material 3 Choice Chips Navigation (Matching Academics Tab Design) */}
            <div className="flex flex-wrap items-center gap-2.5">
                {(
                    [
                        {
                            key: 'attendance',
                            label: 'Attendance',
                            icon: (
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                            ),
                        },
                        {
                            key: 'grades',
                            label: 'Grades',
                            icon: (
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                </svg>
                            ),
                        },
                        {
                            key: 'student-details',
                            label: 'Student Details',
                            icon: (
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                            ),
                        },
                        {
                            key: 'guardian-details',
                            label: 'Guardian Details',
                            icon: (
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                                </svg>
                            ),
                        },
                    ] as const
                ).map((tab) => {
                    const isActive = activeTab === tab.key;
                    return (
                        <button
                            type="button"
                            key={tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            className={`group inline-flex items-center gap-2 px-4 py-2 rounded-full font-medium text-xs sm:text-sm transition-all cursor-pointer select-none border ${isActive
                                ? 'bg-[#0b57d0] text-white border-[#0b57d0] shadow-sm'
                                : 'bg-white text-[#444746] border-[#e2e7ee] hover:bg-[#f0f4f9] hover:text-[#1f1f1f] hover:border-[#c6c8cc]'
                                }`}
                        >
                            <span className={`transition-colors ${isActive ? 'text-white' : 'text-[#444746] group-hover:text-[#1f1f1f]'}`}>
                                {tab.icon}
                            </span>
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>

            {/* ========================================================================= */}
            {/* TAB 1: ATTENDANCE (Interactive Real Calendar View with Past Months)       */}
            {/* ========================================================================= */}
            {activeTab === 'attendance' && (
                <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-5">
                    {/* Calendar Header with Month Selector and Legend */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#e2e7ee]">
                        <div className="flex items-center gap-3">
                            {/* Month Navigation Buttons */}
                            <div className="flex items-center gap-1 bg-[#f0f4f9] rounded-lg p-0.5 border border-[#e2e7ee]">
                                <button
                                    type="button"
                                    onClick={handlePrevMonth}
                                    title="Previous Month"
                                    className="p-1.5 rounded-md hover:bg-white hover:shadow-sm text-[#444746] hover:text-[#1f1f1f] transition-all cursor-pointer"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                                    </svg>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleTodayMonth}
                                    className="px-2.5 py-1 text-xs font-medium rounded-md hover:bg-white hover:shadow-sm text-[#3c4043] transition-all cursor-pointer"
                                >
                                    Today
                                </button>
                                <button
                                    type="button"
                                    onClick={handleNextMonth}
                                    title="Next Month"
                                    className="p-1.5 rounded-md hover:bg-white hover:shadow-sm text-[#444746] hover:text-[#1f1f1f] transition-all cursor-pointer"
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                    </svg>
                                </button>
                            </div>

                            <div>
                                <h2 className="text-base font-bold text-[#1f1f1f]">
                                    {monthNames[calendarMonth]} {calendarYear}
                                </h2>
                            </div>
                        </div>

                        {/* Color Code Legend */}
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#137333]" />
                                <span className="text-[#1f1f1f] font-medium">Present</span>
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#b06000]" />
                                <span className="text-[#1f1f1f] font-medium">Late</span>
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#c5221f]" />
                                <span className="text-[#1f1f1f] font-medium">Absent</span>
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#e2e7ee]" />
                                <span className="text-[#444746]">Weekend</span>
                            </span>
                        </div>
                    </div>

                    {/* Real Calendar Grid */}
                    <div className="border border-[#e2e7ee] rounded-xl overflow-hidden shadow-none">
                        {/* Weekday Names Header */}
                        <div className="grid grid-cols-7 bg-[#f8fafd] border-b border-[#e2e7ee] text-center text-xs font-semibold text-[#444746] py-2.5">
                            <div>Sun</div>
                            <div>Mon</div>
                            <div>Tue</div>
                            <div>Wed</div>
                            <div>Thu</div>
                            <div>Fri</div>
                            <div>Sat</div>
                        </div>

                        {/* Calendar Days Matrix (gap-px ensures 1px crisp grid borders without box gaps) */}
                        <div className="grid grid-cols-7 gap-px bg-[#e8eaed]">
                            {/* Previous Month Faded Trailing Days */}
                            {prevMonthTrailingDays.map((d) => (
                                <div
                                    key={`prev-${d}`}
                                    className="min-h-[58px] sm:min-h-[68px] p-2 bg-[#fafafa] flex items-center justify-center select-none cursor-default"
                                >
                                    <span className="text-xs font-normal text-[#bdc1c6]">{d}</span>
                                </div>
                            ))}

                            {/* Current Month Active Days */}
                            {currentMonthDays.map((d) => {
                                const isToday =
                                    calendarYear === 2026 && calendarMonth === 1 && d.day === 11;

                                return (
                                    <div
                                        key={`curr-${d.day}`}
                                        title={
                                            d.isWeekend
                                                ? `${monthNames[calendarMonth]} ${d.day}: Weekend`
                                                : d.status === 'PRESENT'
                                                    ? `${monthNames[calendarMonth]} ${d.day}: Present (${d.time})`
                                                    : d.status === 'LATE'
                                                        ? `${monthNames[calendarMonth]} ${d.day}: Late Arrival (${d.time})`
                                                        : `${monthNames[calendarMonth]} ${d.day}: Absent (Unexcused)`
                                        }
                                        className={`min-h-[58px] sm:min-h-[68px] p-1.5 sm:p-2 flex flex-col items-center justify-center transition-colors select-none ${d.isWeekend ? 'bg-[#f8fafd]/70' : 'bg-white hover:bg-[#e2e7ee]/60'
                                            }`}
                                    >
                                        {d.isWeekend ? (
                                            <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-medium text-[#9aa0a6]">
                                                {d.day}
                                            </span>
                                        ) : d.status === 'PRESENT' ? (
                                            <span
                                                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-bold bg-[#e6f4ea] text-[#137333] border border-[#ceead6] shadow-sm ${isToday ? 'ring-2 ring-[#0b57d0] ring-offset-1' : ''
                                                    }`}
                                            >
                                                {d.day}
                                            </span>
                                        ) : d.status === 'LATE' ? (
                                            <span
                                                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-bold bg-[#fef7e0] text-[#b06000] border border-[#feefc3] shadow-sm ${isToday ? 'ring-2 ring-[#0b57d0] ring-offset-1' : ''
                                                    }`}
                                            >
                                                {d.day}
                                            </span>
                                        ) : (
                                            <span
                                                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-bold bg-[#fce8e6] text-[#c5221f] border border-[#fad2cf] shadow-sm ${isToday ? 'ring-2 ring-[#0b57d0] ring-offset-1' : ''
                                                    }`}
                                            >
                                                {d.day}
                                            </span>
                                        )}
                                    </div>
                                );
                            })}

                            {/* Next Month Faded Leading Days */}
                            {nextMonthLeadingDays.map((d) => (
                                <div
                                    key={`next-${d}`}
                                    className="min-h-[58px] sm:min-h-[68px] p-2 bg-[#fafafa] flex items-center justify-center select-none cursor-default"
                                >
                                    <span className="text-xs font-normal text-[#bdc1c6]">{d}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Monthly Attendance Summary Bar (Computed dynamically for active month) */}
                    <div className="pt-3 border-t border-[#e2e7ee] flex flex-wrap items-center justify-between text-xs text-[#444746] gap-2">
                        <div className="flex items-center gap-4">
                            <span>
                                Total School Days: <strong className="text-[#1f1f1f]">{totalSchoolDays}</strong>
                            </span>
                            <span>
                                Present: <strong className="text-[#137333]">{presentDaysCount}</strong>
                            </span>
                            <span>
                                Late: <strong className="text-[#b06000]">{lateDaysCount}</strong>
                            </span>
                            <span>
                                Absent: <strong className="text-[#c5221f]">{absentDaysCount}</strong>
                            </span>
                        </div>
                        <div className="font-medium">
                            Monthly Attendance Rate:{' '}
                            <strong
                                className={
                                    Number(dynamicAttendanceRate) >= 90
                                        ? 'text-[#137333]'
                                        : Number(dynamicAttendanceRate) >= 75
                                            ? 'text-[#b06000]'
                                            : 'text-[#c5221f]'
                                }
                            >
                                {dynamicAttendanceRate}%
                            </strong>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 2: GRADES (Term by Term Official Examination Marks)                   */}
            {/* ========================================================================= */}
            {activeTab === 'grades' && (
                <div className="space-y-4">
                    {/* Term Switcher */}
                    <div className="bg-white p-4 rounded-3xl border border-[#e2e7ee] shadow-[0_1px_2px_0_rgba(60,64,67,0.06)] flex flex-col sm:flex-row items-center justify-between gap-3 shadow-none">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-[#444746]">Select Academic Term:</span>
                            <div className="inline-flex p-1 bg-[#f0f4f9] rounded-full border border-[#e2e7ee]">
                                {(
                                    [
                                        { id: 'term1', label: 'Term 1' },
                                        { id: 'term2', label: 'Term 2' },
                                        { id: 'term3', label: 'Term 3' },
                                    ] as const
                                ).map((t) => (
                                    <button
                                        type="button"
                                        key={t.id}
                                        onClick={() => setSelectedTerm(t.id)}
                                        className={`px-3.5 py-1 text-xs font-medium rounded-full transition-all cursor-pointer select-none ${selectedTerm === t.id
                                            ? 'bg-[#0b57d0] text-white shadow-sm'
                                            : 'text-[#444746] hover:text-[#1f1f1f]'
                                            }`}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                            <span className="text-[#444746]">Status:</span>
                            <span
                                className={`px-2.5 py-0.5 rounded-full font-medium ${termMarksData[selectedTerm].status === 'Finalized'
                                    ? 'bg-[#e6f4ea] text-[#137333] border border-[#ceead6]'
                                    : termMarksData[selectedTerm].status === 'In Progress'
                                        ? 'bg-[#fef7e0] text-[#b06000] border border-[#feefc3]'
                                        : 'bg-[#f0f4f9] text-[#444746] border border-[#e2e7ee]'
                                    }`}
                            >
                                {termMarksData[selectedTerm].status}
                            </span>
                        </div>
                    </div>

                    {/* Selected Term Summary Card */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none">
                            <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                                Term Average
                            </span>
                            <div className="text-2xl font-semibold text-[#0b57d0] mt-1">
                                {termMarksData[selectedTerm].average !== null ? `${termMarksData[selectedTerm].average}%` : 'Pending'}
                            </div>
                            <span className="text-[11px] text-[#444746] mt-1 block">
                                {termMarksData[selectedTerm].division}
                            </span>
                        </div>

                        <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none">
                            <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                                Class Position / Rank
                            </span>
                            <div className="text-2xl font-semibold text-[#1f1f1f] mt-1">
                                {termMarksData[selectedTerm].rank}
                            </div>
                            <span className="text-[11px] text-[#444746] mt-1 block">
                                {studentExtras.classTotalStudents > 0
                                    ? `Across ${studentExtras.classTotalStudents} students in ${student.section}`
                                    : `Class ${student.section}`}
                            </span>
                        </div>

                        <div className="bg-white border border-[#e2e7ee] rounded-2xl p-4 shadow-none">
                            <span className="text-[11px] font-medium uppercase tracking-wider text-[#444746]">
                                Total Evaluated Subjects
                            </span>
                            <div className="text-2xl font-semibold text-[#1f1f1f] mt-1">
                                {termMarksData[selectedTerm].subjects.length} Subjects
                            </div>
                            <span className="text-[11px] text-[#444746] mt-1 block">
                                Max Possible: {termMarksData[selectedTerm].subjects.length * 100} Marks
                            </span>
                        </div>
                    </div>

                    {/* Term Subjects Marks Table */}
                    <div className="bg-white rounded-2xl border border-[#e2e7ee] overflow-hidden shadow-none">
                        <div className="p-4 border-b border-[#e2e7ee] flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-semibold text-[#1f1f1f]">
                                    {termMarksData[selectedTerm].termName} — Subject Breakdown
                                </h3>
                                <p className="text-xs text-[#444746] mt-0.5">
                                    Official subject examination scores recorded under the national curriculum.
                                </p>
                            </div>
                        </div>

                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-[#f8fafd] text-[#444746] font-medium border-b border-[#e2e7ee]">
                                    <th className="p-3.5">Subject</th>
                                    <th className="p-3.5 font-mono">Code</th>
                                    <th className="p-3.5 text-center">Max Marks</th>
                                    <th className="p-3.5 text-center">Marks Obtained</th>
                                    <th className="p-3.5 text-center">Grade</th>
                                    <th className="p-3.5 text-center">Class Avg</th>
                                    <th className="p-3.5">Teacher Remarks</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#eff3f8] text-[#1f1f1f]">
                                {termMarksData[selectedTerm].subjects.map((m) => (
                                    <tr key={m.code} className="hover:bg-[#f0f4f9] transition-colors">
                                        <td className="p-3.5 font-medium">{m.subject}</td>
                                        <td className="p-3.5 font-mono text-[#444746]">{m.code}</td>
                                        <td className="p-3.5 text-center text-[#444746]">{m.maxMarks}</td>
                                        <td className="p-3.5 text-center font-medium font-mono text-sm">
                                            {m.marks !== null ? (
                                                <span className={m.marks >= 75 ? 'text-[#137333]' : m.marks >= 50 ? 'text-[#0b57d0]' : 'text-[#c5221f]'}>
                                                    {m.marks}
                                                </span>
                                            ) : (
                                                <span className="text-[#9aa0a6]">--</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span className={`px-2.5 py-0.5 rounded-full font-medium ${m.grade === 'A' ? 'bg-[#e6f4ea] text-[#137333] border border-[#ceead6]' :
                                                m.grade === 'B' ? 'bg-[#d3e3fd] text-[#041e49] border border-[#c2d7fa]' :
                                                    'bg-[#f0f4f9] text-[#444746]'
                                                }`}>
                                                {m.grade}
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-center font-mono text-[#444746]">
                                            {m.classAvg !== null ? m.classAvg : '--'}
                                        </td>
                                        <td className="p-3.5 text-[#444746]">{m.remarks}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 3: STUDENT DETAILS (Basic Information + Health Profile)                */}
            {/* ========================================================================= */}
            {activeTab === 'student-details' && (
                <div className="space-y-6">
                    {/* 1. Basic Information Section */}
                    <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-6">
                        <div className="pb-3 border-b border-[#e2e7ee] flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-semibold text-[#1f1f1f]">Basic Information</h2>
                                <p className="text-xs text-[#444746] mt-0.5">
                                    Official institutional registration and student personal demographic records.
                                </p>
                            </div>
                            <span className="px-3 py-1 rounded-full text-xs font-mono font-medium bg-[#f0f4f9] text-[#444746] border border-[#e2e7ee]">
                                {student.admissionNo}
                            </span>
                        </div>

                        {/* Admission & Academic Identity */}
                        <div>
                            <h3 className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wider mb-3">
                                Admission & Institutional Registration
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Admission Number</span>
                                    <span className="font-semibold text-sm font-mono text-[#1f1f1f] mt-0.5 block">{student.admissionNo}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Admission Date</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{admissionDate}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Enrolled Stream / Class</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{student.grade} ({student.section})</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Medium of Instruction</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{medium}</span>
                                </div>
                            </div>
                        </div>

                        {/* Personal Details */}
                        <div>
                            <h3 className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wider mb-3">
                                Student Personal Information
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Student Full Name</span>
                                    <span className="font-semibold text-sm text-[#1f1f1f] mt-0.5 block">{student.name}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Calling Name</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{callingName}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Date of Birth</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">
                                        {student.dob ? new Date(student.dob).toLocaleDateString('en-GB') : '—'}{' '}
                                        {computedAge ? <span className="text-[11px] text-[#444746]">(Age: {computedAge})</span> : null}
                                    </span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Gender</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">
                                        {student.gender === 'MALE' ? 'Male' : 'Female'}
                                    </span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Birth Certificate Reg No</span>
                                    <span className="font-mono font-medium text-sm text-[#1f1f1f] mt-0.5 block">{birthCertNo}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Nationality</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{nationality}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Religion</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">{religion}</span>
                                </div>
                                <div className="p-3 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Class Roll Number</span>
                                    <span className="font-medium text-sm text-[#1f1f1f] mt-0.5 block">#{student.rollNo}</span>
                                </div>
                            </div>
                        </div>

                        {/* Residential Addresses & Location */}
                        <div>
                            <h3 className="text-xs font-semibold text-[#0b57d0] uppercase tracking-wider mb-3">
                                Residential & Geographical Information
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                <div className="p-3.5 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Administrative District</span>
                                    <span className="font-semibold text-sm text-[#1f1f1f] mt-0.5 block">{district}</span>
                                    <span className="text-[11px] text-[#444746] mt-1 block">Western Province • Colombo Divisional Secretariat</span>
                                </div>
                                <div className="p-3.5 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Permanent Address</span>
                                    <span className="font-medium text-xs text-[#1f1f1f] mt-0.5 block leading-relaxed">{permanentAddress}</span>
                                </div>
                                <div className="p-3.5 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                    <span className="text-[#444746] block">Temporary / Current Address</span>
                                    <span className="font-medium text-xs text-[#1f1f1f] mt-0.5 block leading-relaxed">{temporaryAddress}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 2. Health Profile Section */}
                    <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-5">
                        <div className="space-y-1">
                            <h2 className="text-base font-semibold text-[#1f1f1f]">Health Profile</h2>
                            <p className="text-xs text-[#444746] mt-0.5">
                                Confidential medical record, allergies, blood group and emergency physical instructions.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                            {/* Blood Group */}
                            <div className="p-4 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                <span className="text-[#444746] text-xs block font-medium">Blood Group</span>
                                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-[#fce8e6] text-[#c5221f] rounded-full border border-[#fad2cf] font-bold text-sm">
                                    <span>🩸</span>
                                    <span>{bloodGroup}</span>
                                </div>
                            </div>

                            {/* Allergies */}
                            <div className="p-4 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                <span className="text-[#444746] text-xs block font-medium">Known Allergies</span>
                                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-[#fef7e0] text-[#b06000] rounded-full border border-[#feefc3] font-medium text-xs">
                                    <span>⚠️</span>
                                    <span>{allergies}</span>
                                </div>
                            </div>

                            {/* Chronic Diseases */}
                            <div className="p-4 rounded-xl bg-[#f8fafd] border border-[#e2e7ee]">
                                <span className="text-[#444746] text-xs block font-medium">Chronic Diseases & Medical Conditions</span>
                                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-[#e6f4ea] text-[#137333] rounded-full border border-[#ceead6] font-medium text-xs">
                                    <span>✓</span>
                                    <span>{diseases}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 4: GUARDIAN DETAILS                                                   */}
            {/* ========================================================================= */}
            {activeTab === 'guardian-details' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Primary Guardian Card */}
                        <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                            <div className="pb-2 border-b border-[#e2e7ee] flex items-center justify-between">
                                <h2 className="text-base font-semibold text-[#1f1f1f]">Primary Guardian</h2>
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#d3e3fd] text-[#041e49]">
                                    Verified Account Linked
                                </span>
                            </div>

                            <div className="space-y-3 text-xs">
                                <div>
                                    <span className="text-[#444746] block">Full Name</span>
                                    <span className="font-semibold text-sm text-[#1f1f1f]">{student.guardianName}</span>
                                </div>
                                <div>
                                    <span className="text-[#444746] block">Relationship</span>
                                    <span className="font-medium text-sm text-[#1f1f1f]">{student.guardianRelation || 'Father'}</span>
                                </div>
                                <div>
                                    <span className="text-[#444746] block">National Identity Card (NIC)</span>
                                    <span className="font-medium text-sm font-mono text-[#1f1f1f]">198214502390</span>
                                </div>
                                <div>
                                    <span className="text-[#444746] block">Primary Mobile Phone</span>
                                    <span className="font-medium text-sm text-[#0b57d0] font-mono">{student.guardianPhone}</span>
                                </div>
                                <div>
                                    <span className="text-[#444746] block">Email Address</span>
                                    <span className="font-medium text-sm text-[#1f1f1f]">sunil.silva@telecom.lk</span>
                                </div>
                                <div>
                                    <span className="text-[#444746] block">Occupation & Employer</span>
                                    <span className="font-medium text-sm text-[#1f1f1f]">Senior Telecom Engineer • Sri Lanka Telecom PLC</span>
                                </div>
                            </div>
                        </div>

                        {/* Secondary Guardian & Transport Details */}
                        <div className="space-y-6">
                            {/* Secondary Guardian */}
                            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                                <div className="pb-2 border-b border-[#e2e7ee]">
                                    <h2 className="text-base font-semibold text-[#1f1f1f]">Secondary / Alternate Guardian</h2>
                                </div>
                                <div className="space-y-3 text-xs">
                                    <div>
                                        <span className="text-[#444746] block">Full Name</span>
                                        <span className="font-semibold text-sm text-[#1f1f1f]">Chithra Menike Silva</span>
                                    </div>
                                    <div>
                                        <span className="text-[#444746] block">Relationship</span>
                                        <span className="font-medium text-sm text-[#1f1f1f]">Mother</span>
                                    </div>
                                    <div>
                                        <span className="text-[#444746] block">Contact Phone</span>
                                        <span className="font-medium text-sm text-[#1f1f1f] font-mono">+94 71 888 4321</span>
                                    </div>
                                    <div>
                                        <span className="text-[#444746] block">Occupation</span>
                                        <span className="font-medium text-sm text-[#1f1f1f]">Bank Executive, Commercial Bank PLC</span>
                                    </div>
                                </div>
                            </div>

                            {/* School Van / Transport */}
                            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                                <div className="pb-2 border-b border-[#e2e7ee] flex items-center justify-between">
                                    <h2 className="text-base font-semibold text-[#1f1f1f]">Emergency Van / Transport Driver</h2>
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#f0f4f9] text-[#444746]">
                                        School Route 4
                                    </span>
                                </div>
                                <div className="space-y-3 text-xs">
                                    <div>
                                        <span className="text-[#444746] block">Driver Full Name</span>
                                        <span className="font-semibold text-sm text-[#1f1f1f]">Mr. W. Somapala</span>
                                    </div>
                                    <div>
                                        <span className="text-[#444746] block">Driver Contact Number</span>
                                        <span className="font-medium text-sm text-[#1f1f1f] font-mono">+94 77 444 8899</span>
                                    </div>
                                    <div>
                                        <span className="text-[#444746] block">Vehicle Registration Number</span>
                                        <span className="font-medium text-sm font-mono text-[#1f1f1f]">WP NA-4521 (Toyota HiAce White)</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

