import { cli, Strategy } from '@jackwener/opencli/registry';

cli({
  site: 'pa-fixture',
  name: 'price',
  access: 'read',
  description: '读取雨廊集市假站点的价格和库存',
  browser: false,
  strategy: Strategy.PUBLIC,
  args: [{ name: 'id', type: 'int', required: true, positional: true }],
  columns: ['id', 'price', 'stock'],
  async func({ id }) {
    const endpoint = new URL('/api/price/' + id, process.env.PA_TRIAL_OPENCLI_SITE);
    if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1') {
      throw new Error('假站点需要绑定 127.0.0.1');
    }
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error('假站点 HTTP ' + response.status);
    return [await response.json()];
  },
});
