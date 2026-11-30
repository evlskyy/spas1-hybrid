const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?62|0)8[\d\s().-]{7,14}\d/;
const LABELED_SECRET_PATTERN =
  /\b(?:password|passcode|kata sandi|sandi|username|nama pengguna|pin|otp|kode verifikasi)\s*(?::|=|adalah|is)\s*["'`]?[\w@.+/-]{2,}/i;
const PERSONAL_SECRET_PATTERN =
  /\b(?:password|passcode|kata sandi|sandi|username|nama pengguna|pin|otp)\s+(?:saya|aku|ku)\s+(?!lupa\b|forgot\b|reset\b|hilang\b|tidak\b|nggak\b|belum\b)[\w@.+/-]{2,}/i;
const CODE_PATTERN = /\b(?:otp|pin|kode verifikasi|verification code)\D{0,12}\d{4,8}\b/i;

export function containsSensitiveData(value) {
  const text = String(value || "").slice(0, 1000);
  return EMAIL_PATTERN.test(text) ||
    PHONE_PATTERN.test(text) ||
    LABELED_SECRET_PATTERN.test(text) ||
    PERSONAL_SECRET_PATTERN.test(text) ||
    CODE_PATTERN.test(text);
}
