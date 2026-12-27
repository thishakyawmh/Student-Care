import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { MaterialIcons } from '@expo/vector-icons';
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { colors } from './src/theme/colors';
import { m3FontFamily, m3Shape, m3Typography } from './src/theme/tokens';
import { LoginScreen } from './src/screens/LoginScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ChildSwitcherModal } from './src/components/ChildSwitcherModal';
import {
  mockLinkedChildren,
  mockParentNotices,
  mockParentUser,
} from './src/mock/parent-mock-data';

export type DockTab = 'HOME' | 'ATTENDANCE' | 'RESULTS' | 'NOTICES';

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>['name'];

interface DockItem {
  tab: DockTab;
  label: string;
  icon: MaterialIconName;
  activeIcon: MaterialIconName;
}

const DOCK_ITEMS: DockItem[] = [
  { tab: 'HOME', label: 'Home', icon: 'home', activeIcon: 'home' },
  {
    tab: 'ATTENDANCE',
    label: 'Attendance',
    icon: 'event-available',
    activeIcon: 'event-available',
  },
  {
    tab: 'RESULTS',
    label: 'Results',
    icon: 'analytics',
    activeIcon: 'analytics',
  },
  {
    tab: 'NOTICES',
    label: 'Notices',
    icon: 'notifications-none',
    activeIcon: 'notifications',
  },
];

const PLACEHOLDER_TAB_COPY: Record<
  Exclude<DockTab, 'HOME'>,
  { title: string; subtitle: string; icon: MaterialIconName }
> = {
  ATTENDANCE: {
    title: 'Attendance',
    subtitle: 'Add AttendanceScreen.tsx under src/screens/ to display gate scan history.',
    icon: 'event-available',
  },
  RESULTS: {
    title: 'Results',
    subtitle: 'Add ResultsScreen.tsx under src/screens/ to display term report cards.',
    icon: 'analytics',
  },
  NOTICES: {
    title: 'Notices',
    subtitle: 'Add NoticesScreen.tsx under src/screens/ to display school circulars.',
    icon: 'notifications',
  },
};

export default function App() {
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('HOME');
  const [selectedChildId, setSelectedChildId] = useState(mockParentUser.activeChildId);
  const [showChildSwitcher, setShowChildSwitcher] = useState(false);

  if (!fontsLoaded) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar style="dark" backgroundColor={colors.background} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" backgroundColor={colors.background} />
        <LoginScreen onLoginSuccess={() => setIsAuthenticated(true)} />
      </SafeAreaView>
    );
  }

  const activeChild =
    mockLinkedChildren.find((child) => child.id === selectedChildId) ??
    mockLinkedChildren[0];
  const unreadNoticeCount = mockParentNotices.filter((n) => !n.isRead).length;

  const handleOpenProfile = () => {
    Alert.alert(
      mockParentUser.name,
      `${mockParentUser.phone}\n${mockParentUser.email}`,
      [
        { text: 'Close', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            setIsAuthenticated(false);
            setActiveTab('HOME');
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" backgroundColor={colors.background} />

      <View style={styles.content}>
        {activeTab === 'HOME' ? (
          <HomeScreen
            child={activeChild}
            notices={mockParentNotices}
            onOpenChildSwitcher={() => setShowChildSwitcher(true)}
            onOpenProfile={handleOpenProfile}
            onNavigateTab={setActiveTab}
          />
        ) : (
          <View style={styles.placeholderContainer}>
            <View style={styles.placeholderIconWrap}>
              <MaterialIcons
                name={PLACEHOLDER_TAB_COPY[activeTab].icon}
                size={28}
                color={colors.primary}
              />
            </View>
            <Text style={styles.placeholderTitle}>
              {PLACEHOLDER_TAB_COPY[activeTab].title}
            </Text>
            <Text style={styles.placeholderSubtitle}>
              {PLACEHOLDER_TAB_COPY[activeTab].subtitle}
            </Text>
            <TouchableOpacity
              style={styles.backHomeBtn}
              onPress={() => setActiveTab('HOME')}
              activeOpacity={0.8}
            >
              <Text style={styles.backHomeBtnText}>Back to Home</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.navBar}>
        {DOCK_ITEMS.map((item) => {
          const isActive = activeTab === item.tab;
          const showBadge = item.tab === 'NOTICES' && unreadNoticeCount > 0;

          return (
            <TouchableOpacity
              key={item.tab}
              style={styles.navItem}
              onPress={() => setActiveTab(item.tab)}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={item.label}
            >
              <View style={[styles.navPill, isActive && styles.navPillActive]}>
                <MaterialIcons
                  name={isActive ? item.activeIcon : item.icon}
                  size={22}
                  color={isActive ? colors.onPrimaryContainer : colors.onSurfaceVariant}
                />
                {showBadge ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{unreadNoticeCount}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ChildSwitcherModal
        visible={showChildSwitcher}
        childrenList={mockLinkedChildren}
        selectedChildId={activeChild.id}
        onSelectChild={setSelectedChildId}
        onClose={() => setShowChildSwitcher(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
  placeholderContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  placeholderIconWrap: {
    width: 60,
    height: 60,
    borderRadius: m3Shape.full,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  placeholderTitle: {
    ...m3Typography.headlineSmall,
    color: colors.onSurface,
  },
  placeholderSubtitle: {
    ...m3Typography.bodyMedium,
    color: colors.onSurfaceVariant,
    textAlign: 'center',
  },
  backHomeBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: m3Shape.full,
    backgroundColor: colors.primary,
  },
  backHomeBtnText: {
    ...m3Typography.labelLarge,
    color: colors.onPrimary,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.navBarSurface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outlineVariant,
    paddingTop: 10,
    paddingBottom: 12,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  navPill: {
    width: 64,
    height: 32,
    borderRadius: m3Shape.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  navPillActive: {
    backgroundColor: colors.primaryContainer,
  },
  navLabel: {
    fontFamily: m3FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.onSurfaceVariant,
  },
  navLabelActive: {
    fontFamily: m3FontFamily.semiBold,
    color: colors.onSurface,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 12,
    minWidth: 16,
    height: 16,
    borderRadius: m3Shape.full,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontFamily: m3FontFamily.bold,
    fontSize: 10,
    lineHeight: 12,
    color: colors.onPrimary,
  },
});
