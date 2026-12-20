import React, { useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { MediaRecord } from '../../types';
import { uploadMediaFile, validateMediaFile } from '../../services/api';
import { formatBytes, formatDate } from './Common';

export interface StagedMediaItem {
  localId: string;
  slot: string;
  file?: File;
  previewUrl: string;
  mediaType: 'image' | 'video' | 'document';
  originalFilename: string;
  fileSizeBytes: number;
  uploadedRecord?: MediaRecord;
}

export const SlotDropzone: React.FC<{
  label: string;
  required?: boolean;
  acceptKind: 'image' | 'video' | 'document';
  multiple?: boolean;
  items: StagedMediaItem[];
  onAddFiles: (files: File[]) => void;
  onRemoveItem: (localId: string) => void;
  onReplaceItem?: (localId: string, file: File) => void;
}> = ({
  label,
  required,
  acceptKind,
  multiple = false,
  items,
  onAddFiles,
  onRemoveItem,
  onReplaceItem,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const acceptAttr =
    acceptKind === 'image'
      ? 'image/jpeg,image/png,image/webp'
      : acceptKind === 'video'
      ? 'video/mp4,video/quicktime,video/webm,video/*'
      : 'application/pdf,image/jpeg,image/png,image/webp';

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const valid: File[] = [];
    for (const file of Array.from(fileList)) {
      const err = validateMediaFile(file, acceptKind);
      if (err) {
        setError(err);
        return;
      }
      valid.push(file);
    }
    onAddFiles(multiple ? valid : [valid[0]]);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-800">
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </span>
        <span className="text-[11px] text-slate-400">
          {acceptKind === 'image'
            ? 'JPG/PNG/WEBP ≤ 10MB'
            : acceptKind === 'video'
            ? 'MP4/MOV/WEBM ≤ 500MB'
            : 'PDF/JPG/PNG ≤ 10MB'}
        </span>
      </div>

      {(multiple || items.length === 0) && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`cursor-pointer rounded-xl border border-dashed px-4 py-4 text-center transition-colors ${
            dragOver
              ? 'border-[#65A30D] bg-[#ECFCCB]'
              : 'border-slate-300 hover:border-slate-900 bg-white'
          }`}
        >
          <UploadCloud className="w-5 h-5 text-[#4D7C0F] mx-auto mb-1.5" />
          <p className="text-xs font-medium text-slate-600">
            Drag &amp; drop {multiple ? 'files' : 'file'} here or{' '}
            <span className="text-slate-900 font-semibold underline">browse</span>
          </p>
          <input
            ref={inputRef}
            type="file"
            accept={acceptAttr}
            multiple={multiple}
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {error && (
        <p className="mt-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
          {error}
        </p>
      )}

      {items.length > 0 && (
        <div className={`mt-2.5 grid gap-2 ${multiple ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1'}`}>
          {items.map((item) => (
            <div
              key={item.localId}
              className="relative group rounded-xl overflow-hidden border border-slate-200 bg-white"
            >
              {item.mediaType === 'image' ? (
                <img
                  src={item.previewUrl}
                  alt={item.originalFilename}
                  className="w-full h-28 object-cover"
                />
              ) : item.mediaType === 'video' ? (
                <video
                  src={item.previewUrl}
                  controls
                  className="w-full h-28 object-cover bg-slate-900"
                />
              ) : (
                <div className="h-20 flex items-center gap-2.5 px-3">
                  <FileText className="w-6 h-6 text-[#4D7C0F] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 truncate">
                      {item.originalFilename}
                    </p>
                    <p className="text-[11px] text-slate-500">{formatBytes(item.fileSizeBytes)}</p>
                  </div>
                </div>
              )}

              <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50">
                <span className="text-[11px] text-slate-600 truncate">
                  {item.originalFilename}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {onReplaceItem && (
                    <button
                      type="button"
                      title="Replace"
                      onClick={() => {
                        setReplacingId(item.localId);
                        replaceInputRef.current?.click();
                      }}
                      className="p-1 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Remove"
                    onClick={() => onRemoveItem(item.localId)}
                    className="p-1 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <input
        ref={replaceInputRef}
        type="file"
        accept={acceptAttr}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replacingId && onReplaceItem) {
            const err = validateMediaFile(f, acceptKind);
            if (err) {
              setError(err);
            } else {
              setError(null);
              onReplaceItem(replacingId, f);
            }
          }
          setReplacingId(null);
          e.target.value = '';
        }}
      />
    </div>
  );
};

export async function uploadStagedItems(
  items: StagedMediaItem[],
  assetType: 'vehicle' | 'charger' | 'battery' | 'driver',
  assetId: string,
  onProgress?: (label: string, pct: number) => void
): Promise<MediaRecord[]> {
  const uploaded: MediaRecord[] = [];
  const toUpload = items.filter((i) => i.file && !i.uploadedRecord);
  for (let idx = 0; idx < toUpload.length; idx += 1) {
    const item = toUpload[idx];
    const rec = await uploadMediaFile(item.file!, assetType, assetId, item.slot, (pct) => {
      if (onProgress) {
        onProgress(`Uploading ${item.originalFilename} (${idx + 1}/${toUpload.length})`, pct);
      }
    });
    uploaded.push(rec);
  }
  return uploaded;
}

export const MediaGallery: React.FC<{
  media: MediaRecord[];
  onDeleteMedia?: (mediaId: string) => void;
  titlePrefix?: string;
}> = ({ media, onDeleteMedia, titlePrefix = '' }) => {
  const [previewItem, setPreviewItem] = useState<MediaRecord | null>(null);

  const photos = media.filter((m) => m.mediaType === 'image');
  const videos = media.filter((m) => m.mediaType === 'video');
  const docs = media.filter((m) => m.mediaType === 'document');

  const renderSection = (
    heading: string,
    icon: React.ReactNode,
    list: MediaRecord[],
    emptyText: string
  ) => (
    <div>
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <h4 className="text-sm font-semibold text-slate-900">
          {titlePrefix ? `${titlePrefix} ` : ''}
          {heading} ({list.length})
        </h4>
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {list.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs"
            >
              <div className="relative bg-slate-100 h-44 flex items-center justify-center">
                {m.mediaType === 'image' ? (
                  <img
                    src={m.url}
                    alt={m.originalFilename}
                    className="w-full h-full object-cover cursor-pointer"
                    onClick={() => setPreviewItem(m)}
                  />
                ) : m.mediaType === 'video' ? (
                  <video src={m.url} controls className="w-full h-full object-contain bg-black" />
                ) : (
                  <FileText className="w-10 h-10 text-[#4D7C0F]" />
                )}
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-900/80 text-[10px] font-semibold uppercase tracking-wider text-[#C8F23A]">
                  {m.slot.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 truncate">{m.originalFilename}</p>
                  <p className="text-[11px] text-slate-500">
                    {formatBytes(m.fileSizeBytes)} • {formatDate(m.uploadedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(m)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                    title="Preview"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  {m.url && (
                    <a
                      href={`${m.url}&download=1`}
                      download={m.originalFilename}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#3F6212] hover:bg-[#ECFCCB]"
                      title="Download"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                  )}
                  {onDeleteMedia && (
                    <button
                      type="button"
                      onClick={() => onDeleteMedia(m.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50"
                      title="Delete Media"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {renderSection(
        'Photos',
        <ImageIcon className="w-4 h-4 text-[#4D7C0F]" />,
        photos,
        'No photos uploaded yet.'
      )}
      {renderSection(
        'Videos',
        <Film className="w-4 h-4 text-[#4D7C0F]" />,
        videos,
        'No videos uploaded yet.'
      )}
      {docs.length > 0 &&
        renderSection(
          'Documents',
          <FileText className="w-4 h-4 text-[#4D7C0F]" />,
          docs,
          'No documents uploaded.'
        )}

      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="max-w-4xl w-full rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <div>
                <p className="text-sm font-semibold text-slate-900">{previewItem.originalFilename}</p>
                <p className="text-xs text-slate-500">
                  {previewItem.slot.replace(/_/g, ' ')} • {formatBytes(previewItem.fileSizeBytes)}
                </p>
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh]">
              {previewItem.mediaType === 'image' ? (
                <img
                  src={previewItem.url}
                  alt={previewItem.originalFilename}
                  className="max-h-[68vh] object-contain rounded-lg"
                />
              ) : previewItem.mediaType === 'video' ? (
                <video
                  src={previewItem.url}
                  controls
                  autoPlay
                  className="max-h-[68vh] w-full rounded-lg bg-black"
                />
              ) : (
                <iframe
                  src={previewItem.url}
                  title={previewItem.originalFilename}
                  className="w-full h-[65vh] rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
