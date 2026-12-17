import React from 'react';
import {
  BookOpen,
  FolderKanban,
  Clock3,
  Workflow,
  Plug,
  SlidersHorizontal,
  Sparkles,
  Image as ImageIcon,
  Search,
  Code2,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import type { AppRoute } from '../lib/storage/store';

interface AppsHubViewProps {
  onNavigate: (route: AppRoute) => void;
}

const activeApps: Array<{
  title: string;
  description: string;
  icon: React.ReactNode;
  route: AppRoute;
  tone: string;
}> = [
  { title: 'Pustaka', description: 'File, dokumen, dan hasil percakapan tersimpan.', icon: <BookOpen />, route: '/library', tone: 'text-amber-300' },
  { title: 'Proyek', description: 'Kelola percakapan berdasarkan proyek.', icon: <FolderKanban />, route: '/projects', tone: 'text-sky-300' },
  { title: 'Plugin', description: 'Kelola integrasi dan alat bantu AI.', icon: <Plug />, route: '/plugins', tone: 'text-teal-300' },
  { title: 'Sesuaikan', description: 'Preferensi, akun, dan koneksi provider.', icon: <SlidersHorizontal />, route: '/settings', tone: 'text-violet-300' },
  { title: 'AI Council', description: 'Minta beberapa provider menganalisis satu masalah.', icon: <Workflow />, route: '/council', tone: 'text-blue-300' },
  { title: 'AI Models', description: 'Jelajahi model yang ditemukan dari API.', icon: <Sparkles />, route: '/models', tone: 'text-fuchsia-300' },
  { title: 'AI Images', description: 'Buat dan kelola gambar dengan AI.', icon: <ImageIcon />, route: '/images', tone: 'text-pink-300' },
  { title: 'Riset AI', description: 'Jalankan riset dan simpan laporannya.', icon: <Search />, route: '/research', tone: 'text-cyan-300' },
  { title: 'Analisis Dokumen', description: 'Tinjau dokumen dan file yang diunggah.', icon: <FileText />, route: '/docs', tone: 'text-orange-300' },
  { title: 'AI Coding', description: 'Gunakan model pilihan untuk tugas pemrograman.', icon: <Code2 />, route: '/', tone: 'text-emerald-300' },
];

const upcomingApps = [
  { title: 'Terjadwal', description: 'Otomatisasi dan tugas berulang.', icon: <Clock3 /> },
  { title: 'Kendali jarak jauh', description: 'Kontrol workspace jarak jauh.', icon: <Workflow /> },
];

export const AppsHubView: React.FC<AppsHubViewProps> = ({ onNavigate }) => (
  <section className="h-full overflow-y-auto px-4 py-7 sm:px-7 sm:py-9">
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 sm:mb-8">
        <p className="text-[11px] uppercase tracking-[0.22em] text-neutral-500">ASTRA AI CLOUD</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-white">Workspace & aplikasi</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-400">
          Semua alat kerja AI dalam satu tempat. Buka fitur yang sudah tersedia atau lihat fitur yang sedang disiapkan.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {activeApps.map((item) => (
          <button
            key={item.title}
            type="button"
            onClick={() => onNavigate(item.route)}
            className="group min-h-[142px] rounded-[24px] border border-white/[0.055] bg-[#2e2e2e] p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:bg-[#383838] hover:border-white/15 sm:min-h-[158px] sm:p-5"
          >
            <span className={`mb-4 flex h-8 w-8 items-center justify-center [&>svg]:h-5 [&>svg]:w-5 ${item.tone}`}>{item.icon}</span>
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-white sm:text-[15px]">{item.title}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-neutral-500 opacity-0 transition group-hover:opacity-100" />
            </span>
            <span className="mt-1.5 block text-xs leading-5 text-neutral-400">{item.description}</span>
          </button>
        ))}
        {upcomingApps.map((item) => (
          <div
            key={item.title}
            aria-disabled="true"
            className="min-h-[142px] rounded-[24px] border border-white/[0.055] bg-[#1e1e1e] p-4 text-left opacity-70 sm:min-h-[158px] sm:p-5"
          >
            <span className="mb-4 flex h-8 w-8 items-center justify-center text-neutral-500 [&>svg]:h-5 [&>svg]:w-5">{item.icon}</span>
            <span className="text-sm font-medium text-neutral-200 sm:text-[15px]">{item.title}</span>
            <span className="mt-1.5 block text-xs leading-5 text-neutral-500">{item.description}</span>
            <span className="mt-2 inline-flex rounded-full border border-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-neutral-500">Segera hadir</span>
          </div>
        ))}
      </div>
    </div>
  </section>
);
