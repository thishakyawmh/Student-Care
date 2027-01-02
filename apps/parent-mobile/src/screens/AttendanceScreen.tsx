import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { m3Shape, m3Typography, m3FontFamily } from '../theme/tokens';
import { MaterialTopBar } from '../components/MaterialTopBar';
import { LinkStudentPromptCard } from '../components/LinkStudentPromptCard';
import { LinkedChild } from '../types/parent-types';
import { fetchChildMonthlyCalendar } from '../services/parent-api';

interface AttendanceScreenProps {
  child?: LinkedChild;
  onOpenProfile: () => void;
  onLinkStudent: () => void;
}

type DayStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'WEEKEND';

interface CalendarDay {
  day: number;
  status: DayStatus;
  scanTime: string;
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const AttendanceScreen: React.FC<AttendanceScreenProps> = ({
  child,
  onOpenProfile,
  onLinkStudent,
}) => {
  const now = new Date();
  const [calendarYear, setCalendarYear] = useState(now.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState<number>(now.getDate());
  const [liveOverrides, setLiveOverrides] = useState<
    Record<number, { status: DayStatus; scanTime: string }>
  >({});

  useEffect(() => {
    if (!child?.schoolId) {
      setLiveOverrides({});
      return;
    }
    const ym = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}`;
    fetchChildMonthlyCalendar(child.id, child.schoolId, ym)
      .then((res) => {
        const next: Record<number, { status: DayStatus; scanTime: string }> = {};
        for (const d of res.days ?? []) {
          const dayNum = Number(d.attendanceDate.slice(8, 10));
          const st: DayStatus =
            d.status === 'LATE'
              ? 'LATE'
              : d.status === 'ABSENT'
              ? 'ABSENT'
              : 'PRESENT';
          next[dayNum] = {
            status: st,
            scanTime: d.firstInAt
              ? new Date(d.firstInAt).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : st === 'ABSENT'
              ? 'No gate scan'
              : 'Marked',
          };
        }
        setLiveOverrides(next);
      })
      .catch(() => setLiveOverrides({}));
  }, [calendarYear, calendarMonth, child?.id, child?.schoolId]);

  const { weeks, daysInMonth, presentCount, lateCount, absentCount } = useMemo(() => {
    const firstDayOfWeek = new Date(calendarYear, calendarMonth, 1).getDay();
    const totalDays = new Date(calendarYear, calendarMonth + 1, 0).getDate();

    const computedDays: CalendarDay[] = Array.from({ length: totalDays }, (_, i) => {
      const day = i + 1;
      const dayOfWeek = (firstDayOfWeek + i) % 7;
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        return { day, status: 'WEEKEND', scanTime: 'Weekend' };
      }

      if (liveOverrides[day]) {
        return { day, ...liveOverrides[day] };
      }

      return {
        day,
        status: 'ABSENT',
        scanTime: 'No gate scan',
      };
    });

    const cells: Array<CalendarDay | null> = [
      ...Array.from({ length: (firstDayOfWeek + 6) % 7 }, () => null),
      ...computedDays,
    ];
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    const groupedWeeks: Array<Array<CalendarDay | null>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      groupedWeeks.push(cells.slice(i, i + 7));
    }

    return {
      weeks: groupedWeeks,
      daysInMonth: computedDays,
      presentCount: child ? computedDays.filter((d) => d.status === 'PRESENT').length : 0,
      lateCount: child ? computedDays.filter((d) => d.status === 'LATE').length : 0,
      absentCount: child ? computedDays.filter((d) => d.status === 'ABSENT').length : 0,
    };
  }, [calendarYear, calendarMonth, liveOverrides, child]);

  const selectFirstSchoolDay = (year: number, month: number) => {
    const firstDay = new Date(year, month, 1).getDay();
    for (let d = 1; d <= 7; d++) {
      const dow = (firstDay + d - 1) % 7;
      if (dow !== 0 && dow !== 6) {
        setSelectedDay(d);
        return;
      }
    }
    setSelectedDay(1);
  };

  const handlePrevMonth = () => {
    const nextMonth = calendarMonth === 0 ? 11 : calendarMonth - 1;
    const nextYear = calendarMonth === 0 ? calendarYear - 1 : calendarYear;
    setCalendarMonth(nextMonth);
    setCalendarYear(nextYear);
    selectFirstSchoolDay(nextYear, nextMonth);
  };

  const handleNextMonth = () => {
    const nextMonth = calendarMonth === 11 ? 0 : calendarMonth + 1;
    const nextYear = calendarMonth === 11 ? calendarYear + 1 : calendarYear;
    setCalendarMonth(nextMonth);
    setCalendarYear(nextYear);
    selectFirstSchoolDay(nextYear, nextMonth);
  };

  const activeDayRecord =
    daysInMonth.find((d) => d.day === selectedDay) ||
    daysInMonth.find((d) => d.status !== 'WEEKEND') ||
    daysInMonth[0];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MaterialTopBar
        title="Attendance"
        onOpenProfile={onOpenProfile}
      />

      {!child ? (
        <LinkStudentPromptCard
          message="Link your child to view daily biometric gate scan logs and monthly attendance."
          onLinkStudent={onLinkStudent}
        />
      ) : null}

      {/* Compact Google Fit-style Metrics Row */}
      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <Text style={styles.statBoxNum}>{child ? `${child.attendanceRate}%` : '--%'}</Text>
          <Text style={styles.statBoxLabel}>Term Rate</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statBoxNum, { color: colors.success }]}>{presentCount}</Text>
          <Text style={styles.statBoxLabel}>Present</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statBoxNum, { color: colors.warning }]}>{lateCount}</Text>
          <Text style={styles.statBoxLabel}>Late</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statBoxNum, { color: colors.danger }]}>{absentCount}</Text>
          <Text style={styles.statBoxLabel}>Absent</Text>
        </View>
      </View>

      {/* Compact Single-View Monthly Calendar Card */}
      <View style={styles.card}>
        <View style={styles.calendarHeader}>
          <TouchableOpacity
            style={styles.navBtn}
            onPress={handlePrevMonth}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <MaterialIcons name="chevron-left" size={20} color={colors.onSurface} />
          </TouchableOpacity>

          <Text style={styles.monthTitle}>
            {MONTH_NAMES[calendarMonth]} {calendarYear}
          </Text>

          <TouchableOpacity
            style={styles.navBtn}
            onPress={handleNextMonth}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <MaterialIcons name="chevron-right" size={20} color={colors.onSurface} />
          </TouchableOpacity>
        </View>

        {/* Weekday Headers */}
        <View style={styles.weekRow}>
          {WEEKDAYS.map((label, idx) => (
            <View key={idx} style={styles.daySlot}>
              <Text style={styles.weekdayText}>{label}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Rows (Numbers Only, Compact Circles) */}
        <View style={styles.calendarGrid}>
          {weeks.map((week, wIdx) => (
            <View key={wIdx} style={styles.weekRow}>
              {week.map((d, cIdx) => {
                if (!d) {
                  return <View key={`empty-${wIdx}-${cIdx}`} style={styles.daySlot} />;
                }

                const isSelected = d.day === selectedDay;
                const isWeekend = d.status === 'WEEKEND';

                const circleStyle =
                  !child && !isWeekend
                    ? { backgroundColor: colors.surfaceContainerLow, color: colors.textMuted }
                    : d.status === 'PRESENT'
                    ? { backgroundColor: colors.successSurface, color: colors.success }
                    : d.status === 'LATE'
                    ? { backgroundColor: colors.warningSurface, color: colors.warning }
                    : d.status === 'ABSENT'
                    ? { backgroundColor: colors.dangerSurface, color: colors.danger }
                    : { backgroundColor: 'transparent', color: colors.textMuted };

                return (
                  <View key={d.day} style={styles.daySlot}>
                    <TouchableOpacity
                      disabled={isWeekend}
                      onPress={() => setSelectedDay(d.day)}
                      activeOpacity={0.75}
                      style={[
                        styles.dayCircle,
                        { backgroundColor: circleStyle.backgroundColor },
                        isSelected && styles.dayCircleSelected,
                      ]}
                    >
                      <Text style={[styles.dayNum, { color: circleStyle.color }]}>
                        {d.day}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ))}
        </View>

        {/* Status Legend at Bottom of Calendar */}
        <View style={styles.legendRow}>
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
              <Text style={styles.legendText}>Present</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.warning }]} />
              <Text style={styles.legendText}>Late</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.danger }]} />
              <Text style={styles.legendText}>Absent</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Selected Day Gate Scan Card (Outside Calendar) */}
      <View style={styles.dayDetailCard}>
        <View style={styles.dayDetailLeft}>
          <View style={styles.dayDetailIcon}>
            <MaterialIcons name="fingerprint" size={20} color={colors.primary} />
          </View>
          <View>
            <Text style={styles.dayDetailTitle}>
              {MONTH_SHORT[calendarMonth]} {activeDayRecord.day}, {calendarYear} •{' '}
              {child || activeDayRecord.status === 'WEEKEND'
                ? activeDayRecord.status
                : 'UNLINKED'}
            </Text>
            <Text style={styles.dayDetailSub}>Biometric Gate Scan</Text>
          </View>
        </View>
        <Text style={styles.dayDetailTime}>
          {child ? activeDayRecord.scanTime : 'Link student'}
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 18,
    paddingBottom: 24,
    gap: 12,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: m3Shape.large,
    paddingVertical: 11,
    alignItems: 'center',
    gap: 1,
  },
  statBoxNum: {
    ...m3Typography.titleMedium,
    fontSize: 17,
    color: colors.onSurface,
    fontVariant: ['tabular-nums'],
  },
  statBoxLabel: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.medium,
    fontSize: 11,
    color: colors.onSurfaceVariant,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: m3Shape.extraLarge,
    padding: 16,
    gap: 12,
  },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    ...m3Typography.titleMedium,
    color: colors.onSurface,
    textAlign: 'center',
  },
  legendRow: {
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingTop: 10,
    alignItems: 'center',
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  legendText: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 11,
    color: colors.onSurfaceVariant,
  },
  calendarGrid: {
    gap: 6,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  daySlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 11,
    color: colors.onSurfaceVariant,
    paddingBottom: 2,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  dayNum: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  dayDetailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: m3Shape.extraLarge,
    padding: 16,
    gap: 12,
  },
  dayDetailLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  dayDetailIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayDetailTitle: {
    ...m3Typography.titleSmall,
    fontSize: 13,
    color: colors.onSurface,
  },
  dayDetailSub: {
    ...m3Typography.bodySmall,
    fontSize: 11,
    color: colors.onSurfaceVariant,
  },
  dayDetailTime: {
    ...m3Typography.titleSmall,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
});
