import { Column } from '../src/model/column.js';
import { DEFAULT_CONFIG, cloneConfig } from '../src/model/config.js';
for (const Q of [7, 7.5, 8, 8.5, 9, 10]) {
  const cfg = cloneConfig(DEFAULT_CONFIG); cfg.operation.reboilerDuty = Q * 1000; cfg.operation.refluxRatio = 3.8;
  const c = new Column(cfg); c.advance(3 * 3600, 0.1);
  console.log(Q, 'kW maxWeep', Math.max(...c.hyd.slice(1, c.N + 1).map((h) => h.weep || 0)).toFixed(2), 'trays weeping>0.1:', c.hyd.slice(1, c.N + 1).filter((h) => h.weep > 0.1).length);
}
