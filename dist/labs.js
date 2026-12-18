export const labOptions = {
  flo: 'Flo mascot',
  cursor: 'Magnetic buttons',
  spotlight: 'Spotlight effects',
  waves: 'Liquid wave animations',
  advanced: 'Advanced micro-interactions',
  celebrations: 'Celebration effects',
};

export function readLabs(value) {
  return Object.fromEntries(Object.keys(labOptions).filter(key => typeof value?.[key] === 'boolean')
    .map(key => [key, value[key]]));
}
