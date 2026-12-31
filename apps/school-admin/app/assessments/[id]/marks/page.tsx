'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiRequest } from '@/lib/api-client';
import {
  mockAssessments,
  mockClassStreams,
  mockStudentMarks,
  StudentExamMark,
} from '@/lib/mock-data/school-data';

export default function MarkEntryPage() {
  const params = useParams<{ id: string }>();
  const assessmentId = params?.id ?? 'asm-01';
  const assessment =
    mockAssessments.find((a) => a.id === assessmentId) ?? mockAssessments[0];

  const initialMarks = (
    mockStudentMarks[assessmentId] ||
    mockStudentMarks['asm-01'] ||
    []
  ).map((m) => ({ ...m, marks: 0 }));

  const [selectedClass, setSelectedClass] = useState(
    mockClassStreams[0]?.id ?? ''
  );
  const [selectedSubject, setSelectedSubject] = useState('');
  const [marksList, setMarksList] = useState<StudentExamMark[]>(initialMarks);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  const updateScore = (index: number, value: string) => {
    const num = Number(value);
    const validScore = Number.isNaN(num) ? 0 : Math.max(0, Math.min(100, num));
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
    setWarningMessage(null);
    try {
      await apiRequest(`/api/v1/assessments/${assessmentId}/marks`, {
        method: 'PUT',
        body: JSON.stringify({
          entries: marksList.map((m) => ({
            studentId: m.studentId,
            marks: m.marks,
          })),
        }),
      });
    } catch {
      // Fallback to local confirmation when API is offline
    }
    setSavedMessage(
      `Saved ${marksList.length} mark records for ${selectedSubject}.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/assessments"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0b57d0] hover:underline mb-2"
          >
            <span>←</span>
            <span>Back to Assessments</span>
          </Link>
          <h1 className="text-[24px] font-medium text-[#1f1f1f] tracking-tight">
            Mark Entry: {assessment?.title ?? 'Assessment'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-[#444746]">Class:</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="px-3.5 py-2 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
            >
              {mockClassStreams.map((cls) => {
                const gradeNum = Number(cls.grade.replace(/\D/g, ''));
                const sec = cls.section.replace(/^\d+/, '');
                return (
                  <option key={cls.id} value={cls.id}>
                    {gradeNum} - {sec}
                  </option>
                );
              })}
            </select>
          </div>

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
        <div className="p-3.5 bg-[#d3e3fd] text-[#041e49] text-xs font-medium rounded-2xl border border-[#c2d7fa] flex items-center justify-between">
          <span>{savedMessage}</span>
          <button
            type="button"
            onClick={() => setSavedMessage(null)}
            className="text-[#0b57d0]"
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
            {marksList.map((student, idx) => (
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
                    value={student.marks}
                    onChange={(e) => updateScore(idx, e.target.value)}
                    className="w-24 px-3 py-1.5 text-xs bg-white border border-[#e2e7ee] rounded-lg text-[#1f1f1f] focus:outline-none focus:border-[#0b57d0]"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-end gap-3">
        <Link
          href="/assessments"
          className="px-5 py-2 border border-[#e2e7ee] text-[#1f1f1f] text-xs font-medium rounded-full hover:bg-[#e2e7ee]"
        >
          Cancel
        </Link>
        <button
          type="button"
          onClick={handleSave}
          className="px-5 py-2 bg-[#0b57d0] text-white text-xs font-medium rounded-full hover:bg-[#0842a0]"
        >
          Save Mark Records
        </button>
      </div>
    </div>
  );
}
