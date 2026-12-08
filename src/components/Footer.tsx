import React from 'react';
import { BrandLogo } from './BrandLogo';
import { VisitCounter } from './VisitCounter';
import { FB_PHUONG_UYEN } from './CoverBanner';

/** counter=false: không tăng bộ đếm lượt xem (trang trong, tránh đếm trùng) */
export const Footer: React.FC<{ counter?: boolean }> = ({ counter = true }) => (
  <footer className="bg-gradient-to-b from-blue-900 to-[#1a1c3d] text-white pt-12 sm:pt-16 pb-8 border-t-[8px] border-blue-800 font-sans">
    <div className="max-w-6xl mx-auto px-4 sm:px-6">
      <div className="grid md:grid-cols-3 gap-10 md:gap-12 items-start mb-12">
        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="bg-white p-2 rounded-2xl w-[88px] h-[88px] shrink-0 flex items-center justify-center shadow-lg">
              <BrandLogo className="w-16 h-16" />
            </div>
            <div>
              <h3 className="font-black text-xl md:text-2xl uppercase leading-tight text-white mb-1">Trung tâm Ngoại ngữ Cô Phượng Uyên</h3>
              <p className="text-blue-200 font-bold text-xs uppercase tracking-wider">LEARN TODAY, BETTER TOMORROW 🌟</p>
            </div>
          </div>
          <p className="text-blue-100 text-sm md:text-base leading-relaxed italic">
            Truyền cảm hứng yêu thích tiếng Anh – Xây nền tảng vững chắc – Học hiệu quả – Hiểu sâu – Sử dụng thành thạo.
          </p>
        </div>

        <div className="space-y-6">
          <h4 className="font-black text-white text-lg uppercase tracking-widest flex items-center gap-3 border-l-4 border-blue-400 pl-3">
            <span className="text-red-400">📍</span> THÔNG TIN ĐÀO TẠO
          </h4>
          <ul className="space-y-6">
            <li className="flex items-start gap-4">
              <span className="text-2xl mt-1">🏛️</span>
              <div>
                <p className="font-bold text-blue-200 text-xs uppercase tracking-widest mb-1">GIÁM ĐỐC TRUNG TÂM:</p>
                <p className="font-bold text-white text-base">Võ Thùy Phượng Uyên</p>
              </div>
            </li>
            <li className="flex items-start gap-4">
              <span className="text-2xl mt-1">✨</span>
              <div>
                <p className="font-bold text-blue-200 text-xs uppercase tracking-widest mb-1">Phương châm:</p>
                <p className="font-bold text-white text-sm leading-relaxed">Học vững từ gốc – ứng dụng thực tế – tự tin hội nhập toàn cầu</p>
              </div>
            </li>
          </ul>
        </div>

        <div className="space-y-6">
          <h4 className="font-black text-white text-lg uppercase tracking-widest flex items-center gap-3 border-l-4 border-yellow-400 pl-3">
            <span className="text-yellow-400">✨</span> LIÊN HỆ ĐĂNG KÝ
          </h4>
          <div className="space-y-4">
            <a href="tel:0985846325" className="flex items-center gap-4 bg-white/5 hover:bg-white/10 border border-white/10 p-4 rounded-2xl transition-all group">
              <span className="text-3xl group-hover:scale-110 transition-transform">📱</span>
              <div>
                <p className="font-bold text-blue-200 text-[10px] uppercase tracking-widest mb-1">HOTLINE / ZALO CÔ PHƯỢNG UYÊN</p>
                <p className="font-black text-white text-xl">0985.846.325</p>
              </div>
            </a>
            <a href={FB_PHUONG_UYEN} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-4 bg-[#1877F2]/90 hover:bg-[#1877F2] border border-white/20 p-4 rounded-2xl transition-all group shadow-lg">
              <span className="w-11 h-11 shrink-0 rounded-full bg-white flex items-center justify-center group-hover:scale-110 transition-transform">
                <svg viewBox="0 0 24 24" className="w-6 h-6 fill-[#1877F2]" aria-hidden="true"><path d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.95.93-1.95 1.88v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z"/></svg>
              </span>
              <div>
                <p className="font-bold text-blue-100 text-[10px] uppercase tracking-widest mb-1">FACEBOOK CÔ PHƯỢNG UYÊN</p>
                <p className="font-black text-white text-base">Võ Thùy Phượng Uyên</p>
              </div>
            </a>
            <a href="https://www.facebook.com/profile.php?id=100045429101693" target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-4 bg-white/5 hover:bg-white/10 border border-white/10 p-4 rounded-2xl transition-all group">
              <span className="text-3xl group-hover:scale-110 transition-transform">🌐</span>
              <div>
                <p className="font-bold text-blue-200 text-[10px] uppercase tracking-widest mb-1">FACEBOOK</p>
                <p className="font-bold text-white text-sm">Ghé thăm fanpage của Trung Tâm.</p>
              </div>
            </a>
          </div>
        </div>
      </div>

      <div className="pt-6 border-t border-white/10 flex flex-col md:flex-row justify-between items-center gap-4">
        <p className="text-blue-200 text-sm font-medium text-center md:text-left">© {new Date().getFullYear()} Trung Tâm Ngoại Ngữ Cô Phượng Uyên. Learn today, better tomorrow.</p>
        <div className="bg-white/5 border border-white/10 px-5 py-2.5 rounded-full flex items-center gap-3">
          <span>👑</span>
          <span className="text-blue-100 text-sm font-bold">Chăm chỉ rèn luyện – Chinh phục tiếng Anh</span>
        </div>
      </div>
      {counter && <div className="mt-6 flex justify-center"><VisitCounter /></div>}
    </div>
  </footer>
);
