export const defaultCategories = [
  ['ramen', 'ラーメン', '라멘', 'Ramen'],
  ['sukiyaki', 'すき焼き', '스키야키', 'Sukiyaki'],
  ['okonomiyaki', 'お好み焼き', '오코노미야키', 'Okonomiyaki'],
  ['donburi', '丼もの', '덮밥', 'Donburi'],
  ['sushi', '寿司', '스시', 'Sushi'],
  ['yakiniku', '焼肉', '야키니쿠', 'Yakiniku'],
  ['udon', 'うどん', '우동', 'Udon'],
  ['soba', 'そば', '소바', 'Soba'],
  ['tonkatsu', 'とんかつ', '돈카츠', 'Tonkatsu'],
  ['teishoku', '定食', '정식', 'Set meals'],
  ['curry', 'カレー', '카레', 'Curry'],
  ['cafe', '喫茶・カフェ', '카페', 'Café'],
].map(([id, ja, ko, en]) => ({ id, name: { ja, ko, en }, custom: false }));
