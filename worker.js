import { onRequest as handleGithubBackup } from './functions/api/github-backup.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/github-backup') {
      return handleGithubBackup({ request, env, ctx });
    }
    return env.ASSETS.fetch(request);
  }
};
