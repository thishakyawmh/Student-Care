'use client';

import React, { useState } from 'react';
import type { AttendanceTrendPoint } from '@student-care/shared-types';

interface AttendanceTrendCardProps {
  averageAttendanceToday: number;
  trend: AttendanceTrendPoint[];
}

/**
 * Displays today's national daily attendance rate and an interactive 7-day trend chart.
 */
export function AttendanceTrendCard({
  averageAttendanceToday,
  trend,
}: AttendanceTrendCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const schoolDaysTrend = trend.filter((pt) => pt.label !== 'Sat' && pt.label !== 'Sun');
  const latestSchoolDay = schoolDaysTrend[schoolDaysTrend.length - 1];
  const hasAnyRecords = schoolDaysTrend.some((pt) => pt.totalMarked > 0);
  const activePoint = hoveredIdx !== null ? schoolDaysTrend[hoveredIdx] : latestSchoolDay;

  // Wide aspect ratio so the SVG plot stretches cleanly edge-to-edge across the wide card
  const chartW = 820;
  const chartH = 175;
  const padX = 38;
  const padRight = 18;
  const padY = 16;
  const usableW = chartW - padX - padRight;
  const usableH = chartH - padY * 2;

  const points = schoolDaysTrend.map((pt, i) => {
    const x =
      schoolDaysTrend.length > 1
        ? padX + (i / (schoolDaysTrend.length - 1)) * usableW
        : padX + usableW / 2;
    const clampedRate = Math.max(0, Math.min(100, pt.rate));
    const y = padY + ((100 - clampedRate) / 100) * usableH;
    return { x, y, pt };
  });

  const linePath =
    points.length > 1
      ? points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(chartH - padY).toFixed(1)} L ${points[0].x.toFixed(1)} ${(chartH - padY).toFixed(1)} Z`
      : '';

  return (
    <div className="h-full bg-white rounded-3xl border border-[#e2e7ee] p-6 shadow-[0_1px_2px_0_rgba(60,64,67,0.06)] flex flex-col justify-between">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-[#1f1f1f]">
              National Daily Attendance Rate
            </h2>
            <p className="text-xs text-[#444746] mt-0.5">
              Live daily attendance rate across active school days (Mon–Fri).
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#e6f4ea] text-[#137333] text-xs font-medium flex-shrink-0">
            Mon–Fri Trend
          </span>
        </div>

        {/* Today's Headline + Hovered Day Summary */}
        <div className="flex flex-wrap items-end justify-between gap-3 p-4 rounded-2xl bg-[#f8fafd] border border-[#e2e7ee]">
          <div>
            <span className="text-[11px] font-medium text-[#444746] block">
              {hoveredIdx !== null && activePoint
                ? `${activePoint.label} (${activePoint.date})`
                : "Today's National Rate"}
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-medium text-[#1f1f1f] tabular-nums">
                {hoveredIdx !== null && activePoint
                  ? activePoint.rate.toFixed(1)
                  : averageAttendanceToday.toFixed(1)}
                %
              </span>
              <span className="text-xs text-[#444746]">
                {activePoint && activePoint.totalMarked > 0
                  ? `${activePoint.presentCount.toLocaleString()} / ${activePoint.totalMarked.toLocaleString()} marked`
                  : 'No attendance records marked'}
              </span>
            </div>
          </div>

          <span className="text-[11px] font-medium text-[#0b57d0] bg-[#d3e3fd]/60 px-3 py-1 rounded-full whitespace-nowrap flex-shrink-0">
            {hasAnyRecords ? 'Present + Late + Half-day' : 'Awaiting school scans'}
          </span>
        </div>

        {/* School Week Line Chart (Mon-Fri) */}
        {schoolDaysTrend.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#444746]">
            School week attendance timeline unavailable.
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="relative w-full">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-auto min-h-[150px] overflow-visible"
                role="img"
                aria-label="Mon-Fri national daily attendance trend chart"
              >
                <defs>
                  <linearGradient id="att-area-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0b57d0" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#0b57d0" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
                {[0, 50, 100].map((tick) => {
                  const y = padY + ((100 - tick) / 100) * usableH;
                  return (
                    <g key={tick}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={chartW - padRight}
                        y2={y}
                        stroke="#e2e7ee"
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x={padX - 6}
                        y={y + 3}
                        textAnchor="end"
                        fill="#747775"
                        fontSize="10"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {/* Area Fill & Trend Line */}
                {areaPath && <path d={areaPath} fill="url(#att-area-grad)" />}
                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#0b57d0"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Interactive Points */}
                {points.map(({ x, y, pt }, idx) => {
                  const isFocused = hoveredIdx === idx || (hoveredIdx === null && idx === points.length - 1);
                  return (
                    <g
                      key={pt.date}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <rect
                        x={x - 16}
                        y={0}
                        width={32}
                        height={chartH}
                        fill="transparent"
                      />
                      <circle
                        cx={x}
                        cy={y}
                        r={isFocused ? 4.5 : 3}
                        fill={isFocused ? '#0b57d0' : '#ffffff'}
                        stroke="#0b57d0"
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Day Labels Row */}
            <div
              className="grid gap-1 px-2 text-center"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, schoolDaysTrend.length)}, minmax(0, 1fr))` }}
            >
              {schoolDaysTrend.map((pt, idx) => {
                const isFocused = hoveredIdx === idx || (hoveredIdx === null && idx === schoolDaysTrend.length - 1);
                return (
                  <button
                    key={pt.date}
                    type="button"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className={`py-1 rounded-lg transition-colors text-[11px] ${isFocused
                      ? 'bg-[#d3e3fd]/60 text-[#041e49] font-semibold'
                      : 'text-[#444746] hover:bg-[#f0f4f9]'
                      }`}
                  >
                    <span className="block">{pt.label}</span>
                    <span className="block text-[10px] text-[#747775] tabular-nums">
                      {pt.rate}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mt-5 pt-3.5 border-t border-[#eff3f8] flex items-center justify-between text-[11px] text-[#444746]">
        <span>Aggregated from active school daily registers</span>
        <span className="font-medium text-[#1f1f1f]">Asia/Colombo</span>
      </div>
    </div>
  );
}

