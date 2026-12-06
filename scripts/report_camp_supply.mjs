// Diagnostic-only. Use the actual planner quantities and public fit gates.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DEFAULT, plan } from '../engine.js';
import { reject } from '../products.js';

const root = new URL('../', import.meta.url);
export function readData(name) {
  return JSON.parse(fs.readFileSync(new URL('data/' + name + '.json', root)));
}

function bandCounts(products, limits, value) {
  const bands = Array.from({length: limits.length + 2}, () => new Set());
  for (const product of products) {
    const v = value(product);
    const index = limits.findIndex(max => v <= max);
    const band = !Number.isFinite(v) || v <= 0 ? bands.length - 1 : index < 0 ? limits.length : index;
    bands[band].add(product.family);
  }
  return bands.map(band => band.size);
}

export function supplyCoverage(catalog, equipment, questions, recipes, now = Date.now()) {
  const options = id => questions.questions.find(q => q.id === id).options.map(o => o.id);
  const maxParty = questions.questions.find(q => q.id === 'party_size').mvp_recommendation_max_party_size;
  const index = new Map(equipment.categories.map(({id}) => [id, []]));
  for (const p of catalog.products) index.get(p.category)?.push(p);
  const rows = [];
  for (let size = 1; size <= maxParty; size++) {
    for (let children = 0; children < size; children++) {
      for (const season of options('season')) for (const transport of options('transport')) for (const stay of options('stay')) {
        const adults = size - children;
        const answers = {...DEFAULT, adults, children, season, transport, stay,
          party_type: children ? 'family' : size === 1 ? 'solo' : 'friends',
          experiences: ['relax','coffee','bbq','bonfire']};
        const gear = plan({answers, gear:{}, recipes:['hot_sandwich']}, {questions, equipment, recipes});
        for (const {id, quantity} of gear.filter(g => index.has(g.id))) {
          const reasons = {};
          const eligible = index.get(id).filter(p => {
            const stamp = Date.parse(p.verifiedAt);
            const reason = stamp > now || now - stamp >= 7 * 86400000 ? 'stale' : reject(p, id, answers, equipment, now);
            if (reason) reasons[reason] = (reasons[reason] || 0) + 1;
            return !reason;
          });
          const total = p => p.price * Math.ceil(quantity / Math.max(1, p.spec.persons_per_unit || 1));
          rows.push({category:id, adults, children, season, transport, stay, quantity,
            families:new Set(eligible.map(p => p.family)).size,
            price:bandCounts(eligible, [5000,10000,20000], total),
            weight:bandCounts(eligible, [500,1500,3000], p => p.spec.weight), reasons});
        }
      }
    }
  }
  const summary = [...index.keys()].map(category => {
    const cells = rows.filter(row => row.category === category);
    return {category, scenarios:cells.length, empty:cells.filter(c => !c.families).length,
      single:cells.filter(c => c.families === 1).length,
      noCarEmpty:cells.filter(c => c.transport === 'no_car' && !c.families).length,
      familyFourThin:cells.filter(c => c.children && c.adults + c.children === 4 && c.families < 2).length};
  });
  return {observedAt:new Date(now).toISOString(), priceTotalYenUpperBounds:[5000,10000,20000],
    weightPerUnitGramsUpperBounds:[500,1500,3000], bandTail:['above_last_bound','unknown'],
    publishedListings:catalog.products.length, summary, rows};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = supplyCoverage(...['products','equipment','questions','recipes'].map(readData));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report) + '\n');
  console.table(report.summary);
}
