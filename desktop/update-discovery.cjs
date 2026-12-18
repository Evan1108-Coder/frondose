'use strict';

const interval = 15 * 60_000;
function createUpdateDiscovery({ service, now = Date.now }) {
  let lastAttempt = -Infinity;
  return {
    async check({ manual = false } = {}) {
      const { phase, release } = service.snapshot();
      // Do not interrupt a pending retry, scheduled update, or active install.
      if (!manual && (!['idle', 'available', 'error'].includes(phase) || (phase === 'error' && release) || now() - lastAttempt < interval)) return;
      lastAttempt = now();
      return service.check({ background: !manual });
    },
  };
}

module.exports = { createUpdateDiscovery };
