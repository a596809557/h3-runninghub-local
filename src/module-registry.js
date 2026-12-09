'use strict';

// Internal module identifiers are deliberately separate from public model ids.
const MODULES = Object.freeze({
  runninghub: { id: 'runninghub', name: 'RunningHub', modelId: 'minimax-h3', modelName: 'MiniMax H3', status: 'active', durations: Object.freeze([4,5,6,7,8,9,10,11,12,13,14,15]), defaultDuration: 4 },
});

function moduleForModel(model) {
  const value = String(model || '').toLowerCase();
  return Object.values(MODULES).find(m => m.modelId.toLowerCase() === value || m.modelName.toLowerCase() === value);
}

module.exports = { MODULES, moduleForModel };
