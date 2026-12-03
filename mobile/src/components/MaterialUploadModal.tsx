import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Platform,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { FileText, UploadCloud, X, CheckCircle2 } from 'lucide-react-native';
import { uploadMaterial } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Badge, Field, PrimaryButton, OutlineButton, SectionHeader, Modal } from './ui';
import type { Subject } from '../services/api';

const ACCEPTED_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
];

interface MaterialUploadModalProps {
  visible: boolean;
  onClose: () => void;
  subjects: Subject[];
  onUploaded: (materialId: string) => void;
}

export function MaterialUploadModal({
  visible,
  onClose,
  subjects,
  onUploaded,
}: MaterialUploadModalProps) {
  const { colors } = useTheme();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [pickedFile, setPickedFile] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);

  const pickFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ACCEPTED_TYPES, copyToCacheDirectory: true, multiple: false });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        setPickedFile({ uri: asset.uri, name: asset.name || 'lecture.pdf', type: asset.mimeType || 'application/octet-stream' });
        setUploadMessage(null);
      }
    } catch {
      setPickedFile(null);
    }
  };

  const handleUpload = async () => {
    if (!pickedFile || !currentUser) return;
    setIsUploading(true);
    setUploadMessage(null);
    try {
      if (Platform.OS === 'web') {
        throw new Error('File upload is not supported on web in this build.');
      }
      const mat = await uploadMaterial({
        uri: pickedFile.uri,
        name: pickedFile.name,
        type: pickedFile.type,
        title: title || undefined,
        description: description || undefined,
        subjectId,
        uploadedBy: currentUser.name,
        uploaderRole: currentUser.role,
        uploaderId: currentUser.id,
      });
      setUploadMessage('Material uploaded successfully and indexed for students!');
      showToast('Material uploaded successfully.');
      setTitle('');
      setDescription('');
      setSubjectId('');
      setPickedFile(null);
      setIsUploading(false);
      onClose();
      onUploaded(mat.id);
    } catch (err) {
      setUploadMessage((err as Error).message || 'Upload failed. Please try again.');
      setIsUploading(false);
    }
  };

  return (
    <Modal visible={visible} onClose={onClose} title="Upload New Material" subtitle="PDF, DOCX, PPTX, TXT supported">
      <ScrollView contentContainerStyle={styles.modalContent}>
        <Field label="Document Title" value={title} onChangeText={setTitle} placeholder="e.g. Module 4: Relational Algebra & Normalization" />
        <View>
          <Text style={styles.fieldLabel}>Course Subject</Text>
          <View style={styles.chipWrap}>
            <TouchableOpacity
              key="no-subject"
              onPress={() => setSubjectId('')}
              style={[styles.chip, subjectId === '' ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            >
              <Text style={{ fontSize: 11, fontWeight: '700', color: subjectId === '' ? '#fff' : colors.foreground }}>No Subject</Text>
            </TouchableOpacity>
            {subjects.map((s) => (
              <TouchableOpacity
                key={s.id}
                onPress={() => setSubjectId(s.id)}
                style={[styles.chip, subjectId === s.id ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: subjectId === s.id ? '#fff' : colors.foreground }}>{s.code}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <Field label="Description / Topic Notes" value={description} onChangeText={setDescription} placeholder="Brief notes for students" multiline />
        {pickedFile ? (
          <View style={[styles.fileChip, { backgroundColor: colors.successSoft, borderColor: colors.success }]}>
            <FileText size={16} color={colors.success} />
            <Text style={{ color: colors.success, fontSize: 12, fontWeight: '700', flex: 1 }} numberOfLines={1}>{pickedFile.name}</Text>
            <TouchableOpacity onPress={() => setPickedFile(null)}>
              <X size={16} color={colors.success} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity onPress={pickFile} style={[styles.dropzone, { borderColor: colors.border }]} disabled={Platform.OS === 'web'}>
            <UploadCloud size={22} color={colors.primary} />
            <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '700' }}>Tap to select a lecture file</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{Platform.OS === 'web' ? 'File upload is available in the native app.' : 'PDF, DOCX, PPTX, TXT format supported'}</Text>
          </TouchableOpacity>
        )}
        {uploadMessage && (
          <View style={[styles.uploadMsg, { backgroundColor: uploadMessage.includes('successfully') ? colors.successSoft : colors.dangerSoft }]}>
            {uploadMessage.includes('successfully') ? <CheckCircle2 size={16} color={colors.success} /> : <X size={16} color={colors.danger} />}
            <Text style={{ fontSize: 12, fontWeight: '600', color: uploadMessage.includes('successfully') ? colors.success : colors.danger, flex: 1 }}>{uploadMessage}</Text>
          </View>
        )}
        <View style={styles.btnRow}>
          <OutlineButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
          <PrimaryButton
            label={isUploading ? 'Uploading...' : 'Publish Course Material to Students'}
            onPress={handleUpload}
            loading={isUploading}
            disabled={!pickedFile || Platform.OS === 'web'}
            style={{ flex: 1 }}
          />
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContent: { gap: 12, padding: 4 },
  fieldLabel: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, borderWidth: 1 },
  dropzone: { borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', padding: 20, alignItems: 'center', gap: 6 },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, padding: 12 },
  uploadMsg: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 12 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
});
