import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { downloadBlobOnWeb, saveBytesFile } from '../utils/fileExport';
import { FileText, Download, UploadCloud, Trash2 } from 'lucide-react-native';
import {
  fetchMaterials,
  fetchSubjects,
  updateMaterialSubject,
  convertToPdf,
  deleteMaterial,
  Material,
  Subject,
} from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Card,
  LoadingView,
  EmptyState,
  Modal,
  Field,
  PrimaryButton,
  OutlineButton,
  SectionHeader,
  Badge,
} from '../components/ui';
import { MaterialUploadModal } from '../components/MaterialUploadModal';
import { STORAGE_KEYS, getStringSet, addToStringSet } from '../utils/storage';
import { MaterialFileViewer, materialViewerExt } from '../components/MaterialFileViewer';
import { fetchMaterialFileBytes } from '../services/api/quizzes';

const isAiMaterial = (m: Material | null): boolean => !!m && (m.fileType || '').toLowerCase().startsWith('ai-');

const fileExtFor = (m: Material | null | undefined): string => {
  const ext = (m?.fileType || 'pdf').toLowerCase().replace(/^\./, '');
  return ext || 'pdf';
};

const mimeForExt = (ext: string): string => {
  switch (ext) {
    case 'pdf': return 'application/pdf';
    case 'doc': return 'application/msword';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'ppt': return 'application/vnd.ms-powerpoint';
    case 'pptx': return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'txt': return 'text/plain';
    default: return 'application/octet-stream';
  }
};

const safeFileName = (title: string, ext: string): string =>
  `${(title || 'material').replace(/[^\w\s.-]/g, '').trim().slice(0, 60) || 'material'}.${ext}`;

export default function MaterialsScreen({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { colors } = useTheme();
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const isStaff = currentUser?.role === 'teacher' || currentUser?.role === 'admin';

  const [materials, setMaterials] = useState<Material[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  // Delete action
  const [deleteTarget, setDeleteTarget] = useState<Material | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);

  // Preview modal
  const [previewMaterial, setPreviewMaterial] = useState<Material | null>(null);
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(20);

  useEffect(() => { setVisibleCount(20); }, [subjectFilter]);

  useEffect(() => {
    Promise.all([fetchMaterials(), fetchSubjects()]).then(([mats, subs]) => {
      setMaterials(mats);
      setSubjects(subs);
      setLoading(false);
    });
    if (currentUser?.id) {
      getStringSet(STORAGE_KEYS.downloadedMaterials).then(setDownloadedIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const handleUploaded = (materialId: string) => {
    setUploadOpen(false);
    // Refresh so the newly indexed material appears at the top of the catalog.
    fetchMaterials().then((mats) => setMaterials(mats));
    showToast('Material uploaded and indexed.');
  };

  const handleDownloadMaterial = async (m: Material) => {
    setPreviewBusy(m.id);
    try {
      const isAi = isAiMaterial(m) || !m.fileUrl;
      let bytes: Uint8Array;
      let ext: string;
      let mime: string;
      if (isAi) {
        bytes = await convertToPdf({
          title: m.title,
          metaLine: [m.subjectName, m.uploadedBy || ''].filter(Boolean).join(' · '),
          content: m.extractedText || m.description || m.title,
          items: [],
        });
        ext = 'pdf';
        mime = 'application/pdf';
      } else {
        bytes = await fetchMaterialFileBytes(m.id);
        ext = fileExtFor(m);
        mime = mimeForExt(ext);
      }
      const name = safeFileName(m.title, ext);
      if (Platform.OS === 'web') {
        downloadBlobOnWeb(new Blob([bytes as unknown as BlobPart], { type: mime }), name);
      } else {
        const outcome = await saveBytesFile(name, bytes, mime, m.title);
        if (outcome === 'saved') showToast(`Saved ${name} to the selected folder.`, 'success');
        else if (outcome === 'shared') showToast('Opened the share sheet for the file.', 'info');
      }
      await addToStringSet(STORAGE_KEYS.downloadedMaterials, m.id);
      setDownloadedIds((prev) => {
        const next = new Set(prev);
        next.add(m.id);
        return next;
      });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not download the file.', 'error');
    } finally {
      setPreviewBusy(null);
    }
  };

  const canDeleteMaterial = (m: Material) =>
    currentUser?.role === 'admin' || m.uploaderId === currentUser?.id;

  const openDelete = (m: Material) => {
    setDeleteTarget(m);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await deleteMaterial(deleteTarget.id);
      setMaterials((prev) => prev.filter((m) => m.id !== deleteTarget!.id));
      showToast('Material deleted.');
    } catch (err) {
      showToast((err as Error).message || 'Could not delete the material.', 'error');
    } finally {
      setDeleteTarget(null);
      setDeleteLoading(false);
    }
  };

  const handleAssignSubject = async () => {
    if (!previewMaterial || !assignSubjectId) {
      setAssignError('Please select an assigned subject.');
      return;
    }
    setIsAssigning(true);
    setAssignError(null);
    try {
      const updated = await updateMaterialSubject(previewMaterial.id, assignSubjectId);
      setMaterials((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setPreviewMaterial(null);
      setAssignSubjectId('');
      showToast('Material updated.');
    } catch (err) {
      setAssignError((err as Error).message || 'Could not assign the subject. Please try again.');
    } finally {
      setIsAssigning(false);
    }
  };

  if (loading) return <LoadingView label="Loading materials..." />;

  // A subjectless resource (AI resource or personal note) is not scoped to any
  // subject, so it stays visible under every subject filter.
  // Newest first: the list is paged, so a newly saved resource must lead or it
  // lands on the last page and looks unsaved.
  const filteredMaterials = (
    subjectFilter === 'all'
      ? materials
      : materials.filter(
          (m) =>
            m.subjectId === subjectFilter ||
            (m.subjectId == null && m.materialType === 'personal'),
        )
  ).slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

  const filterOptions = (() => {
    const seen = new Map<string, string>();
    materials.forEach((m) => {
      if (m.subjectId && !seen.has(m.subjectId)) seen.set(m.subjectId, m.subjectName || m.subjectId);
    });
    return Array.from(seen.entries());
  })();

  // Assign-subject preview modal state (hoisted for the preview modal below)
  const [assignSubjectId, setAssignSubjectId] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  const canAssignSubject = (m: Material) =>
    (currentUser?.role === 'admin' || m.uploaderId === currentUser?.id) && m.uploaderRole !== 'student';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      {/* Role header */}
      {isStaff ? (
        <View style={[styles.banner, { backgroundColor: colors.surfaceAlt }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.bannerTitle, { color: colors.foreground }]}>Upload Course Material</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Publish lecture files for your assigned students.</Text>
          </View>
        </View>
      ) : (
        <View style={[styles.banner, { backgroundColor: colors.surfaceAlt }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.bannerTitle, { color: colors.foreground }]}>Learning Materials</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Course notes, reviewers, and self-study documents.</Text>
          </View>
        </View>
      )}

      {/* Top AI Study Assistant CTA */}
      <PrimaryButton label="Create Notes in AI Study Assistant" onPress={() => onNavigate('ai-assistant')} />

      {/* Teacher/admin upload modal trigger */}
      {isStaff && (
        <PrimaryButton
          label="Upload Material"
          onPress={() => setUploadOpen(true)}
          style={styles.uploadBtn}
        />
      )}

      {/* Catalog */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border, gap: 12 }]}>
        <SectionHeader title="Materials Catalog" subtitle={`${materials.length} document(s)`} />
        {filterOptions.length > 1 && (
          <View style={{ width: '100%' }}>
            <Text style={styles.fieldLabel}>Filter by Subject</Text>
            <TouchableOpacity
              onPress={() => setShowFilterDropdown(true)}
              style={[styles.dropdown, { width: '100%', borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '700', flex: 1 }}>
                {subjectFilter === 'all' ? 'All Subjects' : filterOptions.find(([id]) => id === subjectFilter)?.[1] || 'All Subjects'}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>▾</Text>
            </TouchableOpacity>
          </View>
        )}
        {filteredMaterials.length === 0 ? (
          <EmptyState icon={<FileText size={36} color={colors.mutedForeground} />} title={materials.length === 0 ? 'No materials found' : 'No materials for this subject'} subtitle="Ask your teacher to publish notes, or generate resources in the AI Study Assistant." />
        ) : (
          <View style={{ gap: 12 }}>
            {filteredMaterials.slice(0, visibleCount).map((m) => (
              <TouchableOpacity
                  key={m.id}
                  onPress={() => setPreviewMaterial(m)}
                  activeOpacity={0.7}
                  style={[styles.matCard, { borderColor: colors.border }]}
                >
                <Text style={[styles.matTitle, { color: colors.foreground }]} numberOfLines={1}>{m.title}</Text>
                {m.description && <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 17 }} numberOfLines={2}>{m.description}</Text>}
                {m.subjectName && (
                  <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '600' }}>{m.subjectName}</Text>
                )}
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                  {new Date(m.createdAt).toLocaleDateString()}
                </Text>
                <View style={styles.matActions}>
                  <TouchableOpacity
                    onPress={() => handleDownloadMaterial(m)}
                    disabled={previewBusy === m.id}
                    style={[styles.actionBtn, styles.actionBtnFull, { backgroundColor: colors.surfaceAlt }]}
                  >
                    {previewBusy === m.id ? (
                      <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '800' }}>...</Text>
                    ) : (
                      <>
                        <Download size={15} color={colors.foreground} />
                        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 11, fontWeight: '700' }}>Download</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  {canDeleteMaterial(m) && (
                    <TouchableOpacity
                      onPress={() => openDelete(m)}
                      style={[styles.actionBtn, styles.actionBtnFull, { backgroundColor: colors.dangerSoft }]}
                    >
                      <Trash2 size={15} color={colors.danger} />
                      <Text numberOfLines={1} style={{ color: colors.danger, fontSize: 11, fontWeight: '700' }}>Delete</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {visibleCount < filteredMaterials.length && (
          <TouchableOpacity
            onPress={() => setVisibleCount((c) => c + 20)}
            style={{ paddingVertical: 12, alignItems: 'center' }}
          >
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
              Load More ({filteredMaterials.length - visibleCount} remaining)
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Preview modal */}
      <Modal
        visible={!!previewMaterial}
        onClose={() => setPreviewMaterial(null)}
        title={previewMaterial?.title}
        subtitle={[
          `${previewMaterial?.fileType?.toUpperCase() || 'DOC'} Document`,
          previewMaterial?.subjectName || '',
        ]
          .filter(Boolean)
          .join(' - ')}
      >
        <ScrollView style={{ maxHeight: 400 }}>
          <View style={[styles.previewPaper, { backgroundColor: colors.surfaceAlt }]}>
            {!isAiMaterial(previewMaterial) && (
              <>
                <View style={styles.previewHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {previewMaterial?.subjectName && (
                      <Badge text={previewMaterial.subjectName} color={colors.primary} />
                    )}
                    <Badge text={previewMaterial?.fileType?.toUpperCase() || 'DOC'} color={colors.warning} />
                  </View>
                  <Text style={[styles.previewTitle, { color: colors.foreground }]}>{previewMaterial?.title}</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                    {previewMaterial ? new Date(previewMaterial.createdAt).toLocaleString() : ''} · {previewMaterial?.uploadedBy}
                    {previewMaterial?.fileSize ? ` · ${previewMaterial.fileSize}` : ''}
                  </Text>
                </View>
                <View style={[styles.previewDivider, { backgroundColor: colors.border }]} />
              </>
            )}
            {isAiMaterial(previewMaterial) && (
              <Text style={[styles.previewTitle, { color: colors.foreground }]}>{previewMaterial?.title}</Text>
            )}
            {previewMaterial && materialViewerExt(previewMaterial) ? (
              <MaterialFileViewer material={previewMaterial} height={340} />
            ) : (
              <Text style={{ color: colors.foreground, fontSize: 14, lineHeight: 22 }}>{previewMaterial?.extractedText || previewMaterial?.title}</Text>
            )}
          </View>
        </ScrollView>

        {previewMaterial && canAssignSubject(previewMaterial) && (
          <View style={{ gap: 8, marginTop: 12 }}>
            <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '700' }}>
              {previewMaterial.subjectId ? 'Change Course Subject' : 'Assign Course Subject'}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
              Students of the selected subject will see this material.
            </Text>
            <View style={styles.chipWrap}>
              {subjects.map((s) => (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => setAssignSubjectId(s.id)}
                  style={[styles.chip, assignSubjectId === s.id ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: assignSubjectId === s.id ? '#fff' : colors.foreground }}>
                    {s.code} - {s.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {assignError && <Text style={{ color: colors.danger, fontSize: 11, fontWeight: '600' }}>{assignError}</Text>}
            <PrimaryButton
              label={isAssigning ? 'Assigning...' : 'Assign Subject'}
              onPress={handleAssignSubject}
              loading={isAssigning}
              disabled={isAssigning || !assignSubjectId}
            />
          </View>
        )}

        <View style={styles.modalActions}>
          <OutlineButton
            label={previewBusy === previewMaterial?.id ? 'Downloading...' : (isAiMaterial(previewMaterial) ? 'Download PDF' : `Download ${fileExtFor(previewMaterial).toUpperCase()}`)}
            onPress={() => { if (previewMaterial) handleDownloadMaterial(previewMaterial); }}
            style={{ flex: 1 }}
          />
        </View>
      </Modal>

      <MaterialUploadModal
        visible={uploadOpen}
        onClose={() => setUploadOpen(false)}
        subjects={subjects}
        onUploaded={handleUploaded}
      />

      {/* Filter dropdown modal */}
      <Modal visible={showFilterDropdown} onClose={() => setShowFilterDropdown(false)} title="Filter by Subject">
        <View style={{ gap: 8 }}>
          <TouchableOpacity
            onPress={() => {
              setSubjectFilter('all');
              setShowFilterDropdown(false);
            }}
            style={[styles.dropdownOption, { backgroundColor: subjectFilter === 'all' ? colors.primary : colors.surfaceAlt, borderColor: subjectFilter === 'all' ? colors.primary : colors.border }]}
          >
            <Text style={{ color: subjectFilter === 'all' ? '#fff' : colors.foreground, fontSize: 13, fontWeight: '700' }}>All Subjects</Text>
          </TouchableOpacity>
          {filterOptions.map(([id, name]) => (
            <TouchableOpacity
              key={id}
              onPress={() => {
                setSubjectFilter(id);
                setShowFilterDropdown(false);
              }}
              style={[styles.dropdownOption, { backgroundColor: subjectFilter === id ? colors.primary : colors.surfaceAlt, borderColor: subjectFilter === id ? colors.primary : colors.border }]}
            >
              <Text style={{ color: subjectFilter === id ? '#fff' : colors.foreground, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>{name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Modal>

      {/* Delete confirmation modal */}
      <Modal visible={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete Material" subtitle="This cannot be undone.">
        <View style={{ gap: 12 }}>
          <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: '700' }}>{deleteTarget?.title}</Text>
          <View style={styles.btnRow}>
            <OutlineButton label="Cancel" onPress={() => setDeleteTarget(null)} style={{ flex: 1 }} />
            <PrimaryButton
              label={deleteLoading ? 'Deleting...' : 'Delete'}
              onPress={handleDelete}
              loading={deleteLoading}
              disabled={deleteLoading}
              variant="destructive"
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 16 },
  bannerTitle: { fontSize: 16, fontWeight: '800' },
  fieldLabel: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, borderWidth: 1 },
  dropdown: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, marginTop: 6 },
  dropdownOption: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  uploadBtn: { alignSelf: 'flex-start' },
  panel: { borderRadius: 16, borderWidth: 1, padding: 16 },
  matCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 5 },
  matTitle: { fontSize: 14, fontWeight: '800' },
  matActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 10 },
  actionBtnFull: { flexBasis: '47%', flexGrow: 1, minWidth: 0, justifyContent: 'center' },
  previewPaper: { borderRadius: 12, padding: 14 },
  previewHeader: { gap: 6, marginBottom: 10 },
  previewTitle: { fontSize: 16, fontWeight: '800' },
  previewDivider: { height: 1, marginBottom: 12 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btnRow: { flexDirection: 'row', gap: 8 },
});
