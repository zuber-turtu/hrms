import { Alert, Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { API_BASE_URL, STORAGE_KEYS } from '@/constants';
import { secureStorage } from '@/lib';
import type { EmployeeDocument } from '../types';

function cleanupCachedDocs(excludeUri?: string) {
  try {
    const cacheDir = new Directory(Paths.cache);
    for (const entry of cacheDir.list()) {
      if (
        entry instanceof File &&
        entry.name.startsWith('Doc_') &&
        entry.uri !== excludeUri
      ) {
        entry.delete();
      }
    }
  } catch {
    // Ignore cache cleanup errors
  }
}

function getMimeType(doc: EmployeeDocument): string {
  if (doc.mime_type) return doc.mime_type;
  const name = (doc.file_name || doc.fileName || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (name.endsWith('.doc')) return 'application/msword';
  return 'application/octet-stream';
}

export async function viewAuthorizedDocument(doc: EmployeeDocument): Promise<void> {
  const token = await secureStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
  if (!token) {
    throw new Error('Authentication required. Please sign in again.');
  }

  const rawName = (doc.file_name || doc.fileName || `document_${doc.id}.pdf`).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  const title =
    doc.custom_title || doc.customTitle || doc.title || doc.file_name || 'Document';
  const mimeType = getMimeType(doc);
  const rawUrl = doc.file_url || doc.fileUrl || '';
  const isDirectHttp =
    rawUrl.startsWith('http://') || rawUrl.startsWith('https://');
  const downloadUrl = isDirectHttp
    ? rawUrl
    : `${API_BASE_URL}/documents/${doc.id}/download`;

  const headers: Record<string, string> = {
    'Bypass-Tunnel-Reminder': 'true',
  };
  if (!isDirectHttp) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (Platform.OS === 'web') {
    if (isDirectHttp && typeof window !== 'undefined') {
      window.open(rawUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const res = await fetch(downloadUrl, { headers });
    if (!res.ok) {
      throw new Error(`Unable to load document (${res.status}).`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await res.json();
      if (json?.download_url && typeof window !== 'undefined') {
        window.open(json.download_url, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    if (typeof window !== 'undefined') {
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    }
    return;
  }

  const filename = `Doc_${doc.id}_${rawName}`;
  const targetFile = new File(Paths.cache, filename);
  cleanupCachedDocs(targetFile.uri);

  let downloaded = await File.downloadFileAsync(downloadUrl, targetFile, {
    headers,
    idempotent: true,
  });

  // Handle signed URL JSON response if cloud storage returns {"download_url": "..."}
  if (downloaded.size > 0 && downloaded.size < 2048) {
    try {
      const text = await downloaded.text();
      if (text.trim().startsWith('{')) {
        const parsed = JSON.parse(text);
        if (parsed?.download_url) {
          downloaded = await File.downloadFileAsync(parsed.download_url, targetFile, {
            idempotent: true,
          });
        }
      }
    } catch {
      // Binary file, proceed normally
    }
  }

  const canPreview = await File.canPreview(downloaded);
  if (canPreview) {
    await File.preview(downloaded, {
      mimeType,
      title,
    });
  } else if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(downloaded.uri, {
      mimeType,
      dialogTitle: title,
    });
  } else {
    Alert.alert('Unavailable', 'No viewer is available on this device for this file type.');
  }
}
