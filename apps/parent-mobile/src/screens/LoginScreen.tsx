import React, { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { m3FontFamily, m3Shape, m3Typography } from '../theme/tokens';
import {
  confirmParentPasswordReset,
  loginParentAccount,
  registerParentAccount,
  requestParentPasswordReset,
  resendParentVerificationCode,
  verifyParentEmailCode,
} from '../services/parent-api';

interface LoginScreenProps {
  onLoginSuccess: () => void;
}

type AuthView = 'LOGIN' | 'REGISTER' | 'VERIFY_EMAIL' | 'FORGOT_PASSWORD';
type FocusKey =
  | 'FIRST_NAME'
  | 'LAST_NAME'
  | 'PHONE'
  | 'EMAIL'
  | 'PASSWORD'
  | 'CODE'
  | 'NEW_PASSWORD'
  | 'CONFIRM_PASSWORD'
  | null;

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [view, setView] = useState<AuthView>('LOGIN');

  // Shared credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');

  // Email verification & password reset
  const [verificationCode, setVerificationCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState('');
  const [resetStep, setResetStep] = useState<'EMAIL' | 'CODE'>('EMAIL');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // UI feedback
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [needsVerifyPrompt, setNeedsVerifyPrompt] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusKey>(null);

  const switchTab = (next: 'LOGIN' | 'REGISTER') => {
    setError('');
    setSuccessMsg('');
    setNeedsVerifyPrompt(false);
    setDevCodeHint('');
    setView(next);
  };

  const handleSignIn = async () => {
    if (!email.trim() || !password) {
      setError('Please enter your email address and password.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setNeedsVerifyPrompt(false);
    setIsLoading(true);
    try {
      await loginParentAccount(email.trim(), password);
      onLoginSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setError(msg);
      if (msg.toLowerCase().includes('verify your email')) {
        setNeedsVerifyPrompt(true);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      setError('Please enter your first name and last name.');
      return;
    }
    if (!mobileNumber.trim() || mobileNumber.trim().length < 7) {
      setError('Please enter a valid mobile number.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid parent email address.');
      return;
    }
    if (!password || password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setIsLoading(true);
    try {
      const res = await registerParentAccount({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim().toLowerCase(),
        phoneNumber: mobileNumber.trim(),
        password,
      });
      setVerificationCode('');
      setDevCodeHint(res.devVerificationCode || '');
      setSuccessMsg(`A 6-digit verification code has been sent to ${email.trim().toLowerCase()}.`);
      setView('VERIFY_EMAIL');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmail = async () => {
    if (!/^\d{6}$/.test(verificationCode.trim())) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setIsLoading(true);
    try {
      await verifyParentEmailCode(email.trim(), verificationCode.trim());
      setDevCodeHint('');
      setVerificationCode('');
      setNeedsVerifyPrompt(false);
      setSuccessMsg('Email verified! You can now sign in with your email and password.');
      setView('LOGIN');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!email.trim()) return;
    setError('');
    setIsLoading(true);
    try {
      const res = await resendParentVerificationCode(email.trim());
      if (res.devVerificationCode) setDevCodeHint(res.devVerificationCode);
      setSuccessMsg(`Verification code resent to ${email.trim()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendResetCode = async () => {
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter your registered parent email address.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setIsLoading(true);
    try {
      const res = await requestParentPasswordReset(email.trim());
      setDevCodeHint(res.devResetCode || '');
      setVerificationCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setResetStep('CODE');
      setSuccessMsg(
        `If an account exists for ${email.trim()}, a 6-digit reset verification code has been sent.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmPasswordReset = async () => {
    if (!/^\d{6}$/.test(verificationCode.trim())) {
      setError('Please enter the 6-digit reset verification code.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setIsLoading(true);
    try {
      await confirmParentPasswordReset({
        email: email.trim(),
        code: verificationCode.trim(),
        newPassword,
      });
      setPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setVerificationCode('');
      setDevCodeHint('');
      setResetStep('EMAIL');
      setSuccessMsg('Password reset complete. Sign in with your new password.');
      setView('LOGIN');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const renderHeading = () => {
    if (view === 'REGISTER') {
      return {
        title: 'Create Parent Account',
        subtitle: 'Register with your mobile number and email to link your child.',
      };
    }
    if (view === 'VERIFY_EMAIL') {
      return {
        title: 'Verify Your Email',
        subtitle: `Enter the 6-digit verification code sent to ${email || 'your email'}.`,
      };
    }
    if (view === 'FORGOT_PASSWORD') {
      return {
        title: 'Reset Password',
        subtitle:
          resetStep === 'EMAIL'
            ? 'Enter your registered parent email address to receive a verification code.'
            : `Enter the 6-digit code sent to ${email} and choose a new password.`,
      };
    }
    return {
      title: 'Sign in to Parent Portal',
      subtitle: 'Real-time gate attendance alerts, term results, and school circulars.',
    };
  };

  const heading = renderHeading();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <Image
            source={require('../../assets/logo.png')}
            style={styles.logoImage}
            resizeMode="contain"
          />

          <Text style={styles.eyebrow}>STUDENT CARE</Text>
          <Text style={styles.title}>{heading.title}</Text>
          <Text style={styles.subtitle}>{heading.subtitle}</Text>

          {(view === 'LOGIN' || view === 'REGISTER') && (
            <View style={styles.modeTrack}>
              <TouchableOpacity
                style={[styles.modePill, view === 'LOGIN' && styles.modePillActive]}
                onPress={() => switchTab('LOGIN')}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeText, view === 'LOGIN' && styles.modeTextActive]}>
                  Sign In
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modePill, view === 'REGISTER' && styles.modePillActive]}
                onPress={() => switchTab('REGISTER')}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeText, view === 'REGISTER' && styles.modeTextActive]}>
                  Register
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {successMsg ? (
            <View style={styles.successBanner}>
              <MaterialIcons name="check-circle-outline" size={16} color={colors.success} />
              <Text style={styles.successText}>{successMsg}</Text>
            </View>
          ) : null}

          {devCodeHint ? (
            <View style={styles.devCodeBanner}>
              <MaterialIcons name="info-outline" size={15} color={colors.primary} />
              <Text style={styles.devCodeText}>
                Verification code (dev): <Text style={styles.devCodeBold}>{devCodeHint}</Text>
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={16} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorText}>{error}</Text>
                {needsVerifyPrompt && (
                  <TouchableOpacity
                    onPress={async () => {
                      setError('');
                      await handleResendCode();
                      setView('VERIFY_EMAIL');
                    }}
                    style={{ marginTop: 4 }}
                  >
                    <Text style={styles.inlineLink}>Enter or resend verification code →</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : null}

          {/* SIGN IN VIEW */}
          {view === 'LOGIN' && (
            <View style={styles.form}>
              <Text style={styles.label}>Parent Email Address</Text>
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
              <View
                style={[styles.inputWrap, focusedField === 'PASSWORD' && styles.inputWrapFocused]}
              >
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
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons
                    name={showPassword ? 'visibility-off' : 'visibility'}
                    size={18}
                    color={colors.onSurfaceVariant}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.forgotRow}>
                <TouchableOpacity
                  onPress={() => {
                    setError('');
                    setSuccessMsg('');
                    setDevCodeHint('');
                    setResetStep('EMAIL');
                    setView('FORGOT_PASSWORD');
                  }}
                >
                  <Text style={styles.forgotText}>Forgot password?</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.btnPrimary}
                onPress={handleSignIn}
                disabled={isLoading}
                activeOpacity={0.85}
              >
                <Text style={styles.btnText}>{isLoading ? 'Signing in...' : 'Sign In'}</Text>
                <MaterialIcons name="arrow-forward" size={18} color={colors.onPrimary} />
              </TouchableOpacity>
            </View>
          )}

          {/* REGISTER VIEW */}
          {view === 'REGISTER' && (
            <View style={styles.form}>
              <View style={styles.nameRow}>
                <View style={styles.nameCol}>
                  <Text style={styles.label}>First Name</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      focusedField === 'FIRST_NAME' && styles.inputWrapFocused,
                    ]}
                  >
                    <TextInput
                      style={styles.input}
                      value={firstName}
                      onChangeText={setFirstName}
                      onFocus={() => setFocusedField('FIRST_NAME')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="First name"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={styles.nameCol}>
                  <Text style={styles.label}>Last Name</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      focusedField === 'LAST_NAME' && styles.inputWrapFocused,
                    ]}
                  >
                    <TextInput
                      style={styles.input}
                      value={lastName}
                      onChangeText={setLastName}
                      onFocus={() => setFocusedField('LAST_NAME')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Last name"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>
              </View>

              <Text style={styles.label}>Mobile Number</Text>
              <View style={[styles.inputWrap, focusedField === 'PHONE' && styles.inputWrapFocused]}>
                <MaterialIcons
                  name="phone-android"
                  size={18}
                  color={focusedField === 'PHONE' ? colors.primary : colors.onSurfaceVariant}
                />
                <TextInput
                  style={styles.input}
                  value={mobileNumber}
                  onChangeText={setMobileNumber}
                  onFocus={() => setFocusedField('PHONE')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="+94 7X XXX XXXX"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                />
              </View>

              <Text style={styles.label}>Parent Email Address</Text>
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
              <View
                style={[styles.inputWrap, focusedField === 'PASSWORD' && styles.inputWrapFocused]}
              >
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
                  placeholder="Minimum 8 characters"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons
                    name={showPassword ? 'visibility-off' : 'visibility'}
                    size={18}
                    color={colors.onSurfaceVariant}
                  />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.btnPrimary}
                onPress={handleRegister}
                disabled={isLoading}
                activeOpacity={0.85}
              >
                <Text style={styles.btnText}>
                  {isLoading ? 'Creating Account...' : 'Create Account'}
                </Text>
                <MaterialIcons name="arrow-forward" size={18} color={colors.onPrimary} />
              </TouchableOpacity>
            </View>
          )}

          {/* EMAIL VERIFICATION CODE VIEW */}
          {view === 'VERIFY_EMAIL' && (
            <View style={styles.form}>
              <Text style={styles.label}>Enter 6-Digit Verification Code</Text>
              <View style={[styles.inputWrap, focusedField === 'CODE' && styles.inputWrapFocused]}>
                <MaterialIcons
                  name="verified-user"
                  size={18}
                  color={focusedField === 'CODE' ? colors.primary : colors.onSurfaceVariant}
                />
                <TextInput
                  style={[styles.input, styles.codeInput]}
                  value={verificationCode}
                  onChangeText={setVerificationCode}
                  onFocus={() => setFocusedField('CODE')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="000000"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>

              <TouchableOpacity
                style={styles.btnPrimary}
                onPress={handleVerifyEmail}
                disabled={isLoading}
                activeOpacity={0.85}
              >
                <Text style={styles.btnText}>{isLoading ? 'Verifying...' : 'Verify Email'}</Text>
                <MaterialIcons name="check" size={18} color={colors.onPrimary} />
              </TouchableOpacity>

              <View style={styles.secondaryActionsRow}>
                <TouchableOpacity onPress={handleResendCode} disabled={isLoading}>
                  <Text style={styles.inlineLink}>Resend code</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => switchTab('LOGIN')}>
                  <Text style={styles.mutedLink}>Back to Sign In</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* FORGOT PASSWORD VIEW */}
          {view === 'FORGOT_PASSWORD' && (
            <View style={styles.form}>
              {resetStep === 'EMAIL' ? (
                <>
                  <Text style={styles.label}>Registered Parent Email Address</Text>
                  <View
                    style={[styles.inputWrap, focusedField === 'EMAIL' && styles.inputWrapFocused]}
                  >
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

                  <TouchableOpacity
                    style={styles.btnPrimary}
                    onPress={handleSendResetCode}
                    disabled={isLoading}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.btnText}>
                      {isLoading ? 'Sending...' : 'Send Reset Verification Code'}
                    </Text>
                    <MaterialIcons name="send" size={17} color={colors.onPrimary} />
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={styles.label}>6-Digit Reset Code</Text>
                  <View
                    style={[styles.inputWrap, focusedField === 'CODE' && styles.inputWrapFocused]}
                  >
                    <MaterialIcons
                      name="pin"
                      size={18}
                      color={focusedField === 'CODE' ? colors.primary : colors.onSurfaceVariant}
                    />
                    <TextInput
                      style={[styles.input, styles.codeInput]}
                      value={verificationCode}
                      onChangeText={setVerificationCode}
                      onFocus={() => setFocusedField('CODE')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="000000"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      maxLength={6}
                    />
                  </View>

                  <Text style={styles.label}>New Password</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      focusedField === 'NEW_PASSWORD' && styles.inputWrapFocused,
                    ]}
                  >
                    <MaterialIcons
                      name="lock-outline"
                      size={18}
                      color={
                        focusedField === 'NEW_PASSWORD' ? colors.primary : colors.onSurfaceVariant
                      }
                    />
                    <TextInput
                      style={styles.input}
                      value={newPassword}
                      onChangeText={setNewPassword}
                      onFocus={() => setFocusedField('NEW_PASSWORD')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Minimum 8 characters"
                      placeholderTextColor={colors.textMuted}
                      secureTextEntry={!showNewPassword}
                    />
                    <TouchableOpacity
                      onPress={() => setShowNewPassword((prev) => !prev)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MaterialIcons
                        name={showNewPassword ? 'visibility-off' : 'visibility'}
                        size={18}
                        color={colors.onSurfaceVariant}
                      />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.label}>Confirm New Password</Text>
                  <View
                    style={[
                      styles.inputWrap,
                      focusedField === 'CONFIRM_PASSWORD' && styles.inputWrapFocused,
                    ]}
                  >
                    <MaterialIcons
                      name="lock-outline"
                      size={18}
                      color={
                        focusedField === 'CONFIRM_PASSWORD'
                          ? colors.primary
                          : colors.onSurfaceVariant
                      }
                    />
                    <TextInput
                      style={styles.input}
                      value={confirmNewPassword}
                      onChangeText={setConfirmNewPassword}
                      onFocus={() => setFocusedField('CONFIRM_PASSWORD')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Re-enter password"
                      placeholderTextColor={colors.textMuted}
                      secureTextEntry={!showNewPassword}
                    />
                  </View>

                  <TouchableOpacity
                    style={styles.btnPrimary}
                    onPress={handleConfirmPasswordReset}
                    disabled={isLoading}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.btnText}>
                      {isLoading ? 'Resetting...' : 'Reset Password'}
                    </Text>
                    <MaterialIcons name="check" size={18} color={colors.onPrimary} />
                  </TouchableOpacity>
                </>
              )}

              <View style={styles.secondaryActionsRow}>
                {resetStep === 'CODE' ? (
                  <TouchableOpacity onPress={handleSendResetCode} disabled={isLoading}>
                    <Text style={styles.inlineLink}>Resend code</Text>
                  </TouchableOpacity>
                ) : (
                  <View />
                )}
                <TouchableOpacity onPress={() => switchTab('LOGIN')}>
                  <Text style={styles.mutedLink}>Back to Sign In</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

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
    paddingHorizontal: 18,
    paddingVertical: 28,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: m3Shape.extraLarge,
    paddingHorizontal: 22,
    paddingVertical: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.divider,
  },
  logoImage: {
    width: 72,
    height: 72,
    marginBottom: 10,
  },
  eyebrow: {
    ...m3Typography.labelSmall,
    color: colors.primary,
    marginBottom: 4,
    letterSpacing: 1.2,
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
    marginBottom: 20,
  },
  modeTrack: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceContainer,
    borderRadius: m3Shape.full,
    padding: 4,
    width: '100%',
    marginBottom: 18,
  },
  modePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: m3Shape.full,
    alignItems: 'center',
  },
  modePillActive: {
    backgroundColor: colors.surface,
  },
  modeText: {
    ...m3Typography.labelLarge,
    fontSize: 13,
    color: colors.onSurfaceVariant,
  },
  modeTextActive: {
    color: colors.primary,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSurface,
    borderWidth: 1,
    borderColor: colors.successBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: m3Shape.medium,
    width: '100%',
    marginBottom: 14,
  },
  successText: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.medium,
    color: colors.success,
    flex: 1,
  },
  devCodeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.infoSurface,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: m3Shape.small,
    width: '100%',
    marginBottom: 14,
  },
  devCodeText: {
    ...m3Typography.bodySmall,
    color: colors.onSecondaryContainer,
    flex: 1,
  },
  devCodeBold: {
    fontFamily: m3FontFamily.bold,
    letterSpacing: 1.5,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.dangerSurface,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: m3Shape.medium,
    width: '100%',
    marginBottom: 14,
  },
  errorText: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.medium,
    color: colors.danger,
  },
  form: {
    width: '100%',
    gap: 8,
  },
  nameRow: {
    flexDirection: 'row',
    gap: 10,
  },
  nameCol: {
    flex: 1,
    gap: 6,
  },
  label: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.onSurfaceVariant,
    marginTop: 2,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: m3Shape.medium,
    paddingHorizontal: 13,
  },
  inputWrapFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    ...m3Typography.bodyLarge,
    fontSize: 14,
    color: colors.onSurface,
    paddingVertical: 0,
  },
  codeInput: {
    letterSpacing: 4,
    fontFamily: m3FontFamily.semiBold,
  },
  forgotRow: {
    alignItems: 'flex-end',
    marginTop: 2,
    marginBottom: 2,
  },
  forgotText: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.primary,
  },
  btnPrimary: {
    marginTop: 10,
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
  secondaryActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingHorizontal: 4,
  },
  inlineLink: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.primary,
  },
  mutedLink: {
    ...m3Typography.labelLarge,
    fontSize: 12,
    color: colors.onSurfaceVariant,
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
