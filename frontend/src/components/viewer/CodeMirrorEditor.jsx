import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { locateSpecIssueLine } from "../../utils/specEditorHelpers.js";

const darkHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "#A78BFA" },
  { tag: tags.string, color: "#4ADEA0" },
  { tag: tags.number, color: "#FBBF24" },
  { tag: [tags.bool, tags.null], color: "#FF75C8" },
  { tag: tags.punctuation, color: "#B7B3CD" },
  { tag: tags.comment, color: "#9D98B8", fontStyle: "italic" },
  { tag: tags.keyword, color: "#FF75C8" },
]);

const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "#6741C2" },
  { tag: tags.string, color: "#167548" },
  { tag: tags.number, color: "#925600" },
  { tag: [tags.bool, tags.null], color: "#A72078" },
  { tag: tags.punctuation, color: "#514B64" },
  { tag: tags.comment, color: "#5B5570", fontStyle: "italic" },
  { tag: tags.keyword, color: "#A72078" },
]);

function buildThemeExtension(theme) {
  const isLight = theme === "light";
  return [
    EditorView.theme(
      {
        "&": {
          backgroundColor: "var(--sc-input)",
          color: "var(--sc-text-code)",
        },
        ".cm-content": {
          caretColor: isLight ? "#6930C3" : "#FF75C8",
          padding: "10px 0",
        },
        ".cm-selectionBackground, ::selection": {
          backgroundColor: isLight ? "rgba(105, 48, 195, 0.18)" : "rgba(167, 139, 250, 0.24)",
        },
        ".cm-panels": {
          backgroundColor: "var(--sc-elevated)",
          color: "var(--sc-text-primary)",
          borderBottom: "1px solid var(--sc-border)",
        },
        ".cm-search input, .cm-search button": {
          fontFamily: "var(--sc-font-ui)",
          fontSize: "12px",
        },
      },
      { dark: !isLight }
    ),
    syntaxHighlighting(isLight ? lightHighlightStyle : darkHighlightStyle),
  ];
}

function buildDiagnostics(view, format, validationReport) {
  const diagnostics = [];
  const docText = view.state.doc.toString();

  if (format === "json") {
    try {
      const syntaxDiags = jsonParseLinter()(view);
      diagnostics.push(...syntaxDiags);
    } catch {
      // Ignore linter crashes on incomplete text
    }
  }

  const reportErrors = validationReport?.errors || [];
  for (const err of reportErrors) {
    const lineNum = locateSpecIssueLine(docText, err);
    const line = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, lineNum)));
    diagnostics.push({
      from: line.from,
      to: line.to > line.from ? line.to : line.from,
      severity: "error",
      message: `${err.code ? `[${err.code}] ` : ""}${err.message || "Validation error"}`,
    });
  }

  const reportWarnings = validationReport?.warnings || [];
  for (const warn of reportWarnings) {
    const lineNum = locateSpecIssueLine(docText, warn);
    const line = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, lineNum)));
    diagnostics.push({
      from: line.from,
      to: line.to > line.from ? line.to : line.from,
      severity: "warning",
      message: `${warn.code ? `[${warn.code}] ` : ""}${warn.message || "Validation warning"}`,
    });
  }

  return diagnostics;
}

/**
 * CodeMirror 6 wrapper preserving cursor, selection, and undo history across
 * theme switches and validation refreshes via Compartments.
 */
const CodeMirrorEditor = forwardRef(function CodeMirrorEditor(
  {
    id = "spec-codemirror-editor",
    ariaLabel = "OpenAPI specification editor",
    value = "",
    format = "json",
    theme = "dark",
    validationReport = null,
    placeholderText = "// OpenAPI specification will appear here...",
    onChange,
  },
  ref
) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const languageCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const attrCompartment = useRef(new Compartment());

  useImperativeHandle(ref, () => ({
    openSearch() {
      if (viewRef.current) {
        viewRef.current.focus();
        openSearchPanel(viewRef.current);
      }
    },
    scrollToLine(lineNumber) {
      const view = viewRef.current;
      if (!view) return;
      const clamped = Math.min(view.state.doc.lines, Math.max(1, Number(lineNumber) || 1));
      const line = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
      view.focus();
    },
    scrollToIssue(issue) {
      const view = viewRef.current;
      if (!view) return;
      const lineNum = locateSpecIssueLine(view.state.doc.toString(), issue);
      const line = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, lineNum)));
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
      view.focus();
    },
    focus() {
      viewRef.current?.focus();
    },
  }));

  // Mount CodeMirror 6 EditorView once
  useEffect(() => {
    if (!hostRef.current) return undefined;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        search({ top: true }),
        lintGutter(),
        cmPlaceholder(placeholderText),
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, indentWithTab]),
        languageCompartment.current.of(format === "yaml" ? yaml() : json()),
        themeCompartment.current.of(buildThemeExtension(theme)),
        attrCompartment.current.of(
          EditorView.contentAttributes.of({
            id,
            "aria-label": ariaLabel,
            spellcheck: "false",
          })
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });
    view.contentDOM.__cmView = view;
    viewRef.current = view;

    return () => {
      delete view.contentDOM.__cmView;
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Reconfigure language cleanly without discarding history/selection
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartment.current.reconfigure(format === "yaml" ? yaml() : json()),
    });
  }, [format]);

  // Reconfigure theme cleanly without discarding history/selection
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.current.reconfigure(buildThemeExtension(theme)),
    });
  }, [theme]);

  // Reconfigure accessible content attributes cleanly
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: attrCompartment.current.reconfigure(
        EditorView.contentAttributes.of({
          id,
          "aria-label": ariaLabel,
          spellcheck: "false",
        })
      ),
    });
  }, [id, ariaLabel]);

  // Synchronize external document changes without disturbing local typing
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Update CodeMirror lint diagnostics from active validation report
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const diags = buildDiagnostics(view, format, validationReport);
    view.dispatch(setDiagnostics(view.state, diags));
  }, [value, format, validationReport]);

  return <div ref={hostRef} className="sc-cm-host" data-testid="codemirror-host" />;
});

export default CodeMirrorEditor;
