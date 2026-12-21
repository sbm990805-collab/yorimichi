import venueInfo from './restaurant-info.json' with { type: 'json' };
import records from './real-restaurants.json' with { type: 'json' };
// Real venues are a read-only information directory, never sample waitlist identities.
export const catalog = records.map((record) => ({
  ...record,
  kind: 'real',
  queueEnabled: false,
  venueInfo: venueInfo.stores[record.id] || null,
  categoryIds: record.categoryIds || [record.category],
  hours: null,
  budget: null,
  menu: [],
}));
export const catalogEntry = (id) => catalog.find((entry) => entry.id === id) || null;
