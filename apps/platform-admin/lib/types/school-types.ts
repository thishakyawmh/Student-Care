export interface StudentRecord {
  id: string;
  admissionNo: string;
  name: string;
  gender: 'MALE' | 'FEMALE';
  grade: string;
  section: string;
  rollNo: number;
  dob: string;
  guardianName: string;
  guardianPhone: string;
  guardianRelation: string;
  address: string;
  attendanceRate: number;
  todayStatus: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
  status: 'ACTIVE' | 'TRANSFERRED' | 'SUSPENDED';
}

export interface ClassStream {
  id: string;
  grade: string;
  section: string;
  room: string;
  classTeacher: string;
  totalStudents: number;
  presentToday: number;
  attendanceRate: number;
}

export type StaffRole =
  | 'Section Head'
  | 'Department Head'
  | 'Class Teacher'
  | 'Subject Teacher'
  | 'Assistant Teacher';

export interface TeacherRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  designation: string;
  role: StaffRole;
  subjects: string[];
  assignedClasses: string[];
  status: 'ACTIVE' | 'ON_LEAVE';
}

export interface AssessmentRecord {
  id: string;
  title: string;
  term: 'Term 1' | 'Term 2' | 'Term 3';
  academicYear: number;
  grade: string;
  subject: string;
  maxMarks: number;
  published: boolean;
  publishedDate?: string;
  averageScore: number;
  submissionProgress: number;
}

export interface StudentExamMark {
  studentId: string;
  studentName: string;
  admissionNo: string;
  marks: number;
  gradeLetter: 'A' | 'B' | 'C' | 'S' | 'F';
  remarks?: string;
}

export interface SchoolNoticeItem {
  id: string;
  title: string;
  content: string;
  targetAudience: 'ALL' | 'PRIMARY' | 'SECONDARY' | 'STAFF';
  priority: 'NORMAL' | 'URGENT' | 'EMERGENCY';
  publishedAt: string;
  authorName: string;
  sentNotificationCount: number;
}

