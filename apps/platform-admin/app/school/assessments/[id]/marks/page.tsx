'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BackButton } from '@/components/BackButton';
import { useParams, useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/school-api-client';
import { ClassStream, StudentExamMark } from '@/lib/types/school-types';

export default function MarkEntryPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const assessmentId = params?.id ?? '';

  const [classStreams, setClassStreams] = useState<ClassStream[]>([]);
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [marksList, setMarksList] = useState<Array<Omit<StudentExamMark, 'marks'> & { marks: number | '' }>>([]);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!assessmentId) return;
    apiRequest<Array<{ id: string; classStreamId?: string; subject?: string }>>('/api/v1/assessments')
      .then((assessments) => {
        if (Array.isArray(assessments)) {
          const current = assessments.find((a) => a.id === assessmentId);
          if (current?.classStreamId) {
            setSelectedClass(current.classStreamId);
          }
          if (current?.subject && current.subject !== 'All Subjects') {
            setSelectedSubject(current.subject);
          }
        }
      })
      .catch(() => { });
  }, [assessmentId]);

  useEffect(() => {
    if (!selectedClass) return;
              const studentsReq = apiRequest<Array<{ id: string; name: string; admissionNo: string }>>(
                `/api/v1/students?classStreamId=${encodeURIComponent(selectedClass)}`
              );
              const existingMarksReq = selectedSubject
                ? apiRequest<Array<{ studentId: string; marks: number; gradeLetter?: 'A' | 'B' | 'C' | 'S' | 'F' }>>(
                  `/api/v1/assessments/${encodeURIComponent(assessmentId)}/marks?subject=${encodeURIComponent(selectedSubject)}`
                )
                : Promise.resolve([]);

              Promise.allSettled([studentsReq, existingMarksReq]).then(([stuRes, marksRes]) => {
                if (stuRes.status === 'fulfilled' && Array.isArray(stuRes.value)) {
                  const existingMap = new Map<string, { marks: number; gradeLetter?: 'A' | 'B' | 'C' | 'S' | 'F' }>();
                  if (marksRes.status === 'fulfilled' && Array.isArray(marksRes.value)) {
                    for (const m of marksRes.value) {
                      existingMap.set(m.studentId, m);
                    }
                  }
                  setMarksList(
                    stuRes.value.map((s) => {
                      const ex = existingMap.get(s.id);
                      return {
                        studentId: s.id,
                        studentName: s.name,
                        admissionNo: s.admissionNo,
  marks: ex ? ex.marks : '',
    gradeLetter: ex?.gradeLetter ?? 'F',
            };
          })
        );
      } else {
  setMarksList([]);
}
    });
  }, [selectedClass, selectedSubject, assessmentId]);

const updateScore = (index: number, value: string) => {
  if (value.trim() === '') {
    setMarksList((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], marks: '' };
      return copy;
    });
    return;
  }
  const num = Number(value);
  const validScore = Number.isNaN(num) ? '' : Math.max(0, Math.min(100, num));
  setMarksList((prev) => {
    const copy = [...prev];
    copy[index] = { ...copy[index], marks: validScore };
    return copy;
  });
};

const handleSave = async () => {
  if (!selectedSubject) {
    setWarningMessage('Please select a subject before saving mark records.');
    return;
  }
  const entriesToSave = marksList
    .filter((m) => m.marks !== '')
    .map((m) => ({
      studentId: m.studentId,
      marks: Number(m.marks),
    }));
  if (entriesToSave.length === 0) {
    setWarningMessage('Please enter at least one student mark before saving.');
    return;
  }
  setWarningMessage(null);
  try {
    await apiRequest(`/api/v1/assessments/${encodeURIComponent(assessmentId)}/marks`, {
      method: 'PUT',
      body: JSON.stringify({
        subject: selectedSubject,
        entries: entriesToSave,
      }),
    });
    setSavedMessage(`Saved ${entriesToSave.length} mark records for ${selectedSubject}.`);
    setTimeout(() => {
      router.push('/school/assessments');
    }, 600);
  } catch (err) {
    setWarningMessage(err instanceof Error ? err.message : 'Failed to save marks.');
  }
};

return (
  <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <BackButton href="/school/assessments" label="Back to Assessments" className="mb-2.5" />
        <h1 className="text-[24px] font-medium text-[#1f1f1f] tracking-tight">
          Mark Entry
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-[#444746]">Subject:</label>
          <select
            value={selectedSubject}
            onChange={(e) => {
              setSelectedSubject(e.target.value);
              if (e.target.value) setWarningMessage(null);
            }}
            className="px-3.5 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
          >
            <option value="">-- Select Subject --</option>
            <option value="Mathematics">Mathematics</option>
            <option value="Science">Science</option>
            <option value="English Language">English Language</option>
            <option value="Sinhala Language">Sinhala Language</option>
            <option value="History">History</option>
            <option value="ICT">ICT</option>
            <option value="English">English</option>
            <option value="Sinhala">Sinhala</option>
            <option value="Buddhism">Buddhism</option>
          </select>
        </div>
      </div>
    </div>

    {warningMessage && (
      <div className="p-3.5 bg-[#fce8e6] text-[#c5221f] text-xs font-medium rounded-2xl border border-[#f6aea9] flex items-center justify-between">
        <span>{warningMessage}</span>
        <button
          type="button"
          onClick={() => setWarningMessage(null)}
          className="text-[#c5221f]"
        >
          ✕
        </button>
      </div>
    )}

    {savedMessage && (
      <div className="p-3.5 bg-[#e6f4ea] text-[#137333] text-xs font-medium rounded-2xl border border-[#ceead6] flex items-center justify-between">
        <span>{savedMessage}</span>
        <button
          type="button"
          onClick={() => setSavedMessage(null)}
          className="text-[#137333]"
        >
          ✕
        </button>
      </div>
    )}

    <div className="bg-white border border-[#e2e7ee] rounded-2xl overflow-hidden">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-[#f8f9fa] border-b border-[#e2e7ee] text-[11px] font-semibold uppercase tracking-wider text-[#5f6368]">
            <th className="px-5 py-3.5">Admission No</th>
            <th className="px-5 py-3.5">Student Name</th>
            <th className="px-5 py-3.5">Score (/100)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e2e7ee] text-sm">
          {marksList.length === 0 ? (
            <tr>
              <td colSpan={3} className="px-5 py-8 text-center text-xs text-[#444746]">
                No enrolled students found for the selected class.
              </td>
            </tr>
          ) : (
            marksList.map((student, idx) => (
              <tr key={student.studentId} className="hover:bg-[#f8f9fa]">
                <td className="px-5 py-3 text-xs text-[#5f6368]">
                  {student.admissionNo}
                </td>
                <td className="px-5 py-3 text-xs font-medium text-[#1f1f1f]">
                  {student.studentName}
                </td>
                <td className="px-5 py-3">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    placeholder="Max 100"
                    value={student.marks}
                    onChange={(e) => updateScore(idx, e.target.value)}
                    className="w-24 px-3 py-1.5 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                  />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>

    <div className="flex items-center justify-end gap-3">
      <Link
        href="/school/assessments"
        className="px-5 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee]"
      >
        Cancel
      </Link>
      <button
        type="button"
        onClick={handleSave}
        className="px-6 py-2 bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium rounded-full"
      >
        Save Marks
      </button>
    </div>
  </div>
);
}
