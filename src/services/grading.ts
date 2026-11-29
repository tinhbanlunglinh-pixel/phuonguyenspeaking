// Chấm DỰ PHÒNG trên máy GIÁO VIÊN bằng API key Gemini của cô
// (khi máy chủ chưa bật chấm tự động hoặc chấm lỗi). Dùng cùng bộ chấm với máy chủ.
// Key không bao giờ được gửi lên Firebase hay tới máy học sinh.
import {
  createGoogleAiClient, getAiProvider, getApiKeyForProvider, getGeminiKeyPool, getOrderedModels,
} from './geminiService';
import { gradeReading } from '../shared/speechGrader';
import {
  Assignment, GradeResult, buildParentReport, fetchRecording, markGradeError, saveGrade,
} from './classroom';

export const friendlyAiError = (e: any): string => {
  const msg = String(e?.message || e);
  if (msg === 'QUOTA_EXCEEDED' || /429|quota/i.test(msg)) return 'API key Gemini hết hạn mức (quota). Cô đổi key khác hoặc thử lại sau.';
  if (msg === 'INVALID_KEY' || /api key|API_KEY_INVALID|permission/i.test(msg)) return 'API key Gemini không hợp lệ. Cô kiểm tra lại trong Cài đặt API Key.';
  if (msg === 'MODEL_OVERLOADED' || /overload|503|unavailable/i.test(msg)) return 'Máy chủ Google AI đang quá tải, cô thử lại sau ít phút.';
  return msg.slice(0, 200);
};

export const gradeSubmission = async (
  code: string, aid: string, sid: string, a: Assignment, callName: string,
): Promise<GradeResult> => {
  if (!a.readingText) throw new Error('Bài này không có bài đọc để chấm.');
  const audio = await fetchRecording(code, aid, sid);
  if (!audio) {
    await markGradeError(code, aid, sid, 'Không tìm thấy file ghi âm.');
    throw new Error('Không tìm thấy file ghi âm.');
  }
  try {
    const provider = getAiProvider();
    const main = getApiKeyForProvider(provider);
    const keys = Array.from(new Set([main, ...(provider === 'gemini' ? getGeminiKeyPool() : [])].filter(Boolean)));
    const r = await gradeReading({
      readingText: a.readingText,
      level: a.level,
      audioB64: audio,
      callName,
      keys,
      models: getOrderedModels(undefined, provider),
      makeClient: key => createGoogleAiClient(key, provider),
    });
    r.gradedBy = 'teacher';
    await saveGrade(code, aid, sid, r, buildParentReport(r, callName));
    return r;
  } catch (e) {
    const m = friendlyAiError(e);
    await markGradeError(code, aid, sid, m).catch(() => {});
    throw new Error(m);
  }
};
