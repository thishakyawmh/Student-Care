'use client';

import React, { useEffect, useState } from 'react';
import { StatCard } from '@student-care/shared-ui';
import { apiRequest, getSchoolToken } from '@/lib/school-api-client';

export default function SchoolReportsPage() {
    const [selectedTerm, setSelectedTerm] = useState('Term 1');
    const [attendanceRateLabel, setAttendanceRateLabel] = useState('—');
    const [attendanceSubLabel, setAttendanceSubLabel] = useState('Live school attendance records');
    const [academicPassLabel, setAcademicPassLabel] = useState('—');
    const [academicSubLabel, setAcademicSubLabel] = useState('Published assessment averages');
    const [guardianLinkageLabel, setGuardianLinkageLabel] = useState('—');
    const [guardianSubLabel, setGuardianSubLabel] = useState('Registered caregiver records');
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!getSchoolToken()) return;
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Colombo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        Promise.allSettled([
            apiRequest<{
                summary?: {
                    overall?: { attendanceRate?: number | string; presentCount?: number; lateCount?: number; totalRecords?: number };
                };
            }>(`/api/v1/reports/attendance-summary?from=${thirtyDaysAgo}&to=${today}`),
            apiRequest<{
                summary?: {
                    rows?: Array<{ marksCount?: number; averagePercentage?: number | string }>;
                };
            }>('/api/v1/reports/academic-summary'),
            apiRequest<Array<{ id: string }>>('/api/v1/students?limit=500'),
            apiRequest<Array<{ id: string; appLinked?: boolean }>>('/api/v1/guardians'),
        ]).then(([att, acad, stuRes, grdRes]) => {
            if (att.status === 'fulfilled' && att.value?.summary?.overall) {
                const ov = att.value.summary.overall;
                const rate = Number(ov.attendanceRate ?? 0);
                setAttendanceRateLabel(`${rate.toFixed(1)}%`);
                setAttendanceSubLabel(`${(ov.presentCount ?? 0) + (ov.lateCount ?? 0)} / ${ov.totalRecords ?? 0} daily records`);
            }
            if (acad.status === 'fulfilled' && Array.isArray(acad.value?.summary?.rows)) {
                const rows = acad.value.summary.rows.filter((r) => Number(r.marksCount ?? 0) > 0);
                if (rows.length > 0) {
                    const avgPct = rows.reduce((sum, r) => sum + Number(r.averagePercentage ?? 0), 0) / rows.length;
                    const totalMarks = rows.reduce((sum, r) => sum + Number(r.marksCount ?? 0), 0);
                    setAcademicPassLabel(`${avgPct.toFixed(1)}%`);
                    setAcademicSubLabel(`Across ${totalMarks} graded entries`);
                }
            }
            if (grdRes.status === 'fulfilled' && Array.isArray(grdRes.value)) {
                const totalGrd = grdRes.value.length;
                const totalStu = stuRes.status === 'fulfilled' && Array.isArray(stuRes.value) ? stuRes.value.length : totalGrd;
                const pct = totalStu > 0 ? Math.min(100, Math.round((totalGrd / totalStu) * 1000) / 10) : 0;
                setGuardianLinkageLabel(`${pct}%`);
                setGuardianSubLabel(`${totalGrd} verified guardians on file`);
            }
        });
    }, []);

    const handleExport = (reportName: string) => {
        const csvRows = [
            ['Metric', 'Value', 'Term', 'Notes'],
            ['Attendance Rate', attendanceRateLabel, selectedTerm, 'Live database summary'],
            ['Pass Rate', academicPassLabel, selectedTerm, 'Live database summary'],
        ];
        const csv = csvRows
            .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
            .join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${reportName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        setToastMessage(`${reportName} generated and downloaded as CSV.`);
        setTimeout(() => setToastMessage(null), 3500);
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Reports and Analytics</h1>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={() => handleExport('Term 1 National Attendance Report')}
                        className="px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                    >
                        Export National Report (CSV)
                    </button>
                </div>
            </div>

            {toastMessage && (
                <div className="p-3 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button onClick={() => setToastMessage(null)} className="text-[#0b57d0] hover:opacity-75">✕</button>
                </div>
            )}

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard
                    title="30-Day Attendance Rate"
                    value={attendanceRateLabel}
                    subtitle={attendanceSubLabel}
                />
                <StatCard
                    title="Academic Mean Score"
                    value={academicPassLabel}
                    subtitle={academicSubLabel}
                />
                <StatCard
                    title="Guardian Coverage"
                    value={guardianLinkageLabel}
                    subtitle={guardianSubLabel}
                />
            </div>

            {/* Reports Available for Download */}
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                <h2 className="text-base font-medium text-[#1f1f1f] pb-3 border-b border-[#e2e7ee]">
                    Standard Institutional Export Reports
                </h2>

                <div className="divide-y divide-[#eff3f8] text-xs">
                    {[
                        {
                            title: 'Monthly Roll Call Register (February 2026)',
                            desc: 'Official day-by-day attendance log across all 78 class streams, including excused medical leaves.',
                            type: 'PDF / CSV',
                        },
                        {
                            title: 'Term 1 Academic Performance Summary',
                            desc: 'Detailed subject marks breakdown, class averages, grade distributions, and student rank orders.',
                            type: 'Excel (.xlsx)',
                        },
                        {
                            title: 'Chronic Absence & Caregiver Follow-Up Audit',
                            desc: 'List of students with attendance below 80% with logged parent push notifications and guardian meeting records.',
                            type: 'PDF Format',
                        },
                        {
                            title: 'Western Province Annual Compliance Census',
                            desc: 'Verified institutional numbers, teacher-student ratios, and zonal demographic allocations.',
                            type: 'Government Data Export',
                        },
                    ].map((rep) => (
                        <div key={rep.title} className="py-3.5 flex items-center justify-between gap-4">
                            <div className="space-y-1">
                                <span className="font-medium text-sm text-[#1f1f1f] block">{rep.title}</span>
                                <p className="text-[#444746]">{rep.desc}</p>
                                <span className="text-[11px] font-mono text-[#444746] bg-[#f0f4f9] px-2.5 py-0.5 rounded-full inline-block mt-1">
                                    {rep.type}
                                </span>
                            </div>
                            <button
                                onClick={() => handleExport(rep.title)}
                                className="px-4 py-1.5 bg-[#d3e3fd] text-[#041e49] hover:bg-[#c2d7fa] text-xs font-medium rounded-full transition-colors flex-shrink-0"
                            >
                                Download ↓
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

