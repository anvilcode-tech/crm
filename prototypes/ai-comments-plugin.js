// The Vite plugin: puts the comments panel (the script of the ai-comments backend) into every page of the DEV server. Nothing else to configure: the token,
// the project and the machine are filled in on the page, in the panel's setup.
//
//   import aiComments from '../ai-comments-plugin.js'
//   export default { plugins: [aiComments()] }          // the address: AI_COMMENTS_URL, else https://ai-comments.service-lab.dev
//
// This file is in prototypes/ (not in ai-comments/) on purpose: the proto containers of development/proto-env.sh see only this folder.
// Every prototype imports it, so the backend address is configured here once.

/** @param {{ server?: string }} [options] the address of the ai-comments backend */
export default function aiComments(options = {}) {
  const server = String(options.server || process.env.AI_COMMENTS_URL || 'https://ai-comments.service-lab.dev').replace(/\/$/, '')
  return {
    name: 'ai-comments',
    apply: 'serve', // never in a build
    transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'module', src: `${server}/client.js` }, injectTo: 'body' }],
  }
}
