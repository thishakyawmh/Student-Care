export interface PlatformUserItem {
    id: string;
    name: string;
    email: string;
    role: 'SUPER_ADMIN' | 'PLATFORM_ADMIN' | 'SUPPORT_AGENT' | 'AUDITOR';
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
    phone: string;
    department: string;
    lastActive: string;
}

export interface ParentAccountItem {
    id: string;
    name: string;
    phone: string;
    nic: string;
    linkedStudentsCount: number;
    studentNames: string[];
    schools: string[];
    status: 'VERIFIED' | 'PENDING_OTP' | 'UNLINKED';
    lastLogin: string;
    registeredDate: string;
}

