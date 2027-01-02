import React from 'react';
import { SchoolAdminShell } from '@/components/SchoolAdminShell';

export default function SchoolPortalLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return <SchoolAdminShell>{children}</SchoolAdminShell>;
}

