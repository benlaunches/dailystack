// Sends www.dailygamestack.com to dailygamestack.com, then serves the site from public/.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.dailygamestack.com') {
      url.hostname = 'dailygamestack.com';
      return Response.redirect(url.toString(), 301);
    }
    return env.ASSETS.fetch(request);
  }
};
