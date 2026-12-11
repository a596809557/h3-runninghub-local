'use strict';
const parameters=require('./video-capabilities');

// Internal module identifiers are deliberately separate from public model ids.
const MODULES = Object.freeze({
  runninghub: { id: 'runninghub', name: 'RunningHub', modelId: 'minimax-h3', modelName: 'MiniMax H3', status: 'active', ...parameters, defaultDuration: parameters.defaults.duration },
});

function moduleForModel(model) {
  const value = String(model || '').toLowerCase();
  return Object.values(MODULES).find(m => m.modelId.toLowerCase() === value || m.modelName.toLowerCase() === value);
}

module.exports = { MODULES, moduleForModel };
