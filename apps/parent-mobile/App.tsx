import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  StatusBar,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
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
  isParentLiveSession,
  logoutParentAccount,
} from './src/services/parent-api';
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
  const [notices, setNotices] = useState<ParentNotice[]>([]);
  const [showChildSwitcher, setShowChildSwitcher] = useState(false);

  const syncLiveParentPortal = async () => {
    if (!isParentLiveSession()) return;
    try {
      const apiChildren = await fetchLinkedChildren();
      setChildrenList(apiChildren);
      if (apiChildren.length > 0) {
        setActiveChildId((prev) =>
          apiChildren.some((c) => c.id === prev) ? prev : apiChildren[0].id
        );
      }
    } catch {
      setChildrenList([]);
    }
  };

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
        setNotices(resNotices.value);
      }
    });
  }, [activeChildId, isAuthenticated]);

  const activeChild =
    childrenList.find((c) => c.id === activeChildId) || childrenList[0];

  const unreadCount = notices.filter((n) => !n.isRead).length;

  const handleMarkNoticeRead = (noticeId: string) => {
    setNotices((prev) =>
      prev.map((n) => (n.id === noticeId ? { ...n, isRead: true } : n))
    );
  };

  const handleMarkAllNoticesRead = () => {
    setNotices((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleLinkStudentSuccess = (newChild: LinkedChild) => {
    setChildrenList((prev) => [...prev, newChild]);
    setActiveChildId(newChild.id);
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
            setNotices([]);
            setIsAuthenticated(false);
          }}
          onLinkStudentSuccess={handleLinkStudentSuccess}
          initialOpenLinkModal={openLinkChildOnProfile}
        />
      </SafeAreaView>
    );
  }

  if (!activeChild) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ExpoStatusBar style="dark" />
        <View style={styles.emptyPortalBox}>
          <MaterialIcons name="person-add-alt-1" size={40} color={colors.primary} />
          <Text style={styles.emptyPortalTitle}>No Linked Students</Text>
          <Text style={styles.emptyPortalSub}>
            Link your child using your School ID, Admission Number, and NIC to view live records.
          </Text>
          <TouchableOpacity
            style={styles.emptyPortalBtn}
            onPress={() => {
              setOpenLinkChildOnProfile(true);
              setShowProfileScreen(true);
            }}
          >
            <Text style={styles.emptyPortalBtnText}>Link a Student</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.emptyPortalSecondaryBtn}
            onPress={async () => {
              await logoutParentAccount();
              setIsAuthenticated(false);
            }}
          >
            <Text style={styles.emptyPortalSecondaryText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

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
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}
        {activeTab === 'ATTENDANCE' && (
          <AttendanceScreen
            child={activeChild}
            onOpenProfile={() => setShowProfileScreen(true)}
          />
        )}
        {activeTab === 'RESULTS' && (
          <ResultsScreen
            child={activeChild}
            onOpenProfile={() => setShowProfileScreen(true)}
          />
        )}
        {activeTab === 'NOTICES' && (
          <NoticesScreen
            notices={notices}
            onMarkRead={handleMarkNoticeRead}
            onMarkAllRead={handleMarkAllNoticesRead}
            onOpenProfile={() => setShowProfileScreen(true)}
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
  emptyPortalBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
    gap: 10,
  },
  emptyPortalTitle: {
    fontFamily: m3FontFamily.bold,
    fontSize: 20,
    color: colors.onSurface,
  },
  emptyPortalSub: {
    fontFamily: m3FontFamily.regular,
    fontSize: 13,
    color: colors.onSurfaceVariant,
    textAlign: 'center',
    marginBottom: 8,
  },
  emptyPortalBtn: {
    backgroundColor: colors.primary,
    borderRadius: m3Shape.full,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  emptyPortalBtnText: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 14,
    color: colors.onPrimary,
  },
  emptyPortalSecondaryBtn: {
    paddingVertical: 10,
  },
  emptyPortalSecondaryText: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 13,
    color: colors.primary,
  },
});
