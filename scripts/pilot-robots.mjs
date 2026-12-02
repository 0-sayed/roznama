import { subscribe } from 'node:diagnostics_channel';

// This runs before Next handles URL normalization and routing.
subscribe('http.server.request.start', ({ response }) => {
  response.setHeader('X-Robots-Tag', 'noindex');
});
