import React, { useState } from 'react';
import { Film, Image as ImageIcon, Music, Search, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import type { MediaItem } from '../../shared/ffmpegTypes';
import { formatBytes, formatTimecode } from '../utils/ffmpegCommand';

interface MediaLibraryProps {
  items: MediaItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onUploadFiles: (files: FileList) => void;
  isUploading: boolean;
  uploadError: string | null;
}

export const MediaLibrary: React.FC<MediaLibraryProps> = ({
  items,
  selectedId,
  onSelect,
  onDelete,
  onUploadFiles,
  isUploading,
  uploadError,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const filtered = items.filter(
    (item) =>
      item.originalName.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      item.formatName.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <aside
      dir="rtl"
      aria-label="مكتبة الوسائط"
      className="w-full lg:w-[300px] xl:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-e border-[#232B3A] bg-[#0E131C] flex flex-col min-h-0"
    >
      <div className="p-4 border-b border-[#232B3A] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100 text-start">مكتبة الوسائط</h2>
          <span className="text-xs text-slate-400 tabular-nums">
            <bdi dir="ltr">{items.length}</bdi> ملفات
          </span>
        </div>

        {/* Drag & Drop Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-3.5 text-center transition-colors ${
            isDragOver
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-[#2D3748] bg-[#121722] hover:border-slate-500'
          }`}
        >
          <input
            id="library-file-input"
            type="file"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            multiple
            accept="video/*,audio/*,image/*,.gif,.png,.jpg,.jpeg,.webp,.bmp,.mkv,.avi,.flv,.wmv,.ts,.vob,.mov,.webm,.flac,.ogg,.opus,.m4a,.aac,.wav,.mp3"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => document.getElementById('library-file-input')?.click()}
            className="w-full cursor-pointer flex flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            <UploadCloud className={`w-5 h-5 ${isDragOver ? 'text-amber-400' : 'text-slate-400'}`} />
            <span className="text-xs font-medium text-slate-200">
              {isUploading ? (
                <>
                  جاري فحص الملف عبر <bdi dir="ltr">FFprobe</bdi>...
                </>
              ) : (
                'اسحب وأفلت الفيديو أو الصوت أو الصور'
              )}
            </span>
            <span dir="ltr" className="text-[10px] text-slate-400 font-mono-tabular whitespace-nowrap">
              MP4 · MKV · MP3 · FLAC · PNG · GIF
            </span>
          </button>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded-md px-3 py-2 text-start"
          >
            <bdi>{uploadError}</bdi>
          </div>
        )}

        {/* Search input with logical padding */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم أو الصيغة"
            aria-label="بحث في مكتبة الوسائط"
            className="w-full bg-[#121722] border border-[#232B3A] rounded-lg ps-8 pe-3 py-1.5 text-xs text-slate-100 text-start placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {/* Media list */}
      <div className="flex-1 max-h-[280px] lg:max-h-none min-h-0 overflow-y-auto divide-y divide-[#1A212E]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            لا توجد ملفات مطابقة للبحث. اسحب أي ملف وسائط لإضافته.
          </div>
        ) : (
          filtered.map((item) => {
            const isSelected = item.id === selectedId;
            const ext =
              item.originalName.split('.').pop()?.toUpperCase() || item.formatName.toUpperCase();
            return (
              <div
                key={item.id}
                className={`group flex items-start gap-2.5 p-3 transition-colors ${
                  isSelected ? 'bg-[#171F2E]' : 'hover:bg-[#121824]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className="flex-1 min-w-0 text-start flex items-start gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500 rounded"
                >
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-amber-500/15 text-amber-400'
                        : 'bg-[#1A2232] text-slate-400'
                    }`}
                  >
                    {item.kind === 'audio' ? (
                      <Music className="w-4 h-4" />
                    ) : item.kind === 'gif' ? (
                      <Sparkles className="w-4 h-4" />
                    ) : item.kind === 'image' ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : (
                      <Film className="w-4 h-4" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-xs font-medium truncate text-start ${
                        isSelected ? 'text-amber-300' : 'text-slate-100'
                      }`}
                    >
                      <bdi dir="ltr">{item.originalName}</bdi>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400 tabular-nums truncate text-start">
                      <bdi dir="ltr" className="font-mono-tabular">
                        {[
                          ext,
                          formatTimecode(item.durationSec).slice(0, 8),
                          formatBytes(item.sizeBytes),
                        ].join(' · ')}
                      </bdi>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate text-start">
                      <bdi dir="ltr" className="font-mono-tabular">
                        {[
                          item.videoCodec ? item.videoCodec.toUpperCase() : null,
                          item.width && item.height ? `${item.width}×${item.height}` : null,
                          item.fps ? `${item.fps}fps` : null,
                          item.audioCodec ? item.audioCodec.toUpperCase() : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </bdi>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`حذف ${item.originalName}`}
                  className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
