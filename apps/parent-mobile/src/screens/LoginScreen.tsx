import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { m3Shape, m3Typography, m3FontFamily } from '../theme/tokens';
import { loginParentAccount, registerParentAccount } from '../services/parent-api';

interface LoginScreenProps {
  onLoginSuccess: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<'NAME' | 'PHONE' | 'EMAIL' | 'PASSWORD' | null>(null);

  const handleSubmit = async () => {
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (mode === 'REGISTER' && !fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      if (mode === 'LOGIN') {
        await loginParentAccount(email.trim(), password);
      } else {
        await registerParentAccount({
          fullName: fullName.trim(),
          email: email.trim(),
          phoneNumber: phone.trim() || undefined,
          password,
        });
      }
      onLoginSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={styles.logoRing}>
            <View style={styles.logoBadge}>
              <MaterialIcons name="shield" size={28} color={colors.primary} />
            </View>
          </View>

          <Text style={styles.eyebrow}>STUDENT CARE</Text>
          <Text style={styles.title}>
            {mode === 'LOGIN' ? 'Sign in to Parent Portal' : 'Create Parent Account'}
          </Text>
          <Text style={styles.subtitle}>
            Real-time gate attendance alerts, term results, and official school circulars.
          </Text>

          <View style={styles.modeTrack}>
            <TouchableOpacity
              style={[styles.modePill, mode === 'LOGIN' && styles.modePillActive]}
              onPress={() => {
                setError('');
                setMode('LOGIN');
              }}
            >
              <Text style={[styles.modeText, mode === 'LOGIN' && styles.modeTextActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modePill, mode === 'REGISTER' && styles.modePillActive]}
              onPress={() => {
                setError('');
                setMode('REGISTER');
              }}
            >
              <Text style={[styles.modeText, mode === 'REGISTER' && styles.modeTextActive]}>
                Register
              </Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={16} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.form}>
            {mode === 'REGISTER' ? (
              <>
                <Text style={styles.label}>Full Name</Text>
                <View style={[styles.inputWrap, focusedField === 'NAME' && styles.inputWrapFocused]}>
                  <MaterialIcons
                    name="person-outline"
                    size={18}
                    color={focusedField === 'NAME' ? colors.primary : colors.onSurfaceVariant}
                  />
                  <TextInput
                    style={styles.input}
                    value={fullName}
                    onChangeText={setFullName}
                    onFocus={() => setFocusedField('NAME')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Full name"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <Text style={styles.label}>Phone Number (Optional)</Text>
                <View style={[styles.inputWrap, focusedField === 'PHONE' && styles.inputWrapFocused]}>
                  <MaterialIcons
                    name="phone-android"
                    size={18}
                    color={focusedField === 'PHONE' ? colors.primary : colors.onSurfaceVariant}
                  />
                  <TextInput
                    style={styles.input}
                    value={phone}
                    onChangeText={setPhone}
                    onFocus={() => setFocusedField('PHONE')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="+94 7X XXX XXXX"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="phone-pad"
                  />
                </View>
              </>
            ) : null}

            <Text style={styles.label}>Email Address</Text>
            <View style={[styles.inputWrap, focusedField === 'EMAIL' && styles.inputWrapFocused]}>
              <MaterialIcons
                name="mail-outline"
                size={18}
                color={focusedField === 'EMAIL' ? colors.primary : colors.onSurfaceVariant}
              />
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                onFocus={() => setFocusedField('EMAIL')}
                onBlur={() => setFocusedField(null)}
                placeholder="parent@gmail.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={[styles.inputWrap, focusedField === 'PASSWORD' && styles.inputWrapFocused]}>
              <MaterialIcons
                name="lock-outline"
                size={18}
                color={focusedField === 'PASSWORD' ? colors.primary : colors.onSurfaceVariant}
              />
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                onFocus={() => setFocusedField('PASSWORD')}
                onBlur={() => setFocusedField(null)}
                placeholder="Enter password"
                placeholderTextColor={colors.textMuted}
                secureTextEntry
              />
            </View>

            <TouchableOpacity
              style={styles.btnPrimary}
              onPress={handleSubmit}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              <Text style={styles.btnText}>
                {isLoading
                  ? 'Connecting...'
                  : mode === 'LOGIN'
                  ? 'Sign In'
                  : 'Create Account'}
              </Text>
              <MaterialIcons name="arrow-forward" size={18} color={colors.onPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.footer}>
            <MaterialIcons name="verified-user" size={14} color={colors.primary} />
            <Text style={styles.footerText}>Student Care Guardian Portal</Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: m3Shape.extraLarge,
    paddingHorizontal: 24,
    paddingVertical: 30,
    alignItems: 'center',
  },
  logoRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoBadge: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: {
    ...m3Typography.labelSmall,
    color: colors.primary,
    marginBottom: 6,
  },
  title: {
    ...m3Typography.headlineSmall,
    color: colors.onSurface,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    ...m3Typography.bodyMedium,
    color: colors.onSurfaceVariant,
    textAlign: 'center',
    marginBottom: 18,
  },
  modeTrack: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceContainer,
    borderRadius: m3Shape.full,
    padding: 4,
    width: '100%',
    marginBottom: 16,
  },
  modePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: m3Shape.full,
    alignItems: 'center',
  },
  modePillActive: {
    backgroundColor: colors.surface,
  },
  modeText: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.onSurfaceVariant,
  },
  modeTextActive: {
    color: colors.primary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.dangerSurface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: m3Shape.medium,
    width: '100%',
    marginBottom: 16,
  },
  errorText: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.medium,
    color: colors.danger,
    flex: 1,
  },
  form: {
    width: '100%',
    gap: 10,
  },
  label: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.onSurfaceVariant,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: m3Shape.medium,
    paddingHorizontal: 14,
  },
  inputWrapFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    ...m3Typography.bodyLarge,
    color: colors.onSurface,
    paddingVertical: 0,
  },
  btnPrimary: {
    marginTop: 8,
    width: '100%',
    height: 50,
    backgroundColor: colors.primary,
    borderRadius: m3Shape.full,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnText: {
    ...m3Typography.labelLarge,
    fontSize: 14,
    color: colors.onPrimary,
  },
  footer: {
    marginTop: 22,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
    paddingTop: 14,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerText: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.medium,
    color: colors.onSurfaceVariant,
  },
});
