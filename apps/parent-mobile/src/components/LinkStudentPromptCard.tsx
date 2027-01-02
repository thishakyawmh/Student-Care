import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { m3FontFamily, m3Shape, m3Typography } from '../theme/tokens';

interface LinkStudentPromptCardProps {
  title?: string;
  message?: string;
  buttonLabel?: string;
  onLinkStudent: () => void;
}

export const LinkStudentPromptCard: React.FC<LinkStudentPromptCardProps> = ({
  title = 'No Student Linked Yet',
  message = 'Link your child using your School ID, Admission Number, and NIC to view live attendance, results, and circulars.',
  buttonLabel = 'Link a Student',
  onLinkStudent,
}) => {
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <MaterialIcons name="person-add-alt-1" size={24} color={colors.primary} />
        </View>
        <View style={styles.textBlock}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.button}
        onPress={onLinkStudent}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={buttonLabel}
      >
        <MaterialIcons name="add-link" size={18} color={colors.onPrimary} />
        <Text style={styles.buttonText}>{buttonLabel}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: m3Shape.extraLarge,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.secondaryContainer,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textBlock: {
    flex: 1,
    gap: 4,
  },
  title: {
    ...m3Typography.titleMedium,
    fontSize: 16,
    color: colors.onSurface,
  },
  message: {
    ...m3Typography.bodySmall,
    fontFamily: m3FontFamily.regular,
    color: colors.onSurfaceVariant,
    lineHeight: 19,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: m3Shape.full,
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  buttonText: {
    fontFamily: m3FontFamily.semiBold,
    fontSize: 14,
    color: colors.onPrimary,
  },
});

