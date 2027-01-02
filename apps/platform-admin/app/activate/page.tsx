'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { InputField } from '@student-care/shared-ui';
import { platformApiRequest } from '@/lib/api-client';
import { saveSchoolSession, SchoolSession } from '@/lib/school-api-client';

function AccountActivationContent() {
    const searchParams = useSearchParams();
    const initialSchoolId = searchParams.get('schoolId') || '';
    const initialToken = searchParams.get('token') || '';

    const [schoolId, setSchoolId] = useState(initialSchoolId);
    const [token, setToken] = useState(initialToken);
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [acceptedTerms, setAcceptedTerms] = useState(false);
    const [error, setError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isActivated, setIsActivated] = useState(false);
    const [activatedEmail, setActivatedEmail] = useState('');

    const handleActivate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!schoolId.trim()) {
            setError('School ID is required.');
            return;
        }
        if (!token.trim()) {
            setError('Invitation token is required.');
            return;
        }
        if (password.length < 8) {
            setError('Password must be at least 8 characters long.');
            return;
        }
        if (password !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }
        if (!acceptedTerms) {
            setError('Please accept the system security and student privacy policy.');
            return;
        }

        setError('');
        setIsSubmitting(true);
        try {
            const session = await platformApiRequest<SchoolSession>('/api/v1/auth/activate', {
                method: 'POST',
                body: JSON.stringify({
                    schoolId: schoolId.trim().toLowerCase(),
                    token: token.trim(),
                    password,
                }),
            });
            saveSchoolSession(session);
            setActivatedEmail(session.user?.email || '');
            setIsActivated(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Activation failed.');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isActivated) {
        return (
            <div className="min-h-screen bg-[#f8fafd] flex items-center justify-center p-4">
                <div className="w-full max-w-md bg-white rounded-[28px] border border-[#e2e7ee] p-8 shadow-sm text-center space-y-6">
                    <div className="w-16 h-16 bg-[#e6f4ea] text-[#137333] rounded-full flex items-center justify-center mx-auto border border-[#ceead6]">
                        <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                    </div>

                    <div className="space-y-2">
                        <h1 className="text-xl font-bold text-[#1f1f1f]">Account Activated!</h1>
                        <p className="text-xs text-[#444746]">
                            Your administrator credentials have been activated
                            {activatedEmail ? ` for ${activatedEmail}` : ''}.
                        </p>
                    </div>

                    <div className="pt-2">
                        <Link
                            href="/login/school"
                            className="w-full py-2.5 bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-semibold rounded-full flex items-center justify-center transition-colors shadow-sm"
                        >
                            Sign In to School Portal
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#f8fafd] flex flex-col justify-center items-center p-4">
            <div className="w-full max-w-md bg-white rounded-[28px] border border-[#e2e7ee] p-8 shadow-sm space-y-6">
                <div className="flex flex-col items-center text-center space-y-2">
                    <div className="w-14 h-14 rounded-2xl bg-white border border-[#e2e7ee] flex items-center justify-center p-1.5 shadow-sm">
                        <img src="/logo.png" alt="Student Care" className="w-full h-full object-contain" />
                    </div>
                    <h1 className="text-xl font-bold text-[#1f1f1f]">Activate Your Administrator Account</h1>
                    <p className="text-xs text-[#444746]">
                        Enter your invitation token and set your administrator password.
                    </p>
                </div>

                {error && (
                    <p className="text-xs text-[#c5221f] bg-[#fce8e6] p-2.5 rounded-xl border border-[#fad2cf]">
                        {error}
                    </p>
                )}

                <form onSubmit={handleActivate} className="space-y-4">
                    <InputField
                        label="School ID *"
                        value={schoolId}
                        onChange={(e) => setSchoolId(e.target.value)}
                        placeholder="e.g. sch_ananda_001"
                    />

                    <InputField
                        label="Invitation Token *"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="Paste invitation token"
                    />

                    <InputField
                        label="Create New Password *"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                    />

                    <InputField
                        label="Confirm Password *"
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                    />

                    <label className="flex items-start gap-2.5 text-xs text-[#444746] cursor-pointer pt-1">
                        <input
                            type="checkbox"
                            checked={acceptedTerms}
                            onChange={(e) => setAcceptedTerms(e.target.checked)}
                            className="mt-0.5 rounded border-[#e2e7ee] text-[#0b57d0] focus:ring-[#0b57d0]"
                        />
                        <span>
                            I agree to abide by the Student Care platform data governance and student privacy regulations.
                        </span>
                    </label>

                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full py-2.5 bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-60 text-white text-sm font-semibold rounded-full transition-colors shadow-sm"
                    >
                        {isSubmitting ? 'Activating...' : 'Activate Account & Continue'}
                    </button>
                </form>
            </div>

            <p className="mt-6 text-xs text-[#444746] text-center">
                Student Care • Sri Lanka
            </p>
        </div>
    );
}

export default function AccountActivationPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-xs text-[#49454f]">Loading activation...</div>}>
            <AccountActivationContent />
        </Suspense>
    );
}
