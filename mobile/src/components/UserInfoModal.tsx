import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Building2, GraduationCap, Mail, ShieldCheck, User } from 'lucide-react-native';
import { resolveMaterialFileUrl } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { Modal } from './ui';

export interface UserInfo {
  id: string;
  name: string;
  email?: string;
  role: string;
  department?: string | null;
  studentId?: string | null;
  status?: string | null;
  avatar?: string | null;
}

interface UserInfoModalProps {
  user: UserInfo | null;
  onClose: () => void;
}

const ROLE_INFO: Record<string, { label: string; Icon: React.ComponentType<any> }> = {
  student: { label: 'Student', Icon: GraduationCap },
  teacher: { label: 'Teacher / Faculty', Icon: ShieldCheck },
  admin: { label: 'Administrator', Icon: Building2 },
};

export function UserInfoModal({ user, onClose }: UserInfoModalProps) {
  const { colors } = useTheme();
  if (!user) return null;

  const role = ROLE_INFO[user.role] || { label: user.role, Icon: User };
  const RoleIcon = role.Icon;
  const avatar = resolveMaterialFileUrl(user.avatar ?? undefined);
  const idLabel = user.role === 'student' ? 'Student ID' : user.role === 'teacher' ? 'Teacher ID' : 'Admin ID';
  const status = user.status === 'suspended' ? 'Suspended' : 'Active';
  const statusColor = user.status === 'suspended' ? colors.danger : colors.success;

  return (
    <Modal visible onClose={onClose} title={user.name} subtitle={role.label}>
      <View style={styles.body}>
        <View style={[styles.identity, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
            {avatar ? (
              <Image source={{ uri: avatar }} style={styles.avatarImage} />
            ) : (
              <Text style={[styles.avatarText, { color: colors.primary }]}>
                {user.name.charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.label, { color: colors.mutedForeground }]}>{idLabel}</Text>
            <Text style={[styles.value, { color: colors.foreground }]} numberOfLines={1}>
              {user.studentId || user.id}
            </Text>
          </View>
          <RoleIcon size={18} color={colors.primary} />
        </View>

        <View style={[styles.details, { borderTopColor: colors.border }]}>
          <Detail icon={<Mail size={16} color={colors.mutedForeground} />} label="Email" value={user.email || '—'} />
          <Detail
            icon={<User size={16} color={colors.mutedForeground} />}
            label="Department"
            value={user.department || '—'}
          />
          <Detail
            icon={<ShieldCheck size={16} color={colors.mutedForeground} />}
            label="Status"
            value={status}
            valueColor={statusColor}
          />
        </View>
      </View>
    </Modal>
  );
}

function Detail({
  icon,
  label,
  value,
  valueColor,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueColor?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.detailRow}>
      <View style={{ flexShrink: 0 }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.label, { color: colors.mutedForeground }]}>{label}</Text>
        <Text style={[styles.value, { color: valueColor || colors.foreground }]} numberOfLines={2}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1, padding: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontSize: 18, fontWeight: '800' },
  details: { borderTopWidth: 1, paddingTop: 12, gap: 12 },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  label: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  value: { fontSize: 13, fontWeight: '600', marginTop: 2 },
});
