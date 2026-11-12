// Editor core + standard editor features, but only the languages project files
// use (see languageForPath). The full "monaco-editor" entry would also pull in
// the TypeScript/CSS/HTML language services and ~9 MB of workers we never need.
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/features/register.all.js";
import "monaco-editor/features/codicon/register.js";
import "monaco-editor/languages/definitions/cpp/register.js";
import "monaco-editor/languages/definitions/python/register.js";
import "monaco-editor/languages/definitions/markdown/register.js";
import "monaco-editor/languages/definitions/yaml/register.js";
import "monaco-editor/languages/definitions/ini/register.js";
import "monaco-editor/languages/definitions/shell/register.js";
import "monaco-editor/languages/definitions/rust/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/typescript/register.js";
import "monaco-editor/languages/features/json/register.js";
import { loader } from "@monaco-editor/react";
// The package's exports map "monaco-editor/*" to "esm/vs/*.js".
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";

/**
 * Bundle Monaco locally (no CDN): the editor works offline and no project
 * code is sent to a third-party host just to load the editor.
 */
self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    return label === "json" ? new JsonWorker() : new EditorWorker();
  },
};

monaco.editor.defineTheme("meknovia-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "667085", fontStyle: "italic" },
    { token: "keyword", foreground: "F59E0B" },
    { token: "string", foreground: "86EFAC" },
    { token: "number", foreground: "93C5FD" },
    { token: "type", foreground: "F97316" },
  ],
  colors: {
    "editor.background": "#10141C",
    "editor.foreground": "#E8EDF5",
    "editorLineNumber.foreground": "#3A4458",
    "editorLineNumber.activeForeground": "#929CAC",
    "editor.lineHighlightBackground": "#151A24",
    "editor.selectionBackground": "#F59E0B33",
    "editorCursor.foreground": "#F59E0B",
    "editorIndentGuide.background1": "#1B2230",
    "editorWidget.background": "#151A24",
    "editorWidget.border": "#252D3B",
    "minimap.background": "#0D1118",
    "scrollbarSlider.background": "#252D3B88",
  },
});

loader.config({ monaco });

export { monaco };
