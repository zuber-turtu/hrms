import React, { useState, useEffect } from 'react';
import { Alert, Platform, Pressable, View, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useDispatch } from 'react-redux';
import { Row, Stack } from '@/components/layout';
import { ThemedText } from '@/components/themed';
import { Badge, Button, Sheet, TextInput } from '@/components/ui';
import { Icon } from '@/icons';
import { API_BASE_URL, STORAGE_KEYS } from '@/constants';
import { secureStorage } from '@/lib';
import { useTheme } from '@/theme';
import { documentsApi } from '../services/documents-api';
import type { DocumentType } from '../types';

export interface UploadDocumentSheetProps {
  visible: boolean;
  onClose: () => void;
  empId?: number;
  documentType: DocumentType | null;
  onSuccess: () => void;
}

interface SelectedFileState {
  uri?: string;
  webFile?: File;
  name: string;
  sizeBytes?: number;
  mimeType: string;
}

function ensureFilenameWithExt(
  rawName: string | undefined | null,
  mimeType: string | undefined | null,
  fallbackBase = 'document'
): string {
  const mime = (mimeType || '').toLowerCase();
  const mimeToExt: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  };
  const clean = (rawName || '').split('?')[0].trim();
  if (clean && /\.[a-z0-9]{2,5}$/i.test(clean)) {
    return clean;
  }
  const ext = mimeToExt[mime] || 'jpg';
  const base = clean ? clean.replace(/[^a-zA-Z0-9_-]/g, '_') : fallbackBase;
  return `${base}.${ext}`;
}

function formatMaxSize(dt: DocumentType | null): { maxKb: number; label: string } {
  const maxKb =
    dt?.max_file_size_kb ??
    (dt?.max_file_size_mb ? dt.max_file_size_mb * 1024 : 2048);
  const label =
    maxKb >= 1024 ? `${(maxKb / 1024).toFixed(maxKb % 1024 === 0 ? 0 : 1)} MB` : `${maxKb} KB`;
  return { maxKb, label };
}

export function UploadDocumentSheet({
  visible,
  onClose,
  empId,
  documentType,
  onSuccess,
}: UploadDocumentSheetProps) {
  const { tokens } = useTheme();
  const dispatch = useDispatch();

  const [customTitle, setCustomTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<SelectedFileState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (visible) {
      setCustomTitle('');
      setSelectedFile(null);
      setErrorMsg(null);
    }
  }, [visible, documentType?.id]);

  const { maxKb, label: maxSizeLabel } = formatMaxSize(documentType);
  const allowedExts = (
    documentType?.allowed_extensions || 'pdf,jpg,jpeg,png,webp,docx'
  )
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const validateAndSetFile = (file: SelectedFileState) => {
    setErrorMsg(null);
    if (file.sizeBytes && file.sizeBytes > maxKb * 1024) {
      setErrorMsg(`File exceeds maximum allowed size of ${maxSizeLabel}.`);
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext && allowedExts.length > 0 && !allowedExts.includes(ext)) {
      setErrorMsg(
        `Invalid file type ".${ext}". Allowed: ${allowedExts.join(', ').toUpperCase()}.`
      );
      return;
    }
    setSelectedFile(file);
  };

  const handlePickWebFile = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = allowedExts.map((e) => `.${e}`).join(',');
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      validateAndSetFile({
        webFile: f,
        name: f.name,
        sizeBytes: f.size,
        mimeType: f.type || 'application/octet-stream',
      });
    };
    input.click();
  };

  const handlePickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'image/*',
        ],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const mime = asset.mimeType || 'application/octet-stream';
        const name = ensureFilenameWithExt(asset.name, mime, 'document');
        validateAndSetFile({
          uri: asset.uri,
          name,
          sizeBytes: asset.size,
          mimeType: mime,
        });
      }
    } catch {
      setErrorMsg('Unable to open document browser.');
    }
  };

  const handlePickGallery = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          'Please allow photo library access to select a document image.'
        );
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const mime = asset.mimeType || 'image/jpeg';
        const rawName = asset.fileName || asset.uri.split('/').pop();
        const name = ensureFilenameWithExt(rawName, mime, 'document');
        validateAndSetFile({
          uri: asset.uri,
          name,
          sizeBytes: asset.fileSize,
          mimeType: mime,
        });
      }
    } catch {
      setErrorMsg('Unable to open photo library.');
    }
  };

  const handleTakePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          'Please allow camera access to capture a document photo.'
        );
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const mime = asset.mimeType || 'image/jpeg';
        const rawName = asset.fileName || asset.uri.split('/').pop();
        const name = ensureFilenameWithExt(rawName, mime, 'document_capture');
        validateAndSetFile({
          uri: asset.uri,
          name,
          sizeBytes: asset.fileSize,
          mimeType: mime,
        });
      }
    } catch {
      setErrorMsg('Unable to open camera.');
    }
  };

  const handleSubmit = async () => {
    if (!empId) return;
    if (!documentType && !customTitle.trim()) {
      setErrorMsg('Please enter a document title.');
      return;
    }
    if (!selectedFile) {
      setErrorMsg('Please select a file or photo to upload.');
      return;
    }

    setErrorMsg(null);
    setIsLoading(true);
    try {
      const token = await secureStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
      const uploadUrl = `${API_BASE_URL}/documents/employee/${empId}/upload`;

      if (Platform.OS === 'web') {
        const formData = new FormData();
        if (documentType) {
          formData.append('document_type_id', String(documentType.id));
        } else {
          formData.append('custom_title', customTitle.trim());
        }

        if (selectedFile.webFile) {
          formData.append('file', selectedFile.webFile, selectedFile.name);
        } else if (selectedFile.uri) {
          const res = await fetch(selectedFile.uri);
          const blob = await res.blob();
          formData.append('file', blob, selectedFile.name);
        }

        const headers: Record<string, string> = {
          'Bypass-Tunnel-Reminder': 'true',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(uploadUrl, {
          method: 'POST',
          headers,
          body: formData,
        });

        if (!response.ok) {
          let errText = `Upload failed (${response.status})`;
          try {
            const errJson = await response.json();
            if (typeof errJson?.detail === 'string') {
              errText = errJson.detail;
            } else if (Array.isArray(errJson?.detail) && errJson.detail[0]?.msg) {
              errText = errJson.detail[0].msg;
            }
          } catch {
            // keep status error
          }
          throw new Error(errText);
        }
      } else {
        if (!selectedFile.uri) {
          throw new Error('Selected file URI is missing.');
        }

        const headers: Record<string, string> = {
          'Bypass-Tunnel-Reminder': 'true',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const parameters: Record<string, string> = documentType
          ? { document_type_id: String(documentType.id) }
          : { custom_title: customTitle.trim() };

        const result = await FileSystem.uploadAsync(uploadUrl, selectedFile.uri, {
          httpMethod: 'POST',
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: 'file',
          mimeType: selectedFile.mimeType,
          parameters,
          headers,
        });

        if (result.status < 200 || result.status >= 300) {
          let errText = `Upload failed (${result.status})`;
          try {
            const errJson = JSON.parse(result.body);
            if (typeof errJson?.detail === 'string') {
              errText = errJson.detail;
            } else if (Array.isArray(errJson?.detail) && errJson.detail[0]?.msg) {
              errText = errJson.detail[0].msg;
            }
          } catch {
            // keep status error
          }
          throw new Error(errText);
        }
      }

      dispatch(documentsApi.util.invalidateTags(['Document']));
      const successMsg = `${documentType ? documentType.title : customTitle.trim()} has been uploaded successfully.`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(successMsg);
      } else {
        Alert.alert('Document Uploaded', successMsg);
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const e = err as { message?: string };
      setErrorMsg(e.message || 'Upload failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const isMandatory = Boolean(documentType?.is_mandatory ?? documentType?.isMandatory);
  const canSubmit = Boolean(selectedFile && (documentType || customTitle.trim()));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Upload Document"
    >
      <Stack gap="md">
        {/* Document Name + Allowed File Type & Size Header Card */}
        <View
          style={[
            styles.docHeaderCard,
            {
              backgroundColor: tokens.colors.surfaceSubtle,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <Row justify="space-between" align="center" gap="xs">
            <ThemedText variant="body" style={{ fontWeight: '800', flex: 1, fontSize: 15 }}>
              {documentType ? documentType.title : 'Custom / Additional Document'}
            </ThemedText>
            {isMandatory ? <Badge label="Required" variant="error" /> : null}
          </Row>

          <Row align="center" gap="xs" style={{ marginTop: 6, flexWrap: 'wrap' }}>
            {documentType?.category ? (
              <Badge label={documentType.category} variant="info" />
            ) : null}
            <Badge label={`Types: ${allowedExts.join(', ').toUpperCase()}`} variant="default" />
            <Badge label={`Max ${maxSizeLabel}`} variant="default" />
          </Row>

          {documentType?.description ? (
            <ThemedText
              variant="caption"
              style={{ color: tokens.colors.textMuted, marginTop: 8, lineHeight: 17 }}
            >
              {documentType.description}
            </ThemedText>
          ) : null}
        </View>

        {!documentType ? (
          <TextInput
            label="Document Title *"
            placeholder="e.g. Relieving Letter, Address Proof"
            value={customTitle}
            onChangeText={setCustomTitle}
          />
        ) : null}

        {Platform.OS === 'web' ? (
          <Pressable
            onPress={handlePickWebFile}
            style={[
              styles.dropZone,
              {
                borderColor: selectedFile ? tokens.colors.primary : tokens.colors.border,
                backgroundColor: selectedFile
                  ? `${tokens.colors.primary}0D`
                  : tokens.colors.surfaceSubtle,
              },
            ]}
          >
            <Icon name="description" size={28} color={tokens.colors.primary} />
            <ThemedText variant="body" style={{ fontWeight: '700', marginTop: 6 }}>
              {selectedFile ? selectedFile.name : 'Choose File from Device'}
            </ThemedText>
            <ThemedText variant="caption" style={{ color: tokens.colors.textMuted, marginTop: 2 }}>
              {selectedFile && selectedFile.sizeBytes
                ? `${(selectedFile.sizeBytes / 1024).toFixed(1)} KB • Tap to replace`
                : `Tap to browse ${allowedExts.join(', ').toUpperCase()}`}
            </ThemedText>
          </Pressable>
        ) : (
          <Stack gap="sm">
            <ThemedText
              variant="caption"
              style={{ fontWeight: '700', color: tokens.colors.textMuted, letterSpacing: 0.4 }}
            >
              SELECT SOURCE
            </ThemedText>
            <Row gap="xs">
              <Pressable
                onPress={handlePickDocument}
                style={({ pressed }) => [
                  styles.sourceTile,
                  {
                    borderColor: tokens.colors.primaryBorder,
                    backgroundColor: pressed
                      ? tokens.colors.primaryLight
                      : tokens.colors.surfaceSubtle,
                  },
                ]}
              >
                <View style={[styles.sourceIcon, { backgroundColor: tokens.colors.primaryLight }]}>
                  <Icon name="description" size={20} color={tokens.colors.primaryDark} />
                </View>
                <ThemedText variant="caption" style={{ fontWeight: '700', textAlign: 'center' }}>
                  Files
                </ThemedText>
                <ThemedText
                  variant="caption"
                  style={{ fontSize: 10, color: tokens.colors.textMuted, textAlign: 'center' }}
                >
                  PDF / Doc
                </ThemedText>
              </Pressable>

              <Pressable
                onPress={handlePickGallery}
                style={({ pressed }) => [
                  styles.sourceTile,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: pressed
                      ? tokens.colors.primaryLight
                      : tokens.colors.surfaceSubtle,
                  },
                ]}
              >
                <View style={[styles.sourceIcon, { backgroundColor: tokens.colors.infoLight }]}>
                  <Icon name="layers" size={20} color={tokens.colors.infoDark} />
                </View>
                <ThemedText variant="caption" style={{ fontWeight: '700', textAlign: 'center' }}>
                  Gallery
                </ThemedText>
                <ThemedText
                  variant="caption"
                  style={{ fontSize: 10, color: tokens.colors.textMuted, textAlign: 'center' }}
                >
                  Photos
                </ThemedText>
              </Pressable>

              <Pressable
                onPress={handleTakePhoto}
                style={({ pressed }) => [
                  styles.sourceTile,
                  {
                    borderColor: tokens.colors.border,
                    backgroundColor: pressed
                      ? tokens.colors.primaryLight
                      : tokens.colors.surfaceSubtle,
                  },
                ]}
              >
                <View style={[styles.sourceIcon, { backgroundColor: tokens.colors.warningLight }]}>
                  <Icon name="photo_camera" size={20} color={tokens.colors.warningDark} />
                </View>
                <ThemedText variant="caption" style={{ fontWeight: '700', textAlign: 'center' }}>
                  Camera
                </ThemedText>
                <ThemedText
                  variant="caption"
                  style={{ fontSize: 10, color: tokens.colors.textMuted, textAlign: 'center' }}
                >
                  Capture
                </ThemedText>
              </Pressable>
            </Row>

            {selectedFile ? (
              <Row
                justify="space-between"
                align="center"
                style={[
                  styles.filePreview,
                  {
                    backgroundColor: tokens.colors.primaryLight,
                    borderColor: tokens.colors.primaryBorder,
                  },
                ]}
              >
                <Row align="center" gap="xs" style={{ flex: 1 }}>
                  <Icon name="check_circle" size={18} color={tokens.colors.primaryDark} />
                  <Stack gap="none" style={{ flex: 1 }}>
                    <ThemedText
                      variant="caption"
                      style={{ fontWeight: '700', color: tokens.colors.primaryDark }}
                      numberOfLines={1}
                    >
                      {selectedFile.name}
                    </ThemedText>
                    <ThemedText variant="caption" style={{ fontSize: 10, color: tokens.colors.textMuted }}>
                      {(selectedFile.name.split('.').pop() || 'FILE').toUpperCase()}
                      {selectedFile.sizeBytes
                        ? ` • ${(selectedFile.sizeBytes / 1024).toFixed(1)} KB`
                        : ''}
                    </ThemedText>
                  </Stack>
                </Row>
                <Pressable onPress={() => setSelectedFile(null)} hitSlop={8}>
                  <Icon name="close" size={16} color={tokens.colors.textMuted} />
                </Pressable>
              </Row>
            ) : null}
          </Stack>
        )}

        {errorMsg ? (
          <View
            style={[
              styles.errorBox,
              { backgroundColor: tokens.colors.errorLight, borderColor: tokens.colors.errorBorder },
            ]}
          >
            <ThemedText variant="caption" style={{ color: tokens.colors.errorDark, fontWeight: '600' }}>
              {errorMsg}
            </ThemedText>
          </View>
        ) : null}

        <Row gap="sm" style={{ marginTop: 4 }}>
          <Button
            title="Cancel"
            variant="outline"
            onPress={onClose}
            style={{ flex: 1 }}
            disabled={isLoading}
          />
          <Button
            title={isLoading ? 'Uploading...' : 'Upload Document'}
            icon="check_circle"
            variant="primary"
            onPress={handleSubmit}
            isLoading={isLoading}
            disabled={isLoading || !canSubmit}
            style={{ flex: 1.4 }}
          />
        </Row>
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  docHeaderCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  dropZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceTile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  sourceIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  filePreview: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
});
