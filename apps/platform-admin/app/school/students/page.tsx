'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { DataTable, Column, StatusChip, InputField } from '@student-care/shared-ui';
import { StudentRecord } from '@/lib/types/school-types';
import { apiRequest, getSchoolToken } from '@/lib/school-api-client';

export default function StudentsDirectoryPage() {
    const [students, setStudents] = useState<StudentRecord[]>([]);
    const [search, setSearch] = useState('');
    const [selectedGrade, setSelectedGrade] = useState('ALL');
    const [divisionFilter, setDivisionFilter] = useState<'ALL' | 'PRIMARY' | 'SECONDARY' | 'TERTIARY'>('ALL');
    const [showAddModal, setShowAddModal] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 8;

    // Add Student Form State
    const [classStreams, setClassStreams] = useState<Array<{ id: string; gradeName: string; section: string; classTeacherName?: string | null }>>([]);
    const [selectedClassStreamId, setSelectedClassStreamId] = useState('');
    const [newName, setNewName] = useState('');
    const [newAdmissionNo, setNewAdmissionNo] = useState('');
    const [newGrade, setNewGrade] = useState('Grade 04');
    const [newSection, setNewSection] = useState('04B');
    const [newGuardianName, setNewGuardianName] = useState('');
    const [newGuardianPhone, setNewGuardianPhone] = useState('');
    const [newGuardianNic, setNewGuardianNic] = useState('');
    const [newAdmissionDate, setNewAdmissionDate] = useState('');
    const [newMedium, setNewMedium] = useState('Sinhala');
    const [newCallingName, setNewCallingName] = useState('');
    const [newGender, setNewGender] = useState<'MALE' | 'FEMALE'>('MALE');
    const [newDob, setNewDob] = useState('');
    const [newBirthCertNo, setNewBirthCertNo] = useState('');
    const [newNationality, setNewNationality] = useState('Sri Lankan');
    const [newReligion, setNewReligion] = useState('');
    const [newDistrict, setNewDistrict] = useState('');
    const [newAddress, setNewAddress] = useState('');
    const [newTemporaryAddress, setNewTemporaryAddress] = useState('');
    const [newGuardianRelation, setNewGuardianRelation] = useState('Father');
    const [formError, setFormError] = useState('');
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [simulatingKey, setSimulatingKey] = useState<string | null>(null);

    useEffect(() => {
        if (!getSchoolToken()) return;
        Promise.allSettled([
            apiRequest<Array<{ id: string; admissionNo: string; name: string; gender?: string; gradeName?: string; section?: string; rollNo?: number | string; dob?: string; guardianName?: string; guardianPhone?: string; todayStatus?: string; status?: string }>>('/api/v1/students?limit=500'),
            apiRequest<Array<{ id: string; gradeName?: string; section: string; classTeacherName?: string | null }>>('/api/v1/academics/classes'),
        ]).then(([stuRes, clsRes]) => {
            if (stuRes.status === 'fulfilled' && Array.isArray(stuRes.value)) {
                setStudents(
                    stuRes.value.map((s) => ({
                        id: s.id,
                        admissionNo: s.admissionNo,
                        name: s.name,
                        gender: s.gender === 'FEMALE' ? 'FEMALE' : 'MALE',
                        grade: s.gradeName || '—',
                        section: s.section || '—',
                        rollNo: Number(s.rollNo) || 1,
                        dob: s.dob || '',
                        guardianName: s.guardianName || '—',
                        guardianPhone: s.guardianPhone || '—',
                        guardianRelation: 'Guardian',
                        address: '',
                        attendanceRate: 0,
                        todayStatus:
                            s.todayStatus === 'PRESENT'
                                ? 'PRESENT'
                                : s.todayStatus === 'LATE'
                                ? 'LATE'
                                : s.todayStatus === 'EXCUSED'
                                ? 'EXCUSED'
                                : 'ABSENT',
                        status:
                            s.status === 'SUSPENDED'
                                ? 'SUSPENDED'
                                : s.status === 'TRANSFERRED'
                                ? 'TRANSFERRED'
                                : 'ACTIVE',
                    }))
                );
            } else {
                setStudents([]);
            }

            if (clsRes.status === 'fulfilled' && Array.isArray(clsRes.value) && clsRes.value.length > 0) {
                const mappedClasses = clsRes.value.map((c) => ({
                    id: c.id,
                    gradeName: c.gradeName || 'Grade',
                    section: c.section,
                    classTeacherName: c.classTeacherName,
                }));
                setClassStreams(mappedClasses);
                setSelectedClassStreamId(mappedClasses[0].id);
                setNewGrade(mappedClasses[0].gradeName);
                setNewSection(mappedClasses[0].section);
            }
        });
    }, []);

    const filteredStudents = useMemo(() => {
        return students.filter((stu) => {
            const matchesSearch =
                search === '' ||
                stu.name.toLowerCase().includes(search.toLowerCase()) ||
                stu.admissionNo.toLowerCase().includes(search.toLowerCase()) ||
                stu.guardianName.toLowerCase().includes(search.toLowerCase());

            const gradeNum = Number(stu.grade.replace(/\D/g, ''));
            const matchesDivision =
                divisionFilter === 'ALL' ||
                (divisionFilter === 'PRIMARY' && gradeNum >= 1 && gradeNum <= 5) ||
                (divisionFilter === 'SECONDARY' && gradeNum >= 6 && gradeNum <= 11) ||
                (divisionFilter === 'TERTIARY' && gradeNum >= 12 && gradeNum <= 13);
            const matchesGrade =
                selectedGrade === 'ALL' ||
                gradeNum === Number(selectedGrade.replace(/\D/g, ''));

            return matchesSearch && matchesDivision && matchesGrade;
        });
    }, [students, search, selectedGrade, divisionFilter]);

    const totalPages = Math.ceil(filteredStudents.length / itemsPerPage) || 1;
    const paginatedStudents = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return filteredStudents.slice(start, start + itemsPerPage);
    }, [filteredStudents, currentPage]);

    const handleAddStudent = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newName.trim() || !newAdmissionNo.trim() || !newGuardianName.trim() || !newGuardianPhone.trim()) {
            setFormError('Please fill in all required fields.');
            return;
        }

        let createdId = `stu-${Date.now()}`;
        const chosenStream = classStreams.find((c) => c.id === selectedClassStreamId);
        const resolvedGrade = chosenStream?.gradeName || newGrade;
        const resolvedSection = chosenStream?.section || newSection;

        if (getSchoolToken()) {
            try {
                const res = await apiRequest<{ id: string }>('/api/v1/students', {
                    method: 'POST',
                    body: JSON.stringify({
                        name: newName.trim(),
                        admissionNo: newAdmissionNo.trim().toUpperCase(),
                        ...(newAdmissionDate ? { admissionDate: newAdmissionDate } : {}),
                        ...(newMedium.trim() ? { mediumOfInstruction: newMedium.trim() } : {}),
                        ...(newCallingName.trim() ? { callingName: newCallingName.trim() } : {}),
                        gender: newGender,
                        ...(newDob ? { dob: newDob } : {}),
                        ...(newBirthCertNo.trim() ? { birthCertNo: newBirthCertNo.trim() } : {}),
                        ...(newNationality.trim() ? { nationality: newNationality.trim() } : {}),
                        ...(newReligion.trim() ? { religion: newReligion.trim() } : {}),
                        ...(selectedClassStreamId ? { classStreamId: selectedClassStreamId } : {}),
                        ...(newDistrict.trim() ? { district: newDistrict.trim() } : {}),
                        ...(newAddress.trim() ? { address: newAddress.trim() } : {}),
                        ...(newTemporaryAddress.trim() ? { temporaryAddress: newTemporaryAddress.trim() } : {}),
                        guardianName: newGuardianName.trim(),
                        guardianPhone: newGuardianPhone.trim(),
                        guardianRelation: newGuardianRelation,
                        ...(newGuardianNic.trim().length >= 5 ? { guardianNic: newGuardianNic.trim() } : {}),
                    }),
                });
                if (res?.id) createdId = res.id;
            } catch (err) {
                setFormError(err instanceof Error ? err.message : 'Failed to admit student.');
                return;
            }
        }

        const newStudent: StudentRecord = {
            id: createdId,
            admissionNo: newAdmissionNo.trim().toUpperCase(),
            name: newName.trim(),
            gender: newGender,
            grade: resolvedGrade,
            section: resolvedSection,
            rollNo: students.filter((s) => s.section === resolvedSection).length + 1,
            dob: newDob,
            guardianName: newGuardianName.trim(),
            guardianPhone: newGuardianPhone.trim(),
            guardianRelation: newGuardianRelation,
            address: newAddress.trim(),
            attendanceRate: 100,
            todayStatus: 'PRESENT',
            status: 'ACTIVE',
        };

        setStudents([newStudent, ...students]);
        setShowAddModal(false);
        setNewName('');
        setNewAdmissionNo('');
        setNewAdmissionDate('');
        setNewMedium('Sinhala');
        setNewCallingName('');
        setNewGender('MALE');
        setNewDob('');
        setNewBirthCertNo('');
        setNewNationality('Sri Lankan');
        setNewReligion('');
        setNewDistrict('');
        setNewAddress('');
        setNewTemporaryAddress('');
        setNewGuardianRelation('Father');
        setNewGuardianName('');
        setNewGuardianPhone('');
        setNewGuardianNic('');
        setFormError('');
        setToastMessage(`Student ${newStudent.name} admitted successfully.`);
        setTimeout(() => setToastMessage(null), 4000);
    };

    const handleSimulateScan = async (stu: StudentRecord, scanDirection: 'IN' | 'OUT') => {
        const key = `${stu.id}:${scanDirection}`;
        setSimulatingKey(key);
        try {
            const res = await apiRequest<{
                studentName: string;
                scanDirection: 'IN' | 'OUT';
                scannedAt: string;
                attendanceStatus: 'PRESENT' | 'LATE';
                notificationsCreated: number;
                pushSentCount: number;
            }>('/api/v1/devices/simulate-scan', {
                method: 'POST',
                body: JSON.stringify({
                    studentId: stu.id,
                    scanDirection,
                }),
            });

            setStudents((prev) =>
                prev.map((row) =>
                    row.id === stu.id
                        ? {
                              ...row,
                              todayStatus: res.attendanceStatus === 'LATE' ? 'LATE' : 'PRESENT',
                          }
                        : row
                )
            );

            const timeStr = new Date(res.scannedAt).toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
            });
            const notifySummary =
                res.notificationsCreated > 0
                    ? `${res.notificationsCreated} linked parent account(s) notified`
                    : 'no linked parent mobile account yet';
            setToastMessage(
                `Simulated ${scanDirection === 'IN' ? 'Arrival (IN)' : 'Departure (OUT)'} scan for ${res.studentName} at ${timeStr} (${notifySummary}).`
            );
            setTimeout(() => setToastMessage(null), 5000);
        } catch (err) {
            setToastMessage(
                err instanceof Error ? err.message : 'Failed to simulate biometric gate scan.'
            );
            setTimeout(() => setToastMessage(null), 4500);
        } finally {
            setSimulatingKey(null);
        }
    };

    const columns: Column<StudentRecord>[] = [
        {
            key: 'name',
            header: 'Student Name & Admission No',
            render: (stu) => (
                <div className="flex flex-col">
                    <Link
                        href={`/school/students/${stu.admissionNo}`}
                        className="font-medium text-sm text-[#1f1f1f] hover:text-[#0b57d0] transition-colors"
                    >
                        {stu.name}
                    </Link>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-[#444746]">
                        <span className="font-mono bg-[#f0f4f9] px-2 py-0.5 rounded-full border border-[#e2e7ee]">
                            {stu.admissionNo}
                        </span>
                        <span>•</span>
                        <span>Roll #{stu.rollNo}</span>
                    </div>
                </div>
            ),
        },
        {
            key: 'grade',
            header: 'Grade',
            render: (stu) => (
                <span className="text-xs font-medium text-[#1f1f1f]">
                    {Number(stu.grade.replace(/\D/g, '')) || stu.grade}
                </span>
            ),
        },
        {
            key: 'section',
            header: 'Class',
            render: (stu) => (
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#d3e3fd] text-[#041e49]">
                    {stu.section.replace(/^\d+/, '') || stu.section}
                </span>
            ),
        },
        {
            key: 'guardianName',
            header: 'Guardian & Contact',
            render: (stu) => (
                <div className="flex flex-col text-xs">
                    <span className="font-medium text-[#1f1f1f]">{stu.guardianName}</span>
                    <span className="text-[#444746] font-mono">{stu.guardianPhone}</span>
                </div>
            ),
        },
        {
            key: 'attendanceRate',
            header: 'Attendance %',
            align: 'right',
            render: (stu) => (
                <span
                    className={`font-medium text-xs ${stu.attendanceRate >= 90 ? 'text-[#137333]' : 'text-[#c5221f]'
                        }`}
                >
                    {stu.attendanceRate}%
                </span>
            ),
        },
        {
            key: 'todayStatus',
            header: 'Today',
            align: 'center',
            render: (stu) => (
                <StatusChip
                    status={
                        stu.todayStatus === 'PRESENT'
                            ? 'Present'
                            : stu.todayStatus === 'ABSENT'
                                ? 'Absent'
                                : stu.todayStatus === 'LATE'
                                    ? 'Late'
                                    : 'Excused'
                    }
                />
            ),
        },
        {
            key: 'actions',
            header: 'Gate Sim & Profile',
            align: 'right',
            render: (stu) => {
                const isSimIn = simulatingKey === `${stu.id}:IN`;
                const isSimOut = simulatingKey === `${stu.id}:OUT`;
                return (
                    <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                            type="button"
                            disabled={Boolean(simulatingKey)}
                            onClick={() => handleSimulateScan(stu, 'IN')}
                            title="Simulate Fingerprint Arrival (IN) Scan"
                            className="px-2.5 py-1 text-[11px] font-medium text-[#137333] bg-[#e6f4ea] hover:bg-[#ceead6] disabled:opacity-50 rounded-full transition-colors cursor-pointer"
                        >
                            {isSimIn ? '...' : 'Sim In'}
                        </button>
                        <button
                            type="button"
                            disabled={Boolean(simulatingKey)}
                            onClick={() => handleSimulateScan(stu, 'OUT')}
                            title="Simulate Fingerprint Departure (OUT) Scan"
                            className="px-2.5 py-1 text-[11px] font-medium text-[#b06000] bg-[#fef7e0] hover:bg-[#feefc3] disabled:opacity-50 rounded-full transition-colors cursor-pointer"
                        >
                            {isSimOut ? '...' : 'Sim Out'}
                        </button>
                        <Link
                            href={`/school/students/${stu.admissionNo}`}
                            className="px-3 py-1 text-xs font-medium text-[#0b57d0] bg-[#d3e3fd] hover:bg-[#c2d7fa] rounded-full transition-colors"
                        >
                            Profile →
                        </Link>
                    </div>
                );
            },
        },
    ];

    return (
        <div className="space-y-6">
            {/* Title & Add Student Action */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Student Directory</h1>
                </div>
                <button
                    onClick={() => setShowAddModal(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    <span>Enroll New Student</span>
                </button>
            </div>

            {toastMessage && (
                <div className="p-3.5 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button onClick={() => setToastMessage(null)} className="text-[#0b57d0]">✕</button>
                </div>
            )}

            {/* Filter and Search Bar */}
            <div className="bg-white p-4 rounded-3xl border border-[#e2e7ee] shadow-[0_1px_2px_0_rgba(60,64,67,0.06)] flex flex-col md:flex-row items-center justify-between gap-3 shadow-none">
                <div className="relative w-full md:w-96">
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setCurrentPage(1);
                        }}
                        placeholder="Search student name, admission no, or guardian..."
                        className="w-full pl-9 pr-4 py-2 text-sm bg-[#f0f4f9] border border-transparent rounded-full text-[#1f1f1f] placeholder-[#747775] focus:bg-white focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20 transition-all"
                    />
                    <svg
                        className="w-4 h-4 text-[#444746] absolute left-3 top-3"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                    >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    <span className="text-xs font-medium text-[#444746]">Division:</span>
                    {(
                        [
                            { id: 'ALL', label: 'All' },
                            { id: 'PRIMARY', label: 'Primary' },
                            { id: 'SECONDARY', label: 'Secondary' },
                            { id: 'TERTIARY', label: 'Tertiary' },
                        ] as const
                    ).map((div) => (
                        <button
                            key={div.id}
                            onClick={() => {
                                setDivisionFilter(div.id);
                                setSelectedGrade('ALL');
                                setCurrentPage(1);
                            }}
                            className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                                divisionFilter === div.id
                                    ? 'bg-[#0b57d0] text-white shadow-none'
                                    : 'bg-[#f0f4f9] text-[#444746] hover:bg-[#d3e3fd] hover:text-[#0b57d0]'
                            }`}
                        >
                            {div.label}
                        </button>
                    ))}

                    <select
                        value={selectedGrade}
                        onChange={(e) => {
                            setSelectedGrade(e.target.value);
                            setCurrentPage(1);
                        }}
                        className="ml-1 px-3.5 py-1 text-xs font-medium bg-white border border-[#e2e7ee] rounded-full text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                    >
                        <option value="ALL">All Grades</option>
                        {(divisionFilter === 'PRIMARY'
                            ? [1, 2, 3, 4, 5]
                            : divisionFilter === 'SECONDARY'
                              ? [6, 7, 8, 9, 10, 11]
                              : divisionFilter === 'TERTIARY'
                                ? [12, 13]
                                : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
                        ).map((lvl) => (
                            <option key={lvl} value={`Grade ${String(lvl).padStart(2, '0')}`}>
                                Grade {lvl}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Table */}
            <DataTable
                columns={columns}
                data={paginatedStudents}
                keyExtractor={(item) => item.id}
                emptyMessage="No students match the criteria."
                pagination={{
                    currentPage,
                    totalPages,
                    totalItems: filteredStudents.length,
                    itemsPerPage,
                    onPageChange: (p) => setCurrentPage(p),
                }}
            />

            {/* Add Student Modal */}
            {showAddModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowAddModal(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="bg-white rounded-[28px] border border-[#e2e7ee] w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 shadow-google-modal space-y-4"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-[#e2e7ee]">
                            <h2 className="text-base font-medium text-[#1f1f1f]">Enroll New Student</h2>
                            <button
                                onClick={() => setShowAddModal(false)}
                                className="text-[#444746] hover:text-[#1f1f1f] p-1 rounded-full hover:bg-[#e2e7ee]"
                            >
                                ✕
                            </button>
                        </div>

                        {formError && (
                            <p className="text-xs text-[#c5221f] bg-[#fce8e6] p-2.5 rounded-xl border border-[#fce8e6]">
                                {formError}
                            </p>
                        )}

                        <form onSubmit={handleAddStudent} className="space-y-4">
                            {/* Section 1: Admission & Institutional Registration */}
                            <div className="space-y-2.5">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#0b57d0]">
                                    Admission &amp; Institutional Registration
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    <InputField
                                        label="Admission Number *"
                                        value={newAdmissionNo}
                                        onChange={(e) => setNewAdmissionNo(e.target.value)}
                                        placeholder="e.g., AC-2026-5100"
                                    />
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Admission Date</label>
                                        <input
                                            type="date"
                                            value={newAdmissionDate}
                                            onChange={(e) => setNewAdmissionDate(e.target.value)}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Class Stream</label>
                                        <select
                                            value={selectedClassStreamId || newSection}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const found = classStreams.find((c) => c.id === val);
                                                if (found) {
                                                    setSelectedClassStreamId(found.id);
                                                    setNewGrade(found.gradeName);
                                                    setNewSection(found.section);
                                                } else {
                                                    setSelectedClassStreamId('');
                                                    setNewSection(val);
                                                }
                                            }}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        >
                                            {classStreams.length > 0 ? (
                                                classStreams.map((cls) => (
                                                    <option key={cls.id} value={cls.id}>
                                                        {cls.gradeName} - {cls.section}
                                                        {cls.classTeacherName ? ` (${cls.classTeacherName})` : ''}
                                                    </option>
                                                ))
                                            ) : (
                                                <option value="">No class streams found</option>
                                            )}
                                        </select>
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Medium of Instruction</label>
                                        <select
                                            value={newMedium}
                                            onChange={(e) => setNewMedium(e.target.value)}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        >
                                            <option value="Sinhala">Sinhala</option>
                                            <option value="English">English</option>
                                            <option value="Tamil">Tamil</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Section 2: Student Personal Information */}
                            <div className="space-y-2.5 pt-2 border-t border-[#e2e7ee]">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#0b57d0]">
                                    Student Personal Information
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    <InputField
                                        label="Student Full Name *"
                                        value={newName}
                                        onChange={(e) => setNewName(e.target.value)}
                                        placeholder="e.g., Kaveen Gunasekera"
                                    />
                                    <InputField
                                        label="Calling Name"
                                        value={newCallingName}
                                        onChange={(e) => setNewCallingName(e.target.value)}
                                        placeholder="e.g., Kaveen"
                                    />
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Date of Birth</label>
                                        <input
                                            type="date"
                                            value={newDob}
                                            onChange={(e) => setNewDob(e.target.value)}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Gender</label>
                                        <select
                                            value={newGender}
                                            onChange={(e) => setNewGender(e.target.value === 'FEMALE' ? 'FEMALE' : 'MALE')}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        >
                                            <option value="MALE">Male</option>
                                            <option value="FEMALE">Female</option>
                                        </select>
                                    </div>
                                    <InputField
                                        label="Birth Certificate Reg No"
                                        value={newBirthCertNo}
                                        onChange={(e) => setNewBirthCertNo(e.target.value)}
                                        placeholder="e.g., BC-2016-12345"
                                    />
                                    <InputField
                                        label="Nationality"
                                        value={newNationality}
                                        onChange={(e) => setNewNationality(e.target.value)}
                                        placeholder="e.g., Sri Lankan"
                                    />
                                    <InputField
                                        label="Religion"
                                        value={newReligion}
                                        onChange={(e) => setNewReligion(e.target.value)}
                                        placeholder="e.g., Buddhism"
                                    />
                                </div>
                            </div>

                            {/* Section 3: Residential & Geographical Information */}
                            <div className="space-y-2.5 pt-2 border-t border-[#e2e7ee]">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#0b57d0]">
                                    Residential &amp; Geographical Information
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <InputField
                                        label="Administrative District"
                                        value={newDistrict}
                                        onChange={(e) => setNewDistrict(e.target.value)}
                                        placeholder="e.g., Colombo"
                                    />
                                    <InputField
                                        label="Permanent Address"
                                        value={newAddress}
                                        onChange={(e) => setNewAddress(e.target.value)}
                                        placeholder="e.g., No. 12, Colombo 07"
                                    />
                                    <InputField
                                        label="Temporary / Current Address"
                                        value={newTemporaryAddress}
                                        onChange={(e) => setNewTemporaryAddress(e.target.value)}
                                        placeholder="Same as permanent if blank"
                                    />
                                </div>
                            </div>

                            {/* Section 4: Primary Guardian Information */}
                            <div className="space-y-2.5 pt-2 border-t border-[#e2e7ee]">
                                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#0b57d0]">
                                    Primary Guardian Information
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                    <InputField
                                        label="Primary Guardian Full Name *"
                                        value={newGuardianName}
                                        onChange={(e) => setNewGuardianName(e.target.value)}
                                        placeholder="e.g., Samantha Gunasekera"
                                    />
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-xs font-medium text-[#444746]">Relationship</label>
                                        <select
                                            value={newGuardianRelation}
                                            onChange={(e) => setNewGuardianRelation(e.target.value)}
                                            className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                        >
                                            <option value="Father">Father</option>
                                            <option value="Mother">Mother</option>
                                            <option value="Guardian">Guardian</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                    <InputField
                                        label="Guardian Contact Phone *"
                                        value={newGuardianPhone}
                                        onChange={(e) => setNewGuardianPhone(e.target.value)}
                                        placeholder="+94 77 123 4567"
                                    />
                                    <InputField
                                        label="Guardian NIC (Parent App Link)"
                                        value={newGuardianNic}
                                        onChange={(e) => setNewGuardianNic(e.target.value)}
                                        placeholder="e.g., 197812345678"
                                    />
                                </div>
                            </div>

                            <div className="pt-4 border-t border-[#e2e7ee] flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setShowAddModal(false)}
                                    className="px-5 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0]"
                                >
                                    Enroll Student
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

