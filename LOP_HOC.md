# Lớp học Cô Phượng Uyên Speaking — kết nối Giáo viên ↔ Học sinh

Web: https://phuonguyenspeaking.vercel.app · Firebase: dự án `phuonguyenspeaking-app` (Realtime Database, Singapore)

## Luồng sử dụng
1. **Giáo viên** đăng nhập bằng mật khẩu → tạo lớp → nhận **mã lớp 6 ký tự** và link `/?lop=MÃ` gửi phụ huynh.
2. **Giao bài nói** (3 cách):
   - **📚 Kho bài** — không cần API key: 35 bài mẫu chuẩn (5 bài × 7 trình độ Starters, Movers, Flyers, A1, A2, B1, B2;
     file `src/data/sampleLessons.ts`) + mọi bài cô đã tạo trước đó.
   - **💡 AI tạo bài / 📝 Đoạn văn của cô** — cần API key Gemini (lưu trên máy cô). Bài tạo xong **tự lưu vào kho**
     (bấm "Tạo lại" thì ghi đè bản nháp đó, không sinh bài rác); khi giao, phần cô sửa cũng được lưu.
   - Sửa bài mẫu rồi giao → lưu thành bài mới của cô.
3. **Học sinh** nhập mã lớp + họ tên → *Bài cô giao* → nghe mẫu (giọng đọc của trình duyệt) → ghi âm → nộp. **Không cần API key.**
4. **Chấm & báo cáo**: khi cô mở Bảng giáo viên, bài mới nộp của lớp đang chọn được tự chấm trên máy cô bằng key của cô
   (hàm `evaluateSpeech`), lưu điểm + lời nhận xét theo mẫu. Cô xuất **ảnh báo cáo** (Tải ảnh / Chép ảnh / Chép chữ) gửi phụ huynh.
5. Học sinh thấy điểm và lời nhận xét ngay sau khi cô chấm.

Ngoài ra vẫn có *Phòng luyện nói tự do* (app gốc, cần API key riêng); khi HS đã vào lớp, điểm ở đây cũng gửi về cô.

## Chấm ngay khi học sinh nộp (máy chủ)
- HS bấm **Nộp bài cho cô** → app gọi `POST /api/grade` (file `api/grade.ts`, Vercel Function). Máy chủ tự đọc bài + file ghi âm từ Firebase,
  chấm bằng bộ chấm chung `src/shared/speechGrader.ts`, ghi điểm + đáp án + lời nhận xét về Firebase → HS thấy **phiếu nhận xét** ngay
  (điểm 4 tiêu chí, đáp án tô màu từng từ, bấm từ để nghe, tải phiếu / gửi phiếu cho cô qua Zalo). Cô thấy kết quả ngay ở Bảng GV.
- Bộ chấm nghe nhiều lớp: đo âm thanh (độ to, ồn nền, thời gian đọc, khoảng ngắt, rè) → nghe "mù" (chép đúng lời con, không xem bài)
  → nghe chấm theo thang tiêu chí → đối chiếu từng từ với bài gốc → trộn điểm AI với số đo (tốc độ đọc theo trình độ, tỉ lệ từ đúng).
- **Cần đặt key**: Vercel → Project → Settings → Environment Variables → `GEMINI_API_KEYS` = một hoặc nhiều key Gemini (cách nhau bằng dấu cách),
  rồi Redeploy. Chưa có key → bài vẫn "chờ cô chấm", máy cô chấm như cũ (cùng bộ chấm, cùng mẫu phiếu).
- Chạy thử trên máy: đặt `GEMINI_API_KEYS=...` trong `.env.local` (không đưa lên GitHub), `npm run dev` đã có sẵn `/api/grade`.
- Trạng thái bài nộp thêm `grading` (máy chủ đang chấm; treo quá 3 phút thì máy cô chấm thay) → nhớ nạp lại luật Firebase.

## Nâng cấp 08/12/2026
- **Lớp**: đổi tên (✏️) và xoá lớp (🗑) ngay ở danh sách lớp hoặc ở thẻ "Lớp đang xem". Đổi tên giữ nguyên mã lớp, học sinh thấy tên mới ngay.
- **Học sinh làm bài 4 bước** (`StudentHome.tsx`): 1 Nghe → 2 Đọc theo (shadowing, `Shadowing.tsx`: đọc 1 câu, dừng cho con đọc theo,
  chọn tốc độ, thời gian nghỉ, mỗi câu 1–3 lần, tạm dừng) → 3 Bài tập (nếu có) → Ghi âm & nộp. Mỗi bước có khung hướng dẫn.
- **Văn bản → bài đọc** (tab 📝 Văn bản): tải file Word (bảng Câu tiếng Anh | IPA | Nghĩa) hoặc dán từ vựng + mẫu câu → AI
  (`generatePassageFromPatterns`) viết một bài đọc xoay quanh các từ và mẫu câu đó. Bài lưu thêm:
  `sentences` (bài đọc tách câu, có ↗ ↘ /, IPA, nghĩa) và `patterns` (mẫu câu gốc của cô). Học sinh bật/tắt mũi tên, phiên âm, dịch.
  Xử lý chữ ở `src/utils/intonation.ts`, hiển thị ở `IntonationView.tsx`.
- **Ảnh bìa** "Master Speaking English" (`public/bia-master-speaking*.jpg`, `CoverBanner.tsx`) ở trang vào lớp và trang Bài cô giao;
  chân trang có nút Facebook cô Phượng Uyên (facebook.com/phuonguyen.vo.90). Bộ đếm lượt xem chỉ đếm ở trang vào lớp.

## Nâng cấp 11/12/2026 — Luyện từng câu & chấm nhanh
- **Tách file nghe tổng thành từng câu** (`src/utils/sentenceSegments.ts`, `sentenceAudio.ts`): app tìm khoảng lặng trong giọng AI của bài
  rồi chọn ranh giới khớp độ dài từng câu. Không tốn lượt AI, áp dụng cho MỌI bài (cũ & mới). Bài không có giọng AI hoặc tách không khớp
  → mỗi câu đọc bằng giọng máy. Dùng ở bước Đọc theo, Luyện từng câu và phiếu nhận xét.
- **Bước mới "Luyện từng câu"** (`SentencePractice.tsx`): nghe mẫu / nghe chậm từng câu → con ghi âm câu đó → `POST /api/grade-sentence`
  chấm ngay câu đó (1 lượt AI, model *lite* trước, ~vài giây): điểm, từ đúng/sai/bỏ sót, mẹo sửa. Dưới 8 điểm = luyện lại câu đó;
  bật "Chỉ luyện câu chưa đạt". Kết quả từng câu lưu trên máy con (localStorage), không lưu file ghi âm câu.
- **Phiếu nhận xét theo từng câu** (`GradeSheet.tsx`): đáp án chia theo câu, mỗi câu có "Nghe mẫu câu" và "Luyện câu này".
  Lời nhận xét gửi phụ huynh có thêm mục "🎯 Câu con cần luyện lại".
- **Chấm nhanh, không bắt chờ cô**: nguyên nhân chậm cũ = key Gemini hết lượt (vault chỉ 1 key) → bài bị trả về "chờ cô chấm" hàng giờ.
  Giờ: hết lượt ở model này thì thử ngay model khác (hạn mức tính riêng từng model), mỗi lượt gọi có giới hạn thời gian, lượt nghe "mù"
  dùng model lite; máy học sinh tự gửi chấm lại (15–90 giây/lần, tối đa 12 phút) và tự chấm lại khi con mở lại bài chưa có điểm.
- **Nên làm**: nhập thêm key Gemini ở Bảng GV, mỗi key từ một dự án Google Cloud KHÁC nhau (các key cùng dự án dùng chung hạn mức),
  hoặc bật thanh toán cho dự án để hết hẳn tình trạng hết lượt.

## Mã nguồn chính
| File | Vai trò |
|---|---|
| `src/Root.tsx` | Điều hướng: đăng nhập → Bảng GV / Bài cô giao / Phòng luyện nói |
| `src/services/classroom.ts` | Firebase: lớp, học sinh, bài giao, bài nộp, file ghi âm, điểm, mẫu nhận xét `buildParentReport` |
| `src/services/grading.ts` | Chấm bài nộp trên máy GV bằng Gemini |
| `src/utils/reportImage.ts` | Vẽ ảnh báo cáo 1080px bằng Canvas |
| `src/components/classroom/LoginGate.tsx` | Màn hình chọn Học sinh / Giáo viên |
| `src/components/classroom/TeacherPanel.tsx` | Bảng GV: Kết quả · Giao bài nói · Chấm & báo cáo |
| `src/components/classroom/StudentHome.tsx` | Bài cô giao + làm bài, ghi âm, nộp, tự chấm lại |
| `src/components/classroom/SentencePractice.tsx` | Luyện từng câu, chấm ngay từng câu |
| `api/grade-sentence.ts` | Máy chủ chấm nhanh 1 câu |
| `src/components/classroom/ReportModal.tsx` | Sửa lời nhận xét, xuất ảnh |
| `src/components/classroom/ClassroomBar.tsx` | Thanh lớp học trong Phòng luyện nói |
| `src/hooks/useRecorder.ts` | Ghi âm; tham số `onCaptured` = chỉ thu âm, không chấm |
| `database.rules.json` | Luật bảo mật Realtime Database |

## Cấu trúc dữ liệu (Realtime Database)
```
teachers/phuonguyen/{passHash, callName, classes/{MÃ}: {name}}
teachers/phuonguyen/library/{lid}  {topic, level, readingText, translation, vocabulary[], createdAt, usedCount}  ← kho bài của cô
classes/{MÃ}/
  info          {name, teacher, createdAt}
  students/{sid}            {name, joinedAt, lastActive}
  assignments/{aid}         {topic, level, note, readingText, translation, vocabulary[]}
  submissions/{aid}/{sid}   {name, duration, submittedAt, status: pending|graded|error, result, report}
  audio/{aid}/{sid}         WAV 16kHz base64 (tải riêng khi cần, không kèm khi nghe cả lớp)
  results/{sid}/{lessonId}  {topic, level, speakingScore, exerciseScore, submitted}
```
`sid` = họ tên bỏ dấu, ví dụ "Nguyễn Minh Anh" → `nguyen-minh-anh`.

## Lệnh hay dùng
- Nạp luật bảo mật: `npx firebase-tools deploy --only database --project phuonguyenspeaking-app`
- Chạy thử: `npm run dev` (cổng 3000) · Build: `npm run build`
- Đẩy lên `main` trên GitHub → Vercel tự cập nhật web.

## Lưu ý
- Mật khẩu GV chỉ lưu dạng mã băm SHA-256 (`DEFAULT_TEACHER_HASH` + `teachers/phuonguyen/passHash`); đổi trong app bằng nút 🔑.
- Chưa có đăng nhập thật: ai biết mã lớp về lý thuyết sửa được dữ liệu lớp đó.
- Mỗi phút ghi âm ≈ 2 MB; xoá bài đã giao sẽ xoá luôn file ghi âm của bài đó.

