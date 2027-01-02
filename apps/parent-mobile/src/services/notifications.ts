import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { registerParentPushToken } from './parent-api';

const GATE_CHANNEL_ID = 'gate-alerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    priority: Notifications.AndroidNotificationPriority.MAX,
  }),
});

/**
 * Requests OS notification permissions, configures the Android heads-up channel,
 * and registers an Expo Push Token with the backend when running in a dev/production build.
 */
export async function initializeParentNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;

    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(GATE_CHANNEL_ID, {
        name: 'Gate Arrival & Departure Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#0b57d0',
        sound: 'default',
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    }

    if (finalStatus !== 'granted') {
      return;
    }

    // Remote Expo Push token registration succeeds in Expo Dev Builds / standalone APKs.
    // On Android Expo Go (SDK 53+), local OS tray popups still work via polling.
    const tokenRes = await Notifications.getExpoPushTokenAsync().catch(() => null);
    if (tokenRes?.data) {
      await registerParentPushToken({
        expoPushToken: tokenRes.data,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      }).catch(() => {});
    }
  } catch {
    // Non-fatal: app keeps working with in-app banner & polling
  }
}

/**
 * Displays an immediate OS heads-up / notification-tray popup on the device.
 */
export async function triggerLocalGateNotification(params: {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        data: params.data ?? {},
        sound: 'default',
        ...(Platform.OS === 'android'
          ? {
              channelId: GATE_CHANNEL_ID,
              priority: Notifications.AndroidNotificationPriority.MAX,
            }
          : {}),
      },
      trigger: null,
    });
  } catch {
    // Ignore if OS notification permission was declined
  }
}

/**
 * Subscribes to incoming push notifications and user taps on OS notification popups.
 */
export function subscribeToNotificationEvents(handlers: {
  onReceiveRemote?: () => void;
  onTapNotification?: (data: Record<string, unknown>) => void;
}): () => void {
  const receiveSub = Notifications.addNotificationReceivedListener(() => {
    handlers.onReceiveRemote?.();
  });

  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
    handlers.onTapNotification?.(data);
  });

  return () => {
    receiveSub.remove();
    responseSub.remove();
  };
}

