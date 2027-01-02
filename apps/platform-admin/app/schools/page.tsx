'use client';

import React, { useState, useMemo, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DataTable, Column, StatusChip } from '@student-care/shared-ui';
import { getPlatformToken, mapRawSchoolToUi, platformApiRequest, RawPlatformSchool } from '@/lib/api-client';
import { School } from '@student-care/shared-types';

function SchoolsDirectoryContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const initialFilter = searchParams.get('filter') || 'All';
    const initialSearch = searchParams.get('search') || '';

    const [schools, setSchools] = useState<School[]>([]);
    const [search, setSearch] = useState(initialSearch);
    const [selectedStatus, setSelectedStatus] = useState<string>(initialFilter);
    const [selectedProvince, setSelectedProvince] = useState<string>('All');
    const [currentPage, setCurrentPage] = useState(1);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const itemsPerPage = 8;

    const loadSchools = () => {
        if (!getPlatformToken()) {
            setIsLoading(false);
            return;
        }
        setIsLoading(true);
        setError(null);
        platformApiRequest<RawPlatformSchool[]>('/api/v1/platform/schools')
            .then((rows) => {
                if (Array.isArray(rows)) {
                    setSchools(rows.map(mapRawSchoolToUi) as School[]);
                }
            })
            .catch((err) => {
                setError(err instanceof Error ? err.message : 'Failed to load schools directory.');
            })
            .finally(() => {
                setIsLoading(false);
            });
    };

    useEffect(() => {
        loadSchools();
    }, []);

    // Keep search and filter synced when URL searchParams change (e.g. header search bar)
    useEffect(() => {
        setSearch(searchParams.get('search') || '');
        setSelectedStatus(searchParams.get('filter') || 'All');
        setCurrentPage(1);
    }, [searchParams]);

    // Filter logic
    const filteredSchools = useMemo(() => {
        return schools.filter((school) => {
            const matchesSearch =
                search === '' ||
                school.name.toLowerCase().includes(search.toLowerCase()) ||
                school.code.toLowerCase().includes(search.toLowerCase()) ||
                school.district.toLowerCase().includes(search.toLowerCase()) ||
                school.principalName.toLowerCase().includes(search.toLowerCase());

            const matchesStatus =
                selectedStatus === 'All' ||
                school.status === selectedStatus ||
                (selectedStatus === 'Public' && school.type === 'Public') ||
                (selectedStatus === 'Private' && school.type === 'Private');

            const matchesProvince =
                selectedProvince === 'All' || school.province === selectedProvince;

            return matchesSearch && matchesStatus && matchesProvince;
        });
    }, [schools, search, selectedStatus, selectedProvince]);

    const totalPages = Math.ceil(filteredSchools.length / itemsPerPage) || 1;
    const paginatedSchools = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return filteredSchools.slice(start, start + itemsPerPage);
    }, [filteredSchools, currentPage]);

    const columns: Column<School>[] = [
        {
            key: 'name',
            header: 'School & Code',
            render: (school) => (
                <div className="flex flex-col">
                    <Link
                        href={`/schools/${school.id}`}
                        className="font-medium text-[#1f1f1f] hover:text-[#0b57d0] transition-colors"
                    >
                        {school.name}
                    </Link>
                    <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[11px] font-mono text-[#444746]">{school.code}</span>
                        <span className="text-[10px] text-[#444746] bg-[#f0f4f9] px-2 py-0.5 rounded-full border border-[#e2e7ee]">
                            {school.category}
                        </span>
                    </div>
                </div>
            ),
        },
        {
            key: 'province',
            header: 'Province & District',
            render: (school) => (
                <div className="flex flex-col text-xs">
                    <span className="font-medium text-[#1f1f1f]">{school.province} Province</span>
                    <span className="text-[#444746]">{school.district} District</span>
                </div>
            ),
        },
        {
            key: 'principalName',
            header: 'Principal / Head',
            render: (school) => (
                <div className="flex flex-col text-xs">
                    <span className="text-[#1f1f1f] font-medium">{school.principalName}</span>
                    <span className="text-[#444746] text-[11px]">{school.contactPhone}</span>
                </div>
            ),
        },
        {
            key: 'totalStudents',
            header: 'Students',
            align: 'right',
            render: (school) => (
                <span className="font-medium text-xs text-[#1f1f1f]">
                    {school.totalStudents.toLocaleString()}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'Status',
            align: 'center',
            render: (school) => <StatusChip status={school.status} />,
        },
        {
            key: 'actions',
            header: 'Actions',
            align: 'right',
            render: (school) => (
                <div className="flex items-center justify-end gap-2">
                    <Link
                        href={`/schools/${school.id}`}
                        className="px-3 py-1 text-xs font-medium text-[#0b57d0] bg-[#d3e3fd] hover:bg-[#c2d7fa] rounded-full transition-colors"
                    >
                        View Details
                    </Link>
                </div>
            ),
        },
    ];

    const statusOptions = ['All', 'Active', 'Pending', 'Suspended'];
    const provinceOptions = [
        'All',
        'Western',
        'Central',
        'Southern',
        'Northern',
        'Eastern',
        'North Western',
        'North Central',
        'Uva',
        'Sabaragamuwa',
    ];

    return (
        <div className="space-y-6">
            {/* Title & Register Action */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-[26px] font-medium text-[#1f1f1f] tracking-tight">Schools Directory</h1>
                    <p className="text-sm text-[#444746]">
                        Manage national and provincial registered schools, review accreditation, and view profiles.
                    </p>
                </div>
                <Link
                    href="/schools/register"
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0b57d0] text-white text-sm font-medium rounded-full hover:bg-[#0842a0] transition-colors shadow-none flex-shrink-0 w-fit"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    <span>Register New School</span>
                </Link>
            </div>

            {/* Filter and Search Bar */}
            <div className="bg-white p-5 rounded-2xl border border-[#e2e7ee] space-y-4 shadow-none">
                <div className="flex flex-col md:flex-row items-center justify-between gap-3">
                    {/* Search box */}
                    <div className="relative w-full md:w-96">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setCurrentPage(1);
                            }}
                            placeholder="Search school name, code, district, or principal..."
                            className="w-full pl-9 pr-4 py-2 text-sm bg-[#f0f4f9] border border-transparent rounded-full text-[#1f1f1f] placeholder-[#747775] focus:bg-white focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20 transition-all"
                        />
                        <svg
                            className="w-4 h-4 text-[#444746] absolute left-3 top-2.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                    </div>

                    {/* Province Dropdown */}
                    <div className="flex items-center gap-2 w-full md:w-auto">
                        <label className="text-xs font-medium text-[#444746] whitespace-nowrap">Province:</label>
                        <select
                            value={selectedProvince}
                            onChange={(e) => {
                                setSelectedProvince(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="px-3.5 py-1.5 text-xs bg-[#f8fafd] border border-[#e2e7ee] rounded-full text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0] focus:ring-2 focus:ring-[#0b57d0]/20 font-medium"
                        >
                            {provinceOptions.map((prov) => (
                                <option key={prov} value={prov}>
                                    {prov}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Status / Category Filter Chips */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#eff3f8]">
                    <span className="text-xs font-medium text-[#444746] mr-1">Filter by:</span>
                    {statusOptions.map((st) => (
                        <button
                            key={st}
                            onClick={() => {
                                setSelectedStatus(st);
                                setCurrentPage(1);
                            }}
                            className={`px-3.5 py-1 text-xs font-medium rounded-full transition-colors ${selectedStatus === st
                                    ? 'bg-[#0b57d0] text-white shadow-none'
                                    : 'bg-[#f0f4f9] text-[#444746] hover:bg-[#d3e3fd] hover:text-[#0b57d0]'
                                }`}
                        >
                            {st}
                        </button>
                    ))}
                    <span className="ml-auto text-xs text-[#444746]">
                        Showing {filteredSchools.length} of {schools.length} schools
                    </span>
                </div>
            </div>

            {error && (
                <div className="p-4 bg-[#fce8e6] border border-[#f9d2cf] text-[#c5221f] text-xs font-medium rounded-2xl flex items-center justify-between gap-3">
                    <span>{error}</span>
                    <button
                        type="button"
                        onClick={loadSchools}
                        className="px-3 py-1 rounded-full bg-white text-[#c5221f] border border-[#f9d2cf] hover:bg-[#fff8f7] font-medium flex-shrink-0"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Schools Table */}
            <DataTable
                columns={columns}
                data={paginatedSchools}
                keyExtractor={(item) => item.id}
                isLoading={isLoading}
                onRowClick={(item) => router.push(`/schools/${item.id}`)}
                emptyMessage={
                    schools.length === 0 && search === '' && selectedStatus === 'All' && selectedProvince === 'All'
                        ? 'No schools have been registered yet. Click "Register New School" to onboard a school.'
                        : 'No schools match the specified search and filter criteria.'
                }
                pagination={{
                    currentPage: Math.min(currentPage, totalPages),
                    totalPages,
                    totalItems: filteredSchools.length,
                    itemsPerPage,
                    onPageChange: (p) => setCurrentPage(p),
                }}
            />
        </div>
    );
}

export default function SchoolsDirectoryPage() {
    return (
        <Suspense fallback={<div className="p-8 text-center text-xs text-[#49454f]">Loading schools...</div>}>
            <SchoolsDirectoryContent />
        </Suspense>
    );
}
