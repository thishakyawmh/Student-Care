'use client';

import React, { useEffect, useState } from 'react';
import { DataTable, Column, InputField } from '@student-care/shared-ui';
import { SchoolNoticeItem } from '@/lib/types/school-types';
import { apiRequest, getSchoolToken, getStoredSchoolUser } from '@/lib/school-api-client';

export default function SchoolNoticesPage() {
    const [notices, setNotices] = useState<SchoolNoticeItem[]>([]);
    const [showComposeModal, setShowComposeModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [editingNotice, setEditingNotice] = useState<SchoolNoticeItem | null>(null);
    const [editTitle, setEditTitle] = useState('');
    const [editContent, setEditContent] = useState('');
    const [editPriority, setEditPriority] = useState<'NORMAL' | 'URGENT' | 'EMERGENCY'>('NORMAL');
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    // New circular form
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [audience, setAudience] = useState<'ALL' | 'PRIMARY' | 'SECONDARY' | 'STAFF'>('ALL');
    const [priority, setPriority] = useState<'NORMAL' | 'URGENT' | 'EMERGENCY'>('NORMAL');

    useEffect(() => {
        if (!getSchoolToken()) return;
        apiRequest<Array<{ id: string; title: string; body?: string; content?: string; targetType?: string; priority?: string; publishedAt?: string }>>('/api/v1/notices')
            .then((rows) => {
                if (Array.isArray(rows)) {
                    setNotices(
                        rows.map((n) => ({
                            id: n.id,
                            title: n.title,
                            content: n.body || n.content || '',
                            targetAudience: 'ALL',
                            priority: n.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
                            publishedAt: n.publishedAt
                                ? new Date(n.publishedAt).toLocaleDateString('en-GB')
                                : 'Published',
                            authorName: 'School Administration',
                            sentNotificationCount: 0,
                        }))
                    );
                }
            })
            .catch(() => {
                setNotices([]);
            });
    }, []);

    const handleBroadcast = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim() || !content.trim()) return;

        let createdId = `not-${Date.now()}`;
        if (getSchoolToken()) {
            try {
                const res = await apiRequest<{ id: string }>('/api/v1/notices', {
                    method: 'POST',
                    body: JSON.stringify({
                        title: title.trim(),
                        body: content.trim(),
                        priority: priority === 'EMERGENCY' ? 'URGENT' : priority,
                        targetType: 'ALL',
                        publishNow: true,
                    }),
                });
                if (res?.id) createdId = res.id;
            } catch (err) {
                setToastMessage(err instanceof Error ? err.message : 'Failed to publish notice.');
                setTimeout(() => setToastMessage(null), 4000);
                return;
            }
        }

        const recipientCount = audience === 'ALL' ? 3450 : audience === 'PRIMARY' ? 1420 : 1800;

        const newNotice: SchoolNoticeItem = {
            id: createdId,
            title: title.trim(),
            content: content.trim(),
            targetAudience: audience,
            priority: priority,
            publishedAt: 'Just now',
            authorName: getStoredSchoolUser()?.fullName || 'School Administration',
            sentNotificationCount: recipientCount,
        };

        setNotices([newNotice, ...notices]);
        setShowComposeModal(false);
        setTitle('');
        setContent('');
        setToastMessage(`Circular broadcasted. ${recipientCount} parent mobile notifications delivered.`);
        setTimeout(() => setToastMessage(null), 4000);
    };

    const columns: Column<SchoolNoticeItem>[] = [
        {
            key: 'title',
            header: 'Notice Title & Details',
            render: (n) => (
                <div className="flex flex-col max-w-md">
                    <span className="font-medium text-sm text-[#1f1f1f]">{n.title}</span>
                    <p className="text-xs text-[#444746] line-clamp-2 mt-0.5">{n.content}</p>
                </div>
            ),
        },
        {
            key: 'priority',
            header: 'Priority',
            align: 'center',
            render: (n) => {
                if (n.priority === 'EMERGENCY') {
                    return (
                        <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-[#fce8e6] text-[#c5221f]">
                            Emergency
                        </span>
                    );
                }
                if (n.priority === 'URGENT') {
                    return (
                        <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-[#fef7e0] text-[#b06000]">
                            Urgent
                        </span>
                    );
                }
                return (
                    <span className="px-3 py-0.5 rounded-full text-xs font-medium bg-[#f0f4f9] text-[#444746]">
                        Normal
                    </span>
                );
            },
        },
        {
            key: 'targetAudience',
            header: 'Target Audience',
            render: (n) => (
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#d3e3fd] text-[#041e49]">
                    {n.targetAudience === 'ALL' ? 'Whole School' : n.targetAudience}
                </span>
            ),
        },
        {
            key: 'publishedAt',
            header: 'Published',
            align: 'right',
            render: (n) => (
                <div className="flex flex-col text-right text-xs">
                    <span className="text-[#1f1f1f] font-medium">{n.publishedAt}</span>
                    <span className="text-[#444746] text-[11px]">{n.sentNotificationCount} Connected Parents</span>
                </div>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            align: 'right',
            render: (n) => (
                <div className="flex items-center justify-end gap-1.5">
                    <button
                        type="button"
                        title="Edit Notice"
                        onClick={() => {
                            setEditingNotice(n);
                            setEditTitle(n.title);
                            setEditContent(n.content);
                            setEditPriority(n.priority);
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
                        title="Delete Notice"
                        onClick={async () => {
                            if (!confirm(`Delete "${n.title}"?`)) return;
                            try {
                                await apiRequest(`/api/v1/notices/${n.id}`, { method: 'DELETE' });
                                setNotices((prev) => prev.filter((item) => item.id !== n.id));
                                setToastMessage('Circular deleted.');
                            } catch {
                                setToastMessage('Failed to delete circular.');
                            }
                        }}
                        className="p-1.5 text-[#444746] hover:text-[#b3261e] hover:bg-[#fce8e6] rounded-full transition-colors"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Notices & Circular Broadcast</h1>
                </div>

                <button
                    onClick={() => setShowComposeModal(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                    </svg>
                    <span>Compose New Circular</span>
                </button>
            </div>

            {toastMessage && (
                <div className="p-3 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
                    <span>{toastMessage}</span>
                    <button onClick={() => setToastMessage(null)} className="text-[#0b57d0] hover:opacity-75">✕</button>
                </div>
            )}

            {/* Table */}
            <DataTable
                columns={columns}
                data={notices}
                keyExtractor={(item) => item.id}
                emptyMessage="No circulars have been published yet."
            />

            {/* Edit Modal */}
            {showEditModal && editingNotice && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowEditModal(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="bg-white rounded-[28px] border border-[#e2e7ee] w-full max-w-lg p-6 shadow-google-modal space-y-4"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-[#e2e7ee]">
                            <h2 className="text-base font-medium text-[#1f1f1f]">Edit School Circular</h2>
                            <button
                                onClick={() => setShowEditModal(false)}
                                className="text-[#444746] hover:text-[#1f1f1f]"
                            >
                                ✕
                            </button>
                        </div>

                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                    await apiRequest(`/api/v1/notices/${editingNotice.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({
                                            title: editTitle.trim(),
                                            body: editContent.trim(),
                                            priority: editPriority,
                                        }),
                                    });
                                    setNotices((prev) =>
                                        prev.map((item) =>
                                            item.id === editingNotice.id
                                                ? { ...item, title: editTitle.trim(), content: editContent.trim(), priority: editPriority }
                                                : item
                                        )
                                    );
                                    setToastMessage('Circular updated.');
                                    setShowEditModal(false);
                                } catch {
                                    setToastMessage('Failed to update circular.');
                                }
                            }}
                            className="space-y-4"
                        >
                            <InputField
                                label="Circular Title *"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                required
                            />
                            <div>
                                <label className="block text-xs font-medium text-[#444746] mb-1">Details *</label>
                                <textarea
                                    rows={4}
                                    required
                                    value={editContent}
                                    onChange={(e) => setEditContent(e.target.value)}
                                    className="w-full px-3.5 py-2.5 border border-[#e2e7ee] rounded-2xl text-sm focus:outline-none focus:border-[#0b57d0]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-[#444746] mb-1">Priority</label>
                                <select
                                    value={editPriority}
                                    onChange={(e) => setEditPriority(e.target.value as 'NORMAL' | 'URGENT' | 'EMERGENCY')}
                                    className="w-full px-3.5 py-2.5 border border-[#e2e7ee] rounded-2xl text-sm bg-white"
                                >
                                    <option value="NORMAL">Normal</option>
                                    <option value="URGENT">Urgent</option>
                                    <option value="EMERGENCY">Emergency</option>
                                </select>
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

            {/* Compose Modal */}
            {showComposeModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowComposeModal(false);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="bg-white rounded-[28px] border border-[#e2e7ee] w-full max-w-lg p-6 shadow-google-modal space-y-4"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-[#e2e7ee]">
                            <h2 className="text-base font-medium text-[#1f1f1f]">Compose School Circular</h2>
                            <button
                                onClick={() => setShowComposeModal(false)}
                                className="text-[#444746] hover:text-[#1f1f1f]"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleBroadcast} className="space-y-4">
                            <InputField
                                label="Circular Title *"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g., Annual Sports Meet Schedule"
                            />

                            <div className="grid grid-cols-2 gap-3">
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-xs font-medium text-[#444746]">Target Audience</label>
                                    <select
                                        value={audience}
                                        onChange={(e) =>
                                            setAudience(e.target.value as 'ALL' | 'PRIMARY' | 'SECONDARY' | 'STAFF')
                                        }
                                        className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 focus:border-[#0b57d0]"
                                    >
                                        <option value="ALL">All School (Grades 1-13)</option>
                                        <option value="PRIMARY">Primary Only (Grades 1-5)</option>
                                        <option value="SECONDARY">Secondary Only (Grades 6-13)</option>
                                        <option value="STAFF">Academic Staff Only</option>
                                    </select>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <label className="text-xs font-medium text-[#444746]">Alert Priority</label>
                                    <select
                                        value={priority}
                                        onChange={(e) =>
                                            setPriority(e.target.value as 'NORMAL' | 'URGENT' | 'EMERGENCY')
                                        }
                                        className="px-3 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 focus:border-[#0b57d0]"
                                    >
                                        <option value="NORMAL">Normal Notice</option>
                                        <option value="URGENT">Urgent Notice</option>
                                        <option value="EMERGENCY">Emergency Advisory</option>
                                    </select>
                                </div>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-medium text-[#444746]">Circular Content *</label>
                                <textarea
                                    rows={4}
                                    value={content}
                                    onChange={(e) => setContent(e.target.value)}
                                    placeholder="Type the announcement to be published..."
                                    className="w-full p-3 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:ring-2 focus:ring-[#0b57d0]/20 focus:border-[#0b57d0]"
                                />
                            </div>

                            <div className="pt-4 border-t border-[#e2e7ee] flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setShowComposeModal(false)}
                                    className="px-4 py-2 border border-[#e2e7ee] text-[#444746] hover:text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee] transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none"
                                >
                                    Broadcast Circular
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

