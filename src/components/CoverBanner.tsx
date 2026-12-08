import React from 'react';

export const FB_PHUONG_UYEN = 'https://www.facebook.com/phuonguyen.vo.90';

/** Ảnh bìa "Master Speak with Ms Phuong Uyen" — khung bo góc, viền sáng, đổ bóng */
export const CoverBanner: React.FC<{ className?: string; compact?: boolean }> = ({ className = '', compact }) => (
  <figure className={`relative overflow-hidden rounded-[1.75rem] sm:rounded-[2.25rem] shadow-2xl shadow-blue-900/25 ring-4 ring-white bg-blue-600 ${className}`}>
    <img
      src="/bia-master-speaking.jpg"
      srcSet="/bia-master-speaking-960.jpg 960w, /bia-master-speaking.jpg 1672w"
      sizes="(min-width: 1024px) 1100px, 100vw"
      alt="Master Speaking English with Ms Phuong Uyen — Speak with confidence. Connect with the world."
      width={1672} height={941}
      className={`block w-full object-cover ${compact ? 'aspect-[16/6] object-[center_30%]' : 'aspect-[16/9]'}`}
      fetchPriority="high"
    />
    <div className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/30" />
  </figure>
);
