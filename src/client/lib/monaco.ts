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
    { token: "comment", foreground: "6b7280", fontStyle: "italic" },
    { token: "keyword", foreground: "F5B301" },
    { token: "string", foreground: "86EFAC" },
    { token: "number", foreground: "93C5FD" },
    { token: "type", foreground: "FB923C" },
  ],
  colors: {
    "editor.background": "#121212",
    "editor.foreground": "#ededed",
    "editorLineNumber.foreground": "#4a4a4a",
    "editorLineNumber.activeForeground": "#a3a3a3",
    "editor.lineHighlightBackground": "#181818",
    "editor.selectionBackground": "#F5B30133",
    "editorCursor.foreground": "#F5B301",
    "editorIndentGuide.background1": "#232323",
    "editorWidget.background": "#181818",
    "editorWidget.border": "#2a2a2a",
    "minimap.background": "#0e0e0e",
    "scrollbarSlider.background": "#3a3a3a88",
  },
});

monaco.editor.defineTheme("meknovia-light", {
  base: "vs",
  inherit: true,
  rules: [
    { token: "comment", foreground: "7a7a7a", fontStyle: "italic" },
    { token: "keyword", foreground: "9a6400" },
    { token: "string", foreground: "15803d" },
    { token: "number", foreground: "1d4ed8" },
    { token: "type", foreground: "c2410c" },
  ],
  colors: {
    "editor.background": "#ffffff",
    "editor.foreground": "#0a0a0a",
    "editorLineNumber.foreground": "#b5b5b5",
    "editorLineNumber.activeForeground": "#525252",
    "editor.lineHighlightBackground": "#f6f6f6",
    "editor.selectionBackground": "#F5B30144",
    "editorCursor.foreground": "#b07800",
    "editorIndentGuide.background1": "#ececec",
    "editorWidget.background": "#f6f6f6",
    "editorWidget.border": "#e2e2e2",
    "minimap.background": "#fafafa",
  },
});

loader.config({ monaco });

export { monaco };
