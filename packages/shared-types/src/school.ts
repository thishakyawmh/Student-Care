import type { SchoolStatus } from './index';

export type SchoolDisplayStatus = 'Active' | 'Pending' | 'Suspended';
export type SchoolType = 'Public' | 'Semi-Government' | 'Private' | 'International';

export interface School {
  id: string;
  code: string;
  name: string;
  type: SchoolType;
  category: string;
  province: string;
  district: string;
  zone: string;
  division: string;
  address: string;
  contactEmail: string;
  contactPhone: string;
  principalName: string;
  status: SchoolStatus | SchoolDisplayStatus;
  totalStudents: number;
  totalTeachers: number;
  totalClassrooms: number;
  city?: string;
  state?: string;
  phone?: string;
  activeAcademicYear?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Classroom {
  id: string;
  schoolId: string;
  name: string;
  grade: string;
  section: string;
  teacherId: string;
  capacity: number;
}

