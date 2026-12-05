export type WordCategory = 'expressions' | 'technology' | 'media' | 'custom';

export interface VocabularyItem {
  id: string;
  index: number;
  english: string;
  uzbek: string;
  category: WordCategory;
  isCustom?: boolean;
}

export const CATEGORY_LABELS: Record<WordCategory, string> = {
  expressions: 'Expressions',
  technology: 'Technology',
  media: 'Creator & Media',
  custom: 'Custom',
};

export const INITIAL_VOCABULARY: VocabularyItem[] = [
  { id: 'word-1', index: 1, english: 'Actually', uzbek: 'Aslida', category: 'expressions' },
  { id: 'word-2', index: 2, english: 'Anyway', uzbek: "Nima bo'lganda ham", category: 'expressions' },
  { id: 'word-3', index: 3, english: 'Appreciate', uzbek: 'Qadrlamoq', category: 'expressions' },
  { id: 'word-4', index: 4, english: 'Awesome', uzbek: 'Ajoyib', category: 'expressions' },
  { id: 'word-5', index: 5, english: 'Basically', uzbek: 'Asosan', category: 'expressions' },
  { id: 'word-6', index: 6, english: 'By the way', uzbek: 'Aytgancha', category: 'expressions' },
  { id: 'word-7', index: 7, english: 'Decide', uzbek: 'Qaror qilmoq', category: 'expressions' },
  { id: 'word-8', index: 8, english: 'Definitely', uzbek: 'Albatta', category: 'expressions' },
  { id: 'word-9', index: 9, english: 'Eventually', uzbek: 'Oxir-oqibat', category: 'expressions' },
  { id: 'word-10', index: 10, english: 'Exactly', uzbek: 'Xuddi shunday', category: 'expressions' },
  { id: 'word-11', index: 11, english: 'Figure out', uzbek: 'Yechimini topmoq', category: 'expressions' },
  { id: 'word-12', index: 12, english: 'For instance', uzbek: 'Masalan', category: 'expressions' },
  { id: 'word-13', index: 13, english: 'Get used to', uzbek: "Ko'nikmoq", category: 'expressions' },
  { id: 'word-14', index: 14, english: 'Honestly', uzbek: 'Rostini aytsam', category: 'expressions' },
  { id: 'word-15', index: 15, english: 'Improve', uzbek: 'Yaxshilamoq', category: 'expressions' },
  { id: 'word-16', index: 16, english: 'Instead of', uzbek: "O'rniga", category: 'expressions' },
  { id: 'word-17', index: 17, english: 'Make sense', uzbek: "Tushunarli bo'lmoq", category: 'expressions' },
  { id: 'word-18', index: 18, english: 'Meanwhile', uzbek: 'Shu paytda', category: 'expressions' },
  { id: 'word-19', index: 19, english: 'Realize', uzbek: 'Anglamoq', category: 'expressions' },
  { id: 'word-20', index: 20, english: 'Suppose', uzbek: 'Taxmin qilmoq', category: 'expressions' },
  { id: 'word-21', index: 21, english: 'Access', uzbek: 'Kirish huquqi', category: 'technology' },
  { id: 'word-22', index: 22, english: 'Available', uzbek: 'Mavjud', category: 'technology' },
  { id: 'word-23', index: 23, english: 'Configure', uzbek: 'Sozlamoq', category: 'technology' },
  { id: 'word-24', index: 24, english: 'Connection', uzbek: 'Ulanish', category: 'technology' },
  { id: 'word-25', index: 25, english: 'Create', uzbek: 'Yaratmoq', category: 'technology' },
  { id: 'word-26', index: 26, english: 'Download', uzbek: 'Yuklab olmoq', category: 'technology' },
  { id: 'word-27', index: 27, english: 'Error', uzbek: 'Xatolik', category: 'technology' },
  { id: 'word-28', index: 28, english: 'Feature', uzbek: 'Funksiya', category: 'technology' },
  { id: 'word-29', index: 29, english: 'Generate', uzbek: 'Yaratmoq', category: 'technology' },
  { id: 'word-30', index: 30, english: 'Issue', uzbek: 'Muammo', category: 'technology' },
  { id: 'word-31', index: 31, english: 'Limit', uzbek: 'Cheklov', category: 'technology' },
  { id: 'word-32', index: 32, english: 'Network', uzbek: 'Tarmoq', category: 'technology' },
  { id: 'word-33', index: 33, english: 'Process', uzbek: 'Jarayon', category: 'technology' },
  { id: 'word-34', index: 34, english: 'Require', uzbek: 'Talab qilmoq', category: 'technology' },
  { id: 'word-35', index: 35, english: 'Solution', uzbek: 'Yechim', category: 'technology' },
  { id: 'word-36', index: 36, english: 'Audience', uzbek: 'Auditoriya', category: 'media' },
  { id: 'word-37', index: 37, english: 'Channel', uzbek: 'Kanal', category: 'media' },
  { id: 'word-38', index: 38, english: 'Content', uzbek: 'Kontent', category: 'media' },
  { id: 'word-39', index: 39, english: 'Copyright', uzbek: 'Mualliflik huquqi', category: 'media' },
  { id: 'word-40', index: 40, english: 'Description', uzbek: 'Tavsif', category: 'media' },
  { id: 'word-41', index: 41, english: 'Engagement', uzbek: 'Faollik', category: 'media' },
  { id: 'word-42', index: 42, english: 'Growth', uzbek: "O'sish", category: 'media' },
  { id: 'word-43', index: 43, english: 'Lyrics', uzbek: "Qo'shiq matni", category: 'media' },
  { id: 'word-44', index: 44, english: 'Monetization', uzbek: 'Monetizatsiya', category: 'media' },
  { id: 'word-45', index: 45, english: 'Original', uzbek: 'Asl', category: 'media' },
  { id: 'word-46', index: 46, english: 'Publish', uzbek: 'Nashr qilmoq', category: 'media' },
  { id: 'word-47', index: 47, english: 'Settings', uzbek: 'Sozlamalar', category: 'media' },
  { id: 'word-48', index: 48, english: 'Subscribe', uzbek: "Obuna bo'lmoq", category: 'media' },
  { id: 'word-49', index: 49, english: 'Upload', uzbek: 'Yuklamoq', category: 'media' },
  { id: 'word-50', index: 50, english: 'Views', uzbek: "Ko'rishlar soni", category: 'media' },
];
