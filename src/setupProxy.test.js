const { createProxyMiddleware } = require('http-proxy-middleware');
const setupProxy = require('./setupProxy');

jest.mock('http-proxy-middleware', () => ({ createProxyMiddleware: jest.fn() }));

test('proxies activity navigation without stripping its path', () => {
  const app = { use: jest.fn() };
  createProxyMiddleware.mockReturnValue('proxy');
  setupProxy(app);
  expect(createProxyMiddleware).toHaveBeenCalledWith('/activity', { target: 'http://localhost:4000' });
  expect(app.use).toHaveBeenCalledWith('proxy');
});
