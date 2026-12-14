// Three fictional decision worlds. Each deliberately leaves some answers open.
const garden = {
  title: 'The Moon Garden',
  description: 'Four observations from a mysterious greenhouse. A seed may bloom or sleep. You have seen what happened, but you have not been told the rule.',
  variables: [
    { id: 'moon', label: 'Moon', values: ['full', 'new'] },
    { id: 'soil', label: 'Soil', values: ['damp', 'dry'] },
    { id: 'seed', label: 'Seed', values: ['silver', 'gold', 'glass'] },
  ],
  outcome: { label: 'What happens?', values: ['Blooms', 'Sleeps'] },
  examples: [
    { input: { moon: 'full', soil: 'damp', seed: 'silver' }, outcome: 'Blooms' },
    { input: { moon: 'full', soil: 'dry', seed: 'silver' }, outcome: 'Sleeps' },
    { input: { moon: 'new', soil: 'damp', seed: 'gold' }, outcome: 'Blooms' },
    { input: { moon: 'new', soil: 'dry', seed: 'glass' }, outcome: 'Sleeps' },
  ],
  settings: { maxLiterals: 3 },
};
const museum = {
  title: 'The Midnight Museum',
  description: 'A fictional museum opens hidden rooms at night. Its strange curator has left four entries in a notebook. Which rule explains the doors?',
  variables: [
    { id: 'key', label: 'Token', values: ['brass', 'paper'] },
    { id: 'bell', label: 'Bell rang?', values: ['yes', 'no'] },
    { id: 'room', label: 'Room', values: ['maps', 'clocks', 'stars'] },
  ],
  outcome: { label: 'Hidden door', values: ['Opens', 'Stays shut'] },
  examples: [
    { input: { key: 'brass', bell: 'yes', room: 'maps' }, outcome: 'Opens' },
    { input: { key: 'paper', bell: 'no', room: 'maps' }, outcome: 'Stays shut' },
    { input: { key: 'brass', bell: 'yes', room: 'clocks' }, outcome: 'Opens' },
    { input: { key: 'paper', bell: 'yes', room: 'stars' }, outcome: 'Opens' },
  ],
  settings: { maxLiterals: 3 },
};
const workshop = {
  title: 'The Toy Workshop',
  description: 'A toy workshop can print a special sticker or skip it. These examples are the entire fictional spec. Which question is missing?',
  variables: [
    { id: 'size', label: 'Toy size', values: ['small', 'large'] },
    { id: 'gift', label: 'Gift wrapped?', values: ['yes', 'no'] },
    { id: 'shape', label: 'Shape', values: ['star', 'cube'] },
    { id: 'paint', label: 'Painted?', values: ['yes', 'no'] },
  ],
  outcome: { label: 'Sticker?', values: ['Print', 'Skip'] },
  examples: [
    { input: { size: 'small', gift: 'yes', shape: 'star', paint: 'yes' }, outcome: 'Print' },
    { input: { size: 'large', gift: 'no', shape: 'cube', paint: 'no' }, outcome: 'Skip' },
    { input: { size: 'large', gift: 'yes', shape: 'cube', paint: 'yes' }, outcome: 'Print' },
    { input: { size: 'small', gift: 'no', shape: 'star', paint: 'no' }, outcome: 'Skip' },
  ],
  settings: { maxLiterals: 3 },
};
export const SAMPLES = [
  { id: 'garden', world: garden, icon: '☾' },
  { id: 'museum', world: museum, icon: '◇' },
  { id: 'workshop', world: workshop, icon: '✧' },
];
