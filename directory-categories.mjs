import { defaultCategories } from './categories.mjs';
// Public editorial taxonomy is independent of legacy staff-created category IDs.
export const directoryCategories = [
  ...defaultCategories,
  {
    id: 'tempura',
    name: { ja: '天ぷら', ko: '덴푸라', en: 'Tempura' },
    custom: false,
  },
];
