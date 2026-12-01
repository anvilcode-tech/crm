import type { Plugin } from 'vite'

export interface UiSuiteOptions {
  /** The folder of the prototype that holds the *.suite.js test files (default: "suite"). */
  dir?: string
}
export default function uiSuite(options?: UiSuiteOptions): Plugin
