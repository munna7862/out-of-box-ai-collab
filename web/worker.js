import { analyze } from '../src/engine/index.js';
// Worker keeps a bounded deterministic search off the UI thread. No I/O.
self.onmessage = ({ data }) => {
  try {
    const result = analyze(data.world);
    self.postMessage({ id: data.id, result });
  } catch (error) {
    self.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'The analysis failed.' });
  }
};
