export interface ChildSubjectMark {
  subject: string;
  marks: number;
  grade: 'A' | 'B' | 'C' | 'S' | 'F';
  remarks?: string;
}

export interface TermResult {
  id: string;
  label: string;
  year: number;
  termNumber: number;
  average: number;
  classRank: string;
  marks: ChildSubjectMark[];
}

export interface LinkedChild {
  id: string;
  schoolId?: string;
  name: string;
  admissionNo: string;
  schoolName: string;
  grade: string;
  section: string;
  teacherName: string;
  attendanceRate: number;
  todayStatus: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
  todayTime: string;
  termAverage: number;
  classRank: string;
  marks: ChildSubjectMark[];
  terms?: TermResult[];
}

export interface ParentNotice {
  id: string;
  title: string;
  content: string;
  schoolName: string;
  priority: 'NORMAL' | 'URGENT' | 'EMERGENCY';
  date: string;
  isRead: boolean;
}

