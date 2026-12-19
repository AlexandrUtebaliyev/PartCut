// Материалы и группы гибки.

export const GROUPS = ['Сталь', 'Нержавейка', 'Алюминий'];

export const DEFAULT_MATERIALS = [
  { name: 'Ст3сп', density: 7.85, group: 'Сталь' },
  { name: '09Г2С', density: 7.85, group: 'Сталь' },
  { name: 'Сталь 20', density: 7.85, group: 'Сталь' },
  { name: '12Х18Н10Т', density: 7.90, group: 'Нержавейка' },
  { name: 'AISI 304', density: 7.93, group: 'Нержавейка' },
  { name: 'АМг3', density: 2.66, group: 'Алюминий' },
];

export function findMaterial(list, name) {
  return list.find((m) => m.name === name) || list[0] || DEFAULT_MATERIALS[0];
}
