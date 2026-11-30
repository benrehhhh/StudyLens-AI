import React from 'react';
import { View, Text } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { PASSWORD_RULES, passwordRuleStates } from '../utils/password';
import { useTheme } from '../theme/ThemeContext';

interface PasswordRequirementsProps {
  password: string;
}

export const PasswordRequirements: React.FC<PasswordRequirementsProps> = ({ password }) => {
  const { colors } = useTheme();
  const states = passwordRuleStates(password);
  const touched = password.length > 0;

  return (
    <View style={{ gap: 4, marginTop: 4 }}>
      {PASSWORD_RULES.map((rule) => {
        const met = states[rule.key];
        const active = touched && met;
        return (
          <View key={rule.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {active ? (
              <Check size={12} color={colors.success} />
            ) : (
              <X size={12} color={colors.mutedForeground} />
            )}
            <Text
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: active ? colors.success : colors.mutedForeground,
              }}
            >
              {rule.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
};
