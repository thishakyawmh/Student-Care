'use client';

import React from 'react';

interface ParentAdoptionRingCardProps {
  totalParents: number;
  linkedParents: number;
  linkedPercentage: number;
}

/**
 * Circular radial adoption gauge showing how many registered parent identities are linked to students.
 */
export function ParentAdoptionRingCard({
  totalParents,
  linkedParents,
  linkedPercentage,
}: ParentAdoptionRingCardProps) {
  const clampedPct = Math.max(0, Math.min(100, linkedPercentage));
  const unlinkedParents = Math.max(0, totalParents - linkedParents);

  const size = 148;
  const strokeWidth = 14;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  return (
    <div className="h-full bg-white rounded-3xl border border-[#e2e7ee] p-6 shadow-[0_1px_2px_0_rgba(60,64,67,0.06)] flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-medium text-[#1f1f1f]">
              Parent App Adoption
            </h2>
            <p className="text-xs text-[#444746] mt-0.5">
              Verified parent accounts linked to student profiles.
            </p>
          </div>
        </div>

        {/* SVG Radial Ring */}
        <div className="flex items-center justify-center py-3">
          <div className="relative inline-flex items-center justify-center">
            <svg width={size} height={size} className="-rotate-90" role="img" aria-label={`Parent adoption ${clampedPct}%`}>
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="#e2e7ee"
                strokeWidth={strokeWidth}
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="#0b57d0"
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                className="transition-all duration-700 ease-out"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-semibold text-[#1f1f1f] tabular-nums">
                {clampedPct.toFixed(0)}%
              </span>
              <span className="text-[11px] font-medium text-[#444746]">
                Linked
              </span>
            </div>
          </div>
        </div>

        {/* Breakdown Rows */}
        <div className="space-y-2 mt-4">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#f8fafd] border border-[#e2e7ee] text-xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0b57d0]" />
              <span className="text-[#444746]">Linked Parents</span>
            </div>
            <span className="font-semibold text-[#1f1f1f] tabular-nums">
              {linkedParents.toLocaleString()}
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#f8fafd] border border-[#e2e7ee] text-xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#c4c7c5]" />
              <span className="text-[#444746]">Pending Link</span>
            </div>
            <span className="font-semibold text-[#1f1f1f] tabular-nums">
              {unlinkedParents.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-3.5 border-t border-[#eff3f8] flex items-center justify-between text-[11px] text-[#444746]">
        <span>Total Parent Identities</span>
        <span className="font-medium text-[#1f1f1f] tabular-nums">
          {totalParents.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

