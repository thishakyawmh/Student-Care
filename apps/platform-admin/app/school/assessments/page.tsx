'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BackButton } from '@/components/BackButton';
import { apiRequest } from '@/lib/school-api-client';
import { DataTable, Column, ConfirmationModal, InputField } from '@student-care/shared-ui';
import {
    AssessmentRecord,
    ClassStream,
    StudentExamMark,
} from '@/lib/types/school-types';

function AssessmentsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const gradeParam = searchParams.get('grade');
    const [classStreams, setClassStreams] = useState<ClassStream[]>([]);
    const [selectedTerm, setSelectedTerm] = useState('Term 1');

    const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);

    useEffect(() => {
        apiRequest<AssessmentRecord[]>(`/api/v1/assessments?term=${encodeURIComponent(selectedTerm)}`)
            .then((data) => {
                if (Array.isArray(data)) {
                    setAssessments(data);
                }
            })
            .catch(() => {
                setAssessments([]);
            });
    }, [selectedTerm, gradeParam]);

    useEffect(() => {
        apiRequest<ClassStream[]>('/api/v1/academics/classes')
            .then((data) => {
                if (Array.isArray(data)) {
                    setClassStreams(data);
                }
            })
            .catch(() => {
                setClassStreams([]);
            });
    }, []);
    const [selectedAssessment, setSelectedAssessment] = useState<AssessmentRecord | null>(null);
    const [editingMarks, setEditingMarks] = useState<StudentExamMark[]>([]);
    const [showMarkEntryModal, setShowMarkEntryModal] = useState(false);
    const [showPublishModal, setShowPublishModal] = useState(false);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showSubjectsModal, setShowSubjectsModal] = useState(false);
    const [viewingAssessment, setViewingAssessment] = useState<AssessmentRecord | null>(null);
    const [addedSubjects, setAddedSubjects] = useState<string[]>([]);
    const [viewingSubject, setViewingSubject] = useState<string | null>(null);
    const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
    const [editingScore, setEditingScore] = useState<number>(0);
    const [showEditModal, setShowEditModal] = useState(false);
    const [editingAssessment, setEditingAssessment] = useState<AssessmentRecord | null>(null);
    const [editTitle, setEditTitle] = useState('');
    const [editTerm, setEditTerm] = useState('Term 1');
    const [editMaxMarks, setEditMaxMarks] = useState('100');
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [deletingAssessment, setDeletingAssessment] = useState<AssessmentRecord | null>(null);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [createError, setCreateError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);

    // New assessment form
    const gradeFilteredClasses = gradeParam
        ? classStreams.filter(
            (c: any) => Number(String(c.grade ?? c.gradeName ?? '').replace(/\D/g, '')) === Number(gradeParam)
        )
        : classStreams;
    const availableClasses =
        gradeFilteredClasses.length > 0 ? gradeFilteredClasses : classStreams;
    const [newTitle, setNewTitle] = useState('');
    const [newTerm, setNewTerm] = useState('Term 1');
    const [newSubject, setNewSubject] = useState('Mathematics');
    const [newClass, setNewClass] = useState(availableClasses[0]?.id ?? '');
    const [newGrade, setNewGrade] = useState(gradeParam ? `Grade ${Number(gradeParam)}` : 'Grade 4');
    const [newMaxMarks, setNewMaxMarks] = useState(100);

    const filteredAssessments = assessments.filter((a: any) => {
        if (a.term !== selectedTerm) return false;
        if (gradeParam) {
            const gVal = String(a.grade ?? a.gradeName ?? '');
            if (!gVal) return true;
            return Number(gVal.replace(/\D/g, '')) === Number(gradeParam);
        }
        return true;
    });

    const openMarkEntry = async (assessment: AssessmentRecord) => {
        setSelectedAssessment(assessment);
        setShowMarkEntryModal(true);
        try {
            const students = await apiRequest<Array<{ id: string; name: string; admissionNo: string }>>('/api/v1/students');
            if (Array.isArray(students)) {
                setEditingMarks(
                    students.map((s) => ({
                        studentId: s.id,
                        studentName: s.name,
                        admissionNo: s.admissionNo,
                        marks: 0,
                        gradeLetter: 'F',
                    }))
                );
            }
        } catch {
            setEditingMarks([]);
        }
    };

    const calculateGrade = (score: number): 'A' | 'B' | 'C' | 'S' | 'F' => {
        if (score >= 75) return 'A';
        if (score >= 65) return 'B';
        if (score >= 50) return 'C';
        if (score >= 35) return 'S';
        return 'F';
    };

    const updateScore = (index: number, score: number) => {
        const validScore = Math.max(0, Math.min(100, score || 0));
        setEditingMarks((prev) => {
            const copy = [...prev];
            copy[index] = {
                ...copy[index],
                marks: validScore,
                gradeLetter: calculateGrade(validScore),
            };
            return copy;
        });
    };

    const saveMarks = () => {
        setShowMarkEntryModal(false);
        setToastMessage(`Marks saved for ${selectedAssessment?.title}.`);
        setTimeout(() => setToastMessage(null), 3000);
    };

    const handlePublish = (assessment: AssessmentRecord) => {
        setSelectedAssessment(assessment);
        setShowPublishModal(true);
    };

    const confirmPublish = () => {
        if (selectedAssessment) {
            setAssessments((prev) =>
                prev.map((a) =>
                    a.id === selectedAssessment.id ? { ...a, published: true, publishedDate: new Date().toISOString().split('T')[0] } : a
                )
            );
            setShowPublishModal(false);
            setToastMessage(`${selectedAssessment.title} published. Caregivers notified via mobile app.`);
            setTimeout(() => setToastMessage(null), 4000);
        }
    };

    const handleCreateAssessment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newTitle.trim()) {
            setCreateError('Please enter an assessment title.');
            return;
        }

        setCreateError(null);
        setIsCreating(true);
        try {
            const created = await apiRequest<AssessmentRecord | AssessmentRecord[]>('/api/v1/assessments', {
                method: 'POST',
                body: JSON.stringify({
                    title: newTitle.trim(),
                    term: newTerm,
                    gradeLevel: gradeParam ? Number(gradeParam) : 1,
                    maxMarks: newMaxMarks,
                }),
            });
            const createdList = Array.isArray(created) ? created : [created];
            setAssessments([...createdList, ...assessments]);
            setSelectedTerm(newTerm);
            setShowCreateModal(false);
            setNewTitle('');
            setToastMessage(`Assessment "${newTitle.trim()}" created.`);
            setTimeout(() => setToastMessage(null), 3000);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to create assessment.';
            setCreateError(message);
        } finally {
            setIsCreating(false);
        }
    };

    const columns: Column<AssessmentRecord>[] = [
        {
            key: 'title',
            header: 'Assessment & Class',
            render: (a: any) => {
                const gNum = Number(String(a.grade ?? a.gradeName ?? gradeParam ?? '').replace(/\D/g, ''));
                const classLabel = a.classSection
                    ? `${gNum ? `${gNum} - ` : ''}${a.classSection}`
                    : a.title;
                return (
                    <div className="flex flex-col">
                        <span className="font-semibold text-base text-[#1f1f1f]">
                            {classLabel}
                        </span>
                        <span className="text-xs text-[#444746]">
                            {a.title}{a.subject && a.subject !== 'All Subjects' ? ` • ${a.subject}` : ''}
                        </span>
                    </div>
                );
            },
        },
        {
            key: 'progress',
            header: 'Mark Entry Progress',
            render: (a) => (
                <div className="w-40 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-[#444746]">{a.submissionProgress}% entered</span>
                        <span className="font-medium text-[#1f1f1f]">
                            {a.averageScore ? `${a.averageScore} avg` : '—'}
                        </span>
                    </div>
                    <div className="w-full bg-[#f0f4f9] h-1.5 rounded-full overflow-hidden">
                        <div
                            className="bg-[#0b57d0] h-full rounded-full"
                            style={{ width: `${a.submissionProgress}%` }}
                        />
                    </div>
                </div>
            ),
        },
        {
            key: 'published',
            header: 'Status',
            align: 'center',
            render: (a) =>
                a.published ? (
                    <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-[#e6f4ea] text-[#137333] border border-[#34a853]/20">
                        Published
                    </span>
                ) : (
                    <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-[#fef7e0] text-[#b06000] border border-[#fef7e0]">
                        Draft / Pending
                    </span>
                ),
        },
        {
            key: 'actions',
            header: 'Actions',
            align: 'right',
            render: (a) => (
                <div className="flex items-center justify-end gap-2">
                    <button
                        type="button"
                        title="View Subjects & Marks"
                        onClick={async () => {
                            setViewingAssessment(a);
                            setViewingSubject(null);
                            setEditingStudentId(null);
                            setEditingMarks([]);
                            setAddedSubjects([]);
                            setShowSubjectsModal(true);
                            try {
                                const data = await apiRequest<string[]>(`/api/v1/assessments/${a.id}/subjects`);
                                if (Array.isArray(data)) {
                                    setAddedSubjects(data);
                                }
                            } catch {
                                // keep empty list
                            }
                            try {
                                const data = await apiRequest<string[]>(`/api/v1/assessments/${a.id}/subjects`);
                                if (Array.isArray(data)) {
                                    setAddedSubjects(data);
                                }
                            } catch {
                                // keep empty list
                            }
                        }}
                        className="p-1.5 text-[#444746] hover:text-[#0b57d0] hover:bg-[#d3e3fd]/50 rounded-full transition-colors"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                    </button>
                    <button
                        type="button"
                        title="Edit Assessment"
                        onClick={() => {
                            setEditingAssessment(a);
                            setEditTitle(a.title);
                            setEditTerm(a.term);
                            setEditMaxMarks(String(a.maxMarks ?? 100));
                            setShowEditModal(true);
                        }}
                        className="p-1.5 text-[#444746] hover:text-[#0b57d0] hover:bg-[#d3e3fd]/50 rounded-full transition-colors"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                    </button>
                    <button
                        type="button"
                        title="Delete Assessment"
                        onClick={() => {
                            setDeletingAssessment(a);
                            setShowDeleteModal(true);
                        }}
                        className="p-1.5 text-[#444746] hover:text-[#b3261e] hover:bg-[#fce8e6] rounded-full transition-colors"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                    <Link
                        href={`/school/assessments/${a.id}/marks`}
                        className="px-3.5 py-1 text-xs font-medium text-[#0b57d0] bg-[#d3e3fd] hover:bg-[#c2d7fa] rounded-full transition-colors"
                    >
                        Enter Marks
                    </Link>
                    {!a.published && a.submissionProgress >= 100 && (
                        <button
                            type="button"
                            onClick={() => handlePublish(a)}
                            className="px-3.5 py-1 text-xs font-medium rounded-full transition-colors shadow-none text-white bg-[#137333] hover:bg-[#0f5132]"
                        >
                            Publish →
                        </button>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-6">
            <div>
                <BackButton
                    href={(() => {
                        if (!gradeParam) return '/school/academics';
                        const gradeNum = Number(gradeParam);
                        const division =
                            gradeNum >= 1 && gradeNum <= 5
                                ? 'primary'
                                : gradeNum >= 6 && gradeNum <= 11
                                    ? 'secondary'
                                    : 'tertiary';
                        return `/school/academics?division=${division}&grade=${gradeNum}`;
                    })()}
                />
            </div>

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Assessments & Mark Entry</h1>
                </div>

                <button
                    onClick={() => setShowCreateModal(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    <span>Create New Assessment</span>
                </button>
            </div>

            {toastMessage && (
                <div className="p-3.5 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button onClick={() => setToastMessage(null)} className="text-[#0b57d0]">✕</button>
                </div>
            )}

            {/* Term Selector */}
            <div className="flex items-center gap-2">
                {['Term 1', 'Term 2', 'Term 3'].map((term) => (
                    <button
                        key={term}
                        onClick={() => setSelectedTerm(term)}
                        className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${selectedTerm === term
                            ? 'bg-[#0b57d0] text-white shadow-none'
                            : 'bg-white border border-[#e2e7ee] text-[#444746] hover:bg-[#e2e7ee]'
                            }`}
                    >
                        {term} 2026
                    </button>
                ))}
            </div>

            {/* Table */}
            <DataTable
                columns={columns}
                data={filteredAssessments}
                keyExtractor={(item) => item.id}
                emptyMessage="No assessments recorded for this term."
            />

            {/* Mark Entry Modal */}
            {showMarkEntryModal && selectedAssessment && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowMarkEntryModal(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="bg-white rounded-[28px] border border-[#e2e7ee] w-full max-w-2xl max-h-[85vh] p-6 shadow-google-modal flex flex-col gap-4"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-[#e2e7ee]">
                            <div>
                                <h2 className="text-base font-medium text-[#1f1f1f]">
                                    Mark Entry: {selectedAssessment.title}
                                </h2>
                                <p className="text-xs text-[#444746]">
                                    {selectedAssessment.grade} • Max Score: {selectedAssessment.maxMarks} • Grading Scale: A(75+), B(65+), C(50+), S(35+), F(&lt;35)
                                </p>
                                <div className="mt-2 flex items-center gap-2">
                                    <label className="text-xs font-medium text-[#444746]">Subject:</label>
                                    <select
                                        value={newSubject}
                                        onChange={(e) => setNewSubject(e.target.value)}
                                        className="px-3 py-1 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                                    >
                                        <option value="Mathematics">Mathematics</option>
                                        <option value="Science">Science</option>
                                        <option value="English">English</option>
                                        <option value="Sinhala">Sinhala</option>
                                        <option value="Buddhism">Buddhism</option>
                                    </select>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowMarkEntryModal(false)}
                                className="text-[#444746] hover:text-[#1f1f1f] p-1 rounded-full hover:bg-[#e2e7ee]"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto space-y-2">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[#f8fafd] text-[#444746] font-medium uppercase border-b border-[#e2e7ee]">
                                        <th className="p-3">Admission No</th>
                                        <th className="p-3">Student Name</th>
                                        <th className="p-3 w-28 text-center">Score (/100)</th>
                                        <th className="p-3 text-center">Grade</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#eff3f8]">
                                    {editingMarks.map((m, idx) => (
                                        <tr key={m.studentId} className="hover:bg-[#f0f4f9] transition-colors">
                                            <td className="p-3 font-mono text-[#444746]">{m.admissionNo}</td>
                                            <td className="p-3 font-medium text-[#1f1f1f]">{m.studentName}</td>
                                            <td className="p-3 text-center">
                                                <input
                                                    type="number"
                                                    min={0}
                                                    max={100}
                                                    value={m.marks}
                                                    onChange={(e) => updateScore(idx, parseInt(e.target.value) || 0)}
                                                    className="w-16 px-2 py-1 text-center font-medium text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                                />
                                            </td>
                                            <td className="p-3 text-center">
                                                <span className="px-2.5 py-0.5 rounded-full font-medium bg-[#d3e3fd] text-[#041e49]">
                                                    {m.gradeLetter}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="pt-3 border-t border-[#e2e7ee] flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setShowMarkEntryModal(false)}
                                className="px-5 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee]"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={saveMarks}
                                className="px-5 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0]"
                            >
                                Save Mark Records
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Create Assessment Modal */}
            {showCreateModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowCreateModal(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="bg-white rounded-[28px] border border-[#e2e7ee] w-full max-w-md p-6 shadow-google-modal space-y-4"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-[#e2e7ee]">
                            <h2 className="text-base font-medium text-[#1f1f1f]">Create New Assessment</h2>
                            <button
                                onClick={() => setShowCreateModal(false)}
                                className="text-[#444746] hover:text-[#1f1f1f] p-1 rounded-full hover:bg-[#e2e7ee]"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleCreateAssessment} className="space-y-3">
                            {createError && (
                                <div className="p-3 bg-[#fce8e6] text-[#c5221f] text-xs font-medium rounded-xl border border-[#f5c2c0]">
                                    {createError}
                                </div>
                            )}
                            <InputField
                                label="Assessment Title *"
                                value={newTitle}
                                onChange={(e) => setNewTitle(e.target.value)}
                                placeholder="e.g., Mid-Term Science Evaluation"
                            />

                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-[#444746]">Term</label>
                                <select
                                    value={newTerm}
                                    onChange={(e) => setNewTerm(e.target.value)}
                                    className="px-3.5 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20"
                                >
                                    <option value="Term 1">Term 1</option>
                                    <option value="Term 2">Term 2</option>
                                    <option value="Term 3">Term 3</option>
                                </select>
                            </div>

                            <div className="pt-4 border-t border-[#e2e7ee] flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setShowCreateModal(false)}
                                    className="px-5 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isCreating}
                                    className="px-5 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0] disabled:opacity-60"
                                >
                                    {isCreating ? 'Creating...' : 'Create Assessment'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Publish Confirmation Modal */}
            <ConfirmationModal
                isOpen={showPublishModal}
                title="Publish Official Marks to Mobile App"
                description={`Are you sure you want to officially publish results for "${selectedAssessment?.title}"? Guardians will immediately see updated term marks on the Student Care mobile app.`}
                confirmLabel="Publish to Guardians"
                cancelLabel="Review Again"
                onConfirm={confirmPublish}
                onClose={() => setShowPublishModal(false)}
            />

            {/* Delete Assessment Confirmation Modal */}
            <ConfirmationModal
                isOpen={showDeleteModal}
                title="Delete Assessment"
                description={`Are you sure you want to permanently delete "${deletingAssessment?.title}"? All recorded marks for this assessment will also be removed.`}
                confirmLabel="Delete"
                cancelLabel="Cancel"
                onConfirm={async () => {
                    if (!deletingAssessment) return;
                    try {
                        await apiRequest(`/api/v1/assessments/${deletingAssessment.id}`, {
                            method: 'DELETE',
                        });
                        setAssessments((prev) => prev.filter((item) => item.id !== deletingAssessment.id));
                        setToastMessage('Assessment deleted.');
                    } catch {
                        setToastMessage('Failed to delete assessment.');
                    } finally {
                        setShowDeleteModal(false);
                        setDeletingAssessment(null);
                    }
                }}
                onClose={() => {
                    setShowDeleteModal(false);
                    setDeletingAssessment(null);
                }}
            />

            {/* Edit Assessment Modal */}
            {showEditModal && editingAssessment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="bg-white rounded-3xl shadow-xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-[#e2e7ee] flex items-center justify-between">
                            <h2 className="text-base font-semibold text-[#1f1f1f]">Edit Assessment</h2>
                            <button
                                onClick={() => setShowEditModal(false)}
                                className="p-2 rounded-full hover:bg-[#f0f4f9] text-[#5f6368]"
                            >
                                ✕
                            </button>
                        </div>
                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                    await apiRequest(`/api/v1/assessments/${editingAssessment.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({
                                            title: editTitle,
                                            term: editTerm,
                                            maxMarks: Number(editMaxMarks) || 100,
                                        }),
                                    });
                                    setAssessments((prev) =>
                                        prev.map((item) =>
                                            item.id === editingAssessment.id
                                                ? { ...item, title: editTitle, term: editTerm as AssessmentRecord['term'], maxMarks: Number(editMaxMarks) || 100 }
                                                : item
                                        )
                                    );
                                    setToastMessage('Assessment updated.');
                                } catch {
                                    setToastMessage('Failed to update assessment.');
                                }
                                setShowEditModal(false);
                            }}
                            className="p-6 space-y-4"
                        >
                            <div>
                                <label className="block text-xs font-medium text-[#444746] mb-1">Assessment Title</label>
                                <input
                                    type="text"
                                    required
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    className="w-full px-3.5 py-2 border border-[#e2e7ee] rounded-xl text-sm"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-[#444746] mb-1">Term</label>
                                    <select
                                        value={editTerm}
                                        onChange={(e) => setEditTerm(e.target.value)}
                                        className="w-full px-3 py-2 border border-[#e2e7ee] rounded-xl text-sm bg-white"
                                    >
                                        <option value="Term 1">Term 1</option>
                                        <option value="Term 2">Term 2</option>
                                        <option value="Term 3">Term 3</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-[#444746] mb-1">Max Marks</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={1000}
                                        required
                                        value={editMaxMarks}
                                        onChange={(e) => setEditMaxMarks(e.target.value)}
                                        className="w-full px-3.5 py-2 border border-[#e2e7ee] rounded-xl text-sm"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowEditModal(false)}
                                    className="px-4 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#f0f4f9]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0]"
                                >
                                    Save Changes
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* View Subjects & Marks Modal */}
            {showSubjectsModal && viewingAssessment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="bg-white rounded-3xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
                        <div className="px-6 py-4 border-b border-[#e2e7ee] flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-semibold text-[#1f1f1f]">
                                    {viewingAssessment.title} — {viewingSubject ? viewingSubject : 'Subjects'}
                                </h2>
                                <p className="text-xs text-[#5f6368] mt-0.5">{viewingAssessment.title}</p>
                            </div>
                            <button
                                onClick={() => {
                                    setShowSubjectsModal(false);
                                    setViewingSubject(null);
                                    setEditingStudentId(null);
                                }}
                                className="p-2 rounded-full hover:bg-[#f0f4f9] text-[#5f6368]"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            {!viewingSubject ? (
                                <div className="space-y-2.5">
                                    {addedSubjects.length === 0 ? (
                                        <p className="text-xs text-[#5f6368] py-8 text-center">No subjects with marks added yet.</p>
                                    ) : (
                                        addedSubjects.map((subj) => (
                                            <div
                                                key={subj}
                                                className="flex items-center justify-between p-3.5 rounded-2xl border border-[#e2e7ee] hover:bg-[#f8f9fa]"
                                            >
                                                <span className="text-sm font-medium text-[#1f1f1f]">{subj}</span>
                                                <button
                                                    onClick={async () => {
                                                        setViewingSubject(subj);
                                                        setEditingStudentId(null);
                                                        try {
                                                            const data = await apiRequest<StudentExamMark[]>(
                                                                `/api/v1/assessments/${viewingAssessment.id}/marks?subject=${encodeURIComponent(subj)}`
                                                            );
                                                            if (Array.isArray(data)) {
                                                                setEditingMarks(data);
                                                                return;
                                                            }
                                                        } catch {
                                                            // fallback to existing editingMarks
                                                        }
                                                    }}
                                                    className="px-3.5 py-1.5 rounded-full bg-[#e8f0fe] text-[#0b57d0] text-xs font-medium hover:bg-[#d2e3fc]"
                                                >
                                                    See Marks →
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            ) : (
                                <div>
                                    <button
                                        onClick={() => {
                                            setViewingSubject(null);
                                            setEditingStudentId(null);
                                        }}
                                        className="mb-4 text-xs text-[#0b57d0] font-medium hover:underline"
                                    >
                                        ← Back to Subjects
                                    </button>
                                    {editingMarks.length === 0 ? (
                                        <p className="text-xs text-[#5f6368] py-8 text-center">No marks recorded for {viewingSubject} yet.</p>
                                    ) : (
                                        <table className="w-full text-left border-collapse">
                                            <thead>
                                                <tr className="border-b border-[#e2e7ee] text-[11px] font-semibold text-[#5f6368] uppercase">
                                                    <th className="py-2.5 px-3">Student</th>
                                                    <th className="py-2.5 px-3 text-right">Score (/100)</th>
                                                    <th className="py-2.5 px-3 text-right">Action</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {editingMarks.map((m) => (
                                                    <tr key={m.studentId} className="border-b border-[#f0f4f9] text-xs">
                                                        <td className="py-2.5 px-3 text-[#1f1f1f] font-medium">{m.studentName}</td>
                                                        <td className="py-2.5 px-3 text-right">
                                                            {editingStudentId === m.studentId ? (
                                                                <input
                                                                    type="number"
                                                                    min={0}
                                                                    max={100}
                                                                    value={editingScore}
                                                                    onChange={(e) => setEditingScore(Number(e.target.value))}
                                                                    className="w-20 px-2 py-1 border border-[#0b57d0] rounded-lg text-right text-xs"
                                                                />
                                                            ) : (
                                                                <span className="font-semibold text-[#1f1f1f]">{m.marks ?? '—'}</span>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right">
                                                            {editingStudentId === m.studentId ? (
                                                                <button
                                                                    onClick={async () => {
                                                                        const scoreNum = Number(editingScore);
                                                                        try {
                                                                            await apiRequest(`/api/v1/assessments/${viewingAssessment.id}/marks`, {
                                                                                method: 'PUT',
                                                                                body: JSON.stringify({
                                                                                    subject: viewingSubject,
                                                                                    entries: [{ studentId: m.studentId, marks: scoreNum }],
                                                                                }),
                                                                            });
                                                                            setEditingMarks((prev) =>
                                                                                prev.map((item) =>
                                                                                    item.studentId === m.studentId ? { ...item, marks: scoreNum } : item
                                                                                )
                                                                            );
                                                                        } finally {
                                                                            setEditingStudentId(null);
                                                                        }
                                                                    }}
                                                                    className="px-2.5 py-1 rounded-full bg-[#0b57d0] text-white text-[11px] font-medium"
                                                                >
                                                                    Save
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    onClick={() => {
                                                                        setEditingStudentId(m.studentId);
                                                                        setEditingScore(m.marks ?? 0);
                                                                    }}
                                                                    title="Edit mark"
                                                                    className="p-1.5 rounded-full hover:bg-[#f0f4f9] text-[#5f6368]"
                                                                >
                                                                    ✎
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}


export default function AssessmentsPage() {
    return (
        <Suspense fallback={<div className="p-6 text-xs text-[#5f6368]">Loading assessments...</div>}>
            <AssessmentsContent />
        </Suspense>
    );
}
