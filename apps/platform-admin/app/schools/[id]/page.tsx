'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { StatusChip, StatCard, ConfirmationModal, InputField } from '@student-care/shared-ui';
import { BackButton } from '@/components/BackButton';
import type { School, SchoolDisplayStatus } from '@student-care/shared-types';
import {
    getPlatformToken,
    mapRawSchoolToUi,
    platformApiRequest,
    RawPlatformSchool,
} from '@/lib/api-client';
import { generateStrongPassword } from '@/lib/password-utils';

interface PrimaryAdminInfo {
    email: string;
    fullName: string;
    isActive: boolean;
}

function toDisplayStatus(status?: School['status']): SchoolDisplayStatus {
    if (status === 'Pending' || status === 'PENDING_PROVISION') return 'Pending';
    if (status === 'Suspended' || status === 'SUSPENDED' || status === 'ARCHIVED') return 'Suspended';
    return 'Active';
}

export default function SchoolDetailsPage() {
    const params = useParams();
    const router = useRouter();
    const schoolId = params?.id as string;

    const [school, setSchool] = useState<School | undefined>(undefined);
    const [primaryAdmin, setPrimaryAdmin] = useState<PrimaryAdminInfo | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [currentStatus, setCurrentStatus] = useState<SchoolDisplayStatus>('Active');
    const [showStatusModal, setShowStatusModal] = useState(false);
    const [pendingStatus, setPendingStatus] = useState<SchoolDisplayStatus>('Active');
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const [adminEmailInput, setAdminEmailInput] = useState('');
    const [newPasswordInput, setNewPasswordInput] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [passwordError, setPasswordError] = useState('');
    const [isSavingPassword, setIsSavingPassword] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!schoolId || !getPlatformToken()) {
            setIsLoading(false);
            return;
        }
        let cancelled = false;
        platformApiRequest<
            { school?: RawPlatformSchool; primaryAdmin?: PrimaryAdminInfo | null } | RawPlatformSchool
        >(`/api/v1/platform/schools/${encodeURIComponent(schoolId)}`)
            .then((res) => {
                if (cancelled) return;
                const raw = 'school' in res && res.school ? res.school : (res as RawPlatformSchool);
                if (raw && raw.id) {
                    const mapped = mapRawSchoolToUi(raw) as School;
                    setSchool(mapped);
                    setCurrentStatus(toDisplayStatus(mapped.status));
                }
                if ('primaryAdmin' in res) {
                    setPrimaryAdmin(res.primaryAdmin ?? null);
                }
            })
            .catch(() => {
                if (!cancelled) setSchool(undefined);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [schoolId]);

    if (isLoading) {
        return (
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-8 text-center text-sm text-[#444746] max-w-lg mx-auto my-12">
                Loading school record...
            </div>
        );
    }

    if (!school) {
        return (
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-8 text-center space-y-4 max-w-lg mx-auto my-12">
                <h1 className="text-xl font-medium text-[#1f1f1f]">School Not Found</h1>
                <p className="text-sm text-[#444746]">
                    No school record matches ID <span className="font-mono text-[#1f1f1f]">{schoolId}</span>.
                </p>
                <Link
                    href="/schools"
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors"
                >
                    Back to Schools Directory
                </Link>
            </div>
        );
    }

    const handleStatusChangeRequest = (newStatus: 'Active' | 'Pending' | 'Suspended') => {
        setPendingStatus(newStatus);
        setShowStatusModal(true);
    };

    const confirmStatusChange = async () => {
        if (getPlatformToken() && school) {
            const apiStatus = pendingStatus === 'Suspended' ? 'SUSPENDED' : 'ACTIVE';
            try {
                await platformApiRequest(`/api/v1/platform/schools/${encodeURIComponent(school.id)}/status`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: apiStatus }),
                });
            } catch (err) {
                setShowStatusModal(false);
                setToastMessage(err instanceof Error ? err.message : 'Status update failed.');
                setTimeout(() => setToastMessage(null), 4000);
                return;
            }
        }
        setCurrentStatus(pendingStatus);
        setShowStatusModal(false);
        setToastMessage(`School status successfully updated to ${pendingStatus}.`);
        setTimeout(() => setToastMessage(null), 4000);
    };

    const openPasswordModal = () => {
        setAdminEmailInput(primaryAdmin?.email || school?.contactEmail || '');
        setNewPasswordInput('');
        setPasswordError('');
        setShowNewPassword(false);
        setShowPasswordModal(true);
    };

    const handleSavePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (newPasswordInput.length < 8) {
            setPasswordError('Password must be at least 8 characters long.');
            return;
        }

        setPasswordError('');
        setIsSavingPassword(true);
        try {
            const updated = await platformApiRequest<PrimaryAdminInfo>(
                `/api/v1/platform/schools/${encodeURIComponent(school.id)}/admin-password`,
                {
                    method: 'PATCH',
                    body: JSON.stringify({
                        newPassword: newPasswordInput,
                        ...(adminEmailInput.trim() ? { adminEmail: adminEmailInput.trim() } : {}),
                    }),
                }
            );
            setPrimaryAdmin(updated);
            setShowPasswordModal(false);
            setToastMessage(`Login password updated for ${updated.email}. Ready for /login/school.`);
            setTimeout(() => setToastMessage(null), 5000);
        } catch (err) {
            setPasswordError(err instanceof Error ? err.message : 'Failed to update password.');
        } finally {
            setIsSavingPassword(false);
        }
    };

    return (
        <div className="space-y-6">
            {/* Back button and breadcrumb */}
            <div className="flex items-center justify-between">
                <BackButton href="/schools" label="Back to Schools Directory" />
                <span className="text-xs font-mono text-[#444746] bg-[#f0f4f9] px-3 py-1 rounded-full border border-[#e2e7ee]">
                    ID: {school.id}
                </span>
            </div>

            {/* Success Toast */}
            {toastMessage && (
                <div className="p-3.5 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button onClick={() => setToastMessage(null)} className="text-[#0b57d0]">✕</button>
                </div>
            )}

            {/* Header Banner */}
            <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-[#d3e3fd] text-[#041e49] flex items-center justify-center font-medium text-2xl border border-[#c2d7fa] flex-shrink-0">
                        {school.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">{school.name}</h1>
                            <StatusChip status={currentStatus} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#444746]">
                            <span className="font-mono bg-[#f0f4f9] px-2.5 py-0.5 rounded-full border border-[#e2e7ee]">
                                {school.code}
                            </span>
                            <span>•</span>
                            <span>{school.category}</span>
                            <span>•</span>
                            <span>{school.province} Province</span>
                        </div>
                    </div>
                </div>

                {/* Action Controls */}
                <div className="flex flex-wrap items-center gap-2.5">
                    {currentStatus === 'Active' ? (
                        <button
                            onClick={() => handleStatusChangeRequest('Suspended')}
                            className="px-4 py-2 text-xs font-medium rounded-full bg-[#fce8e6] text-[#c5221f] hover:bg-[#c5221f] hover:text-white transition-colors"
                        >
                            Suspend School
                        </button>
                    ) : (
                        <button
                            onClick={() => handleStatusChangeRequest('Active')}
                            className="px-5 py-2 text-xs font-medium rounded-full bg-[#0b57d0] text-white hover:bg-[#0842a0] transition-colors shadow-none"
                        >
                            Approve & Activate
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={openPasswordModal}
                        className="px-4 py-2 text-xs font-medium rounded-full bg-white border border-[#e2e7ee] text-[#1f1f1f] hover:bg-[#d3e3fd] hover:border-[#c2d7fa] hover:text-[#0b57d0] transition-colors"
                    >
                        Change Login Password
                    </button>
                </div>
            </div>

            {/* Metrics Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                    title="Enrolled Students"
                    value={school.totalStudents.toLocaleString()}
                    subtitle="Active school roll"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222" />
                        </svg>
                    }
                />
                <StatCard
                    title="Teaching Staff"
                    value={school.totalTeachers}
                    subtitle={
                        school.totalTeachers > 0
                            ? `Student-Teacher ratio ~${Math.round(school.totalStudents / school.totalTeachers)}:1`
                            : 'Staff registered in school portal'
                    }
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                    }
                />
                <StatCard
                    title="Classrooms & Streams"
                    value={school.totalClassrooms}
                    subtitle="Managed inside school schema"
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                        </svg>
                    }
                />
                <StatCard
                    title="Portal Admin Status"
                    value={primaryAdmin?.isActive ? 'Ready' : 'Needs Password'}
                    subtitle={primaryAdmin?.email || school.contactEmail}
                    icon={
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                    }
                />
            </div>

            {/* Details Sections Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Contact & Administrative Info */}
                <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                    <h2 className="text-base font-medium text-[#1f1f1f] border-b border-[#e2e7ee] pb-2">
                        Institutional Information
                    </h2>
                    <div className="grid grid-cols-2 gap-y-3 text-xs">
                        <div>
                            <span className="text-[#444746] block">Principal / Head</span>
                            <span className="font-medium text-[#1f1f1f]">{school.principalName}</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Official Email</span>
                            <span className="font-medium text-[#1f1f1f]">{school.contactEmail}</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Contact Phone</span>
                            <span className="font-medium text-[#1f1f1f]">{school.contactPhone}</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Institution Type</span>
                            <span className="font-medium text-[#1f1f1f]">{school.type}</span>
                        </div>
                        <div className="col-span-2">
                            <span className="text-[#444746] block">Campus Address</span>
                            <span className="font-medium text-[#1f1f1f]">{school.address}</span>
                        </div>
                    </div>
                </div>

                {/* Zonal Hierarchy */}
                <div className="bg-white rounded-2xl border border-[#e2e7ee] p-6 shadow-none space-y-4">
                    <h2 className="text-base font-medium text-[#1f1f1f] border-b border-[#e2e7ee] pb-2">
                        Education Jurisdiction & Zone
                    </h2>
                    <div className="grid grid-cols-2 gap-y-3 text-xs">
                        <div>
                            <span className="text-[#444746] block">Province</span>
                            <span className="font-medium text-[#1f1f1f]">{school.province} Province</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">District</span>
                            <span className="font-medium text-[#1f1f1f]">{school.district} District</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Education Zone</span>
                            <span className="font-medium text-[#1f1f1f]">{school.zone}</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Divisional Secretariat</span>
                            <span className="font-medium text-[#1f1f1f]">{school.division}</span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Registered On</span>
                            <span className="font-medium text-[#1f1f1f]">
                                {new Date(school.createdAt).toLocaleDateString('en-GB')}
                            </span>
                        </div>
                        <div>
                            <span className="text-[#444746] block">Last Status Audit</span>
                            <span className="font-medium text-[#1f1f1f]">
                                {new Date(school.updatedAt).toLocaleDateString('en-GB')}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Change School Admin Password Modal */}
            {showPasswordModal && (
                <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="w-full max-w-md bg-white rounded-3xl border border-[#e2e7ee] p-6 shadow-lg space-y-5">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h2 className="text-lg font-medium text-[#1f1f1f]">
                                    Change School Login Password
                                </h2>
                                <p className="text-xs text-[#444746] mt-0.5">
                                    Updates the password for <span className="font-medium text-[#1f1f1f]">{school.name}</span> ({school.code}) immediately.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowPasswordModal(false)}
                                className="p-1.5 rounded-full text-[#444746] hover:bg-[#f0f4f9]"
                                aria-label="Close modal"
                            >
                                ✕
                            </button>
                        </div>

                        {passwordError && (
                            <div className="p-3 bg-[#fce8e6] text-[#c5221f] text-xs font-medium rounded-xl">
                                {passwordError}
                            </div>
                        )}

                        <form onSubmit={handleSavePassword} className="space-y-4">
                            <InputField
                                label="School Admin Login Email"
                                type="email"
                                value={adminEmailInput}
                                onChange={(e) => setAdminEmailInput(e.target.value)}
                                placeholder="admin@school.edu.lk"
                            />

                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <label
                                        htmlFor="reset-school-password"
                                        className="text-xs font-medium text-[#1f1f1f]"
                                    >
                                        New Password *
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setNewPasswordInput(generateStrongPassword());
                                            setShowNewPassword(true);
                                        }}
                                        className="px-3 py-1 rounded-full bg-[#f0f4f9] hover:bg-[#d3e3fd] border border-[#e2e7ee] hover:border-[#c2d7fa] text-[11px] font-medium text-[#0b57d0] transition-colors"
                                    >
                                        Suggest Strong Password
                                    </button>
                                </div>
                                <div className="relative">
                                    <input
                                        id="reset-school-password"
                                        type={showNewPassword ? 'text' : 'password'}
                                        value={newPasswordInput}
                                        onChange={(e) => setNewPasswordInput(e.target.value)}
                                        placeholder="Minimum 8 characters"
                                        className="w-full h-11 pl-3.5 pr-16 bg-white border border-[#c4c7c5] rounded-xl text-sm text-[#1f1f1f] placeholder-[#747775] focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/15 focus:outline-none"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowNewPassword((prev) => !prev)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#444746] hover:text-[#0b57d0]"
                                    >
                                        {showNewPassword ? 'Hide' : 'Show'}
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowPasswordModal(false)}
                                    className="px-4 py-2 rounded-full bg-[#f0f4f9] hover:bg-[#e2e7ee] text-xs font-medium text-[#444746] transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingPassword}
                                    className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-60 text-xs font-medium text-white transition-colors"
                                >
                                    {isSavingPassword ? 'Saving...' : 'Save Password'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Confirmation Modal */}
            <ConfirmationModal
                isOpen={showStatusModal}
                title={`Confirm School Status Change to ${pendingStatus}`}
                description={`Are you sure you want to change the operational status of ${school.name} to "${pendingStatus}"? ${pendingStatus === 'Suspended'
                        ? 'This will immediately lock school staff login and alert the regional education office.'
                        : 'This will restore full portal privileges and enable student notifications.'
                    }`}
                confirmLabel={`Yes, Set to ${pendingStatus}`}
                cancelLabel="Cancel"
                isDanger={pendingStatus === 'Suspended'}
                onConfirm={confirmStatusChange}
                onClose={() => setShowStatusModal(false)}
            />
        </div>
    );
}

