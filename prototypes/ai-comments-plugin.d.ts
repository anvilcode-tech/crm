import type { Plugin } from 'vite'

export interface AiCommentsOptions {
  /** The address of the ai-comments backend (default: $AI_COMMENTS_URL, else https://ai-comments.service-lab.dev). */
  server?: string
}
export default function aiComments(options?: AiCommentsOptions): Plugin
