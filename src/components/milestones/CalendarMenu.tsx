'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Chrome, Download } from 'lucide-react';
import { useTranslations } from '@/lib/i18n';
import { downloadIcs, googleCalendarUrl } from '@/lib/utils/calendar';

interface CalendarMenuProps {
  unlockDate: Date;
  title: string;
  description: string;
  engagementId: string;
}

/** Dropdown for adding a retention unlock reminder to a calendar. */
export function CalendarMenu({
  unlockDate,
  title,
  description,
  engagementId,
}: CalendarMenuProps) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    }
    if (open) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const detailUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/dashboard/engagements/${engagementId}`
      : "";

  const calEvent = {
    title,
    description,
    startDate: unlockDate,
    durationMinutes: 60,
    url: detailUrl,
  };

  const handleDownload = () => {
    downloadIcs(calEvent);
    setOpen(false);
  };

  const handleGoogle = () => {
    window.open(googleCalendarUrl(calEvent), "_blank", "noopener,noreferrer");
    setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="btn-ghost text-xs flex items-center gap-1.5"
        title={t('milestone.calendar.add')}
      >
        <CalendarPlus className="w-3.5 h-3.5" />
        {t('milestone.calendar.add')}
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 z-20 w-48 rounded-xl bg-white border border-gray-100 shadow-lg py-1">
          <button
            onClick={handleDownload}
            className="flex items-center gap-2.5 w-full px-3.5 py-2.5 text-xs text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-gray-400" />
            {t('milestone.calendar.downloadIcs')}
          </button>
          <button
            onClick={handleGoogle}
            className="flex items-center gap-2.5 w-full px-3.5 py-2.5 text-xs text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <Chrome className="w-3.5 h-3.5 text-gray-400" />
            {t('milestone.calendar.google')}
          </button>
        </div>
      )}
    </div>
  );
}
