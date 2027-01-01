/**
 * On-device Indic voice input catalog backed by TelegramMessenger/TinyASR.
 *
 * Each TinyASR pack is a quantized INT4 `.tzf` model (gzip-compressed on the
 * Hugging Face CDN) that can recognise one or more related languages completely
 * in the browser through WebAssembly. No audio leaves the device.
 */

export const TINYASR_MODEL_REPO = 'TelegramMessenger/TinyASR';
export const TINYASR_MODEL_BASE_URL = `https://huggingface.co/${TINYASR_MODEL_REPO}/resolve/main/models`;

export type TinyAsrPackId = 'hi-mr-ur' | 'bn' | 'gu-bn-pa-si-or-as' | 'ta-te-kn-ml';

export interface TinyAsrPack {
  id: TinyAsrPackId;
  file: string;
  gzipFile: string;
  url: string;
  sizeBytes: number;
  sizeMB: number;
  sizeLabel: string;
  label: string;
}

export interface IndicVoiceLanguage {
  code: string;
  modelLang: string;
  englishName: string;
  nativeName: string;
  glyph: string;
  bcp47: string;
  dir?: 'ltr' | 'rtl';
  script: string;
  packId: TinyAsrPackId;
  greeting: string;
  samplePrompt: string;
  sampleTranslation: string;
}

export const TINYASR_PACKS: TinyAsrPack[] = [
  {
    id: 'hi-mr-ur',
    file: 'hi-mr-ur.tzf',
    gzipFile: 'hi-mr-ur.tzf.gz',
    url: `${TINYASR_MODEL_BASE_URL}/hi-mr-ur.tzf.gz`,
    sizeBytes: 31845582,
    sizeMB: 31.8,
    sizeLabel: '31.8 MB',
    label: 'Hindi, Marathi & Urdu',
  },
  {
    id: 'bn',
    file: 'bn.tzf',
    gzipFile: 'bn.tzf.gz',
    url: `${TINYASR_MODEL_BASE_URL}/bn.tzf.gz`,
    sizeBytes: 35834382,
    sizeMB: 35.8,
    sizeLabel: '35.8 MB',
    label: 'Bengali',
  },
  {
    id: 'gu-bn-pa-si-or-as',
    file: 'gu-bn-pa-si-or-as.tzf',
    gzipFile: 'gu-bn-pa-si-or-as.tzf.gz',
    url: `${TINYASR_MODEL_BASE_URL}/gu-bn-pa-si-or-as.tzf.gz`,
    sizeBytes: 38290793,
    sizeMB: 38.3,
    sizeLabel: '38.3 MB',
    label: 'Gujarati, Punjabi, Odia, Assamese & Sinhala',
  },
  {
    id: 'ta-te-kn-ml',
    file: 'ta-te-kn-ml.tzf',
    gzipFile: 'ta-te-kn-ml.tzf.gz',
    url: `${TINYASR_MODEL_BASE_URL}/ta-te-kn-ml.tzf.gz`,
    sizeBytes: 38749394,
    sizeMB: 38.7,
    sizeLabel: '38.7 MB',
    label: 'Tamil, Telugu, Kannada & Malayalam',
  },
];

export const INDIC_VOICE_LANGUAGES: IndicVoiceLanguage[] = [
  {
    code: 'hi',
    modelLang: 'hi-Deva',
    englishName: 'Hindi',
    nativeName: 'हिन्दी',
    glyph: 'ह',
    bcp47: 'hi-IN',
    dir: 'ltr',
    script: 'Devanagari',
    packId: 'hi-mr-ur',
    greeting: 'नमस्ते, मैं सुन रहा हूँ।',
    samplePrompt: 'मेरे लिए आज की एक अध्ययन योजना बनाओ',
    sampleTranslation: 'Make me a study plan for today',
  },
  {
    code: 'mr',
    modelLang: 'mr-Deva',
    englishName: 'Marathi',
    nativeName: 'मराठी',
    glyph: 'म',
    bcp47: 'mr-IN',
    dir: 'ltr',
    script: 'Devanagari',
    packId: 'hi-mr-ur',
    greeting: 'नमस्कार, मी ऐकत आहे.',
    samplePrompt: 'माझ्यासाठी आजची अभ्यास योजना तयार करा',
    sampleTranslation: 'Create today’s study plan for me',
  },
  {
    code: 'ur',
    modelLang: 'ur',
    englishName: 'Urdu',
    nativeName: 'اردو',
    glyph: 'ا',
    bcp47: 'ur-PK',
    dir: 'rtl',
    script: 'Arabic',
    packId: 'hi-mr-ur',
    greeting: 'سلام، میں سن رہا ہوں۔',
    samplePrompt: 'میرے لیے آج کا مطالعاتی منصوبہ بنائیں',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'bn',
    modelLang: 'bn',
    englishName: 'Bengali',
    nativeName: 'বাংলা',
    glyph: 'অ',
    bcp47: 'bn-IN',
    dir: 'ltr',
    script: 'Bengali',
    packId: 'bn',
    greeting: 'নমস্কার, আমি শুনছি।',
    samplePrompt: 'আমার জন্য আজকের পড়ার পরিকল্পনা তৈরি করো',
    sampleTranslation: 'Create today’s study plan for me',
  },
  {
    code: 'gu',
    modelLang: 'gu',
    englishName: 'Gujarati',
    nativeName: 'ગુજરાતી',
    glyph: 'ગ',
    bcp47: 'gu-IN',
    dir: 'ltr',
    script: 'Gujarati',
    packId: 'gu-bn-pa-si-or-as',
    greeting: 'નમસ્તે, હું સાંભળું છું.',
    samplePrompt: 'મારા માટે આજની અભ્યાસ યોજના બનાવો',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'pa',
    modelLang: 'pa',
    englishName: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    glyph: 'ਪ',
    bcp47: 'pa-IN',
    dir: 'ltr',
    script: 'Gurmukhi',
    packId: 'gu-bn-pa-si-or-as',
    greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਸੁਣ ਰਿਹਾ ਹਾਂ।',
    samplePrompt: 'ਮੇਰੇ ਲਈ ਅੱਜ ਦੀ ਪੜ੍ਹਾਈ ਦੀ ਯੋਜਨਾ ਬਣਾਓ',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'or',
    modelLang: 'or',
    englishName: 'Odia',
    nativeName: 'ଓଡ଼ିଆ',
    glyph: 'ଓ',
    bcp47: 'or-IN',
    dir: 'ltr',
    script: 'Odia',
    packId: 'gu-bn-pa-si-or-as',
    greeting: 'ନମସ୍କାର, ମୁଁ ଶୁଣୁଛି।',
    samplePrompt: 'ମୋ ପାଇଁ ଆଜିର ଅଧ୍ୟୟନ ଯୋଜନା ତିଆରି କର',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'as',
    modelLang: 'as',
    englishName: 'Assamese',
    nativeName: 'অসমীয়া',
    glyph: 'অ',
    bcp47: 'as-IN',
    dir: 'ltr',
    script: 'Bengali',
    packId: 'gu-bn-pa-si-or-as',
    greeting: 'নমস্কাৰ, মই শুনি আছোঁ।',
    samplePrompt: 'মোৰ বাবে আজিৰ অধ্যয়ন পৰিকল্পনা সাজু কৰক',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'si',
    modelLang: 'si',
    englishName: 'Sinhala',
    nativeName: 'සිංහල',
    glyph: 'සි',
    bcp47: 'si-LK',
    dir: 'ltr',
    script: 'Sinhala',
    packId: 'gu-bn-pa-si-or-as',
    greeting: 'ආයුබෝවන්, මම අහගෙන ඉන්නවා.',
    samplePrompt: 'අද සඳහා මට අධ්‍යයන සැලැස්මක් සාදන්න',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'ta',
    modelLang: 'ta',
    englishName: 'Tamil',
    nativeName: 'தமிழ்',
    glyph: 'த',
    bcp47: 'ta-IN',
    dir: 'ltr',
    script: 'Tamil',
    packId: 'ta-te-kn-ml',
    greeting: 'வணக்கம், நான் கேட்கிறேன்.',
    samplePrompt: 'இன்றைய படிப்பு திட்டத்தை எனக்காக உருவாக்கு',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'te',
    modelLang: 'te',
    englishName: 'Telugu',
    nativeName: 'తెలుగు',
    glyph: 'తె',
    bcp47: 'te-IN',
    dir: 'ltr',
    script: 'Telugu',
    packId: 'ta-te-kn-ml',
    greeting: 'నమస్తే, నేను వింటున్నాను.',
    samplePrompt: 'నాకు ఈరోజు చదువు ప్రణాళికను తయారు చేయండి',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'kn',
    modelLang: 'kn',
    englishName: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    glyph: 'ಕ',
    bcp47: 'kn-IN',
    dir: 'ltr',
    script: 'Kannada',
    packId: 'ta-te-kn-ml',
    greeting: 'ನಮಸ್ಕಾರ, ನಾನು ಕೇಳುತ್ತಿದ್ದೇನೆ.',
    samplePrompt: 'ನನಗಾಗಿ ಇಂದಿನ ಅಧ್ಯಯನ ಯೋಜನೆ ಮಾಡಿ',
    sampleTranslation: 'Make today’s study plan for me',
  },
  {
    code: 'ml',
    modelLang: 'ml',
    englishName: 'Malayalam',
    nativeName: 'മലയാളം',
    glyph: 'മ',
    bcp47: 'ml-IN',
    dir: 'ltr',
    script: 'Malayalam',
    packId: 'ta-te-kn-ml',
    greeting: 'നമസ്കാരം, ഞാൻ കേൾക്കുന്നു.',
    samplePrompt: 'ഇന്നത്തെ പഠന പ്ലാൻ എനിക്കായി തയ്യാറാക്കുക',
    sampleTranslation: 'Make today’s study plan for me',
  },
];

const languagesByCode = new Map(INDIC_VOICE_LANGUAGES.map((language) => [language.code, language]));
const packsById = new Map(TINYASR_PACKS.map((pack) => [pack.id, pack]));

export function getVoiceLanguage(code: string | null | undefined): IndicVoiceLanguage | null {
  if (!code) return null;
  return languagesByCode.get(code) ?? null;
}

export function getTinyAsrPack(packId: string | null | undefined): TinyAsrPack | null {
  if (!packId) return null;
  return packsById.get(packId as TinyAsrPackId) ?? null;
}

export function getPackForLanguage(code: string | null | undefined): TinyAsrPack | null {
  const language = getVoiceLanguage(code);
  return language ? getTinyAsrPack(language.packId) : null;
}

export function getLanguagesForPack(packId: TinyAsrPackId): IndicVoiceLanguage[] {
  return INDIC_VOICE_LANGUAGES.filter((language) => language.packId === packId);
}

/**
 * TinyASR accepts a single language code per session. These are the exact codes
 * exposed by each pack; keeping them explicit avoids sending unknown aliases.
 */
export const TINYASR_PACK_LANGUAGE_CODES: Record<TinyAsrPackId, string[]> = {
  'hi-mr-ur': ['hi', 'hi-Deva', 'mr', 'mr-Deva', 'ur'],
  bn: ['bn'],
  'gu-bn-pa-si-or-as': ['gu', 'bn', 'pa', 'si', 'or', 'as'],
  'ta-te-kn-ml': ['ta', 'te', 'kn', 'ml'],
};
