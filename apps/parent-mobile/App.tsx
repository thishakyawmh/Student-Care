import React, { useEffect, useRef, useState } from 'react';
import {
  SafeAreaView,
  StatusBar,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  AppState,
  Vibration,
} from 'react-native';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { MaterialIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { colors } from './src/theme/colors';
import { m3Shape, m3FontFamily } from './src/theme/tokens';
import { LinkedChild, ParentNotice } from './src/types/parent-types';
import {
  fetchChildNotices,
  fetchChildResults,
  fetchLinkedChildren,
  fetchParentNotifications,
  isParentLiveSession,
  logoutParentAccount,
  markAllParentNotificationsRead,
  markParentNotificationRead,
  ParentGateNotification,
} from './src/services/parent-api';
import {
  initializeParentNotifications,
  subscribeToNotificationEvents,
  triggerLocalGateNotification,
} from './src/services/notifications';
import { LoginScreen } from './src/screens/LoginScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { AttendanceScreen } from './src/screens/AttendanceScreen';
import { ResultsScreen } from './src/screens/ResultsScreen';
import { NoticesScreen } from './src/screens/NoticesScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { ChildSwitcherModal } from './src/components/ChildSwitcherModal';

export type DockTab = 'HOME' | 'ATTENDANCE' | 'RESULTS' | 'NOTICES';

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>['name'];

/**
 * Strictly 4 destinations in the bottom dock (M3 Navigation Bar):
 * Home | Attendance | Results | Notices
 * Profile & Account settings open via the Google Account avatar in the Top App Bar.
 */
const DOCK_TABS: Array<{
  key: DockTab;
  label: string;
  icon: MaterialIconName;
}> = [
  { key: 'HOME', label: 'Home', icon: 'home' },
  { key: 'ATTENDANCE', label: 'Attendance', icon: 'event-available' },
  { key: 'RESULTS', label: 'Results', icon: 'insights' },
  { key: 'NOTICES', label: 'Notices', icon: 'notifications' },
];

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('HOME');
  const [showProfileScreen, setShowProfileScreen] = useState(false);
  const [openLinkChildOnProfile, setOpenLinkChildOnProfile] = useState(false);
  const [childrenList, setChildrenList] = useState<LinkedChild[]>([]);
  const [activeChildId, setActiveChildId] = useState<string>('');
  const [schoolNotices, setSchoolNotices] = useState<ParentNotice[]>([]);
  const [gateNotifications, setGateNotifications] = useState<ParentGateNotification[]>([]);
  const [showChildSwitcher, setShowChildSwitcher] = useState(false);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const initialPollDoneRef = useRef(false);

  const syncGateNotifications = async () => {
    if (!isParentLiveSession()) return;
    try {
      const res = await fetchParentNotifications(30);
      const list = res.notifications ?? [];
      if (initialPollDoneRef.current) {
        const incoming = list.find(
          (n) => !n.isRead && !seenNotificationIdsRef.current.has(n.id)
        );
        if (incoming) {
          Vibration.vibrate([0, 180, 90, 180]);
          void triggerLocalGateNotification({
            title: incoming.title,
            body: incoming.body,
            data: incoming.data,
          });
          void syncLiveParentPortal();
        }
      }
      for (const n of list) {
        seenNotificationIdsRef.current.add(n.id);
      }
      initialPollDoneRef.current = true;
      setGateNotifications(list);
    } catch {
      // Keep existing feed on transient network drop
    }
  };

  const syncLiveParentPortal = async () => {
    if (!isParentLiveSession()) return;
    try {
      const apiChildren = await fetchLinkedChildren();
      setChildrenList((prev) =>
        apiChildren.map((nextChild) => {
          const existing = prev.find((c) => c.id === nextChild.id);
          return existing
            ? {
                ...nextChild,
                terms: existing.terms,
                marks: existing.marks,
                termAverage: existing.termAverage,
              }
            : nextChild;
        })
      );
      if (apiChildren.length > 0) {
        setActiveChildId((prev) =>
          apiChildren.some((c) => c.id === prev) ? prev : apiChildren[0].id
        );
      }
    } catch {
      // Preserve existing state if transient error occurs
    }
  };

  useEffect(() => {
    if (!isAuthenticated || !isParentLiveSession()) return;
    void initializeParentNotifications();
    void syncGateNotifications();
    const timer = setInterval(() => {
      void syncGateNotifications();
    }, 6000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void syncGateNotifications();
        void syncLiveParentPortal();
      }
    });
    const unsubscribeNotifications = subscribeToNotificationEvents({
      onReceiveRemote: () => {
        void syncGateNotifications();
        void syncLiveParentPortal();
      },
      onTapNotification: () => {
        setActiveTab('ATTENDANCE');
        void syncLiveParentPortal();
      },
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      unsubscribeNotifications();
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !isParentLiveSession()) return;
    const child = childrenList.find((c) => c.id === activeChildId);
    if (!child?.schoolId) return;

    Promise.allSettled([
      fetchChildResults(child.id, child.schoolId),
      fetchChildNotices(child.id, child.schoolId, child.schoolName),
    ]).then(([resTerms, resNotices]) => {
      if (resTerms.status === 'fulfilled' && resTerms.value.length > 0) {
        setChildrenList((prev) =>
          prev.map((c) =>
            c.id === child.id
              ? {
                  ...c,
                  terms: resTerms.value,
                  marks: resTerms.value[0].marks,
                  termAverage: resTerms.value[0].average,
                }
              : c
          )
        );
      }
      if (resNotices.status === 'fulfilled') {
        setSchoolNotices(resNotices.value);
      }
    });
  }, [activeChildId, isAuthenticated]);

  const activeChild =
    childrenList.find((c) => c.id === activeChildId) || childrenList[0];

  const mappedGateNotices: ParentNotice[] = gateNotifications.map((gn) => ({
    id: gn.id,
    title: gn.title,
    content: gn.body,
    schoolName: gn.schoolName || 'School Gate',
    priority: gn.data?.attendanceStatus === 'LATE' ? 'URGENT' : 'NORMAL',
    date: new Date(gn.createdAt).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }),
    isRead: gn.isRead,
  }));

  const notices: ParentNotice[] = [...mappedGateNotices, ...schoolNotices];

  const unreadCount = notices.filter((n) => !n.isRead).length;

  const handleMarkNoticeRead = (noticeId: string) => {
    const isGateNotif = gateNotifications.some((gn) => gn.id === noticeId);
    if (isGateNotif) {
      setGateNotifications((prev) =>
        prev.map((gn) => (gn.id === noticeId ? { ...gn, isRead: true } : gn))
      );
      void markParentNotificationRead(noticeId).catch(() => {});
      return;
    }
    setSchoolNotices((prev) =>
      prev.map((n) => (n.id === noticeId ? { ...n, isRead: true } : n))
    );
  };

  const handleMarkAllNoticesRead = () => {
    setGateNotifications((prev) => prev.map((gn) => ({ ...gn, isRead: true })));
    setSchoolNotices((prev) => prev.map((n) => ({ ...n, isRead: true })));
    void markAllParentNotificationsRead().catch(() => {});
  };

  const handleLinkStudentSuccess = (newChild: LinkedChild) => {
    setChildrenList((prev) => [...prev, newChild]);
    setActiveChildId(newChild.id);
    void syncLiveParentPortal();
  };

  const handleUnlinkStudent = (studentId: string) => {
    setChildrenList((prev) => {
      const remaining = prev.filter((c) => c.id !== studentId);
      setActiveChildId((currentId) => {
        if (currentId !== studentId) return currentId;
        return remaining[0]?.id ?? '';
      });
      if (remaining.length === 0) {
        setSchoolNotices([]);
      }
      return remaining;
    });
    void syncLiveParentPortal();
  };

  if (!fontsLoaded && !fontError) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ExpoStatusBar style="dark" />
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ExpoStatusBar style="dark" />
        <LoginScreen
          onLoginSuccess={() => {
            setIsAuthenticated(true);
            void syncLiveParentPortal();
          }}
        />
      </SafeAreaView>
    );
  }

  if (showProfileScreen) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ExpoStatusBar style="dark" />
        <ProfileScreen
          childrenList={childrenList}
          activeChildId={activeChildId}
          onSelectChild={(id) => setActiveChildId(id)}
          onBack={() => {
            setShowProfileScreen(false);
            setOpenLinkChildOnProfile(false);
          }}
          onLogout={async () => {
            await logoutParentAccount();
            setShowProfileScreen(false);
            setOpenLinkChildOnProfile(false);
            setChildrenList([]);
            setActiveChildId('');
            setSchoolNotices([]);
            setGateNotifications([]);
            seenNotificationIdsRef.current.clear();
            initialPollDoneRef.current = false;
            setIsAuthenticated(false);
          }}
          onLinkStudentSuccess={handleLinkStudentSuccess}
          onUnlinkStudent={handleUnlinkStudent}
          initialOpenLinkModal={openLinkChildOnProfile}
        />
      </SafeAreaView>
    );
  }

  const openLinkStudentFlow = () => {
    setOpenLinkChildOnProfile(true);
    setShowProfileScreen(true);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ExpoStatusBar style="dark" />

      {/* Main Content Area */}
      <View style={styles.screenContainer}>
        {activeTab === 'HOME' && (
          <HomeScreen
            child={activeChild}
            notices={notices}
            onOpenChildSwitcher={() => setShowChildSwitcher(true)}
            onOpenProfile={() => setShowProfileScreen(true)}
            onLinkStudent={openLinkStudentFlow}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}
        {activeTab === 'ATTENDANCE' && (
          <AttendanceScreen
            child={activeChild}
            onOpenProfile={() => setShowProfileScreen(true)}
            onLinkStudent={openLinkStudentFlow}
          />
        )}
        {activeTab === 'RESULTS' && (
          <ResultsScreen
            child={activeChild}
            onOpenProfile={() => setShowProfileScreen(true)}
            onLinkStudent={openLinkStudentFlow}
          />
        )}
        {activeTab === 'NOTICES' && (
          <NoticesScreen
            notices={notices}
            hasLinkedChild={Boolean(activeChild)}
            onMarkRead={handleMarkNoticeRead}
            onMarkAllRead={handleMarkAllNoticesRead}
            onOpenProfile={() => setShowProfileScreen(true)}
            onLinkStudent={openLinkStudentFlow}
          />
        )}
      </View>

      {/* Child Switcher Material 3 Bottom Sheet */}
      <ChildSwitcherModal
        visible={showChildSwitcher}
        childrenList={childrenList}
        selectedChildId={activeChildId}
        onSelectChild={(id) => setActiveChildId(id)}
        onClose={() => setShowChildSwitcher(false)}
        onLinkNewChild={() => {
          setOpenLinkChildOnProfile(true);
          setShowProfileScreen(true);
        }}
      />

      {/* 4-Button Google Material 3 Bottom Dock */}
      <View style={styles.bottomDock}>
        {DOCK_TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          const showBadge = tab.key === 'NOTICES' && unreadCount > 0;

          return (
            <TouchableOpacity
              key={tab.key}
              style={styles.tabBtn}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={tab.label}
            >
              <View style={[styles.tabIndicator, isActive && styles.tabIndicatorActive]}>
                <MaterialIcons
                  name={tab.icon}
                  size={22}
                  color={isActive ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                />
                {showBadge ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  isActive ? styles.tabLabelActive : styles.tabLabelInactive,
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
  },
  screenContainer: {
    flex: 1,
  },
  bottomDock: {
    flexDirection: 'row',
    height: Platform.OS === 'ios' ? 80 : 74,
    backgroundColor: colors.navBarSurface,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 16 : 10,
    paddingHorizontal: 12,
  },
  tabBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    gap: 4,
  },
  tabIndicator: {
    width: 64,
    height: 32,
    borderRadius: m3Shape.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabIndicatorActive: {
    backgroundColor: colors.primaryContainer,
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 12,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.navBarSurface,
  },
  badgeText: {
    fontFamily: m3FontFamily.bold,
    color: '#ffffff',
    fontSize: 9,
  },
  tabLabel: {
    fontFamily: m3FontFamily.medium,
    fontSize: 12,
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    fontFamily: m3FontFamily.bold,
    color: colors.onSurface,
  },
  tabLabelInactive: {
    fontFamily: m3FontFamily.medium,
    color: colors.onSurfaceVariant,
  },
});
